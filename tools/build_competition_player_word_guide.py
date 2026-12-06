"""Build the shareable, step-by-step player competition guide."""

from pathlib import Path

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "public/guides/Rack-and-Frame-Competition-Player-Guide-2026-27.docx"
NAVY = RGBColor(15, 39, 68)
TEAL = RGBColor(15, 118, 110)
MUTED = RGBColor(71, 85, 105)

doc = Document()
section = doc.sections[0]
section.page_width, section.page_height = Cm(21), Cm(29.7)
section.top_margin = section.bottom_margin = Cm(1.8)
section.left_margin = section.right_margin = Cm(2)

normal = doc.styles["Normal"]
normal.font.name, normal.font.size = "Arial", Pt(10.5)
normal.font.color.rgb = NAVY
normal.paragraph_format.space_after = Pt(6)
normal.paragraph_format.line_spacing = 1.12
for name, size in (("Title", 25), ("Heading 1", 15)):
    style = doc.styles[name]
    style.font.name, style.font.size = "Arial", Pt(size)
    style.font.bold = True
    style.font.color.rgb = NAVY
    style.paragraph_format.space_before = Pt(10)
    style.paragraph_format.space_after = Pt(5)

header = section.header.paragraphs[0]
header.alignment = WD_ALIGN_PARAGRAPH.RIGHT
run = header.add_run("RACK & FRAME  ·  COMPETITIONS")
run.bold, run.font.size, run.font.color.rgb = True, Pt(8), TEAL
footer = section.footer.paragraphs[0]
footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
run = footer.add_run("Player guide  ·  2026/27 season")
run.font.size, run.font.color.rgb = Pt(8), MUTED

logo = doc.add_paragraph()
logo.add_run().add_picture(str(ROOT / "public/rf-logo.png"), width=Cm(1.45))
doc.add_paragraph("Competition fixtures and contacts", style="Title")
p = doc.add_paragraph("A step-by-step guide for arranging and recording your knockout matches")
p.runs[0].font.size, p.runs[0].font.color.rgb = Pt(12), TEAL
doc.add_paragraph("Gravesend & District Indoor Games League  |  2026/27")


def add_link(paragraph, url: str) -> None:
    relationship = paragraph.part.relate_to(url, RT.HYPERLINK, is_external=True)
    hyperlink = OxmlElement("w:hyperlink")
    hyperlink.set(qn("r:id"), relationship)
    run = OxmlElement("w:r")
    props = OxmlElement("w:rPr")
    color = OxmlElement("w:color")
    color.set(qn("w:val"), "0F766E")
    underline = OxmlElement("w:u")
    underline.set(qn("w:val"), "single")
    props.extend([color, underline])
    run.append(props)
    label = OxmlElement("w:t")
    label.text = url
    run.append(label)
    hyperlink.append(run)
    paragraph._p.append(hyperlink)


def step(title: str, body: str, url: str | None = None) -> None:
    heading = doc.add_heading(title, level=1)
    heading.paragraph_format.keep_with_next = True
    doc.add_paragraph(body)
    if url:
        p = doc.add_paragraph()
        p.paragraph_format.space_after = Pt(8)
        add_link(p, url)


step(
    "1  Find your draw and deadline",
    "Open Competition fixtures, choose your competition and find your match. The home side is listed first; check the round deadline. If you use the app, your own ties are also on the dashboard and under My player profile → My Competitions.",
    "https://rf-league-app.vercel.app/competition-fixtures",
)
step(
    "2  Arrange the match",
    "If you are signed in and named in the tie, open that fixture and select Contact opponent. A number appears only when the other player has agreed to share it for arranging matches. If no number is available, ask your captain or a league officer to help. Do not treat the public fixture page as a contact directory.",
)
step(
    "3  Update your own contact number (app users)",
    "In the app, open My player profile → Profile Settings → Contact Preferences. Enter your best match-arranging number, select Share for scheduling and save. You can change or withdraw this choice there later. Your number is not displayed on the public fixture page.",
)
step(
    "4  No app account? Send your own request",
    "Use the player contact form. Choose your team and your own name, enter your number, then confirm both that it is your number and that you agree to it being saved in the app and shared with drawn opponents (or opposing captains in team competitions). The League Secretary checks the request directly with you before approving it; submitting the form does not change your details immediately. Only the named player may submit it.",
    "https://rf-league-app.vercel.app/competition-contact",
)
step(
    "5  Play and record the result",
    "Agree the date with your opponent and play by the published deadline. Afterwards, open the competition scorecard and submit the agreed result for league-officer approval. If you notice an error after submitting, contact a league officer; do not submit a duplicate result.",
    "https://rf-league-app.vercel.app/competition-scorecard",
)

doc.add_heading("Need help?", level=1)
doc.add_paragraph("If a fixture, opponent contact or scorecard looks wrong, contact your captain or a league officer. The online player guide also carries the latest competition instructions:")
add_link(doc.add_paragraph(), "https://rf-league-app.vercel.app/player-guide#competition-matches")

OUTPUT.parent.mkdir(parents=True, exist_ok=True)
doc.save(OUTPUT)
print(OUTPUT)
