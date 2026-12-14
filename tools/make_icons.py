# Рисует значки словарей: py tools/make_icons.py (из папки D:\Slovarik)
from PIL import Image, ImageDraw, ImageFont

FONT = r"C:\Windows\Fonts\arialbd.ttf"


def icon(path, size, bg, text, bar, text_color="#ffffff"):
    s = 4  # рисуем крупно и уменьшаем: края получаются гладкими
    W = size * s
    im = Image.new("RGB", (W, W), bg)
    d = ImageDraw.Draw(im)
    # Книжка: две страницы в безопасной зоне (центр 60%)
    m = int(W * 0.22)
    top, bot = int(W * 0.24), int(W * 0.70)
    mid = W // 2
    page = "#ffffff"
    d.rounded_rectangle([m, top, mid - W * 0.01, bot], radius=W * 0.03, fill=page)
    d.rounded_rectangle([mid + W * 0.01, top, W - m, bot], radius=W * 0.03, fill=page)
    f = ImageFont.truetype(FONT, int(W * 0.17))
    box = d.textbbox((0, 0), text, font=f)
    tw, th = box[2] - box[0], box[3] - box[1]
    d.text(((W - tw) / 2 - box[0], (top + bot) / 2 - th / 2 - box[1]), text, font=f, fill=bg)
    d.rounded_rectangle([m, bot + W * 0.04, W - m, bot + W * 0.09], radius=W * 0.02, fill=bar)
    im.resize((size, size), Image.LANCZOS).save(path)


for sz in (192, 512):
    icon(f"kz/icon-{sz}.png", sz, "#0a8fa8", "Қаз", "#fec50c")
    icon(f"en/icon-{sz}.png", sz, "#2b4aa8", "Eng", "#e8474c")
    icon(f"biz/icon-{sz}.png", sz, "#1f3a5f", "BE", "#d4a72c")
print("ok")
