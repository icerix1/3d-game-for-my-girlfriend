import * as THREE from 'three';

// Texturas fotográficas (Poly Haven, CC0) + un atlas de vegetación dibujado por código.

function rng(seed) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Rectángulos UV de cada celda del atlas (2x2): [u0, v0, u1, v1]
const cell = (cx, cy) => [cx / 2 + 0.004, 1 - (cy + 1) / 2 + 0.004, (cx + 1) / 2 - 0.004, 1 - cy / 2 - 0.004];
export const ATLAS = { pine: cell(0, 0), fern: cell(1, 0), grass: cell(0, 1), leaves: cell(1, 1) };

function makeAtlas() {
  const C = 512, cv = document.createElement('canvas');
  cv.width = cv.height = C * 2;
  const g = cv.getContext('2d');
  const R = rng(77);
  g.lineCap = 'round';
  const line = (x0, y0, x1, y1) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
  const green = (h0, h1, l0, l1) => `hsl(${h0 + R() * (h1 - h0)},${30 + R() * 22}%,${l0 + R() * (l1 - l0)}%)`;

  // --- Rama de pino (crece hacia +x): ramitas en dos niveles cubiertas de agujas ---
  const twig = (x0, y0, ang, len, depth) => {
    const c = Math.cos(ang), s = Math.sin(ang);
    if (depth < 2) {
      const step = depth ? 20 : 24;
      for (let d = step; d < len - 12; d += step) {
        for (const side of [-1, 1]) {
          twig(x0 + c * d, y0 + s * d, ang + side * (0.55 + R() * 0.25), (len - d) * (depth ? 0.42 : 0.5) + 14, depth + 1);
        }
      }
    }
    g.strokeStyle = '#2b2017'; g.lineWidth = [6, 3, 1.5][depth];
    line(x0, y0, x0 + c * len, y0 + s * len);
    const n = Math.floor(len / 3);
    for (let k = 0; k < n; k++) {
      const t = k / n, px = x0 + c * len * t, py = y0 + s * len * t;
      for (const side of [-1, 1]) {
        const na = ang + side * (0.6 + R() * 0.5), nl = 17 * (0.6 + R() * 0.7);
        g.strokeStyle = `hsl(${92 + R() * 40},${24 + R() * 22}%,${(depth === 2 ? 7 : 11) + R() * 14}%)`; g.lineWidth = 2.2;
        line(px, py, px + Math.cos(na) * nl, py + Math.sin(na) * nl);
      }
    }
  };
  twig(4, 256, 0, 496, 0);

  // --- Fronda de helecho (crece hacia +x) ---
  g.save(); g.translate(C, 0);
  g.strokeStyle = '#2c3a16'; g.lineWidth = 4; line(6, 256, 500, 256);
  for (let x = 14; x < 496; x += 13) {
    const t = x / 500, len = 190 * (1 - t) * (0.3 + Math.min(1, t * 4) * 0.7) + 8;
    for (const side of [-1, 1]) {
      g.fillStyle = green(88, 115, 14, 27);
      g.beginPath();
      g.moveTo(x - 9, 256); g.lineTo(x + 9, 256);
      g.lineTo(x + 10 + len * 0.35, 256 + side * len);
      g.closePath(); g.fill();
    }
  }
  g.restore();

  // --- Mata de pasto (base abajo) ---
  g.save(); g.translate(0, C);
  for (let i = 0; i < 70; i++) {
    const bx = 256 + (R() - 0.5) * 110, tx = bx + (R() - 0.5) * 400, ty = 500 - (150 + R() * 340);
    const mx = (bx + tx) / 2 + (R() - 0.5) * 40, my = (512 + ty) / 2 - 50;
    g.fillStyle = `hsl(${58 + R() * 40},${20 + R() * 22}%,${11 + R() * 16}%)`;
    g.beginPath();
    g.moveTo(bx - 5, 512); g.quadraticCurveTo(mx - 3, my, tx, ty); g.quadraticCurveTo(mx + 5, my, bx + 5, 512);
    g.closePath(); g.fill();
  }
  g.restore();

  // --- Racimo de hojas (arbustos) ---
  g.save(); g.translate(C, C);
  for (let i = 0; i < 230; i++) {
    const a = R() * 6.28, r = Math.sqrt(R()) * 222;
    g.fillStyle = green(92, 130, i < 90 ? 7 : 12, i < 90 ? 14 : 27);
    g.beginPath();
    g.ellipse(256 + Math.cos(a) * r, 256 + Math.sin(a) * r, 26, 11, R() * 6.28, 0, 6.28);
    g.fill();
  }
  g.restore();

  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeDot() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

export function loadTextures(aniso) {
  const loader = new THREE.TextureLoader();
  const load = (name, srgb) => {
    const t = loader.load(`assets/${name}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const pair = (n) => ({ map: load(n + '_d', true), normalMap: load(n + '_n', false) });
  const atlas = makeAtlas();
  atlas.anisotropy = aniso;
  return { ground: pair('ground'), bark: pair('bark'), rock: pair('rock'), atlas, dot: makeDot() };
}
