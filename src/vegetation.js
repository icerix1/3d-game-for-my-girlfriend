import * as THREE from 'three';
import { ATLAS } from './textures.js';

// Uniformes compartidos por los materiales de vegetación.
export const U = {
  time: { value: 0 }, player: { value: new THREE.Vector3() }, wind: { value: 1 },
  sunV: { value: new THREE.Vector3(0, 1, 0) }, sunC: { value: new THREE.Color(0, 0, 0) },
};

// Ajusta un material estándar para follaje hecho con tarjetas:
// - se ilumina igual de los dos lados y deja pasar algo de luz a contraluz
// - wind: 'tree' o 'grass' agrega balanceo; el pasto además se aparta del jugador y se desvanece a `fadeR`.
export function foliage(mat, wind = null, fadeR = 0) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U.time; sh.uniforms.uPlayer = U.player; sh.uniforms.uWind = U.wind;
    sh.uniforms.uSunV = U.sunV; sh.uniforms.uSunC = U.sunC;
    sh.fragmentShader = 'uniform vec3 uSunV;\nuniform vec3 uSunC;\n' + sh.fragmentShader
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n#ifdef DOUBLE_SIDED\n normal *= faceDirection;\n#endif')
      .replace('#include <aomap_fragment>', `float back = pow(max(dot(normalize(-vViewPosition), uSunV), 0.0), 3.0);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * uSunC * back * 0.3;
        #include <aomap_fragment>`);
    if (!wind) return;
    const body = wind === 'tree'
      ? `transformed.x += sin(uTime * 0.9 + ip.x + position.y * 0.35) * 0.011 * position.y * uWind;
         transformed.z += cos(uTime * 0.7 + ip.z) * 0.008 * position.y * uWind;`
      : `vec2 away = ip.xz - uPlayer.xz; float ad = length(away);
         vec3 pushW = vec3(away.x, 0.0, away.y) / max(ad, 0.05) * (1.0 - smoothstep(0.3, 1.3, ad)) * 0.5;
         pushW.x += sin(uTime * 1.8 + ip.x * 0.8 + ip.z * 1.1) * 0.07 * uWind;
         transformed += (pushW * mat3(instanceMatrix)) / dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz) * position.y * ${wind === 'shrub' ? '0.35' : '1.6'};
         transformed *= 1.0 - smoothstep(${(fadeR * 0.7).toFixed(1)}, ${fadeR.toFixed(1)}, ad);`;
    sh.vertexShader = 'uniform float uTime;\nuniform float uWind;\nuniform vec3 uPlayer;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       #ifdef USE_INSTANCING
       vec3 ip = instanceMatrix[3].xyz;
       ${body}
       #endif`
    );
  };
  mat.customProgramCacheKey = () => 'fol' + wind + fadeR;
  return mat;
}

export const leafMaterial = (tex, color, wind, fadeR) =>
  foliage(new THREE.MeshLambertMaterial({ map: tex.atlas, color, alphaTest: 0.4, side: THREE.DoubleSide }), wind, fadeR);

// Acumula geometría suelta en un solo BufferGeometry.
export class Builder {
  constructor() { this.p = []; this.n = []; this.u = []; this.i = []; }
  add(geo, matrix) {
    const g = geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    const base = this.p.length / 3;
    const P = g.attributes.position.array, N = g.attributes.normal.array, T = g.attributes.uv.array;
    for (let k = 0; k < P.length; k++) { this.p.push(P[k]); this.n.push(N[k]); }
    for (let k = 0; k < T.length; k++) this.u.push(T[k]);
    if (g.index) for (const k of g.index.array) this.i.push(base + k);
    else for (let k = 0; k < g.attributes.position.count; k++) this.i.push(base + k);
    return this;
  }
  // Tira de quads que sale de `base` en la dirección `ang`, con arco y caída.
  // Con `fin` la tira se arma de canto (vertical) en lugar de acostada.
  strip(base, ang, L, W, droop, lift, rect, roll = 0, rows = 3, fin = false) {
    const dx = Math.cos(ang), dz = Math.sin(ang), [u0, v0, u1, v1] = rect;
    const b0 = this.p.length / 3;
    for (let r = 0; r < rows; r++) {
      const s = r / (rows - 1);
      const y = base.y + Math.sin(s * Math.PI) * lift * L - droop * s * s * L;
      const cx = base.x + dx * s * L, cz = base.z + dz * s * L;
      for (const side of [-1, 1]) {
        if (fin) this.p.push(cx, y + side * W / 2, cz);
        else this.p.push(cx - dz * side * W / 2, y + side * roll * W / 2, cz + dx * side * W / 2);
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
  // Tubo que sigue una lista de puntos, con un radio por punto (troncos y ramas).
  tube(pts, radii, sides) {
    const b0 = this.p.length / 3, t = new THREE.Vector3(), n1 = new THREE.Vector3(), n2 = new THREE.Vector3();
    let len = 0;
    for (let k = 0; k < pts.length; k++) {
      t.subVectors(pts[Math.min(pts.length - 1, k + 1)], pts[Math.max(0, k - 1)]).normalize();
      n1.set(1, 0, 0); if (Math.abs(t.x) > 0.9) n1.set(0, 0, 1);
      n1.crossVectors(t, n1).normalize(); n2.crossVectors(t, n1);
      if (k) len += pts[k].distanceTo(pts[k - 1]);
      for (let i = 0; i <= sides; i++) {
        const an = (i / sides) * 6.2832, c = Math.cos(an), s = Math.sin(an);
        const nx = n1.x * c + n2.x * s, ny = n1.y * c + n2.y * s, nz = n1.z * c + n2.z * s;
        this.p.push(pts[k].x + nx * radii[k], pts[k].y + ny * radii[k], pts[k].z + nz * radii[k]);
        this.n.push(nx, ny, nz); this.u.push((i / sides) * 2, len / 2.6);
      }
      if (k) for (let i = 0; i < sides; i++) {
        const a = b0 + (k - 1) * (sides + 1) + i, b = a + sides + 1;
        this.i.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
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

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

// ---------- Árboles ----------
// Cada variante se genera con ramificación al azar: troncos que se tuercen y se inclinan,
// ramas de largo desparejo, copas cargadas hacia un lado. Ninguna es simétrica.
const KINDS = ['spruce', 'spruce', 'spruce', 'scots', 'scots', 'oak', 'oak', 'oak', 'birch', 'birch', 'dead', 'dead'];
const KINDS_MID = ['spruce', 'spruce', 'scots', 'scots', 'oak', 'oak', 'birch', 'birch', 'dead'];
const KINDS_LOW = ['spruce', 'spruce', 'scots', 'oak', 'oak', 'birch', 'dead'];
// Cada variante distinta es un dibujado más por bloque: en calidades bajas se usan menos.
export function variantTable(Q) {
  const kinds = Q.treeVariants === 'low' ? KINDS_LOW : Q.treeVariants === 'mid' ? KINDS_MID : KINDS, of = {};
  kinds.forEach((k, i) => (of[k] ||= []).push(i));
  return { kinds, of };
}

function makeTree(R, Q, kind) {
  const tb = new Builder(), fb = new Builder();
  const rr = (a, b) => a + R() * (b - a);
  const hi = Q.treeRows > 2, sides = hi ? 7 : 5, rows = Q.treeRows;
  const lean = kind === 'dead' ? 0.22 : 0.08;
  const up0 = V(rr(-lean, lean), 1, rr(-lean, lean)).normalize();
  // Camino que se va torciendo: devuelve los puntos, la dirección final y el extremo.
  const path = (p0, dir, len, n, wob, lift = 0) => {
    const pts = [p0.clone()], d = dir.clone();
    for (let k = 0; k < n; k++) {
      d.x += rr(-wob, wob); d.z += rr(-wob, wob); d.y += lift + rr(-wob, wob) * 0.4; d.normalize();
      pts.push(pts[k].clone().addScaledVector(d, len / n));
    }
    return { pts, dir: d, end: pts[n] };
  };
  const taper = (n, r0, r1, flare = 1) => Array.from({ length: n + 1 }, (_, k) => (r0 + (r1 - r0) * (k / n)) * (k ? 1 : flare));
  const at = (pts, t) => { const f = t * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)); return pts[i].clone().lerp(pts[i + 1], f - i); };
  const tuft = (p, rect, n, L, W, d0, d1) => {
    for (let i = 0; i < n; i++) fb.strip(V(p.x, p.y, p.z), rr(0, 6.28), L * rr(0.7, 1.3), W * rr(0.8, 1.15), rr(d0, d1), 0.15, rect, rr(-0.4, 0.4), rows);
  };
  // Masa de hojas: varios racimos orientados hacia afuera alrededor de un punto.
  const blob = (p, n, size, spread) => {
    for (let i = 0; i < n; i++) {
      const o = V(rr(-1, 1), rr(-0.5, 0.9), rr(-1, 1)).multiplyScalar(spread);
      const nrm = o.clone().add(V(0, spread * 0.6, 0)).normalize();
      const ax = new THREE.Vector3().crossVectors(nrm, V(0.3, 0.2, 1)).normalize().multiplyScalar(size * rr(0.8, 1.2));
      const ay = new THREE.Vector3().crossVectors(nrm, ax).normalize().multiplyScalar(size * rr(0.8, 1.2));
      const c = V(p.x + o.x, p.y + o.y, p.z + o.z);
      fb.quad(c, ax, ay, ATLAS.leaves, nrm);
      // Un segundo plano cruzado: así el racimo tiene cuerpo desde cualquier ángulo, también desde abajo.
      fb.quad(c, ax, nrm.clone().multiplyScalar(ax.length() * 0.9), ATLAS.leaves, nrm);
    }
  };
  const base = V(0, -0.35, 0);
  let radius = 0.25;

  if (kind === 'oak') {
    // Tronco corto que se abre en ramas gruesas, y estas en otras más finas.
    const bole = rr(2.8, 5.5), r = rr(0.26, 0.46); radius = r;
    const tr = path(base, up0, bole + 0.35, 4, 0.08);
    tb.tube(tr.pts, taper(4, r, r * 0.72, 1.5), sides + 1);
    const maxDepth = Q.treeDepth, big = maxDepth === 1 ? 1.3 : 1;
    const fork = (p, dir, rad, len, depth) => {
      const n = (depth === 0 ? 3 : 2) + Math.floor(R() * 2), a0 = R() * 6.28;
      for (let i = 0; i < n; i++) {
        const a = a0 + (i / n) * 6.28 + rr(-0.5, 0.5), spread = rr(0.45, 1.05);
        const d = dir.clone().multiplyScalar(Math.cos(spread)).add(V(Math.cos(a), 0.15, Math.sin(a)).multiplyScalar(Math.sin(spread))).normalize();
        const br = path(p, d, len * rr(0.65, 1.3), hi ? 3 : 2, 0.17, 0.06);
        tb.tube(br.pts, taper(br.pts.length - 1, rad, rad * 0.55), depth ? (hi ? 4 : 3) : 5);
        if (depth < maxDepth) fork(br.end, br.dir, rad * 0.55, len * 0.72, depth + 1);
        else {
          blob(br.end, hi ? 5 : 2, (hi ? 0.9 : 1.15) * big, 0.9 * big);
          tuft(br.end, ATLAS.branch, 2, 1.5 * big, 1.25 * big, 0.2, 0.7);
          if (R() < 0.6) blob(br.pts[1], 2, 1.0 * big, 0.6);
        }
      }
    };
    fork(tr.end, tr.dir, r * 0.62, rr(2.3, 3.5), 0);
  } else if (kind === 'scots') {
    // Pino alto: tronco largo y pelado, copa chata e irregular solo arriba.
    const h = rr(10, 15.5), r = rr(0.2, 0.31); radius = r;
    const tr = path(base, up0, h + 0.35, 6, 0.065);
    tb.tube(tr.pts, taper(6, r, r * 0.35, 1.5), sides);
    const n = 5 + Math.floor(R() * 4);
    for (let i = 0; i < n; i++) {
      const t = rr(0.62, 0.98), a = R() * 6.28;
      const br = path(at(tr.pts, t), V(Math.cos(a), rr(0.1, 0.65), Math.sin(a)).normalize(), rr(1.4, 3.6), 2, 0.16, 0.05);
      tb.tube(br.pts, taper(2, r * 0.3, r * 0.1), 4);
      tuft(br.end, ATLAS.pine, Q.treeCards - 1, 1.9, 1.6, -0.15, 0.3);
      if (Q.treeFins > 0) fb.strip(V(br.end.x, br.end.y, br.end.z), a, 1.6, 1.0, 0.1, 0.1, ATLAS.pine, 0, rows, true);
      if (hi) tuft(br.pts[1], ATLAS.pine, 2, 1.5, 1.3, -0.1, 0.3);
    }
    tuft(tr.end, ATLAS.pine, 4, 1.8, 1.5, -0.25, 0.2);
    for (let i = 0; i < 3; i++) {   // muñones de ramas secas más abajo
      const a = R() * 6.28;
      tb.tube(path(at(tr.pts, rr(0.3, 0.58)), V(Math.cos(a), rr(-0.1, 0.3), Math.sin(a)).normalize(), rr(0.4, 1.1), 1, 0.1).pts, [0.035, 0.012], 3);
    }
  } else if (kind === 'spruce') {
    // Abeto: cónico, pero con ramas de largo desparejo, huecos y un lado más cargado.
    const h = rr(8.5, 16), r = 0.15 + h * 0.014; radius = r;
    const tr = path(base, up0, h + 0.35, 6, 0.045);
    tb.tube(tr.pts, taper(6, r, 0.03, 1.5), sides);
    const levels = Q.treeLevels + Math.floor(rr(-2, 3)), start = rr(0.14, 0.42), a0 = R() * 6.28, lop = rr(0.1, 0.5);
    for (let l = 0; l < levels; l++) {
      const t = Math.min(0.99, start + (1 - start) * (l / levels) + rr(-0.025, 0.025));
      const Lb = (1 - (l / levels) * 0.85) * (2.0 + h * 0.11), cards = Q.treeCards - (R() < 0.4 ? 1 : 0);
      for (let c = 0; c < cards; c++) {
        if (R() < 0.15) continue;
        const a = (c / cards) * 6.28 + l * 0.9 + rr(-0.45, 0.45);
        const L = Lb * rr(0.55, 1.2) * (1 + lop * Math.cos(a - a0));
        const p0 = at(tr.pts, t), droop = rr(0.25, 0.75);
        fb.strip(p0, a, L, L * rr(0.75, 1.05), droop, 0.1, ATLAS.pine, rr(-0.3, 0.3), rows);
        if (Q.treeFins >= 1 || (Q.treeFins > 0 && c % 2 === 0)) fb.strip(p0, a, L * 0.95, L * 0.5, droop, 0.1, ATLAS.pine, 0, rows, true);
      }
    }
    for (const a of [0, Math.PI / 2]) fb.quad(V(tr.end.x, tr.end.y - 0.4, tr.end.z), V(0, 1.3, 0), V(Math.cos(a) * 0.8, 0, Math.sin(a) * 0.8), ATLAS.pine, UP);
  } else if (kind === 'birch') {
    // Abedul: tronco fino y claro, ramas hacia arriba con hojas que cuelgan.
    const h = rr(8, 13.5), r = rr(0.1, 0.17); radius = r;
    const tr = path(base, up0, h + 0.35, 6, 0.1);
    tb.tube(tr.pts, taper(6, r, 0.03, 1.4), sides);
    const n = hi ? 10 : 7;
    for (let i = 0; i < n; i++) {
      const t = rr(0.38, 0.97), a = R() * 6.28;
      const br = path(at(tr.pts, t), V(Math.cos(a), rr(0.5, 1.2), Math.sin(a)).normalize(), rr(1.2, 2.5) * (1.3 - t), 2, 0.2, -0.1);
      tb.tube(br.pts, [0.035, 0.022, 0.01], 3);
      blob(br.end, 2, 0.7, 0.45);
      tuft(br.end, ATLAS.branch, 1, 1.25, 0.9, 0.6, 1.0);
      if (hi) blob(br.pts[1], 1, 0.65, 0.3);
    }
    blob(tr.end, 3, 0.7, 0.5);
  } else {
    // Árbol muerto: quebrado, inclinado, con algunos muñones.
    const h = rr(3.5, 9), r = rr(0.17, 0.3); radius = r;
    const tr = path(base, up0, h + 0.35, 4, 0.09);
    tb.tube(tr.pts, taper(4, r, r * rr(0.35, 0.7), 1.5), sides);
    const n = 2 + Math.floor(R() * 5);
    for (let i = 0; i < n; i++) {
      const a = R() * 6.28;
      tb.tube(path(at(tr.pts, rr(0.35, 0.98)), V(Math.cos(a), rr(-0.1, 0.8), Math.sin(a)).normalize(), rr(0.5, 2.2), 2, 0.2).pts, [0.05, 0.03, 0.01], 3);
    }
  }
  return { trunk: tb.build(), foliage: fb.p.length ? fb.build() : null, radius: radius + 0.2, birch: kind === 'birch' };
}

export function createForest(scene, tex, Q, placements, R, kinds) {
  const Mat = Q.pbr ? THREE.MeshStandardMaterial : THREE.MeshLambertMaterial;   // troncos con rugosidad y luz del cielo donde el equipo da
  const barkMat = new Mat({ map: tex.bark.map, normalMap: tex.bark.normalMap });
  const birchMat = new Mat({ map: tex.birch });
  if (Q.pbr) { barkMat.roughness = 0.95; birchMat.roughness = 0.88; }
  const leafMat = leafMaterial(tex, 0x86967a, 'tree');
  const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex.atlas, alphaTest: 0.4 });
  const distMat = new THREE.MeshDistanceMaterial({ map: tex.atlas, alphaTest: 0.4 });
  const variants = kinds.map((k) => makeTree(R, Q, k));

  // Bloques de unos 44 m: con bloques grandes se dibujaban enteros árboles que quedaban a la espalda o tapados por la niebla.
  const N = 9, size = 400 / N, chunks = [];
  const buckets = new Map();
  for (const p of placements) {
    const cx = Math.min(N - 1, Math.floor((p.x + 200) / size)), cz = Math.min(N - 1, Math.floor((p.z + 200) / size));
    const key = cx + ',' + cz + ',' + p.v;
    if (!buckets.has(key)) buckets.set(key, { cx, cz, v: p.v, list: [] });
    buckets.get(key).list.push(p);
  }
  const dummy = new THREE.Object3D(), tint = new THREE.Color();
  for (const b of buckets.values()) {
    const v = variants[b.v], meshes = [];
    const make = (geo, mat, colored) => {
      const m = new THREE.InstancedMesh(geo, mat, b.list.length);
      b.list.forEach((p, i) => {
        // Cada ejemplar además se inclina y se estira distinto.
        dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(p.tx, p.rot, p.tz); dummy.scale.set(p.sx, p.s, p.sx); dummy.updateMatrix();
        m.setMatrixAt(i, dummy.matrix);
        if (colored) m.setColorAt(i, tint.setRGB(p.tint[0], p.tint[1], p.tint[2]));
      });
      m.computeBoundingSphere(); m.matrixAutoUpdate = false;
      m.castShadow = Q.shadow > 0; m.receiveShadow = Q.shadow > 0;
      scene.add(m); meshes.push(m);
      return m;
    };
    make(v.trunk, v.birch ? birchMat : barkMat, false);
    if (v.foliage) { const f = make(v.foliage, leafMat, true); f.customDepthMaterial = depthMat; f.customDistanceMaterial = distMat; f.receiveShadow = false; }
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

// ---------- Sotobosque: parches que siguen al jugador ----------
export class Scatter {
  constructor(scene, geo, mat, count, radius, place, seed, smin = 0.6, smax = 1.4, tint = false) {
    this.R = radius; this.n = count; this.place = place; this.smin = smin; this.sr = smax - smin;
    this.mesh = new THREE.InstancedMesh(geo, mat, count);
    this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false;
    this.mesh.receiveShadow = true;
    this.lx = 1e9; this.lz = 1e9;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.off = new Float32Array(count * 2); this.tile = new Int32Array(count * 2).fill(1e9);
    let a = seed;
    const r = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
    for (let i = 0; i < count * 2; i++) this.off[i] = r() * radius * 2;
    this.d = new THREE.Object3D(); this.c = new THREE.Color();
    this.tint = tint;
    if (tint) for (let i = 0; i < count; i++) this.mesh.setColorAt(i, this.c.setRGB(1, 1, 1));
    scene.add(this.mesh);
  }
  // Dibuja solo una parte de las matas (para aliviar equipos lentos).
  setDetail(f) { this.mesh.count = Math.max(1, Math.round(this.n * f)); }
  update(px, pz) {
    // Si casi no te moviste, ninguna mata cambió de lugar: no hay nada que recorrer.
    if (Math.abs(px - this.lx) + Math.abs(pz - this.lz) < 0.4) return;
    this.lx = px; this.lz = pz;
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
      d.scale.setScalar(y === null ? 0.0001 : this.smin + h * this.sr);
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
      if (this.tint) {   // cada mata con un verde algo distinto: más seca, más oscura, más amarilla
        const h2 = (h * 7.31) % 1, h3 = (h * 3.77) % 1;
        this.mesh.setColorAt(i, this.c.setRGB(0.78 + h2 * 0.4, 0.78 + h3 * 0.3, 0.62 + h2 * 0.28));
      }
      dirty = true;
    }
    if (dirty) { this.mesh.instanceMatrix.needsUpdate = true; if (this.tint) this.mesh.instanceColor.needsUpdate = true; }
  }
}

// Mata de pasto: quads cruzados. `rect` permite usar la celda de pasto seco.
// Pasto corto y ancho que tapa el suelo entre las matas: usa solo la base de la textura.
export function carpetGeometry() {
  const b = new Builder(), [u0, v0, u1, v1] = ATLAS.grass, rect = [u0, v0, u1, v0 + (v1 - v0) * 0.5];
  for (let i = 0; i < 2; i++) {
    const a = i * 1.57 + 0.2;
    b.quad(V(0, 0.1, 0), V(Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5), V(Math.cos(a + 1.5) * 0.1, 0.12, Math.sin(a + 1.5) * 0.1), rect, UP);
  }
  return b.build();
}

export function grassGeometry(rect = ATLAS.grass, n = 3) {
  const b = new Builder();
  for (let i = 0; i < n; i++) {
    const a = i * (Math.PI / n) + 0.4;
    b.quad(V(Math.cos(a * 2.3) * 0.06, 0.25, Math.sin(a * 1.7) * 0.06), V(Math.cos(a) * 0.4, 0, Math.sin(a) * 0.4), V(Math.cos(a + 1.5) * 0.07, 0.27, Math.sin(a + 1.5) * 0.07), rect, UP);
  }
  return b.build();
}

// Roseta: `n` hojas largas que salen del centro (helechos, plantas de hoja grande).
export function rosetteGeometry(rect, n, L, W, droop, lift, rows = 3) {
  const b = new Builder();
  for (let i = 0; i < n; i++) b.strip(V(0, 0.04, 0), (i / n) * 6.28 + (i % 2) * 0.35, L * (0.85 + (i % 3) * 0.1), W, droop, lift, rect, (i % 2 ? 0.25 : -0.25), rows);
  return b.build();
}

export function bushGeometry(R) {
  const b = new Builder();
  for (let i = 0; i < 12; i++) {
    const a = R() * 6.28, e = R() * 1.3, r = 0.35 + R() * 0.2;
    const n = V(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
    const c = n.clone().multiplyScalar(r); c.y += 0.25;
    const ax = V(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(0.5);
    const ay = new THREE.Vector3().crossVectors(n, ax).normalize().multiplyScalar(0.5);
    b.quad(c, ax, ay, ATLAS.leaves, n);
  }
  return b.build();
}
