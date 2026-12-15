"""Resume Generator API: paste a job description, get a targeted resume."""
import io

from docx import Document
from fastapi import APIRouter, Depends, File, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel
from pypdf import PdfReader
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.database.models import ResumeProfile
from app.database.session import get_db
from app.services import documents, resume_export, resume_generator

router = APIRouter(tags=["resume-generator"])
MAX_JD_BYTES = 4 * 1024 * 1024


class JdResumeReq(BaseModel):
    jd: str = ""
    resume_id: int | None = None
    role: str | None = None
    company: str | None = None
    polish_summary: bool = True


class SaveReq(BaseModel):
    jd: str
    resume_id: int | None = None
    role: str | None = None
    company: str | None = None
    polish_summary: bool = True
    doc_type: str = "resume"


def _active_resume(db: Session) -> ResumeProfile | None:
    row = db.query(ResumeProfile).filter(ResumeProfile.is_active.is_(True)).order_by(ResumeProfile.id.desc()).first()
    if row:
        return row
    row = db.query(ResumeProfile).order_by(ResumeProfile.id.desc()).first()
    if row:
        return row
    row = ResumeProfile(raw_text="", extracted_skills="", is_active=True)
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def _read_jd_upload(name: str, data: bytes) -> str:
    lower = (name or "").lower()
    if lower.endswith(".pdf"):
        reader = PdfReader(io.BytesIO(data))
        return "\n".join((page.extract_text() or "") for page in reader.pages)
    if lower.endswith(".docx"):
        doc = Document(io.BytesIO(data))
        return "\n".join(p.text for p in doc.paragraphs)
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        return data.decode("latin-1", errors="ignore")


@router.get("/resume-generator/jd")
async def analyse_jd(jd: str):
    """Parse a job description without generating anything."""
    parsed = resume_generator.parse_jd(jd)
    parsed.pop("text", None)
    return parsed


@router.post("/resume-generator/jd-upload")
async def upload_jd(file: UploadFile = File(...)):
    """Extract plain text from an uploaded JD file (PDF/DOCX/TXT)."""
    data = await file.read()
    name = (file.filename or "jd.txt").strip()
    if not data:
        return {"error": "empty file"}
    if len(data) > MAX_JD_BYTES:
        return {"error": "JD file too large (max 4 MB)"}
    text = _read_jd_upload(name, data).strip()
    if not text:
        return {"error": "Could not extract text from this JD file. Paste the JD text instead."}
    parsed = resume_generator.parse_jd(text)
    return {
        "filename": name,
        "jd": text[:12000],
        "title": parsed.get("title", ""),
        "company": parsed.get("company", ""),
        "skills": parsed.get("skills", []),
        "min_years": parsed.get("min_years", 0),
    }


@router.post("/resume-generator/preview")
async def preview_resume(req: JdResumeReq, db: Session = Depends(get_db)):
    """Build the targeted resume and show it without saving a version."""
    profile = db.get(ResumeProfile, req.resume_id) if req.resume_id else _active_resume(db)
    if not profile:
        return {"error": "no resume found - upload your resume first"}
    built = await resume_generator.build_resume_from_jd(
        db, profile.id, req.jd, req.role, req.company, req.polish_summary
    )
    if built.get("error"):
        return built
    return {
        "resume_id": profile.id,
        "content": built["content"],
        "analysis": built["analysis"],
        "highlights": built["highlights"],
        "coverage_pct": built["analysis"]["coverage_pct"],
    }


@router.post("/resume-generator/save")
async def save_resume(req: SaveReq, db: Session = Depends(get_db)):
    """Generate and store a numbered version you can download."""
    profile = db.get(ResumeProfile, req.resume_id) if req.resume_id else _active_resume(db)
    if not profile:
        return {"error": "no resume found - upload your resume first"}
    built = await resume_generator.build_resume_from_jd(
        db, profile.id, req.jd, req.role, req.company, req.polish_summary
    )
    if built.get("error"):
        return built
    saved = documents.save_version(
        db,
        profile.id,
        req.doc_type,
        built["job"].get("id"),
        built["content"],
        built.get("match_score"),
        built.get("highlights"),
    )
    return {
        "document": saved,
        "analysis": built["analysis"],
        "highlights": built["highlights"],
        "warning": "Draft only. Review every line before you send it.",
    }


@router.get("/resume-generator/versions")
async def generator_versions(resume_id: int | None = None, limit: int = 30,
                             db: Session = Depends(get_db)):
    return {"documents": documents.list_versions(db, resume_id, None, "resume", limit)}


@router.get("/resume-generator/{document_id}/download")
async def download(document_id: int, format: str = "txt", db: Session = Depends(get_db)):
    row = documents.get_version(db, document_id)
    if not row:
        return {"error": "document not found"}
    try:
        data, media_type, filename = await run_in_threadpool(
            resume_export.export_row, row, format
        )
    except Exception as exc:  # noqa: BLE001
        return {"error": f"could not build {format} file: {exc}"}
    return Response(
        content=data,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
