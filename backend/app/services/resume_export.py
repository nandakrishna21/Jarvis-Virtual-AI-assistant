"""Render a stored plain-text resume as a downloadable DOCX or PDF.

The stored ``DocumentVersion.content`` is deliberately plain text so it is easy
to review and diff. This module only changes how it is presented: the words
are never altered, so an export can never add a claim the user did not write.
"""
import io
import re
from xml.sax.saxutils import escape

DOCX_MEDIA = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
PDF_MEDIA = "application/pdf"
TEXT_MEDIA = "text/plain; charset=utf-8"

BULLET_RE = re.compile(r"^\s*(?:[-*\u2022\u25CF\u25AA\u25A0\u2013\u2014]|\d+[.)])\s+")
ACCENT = "0F766E"
INK = "0B2B33"
MUTED = "475569"


def safe_name(text: str, fallback: str = "resume") -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", (text or "").strip()).strip("._-")
    return cleaned[:60] or fallback


def _is_heading(line: str) -> bool:
    stripped = line.strip()
    if not stripped or len(stripped) > 48:
        return False
    letters = [c for c in stripped if c.isalpha()]
    if not letters:
        return False
    upper = sum(1 for c in letters if c.isupper())
    return upper / len(letters) >= 0.85 and len(stripped.split()) <= 5


def _is_bullet(line: str) -> bool:
    return bool(BULLET_RE.match(line.strip()))


def _bullet_text(line: str) -> str:
    return BULLET_RE.sub("", line.strip())


def _is_note(line: str) -> bool:
    low = line.strip().lower()
    return low.startswith(("generated locally by jarvis", "draft prepared locally by jarvis"))


def _is_subtitle(line: str) -> bool:
    return line.strip().lower().startswith(("target role:", "company:", "location:"))


def _parse(content: str) -> dict:
    """Split the plain-text resume into the pieces each renderer styles."""
    lines = (content or "").replace("\r\n", "\n").replace("\r", "\n").split("\n")
    name = ""
    subtitle: list[str] = []
    contact: list[str] = []
    blocks: list[dict] = []
    seen_heading = False

    for raw in lines:
        line = raw.rstrip()
        if not line.strip():
            continue
        if not name:
            name = line.strip()
            continue
        if _is_note(line):
            blocks.append({"type": "note", "text": line.strip()})
        elif _is_heading(line):
            seen_heading = True
            blocks.append({"type": "heading", "text": line.strip()})
        elif _is_bullet(line):
            blocks.append({"type": "bullet", "text": _bullet_text(line)})
        elif not seen_heading and _is_subtitle(line):
            subtitle.append(line.strip())
        elif not seen_heading and not contact:
            contact.append(line.strip())
        else:
            blocks.append({"type": "body", "text": line.strip()})
    return {"name": name, "subtitle": subtitle, "contact": contact, "blocks": blocks}


def render_docx(content: str) -> bytes:
    from docx import Document
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Inches, Mm, Pt, RGBColor

    parsed = _parse(content)
    doc = Document()

    section = doc.sections[0]
    section.page_width = Mm(210)
    section.page_height = Mm(297)
    section.top_margin = Inches(0.65)
    section.bottom_margin = Inches(0.65)
    section.left_margin = Inches(0.7)
    section.right_margin = Inches(0.7)

    normal = doc.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(10.5)
    normal.paragraph_format.space_after = Pt(2)
    normal.paragraph_format.line_spacing = 1.08

    def _run(paragraph, text: str, size: float, bold: bool = False,
             italic: bool = False, color: str = "1F2937") -> None:
        run = paragraph.add_run(text)
        run.font.size = Pt(size)
        run.bold = bold
        run.italic = italic
        run.font.color.rgb = RGBColor.from_string(color)

    if parsed["name"]:
        p = doc.add_paragraph()
        p.paragraph_format.space_after = Pt(2)
        _run(p, parsed["name"], 20, bold=True, color=INK)

    if parsed["subtitle"]:
        p = doc.add_paragraph()
        p.paragraph_format.space_after = Pt(1)
        _run(p, " | ".join(parsed["subtitle"]), 10, bold=True, color=ACCENT)

    if parsed["contact"]:
        p = doc.add_paragraph()
        p.paragraph_format.space_after = Pt(6)
        _run(p, " | ".join(parsed["contact"]), 9, color=MUTED)

    for block in parsed["blocks"]:
        kind = block["type"]
        text = block["text"]
        if kind == "heading":
            p = doc.add_paragraph()
            p.paragraph_format.space_before = Pt(10)
            p.paragraph_format.space_after = Pt(3)
            p.paragraph_format.keep_with_next = True
            _run(p, text.upper(), 11.5, bold=True, color=ACCENT)
            pPr = p._p.get_or_add_pPr()
            borders = OxmlElement("w:pBdr")
            bottom = OxmlElement("w:bottom")
            bottom.set(qn("w:val"), "single")
            bottom.set(qn("w:sz"), "6")
            bottom.set(qn("w:space"), "1")
            bottom.set(qn("w:color"), "CBD5E1")
            borders.append(bottom)
            pPr.append(borders)
        elif kind == "bullet":
            p = doc.add_paragraph(style="List Bullet")
            p.paragraph_format.space_after = Pt(2)
            _run(p, text, 10.5)
        elif kind == "note":
            p = doc.add_paragraph()
            p.paragraph_format.space_before = Pt(10)
            _run(p, text, 8.5, italic=True, color="64748B")
        else:
            p = doc.add_paragraph()
            _run(p, text, 10.5)

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def render_pdf(content: str) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import inch
    from reportlab.platypus import HRFlowable, Paragraph, SimpleDocTemplate, Spacer

    parsed = _parse(content)
    buf = io.BytesIO()

    def _footer(canvas, doc) -> None:
        canvas.saveState()
        canvas.setFont("Helvetica", 8)
        canvas.setFillGray(0.55)
        canvas.drawRightString(A4[0] - 0.7 * inch, 0.42 * inch, f"Page {doc.page}")
        canvas.restoreState()

    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=0.7 * inch,
        rightMargin=0.7 * inch,
        topMargin=0.62 * inch,
        bottomMargin=0.62 * inch,
        title=parsed["name"] or "Resume",
        author=parsed["name"] or "JARVIS",
    )

    name_style = ParagraphStyle("Name", fontName="Helvetica-Bold", fontSize=19, leading=22,
                                textColor=colors.HexColor(f"#{INK}"), spaceAfter=2)
    subtitle_style = ParagraphStyle("Subtitle", fontName="Helvetica-Bold", fontSize=10,
                                    leading=13, textColor=colors.HexColor(f"#{ACCENT}"), spaceAfter=1)
    contact_style = ParagraphStyle("Contact", fontName="Helvetica", fontSize=9, leading=12,
                                   textColor=colors.HexColor(f"#{MUTED}"), spaceAfter=6)
    heading_style = ParagraphStyle("Heading", fontName="Helvetica-Bold", fontSize=11.5, leading=14,
                                   textColor=colors.HexColor(f"#{ACCENT}"), spaceBefore=9, spaceAfter=3)
    body_style = ParagraphStyle("Body", fontName="Helvetica", fontSize=10, leading=13.6,
                                textColor=colors.HexColor("#1F2937"), spaceAfter=3)
    bullet_style = ParagraphStyle("Bullet", parent=body_style, leftIndent=14,
                                  bulletIndent=3, spaceAfter=2)
    note_style = ParagraphStyle("Note", fontName="Helvetica-Oblique", fontSize=8.5, leading=11,
                                textColor=colors.HexColor("#64748B"), spaceBefore=8)

    story = []
    if parsed["name"]:
        story.append(Paragraph(escape(parsed["name"]), name_style))
    if parsed["subtitle"]:
        story.append(Paragraph(escape(" | ".join(parsed["subtitle"])), subtitle_style))
    if parsed["contact"]:
        story.append(Paragraph(escape(" | ".join(parsed["contact"])), contact_style))

    for block in parsed["blocks"]:
        kind = block["type"]
        text = escape(block["text"])
        if kind == "heading":
            story.append(Paragraph(text.upper(), heading_style))
            story.append(HRFlowable(width="100%", thickness=0.7,
                                    color=colors.HexColor("#CBD5E1"), spaceAfter=4))
        elif kind == "bullet":
            story.append(Paragraph(text, bullet_style, bulletText="-"))
        elif kind == "note":
            story.append(Paragraph(text, note_style))
        else:
            story.append(Paragraph(text, body_style))

    if not story:
        story.append(Paragraph("This document is empty.", body_style))
    story.append(Spacer(1, 6))

    doc.build(story, onFirstPage=_footer, onLaterPages=_footer)
    return buf.getvalue()


def export(content: str, fmt: str = "txt", name_hint: str = "resume") -> tuple[bytes, str, str]:
    """Return ``(bytes, media_type, filename)`` for the requested format."""
    fmt = (fmt or "txt").strip().lower().lstrip(".")
    base = safe_name(name_hint, "resume")
    if fmt == "docx":
        return render_docx(content), DOCX_MEDIA, f"{base}.docx"
    if fmt == "pdf":
        return render_pdf(content), PDF_MEDIA, f"{base}.pdf"
    return (content or "").encode("utf-8"), TEXT_MEDIA, f"{base}.txt"


def export_row(row: dict, fmt: str = "txt") -> tuple[bytes, str, str]:
    """Export a ``DocumentVersion`` dict using its doc type and version in the name."""
    doc_type = row.get("doc_type") or "resume"
    version = row.get("version") or row.get("id")
    hint = f"{doc_type}_v{version}" if version else doc_type
    return export(row.get("content") or "", fmt, hint)

