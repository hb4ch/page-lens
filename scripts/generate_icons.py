from math import cos, radians, sin, tau
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1] / "page-lens" / "icons"
ROOT.mkdir(parents=True, exist_ok=True)

# Draw at high resolution so the orbit stays smooth at toolbar sizes.
image = Image.new("RGBA", (560, 560))
draw = ImageDraw.Draw(image)
draw.rounded_rectangle((0, 0, 559, 559), radius=130, fill="#17181a")
angle = radians(-37)
draw.ellipse((93, 93, 467, 467), outline="#bff28b", width=40)
for i in range(360):
    x = 238 * cos(tau * i / 360)
    y = 83 * sin(tau * i / 360)
    center = (280 + x * cos(angle) - y * sin(angle),
              280 + x * sin(angle) + y * cos(angle))
    draw.circle(center, 20, fill="#bff28b")

for size in (16, 32, 48, 128):
    image.resize((size, size), Image.Resampling.LANCZOS).save(ROOT / f"{size}.png")
