# Maquetas (datos ficticios) para la propuesta v2.1: hoja de escaneo, tarjetas, panel del asesor, administradores de contrato.
import json, pathlib
D = pathlib.Path(__file__).parent
qr = json.loads((D / "qr.json").read_text(encoding="utf8"))
CSS = """
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Segoe UI',Calibri,Arial,sans-serif;color:#0f172a;background:#f4f7f6}
.accent{color:#0f766e}.muted{color:#64748b}.b{font-weight:700}
.card{background:#fff;border:1px solid #e2e8f0;border-radius:18px;box-shadow:0 1px 2px rgb(0 0 0/4%)}
.badge{display:inline-block;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:600}
.ok{background:#dcfce7;color:#15803d}.warn{background:#fef3c7;color:#b45309}.bad{background:#fee2e2;color:#b91c1c}.info{background:#e0f2f1;color:#0f766e}
.btn{display:inline-block;background:#0f766e;color:#fff;border-radius:12px;padding:8px 14px;font-weight:600;font-size:13px}
.btn2{display:inline-block;border:1px solid #cbd5e1;border-radius:12px;padding:8px 14px;font-weight:600;font-size:13px;color:#0f172a;background:#fff}
table{border-collapse:collapse;width:100%}th{font-size:12px;text-align:left;color:#64748b;font-weight:600;padding:10px 12px;border-bottom:1px solid #e2e8f0}
td{padding:12px;border-bottom:1px solid #f1f5f9;font-size:14px;vertical-align:middle}
.qr svg{width:100%;height:100%;display:block}
.side{width:230px;background:#fff;border-right:1px solid #e2e8f0;min-height:100vh;padding:22px 16px}
.nav{padding:10px 12px;border-radius:12px;color:#475569;font-weight:500;margin-bottom:4px}.nav.on{background:#e0f2f1;color:#0f766e}
.logo{display:flex;gap:10px;align-items:center;margin-bottom:22px}.logo i{width:36px;height:36px;border-radius:12px;background:linear-gradient(135deg,#0f766e,#14b8a6);display:block}
"""
def page(title, body, w): return f"<!doctype html><html lang=es><meta charset=utf-8><title>{title}</title><style>{CSS}</style><body style='width:{w}px'>{body}</body></html>"
def side(active, items, sub):
    nav = "".join(f"<div class='nav {'on' if i == active else ''}'>{i}</div>" for i in items)
    return f"<div class=side><div class=logo><i></i><div><div class=b>LabControl</div><div class=muted style='font-size:12px'>{sub}</div></div></div>{nav}</div>"

# 1 · Hoja de escaneo adjunta al acta de entrega-recepción
lines = [("l1", "ALB2 Albúmina 300 det", "71422097", "31 mar 2027", 4), ("l2", "GLU Glucosa 800 det", "G1204", "30 jun 2027", 2),
         ("l3", "Control multiparámetro nivel 1 *", "C5530912", "31 ene 2027", 3), ("l4", "Calibrador ISE *", "K88120", "31 dic 2026", 2)]
rows = "".join(f"<tr><td><div class=b>{n}</div><div class=muted style='font-size:12px'>Línea {i+1} del acta</div></td><td>{lot}</td><td>{exp}</td><td class=b style='text-align:center'>{q}</td>"
               f"<td><div class=qr style='width:92px;height:92px'>{qr[k]}</div></td></tr>" for i, (k, n, lot, exp, q) in enumerate(lines))
sheet = f"""<div style='padding:34px 40px;background:#fff'>
<div style='display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #0f766e;padding-bottom:14px'>
 <div><div class='b accent' style='font-size:13px;letter-spacing:.08em'>FAMPROJECT · ANEXO DEL ACTA DE ENTREGA-RECEPCIÓN</div>
 <div class=b style='font-size:24px;margin-top:4px'>Hoja de escaneo · Despacho EG-1004</div>
 <div class=muted style='margin-top:4px'>Laboratorio Central Norte · Contrato: Comodato privado 2026 · Entregado el 03 dic 2026</div></div>
 <div style='text-align:right' class=muted><div style='font-size:12px'>Ejemplo con datos ficticios</div></div></div>
<div class=card style='display:flex;gap:22px;align-items:center;margin:20px 0;padding:18px;border:2px dashed #0f766e;background:#f0fdfa'>
 <div class=qr style='width:150px;height:150px;flex:none'>{qr['all']}</div>
 <div><div class='badge info'>Ingreso masivo</div><div class=b style='font-size:20px;margin:8px 0 4px'>Escanea este código para recibir todo el despacho</div>
 <div class=muted>4 productos · 11 envases. LabControl abre la recepción con todos los lotes y vencimientos; solo confirmas la ubicación y las cantidades.</div></div></div>
<div class=b style='margin:6px 0 2px'>O escanea cada línea por separado</div><div class=muted style='font-size:13px;margin-bottom:6px'>Útil si el despacho llega en partes o se guarda en distintas ubicaciones.</div>
<table><tr><th>Producto</th><th>Lote</th><th>Vence</th><th style='text-align:center'>Envases</th><th>Código</th></tr>{rows}</table>
<div style='margin-top:16px;font-size:12px' class=muted>* Producto que por normativa del proveedor no admite etiquetas ni códigos adheridos: se entrega además con su <b>tarjeta de producto</b>.
Esta hoja <b>no se pega en ningún envase</b>: se guarda con el acta. Cada código es único, está firmado por Famproject y solo funciona para este despacho y este cliente.</div></div>"""
(D / "hoja_escaneo.html").write_text(page("Hoja de escaneo", sheet, 900), encoding="utf8")

# 2 · Tarjetas de producto (productos que no admiten etiquetas)
def card(k, name, code, lot, exp, temp):
    return f"""<div class=card style='width:430px;height:250px;padding:20px;display:flex;gap:18px;border-radius:20px;background:linear-gradient(160deg,#ffffff,#f0fdfa)'>
 <div style='flex:1;display:flex;flex-direction:column'><div class='b accent' style='font-size:12px;letter-spacing:.08em'>TARJETA DE PRODUCTO · FAMPROJECT</div>
 <div class=b style='font-size:19px;margin:8px 0 2px'>{name}</div><div class=muted style='font-size:13px'>Código {code}</div>
 <div style='margin-top:12px;font-size:14px'>Lote <b>{lot}</b></div><div style='font-size:14px'>Vence <b>{exp}</b></div>
 <div style='margin-top:auto'><span class='badge info'>{temp}</span></div></div>
 <div style='display:flex;flex-direction:column;align-items:center;justify-content:center'><div class=qr style='width:150px;height:150px'>{qr[k]}</div>
 <div class=muted style='font-size:11px;margin-top:8px;text-align:center'>Escanéala al abrir<br>un envase de este lote</div></div></div>"""
cards = f"""<div style='padding:30px;display:flex;flex-direction:column;gap:18px;align-items:center'>
<div style='display:flex;gap:22px'>{card('c1','Control multiparámetro nivel 1','3010','C5530912','31 ene 2027','2–8 °C')}{card('c2','Calibrador ISE','3011','K88120','31 dic 2026','2–8 °C')}</div>
<div class=muted style='font-size:13px;max-width:880px;text-align:center'>Una tarjeta por producto y lote, entregada junto al despacho. Se guarda en el estante o la gaveta del producto, <b>nunca adherida al envase</b>. Ejemplo con datos ficticios.</div></div>"""
(D / "tarjetas.html").write_text(page("Tarjetas de producto", cards, 960), encoding="utf8")

# 3 · Panel del asesor comercial
clients = [("Laboratorio Central Norte", "Comodato privado 2026", "ok", "Realizado · 03 dic", "GLU · 37 días", 62, 0, "Ver"),
           ("Hospital Provincial del Valle", "Contrato público 2026", "warn", "Pendiente · vence el 10 dic", "ALB2 · 9 días", 18, 2, "Hacer pedido"),
           ("Hospital Provincial del Valle", "Comodato hematología", "ok", "Realizado · 01 dic", "Diluyente · 25 días", 71, 0, "Ver"),
           ("Clínica Santa Lucía", "Compra privada 2026", "bad", "Sin pedido · plazo vencido", "Control N1 · 4 días", 44, 3, "Hacer pedido"),
           ("Laboratorio Andino", "Contrato público 2026", "info", "Sugerido sin aprobar · 2 días", "Calibrador ISE · 15 días", 33, 1, "Ver sugerido")]
def bar(p):
    c = "#b91c1c" if p < 20 else "#b45309" if p < 35 else "#0f766e"
    return f"<div style='display:flex;align-items:center;gap:8px'><div style='width:90px;height:8px;border-radius:9px;background:#e2e8f0'><div style='width:{p}%;height:8px;border-radius:9px;background:{c}'></div></div><span style='font-size:13px'>{p} %</span></div>"
rows = "".join(f"<tr><td><div class=b>{n}</div><div class=muted style='font-size:12px'>{c}</div></td><td><span class='badge {s}'>{o}</span></td><td>{cov}</td><td>{bar(p)}</td>"
               f"<td style='text-align:center'>{'<span class=\"badge bad\">'+str(a)+'</span>' if a else '<span class=muted>—</span>'}</td>"
               f"<td><span class='{'btn' if act.startswith('Hacer') else 'btn2'}'>{act}</span></td></tr>" for n, c, s, o, cov, p, a, act in clients)
kpi = lambda v, t, cls: f"<div class=card style='flex:1;padding:16px 18px'><div class='b {cls}' style='font-size:28px'>{v}</div><div class=muted style='font-size:13px'>{t}</div></div>"
panel = f"""<div style='display:flex'>{side('Mis clientes', ['Mis clientes', 'Pedidos', 'Avisos', 'Más'], 'Asesor comercial')}
<div style='flex:1;padding:26px 32px'><div class=muted style='font-size:13px'>Diciembre 2026 · Ejemplo con datos ficticios</div><div class=b style='font-size:26px;margin-bottom:16px'>Mis clientes</div>
<div style='display:flex;gap:14px;margin-bottom:18px'>{kpi('2 de 5','Contratos con pedido del mes','accent')}{kpi('2','Pedidos pendientes o vencidos','')}{kpi('6','Avisos abiertos','')}{kpi('1','Contrato con saldo bajo (< 20 %)','')}</div>
<div class=card style='padding:6px 8px'><table><tr><th>Cliente y contrato</th><th>Pedido del mes</th><th>Cobertura más baja</th><th>Saldo del contrato</th><th style='text-align:center'>Avisos</th><th></th></tr>{rows}</table></div>
<div class=muted style='font-size:12px;margin-top:10px'>El asesor ve solo los clientes de su cartera. Un pedido hecho por el asesor queda registrado como “pedido asistido” y el administrador del contrato recibe un aviso.</div></div></div>"""
(D / "panel_asesor.html").write_text(page("Panel del asesor", panel, 1366), encoding="utf8")

# 4 · Equipo del laboratorio con administradores por contrato
team = [("María Torres", "Administradora del laboratorio", "Todos los contratos", "Configura, invita y ve todo"),
        ("Carlos Vega", "Administrador de contrato", "Contrato público 2026 · titular", "Pide y aprueba pedidos de su contrato"),
        ("Lucía Paredes", "Administradora de contrato", "Contrato público 2026 · suplente<br>Comodato hematología · titular", "Pide y aprueba pedidos de sus contratos"),
        ("Andrés Mora", "Jefe de laboratorio", "—", "Ve cobertura, consumo y avisos; propone ajustes"),
        ("Diana Ruiz", "Bodega", "—", "Recibe despachos, cuenta y traslada"),
        ("Jorge León", "Analista", "—", "Abre kits y registra consumo")]
rows = "".join(f"<tr><td class=b>{n}</td><td><span class='badge {'info' if 'contrato' in r else 'ok' if 'laboratorio' in r.lower() and 'Admin' in r else 'warn' if r=='Bodega' else 'info'}'>{r}</span></td><td style='font-size:13px'>{c}</td><td class=muted style='font-size:13px'>{p}</td></tr>" for n, r, c, p in team)
teamhtml = f"""<div style='display:flex'>{side('Mi equipo', ['Inicio', 'Mi laboratorio', 'Inventario', 'Pedidos', 'Mi equipo'], 'Hospital Provincial del Valle')}
<div style='flex:1;padding:26px 32px'><div class=muted style='font-size:13px'>Ejemplo con datos ficticios</div><div style='display:flex;justify-content:space-between;align-items:center;margin-bottom:16px'><div class=b style='font-size:26px'>Mi equipo</div><span class=btn>Invitar persona</span></div>
<div class=card style='padding:6px 8px'><table><tr><th>Persona</th><th>Rol</th><th>Contratos a su cargo</th><th>Qué puede hacer</th></tr>{rows}</table></div>
<div class=card style='margin-top:16px;padding:16px 18px;background:#f0fdfa'><div class=b>Regla de pedidos por contrato</div><div class=muted style='font-size:13px;margin-top:4px'>Solo el administrador titular o suplente de un contrato (o la administradora del laboratorio) puede aprobar el pedido de ese contrato. Los avisos de saldo y de pedido pendiente llegan a quien está a cargo.</div></div></div></div>"""
(D / "equipo_contratos.html").write_text(page("Equipo y contratos", teamhtml, 1366), encoding="utf8")
print("ok")
