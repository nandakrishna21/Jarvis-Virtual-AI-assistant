from __future__ import annotations
import collections
import hashlib
import json
import os
import re
import shutil
import subprocess
import threading
import time
from pathlib import Path
from typing import Any
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[3]
DATA_DIR = ROOT / "data" / "downloads" / "youtube"
DATA_DIR.mkdir(parents=True, exist_ok=True)
YTDLP = ROOT / "backend" / "scripts" / "yt-dlp.exe"
FFMPEG = None
for _cand in [shutil.which("ffmpeg"), r"C:\Users\Nanda Krishna\AppData\Local\Microsoft\WinGet\Links\ffmpeg.exe"]:
    if _cand and Path(_cand).exists():
        FFMPEG = str(Path(_cand))
        break

JOBS: dict[str, dict[str, Any]] = {}
LOCK = threading.RLock()
META = "job.json"
_LAST_SAVE: dict[str, float] = {}
_SCAN_TTL = 2.0
_SCAN_CACHE: dict[str, tuple[float, list[dict]]] = {}


def _is_partial(p: Path) -> bool:
    name = p.name
    return name.endswith(".part") or name.endswith(".ytdl") or ".part-Frag" in name


def _safe_name(name: str) -> str:
    name = re.sub(r"[^\w\-. ]+", "_", name, flags=re.UNICODE).strip(" ._")
    return name[:120] or "video"


def _url_key(url: str) -> str:
    """Stable folder/job key so re-downloading a URL resumes the same files."""
    m = re.search(r"[?&]list=([\w-]+)", url)
    if m:
        return "pl_" + m.group(1)[:64]
    m = re.search(r"(?:[?&]v=|youtu\.be/|/shorts/|/embed/)([\w-]{6,})", url)
    if m:
        return "v_" + m.group(1)[:64]
    return "u_" + hashlib.sha1(url.encode("utf-8")).hexdigest()[:16]


def _scan_files(job_id: str) -> list[dict]:
    now = time.time()
    with LOCK:
        hit = _SCAN_CACHE.get(job_id)
        if hit and now - hit[0] < _SCAN_TTL:
            return [dict(f) for f in hit[1]]
    d = DATA_DIR / job_id
    if not d.is_dir():
        return []
    out: list[dict] = []
    for p in d.iterdir():
        if not p.is_file() or p.name.startswith(META):
            continue
        try:
            st = p.stat()
        except OSError:
            continue
        out.append({
            "name": p.name,
            "size": st.st_size,
            "mtime": st.st_mtime,
            "partial": _is_partial(p),
            "download_url": f"/api/youtube/files/{quote(job_id, safe='')}/{quote(p.name, safe='')}",
        })
    out.sort(key=lambda f: (f["partial"], f["name"]))
    with LOCK:
        _SCAN_CACHE[job_id] = (now, out)
    return [dict(f) for f in out]


def _job_public(j: dict) -> dict:
    keys = [
        "id", "url", "kind", "status", "title", "progress", "speed", "eta",
        "filename", "filepath", "error", "created_at", "updated_at",
        "items", "downloaded", "total", "files",
    ]
    return {k: j[k] for k in keys if k in j}


def _save(job_id: str, force: bool = False) -> None:
    now = time.time()
    if not force and now - _LAST_SAVE.get(job_id, 0) < 2:
        return
    _LAST_SAVE[job_id] = now
    with LOCK:
        j = JOBS.get(job_id)
        if not j:
            return
        data = _job_public(j)
    try:
        d = DATA_DIR / job_id
        d.mkdir(parents=True, exist_ok=True)
        tmp = d / (META + ".tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        tmp.replace(d / META)
    except Exception:
        pass


def _load_existing() -> None:
    if not DATA_DIR.is_dir():
        return
    for d in DATA_DIR.iterdir():
        if not d.is_dir():
            continue
        jid = d.name
        job: dict | None = None
        meta = d / META
        if meta.is_file():
            try:
                data = json.loads(meta.read_text(encoding="utf-8"))
                if isinstance(data, dict) and data.get("id") == jid:
                    job = data
            except Exception:
                job = None
        files = _scan_files(jid)
        if job is None:
            if not files:
                continue
            completed = [f for f in files if not f["partial"]]
            newest = max(files, key=lambda f: f["mtime"])
            first = completed[0] if completed else None
            complete = bool(completed) and len(completed) == len(files)
            job = {
                "id": jid,
                "url": "",
                "kind": "audio" if newest["name"].lower().endswith(".mp3") else "video",
                "status": "completed" if complete else ("partial" if completed else "interrupted"),
                "title": (first or newest)["name"],
                "progress": 100.0 if complete else 0.0,
                "speed": "",
                "eta": "",
                "filename": (first or newest)["name"],
                "filepath": str(d / first["name"]) if first else None,
                "error": None,
                "created_at": newest["mtime"],
                "updated_at": newest["mtime"],
                "downloaded": len(completed),
                "total": len(files),
                "files": [f["name"] for f in files],
            }
        if files:
            completed = [f for f in files if not f["partial"]]
            if completed:
                job["filepath"] = str(d / completed[0]["name"])
                job["filename"] = completed[0]["name"]
            else:
                job["filepath"] = None
            job["files"] = [f["name"] for f in files]
        if job.get("status") in ("queued", "running"):
            job["status"] = "interrupted"
            job["error"] = job.get("error") or "Interrupted by app restart. Retry to resume."
            job["progress"] = job.get("progress") or 0.0
        JOBS[jid] = job


_load_existing()


def list_jobs() -> list[dict]:
    with LOCK:
        jobs = [_job_public(j) for j in sorted(JOBS.values(), key=lambda x: x.get("created_at", 0), reverse=True)]
    for j in jobs:
        j["file_list"] = _scan_files(j["id"])
        j["dir"] = str(DATA_DIR / j["id"])
        j["size"] = sum(f["size"] for f in j["file_list"])
    return jobs


def get_job(job_id: str) -> dict | None:
    with LOCK:
        j = JOBS.get(job_id)
        if not j:
            return None
        out = _job_public(j)
    out["file_list"] = _scan_files(job_id)
    out["dir"] = str(DATA_DIR / job_id)
    out["size"] = sum(f["size"] for f in out["file_list"])
    return out


def _run(cmd: list[str], cwd: Path | None = None) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, cwd=str(cwd) if cwd else None, capture_output=True, text=True, timeout=600)


def probe(url: str) -> dict:
    if not YTDLP.exists():
        return {"ok": False, "error": "yt-dlp.exe not found. Place it in backend/scripts/yt-dlp.exe."}
    cmd = [str(YTDLP), "--dump-single-json", "--flat-playlist", "--no-warnings"] + (["--ffmpeg-location", FFMPEG] if FFMPEG else []) + [url]
    p = _run(cmd)
    if p.returncode != 0:
        return {"ok": False, "error": (p.stderr or p.stdout or "probe failed")[-500:]}
    try:
        data = json.loads(p.stdout)
    except Exception as e:
        return {"ok": False, "error": f"Invalid yt-dlp output: {e}"}
    entries = data.get("entries") or []
    is_playlist = bool(entries) or data.get("_type") in {"playlist", "multi_video"}
    items = []
    for e in entries[:200]:
        if not e:
            continue
        items.append({
            "id": e.get("id"),
            "title": e.get("title"),
            "url": e.get("url") or e.get("webpage_url") or (f"https://www.youtube.com/watch?v={e.get('id')}" if e.get("id") else None),
            "duration": e.get("duration"),
        })
    return {
        "ok": True,
        "title": data.get("title") or data.get("id") or url,
        "is_playlist": is_playlist,
        "count": len(items) if is_playlist else 1,
        "items": items,
        "uploader": data.get("uploader") or data.get("channel"),
        "webpage_url": data.get("webpage_url") or url,
    }


def _progress_hook(job_id: str, line: str) -> None:
    with LOCK:
        j = JOBS.get(job_id)
        if not j:
            return
        j["updated_at"] = time.time()
        m = re.search(r"(\d+(?:\.\d+)?)%", line)
        if m:
            pct = float(m.group(1))
            total = int(j.get("total") or 0)
            if total > 1:
                done = int(j.get("downloaded") or 0)
                j["progress"] = min(99.9, ((done + pct / 100.0) / total) * 100.0)
            else:
                j["progress"] = pct
        m = re.search(r"at\s+([^\s]+/s)", line)
        if m:
            j["speed"] = m.group(1)
        m = re.search(r"ETA\s+([^\s]+)", line)
        if m:
            j["eta"] = m.group(1)
        if "Destination:" in line:
            j["filename"] = line.split("Destination:", 1)[1].strip().split("\\")[-1].split("/")[-1]
        if "[download] Downloading item" in line:
            m = re.search(r"Downloading item (\d+) of (\d+)", line)
            if m:
                j["downloaded"] = max(0, int(m.group(1)) - 1)
                j["total"] = int(m.group(2))
    _save(job_id)


def _download_worker(job_id: str, url: str, mode: str) -> None:
    job_dir = DATA_DIR / job_id
    job_dir.mkdir(parents=True, exist_ok=True)
    out_tpl = str(job_dir / "%(title).120s [%(id)s].%(ext)s")
    base = [
        str(YTDLP), "--newline", "--no-warnings", "--continue", "--yes-playlist",
        "--ignore-errors", "--windows-filenames", "--no-mtime",
    ]
    if FFMPEG:
        base += ["--ffmpeg-location", FFMPEG]
    if mode == "audio":
        cmd = base + ["-x", "--audio-format", "mp3", "-o", out_tpl, url]
    else:
        cmd = base + ["-f", "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/best", "--merge-output-format", "mp4", "-o", out_tpl, url]
    with LOCK:
        j = JOBS[job_id]
        j["status"] = "running"
        j["error"] = None
        j["updated_at"] = time.time()
        j["command"] = cmd
    _save(job_id, force=True)
    tail: collections.deque[str] = collections.deque(maxlen=40)
    errors: list[str] = []
    try:
        proc = subprocess.Popen(
            cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
            bufsize=1, encoding="utf-8", errors="replace",
        )
        with LOCK:
            JOBS[job_id]["pid"] = proc.pid
        if proc.stdout is not None:
            for raw in proc.stdout:
                line = raw.rstrip()
                if not line:
                    continue
                tail.append(line)
                if "ERROR:" in line:
                    errors.append(line[:300])
                _progress_hook(job_id, line)
        rc = proc.wait(timeout=6 * 3600)
        with LOCK:
            _SCAN_CACHE.pop(job_id, None)
        files = _scan_files(job_id)
        completed = [f for f in files if not f["partial"]]
        partials = [f for f in files if f["partial"]]
        if completed:
            status = "completed" if (rc == 0 and not partials and not errors) else "partial"
        else:
            status = "failed"
        with LOCK:
            j = JOBS[job_id]
            j["status"] = status
            j["updated_at"] = time.time()
            j["downloaded"] = len(completed)
            j["total"] = max(len(files), j.get("total") or 0)
            j["files"] = [f["name"] for f in files]
            if completed:
                j["progress"] = 100.0 if status == "completed" else j.get("progress", 0.0)
                j["filepath"] = str(job_dir / completed[0]["name"])
                j["filename"] = completed[0]["name"]
                j["title"] = completed[0]["name"]
            if status != "completed":
                msg = errors[-1] if errors else (f"yt-dlp exited with code {rc}" if rc else "Download incomplete")
                j["error"] = msg[:800]
        _save(job_id, force=True)
    except Exception as e:
        with LOCK:
            j = JOBS.get(job_id)
            if j:
                j["status"] = "failed"
                j["error"] = str(e)[:800]
                j["updated_at"] = time.time()
        _save(job_id, force=True)


def start_download(url: str, mode: str = "video") -> dict:
    if not YTDLP.exists():
        return {"ok": False, "error": "yt-dlp.exe missing in backend/scripts/yt-dlp.exe"}
    url = url.strip()
    if not re.match(r"^https?://", url):
        return {"ok": False, "error": "Invalid URL"}
    job_id = _url_key(url)
    with LOCK:
        existing = JOBS.get(job_id)
        if existing and existing.get("status") in ("queued", "running"):
            return {"ok": True, "job": _job_public(existing), "already_running": True}
        job = {
            "id": job_id,
            "url": url,
            "kind": mode,
            "status": "queued",
            "title": (existing or {}).get("title") or url,
            "progress": 0.0,
            "speed": "",
            "eta": "",
            "filename": None,
            "filepath": None,
            "error": None,
            "created_at": (existing or {}).get("created_at") or time.time(),
            "updated_at": time.time(),
            "downloaded": 0,
            "total": 0,
            "files": [],
        }
        JOBS[job_id] = job
    _save(job_id, force=True)
    t = threading.Thread(target=_download_worker, args=(job_id, url, mode), daemon=True)
    t.start()
    return {"ok": True, "job": get_job(job_id)}


def list_files() -> dict:
    """File-manager view of everything under the downloads root."""
    jobs: list[dict] = []
    if DATA_DIR.is_dir():
        for d in DATA_DIR.iterdir():
            if not d.is_dir():
                continue
            files = _scan_files(d.name)
            if not files:
                continue
            completed = [f for f in files if not f["partial"]]
            newest = max(files, key=lambda f: f["mtime"])
            jobs.append({
                "id": d.name,
                "title": (completed[0] if completed else newest)["name"],
                "status": "completed" if completed and len(completed) == len(files) else ("partial" if completed else "incomplete"),
                "files": files,
                "completed": len(completed),
                "total": len(files),
                "size": sum(f["size"] for f in files),
                "updated_at": newest["mtime"],
                "dir": str(d),
            })
    jobs.sort(key=lambda j: j["updated_at"], reverse=True)
    return {"root": str(DATA_DIR), "jobs": jobs, "size": sum(j["size"] for j in jobs)}


def resolve_file(job_id: str, name: str) -> Path | None:
    try:
        base = DATA_DIR.resolve()
        p = (DATA_DIR / job_id / name).resolve()
        p.relative_to(base)
    except Exception:
        return None
    if not p.is_file():
        return None
    return p


def open_folder() -> dict:
    try:
        if os.name == "nt":
            subprocess.Popen(["explorer", str(DATA_DIR)])
        else:
            subprocess.Popen(["xdg-open", str(DATA_DIR)])
        return {"ok": True, "path": str(DATA_DIR)}
    except Exception as e:
        return {"ok": False, "error": str(e), "path": str(DATA_DIR)}


def delete_job(job_id: str) -> dict:
    if not re.fullmatch(r"[\w.-]{1,80}", job_id):
        return {"ok": False, "error": "Invalid job id"}
    d = DATA_DIR / job_id
    try:
        d.resolve().relative_to(DATA_DIR.resolve())
    except Exception:
        return {"ok": False, "error": "Invalid path"}
    with LOCK:
        JOBS.pop(job_id, None)
        _SCAN_CACHE.pop(job_id, None)
    try:
        if d.is_dir():
            shutil.rmtree(d)
        return {"ok": True}
    except Exception as e:
        return {"ok": False, "error": str(e)}
