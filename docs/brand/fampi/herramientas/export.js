// Exporta PNG transparentes y videos WebM con transparencia de FAMPI.
// Uso: node export.js <ruta a playwright> <ruta a ffmpeg> <carpeta de salida>
const { chromium } = require(process.argv[2]);
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path');
const [, , pw, ffmpeg, outDir] = process.argv;
const svg = fs.readFileSync(path.join(__dirname, '../../../../spi_front/public/brand/fampi/fampi.svg'), 'utf8').replace('width="640" height="1040" ', '');
const rig = fs.readFileSync(path.join(__dirname, '../../../../spi_front/public/brand/fampi/fampi-rig.js'), 'utf8');
const page = (w, h) => `<!DOCTYPE html><html><body style="margin:0;background:transparent">
<div style="position:absolute;left:${w * 0.18}px;top:${h * 0.1}px;width:${w * 0.64}px;height:${h * 0.86}px">${svg.replace('<svg ', '<svg style="width:100%;height:100%;overflow:visible" ')}</div>
<script>${rig}</script><script>window.rig=new FampiRig(document.getElementById('fampi'));</script></body></html>`;
(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch();
  // PNG en alta resolución
  const stills = { 'fampi-reposo': {}, 'fampi-saludo': { anim: 'wave', t: 1.4 }, 'fampi-celebra': { anim: 'celebrate', t: 1 }, 'fampi-senala': { anim: 'point', t: 1.3 } };
  const p1 = await browser.newPage({ viewport: { width: 1640, height: 2200 } });
  await p1.setContent(page(1640, 2200));
  for (const [name, s] of Object.entries(stills)) {
    await p1.evaluate(s => rig.pose(s.anim ? FampiRig.mix(FampiRig.at(s.anim, s.t)) : {}), s);
    await p1.screenshot({ path: path.join(outDir, name + '.png'), omitBackground: true });
  }
  // Videos WebM (VP9 con canal alfa) de cada animación
  const W = 720, H = 960, fps = 30;
  const p2 = await browser.newPage({ viewport: { width: W, height: H } });
  await p2.setContent(page(W, H));
  for (const name of ['wave', 'dance', 'jump', 'celebrate', 'point']) {
    const dur = await p2.evaluate(n => FampiRig.ANIMS[n].dur, name);
    const out = path.join(outDir, `fampi-${name}.webm`);
    const ff = spawn(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', '-',
      '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '24', '-auto-alt-ref', '0', out], { stdio: ['pipe', 'ignore', 'inherit'] });
    const n = Math.round(dur * fps);
    for (let i = 0; i <= n; i++) {
      const t = i / fps;
      await p2.evaluate(([nm, t, d]) => rig.pose(FampiRig.mix(FampiRig.at('idle', t % FampiRig.ANIMS.idle.dur), FampiRig.at(nm, t),
        (t > d * 0.55 && t < d * 0.55 + 0.26) ? FampiRig.at('blink', t - d * 0.55) : null)), [name, t, dur]);
      const buf = await p2.screenshot({ type: 'png', omitBackground: true });
      if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    }
    ff.stdin.end(); await new Promise(r => ff.on('close', r));
  }
  await browser.close(); console.log('ok');
})();
