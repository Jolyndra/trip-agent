"""Build the 12-slide Trip Agent presentation and the speaker notes.

Run with the office Python runtime (python-pptx + Pillow):
    python 生成演示文稿.py
Screenshots are the real 2026-12-24 runs in 截图_20261224/ (and focused crops in
../09.项目报告/配图/). No external network calls are made by this script.
"""
from __future__ import annotations

from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Inches, Pt

ROOT = Path(__file__).resolve().parent
SHOTS = ROOT / "截图_20261224"
REPORT_FIG = ROOT.parent / "09.项目报告" / "配图"

# palette
INK = "10262F"
INK_2 = "17343E"
INK_3 = "214652"
CREAM = "F7F4EC"
WHITE = "FFFFFF"
CORAL = "D95F3B"
CORAL_SOFT = "F7E3D8"
GOLD = "D9A441"
GOLD_SOFT = "F6ECCF"
MINT = "2F9F8B"
MINT_SOFT = "DDF0EA"
MUTED = "657A7C"
LINE = "D8D0BF"
DARK_MUTED = "A9BFC0"

FONT = "Microsoft YaHei"
FONT_NUM = "Georgia"
FONT_MONO = "Consolas"
FONT_LABEL = "Bahnschrift"

prs = Presentation()
prs.slide_width = Inches(13.333)
prs.slide_height = Inches(7.5)
BLANK = prs.slide_layouts[6]


def rgb(value: str) -> RGBColor:
    return RGBColor.from_string(value)


def set_run_font(run, *, size, color, bold=False, italic=False, font=FONT):
    run.font.name = font
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.italic = italic
    run.font.color.rgb = rgb(color)
    rpr = run._r.get_or_add_rPr()
    ea = rpr.find(qn("a:ea"))
    if ea is None:
        ea = rpr.makeelement(qn("a:ea"), {})
        rpr.append(ea)
    ea.set("typeface", FONT)
    latin = rpr.find(qn("a:latin"))
    if latin is not None:
        latin.set("typeface", font)


def add_text(slide, x, y, w, h, content, *, size=18, color=INK, bold=False, font=FONT,
             align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP, line=1.14, space_after=0):
    """content: str with newlines, or list of paragraphs; a paragraph is str or
    a list of (text, override-dict) runs. Override keys: c, b, s, f, i."""
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    tf.vertical_anchor = anchor
    tf.auto_size = None
    if isinstance(content, str):
        paras = content.split("\n")
    else:
        paras = content
    for idx, para in enumerate(paras):
        p = tf.paragraphs[0] if idx == 0 else tf.add_paragraph()
        p.alignment = align
        p.line_spacing = line
        p.space_before = Pt(0)
        p.space_after = Pt(space_after)
        runs = [para] if isinstance(para, str) else para
        for item in runs:
            if isinstance(item, str):
                text, opt = item, {}
            else:
                text, opt = item
            r = p.add_run()
            r.text = text
            set_run_font(r, size=opt.get("s", size), color=opt.get("c", color),
                         bold=opt.get("b", bold), italic=opt.get("i", False),
                         font=opt.get("f", font))
    return tb


def bg(slide, color):
    fill = slide.background.fill
    fill.solid()
    fill.fore_color.rgb = rgb(color)


def rect(slide, x, y, w, h, *, fill=WHITE, line=None, radius=None, width=1.0, shape=None, alpha=None):
    if shape is None:
        shape = MSO_SHAPE.ROUNDED_RECTANGLE if radius is not None else MSO_SHAPE.RECTANGLE
    s = slide.shapes.add_shape(shape, Inches(x), Inches(y), Inches(w), Inches(h))
    if radius is not None and shape == MSO_SHAPE.ROUNDED_RECTANGLE:
        try:
            s.adjustments[0] = radius
        except Exception:
            pass
    if fill is None:
        s.fill.background()
    else:
        s.fill.solid()
        s.fill.fore_color.rgb = rgb(fill)
        if alpha is not None:
            # not all runtimes support alpha; keep solid fallback
            pass
    if line is None:
        s.line.fill.background()
    else:
        s.line.color.rgb = rgb(line)
        s.line.width = Pt(width)
    s.shadow.inherit = False
    s.text_frame.word_wrap = True
    s.text_frame.margin_left = s.text_frame.margin_right = 0
    s.text_frame.margin_top = s.text_frame.margin_bottom = 0
    return s


def line(slide, x1, y1, x2, y2, color=LINE, width=1.0, dash=None):
    from pptx.enum.shapes import MSO_CONNECTOR
    c = slide.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x1), Inches(y1), Inches(x2), Inches(y2))
    c.line.color.rgb = rgb(color)
    c.line.width = Pt(width)
    return c


def pill(slide, x, y, w, h, text, *, fill=INK, color=CREAM, size=10, bold=True, line_color=None):
    s = rect(slide, x, y, w, h, fill=fill, line=line_color, radius=0.5)
    tf = s.text_frame
    tf.margin_left = tf.margin_right = Inches(0.04)
    tf.margin_top = tf.margin_bottom = 0
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    r = p.add_run(); r.text = text
    set_run_font(r, size=size, color=color, bold=bold)
    return s


def kicker(slide, text, *, dark=False, y=0.42):
    line(slide, 0.74, y + 0.14, 1.03, y + 0.14, color=CORAL, width=1.6)
    add_text(slide, 1.13, y, 10.0, 0.28, text, size=9.2, color=CORAL if not dark else "E7A487", bold=True, font=FONT_LABEL)


def title(slide, text, *, size=29, color=INK, y=0.76, w=11.8, h=1.0, line=1.1):
    add_text(slide, 0.74, y, w, h, text, size=size, color=color, bold=True, line=line)


def footer(slide, number, *, dark=False, total=12):
    c = DARK_MUTED if dark else MUTED
    line(slide, 0.74, 7.0, 12.59, 7.0, color="2B4A52" if dark else "DDD6C8", width=0.6)
    add_text(slide, 0.74, 7.1, 8.0, 0.22, "TRIP AGENT · 智旅汇   /   课程项目展示   /   main@31c8ad7", size=8.2, color=c, font=FONT_LABEL)
    add_text(slide, 11.4, 7.1, 1.19, 0.22, f"{number:02d} / {total:02d}", size=8.2, color=c, bold=True, align=PP_ALIGN.RIGHT, font=FONT_LABEL)


def picture(slide, path, x, y, w=None, h=None, *, border=None, radius=None):
    """Place picture keeping aspect ratio within the given box; centre it."""
    from PIL import Image
    with Image.open(path) as im:
        iw, ih = im.size
    if w is not None and h is None:
        h = w * ih / iw
    elif h is not None and w is None:
        w = h * iw / ih
    elif w is not None and h is not None:
        scale = min(w / iw, h / ih)
        nw, nh = iw * scale, ih * scale
        x, y = x + (w - nw) / 2, y + (h - nh) / 2
        w, h = nw, nh
    if radius is not None:
        rect(slide, x - 0.06, y - 0.06, w + 0.12, h + 0.12, fill=WHITE, line=border or LINE, radius=radius, width=0.8)
    pic = slide.shapes.add_picture(str(path), Inches(x), Inches(y), Inches(w), Inches(h))
    if radius is None and border:
        fr = rect(slide, x, y, w, h, fill=None, line=border, radius=None, width=0.8)
    return pic


def metric(slide, x, y, w, number, label, *, num_color=CORAL, label_color=INK, num_size=35, label_size=11.5, dark=False, note=None):
    add_text(slide, x, y, w, 0.62, number, size=num_size, color=num_color, bold=True, font=FONT_NUM, line=1.0)
    add_text(slide, x, y + 0.55, w, 0.42, label, size=label_size, color=label_color, bold=True)
    if note:
        add_text(slide, x, y + 0.92, w, 0.36, note, size=9.5, color=DARK_MUTED if dark else MUTED)


def slide_number(slide, number, dark=False):
    footer(slide, number, dark=dark)


# =====================================================================
# 01 cover
# =====================================================================
s = prs.slides.add_slide(BLANK)
bg(s, INK)
# subtle orbit decoration
for (x, y, w, h, col) in [(8.25, -1.6, 6.8, 6.8, "22454F"), (9.55, 2.15, 4.6, 4.6, "1B3A44")]:
    o = s.shapes.add_shape(MSO_SHAPE.OVAL, Inches(x), Inches(y), Inches(w), Inches(h))
    o.fill.background(); o.line.color.rgb = rgb(col); o.line.width = Pt(1.0); o.shadow.inherit = False
add_text(s, 0.82, 0.6, 7.2, 0.28, "COURSE PROJECT SHOWCASE   /   2026 WINTER", size=10, color="E7A487", bold=True, font=FONT_LABEL)
add_text(s, 0.82, 1.06, 7.7, 1.1, [[("Trip Agent", {"s": 55}), (" · 智旅汇", {"s": 45, "c": "E9DFC8"})]], size=55, color=CREAM, bold=True, line=1.0)
add_text(s, 0.84, 2.32, 7.7, 1.55, [
    [("让 AI 的旅行计划，", {"s": 31})],
    [("值得信", {"s": 34, "c": "F0B28F"}), ("、", {"s": 34}), ("改得动", {"s": 34, "c": "F2C879"}), ("。", {"s": 34})],
], size=34, color=CREAM, bold=True, line=1.18)
add_text(s, 0.86, 4.1, 6.7, 0.78, "多智能体协作 · 真实地点与证据链\n预算与时间硬校验 · 可保护的局部修改", size=14.5, color="B9CBC9", line=1.55)
add_text(s, 0.86, 5.25, 6.9, 0.36, "不是“又会写攻略”的聊天框，而是一份能核对、能修改、能负责的计划。", size=13, color="E9DFC8", bold=True)
line(s, 0.86, 6.28, 6.9, 6.28, color="31545C", width=0.8)
add_text(s, 0.86, 6.45, 7.2, 0.26, "TRIP AGENT 项目组   /   李明轩 · 范连璟 · 李沛瑶 · 封立洋 · 陈泽深", size=9.2, color="8FA8A9", font=FONT_LABEL)
add_text(s, 0.86, 6.88, 6.2, 0.24, "课程项目展示  ·  2026.12.24  ·  main @ 31c8ad7", size=8.6, color="789394", font=FONT_LABEL)

# boarding-pass card
card_x, card_y, card_w, card_h = 8.62, 1.35, 4.0, 4.72
rect(s, card_x + 0.09, card_y + 0.12, card_w, card_h, fill="0A1B22", radius=0.05)
card = rect(s, card_x, card_y, card_w, card_h, fill=CREAM, radius=0.05)
rect(s, card_x, card_y, 0.09, card_h, fill=CORAL, radius=0.05)
add_text(s, card_x + 0.38, card_y + 0.34, 3.3, 0.25, "ONE SENTENCE  →  ONE TRIP", size=8.8, color=CORAL, bold=True, font=FONT_LABEL)
add_text(s, card_x + 0.38, card_y + 0.72, 3.35, 0.5, "上海  →  杭州", size=27, color=INK, bold=True)
add_text(s, card_x + 0.38, card_y + 1.23, 3.35, 0.28, "2 天 · 2 人 · 全程预算 ¥3,000", size=11, color=MUTED)
line(s, card_x + 0.38, card_y + 1.62, card_x + 3.62, card_y + 1.62, color="D9D0BC", width=0.8)
add_text(s, card_x + 0.38, card_y + 1.8, 3.2, 0.28, "全程费用估算", size=9.2, color=MUTED)
add_text(s, card_x + 0.38, card_y + 2.08, 3.2, 0.8, "¥1,261", size=42, color=INK, bold=True, font=FONT_NUM, line=1.0)
add_text(s, card_x + 0.38, card_y + 2.97, 3.3, 0.3, "预算使用 42%  ·  剩余 ¥1,739", size=10.5, color=MINT, bold=True)
line(s, card_x + 0.38, card_y + 3.43, card_x + 3.62, card_y + 3.43, color="D9D0BC", width=0.8)
for i, (num, lab) in enumerate([("4", "真实景点"), ("12", "高德实景图"), ("13.5s", "真实生成")]):
    add_text(s, card_x + 0.38 + i * 1.1, card_y + 3.62, 1.05, 0.34, num, size=17, color=CORAL if i < 2 else INK, bold=True, font=FONT_NUM)
    add_text(s, card_x + 0.38 + i * 1.1, card_y + 4.0, 1.05, 0.26, lab, size=8.6, color=MUTED)
add_text(s, card_x + 0.38, card_y + 4.42, 3.3, 0.22, "真实 DeepSeek + 高德 · 2026-12-24", size=7.8, color=MUTED)
add_text(s, 9.15, 6.52, 3.1, 0.26, "模型提案  ·  程序验算  ·  证据可查  ·  用户决定", size=9.2, color="A9C5C3", align=PP_ALIGN.CENTER)

notes1 = "老师、同学好，我们是 Trip Agent 项目组。先给结论：我们做的不是一个会写攻略的聊天框，而是一个能核对来源、守住约束、支持局部修改的旅行规划智能体。接下来的几分钟，我们不讲功能清单，只回答三个问题：为什么做、凭什么可信、以及我们怎么证明它真的跑通。"

# =====================================================================
# 02 why
# =====================================================================
s = prs.slides.add_slide(BLANK); bg(s, CREAM)
kicker(s, "01 / WHY THIS PROBLEM")
title(s, "旅行规划不缺“会写攻略”的聊天框。\n缺的是一份敢信、能改的计划。", size=28.5, y=0.74, h=1.15, line=1.16)
add_text(s, 0.78, 2.0, 5.4, 0.32, "24 份问卷的困扰提及率", size=10.5, color=MUTED, bold=True)
stats = [("79.2%", "信息太散", "几个平台来回比价"), ("70.8%", "排行程费时", "时间与体力安排不合理"),
         ("66.7%", "预算容易超", "花多少钱心里没数"), ("62.5%", "临时改麻烦", "计划赶不上变化")]
for i, (num, lab, desc) in enumerate(stats):
    cx = 0.78 + (i % 2) * 2.72
    cy = 2.42 + (i // 2) * 1.42
    add_text(s, cx, cy, 2.45, 0.62, num, size=34, color=CORAL, bold=True, font=FONT_NUM, line=1.0)
    add_text(s, cx, cy + 0.57, 2.5, 0.28, lab, size=12.5, color=INK, bold=True)
    add_text(s, cx, cy + 0.88, 2.5, 0.3, desc, size=9.8, color=MUTED)
add_text(s, 0.78, 5.42, 5.25, 0.32, "便利样本、可多选，不是人群占比。", size=8.2, color=MUTED)
add_text(s, 0.78, 5.8, 5.2, 0.32, "数据源：团队需求调研原始材料。", size=8.2, color=MUTED)

# dark right panel
rect(s, 6.38, 1.78, 6.2, 4.55, fill=INK, radius=0.045)
add_text(s, 6.78, 2.05, 5.45, 0.34, "LLM 直接写攻略的四道坎", size=16, color=CREAM, bold=True)
add_text(s, 6.78, 2.42, 5.3, 0.26, "不是模型不够聪明，而是旅行这件事不允许‘差不多’。", size=9.5, color="9FB9B8")
gaps = [
    ("01", "会编", "地点、设施、开放时间没有来源，写得越顺越像真的。"),
    ("02", "算不清", "时间、接驳、预算、闭馆彼此牵连，一次 prompt 难以算全。"),
    ("03", "改不动", "只想改一天，整篇重写会破坏用户已经确定的部分。"),
    ("04", "不敢信", "估算容易冒充实时价格，用户无法判断哪句能信。"),
]
for i, (no, head, body) in enumerate(gaps):
    yy = 2.92 + i * 0.8
    add_text(s, 6.78, yy, 0.42, 0.32, no, size=11, color="E7A487", bold=True, font=FONT_MONO)
    add_text(s, 7.26, yy - 0.02, 1.25, 0.32, head, size=13.5, color=CREAM, bold=True)
    add_text(s, 8.43, yy - 0.01, 3.78, 0.42, body, size=10.3, color="B8CDCB", line=1.2)
add_text(s, 0.8, 6.48, 11.75, 0.36, [[("所以我们把问题定义成：", {"c": MUTED, "b": True}), ("如何让 AI 的旅行方案，", {"c": INK, "b": True}), ("可核对、可约束、可修改", {"c": CORAL, "b": True}), ("？", {"c": INK, "b": True})]], size=14.5)
slide_number(s, 2)
notes2 = "先看用户为什么需要它。24 份便利问卷里，信息太散、排行程费时、预算易超、临时改麻烦，是最集中的四个困扰；这些是提及率，不是人群占比。更关键的是，大模型直接写攻略有四个结构性缺口：会编、算不清、改不动、不敢信。所以我们没有把目标设成‘生成更像攻略’，而是设成‘让方案可核对、可约束、可修改’。这就是整个系统的设计起点。"

# =====================================================================
# 03 from sentence to plan
# =====================================================================
s = prs.slides.add_slide(BLANK); bg(s, CREAM)
kicker(s, "02 / FROM SENTENCE TO PLAN")
title(s, "一句话，到一份能继续改的行程", size=29.5)
steps = [
    ("01", "说人话", "一句话 / 表单：出发地、目的地、日期、人数、预算、偏好。"),
    ("02", "先听懂", "本地规则解析日期、预算、人数；缺省假设在结果页明示，不额外调模型。"),
    ("03", "排行程", "多智能体并行研究，真实工具取数；Planner 合并成逐日草案。"),
    ("04", "做核对", "时间、预算、接驳、闭馆、天气、来源逐项校验，不通过就带问题返工。"),
    ("05", "交给人", "保护日期、看字段级差异、应用或撤销；证据始终可点开。"),
]
for i, (no, head, body) in enumerate(steps):
    yy = 1.82 + i * 0.86
    add_text(s, 0.8, yy, 0.45, 0.34, no, size=13, color=CORAL if i < 4 else MINT, bold=True, font=FONT_NUM)
    add_text(s, 1.28, yy - 0.02, 1.15, 0.34, head, size=15, color=INK, bold=True)
    add_text(s, 2.48, yy + 0.01, 3.68, 0.6, body, size=10.2, color=MUTED, line=1.28)
    if i < 4:
        line(s, 0.98, yy + 0.4, 0.98, yy + 0.8, color="D8CEBC", width=0.9)
add_text(s, 0.8, 6.0, 5.2, 0.36, [[("入口很轻，后面的证据、校验与工作台很重。", {"b": True, "c": INK})]], size=13.5)
pill(s, 0.8, 6.48, 2.72, 0.33, "本地解析：0 次额外模型调用", fill=MINT_SOFT, color=MINT, size=9.2)
# screenshot
picture(s, REPORT_FIG / "01_一句话体验页.png", 6.42, 1.5, 6.22, border=LINE, radius=0.035)
add_text(s, 6.42, 5.65, 6.22, 0.28, "真实页面：一句话体验页（2026-12-24）", size=8.8, color=MUTED)
add_text(s, 6.42, 6.08, 6.22, 0.52, "“我想从上海去成都玩 3 天，2 个人，预算 5000，喜欢美食和博物馆。”\n—— 说人话，也能得到结构化、可核对的行程。", size=10.2, color=MUTED, line=1.35)
slide_number(s, 3)
notes3 = "用户看到的第一步很轻：可以填一句话，也可以填表单。一句话在浏览器本地解析，缺省日期、人数、预算都会明示，不多花一次模型调用。第二步开始才是系统真正的工作：并行研究、规划、核对。点进完整工作台之后，它可以继续保护日期、局部修改、看差异、撤销。我们想强调的是：入口轻，并不等于背后轻；轻的是交互，重的是证据和校验。接下来直接看一次真实运行。"

# =====================================================================
# 04 demo dark
# =====================================================================
s = prs.slides.add_slide(BLANK); bg(s, INK)
kicker(s, "03 / REAL RUN", dark=True)
title(s, "真跑一趟：上海 → 杭州，2 天 2 人，预算 ¥3,000", size=28, color=CREAM)
metrics = [("13.5s", "端到端耗时", "8 次模型调用 · 1 次传输重试", "F2C879"),
           ("¥1,261", "全程费用估算", "预算使用 42.0% · 剩余 ¥1,739", "F0B28F"),
           ("4 处", "真实景点", "全部唯一 · 高德实景图 12 张", "8FD4C5"),
           ("6 / 4", "高德 search / walk", "另有 transit 2 · geocode 2", "E9DFC8")]
for i, (num, lab, note, col) in enumerate(metrics):
    cx = 0.8 + (i % 2) * 2.5
    cy = 1.82 + (i // 2) * 1.55
    add_text(s, cx, cy, 2.3, 0.62, num, size=34, color=col, bold=True, font=FONT_NUM, line=1.0)
    add_text(s, cx, cy + 0.58, 2.35, 0.3, lab, size=11.5, color=CREAM, bold=True)
    add_text(s, cx, cy + 0.89, 2.35, 0.34, note, size=9.2, color="91AAAB")
add_text(s, 0.82, 5.0, 4.5, 0.9, "“不仅排出来，还把算得清、从哪来、哪里不确定，一起交出来。”", size=17, color=CREAM, bold=True, line=1.35)
add_text(s, 0.82, 6.12, 4.55, 0.62, "真实 DeepSeek + 高德调用；单次观测，不代表平均延迟或成功率。\n图中黄色提示是系统主动暴露的待核实项。", size=9.0, color="91AAAB", line=1.45)
picture(s, REPORT_FIG / "02_上海杭州工作台.png", 5.65, 1.42, 6.98, border="3B5A61", radius=0.03)
slide_number(s, 4, dark=True)
notes4 = "这是 12 月 24 日真实跑出来的一条：上海到杭州，2 天 2 人，预算 3000。13.5 秒，8 次模型调用，4 个真实景点，12 张高德实景照片；估算 1261，预算使用 42%。大家看页面：绿色是通过项，黄色是提醒项——票价开放情况待核实、步行时间不足、去程接驳要求。通过，不等于所有信息都是实时事实；提示，也不等于失败。它只是把用户真正要复核的地方，提前摆出来。"

# =====================================================================
# 05 evidence
# =====================================================================
s = prs.slides.add_slide(BLANK); bg(s, CREAM)
kicker(s, "04 / EVIDENCE CHAIN")
title(s, "真实不是形容词：每一条都能点开核对", size=29.5)
add_text(s, 0.8, 1.64, 5.25, 0.32, "同一行程的“当天真实地点、简介与来源”", size=10.2, color=MUTED, bold=True)
ev = [("01", "来源可点", "高德地点页、定位、来源标注；小红书只给搜索入口。"),
      ("02", "事实可读", "评分、类型、地址、电话、参考营业时间，逐项陈列。"),
      ("03", "照片可核", "只接受高德域 https 实景图，每地点最多 3 张。"),
      ("04", "边界可说明", "高德不返回票价/房态/库存；估算就写未核验。")]
for i, (no, head, body) in enumerate(ev):
    yy = 2.1 + i * 1.0
    add_text(s, 0.8, yy, 0.44, 0.34, no, size=12, color=CORAL, bold=True, font=FONT_NUM)
    add_text(s, 1.28, yy - 0.02, 1.5, 0.34, head, size=15, color=INK, bold=True)
    add_text(s, 2.82, yy + 0.01, 3.34, 0.58, body, size=10.3, color=MUTED, line=1.3)
add_text(s, 0.82, 6.25, 4.95, 0.56, "不能核验的，就写“未核验”——这是功能，不是免责声明。", size=13.4, color=CORAL, bold=True, line=1.3)
picture(s, REPORT_FIG / "03_来源与实景.png", 6.28, 1.42, 6.35, border=LINE, radius=0.03)
add_text(s, 6.28, 6.4, 6.35, 0.28, "清河坊 4.7/5、吴山 4.6/5 · 12 张高德实景图 · 来源核对 2026-12-24 22:59:14", size=8.4, color=MUTED)
slide_number(s, 5)
notes5 = "很多人问：怎么证明这些地点不是模型编的？答案就在这张来源卡里。点开每个地点，有高德地点页、定位、评分、地址、电话、参考营业时间，还有高德实景照片；照片只从高德域名加载。同一张卡上也写清楚：高德不返回票价、房态、库存，活动费用仍是估算，营业时间以现场为准。我们把真实拆成可验收的事：来源、时间、可点、可复核。不能核验的，就明确写未核验。"

# =====================================================================
# 06 architecture
# =====================================================================
s = prs.slides.add_slide(BLANK); bg(s, CREAM)
kicker(s, "05 / ARCHITECTURE")
title(s, "Agent 在哪里：七个角色，一次有边界的协作", size=28.5)
pill(s, 10.65, 0.88, 1.94, 0.34, "4 类专业角色", fill=MINT_SOFT, color=MINT, size=9.2)
picture(s, SHOTS / "00_系统架构图.png", 1.43, 1.37, 10.47)
add_text(s, 1.43, 6.82, 10.47, 0.22, "Supervisor 调度需求与审查；4 个 specialist 并行研究；Planner 合并成稿；校验/审查不通过才返工。", size=8.4, color=MUTED)
slide_number(s, 6)
notes6 = "这张图是我们的底层。上面的 Supervisor 负责需求分析、核对覆盖、分派角色；下面是四个专业角色——景点、美食、住宿、交通，各自有自己的工具和数据；Planner 把它们合并成逐日草案；再经过商户交通落位、规则和独立审查；不通过就带着具体问题返工。右边强调真实数据来源：高德、OSM/DBpedia、天气、官方票价、可选铁路航班；还有可选的 SQLite 记忆。七个角色不是摆设，它们分别负责不同类型的问题；但整个过程是有边界的，不是无限自治。"

# =====================================================================
# 07 collaboration
# =====================================================================
s = prs.slides.add_slide(BLANK); bg(s, INK)
kicker(s, "06 / COLLABORATION & BOUNDED AUTONOMY", dark=True)
title(s, "不是一次 prompt：先分工，再合并，独立审查", size=28.5, color=CREAM)
flow = [("01", "需求与范围", "提炼 1–3 项关键约束\n核对候选覆盖"), ("02", "并行研究", "景点 / 美食 / 住宿 / 交通\n各自带工具与证据"),
        ("03", "规划与落位", "Planner 合并成稿\n匹配商户、交通与步行"), ("04", "独立审查", "规则、预算、天气、闭馆\n来源、去重、模型复审"),
        ("05", "通过 / 返工", "带具体问题回 Planner\n通常 2 份；复杂修复至多 3 份")]
for i, (no, head, body) in enumerate(flow):
    xx = 0.78 + i * 2.42
    rect(s, xx, 1.78, 2.24, 1.68, fill=INK_2, line="2C4B53", radius=0.06)
    add_text(s, xx + 0.2, 1.95, 0.4, 0.3, no, size=11, color="E7A487" if i < 4 else "8FD4C5", bold=True, font=FONT_MONO)
    add_text(s, xx + 0.2, 2.28, 1.95, 0.34, head, size=14.5, color=CREAM, bold=True)
    add_text(s, xx + 0.2, 2.69, 1.92, 0.62, body, size=9.1, color="AFC6C5", line=1.35)
    if i < 4:
        add_text(s, xx + 2.25, 2.37, 0.25, 0.3, "→", size=14, color="E7A487", bold=True)
add_text(s, 0.78, 3.72, 11.8, 0.34, "↺  返工只改问题所在：把具体错误、旧草案与约束带回 planner；不是整篇重写，也不是无限循环。", size=10.6, color="E9DFC8")

# bottom two cards
rect(s, 0.78, 4.32, 5.72, 2.25, fill=INK_2, line="2C4B53", radius=0.05)
add_text(s, 1.05, 4.54, 5.2, 0.3, "为什么多角色", size=15, color="F2C879", bold=True)
add_text(s, 1.05, 4.95, 5.13, 1.35, "• 各自使用合适的工具与数据，不把一切都塞给一个超级 prompt。\n• 审查者独立于生成者，不为“自己写的”方案背书。\n• 规则、天气、场馆、模型审查分层负责，定位问题更快。", size=10.3, color="C7D9D7", line=1.55)
rect(s, 6.84, 4.32, 5.74, 2.25, fill=INK_2, line="2C4B53", radius=0.05)
add_text(s, 7.12, 4.54, 5.1, 0.3, "代价与取舍", size=15, color="F2C879", bold=True)
add_text(s, 7.12, 4.92, 2.1, 0.55, "8–10 次", size=28, color="8FD4C5", bold=True, font=FONT_NUM, line=1.0)
add_text(s, 9.25, 5.0, 2.9, 0.45, "模型调用 / 次真实规划", size=10.8, color=CREAM, bold=True)
add_text(s, 7.12, 5.55, 4.95, 0.62, "12–35 秒端到端：用更高的调用成本，换真实取证、可解释与可修复。", size=10.2, color="C7D9D7", line=1.45)
add_text(s, 7.12, 6.11, 4.95, 0.28, "修改时只调用相关角色，保护日期与费用上限先行。", size=9.0, color="91AAAB")
slide_number(s, 7, dark=True)
notes7 = "很多人会问：为什么不用一个 prompt 一次生成？因为旅行规划牵涉真实取证、算术、时间衔接和独立复核。我们把工作拆开，让专业角色各管一类问题，让审查者独立于生成者；出了问题能定位到是哪一层。代价是调用次数和延迟上升：一次真实规划通常 8 到 10 次模型调用、12 到 35 秒。我们愿意用这个成本，换可解释和可修复。返工也有边界：通常 2 份草案，明确的复杂可修复问题至多 3 份。"

# =====================================================================
# 08 guardrails
# =====================================================================
s = prs.slides.add_slide(BLANK); bg(s, CREAM)
kicker(s, "07 / GUARDRAILS")
title(s, "把“靠谱”写成代码：模型提案，程序验算", size=29.5)
add_text(s, 0.8, 1.62, 5.6, 0.3, "我们拦住的真实错误（及其修正）", size=10.5, color=MUTED, bold=True)
cases = [
    ("09:00–10:00 活动，09:30 又排午餐", "时间重叠：每餐按 60 分钟预留，活动与用餐都不得重叠。"),
    ("桂林 7 天：第 3、7 天都是桂林博物馆", "跨日去重：保留首次，后面必须换成“未使用”的候选。"),
    ("真实景点 + 虚构的“观景台”", "来源不串用：规范名 / 高德核验；虚构前后缀不借父景点来源。"),
    ("天气备选只写“室内科技馆”", "必须是本市真实室内场馆，核对类型、常规闭馆与公告。"),
    ("第 2 天首餐 09:30，但接驳要 100 分钟", "把首项活动/首餐顺延到车程 + 至少 45 分钟接驳之后。"),
]
for i, (bad, fix) in enumerate(cases):
    yy = 2.02 + i * 0.86
    pill(s, 0.8, yy + 0.02, 0.78, 0.27, "拦住", fill=CORAL_SOFT, color=CORAL, size=8.4)
    add_text(s, 1.72, yy - 0.03, 4.38, 0.3, bad, size=11.7, color=INK, bold=True)
    add_text(s, 1.72, yy + 0.3, 4.38, 0.46, fix, size=9.3, color=MUTED, line=1.25)
add_text(s, 0.8, 6.4, 5.4, 0.32, "也有不该拦的：裸“博物馆”可由高德解析；只拦“市中心/风情小镇”等空泛占位。", size=8.8, color=MUTED)
# right rules cards
add_text(s, 6.72, 1.62, 5.7, 0.3, "五层防线，各司其职", size=10.5, color=MUTED, bold=True)
rules = [("时间与到达", "重叠 · 跨午夜 · 往返方向/日期 · 接驳留时", "F2C879"),
         ("预算", "分项 ≤ 预算 · 目标 70–100% · 摘要与分项一致", "F0B28F"),
         ("地点与来源", "真实候选 · 规范名/别名 · 去重 · 高德核验", "8FD4C5"),
         ("天气与闭馆", "逐日影响 · 室内类型 · 常规/公告闭馆", "F2C879"),
         ("交互与修改", "保护日期 · 字段差异 · 应用/撤销 · 多标签冲突", "F0B28F")]
for i, (head, body, col) in enumerate(rules):
    yy = 2.0 + i * 0.72
    rect(s, 6.72, yy, 5.78, 0.62, fill=WHITE, line="E3DCCD", radius=0.12)
    rect(s, 6.72, yy + 0.13, 0.06, 0.36, fill=col, radius=0.5)
    add_text(s, 6.98, yy + 0.12, 1.32, 0.32, head, size=11.5, color=INK, bold=True)
    add_text(s, 8.35, yy + 0.14, 4.0, 0.3, body, size=9.2, color=MUTED)
rect(s, 6.72, 5.72, 5.78, 0.88, fill=INK, radius=0.08)
add_text(s, 6.98, 5.88, 5.35, 0.34, "216 项 Python  +  10 项 Node  +  4 组前端场景", size=12.5, color=CREAM, bold=True)
add_text(s, 6.98, 6.27, 5.35, 0.26, "规则测试用 mock 验证；不把测试通过率当成模型效果评测。", size=8.7, color="A9C5C3")
slide_number(s, 8)
notes8 = "这是我觉得最能说明我们‘把靠谱写进代码’的一页。左边都是真实运行里出现过的错误：时间重叠、桂林 7 天重复博物馆、真景点加虚构观景台、天气备选写‘室内科技馆’、接驳赶不上。程序会确定性拦住，并给出可执行的修复指令，而不是一句笼统的失败。右边是五层防线；底下的 216 项 Python、10 项 Node、4 组前端场景，大多就是围绕这些防线写的。同时我们也不一棒子打死真实去处：裸写‘博物馆’可以被高德解析为具体博物馆，只拦市中心、风情小镇这类空泛占位。"

# =====================================================================
# 09 data & boundary
# =====================================================================
s = prs.slides.add_slide(BLANK); bg(s, CREAM)
kicker(s, "08 / REAL DATA & BOUNDARY")
title(s, "真实数据底座：从模型记忆，到可点开的事实", size=28.5)
picture(s, REPORT_FIG / "04_高德路线地图.png", 0.78, 1.62, 6.55, border=LINE, radius=0.03)
add_text(s, 0.8, 6.36, 6.5, 0.28, "高德底图 + 实际步行道路 · 0.92 km / 13 min · 2026-12-24 真实运行", size=8.7, color=MUTED)
sources = [
    ("高德地图", "景点 / 酒店 / 餐厅；评分、照片、营业、步行、底图、跨城参考价。"),
    ("OSM / Photon / DBpedia", "无高德时的全球真实地点、坐标与事实型简介。"),
    ("官方票价", "熊猫基地、武侯祠等官网公布价；只有有效且一致的才计入。"),
    ("Open-Meteo / 铁路参考", "逐日天气与影响提示；跨城参考价不等于可售车次。"),
]
for i, (head, body) in enumerate(sources):
    yy = 1.72 + i * 1.02
    rect(s, 7.72, yy, 4.82, 0.86, fill=WHITE, line="E3DCCD", radius=0.1)
    add_text(s, 7.94, yy + 0.11, 4.35, 0.28, head, size=11.6, color=INK, bold=True)
    add_text(s, 7.94, yy + 0.4, 4.35, 0.42, body, size=8.9, color=MUTED, line=1.25)
rect(s, 7.72, 5.9, 4.82, 0.89, fill=CORAL_SOFT, radius=0.08)
add_text(s, 7.94, 6.02, 4.4, 0.27, "边界要说清：这不是实时交易", size=10.8, color=CORAL, bold=True)
add_text(s, 7.94, 6.32, 4.42, 0.4, "没有真实票价 / 房态 / 库存 / 余票与预订；跨城为参考价，小红书仅搜索外链。", size=8.6, color="7D4B3C", line=1.25)
add_text(s, 0.82, 6.86, 11.6, 0.24, "有来源 ≠ 当前一定开放 / 有票 / 可订；所以把边界写在卡片上，而不是藏在免责声明里。", size=8.4, color=MUTED)
slide_number(s, 9)
notes9 = "真实数据不是只在高德里查个名字。我们的底座分四层：高德提供地点、评分、照片、步行、底图和参考价；OSM、Photon、DBpedia 在没有高德时补全球地点；官方票价只取官网公布且与预算一致的；天气来自 Open-Meteo，跨城铁路/航班可接供应商参考价。左边这张图是高德真实底图，按实际步行道路画了 0.92 公里、13 分钟。但也必须说清边界：没有实时票价、房态、库存、余票和预订；跨城是参考价，小红书只给搜索链接。有来源，不等于当前一定开放或有票。"

# =====================================================================
# 10 validation dark
# =====================================================================
s = prs.slides.add_slide(BLANK); bg(s, INK)
kicker(s, "09 / EVIDENCE OF WORKING", dark=True)
title(s, "怎么证明？216 项测试，6 次真实运行，一条诚实边界", size=26.5, color=CREAM)
nums = [("216", "Python 测试", "14 个模块 · 8.96 秒复跑"), ("10", "Node 解析", "另 4 组前端场景"), ("6", "真实运行", "4 条 12-23 + 2 条 12-24"), ("8–10", "模型调用/次", "端到端 12–35 秒")]
for i, (num, lab, note) in enumerate(nums):
    xx = 0.8 + i * 2.86
    add_text(s, xx, 1.62, 2.5, 0.56, num, size=31, color=["F0B28F", "F2C879", "8FD4C5", "E9DFC8"][i], bold=True, font=FONT_NUM, line=1.0)
    add_text(s, xx, 2.15, 2.6, 0.28, lab, size=10.8, color=CREAM, bold=True)
    add_text(s, xx, 2.45, 2.62, 0.26, note, size=8.4, color="91AAAB")
# table
cols = [0.8, 1.58, 5.28, 5.9, 6.95]
widths = [0.7, 3.55, 0.45, 0.8, 5.55]
headers = ["日期", "路线（人数 / 预算）", "天", "耗时", "结果（活动 / 费用 / 备注）"]
for x, head in zip(cols, headers):
    add_text(s, x, 2.88, widths[cols.index(x)], 0.26, head, size=8.8, color="8FD4C5", bold=True)
line(s, 0.8, 3.16, 12.6, 3.16, color="34525A", width=0.8)
rows = [
    ("12-23", "上海 → 成都（2 人 / ¥5,000）", "3", "16.3s", "7 / 7 唯一 · 估算 ¥4,556"),
    ("12-23", "广州 → 桂林（2 人 / ¥6,000）", "7", "28.9s", "14 / 14 唯一 · 估算 ¥4,916"),
    ("12-23", "上海 → 阳朔（2 人 / ¥3,000）", "3", "20.7s", "6 / 6 唯一 · 估算 ¥2,564"),
    ("12-23", "北京 → 西安（2 人 / ¥6,000）", "4", "15.6s*", "6 / 6 唯一；*首轮模型 JSON 失败，重发成功"),
    ("12-24", "上海 → 杭州（2 人 / ¥3,000）", "2", "13.5s", "4 / 4 唯一 · 12 张照片 · 估算 ¥1,261"),
    ("12-24", "广州 → 成都（2 人 / ¥5,000）", "3", "12.3s", "7 / 7 唯一 · 避开闭馆 · 估算 ¥4,738"),
]
for i, row in enumerate(rows):
    yy = 3.29 + i * 0.48
    if i % 2 == 0:
        rect(s, 0.8, yy - 0.05, 11.8, 0.43, fill="16323C", radius=0.03)
    for j, (x, val) in enumerate(zip(cols, row)):
        w = widths[j]
        add_text(s, x, yy + 0.01, w, 0.32, val, size=9.6 if j != 4 else 9.0, color=CREAM if j == 1 else ("E9DFC8" if j == 4 else "B8CDCB"), bold=(j == 1))
add_text(s, 0.8, 6.36, 11.8, 0.42, "自动测试用 mock 验证规则，不代表模型推荐准确率；真实样本仅 6 条，不代表成功率或平均延迟。高德单次 search 6–16、walk 3–16。", size=8.7, color="91AAAB", line=1.35)
slide_number(s, 10, dark=True)
notes10 = "怎么证明它真的能跑？三个层次：216 项 Python 测试，14 个模块；10 项 Node 解析和 4 组前端场景；再加 6 次真实 DeepSeek + 高德运行。四条是 12 月 23 日的跨城矩阵，两条是 12 月 24 日的最新复跑。table里能看到耗时、活动是否唯一、估算费用。我们不藏失败：北京到西安首轮模型返回了非法 JSON，同一个请求重发就成功了；这是模型波动。最后必须强调：自动测试用 mock 验规则，真实样本只有 6 条，不能宣称成功率、准确率或平均延迟。这也是我们愿意主动讲的边界。"

# =====================================================================
# 11 what we care
# =====================================================================
s = prs.slides.add_slide(BLANK); bg(s, CREAM)
kicker(s, "10 / WHAT WE ACTUALLY CARE ABOUT")
title(s, "我们真正花力气的地方：让 AI 的“不确定”可见、可控", size=27.5)
care = [
    ("01", "不编", "Provenance first", "地点、来源、证据链优先；无法核验就标“未核验”；“博物馆”可接受，“市中心/风情小镇”不行。"),
    ("02", "不装", "Calibrated honesty", "高德给真实地点，不给实时票价/房态；天气备选必须真实；估算不冒充报价。"),
    ("03", "不夺权", "Human in the loop", "保护日期、先预览后应用、可撤销、多标签冲突提示；用户是最后拍板的人。"),
    ("04", "不堆功能", "Tradeoff", "接受 8–10 次调用换可解释；有界返工；合理 warning 不硬失败；真实数据优先于“万能”。"),
]
for i, (no, head, en, body) in enumerate(care):
    xx = 0.78 + (i % 2) * 5.95
    yy = 1.62 + (i // 2) * 2.32
    rect(s, xx, yy, 5.74, 2.08, fill=WHITE, line="E2DACA", radius=0.045)
    add_text(s, xx + 0.28, yy + 0.2, 0.45, 0.4, no, size=13, color=CORAL if i != 2 else GOLD, bold=True, font=FONT_NUM)
    add_text(s, xx + 0.82, yy + 0.18, 1.4, 0.36, head, size=20, color=INK, bold=True)
    add_text(s, xx + 2.1, yy + 0.27, 3.4, 0.26, en, size=8.6, color=MUTED, bold=True, font=FONT_LABEL)
    add_text(s, xx + 0.28, yy + 0.76, 5.15, 1.12, body, size=10.9, color=INK, line=1.5)
add_text(s, 0.8, 6.46, 11.6, 0.36, "可信不是一个功能，是一组反复取舍之后的系统属性。", size=15, color=CORAL, bold=True)
slide_number(s, 11)
notes11 = "如果只讲技术，容易变成功能清单。这一页是我们真正关心的事。第一，不编：来源和证据优先，不能核验就标未核验；第二，不装：高德给真实地点，但别把估算说成实时报价；第三，不夺权：保护日期、先看差异再应用、可撤销、多标签冲突提示，最后拍板的是人；第四，不堆功能：我们接受多几次模型调用、十几到三十几秒的延迟，换可解释和可修复，而不是追求‘什么都能答’。这也是我们从一轮轮真实问题里学到的：可信不是一个功能，是一组取舍之后的系统属性。"

# =====================================================================
# 12 closing
# =====================================================================
s = prs.slides.add_slide(BLANK); bg(s, INK)
kicker(s, "11 / BOUNDARIES & NEXT", dark=True)
title(s, "成熟，但不装作无所不能", size=30, color=CREAM)
add_text(s, 0.8, 1.65, 5.4, 0.3, "已经做到", size=12, color="8FD4C5", bold=True)
done = ["多智能体协作 + 真实高德/OSM + 来源证据链", "生成、核对、保护日期、差异预览、撤销闭环", "216 项 Python + 10 项 Node + 6 条真实运行", "把“未核验”和边界明确写进界面与导出"]
for i, d in enumerate(done):
    yy = 2.06 + i * 0.56
    add_text(s, 0.84, yy, 0.24, 0.3, "✓", size=12, color="8FD4C5", bold=True)
    add_text(s, 1.18, yy, 5.05, 0.42, d, size=11.0, color="D7E5E2")
add_text(s, 7.15, 1.65, 5.2, 0.3, "仍不做 / 待解决", size=12, color="F0B28F", bold=True)
todo = ["实时票价 / 房态 / 库存 / 余票与预订", "同景区父子条目合并（西湖/湖滨、芦笛岩/景区）", "模型偶发一次非法 JSON；本地单用户、无登录", "海外开放数据覆盖不均、高德 QPS 限制"]
for i, d in enumerate(todo):
    yy = 2.06 + i * 0.56
    add_text(s, 7.18, yy, 0.24, 0.3, "—", size=12, color="F0B28F", bold=True)
    add_text(s, 7.52, yy, 4.95, 0.42, d, size=10.8, color="D7E5E2")
line(s, 0.8, 4.7, 12.52, 4.7, color="31545C", width=0.8)
add_text(s, 0.8, 4.84, 11.8, 1.0, [
    [("让模型提方案，", {"c": CREAM}), ("让系统守底线，", {"c": "F0B28F"})],
    [("让证据说话，", {"c": "F2C879"}), ("让人来决定。", {"c": "8FD4C5"})],
], size=27, color=CREAM, bold=True, line=1.28)
add_text(s, 0.82, 6.2, 5.6, 0.3, "谢谢  ·  Q&A", size=16, color=CREAM, bold=True)
add_text(s, 7.1, 6.24, 5.4, 0.28, "github.com/Jolyndra/trip-agent  ·  main@31c8ad7", size=8.8, color="91AAAB", align=PP_ALIGN.RIGHT, font=FONT_LABEL)
add_text(s, 0.82, 6.82, 11.7, 0.26, "TRIP AGENT 项目组：李明轩 · 范连璟 · 李沛瑶 · 封立洋 · 陈泽深", size=8.6, color="789394", font=FONT_LABEL)
notes12 = "最后说边界。已经做到的是：多智能体、真实数据与证据链、生成到修改的闭环、自动测试和真实运行；没做到的是实时票价/房态/库存/预订、同景区父子条目合并、模型偶发的非法 JSON、本地单用户和海外覆盖。我们不想装作无所不能。如果只留一句话，那就是：让模型提方案，让系统守底线，让证据说话，让人来决定。谢谢大家，欢迎提问。"

NOTES = [
    ("封面", "0:00–0:25", notes1),
    ("为什么做", "0:25–1:15", notes2),
    ("从一句话到行程", "1:15–2:05", notes3),
    ("真实运行：上海→杭州", "2:05–3:05", notes4),
    ("证据链：来源与实景", "3:05–3:55", notes5),
    ("系统架构", "3:55–4:45", notes6),
    ("协作与有界返工", "4:45–5:35", notes7),
    ("规则与防线", "5:35–6:20", notes8),
    ("真实数据与边界", "6:20–7:00", notes9),
    ("验证结果", "7:00–7:45", notes10),
    ("我们关心什么", "7:45–8:30", notes11),
    ("边界、收束与 Q&A", "8:30–9:00", notes12),
]
for slide, (_, _, note) in zip(prs.slides, NOTES):
    slide.notes_slide.notes_text_frame.text = note

out_pptx = ROOT / "TripAgent_一句话旅行_展示.pptx"
prs.save(out_pptx)

# ----- speaker notes markdown -----
lines = [
    "# Trip Agent · 智旅汇 演示讲稿（12 页 · 约 8 分钟）",
    "",
    "> 配套：`TripAgent_一句话旅行_展示.pptx` / `.pdf`。讲稿已写入 PPT 备注页。",
    "> 建议总时长 7–8 分钟；若只有 5 分钟，优先保留第 1、4、5、6、8、10、12 页，第 2/3/7/9/11 页各用一句话带过。",
    "",
    "## 演示前 10 分钟检查",
    "",
    "- 启动 `TripAgent_本地可运行版\\启动TripAgent.cmd`，打开 `http://127.0.0.1:8765/api/health`，确认 `ready=true`、`amap=configured`、`workflow=langgraph`。",
    "- 主选输入（已在最新 `31c8ad7` 上真实跑通，13.5 秒）：`上海 → 杭州，2027-01-05 至 2027-01-06，2 天，2 人，预算 3000，自然风光/美食/慢节奏，不想早起`。",
    "- 备用输入（12.3 秒，3 天）：`广州 → 成都，2027-01-12 至 2027-01-14，3 天，2 人，预算 5000，美食/博物馆/慢节奏，想看博物馆也想吃本地菜`。",
    "- 提前打开一份已生成好的行程；准备截图/本 PDF/旧视频作为断网兜底；现场不要把 `.trip-agent` 目录、Key、日志投出去。",
    "- 讲稿里的数字都来自 2026-12-24 的 `main@31c8ad7` 复测或 12-23 的真实矩阵；单次耗时不是平均值。",
    "",
    "## 逐页讲稿",
    "",
]
for i, (name, timing, note) in enumerate(NOTES, 1):
    lines += [f"### {i:02d}｜{name}（{timing}）", "", note, "", "---", ""]
lines += [
    "## 可能被问到的问题（一句话备用）",
    "",
    "- **“智能体体现在哪？”** 角色分工 + 工具调用 + 独立审查 + 有界返工 + 记忆 + 人机确认，不是一次 prompt。",
    "- **“是不是套壳大模型？”** 模型提方案；时间/预算/重复/闭馆/来源由程序确定性校验，不通过就带问题重写。",
    "- **“效果怎么评估？”** 216 项 Python + 10 项 Node + 4 组前端场景；6 条真实 Key 冒烟；样本有限，不宣称准确率或成功率。",
    "- **“为什么不做实时订票？”** 真实票价/库存需授权与采购；未接入就明确标未核验，不用假数据充数。",
    "- **“同景区父子条目怎么办？”** 当前按真实高德 ID/规范名去重，芦笛岩/芦笛景区可能同时出现；下一步在候选入池时合并同景区条目。",
    "- **“为什么有时要 30 秒？”** 8–10 次模型调用、真实工具取证、审查与返工；有界预算；修改只调用相关角色。",
    "- **“密钥/隐私？”** 服务只监听本机，密钥在仓库外，记忆默认关闭、可清空和撤销；公开部署需要认证和限流。",
    "",
]
(ROOT / "演示讲稿_逐页.md").write_text("\n".join(lines), encoding="utf-8")
print(out_pptx)
