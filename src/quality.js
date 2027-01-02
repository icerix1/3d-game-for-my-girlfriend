// Niveles de calidad. En celular se elige uno liviano y además la resolución
// se ajusta sola según los fps (ver main.js).
// pbr: materiales con rugosidad, brillo y luz del cielo (1 = todo menos el suelo, que es lo que más pantalla ocupa; 2 = todo).
// vol: pasos de las nubes con volumen, que se calculan aparte en una textura de volRes píxeles cada volEvery segundos. ssr: pasos del reflejo del agua.
// ao: muestras de la oclusión ambiental. bloom: fracción de la resolución a la que se calcula el resplandor (0 = sin).

export const PRESETS = {
  baja: { maxPR: 1, minPR: 0.5, shadow: 0, shadowR: 0, post: false, bloom: 0, msaa: 0, fireShadow: false, pbr: 0, vol: 16, volRes: 256, volEvery: 1.2, ssr: 0, ao: 0, motes: 70, leaves: 14,
    grass: 900, grassR: 11, carpet: 700, carpetR: 6.5, ferns: 110, treeLevels: 8, treeCards: 5, treeRows: 2, treeDepth: 1, treeFins: 0, treeVariants: 'low', normalMaps: false, hrtf: false, shrubs: 45, view: 70, terrainSeg: 150, cloudOct: 2, leafy: 40, rain: 500, flies: 24, atlas: 0.5, torchShadow: false, particles: 0.5, aniso: 1, far: 150 },
  media: { maxPR: 1.5, minPR: 0.55, shadow: 1024, shadowR: 34, post: true, bloom: 0.25, msaa: 0, fireShadow: false, pbr: 1, vol: 24, volRes: 384, volEvery: 0.5, ssr: 0, ao: 0, motes: 160, leaves: 26,
    grass: 3000, grassR: 17, carpet: 2600, carpetR: 9, ferns: 300, treeLevels: 11, treeCards: 5, treeRows: 3, treeDepth: 1, treeFins: 0.5, treeVariants: 'mid', normalMaps: true, hrtf: true, shrubs: 120, view: 95, terrainSeg: 190, cloudOct: 3, leafy: 90, rain: 1100, flies: 40, atlas: 1, torchShadow: false, particles: 1, aniso: 2, far: 190 },
  alta: { maxPR: 2, minPR: 0.75, shadow: 2048, shadowR: 50, post: true, bloom: 0.5, msaa: 4, fireShadow: true, pbr: 2, vol: 36, volRes: 768, volEvery: 0.2, ssr: 22, ao: 8, motes: 360, leaves: 48,
    grass: 8500, grassR: 25, carpet: 6500, carpetR: 12, ferns: 700, treeLevels: 14, treeCards: 6, treeRows: 3, treeDepth: 2, treeFins: 1, treeVariants: 'all', normalMaps: true, hrtf: true, shrubs: 300, view: 140, terrainSeg: 230, cloudOct: 5, leafy: 220, rain: 2600, flies: 70, atlas: 1, torchShadow: true, particles: 1.5, aniso: 8, far: 230 },
};

export function pickQuality(isTouch) {
  const url = new URLSearchParams(location.search).get('q');
  let saved = null;
  try { saved = localStorage.getItem('calidad'); } catch { /* sin almacenamiento */ }
  let name = url || saved || 'auto';
  if (!PRESETS[name]) {
    const cores = navigator.hardwareConcurrency || 4;
    name = isTouch ? (cores >= 6 ? 'media' : 'baja') : 'alta';
    return { name, chosen: 'auto', ...PRESETS[name] };
  }
  return { name, chosen: name, ...PRESETS[name] };
}

export function saveQuality(name) {
  try { if (name === 'auto') localStorage.removeItem('calidad'); else localStorage.setItem('calidad', name); } catch { /* nada */ }
}
