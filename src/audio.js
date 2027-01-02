// Sonido: grabaciones (assets/snd, CC0) cuando están disponibles, y si alguna falta
// se usa una versión sintetizada con Web Audio. Los sonidos del mundo usan paneo HRTF
// para que con auriculares se ubiquen en el espacio.

const rnd = (a, b) => a + Math.random() * (b - a);
const SAMPLES = ['rain', 'wind', 'fire', 'night', 'stream', 'thunder1', 'thunder2', 'step1', 'step2', 'step3', 'step4',
  'splash1', 'splash2', 'twig1', 'twig2', 'wings', 'owl', 'pant', 'gulp', 'crunch'];

// Repite una grabación encadenando copias con fundido cruzado (no hace falta que el archivo sea un loop perfecto).
class XLoop {
  constructor(audio, name, out, fade = 1.2) { this.a = audio; this.name = name; this.out = out; this.fade = fade; this.next = 0; }
  tick(now) {
    const buf = this.a.buf[this.name];
    if (!buf || now < this.next - 0.3) return;
    const c = this.a.ctx, t = Math.max(now, this.next), src = c.createBufferSource(), g = c.createGain();
    src.buffer = buf;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + this.fade);
    g.gain.setValueAtTime(1, t + buf.duration - this.fade); g.gain.linearRampToValueAtTime(0, t + buf.duration);
    src.connect(g).connect(this.out); src.start(t);
    this.next = t + buf.duration - this.fade;
  }
}

export class GameAudio {
  // hrtf: paneo 3D completo; si es false usa uno más simple y mucho más liviano para el procesador.
  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = 0.9 * v; }
  constructor(hrtf = true) { this.volume = 1; this.hrtf = hrtf; this.ctx = null; this.buf = {}; this.silenceUntil = 0; this.heartT = 0; this.birdT = 5; this.owlT = 30; this.pantT = 0; this.loops = []; }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = this.ctx = new AC();
    const comp = c.createDynamicsCompressor();
    this.master = c.createGain();
    this.master.gain.value = 0.9 * this.volume;
    this.master.connect(comp).connect(c.destination);
    this.analyser = c.createAnalyser();
    this.master.connect(this.analyser);

    const len = c.sampleRate * 2;
    this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // Cada ambiente tiene una entrada sintetizada (syn) que se apaga cuando carga la grabación.
    const ambient = (name, build, out, sampleGain = 1) => {
      const syn = this._gain(1), smp = this._gain(sampleGain);
      build(syn); syn.connect(out); smp.connect(out);
      this.loops.push({ loop: new XLoop(this, name, smp), syn, name });
    };

    // Viento
    this.windFilter = this._filter('lowpass', 320, 0.4);
    this.windGain = this._gain(0.1);
    this.windGain.connect(this.master);
    ambient('wind', (o) => this._loop(this.noise).connect(this.windFilter).connect(o), this.windGain, 2.2);

    // Grillos (de noche)
    this.insectGain = this._gain(0);
    this.insectGain.connect(this.master);
    ambient('night', (o) => this._loop(this._crickets()).connect(o), this.insectGain, 3.5);

    // Lluvia (se apaga un poco bajo techo)
    this.rainGain = this._gain(0);
    this.rainFilter = this._filter('lowpass', 9000, 0.5);
    this.rainGain.connect(this.rainFilter).connect(this.master);
    ambient('rain', (o) => { const g = this._gain(0.35); this._loop(this.noise).connect(this._filter('highpass', 1800, 0.3)).connect(g).connect(o); }, this.rainGain, 2.4);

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
    this.fireGain.connect(this.firePan);
    ambient('fire', (o) => this._loop(this.noise).connect(this._filter('bandpass', 1100, 0.5)).connect(o), this.fireGain, 3);

    // Agua (posicional: la laguna o el arroyo, lo que esté más cerca)
    this.waterPan = this._panner(6);
    this.waterGain = this._gain(0.22);
    this.waterGain.connect(this.waterPan);
    ambient('stream', (o) => this._loop(this.noise).connect(this._filter('bandpass', 650, 0.8)).connect(o), this.waterGain, 2.5);

    // Jadeo
    this.pantGain = this._gain(0);
    this.pantGain.connect(this.master);
    this.pantLoop = new XLoop(this, 'pant', this.pantGain, 0.3);

    this._loadSamples();
  }

  async _loadSamples() {
    await Promise.all(SAMPLES.map(async (n) => {
      try {
        const r = await fetch(`assets/snd/${n}.mp3`);
        if (!r.ok) return;
        this.buf[n] = await this.ctx.decodeAudioData(await r.arrayBuffer());
      } catch { /* queda la versión sintetizada */ }
    }));
    for (const l of this.loops) if (this.buf[l.name]) l.syn.gain.value = 0;
  }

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
    p.panningModel = this.hrtf ? 'HRTF' : 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = 1.3;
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
  // Reproduce una grabación si existe. Devuelve false para que el llamador use el sintetizado.
  _play(names, { pos = null, gain = 1, rate = 1, life = 6, lowpass = 0 } = {}) {
    const have = [].concat(names).filter((n) => this.buf[n]);
    if (!have.length) return false;
    const c = this.ctx, src = c.createBufferSource(), g = this._gain(gain);
    src.buffer = this.buf[have[Math.floor(Math.random() * have.length)]];
    src.playbackRate.value = rate;
    let node = src.connect(g);
    if (lowpass) node = node.connect(this._filter('lowpass', lowpass, 0.5));
    node.connect(pos ? this._at(pos, life) : this.master);
    src.start();
    return true;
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
  step(vol = 0.22, pos = null, wet = false) {
    if (!this.ctx) return;
    if (this._play(wet ? ['splash1', 'splash2'] : ['step1', 'step2', 'step3', 'step4'], { pos, gain: vol * (pos ? 5 : 2.4), rate: rnd(0.9, 1.12), life: 2 })) return;
    const dest = pos ? this._at(pos, 2) : null;
    this._burst({ dest, dur: 0.13, freq: rnd(450, 900), gain: vol });
    this._burst({ dest, dur: 0.07, type: 'bandpass', freq: rnd(2500, 4000), q: 0.7, gain: vol * 0.35, when: 0.02 });
  }
  stepAt(pos) { this.step(0.5, pos); }
  pickup() { if (this.ctx && this.ctx.currentTime - (this._grabT || -1) > 0.5) this._burst({ dur: 0.09, type: 'bandpass', freq: 1800, gain: 0.25 }); }
  // Cada material suena distinto al guardarlo: madera seca, hojas, piedra, metal, comida.
  grab(kind) {
    if (!this.ctx) return;
    this._grabT = this.ctx.currentTime;
    const G = {
      wood: [[0.05, 'bandpass', 520, 0.5], [0.12, 'lowpass', 260, 0.35, 0.03]],
      leaf: [[0.16, 'highpass', 3200, 0.2], [0.1, 'bandpass', 5200, 0.14, 0.07]],
      stone: [[0.035, 'bandpass', 2600, 0.5], [0.05, 'bandpass', 1400, 0.3, 0.02]],
      metal: [[0.05, 'bandpass', 3400, 0.4], [0.2, 'bandpass', 4700, 0.13, 0.02]],
      food: [[0.07, 'lowpass', 700, 0.4], [0.06, 'bandpass', 1500, 0.15, 0.04]],
    }[kind] || [[0.09, 'bandpass', 1800, 0.25]];
    for (const [dur, type, freq, gain, wait] of G) {
      if (wait) setTimeout(() => this._burst({ dur, type, freq, gain }), wait * 1000);
      else this._burst({ dur, type, freq, gain });
    }
  }
  // Dos golpes y un ajuste: algo quedó armado.
  craft() {
    if (!this.ctx) return;
    this._grabT = this.ctx.currentTime;
    [0, 130, 300].forEach((ms, i) => setTimeout(() => this._burst({ dur: 0.06, type: 'bandpass', freq: [420, 380, 900][i], gain: [0.5, 0.45, 0.3][i] }), ms));
  }
  // El soplido de la llama cuando prende.
  ignite() {
    if (!this.ctx) return;
    this._burst({ dur: 0.7, type: 'lowpass', freq: 420, gain: 0.55 });
    setTimeout(() => this._burst({ dur: 0.35, type: 'bandpass', freq: 2400, gain: 0.16 }), 90);
  }
  // Un tono grave y corto cuando encontrás algo que importa.
  sting() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const [f, at, g] of [[146.8, 0, 0.09], [220, 0.16, 0.07], [293.7, 0.34, 0.05]]) {
      const o = this.ctx.createOscillator(), a = this.ctx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      a.gain.setValueAtTime(0, t + at); a.gain.linearRampToValueAtTime(g, t + at + 0.05); a.gain.exponentialRampToValueAtTime(0.0005, t + at + 1.6);
      o.connect(a); a.connect(this.master || this.ctx.destination); o.start(t + at); o.stop(t + at + 1.7);
    }
  }
  eat() {
    if (!this.ctx || this._play('crunch', { gain: 0.9 })) return;
    for (let i = 0; i < 3; i++) this._burst({ dur: 0.08, type: 'bandpass', freq: rnd(700, 1300), q: 2, gain: 0.3, when: i * 0.22 });
  }
  drink() {
    if (!this.ctx || this._play('gulp', { gain: 0.9 })) return;
    for (let i = 0; i < 3; i++) this._burst({ dur: 0.16, type: 'bandpass', freq: rnd(350, 600), q: 4, gain: 0.5, when: i * 0.35 });
  }
  strike() { if (this.ctx) for (let i = 0; i < 3; i++) this._burst({ dur: 0.05, type: 'highpass', freq: 3000, gain: 0.3, when: i * 0.5, attack: 0.001 }); }
  wings(pos) {
    if (!this.ctx || this._play('wings', { pos, gain: 3, life: 3 })) return;
    const p = this._at(pos, 3);
    for (let i = 0; i < 9; i++) this._burst({ dest: p, dur: 0.05, type: 'bandpass', freq: rnd(900, 1600), q: 1, gain: 1.4, when: i * 0.075 });
  }
  thunder(far) {
    if (!this.ctx) return;
    const gain = 1.5 - far * 0.9;
    if (this._play(['thunder1', 'thunder2'], { gain, rate: rnd(0.85, 1.05), lowpass: 6000 - far * 5000 })) return;
    this._burst({ dur: 3.5 + far, freq: 180 - far * 80, gain: gain * 1.6, attack: 0.03 });
    this._burst({ dur: 0.4, freq: 900, gain: gain * (1 - far), attack: 0.002 });
  }

  // ---------- sonidos de la cabeza ----------
  snap(pos) {
    if (!this.ctx || this._play(['twig1', 'twig2'], { pos, gain: 4, rate: rnd(0.85, 1.1), life: 3 })) return;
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
  // Sonidos que dependen de dónde estás: eco en el barranco, gotas cerca del agua, madera que cruje.
  echoSnap(pos) {
    if (!this.ctx) return;
    [[0, 1], [0.3, 0.45], [0.66, 0.2]].forEach(([d, g]) => setTimeout(() => { if (!this._play(['twig1', 'twig2'], { pos, gain: 4 * g, rate: 0.9, life: 3 })) this._burst({ dest: this._at(pos, 2), dur: 0.06, type: 'highpass', freq: 1800, gain: 1.4 * g, attack: 0.001 }); }, d * 1000));
  }
  drip(pos) {
    if (!this.ctx) return;
    const c = this.ctx, p = this._at(pos, 3);
    for (const off of [0, 0.19 + Math.random() * 0.3]) {
      const t = c.currentTime + off, o = c.createOscillator(), g = c.createGain(), f = rnd(700, 1100);
      o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.55, t + 0.07);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.9, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      o.connect(g).connect(p); o.start(t); o.stop(t + 0.14);
    }
  }
  creak(pos) {
    if (!this.ctx) return;
    const c = this.ctx, p = this._at(pos, 4), t = c.currentTime, o = c.createOscillator(), g = c.createGain(), bp = this._filter('bandpass', 520, 4);
    o.type = 'sawtooth'; o.frequency.setValueAtTime(58, t); o.frequency.linearRampToValueAtTime(86, t + 0.7); o.frequency.linearRampToValueAtTime(52, t + 1.5);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(2.2, t + 0.35); g.gain.linearRampToValueAtTime(1.2, t + 0.9); g.gain.linearRampToValueAtTime(0.0001, t + 1.6);
    o.connect(bp).connect(g).connect(p); o.start(t); o.stop(t + 1.7);
  }
  frog(pos) {
    if (!this.ctx) return;
    const c = this.ctx, p = this._at(pos, 3);
    for (const off of [0, 0.32]) {
      const t = c.currentTime + off, o = c.createOscillator(), am = c.createOscillator(), ag = c.createGain(), g = c.createGain();
      o.type = 'square'; o.frequency.value = rnd(150, 210); am.frequency.value = 34; am.connect(ag.gain); ag.gain.value = 0.5;
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.5, t + 0.03); g.gain.linearRampToValueAtTime(0.0001, t + 0.22);
      o.connect(ag).connect(this._filter('lowpass', 900, 1)).connect(g).connect(p); o.start(t); am.start(t); o.stop(t + 0.25); am.stop(t + 0.25);
    }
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
  // s: { pos, fwd, day, sanity, fire, water, rain, wind, roofed, exert }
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
    for (const lp of this.loops) lp.loop.tick(now);

    // Los volúmenes cambian despacio: se ajustan diez veces por segundo, no en cada cuadro (cada ajuste queda en la cola del audio).
    const mix = (this.mixT = (this.mixT || 0) - dt) <= 0;
    if (mix) this.mixT = 0.1;
    const quiet = now < this.silenceUntil;
    const night = 1 - s.day, dryNight = night * (1 - Math.min(1, s.rain * 2));
    const gust = 0.6 + 0.4 * Math.sin(now * 0.13) * Math.sin(now * 0.31 + 1);
    if (mix) this.windGain.gain.setTargetAtTime(quiet ? 0.015 : (0.12 + night * 0.05 + s.wind * 0.3) * gust, now, quiet ? 0.15 : 1.5);
    if (mix) this.windFilter.frequency.setTargetAtTime(240 + gust * 260 + s.wind * 300, now, 1);
    if (mix) this.insectGain.gain.setTargetAtTime(quiet ? 0 : dryNight * 0.07, now, quiet ? 0.08 : 2);
    if (mix) this.rainGain.gain.setTargetAtTime(s.rain * 0.55, now, 1.5);
    if (mix) this.rainFilter.frequency.setTargetAtTime(s.roofed ? 1400 : 9000, now, 0.4);

    const mad = Math.max(0, 1 - s.sanity / 50);
    if (mix) this.droneGain.gain.setTargetAtTime(mad * 0.5, now, 2);
    if (mix) this.ringGain.gain.setTargetAtTime(Math.max(0, 1 - s.sanity / 25) * 0.012, now, 2);
    if (s.sanity < 45) {
      this.heartT -= dt;
      if (this.heartT <= 0) { this._heart(0.25 + mad * 0.6); this.heartT = 1.25 - mad * 0.6; }
    }

    // Jadeo al quedarse sin aliento
    if (this.buf.pant) { if (s.exert > 0.05) this.pantLoop.tick(now); if (mix) this.pantGain.gain.setTargetAtTime(s.exert * 0.8, now, 0.4); }
    else if (s.exert > 0.3 && (this.pantT -= dt) <= 0) {
      this.pantT = 0.75 - s.exert * 0.25;
      this._burst({ dur: 0.3, type: 'bandpass', freq: 900, q: 0.8, gain: 0.12 * s.exert, attack: 0.08 });
    }

    if (s.day > 0.6 && !quiet && s.rain < 0.3) {
      this.birdT -= dt * (1 + Math.max(0, 1 - Math.abs((s.hour || 12) - 6.8) / 1.7) * 4) * (1 - (s.cloud || 0) * 0.85);   // y se callan cuando se viene la tormenta   // al amanecer cantan mucho más
      if (this.birdT <= 0) {
        const a = Math.random() * 6.28, r = rnd(12, 30);
        this._bird({ x: pos.x + Math.cos(a) * r, y: pos.y + 7, z: pos.z + Math.sin(a) * r });
        this.birdT = rnd(2.5, 9);
      }
    }
    if (night > 0.7 && !quiet && s.rain < 0.3 && (this.owlT -= dt) <= 0) {
      this.owlT = rnd(40, 110);
      const a = Math.random() * 6.28;
      this._play('owl', { pos: { x: pos.x + Math.cos(a) * 25, y: pos.y + 8, z: pos.z + Math.sin(a) * 25 }, gain: 6, life: 5 });
    }

    if (s.water) {
      this._place(this.waterPan, s.water.x, s.water.y, s.water.z);
      if (mix) this.waterGain.gain.setTargetAtTime(s.water.stream ? 0.4 : 0.2, now, 1);
    }
    if (s.fire) {
      this._place(this.firePan, s.fire.x, s.fire.y + 0.3, s.fire.z);
      if (mix) this.fireGain.gain.setTargetAtTime(0.35 * s.fire.k, now, 0.3);
      if (!this.buf.fire && Math.random() < dt * 7 * s.fire.k) {
        this._burst({ dest: this.firePan, dur: rnd(0.015, 0.04), type: 'highpass', freq: rnd(1500, 4000), gain: rnd(0.3, 1), attack: 0.001 });
      }
    } else if (mix) this.fireGain.gain.setTargetAtTime(0, now, 0.2);
  }
}
