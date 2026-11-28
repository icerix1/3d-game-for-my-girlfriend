import * as THREE from 'three';
import { mulberry32 } from './terrain.js';

// Texturas fotográficas (Poly Haven, CC0) + un atlas de vegetación dibujado por código.

// Rectángulos UV de cada celda del atlas (4x2): [u0, v0, u1, v1]
const cell = (cx, cy) => [cx / 4 + 0.003, 1 - (cy + 1) / 2 + 0.005, (cx + 1) / 4 - 0.003, 1 - cy / 2 - 0.005];
export const ATLAS = {
  pine: cell(0, 0), fern: cell(1, 0), bigleaf: cell(2, 0), dry: cell(3, 0),
  grass: cell(0, 1), leaves: cell(1, 1), herb: cell(2, 1), branch: cell(3, 1),
};

function makeAtlas(scale) {
  const C = 512, cv = document.createElement('canvas');
  cv.width = C * 4 * scale; cv.height = C * 2 * scale;
  const g = cv.getContext('2d');
  g.scale(scale, scale);
  const R = mulberry32(77);
  g.lineCap = 'round';
  const line = (x0, y0, x1, y1) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
  const hsl = (h, s, l) => `hsl(${h},${s}%,${l}%)`;
  const rr = (a, b) => a + R() * (b - a);
  const at = (cx, cy, fn) => { g.save(); g.translate(cx * C, cy * C); g.beginPath(); g.rect(0, 0, C, C); g.clip(); fn(); g.restore(); };
  // Hoja lanceolada de (x,y) hacia `ang`.
  const leaf = (x, y, ang, len, w, fill) => {
    const c = Math.cos(ang), s = Math.sin(ang), nx = -s, nz = c;
    g.fillStyle = fill;
    g.beginPath(); g.moveTo(x, y);
    g.quadraticCurveTo(x + c * len * 0.45 + nx * w, y + s * len * 0.45 + nz * w, x + c * len, y + s * len);
    g.quadraticCurveTo(x + c * len * 0.45 - nx * w, y + s * len * 0.45 - nz * w, x, y);
    g.fill();
  };

  // --- Rama de pino (crece hacia +x): ramitas en dos niveles cubiertas de agujas ---
  at(0, 0, () => {
    const twig = (x0, y0, ang, len, depth) => {
      const c = Math.cos(ang), s = Math.sin(ang);
      if (depth < 2) {
        const step = depth ? 20 : 24;
        for (let d = step; d < len - 12; d += step) {
          for (const side of [-1, 1]) twig(x0 + c * d, y0 + s * d, ang + side * rr(0.55, 0.8), (len - d) * (depth ? 0.42 : 0.5) + 14, depth + 1);
        }
      }
      g.strokeStyle = '#2b2017'; g.lineWidth = [6, 3, 1.5][depth];
      line(x0, y0, x0 + c * len, y0 + s * len);
      const n = Math.floor(len / 3);
      for (let k = 0; k < n; k++) {
        const t = k / n, px = x0 + c * len * t, py = y0 + s * len * t;
        for (const side of [-1, 1]) {
          const na = ang + side * rr(0.6, 1.1), nl = 17 * rr(0.6, 1.3);
          g.strokeStyle = hsl(rr(92, 132), rr(24, 46), (depth === 2 ? 7 : 11) + R() * 14); g.lineWidth = 2.2;
          line(px, py, px + Math.cos(na) * nl, py + Math.sin(na) * nl);
        }
      }
    };
    twig(4, 256, 0, 496, 0);
  });

  // --- Fronda de helecho (crece hacia +x) ---
  at(1, 0, () => {
    for (let x = 500; x > 16; x -= 11) {
      const t = x / 510, prof = (t < 0.14 ? t / 0.14 : Math.pow((1 - t) / 0.86, 0.75));
      const len = 14 + 190 * prof;
      for (const side of [-1, 1]) leaf(x, 256, side * rr(1.05, 1.25), len, 9 + prof * 6, hsl(rr(96, 122), rr(38, 55), rr(15, 31)));
    }
    g.strokeStyle = '#3d4a1c'; g.lineWidth = 4; line(4, 256, 504, 256);
  });

  // --- Hoja grande de selva (crece hacia +x) ---
  at(2, 0, () => {
    const gr = g.createLinearGradient(0, 110, 0, 400);
    gr.addColorStop(0, hsl(118, 46, 15)); gr.addColorStop(0.5, hsl(106, 50, 27)); gr.addColorStop(1, hsl(118, 46, 14));
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(8, 256);
    g.bezierCurveTo(90, 40, 360, 70, 506, 256);
    g.bezierCurveTo(360, 440, 90, 470, 8, 256);
    g.fill();
    g.globalCompositeOperation = 'destination-out';   // roturas del borde
    for (let i = 0; i < 9; i++) {
      const x = rr(110, 440), up = R() < 0.5 ? -1 : 1;
      g.beginPath(); g.moveTo(x, 256 + up * 200); g.lineTo(x + rr(4, 12), 256 + up * 200); g.lineTo(x + rr(-20, 20), 256 + up * rr(40, 110)); g.fill();
    }
    g.globalCompositeOperation = 'source-atop';
    g.strokeStyle = 'rgba(190,215,120,0.35)'; g.lineWidth = 2;
    for (let x = 70; x < 480; x += 19) for (const s of [-1, 1]) line(x, 256, x + 60, 256 + s * 190);
    g.globalCompositeOperation = 'source-over';
    g.strokeStyle = hsl(86, 45, 38); g.lineWidth = 6; line(2, 256, 500, 256);
  });

  // Matas: `n` briznas desde la base inferior.
  const tuft = (n, color, spread, hmin, hmax, w) => {
    for (let i = 0; i < n; i++) {
      const bx = 256 + (R() - 0.5) * 120, tx = bx + (R() - 0.5) * spread, ty = 506 - rr(hmin, hmax);
      const mx = (bx + tx) / 2 + (R() - 0.5) * 40, my = (512 + ty) / 2 - 50;
      g.fillStyle = color();
      g.beginPath();
      g.moveTo(bx - w, 512); g.quadraticCurveTo(mx - 2, my, tx, ty); g.quadraticCurveTo(mx + w, my, bx + w, 512);
      g.closePath(); g.fill();
    }
  };
  // --- Pasto seco (yesca) ---
  at(3, 0, () => tuft(90, () => hsl(rr(36, 50), rr(30, 50), rr(30, 56)), 380, 150, 470, 3));
  // --- Pasto ---
  at(0, 1, () => tuft(130, () => hsl(rr(62, 98), rr(20, 40), rr(14, 31)), 400, 130, 480, 3.5));

  // --- Racimo de hojas (arbustos, copas) ---
  at(1, 1, () => {
    for (let i = 0; i < 260; i++) {
      const a = R() * 6.28, r = Math.sqrt(R()) * 215, dark = i < 100;
      leaf(256 + Math.cos(a) * r, 256 + Math.sin(a) * r, R() * 6.28, rr(34, 54), rr(9, 14), hsl(rr(92, 128), rr(32, 52), dark ? rr(7, 13) : rr(13, 29)));
    }
  });

  // --- Hierba medicinal: tallos con flores blancas ---
  at(2, 1, () => {
    for (let i = 0; i < 9; i++) {
      const bx = 256 + (R() - 0.5) * 70, tx = bx + (R() - 0.5) * 300, ty = rr(60, 230);
      g.strokeStyle = hsl(96, 36, 24); g.lineWidth = 4; line(bx, 510, tx, ty);
      for (let k = 0.25; k < 0.9; k += 0.16) {
        const x = bx + (tx - bx) * k, y = 510 + (ty - 510) * k;
        for (const s of [-1, 1]) leaf(x, y, -1.57 + s * rr(0.7, 1.2), rr(40, 62), 9, hsl(rr(100, 124), 40, rr(18, 28)));
      }
      for (let p = 0; p < 5; p++) leaf(tx, ty, (p / 5) * 6.28, 24, 9, '#eef0e4');
      g.fillStyle = '#e2c34a'; g.beginPath(); g.arc(tx, ty, 6, 0, 6.28); g.fill();
    }
  });

  // --- Rama de hoja ancha (crece hacia +x) ---
  at(3, 1, () => {
    const twig = (x0, y0, ang, len, depth) => {
      const c = Math.cos(ang), s = Math.sin(ang);
      if (depth < 1) for (let d = 50; d < len - 30; d += 44) for (const side of [-1, 1]) twig(x0 + c * d, y0 + s * d, ang + side * rr(0.5, 0.8), (len - d) * 0.55 + 30, 1);
      g.strokeStyle = '#2e241a'; g.lineWidth = depth ? 3 : 6; line(x0, y0, x0 + c * len, y0 + s * len);
      for (let d = 10; d < len; d += 13) {
        for (const side of [-1, 1]) leaf(x0 + c * d, y0 + s * d, ang + side * rr(0.5, 1.2), rr(38, 60), rr(10, 16), hsl(rr(88, 124), rr(34, 54), rr(11, 28)));
      }
    };
    twig(4, 256, 0, 480, 0);
  });

  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Corteza de abedul: clara, con marcas oscuras horizontales.
function makeBirch() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const g = cv.getContext('2d'), R = mulberry32(5);
  g.fillStyle = '#cfccc0'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${R() < 0.5 ? '255,255,250' : '120,115,100'},${R() * 0.12})`; g.fillRect(R() * 256, R() * 256, 2 + R() * 14, 1 + R() * 3); }
  for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(30,26,22,${0.5 + R() * 0.5})`; g.fillRect(R() * 256, R() * 256, 6 + R() * 44, 1.5 + R() * 3.5); }
  for (let i = 0; i < 7; i++) {
    const x = R() * 256, y = R() * 256, w = 14 + R() * 22;
    g.fillStyle = '#1c1815'; g.beginPath(); g.moveTo(x - w, y); g.quadraticCurveTo(x, y - w * 0.7, x + w, y); g.quadraticCurveTo(x, y + w * 0.35, x - w, y); g.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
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

export function loadTextures(aniso, atlasScale) {
  const loader = new THREE.TextureLoader();
  const load = (name, srgb) => {
    const t = loader.load(`assets/${name}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const pair = (n) => ({ map: load(n + '_d', true), normalMap: load(n + '_n', false) });
  const atlas = makeAtlas(atlasScale);
  atlas.anisotropy = aniso;
  return { ground: pair('ground'), ground2: load('ground2_d', true), ground3: load('ground3_d', true), birch: makeBirch(), bark: pair('bark'), rock: pair('rock'), atlas, dot: makeDot() };
}
