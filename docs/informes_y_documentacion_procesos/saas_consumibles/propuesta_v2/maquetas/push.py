# Maquetas de notificaciones push (datos ficticios). Textos iguales a los que genera el motor de alertas propuesto.
import pathlib
D = pathlib.Path(__file__).parent
ICON = "<img src='icon.svg' style='width:{s}px;height:{s}px;border-radius:{r}px;display:block'>"
FONT = "font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif"

notes = [
    ("ahora", "Te quedan 6 días de ALB2 Albúmina", "Un pedido tarda 7 días en llegar. Revisa el pedido sugerido."),
    ("hace 2 min", "Queda 15 % del contrato para GLU Glucosa", "Comodato privado 2026: quedan 2400 de 16000 unidades."),
    ("hace 1 h", "El lote 71422097 de ALB2 Albúmina vence en 24 días", "Úsalo primero."),
    ("07:00", "Tienes un pedido sugerido sin aprobar", "Apruébalo para que Famproject lo despache a tiempo."),
]

# 1 · iPhone, pantalla de bloqueo (la app instalada en inicio, iOS 16.4+)
ios_cards = "".join(f"""<div style='background:rgba(245,245,247,.82);backdrop-filter:blur(20px);border-radius:22px;padding:12px 14px;margin:0 12px 8px;display:flex;gap:10px'>
 {ICON.format(s=38, r=9)}<div style='flex:1;min-width:0'><div style='display:flex;justify-content:space-between;font-size:13px'><b>LabControl</b><span style='color:#6b7280'>{t}</span></div>
 <div style='font-size:14px;font-weight:600;margin-top:1px'>{h}</div><div style='font-size:14px;color:#1f2937'>{b}</div></div></div>""" for t, h, b in notes)
ios = f"""<!doctype html><html><meta charset=utf-8><body style='margin:0;{FONT};background:#e5e7eb'>
<div style='width:390px;height:844px;border-radius:46px;overflow:hidden;position:relative;background:linear-gradient(170deg,#0f766e 0%,#134e4a 45%,#0b1f2a 100%)'>
 <div style='color:#fff;text-align:center;padding-top:58px'><div style='font-size:18px;font-weight:600;opacity:.9'>martes, 8 de diciembre</div>
 <div style='font-size:84px;font-weight:700;line-height:1;margin-top:4px;letter-spacing:-2px'>9:41</div></div>
 <div style='position:absolute;left:0;right:0;bottom:120px'>
  <div style='color:#fff;font-size:15px;font-weight:600;margin:0 26px 8px;opacity:.9'>Notificaciones</div>{ios_cards}</div>
 <div style='position:absolute;bottom:14px;left:50%;transform:translateX(-50%);width:134px;height:5px;border-radius:3px;background:#fff;opacity:.8'></div>
</div></body></html>"""
(D / "push_ios.html").write_text(ios, encoding="utf8")

# 2 · Android, panel de notificaciones (agrupadas por la app)
and_items = "".join(f"""<div style='padding:12px 16px;{"border-top:1px solid #e5e7eb;" if i else ""}'><div style='display:flex;justify-content:space-between;font-size:13px;color:#4b5563'><span>{t}</span></div>
 <div style='font-size:15px;font-weight:600;color:#111827;margin-top:2px'>{h}</div><div style='font-size:14px;color:#374151'>{b}</div>
 {"<div style='margin-top:10px;display:flex;gap:18px;font-size:14px;font-weight:600;color:#0f766e'><span>VER PEDIDO</span><span>MÁS TARDE</span></div>" if i == 0 else ""}</div>"""
                    for i, (t, h, b) in enumerate(notes[:3]))
android = f"""<!doctype html><html><meta charset=utf-8><body style='margin:0;{FONT};background:#e5e7eb'>
<div style='width:390px;height:844px;border-radius:36px;overflow:hidden;background:#1f2937;position:relative'>
 <div style='display:flex;justify-content:space-between;color:#e5e7eb;font-size:14px;padding:16px 26px 4px'><b>9:41</b><span>mar., 8 dic.</span></div>
 <div style='display:flex;gap:10px;padding:14px 20px'>{''.join("<div style='flex:1;height:52px;border-radius:26px;background:#374151'></div>" for _ in range(3))}</div>
 <div style='color:#d1d5db;font-size:13px;padding:6px 22px 8px'>Notificaciones</div>
 <div style='background:#fff;border-radius:24px;margin:0 12px;overflow:hidden'>
  <div style='display:flex;align-items:center;gap:10px;padding:12px 16px 4px'>{ICON.format(s=24, r=6)}<span style='font-size:13px;color:#0f766e;font-weight:600'>LabControl</span><span style='font-size:13px;color:#6b7280'>· 3 avisos</span></div>
  {and_items}</div>
 <div style='background:#fff;border-radius:24px;margin:10px 12px 0;padding:14px 16px;display:flex;gap:10px'>{ICON.format(s=24, r=6)}<div><div style='font-size:13px;color:#4b5563'>LabControl · Asesor comercial · hace 5 min</div>
  <div style='font-size:15px;font-weight:600;color:#111827'>Hospital Provincial del Valle aún no hace el pedido de diciembre</div><div style='font-size:14px;color:#374151'>Contrato público 2026 · el plazo vence el 10 dic.</div></div></div>
</div></body></html>"""
(D / "push_android.html").write_text(android, encoding="utf8")

# 3 · Pantalla de inicio del iPhone con el contador en el icono
apps = "".join(f"<div style='text-align:center'><div style='width:60px;height:60px;border-radius:14px;background:{c};margin:0 auto'></div><div style='color:#fff;font-size:11px;margin-top:5px'>{n}</div></div>"
               for n, c in [("Teléfono", "#22c55e"), ("Mensajes", "#4ade80"), ("Cámara", "#6b7280"), ("Correo", "#3b82f6"), ("Safari", "#60a5fa"), ("Ajustes", "#9ca3af"), ("Calendario", "#f8fafc")])
home = f"""<!doctype html><html><meta charset=utf-8><body style='margin:0;{FONT};background:#e5e7eb'>
<div style='width:390px;height:340px;border-radius:46px 46px 0 0;overflow:hidden;background:linear-gradient(170deg,#0f766e 0%,#134e4a 55%,#0b1f2a 100%);padding:70px 26px 0;box-sizing:border-box'>
 <div style='display:grid;grid-template-columns:repeat(4,1fr);row-gap:22px'>{apps}
  <div style='text-align:center;position:relative'><div style='width:60px;margin:0 auto;position:relative'>{ICON.format(s=60, r=14)}
   <div style='position:absolute;top:-7px;right:-9px;min-width:24px;height:24px;border-radius:12px;background:#ef4444;color:#fff;font-size:14px;font-weight:700;display:grid;place-items:center;padding:0 6px;box-sizing:border-box'>4</div></div>
   <div style='color:#fff;font-size:11px;margin-top:5px'>LabControl</div></div></div>
 <div style='color:#fff;font-size:12px;opacity:.85;margin-top:34px;text-align:center'>El número indica los avisos sin leer, aunque la app esté cerrada</div>
</div></body></html>"""
(D / "push_badge.html").write_text(home, encoding="utf8")
print("ok")
