"""3D indoor room reconstruction and object localization from a single RGB image."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Optional

import numpy as np
import open3d as o3d
from PIL import Image
import torch
import torch.nn.functional as F
from transformers import AutoImageProcessor, AutoModelForDepthEstimation
import trimesh
from ultralytics import YOLO


DEFAULT_MODEL_ID = "depth-anything/Depth-Anything-V2-Metric-Indoor-Small-hf"
DEFAULT_YOLO_MODEL = "yolov8n-seg.pt"

DEFAULT_INDOOR_CLASSES: frozenset[str] = frozenset(
    {
        "chair",
        "couch",
        "potted plant",
        "bed",
        "dining table",
        "toilet",
        "tv",
        "laptop",
        "mouse",
        "remote",
        "keyboard",
        "cell phone",
        "microwave",
        "oven",
        "toaster",
        "sink",
        "refrigerator",
        "book",
        "clock",
        "vase",
        "bottle",
        "cup",
        "bowl",
        "bench",
    }
)


class RoomReconstructor:
    """Reconstructs a colored 3D mesh (.glb) and 3D object bounding boxes (.json) from an indoor image."""

    def __init__(
        self,
        model_id: str = DEFAULT_MODEL_ID,
        yolo_model_path: str = DEFAULT_YOLO_MODEL,
        device: Optional[str] = None,
        indoor_classes: Optional[frozenset[str]] = DEFAULT_INDOOR_CLASSES,
    ) -> None:
        """Load the metric depth model and YOLOv8-seg model onto CUDA if available, else CPU."""
        if device is None:
            self.device = "cuda" if torch.cuda.is_available() else "cpu"
        else:
            self.device = device

        self.model_id = model_id
        self.yolo_model_path = yolo_model_path
        self.indoor_classes = indoor_classes

        self.processor = AutoImageProcessor.from_pretrained(model_id)
        self.model = AutoModelForDepthEstimation.from_pretrained(model_id).to(self.device)
        self.model.eval()

        self.yolo = YOLO(yolo_model_path)

    def predict_depth(
        self,
        image_path: str | Path,
        max_dim: int = 1024,
    ) -> tuple[Image.Image, np.ndarray]:
        """Predict per-pixel metric depth (in meters) for an indoor RGB image.

        Resizes the image proportionally if its width or height exceeds ``max_dim``.

        Returns:
            Tuple of (RGB PIL Image, 2D float32 numpy array of metric depths in meters).
        """
        image = Image.open(image_path).convert("RGB")
        if max(image.size) > max_dim:
            scale = max_dim / float(max(image.size))
            new_size = (
                max(1, int(round(image.width * scale))),
                max(1, int(round(image.height * scale))),
            )
            image = image.resize(new_size, Image.Resampling.LANCZOS)

        inputs = self.processor(images=image, return_tensors="pt")
        inputs = {k: v.to(self.device) for k, v in inputs.items()}

        with torch.no_grad():
            outputs = self.model(**inputs)
            predicted_depth = outputs.predicted_depth

        depth_resized = F.interpolate(
            predicted_depth.unsqueeze(1),
            size=(image.height, image.width),
            mode="bicubic",
            align_corners=False,
        ).squeeze()

        depth_meters = depth_resized.cpu().numpy().astype(np.float32)
        return image, depth_meters

    def segment_objects(
        self,
        image: Image.Image,
        conf_threshold: float = 0.25,
    ) -> list[dict[str, Any]]:
        """Run YOLOv8-seg on the image to extract 2D masks, labels, and confidence scores."""
        results = self.yolo.predict(
            image,
            conf=conf_threshold,
            device=self.device,
            retina_masks=True,
            verbose=False,
        )
        if not results:
            return []

        result = results[0]
        if result.masks is None or result.boxes is None:
            return []

        masks_tensor = result.masks.data
        if masks_tensor.shape[1:] != (image.height, image.width):
            masks_tensor = F.interpolate(
                masks_tensor.unsqueeze(1).float(),
                size=(image.height, image.width),
                mode="nearest",
            ).squeeze(1)

        masks_np = masks_tensor.cpu().numpy() > 0.5
        cls_ids = result.boxes.cls.cpu().numpy().astype(int)
        confs = result.boxes.conf.cpu().numpy().astype(float)
        names = result.names

        detections: list[dict[str, Any]] = []
        for idx, (mask, cls_id, conf) in enumerate(zip(masks_np, cls_ids, confs)):
            label = str(names[int(cls_id)])
            if self.indoor_classes is not None and label not in self.indoor_classes:
                continue
            detections.append(
                {
                    "id": idx,
                    "label": label,
                    "confidence": float(conf),
                    "mask": mask,
                }
            )
        return detections

    @staticmethod
    def estimate_intrinsics(
        width: int,
        height: int,
        fov_deg: float = 60.0,
    ) -> tuple[float, float, float, float]:
        """Estimate pinhole camera intrinsics (fx, fy, cx, cy) from image dimensions."""
        fov_rad = np.deg2rad(fov_deg)
        fx = float(width / (2.0 * np.tan(fov_rad / 2.0)))
        fy = fx
        cx = width / 2.0
        cy = height / 2.0
        return fx, fy, cx, cy

    @staticmethod
    def _backproject_masked(
        depth_meters: np.ndarray,
        valid_mask: np.ndarray,
        fx: float,
        fy: float,
        cx: float,
        cy: float,
        u_grid: np.ndarray,
        v_grid: np.ndarray,
    ) -> np.ndarray:
        """Back-project masked pixels into right-handed Y-up 3D coordinates (+Y up, -Z forward)."""
        z = depth_meters[valid_mask]
        x = (u_grid[valid_mask] - cx) * z / fx
        y = -(v_grid[valid_mask] - cy) * z / fy
        z_gl = -z
        return np.stack((x, y, z_gl), axis=-1)

    def depth_to_point_cloud(
        self,
        image: Image.Image,
        depth_meters: np.ndarray,
        fov_deg: float = 60.0,
        min_depth: float = 0.05,
        max_depth: float = 20.0,
        stride: int = 2,
    ) -> o3d.geometry.PointCloud:
        """Back-project an RGB image and metric depth map into a colored 3D point cloud."""
        width, height = image.size
        fx, fy, cx, cy = self.estimate_intrinsics(width, height, fov_deg=fov_deg)

        rgb = np.asarray(image, dtype=np.float64) / 255.0
        if stride > 1:
            depth_sampled = depth_meters[::stride, ::stride]
            rgb_sampled = rgb[::stride, ::stride]
            u_coords = np.arange(0, width, stride)
            v_coords = np.arange(0, height, stride)
        else:
            depth_sampled = depth_meters
            rgb_sampled = rgb
            u_coords = np.arange(width)
            v_coords = np.arange(height)

        u, v = np.meshgrid(u_coords, v_coords)
        valid = np.isfinite(depth_sampled) & (depth_sampled > min_depth) & (depth_sampled < max_depth)

        points = self._backproject_masked(depth_sampled, valid, fx, fy, cx, cy, u, v)
        colors = rgb_sampled[valid]

        pcd = o3d.geometry.PointCloud()
        pcd.points = o3d.utility.Vector3dVector(points)
        pcd.colors = o3d.utility.Vector3dVector(colors)
        return pcd

    def extract_objects_3d(
        self,
        image: Image.Image,
        depth_meters: np.ndarray,
        detections: list[dict[str, Any]],
        fov_deg: float = 60.0,
        min_depth: float = 0.05,
        max_depth: float = 20.0,
        min_points: int = 20,
        nb_neighbors: int = 20,
        std_ratio: float = 1.5,
    ) -> list[dict[str, Any]]:
        """Map 2D segmentation masks to 3D point clouds, filter outliers, and compute 3D bounding boxes."""
        if not detections:
            return []

        width, height = image.size
        fx, fy, cx, cy = self.estimate_intrinsics(width, height, fov_deg=fov_deg)
        u, v = np.meshgrid(np.arange(width), np.arange(height))
        depth_valid = np.isfinite(depth_meters) & (depth_meters > min_depth) & (depth_meters < max_depth)

        objects_3d: list[dict[str, Any]] = []
        for obj_idx, det in enumerate(detections):
            valid_mask = det["mask"] & depth_valid
            if int(np.count_nonzero(valid_mask)) < min_points:
                continue

            points = self._backproject_masked(depth_meters, valid_mask, fx, fy, cx, cy, u, v)
            obj_pcd = o3d.geometry.PointCloud()
            obj_pcd.points = o3d.utility.Vector3dVector(points)

            obj_pcd_clean, _ = obj_pcd.remove_statistical_outlier(
                nb_neighbors=nb_neighbors,
                std_ratio=std_ratio,
            )
            if len(obj_pcd_clean.points) < min_points:
                continue

            aabb = obj_pcd_clean.get_axis_aligned_bounding_box()
            min_bound = aabb.get_min_bound()
            max_bound = aabb.get_max_bound()
            center = aabb.get_center()
            extent = aabb.get_extent()

            objects_3d.append(
                {
                    "id": obj_idx,
                    "label": det["label"],
                    "confidence": round(float(det["confidence"]), 4),
                    "num_points": int(len(obj_pcd_clean.points)),
                    "bbox_3d": {
                        "center": [round(float(val), 4) for val in center],
                        "min_bound": [round(float(val), 4) for val in min_bound],
                        "max_bound": [round(float(val), 4) for val in max_bound],
                        "dimensions_m": {
                            "width_m": round(float(extent[0]), 4),
                            "height_m": round(float(extent[1]), 4),
                            "depth_m": round(float(extent[2]), 4),
                        },
                    },
                }
            )

        return objects_3d

    @staticmethod
    def clean_and_estimate_normals(
        pcd: o3d.geometry.PointCloud,
        nb_neighbors: int = 20,
        std_ratio: float = 2.0,
        normal_radius: float = 0.1,
        normal_max_nn: int = 30,
    ) -> o3d.geometry.PointCloud:
        """Remove statistical outliers and estimate camera-oriented vertex normals."""
        pcd_clean, _ = pcd.remove_statistical_outlier(
            nb_neighbors=nb_neighbors,
            std_ratio=std_ratio,
        )
        pcd_clean.estimate_normals(
            search_param=o3d.geometry.KDTreeSearchParamHybrid(
                radius=normal_radius,
                max_nn=normal_max_nn,
            )
        )
        # Orient normals toward the camera origin so Poisson reconstruction faces the viewer
        pcd_clean.orient_normals_towards_camera_location(
            camera_location=np.array([0.0, 0.0, 0.0])
        )
        return pcd_clean

    @staticmethod
    def point_cloud_to_mesh(
        pcd: o3d.geometry.PointCloud,
        poisson_depth: int = 7,
        density_quantile: float = 0.05,
    ) -> o3d.geometry.TriangleMesh:
        """Reconstruct a smooth triangle mesh using Poisson reconstruction and trim low-density vertices."""
        mesh, densities = o3d.geometry.TriangleMesh.create_from_point_cloud_poisson(
            pcd,
            depth=poisson_depth,
        )
        densities_arr = np.asarray(densities)
        if densities_arr.size > 0 and density_quantile > 0.0:
            threshold = np.quantile(densities_arr, density_quantile)
            mesh.remove_vertices_by_mask(densities_arr < threshold)

        mesh.remove_unreferenced_vertices()
        mesh.compute_vertex_normals()
        return mesh

    @staticmethod
    def export_glb(mesh: o3d.geometry.TriangleMesh, output_path: str | Path) -> Path:
        """Export an Open3D TriangleMesh with vertex colors to a .glb file via Trimesh."""
        out_path = Path(output_path)
        out_path.parent.mkdir(parents=True, exist_ok=True)

        vertices = np.asarray(mesh.vertices)
        faces = np.asarray(mesh.triangles)

        vertex_colors = None
        if mesh.has_vertex_colors():
            rgb_uint8 = np.clip(np.asarray(mesh.vertex_colors) * 255.0, 0, 255).astype(np.uint8)
            alpha = np.full((rgb_uint8.shape[0], 1), 255, dtype=np.uint8)
            vertex_colors = np.hstack([rgb_uint8, alpha])

        tm_mesh = trimesh.Trimesh(
            vertices=vertices,
            faces=faces,
            vertex_colors=vertex_colors,
            process=False,
        )
        tm_mesh.export(str(out_path), file_type="glb")
        return out_path

    def reconstruct(
        self,
        image_path: str | Path,
        output_glb_path: str | Path,
        output_json_path: Optional[str | Path] = None,
        fov_deg: float = 60.0,
        stride: int = 2,
        poisson_depth: int = 7,
        density_quantile: float = 0.05,
        conf_threshold: float = 0.25,
    ) -> tuple[Path, Path]:
        """Run the full 3D reconstruction and object detection pipeline, saving .glb and .json outputs."""
        image, depth_meters = self.predict_depth(image_path)

        pcd = self.depth_to_point_cloud(
            image=image,
            depth_meters=depth_meters,
            fov_deg=fov_deg,
            stride=stride,
        )
        pcd_clean = self.clean_and_estimate_normals(pcd)
        mesh = self.point_cloud_to_mesh(
            pcd_clean,
            poisson_depth=poisson_depth,
            density_quantile=density_quantile,
        )
        glb_path = self.export_glb(mesh, output_glb_path)

        detections = self.segment_objects(image, conf_threshold=conf_threshold)
        objects_3d = self.extract_objects_3d(
            image=image,
            depth_meters=depth_meters,
            detections=detections,
            fov_deg=fov_deg,
        )

        json_path = Path(output_json_path) if output_json_path is not None else glb_path.with_suffix(".json")
        json_path.parent.mkdir(parents=True, exist_ok=True)
        metadata = {
            "source_image": str(image_path),
            "mesh_file": str(glb_path),
            "image_size": {"width": image.width, "height": image.height},
            "coordinate_system": "right_handed_y_up_meters",
            "objects": objects_3d,
        }
        json_path.write_text(json.dumps(metadata, indent=2), encoding="utf-8")

        return glb_path, json_path
