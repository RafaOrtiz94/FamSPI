// Plantilla E2E de mejoras UX en el staging local (front 3101, API 8090).
// Copiar al scratchpad, completar la sección "MEJORAS" y ejecutar desde la raíz del repo:
//   STPW=$(gcloud secrets versions access latest --secret=STAGING_TEST_USERS_PASSWORD --project=famspi-sbox) \
//     node <scratchpad>/e2e.js <carpeta-capturas> prueba.<rol>
// Nunca escribir la contraseña en el archivo.
const path = require('path');
const { chromium } = require(path.resolve('spi_front/node_modules/playwright'));

const out = process.argv[2];
const USER = process.argv[3] || 'prueba.jefe_ti';
const PW = process.env.STPW;
const BASE = 'http://localhost:3101';

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  const apiErr = [];
  page.on('response', (r) => {
    if (r.url().includes(':8090') && r.status() >= 400) apiErr.push(`${r.status()} ${r.request().method()} ${r.url()}`);
  });
  const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
  const overflow = async (tag) => console.log(tag, 'overflow', await page.evaluate(() => document.documentElement.scrollWidth - innerWidth));
  const go = async (route, wait = 6000) => { await page.goto(BASE + route); await page.waitForTimeout(wait); };

  // Login (el primer goto a veces da ERR_ABORTED: se ignora y se espera).
  try { await page.goto(`${BASE}/login`, { timeout: 60000 }); } catch { /* calentamiento */ }
  await page.waitForTimeout(3000);
  const alt = page.getByRole('button', { name: /pasantes/i });
  if (await alt.count()) await alt.first().click();
  await page.getByPlaceholder('Usuario').fill(USER);
  await page.getByPlaceholder('Contraseña').fill(PW);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(6000);

  // ── MEJORAS: una verificación impresa por mejora ─────────────────────────
  await go('/dashboard/<modulo>');
  await overflow('lista');
  // console.log('mejora 1', await page.getByText(/.../).count());
  await shot('ux_lista');

  console.log('apiErr', JSON.stringify(apiErr));
  await browser.close();
})().catch((e) => { console.error('ERR', e.message.split('\n')[0]); process.exit(1); });
