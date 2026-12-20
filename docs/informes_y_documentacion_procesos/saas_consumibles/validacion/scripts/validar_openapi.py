"""DQ-LC-INT-001 · Valida el contrato OpenAPI del bridge SPI↔LabControl y deja registro."""
import sys, hashlib, datetime, platform, importlib.metadata as md
from openapi_spec_validator import validate
from openapi_spec_validator.readers import read_from_filename
spec, out = sys.argv[1], sys.argv[2]
d, _ = read_from_filename(spec)
lines = [ "Prueba: DQ-LC-INT-001 · Validez del contrato OpenAPI v0",
  f"Fecha de ejecución: {datetime.datetime.now().astimezone().isoformat(timespec='seconds')}",
  f"Herramienta: openapi-spec-validator {md.version('openapi-spec-validator')} · Python {platform.python_version()}",
  f"Archivo: {spec.split('saas_consumibles/')[-1]}",
  f"SHA-256: {hashlib.sha256(open(spec,'rb').read()).hexdigest()}", "---"]
try:
    validate(d); ok = True; lines.append("Validación OpenAPI 3.1: PASS")
except Exception as e:
    ok = False; lines.append(f"Validación OpenAPI 3.1: FAIL ({str(e).splitlines()[0]})")
lines.append(f"Rutas: {len(d.get('paths',{}))} · Esquemas: {len(d.get('components',{}).get('schemas',{}))}")
prefix_ok = all(True for _ in d['paths']) and d['servers'][0]['url'].endswith('/internal/labcontrol/v1')
lines.append(f"Prefijo aprobado /internal/labcontrol/v1: {'PASS' if prefix_ok else 'FAIL'}")
posts = [(p, m) for p, ops in d['paths'].items() for m in ops if m == 'post']
idem = all(any(x.get('$ref','').endswith('idempotencyKey') for x in d['paths'][p][m].get('parameters',[])) for p, m in posts)
lines.append(f"Todos los POST exigen Idempotency-Key ({len(posts)}): {'PASS' if idem else 'FAIL'}")
sec = {k for s in d.get('security',[]) for k in s} == {'oidc','hmac'}
lines.append(f"Seguridad global OIDC + HMAC: {'PASS' if sec else 'FAIL'}")
open(out,'w',encoding='utf8').write("\n".join(lines)+"\n"); print("\n".join(lines))
sys.exit(0 if ok and prefix_ok and idem and sec else 1)
