"""AI interview prep from a matched job or a pasted job description."""
import asyncio

import pytest
from fastapi.testclient import TestClient

from app.database.models import Job, JobMatch, ResumeProfile
from app.database.session import SessionLocal
from app.main import app
from app.services import interview_prep, llm

client = TestClient(app)


def _seed_job() -> tuple[int, int]:
    db = SessionLocal()
    try:
        resume = ResumeProfile(
            raw_text="Backend developer with Python and SQL experience.",
            extracted_skills="python, sql",
            is_active=True,
        )
        db.add(resume)
        db.flush()
        job = Job(
            title="Interview Prep Python Role",
            company="Acme",
            location="Hyderabad",
            url="https://example.com/interview-prep-test",
            description="Build REST services and SQL data pipelines.",
            required_skills="python, sql, docker",
        )
        db.add(job)
        db.flush()
        db.add(JobMatch(
            job_id=job.id,
            resume_id=resume.id,
            score=84.0,
            matching_skills="python, sql",
            missing_skills="docker",
        ))
        db.commit()
        return job.id, resume.id
    finally:
        db.close()


@pytest.fixture
def seeded_job():
    job_id, resume_id = _seed_job()
    interview_prep._CACHE.clear()
    yield job_id
    db = SessionLocal()
    try:
        db.query(JobMatch).filter(JobMatch.job_id == job_id).delete()
        db.query(Job).filter(Job.id == job_id).delete()
        db.query(ResumeProfile).filter(ResumeProfile.id == resume_id).delete()
        db.commit()
    finally:
        db.close()
    interview_prep._CACHE.clear()


def test_interview_prep_uses_llm(monkeypatch, seeded_job):
    job_id = seeded_job

    async def fake_chat(prompt, system=None):
        assert "Interview Prep Python Role" in prompt
        return {"ok": True, "response": "MOCK PREP", "provider": "test", "model": "test-model"}

    monkeypatch.setattr(llm, "chat", fake_chat)
    res = client.post("/interviews/prep", json={"job_id": job_id})
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is True
    assert "MOCK PREP" in body["prep"]
    assert body["job"]["title"] == "Interview Prep Python Role"
    assert body["provider"] == "test"


def test_interview_prep_falls_back_when_llm_is_down(monkeypatch):
    async def fake_chat(prompt, system=None):
        return {"ok": False, "error": "offline"}

    monkeypatch.setattr(llm, "chat", fake_chat)
    db = SessionLocal()
    try:
        result = asyncio.run(interview_prep.build(
            db,
            jd="Seeking a Python developer with SQL and API experience.",
            role="Python Developer",
            company="Beta",
        ))
    finally:
        db.close()
    assert result["ok"] is True
    assert result["fallback"] is True
    assert "LIKELY QUESTIONS" in result["prep"]
    assert "Beta" in result["prep"]
