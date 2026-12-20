"""Uso: python deck.py <carpeta con slideNN.png y guion.txt> <salida sin extensión>. PowerPoint 16:9 (guion en notas) + PDF."""
import sys
from pathlib import Path
from pptx import Presentation
from pptx.util import Emu
from PIL import Image
d, out = Path(sys.argv[1]), sys.argv[2]
slides = sorted(d.glob("slide*.png")); notes = [l for l in (d / "guion.txt").read_text(encoding="utf-8").splitlines() if l.strip()]
p = Presentation(); p.slide_width, p.slide_height = Emu(12192000), Emu(6858000)
for i, f in enumerate(slides):
    s = p.slides.add_slide(p.slide_layouts[6])
    s.shapes.add_picture(str(f), 0, 0, p.slide_width, p.slide_height)
    s.notes_slide.notes_text_frame.text = notes[i]
p.save(out + ".pptx")
ims = [Image.open(f).convert("RGB") for f in slides]
ims[0].save(out + ".pdf", save_all=True, append_images=ims[1:], resolution=144)
print(len(slides), "diapositivas")
