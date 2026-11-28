// Niveles de calidad. En celular se elige uno liviano y además la resolución
// se ajusta sola según los fps (ver main.js).

export const PRESETS = {
  baja: { maxPR: 1, minPR: 0.5, shadow: 0, shadowR: 0, post: false, bloom: false, msaa: 0, fireShadow: false,
    grass: 450, grassR: 13, ferns: 60, treeLevels: 8, treeCards: 5, treeRows: 2, view: 70, particles: 0.5, aniso: 1, far: 150 },
  media: { maxPR: 1.5, minPR: 0.55, shadow: 1024, shadowR: 34, post: true, bloom: false, msaa: 0, fireShadow: false,
    grass: 1300, grassR: 19, ferns: 140, treeLevels: 11, treeCards: 5, treeRows: 3, view: 95, particles: 1, aniso: 2, far: 190 },
  alta: { maxPR: 2, minPR: 0.75, shadow: 2048, shadowR: 50, post: true, bloom: true, msaa: 4, fireShadow: true,
    grass: 3200, grassR: 27, ferns: 320, treeLevels: 14, treeCards: 6, treeRows: 3, view: 140, particles: 1.5, aniso: 8, far: 230 },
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
