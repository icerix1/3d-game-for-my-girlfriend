import * as THREE from 'three';
import { mulberry32 } from './terrain.js';

// Texturas fotográficas (Poly Haven, CC0) y un atlas de vegetación armado con escaneos de hojas (ambientCG, CC0).

// Rectángulos UV de cada celda del atlas (4x2): [u0, v0, u1, v1]
const cell = (cx, cy) => [cx / 4 + 0.003, 1 - (cy + 1) / 2 + 0.005, (cx + 1) / 4 - 0.003, 1 - cy / 2 - 0.005];
export const ATLAS = {
  pine: cell(0, 0), fern: cell(1, 0), bigleaf: cell(2, 0), dry: cell(3, 0),
  grass: cell(0, 1), leaves: cell(1, 1), herb: cell(2, 1), branch: cell(3, 1),
};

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

// Asfalto gastado: gris con grano, bordes pintados y línea central cortada.
function makeAsphalt() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const g = cv.getContext('2d'), R = mulberry32(9);
  g.fillStyle = '#6b6b6c'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5000; i++) { const v = 70 + R() * 80; g.fillStyle = `rgba(${v},${v},${v},0.5)`; g.fillRect(R() * 256, R() * 256, 1.5, 1.5); }
  g.strokeStyle = 'rgba(40,40,42,0.55)'; g.lineWidth = 1.2;
  for (let i = 0; i < 9; i++) { let x = R() * 256, y = R() * 256; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += R() * 30 - 15; y += R() * 26; g.lineTo(x, y); } g.stroke(); }
  g.fillStyle = 'rgba(214,210,196,0.8)'; g.fillRect(14, 0, 7, 256); g.fillRect(235, 0, 7, 256);
  g.fillStyle = 'rgba(214,196,120,0.8)'; g.fillRect(125, 30, 7, 120);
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

export function loadTextures(aniso, atlasScale, pbr) {
  const loader = new THREE.TextureLoader();
  const load = (name, srgb) => {
    const t = loader.load(`assets/${name}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const pair = (n) => ({ map: load(n + '_d', true), normalMap: load(n + '_n', false) });
  const atlas = loader.load(atlasScale < 1 ? 'assets/atlas_s.webp' : 'assets/atlas.webp');
  atlas.colorSpace = THREE.SRGBColorSpace; atlas.anisotropy = aniso;
  // Rocas de Blender: color, relieve y (con materiales completos) oclusión + rugosidad. Sus UV vienen de glTF: sin voltear.
  const baked = (name, srgb) => { const t = loader.load(`assets/models/${name}.jpg`); t.flipY = false; t.anisotropy = aniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const stone = { map: baked('rocks_d', true), normalMap: baked('rocks_n', false), orm: pbr ? baked('rocks_orm', false) : null };
  return { stone, ground: pair('ground'), ground2: load('ground2_d', true), ground3: load('ground3_d', true), birch: makeBirch(), asphalt: makeAsphalt(), bark: pair('bark'), rock: pair('rock'), atlas, dot: makeDot() };
}
