import { heightAt } from './terrain.js';
// El "director" del terror psicológico. No existe ninguna criatura:
// todo lo que pasa acá son sonidos y pequeños cambios del mundo ligados a la cordura.

const rnd = (a, b) => a + Math.random() * (b - a);

export class Mind {
  constructor(game) {
    this.g = game;
    this.next = 18;
    this.followT = 0; this.ambT = 30;
    this.last = '';
  }

  // Un punto fuera de la vista, detrás del jugador.
  behind(dist, spread = 1.0) {
    const { pos, yaw } = this.g.player;
    const a = yaw + rnd(-spread, spread);
    return { x: pos.x + Math.sin(a) * dist, y: pos.y, z: pos.z + Math.cos(a) * dist };
  }

  onStep() {
    if (this.followT <= 0) return;
    // Pasos que copian los tuyos con un pequeño retraso: cuando frenás, suena uno de más.
    setTimeout(() => this.g.audio.step(0.9, this.behind(rnd(5, 7), 0.4)), 300);
  }

  update(dt) {
    const s = this.g.stats.sanity;
    // Ambiente del lugar, sin relación con la cordura: de tanto en tanto gotea o cruje algo, lejos.
    if ((this.ambT -= dt) <= 0) {
      this.ambT = rnd(35, 80);
      const k = this.g.place(), far = this.behind(rnd(14, 22), 3.1);
      if (k === 'water') { if (this.g.world.day < 0.3) this.g.audio.frog(far); else this.g.audio.drip(far); } else if (k === 'wood' && Math.random() < 0.6) this.g.audio.creak(far);
    }
    if (this.followT > 0) this.followT -= dt;
    if (s >= 70) return;
    this.next -= dt;
    if (this.next > 0) return;
    this.next = (10 + (s / 70) * 38) * rnd(0.6, 1.4) * (this.g.diff ? this.g.diff.scare : 1);
    this.trigger(s);
  }

  trigger(s, force) {
    const g = this.g, a = g.audio, w = g.world;
    const lit = w.litFire(g.player.pos);
    const events = [
      ['snap', 70, () => a.snap(this.behind(rnd(7, 14)))],
      ['silence', 65, () => a.silence(rnd(7, 12))],
      ['follow', 60, () => { this.followT = rnd(14, 24); }],
      ['knock', 55, () => a.knock(this.behind(rnd(14, 24), 1.4))],
      ['flicker', 50, () => { if (g.lightOn) g.flicker = rnd(0.8, 2); else a.snap(this.behind(5)); }],
      ['firelie', 45, () => { if (lit && lit.dist > 14) lit.fire.fake = true; else a.knock(this.behind(18)); }],
      ['whisper', 40, () => a.whisper(this.behind(rnd(1.5, 3), 0.9))],
      ['cairn', 35, () => {
        if (w.cairns.filter((c) => !c.userData.mine).length < 4) { const p = this.behind(rnd(9, 13), 0.5); w.addCairn(p.x, p.z); }
        a.silence(5);
      }],
      ['moved', 38, () => {
        const far = w.cairns.filter((c) => c.userData.mine && Math.hypot(c.position.x - g.player.pos.x, c.position.z - g.player.pos.z) > 25);
        if (!far.length) { a.knock(this.behind(20)); return; }
        const c = far[Math.floor(Math.random() * far.length)];   // una marca tuya ya no está donde la dejaste
        c.position.x += rnd(5, 10) * (Math.random() < 0.5 ? -1 : 1); c.position.z += rnd(5, 10) * (Math.random() < 0.5 ? -1 : 1);
        c.position.y = heightAt(c.position.x, c.position.z);
      }],
      // En el mapa aparece una marca que no dibujaste.
      ['mapmark', 45, () => {
        const ang = Math.random() * 6.28, r = rnd(30, 70);
        const x = Math.max(-180, Math.min(180, g.player.pos.x + Math.cos(ang) * r)), z = Math.max(-180, Math.min(180, g.player.pos.z + Math.sin(ang) * r));
        if (g.ghostMarks.length < 5) g.ghostMarks.push([Math.round(x), Math.round(z)]);
        a.silence(4);
      }],
      // Jurarías que tenías un palo más.
      ['stash', 42, () => { if (g.surv.inv.palo >= 4) g.surv.inv.palo--; else a.snap(this.behind(rnd(6, 10))); }],
      // Depende de dónde estés: eco en un barranco, gotas junto al agua, un tronco que cruje.
      ['place', 66, () => {
        const k = g.place();
        if (k === 'gully') a.echoSnap(this.behind(rnd(8, 14), 1.2)); else if (k === 'water') a.drip(this.behind(rnd(3, 6), 1.2)); else a.creak(this.behind(rnd(7, 12), 1.4));
      }],
      ['breath', 30, () => a.breath(this.behind(1.2, 0.5))],
    ];
    let pool = events.filter((e) => s < e[1] && e[0] !== this.last);
    if (force) pool = events.filter((e) => e[0] === force);
    if (!pool.length) return;
    const ev = pool[Math.floor(Math.random() * pool.length)];
    this.last = ev[0];
    ev[2]();
  }
}
