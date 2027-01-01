import * as THREE from 'three';
import { GLTFLoader } from '../vendor/addons/loaders/GLTFLoader.js';

// Modelos hechos en Blender (tools/blender). Se cargan antes de armar el mundo, que se construye de una sola vez.
// Si algo falla (archivo que no llega), el juego sigue con las formas simples de siempre.
export async function loadModels() {
  try {
    const gltf = await new GLTFLoader().loadAsync('assets/models/rocks.glb');
    const rocks = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
      for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
      g.computeBoundingBox(); g.computeBoundingSphere();
      rocks[+o.name.replace(/\D/g, '') || 0] = g;
    });
    return rocks.filter(Boolean).length === 4 ? { rocks } : null;
  } catch { return null; }
}
