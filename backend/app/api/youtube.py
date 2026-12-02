from __future__ import annotations
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from pathlib import Path
from app.services import youtube

router = APIRouter(tags=["youtube"])


class DownloadReq(BaseModel):
    url: str = Field(min_length=8, max_length=1000)
    mode: str = Field(default="video")


@router.get("/youtube/overview")
def youtube_overview():
    """One request for the downloader page (jobs + disk scan)."""
    return {"jobs": youtube.list_jobs(), "disk": youtube.list_files()}


@router.get("/youtube/probe")
def youtube_probe(url: str = Query(min_length=8)):
    # yt-dlp is a blocking subprocess, so this must run in the threadpool.
    return youtube.probe(url)


@router.post("/youtube/download")
def youtube_download(req: DownloadReq):
    mode = "audio" if req.mode == "audio" else "video"
    return youtube.start_download(req.url, mode=mode)


@router.get("/youtube/jobs")
def youtube_jobs():
    return {"jobs": youtube.list_jobs()}


@router.get("/youtube/files")
def youtube_files():
    return youtube.list_files()


@router.get("/youtube/files/{job_id}/{name:path}")
def youtube_file(job_id: str, name: str):
    p = youtube.resolve_file(job_id, name)
    if not p:
        raise HTTPException(404, "not found")
    return FileResponse(str(p), filename=p.name)


@router.post("/youtube/open-folder")
def youtube_open_folder():
    return youtube.open_folder()


@router.get("/youtube/jobs/{job_id}")
def youtube_job(job_id: str):
    job = youtube.get_job(job_id)
    if not job:
        raise HTTPException(404, "not found")
    return job


@router.get("/youtube/jobs/{job_id}/file")
def youtube_job_file(job_id: str):
    job = youtube.get_job(job_id)
    if not job or not job.get("filepath"):
        raise HTTPException(404, "file not ready")
    p = Path(job["filepath"])
    if not p.exists():
        raise HTTPException(404, "file missing")
    return FileResponse(str(p), filename=p.name)


@router.delete("/youtube/jobs/{job_id}")
def youtube_delete(job_id: str):
    return youtube.delete_job(job_id)
