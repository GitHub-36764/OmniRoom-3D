# OmniRoom 3D

**Live App:** https://omniroom-3d-usman-zaheer.vercel.app

An end-to-end 3D indoor room reconstruction application that converts 2D indoor images into interactive 3D scenes with segmented objects and spatial geometry. Includes a built-in static 3D demo (`/demo/room.glb` + `/demo/room.json`) that loads automatically when no live backend is connected, plus a **Backend API URL** input to connect a live FastAPI backend on demand.

## Running the Backend on Google Colab (T4 GPU + Cloudflare Tunnel)

1. Open [Google Colab](https://colab.research.google.com/) and switch the runtime to **T4 GPU** (`Runtime → Change runtime type → T4 GPU`).
2. Clone this repository and install the backend dependencies:
   ```bash
   !git clone https://github.com/GitHub-36764/OmniRoom-3D.git
   %cd OmniRoom-3D/backend
   !pip install -q -r requirements.txt
   ```
3. Download `cloudflared` and start the FastAPI server + Cloudflare tunnel:
   ```bash
   !wget -q https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -O /usr/local/bin/cloudflared
   !chmod +x /usr/local/bin/cloudflared
   !nohup uvicorn app:app --host 0.0.0.0 --port 8000 > server.log 2>&1 &
   !sleep 3
   !cloudflared tunnel --url http://localhost:8000
   ```
4. Copy the generated `https://*.trycloudflare.com` URL from the output and paste it into the **Backend API URL (Colab / Tunnel)** input on https://omniroom-3d-usman-zaheer.vercel.app, then upload any indoor room image.

## Tech Stack

- **Depth Estimation:** [Depth Anything V2](https://github.com/DepthAnything/Depth-Anything-V2) — Generates dense metric depth maps from RGB input images.
- **Object Segmentation:** [YOLOv8-seg](https://docs.ultralytics.com/tasks/segment/) — Performs instance segmentation to identify and mask room furniture and structural elements.
- **3D Reconstruction:** [Open3D](https://www.open3d.org/) — Projects RGB-D data into 3D point clouds, applies statistical outlier filtering, and generates `.glb` meshes.
- **Backend:** [FastAPI](https://fastapi.tiangolo.com/) — Serves the computer vision and 3D reconstruction pipeline via REST endpoints (`/reconstruct`, `/health`).
- **Frontend:** [React Three Fiber](https://docs.pmnd.rs/react-three-fiber/) — Renders the reconstructed 3D room, object bounding boxes, and raycast distance measurements in the browser.

## Pipeline Overview

1. **Image Upload:** The frontend sends an indoor room image to the FastAPI backend (`/reconstruct`).
2. **Depth & Segmentation:** Depth Anything V2 estimates per-pixel metric depth while YOLOv8-seg extracts object masks and labels.
3. **3D Point Cloud & Mesh Generation:** Open3D combines the RGB image, depth map, and segmentation masks to build a `.glb` mesh and `.json` 3D bounding box metadata.
4. **Interactive Visualization:** React Three Fiber renders the 3D scene with orbit controls, object inspection, and point-to-point Euclidean distance measurement.

## Project Structure

```text
OmniRoom-3D/
├── backend/    # FastAPI server, Depth Anything V2, YOLOv8-seg, and Open3D pipeline
├── frontend/   # React Three Fiber web application (with /public/demo/ static demo)
└── README.md
```
