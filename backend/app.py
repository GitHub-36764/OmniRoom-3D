"""FastAPI server for 3D indoor room reconstruction."""

from __future__ import annotations

from contextlib import asynccontextmanager
import json
import os
from pathlib import Path
import shutil
import tempfile
from typing import Any, Optional
import uuid

from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

try:
    from reconstructor import RoomReconstructor
except ImportError:
    from backend.reconstructor import RoomReconstructor


BASE_DIR = Path(__file__).resolve().parent
OUTPUTS_DIR = BASE_DIR / "outputs"
OUTPUTS_DIR.mkdir(parents=True, exist_ok=True)

reconstructor: Optional[RoomReconstructor] = None


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialize a single global RoomReconstructor on startup."""
    global reconstructor
    reconstructor = RoomReconstructor()
    yield
    reconstructor = None


app = FastAPI(
    title="OmniRoom 3D API",
    description="3D indoor room reconstruction and object localization API",
    version="0.1.0",
    lifespan=lifespan,
)

raw_origins = os.environ.get("ALLOWED_ORIGINS", "*").strip()
allowed_origins = [origin.strip() for origin in raw_origins.split(",") if origin.strip()] or ["*"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/outputs", StaticFiles(directory=str(OUTPUTS_DIR)), name="outputs")


@app.get("/health")
async def health() -> dict[str, str]:
    """Return server health status and active compute device."""
    if reconstructor is None:
        return {"status": "initializing", "device": "unknown"}
    return {"status": "ok", "device": reconstructor.device}


@app.post("/reconstruct")
async def reconstruct_room(
    request: Request,
    file: UploadFile = File(...),
) -> dict[str, Any]:
    """Accept an indoor image, run 3D reconstruction + object detection, and return asset URLs."""
    if reconstructor is None:
        raise HTTPException(status_code=503, detail="Reconstructor model is not initialized yet.")

    if file.content_type and not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Uploaded file must be an image.")

    suffix = Path(file.filename or "upload.jpg").suffix or ".jpg"
    temp_path: Optional[Path] = None

    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
            shutil.copyfileobj(file.file, tmp)
            temp_path = Path(tmp.name)

        job_id = uuid.uuid4().hex
        glb_filename = f"{job_id}.glb"
        json_filename = f"{job_id}.json"
        output_glb_path = OUTPUTS_DIR / glb_filename
        output_json_path = OUTPUTS_DIR / json_filename

        await run_in_threadpool(
            reconstructor.reconstruct,
            temp_path,
            output_glb_path,
            output_json_path,
        )

        metadata = json.loads(output_json_path.read_text(encoding="utf-8"))
        base_url = str(request.base_url).rstrip("/")

        return {
            "glb_url": f"{base_url}/outputs/{glb_filename}",
            "json_url": f"{base_url}/outputs/{json_filename}",
            "objects": metadata.get("objects", []),
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Reconstruction failed: {exc}") from exc
    finally:
        await file.close()
        if temp_path is not None and temp_path.exists():
            temp_path.unlink(missing_ok=True)
