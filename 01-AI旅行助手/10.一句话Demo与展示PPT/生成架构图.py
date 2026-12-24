"""Draw the Trip Agent multi-agent architecture figure for report and slides."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "截图_20261224" / "00_系统架构图.png"

W, H = 2400, 1280
BG = "#F7F4EC"; INK = "#10262F"; CREAM = "#F7F4EC"; WHITE = "#FFFFFF"
CORAL = "#D95F3B"; GOLD = "#D9A441"; MINT = "#2F9F8B"; MINT_L = "#DDF0EA"
CORAL_L = "#F7E3D8"; LINE = "#D8D0BF"; MUTED = "#657A7C"

def font(size, bold=False):
    return ImageFont.truetype("C:/Windows/Fonts/msyhbd.ttc" if bold else "C:/Windows/Fonts/msyh.ttc", size)

img = Image.new("RGB", (W, H), BG)
d = ImageDraw.Draw(img)

def card(x, y, w, h, fill=WHITE, outline=LINE, radius=26, width=2):
    d.rounded_rectangle((x, y, x + w, y + h), radius=radius, fill=fill, outline=outline, width=width)

def box(x, y, w, h, title, subs=(), *, fill=WHITE, title_color=INK, sub_color=MUTED, title_size=42, sub_size=32, accent=None, outline=LINE):
    card(x, y, w, h, fill=fill, outline=outline)
    if accent:
        d.rounded_rectangle((x, y + 24, x + 8, y + h - 24), radius=5, fill=accent)
    f1, f2 = font(title_size, True), font(sub_size, False)
    lines = [(title, f1, title_color)] + [(s, f2, sub_color) for s in subs]
    gap = 10
    total = sum(f.size for _, f, _ in lines) + gap * (len(lines) - 1)
    yy = y + (h - total) / 2 - 3
    for text, f, color in lines:
        d.text((x + w / 2, yy), text, font=f, fill=color, anchor="ma")
        yy += f.size + gap

def arrow(points, color=CORAL, width=5, head=17, dash=False):
    for (x1, y1), (x2, y2) in zip(points, points[1:]):
        if dash:
            import math
            dx, dy = x2 - x1, y2 - y1
            length = math.hypot(dx, dy)
            n = max(1, int(length // 24))
            for i in range(n):
                if i % 2 == 0:
                    a = i / n; b = min(1, (i + 1) / n)
                    d.line((x1 + dx * a, y1 + dy * a, x1 + dx * b, y1 + dy * b), fill=color, width=width)
        else:
            d.line((x1, y1, x2, y2), fill=color, width=width)
    (x1, y1), (x2, y2) = points[-2], points[-1]
    import math
    ang = math.atan2(y2 - y1, x2 - x1)
    a1 = ang + math.radians(150); a2 = ang - math.radians(150)
    d.polygon([(x2, y2), (x2 + head * math.cos(a1), y2 + head * math.sin(a1)), (x2 + head * math.cos(a2), y2 + head * math.sin(a2))], fill=color)

d.text((70, 34), "TRIP AGENT / MULTI-AGENT SYSTEM MAP", font=font(24, True), fill=MUTED)
d.text((2330, 34), "main @ 31c8ad7", font=font(24, True), fill=MUTED, anchor="ra")

# left column
box(70, 96, 460, 182, "用户输入", ["一句话 / 表单 / 修改指令"], fill=WHITE, accent=CORAL, title_size=46, sub_size=30)
box(70, 332, 460, 238, "用户控制", ["保护日期 · 差异预览", "应用 / 撤销 · 多标签冲突"], fill=WHITE, accent=GOLD, title_size=46, sub_size=30)
box(70, 648, 460, 282, "设计原则", ["模型提案 · 程序验算", "证据可查 · 用户决定"], fill=INK, title_color=CREAM, sub_color="#E9D8B3", title_size=48, sub_size=32, outline=INK)

# supervisor
box(650, 96, 1000, 150, "Supervisor · 需求分析与调度", ["解析需求 · 核对候选覆盖 · 分派角色 · 汇总专业建议"], fill=INK, title_color=CREAM, sub_color="#A9D9CE", title_size=46, sub_size=32, outline=INK)

# specialists
specs = [("景点", "证据 · 票价"), ("美食", "口味 · 预算"), ("住宿", "路线 · 偏好"), ("交通", "班次 · 接驳")]
xs = [650, 885, 1120, 1355]
for (title, sub), x in zip(specs, xs):
    box(x, 305, 215, 142, title, [sub], fill=WHITE, title_size=42, sub_size=27, accent=MINT)
    arrow([(1095 + (x + 107 - 1095) * 0.40, 249), (x + 107, 301)], color="#6E9D96", width=4, head=14)

# planner
box(650, 525, 920, 120, "Planner · 合并草案并逐日规划", ["按候选、天数、预算与偏好生成；同一景点全程只排一次"], fill=MINT_L, title_size=42, sub_size=31, accent=MINT)
for x in xs:
    arrow([(x + 107, 450), (x + 107, 522)], color="#6E9D96", width=4, head=14)

# resolve / validate
box(650, 698, 430, 122, "商户与交通落位", ["餐厅 / 酒店匹配", "步行接驳 · 参考票价"], fill=WHITE, title_size=36, sub_size=29, accent=GOLD)
box(1135, 698, 435, 122, "校验与独立审查", ["规则 · 预算 · 天气 · 闭馆", "来源 · 去重 · 模型审查"], fill=CORAL_L, title_size=36, sub_size=29, accent=CORAL)
arrow([(865, 648), (865, 695)], color=CORAL, width=4, head=14)
arrow([(1084, 759), (1131, 759)], color=CORAL, width=5, head=16)

# tools column
card(1735, 96, 595, 876, fill=WHITE, outline=LINE)
d.text((1780, 128), "工具与真实数据", font=font(42, True), fill=INK)
d.line((1780, 190, 2285, 190), fill=LINE, width=2)
tools = [
    ("高德：地点 · 照片 · 步行 · 底图", CORAL),
    ("OSM / DBpedia：全球地点", MINT),
    ("Open-Meteo：逐日天气", GOLD),
    ("官方票价 · 铁路/航班参考", CORAL),
    ("SQLite：旅行记忆", MINT),
]
yy = 236
for title, color in tools:
    d.ellipse((1784, yy + 12, 1802, yy + 30), fill=color)
    d.text((1820, yy), title, font=font(33, True), fill=INK)
    yy += 112
    if yy < 820:
        d.line((1780, yy - 34, 2285, yy - 34), fill="#EEE9DD", width=2)
d.text((1780, 838), "外部结果进入 evidence；", font=font(28), fill=MUTED)
d.text((1780, 878), "失败或缺失时明示降级，不伪造。", font=font(28), fill=MUTED)
arrow([(1731, 396), (1564, 376)], color="#6E9D96", width=4, head=15, dash=True)

# loop and pass
arrow([(1352, 823), (1352, 914), (1110, 914), (1110, 648)], color=GOLD, width=5, head=17)
d.text((690, 927), "不通过 → 带具体问题返工（有界）", font=font(30, True), fill="#9B6E1D")

# deliver strip
card(650, 1010, 920, 112, fill=INK, outline=INK)
d.text((1110, 1027), "通过 → 交付给用户", font=font(40, True), fill=CREAM, anchor="ma")
d.text((1110, 1076), "可核对行程 · 来源/照片 · 差异预览 · 应用 / 撤销 · 导出", font=font(27, False), fill="#B9DAD2", anchor="ma")
arrow([(1410, 823), (1410, 1006)], color=MINT, width=5, head=17)
d.text((1428, 920), "通过", font=font(30, True), fill=MINT)

arrow([(534, 190), (646, 170)], color=CORAL, width=5, head=17)
arrow([(534, 434), (646, 582)], color=GOLD, width=4, head=15, dash=True)

OUT.parent.mkdir(parents=True, exist_ok=True)
img.save(OUT)
print(OUT)
