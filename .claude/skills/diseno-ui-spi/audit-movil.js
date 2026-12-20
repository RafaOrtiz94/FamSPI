// Auditoria MOVIL de FamSPI (skill diseno-ui-spi, seccion 8). NO guardes la contrasena en este archivo.
//
// Uso (staging local arriba: scripts/staging_local.ps1):
//   1. Lee el secreto:  gcloud secrets versions access latest --secret=STAGING_TEST_USERS_PASSWORD --project=famspi-sbox
//   2. Copia este archivo DENTRO del proyecto (p. ej. .playwright-mcp/audit.js; el MCP de Playwright solo lee ahi),
//      cambia __PASSWORD__ por el valor, ajusta CONFIG (rol y rutas) y ejecutalo con browser_run_code_unsafe { filename }.
//   3. BORRA la copia al terminar (lleva la contrasena).
// Resultado por ruta: desborde (px que sobran en horizontal), offenders, textoChico (<12 px), botonesPequenos (<32 px),
// columnasAplastadas. Meta: desborde 0, columnasAplastadas vacio, y textoChico/botonesPequenos solo del layout general
// (barra de instalar, campana, rotulos de la barra inferior, banner de staging). Espera ~4-5 s por ruta: el staging tarda.
async (page) => {
  const CONFIG = {
    rol: 'jefe_ti',
    rutas: ['/dashboard/ti', '/dashboard/ti/workspace', '/dashboard/ti/workspace/reportes', '/dashboard/ti/workspace/reportes/kpis/nuevo', '/dashboard/ti/dispositivos', '/dashboard/ti/activos', '/dashboard/ti/actas', '/dashboard/ti/modulos', '/dashboard/ti/shortcut-token'],
    ancho: 375, alto: 812,
  };
  const PW = '__PASSWORD__';
  await page.setViewportSize({ width: CONFIG.ancho, height: CONFIG.alto });
  await page.goto('http://localhost:3101/login', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.context().clearCookies();
  await page.goto('http://localhost:3101/login', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(900);
  const b = page.getByRole('button', { name: /pasantes/i });
  if (await b.count()) await b.first().click();
  await page.waitForTimeout(400);
  await page.getByPlaceholder('Usuario').fill('prueba.' + CONFIG.rol);
  await page.getByPlaceholder('Contraseña').fill(PW);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(3200);

  const medir = () => {
    const vw = window.innerWidth;
    const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const inScroller = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') { const r = p.getBoundingClientRect(); if (r.right <= vw + 1) return true; } } return false; };
    const nombre = (el) => el.tagName.toLowerCase() + '.' + String(el.className && el.className.baseVal === undefined ? el.className : '').split(/\s+/).slice(0, 3).join('.') + ' "' + (el.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 24) + '"';
    const all = Array.from(document.querySelectorAll('body *')).filter(vis);
    const offenders = all.filter(el => el.getBoundingClientRect().right > vw + 2 && !inScroller(el) && !el.closest('[aria-hidden=true]')).slice(0, 6).map(el => nombre(el) + ' right=' + Math.round(el.getBoundingClientRect().right));
    const small = []; let smallCount = 0, tiny = 0; let minSize = 99;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const n = walker.currentNode; const t = n.nodeValue.trim(); if (t.length < 2) continue;
      const el = n.parentElement; if (!el || !vis(el) || el.closest('script,style,svg')) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < minSize) minSize = fs;
      if (fs < 12) { smallCount++; if (fs < 10) tiny++; if (small.length < 5) small.push(fs + 'px "' + t.slice(0, 22) + '"'); }
    }
    const taps = Array.from(document.querySelectorAll('button,a[href],[role=tab],input:not([type=hidden]):not([type=checkbox]):not([type=radio]),select,textarea')).filter(vis).filter(el => { const r = el.getBoundingClientRect(); return r.right > 0 && r.left < vw && (r.height < 32 || r.width < 32) && (el.innerText || el.getAttribute('aria-label') || '').trim().length > 0; });
    const squeezed = all.filter(el => { const r = el.getBoundingClientRect(); const t = (el.innerText || '').trim(); return t.length >= 14 && r.width < 64 && r.height > 48 && el.children.length < 3; }).slice(0, 4).map(nombre);
    return { desborde: Math.max(0, document.documentElement.scrollWidth - vw), offenders, textoChico: smallCount, textoMinusculoMenor10: tiny, tamMinTexto: minSize, ejemplosChico: small, botonesPequenos: taps.length, ejBotones: taps.slice(0, 4).map(nombre), columnasAplastadas: squeezed };
  };

  const out = [];
  for (const r of CONFIG.rutas) {
    await page.goto('http://localhost:3101' + r, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3800);
    out.push({ ruta: r.replace('/dashboard', ''), final: page.url().replace('http://localhost:3101', '').replace('/dashboard', ''), ...(await page.evaluate(medir)) });
  }
  return out;
}
