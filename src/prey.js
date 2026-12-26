import * as THREE from 'three';
import { heightAt, waterDepth } from './terrain.js';

// Animales chicos que se pueden cazar: conejos y perdices. No atacan nunca: comen, escuchan y huyen.
// Cuanto más despacio te acercás, más cerca te dejan llegar.

const rnd = (a, b) => a + Math.random() * (b - a);

function makeRabbit() {
  const fur = new THREE.MeshLambertMaterial({ color: 0x7a6a55 }), g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8).scale(0.17, 0.12, 0.11), fur); body.position.y = 0.13;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.065, 9, 7), fur); head.position.set(0.17, 0.2, 0);
  const tail = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 5), new THREE.MeshLambertMaterial({ color: 0xd8d2c4 })); tail.position.set(-0.17, 0.15, 0);
  g.add(body, head, tail);
  for (const s of [-1, 1]) { const ear = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.09, 3, 6), fur); ear.position.set(0.15, 0.3, s * 0.03); ear.rotation.z = 0.25; g.add(ear); }
  return g;
}
function makePartridge() {
  const a = new THREE.MeshLambertMaterial({ color: 0x6b5a48 }), b = new THREE.MeshLambertMaterial({ color: 0xb8a88c }), g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8).scale(0.13, 0.11, 0.1), a); body.position.y = 0.13;
  const belly = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6).scale(0.1, 0.07, 0.085), b); belly.position.set(0.03, 0.09, 0);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), a); head.position.set(0.12, 0.24, 0);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.035, 5).rotateZ(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x3a2c20 })); beak.position.set(0.175, 0.235, 0);
  g.add(body, belly, head, beak);
  return g;
}

export function createPrey(scene, shadows) {
  const list = [];
  for (let i = 0; i < 8; i++) {
    const kind = i < 5 ? 'rabbit' : 'partridge', mesh = kind === 'rabbit' ? makeRabbit() : makePartridge();
    mesh.traverse((o) => { if (o.isMesh) o.castShadow = shadows; });
    mesh.visible = false; scene.add(mesh);
    list.push({ kind, mesh, x: 0, z: 0, state: 'gone', t: rnd(4, 30), dir: 0, hop: Math.random() * 6, moveT: 0 });
  }
  const api = {
    list, near: null,
    // s: { pos, moving, sprint, slow, day, rain, stock }. stock: caza menor que queda; en cero no vuelve ninguno y los que andan se van
    update(dt, s) {
      let near = null;
      for (const a of list) {
        const dx = a.x - s.pos.x, dz = a.z - s.pos.z, d = Math.hypot(dx, dz);
        if (a.state === 'gone') {
          if ((a.t -= dt) > 0 || s.day < 0.3 || s.rain > 0.5 || s.stock < 1) continue;
          const ang = Math.random() * 6.283, r = rnd(22, 34), x = s.pos.x + Math.cos(ang) * r, z = s.pos.z + Math.sin(ang) * r;
          if (waterDepth(x, z) > -0.4 || Math.hypot(x, z) > 175) { a.t = 3; continue; }
          a.x = x; a.z = z; a.state = 'idle'; a.dir = Math.random() * 6.283; a.moveT = rnd(1, 4); a.mesh.visible = true;
          continue;
        }
        if (a.state === 'idle') {
          // Te oyen de lejos si corrés, de cerca si caminás, y casi encima si vas despacio o estás quieto.
          // Sin caza que quede se espantan todos: si no, con una sola pieza de cupo se podían cazar los ocho que andaban.
          const alert = s.sprint ? 12 : s.moving ? (s.slow ? 3.4 : 7.5) : 3;
          if (d < alert || s.stock < 1) { a.state = 'flee'; a.t = rnd(4, 6); a.dir = Math.atan2(dz, dx) + rnd(-0.5, 0.5); }
          else if ((a.moveT -= dt) <= 0) { a.moveT = rnd(1.5, 5); a.dir += rnd(-1.2, 1.2); a.hopLeft = 0.5; }
          if (a.hopLeft > 0) { a.hopLeft -= dt; a.x += Math.cos(a.dir) * 1.2 * dt; a.z += Math.sin(a.dir) * 1.2 * dt; a.hop += dt * 14; }
          if (d > 70) { a.state = 'gone'; a.t = rnd(5, 20); a.mesh.visible = false; continue; }
          if (!near || d < near.d) near = { a, d };
        } else {
          const sp = a.kind === 'rabbit' ? 7.5 : 5.5;
          a.x += Math.cos(a.dir) * sp * dt; a.z += Math.sin(a.dir) * sp * dt; a.hop += dt * 22; a.dir += rnd(-1, 1) * dt * 2;
          if ((a.t -= dt) <= 0 || d > 45) { a.state = 'gone'; a.t = rnd(25, 70); a.mesh.visible = false; continue; }
        }
        const fly = a.kind === 'partridge' && a.state === 'flee' ? Math.min(3, (5 - a.t) * 1.6) : 0;
        a.mesh.position.set(a.x, heightAt(a.x, a.z) + Math.abs(Math.sin(a.hop)) * (a.state === 'flee' ? 0.16 : 0.05) + fly, a.z);
        a.mesh.rotation.y = -a.dir;
      }
      api.near = s.stock < 1 ? null : near;   // el que recién salió disparado no cuenta como presa a tiro
    },
    // Lanzazo: más fácil cuanto más cerca (bonus: lo que suma la punta de piedra). Devuelve el tipo de animal si acertaste.
    hunt(bonus = 0) {
      const n = api.near;
      if (!n) return null;
      const hit = Math.random() < (n.d < 3 ? 0.8 : n.d < 4.5 ? 0.55 : 0.3) + bonus;
      if (hit) { n.a.state = 'gone'; n.a.t = rnd(40, 90); n.a.mesh.visible = false; api.near = null; return n.a.kind; }
      n.a.state = 'flee'; n.a.t = 5; n.a.dir = Math.random() * 6.283;
      return false;
    },
  };
  return api;
}
