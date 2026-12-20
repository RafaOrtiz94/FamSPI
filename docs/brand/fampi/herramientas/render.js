const { chromium } = require(process.argv[2]);
const { spawn } = require('child_process');
(async () => {
  const [,, pw, html, ffmpeg, out, fpsS, durS, only] = process.argv;
  const fps = +fpsS, dur = +durS;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.goto('file:///' + html);
  await page.waitForTimeout(500);
  if (only) { // stills
    for (const t of only.split(',')) { await page.evaluate(x => render(x), +t); await page.screenshot({ path: out.replace('.mp4', `_${t}.png`) }); }
    await browser.close(); return;
  }
  const ff = spawn(ffmpeg, ['-y','-f','image2pipe','-framerate',String(fps),'-c:v','png','-i','-','-c:v','libx264','-pix_fmt','yuv420p','-crf','17','-preset','medium','-movflags','+faststart', out], { stdio: ['pipe','ignore','inherit'] });
  for (let i = 0; i < fps * dur; i++) {
    await page.evaluate(x => render(x), i / fps);
    const buf = await page.screenshot({ type: 'png' });
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
  }
  ff.stdin.end(); await new Promise(r => ff.on('close', r)); await browser.close(); console.log('ok');
})();
