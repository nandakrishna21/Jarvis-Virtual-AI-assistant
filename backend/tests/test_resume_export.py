"""Resume export (DOCX/PDF) and the start-from-scratch flow."""
from fastapi.testclient import TestClient

from app.main import app
from app.database.session import SessionLocal
from app.services import documents, resume_export

client = TestClient(app)

SAMPLE = """Nanda Krishna Talari
Target role: Python Backend Developer
Company: Acme Technologies
nandakrishna@example.com | +91 99999 99999 | Hyderabad, India

SUMMARY
Backend developer focused on Python, FastAPI and SQL.

SKILLS
python, fastapi, sql, docker, git

EXPERIENCE
Backend Developer - Acme Technologies (2024 - present)
- Built REST APIs with FastAPI and SQLAlchemy.

EDUCATION
B.Tech Computer Science - JNTU (2020 - 2024)

Generated locally by JARVIS from your own resume. Review every line before sending.
"""

DETAILS = {
    "name": "Test Person",
    "email": "test@example.com",
    "phone": "+91 90000 00000",
    "location": "Hyderabad, India",
    "links": ["https://github.com/example"],
    "summary": "Backend developer working with Python and FastAPI.",
    "skills": ["python", "fastapi", "sql"],
    "experience": [{
        "title": "Backend Developer",
        "organization": "TestCo",
        "location": "Hyderabad",
        "start_date": "2024",
        "end_date": "",
        "description": "Built REST APIs with FastAPI.",
    }],
    "education": [{
        "title": "B.Tech Computer Science",
        "organization": "JNTU",
        "location": "",
        "start_date": "2020",
        "end_date": "2024",
        "description": "",
    }],
    "projects": [],
}


def test_export_formats_have_correct_headers():
    for fmt, magic, media in (
        ("txt", b"Nanda", "text/plain; charset=utf-8"),
        ("docx", b"PK", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
        ("pdf", b"%PDF", "application/pdf"),
    ):
        data, media_type, filename = resume_export.export(SAMPLE, fmt, "resume_v1")
        assert data.startswith(magic), fmt
        assert media_type == media
        assert filename == f"resume_v1.{fmt}"


def test_scratch_details_save_and_download_every_format():
    created = client.post("/resumes/scratch")
    assert created.status_code == 200
    body = created.json()
    assert body["created"] is True
    assert body["resume"]["is_scratch"] is True
    resume_id = body["resume"]["id"]

    saved = client.put(f"/resumes/{resume_id}/details", json=DETAILS)
    assert saved.status_code == 200
    assert "EDUCATION" in saved.json()["rendered_text"]
    assert "EDUCITION" not in saved.json()["rendered_text"]

    db = SessionLocal()
    try:
        version = documents.save_version(
            db, resume_id, "resume", None, saved.json()["rendered_text"], 50.0, ["test"]
        )
    finally:
        db.close()

    for fmt, magic in (("txt", b"Test Person"), ("docx", b"PK"), ("pdf", b"%PDF")):
        res = client.get(f"/resume-generator/{version['id']}/download?format={fmt}")
        assert res.status_code == 200, fmt
        assert res.content.startswith(magic), fmt
        assert f".{fmt}" in res.headers["content-disposition"]

    pdf = client.get(f"/documents/{version['id']}/download?format=pdf")
    assert pdf.status_code == 200
    assert pdf.content.startswith(b"%PDF")

    default = client.get(f"/documents/{version['id']}/download")
    assert default.status_code == 200
    assert default.headers["content-type"].startswith("text/plain")
