// Forma del terreno: alturas, laguna, arroyo y senderos. Sin dependencias, son funciones puras.

export const WORLD = {
  size: 400,
  radius: 185,
  pond: { x: 45, z: -35, r: 21 },
  waterY: 0,
};

export function mulberry32(a) {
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

export function vnoise(x, z) {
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
const pondDist = (x, z) => Math.hypot(x - WORLD.pond.x, z - WORLD.pond.z);

// Altura sin arroyo.
function baseHeight(x, z) {
  let h = (vnoise(x * 0.012, z * 0.012) - 0.5) * 14 + (vnoise(x * 0.05 + 40, z * 0.05) - 0.5) * 3;
  h += (vnoise(x * 0.13 + 11, z * 0.13 + 5) - 0.5) * 0.7;   // lomitas y pozos chicos
  const d = pondDist(x, z);
  const ring = 1 - smooth(22, 32, d);
  h += (Math.max(h, 0.6) - h) * ring;
  const k = 1 - smooth(8, 20, d);
  h += (-1.3 - h) * k;
  return h;
}

// ---------- Polilíneas (arroyo y senderos) ----------
function makeLine(pts) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, len = 0;
  const acc = [0];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    if (i) { len += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z); acc.push(len); }
  }
  return { pts, acc, len, minX, maxX, minZ, maxZ };
}

const hit = { d: 0, t: 0 };
// Distancia a la polilínea (hasta `max`) y posición 0..1 a lo largo. Devuelve null si está lejos.
export function lineDist(line, x, z, max) {
  if (x < line.minX - max || x > line.maxX + max || z < line.minZ - max || z > line.maxZ + max) return null;
  let best = max * max, bt = -1;
  const p = line.pts;
  for (let i = 1; i < p.length; i++) {
    const ax = p[i - 1].x, az = p[i - 1].z, bx = p[i].x - ax, bz = p[i].z - az;
    const l2 = bx * bx + bz * bz;
    const u = Math.min(1, Math.max(0, ((x - ax) * bx + (z - az) * bz) / l2));
    const dx = x - ax - bx * u, dz = z - az - bz * u, d2 = dx * dx + dz * dz;
    if (d2 < best) { best = d2; bt = (line.acc[i - 1] + Math.sqrt(l2) * u) / line.len; }
  }
  if (bt < 0) return null;
  hit.d = Math.sqrt(best); hit.t = bt;
  return hit;
}

function curve(x0, z0, x1, z1, n, amp, freq, phase) {
  const pts = [], dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
  for (let i = 0; i <= n; i++) {
    const s = i / n, off = Math.sin(s * freq + phase) * amp * Math.sin(s * Math.PI);
    pts.push({ x: x0 + dx * s - (dz / L) * off, z: z0 + dz * s + (dx / L) * off });
  }
  return pts;
}

// Arroyo: nace en una loma cercana y baja hasta la laguna. El nivel del agua nunca sube.
const sp = curve(WORLD.pond.x + 39, WORLD.pond.z - 46, WORLD.pond.x + 10, WORLD.pond.z - 12, 22, 4, 7, 0.6);
export const STREAM = makeLine(sp);
{
  let level = Infinity;
  STREAM.level = sp.map((p, i) => {
    level = Math.min(level, baseHeight(p.x, p.z) - 0.35);
    return Math.max(0, level) * (1 - smooth(0.8, 1, i / (sp.length - 1)));
  });
}
export function streamLevel(t) {
  const f = t * (STREAM.level.length - 1), i = Math.min(STREAM.level.length - 2, Math.floor(f));
  return lerp(STREAM.level[i], STREAM.level[i + 1], f - i);
}

// Senderos de tierra: del punto de inicio a la laguna, y otro que se pierde en el bosque.
export const PATHS = [
  makeLine(curve(0, 0, WORLD.pond.x - 15, WORLD.pond.z + 17, 16, 5, 6, 0)),
  makeLine(curve(0, 0, -120, 95, 22, 12, 7, 1)),
  makeLine(curve(-40, 30, -60, -140, 22, 10, 6, 2)),
];
// La ruta: cruza al final del sendero largo. Llegar a ella es salir del bosque.
{
  const e = PATHS[1].pts[PATHS[1].pts.length - 1], b = PATHS[1].pts[PATHS[1].pts.length - 3];
  const dx = e.x - b.x, dz = e.z - b.z, l = Math.hypot(dx, dz), px = -dz / l, pz = dx / l;
  const pts = [];
  for (let i = -8; i <= 8; i++) pts.push({ x: e.x + px * i * 5 + (dx / l) * Math.sin(i * 0.5) * 2, z: e.z + pz * i * 5 + (dz / l) * Math.sin(i * 0.5) * 2 });
  PATHS.push(makeLine(pts));
}
export const ROAD = PATHS[PATHS.length - 1];

export function pathDist(x, z, max = 4) {
  let best = max;
  for (const p of PATHS) { const h = lineDist(p, x, z, best); if (h && h.d < best) best = h.d; }
  return best;
}

// Barrancos: zanjas de paredes empinadas, lejos de senderos, agua y campamentos.
export const GULLIES = [
  makeLine(curve(58, 62, 132, 112, 14, 7, 6, 0.4)),
  makeLine(curve(-152, -38, -108, -112, 14, 6, 5, 1.2)),
  makeLine(curve(18, 122, 92, 152, 12, 5, 6, 2.1)),
];

export function heightAt(x, z) {
  let h = baseHeight(x, z);
  for (const g of GULLIES) { const q = lineDist(g, x, z, 5.5); if (q) h -= 2.7 * (1 - smooth(1.4, 5.2, q.d)); }
  const s = lineDist(STREAM, x, z, 8);
  if (s) {
    const w = streamLevel(s.t), d = s.d;
    const bank = w + 0.25;
    h = Math.max(h, lerp(bank, h, smooth(4, 8, d)));     // levanta orillas bajas
    h = Math.min(h, bank + Math.max(0, d - 2.8) * 1.1);    // recorta barrancos altos
    h = lerp(h, w - 0.45, 1 - smooth(1.6, 3.2, d));      // lecho
  }
  return h;
}

// Profundidad del agua en un punto (negativa = tierra seca).
export function waterDepth(x, z) {
  let depth = -99;
  if (pondDist(x, z) <= WORLD.pond.r) depth = WORLD.waterY - heightAt(x, z);
  const s = lineDist(STREAM, x, z, 2.4);
  if (s) depth = Math.max(depth, streamLevel(s.t) - heightAt(x, z));
  return depth;
}

// Tipo de bosque: valores bajos = coníferas, altos = hoja ancha.
export function forestZone(x, z) { return vnoise(x * 0.008 + 100, z * 0.008 + 33); }

// Zonas despejadas (claros) y densas del bosque: 0 = claro, 1 = bosque cerrado.
export function density(x, z) {
  return smooth(0.3, 0.52, vnoise(x * 0.016 + 50, z * 0.016 + 9));
}
