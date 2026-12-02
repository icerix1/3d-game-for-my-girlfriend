// Estado del cuerpo: necesidades, aliento, mochila con peso, heridas y enfermedades.

const clamp = (v, a = 0, b = 100) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

export const ITEMS = {
  palo: { name: 'Palos', w: 0.4 }, lena: { name: 'Leña', w: 2 }, yesca: { name: 'Yesca', w: 0.1 },
  hoja: { name: 'Hojas', w: 0.1 }, hierba: { name: 'Hierbas', w: 0.1 }, pila: { name: 'Pilas', w: 0.1 },
  piedra: { name: 'Piedras', w: 0.5 }, antorcha: { name: 'Antorchas', w: 0.5 },
  nuez: { name: 'Nueces', w: 0.05 }, raiz: { name: 'Raíces', w: 0.2 }, raizC: { name: 'Raíces asadas', w: 0.2 }, huevo: { name: 'Huevos', w: 0.1 }, huevoC: { name: 'Huevos asados', w: 0.1 },
  carne: { name: 'Carne cruda', w: 0.5 }, carneC: { name: 'Carne asada', w: 0.5 }, ahumado: { name: 'Ahumado', w: 0.3 },
  pescado: { name: 'Pescado crudo', w: 0.4 }, pescadoC: { name: 'Pescado asado', w: 0.4 }, hongo: { name: 'Hongos', w: 0.05 }, hongoC: { name: 'Hongos asados', w: 0.05 },
};
export const PARTS = ['Brazo izq.', 'Brazo der.', 'Pierna izq.', 'Pierna der.'];
const SPOIL = { carne: 1500, pescado: 1500, carneC: 2600, pescadoC: 2600, huevo: 3200 };

export class Survival {
  constructor(msg) {
    this.msg = msg;
    this.stats = { health: 100, hunger: 70, thirst: 60, energy: 80, warmth: 60, sanity: 85, stamina: 100 };
    this.inv = { palo: 0, lena: 0, yesca: 0, hoja: 0, hierba: 0, pila: 0, piedra: 0, antorcha: 0, pescado: 0, pescadoC: 0, hongo: 0, hongoC: 0, nuez: 0, raiz: 0, raizC: 0, huevo: 0, huevoC: 0, carne: 0, carneC: 0, ahumado: 0 };
    this.tools = { filo: false, lanza: false, poncho: false, manta: false, bolsa: false, hacha: false, brujula: false, cantimplora: false };
    this.canteen = 0;           // tragos de agua buena en la cantimplora (hasta 3)
    this.fresh = {};            // cuánto le queda a cada comida fresca antes de echarse a perder
    this.ember = 0;             // brasas en la lata: segundos que les quedan
    this.chill = 0;             // resfrío por dormir a la intemperie: da fiebre hasta que descansás bien
    this.toxicMush = 0;         // cuántos de los hongos que llevás son de los malos (no se nota a simple vista)
    this.can = null;            // null | 'vacia' | 'sucia' | 'limpia'
    this.wounds = [];           // { part, type: 'cut'|'leech', t, bandaged, infected, x, y }
    this.poison = 0; this.parasites = 0;
    this.wet = 0; this.winded = false; this.rainFill = 0;
    this.cause = 'el agotamiento';
    this.dirty = true;          // hay que redibujar el panel del cuerpo
  }

  weight() { let w = this.can ? 0.4 : 0; for (const k in this.inv) w += this.inv[k] * ITEMS[k].w; return w; }
  maxW() { return this.tools.bolsa ? 15 : 10; }   // la mochila grande de la camioneta carga la mitad más
  get overloaded() { return this.weight() > this.maxW() * 0.75; }
  add(k, n = 1) {
    if (this.weight() + ITEMS[k].w * n > this.maxW() + 0.001) { this.msg('No podés cargar más peso.'); return false; }
    this.inv[k] += n; if (this.onAdd) this.onAdd(k, n); return true;
  }
  invText() {
    const parts = Object.keys(this.inv).filter((k) => this.inv[k] > 0).map((k) => `${ITEMS[k].name} ${this.inv[k]}`);
    if (this.can) parts.push(`Lata (${this.can === 'vacia' ? 'vacía' : this.can === 'sucia' ? 'agua sin hervir' : 'agua limpia'})`);
    return (parts.length ? parts.join(' · ') : 'Mochila vacía') + ` — ${this.weight().toFixed(1)}/${this.maxW()} kg`;
  }

  // ---------- heridas ----------
  hurt(type, leg) {
    if (this.wounds.length >= 6) return;
    const part = (leg ? 2 : 0) + (Math.random() < 0.5 ? 0 : 1);
    this.wounds.push({ part, type, t: 0, bandaged: false, infected: false, herb: false, x: 0.3 + Math.random() * 0.4, y: 0.2 + Math.random() * 0.6 });
    this.dirty = true;
  }
  // Aplica el mejor tratamiento disponible a la herida i. Devuelve un texto de lo que pasó.
  treat(i) {
    const w = this.wounds[i];
    if (!w) return '';
    this.dirty = true;
    if (w.type === 'leech') { this.wounds.splice(i, 1); this.stats.sanity = clamp(this.stats.sanity - 2); return 'Te arrancaste la sanguijuela.'; }
    if (w.infected) {
      if (this.inv.hierba < 1) return 'Está infectada. Necesitás una hierba medicinal (flores blancas).';
      this.inv.hierba--; w.infected = false; w.bandaged = true; w.herb = true; w.t = 0;
      return 'Pusiste la hierba machacada sobre la infección.';
    }
    if (w.bandaged) return 'Ya está vendada. Tiene que cerrar sola.';
    if (this.inv.hierba > 0 && this.inv.hoja < 1) { this.inv.hierba--; w.herb = true; }
    else if (this.inv.hoja > 0) this.inv.hoja--;
    else return 'Necesitás una hoja grande para vendarla.';
    w.bandaged = true; w.t = 0;
    return 'Vendaste el corte con una hoja.';
  }

  statuses() {
    const s = [];
    if (this.wounds.some((w) => w.type === 'cut' && !w.bandaged)) s.push('Sangrando');
    if (this.wounds.some((w) => w.infected)) s.push('Infección');
    if (this.wounds.some((w) => w.type === 'leech')) s.push('Sanguijuelas');
    if (this.fever) s.push('Fiebre');
    if (this.poison > 0) s.push('Envenenado');
    if (this.parasites > 0) s.push('Parásitos');
    if (this.wet > 0.35) s.push('Mojado');
    if (this.overloaded) s.push('Sobrecargado');
    return s;
  }
  get fever() { return this.parasites > 0 || this.chill > 0 || this.wounds.some((w) => w.infected); }

  // Guardado: todo lo que hace falta para retomar la partida.
  save() {
    return { stats: { ...this.stats }, inv: { ...this.inv }, tools: { ...this.tools }, can: this.can, wounds: this.wounds, poison: this.poison, parasites: this.parasites,
      poisonIn: this.poisonIn || 0, parasiteIn: this.parasiteIn || 0, wet: this.wet, toxicMush: this.toxicMush, chill: this.chill, fresh: this.fresh, ember: this.ember, canteen: this.canteen };
  }
  load(d) {
    Object.assign(this.stats, d.stats); Object.assign(this.inv, d.inv); Object.assign(this.tools, d.tools);
    this.can = d.can; this.wounds = d.wounds || []; this.poison = d.poison; this.parasites = d.parasites;
    this.poisonIn = d.poisonIn; this.parasiteIn = d.parasiteIn; this.wet = d.wet; this.toxicMush = d.toxicMush || 0; this.chill = d.chill || 0; this.fresh = d.fresh || {}; this.ember = d.ember || 0; this.canteen = d.canteen || 0; this.dirty = true;
  }
  // Dormir baja la fiebre y limpia el estómago.
  // good = dormiste seco y abrigado; solo así se va el resfrío.
  rest(hours, good = true) {
    const sick = this.parasites > 0 || this.poison > 0 || this.chill > 0;
    if (good) this.chill = Math.max(0, this.chill - hours * 40);
    this.parasites = Math.max(0, this.parasites - hours * 25); this.poison = Math.max(0, this.poison - hours * 30);
    return sick && this.parasites <= 0 && this.poison <= 0 && this.chill <= 0;
  }
  // Comer un hongo de la mochila: puede tocarte uno de los malos.
  mushroomIsBad() {
    const n = this.inv.hongo + this.inv.hongoC, bad = n > 0 && Math.random() < this.toxicMush / n;
    if (bad) this.toxicMush--;
    return bad;
  }

  // ---------- comer y beber ----------
  eat(amount, toxic) {
    const s = this.stats;
    s.hunger = clamp(s.hunger + amount);
    if (toxic) this.poisonIn = 12;   // el veneno tarda en notarse
  }
  drink(amount, clean) {
    const s = this.stats;
    s.thirst = clamp(s.thirst + amount);
    if (!clean && Math.random() < 0.35) this.parasiteIn = 25;
  }

  // c: { day, cloud, rain, byFire, wading, sheltered, moving, sprint, lightOn }
  update(dt, c) {
    const s = this.stats, night = 1 - c.day;
    let dh = 0;
    const lose = (rate, cause) => { dh -= rate; if (rate > 0.1) this.cause = cause; };

    const need = c.need || 1;   // dificultad
    s.hunger = clamp(s.hunger - (0.14 * need + (this.parasites > 0 ? 0.2 : 0)) * dt);
    s.thirst = clamp(s.thirst - (0.2 * need + (this.fever ? 0.1 : 0)) * dt);
    const load = this.weight() / this.maxW();
    s.energy = clamp(s.energy - (c.moving ? (c.sprint ? 0.3 : 0.13) * (1 + (1 - c.day) * 0.45) : 0.08) * (1 + load * 0.5) * dt);

    // Aliento: se gasta corriendo y vuelve al parar.
    if (c.sprint) s.stamina = clamp(s.stamina - (15 + load * 8) * dt);
    else s.stamina = clamp(s.stamina + (c.moving ? 7 : 13) * (s.energy < 20 ? 0.5 : 1) * dt);
    if (s.stamina <= 0) this.winded = true; else if (s.stamina > 30) this.winded = false;

    // Mojarse y secarse
    const rained = c.rain > 0.1 && !c.sheltered;
    if (rained) this.wet = Math.min(1, this.wet + c.rain * 0.03 * dt * (this.tools.poncho ? 0.45 : 1));
    else this.wet = Math.max(0, this.wet - (c.byFire ? 0.04 : 0.006) * dt);
    if (c.wading) this.wet = Math.max(this.wet, 0.6);
    if (rained && this.can === 'vacia' && (this.rainFill += dt * c.rain) > 30) { this.can = 'limpia'; this.rainFill = 0; this.msg('La lata se llenó con agua de lluvia.'); }

    // Temperatura
    let ambient = lerp(11 + (c.cold || 0), 70, c.day) - c.cloud * 8 - this.wet * 28 - (c.wading ? 15 : 0) + (c.sheltered ? (c.walled ? 22 : 8) : 0) + (this.tools.poncho ? 9 : 0) + (this.tools.manta ? 6 : 0);
    if (c.byFire) ambient = Math.max(ambient, 95 - this.wet * 12);
    s.warmth = clamp(s.warmth + (ambient - s.warmth) * 0.03 * dt);

    // Cordura
    let ds = lerp(-0.25, 0.15, c.day) * (c.pace || 1) - c.cloud * 0.05;   // mismo efecto por día o por noche, duren lo que duren
    if (night > 0.5 && c.lightOn) ds += 0.12;
    if (c.byFire) ds += 0.75;
    if (c.sheltered) ds += 0.1;
    if (s.hunger < 25) ds -= 0.1;
    if (s.thirst < 25) ds -= 0.1;
    if (s.energy < 20) ds -= 0.15;
    if (s.warmth < 25) ds -= 0.1;
    if (this.fever) ds -= 0.14;

    // Heridas
    for (let i = this.wounds.length - 1; i >= 0; i--) {
      const w = this.wounds[i];
      w.t += dt * (c.wading && !w.bandaged && w.type === 'cut' ? 3 : 1);
      if (w.type === 'leech') { lose(0.03, 'la pérdida de sangre'); ds -= 0.06; continue; }
      if (w.infected) lose(0.11, 'una infección');
      if (!w.bandaged) {
        lose(0.06, 'la pérdida de sangre');
        if (!w.infected && w.t > 100) { w.infected = true; this.dirty = true; this.msg('Una herida te late y está caliente. Revisate el cuerpo.'); }
      } else if (!w.infected && w.t > (w.herb ? 60 : 120)) { this.wounds.splice(i, 1); this.dirty = true; this.msg('Una herida ya cerró.'); }
    }

    // Enfermedades
    if (this.poisonIn > 0 && (this.poisonIn -= dt) <= 0) {
      this.poison = 80; s.hunger = clamp(s.hunger - 25); s.thirst = clamp(s.thirst - 15);
      this.msg('Se te da vuelta el estómago. Eso que comiste no era bueno.');
    }
    if (this.parasiteIn > 0 && (this.parasiteIn -= dt) <= 0) { this.parasites = 110; this.msg('Te retuerce la panza. El agua sin hervir te cayó mal.'); }
    // Lo fresco se echa a perder: carne y pescado crudos en un día, asados en casi dos. Lo ahumado no.
    for (const k in SPOIL) {
      if (this.inv[k] <= 0) { delete this.fresh[k]; continue; }
      if (this.fresh[k] === undefined) this.fresh[k] = SPOIL[k];
      if ((this.fresh[k] -= dt) <= 0) { this.inv[k] = 0; delete this.fresh[k]; this.msg(ITEMS[k].name + ': se echó a perder. Ahumado hubiera durado.'); }
    }
    if (this.ember > 0 && (this.ember -= dt) <= 0) { this.ember = 0; if (this.can === 'brasas') { this.can = 'vacia'; this.msg('Las brasas de la lata se apagaron.'); } }
    if (this.chill > 0) { this.chill -= dt * 0.25; lose(0.05, 'la fiebre'); }
    if (this.poison > 0) { this.poison -= dt; lose(0.22, 'una intoxicación'); ds -= 0.1; }
    if (this.parasites > 0) this.parasites -= dt;

    s.sanity = clamp(s.sanity + ds * dt);

    if (s.hunger <= 0) lose(0.35, 'el hambre');
    if (s.thirst <= 0) lose(0.5, 'la sed');
    if (s.energy <= 0) lose(0.2, 'el agotamiento');
    if (s.warmth < 25) lose(0.25, 'el frío');
    if (dh === 0 && s.hunger > 40 && s.thirst > 40) dh = 0.12;
    s.health = clamp(s.health + dh * dt);
  }
}

// ---------- Panel para revisarse el cuerpo ----------
const LIMB = {
  arm: 'M22 4 C10 4 8 20 10 40 L14 96 C10 110 8 124 14 140 C22 150 40 150 46 140 C52 124 50 110 46 96 L50 40 C52 20 50 4 38 4 Z',
  leg: 'M16 4 C8 4 6 24 9 50 L14 112 C14 126 4 134 6 144 C8 150 50 150 52 142 C52 132 44 126 44 112 L50 50 C54 24 52 4 44 4 Z',
};

export function renderBody(surv, el, onTreat) {
  surv.dirty = false;
  el.textContent = '';
  PARTS.forEach((name, pi) => {
    const card = document.createElement('div');
    card.className = 'limb';
    const marks = surv.wounds.map((w, i) => ({ w, i })).filter((m) => m.w.part === pi).map(({ w, i }) => {
      const x = 12 + w.x * 36, y = 16 + w.y * 110;
      let shape;
      if (w.type === 'leech') shape = `<ellipse cx="${x}" cy="${y}" rx="4" ry="9" fill="#1a1512" transform="rotate(${w.x * 90} ${x} ${y})"/>`;
      else if (w.bandaged) shape = `<rect x="${x - 13}" y="${y - 7}" width="26" height="14" rx="3" fill="${w.herb ? '#7c9a5a' : '#4f7a3c'}" stroke="#2c4a22"/>`;
      else shape = `${w.infected ? `<circle cx="${x}" cy="${y}" r="12" fill="#a8a23c" opacity=".75"/>` : ''}<path d="M${x - 9} ${y - 4} L${x + 9} ${y + 4}" stroke="#8c1c18" stroke-width="3.5" stroke-linecap="round"/>`;
      return `<g class="wound" data-i="${i}"><circle cx="${x}" cy="${y}" r="17" fill="transparent"/>${shape}</g>`;
    }).join('');
    card.innerHTML = `<svg viewBox="0 0 60 154"><path d="${pi < 2 ? LIMB.arm : LIMB.leg}" fill="#b98f72" stroke="#6e5040" stroke-width="1.5"/>${marks}</svg><span>${name}</span>`;
    el.appendChild(card);
  });
  for (const g of el.querySelectorAll('.wound')) g.addEventListener('click', () => onTreat(+g.dataset.i));
}

export function bodySummary(surv) {
  const n = surv.wounds.length;
  if (!n) return 'No ves ninguna herida.';
  return 'Tocá una herida para tratarla. ' + `Tenés ${surv.inv.hoja} hoja(s) y ${surv.inv.hierba} hierba(s).`;
}
