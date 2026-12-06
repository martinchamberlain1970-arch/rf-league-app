"""Build the combined 2026/27 knockout competition player guide."""

from pathlib import Path

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "public/guides/Rack-and-Frame-Competition-Player-Guide-2026-27.docx"
TEAL = RGBColor(0, 104, 102)
BLACK = RGBColor(0, 0, 0)
MUTED = RGBColor(70, 80, 95)

doc = Document()
section = doc.sections[0]
section.page_width, section.page_height = Cm(21), Cm(29.7)
section.top_margin, section.bottom_margin = Cm(1.7), Cm(1.65)
section.left_margin = section.right_margin = Cm(1.9)

normal = doc.styles["Normal"]
normal.font.name, normal.font.size, normal.font.color.rgb = "Arial", Pt(10.5), BLACK
normal.paragraph_format.space_after = Pt(6)
normal.paragraph_format.line_spacing = 1.12
for name, size in (("Title", 25), ("Heading 1", 15), ("Heading 2", 11.5)):
    style = doc.styles[name]
    style.font.name, style.font.size, style.font.bold = "Arial", Pt(size), True
    style.font.color.rgb = BLACK
    style.paragraph_format.space_before = Pt(12 if name == "Heading 1" else 7)
    style.paragraph_format.space_after = Pt(5)
title_properties = doc.styles["Title"]._element.get_or_add_pPr()
title_border = title_properties.find(qn("w:pBdr"))
if title_border is not None:
    title_properties.remove(title_border)

footer = section.footer.paragraphs[0]
footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
footer_run = footer.add_run("Rack & Frame  |  Knockout competitions 2026/27")
footer_run.font.name, footer_run.font.size, footer_run.font.color.rgb = "Arial", Pt(8), MUTED


def add_link(paragraph, label: str, url: str) -> None:
    relation = paragraph.part.relate_to(url, RT.HYPERLINK, is_external=True)
    hyperlink = OxmlElement("w:hyperlink")
    hyperlink.set(qn("r:id"), relation)
    run = OxmlElement("w:r")
    properties = OxmlElement("w:rPr")
    color = OxmlElement("w:color")
    color.set(qn("w:val"), "006866")
    underline = OxmlElement("w:u")
    underline.set(qn("w:val"), "single")
    properties.extend([color, underline])
    run.append(properties)
    text = OxmlElement("w:t")
    text.text = label
    run.append(text)
    hyperlink.append(run)
    paragraph._p.append(hyperlink)


def link_line(label: str, url: str) -> None:
    paragraph = doc.add_paragraph()
    paragraph.paragraph_format.space_after = Pt(8)
    add_link(paragraph, f"{label}: {url}", url)


def step(number: int, title: str, body: str) -> None:
    heading = doc.add_heading(f"{number}  {title}", level=2)
    heading.paragraph_format.keep_with_next = True
    doc.add_paragraph(body)


def lead(label: str, body: str) -> None:
    paragraph = doc.add_paragraph()
    run = paragraph.add_run(f"{label} ")
    run.bold = True
    paragraph.add_run(body)


brand = doc.add_paragraph()
brand.add_run().add_picture(str(ROOT / "public/rf-logo.png"), width=Cm(1.35))
run = brand.add_run("  RACK & FRAME")
run.bold, run.font.size, run.font.color.rgb = True, Pt(13), BLACK

doc.add_paragraph("Knockout Competitions Player Guide", style="Title")
meta = doc.add_paragraph("Gravesend & District Indoor Games League  |  2026/27 season  |  Updated 6 December 2026")
meta.runs[0].font.color.rgb = MUTED
doc.add_paragraph(
    "Use this guide to find your draw, arrange your match, check the format and handicap, "
    "and submit the agreed result. The published fixture is the source of truth for your "
    "opponent and deadline; it may change after this guide is downloaded."
)

doc.add_heading("From draw to result", level=1)
step(1, "Find your fixture", "Open the public competition fixtures, select your competition and find your tie. The home side is listed first; a bye advances without a match. If your app account is linked to your player profile, your ties also appear on the dashboard and under My player profile → My Competitions.")
link_line("Competition fixtures", "https://rf-league-app.vercel.app/competition-fixtures")
step(2, "Contact your opponent", "The home player, pair or team makes the first contact. If you are signed in and named in the tie, open the fixture and tap Contact opponent. A number appears only if the other player has agreed to share it for arranging matches. If no number is shown, ask your captain or a league officer for help. Numbers are not displayed on public fixture pages.")
step(3, "Share your own number if you wish", "App users: open My player profile → Profile Settings → Contact Preferences, enter your number, select Share for scheduling and save. You can change or withdraw this choice there later.")
step(4, "If you do not use the app", "Only you, the named player, should complete the public contact form. Select your team and name, enter your best match-arranging number, and confirm both ownership and consent to share it with drawn opponents (or opposing captains in team competitions). The League Secretary verifies the request directly with you before it is approved. Submission is not an instant change.")
link_line("Player contact form", "https://rf-league-app.vercel.app/competition-contact")

doc.add_heading("Arranging and playing", level=1)
step(5, "Agree a date", "For a self-arranged tie, the home side should offer at least three reasonable dates before the published deadline, spread over two weeks where the timetable allows. Agree the date and start time in writing and arrange a table at the home side’s registered league venue. Ask the League Secretary before using another venue. If the match has been organised centrally, follow its fixture notice.")
step(6, "Raise a problem early", "If you cannot reach your opponent, cannot agree a date, or someone withdraws or fails to attend, tell the League Secretary in writing promptly and before the round deadline. Do not assume that a missing result or an informal message automatically extends the round. A claim or dispute should also be made in writing.")
step(7, "Check before play", "Check names, competition format, fixed handicap or billiards target, and the round deadline with the other side. Keep the frame scores or billiards totals requested by the scorecard. If the displayed start or target looks wrong, ask the League Secretary before playing.")

doc.add_heading("Round dates and competition formats", level=1)
doc.add_paragraph(
    "The scheduled play-by Sundays are 10 January, 7 February, 7 March and 4 April 2027, "
    "but not every competition has a round on every date. Hodge Cup and Mick White may also "
    "have a proposed Thursday 4 February match night. Finals are expected in April or May; "
    "dates and venues will be published later. Always use your published fixture’s deadline "
    "and notice, not a forecast entry count or an old screenshot."
)

doc.add_heading("Snooker singles and doubles", level=2)
doc.add_paragraph(
    "Lee Ford, Gary Webb, Henry Fidge Under 25s, Jack Harvey Over 50s, Fred Osbourne Over 60s, "
    "Cross Cup and Handicap Doubles are best of three frames before the semi-finals and best "
    "of five in the semi-finals and final. Record both sides’ final points for each frame played."
)
lead("Scratch competitions.", "Gary Webb, Henry Fidge, Jack Harvey, Fred Osbourne and Cross Cup start each frame level. Hodge Cup and Mick White also play off scratch, with the separate formats below.")

doc.add_heading("Lee Ford and Handicap Doubles", level=2)
doc.add_paragraph(
    "Both use fixed competition handicaps based on the 30 November 2026 entry deadline. "
    "Premier players use their published league handicap at that point. Division One players "
    "use their Elo-suggested handicap at that point plus eight points. They do not change during "
    "the competition, and there is no maximum start."
)
lead("Singles.", "The player with the higher handicap receives the difference at the start of each frame. At -8 versus +12, the +12 player receives 20 points.")
lead("Doubles.", "Average each pair’s two handicaps, then give the difference to the pair with the higher average. A +4/+12 pair averages +8; a -8/+4 pair averages -2, so the first pair receives 10 points.")
lead("Score entry.", "Use the fixture or scorecard’s displayed start and enter the final scoreboard totals including it.")

doc.add_heading("Hamilton Cup singles billiards", level=2)
doc.add_paragraph(
    "Each player has an individual points target. The proposed format is 150 points plus handicap "
    "through the quarter-finals and 250 points plus handicap in the semi-final and final. "
    "For example, +30 would make targets of 180 and 280. Both start from zero. The first to "
    "reach their own target wins; record both final totals. Confirm the approved target shown "
    "on the scorecard before playing."
)

doc.add_heading("Albery Cup three-player billiards", level=2)
doc.add_paragraph(
    "Both teams start at zero. Three singles legs carry the running scores forward: the first "
    "pair play until one side reaches 100, the second until one side reaches 200, and the third "
    "until one side reaches 300. The first team to 300 wins. Enter six player names in playing "
    "order and both running totals at each changeover."
)

doc.add_heading("Hodge Cup three-player snooker", level=2)
doc.add_paragraph(
    "Three players per side play off scratch, each against the same opponent twice. The "
    "aggregate pairings are frames 1 and 4, 2 and 5, and 3 and 6. A team earns one point "
    "per frame won and one bonus point per completed two-frame aggregate pairing. If an "
    "aggregate is level, record who won the respotted black. The first team to five points wins."
)

doc.add_heading("Mick White Memorial Cup", level=2)
doc.add_paragraph(
    "Division One teams play four singles and one doubles off scratch. Record both player names "
    "and scores for all five frames. Each frame won earns one point; the team with more frame "
    "wins goes through."
)

doc.add_heading("Record and submit the result", level=1)
step(8, "Open the scorecard", "The winning player, or one person on the winning side, submits after both sides check the result. In the app, open your tie from My competition fixtures and select Open scorecard. Without an app account, use the public scorecard, select the competition and fixture, then tap Open scorecard.")
link_line("Public competition scorecard", "https://rf-league-app.vercel.app/competition-scorecard")
step(9, "Keep the scores safe", "Use one scorecard per match. Enter scores as you play and keep the tab open. If the form confirms a saved draft, reopen the same fixture on the same browser and device to recover it. If a draft cannot be saved, keep a separate note of the scores.")
step(10, "Submit once and check confirmation", "Check every name and score with the other side, submit before the deadline and wait for confirmation. The league officer reviews the result before the bracket updates. If a fixture is missing or a submitted result needs correction, contact the League Secretary rather than entering it again.")
doc.add_paragraph(
    "For Mick White, a captain or vice-captain can use the Cup fixture’s Match-night scorecard "
    "in the app. Enter all five frames and finish and submit. The public scorecard is also "
    "available: identify yourself, name the winning team and confirm that both sides agree."
)

doc.add_heading("Need help", level=1)
doc.add_paragraph("Ask your captain or a league officer if a fixture, contact, handicap, target or scorecard looks wrong. For the latest navigation steps, see the online player guide.")
link_line("Online player guide", "https://rf-league-app.vercel.app/player-guide#competition-matches")

OUTPUT.parent.mkdir(parents=True, exist_ok=True)
doc.save(OUTPUT)
print(OUTPUT)
