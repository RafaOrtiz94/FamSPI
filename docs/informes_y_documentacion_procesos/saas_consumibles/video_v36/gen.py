"""Genera slides.html de un video de presentación con composiciones de varias pantallas por escena.
Uso: python gen.py erp|lc <carpeta_salida>   (copia las capturas a <salida>/img)"""
import html, shutil, sys
from pathlib import Path

ROOT = Path(r"C:\Users\Departamento de TI\Desktop\PROYECTOS\FamSPI\docs\informes_y_documentacion_procesos")
which, out = sys.argv[1], Path(sys.argv[2])
(out / "img").mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(Path(__file__).parent))
cfg = __import__(f"cfg_{which}")
TH = cfg.THEME
n_img = 0


def img(rel):
    global n_img
    src = ROOT / rel
    n_img += 1
    dst = f"img/{n_img:03d}{src.suffix}"
    shutil.copyfile(src, out / dst)
    return dst


def is_phone(rel):
    from PIL import Image
    w, h = Image.open(ROOT / rel).size
    return w < 1000 and h > w * 1.2


def ratio(rel):
    from PIL import Image
    w, h = Image.open(ROOT / rel).size
    return w / h


def stage(shots):
    """Composición: escritorios en cascada y teléfonos en abanico; mezcla si hay de los dos."""
    desk = [s for s in shots if not is_phone(s)]
    ph = [s for s in shots if is_phone(s)]
    parts = []
    if desk and not ph:
        k = len(desk); w = {1: 1040, 2: 840, 3: 760, 4: 720}[k]
        stepx = 0 if k == 1 else (1040 - w) / (k - 1)
        h = w * 10 / 16; stepy = 0 if k == 1 else (860 - h) / (k - 1)
        for i, s in enumerate(desk):
            parts.append(f'<img class="dk" src="{img(s)}" style="left:{i*stepx:.0f}px;top:{i*stepy + (430 - h/2 if k == 1 else 0):.0f}px;width:{w}px;height:{h:.0f}px;z-index:{i+1};animation-delay:{i*0.35:.2f}s">')
    elif ph and not desk:
        k = len(ph); r = max(ratio(p) for p in ph); hh = {1: 820, 2: 800, 3: 760, 4: 700}[k]
        if r > 0.6: hh = min(hh, 800 if k < 3 else 700)
        ww = hh * r; span = 1040 - ww; gap = 0 if k == 1 else span / (k - 1)
        rot = {1: [0], 2: [-3, 3], 3: [-5, 0, 5], 4: [-7, -2.5, 2.5, 7]}[k]
        for i, s in enumerate(ph):
            mid = abs(i - (k - 1) / 2) < 0.6
            top = (860 - hh) / 2 + (0 if mid else 28)
            parts.append(f'<img class="ph" src="{img(s)}" style="left:{(span/2 if k == 1 else i*gap):.0f}px;top:{top:.0f}px;height:{hh}px;width:{ww:.0f}px;{'border-radius:30px;' if r > 0.6 else ''}transform:rotate({rot[i]}deg);z-index:{10 - round(abs(i-(k-1)/2)*2)};animation-delay:{i*0.3:.2f}s">')
    else:
        k = len(desk); w = 800 if k == 1 else 720; h = w * 10 / 16
        for i, s in enumerate(desk):
            parts.append(f'<img class="dk" src="{img(s)}" style="left:{i*110}px;top:{60 + i*230}px;width:{w}px;height:{h:.0f}px;z-index:{i+1}">')
        hh = 700 if len(ph) == 1 else 620; ww = hh * 0.462
        for i, s in enumerate(ph):
            parts.append(f'<img class="ph" src="{img(s)}" style="left:{1040 - ww - i*(ww*0.72):.0f}px;top:{860 - hh - 10 + i*20:.0f}px;height:{hh}px;width:{ww:.0f}px;transform:rotate({3 - i*5}deg);z-index:{20 - i}">')
    return f'<div class="stage">{"".join(parts)}<div class="tag">{cfg.TAG}</div></div>'


def mosaic(shots, title, kicker, sub):
    cells = "".join(f'<img src="{img(s)}">' for s in shots)
    return (f'<div class="wall">{cells}</div><div class="veil"></div>'
            f'<div class="over"><div class="k">{kicker}</div><h2>{title}</h2>{f"<p class=\"l\">{sub}</p>" if sub else ""}</div>')


sections = []
for i, sc in enumerate(cfg.SCENES, 1):
    t = sc["type"]
    if t == "title":
        body = (f'<div class="wall dim">{"".join(f"<img src={chr(34)}{img(s)}{chr(34)}>" for s in sc["bg"])}</div><div class="veil"></div>'
                f'<div class="over"><div class="logo">{sc["logo"]}</div><div class="k">{sc["kicker"]}</div><h1>{sc["title"]}</h1><div class="bar"></div><p class="l big">{sc["sub"]}</p></div>')
        sections.append(f'<section class="s col" id="s{i}">{body}</section>')
    elif t == "mosaic":
        sections.append(f'<section class="s col" id="s{i}">{mosaic(sc["shots"], sc["title"], sc["kicker"], sc["sub"])}</section>')
    elif t == "screens":
        lis = "".join(f"<li>{html.escape(b)}</li>" for b in sc["bullets"])
        sections.append(f'<section class="s" id="s{i}"><div class="row"><div class="txt"><div class="k">{sc["kicker"]}</div><h2>{sc["title"]}</h2><ul>{lis}</ul></div>{stage(sc["shots"])}</div></section>')
    else:  # html libre
        sections.append(f'<section class="s col" id="s{i}">{sc["html"]}</section>')

a, b, c = TH["accent"], TH["deep"], TH["bg"]
css = f"""
*{{box-sizing:border-box;margin:0;padding:0}}
html,body{{width:1920px;height:1080px;overflow:hidden;font-family:"Segoe UI",Arial,sans-serif;background:{c[0]}}}
.s{{position:absolute;inset:0;padding:100px 110px 100px 130px;color:#fff;overflow:hidden;
  background:radial-gradient(1200px 700px at 88% 8%,{b}55,transparent),radial-gradient(900px 600px at 0% 100%,{a}26,transparent),linear-gradient(135deg,{c[0]},{c[1]})}}
.s.on{{display:flex}} .s:not(.on){{display:none !important}}
.col{{flex-direction:column;justify-content:center}}
.k{{font-size:27px;letter-spacing:6px;text-transform:uppercase;color:{a};font-weight:600}}
h1{{font-size:124px;font-weight:800;letter-spacing:-2px;line-height:1;margin-top:24px}}
h2{{font-size:62px;font-weight:750;line-height:1.08;letter-spacing:-1px;margin:20px 0 28px}}
p.l{{font-size:34px;line-height:1.45;color:#cbd5e1;max-width:1300px}} p.big{{font-size:44px;color:#e2e8f0}}
.row{{display:flex;gap:60px;align-items:center;width:100%}}
.txt{{flex:0 0 560px;position:relative;z-index:30}}
ul{{list-style:none;margin-top:8px}}
li{{font-size:31px;line-height:1.32;color:#e2e8f0;margin:16px 0;padding-left:48px;position:relative}}
li:before{{content:"";position:absolute;left:0;top:10px;width:24px;height:24px;border-radius:7px;background:linear-gradient(135deg,{a},{b})}}
.stage{{position:relative;width:1040px;height:860px;flex:0 0 1040px}}
.stage img{{position:absolute;object-fit:cover;object-position:top left;box-shadow:0 40px 90px #000a,0 0 0 1px #ffffff26}}
.dk{{border-radius:16px;background:#fff}}
.ph{{border-radius:44px;border:9px solid #0b1220;object-position:top center !important;background:#fff}}
.tag{{position:absolute;right:0;bottom:-52px;font-size:21px;color:#94a3b8}}
.bar{{height:8px;width:180px;border-radius:8px;background:linear-gradient(90deg,{a},{b});margin:34px 0}}
.logo{{display:inline-grid;place-items:center;width:120px;height:120px;border-radius:30px;background:linear-gradient(135deg,{a},{b});font-size:54px;font-weight:800;margin-bottom:40px;box-shadow:0 20px 60px {a}66}}
.wall{{position:absolute;inset:-160px -260px;display:grid;grid-template-columns:repeat(6,1fr);gap:26px;transform:perspective(1800px) rotateX(18deg) rotateZ(-9deg);opacity:.9}}
.wall img{{width:100%;aspect-ratio:16/10;object-fit:cover;object-position:top left;border-radius:14px;box-shadow:0 20px 50px #0008}}
.wall.dim{{opacity:.28}}
.veil{{position:absolute;inset:0;background:linear-gradient(90deg,{c[0]}f2 0%,{c[0]}cc 38%,{c[0]}33 75%,transparent)}}
.over{{position:relative;z-index:5;max-width:1150px}}
.grid{{display:grid;grid-template-columns:repeat(4,1fr);gap:26px;margin-top:40px}}
.card{{background:#ffffff10;border:1px solid #ffffff22;border-radius:22px;padding:30px;font-size:29px;color:#e2e8f0;line-height:1.3}}
.card b{{display:block;font-size:22px;color:{a};letter-spacing:2px;text-transform:uppercase;margin-bottom:10px}}
.big3{{display:grid;grid-template-columns:repeat(3,1fr);gap:34px;margin-top:36px}}
.num{{border-radius:26px;padding:38px;background:#ffffff10;border:1px solid #ffffff22}}
.num .v{{font-size:72px;font-weight:800;letter-spacing:-2px;white-space:nowrap}} .num .d{{font-size:27px;color:#cbd5e1;margin-top:10px;line-height:1.35}}
.num.ok{{background:linear-gradient(135deg,{b},{c[1]});border:1px solid {a}66}}
.months{{display:grid;gap:12px;margin-top:40px}}
.m{{border-radius:16px;padding:20px 12px;text-align:center;background:#ffffff12;border:1px solid #ffffff25}}
.m .n{{font-size:22px;color:{a};font-weight:700;letter-spacing:2px;text-transform:uppercase}} .m .t{{font-size:26px;font-weight:700;margin-top:10px;line-height:1.2}}
.m.acc{{background:linear-gradient(135deg,{b}88,{a}44)}}
.meter{{display:grid;grid-template-columns:repeat(4,1fr);gap:26px;margin-top:40px;align-items:end}}
.mt{{text-align:center}} .mt .c{{margin:0 auto;width:150px;border-radius:18px 18px 6px 6px;background:linear-gradient(180deg,{a},{b})}}
.mt .c.now{{background:linear-gradient(180deg,#fca5a5,#b91c1c)}} .mt .v{{font-size:52px;font-weight:800;margin-bottom:12px}} .mt .d{{font-size:27px;color:#cbd5e1;margin-top:16px}}
.brands{{display:flex;gap:22px;flex-wrap:wrap;margin-top:26px}} .brands span{{padding:16px 28px;border-radius:16px;background:#ffffff0d;border:1px solid #ffffff22;font-size:28px;color:#cbd5e1}}
.sig{{display:grid;gap:26px;margin-top:60px}} .sig div{{border-top:3px solid {a};padding-top:20px;font-size:27px;color:#e2e8f0}} .sig small{{display:block;font-size:21px;color:#94a3b8;margin-top:6px}}
"""
doc = (f'<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>{cfg.NAME}</title><style>{css}</style></head><body>'
       + "\n".join(sections)
       + '<script>const n=new URLSearchParams(location.search).get("s")||"1";document.getElementById("s"+n).classList.add("on");</script></body></html>')
(out / "slides.html").write_text(doc, encoding="utf-8")
(out / "guion.txt").write_text("\n".join(s["say"] for s in cfg.SCENES) + "\n", encoding="utf-8")
print(len(sections), "escenas ·", n_img, "imágenes")
