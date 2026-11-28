// Clima: despejado -> nublado -> lluvia -> tormenta, con transiciones suaves y relámpagos.

const rnd = (a, b) => a + Math.random() * (b - a);
const TARGET = {
  clear: { cloud: 0.05, rain: 0, wind: 0.15 },
  overcast: { cloud: 0.75, rain: 0, wind: 0.35 },
  rain: { cloud: 0.95, rain: 0.55, wind: 0.5 },
  storm: { cloud: 1, rain: 1, wind: 1 },
};
const NEXT = {
  clear: () => 'overcast',
  overcast: () => (Math.random() < 0.6 ? 'rain' : 'clear'),
  rain: () => (Math.random() < 0.4 ? 'storm' : 'overcast'),
  storm: () => 'rain',
};

export class Weather {
  constructor(start) {
    this.kind = TARGET[start] ? start : 'clear';
    this.left = this.kind === 'clear' ? rnd(170, 260) : rnd(70, 140);
    this.cloud = TARGET[this.kind].cloud; this.rain = TARGET[this.kind].rain; this.wind = TARGET[this.kind].wind;
    this.flash = 0; this.bolt = rnd(4, 10); this.pulses = [];
    this.onThunder = null;   // (distancia 0..1) => void
  }
  update(dt) {
    if ((this.left -= dt) <= 0) {
      this.kind = NEXT[this.kind]();
      this.left = this.kind === 'clear' ? rnd(200, 380) : this.kind === 'storm' ? rnd(60, 110) : rnd(80, 160);
    }
    const t = TARGET[this.kind], k = Math.min(1, dt * 0.07);
    this.cloud += (t.cloud - this.cloud) * k;
    this.rain += (t.rain - this.rain) * k * 1.4;
    this.wind += (t.wind - this.wind) * k;

    // Relámpagos: dos o tres destellos seguidos, y el trueno llega después según la distancia.
    this.flash = Math.max(0, this.flash - dt * 6);
    if (this.kind === 'storm' && this.rain > 0.7 && (this.bolt -= dt) <= 0) {
      this.bolt = rnd(6, 18);
      const far = Math.random();
      this.pulses = [0, rnd(0.08, 0.16), rnd(0.25, 0.4)].slice(0, 2 + (Math.random() < 0.5 ? 1 : 0)).map((d) => ({ d, p: 1 - far * 0.6 }));
      if (this.onThunder) setTimeout(() => this.onThunder(far), 300 + far * 2600);
    }
    for (const p of this.pulses) if ((p.d -= dt) <= 0 && !p.done) { p.done = true; this.flash = Math.max(this.flash, p.p); }
    this.pulses = this.pulses.filter((p) => !p.done);
  }
}
