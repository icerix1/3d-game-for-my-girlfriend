// Todo el sonido se genera con Web Audio: no hay archivos de audio.
// Los sonidos "de miedo" usan paneo HRTF para que con auriculares se ubiquen en el espacio.

const rnd = (a, b) => a + Math.random() * (b - a);

export class GameAudio {
  constructor() { this.ctx = null; this.silenceUntil = 0; this.heartT = 0; this.birdT = 5; }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = this.ctx = new AC();
    const comp = c.createDynamicsCompressor();
    this.master = c.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(comp).connect(c.destination);
    this.analyser = c.createAnalyser();
    this.master.connect(this.analyser);

    const len = c.sampleRate * 2;
    this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // Viento
    this.windFilter = this._filter('lowpass', 320, 0.4);
    this.windGain = this._gain(0.1);
    this._loop(this.noise).connect(this.windFilter).connect(this.windGain).connect(this.master);

    // Grillos (de noche)
    this.insectGain = this._gain(0);
    this._loop(this._crickets()).connect(this.insectGain).connect(this.master);

    // Zumbido grave y pitido fino: suben cuando baja la cordura
    this.droneGain = this._gain(0);
    const lp = this._filter('lowpass', 110, 1);
    for (const f of [41, 43.7]) {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
      o.connect(lp); o.start();
    }
    lp.connect(this.droneGain).connect(this.master);
    this.ringGain = this._gain(0);
    const ring = c.createOscillator(); ring.frequency.value = 3150; ring.connect(this.ringGain).connect(this.master); ring.start();

    // Fogata (posicional)
    this.firePan = this._panner(2.5);
    this.fireGain = this._gain(0);
    this._loop(this.noise).connect(this._filter('bandpass', 1100, 0.5)).connect(this.fireGain).connect(this.firePan);

    // Laguna (posicional, sirve para orientarse)
    this.waterPan = this._panner(7);
    const wg = this._gain(0.22);
    this._loop(this.noise).connect(this._filter('bandpass', 650, 0.8)).connect(wg).connect(this.waterPan);
  }

  setWater(x, y, z) { if (this.ctx) this._place(this.waterPan, x, y, z); }

  // ---------- utilidades ----------
  _gain(v) { const g = this.ctx.createGain(); g.gain.value = v; return g; }
  _filter(type, freq, q) { const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; return f; }
  _loop(buffer) { const s = this.ctx.createBufferSource(); s.buffer = buffer; s.loop = true; s.start(0, Math.random()); return s; }
  _place(p, x, y, z) {
    if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; }
    else p.setPosition(x, y, z);
  }
  _panner(ref = 2) {
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = 1.3;
    p.connect(this.master);
    return p;
  }
  // Panner temporal en una posición del mundo.
  _at(pos, life = 5) {
    const p = this._panner(2);
    this._place(p, pos.x, pos.y, pos.z);
    setTimeout(() => p.disconnect(), life * 1000);
    return p;
  }
  _burst({ dest, dur = 0.1, type = 'lowpass', freq = 800, q = 1, gain = 0.3, when = 0, attack = 0.005 }) {
    const c = this.ctx, t = c.currentTime + when;
    const src = c.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(this._filter(type, freq, q)).connect(g).connect(dest || this.master);
    src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
  }
  _crickets() {
    const c = this.ctx, sr = c.sampleRate, len = sr * 4;
    const buf = c.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let v = 0; v < 4; v++) {
        const f = Math.round(rnd(3700, 5200)), period = 4 / Math.round(rnd(6, 11)), phase = Math.random(), amp = rnd(0.12, 0.3);
        for (let i = 0; i < len; i++) {
          const t = i / sr;
          const tp = ((t / period + phase) % 1) * period;
          if (tp < 0.096) {
            const pp = tp % 0.032;
            if (pp < 0.018) d[i] += Math.sin(6.2832 * f * t) * Math.sin((Math.PI * pp) / 0.018) * amp;
          }
        }
      }
    }
    return buf;
  }

  // ---------- sonidos del mundo ----------
  step(vol = 0.22, pos = null) {
    if (!this.ctx) return;
    const dest = pos ? this._at(pos, 2) : null;
    this._burst({ dest, dur: 0.13, freq: rnd(450, 900), gain: vol });
    this._burst({ dest, dur: 0.07, type: 'bandpass', freq: rnd(2500, 4000), q: 0.7, gain: vol * 0.35, when: 0.02 });
  }
  pickup() { if (this.ctx) this._burst({ dur: 0.09, type: 'bandpass', freq: 1800, gain: 0.25 }); }
  eat() { if (!this.ctx) return; for (let i = 0; i < 3; i++) this._burst({ dur: 0.08, type: 'bandpass', freq: rnd(700, 1300), q: 2, gain: 0.3, when: i * 0.22 }); }
  drink() { if (!this.ctx) return; for (let i = 0; i < 3; i++) this._burst({ dur: 0.16, type: 'bandpass', freq: rnd(350, 600), q: 4, gain: 0.5, when: i * 0.35 }); }

  // ---------- sonidos de la cabeza ----------
  snap(pos) {
    if (!this.ctx) return;
    const p = this._at(pos, 3);
    this._burst({ dest: p, dur: 0.05, type: 'highpass', freq: 1800, gain: 1.6, attack: 0.001 });
    this._burst({ dest: p, dur: 0.16, type: 'bandpass', freq: 900, gain: 0.9, when: 0.03 });
  }
  knock(pos) {
    if (!this.ctx) return;
    const c = this.ctx, p = this._at(pos, 4);
    for (let i = 0; i < 3; i++) {
      const t = c.currentTime + i * 0.42;
      const o = c.createOscillator(), g = c.createGain();
      o.frequency.setValueAtTime(190, t); o.frequency.exponentialRampToValueAtTime(110, t + 0.12);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(2.2, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      o.connect(g).connect(p); o.start(t); o.stop(t + 0.2);
      this._burst({ dest: p, dur: 0.05, type: 'bandpass', freq: 500, q: 2, gain: 1, when: i * 0.42 });
    }
  }
  whisper(pos) {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime + 0.05, dur = rnd(2.2, 3.8);
    const p = this._at(pos, dur + 1.5);
    const src = c.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const bp = this._filter('bandpass', 1500, 5), hp = this._filter('highpass', 700, 0.7), g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    let t = t0;
    while (t < t0 + dur) {
      const syl = rnd(0.09, 0.25);
      bp.frequency.setValueAtTime(rnd(900, 3100), t);
      g.gain.linearRampToValueAtTime(rnd(1.2, 2.6), t + syl * 0.3);
      g.gain.linearRampToValueAtTime(0.05, t + syl);
      t += syl + (Math.random() < 0.2 ? 0.28 : 0.02);
      g.gain.setValueAtTime(0.05, t);
    }
    g.gain.linearRampToValueAtTime(0.0001, t + 0.1);
    src.connect(bp).connect(hp).connect(g).connect(p);
    src.start(t0); src.stop(t + 0.3);
  }
  breath(pos) {
    if (!this.ctx) return;
    const c = this.ctx, p = this._at(pos, 9);
    const src = c.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const bp = this._filter('bandpass', 650, 0.9), g = c.createGain();
    let t = c.currentTime + 0.05;
    g.gain.setValueAtTime(0.0001, t);
    for (let i = 0; i < 3; i++) {
      bp.frequency.setValueAtTime(800, t);
      g.gain.linearRampToValueAtTime(0.9, t + 0.8); g.gain.linearRampToValueAtTime(0.0001, t + 1.1);
      bp.frequency.setValueAtTime(480, t + 1.2);
      g.gain.linearRampToValueAtTime(1.1, t + 1.7); g.gain.linearRampToValueAtTime(0.0001, t + 2.5);
      t += 2.7;
    }
    src.connect(bp).connect(g).connect(p);
    src.start(); src.stop(t + 0.2);
  }
  silence(seconds) { if (this.ctx) this.silenceUntil = this.ctx.currentTime + seconds; }

  _heart(vol) {
    const c = this.ctx;
    for (const off of [0, 0.26]) {
      const t = c.currentTime + off;
      const o = c.createOscillator(), g = c.createGain();
      o.frequency.setValueAtTime(72, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.14);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(off ? vol * 0.7 : vol, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.25);
    }
  }
  _bird(pos) {
    const c = this.ctx, p = this._at(pos, 3);
    const o = c.createOscillator(), g = c.createGain();
    let t = c.currentTime + 0.02;
    g.gain.setValueAtTime(0.0001, t);
    const n = 2 + Math.floor(Math.random() * 3), base = rnd(2200, 3600);
    for (let i = 0; i < n; i++) {
      o.frequency.setValueAtTime(base * rnd(0.9, 1.1), t);
      o.frequency.linearRampToValueAtTime(base * rnd(1.1, 1.4), t + 0.07);
      g.gain.linearRampToValueAtTime(0.5, t + 0.02); g.gain.linearRampToValueAtTime(0.0001, t + 0.1);
      t += rnd(0.13, 0.2);
    }
    o.connect(g).connect(p); o.start(); o.stop(t + 0.1);
  }

  // ---------- por frame ----------
  update(dt, s) {
    const c = this.ctx;
    if (!c) return;
    const now = c.currentTime, l = c.listener, { pos, fwd } = s;
    if (l.positionX) {
      l.positionX.value = pos.x; l.positionY.value = pos.y; l.positionZ.value = pos.z;
      l.forwardX.value = fwd.x; l.forwardY.value = fwd.y; l.forwardZ.value = fwd.z;
      l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
    } else {
      l.setPosition(pos.x, pos.y, pos.z); l.setOrientation(fwd.x, fwd.y, fwd.z, 0, 1, 0);
    }

    const quiet = now < this.silenceUntil;
    const night = 1 - s.day;
    const gust = 0.6 + 0.4 * Math.sin(now * 0.13) * Math.sin(now * 0.31 + 1);
    this.windGain.gain.setTargetAtTime(quiet ? 0.015 : (0.14 + night * 0.06) * gust, now, quiet ? 0.15 : 1.5);
    this.windFilter.frequency.setTargetAtTime(240 + gust * 260, now, 1);
    this.insectGain.gain.setTargetAtTime(quiet ? 0 : night * 0.07, now, quiet ? 0.08 : 2);

    const mad = Math.max(0, 1 - s.sanity / 50);
    this.droneGain.gain.setTargetAtTime(mad * 0.5, now, 2);
    this.ringGain.gain.setTargetAtTime(Math.max(0, 1 - s.sanity / 25) * 0.012, now, 2);
    if (s.sanity < 45) {
      this.heartT -= dt;
      if (this.heartT <= 0) { this._heart(0.25 + mad * 0.6); this.heartT = 1.25 - mad * 0.6; }
    }

    if (s.day > 0.6 && !quiet) {
      this.birdT -= dt;
      if (this.birdT <= 0) {
        const a = Math.random() * 6.28, r = rnd(12, 30);
        this._bird({ x: pos.x + Math.cos(a) * r, y: pos.y + 7, z: pos.z + Math.sin(a) * r });
        this.birdT = rnd(2.5, 9);
      }
    }

    if (s.fire) {
      this._place(this.firePan, s.fire.x, s.fire.y + 0.3, s.fire.z);
      this.fireGain.gain.setTargetAtTime(0.35 * s.fire.k, now, 0.3);
      if (Math.random() < dt * 7 * s.fire.k) {
        this._burst({ dest: this.firePan, dur: rnd(0.015, 0.04), type: 'highpass', freq: rnd(1500, 4000), gain: rnd(0.3, 1), attack: 0.001 });
      }
    } else this.fireGain.gain.setTargetAtTime(0, now, 0.2);
  }
}
