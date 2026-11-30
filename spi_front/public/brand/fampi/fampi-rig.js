/* FAMPI · rig de animación para fampi.svg
 * Uso:
 *   const rig = new FampiRig(document.querySelector('#fampi'));
 *   rig.play('wave');                 // reproduce una animación
 *   rig.play('dance', { loop: true });
 *   rig.pose({ armR: -100, mouth: 'open' }); // pose manual
 * Animaciones: idle, wave, dance, jump, celebrate, point, blink.
 */
(function (global) {
  const PIVOTS = {
    armR: [322, 276], handR: [358, 345],
    armL: [196, 276], handL: [162, 345],
    head: [260, 262], legL: [229, 426], legR: [284, 426],
  };
  const EYES = { L: [223, 163], R: [298, 160] };
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const ease = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
  const seg = (t, a, b) => clamp((t - a) / (b - a));
  const sin = (t, f) => Math.sin(t * Math.PI * 2 * f);
  const env = (t, d, inn = 0.4, out = 0.4) => ease(seg(t, 0, inn)) * (1 - ease(seg(t, d - out, d)));

  const NEUTRAL = {
    armR: 0, handR: 0, armL: 0, handL: 0, head: 0,
    legLy: 0, legLa: 0, legRy: 0, legRa: 0,
    lookX: 0, lookY: 0, blink: 0, mouth: 'smile', bodyY: 0, bodyRot: 0,
  };

  // Cada animación devuelve una pose parcial para el tiempo local t (segundos).
  const ANIMS = {
    idle: { dur: 2.6, fn: (t) => ({
      bodyY: -3 * (1 - Math.cos(t * Math.PI * 2 / 2.6)) / 2,
      head: 1.5 * sin(t, 1 / 2.6), armL: 2 * sin(t, 1 / 2.6), armR: -2 * sin(t, 1 / 2.6),
    }) },
    wave: { dur: 3, fn: (t) => { const e = env(t, 3, 0.45, 0.45); return {
      armR: -86 * e, handR: e * (-66 + 24 * sin(t, 2.2)), head: 4 * e, lookX: -5 * e, lookY: -1 * e,
    }; } },
    dance: { dur: 2.2, fn: (t) => { const a = env(t, 2.2, 0.25, 0.25); const s = sin(t, 1.4); return {
      legLy: a * Math.min(0, -16 * s), legRy: a * Math.min(0, 16 * s),
      legLa: a * Math.max(0, 9 * s), legRa: -a * Math.max(0, -9 * s),
      armL: a * 20 * s, armR: a * 20 * s, head: a * 6 * s, bodyY: -7 * a * Math.abs(s), bodyRot: a * 2 * s,
    }; } },
    jump: { dur: 1.2, fn: (t) => {
      const v = t < 0.18 ? 0 : Math.sin(seg(t, 0.18, 1.05) * Math.PI);
      const crouch = t < 0.18 ? Math.sin(t / 0.18 * Math.PI) : (t > 1.05 ? Math.sin(seg(t, 1.05, 1.2) * Math.PI) : 0);
      return { bodyY: -60 * v + 8 * crouch, armL: 108 * v, armR: -108 * v, handL: 20 * v, handR: -20 * v,
        legLy: -8 * v, legRy: -8 * v, legLa: 10 * v, legRa: -10 * v, mouth: v > 0.2 ? 'open' : 'smile', lookY: -3 * v };
    } },
    celebrate: { dur: 2, fn: (t) => { const e = env(t, 2, 0.3, 0.3); return {
      armL: e * (100 + 12 * sin(t, 2.5)), armR: -e * (100 + 12 * sin(t, 2.5)),
      handL: 25 * e * sin(t, 2.5), handR: -25 * e * sin(t, 2.5),
      bodyY: -10 * e * Math.abs(sin(t, 1.25)), mouth: e > 0.3 ? 'open' : 'smile', head: 4 * e * sin(t, 1.25),
    }; } },
    point: { dur: 2.6, fn: (t) => { const e = env(t, 2.6, 0.4, 0.4); return {
      armR: -76 * e, handR: -14 * e, head: -3 * e, lookX: 7 * e, lookY: 2 * e,
    }; } },
    blink: { dur: 0.26, fn: (t) => ({ blink: Math.sin(clamp(t / 0.26) * Math.PI) }) },
  };

  function FampiRig(svg) {
    this.svg = svg;
    this.el = (id) => svg.querySelector('#' + id);
    this._raf = null;
  }
  FampiRig.PIVOTS = PIVOTS;
  FampiRig.ANIMS = ANIMS;
  FampiRig.NEUTRAL = NEUTRAL;
  FampiRig.ease = ease;

  // Mezcla poses: los ángulos y desplazamientos se suman; mouth/blink toman el valor mayor.
  FampiRig.mix = function (...poses) {
    const out = Object.assign({}, NEUTRAL);
    for (const p of poses) {
      if (!p) continue;
      for (const k in p) {
        if (k === 'mouth') { if (p.mouth === 'open') out.mouth = 'open'; }
        else if (k === 'blink') out.blink = Math.max(out.blink, p.blink);
        else out[k] += p[k];
      }
    }
    return out;
  };

  FampiRig.at = function (name, t) {
    const a = ANIMS[name];
    return a ? a.fn(clamp(t, 0, a.dur)) : {};
  };

  FampiRig.prototype.pose = function (p) {
    const q = Object.assign({}, NEUTRAL, p);
    const rot = (id, ang, tx = 0, ty = 0) => {
      const [cx, cy] = PIVOTS[id];
      this.el(id).setAttribute('transform', `translate(${tx} ${ty}) rotate(${ang} ${cx} ${cy})`);
    };
    rot('armR', q.armR); rot('handR', q.handR); rot('armL', q.armL); rot('handL', q.handL);
    rot('head', q.head); rot('legL', q.legLa, 0, q.legLy); rot('legR', q.legRa, 0, q.legRy);
    this.el('body').setAttribute('transform', `translate(0 ${q.bodyY}) rotate(${q.bodyRot} 256 504)`);
    for (const s of ['L', 'R']) {
      const [cx, cy] = EYES[s];
      const k = Math.max(0.06, 1 - q.blink);
      this.el('eyeOpen' + s).setAttribute('transform', `translate(${cx} ${cy}) scale(1 ${k}) translate(${-cx} ${-cy})`);
      this.el('eyeOpen' + s).setAttribute('opacity', q.blink > 0.82 ? 0 : 1);
      this.el('eyeClosed' + s).setAttribute('opacity', q.blink > 0.82 ? 1 : 0);
      this.el('pupil' + s).setAttribute('transform', `translate(${q.lookX} ${q.lookY})`);
    }
    const open = q.mouth === 'open';
    this.el('mouth').setAttribute('opacity', open ? 0 : 1);
    this.el('mouthOpen').setAttribute('opacity', open ? 1 : 0);
  };

  FampiRig.prototype.stop = function () { if (this._raf) cancelAnimationFrame(this._raf); this._raf = null; };

  // Reproduce una animación (con parpadeo e idle de fondo). opts: { loop, idle }
  FampiRig.prototype.play = function (name, opts = {}) {
    this.stop();
    const a = ANIMS[name] || ANIMS.idle;
    const t0 = performance.now();
    const blinkEvery = 3.1;
    const tick = (now) => {
      let t = (now - t0) / 1000;
      if (opts.loop) t = t % a.dur;
      const tb = ((now - t0) / 1000) % blinkEvery;
      const pose = FampiRig.mix(
        opts.idle === false ? null : FampiRig.at('idle', ((now - t0) / 1000) % ANIMS.idle.dur),
        name === 'idle' ? null : FampiRig.at(name, t),
        tb > blinkEvery - 0.26 ? FampiRig.at('blink', tb - (blinkEvery - 0.26)) : null,
      );
      this.pose(pose);
      if (opts.loop || t < a.dur || name === 'idle') this._raf = requestAnimationFrame(tick);
      else { this._raf = null; if (opts.onEnd) opts.onEnd(); }
    };
    this._raf = requestAnimationFrame(tick);
  };

  global.FampiRig = FampiRig;
})(typeof window !== 'undefined' ? window : globalThis);
