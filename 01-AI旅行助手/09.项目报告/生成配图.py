"""Crop the latest real-UI screenshots into report-friendly focus areas."""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent
SRC = ROOT.parent / "10.一句话Demo与展示PPT" / "截图_20261224"
OUT = ROOT / "配图"
OUT.mkdir(exist_ok=True)
CROPS = {
    "01_一句话体验页.png": ("01_一句话体验页.png", (0, 0, 1440, 890)),
    "02_上海杭州工作台.png": ("02_行程工作台_上海杭州.png", (380, 88, 1396, 870)),
    "03_来源与实景.png": ("03_真实来源与高德实景.png", (382, 64, 1396, 840)),
    "04_高德路线地图.png": ("04_高德路线地图.png", (382, 182, 1396, 904)),
    "05_成都工作台.png": ("05_成都三日_博物馆与闭馆规避.png", (380, 88, 1396, 830)),
    "06_成都来源.png": ("06_成都来源卡.png", (382, 64, 1396, 820)),
}
for outname, (srcname, box) in CROPS.items():
    im = Image.open(SRC / srcname)
    im.crop(box).save(OUT / outname)
    print(outname, im.crop(box).size)
