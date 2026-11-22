from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1] / "page-lens" / "icons"
ROOT.mkdir(parents=True, exist_ok=True)
for size in (16, 32, 48, 128):
    scale = size / 128
    image = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((2*scale, 2*scale, 126*scale, 126*scale), radius=30*scale, fill="#256b4a")
    draw.rounded_rectangle((31*scale, 25*scale, 92*scale, 103*scale), radius=10*scale, fill="#ffffff")
    draw.rounded_rectangle((43*scale, 43*scale, 78*scale, 48*scale), radius=2*scale, fill="#b8d2c1")
    draw.rounded_rectangle((43*scale, 58*scale, 78*scale, 63*scale), radius=2*scale, fill="#b8d2c1")
    draw.rounded_rectangle((43*scale, 73*scale, 68*scale, 78*scale), radius=2*scale, fill="#b8d2c1")
    draw.line((88*scale, 24*scale, 88*scale, 42*scale), fill="#eaf5ee", width=max(1, round(5*scale)))
    draw.line((79*scale, 33*scale, 97*scale, 33*scale), fill="#eaf5ee", width=max(1, round(5*scale)))
    image.save(ROOT / f"{size}.png")
