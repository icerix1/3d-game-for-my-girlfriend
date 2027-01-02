import * as THREE from 'three';
import { GLTFLoader } from '../vendor/addons/loaders/GLTFLoader.js';

// Modelos hechos en Blender (tools/blender). Se cargan antes de armar el mundo, que se construye de una sola vez.
// Si algo falla (archivo que no llega), el juego sigue con las formas simples de siempre.
export async function loadModels() {
  try {
    const gltf = await new GLTFLoader().loadAsync('assets/models/rocks.glb');
    const rocks = [], lods = [];   // lods: la versión liviana de cada roca, para las chicas
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
      for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
      g.computeBoundingBox(); g.computeBoundingSphere();
      (/lod/i.test(o.name) ? lods : rocks)[+o.name.replace(/_lod.*$/i, '').replace(/\D/g, '') || 0] = g;
    });
    if (rocks.filter(Boolean).length !== 4) return null;
    return { rocks, lods: lods.filter(Boolean).length === 4 ? lods : null };
  } catch { return null; }
}
