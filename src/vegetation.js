import * as THREE from 'three';
import { ATLAS } from './textures.js';

// Uniformes compartidos por los materiales con viento.
export const U = { time: { value: 0 }, player: { value: new THREE.Vector3() } };

// Agrega balanceo por viento (y desvanecido por distancia para el pasto) a un material estándar.
export function patchWind(mat, kind, fadeR = 0) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U.time; sh.uniforms.uPlayer = U.player;
    const body = kind === 'none' ? '' : kind === 'tree'
      ? 'transformed.x += sin(uTime * 0.9 + ip.x + position.y * 0.35) * 0.011 * position.y;\n transformed.z += cos(uTime * 0.7 + ip.z) * 0.008 * position.y;'
      : `transformed.x += sin(uTime * 1.8 + ip.x * 0.8 + ip.z * 1.1) * 0.09 * position.y;
         transformed *= 1.0 - smoothstep(${(fadeR * 0.7).toFixed(1)}, ${fadeR.toFixed(1)}, distance(ip.xz, uPlayer.xz));`;
    // Las tarjetas se iluminan igual de los dos lados (si no, el dorso queda negro).
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\n#ifdef DOUBLE_SIDED\n normal *= faceDirection;\n#endif');
    if (kind === 'none') return;
    sh.vertexShader = 'uniform float uTime;\nuniform vec3 uPlayer;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       #ifdef USE_INSTANCING
       vec3 ip = instanceMatrix[3].xyz;
       ${body}
       #endif`
    );
  };
  mat.customProgramCacheKey = () => kind + fadeR;
  return mat;
}

// Acumula geometría suelta en un solo BufferGeometry.
export class Builder {
  constructor() { this.p = []; this.n = []; this.u = []; this.i = []; }
  add(geo, matrix) {
    const g = geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    const base = this.p.length / 3;
    this.p.push(...g.attributes.position.array); this.n.push(...g.attributes.normal.array); this.u.push(...g.attributes.uv.array);
    if (g.index) for (const k of g.index.array) this.i.push(base + k);
    else for (let k = 0; k < g.attributes.position.count; k++) this.i.push(base + k);
    return this;
  }
  // Tira de quads que sale de `base` en la dirección `ang`, con arco y caída.
  strip(base, ang, L, W, droop, lift, rect, roll = 0, rows = 3) {
    const dx = Math.cos(ang), dz = Math.sin(ang), [u0, v0, u1, v1] = rect;
    const b0 = this.p.length / 3;
    for (let r = 0; r < rows; r++) {
      const s = r / (rows - 1);
      const y = base.y + Math.sin(s * Math.PI) * lift * L - droop * s * s * L;
      const cx = base.x + dx * s * L, cz = base.z + dz * s * L;
      for (const side of [-1, 1]) {
        this.p.push(cx - dz * side * W / 2, y + side * roll * W / 2, cz + dx * side * W / 2);
        const nx = dx * 0.45, nz = dz * 0.45, nl = Math.hypot(nx, 1, nz);
        this.n.push(nx / nl, 1 / nl, nz / nl);
        this.u.push(u0 + (u1 - u0) * s, side < 0 ? v0 : v1);
      }
      if (r) { const a = b0 + (r - 1) * 2; this.i.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    return this;
  }
  // Quad suelto centrado en `c`, orientado por los vectores `ax` y `ay`.
  quad(c, ax, ay, rect, normal) {
    const [u0, v0, u1, v1] = rect, b = this.p.length / 3;
    const corners = [[-1, -1, u0, v0], [1, -1, u1, v0], [-1, 1, u0, v1], [1, 1, u1, v1]];
    for (const [sx, sy, u, v] of corners) {
      this.p.push(c.x + ax.x * sx + ay.x * sy, c.y + ax.y * sx + ay.y * sy, c.z + ax.z * sx + ay.z * sy);
      this.n.push(normal.x, normal.y, normal.z); this.u.push(u, v);
    }
    this.i.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setIndex(this.i);
    return g;
  }
}

// ---------- Árboles ----------
function makeTree(R, Q, dead) {
  const h = dead ? 6 + R() * 4 : 10 + R() * 6;
  const seed = R() * 10, rBase = 0.2 + h * 0.014;
  const bend = (t) => new THREE.Vector3(Math.sin(t * 2.1 + seed) * 0.3 * t, t * h, Math.cos(t * 1.7 + seed) * 0.25 * t);

  const trunk = new THREE.CylinderGeometry(dead ? 0.06 : 0.04, rBase, h, 7, 6, true).translate(0, h / 2, 0);
  const tp = trunk.attributes.position, tu = trunk.attributes.uv;
  for (let i = 0; i < tp.count; i++) {
    const t = tp.getY(i) / h, b = bend(t);
    const a = Math.atan2(tp.getZ(i), tp.getX(i));
    const k = (1 + 0.09 * Math.sin(a * 3 + seed + t * 5)) * (1 + Math.max(0, 0.1 - t) * 6);
    tp.setX(i, tp.getX(i) * k + b.x); tp.setZ(i, tp.getZ(i) * k + b.z);
    tu.setXY(i, tu.getX(i) * 2, tu.getY(i) * h / 2.6);
  }
  trunk.computeVertexNormals();
  const tb = new Builder().add(trunk);

  const fb = new Builder();
  if (dead) {
    // Ramas peladas
    for (let i = 0; i < 6; i++) {
      const t = 0.4 + R() * 0.55, L = 0.8 + R() * 1.6, a = R() * 6.28;
      const br = new THREE.CylinderGeometry(0.015, 0.05, L, 4, 1, true).translate(0, L / 2, 0);
      const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, a, 0.9 + R() * 0.5, 'YXZ'));
      m.setPosition(bend(t));
      tb.add(br, m);
    }
  } else {
    const levels = Q.treeLevels, cards = Q.treeCards, start = 0.2 + R() * 0.12;
    for (let l = 0; l < levels; l++) {
      const t = start + (1 - start) * (l / levels);
      const L = (1 - (l / levels) * 0.82) * (2.3 + h * 0.11);
      for (let c = 0; c < cards; c++) {
        const a = (c / cards) * 6.28 + l * 0.9 + R() * 0.5, tt = t + (R() - 0.5) * 0.04;
        fb.strip(bend(tt), a, L * (0.8 + R() * 0.4), L * 0.95, 0.3 + R() * 0.3, 0.1, ATLAS.pine, (R() - 0.5) * 0.5, Q.treeRows);
      }
    }
    // Punta
    const top = bend(1);
    for (const a of [0, Math.PI / 2]) {
      fb.quad(new THREE.Vector3(top.x, top.y - 0.4, top.z), new THREE.Vector3(0, 1.3, 0), new THREE.Vector3(Math.cos(a) * 0.8, 0, Math.sin(a) * 0.8),
        ATLAS.pine, new THREE.Vector3(0, 1, 0));
    }
  }
  return { trunk: tb.build(), foliage: dead ? null : fb.build(), radius: rBase + 0.2 };
}

export function createForest(scene, tex, Q, placements, R) {
  const barkMat = new THREE.MeshLambertMaterial({ map: tex.bark.map, normalMap: tex.bark.normalMap });
  const leafMat = patchWind(new THREE.MeshLambertMaterial({ map: tex.atlas, color: 0xa8b8a0, alphaTest: 0.4, side: THREE.DoubleSide }), 'tree');
  const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex.atlas, alphaTest: 0.45 });
  const distMat = new THREE.MeshDistanceMaterial({ map: tex.atlas, alphaTest: 0.45 });
  const variants = [makeTree(R, Q), makeTree(R, Q), makeTree(R, Q), makeTree(R, Q, true)];

  const N = 6, size = 400 / N, chunks = [];
  const buckets = new Map();
  for (const p of placements) {
    const cx = Math.min(N - 1, Math.floor((p.x + 200) / size)), cz = Math.min(N - 1, Math.floor((p.z + 200) / size));
    const key = cx + ',' + cz + ',' + p.v;
    if (!buckets.has(key)) buckets.set(key, { cx, cz, v: p.v, list: [] });
    buckets.get(key).list.push(p);
  }
  const dummy = new THREE.Object3D();
  for (const b of buckets.values()) {
    const v = variants[b.v], meshes = [];
    const make = (geo, mat) => {
      const m = new THREE.InstancedMesh(geo, mat, b.list.length);
      b.list.forEach((p, i) => {
        dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(0, p.rot, 0); dummy.scale.setScalar(p.s); dummy.updateMatrix();
        m.setMatrixAt(i, dummy.matrix);
      });
      m.computeBoundingSphere();
      m.castShadow = Q.shadow > 0; m.receiveShadow = Q.shadow > 0;
      scene.add(m); meshes.push(m);
      return m;
    };
    make(v.trunk, barkMat);
    if (v.foliage) { const f = make(v.foliage, leafMat); f.customDepthMaterial = depthMat; f.customDistanceMaterial = distMat; f.receiveShadow = false; }
    chunks.push({ x: (b.cx + 0.5) * size - 200, z: (b.cz + 0.5) * size - 200, meshes });
  }
  const halfDiag = size * 0.71 + 6;
  return {
    variants,
    // Oculta los bloques que la niebla ya tapa por completo.
    cull(px, pz, range) {
      for (const c of chunks) {
        const vis = Math.hypot(c.x - px, c.z - pz) < range + halfDiag;
        for (const m of c.meshes) m.visible = vis;
      }
    },
  };
}

// ---------- Pasto y helechos: un parche que sigue al jugador ----------
export class Scatter {
  constructor(scene, geo, mat, count, radius, place, seed) {
    this.R = radius; this.n = count; this.place = place;
    this.mesh = new THREE.InstancedMesh(geo, mat, count);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.off = new Float32Array(count * 2); this.tile = new Int32Array(count * 2).fill(1e9);
    let a = seed;
    const r = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
    for (let i = 0; i < count * 2; i++) this.off[i] = r() * radius * 2;
    this.d = new THREE.Object3D();
    scene.add(this.mesh);
  }
  update(px, pz) {
    const T = this.R * 2, d = this.d;
    let dirty = false;
    for (let i = 0; i < this.n; i++) {
      const ox = this.off[i * 2], oz = this.off[i * 2 + 1];
      const kx = Math.round((px - ox) / T), kz = Math.round((pz - oz) / T);
      if (kx === this.tile[i * 2] && kz === this.tile[i * 2 + 1]) continue;
      this.tile[i * 2] = kx; this.tile[i * 2 + 1] = kz;
      const x = ox + kx * T, z = oz + kz * T;
      const h = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
      const y = this.place(x, z, h);
      d.position.set(x, y === null ? -50 : y, z);
      d.rotation.set(0, h * 6.28, 0);
      d.scale.setScalar(y === null ? 0.0001 : 0.6 + h * 0.8);
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
      dirty = true;
    }
    if (dirty) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export function grassGeometry() {
  const b = new Builder(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < 2; i++) {
    const a = i * 1.57 + 0.4;
    b.quad(new THREE.Vector3(0, 0.24, 0), new THREE.Vector3(Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42), new THREE.Vector3(0, 0.26, 0), ATLAS.grass, up);
  }
  return b.build();
}

// Planta baja de hojas anchas (sotobosque).
export function fernGeometry() {
  const b = new Builder(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < 3; i++) {
    const a = i * 1.047 + 0.2;
    b.quad(new THREE.Vector3(0, 0.3, 0), new THREE.Vector3(Math.cos(a) * 0.45, 0, Math.sin(a) * 0.45), new THREE.Vector3(Math.sin(a) * 0.12, 0.34, -Math.cos(a) * 0.12), ATLAS.leaves, up);
  }
  return b.build();
}

export function bushGeometry(R) {
  const b = new Builder();
  for (let i = 0; i < 12; i++) {
    const a = R() * 6.28, e = R() * 1.3, r = 0.35 + R() * 0.2;
    const n = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
    const c = n.clone().multiplyScalar(r); c.y += 0.25;
    const ax = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(0.5);
    const ay = new THREE.Vector3().crossVectors(n, ax).normalize().multiplyScalar(0.5);
    b.quad(c, ax, ay, ATLAS.leaves, n);
  }
  return b.build();
}
