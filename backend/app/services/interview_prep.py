"""AI interview preparation tailored to a saved job match and the active resume."""
import hashlib
import time

from sqlalchemy.orm import Session

from app.database.models import Job, JobMatch, ResumeProfile
from app.services import llm

_CACHE: dict[str, tuple[float, dict]] = {}
_TTL_SECONDS = 1800

_SYSTEM = (
    "You are JARVIS's interview coach. Be concrete, honest and concise. "
    "Use only the candidate skills and job details provided. Never invent experience."
)


def _parts(value: str | None) -> list[str]:
    return [item.strip() for item in (value or "").split(",") if item.strip()]


def _clip(value: str | None, limit: int) -> str:
    text = (value or "").strip()
    return text if len(text) <= limit else text[:limit].rstrip() + "..."


def _job_dict(job: Job | None, title: str, company: str, location: str, score: float | None) -> dict:
    return {
        "id": job.id if job else None,
        "title": title,
        "company": company,
        "location": location,
        "url": job.url if job else None,
        "score": score,
    }


def _fallback(title: str, company: str, matching: list[str], missing: list[str], required: list[str]) -> str:
    skills = required or matching or ["Python", "APIs", "SQL"]
    questions = [f"Walk me through a project where you used {skill}." for skill in skills[:5]]
    questions += [
        "Tell me about yourself and why this role.",
        "Describe a difficult bug or tight deadline and how you handled it.",
        "How do you prioritise competing tasks when everything is urgent?",
        "Why this company, and what would you want to learn in the first 90 days?",
    ]
    gaps = missing[:3] or ["Strengthen depth in the role's core stack"]
    lines = [
        f"Interview prep for {title} at {company or 'the company'}",
        "",
        "ROLE SNAPSHOT",
        f"- Target: {title}",
        f"- Company: {company or 'not published'}",
        f"- Strongest overlap: {', '.join(matching[:6]) if matching else 'review the job description and map your projects'}",
        "",
        "LIKELY QUESTIONS",
    ]
    lines += [f"{index}. {question}" for index, question in enumerate(questions, 1)]
    lines += [
        "",
        "STAR OUTLINES",
        "1. Recent project: Situation -> Task -> Action -> measurable Result.",
        "2. Debugging story: symptom -> investigation -> fix -> prevention.",
        "3. Teamwork story: conflict or deadline -> your action -> outcome.",
        "",
        "TALKING POINTS",
    ]
    lines += [f"- {skill}: connect it to a shipped project or measurable result." for skill in (matching[:5] or skills[:5])]
    lines += ["", "GAPS TO ADDRESS"]
    lines += [f"- {gap}: acknowledge the gap, then show how you would close it quickly." for gap in gaps]
    lines += [
        "",
        "QUESTIONS TO ASK",
        "- What does success look like in the first 90 days?",
        "- Which technical problems is the team prioritising this quarter?",
        "- How does the team review code and measure quality?",
        "- What growth path exists for this role?",
    ]
    return "\n".join(lines)


async def build(
    db: Session,
    job_id: int | None = None,
    jd: str | None = None,
    role: str = "",
    company: str = "",
) -> dict:
    job = db.get(Job, job_id) if job_id else None
    if job_id and not job:
        return {"ok": False, "error": "Job not found."}

    resume = (
        db.query(ResumeProfile)
        .filter(ResumeProfile.is_active.is_(True))
        .order_by(ResumeProfile.id.desc())
        .first()
    )
    if not resume:
        resume = db.query(ResumeProfile).order_by(ResumeProfile.id.desc()).first()

    match = None
    if job:
        match = (
            db.query(JobMatch)
            .filter(JobMatch.job_id == job.id)
            .order_by(JobMatch.id.desc())
            .first()
        )

    title = (job.title if job else role) or "Target role"
    company_name = (job.company if job else company) or ""
    location = (job.location if job else "") or ""
    description = _clip((job.description if job else jd) or "", 5000)
    required = _parts(job.required_skills if job else "")
    matching = _parts(match.matching_skills if match else "")
    missing = _parts(match.missing_skills if match else "")
    candidate = _parts(resume.extracted_skills if resume else "")

    if not description and not required and not matching:
        return {"ok": False, "error": "Not enough job details. Open a matched job or paste a job description."}

    key = "|".join([
        str(job.id if job else "custom"),
        str(resume.id if resume else "none"),
        hashlib.sha1(description.encode("utf-8")).hexdigest()[:12],
    ])
    now = time.time()
    hit = _CACHE.get(key)
    if hit and hit[0] > now:
        return {**hit[1], "cached": True}

    prompt = f"""Create an interview prep brief for this candidate.

JOB
Title: {title}
Company: {company_name or 'not published'}
Location: {location or 'not published'}
Required skills: {', '.join(required) or 'not listed'}
Description: {description or 'not provided'}

CANDIDATE
Skills: {', '.join(candidate) or 'not extracted'}
Matching skills for this role: {', '.join(matching) or 'none detected'}
Skill gaps: {', '.join(missing) or 'none detected'}
Resume excerpt: {_clip(resume.raw_text if resume else "", 1200)}

Write plain text with these sections:
ROLE SNAPSHOT (2-3 lines)
LIKELY QUESTIONS (8 questions, mix technical and behavioral)
STAR OUTLINES (3 questions with Situation/Task/Action/Result bullets)
TALKING POINTS (5, based only on matching skills)
GAPS TO ADDRESS (3, with honest framing)
QUESTIONS TO ASK (4)

Rules: no markdown tables, no invented experience, keep under 600 words."""

    result = await llm.chat(prompt, _SYSTEM)
    prep = (result.get("response") or "").strip() if result.get("ok") else ""
    score = match.score if match else None
    job_data = _job_dict(job, title, company_name, location, score)

    if prep:
        payload = {
            "ok": True,
            "prep": prep,
            "provider": result.get("provider"),
            "model": result.get("model"),
            "job": job_data,
        }
    else:
        payload = {
            "ok": True,
            "prep": _fallback(title, company_name, matching, missing, required),
            "provider": "local-rules",
            "fallback": True,
            "job": job_data,
        }

    _CACHE[key] = (now + _TTL_SECONDS, payload)
    return {**payload, "cached": False}
