# OmniRoom 3D

An end-to-end 3D indoor room reconstruction application that converts 2D indoor images into interactive 3D scenes with segmented objects and spatial geometry.

## Live Deployment

- **Frontend (Vercel):** https://omniroom-3d-usman-zaheer.vercel.app
- **Backend API (Hugging Face Spaces - Docker):** https://usr-36764-omniroom-3d-api.hf.space *(requires HF PRO to host Docker Spaces)*

## Tech Stack

- **Depth Estimation:** [Depth Anything V2](https://github.com/DepthAnything/Depth-Anything-V2) — Generates dense depth maps from RGB input images.
- **Object Segmentation:** [YOLOv8-seg](https://docs.ultralytics.com/tasks/segment/) — Performs instance segmentation to identify and mask room furniture and structural elements.
- **3D Reconstruction:** [Open3D](https://www.open3d.org/) — Projects RGB-D data into 3D point clouds, applies filtering/registration, and generates meshes or segmented 3D assets.
- **Backend:** [FastAPI](https://fastapi.tiangolo.com/) — Serves the computer vision and 3D reconstruction pipeline via REST endpoints.
- **Frontend:** [React Three Fiber](https://docs.pmnd.rs/react-three-fiber/) — Renders the reconstructed 3D room and segmented objects interactively in the browser.

## Pipeline Overview

1. **Image Upload:** The frontend sends indoor room image(s) to the FastAPI backend.
2. **Depth & Segmentation:** Depth Anything V2 estimates per-pixel depth while YOLOv8-seg extracts object masks and labels.
3. **3D Point Cloud & Mesh Generation:** Open3D combines the RGB image, depth map, and segmentation masks to build a 3D point cloud / mesh.
4. **Interactive Visualization:** The backend returns the 3D scene data, which React Three Fiber renders for real-time inspection and interaction.

## Project Structure

```text
OmniRoom-3D/
├── backend/    # FastAPI server, Depth Anything V2, YOLOv8-seg, and Open3D pipeline
├── frontend/   # React Three Fiber web application
└── README.md
```
