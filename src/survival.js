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
// Qué da cada comida: [proteínas, carbohidratos, grasas, agua]. Las bayas se comen en la planta: no pasan por la mochila.
export const NUTRI = {
  baya: [1, 26, 0, 6], hongo: [4, 9, 0, 3], hongoC: [8, 18, 1, 0], nuez: [3, 3, 13, -1], raiz: [1, 9, 0, -4], raizC: [2, 30, 0, -2],
  huevo: [8, 0, 6, 2], huevoC: [15, 1, 14, 0], pescado: [11, 0, 3, 2], pescadoC: [30, 0, 8, 0], carne: [13, 0, 6, 2], carneC: [38, 0, 18, 0], ahumado: [30, 0, 12, -5],
};
export const MACROS = [['prot', 'Proteínas'], ['carb', 'Carbohidratos'], ['fat', 'Grasas']];
// Males: id → [nombre, qué te hace, cómo se trata]. El orden es el de la lista del cuerpo.
export const AILMENTS = {
  sangrado: ['Sangrando', 'Perdés sangre. Sin vendar, se infecta.', 'Tocá la herida: una hoja grande la venda.'],
  infeccion: ['Infección', 'La herida está caliente. Da fiebre y te saca salud.', 'Hierba medicinal (flores blancas) sobre la herida.'],
  intox: ['Intoxicación', 'Algo que comiste. Perdés salud mientras dura.', 'Dormir. El cuerpo lo saca solo.'],
  sanguijuela: ['Sanguijuelas', 'Te sacan sangre de a poco.', 'Tocalas para arrancarlas.'],
  fiebre: ['Fiebre', 'Tomás más agua y la cabeza no ayuda.', 'Dormir seco y abrigado.'],
  parasitos: ['Parásitos', 'Gastás lo que comés mucho más rápido.', 'Dormir bien. Hervir el agua y cocinar la carne los evita.'],
  deshidratado: ['Deshidratado', 'Recuperás el aliento más despacio.', 'Agua hervida, de lluvia o del aljibe.'],
  sinfuerzas: ['Sin fuerzas', 'Te falta el aliento y te cansás antes.', 'Carbohidratos: bayas, raíces u hongos.'],
  debil: ['Débil', 'La salud no vuelve sola y las heridas tardan en cerrar.', 'Proteínas: carne, pescado o huevos.'],
  sinreservas: ['Sin reservas', 'Sentís más el frío.', 'Grasas: nueces, huevos o carne.'],
  frio: ['Con frío', 'Si seguís bajando, perdés salud.', 'Fuego, techo, poncho o manta.'],
  agotado: ['Agotado', 'Todo cuesta más y la cabeza se resiente.', 'Dormir junto al fuego o bajo techo.'],
};
const EMPTY = 'No te queda nada: perdés salud.';

export class Survival {
  constructor(msg) {
    this.msg = msg;
    this.stats = { health: 100, thirst: 60, energy: 80, warmth: 60, sanity: 85, stamina: 100, prot: 70, carb: 65, fat: 75 };
    // El hambre ya no es una barra: queda como promedio de las tres, solo para el código y las partidas de antes.
    Object.defineProperty(this.stats, 'hunger', { enumerable: false, configurable: true, get() { return (this.prot + this.carb + this.fat) / 3; }, set(v) { this.prot = this.carb = this.fat = clamp(v); } });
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
    this.known = {};            // lo que ya aprendiste: comidas probadas y males que tuviste ('a:<id>')
    this.healing = 0;           // cortes vendados que están cerrando: gastan proteínas
    this.condSig = -1; this.condDirty = true;   // máscara de males: cuando cambia hay que rehacer la lista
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
    if (this.stats.carb < 25) s.push('Sin fuerzas');
    if (this.stats.prot < 25) s.push('Débil');
    if (this.stats.fat < 25) s.push('Sin reservas');
    if (this.wet > 0.35) s.push('Mojado');
    if (this.overloaded) s.push('Sobrecargado');
    return s;
  }
  get fever() { return this.parasites > 0 || this.chill > 0 || this.wounds.some((w) => w.infected); }
  // Lo que anda mal ahora: [{ id, name, effect, cure }]. Primero lo que te está sacando salud, de lo más rápido a lo más lento.
  // Sin `all` devuelve hasta 8 (la hoja del cuerpo). Arma una lista nueva: no llamarla en cada cuadro.
  conditions(all) {
    const s = this.stats, out = [];
    let cut = false, inf = false, leech = false;
    for (const w of this.wounds) { if (w.type === 'leech') leech = true; else if (!w.bandaged) cut = true; if (w.infected) inf = true; }
    // rank < 20: saca salud (el número ordena por cuánto); el resto queda en el orden de la tabla
    const put = (id, on, rank, effect) => { if (on) { const a = AILMENTS[id]; out.push({ id, name: a[0], effect: effect || a[1], cure: a[2], rank: rank < 20 ? rank : 20 + out.length }); } };
    put('sangrado', cut, 8);
    put('infeccion', inf, 7);
    put('intox', this.poison > 0, 2);
    put('sanguijuela', leech, 10);
    put('fiebre', this.fever, this.chill > 0 ? 9 : 20);
    put('parasitos', this.parasites > 0, 20);
    put('deshidratado', s.thirst < 25, s.thirst <= 0 ? 0 : 20, s.thirst <= 0 && 'Te estás muriendo de sed: perdés salud muy rápido.');
    put('sinfuerzas', s.carb < 25, s.carb <= 0 ? 4 : 20, s.carb <= 0 && EMPTY);
    put('debil', s.prot < 25, s.prot <= 0 ? 5 : 20, s.prot <= 0 && EMPTY);
    put('sinreservas', s.fat < 25, s.fat <= 0 ? 6 : 20, s.fat <= 0 && EMPTY);
    put('frio', s.warmth < 35, s.warmth < 25 ? 1 : 20, s.warmth < 25 && 'Te estás congelando: perdés salud rápido.');
    put('agotado', s.energy < 20, s.energy <= 0 ? 3 : 20, s.energy <= 0 && 'No das más: perdés salud.');
    out.sort((a, b) => a.rank - b.rank);
    return all || out.length <= 8 ? out : out.slice(0, 8);
  }
  learn(k) { if (this.known[k]) return false; this.known[k] = 1; return true; }

  // Guardado: todo lo que hace falta para retomar la partida.
  save() {
    return { stats: { ...this.stats }, inv: { ...this.inv }, tools: { ...this.tools }, can: this.can, wounds: this.wounds, poison: this.poison, parasites: this.parasites,
      poisonIn: this.poisonIn || 0, parasiteIn: this.parasiteIn || 0, wet: this.wet, toxicMush: this.toxicMush, chill: this.chill, fresh: this.fresh, ember: this.ember, canteen: this.canteen, known: this.known };
  }
  load(d) {
    // Partidas de antes: tenían una sola barra de hambre; las tres arrancan de ese valor.
    const st = { ...d.stats }; if (st.prot === undefined) st.prot = st.carb = st.fat = (st.hunger ?? 70); delete st.hunger; Object.assign(this.stats, st);
    Object.assign(this.inv, d.inv); Object.assign(this.tools, d.tools);
    this.known = d.known || {}; this.condSig = -1;
    if (!d.known) for (const k in NUTRI) if (this.inv[k] > 0) this.known[k] = 1;   // lo que ya llevabas, ya lo conocés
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
  // food: clave de NUTRI, [prot, carb, grasa, agua], o un número (lo mismo para las tres, como antes).
  eat(food, toxic) {
    const s = this.stats, n = typeof food === 'number' ? null : NUTRI[food] || food;
    s.prot = clamp(s.prot + (n ? n[0] : food)); s.carb = clamp(s.carb + (n ? n[1] : food)); s.fat = clamp(s.fat + (n ? n[2] : food));
    if (n) s.thirst = clamp(s.thirst + n[3]);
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
    const load = this.weight() / this.maxW();
    // Cada cosa se gasta por algo distinto: los carbohidratos con el esfuerzo, las proteínas cerrando heridas y con fiebre, las grasas con el frío.
    const par = this.parasites > 0 ? 2 : 1, fever = this.fever;   // la fiebre se mira una vez por cuadro: el getter recorre las heridas
    s.carb = clamp(s.carb - (0.075 + (c.sprint ? 0.06 : 0) + (c.moving && load > 0.75 ? 0.02 : 0)) * need * par * dt);
    s.prot = clamp(s.prot - (0.05 + Math.min(0.045, 0.015 * this.healing) + (fever ? 0.03 : 0)) * need * par * dt);
    s.fat = clamp(s.fat - (0.035 + 0.03 * clamp((45 - s.warmth) / 20, 0, 1)) * need * par * dt);
    s.thirst = clamp(s.thirst - (0.2 * need + (fever ? 0.1 : 0)) * dt);
    s.energy = clamp(s.energy - (c.moving ? (c.sprint ? 0.3 : 0.13) * (1 + (1 - c.day) * 0.45) : 0.08) * (1 + load * 0.5) * (s.carb < 25 ? 1.25 : 1) * dt);

    // Aliento: se gasta corriendo y vuelve al parar.
    if (c.sprint) s.stamina = clamp(s.stamina - (15 + load * 8) * dt);
    else s.stamina = clamp(s.stamina + (c.moving ? 7 : 13) * (s.energy < 20 ? 0.5 : 1) * (s.carb < 25 ? 0.6 : 1) * (s.thirst < 25 ? 0.6 : 1) * dt);
    if (s.stamina <= 0) this.winded = true; else if (s.stamina > 30) this.winded = false;
    if (s.carb <= 0) this.winded = true;   // sin carbohidratos no hay con qué correr

    // Mojarse y secarse
    const rained = c.rain > 0.1 && !c.sheltered;
    if (rained) this.wet = Math.min(1, this.wet + c.rain * 0.03 * dt * (this.tools.poncho ? 0.45 : 1));
    else this.wet = Math.max(0, this.wet - (c.byFire ? 0.04 : 0.006) * dt);
    if (c.wading) this.wet = Math.max(this.wet, 0.6);
    if (rained && this.can === 'vacia' && (this.rainFill += dt * c.rain) > 30) { this.can = 'limpia'; this.rainFill = 0; this.msg('La lata se llenó con agua de lluvia.'); }

    // Temperatura
    let ambient = lerp(11 + (c.cold || 0), 70, c.day) - c.cloud * 8 - this.wet * 28 - (c.wading ? 15 : 0) + (c.sheltered ? (c.walled ? 22 : 8) : 0) + (this.tools.poncho ? 9 : 0) + (this.tools.manta ? 6 : 0) - (s.fat < 25 ? 8 : 0);
    if (c.byFire) ambient = Math.max(ambient, 95 - this.wet * 12);
    s.warmth = clamp(s.warmth + (ambient - s.warmth) * 0.03 * dt);

    // Cordura
    let ds = lerp(-0.25, 0.15, c.day) * (c.pace || 1) - c.cloud * 0.05;   // mismo efecto por día o por noche, duren lo que duren
    if (night > 0.5 && c.lightOn) ds += 0.12;
    if (c.byFire) ds += 0.75;
    if (c.sheltered) ds += 0.1;
    if (s.prot < 25) ds -= 0.04; if (s.carb < 25) ds -= 0.04; if (s.fat < 25) ds -= 0.04;
    if (s.thirst < 25) ds -= 0.1;
    if (s.energy < 20) ds -= 0.15;
    if (s.warmth < 25) ds -= 0.1;
    if (fever) ds -= 0.14;

    // Heridas
    let healing = 0, sig = 0;
    for (let i = this.wounds.length - 1; i >= 0; i--) {
      const w = this.wounds[i];
      w.t += dt * (w.bandaged && s.prot < 25 ? 0.5 : 1) * (c.wading && !w.bandaged && w.type === 'cut' ? 3 : 1);
      if (w.type === 'leech') { sig |= 4; lose(0.03, 'la pérdida de sangre'); ds -= 0.06; continue; }
      if (w.infected) { sig |= 2; lose(0.11, 'una infección'); }
      if (!w.bandaged) {
        sig |= 1;
        lose(0.06, 'la pérdida de sangre');
        if (!w.infected && w.t > 100) { w.infected = true; this.dirty = true; this.msg('Una herida te late y está caliente. Revisate el cuerpo.'); }
      } else if (!w.infected) {
        if (w.t > (w.herb ? 60 : 120)) { this.wounds.splice(i, 1); this.dirty = true; this.msg('Una herida ya cerró.'); } else healing++;
      }
    }
    this.healing = healing;

    // Enfermedades
    if (this.poisonIn > 0 && (this.poisonIn -= dt) <= 0) {
      this.poison = 80; s.carb = clamp(s.carb - 20); s.prot = clamp(s.prot - 8); s.fat = clamp(s.fat - 8); s.thirst = clamp(s.thirst - 15);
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

    if (s.carb <= 0) lose(0.13, 'la falta de carbohidratos'); if (s.prot <= 0) lose(0.11, 'la falta de proteínas'); if (s.fat <= 0) lose(0.11, 'la falta de grasas');
    if (s.thirst <= 0) lose(0.5, 'la sed');
    if (s.energy <= 0) lose(0.2, 'el agotamiento');
    if (s.warmth < 25) lose(0.25, 'el frío');
    // La salud vuelve sola si hay proteínas; bien comido y sin sed, vuelve casi al doble.
    const m = Math.min(s.prot, s.carb, s.fat); if (dh === 0 && s.thirst > 40 && s.prot >= 25) dh = m >= 60 ? 0.16 : 0.09;
    s.health = clamp(s.health + dh * dt);

    // Máscara de males: un bit por cada renglón de la lista y por cada texto "en cero". Solo enteros: corre en cada cuadro.
    if (this.poison > 0) sig |= 8; if (this.chill > 0) sig |= 16; if (this.parasites > 0) sig |= 32;
    if (s.thirst < 25) sig |= 64; if (s.thirst <= 0) sig |= 128;
    if (s.carb < 25) sig |= 256; if (s.carb <= 0) sig |= 512;
    if (s.prot < 25) sig |= 1024; if (s.prot <= 0) sig |= 2048;
    if (s.fat < 25) sig |= 4096; if (s.fat <= 0) sig |= 8192;
    if (s.warmth < 35) sig |= 16384; if (s.warmth < 25) sig |= 32768;
    if (s.energy < 20) sig |= 65536; if (s.energy <= 0) sig |= 131072;
    if (sig !== this.condSig) { this.condSig = sig; this.dirty = this.condDirty = true; }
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
  const n = surv.wounds.length, tail = ' ' + (surv.wet > 0.35 ? 'Mojado' : 'Seco') + ', ' + (surv.stats.warmth < 35 ? 'con frío' : 'abrigado') + '.';
  if (!n) return 'No ves ninguna herida.' + tail;
  return 'Tocá una herida para tratarla. ' + `Tenés ${surv.inv.hoja} hoja(s) y ${surv.inv.hierba} hierba(s).` + tail;
}
