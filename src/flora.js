// Plantas que no conocés: seis especies, cada una en su rincón del bosque. Solo datos.
// Qué hace cada una cambia con la semilla del mapa: se aprende probando.
import { SEED, mulberry32 } from './terrain.js';

export const SPECIES = [
  { id: 'flor', name: 'Flor amarilla', place: 'en los claros' },
  { id: 'bayab', name: 'Baya blanca', place: 'bajo los abetos' },
  { id: 'helecho', name: 'Helecho rojizo', place: 'a la sombra de los robles' },
  { id: 'repisa', name: 'Hongo de repisa', place: 'al pie de los árboles muertos' },
  { id: 'espiga', name: 'Espiga violeta', place: 'al borde de los barrancos' },
  { id: 'berro', name: 'Berro de arroyo', place: 'en la orilla del arroyo' },
];
export const ROLES = ['comida', 'fiebre', 'panza', 'cura', 'vigor', 'veneno'];
// ROLE_OF[sp] = lo que hace la especie sp en este bosque.
export const ROLE_OF = (() => {
  const r = ROLES.slice(), rng = mulberry32(7777 + SEED);
  for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)), t = r[i]; r[i] = r[j]; r[j] = t; }
  return r;
})();
// El gusto da una pista: lo dulce no hace mal, lo áspero es para heridas, y de las tres amargas una es veneno.
export const TASTE = { comida: 'dulzón', vigor: 'dulzón', fiebre: 'amargo', panza: 'amargo', veneno: 'amargo', cura: 'áspero' };
export const ROLE_TEXT = { comida: 'se come: carbohidratos y algo de agua', fiebre: 'baja la fiebre', panza: 'saca los parásitos', cura: 'para heridas y picaduras', vigor: 'despabila, pero da sed', veneno: 'veneno: no se come' };
export const ROLE_SHORT = { comida: 'se come', fiebre: 'fiebre', panza: 'parásitos', cura: 'heridas', vigor: 'despabila', veneno: 'veneno' };   // para el botón redondo del celular: el texto largo no entra
