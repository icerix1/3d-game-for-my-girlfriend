import * as THREE from 'three';
import { createForest, Builder, Scatter, grassGeometry, fernGeometry, bushGeometry, patchWind, U } from './vegetation.js';
import { createSky, createWater } from './fx.js';

export const WORLD = {
  size: 400,
  radius: 185,
  pond: { x: 45, z: -35, r: 21 },
  waterY: 0,
};

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(x, z) {
  const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export const smooth = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
export const lerp = (a, b, t) => a + (b - a) * t;

export function heightAt(x, z) {
  let h = (vnoise(x * 0.012, z * 0.012) - 0.5) * 14 + (vnoise(x * 0.05 + 40, z * 0.05) - 0.5) * 3;
  const d = Math.hypot(x - WORLD.pond.x, z - WORLD.pond.z);
  // Borde elevado alrededor de la laguna y después la hondonada.
  const ring = 1 - smooth(22, 32, d);
  h += (Math.max(h, 0.6) - h) * ring;
  const k = 1 - smooth(8, 20, d);
  h += (-1.3 - h) * k;
  return h;
}

// Profundidad del agua en un punto (negativa = tierra seca). Solo hay agua en la laguna.
export function waterDepth(x, z) {
  if (Math.hypot(x - WORLD.pond.x, z - WORLD.pond.z) > WORLD.pond.r) return -99;
  return WORLD.waterY - heightAt(x, z);
}

export function createWorld(scene, tex, Q) {
  const rng = mulberry32(1337);
  const rand = (a, b) => a + rng() * (b - a);
  const S = WORLD.size;
  const shadows = Q.shadow > 0;
  const pondDist = (x, z) => Math.hypot(x - WORLD.pond.x, z - WORLD.pond.z);

  // ---------- Terreno ----------
  const tGeo = new THREE.PlaneGeometry(S, S, 140, 140);
  tGeo.rotateX(-Math.PI / 2);
  const tp = tGeo.attributes.position, tuv = tGeo.attributes.uv;
  const colors = new Float32Array(tp.count * 3);
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), z = tp.getZ(i);
    const y = heightAt(x, z);
    tp.setY(i, y);
    tuv.setXY(i, x / 4.5, z / 4.5);
    // Tinte: manchas más verdes (musgo) y más secas, barro oscuro junto al agua.
    const n = vnoise(x * 0.06 + 7, z * 0.06), n2 = vnoise(x * 0.25, z * 0.25 + 3);
    let r = lerp(0.42, 0.72, n) * (0.85 + n2 * 0.3), g = lerp(0.62, 0.7, n) * (0.85 + n2 * 0.3), b = lerp(0.36, 0.6, n);
    if (pondDist(x, z) < 26) { const m = smooth(0.7, -0.3, y) * 0.55; r *= 1 - m; g *= 1 - m; b *= 1 - m; }
    colors[i * 3] = r; colors[i * 3 + 1] = g; colors[i * 3 + 2] = b;
  }
  tGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  tGeo.computeVertexNormals();
  const terrain = new THREE.Mesh(tGeo, new THREE.MeshLambertMaterial({ map: tex.ground.map, normalMap: tex.ground.normalMap, vertexColors: true }));
  terrain.receiveShadow = shadows;
  scene.add(terrain);

  // ---------- Agua y cielo ----------
  const water = createWater(WORLD.pond.r);
  water.position.set(WORLD.pond.x, WORLD.waterY, WORLD.pond.z);
  scene.add(water);
  const sky = createSky(scene);

  // ---------- Árboles ----------
  const grid = new Map();
  const CELL = 4;
  const addSolid = (x, z, r) => {
    const k = Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push({ x, z, r });
  };
  const placements = [];
  while (placements.length < 2400) {
    const x = rand(-S / 2, S / 2), z = rand(-S / 2, S / 2);
    if (pondDist(x, z) < 23 || Math.hypot(x, z) < 5) continue;
    const q = rng();
    placements.push({ x, z, y: heightAt(x, z) - 0.25, rot: rand(0, 6.28), s: rand(0.75, 1.3), v: q < 0.08 ? 3 : Math.floor(q * 3 / 1.0001) % 3 });
  }
  const forest = createForest(scene, tex, Q, placements, rng);
  for (const p of placements) addSolid(p.x, p.z, forest.variants[p.v].radius * p.s);

  // ---------- Rocas ----------
  const rockGeo = new THREE.IcosahedronGeometry(1, 2);
  const rp = rockGeo.attributes.position;
  for (let i = 0; i < rp.count; i++) {
    const x = rp.getX(i), y = rp.getY(i), z = rp.getZ(i);
    const k = 0.72 + vnoise(x * 1.6 + 5, y * 1.6 + z * 1.6) * 0.55;
    rp.setXYZ(i, x * k, y * k * 0.75, z * k);
  }
  rockGeo.computeVertexNormals();
  const rockMat = new THREE.MeshLambertMaterial({ map: tex.rock.map, normalMap: tex.rock.normalMap });
  const ROCKS = 240;
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, ROCKS);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < ROCKS; i++) {
    const x = rand(-S / 2, S / 2), z = rand(-S / 2, S / 2);
    const big = i < 45 && Math.hypot(x, z) > 8 && pondDist(x, z) > 26;
    const s = big ? rand(1.2, 2.6) : rand(0.2, 0.7);
    dummy.position.set(x, heightAt(x, z) + s * 0.15, z);
    dummy.rotation.set(rand(0, 6), rand(0, 6), rand(0, 6));
    dummy.scale.set(s, s, s); dummy.updateMatrix();
    rocks.setMatrixAt(i, dummy.matrix);
    if (big) addSolid(x, z, s * 0.85);
  }
  rocks.frustumCulled = false; rocks.castShadow = shadows; rocks.receiveShadow = shadows;
  scene.add(rocks);

  // ---------- Pasto y helechos ----------
  const grassMat = (r) => patchWind(new THREE.MeshLambertMaterial({ map: tex.atlas, color: 0xb0b89c, alphaTest: 0.4, side: THREE.DoubleSide }), 'grass', r);
  const ground = (min) => (x, z, h) => {
    if (h < min || pondDist(x, z) < 17 || Math.abs(x) > S / 2 || Math.abs(z) > S / 2) return null;
    return vnoise(x * 0.09, z * 0.09 + 20) < 0.3 ? null : heightAt(x, z);
  };
  const grass = new Scatter(scene, grassGeometry(), grassMat(Q.grassR), Q.grass, Q.grassR, ground(0), 11);
  const fernR = Q.grassR * 1.5;
  const ferns = new Scatter(scene, fernGeometry(), grassMat(fernR), Q.ferns, fernR, ground(0.25), 23);

  // ---------- Objetos con los que se interactúa ----------
  const items = [];
  const stickGeo = new THREE.CylinderGeometry(0.035, 0.055, 1.3, 6, 3).rotateZ(Math.PI / 2);
  const sp = stickGeo.attributes.position;
  for (let i = 0; i < sp.count; i++) sp.setZ(i, sp.getZ(i) + Math.sin(sp.getX(i) * 2.4) * 0.07);
  stickGeo.computeVertexNormals();
  const stickMat = new THREE.MeshLambertMaterial({ map: tex.bark.map, color: 0xd8c0a0 });
  for (let i = 0; i < 170; i++) {
    const range = i < 14 ? 22 : S / 2 - 10;
    const x = rand(-range, range), z = rand(-range, range);
    if (pondDist(x, z) < 18) continue;
    const m = new THREE.Mesh(stickGeo, stickMat);
    m.position.set(x, heightAt(x, z) + 0.06, z);
    m.rotation.y = rand(0, 6.28);
    m.castShadow = shadows;
    scene.add(m);
    items.push({ type: 'stick', x, z, mesh: m, alive: true });
  }
  const bushGeo = bushGeometry(rng);
  const bushMat = patchWind(new THREE.MeshLambertMaterial({ map: tex.atlas, color: 0xa8b8a0, alphaTest: 0.45, side: THREE.DoubleSide }), 'none');
  const berryGeo = new THREE.SphereGeometry(0.045, 6, 5);
  const berryMat = new THREE.MeshLambertMaterial({ color: 0xc0142c, emissive: 0x200004 });
  const bb = new Builder();
  for (let j = 0; j < 12; j++) {
    const a = rand(0, 6.28), e = rand(0.1, 1.2);
    bb.add(berryGeo, new THREE.Matrix4().makeTranslation(Math.cos(a) * Math.cos(e) * 0.7, 0.35 + Math.sin(e) * 0.65, Math.sin(a) * Math.cos(e) * 0.7));
  }
  const berriesGeo = bb.build();
  for (let i = 0; i < 80; i++) {
    const range = i < 5 ? 30 : S / 2 - 10;
    const x = rand(-range, range), z = rand(-range, range);
    if (pondDist(x, z) < 22 || Math.hypot(x, z) < 4) continue;
    const g = new THREE.Group();
    const b = new THREE.Mesh(bushGeo, bushMat);
    b.scale.setScalar(1.35); g.add(b);
    const berries = new THREE.Mesh(berriesGeo, berryMat);
    g.add(berries);
    g.position.set(x, heightAt(x, z), z);
    g.rotation.y = rand(0, 6.28);
    scene.add(g);
    items.push({ type: 'bush', x, z, mesh: g, berries, alive: true, full: true, regrow: 0 });
  }

  // ---------- Luces ----------
  const hemi = new THREE.HemisphereLight(0xbfd3e6, 0x3a3426, 1);
  const sun = new THREE.DirectionalLight(0xfff0dd, 2);
  if (shadows) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(Q.shadow, Q.shadow);
    const c = sun.shadow.camera;
    c.left = c.bottom = -Q.shadowR; c.right = c.top = Q.shadowR; c.near = 1; c.far = 220;
    sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.06;
  }
  scene.add(hemi, sun, sun.target);
  scene.fog = new THREE.FogExp2(0x7f8f8a, 0.02);
  const fireLight = new THREE.PointLight(0xff8a3c, 0, 24, 1.5);
  if (Q.fireShadow) {
    fireLight.castShadow = true;
    fireLight.shadow.mapSize.set(512, 512);
    fireLight.shadow.camera.near = 0.3; fireLight.shadow.camera.far = 24;
    fireLight.shadow.bias = -0.004;
  }
  scene.add(fireLight);

  const col = (h) => new THREE.Color(h);
  const C = {
    horD: col(0x9db3bd), horN: col(0x04070c), horDusk: col(0xd08a5a),
    zenD: col(0x3f6fa3), zenN: col(0x010308), zenDusk: col(0x2c3552),
    hemiD: col(0xbfd3e6), hemiN: col(0x22335e), gndD: col(0x3a3426), gndN: col(0x07090a),
    sunHi: col(0xfff1dc), sunLo: col(0xff9a55), moon: col(0x9db4ff),
  };
  const env = { horizon: new THREE.Color(), zenith: new THREE.Color(), lightDir: new THREE.Vector3(), lightCol: new THREE.Color(), fogRange: 100, fire: null };
  const sunDir = new THREE.Vector3(), snap = new THREE.Vector3();

  // ---------- Fogatas ----------
  const fires = [];
  const logGeo = new THREE.CylinderGeometry(0.07, 0.085, 0.95, 6).rotateZ(Math.PI / 2);
  const logMat = new THREE.MeshLambertMaterial({ map: tex.bark.map, color: 0x9a8a7a });
  const emberGeo = new THREE.CircleGeometry(0.3, 10).rotateX(-Math.PI / 2);

  function buildFire(x, z) {
    const g = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const l = new THREE.Mesh(logGeo, logMat);
      l.rotation.set(0, (i / 5) * Math.PI, 0.12); l.position.y = 0.14 + i * 0.025;
      l.castShadow = shadows;
      g.add(l);
    }
    const ember = new THREE.Mesh(emberGeo, new THREE.MeshBasicMaterial({ color: 0xff5a14, fog: false }));
    ember.position.y = 0.09;
    g.add(ember);
    g.position.set(x, heightAt(x, z), z);
    scene.add(g);
    const fire = { x, z, y: g.position.y, group: g, ember, fuel: 130, fake: false };
    fires.push(fire);
    return fire;
  }

  const cairns = [];
  function addCairn(x, z) {
    const g = new THREE.Group();
    let y = 0;
    [0.34, 0.26, 0.19, 0.12].forEach((s, i) => {
      const r = new THREE.Mesh(rockGeo, rockMat);
      r.scale.set(s, s * 0.75, s); r.position.y = y + s * 0.4; r.rotation.y = i * 1.3;
      r.castShadow = shadows;
      y += s * 0.85; g.add(r);
    });
    g.position.set(x, heightAt(x, z), z);
    scene.add(g);
    cairns.push(g);
  }

  const world = {
    items, fires, cairns, day: 1, fireLight, buildFire, addCairn, env,

    // Empuja la posición fuera de troncos, rocas grandes y fogatas.
    collide(p) {
      const cx = Math.floor(p.x / CELL), cz = Math.floor(p.z / CELL);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const list = grid.get((cx + i) + ',' + (cz + j));
        if (!list) continue;
        for (const t of list) push(p, t.x, t.z, t.r + 0.35);
      }
      for (const f of fires) push(p, f.x, f.z, 0.75);
      const d = Math.hypot(p.x, p.z);
      if (d > WORLD.radius) { p.x *= WORLD.radius / d; p.z *= WORLD.radius / d; }
    },

    litFire(p) {
      let best = null, bd = Infinity;
      for (const f of fires) {
        if (f.fuel <= 0) continue;
        const d = Math.hypot(f.x - p.x, f.z - p.z);
        if (d < bd) { bd = d; best = f; }
      }
      return best ? { fire: best, dist: bd } : null;
    },

    update(time, dt, p, t) {
      const ang = ((time - 6) / 24) * Math.PI * 2;
      const elev = Math.sin(ang);
      const day = smooth(-0.22, 0.25, elev);
      world.day = day;
      sunDir.set(Math.cos(ang), elev, 0.35).normalize();
      const dusk = Math.max(0, 1 - Math.abs(elev) * 4) * 0.75 * smooth(-0.2, 0, elev);

      // Una sola luz direccional: sol de día, luna de noche.
      if (elev > 0) {
        env.lightDir.copy(sunDir);
        env.lightCol.lerpColors(C.sunLo, C.sunHi, smooth(0, 0.45, elev));
        sun.intensity = smooth(0, 0.18, elev) * 3.2;
      } else {
        env.lightDir.copy(sunDir).negate();
        env.lightCol.copy(C.moon);
        sun.intensity = smooth(0, 0.2, -elev) * 0.32;
      }
      sun.color.copy(env.lightCol);
      snap.set(Math.round(p.x / 4) * 4, 0, Math.round(p.z / 4) * 4);
      sun.target.position.copy(snap);
      sun.position.copy(snap).addScaledVector(env.lightDir, 110);

      hemi.intensity = lerp(0.13, 1.0, day);
      hemi.color.lerpColors(C.hemiN, C.hemiD, day);
      hemi.groundColor.lerpColors(C.gndN, C.gndD, day);
      env.horizon.lerpColors(C.horN, C.horD, day).lerp(C.horDusk, dusk * 0.3);
      env.zenith.lerpColors(C.zenN, C.zenD, day).lerp(C.zenDusk, dusk);
      scene.fog.color.copy(env.horizon);
      // En calidades bajas la niebla es más densa para tapar el recorte de distancia.
      scene.fog.density = Math.max(lerp(0.045, 0.016, day), 2.3 / Q.view);
      env.fogRange = 2.3 / scene.fog.density;

      const su = sky.material.uniforms;
      sky.position.copy(p);
      su.uHorizon.value.copy(env.horizon); su.uZenith.value.copy(env.zenith);
      su.uSun.value.copy(sunDir); su.uMoon.value.copy(sunDir).negate();
      su.uSunCol.value.copy(C.sunLo).lerp(C.sunHi, smooth(0, 0.45, elev));
      su.uDusk.value = dusk; su.uNight.value = 1 - day; su.uDay.value = smooth(-0.08, 0.05, elev);
      const wu = water.material.uniforms;
      wu.uTime.value = t; wu.uHorizon.value.copy(env.horizon); wu.uZenith.value.copy(env.zenith);
      wu.uLightDir.value.copy(env.lightDir); wu.uLightCol.value.copy(env.lightCol).multiplyScalar(sun.intensity);

      U.time.value = t; U.player.value.copy(p);
      forest.cull(p.x, p.z, env.fogRange);
      grass.update(p.x, p.z); ferns.update(p.x, p.z);

      for (const it of items) {
        if (it.alive) it.mesh.visible = Math.abs(it.x - p.x) + Math.abs(it.z - p.z) < env.fogRange;
        if (it.type === 'bush' && !it.full && (it.regrow -= dt) <= 0) { it.full = true; it.berries.visible = true; }
      }

      // Fogatas: consumo, brasas, y la "mentira" de verla apagada.
      let lightFire = null, ld = Infinity;
      for (const f of fires) {
        if (f.fuel > 0) f.fuel = Math.max(0, f.fuel - dt);
        const d = Math.hypot(f.x - p.x, f.z - p.z);
        if (f.fake && d < 4.5) f.fake = false;
        const shown = f.fuel > 0 && !f.fake;
        f.ember.visible = shown;
        if (shown && d < ld) { ld = d; lightFire = f; }
      }
      if (lightFire) {
        const k = Math.min(1, lightFire.fuel / 40);
        fireLight.position.set(lightFire.x, lightFire.y + 0.7, lightFire.z);
        fireLight.intensity = 30 * k * (0.85 + Math.sin(t * 11) * 0.06 + Math.random() * 0.14);
        env.fire = { x: lightFire.x, y: lightFire.y, z: lightFire.z, k };
      } else { fireLight.intensity = 0; env.fire = null; }
    },
  };

  function push(p, x, z, r) {
    const dx = p.x - x, dz = p.z - z;
    const d2 = dx * dx + dz * dz;
    if (d2 < r * r && d2 > 1e-6) {
      const d = Math.sqrt(d2);
      p.x = x + (dx / d) * r; p.z = z + (dz / d) * r;
    }
  }

  return world;
}
