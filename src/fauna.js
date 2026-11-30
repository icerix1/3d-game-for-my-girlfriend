import * as THREE from 'three';
import { heightAt } from './terrain.js';

// Animales inofensivos: pájaros que salen volando, un ciervo que huye, y ojos que brillan con la linterna.
// Ninguno ataca ni se acerca.

const rnd = (a, b) => a + Math.random() * (b - a);

function makeDeer() {
  const mat = new THREE.MeshLambertMaterial({ color: 0x6e5238 }), dark = new THREE.MeshLambertMaterial({ color: 0x3a2a1c });
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.75, 4, 8).rotateZ(Math.PI / 2), mat);
  body.position.y = 0.95;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 0.55, 7), mat);
  neck.position.set(0.55, 1.3, 0); neck.rotation.z = -0.6;
  const head = new THREE.Group();
  head.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.15, 0.14), mat));
  for (const s of [-1, 1]) {
    const antler = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.016, 0.42, 4), dark);
    antler.position.set(-0.08, 0.25, s * 0.07); antler.rotation.set(s * 0.4, 0, 0.2);
    const tine = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.01, 0.2, 4), dark);
    tine.position.set(0.02, 0.33, s * 0.12); tine.rotation.set(s * 0.9, 0, -0.5);
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.11, 4), mat);
    ear.position.set(-0.13, 0.1, s * 0.1); ear.rotation.x = s * 0.9;
    head.add(antler, tine, ear);
  }
  head.position.set(0.76, 1.56, 0);
  const legs = [];
  for (const [x, z] of [[0.38, 0.13], [0.38, -0.13], [-0.4, 0.13], [-0.4, -0.13]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 0.8, 5).translate(0, -0.4, 0), mat);
    leg.position.set(x, 0.82, z); g.add(leg); legs.push(leg);
  }
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 4), new THREE.MeshLambertMaterial({ color: 0xd8d0c0 }));
  tail.position.set(-0.68, 1.05, 0); tail.rotation.z = 1.9;
  g.add(body, neck, head, tail);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.userData = { legs, head };
  g.visible = false;
  return g;
}

export function createFauna(scene, audio) {
  // Pájaros: dos triángulos que aletean
  const wing = new THREE.BufferGeometry();
  wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.09, 0, 0, -0.09, 0.28, 0, 0], 3));
  wing.computeVertexNormals();
  const birdMat = new THREE.MeshBasicMaterial({ color: 0x0b0c0d, side: THREE.DoubleSide });
  const birds = [];
  for (let i = 0; i < 7; i++) {
    const b = new THREE.Group();
    const l = new THREE.Mesh(wing, birdMat), r = new THREE.Mesh(wing, birdMat);
    r.scale.x = -1; b.add(l, r); b.visible = false;
    b.userData = { l, r, v: new THREE.Vector3(), life: 0, ph: Math.random() * 6 };
    scene.add(b); birds.push(b);
  }
  // Una manada chica: un macho, una hembra y una cría que se mueven juntos.
  const deer = new THREE.Group();
  {
    const legs = [];
    let head = null;
    [[0, 0, 1], [1.9, 1.3, 0.86], [-1.4, 2.1, 0.62]].forEach(([x, z, sc], i) => {
      const d = makeDeer(); d.visible = true; d.position.set(x, 0, z); d.scale.setScalar(sc); d.rotation.y = i * 0.5;
      legs.push(...d.userData.legs); if (!head) head = d.userData.head;
      if (i) d.userData.head.children.forEach((c, k) => { if (k > 0 && k % 3 !== 0) c.visible = false; });   // sin cuernos
      deer.add(d);
    });
    deer.userData = { legs, head }; deer.visible = false;
  }
  scene.add(deer);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xcfe8a0, fog: false });
  const eyes = new THREE.Group();
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.022, 6, 5), eyeMat); e.position.x = s * 0.055; eyes.add(e); }
  eyes.visible = false;
  scene.add(eyes);

  let birdT = rnd(25, 50), deerT = rnd(40, 90), eyeT = rnd(30, 70), eyeLife = 0, deerState = 0, deerDir = 0;
  const ahead = (s, dist, spread) => {
    const a = s.yaw + Math.PI + rnd(-spread, spread);
    return { x: s.pos.x + Math.sin(a) * dist, z: s.pos.z + Math.cos(a) * dist };
  };

  return {
    eyes, deer,
    // s: { pos, yaw, day (0..1), moving, lightOn, sanity, rain, fogRange, t }
    update(dt, s) {
      // --- bandada que sale volando cuando pasás cerca ---
      if (s.day > 0.5 && s.moving && s.rain < 0.3 && (birdT -= dt) <= 0) {
        birdT = rnd(45, 110);
        const o = ahead(s, rnd(5, 9), 0.9), y = heightAt(o.x, o.z) + 0.3, n = 3 + Math.floor(Math.random() * 4);
        const dir = Math.random() * 6.28;
        for (let i = 0; i < n; i++) {
          const b = birds[i], u = b.userData;
          b.position.set(o.x + rnd(-1, 1), y, o.z + rnd(-1, 1));
          u.v.set(Math.cos(dir + rnd(-0.5, 0.5)) * rnd(4, 6), rnd(3, 5), Math.sin(dir + rnd(-0.5, 0.5)) * rnd(4, 6));
          u.life = rnd(5, 7); b.visible = true;
          b.rotation.y = Math.atan2(-u.v.z, u.v.x);
        }
        audio.wings({ x: o.x, y: y + 1, z: o.z });
      }
      for (const b of birds) {
        const u = b.userData;
        if (u.life <= 0) continue;
        u.life -= dt; b.position.addScaledVector(u.v, dt);
        const f = Math.sin(s.t * 26 + u.ph) * 0.9;
        u.l.rotation.z = f; u.r.rotation.z = -f;
        if (u.life <= 0) b.visible = false;
      }

      // --- ciervo: aparece lejos, mira, y huye si te acercás ---
      if (deerState === 0 && s.day > 0.35 && s.rain < 0.5 && (deerT -= dt) <= 0) {
        const o = ahead(s, Math.min(40, s.fogRange * 0.5), 0.5);
        deer.position.set(o.x, heightAt(o.x, o.z), o.z);
        deer.rotation.y = rnd(0, 6.28); deer.visible = true; deerState = 1; deerT = rnd(25, 45);
      }
      if (deerState) {
        const dx = deer.position.x - s.pos.x, dz = deer.position.z - s.pos.z, d = Math.hypot(dx, dz), u = deer.userData;
        if (deerState === 1) {
          u.head.rotation.y = Math.sin(s.t * 0.6) * 0.5;
          if (d < 19 || (deerT -= dt) <= 0) { deerState = 2; deerDir = Math.atan2(dz, dx) + rnd(-0.4, 0.4); audio.stepAt({ x: deer.position.x, y: s.pos.y, z: deer.position.z }); }
        } else {
          deer.position.x += Math.cos(deerDir) * 9 * dt; deer.position.z += Math.sin(deerDir) * 9 * dt;
          deer.position.y = heightAt(deer.position.x, deer.position.z) + Math.abs(Math.sin(s.t * 9)) * 0.25;
          deer.rotation.y = -deerDir;
          u.legs.forEach((l, i) => { l.rotation.z = Math.sin(s.t * 18 + (i < 2 ? 0 : Math.PI)) * 0.9; });
          if (d > Math.max(55, s.fogRange)) { deer.visible = false; deerState = 0; deerT = rnd(120, 260); }
        }
      }

      // --- ojos que devuelven la luz de la linterna ---
      if (!eyes.visible && s.day < 0.25 && s.lightOn && (eyeT -= dt) <= 0) {
        eyeT = rnd(50, 130);
        const o = ahead(s, rnd(15, 21), 0.35);
        // Normalmente es un animal bajo. Con la cabeza mal, a veces están a la altura de una persona.
        const tall = s.sanity < 30 && Math.random() < 0.5;
        eyes.position.set(o.x, heightAt(o.x, o.z) + (tall ? 1.7 : rnd(0.45, 0.95)), o.z);
        eyes.visible = true; eyeLife = rnd(4, 9);
      }
      if (eyes.visible) {
        eyes.lookAt(s.pos.x, eyes.position.y, s.pos.z);
        const d = Math.hypot(eyes.position.x - s.pos.x, eyes.position.z - s.pos.z);
        eyes.scale.setScalar(Math.random() < 0.01 ? 0.01 : 1);   // parpadeo
        if ((eyeLife -= dt) <= 0 || d < 10 || !s.lightOn) eyes.visible = false;
      }
    },
  };
}
