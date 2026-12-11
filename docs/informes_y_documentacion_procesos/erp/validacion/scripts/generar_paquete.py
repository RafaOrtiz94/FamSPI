"""Genera el paquete de validación WHO de FAM ERP.

Uso (desde cualquier carpeta):
    python generar_paquete.py --version 0.1 [--estado "BORRADOR · EN EJECUCIÓN"]

Pasos:
  1. Lee registros/requisitos.yaml (fuente única).
  2. Verifica que toda evidencia citada exista (si falta, FALLA: no se fabrica evidencia).
  3. Escribe evidencias/MANIFIESTO_SHA256.txt.
  4. Genera VAL-ERP-02_URS.md y registros/RTM.md; actualiza las tablas marcadas en VAL-ERP-07/08/09.
  5. Arma entregables/VAL-ERP_Paquete_Validacion_v<version>.docx.
"""
import argparse, datetime, hashlib, re, sys
from pathlib import Path
import yaml
from docx import Document
from docx.enum.section import WD_ORIENT
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

ROOT = Path(__file__).resolve().parent.parent          # .../validacion
REQ = ROOT / "registros" / "requisitos.yaml"
EVID = ROOT / "evidencias"
OUT = ROOT / "entregables"
ACCENT = RGBColor(0x1E, 0x40, 0xAF)
ORDER = ["VAL-ERP-00_evaluacion_impacto.md", "VAL-ERP-01_plan_maestro_validacion.md", "VAL-ERP-02_URS.md",
         "VAL-ERP-03_analisis_riesgos.md", "VAL-ERP-04_evaluacion_proveedores.md", "VAL-ERP-05_DQ.md",
         "VAL-ERP-06_IQ.md", "VAL-ERP-07_OQ.md", "VAL-ERP-08_PQ.md", "registros/RTM.md",
         "registros/desviaciones.md", "registros/control_cambios.md"]

# ---------------------------------------------------------------- datos
def load():
    data = yaml.safe_load(REQ.read_text(encoding="utf8"))
    return data, data["requisitos"]

def cited_evidence(reqs):
    out = set()
    for r in reqs:
        for e in (r.get("dq") or {}).get("evidencia", []) or []:
            if str(e).startswith("evidencias/"): out.add(e)
        for v in r.get("verificaciones", []) or []:
            if v.get("evidencia"): out.add(v["evidencia"])
    for md in ROOT.rglob("*.md"):
        out |= set(re.findall(r"\(?(evidencias/[\w./-]+\.(?:log|png|txt|json|pdf))", md.read_text(encoding="utf8")))
    return sorted(out)

def check_evidence(reqs):
    missing = [e for e in cited_evidence(reqs) if not (ROOT / e).is_file()]
    if missing:
        sys.exit("ERROR: evidencia citada que no existe (no se fabrica evidencia):\n  " + "\n  ".join(missing))

def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()

def write_manifest():
    files = sorted(p for p in EVID.rglob("*") if p.is_file() and p.name != "MANIFIESTO_SHA256.txt")
    lines = [f"{sha(p)}  {p.relative_to(ROOT).as_posix()}" for p in files]
    (EVID / "MANIFIESTO_SHA256.txt").write_text("\n".join(lines) + "\n", encoding="utf8")
    return files

# ---------------------------------------------------------------- métricas
def metrics(reqs):
    def formal(r): return [v for v in r.get("verificaciones", []) if v["etapa"] != "DQ"]
    crit = [r for r in reqs if r["criticidad"] == "Crítica"]
    ok = lambda r: formal(r) and all(v["estado"] == "pasa" for v in formal(r))
    return {
        "total": len(reqs), "criticos": len(crit), "di": sum(1 for r in reqs if r.get("di")),
        "dq_revisado": sum(1 for r in reqs if (r.get("dq") or {}).get("estado") in ("revisado_ti", "aprobado")),
        "dq_aprobado": sum(1 for r in reqs if (r.get("dq") or {}).get("estado") == "aprobado"),
        "verificados": sum(1 for r in reqs if ok(r)), "criticos_verificados": sum(1 for r in crit if ok(r)),
        "preliminares": sum(1 for r in reqs for v in formal(r) if v["estado"] == "preliminar_pasa"),
        "fallas": sum(1 for r in reqs for v in r.get("verificaciones", []) if v["estado"] == "falla"),
    }

# ---------------------------------------------------------------- markdown generado
def esc(s): return str(s).replace("|", "\\|").replace("\n", " ")

def gen_urs(data, reqs):
    cats = {}
    for r in reqs: cats.setdefault(r["cat"], []).append(r)
    out = [f"# VAL-ERP-02 · Especificación de requisitos de usuario (URS)", "",
           "| Campo | Valor |", "|---|---|",
           f"| Versión | {data['version']} · {data['fecha']} |",
           "| Estado | Borrador por aprobar |",
           "| Fuente | Generado desde `registros/requisitos.yaml`. No editar a mano |",
           f"| Requisitos | {len(reqs)} ({sum(r['criticidad']=='Crítica' for r in reqs)} críticos; {sum(bool(r.get('di')) for r in reqs)} de integridad de datos) |", ""]
    for c, rs in cats.items():
        out += [f"## {c}", "", "| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |", "|---|---|---|---|---|---|---|"]
        for r in rs:
            ver = ", ".join(sorted({v["etapa"] for v in r.get("verificaciones", [])}))
            out.append(f"| {r['id']} | {esc(r['req'])} | {r['criticidad']} | {'Sí' if r.get('di') else '–'} | {ver} | {esc(r['criterio'])} | {esc(r['fuente'])} |")
        out.append("")
    out += ["## Firmas", "", "| Rol | Nombre | Firma | Fecha |", "|---|---|---|---|",
            "| Autor (EITOH) | | | |", "| Dueño contable (Finance Business Operations Head) | | | |", "| Calidad | | | |", ""]
    (ROOT / "VAL-ERP-02_URS.md").write_text("\n".join(out), encoding="utf8")

EST = {"pendiente": "Pendiente", "preliminar_pasa": "Preliminar PASS", "pasa": "PASS", "falla": "FALLA", "na": "NA",
       "revisado_ti": "Revisado TI", "aprobado": "Aprobado"}

def gen_rtm(reqs, m):
    out = ["# Matriz de trazabilidad de requisitos (RTM)", "", "Generada desde `registros/requisitos.yaml`.", "",
           f"**Cobertura:** {m['dq_revisado']}/{m['total']} con diseño revisado · {m['verificados']}/{m['total']} verificados formalmente "
           f"({m['criticos_verificados']}/{m['criticos']} críticos) · {m['preliminares']} ejecuciones preliminares · {m['fallas']} fallas abiertas", "",
           "| Requisito | Crit. | Fase | Diseño | DQ | Pruebas (etapa · estado) | Evidencia |", "|---|---|---|---|---|---|---|"]
    for r in reqs:
        dq = r.get("dq") or {}
        tests = "<br>".join(f"{v['prueba']} ({v['etapa']}) · {EST[v['estado']]}" for v in r.get("verificaciones", []))
        ev = "<br>".join([e for e in dq.get("evidencia", []) or []] + [v["evidencia"] for v in r.get("verificaciones", []) if v.get("evidencia")])
        out.append(f"| {r['id']} | {r['criticidad']} | {r['fase']} | {', '.join(r.get('diseno', []))} | {EST.get(dq.get('estado','pendiente'))} | {tests} | {ev or '–'} |")
    (ROOT / "registros" / "RTM.md").write_text("\n".join(out) + "\n", encoding="utf8")

def fill_marker(path, key, content):
    s = path.read_text(encoding="utf8")
    block = f"<!-- {key} -->\n{content}\n<!-- /{key} -->"
    if f"<!-- /{key} -->" in s:
        s = re.sub(rf"<!-- {re.escape(key)} -->.*?<!-- /{re.escape(key)} -->", lambda _: block, s, flags=re.S)
    else:
        s = s.replace(f"<!-- {key} -->", block)
    path.write_text(s, encoding="utf8")

def stage_table(reqs, etapa):
    rows = ["| Prueba | Requisito | Criterio de aceptación | Estado | Evidencia |", "|---|---|---|---|---|"]
    for r in reqs:
        for v in r.get("verificaciones", []):
            if v["etapa"] == etapa:
                rows.append(f"| {v['prueba']} | {r['id']} | {esc(r['criterio'])} | {EST[v['estado']]} | {v.get('evidencia','–')} |")
    return "\n".join(rows)

def resumen(m, version, estado):
    return (f"Paquete v{version} · {estado} · generado el {datetime.date.today():%d/%m/%Y}.\n\n"
            f"- Requisitos: {m['total']} ({m['criticos']} críticos, {m['di']} de integridad de datos).\n"
            f"- Diseño revisado (DQ): {m['dq_revisado']}/{m['total']} · aprobado: {m['dq_aprobado']}/{m['total']}.\n"
            f"- Verificados formalmente: {m['verificados']}/{m['total']} ({m['criticos_verificados']}/{m['criticos']} críticos).\n"
            f"- Ejecuciones preliminares: {m['preliminares']} (no cuentan para la liberación).\n"
            f"- Fallas abiertas: {m['fallas']}.")

# ---------------------------------------------------------------- docx
def set_cell_bg(cell, hex_):
    tcPr = cell._tc.get_or_add_tcPr(); shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear"); shd.set(qn("w:color"), "auto"); shd.set(qn("w:fill"), hex_); tcPr.append(shd)

def add_field(par, instr):
    r = par.add_run(); b = OxmlElement("w:fldChar"); b.set(qn("w:fldCharType"), "begin"); r._r.append(b)
    r = par.add_run(); t = OxmlElement("w:instrText"); t.set(qn("xml:space"), "preserve"); t.text = instr; r._r.append(t)
    r = par.add_run(); s = OxmlElement("w:fldChar"); s.set(qn("w:fldCharType"), "separate"); r._r.append(s)
    par.add_run("(Actualizar con F9)")
    r = par.add_run(); e = OxmlElement("w:fldChar"); e.set(qn("w:fldCharType"), "end"); r._r.append(e)

INLINE = re.compile(r"(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\)|<br>)")
def add_inline(par, text, size=None):
    text = re.sub(r"<!--.*?-->", "", text)
    for part in INLINE.split(text):
        if not part: continue
        if part == "<br>": par.add_run().add_break(); continue
        if part.startswith("**"): run = par.add_run(part[2:-2]); run.bold = True
        elif part.startswith("`"): run = par.add_run(part[1:-1]); run.font.name = "Consolas"
        elif part.startswith("["): run = par.add_run(re.match(r"\[([^\]]+)\]", part).group(1)); run.font.color.rgb = ACCENT
        else: run = par.add_run(part)
        if size: run.font.size = Pt(size)

def add_table(doc, rows):
    rows = [[c.strip() for c in re.split(r"(?<!\\)\|", r.strip().strip("|"))] for r in rows]
    rows = [r for r in rows if not all(re.fullmatch(r":?-{3,}:?", c) for c in r)]
    n = max(len(r) for r in rows)
    t = doc.add_table(rows=len(rows), cols=n); t.style = "Table Grid"; t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = False
    # Ancho proporcional al contenido: palabra más larga (mínimo) + longitud media (peso), total 17 cm
    def clean(x): return re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", re.sub(r"<br>|\*\*|`", " ", x))
    longest = [max((max((len(w) for w in clean(r[j]).split()), default=1) for r in rows if j < len(r)), default=1) for j in range(n)]
    avg = [sum(len(clean(r[j])) for r in rows if j < len(r)) / len(rows) for j in range(n)]
    weight = [max(min(lw, 18) * 1.7, 7) + min(a, 50) * 0.45 for lw, a in zip(longest, avg)]
    widths = [Cm(17 * w / sum(weight)) for w in weight]
    for j, col in enumerate(t.columns): col.width = widths[j]
    for j, gc in enumerate(t._tbl.tblGrid.findall(qn('w:gridCol'))): gc.set(qn('w:w'), str(int(widths[j].twips)))
    for i, r in enumerate(rows):
        for j in range(n):
            cell = t.cell(i, j); cell.text = ""; cell.width = widths[j]
            p = cell.paragraphs[0]; add_inline(p, (r[j] if j < len(r) else "").replace("\\|", "|"), size=8)
            if i == 0:
                set_cell_bg(cell, "1E40AF")
                for run in p.runs: run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF); run.bold = True
            elif i % 2 == 0: set_cell_bg(cell, "EEF2FB")
    doc.add_paragraph()

def add_markdown(doc, md, base_level=0):
    lines = md.splitlines(); i = 0
    while i < len(lines):
        ln = lines[i]
        if ln.strip().startswith("<!--") and ln.strip().endswith("-->"): i += 1; continue
        if ln.startswith("|"):
            block = []
            while i < len(lines) and lines[i].startswith("|"): block.append(lines[i]); i += 1
            add_table(doc, block); continue
        if ln.startswith("```"):
            i += 1; code = []
            while i < len(lines) and not lines[i].startswith("```"): code.append(lines[i]); i += 1
            p = doc.add_paragraph(); r = p.add_run("\n".join(code)); r.font.name = "Consolas"; r.font.size = Pt(7.5); i += 1; continue
        m = re.match(r"^(#{1,4}) (.*)", ln)
        if m: doc.add_heading(re.sub(r"\*\*", "", m.group(2)), level=min(len(m.group(1)) + base_level, 4))
        elif re.match(r"^\s*[-*] ", ln):
            lvl = (len(ln) - len(ln.lstrip())) // 2
            p = doc.add_paragraph(style="List Bullet" if lvl == 0 else "List Bullet 2"); add_inline(p, re.sub(r"^\s*[-*] ", "", ln))
            if lvl == 0 and re.match(r"^\s+[-*] ", ln): p.paragraph_format.left_indent = Cm(1.4)
        elif re.match(r"^\s*\d+\. ", ln):
            num, rest = re.match(r"^\s*(\d+)\. (.*)", ln).groups()
            p = doc.add_paragraph(); p.paragraph_format.left_indent = Cm(0.9); p.paragraph_format.first_line_indent = Cm(-0.5)
            p.add_run(f"{num}.  "); add_inline(p, rest)
        elif ln.startswith(">"):
            p = doc.add_paragraph(); p.paragraph_format.left_indent = Cm(0.8); add_inline(p, ln.lstrip("> ")); [setattr(r.font, "italic", True) for r in p.runs]
        elif ln.strip() == "---": pass
        elif ln.strip(): add_inline(doc.add_paragraph(), ln)
        i += 1

def build_docx(version, estado, m, files):
    doc = Document()
    st = doc.styles["Normal"]; st.font.name = "Arial"; st.font.size = Pt(10)
    for lvl, size in ((1, 16), (2, 13), (3, 11), (4, 10)):
        h = doc.styles[f"Heading {lvl}"]; h.font.name = "Arial"; h.font.size = Pt(size); h.font.color.rgb = ACCENT
        rf = h.element.get_or_add_rPr().get_or_add_rFonts()
        for k in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"): rf.set(qn(k), "Arial")
        for k in ("w:asciiTheme", "w:hAnsiTheme", "w:eastAsiaTheme", "w:cstheme"): rf.attrib.pop(qn(k), None)
    sec = doc.sections[0]; sec.page_width, sec.page_height = Cm(21), Cm(29.7)
    for side in ("left_margin", "right_margin"): setattr(sec, side, Cm(2))
    hp = sec.header.paragraphs[0]; hp.text = "FAM ERP · Paquete de validación (GAMP 5 · WHO TRS 1019 Anexo 3 Ap. 5 · TRS 1033 Anexo 4)"; hp.runs[0].font.size = Pt(8)
    fp = sec.footer.paragraphs[0]; fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = fp.add_run(f"VAL-ERP · v{version} · {estado} · Página "); r.font.size = Pt(8); add_field(fp, "PAGE")

    # Portada
    for _ in range(5): doc.add_paragraph()
    p = doc.add_paragraph(); r = p.add_run("FAM ERP"); r.bold = True; r.font.size = Pt(30); r.font.color.rgb = ACCENT
    p = doc.add_paragraph(); r = p.add_run("Paquete de validación de sistema computarizado"); r.font.size = Pt(16)
    p = doc.add_paragraph(); r = p.add_run("Validación prospectiva basada en riesgo · WHO TRS 1019 (2019) Anexo 3, Apéndice 5 · WHO TRS 1033 (2021) Anexo 4"); r.font.size = Pt(10)
    doc.add_paragraph()
    p = doc.add_paragraph(); r = p.add_run(f"Versión del paquete: {version}    Estado: {estado}    Fecha: {datetime.date.today():%d/%m/%Y}"); r.bold = True
    add_markdown(doc, resumen(m, version, estado))
    doc.paragraphs[-1].add_run().add_break(WD_BREAK.PAGE)

    # Control documental
    doc.add_heading("Control documental", level=1)
    add_table(doc, ["| Campo | Valor |", "|---|---|",
                    "| Código | VAL-ERP-PAQ |", "| Sistema | FAM ERP |", f"| Versión del paquete | {version} |",
                    f"| Estado | {estado} |", "| Confidencialidad | Uso interno de Famproject |",
                    "| Fuente | Repositorio git · `docs/informes_y_documentacion_procesos/erp/validacion/` |",
                    "| Regla | Generado por `scripts/generar_paquete.py`; falla si falta evidencia citada |"])
    add_table(doc, ["| Rol | Nombre | Firma | Fecha |", "|---|---|---|---|", "| Autor (EITOH) | | | |",
                    "| Dueño contable (Finance Business Operations Head) | | | |", "| Calidad | | | |", "| General Manager | | | |"])
    doc.add_heading("Índice", level=1); add_field(doc.add_paragraph(), 'TOC \\o "1-2" \\h \\z \\u')
    doc.paragraphs[-1].add_run().add_break(WD_BREAK.PAGE)

    docs = ORDER + sorted(str(p.relative_to(ROOT).as_posix()) for p in (ROOT / "fases").glob("FASE_*.md")) + ["VAL-ERP-09_informe_final.md"]
    for rel in docs:
        add_markdown(doc, (ROOT / rel).read_text(encoding="utf8"))
        doc.paragraphs[-1].add_run().add_break(WD_BREAK.PAGE)

    # Anexo de evidencias
    doc.add_heading("Anexo · Evidencias", level=1)
    doc.add_paragraph("Cada evidencia se identifica por su ruta y su SHA-256 (ver evidencias/MANIFIESTO_SHA256.txt).")
    for f in files:
        rel = f.relative_to(ROOT).as_posix()
        doc.add_heading(f.name, level=3)
        p = doc.add_paragraph(); r = p.add_run(f"{rel}\nSHA-256: {sha(f)}"); r.font.size = Pt(7.5); r.font.name = "Consolas"
        if f.suffix.lower() == ".png":
            doc.add_picture(str(f), width=Cm(8 if "movil" in f.name else 16))
        elif f.suffix.lower() in (".log", ".txt"):
            # Solo para mostrar: se quitan códigos ANSI y de control; el archivo de evidencia no se modifica (su SHA-256 no cambia)
            txt = re.sub(r"\x1b\[[0-9;]*m|[\x00-\x08\x0b\x0c\x0e-\x1f]", "", f.read_text(encoding="utf8"))
            p = doc.add_paragraph(); r = p.add_run(txt); r.font.name = "Consolas"; r.font.size = Pt(7.5)
    OUT.mkdir(exist_ok=True)
    path = OUT / f"VAL-ERP_Paquete_Validacion_v{version}.docx"
    try:
        doc.save(path)
    except PermissionError:
        sys.exit(f"ERROR: {path.name} está abierto en Word. Ciérralo y vuelve a ejecutar.")
    return path

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--version", required=True); ap.add_argument("--estado", default="BORRADOR · EN EJECUCIÓN")
    a = ap.parse_args()
    data, reqs = load()
    check_evidence(reqs)
    files = write_manifest()
    m = metrics(reqs)
    gen_urs(data, reqs); gen_rtm(reqs, m)
    fill_marker(ROOT / "VAL-ERP-07_OQ.md", "TABLA:OQ", stage_table(reqs, "OQ"))
    fill_marker(ROOT / "VAL-ERP-08_PQ.md", "TABLA:PQ", stage_table(reqs, "PQ"))
    fill_marker(ROOT / "VAL-ERP-09_informe_final.md", "RESUMEN:ESTADO", resumen(m, a.version, a.estado))
    path = build_docx(a.version, a.estado, m, files)
    print(resumen(m, a.version, a.estado)); print(f"\nEvidencias en manifiesto: {len(files)}\nPaquete: {path}")

if __name__ == "__main__":
    main()
