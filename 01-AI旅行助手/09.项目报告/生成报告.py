"""Build the editable course report from 项目报告.md.

Run with the office Python runtime (python-docx + Pillow available):
    python 生成报告.py
Then convert the resulting docx to PDF with LibreOffice / the office tool.
"""
from __future__ import annotations

import re
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

ROOT = Path(__file__).resolve().parent
INK = RGBColor(0x10, 0x26, 0x2F)
SOFT = RGBColor(0x21, 0x41, 0x4A)
CORAL = RGBColor(0xC9, 0x5B, 0x32)
GOLD = RGBColor(0x9B, 0x6E, 0x1D)
MUTED = RGBColor(0x65, 0x7A, 0x7C)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
FONT_CN = "Microsoft YaHei"
FONT_EN = "Georgia"
FONT_BODY = "Microsoft YaHei"

document = Document()
section = document.sections[0]
section.page_width, section.page_height = Inches(8.27), Inches(11.69)
section.top_margin, section.bottom_margin = Inches(0.82), Inches(0.75)
section.left_margin, section.right_margin = Inches(0.9), Inches(0.9)
section.header_distance = section.footer_distance = Inches(0.35)


def set_run(run, *, size=10, bold=False, color=SOFT, italic=False, font=FONT_BODY):
    run.font.name = font
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.italic = italic
    run.font.color.rgb = color
    rpr = run._element.get_or_add_rPr()
    fonts = rpr.find(qn("w:rFonts"))
    if fonts is None:
        fonts = OxmlElement("w:rFonts")
        rpr.insert(0, fonts)
    fonts.set(qn("w:eastAsia"), FONT_CN)
    fonts.set(qn("w:ascii"), font)
    fonts.set(qn("w:hAnsi"), font)


def set_style_font(style, *, size=10, bold=False, color=SOFT, font=FONT_BODY):
    style.font.name = font
    style.font.size = Pt(size)
    style.font.bold = bold
    style.font.color.rgb = color
    rpr = style.element.get_or_add_rPr()
    fonts = rpr.find(qn("w:rFonts"))
    if fonts is None:
        fonts = OxmlElement("w:rFonts")
        rpr.insert(0, fonts)
    for attr in ("asciiTheme", "hAnsiTheme", "eastAsiaTheme", "cstheme"):
        fonts.attrib.pop(qn("w:" + attr), None)
    fonts.set(qn("w:eastAsia"), FONT_CN)
    fonts.set(qn("w:ascii"), font)
    fonts.set(qn("w:hAnsi"), font)


# ----- base styles -----
for name in ["Normal", "Title", "Heading 1", "Heading 2", "Heading 3", "Caption", "List Bullet", "Header", "Footer"]:
    try:
        set_style_font(document.styles[name], size=10)
    except KeyError:
        pass

normal = document.styles["Normal"]
normal.paragraph_format.line_spacing = 1.38
normal.paragraph_format.space_after = Pt(6)
normal.paragraph_format.widow_control = True

h1 = document.styles["Heading 1"]
set_style_font(h1, size=16, bold=True, color=INK)
h1.paragraph_format.space_before = Pt(22)
h1.paragraph_format.space_after = Pt(9)
h1.paragraph_format.keep_with_next = True

h2 = document.styles["Heading 2"]
set_style_font(h2, size=12.5, bold=True, color=CORAL)
h2.paragraph_format.space_before = Pt(14)
h2.paragraph_format.space_after = Pt(5)
h2.paragraph_format.keep_with_next = True

h3 = document.styles["Heading 3"]
set_style_font(h3, size=11, bold=True, color=INK)
h3.paragraph_format.space_before = Pt(10)
h3.paragraph_format.space_after = Pt(4)
h3.paragraph_format.keep_with_next = True

cap = document.styles["Caption"]
set_style_font(cap, size=8.5, color=MUTED)
cap.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.CENTER
cap.paragraph_format.space_before = Pt(2)
cap.paragraph_format.space_after = Pt(10)

for name in ["List Bullet"]:
    st = document.styles[name]
    set_style_font(st, size=10)
    st.paragraph_format.space_after = Pt(3)
    st.paragraph_format.line_spacing = 1.32

# ----- helpers -----
def shade_cell(cell, fill):
    tcpr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    tcpr.append(shd)


def cell_margins(cell, top=50, bottom=50, left=90, right=90):
    tcpr = cell._tc.get_or_add_tcPr()
    mar = OxmlElement("w:tcMar")
    for name, val in (("top", top), ("left", left), ("bottom", bottom), ("right", right)):
        el = OxmlElement("w:" + name)
        el.set(qn("w:w"), str(val))
        el.set(qn("w:type"), "dxa")
        mar.append(el)
    tcpr.append(mar)


def cell_borders(cell, color="D8D0BF", sz="4"):
    tcpr = cell._tc.get_or_add_tcPr()
    borders = OxmlElement("w:tcBorders")
    for side in ["top", "left", "bottom", "right"]:
        b = OxmlElement("w:" + side)
        for k, v in [("val", "single"), ("sz", sz), ("color", color)]:
            b.set(qn("w:" + k), v)
        borders.append(b)
    tcpr.append(borders)


def remove_table_borders(table):
    tbl = table._tbl
    tblpr = tbl.tblPr
    borders = OxmlElement("w:tblBorders")
    for side in ["top", "left", "bottom", "right", "insideH", "insideV"]:
        b = OxmlElement("w:" + side)
        b.set(qn("w:val"), "nil")
        borders.append(b)
    tblpr.append(borders)


def para_border(p, *, color="D8D0BF", size="8", side="bottom", space="6"):
    ppr = p._p.get_or_add_pPr()
    pbdr = OxmlElement("w:pBdr")
    el = OxmlElement("w:" + side)
    el.set(qn("w:val"), "single")
    el.set(qn("w:sz"), size)
    el.set(qn("w:space"), space)
    el.set(qn("w:color"), color)
    pbdr.append(el)
    ppr.append(pbdr)


def add_field(paragraph, instr, *, size=8.5, color=MUTED):
    run = paragraph.add_run()
    set_run(run, size=size, color=color)
    fld = OxmlElement("w:fldSimple")
    fld.set(qn("w:instr"), instr)
    r = OxmlElement("w:r")
    t = OxmlElement("w:t")
    t.text = "1"
    r.append(t)
    fld.append(r)
    run._r.addnext(fld)


URL = re.compile(r"https?://[^\s，。；、）)]+")


def add_inline(paragraph, text, *, size=10, color=SOFT, base_bold=False):
    """Parse **bold**, `code`, and bare URLs inside a paragraph."""
    tokens = re.split(r"(\*\*[^*]+\*\*|`[^`]+`|https?://[^\s，。；、）)]+)", text)
    for token in tokens:
        if not token:
            continue
        if token.startswith("**") and token.endswith("**"):
            run = paragraph.add_run(token[2:-2])
            set_run(run, size=size, bold=True, color=INK)
        elif token.startswith("`") and token.endswith("`"):
            run = paragraph.add_run(token[1:-1])
            set_run(run, size=size - 1.2, color=CORAL, font="Consolas")
        elif URL.match(token):
            link = OxmlElement("w:hyperlink")
            link.set(qn("r:id"), paragraph.part.relate_to(token, "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink", is_external=True))
            r = OxmlElement("w:r")
            rpr = OxmlElement("w:rPr")
            fonts = OxmlElement("w:rFonts")
            fonts.set(qn("w:ascii"), FONT_BODY)
            fonts.set(qn("w:hAnsi"), FONT_BODY)
            fonts.set(qn("w:eastAsia"), FONT_CN)
            rpr.append(fonts)
            color_el = OxmlElement("w:color")
            color_el.set(qn("w:val"), "1E6F78")
            rpr.append(color_el)
            u = OxmlElement("w:u")
            u.set(qn("w:val"), "single")
            rpr.append(u)
            sz = OxmlElement("w:sz")
            sz.set(qn("w:val"), str(int(size * 2) - 2))
            rpr.append(sz)
            r.append(rpr)
            t = OxmlElement("w:t")
            t.text = token
            r.append(t)
            link.append(r)
            paragraph._p.append(link)
        else:
            run = paragraph.add_run(token)
            set_run(run, size=size, bold=base_bold, color=color)


def add_table(lines):
    rows = [[cell.strip() for cell in row.strip().strip("|").split("|")] for row in lines]
    rows = [row for row in rows if not all(re.fullmatch(r"[-: ]+", cell) for cell in row)]
    if not rows:
        return
    n = len(rows[0])
    header = rows[0]
    if n == 2:
        widths = [1.45, 5.0]
    elif n == 3:
        if "用例数" in header:
            widths = [1.55, 0.72, 4.18]
        elif "层次" in header:
            widths = [1.05, 2.15, 3.25]
        else:
            widths = [1.15, 3.55, 1.75]
    elif n == 4:
        widths = [1.25, 1.15, 0.8, 3.25]
    elif n == 5:
        widths = [0.62, 1.62, 1.35, 0.58, 2.28]
    else:
        widths = [6.45 / n] * n
    table = document.add_table(rows=0, cols=n)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    table.allow_autofit = False
    for i, row in enumerate(rows):
        cells = table.add_row().cells
        trpr = table.rows[-1]._tr.get_or_add_trPr()
        trpr.append(OxmlElement("w:cantSplit"))
        if i == 0:
            trpr.append(OxmlElement("w:tblHeader"))
        for j, (cell, text, width) in enumerate(zip(cells, row, widths)):
            cell.width = Inches(width)
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            cell_margins(cell, top=45, bottom=45, left=85, right=85)
            cell_borders(cell)
            p = cell.paragraphs[0]
            p.paragraph_format.space_before = Pt(0)
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.line_spacing = 1.15
            if i == 0:
                shade_cell(cell, "17343E")
                add_inline(p, text, size=8.5, color=WHITE, base_bold=True)
            else:
                if i % 2 == 0:
                    shade_cell(cell, "F8F5EE")
                add_inline(p, text, size=8.5, color=SOFT)
    document.add_paragraph().paragraph_format.space_after = Pt(0)


# ----- cover -----
def cover():
    p = document.add_paragraph()
    p.paragraph_format.space_before = Pt(26)
    p.paragraph_format.space_after = Pt(14)
    r = p.add_run("COURSE PROJECT REPORT  /  2026")
    set_run(r, size=9, bold=True, color=CORAL)

    p = document.add_paragraph()
    p.paragraph_format.space_after = Pt(8)
    r = p.add_run("Trip Agent · 智旅汇")
    set_run(r, size=32, bold=True, color=INK)

    p = document.add_paragraph()
    p.paragraph_format.space_after = Pt(8)
    r = p.add_run("让 AI 的旅行计划，值得信、改得动")
    set_run(r, size=17, bold=True, color=CORAL)

    p = document.add_paragraph()
    p.paragraph_format.space_after = Pt(28)
    r = p.add_run("多智能体协作 · 真实地点与证据链 · 预算与时间硬校验 · 可保护的局部修改")
    set_run(r, size=10, color=MUTED)
    para_border(p, color="D95F3B", size="16", side="bottom", space="12")

    p = document.add_paragraph()
    p.paragraph_format.space_before = Pt(4)
    p.paragraph_format.space_after = Pt(28)
    r = p.add_run("一份能核对来源、守住约束、支持局部修改与撤销的旅行规划系统。")
    set_run(r, size=12, color=SOFT)

    meta = [
        ("课程", "你的 AI copilot：大模型和智能体基础与应用实践"),
        ("报告类型", "课程项目报告 · 代码实现版本"),
        ("代码基线", "main @ 31c8ad7（2026-12-24）"),
        ("项目组", "Trip Agent 项目组"),
        ("团队成员", "李明轩、范连璟、李沛瑶、封立洋、陈泽深"),
        ("报告日期", "2026 年 12 月 24 日"),
    ]
    t = document.add_table(rows=0, cols=2)
    t.autofit = False
    remove_table_borders(t)
    for label, value in meta:
        cells = t.add_row().cells
        cells[0].width, cells[1].width = Inches(0.95), Inches(5.45)
        cell_margins(cells[0], top=55, bottom=55, left=0, right=80)
        cell_margins(cells[1], top=55, bottom=55, left=80, right=0)
        p0 = cells[0].paragraphs[0]
        p0.paragraph_format.space_after = Pt(0)
        r0 = p0.add_run(label)
        set_run(r0, size=9, bold=True, color=MUTED)
        p1 = cells[1].paragraphs[0]
        p1.paragraph_format.space_after = Pt(0)
        r1 = p1.add_run(value)
        set_run(r1, size=10.5, bold=(label in ("代码基线", "报告日期")), color=INK if label != "团队成员" else SOFT)

    p = document.add_paragraph()
    p.paragraph_format.space_before = Pt(36)
    p.paragraph_format.space_after = Pt(6)
    # Quote band
    t = document.add_table(rows=1, cols=1)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = False
    remove_table_borders(t)
    cell = t.rows[0].cells[0]
    cell.width = Inches(6.45)
    shade_cell(cell, "10262F")
    cell_margins(cell, top=150, bottom=150, left=200, right=200)
    q = cell.paragraphs[0]
    q.paragraph_format.space_after = Pt(0)
    q.paragraph_format.line_spacing = 1.35
    r = q.add_run("模型负责提方案，系统负责守底线，证据交给人看，决定权留给人。")
    set_run(r, size=12, bold=True, color=WHITE)

    p = document.add_paragraph()
    p.paragraph_format.space_before = Pt(20)
    p.paragraph_format.space_after = Pt(0)
    r = p.add_run("课程项目展示材料与代码：https://github.com/Jolyndra/trip-agent")
    set_run(r, size=8.5, color=MUTED)
    document.add_page_break()


# ----- header & footer -----
section.different_first_page_header_footer = True
hp = section.header.paragraphs[0]
hp.paragraph_format.tab_stops.add_tab_stop(Inches(6.47), WD_TAB_ALIGNMENT.RIGHT)
r = hp.add_run("Trip Agent · 智旅汇  /  课程项目报告")
set_run(r, size=7.5, color=MUTED)
r = hp.add_run("\tmain @ 31c8ad7  ·  2026-12-24")
set_run(r, size=7.5, color=MUTED)
para_border(hp, color="E7E1D4", size="4", side="bottom", space="4")

fp = section.footer.paragraphs[0]
fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = fp.add_run("Trip Agent · 智旅汇   ·   第 ")
set_run(r, size=8, color=MUTED)
add_field(fp, "PAGE", size=8, color=MUTED)
r = fp.add_run(" 页")
set_run(r, size=8, color=MUTED)

# ----- body from markdown -----
# Cover is appended first (title page + page break), then the markdown body.
cover()
text = (ROOT / "项目报告.md").read_text(encoding="utf-8")
lines = text.splitlines()
start = next(i for i, line in enumerate(lines) if line.strip() == "## 摘要")
i = start
while i < len(lines):
    raw = lines[i]
    line = raw.strip()
    if not line:
        i += 1
        continue
    if line.startswith("|"):
        rows = []
        while i < len(lines) and lines[i].strip().startswith("|"):
            rows.append(lines[i])
            i += 1
        add_table(rows)
        continue
    image = re.fullmatch(r"!\[(.*?)\]\((.*?)\)", line)
    if image:
        caption, relative = image.groups()
        p = document.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.keep_with_next = True
        p.paragraph_format.space_before = Pt(8)
        p.paragraph_format.space_after = Pt(0)
        p.add_run().add_picture(str((ROOT / relative).resolve()), width=Inches(6.45))
        cp = document.add_paragraph(caption, style="Caption")
        i += 1
        continue
    if line.startswith("### "):
        document.add_paragraph(line[4:], style="Heading 2")
    elif line.startswith("## "):
        document.add_paragraph(line[3:], style="Heading 1")
    elif line.startswith("#### "):
        document.add_paragraph(line[5:], style="Heading 3")
    elif line.startswith("- "):
        p = document.add_paragraph(style="List Bullet")
        add_inline(p, line[2:])
    elif line.startswith("> "):
        # simple shaded quote
        p = document.add_paragraph()
        p.paragraph_format.left_indent = Inches(0.18)
        p.paragraph_format.space_after = Pt(6)
        para_border(p, color="D95F3B", size="14", side="left", space="8")
        add_inline(p, line[2:], color=SOFT)
    else:
        p = document.add_paragraph()
        if line.startswith("**关键词**") or line.startswith("**关键词：**"):
            add_inline(p, line, size=9.5)
            p.paragraph_format.space_before = Pt(4)
        elif re.match(r"^\d+\.\s", line):
            p.paragraph_format.left_indent = Inches(0.12)
            p.paragraph_format.first_line_indent = Inches(-0.12)
            add_inline(p, line, size=9.5)
        else:
            add_inline(p, line)
    i += 1


# ----- cover (on first page) -----
# add_page_break at end of cover creates a leading blank page if we insert after body; build cover before body instead.
# Rebuild: Save body after cover: simplest is to build cover first then body. We already appended cover+body; instead move cover
# elements to front is complex. So construct cover first in a separate doc would be cleaner; here we use XML move for the
# elements that belong to the cover (everything before the page break was appended before body). We inserted page break in cover
# before body was appended, so cover is already first. Good.
# The body starts after the page break. No extra page.

# document title properties
document.core_properties.title = "Trip Agent · 智旅汇 项目报告"
document.core_properties.subject = "课程项目报告：实现方案与最终效果评估（main@31c8ad7）"
document.core_properties.author = "Trip Agent 项目组"
document.core_properties.keywords = "多智能体, LangGraph, 旅行规划, 证据链, 可信 AI"
document.save(ROOT / "TripAgent项目报告.docx")
print(ROOT / "TripAgent项目报告.docx")
