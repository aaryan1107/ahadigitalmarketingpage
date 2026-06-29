from __future__ import annotations

import re
from datetime import date
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "AHA_PROJECT_REPORT.md"
OUTPUT = ROOT / "AHA_Project_Report.docx"

BLUE = "2E74B5"
DARK_BLUE = "1F4D78"
NAVY = "0B2545"
GRAY = "666666"
LIGHT_GRAY = "F2F4F7"
TABLE_BLUE = "E8EEF5"
BLACK = "000000"
WHITE = "FFFFFF"


def set_cell_shading(cell, fill: str) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tc_pr.append(shd)
    shd.set(qn("w:fill"), fill)


def set_cell_margins(cell, top=80, start=120, bottom=80, end=120) -> None:
    tc = cell._tc
    tc_pr = tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in("w:tcMar")
    if tc_mar is None:
        tc_mar = OxmlElement("w:tcMar")
        tc_pr.append(tc_mar)
    for margin, value in {"top": top, "start": start, "bottom": bottom, "end": end}.items():
        node = tc_mar.find(qn(f"w:{margin}"))
        if node is None:
            node = OxmlElement(f"w:{margin}")
            tc_mar.append(node)
        node.set(qn("w:w"), str(value))
        node.set(qn("w:type"), "dxa")


def set_table_width(table, widths):
    tbl = table._tbl
    tbl_pr = tbl.tblPr
    tbl_w = tbl_pr.find(qn("w:tblW"))
    if tbl_w is None:
        tbl_w = OxmlElement("w:tblW")
        tbl_pr.append(tbl_w)
    tbl_w.set(qn("w:w"), str(sum(widths)))
    tbl_w.set(qn("w:type"), "dxa")

    tbl_grid = tbl.tblGrid
    if tbl_grid is None:
        tbl_grid = OxmlElement("w:tblGrid")
        tbl.append(tbl_grid)
    for child in list(tbl_grid):
        tbl_grid.remove(child)
    for width in widths:
        grid_col = OxmlElement("w:gridCol")
        grid_col.set(qn("w:w"), str(width))
        tbl_grid.append(grid_col)

    for row in table.rows:
        for idx, cell in enumerate(row.cells):
            tc_pr = cell._tc.get_or_add_tcPr()
            tc_w = tc_pr.find(qn("w:tcW"))
            if tc_w is None:
                tc_w = OxmlElement("w:tcW")
                tc_pr.append(tc_w)
            tc_w.set(qn("w:w"), str(widths[idx]))
            tc_w.set(qn("w:type"), "dxa")
            set_cell_margins(cell)
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER


def set_paragraph_border_bottom(paragraph, color="D7DBE2", size="8", space="8"):
    p_pr = paragraph._p.get_or_add_pPr()
    p_bdr = p_pr.find(qn("w:pBdr"))
    if p_bdr is None:
        p_bdr = OxmlElement("w:pBdr")
        p_pr.append(p_bdr)
    bottom = p_bdr.find(qn("w:bottom"))
    if bottom is None:
        bottom = OxmlElement("w:bottom")
        p_bdr.append(bottom)
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), size)
    bottom.set(qn("w:space"), space)
    bottom.set(qn("w:color"), color)


def set_run_font(run, name="Calibri", size=None, color=None, bold=None, italic=None):
    run.font.name = name
    run._element.rPr.rFonts.set(qn("w:ascii"), name)
    run._element.rPr.rFonts.set(qn("w:hAnsi"), name)
    if size is not None:
        run.font.size = Pt(size)
    if color is not None:
        run.font.color.rgb = RGBColor.from_string(color)
    if bold is not None:
        run.bold = bold
    if italic is not None:
        run.italic = italic


def set_style_font(style, name="Calibri", size=11, color=BLACK, bold=None):
    style.font.name = name
    style._element.rPr.rFonts.set(qn("w:ascii"), name)
    style._element.rPr.rFonts.set(qn("w:hAnsi"), name)
    style.font.size = Pt(size)
    style.font.color.rgb = RGBColor.from_string(color)
    if bold is not None:
        style.font.bold = bold


def configure_document(doc: Document):
    section = doc.sections[0]
    section.top_margin = Inches(1)
    section.bottom_margin = Inches(1)
    section.left_margin = Inches(1)
    section.right_margin = Inches(1)
    section.header_distance = Inches(0.492)
    section.footer_distance = Inches(0.492)

    set_style_font(doc.styles["Normal"], size=11, color=BLACK)
    normal_pf = doc.styles["Normal"].paragraph_format
    normal_pf.space_after = Pt(6)
    normal_pf.line_spacing = 1.10

    for name, size, color, before, after in [
        ("Heading 1", 16, BLUE, 16, 8),
        ("Heading 2", 13, BLUE, 12, 6),
        ("Heading 3", 12, DARK_BLUE, 8, 4),
    ]:
        style = doc.styles[name]
        set_style_font(style, size=size, color=color, bold=True)
        style.paragraph_format.space_before = Pt(before)
        style.paragraph_format.space_after = Pt(after)
        style.paragraph_format.keep_with_next = True

    header_p = section.header.paragraphs[0]
    header_p.text = ""
    left = header_p.add_run("AHA Automobiles Project Report")
    set_run_font(left, size=9, color=GRAY, bold=True)
    header_p.alignment = WD_ALIGN_PARAGRAPH.LEFT

    footer_p = section.footer.paragraphs[0]
    footer_p.text = "Prepared summary of AHA / NexCruise website and Streamlit funnel work"
    footer_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_run_font(footer_p.runs[0], size=8, color=GRAY)


def add_masthead(doc: Document):
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(0)
    r = p.add_run("PROJECT REPORT")
    set_run_font(r, size=10, color=BLUE, bold=True)

    title = doc.add_paragraph()
    title.paragraph_format.space_before = Pt(0)
    title.paragraph_format.space_after = Pt(4)
    r = title.add_run("AHA Automobiles Website Funnel")
    set_run_font(r, size=24, color=NAVY, bold=True)

    subtitle = doc.add_paragraph()
    subtitle.paragraph_format.space_after = Pt(12)
    r = subtitle.add_run("Summary of React/Vite website, Streamlit compatibility OS, Meta tracking, UTM personalization, and GitHub integration")
    set_run_font(r, size=11, color=GRAY)

    meta = [
        ("Prepared for", "AHA Automobiles / NexCruise project review"),
        ("Repository", "github.com/aaryan1107/ahalandingpage"),
        ("Current direction", "Streamlit compatibility funnel at http://127.0.0.1:8502/"),
        ("Latest pushed commit", "b3c1d6b Add AHA project work report"),
        ("Prepared on", date.today().strftime("%B %d, %Y")),
    ]
    for label, value in meta:
        row = doc.add_paragraph()
        row.paragraph_format.space_after = Pt(2)
        lr = row.add_run(f"{label}: ")
        set_run_font(lr, size=10.5, color=BLACK, bold=True)
        vr = row.add_run(value)
        set_run_font(vr, size=10.5, color=BLACK)

    rule = doc.add_paragraph()
    rule.paragraph_format.space_before = Pt(10)
    rule.paragraph_format.space_after = Pt(12)
    set_paragraph_border_bottom(rule)


def add_status_table(doc: Document):
    p = doc.add_paragraph(style="Heading 1")
    p.add_run("Executive Snapshot")
    table = doc.add_table(rows=1, cols=3)
    table.style = "Table Grid"
    widths = [2450, 3450, 3460]
    set_table_width(table, widths)
    headers = ["Area", "Status", "Notes"]
    for idx, text in enumerate(headers):
        cell = table.rows[0].cells[idx]
        set_cell_shading(cell, TABLE_BLUE)
        cell.text = text
        for paragraph in cell.paragraphs:
            for run in paragraph.runs:
                set_run_font(run, size=10, color=BLACK, bold=True)
    rows = [
        ("Main demo direction", "Streamlit app", "Runs locally at 127.0.0.1:8502 with dynamic AHA/NexCruise funnel content."),
        ("Static deployment path", "React/Vite app", "Prepared for Cloudflare Pages using npm run build and dist output."),
        ("Tracking", "Meta Pixel + events", "Pixel ID, test event code, lead/tool/WhatsApp/funnel events planned and wired in React."),
        ("Dynamic source logic", "UTM-aware", "Hero, lead attribution, and optional brand/model preselection respond to query params."),
        ("Repository", "Pushed to GitHub", "All current changes are on main in aaryan1107/ahalandingpage."),
    ]
    for row in rows:
        cells = table.add_row().cells
        for idx, value in enumerate(row):
            cells[idx].text = value
            for paragraph in cells[idx].paragraphs:
                paragraph.paragraph_format.space_after = Pt(0)
                for run in paragraph.runs:
                    set_run_font(run, size=9.5, color=BLACK, bold=(idx == 0))


def add_timeline_table(doc: Document):
    p = doc.add_paragraph(style="Heading 1")
    p.add_run("Commit Timeline")
    table = doc.add_table(rows=1, cols=2)
    table.style = "Table Grid"
    set_table_width(table, [1600, 7760])
    for idx, text in enumerate(["Commit", "Work shipped"]):
        cell = table.rows[0].cells[idx]
        set_cell_shading(cell, LIGHT_GRAY)
        cell.text = text
        for paragraph in cell.paragraphs:
            for run in paragraph.runs:
                set_run_font(run, size=10, color=BLACK, bold=True)
    rows = [
        ("84766ef", "Initial AHA Automobiles website"),
        ("7726814", "Premium brand-specific React UI redesign"),
        ("d6fbf30", "Meta test event code payload"),
        ("ef88c78", "Clean brand logos and dashboard styling"),
        ("afc5e74", "Premium Streamlit compatibility dashboard"),
        ("e68878b", "Automotive UI upgrade"),
        ("20cc7a7", "AHA funnel integrated into Streamlit"),
        ("c2151eb", "UTM-aware Streamlit funnel personalization"),
        ("b3c1d6b", "Markdown project report"),
    ]
    for commit, summary in rows:
        cells = table.add_row().cells
        cells[0].text = commit
        cells[1].text = summary
        for cell in cells:
            for paragraph in cell.paragraphs:
                paragraph.paragraph_format.space_after = Pt(0)
                for run in paragraph.runs:
                    set_run_font(run, size=9.5, color=BLACK, bold=(cell is cells[0]))


def add_paragraph_text(doc, text):
    p = doc.add_paragraph()
    p.add_run(text)


def add_bullet(doc, text):
    p = doc.add_paragraph(style="List Bullet")
    p.paragraph_format.left_indent = Inches(0.25)
    p.paragraph_format.first_line_indent = Inches(-0.25)
    p.paragraph_format.space_after = Pt(4)
    p.add_run(text)


def add_code_line(doc, text):
    p = doc.add_paragraph()
    p.paragraph_format.left_indent = Inches(0.25)
    p.paragraph_format.space_after = Pt(4)
    r = p.add_run(text)
    set_run_font(r, name="Consolas", size=9.5, color=NAVY)


def render_markdown_body(doc: Document, markdown: str):
    skip_headings = {"AHA Automobiles Project Report", "Commit Timeline"}
    in_code = False
    for raw in markdown.splitlines():
        line = raw.rstrip()
        if line.startswith("```"):
            in_code = not in_code
            continue
        if not line:
            continue
        if in_code:
            add_code_line(doc, line)
            continue
        if line.startswith("# "):
            title = line[2:].strip()
            if title not in skip_headings:
                doc.add_paragraph(title, style="Heading 1")
            continue
        if line.startswith("## "):
            title = line[3:].strip()
            if title not in skip_headings:
                doc.add_paragraph(title, style="Heading 1")
            continue
        if line.startswith("### "):
            doc.add_paragraph(line[4:].strip(), style="Heading 2")
            continue
        if line.startswith("- "):
            add_bullet(doc, clean_inline(line[2:].strip()))
            continue
        if re.fullmatch(r"`[^`]+`", line.strip()):
            add_code_line(doc, line.strip("`"))
            continue
        add_paragraph_text(doc, clean_inline(line))


def clean_inline(text: str) -> str:
    return re.sub(r"`([^`]+)`", r"\\1", text)


def main():
    markdown = SOURCE.read_text(encoding="utf-8")
    doc = Document()
    configure_document(doc)
    add_masthead(doc)
    add_status_table(doc)
    render_markdown_body(doc, markdown)
    add_timeline_table(doc)
    doc.save(OUTPUT)
    print(OUTPUT)


if __name__ == "__main__":
    main()
