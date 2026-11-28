import * as THREE from '../vendor/three.module.js';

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

export function createWorld(scene) {
  const rng = mulberry32(1337);
  const rand = (a, b) => a + rng() * (b - a);
  const S = WORLD.size;

  // ---------- Terreno ----------
  const tGeo = new THREE.PlaneGeometry(S, S, 140, 140);
  tGeo.rotateX(-Math.PI / 2);
  const tp = tGeo.attributes.position;
  const colors = new Float32Array(tp.count * 3);
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), z = tp.getZ(i);
    const y = heightAt(x, z);
    tp.setY(i, y);
    const n = vnoise(x * 0.08 + 7, z * 0.08);
    let r = lerp(0.10, 0.19, n), g = lerp(0.17, 0.15, n), b = lerp(0.07, 0.09, n);
    if (y < 0.5) { const m = smooth(0.5, -0.3, y); r = lerp(r, 0.2, m); g = lerp(g, 0.17, m); b = lerp(b, 0.12, m); }
    colors[i * 3] = r; colors[i * 3 + 1] = g; colors[i * 3 + 2] = b;
  }
  tGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  tGeo.computeVertexNormals();
  scene.add(new THREE.Mesh(tGeo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));

  // ---------- Agua ----------
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(WORLD.pond.r, 32).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0x1b3a40, transparent: true, opacity: 0.85 })
  );
  water.position.set(WORLD.pond.x, WORLD.waterY, WORLD.pond.z);
  scene.add(water);

  // ---------- Árboles (instanciados) ----------
  const TREE_COUNT = 2400;
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.3, 1, 6).translate(0, 0.5, 0);
  const coneGeo = new THREE.ConeGeometry(1, 1, 7).translate(0, 0.5, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x3a2c20, flatShading: true }), TREE_COUNT);
  const leafMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
  const leaves = new THREE.InstancedMesh(coneGeo, leafMat, TREE_COUNT * 2);
  const grid = new Map();
  const CELL = 4;
  const key = (x, z) => Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  let placed = 0;
  while (placed < TREE_COUNT) {
    const x = rand(-S / 2, S / 2), z = rand(-S / 2, S / 2);
    if (Math.hypot(x - WORLD.pond.x, z - WORLD.pond.z) < 23) continue;
    if (Math.hypot(x, z) < 5) continue;
    const y = heightAt(x, z) - 0.2;
    const h = rand(7, 14), r = rand(1.5, 2.6);
    dummy.rotation.set(0, rand(0, 6.28), 0);
    dummy.position.set(x, y, z); dummy.scale.set(1, h, 1); dummy.updateMatrix();
    trunks.setMatrixAt(placed, dummy.matrix);
    dummy.position.set(x, y + h * 0.42, z); dummy.scale.set(r, h * 0.42, r); dummy.updateMatrix();
    leaves.setMatrixAt(placed * 2, dummy.matrix);
    dummy.position.set(x, y + h * 0.66, z); dummy.scale.set(r * 0.7, h * 0.36, r * 0.7); dummy.updateMatrix();
    leaves.setMatrixAt(placed * 2 + 1, dummy.matrix);
    col.setRGB(rand(0.05, 0.09), rand(0.14, 0.22), rand(0.07, 0.11));
    leaves.setColorAt(placed * 2, col); leaves.setColorAt(placed * 2 + 1, col);
    const k = key(x, z);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push({ x, z, r: 0.45 });
    placed++;
  }
  trunks.frustumCulled = false; leaves.frustumCulled = false;
  scene.add(trunks, leaves);

  // ---------- Rocas decorativas ----------
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rockMat = new THREE.MeshLambertMaterial({ color: 0x4a4d4c, flatShading: true });
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 220);
  for (let i = 0; i < 220; i++) {
    const x = rand(-S / 2, S / 2), z = rand(-S / 2, S / 2);
    const s = rand(0.25, 0.9);
    dummy.position.set(x, heightAt(x, z) + s * 0.2, z);
    dummy.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3));
    dummy.scale.set(s, s * 0.7, s); dummy.updateMatrix();
    rocks.setMatrixAt(i, dummy.matrix);
  }
  rocks.frustumCulled = false;
  scene.add(rocks);

  // ---------- Objetos con los que se interactúa ----------
  const items = [];
  const stickGeo = new THREE.CylinderGeometry(0.045, 0.06, 1.3, 5).rotateZ(Math.PI / 2);
  const stickMat = new THREE.MeshLambertMaterial({ color: 0x8a6a45, flatShading: true });
  const farFromPond = (x, z, d) => Math.hypot(x - WORLD.pond.x, z - WORLD.pond.z) > d;
  for (let i = 0; i < 170; i++) {
    // Los primeros caen cerca del punto de inicio para arrancar con algo.
    const range = i < 14 ? 22 : S / 2 - 10;
    const x = rand(-range, range), z = rand(-range, range);
    if (!farFromPond(x, z, 18)) continue;
    const m = new THREE.Mesh(stickGeo, stickMat);
    m.position.set(x, heightAt(x, z) + 0.07, z);
    m.rotation.y = rand(0, 6.28);
    scene.add(m);
    items.push({ type: 'stick', x, z, mesh: m, alive: true });
  }
  const bushGeo = new THREE.IcosahedronGeometry(0.8, 0);
  const bushMat = new THREE.MeshLambertMaterial({ color: 0x1f3d1a, flatShading: true });
  const berryGeo = new THREE.SphereGeometry(0.07, 6, 5);
  const berryMat = new THREE.MeshLambertMaterial({ color: 0xb01428 });
  for (let i = 0; i < 80; i++) {
    const range = i < 5 ? 30 : S / 2 - 10;
    const x = rand(-range, range), z = rand(-range, range);
    if (!farFromPond(x, z, 22) || Math.hypot(x, z) < 4) continue;
    const g = new THREE.Group();
    const b = new THREE.Mesh(bushGeo, bushMat);
    b.scale.y = 0.75; g.add(b);
    const berries = new THREE.Group();
    for (let j = 0; j < 9; j++) {
      const a = rand(0, 6.28), e = rand(0.1, 1.2);
      const bm = new THREE.Mesh(berryGeo, berryMat);
      bm.position.set(Math.cos(a) * Math.cos(e) * 0.74, Math.sin(e) * 0.55, Math.sin(a) * Math.cos(e) * 0.74);
      berries.add(bm);
    }
    g.add(berries);
    g.position.set(x, heightAt(x, z) + 0.35, z);
    g.rotation.y = rand(0, 6.28);
    scene.add(g);
    items.push({ type: 'bush', x, z, mesh: g, berries, alive: true, full: true, regrow: 0 });
  }

  // ---------- Luces y cielo ----------
  const hemi = new THREE.HemisphereLight(0xb8c4c0, 0x20281c, 1);
  const sun = new THREE.DirectionalLight(0xfff0dd, 2);
  scene.add(hemi, sun);
  scene.fog = new THREE.FogExp2(0x7f8f8a, 0.02);
  scene.background = new THREE.Color(0x7f8f8a);
  const fireLight = new THREE.PointLight(0xff8a3c, 0, 22, 1.6);
  scene.add(fireLight);

  const C = {
    skyDay: new THREE.Color(0x7f8f8a), skyNight: new THREE.Color(0x020406), skyDusk: new THREE.Color(0x6b4a3a),
    hemiDay: new THREE.Color(0xb8c4c0), hemiNight: new THREE.Color(0x24345c),
  };

  // ---------- Fogatas ----------
  const fires = [];
  const logGeo = new THREE.CylinderGeometry(0.07, 0.08, 0.9, 5).rotateZ(Math.PI / 2);
  const logMat = new THREE.MeshLambertMaterial({ color: 0x2c1e14, flatShading: true });
  const flameGeo = new THREE.ConeGeometry(0.28, 0.9, 6).translate(0, 0.45, 0);

  function buildFire(x, z) {
    const g = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const l = new THREE.Mesh(logGeo, logMat);
      l.rotation.y = (i / 4) * Math.PI; l.position.y = 0.14 + i * 0.03;
      g.add(l);
    }
    const flame = new THREE.Group();
    const f1 = new THREE.Mesh(flameGeo, new THREE.MeshBasicMaterial({ color: 0xff7a1a, fog: false }));
    const f2 = new THREE.Mesh(flameGeo, new THREE.MeshBasicMaterial({ color: 0xffd060, fog: false }));
    f2.scale.set(0.55, 0.65, 0.55);
    flame.add(f1, f2); flame.position.y = 0.16;
    g.add(flame);
    g.position.set(x, heightAt(x, z), z);
    scene.add(g);
    const fire = { x, z, y: g.position.y, group: g, flame, fuel: 130, fake: false, seenClose: false };
    fires.push(fire);
    return fire;
  }

  const cairns = [];
  function addCairn(x, z) {
    const g = new THREE.Group();
    let y = 0;
    [0.34, 0.26, 0.19, 0.12].forEach((s, i) => {
      const r = new THREE.Mesh(rockGeo, rockMat);
      r.scale.set(s, s * 0.6, s); r.position.y = y + s * 0.5; r.rotation.y = i * 1.3;
      y += s * 0.95; g.add(r);
    });
    g.position.set(x, heightAt(x, z), z);
    scene.add(g);
    cairns.push(g);
  }

  const world = {
    items, fires, cairns, day: 1, fireLight, buildFire, addCairn,

    // Empuja la posición fuera de troncos y fogatas.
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
      const day = smooth(-0.15, 0.3, elev);
      world.day = day;
      sun.position.set(Math.cos(ang) * 100, Math.max(elev, 0.05) * 100, 40);
      sun.intensity = day * 2;
      hemi.intensity = lerp(0.1, 0.9, day);
      hemi.color.lerpColors(C.hemiNight, C.hemiDay, day);
      const dusk = Math.max(0, 1 - Math.abs(elev) * 5) * 0.5;
      scene.background.lerpColors(C.skyNight, C.skyDay, day).lerp(C.skyDusk, dusk * day);
      scene.fog.color.copy(scene.background);
      scene.fog.density = lerp(0.05, 0.02, day);

      for (const it of items) {
        if (it.type === 'bush' && !it.full && (it.regrow -= dt) <= 0) { it.full = true; it.berries.visible = true; }
      }

      // Fogatas: consumo, parpadeo, y la "mentira" de verla apagada.
      let lightFire = null, ld = Infinity;
      for (const f of fires) {
        if (f.fuel > 0) f.fuel = Math.max(0, f.fuel - dt);
        const d = Math.hypot(f.x - p.x, f.z - p.z);
        if (f.fake && d < 4.5) f.fake = false;
        const shown = f.fuel > 0 && !f.fake;
        f.flame.visible = shown;
        if (shown) {
          const k = Math.min(1, f.fuel / 40);
          const fl = 0.85 + Math.sin(t * 13 + f.x) * 0.1 + Math.random() * 0.1;
          f.flame.scale.set(k * fl, k * (0.8 + Math.random() * 0.4), k * fl);
          if (d < ld) { ld = d; lightFire = f; }
        }
      }
      if (lightFire) {
        const k = Math.min(1, lightFire.fuel / 40);
        fireLight.position.set(lightFire.x, lightFire.y + 0.8, lightFire.z);
        fireLight.intensity = 40 * k * (0.85 + Math.random() * 0.25);
      } else fireLight.intensity = 0;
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
