import * as THREE from 'three';
import { createWorld, heightAt, waterDepth, WORLD, REGROW } from './world.js';
import { PATHS, STREAM, ROAD, GULLIES, ROAD_DIR, lineDist } from './terrain.js';
import { GameAudio } from './audio.js';
import { Mind } from './mind.js';
import { pickQuality, saveQuality } from './quality.js';
import { loadTextures, ATLAS } from './textures.js';
import { createFireFX, createPost, createRain, createFireflies, createFootprints, createEnvLight, createAir } from './fx.js';
import { loadModels } from './models.js';
import { U } from './vegetation.js';
import { Weather } from './weather.js';
import { Survival, renderBody, bodySummary, ITEMS, NUTRI, MACROS, AILMENTS, WEAR, SPOIL, weightOf } from './survival.js';
import { createHands } from './hands.js';
import { createFauna } from './fauna.js';
import { createPrey } from './prey.js';
import { SPECIES, ROLE_OF, TASTE, ROLE_TEXT, ROLE_SHORT } from './flora.js';

const HOUR = 25;            // unidad con la que se cuenta el tiempo sobrevivido (25 por hora de juego)
// El día (6 a 18) dura 15 minutos reales y la noche 10: las horas de día pasan más lento.
const hourSec = (t) => (t >= 6 && t < 18 ? 75 : 50);
const pace = () => HOUR / hourSec(game.time);   // cuánto más lento corre el reloj respecto del ritmo original
const EYE = 1.78;
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const isTouch = matchMedia('(pointer: coarse)').matches;
const clamp = (v, a = 0, b = 100) => Math.min(b, Math.max(a, v));

// ---------- Render ----------
const Q = pickQuality(isTouch);
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !Q.post && !isTouch, powerPreference: 'high-performance' });
let pixelRatio = Math.min(devicePixelRatio, Q.maxPR);
const fixedPR = params.has('pr');
if (fixedPR) pixelRatio = +params.get('pr');
renderer.setPixelRatio(pixelRatio);
renderer.toneMapping = Q.post ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = Q.shadow > 0;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(72, 1, 0.08, Q.far);
camera.rotation.order = 'YXZ';
camera.layers.enable(1);   // capa del agua (ver createPost)
scene.add(camera);
const torch = new THREE.SpotLight(0xfff0d0, 0, 45, 0.5, 0.7, 1.4);
torch.position.set(0.19, -0.13, -0.58);
torch.target.position.set(0.02, -0.02, -2);
if (Q.torchShadow) { torch.castShadow = true; torch.shadow.mapSize.set(512, 512); torch.shadow.camera.near = 0.6; torch.shadow.camera.far = 40; torch.shadow.bias = -0.002; }
camera.add(torch, torch.target);
// Luz de la antorcha: existe siempre (apagada) para no recompilar materiales al encenderla.
const brandLight = new THREE.PointLight(0xff9a4a, 0, 15, 1.5);
brandLight.position.set(0.25, 0.12, -0.5);
camera.add(brandLight);

const tex = loadTextures(Math.min(Q.aniso, renderer.capabilities.getMaxAnisotropy()), Q.atlas, Q.pbr);
tex.models = await loadModels();
const world = createWorld(scene, tex, Q);
const fireFX = createFireFX(scene, tex.dot, Q.particles);
const rain = createRain(scene, Q.rain);
const flies = createFireflies(scene, tex.dot, Q.flies);
const prints = createFootprints(scene, tex.dot);
const hands = createHands(camera, Q, tex, ATLAS);
const air = createAir(scene, tex.dot, tex.atlas, ATLAS.dry, Q.motes, Q.leaves);
const post = Q.post ? createPost(renderer, scene, camera, Q) : null;
if (post) post.setWater(world.waterMat, () => world.env.waterNear);
// Luz del cielo sobre los materiales: se rehace cuando cambia el color del cielo (más seguido en equipos potentes).
const envLight = Q.pbr ? createEnvLight(renderer, scene, Q.ao ? 2.5 : 20) : null;
const skyLight = (dt) => { world.sky.bake(renderer, dt, dt === 0); if (envLight) envLight.update(dt, world.env, world.env.ground); };
if (post) { post.uniforms.uExposure.value = 1.15; $('vignette').hidden = true; }

function resize() {
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(innerWidth, innerHeight, false);
  if (post) post.setSize(innerWidth, innerHeight, pixelRatio);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  const scale = (innerHeight * pixelRatio) / (2 * Math.tan((camera.fov * Math.PI) / 360));
  fireFX.setScale(scale); flies.material.uniforms.uScale.value = scale; air.setScale(scale);
}
addEventListener('resize', resize);
resize();

// La resolución baja sola si no se llega a los fps, y vuelve a subir si sobra.
let fpsT = 0, fpsN = 0, detail = 1;
function adaptResolution(dt) {
  if (fixedPR) return;
  fpsT += dt; fpsN++;
  if (fpsT < 1.5) return;
  const fps = fpsN / fpsT, max = Math.min(devicePixelRatio, Q.maxPR);
  fpsT = 0; fpsN = 0;
  let next = pixelRatio;
  if (fps < 42) next = Math.max(Q.minPR, pixelRatio * (fps < 28 ? 0.8 : 0.9));
  else if (fps > 57) next = Math.min(max, pixelRatio * 1.07);
  if (Math.abs(next - pixelRatio) > 0.02) { pixelRatio = next; resize(); }
  // Con la resolución ya al mínimo, se recorta también la cantidad de pasto y plantas.
  let d = detail;
  if (fps < 36 && pixelRatio <= Q.minPR + 0.03) d = Math.max(0.3, detail * 0.8);
  else if (fps > 56 && detail < 1) d = Math.min(1, detail * 1.12);
  if (d !== detail) { detail = d; world.setDetail(detail); }
}

// ---------- Mensajes ----------
function msg(text) {
  const d = document.createElement('div');
  d.textContent = text;
  const row = document.createElement('p');
  row.style.margin = '0'; row.appendChild(d);
  $('msgs').appendChild(row);
  while ($('msgs').children.length > 3) $('msgs').firstChild.remove();
  setTimeout(() => row.remove(), 5000);
}

// ---------- Sensación: que cada cosa que hacés se note (sonido, vibración, un gesto de la cámara) ----------
const buzz = (pat) => { try { if (navigator.vibrate) navigator.vibrate(pat); } catch { /* sin vibración */ } };
let kickV = 0, kickA = 0, shakeT = 0;
const kick = (a) => { kickV -= a * 20; };   // un cabeceo corto hacia abajo
function pop(text, cls = '') {
  const box = $('pops');
  const last = box.lastChild;
  if (last && last.dataset.t === text && performance.now() - +last.dataset.at < 900) { last.dataset.n = +last.dataset.n + 1; last.textContent = `${text} ×${last.dataset.n}`; return; }
  const el = document.createElement('span');
  el.textContent = text; el.className = cls; el.dataset.t = text; el.dataset.at = performance.now(); el.dataset.n = 1;
  box.appendChild(el);
  while (box.children.length > 4) box.firstChild.remove();
  setTimeout(() => el.remove(), 1500);
}
function flash(kind) { const el = $('flash'); el.className = ''; void el.offsetWidth; el.className = kind; }
const SOUND_OF = { palo: 'wood', lena: 'wood', antorcha: 'wood', yesca: 'leaf', hoja: 'leaf', hierba: 'leaf', piedra: 'stone', pila: 'metal', carbon: 'stone', fibra: 'leaf', cordel: 'leaf', seco: 'food' };
for (const sp of SPECIES) SOUND_OF[sp.id] = 'leaf';
// Encontrar algo que cambia cómo jugás: se anuncia aparte, con su tono.
function reward(name, text) { pop(name, 'big'); audio.sting(); buzz([30, 60, 30]); if (text) msg(text); }

// ---------- Estado ----------
// ---------- Opciones (se recuerdan en el dispositivo) y dificultad (se elige al empezar la partida) ----------
const opts = { vol: 1, sens: 1, btn: 1, classic: false, caps: false };
try { Object.assign(opts, JSON.parse(localStorage.getItem('nadie-mas-opts')) || {}); } catch { /* valores por defecto */ }
const DIFFS = {
  tranquila: { burn: 0.7, cold: 8, need: 0.8, scare: 1.5, grow: 1.4, spoil: 0.7 },
  normal: { burn: 1, cold: 0, need: 1, scare: 1, grow: 1, spoil: 1 },
  dura: { burn: 1.25, cold: -6, need: 1.2, scare: 0.7, grow: 0.75, spoil: 1.3 },
};   // grow: qué tan rápido vuelve a crecer lo que juntás; spoil: qué tan rápido se echa a perder lo fresco
const audio = new GameAudio(Q.hrtf);
audio.setVolume(opts.vol);
const surv = new Survival(msg);
surv.onAdd = (k, n) => { if (!game.running) return; pop(`+${n} ${ITEMS[k].name}`); audio.grab(SOUND_OF[k] || 'food'); buzz(12); kick(0.012); };
// Una picadura no es un golpe: apenas un toque de vibración, sin sacudida ni destello.
{ const h0 = surv.hurt.bind(surv); surv.hurt = (type, leg) => { h0(type, leg); if (!game.running) return; if (type === 'rash') { buzz(20); return; } shakeT = 0.35; buzz(70); flash('pain'); }; }
// Aprender qué hace una planta. Con cinco sabidas, la sexta se deduce sola.
surv.onLearn = (sp) => {
  surv.known['p' + sp] = 2;
  const left = [0, 1, 2, 3, 4, 5].filter((i) => surv.known['p' + i] !== 2);
  if (left.length === 1) surv.known['p' + left[0]] = 2;
  pop('Aprendiste: ' + SPECIES[sp].name, 'big'); audio.sting(); $('tab-know').classList.add('alert');
};
// Una herramienta llegó a cero. El hacha no se rompe (pierde el filo): suena y vibra igual, pero sin el cartel.
surv.onBreak = (k) => { if (k !== 'hacha') pop('Se rompió', 'big'); audio.grab('wood'); buzz([40, 30, 40]); actionSig = null; };
const weather = new Weather(params.get('clima'));
weather.onThunder = (far) => audio.thunder(far);
const fauna = createFauna(scene, audio);
const prey = createPrey(scene, Q.shadow > 0);
const game = {
  world, audio, Q, renderer, surv, weather, fauna,
  player: { pos: new THREE.Vector3(0, 0, 0), yaw: -2.2, pitch: 0 },
  stats: surv.stats,
  time: 6.7, dayN: 1, alive: 0,   // 6:40: el sol ya salió del todo
  lightOn: false, battery: 100, flicker: 0, brand: 0, diffName: 'normal', diff: DIFFS.normal,
  running: false, paused: false, sleeping: false, bodyOpen: false, busy: null,
  beat: false, best: 0,   // la marca (días) de esta dificultad, y si ya la pasaste en esta partida
  floraRoles: ROLE_OF,    // qué hace cada especie en este bosque (para pruebas)
  byWater: false,         // a pocos metros del agua: se revisa dos veces por segundo
  more: null,             // acciones que no entraron en pantalla y esperan detrás de "Más"
  storeRig: null,         // canasto abierto en la pestaña Mochila (null: la mochila de siempre)
};
// Parámetros de prueba para el cuerpo: valen en una partida nueva y también sobre una guardada.
function statParams() {
  for (const [q, k] of [['cordura', 'sanity'], ['prot', 'prot'], ['carb', 'carb'], ['grasa', 'fat']]) if (params.has(q)) game.stats[k] = +params.get(q);
  if (params.get('flora') === '2') for (let sp = 0; sp < 6; sp++) surv.known['p' + sp] = 2;   // las seis plantas ya sabidas
  if (params.has('mugre')) surv.dirt = +params.get('mugre');
}
statParams();
if (params.has('hora')) game.time = +params.get('hora');
if (params.has('palos')) { surv.inv.palo = +params.get('palos'); surv.inv.yesca = 3; surv.inv.hoja = 6; }
game.place = () => {
  const p = game.player.pos;
  if (GULLIES.some((gl) => lineDist(gl, p.x, p.z, 9))) return 'gully';
  if (waterDepth(p.x, p.z) > -1.2 || lineDist(STREAM, p.x, p.z, 12)) return 'water';
  return 'wood';
};
// Subtítulos: describen cada sonido y de dónde viene (opción del menú).
let lastCap = '', capT = 0;
function caption(text, pos) {
  if (!opts.caps || !game.running) return;
  let where = '';
  if (pos && pos.x !== undefined) {
    const dx = pos.x - player.pos.x, dz = pos.z - player.pos.z, f = -Math.sin(player.yaw) * dx - Math.cos(player.yaw) * dz, r = Math.cos(player.yaw) * dx - Math.sin(player.yaw) * dz;
    where = Math.abs(f) > Math.abs(r) ? (f > 0 ? ' — adelante' : ' — atrás') : (r > 0 ? ' — a la derecha' : ' — a la izquierda');
  }
  const line = '[' + text + where + ']';
  if (line === lastCap && tSec - capT < 2.5) return;
  lastCap = line; capT = tSec;
  const el = document.createElement('span'); el.textContent = line;
  $('caps').appendChild(el);
  while ($('caps').children.length > 2) $('caps').firstChild.remove();
  setTimeout(() => el.remove(), 3500);
}
for (const [fn, text] of Object.entries({ snap: 'una rama se quiebra', knock: 'golpes en madera', whisper: 'susurros', breath: 'alguien respira', echoSnap: 'eco de una rama', drip: 'gotas', creak: 'madera que cruje',
  frog: 'ranas', wings: 'aleteo', stepAt: 'pasos' })) {
  const orig = audio[fn].bind(audio);
  audio[fn] = (pos, ...rest) => { caption(text, pos); return orig(pos, ...rest); };
}
{
  const t0 = audio.thunder.bind(audio); audio.thunder = (far) => { caption(far > 0.6 ? 'trueno lejano' : 'trueno', null); return t0(far); };
  const s0 = audio.step.bind(audio); audio.step = (vol, pos, wet) => { if (pos) caption('pasos', pos); return s0(vol, pos, wet); };
}
const mind = game.mind = new Mind(game);
window.__game = game; game.hands = hands; game.pond = WORLD.pond; game.scene = scene; game.renderer = renderer; game.debugPrey = prey; game.do = (id) => doAction(id);
game.step = (n) => { for (let i = 0; i < n && game.running; i++) update(0.05); idleFrames = 0; };   // para pruebas

const { player, stats } = game;
const inv = surv.inv;
const fwd = new THREE.Vector3(), fwd3 = new THREE.Vector3(), tmpV = new THREE.Vector3();
let seenT = 0, saveT = 15, fellT = -9;
// Torcedura con probabilidad p. Dice si hubo una nueva, para que el mensaje la nombre solo entonces (con el tobillo ya torcido no se suma otra).
const twist = (p) => { if (Math.random() >= p) return false; const n = surv.wounds.length; surv.hurt('sprain', true); return surv.wounds.length > n; };
let stepDist = 0, bob = 0, target = null, tSec = 0, lastYaw = player.yaw, lastPitch = 0, pitchRate = 0, roll = 0;
let breathT = 2, waterT = 0, water = null, leechWarn = 0, biteWarn = -99;
let pickedAny = false, rainSeen = false;   // para las pistas: ya dejaste un lugar vacío; ya viste llover
const isNight = () => game.time >= 19 || game.time < 6;

// ---------- Entrada ----------
const keys = new Set();
const input = { x: 0, y: 0 };
let locked = false, everLocked = false, dragging = false;
const KEYMAP = { KeyU: 'smoke', KeyZ: 'ember', KeyY: 'signal', KeyP: 'pause', KeyC: 'watch', KeyI: 'book', KeyJ: 'diary', KeyM: 'map', KeyK: 'k', KeyX: 'brand', KeyN: 'notes', KeyE: 'use', KeyG: 'alt', KeyH: 'boil', KeyQ: 'fire', KeyT: 'shelter', KeyR: 'sleep', KeyF: 'light', KeyB: 'body', KeyV: 'sip', KeyL: 'canteen', KeyO: 'pour', Tab: 'more', Digit1: 'wash' };
const sheetEl = $('sheet');

addEventListener('keydown', (e) => {
  // Tab abre "Más" solo jugando: en pausa y en la libreta tiene que seguir moviendo el foco.
  if (e.code === 'Tab' && game.running && !game.paused && !game.panel) e.preventDefault();
  keys.add(e.code);
  if (!game.running || game.paused || e.repeat) return;
  // Con la hoja de "Más" abierta, el número de cada renglón lo elige (en la compu el mouse está tomado por la cámara).
  if (!sheetEl.hidden && e.code.length === 6 && e.code.startsWith('Digit')) { const row = sheetEl.children[+e.code[5] - 1]; if (row) { row.click(); return; } }
  if (KEYMAP[e.code]) doAction(KEYMAP[e.code]);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

function look(dx, dy, k) {
  k *= opts.sens;
  player.yaw -= dx * k;
  player.pitch = clamp(player.pitch - dy * k, -1.45, 1.45);
}
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === canvas;
  // Abrir y cerrar la libreta muy seguido cruza los pedidos de bloqueo del mouse: se resuelve acá para no quedar en pausa ni con la libreta trabada.
  if (locked && game.panel) { document.exitPointerLock(); return; }
  if (locked) { everLocked = true; setPaused(false); }
  else if (everLocked && game.running && !game.bodyOpen) { if (performance.now() - panelT < 700) lockPointer(); else setPaused(true); }
});
function lockPointer() {
  if (isTouch || !canvas.requestPointerLock) return;
  try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch { /* sin bloqueo: se mira arrastrando */ }
}

const touchEl = $('touch'), stickEl = $('stick');
let joyId = null, lookId = null, joy0 = null, lookLast = null;
touchEl.addEventListener('pointerdown', (e) => {
  // Con la hoja de "Más" abierta, un toque afuera solo la cierra: no mueve la palanca ni la cámara.
  if (!sheetEl.hidden) { hideSheet(); return; }
  if (e.pointerType === 'mouse') {
    if (!locked && game.running) { lockPointer(); dragging = true; }
    return;
  }
  touchEl.setPointerCapture(e.pointerId);
  if (e.clientX < innerWidth / 2 && joyId === null) {
    joyId = e.pointerId; joy0 = { x: e.clientX, y: e.clientY };
    stickEl.style.display = 'block'; stickEl.style.left = joy0.x + 'px'; stickEl.style.top = joy0.y + 'px';
    stickEl.firstChild.style.transform = '';
  } else if (lookId === null) { lookId = e.pointerId; lookLast = { x: e.clientX, y: e.clientY }; }
});
touchEl.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') {
    if (locked || dragging) look(e.movementX, e.movementY, 0.0022);
    return;
  }
  if (e.pointerId === joyId) {
    let dx = e.clientX - joy0.x, dy = e.clientY - joy0.y;
    const d = Math.hypot(dx, dy), max = 58;
    stickEl.classList.toggle('run', d >= max * 0.93);
    if (d > max) { dx *= max / d; dy *= max / d; }
    input.x = dx / max; input.y = dy / max;
    stickEl.firstChild.style.transform = `translate(${dx}px,${dy}px)`;
  } else if (e.pointerId === lookId) {
    look(e.clientX - lookLast.x, e.clientY - lookLast.y, 0.005);
    lookLast = { x: e.clientX, y: e.clientY };
  }
});
function pointerEnd(e) {
  if (e.pointerType === 'mouse') { dragging = false; return; }
  if (e.pointerId === joyId) { joyId = null; input.x = input.y = 0; stickEl.style.display = 'none'; }
  if (e.pointerId === lookId) lookId = null;
}
touchEl.addEventListener('pointerup', pointerEnd);
touchEl.addEventListener('pointercancel', pointerEnd);
document.addEventListener('mousemove', (e) => { if (locked) look(e.movementX, e.movementY, 0.0022); });
addEventListener('contextmenu', (e) => e.preventDefault());

// ---------- Acciones ----------
// Qué se puede asar, en orden de preferencia, y con qué mano se muestra.
const RAW = { carne: ['carne', 'meat'], pescado: ['pescado', 'fish'], huevo: ['huevos', 'egg'], raiz: ['raíces', 'root'], hongo: ['hongos', 'mushroom'] };
const rawFood = () => Object.keys(RAW).find((k) => inv[k] > 0) || null;
const inPond = () => Math.hypot(player.pos.x - WORLD.pond.x, player.pos.z - WORLD.pond.z) < WORLD.pond.r + 1;
// Secadero: cuántas piezas ya están secas, y qué tenés para colgar. Sin listas nuevas: se pregunta diez veces por segundo.
const rackReady = (r) => { let n = 0; for (const s of r.slots) if (s.p >= 1) n++; return n; };
const rackHang = () => (inv.carne > 0 ? 'carne' : inv.pescado > 0 ? 'pescado' : null);
const hasRash = () => { for (const w of surv.wounds) if (w.type === 'rash') return true; return false; };
const RACK_WET = 'La lluvia lo moja: lo que estaba a medio secar vuelve atrás. Con un refugio a pocos pasos no se moja.';
let wetToldT = -9;   // al colgar varias piezas seguidas bajo la lluvia se dice una sola vez
// Pasa a la mochila hasta `want` piezas de k, las que entren, en un solo "+n". Devuelve cuántas pasaron.
function pocket(k, want) {
  let n = 0;
  const w = ITEMS[k].w, free = surv.maxW() + 0.001 - surv.weight();
  while (n < want && w * (n + 1) <= free) n++;
  if (n < want) msg('No podés cargar más peso.');
  return n && surv.add(k, n) ? n : 0;
}
const USE_LABEL = {
  crate: 'Abrir el cajón', tower: 'Subir a la torre', truck: 'Revisar la camioneta', well: 'Sacar agua del aljibe', blind: 'Subir al puesto', graves: 'Mirar las cruces', radio: 'Revisar la caseta', last: 'Revisar el campamento', stone: 'Agarrar piedra', nut: 'Juntar nueces', root: 'Arrancar raíz', nest: 'Sacar los huevos',
  stick: 'Agarrar palo', bush: 'Comer bayas', mushroom: 'Juntar hongos', tinder: 'Juntar pasto seco (yesca)',
  leaf: 'Cortar hojas', reed: 'Cortar juncos', herb: 'Juntar hierba', can: 'Agarrar lata', pack: 'Revisar mochila', log: 'Juntar leña', water: 'Beber',
};
// Plantas: el botón dice lo que sabés de ella. Corto, porque en el celular es un botón redondo.
function useLabel(t) {
  if (t.type !== 'flora') return USE_LABEL[t.type];
  const sp = t.item.sp, k = surv.known['p' + sp], role = ROLE_OF[sp], name = SPECIES[sp].name;
  if (!k) return 'Probar (no la conocés)';
  if (k === 2 && role === 'veneno') return name + ': veneno';
  return `Juntar ${name.toLowerCase()} (${k === 2 ? ROLE_SHORT[role] : TASTE[role]})`;
}
function availableActions() {
  const a = [];
  if (game.busy) return a;
  if (target) {
    if (target.type === 'fire') {
      const f = target.fire;
      if (f.fuel <= 0) {
        a.push(['use', f.embers > 0 ? 'Avivar las brasas' : surv.can === 'brasas' ? 'Encender con las brasas' : inv.yesca > 0 ? 'Encender (1 yesca)' : 'Encender (falta yesca)', 'E']);
        if (f.coal > 0) a.push(['alt', 'Sacar carbón (' + f.coal + ')', 'G']);
      } else {
        if (inv.palo > 0) a.push(['use', 'Echar un palo', 'E']);
        if (inv.lena > 0) a.push(['alt', 'Echar leña', 'G']);
        if (surv.can === 'sucia') a.push(['boil', 'Hervir el agua', 'H']);
        const raw = rawFood();
        if (raw) a.push(['k', 'Asar ' + RAW[raw][0], 'K']);
        if (inv.antorcha > 0 && !game.brand) a.push(['brand', 'Encender antorcha', 'X']);
        if (inv.carne > 0 || inv.pescado > 0) a.push(['smoke', 'Ahumar ' + (inv.carne > 0 ? 'carne' : 'pescado'), 'U']);
        if (surv.can === 'vacia') a.push(['ember', 'Guardar brasas en la lata', 'Z']);
        if (inv.hoja >= 4 && !f.signal) a.push(['signal', 'Hacer humo de señal (4 hojas)', 'Y']);
      }
    } else if (target.type === 'rig') {
      const r = target.rig;
      if (r.type === 'snare') a.push(['use', r.n > 0 ? 'Sacar la presa' : 'Lazo vacío', 'E']);
      else if (r.type === 'trap') a.push(['use', r.n > 0 ? `Sacar pescado (${r.n})` : 'Trampa vacía', 'E']);
      else if (r.type === 'rack') {
        const ready = rackReady(r), hk = rackHang(), room = r.slots.length < 4;
        if (ready) a.push(['use', 'Sacar lo seco (' + ready + ')', 'E']);
        if (hk && room) a.push([ready ? 'alt' : 'use', 'Colgar ' + hk, ready ? 'G' : 'E']);
        if (!ready && !(hk && room)) a.push(['use', r.slots.length ? (r.wet ? 'Secadero: se está mojando' : 'Secadero: todavía le falta') : 'Secadero vacío', 'E']);
      } else if (r.type === 'cache') a.push(['use', 'Abrir el canasto', 'E']);
      else {
        a.push(['use', r.n > 0 ? `Beber del colector (${r.n})` : 'Colector vacío', 'E']);
        if (r.n > 0 && surv.can && surv.can !== 'limpia') a.push(['alt', 'Llenar la lata', 'G']);
      }
    } else {
      a.push(['use', useLabel(target), 'E']);
      if (target.type === 'water' && surv.can && surv.can !== 'limpia') a.push(['alt', 'Llenar la lata', 'G']);
      if (target.type === 'water' && surv.tools.lanza && inPond()) a.push(['k', 'Pescar', 'K']);
      if ((target.type === 'water' || target.type === 'well') && (surv.dirt > 40 || hasRash())) a.push(['wash', 'Lavarte', '1']);
    }
  }
  // De día solo te dormís cansado; sin fuego ni techo, solo si no das más.
  const lit = target && target.type === 'fire' && target.fire.fuel > 0;
  if (lit || world.sheltered(player.pos)) { if (isNight() || stats.energy < 60) a.push(['sleep', 'Dormir', 'R']); }
  else if (stats.energy < 30) a.push(['sleep', 'Dormir en el suelo', 'R']);
  if (surv.can === 'sucia' || surv.can === 'limpia') a.push(['sip', surv.can === 'limpia' ? 'Beber de la lata' : 'Beber de la lata (sin hervir)', 'V']);
  if (surv.canteen > 0) a.push(['canteen', `Beber de la cantimplora (${surv.canteen})`, 'L']);
  if (surv.tools.cantimplora && surv.can === 'limpia' && surv.canteen < 3) a.push(['pour', 'Pasar el agua a la cantimplora', 'O']);
  if (surv.tools.lanza && prey.near && prey.near.d < 6 && !(target && (target.type === 'fire' || target.type === 'water'))) a.push(['k', 'Lanzar la lanza', 'K']);
  if (game.brand > 0) a.push(['brand', 'Apagar antorcha', 'X']);
  return a;
}
// En el celular entran cuatro botones y en la compu seis. Si hay más acciones, las de menos peso esperan detrás de "Más".
const ACT_W = { use: 100, alt: 60, k: 55, boil: 50, sleep: 45, sip: 40, canteen: 40, wash: 35, smoke: 30, brand: 25, ember: 20, pour: 15, signal: 10 };
// Lo que urge sube: agua con sed, dormir de noche o agotado, asar con hambre. Nunca queda a la vista tomar sin hervir y escondido hervir.
function actWeight(id, boil) {
  const thirsty = stats.thirst < 50, dirty = surv.can === 'sucia' && boil;
  if (id === 'sip') return dirty ? 5 : ACT_W.sip + (thirsty && surv.can === 'limpia' ? 40 : 0);
  let w = ACT_W[id] || 0;
  if (thirsty && (id === 'canteen' || (id === 'boil' && dirty))) w += 40;
  if (id === 'sleep' && (isNight() || stats.energy < 35)) w += 50;
  if (id === 'k' && (stats.prot < 40 || stats.carb < 40 || stats.fat < 40)) w += 30;
  return w;
}
function hideSheet() { sheetEl.hidden = true; sheetEl.textContent = ''; }   // oculta, siempre vacía
let actionSig = '';
function renderActions() {
  const acts = availableActions(), max = isTouch ? 4 : 6;
  let more = null;
  if (acts.length > max) {
    const boil = acts.some((a) => a[0] === 'boil'), lead = acts[0][0] === 'use' ? acts.shift() : null;
    for (const a of acts) a[3] = actWeight(a[0], boil);
    acts.sort((a, b) => b[3] - a[3]);   // estable: a igual peso queda el orden de siempre
    if (lead) acts.unshift(lead);
    more = acts.splice(max - 1);
    acts.push(['more', 'Más (' + more.length + ')', 'Tab']);
  }
  // Lo escondido entra con su texto: "Encender antorcha" pasa a "Apagar antorcha" con el mismo id, y la hoja seguía ofreciendo lo viejo.
  const sig = acts.map((a) => a[0] + a[1]).join('|') + (more ? '+' + more.map((a) => a[0] + a[1]).join('|') : '');
  if (sig === actionSig) return;
  actionSig = sig; game.more = more; hideSheet();
  const box = $('actions');
  box.textContent = '';
  acts.forEach(([id, label, key], i) => {
    const b = document.createElement('button');
    b.className = i === 0 && id === 'use' ? 'act main' : 'act';
    b.style.setProperty('--i', i);
    const k = document.createElement('span'); k.className = 'k'; k.textContent = key;
    const l = document.createElement('span'); l.textContent = label;
    b.append(k, l);
    b.addEventListener('click', () => doAction(id));
    box.appendChild(b);
  });
}
for (const b of document.querySelectorAll('#quick button')) b.addEventListener('click', () => doAction(b.dataset.a));

// Acción que lleva tiempo: hay que quedarse quieto hasta que termine.
function startBusy(label, dur, done, holding = null) {
  game.busy = { label, t: 0, dur, done, x: player.pos.x, z: player.pos.z };
  hideSheet();
  hands.work(dur, holding);
  $('progress').hidden = false; $('progress').firstChild.textContent = label;
}
function stopBusy(finished) {
  const b = game.busy;
  game.busy = null; $('progress').hidden = true; actionSig = null;   // null y no '': si al terminar no queda ninguna acción, igual hay que borrar los botones viejos
  hands.stop();
  if (finished) b.done(); else { game.fishing = false; msg('Te moviste y lo dejaste a medias.'); }
  if (game.panel === 'pack') drawPack();   // las recetas que llevan tiempo vuelven a estar disponibles
}

function lightFire(f) {
  const own = f.embers > 0, ember = own || surv.can === 'brasas';   // con brasas (las del fogón o las de la lata) no hace falta yesca y no falla
  if (!ember && inv.yesca < 1) { msg('Necesitás yesca: pasto seco, del amarillento.'); return; }
  audio.strike();
  startBusy('Encendiendo…', ember ? 2 : 3.5, () => {
    if (ember) {
      if (f.embers > 0) { f.embers = 0; msg('Soplaste las brasas y prendió.'); }
      else if (surv.can === 'brasas') { surv.can = 'vacia'; surv.ember = 0; msg('Las brasas prendieron enseguida.'); }
      else { msg('Las brasas ya estaban frías.'); return; }
      f.fuel = 110; f.fake = false; audio.ignite(); flash('warm'); buzz([20, 40, 70]);
      return;
    }
    inv.yesca--;
    const exposed = weather.rain > 0.1 && !f.roofed;
    const chance = exposed ? 0.5 - weather.rain * 0.3 : 0.92;
    if (Math.random() < chance) { f.fuel = 110; f.fake = false; audio.ignite(); flash('warm'); buzz([20, 40, 70]); msg('Prendió. Echale palos o leña para que dure.'); if (!game.firstFire) { game.firstFire = true; diary('Prendí fuego. Con fuego la noche es otra cosa.'); } }
    else msg(exposed ? 'La lluvia mojó la yesca. No prendió.' : 'La yesca se consumió sin prender. Probá de nuevo.');
  });
}

function lowerWatch() { game.peekUntil = 0; document.body.classList.remove('peek'); hands.lower(); }

function doAction(id) {
  if (game.sleeping || !game.running) return;
  // "Más": abre o cierra la hoja con las acciones que no entraron. Los renglones no son .rec: eso es de la libreta.
  if (id === 'more') {
    if (!game.more || game.panel || game.busy || !sheetEl.hidden) { hideSheet(); return; }
    game.more.forEach(([mid, label], i) => {
      const b = document.createElement('button'); b.className = 'more-row';
      const t = document.createElement('b'); t.textContent = label;
      const n = document.createElement('i'); n.textContent = i + 1;
      b.append(t, n);
      b.addEventListener('click', () => { hideSheet(); doAction(mid); });
      sheetEl.appendChild(b);
    });
    sheetEl.hidden = false;
    return;
  }
  if (!sheetEl.hidden) hideSheet();   // cualquier otra acción (por tecla) la cierra
  if (id === 'pause') {
    if (game.panel) openPanel(null);
    if (locked && document.exitPointerLock) document.exitPointerLock();   // soltar el mouse para poder usar el menú
    return setPaused(true);
  }
  if (id === 'book') return game.panel ? openPanel(null) : openTab(lastTab);
  if (id === 'diary') return togglePanel('diary');
  if (id === 'watch') {
    // El reloj es un interruptor: un toque lo levanta, otro lo baja. Si no, baja solo a los 7 segundos.
    if (game.peekUntil) return lowerWatch();
    game.peekUntil = performance.now() + 7000;
    document.body.classList.add('peek'); hands.watch();
    needSig = nextNeed(); $('need').textContent = needSig;   // que el renglón no sea el consejo de la mirada anterior
    if (!game.hints.reloj2) { hintT = 0; hint('reloj2', 'El reloj muestra la hora y cómo estás. Tocalo otra vez para bajarlo; si no, baja solo.'); }
    return;
  }
  if (id === 'body') return togglePanel('body');
  if (id === 'notes') return togglePanel('notes');
  if (id === 'pack') return togglePanel('pack');
  if (id === 'map') return openPanel(game.panel === 'notes' && noteTab === 'mapa' ? null : 'notes', { tab: 'mapa' });
  if (id === 'light') {
    if (game.brand > 0) { msg('Tenés la antorcha en esa mano.'); return; }
    if (!game.lightOn && game.battery <= 0 && inv.pila < 1) { msg('La linterna no tiene pilas.'); return; }
    game.lightOn = !game.lightOn; audio.pickup(); return;
  }
  if (game.busy || game.bodyOpen) return;
  const ahead = (d) => ({ x: player.pos.x + fwd.x * d, z: player.pos.z + fwd.z * d });

  if (id === 'fire') {
    if (inv.palo < 3) { msg('Necesitás 3 palos para una fogata.'); return; }
    const p = ahead(2.2);
    if (waterDepth(p.x, p.z) > -0.15) { msg('Acá está demasiado mojado.'); return; }
    inv.palo -= 3; surv.soil(5);
    const f = world.buildFire(p.x, p.z);
    if (inv.yesca > 0 || surv.can === 'brasas') lightFire(f); else msg('Armaste la fogata. Para encenderla necesitás yesca (pasto seco) o brasas.');
    return;
  }
  if (id === 'shelter') {
    if (inv.palo < 6 || inv.hoja < 6) { msg('Para un refugio necesitás 6 palos y 6 hojas grandes.'); return; }
    const p = ahead(2.4);
    if (waterDepth(p.x, p.z) > -0.15) { msg('Acá está demasiado mojado.'); return; }
    startBusy('Armando el refugio…', 5, () => {
      inv.palo -= 6; inv.hoja -= 6;
      world.buildShelter(p.x, p.z, player.yaw); surv.soil(8);
      msg('Refugio listo. Ahí abajo no te mojás, y podés dormir.');
    });
    return;
  }
  if (id === 'sleep') {
    const fire = target && target.type === 'fire' && target.fire.fuel > 0 ? target.fire : null;
    if (fire || world.sheltered(player.pos)) {
      if (!isNight() && stats.energy >= 60) { msg('No tenés sueño. De día solo te dormís si estás cansado.'); return; }
      sleep(fire);
    // En el suelo lleva un momento y moverse lo corta: en el celular el botón queda bajo el pulgar y un toque de más costaría horas, fiebre y picaduras.
    } else if (stats.energy < 30) startBusy('Acomodándote en el suelo…', 2.5, () => sleep(null));
    else msg('Solo podés dormir junto a una fogata encendida o en un refugio. Si no das más, te podés tirar en el suelo.');
    return;
  }
  if (id === 'canteen') {
    if (surv.canteen < 1) return;
    surv.canteen--; surv.drink(40, true); audio.drink(); hands.drink(null);
    return;
  }
  if (id === 'pour') {
    if (!surv.tools.cantimplora || surv.can !== 'limpia' || surv.canteen >= 3) return;
    surv.can = 'vacia'; surv.canteen++; audio.drink(); pop('Cantimplora ' + surv.canteen + '/3');
    return;
  }
  if (id === 'sip') {
    if (surv.can !== 'sucia' && surv.can !== 'limpia') return;
    surv.drink(40, surv.can === 'limpia'); surv.can = 'vacia'; audio.drink(); hands.drink('can');
    return;
  }
  if (id === 'brand') {
    if (game.brand > 0) { game.brand = 0; msg('Apagaste la antorcha. Ya no sirve.'); return; }
    if (inv.antorcha < 1) { msg('No tenés antorchas. Se arman con un palo y yesca.'); return; }
    const lf = world.litFire(player.pos);
    if (!lf || lf.dist > 3.4) { msg('Necesitás una fogata encendida para prenderla.'); return; }
    inv.antorcha--; game.brand = 280; game.lightOn = false; audio.strike();
    return;
  }
  if (id === 'k') {
    if (target && target.type === 'fire' && target.fire.fuel > 0) {
      const raw = rawFood();
      if (!raw) return;
      startBusy('Asando…', 6, () => {
        if (inv[raw] < 1) return;
        inv[raw]--; inv[raw + 'C']++; surv.soil(3);
        msg('Listo: ' + RAW[raw][0] + ' al fuego.');
      }, RAW[raw][1]);
    } else if (surv.tools.lanza && prey.near && prey.near.d < 6 && !(target && target.type === 'water')) {
      game.fishing = true; hands.thrust(); setTimeout(() => { game.fishing = false; }, 520);
      const got = prey.hunt(surv.spearTip ? 0.1 : 0); surv.useTool('lanza');
      if (got) { world.stock.game = Math.max(0, world.stock.game - 1); surv.soil(10); kick(0.03); buzz([15, 30, 45]); if (surv.add('carne')) { gotMeat(); msg(got === 'rabbit' ? 'Le diste al conejo.' : 'Le diste a la perdiz.'); setTimeout(() => hands.take('meat'), 560); } }
      else msg('Erraste. Salió disparado.');
    } else if (target && target.type === 'water' && surv.tools.lanza && inPond()) {
      game.fishing = true;
      startBusy('Pescando…', 6, () => {
        const tip = surv.spearTip; surv.useTool('lanza');   // el intento gasta la lanza, salga o no
        hands.thrust(); setTimeout(() => { game.fishing = false; }, 420);
        surv.wet = Math.max(surv.wet, 0.5);
        // La laguna tiene pocos peces y se reponen despacio: con dos o menos cuesta más, y sin ninguno no hay qué ensartar.
        if (world.stock.pond < 1) { msg('No se ve ni una sombra en el agua. Hay que dejarla descansar.'); return; }
        const good = (game.time > 5 && game.time < 8.5) || (game.time > 17 && game.time < 20.5);   // pican más al amanecer y al atardecer
        if (Math.random() < ((good ? 0.7 : 0.42) + (tip ? 0.08 : 0)) * (world.stock.pond <= 2 ? 0.6 : 1)) { kick(0.03); buzz([15, 30, 45]); if (surv.add('pescado')) { world.stock.pond--; surv.soil(6); hands.take('fish'); msg('Ensartaste uno.'); } }
        else msg('Se te escapó.');
      });
    }
    return;
  }
  if (!target) return;
  const it = target.item;

  if (id === 'wash') {
    if (target.type !== 'water' && target.type !== 'well') return;
    startBusy('Lavándote…', 3, () => { surv.dirt = 0; surv.wet = Math.max(surv.wet, 0.2); for (const w of surv.wounds) if (w.type === 'rash') w.t += 80; audio.drink(); pop('Limpio'); });
    return;
  }
  if (target.type === 'rig') {
    const r = target.rig;
    if (r.type === 'rack') {
      const ready = rackReady(r), hk = rackHang(), room = r.slots.length < 4;
      // Si algo se pudrió, se dice la primera vez que volvés a tocar el secadero, hagas lo que hagas: que no desaparezca en silencio.
      const rot = id === 'use' && r.rotted;
      if (rot) { msg('Lo que quedó colgado sin secarse se pudrió.'); r.rotted = false; }
      if (id === 'use' && ready) {
        // Lo seco pasa a la mochila; lo que no entra queda colgado (seco no se pudre).
        let n = pocket('seco', ready);
        if (n) { for (let i = r.slots.length - 1; i >= 0 && n > 0; i--) if (r.slots[i].p >= 1) { r.slots.splice(i, 1); n--; } world.syncRack(r); hands.take('meat'); }
      } else if (hk && room && id === (ready ? 'alt' : 'use')) { inv[hk]--; r.slots.push({ k: hk, p: 0, a: 0 }); world.syncRack(r); hands.give(hk === 'carne' ? 'meat' : 'fish'); audio.pickup(); if (r.wet && tSec - wetToldT > 6) { wetToldT = tSec; msg(RACK_WET); } }
      else if (id === 'use' && !rot) msg(!r.slots.length ? 'Colgá carne o pescado crudos para secarlos.' : r.wet ? RACK_WET : 'Todavía le falta. Con sol o con un fuego cerca se seca antes.');
      return;
    }
    if (r.type === 'cache') { if (id === 'use') openPanel('pack', { store: r }); return; }
    if (r.n < 1) { if (id === 'use') msg(r.type === 'collector' ? 'Está seco. Se llena cuando llueve.' : r.type === 'snare' ? (world.stock.game < 1 ? 'Nada. Por acá ya no queda qué cazar: dejá descansar la zona.' : 'Nada todavía. Los animales no se acercan si estás cerca.') : 'Todavía no cayó nada. Volvé más tarde.'); return; }
    if (r.type === 'snare' && id === 'use') { if (surv.add('carne')) { r.n = 0; hands.take('meat'); gotMeat(); surv.soil(8); } return; }
    if (r.type === 'trap' && id === 'use') { if (surv.add('pescado')) { r.n--; hands.take('fish'); surv.soil(8); } }
    else if (r.type === 'collector' && id === 'use') { r.n--; if (surv.tools.cantimplora && surv.canteen < 3) { surv.canteen++; pop('Cantimplora ' + surv.canteen + '/3'); } surv.drink(35, true); audio.drink(); hands.drink(null, tmpV.set(r.x, heightAt(r.x, r.z) + 0.6, r.z)); }
    else if (r.type === 'collector' && id === 'alt' && surv.can && surv.can !== 'limpia') { r.n--; surv.can = 'limpia'; audio.drink(); hands.take('can'); }
    return;
  }
  if (target.type === 'fire') {
    const f = target.fire;
    if (id === 'alt' && f.fuel <= 0) {
      if (f.coal > 0 && surv.add('carbon', f.coal)) { f.coal = 0; surv.soil(4); hands.take('stone'); hint('carbon', 'Carbón de la fogata. En la mochila vas a ver para qué sirve.', true); }
      return;
    }
    if (id === 'use' && f.fuel <= 0) return lightFire(f);
    if (id === 'use' && inv.palo > 0) { inv.palo--; f.fuel = Math.min(f.stone ? 800 : 600, f.fuel + 36); f.fake = false; audio.pickup(); hands.give('stick'); }
    if (id === 'alt' && inv.lena > 0 && f.fuel > 0) { inv.lena--; f.fuel = Math.min(f.stone ? 800 : 600, f.fuel + 125); f.fake = false; audio.pickup(); hands.give('log'); }
    if (id === 'smoke' && f.fuel > 0 && (inv.carne > 0 || inv.pescado > 0)) {
      // Ahumar gasta fuego: media leña por pieza. Para salvar una pieza apurado; para varias, el secadero no gasta nada.
      if (f.fuel < 60) { msg('El fuego está muy bajo para ahumar. Echale leña.'); return; }
      const k = inv.carne > 0 ? 'carne' : 'pescado';
      startBusy('Ahumando…', 9, () => { if (inv[k] < 1) return; inv[k]--; inv.ahumado++; world.burnFire(f, 60); surv.soil(3); msg('Ahumado. Así no se echa a perder.' + (f.fuel <= 0 ? ' El fuego se consumió.' : '')); hint('ahumar', 'Ahumar gasta fuego: más o menos media leña por pieza. Para varias piezas rinde más el secadero.'); }, RAW[k][1]);
    }
    if (id === 'ember' && f.fuel > 0 && surv.can === 'vacia') { surv.can = 'brasas'; surv.ember = 620; audio.pickup(); hands.take('can'); msg('Llevás brasas en la lata. Duran unos diez minutos.'); }
    if (id === 'signal' && f.fuel > 0 && inv.hoja >= 4 && !f.signal) { inv.hoja -= 4; f.signal = 80; audio.pickup(); msg('Las hojas verdes hacen un humo espeso que sube derecho.'); }
    if (id === 'boil' && surv.can === 'sucia' && f.fuel > 0) startBusy('Hirviendo el agua…', 8, () => { surv.can = 'limpia'; msg('El agua hirvió. Ya se puede tomar.'); }, 'can');
    return;
  }
  if (target.type === 'water') {
    if (id === 'use') { surv.drink(35, false); audio.drink(); hands.drink(null, tmpV.set(player.pos.x + fwd.x * 0.9, heightAt(player.pos.x, player.pos.z) + 0.1, player.pos.z + fwd.z * 0.9)); }
    if (id === 'alt' && surv.can && surv.can !== 'limpia') { surv.can = 'sucia'; audio.drink(); hands.take('can'); msg('Llenaste la lata. Hervila antes de tomar.'); }
    return;
  }
  if (id !== 'use') return;
  // Dónde está lo que vas a agarrar (para estirar la mano hacia ahí). Desaparece del suelo cuando la mano lo cierra.
  const at = it ? tmpV.set(target.px ?? it.x, heightAt(it.x, it.z) + (it.type === 'bush' ? 0.7 : 0.12), target.pz ?? it.z) : null;
  const grab = () => { it.mesh.visible = false; audio.pickup(); };
  const take = (k, held, n = 1) => { if (!surv.add(k, n)) return false; world.pick(it); pickedAny = true; hands.take(held, at, grab); return true; };
  switch (target.type) {
    case 'stick': take('palo', 'stick'); break;
    case 'tinder': take('yesca', 'tinder'); break;
    case 'herb': take('hierba', 'herb'); break;
    case 'stone': take('piedra', 'stone'); break;
    case 'crate':
      startBusy('Abriendo el cajón…', 2.5, () => {
        it.alive = false; it.mesh.visible = false;
        surv.tools.manta = true; surv.add('pila', 2); surv.tools.brujula = true;
        reward('Brújula', 'Una manta apolillada, dos pilas y una brújula que todavía marca el norte.'); findDoc('cabin'); diary('Encontré una cabaña caída. Adentro, una manta. Alguien vivió acá.');
      });
      break;
    case 'truck':
      if (game.docs.includes('truck')) { msg('Ya la revisaste. No queda nada.'); break; }
      startBusy('Revisando la camioneta…', 3, () => { surv.tools.bolsa = true; reward('Mochila grande', 'En la caja hay una mochila de lona, grande. Ahora cargás la mitad más.'); surv.add('pila'); if (!surv.can) surv.can = 'vacia'; else surv.add('yesca', 2); diary('Encontré una camioneta abandonada. Sin nafta. Se fue caminando.'); findDoc('truck'); });
      break;
    case 'well':
      surv.drink(40, true); audio.drink(); hands.drink(null, at);
      if (!surv.tools.cantimplora) { surv.tools.cantimplora = true; reward('Cantimplora', 'Colgada del brocal hay una cantimplora. Lleva tres tragos de agua buena.'); }
      if (surv.tools.cantimplora && surv.canteen < 3) { surv.canteen = 3; pop('Cantimplora 3/3'); }
      if (surv.can && surv.can !== 'limpia' && surv.can !== 'brasas') { surv.can = 'limpia'; msg('Llenaste la lata. Esta agua no hace falta hervirla.'); }
      if (findDoc('well')) diary('Hay un aljibe con agua buena. Lo marco en el mapa.');
      break;
    case 'blind':
      if (game.docs.includes('blind')) { msg('Desde acá arriba no se ve a nadie.'); break; }
      startBusy('Subiendo al puesto…', 3, () => { surv.tools.hacha = true; surv.wear.hacha = WEAR.hacha; if (!surv.tools.filo) { surv.tools.filo = true; surv.wear.filo = WEAR.filo; } else surv.add('hierba', 2); reward('Hacha', 'Clavada en un poste hay un hacha de mano. Con ella cada tronco rinde el doble de leña.'); stats.sanity = clamp(stats.sanity - 5); diary('Un puesto de caza. Quien lo usó dejó un hacha y una libreta que prefiero no releer.'); findDoc('blind'); });
      break;
    case 'graves':
      if (game.docs.includes('graves')) { msg('No hay nada más que mirar. Mejor irse.'); break; }
      startBusy('Leyendo la tabla…', 2.5, () => { stats.sanity = clamp(stats.sanity - 9); diary('Cuatro cruces. Una tumba abierta y vacía.'); findDoc('graves'); });
      break;
    case 'radio':
      if (!game.docs.includes('radio')) { startBusy('Revisando la caseta…', 2.5, () => { diary('Hay una radio que anda. Le faltan pilas.'); findDoc('radio'); }); break; }
      if (game.radio) { msg('Ya llamaste. Ahora hay que hacerse ver: humo, de día, en un claro.'); break; }
      if (inv.pila < 1) { msg('La radio no enciende. Le faltan pilas.'); break; }
      startBusy('Llamando por radio…', 5, () => { inv.pila--; game.radio = true; msg('Entre la estática, una voz. Dicen que van a mirar la zona. Que hagas humo.'); diary('Alguien contestó por la radio. Van a buscar. Tengo que hacer humo de día.'); });
      break;
    case 'last':
      if (game.docs.includes('last')) { msg('Las botas siguen ahí, una al lado de la otra.'); break; }
      if (!allPapers()) { msg('Un campamento viejo: un reparo, una mochila vacía, un par de botas. Bajo una piedra hay una hoja que habla de cosas que todavía no leíste. Te faltan papeles para entenderla.'); break; }
      startBusy('Leyendo la última hoja…', 3.5, () => {
        stats.sanity = clamp(stats.sanity + 30); game.calm = true;
        diary('Encontré dónde paró. No está. Dejó las botas y siguió descalzo, o no siguió. Yo sí voy a seguir.');
        findDoc('last');
      });
      break;
    case 'tower':
      startBusy('Subiendo a la torre…', 4, () => {
        seen.fill(1);
        msg(`Desde arriba se ve todo el bosque. La ruta queda hacia el ${ROAD_DIR}. Lo anotás en el mapa.`); diary('Subí a una torre de vigilancia. Dibujé el mapa entero.');
      });
      break;
    case 'nut': take('nuez', 'nut', 2); break;
    case 'root': if (take('raiz', 'root')) surv.soil(8); break;
    case 'nest': take('huevo', 'egg', 2); break;
    case 'leaf':
      if (!surv.add('hoja', 3)) break;
      it.full = false; it.regrow = 750; it.mesh.scale.multiplyScalar(0.5); it.mesh.updateMatrix(); audio.pickup(); hands.take('leaf', at);
      break;
    case 'reed':   // con algo que corte sale una fibra más
      if (!surv.add('fibra', surv.tools.filo || surv.tools.hacha ? 3 : 2)) break;
      it.full = false; it.regrow = 600; it.mesh.scale.multiplyScalar(0.5); it.mesh.updateMatrix(); audio.pickup(); hands.take('tinder', at);
      break;
    case 'log': {
      if (it.left <= 0) { msg('A este tronco no le queda leña suelta.'); break; }
      if (!surv.add('lena')) break;
      // Con el hacha afilada, dos leños por golpe. Sin filo en el hacha corta el filo de piedra, y sin ninguno de los dos te podés astillar.
      const sharp = surv.tools.hacha && surv.wear.hacha > 0, edge = sharp || surv.tools.filo;
      if (sharp) { surv.add('lena'); kick(0.02); surv.useTool('hacha'); } else if (surv.tools.filo) surv.useTool('filo');
      it.left--; audio.pickup(); hands.take('log', at);
      if (!edge && Math.random() < 0.12) { surv.hurt('cut', false); msg('Te clavaste una astilla en el brazo.'); }
      break;
    }
    case 'can':
      if (surv.can) { msg('Ya tenés una lata.'); break; }
      surv.can = 'vacia'; it.alive = false; hands.take('can', at, grab);
      msg('Una lata vieja. Sirve para juntar agua y hervirla.');
      break;
    case 'pack':
      startBusy('Revisando la mochila…', 2, () => {
        it.alive = false; it.mesh.visible = false;
        surv.add('pila'); surv.add('hoja', 2);
        stats.sanity = clamp(stats.sanity - 4);
        hands.take('battery');
        findNote();
      });
      break;
    case 'bush':
      it.full = false; it.regrow = 3750;   // unos tres días; cerca de donde andás, el doble
      surv.eat('baya', it.toxic); surv.dirtyMeal(); hands.eat('berry', at, () => { it.part.visible = false; audio.eat(); });
      if (surv.learn('baya')) pop('Anotado: ' + macroWords('baya'));
      if (it.toxic) msg('Estas bayas eran más oscuras. Tienen un gusto amargo.');
      break;
    case 'mushroom':
      if (take('hongo', 'mushroom') && it.toxic) surv.toxicMush++;
      break;
    case 'flora': {
      // Primero se prueba una punta (el gusto da una pista y la planta queda); después se junta. Qué hace se sabe al comerla entera.
      const sp = it.sp, role = ROLE_OF[sp], k = surv.known['p' + sp];
      if (!k) { surv.known['p' + sp] = 1; hands.eat('herb', at); audio.eat(); msg('Mordés una punta: ' + TASTE[role] + '. Lo anotás.'); $('tab-know').classList.add('alert'); break; }
      if (k === 2 && role === 'veneno') { msg('Ya sabés lo que hace. Mejor dejarla.'); break; }
      if (!surv.add(SPECIES[sp].id)) break;
      it.full = false; it.regrow = 3000;
      hands.take(sp === 1 ? 'nut' : sp === 3 ? 'mushroom' : 'herb', at, () => { it.part.visible = false; audio.pickup(); });
      break;
    }
  }
}

// ---------- Notas: lo que dejó escrito quien estuvo antes ----------
const NOTES = [
  'Día 2. Perdí el sendero ayer a la tarde. Armé un fuego con pasto seco y me quedé al lado. De noche escuché pasos que frenaban cuando yo frenaba. Era el eco. Tiene que ser el eco.',
  'Día 5. El agua me cayó mal hasta que empecé a hervirla en la lata. Las bayas oscuras, no. Los hongos con pintas, no. Anoche alguien apiló piedras junto al fuego. No hay nadie más acá. Las apilé yo y no me acuerdo.',
  'Día 9. Ya no duermo sin fuego. Con el fuego prendido el bosque se calla. Encontré marcas mías en árboles que no conozco. Dejo la mochila: pesa demasiado. Voy a volver por ella.',
  'Último. Desde la loma vi la ruta. Está al final del sendero largo, el que se aleja de la laguna hacia el ' + ROAD_DIR + '. Nunca hubo nadie siguiéndome. Era yo, sin dormir y sin comer. Si leés esto: comé, dormí, y caminá de día.',
];
game.notes = []; game.notesOpen = false; game.panel = null; game.ghostMarks = []; game.hints = {};
// Con la cabeza mal, lo que leés no siempre es lo que estaba escrito.
const ALT = [
  ['Era el eco. Tiene que ser el eco.', 'No era el eco.'],
  ['No hay nadie más acá. Las apilé yo y no me acuerdo.', 'Hay alguien más acá. Yo no las apilé.'],
  ['Voy a volver por ella.', 'No voy a volver.'],
  ['Nunca hubo nadie siguiéndome.', 'Siempre hubo alguien siguiéndome.'],
];
let noteGlitch = false;
let notePage = 0, noteTab = 'notas';

// Paneles (cuerpo, libreta, mochila): uno abierto a la vez.
// La libreta tiene seis pestañas: cuerpo, mochila, saber, mapa, papeles y diario. `name` es la sección abierta.
const SECTIONS = ['body', 'pack', 'know', 'notes', 'diary'];
let lastTab = 'pack';
let panelT = 0;
function openPanel(name, arg) {
  panelT = performance.now(); hideSheet();
  for (const id of SECTIONS) $(id).hidden = id !== name;
  $('book').hidden = !name; document.body.classList.toggle('reading', !!name);   // con la libreta abierta los avisos van encima de la hoja
  game.panel = name; game.bodyOpen = !!name; game.notesOpen = name === 'notes';
  // Abrir un canasto usa la hoja de la Mochila: mientras tanto no hay recetas ni comida, solo pasar cosas de un lado al otro.
  game.storeRig = name === 'pack' && arg && arg.store ? arg.store : null; $('pack-macros').hidden = $('inv').hidden = !!game.storeRig;   // tampoco las etiquetas de lo que llevás: la lista de abajo dice lo mismo y en el celular ocupaban media hoja
  if (name === 'body') drawBody();
  if (name === 'notes') {
    noteTab = (arg && arg.tab) || 'notas';
    reading = arg && arg.page !== undefined ? arg.page : null;   // sin página pedida se abre la lista
    noteGlitch = stats.sanity < 35 && !(arg && arg.page !== undefined) && Math.random() < 0.6;
    drawNotes();
  }
  if (name === 'pack') { drawPack(); if (game.storeRig) $('pack').scrollTop = 0; else $('q-book').classList.remove('new'); }   // el canasto se abre desde arriba, no donde quedó la lista de recetas; y no apaga el aro de receta nueva, que ahí no se ven
  if (name === 'know') { drawKnow(); $('tab-know').classList.remove('alert'); }
  if (name === 'diary') drawDiary();
  if (name) lastTab = name === 'notes' && noteTab === 'mapa' ? 'map' : name;
  markTabs();
  if (name) { if (document.exitPointerLock && locked) document.exitPointerLock(); } else lockPointer();
}
function markTabs() {
  const on = game.panel === 'notes' ? (noteTab === 'mapa' ? 'map' : 'notes') : game.panel;
  for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('on', b.dataset.t === on);
  $('tab-body').classList.toggle('alert', surv.wounds.some((w) => !w.bandaged && w.type !== 'rash'));   // las picaduras no apuran
}
const openTab = (t) => (t === 'map' ? openPanel('notes', { tab: 'mapa' }) : openPanel(t));
const togglePanel = (name) => openPanel(game.panel === name ? null : name);
for (const b of document.querySelectorAll('#tabs button')) b.onclick = () => openTab(b.dataset.t);

// Papeles encontrados en los lugares del mapa.
const DOCS = {
  cabin: ['Carta sin terminar', '"Si no vuelvo antes de la primera helada, no me busquen por el arroyo. Fui hacia la ruta. Dejo la manta para quien la necesite." No está firmada.'],
  truck: ['Permiso en la guantera', 'Permiso de acampe, parcela 14. Titular: ilegible. Ingreso: hace tres semanas. Egreso: en blanco. Al dorso, a lápiz: "Nafta para volver no hay. Sigo a pie."'],
  well: ['Cartel del aljibe', 'AGUA BUENA. NO TIRAR NADA. Más abajo, con otra letra y más reciente: "Es la única que no me enfermó."'],
  blind: ['Libreta del puesto', '"Día 1: dos ciervos al amanecer. Día 2: nada. Día 3: alguien camina de noche alrededor del puesto. No contesta. Día 4: eran mis propias huellas. Bajé y las medí."'],
  graves: ['Tabla junto a las cruces', 'Tres nombres borrados por la lluvia y una fecha de hace cuarenta años. La cuarta cruz no tiene nombre y la tierra está removida hace poco. Adentro no hay nada: alguien la cavó y no la usó.'],
  radio: ['Planilla de la caseta', 'Frecuencias, horarios, y una última línea: "Si alguien lee esto: el equipo anda, le faltan pilas. Llamen. Yo no pude esperar."'],
};
DOCS.last = ['La última hoja', '"Llegué a ver la ruta. Está ahí, a cien pasos, y no puedo pararme. Ya entendí todo: los pasos eran míos, las piedras las apilé yo, la voz que me llamaba era la mía. Nadie me siguió nunca. Me saqué las botas porque ya no las voy a usar. Si leés esto es porque juntaste lo que fui dejando. Vos todavía podés pararte. Hacelo."'];
game.docs = []; game.hintLog = [];
// El misterio: cuando juntás todo lo que dejó escrito, las hojas en orden dicen dónde paró por última vez.
const PAPER_IDS = () => Object.keys(DOCS).filter((k) => k !== 'last' && world.places[k]);
const paperCount = () => game.notes.length + game.docs.filter((k) => k !== 'last').length;
const paperTotal = () => NOTES.length + PAPER_IDS().length;
const allPapers = () => game.notes.length >= NOTES.length && PAPER_IDS().every((k) => game.docs.includes(k));
const dirTo = (pl) => ['norte', 'noreste', 'este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste'][Math.round(((Math.atan2(pl.x - player.pos.x, -(pl.z - player.pos.z)) * 180 / Math.PI + 360) % 360) / 45) % 8];
function solve() {
  if (game.lastKnown || !world.places.last || !allPapers()) return;
  game.lastKnown = true;
  diary('Puse en orden todo lo que dejó escrito. Sé dónde paró por última vez. Lo marqué en el mapa.');
}
let reading = null;   // índice del papel abierto, o null para ver la lista
// Todo lo escrito que encontraste, en un solo lugar: sus notas, los papeles de cada lugar y las pistas que ya viste.
function papers() {
  const list = game.notes.map((t, i) => ({ kind: 'Nota', title: `Nota ${i + 1} de la mochila`, text: t, note: i }));
  for (const id of game.docs) list.push({ kind: 'Papel', title: DOCS[id][0], text: DOCS[id][1] });
  for (const h of game.hintLog) list.push({ kind: 'Pista', title: h.length > 46 ? h.slice(0, 44) + '…' : h, text: h });
  return list;
}
function drawNotes() {
  const map = noteTab === 'mapa', list = papers(), open = !map && reading !== null && list[reading];
  $('map').hidden = !map; $('paper-list').hidden = map || !!open; $('note-text').hidden = !open; $('note-nav').hidden = !open;
  if (map) return drawMap();
  if (!open) {
    const box = $('paper-list');
    box.textContent = '';
    if (!list.length) { box.textContent = 'Todavía no encontraste nada escrito.'; return; }
    let last = '';
    list.forEach((pp, i) => {
      if (pp.kind !== last) { last = pp.kind; const h = document.createElement('h3'); h.textContent = pp.kind === 'Nota' ? 'Notas de quien estuvo antes' : pp.kind === 'Papel' ? 'Papeles encontrados' : 'Pistas'; box.appendChild(h); }
      const b = document.createElement('button'); b.className = 'paper'; b.textContent = pp.title;
      b.onclick = () => { reading = i; drawNotes(); };
      box.appendChild(b);
    });
    return;
  }
  let text = open.text;
  if (open.note !== undefined && noteGlitch) text = text.replace(ALT[open.note][0], ALT[open.note][1]);
  $('note-text').textContent = text;
  $('note-count').textContent = `${reading + 1} / ${list.length}`;
}
// Encontrar un papel lo abre en la libreta para leerlo; después queda guardado.
function findDoc(id) {
  if (game.docs.includes(id)) return false;
  game.docs.push(id);
  audio.sting(); buzz([30, 60, 30]);
  openPanel('notes', { page: game.notes.length + game.docs.length - 1 });
  solve();
  return true;
}
function findNote() {
  const text = NOTES[game.notes.length];
  if (!text) { msg('La mochila está vacía.'); return; }
  game.notes.push(text);
  diary('Encontré una mochila con una nota. No soy el primero que se pierde acá.');
  audio.sting(); buzz([30, 60, 30]);
  openPanel('notes', { page: game.notes.length - 1 });
  solve();
}
$('book-close').onclick = () => openPanel(null);
$('note-prev').onclick = () => { reading = Math.max(0, reading - 1); drawNotes(); };
$('note-next').onclick = () => { reading = Math.min(papers().length - 1, reading + 1); drawNotes(); };
$('note-back').onclick = () => { reading = null; drawNotes(); };
// Tocar fuera de la hoja cierra la libreta.
$('book').addEventListener('click', (e) => { if (e.target === $('book')) openPanel(null); });
// ---------- Diario: lo va escribiendo el personaje ----------
game.diary = [];
function diary(text) {
  const h = Math.floor(game.time);
  game.diary.push(`Día ${game.dayN}, ${String(h).padStart(2, '0')} h. ${text}`);
  if (game.diary.length > 40) game.diary.shift();
}
function drawDiary() {
  const el = $('diary-text');
  el.textContent = '';
  if (!game.diary.length) { el.textContent = 'Todavía no escribiste nada.'; return; }
  // Con la cabeza mal, entre tus líneas aparecen otras que no recordás haber escrito.
  const odd = ['No estoy solo.', 'Las piedras no las puse yo.', 'Anoche alguien avivó el fuego.', 'Hoy me llamaron por mi nombre.'];
  game.diary.slice(-14).forEach((line, i) => {
    const p = document.createElement('p'); p.textContent = line; el.appendChild(p);
    if (stats.sanity < 35 && i % 4 === 2) { const q = document.createElement('p'); q.className = 'odd'; q.textContent = odd[(i + game.dayN) % odd.length]; el.appendChild(q); }
  });
}
function drawBody() {
  renderBody(surv, $('limbs'), (i) => { const r = surv.treat(i); if (r) msg(r); audio.pickup(); });
  // Debajo de los miembros, lo que anda mal: qué te hace y cómo se trata. Lo que te saca salud va primero.
  const box = $('conds');
  box.textContent = '';
  for (const c of surv.conditions()) {
    const d = document.createElement('div'); d.className = 'cond';
    d.innerHTML = `<b>${c.name}</b><span>${c.effect}</span><i>${c.cure}</i>`;
    box.appendChild(d);
  }
  $('body-info').textContent = bodySummary(surv);
}
// Saber: lo que fuiste aprendiendo con el cuerpo. Qué da cada comida que probaste y los males que ya tuviste.
function drawKnow() {
  const box = $('know-list'), foods = Object.keys(NUTRI).filter((k) => surv.known[k]), ails = Object.keys(AILMENTS).filter((k) => surv.known['a:' + k]);
  const plants = [0, 1, 2, 3, 4, 5].filter((sp) => surv.known['p' + sp]);
  box.textContent = '';
  if (!foods.length && !ails.length && !plants.length && !surv.known['c:carbon']) { box.textContent = 'Todavía no anotaste nada. Lo que pruebes y lo que te pase queda acá.'; return; }
  const add = (tag, html) => { const el = document.createElement(tag); if (tag === 'p') el.className = 'know'; el.innerHTML = html; box.appendChild(el); };
  const nf = Object.keys(NUTRI).length;
  add('h3', `Comida (${foods.length} de ${nf})`);
  for (const k of foods) { const t = macroText(k); add('p', `${FOOD_NAME[k]}. ${t[0].toUpperCase() + t.slice(1)}.`); }
  if (foods.length < nf) add('p', `Te falta probar ${nf - foods.length}.`);
  add('h3', `Males (${ails.length} de ${Object.keys(AILMENTS).length})`);
  for (const k of ails) add('p', `<b>${AILMENTS[k][0]}.</b> ${AILMENTS[k][1]} <i>${surv.cureOf(k)}</i>`);
  // Plantas: las que al menos probaste. Dónde crece, el gusto y, si ya la comiste, lo que hace.
  if (plants.length) add('h3', `Plantas del bosque (${plants.filter((sp) => surv.known['p' + sp] === 2).length} de 6)`);
  for (const sp of plants) {
    const role = ROLE_OF[sp], t = ROLE_TEXT[role];
    add('p', `${SPECIES[sp].name}. Crece ${SPECIES[sp].place}. Gusto ${TASTE[role]}. ${surv.known['p' + sp] === 2 ? t[0].toUpperCase() + t.slice(1) + '.' : surv.known['e' + sp] ? 'La comiste y no te hizo mal; todavía no sabés para qué sirve.' : 'Todavía no sabés qué hace.'}`);
  }
  if (surv.known['c:carbon']) { add('h3', 'Remedios'); add('p', 'Carbón molido. Corta la intoxicación.'); }
}

// ---------- Mapa: se va dibujando con lo que recorriste ----------
const seen = new Uint8Array(400);   // grilla de 20 x 20 celdas de 20 m
const cellOf = (x, z) => Math.min(19, Math.max(0, Math.floor((x + 200) / 20))) + 20 * Math.min(19, Math.max(0, Math.floor((z + 200) / 20)));
function reveal() {
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) seen[cellOf(player.pos.x + i * 20, player.pos.z + j * 20)] = 1;
}
function drawMap() {
  const cv = $('map'), g = cv.getContext('2d'), S = cv.width / 400, m = (v) => (v + 200) * S;
  g.fillStyle = '#cdbf9c'; g.fillRect(0, 0, cv.width, cv.height);
  g.fillStyle = '#e4d9bb';
  for (let i = 0; i < 400; i++) if (seen[i]) g.fillRect((i % 20) * 20 * S - 1, Math.floor(i / 20) * 20 * S - 1, 20 * S + 2, 20 * S + 2);
  const known = (x, z) => seen[cellOf(x, z)];
  const trace = (line, color, width, dash) => {
    g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash || []); g.lineCap = 'round';
    for (let i = 1; i < line.pts.length; i++) {
      const a = line.pts[i - 1], b = line.pts[i], n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 4);
      for (let k = 0; k < n; k++) {
        const x0 = a.x + ((b.x - a.x) * k) / n, z0 = a.z + ((b.z - a.z) * k) / n, x1 = a.x + ((b.x - a.x) * (k + 1)) / n, z1 = a.z + ((b.z - a.z) * (k + 1)) / n;
        if (!known((x0 + x1) / 2, (z0 + z1) / 2)) continue;
        g.beginPath(); g.moveTo(m(x0), m(z0)); g.lineTo(m(x1), m(z1)); g.stroke();
      }
    }
    g.setLineDash([]);
  };
  const label = (t, x, z, size = 27) => { g.font = `italic ${size}px Georgia, serif`; g.fillStyle = '#3a2f20'; g.fillText(t, m(x), m(z)); };
  for (const pth of PATHS) if (pth !== ROAD) trace(pth, '#8a6b45', 4, [9, 8]);
  trace(STREAM, '#5d7f8e', 6);
  trace(ROAD, '#3c3a38', 10);
  if (known(WORLD.pond.x, WORLD.pond.z)) {
    g.fillStyle = '#7f9aa3'; g.beginPath(); g.arc(m(WORLD.pond.x), m(WORLD.pond.z), WORLD.pond.r * S * 0.9, 0, 6.3); g.fill();
    label('laguna', WORLD.pond.x - 14, WORLD.pond.z + 34);
  }
  for (const [k, name] of [['cabin', 'cabaña'], ['tower', 'torre'], ['truck', 'camioneta'], ['well', 'aljibe'], ['blind', 'puesto'], ['graves', 'cruces'], ['radio', 'radio']]) {
    const pl = world.places[k];
    if (!pl || !known(pl.x, pl.z)) continue;
    g.strokeStyle = '#3a2f20'; g.lineWidth = 2.5; g.strokeRect(m(pl.x) - 7, m(pl.z) - 7, 14, 14); label(name, pl.x + 7, pl.z + 4, 22);
  }
  if (game.lastKnown && world.places.last) {
    const pl = world.places.last, x = m(pl.x), z = m(pl.z);
    g.strokeStyle = '#a8402c'; g.lineWidth = 3;
    g.beginPath(); g.arc(x, z, 13, 0, 6.3); g.moveTo(x - 7, z - 7); g.lineTo(x + 7, z + 7); g.moveTo(x + 7, z - 7); g.lineTo(x - 7, z + 7); g.stroke();
    g.font = 'italic 22px Georgia, serif'; g.fillStyle = '#a8402c'; g.fillText('donde paró', x + 17, z + 6);
  }
  const rd = ROAD.pts[8];
  if (known(rd.x, rd.z)) label('ruta', rd.x + 6, rd.z - 6, 30);
  g.strokeStyle = '#3a2f20'; g.fillStyle = '#3a2f20'; g.lineWidth = 2;
  for (const c of world.camps) if (known(c.x, c.z)) { g.beginPath(); g.moveTo(m(c.x) - 8, m(c.z) + 6); g.lineTo(m(c.x), m(c.z) - 8); g.lineTo(m(c.x) + 8, m(c.z) + 6); g.closePath(); g.stroke(); }
  for (const s of world.shelters) { g.beginPath(); g.moveTo(m(s.x) - 7, m(s.z) + 5); g.lineTo(m(s.x), m(s.z) - 6); g.lineTo(m(s.x) + 7, m(s.z) + 5); g.stroke(); }
  for (const c of world.cairns) for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(m(c.position.x), m(c.position.z) - k * 4, 3.2 - k * 0.8, 0, 6.3); g.fill(); }
  g.fillStyle = '#3a2f20';
  for (const [x, z] of game.ghostMarks) for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(m(x), m(z) - k * 4, 3.2 - k * 0.8, 0, 6.3); g.fill(); }
  for (const r of world.rigs) g.fillRect(m(r.x) - 4, m(r.z) - 4, 8, 8);
  for (const gl of GULLIES) trace(gl, '#6b5a3c', 2.5, [2, 5]);
  g.fillStyle = '#a8402c';
  for (const f of world.fires) { g.beginPath(); g.arc(m(f.x), m(f.z), 4.5, 0, 6.3); g.fill(); }
  // vos
  const px = m(player.pos.x), pz = m(player.pos.z);
  g.strokeStyle = '#a8402c'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(px - 7, pz - 7); g.lineTo(px + 7, pz + 7); g.moveTo(px + 7, pz - 7); g.lineTo(px - 7, pz + 7); g.stroke();
  // norte
  g.strokeStyle = '#3a2f20'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(cv.width - 30, 58); g.lineTo(cv.width - 30, 22); g.lineTo(cv.width - 37, 34); g.moveTo(cv.width - 30, 22); g.lineTo(cv.width - 23, 34); g.stroke();
  label('N', -200 + (cv.width - 40) / S, -200 + 86 / S, 26);
}

// ---------- Mochila: fabricar y comer ----------
const RECIPES = [
  ['Fogata', '3 palos', () => inv.palo >= 3, () => { openPanel(null); doAction('fire'); }],
  ['Refugio', '6 palos y 6 hojas', () => inv.palo >= 6 && inv.hoja >= 6, () => { openPanel(null); doAction('shelter'); }],
  ['Filo de piedra', '2 piedras', () => inv.piedra >= 2 && !surv.tools.filo, () => { inv.piedra -= 2; surv.tools.filo = true; surv.wear.filo = WEAR.filo; msg('Tallaste un filo. Cortar leña ya no te lastima.'); }],
  ['Lanza', '1 palo, y tener un filo', () => inv.palo >= 1 && surv.tools.filo && !surv.tools.lanza, () => { inv.palo--; surv.tools.lanza = true; surv.wear.lanza = surv.wearMax.lanza = WEAR.lanza; surv.spearTip = false; surv.useTool('filo', 2); msg('Afilaste una lanza. Sirve para pescar en la laguna.'); }],
  ['Antorcha', '1 palo y 1 yesca', () => inv.palo >= 1 && inv.yesca >= 1, () => { inv.palo--; inv.yesca--; inv.antorcha++; msg('Armaste una antorcha. Se enciende en una fogata.'); }],
  ['Pila de piedras', '3 piedras', () => inv.piedra >= 3, () => {
    inv.piedra -= 3; world.addCairn(player.pos.x + fwd.x * 1.6, player.pos.z + fwd.z * 1.6, true);
    openPanel(null); msg('Dejaste una marca. Queda anotada en el mapa.');
  }],
];
const hereShelter = () => world.shelterAt(player.pos);
const inStream = () => waterDepth(player.pos.x, player.pos.z) > 0.02 && !inPond();
RECIPES.push(
  ['Cama de hojas', '4 hojas, dentro de tu refugio', () => inv.hoja >= 4 && !!hereShelter(), () => { inv.hoja -= 4; world.upgradeShelter(hereShelter(), 'bed'); msg('Con cama se descansa más y mejor.'); }, () => { const h = hereShelter(); return !h || h.bed; }],
  ['Pared de ramas', '4 palos, dentro de tu refugio', () => inv.palo >= 4 && !!hereShelter(), () => { inv.palo -= 4; world.upgradeShelter(hereShelter(), 'wall'); msg('La pared corta el viento: ahí adentro hace menos frío.'); }, () => { const h = hereShelter(); return !h || h.wall; }],
  ['Trampa de peces', '4 palos y un filo, con los pies en el arroyo', () => inv.palo >= 4 && surv.tools.filo && inStream(), () => {
    inv.palo -= 4; world.buildRig('trap', player.pos.x, player.pos.z); surv.useTool('filo', 3); surv.soil(5);
    openPanel(null); msg('Dejaste la trampa en la corriente. Volvé en unas horas.');
  }, () => !surv.tools.filo],
  ['Colector de lluvia', '2 palos y 4 hojas', () => inv.palo >= 2 && inv.hoja >= 4 && waterDepth(player.pos.x + fwd.x * 1.5, player.pos.z + fwd.z * 1.5) < -0.2, () => {
    inv.palo -= 2; inv.hoja -= 4; world.buildRig('collector', player.pos.x + fwd.x * 1.5, player.pos.z + fwd.z * 1.5); surv.soil(5);
    openPanel(null); msg('Cuando llueva se va a llenar de agua limpia.');
  }],
);
RECIPES.push(['Poncho de hojas', '8 hojas', () => inv.hoja >= 8, () => { inv.hoja -= 8; surv.tools.poncho = true; msg('Con el poncho te mojás menos y pasás menos frío.'); }, () => surv.tools.poncho]);
// Un pedazo de carbón de fogata deja clara el agua de la lata, sin fuego.
RECIPES.push(['Filtrar el agua', '1 carbón y la lata con agua sin hervir', () => inv.carbon >= 1 && surv.can === 'sucia', () => {
  openPanel(null);
  startBusy('Filtrando…', 6, () => { if (inv.carbon < 1 || surv.can !== 'sucia') return; inv.carbon--; surv.can = 'limpia'; msg('El carbón la dejó clara. Se puede tomar.'); }, 'can');
}, () => inv.carbon < 1]);
RECIPES.push(['Trampa de lazo', '2 palos y 2 hojas, en tierra seca', () => inv.palo >= 2 && inv.hoja >= 2 && waterDepth(player.pos.x + fwd.x * 1.5, player.pos.z + fwd.z * 1.5) < -0.2, () => {
  inv.palo -= 2; inv.hoja -= 2; world.buildRig('snare', player.pos.x + fwd.x * 1.5, player.pos.z + fwd.z * 1.5); surv.soil(5);
  openPanel(null); msg('Dejaste el lazo. Alejate: mientras estés cerca no cae nada.');
}]);
// Rubros de la lista, en el orden en que se muestran. Las recetas de siempre están anotadas desde el principio.
const CATS = ['Fuego', 'Herramientas', 'Campamento', 'Agua y comida', 'Abrigo'];
{
  const CAT_OF = { Fogata: 0, Antorcha: 0, 'Filo de piedra': 1, Lanza: 1, 'Pila de piedras': 1, Refugio: 2, 'Cama de hojas': 2, 'Pared de ramas': 2, 'Trampa de peces': 3, 'Colector de lluvia': 3, 'Trampa de lazo': 3, 'Filtrar el agua': 3, 'Poncho de hojas': 4 };
  for (const r of RECIPES) r.cat = CATS[CAT_OF[r[0]]];
}
// Receta nueva: mats se descuenta solo. req son las cosas que hay que haber tenido en la mano para que se anote (si no se dice, los materiales).
// Las que llevan tiempo no se ofrecen en medio de otra acción larga: startBusy la pisaría sin cerrarla (pescando, la lanza quedaba en la mano).
function recipe(name, cat, need, mats, o = {}) {
  const ok = () => !(o.busy && game.busy) && Object.keys(mats).every((k) => inv[k] >= mats[k]) && (!o.ok || o.ok());
  const go = () => { for (const k in mats) inv[k] -= mats[k]; o.run(); };
  const run = () => { if (o.busy) { openPanel(null); startBusy(o.busy[0], o.busy[1], () => { if (ok()) go(); }); } else go(); };
  const r = [name, need, ok, run, o.hide]; r.cat = cat; r.mats = mats; r.req = o.req || Object.keys(mats); RECIPES.push(r);
}
// El cordel entra por surv.add para que se note cuando termina de trenzarse (los materiales ya se descontaron: siempre hay lugar).
recipe('Cordel', 'Herramientas', '2 fibras', { fibra: 2 }, { busy: ['Trenzando…', 3], run: () => { surv.add('cordel'); } });
recipe('Cordel de pasto', 'Herramientas', '3 de yesca', { yesca: 3 }, { req: ['fibra'], busy: ['Trenzando…', 4], run: () => { surv.add('cordel'); } });
recipe('Lanza con punta de piedra', 'Herramientas', '1 palo, 1 piedra y 1 de cordel, y tener un filo', { palo: 1, piedra: 1, cordel: 1 }, { req: ['cordel', 'piedra', 'filo'], ok: () => surv.tools.filo, hide: () => surv.spearTip && surv.tools.lanza, run: () => {
  surv.tools.lanza = true; surv.spearTip = true; surv.wear.lanza = surv.wearMax.lanza = WEAR.lanzaPunta; surv.useTool('filo', 2); msg('La punta de piedra aguanta más y entra mejor.');
} });
// Las dos se arman un paso adelante, en tierra seca (como el colector y el lazo).
const dryAhead = () => waterDepth(player.pos.x + fwd.x * 1.5, player.pos.z + fwd.z * 1.5) < -0.2;
recipe('Secadero', 'Campamento', '4 palos y 2 de cordel, en tierra seca', { palo: 4, cordel: 2 }, { req: ['cordel'], ok: dryAhead, run: () => {
  world.buildRig('rack', player.pos.x + fwd.x * 1.5, player.pos.z + fwd.z * 1.5); surv.soil(5);
  openPanel(null); msg('Colgá carne o pescado. Con sol o con un fuego al lado se seca antes. La lluvia lo moja: mejor a pocos pasos de un refugio.');
} });
recipe('Canasto', 'Campamento', '4 palos, 4 hojas y 2 de cordel, en tierra seca', { palo: 4, hoja: 4, cordel: 2 }, { req: ['cordel'], ok: dryAhead, busy: ['Trenzando…', 5], run: () => {
  world.buildRig('cache', player.pos.x + fwd.x * 1.5, player.pos.z + fwd.z * 1.5); surv.soil(5);
  openPanel(null); msg('Lo que guardes acá no pesa en la mochila.');
} });
recipe('Afilar el hacha', 'Herramientas', '1 piedra', { piedra: 1 }, { req: ['hacha'], hide: () => !surv.tools.hacha || surv.wear.hacha > WEAR.hacha * 0.5, busy: ['Afilando…', 4], run: () => { surv.wear.hacha = WEAR.hacha; msg('El hacha volvió a cortar.'); } });
// Fogón, reparo y catre: mejoras de lo que ya armaste. Aparecen solo donde se pueden hacer: junto a tu fuego, o adentro sobre la cama.
// (Lo que piden evita las palabras "fogata" y "refugio": hay pruebas que buscan esos renglones por el texto.)
const nearFire = () => { for (const f of world.fires) if (Math.hypot(f.x - player.pos.x, f.z - player.pos.z) < 3) return f; return null; };
recipe('Fogón de piedras', 'Fuego', '6 piedras, junto a tu fuego', { piedra: 6 }, { req: ['piedra', 'palo'], ok: () => !!nearFire(), hide: () => { const f = nearFire(); return !f || f.stone; }, run: () => {
  world.upgradeFire(nearFire(), 'stone'); surv.soil(5); msg('Las piedras guardan el calor: la leña rinde más y las brasas aguantan.');
} });
recipe('Reparo del fuego', 'Fuego', '3 palos, 4 hojas y 1 de cordel, junto a tu fuego', { palo: 3, hoja: 4, cordel: 1 }, { req: ['cordel'], ok: () => !!nearFire(), hide: () => { const f = nearFire(); return !f || f.cover; }, run: () => {
  world.upgradeFire(nearFire(), 'cover'); msg('La lluvia ya no le llega.');
} });
recipe('Catre', 'Campamento', '4 palos y 2 de cordel, adentro, sobre la cama', { palo: 4, cordel: 2 }, { req: ['cordel'], ok: () => { const h = hereShelter(); return !!h && h.bed && !h.fixed; }, hide: () => { const h = hereShelter(); return !h || h.fixed || !h.bed || h.cot; }, run: () => {
  world.upgradeShelter(hereShelter(), 'cot'); msg('Dormir separado del suelo descansa más y no te pican los bichos.');
} });
// Tener algo en la mano por primera vez: se anotan las recetas que ya tienen todo lo suyo visto. silent: al cargar una partida de antes, sin avisos.
function see(k, silent) {
  surv.seen[k] = 1;
  let n = 0, one = '', shown = false;
  for (const r of RECIPES) {
    if (!r.req || surv.known['r:' + r[0]] || !r.req.every((q) => surv.seen[q])) continue;
    surv.known['r:' + r[0]] = 1; n++; one = r[0]; if (!(r[4] && r[4]())) shown = true;
  }
  if (!n || silent) return;
  pop(n === 1 ? 'Anotaste: ' + one : 'Anotaste ' + n + ' cosas para fabricar', 'big');
  audio.pickup();
  // Con la Mochila abierta el renglón nuevo se escribe ahí mismo; si no, el aro de la libreta avisa hasta que la abras.
  // El aro solo se enciende si hay un renglón que ir a ver: afilar el hacha se anota al encontrarla, pero no se lista hasta que se gasta.
  if (game.panel === 'pack') drawPack(); else if (shown) $('q-book').classList.add('new');
}
// La carne y el pescado frescos se echan a perder; se anota cuándo los conseguiste.
function gotMeat() { surv.fresh.carne = Math.max(surv.fresh.carne || 0, 0) || FRESH; }
const FRESH = 1500;   // un día entero de juego
// Lo que da cada una está en NUTRI (survival.js); acá, el nombre y lo que pasa además de alimentarte.
const FOODS = [
  ['ahumado', 'Ahumado', () => surv.eat('ahumado', false)],
  ['seco', 'Charqui', () => surv.eat('seco')],
  ['carneC', 'Carne asada', () => surv.eat('carneC', false)],
  ['carne', 'Carne cruda', () => { surv.eat('carne', false); if (Math.random() < 0.6) surv.parasiteIn = 25; msg('Cruda. Mala idea, probablemente.'); }],
  ['pescadoC', 'Pescado asado', () => surv.eat('pescadoC', false)],
  ['pescado', 'Pescado crudo', () => { surv.eat('pescado', false); if (Math.random() < 0.5) surv.parasiteIn = 25; msg('Crudo. Ojalá no te caiga mal.'); }],
  ['nuez', 'Nueces', () => surv.eat('nuez', false)],
  ['huevoC', 'Huevo asado', () => surv.eat('huevoC', false)],
  ['huevo', 'Huevo crudo', () => { surv.eat('huevo', false); if (Math.random() < 0.2) surv.parasiteIn = 25; }],
  ['raizC', 'Raíz asada', () => surv.eat('raizC', false)],
  ['raiz', 'Raíz cruda', () => { surv.eat('raiz', false); msg('Dura y amarga. Asada debe ser otra cosa.'); }],
  ['hongoC', 'Hongos asados', (bad) => surv.eat('hongoC', bad)],
  ['hongo', 'Hongos', (bad) => surv.eat('hongo', bad)],
];
const FOOD_NAME = { baya: 'Bayas' };
for (const [k, name] of FOODS) FOOD_NAME[k] = name;
// Con números, para la libreta: 'proteínas +30, grasas +8'.
function macroText(k) {
  const n = NUTRI[k], parts = [];
  MACROS.forEach(([, name], i) => { if (n[i]) parts.push(`${name.toLowerCase()} +${n[i]}`); });
  if (n[3]) parts.push(n[3] > 0 ? `agua +${n[3]}` : 'da sed');
  return parts.join(', ');
}
// En palabras, para el aviso de la primera vez: 'Nueces: algo de proteínas, algo de carbohidratos, grasas'.
const MUCH = ['muchas proteínas', 'muchos carbohidratos', 'muchas grasas'];
function macroWords(k) {
  const n = NUTRI[k], parts = [];
  MACROS.forEach(([, name], i) => { const w = name.toLowerCase(); if (n[i] >= 25) parts.push(MUCH[i]); else if (n[i] >= 10) parts.push(w); else if (n[i] >= 3) parts.push('algo de ' + w); });
  return FOOD_NAME[k] + ': ' + parts.join(', ');
}
// Canasto abierto: arriba lo que hay adentro, abajo lo que llevás. Cada renglón tiene dos zonas: tocar el nombre pasa uno, "todo" pasa los que entren.
// Lo fresco no se guarda: en el canasto se echaría a perder igual y sin que lo veas.
const STORE_MAX = 20;
let storeK = '', storeT = 0;
function drawStore(r) {
  const box = $('pack-list'), st = r.store;
  box.textContent = '';
  const head = (t) => { const h = document.createElement('h3'); h.textContent = t; box.appendChild(h); };
  const moved = (k) => { audio.grab(SOUND_OF[k] || 'food'); buzz(10); drawStore(r); };
  let zone = 'c';   // c: renglones del canasto; m: los de la mochila
  const two = (k, n, note, one, all) => {
    const d = document.createElement('div'), mv = document.createElement('button'), id = zone + k;
    d.className = one ? 'rec two' : 'rec two off'; d.dataset.k = id;
    mv.className = 'mv'; mv.disabled = !one; mv.innerHTML = `<b>${ITEMS[k].name}</b><span>${note || 'tenés ' + n}</span>`;
    d.appendChild(mv);
    if (one) {
      // Al pasar algo aparece o se va un renglón más arriba y la lista se corre: el renglón tocado se deja donde estaba (corriendo la hoja), para que tocar otra vez pase otra de lo mismo.
      // Si el renglón se fue (era la última), lo que quedó bajo el dedo es otra cosa: por un instante solo vale repetir la misma.
      const tap = (fn) => () => {
        const now = performance.now(); if (k !== storeK && now - storeT < 400) return; storeK = k; storeT = now;
        const y = d.getBoundingClientRect().top; fn();
        const e = box.querySelector('[data-k="' + id + '"]'); if (e) $('pack').scrollTop += e.getBoundingClientRect().top - y;
      };
      const ab = document.createElement('button'); ab.className = 'all'; ab.textContent = 'todo';
      mv.onclick = tap(one); ab.onclick = tap(all); d.appendChild(ab);
    }
    box.appendChild(d);
  };
  // Sacar: surv.add respeta el peso de la mochila (y ya suena y avisa "+n").
  const take = (k, want) => { const n = pocket(k, want); if (!(st[k] -= n)) delete st[k]; drawStore(r); };
  // Guardar: las que entren hasta los 20 kg.
  const room = (k) => Math.floor((STORE_MAX + 0.001 - weightOf(st)) / ITEMS[k].w);
  const put = (k, want) => { const n = Math.min(want, inv[k], room(k)); if (n < 1) return; inv[k] -= n; st[k] = (st[k] || 0) + n; moved(k); };
  head('Canasto — ' + weightOf(st).toFixed(1) + ' / ' + STORE_MAX + ' kg');
  let any = false;
  const free = surv.maxW() + 0.001 - surv.weight();
  for (const k in inv) {   // en el orden de la mochila, no en el que se fue guardando
    if (!(st[k] > 0)) continue;
    any = true;
    if (ITEMS[k].w > free) two(k, st[k], 'tenés ' + st[k] + ' · no entra en la mochila');   // ni una: apagado y con el motivo (el aviso de peso quedaría tapado por la libreta)
    else two(k, st[k], '', () => take(k, 1), () => take(k, st[k]));
  }
  if (!any) { const pp = document.createElement('p'); pp.textContent = 'El canasto está vacío.'; box.appendChild(pp); }
  head('En la mochila — ' + surv.weight().toFixed(1) + ' / ' + surv.maxW() + ' kg'); zone = 'm';
  for (const k in inv) {
    if (inv[k] < 1) continue;
    if (SPOIL[k]) two(k, inv[k], 'fresco: se echaría a perder');
    else if (room(k) < 1) two(k, inv[k], 'tenés ' + inv[k] + ' · no entra en el canasto');   // lleno: el renglón queda apagado
    else two(k, inv[k], '', () => put(k, 1), () => put(k, inv[k]));
  }
}
function drawPack() {
  if (game.storeRig) return drawStore(game.storeRig);
  const box = $('pack-list');
  box.textContent = '';
  const row = (name, detail, ok, run, verb) => {
    const b = document.createElement('button');
    b.className = 'rec'; b.disabled = !ok;
    b.innerHTML = `<b>${name}</b><span>${detail}</span><i>${verb}</i>`;
    b.onclick = () => { run(); if (verb === 'Hacer') { audio.craft(); buzz([20, 50, 20]); pop(name, 'big'); } else { audio.pickup(); buzz(15); } if (game.panel === 'pack') drawPack(); };
    box.appendChild(b);
  };
  const head = (t) => { const h = document.createElement('h3'); h.textContent = t; box.appendChild(h); };
  const worn = (k) => { const w = surv.wearWord(k); return w ? ' (' + w + ')' : ''; }, dull = surv.wear.hacha <= 0, wa = surv.wearWord('hacha');
  const tools = [surv.tools.filo && 'filo de piedra' + worn('filo'), surv.tools.lanza && (surv.spearTip ? 'lanza con punta de piedra' : 'lanza') + worn('lanza'), surv.tools.hacha && (dull ? 'hacha (sin filo)' : 'hacha (doble leña por tronco' + (wa ? ', ' + wa : '') + ')'), surv.tools.bolsa && 'mochila grande (15 kg)', surv.tools.brujula && 'brújula', surv.tools.cantimplora && `cantimplora (${surv.canteen}/3)`, surv.tools.manta && 'manta', surv.tools.poncho && 'poncho'].filter(Boolean);
  // Arriba de todo, lo que el cuerpo pide y lo que hay para comer: se come muchas veces por día y en el celular no puede quedar debajo de las recetas.
  for (const el of $('pack-macros').children) { const v = stats[el.dataset.k]; el.classList.toggle('low', v < 25); el.lastChild.firstChild.style.width = Math.round(v) + '%'; }
  const foods = FOODS.filter(([k]) => inv[k] > 0);
  if (foods.length) head('Comer');
  for (const [k, name, eat] of foods) row(name, `tenés ${inv[k]} · ${surv.known[k] ? macroText(k) : 'todavía no sabés qué te da'}`, true, () => { const bad = k.startsWith('hongo') && surv.mushroomIsBad(); inv[k]--; eat(bad); surv.dirtyMeal(); if (surv.learn(k)) pop('Anotado: ' + macroWords(k)); audio.eat(); }, 'Comer');
  // Plantas: lo que sabés de cada una. Comerla entera es la forma de saber qué hace.
  if (SPECIES.some((sp) => inv[sp.id] > 0)) head('Plantas');
  SPECIES.forEach((s, sp) => {
    if (inv[s.id] < 1) return;
    const role = ROLE_OF[sp], k = surv.known['p' + sp];
    row(s.name, `tenés ${inv[s.id]} · ${k === 2 ? ROLE_TEXT[role] : 'gusto ' + TASTE[role] + (surv.known['e' + sp] ? '; la comiste y no te hizo mal' : '; no sabés qué hace')}`, !(k === 2 && role === 'veneno'),
      () => { inv[s.id]--; msg(surv.usePlant(sp)); surv.dirtyMeal(); audio.eat(); }, 'Comer');
  });
  if (inv.carbon > 0) {
    head('Remedios');
    row('Carbón molido', `tenés ${inv.carbon} · ${surv.known['c:carbon'] ? 'corta la intoxicación' : 'todavía no sabés para qué sirve'}`, true, () => {
      inv.carbon--; stats.thirst = clamp(stats.thirst - 5);
      const ok = surv.takeCharcoal();
      if (ok && !surv.known['c:carbon']) { surv.known['c:carbon'] = 1; pop('Anotado: el carbón corta la intoxicación'); }
      msg(ok ? 'Tragaste el carbón molido. El estómago afloja.' : 'Tragaste carbón. No te hizo nada.');
    }, 'Tragar');
  }
  // Lo que se fabrica: primero lo que podés hacer ya, después el resto por rubro. Las recetas con req aparecen recién cuando se anotaron.
  // Dentro de cada grupo se respeta el orden de RECIPES: una receta de siempre va antes que una nueva que comparte una palabra con ella.
  const can = [], rest = [];
  for (const r of RECIPES) {
    const name = r[0];
    if ((r.req && !surv.known['r:' + name]) || (r[4] && r[4]())) continue;
    if ((name === 'Filo de piedra' && surv.tools.filo) || (name === 'Lanza' && surv.tools.lanza)) continue;
    (r[2]() ? can : rest).push(r);
  }
  if (can.length) head('Podés hacer ahora');
  for (const r of can) row(r[0], r[1], true, r[3], 'Hacer');
  for (const cat of CATS) {
    let first = true;
    for (const r of rest) if (r.cat === cat) { if (first) { head(cat); first = false; } row(r[0], r[1], false, r[3], 'Hacer'); }
  }
  if (tools.length) { const pp = document.createElement('p'); pp.textContent = 'Tenés: ' + tools.join(', ') + '.'; box.appendChild(pp); }
}

// ---------- Guardado ----------
const SAVE_KEY = 'nadie-mas-1';
function saveGame() {
  if (!game.running) return;
  const gone = [], empty = [], logs = [], back = [], sk = world.stock;
  world.items.forEach((it, i) => {
    if (!it.alive) { gone.push(i); if (it.back > 0) back.push([i, Math.ceil(it.back)]); } else if (it.full === false) empty.push([i, Math.round(it.regrow)]);   // ceil: un 0 guardado sería "no vuelve nunca"
    if (it.left !== undefined && it.left < 3) logs.push([i, it.left, Math.ceil(it.back || 0)]);   // con lo que le falta para soltar otra leña: si no, cada vez que cargás empieza de cero
  });
  const data = {
    v: 1, seed: WORLD.seed, diff: game.diffName, time: game.time, dayN: game.dayN, alive: game.alive, pos: [player.pos.x, player.pos.z, player.yaw], battery: game.battery, brand: game.brand, notes: game.notes.length,
    beat: game.beat ? 1 : 0, surv: surv.save(), weather: [weather.kind, weather.left, weather.cloud, weather.rain, weather.wind],
    fires: world.fires.map((f) => [f.x, f.z, f.fuel, f.coal, Math.round(f.burnt), (f.stone ? 1 : 0) | (f.cover ? 2 : 0), Math.round(f.embers)]), shelters: world.shelters.map((sh) => [sh.x, sh.z, sh.yaw, sh.bed ? 1 : 0, sh.wall ? 1 : 0, sh.cot ? 1 : 0]),
    rigs: world.rigs.map((r) => [r.type, r.x, r.z, r.type === 'rack' ? +r.rotted : r.n, Math.round(r.t), r.type === 'rack' ? r.slots.map((s) => [s.k, +s.p.toFixed(2), Math.round(s.a)]) : r.type === 'cache' ? r.store : 0]), ghost: game.ghostMarks, hints: game.hints, hintLog: game.hintLog, docs: game.docs, radio: game.radio ? 1 : 0, diary: game.diary, fogDay: game.fogDay ? 1 : 0, firstFire: game.firstFire ? 1 : 0,
    cairns: world.cairns.map((c) => [c.position.x, c.position.z, c.userData.mine ? 1 : 0]), ni: world.items.length, gone, empty, logs, back, seen: Array.from(seen).join(''),
    stock: [sk.pond, Math.round(sk.pondT), sk.stream, Math.round(sk.streamT), sk.game, Math.round(sk.gameT)],
  };
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch { /* sin almacenamiento: se juega sin guardar */ }
}
function clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch { /* nada */ } }
function loadGame() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { return false; }
  if (!d || d.v !== 1) return false;
  game.diffName = DIFFS[d.diff] ? d.diff : 'normal'; game.diff = DIFFS[game.diffName];
  game.time = d.time; game.dayN = d.dayN; game.alive = d.alive; game.battery = d.battery; game.brand = d.brand || 0; game.beat = !!d.beat;
  player.pos.x = d.pos[0]; player.pos.z = d.pos[1]; player.yaw = d.pos[2];
  surv.load(d.surv);
  [weather.kind, weather.left, weather.cloud, weather.rain, weather.wind] = d.weather;
  game.notes = NOTES.slice(0, d.notes);
  for (const [x, z, fuel, coal = 0, burnt = 0, fl = 0, emb = 0] of d.fires) { const f = world.buildFire(x, z); f.fuel = fuel; f.coal = coal; f.burnt = burnt; if (fl & 1) world.upgradeFire(f, 'stone'); if (fl & 2) world.upgradeFire(f, 'cover'); f.embers = emb; }
  for (const [x, z, yaw, bed, wall, cot = 0] of d.shelters) { const sh = world.buildShelter(x, z, yaw); if (bed) world.upgradeShelter(sh, 'bed'); if (cot) world.upgradeShelter(sh, 'cot'); if (wall) world.upgradeShelter(sh, 'wall'); }
  // Partidas de antes: sin la cuenta de peces y caza, arranca llena.
  { const sk = world.stock, v = d.stock || []; sk.pond = v[0] ?? 6; sk.pondT = v[1] ?? 0; sk.stream = v[2] ?? 4; sk.streamT = v[3] ?? 0; sk.game = v[4] ?? 4; sk.gameT = v[5] ?? 0; }
  for (const [type, x, z, n, t, data] of d.rigs || []) world.buildRig(type, x, z, n, t, type === 'rack' && data ? data.map(([k, p, a]) => ({ k, p, a })) : type === 'cache' ? data || {} : null);
  game.ghostMarks = d.ghost || []; game.hints = d.hints || {}; game.hintLog = d.hintLog || []; game.docs = d.docs || []; game.radio = !!d.radio; game.diary = d.diary || []; game.fogDay = !!d.fogDay; game.firstFire = !!d.firstFire;
  // Partidas de antes: lo que ya revisaste te da ahora lo que ese lugar guarda.
  for (const [doc, tool] of [['cabin', 'brujula'], ['truck', 'bolsa'], ['blind', 'hacha'], ['well', 'cantimplora']]) if (game.docs.includes(doc)) surv.tools[tool] = true;
  // Partida de antes de las recetas que se anotan solas: lo que llevás ya lo tuviste en la mano. Sin avisos.
  if (surv.seen === null) { surv.seen = {}; for (const k in inv) if (inv[k] > 0) see(k, true); for (const k in surv.tools) if (surv.tools[k]) see(k, true); }
  game.calm = game.docs.includes('last'); game.lastKnown = allPapers() && !!world.places.last;
  for (const [x, z, mine] of d.cairns) world.addCairn(x, z, !!mine);
  // Si cambió la cantidad de objetos del mundo (versión nueva del juego), las listas viejas no sirven.
  // Salvo que la partida sea de antes de una tanda agregada al final (world.counts): esos índices siguen valiendo.
  if (!world.counts.includes(d.ni)) { d.gone = []; d.empty = []; d.logs = []; d.back = []; }
  // Lo juntado vuelve a crecer: con lo que le faltaba, o (partidas de antes) con su tiempo entero.
  for (const i of d.gone) { const it = world.items[i]; if (it) { it.alive = false; it.mesh.visible = false; it.back = REGROW[it.type] || 0; } }
  for (const [i, left] of d.back || []) if (world.items[i]) world.items[i].back = left;
  for (const [i, regrow] of d.empty) {
    const it = world.items[i]; if (!it) continue;
    it.full = false; it.regrow = regrow;
    if (it.part) it.part.visible = false; else { it.mesh.scale.multiplyScalar(0.5); it.mesh.updateMatrix(); }
  }
  for (const [i, left, back = 0] of d.logs) { const it = world.items[i]; if (it) { it.left = left; it.back = back; } }
  for (let i = 0; i < 400; i++) seen[i] = d.seen[i] === '1' ? 1 : 0;
  return true;
}
addEventListener('pagehide', saveGame);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveGame(); });

function sleep(fire) {
  game.sleeping = true;
  $('fade').classList.add('on');
  const wake = () => {
    // Cualquier fuego prendido a pocos pasos cuenta, lo estés mirando o no: abriga, gasta su leña y decide el mensaje.
    if (!fire) { const lf = world.litFire(player.pos); if (lf && lf.dist < 4.5 && !lf.fire.fake) fire = lf.fire; }
    const night = isNight();
    let hours = night ? ((6.5 - game.time + 24) % 24) : 3;
    hours = Math.min(hours, 9);
    const disturbed = stats.sanity < 40;
    if (disturbed) hours = Math.min(hours, 1.5 + Math.random() * 2);
    if (surv.insomnia >= 2) hours = Math.min(hours, 4);
    const roofed = world.sheltered(player.pos), soaked = weather.rain > 0.2 && !roofed;
    const sh = world.shelterAt(player.pos), bed = !!(sh && sh.bed), cot = !!(sh && sh.cot), ground = !fire && !roofed;
    const rate = 14 * (fire && fire.stone ? 0.75 : 1);   // leña por hora dormida
    let warmNight = !!fire && fire.fuel - hours * rate > 0;
    // Qué tan bien dormís: dónde te acostás y cómo llegás. Lo que resta queda anotado para decirlo al despertar.
    let q = 0.5, rashes = 0, cutOpen = false, ankle = false;
    for (const w of surv.wounds) { if (w.type === 'rash') rashes++; else if (w.type === 'sprain') { if (!w.bandaged) ankle = true; } else if (w.type === 'cut' && (!w.bandaged || w.infected)) cutOpen = true; }
    const why = [], bad = (v, t) => { q -= v; why.push(t); };
    if (roofed) q += 0.15;
    if (bed) q += 0.2;
    if (cot) q += 0.1;
    if (sh && sh.wall) q += 0.05;
    if (warmNight || (!night && world.day > 0.5)) q += 0.15;
    if (ground) bad(0.15, 'el suelo duro');
    if (soaked) bad(0.3, 'la lluvia');
    if (night && !fire && stats.warmth < 35) bad(0.15, 'el frío');
    if (surv.fever) bad(0.1, 'la fiebre');
    if (cutOpen) bad(0.1, 'la herida');
    if (Math.min(stats.prot, stats.carb, stats.fat) < 15) bad(0.15, 'el hambre');
    if (stats.thirst < 20) bad(0.1, 'la sed');
    if (rashes) bad(0.1 * Math.min(2, rashes), 'las picaduras');
    if (ankle) bad(0.05, 'el tobillo');
    q = clamp(q, 0.25, 1.1);
    if (q < 0.45) hours = Math.min(hours, 5);
    const burn = hours * rate;
    warmNight = !!fire && fire.fuel - burn > 0;   // con menos horas el fuego puede haber aguantado
    // Mientras dormís el bosque sigue: rebrote, peces, trampas y secadero.
    world.elapse(hours * 50, player.pos, weather);
    advanceHours(hours);
    weather.left -= hours * HOUR * 0.5;
    stats.energy = clamp(stats.energy + hours * 16 * q);
    stats.carb = clamp(stats.carb - hours * 1.5); stats.prot = clamp(stats.prot - hours * 1.0); stats.fat = clamp(stats.fat - hours * 0.7);
    stats.thirst = clamp(stats.thirst - hours * 3.5);
    stats.sanity = clamp(stats.sanity + (disturbed ? 3 : hours * 6 * q));
    stats.stamina = 100;
    if (stats.prot >= 25 && surv.poison <= 0) stats.health = clamp(stats.health + hours * 1.5 * q);
    // Las heridas siguen su curso: vendadas cierran (mejor si dormís bien), abiertas se infectan, el tobillo se acomoda.
    for (const w of surv.wounds) { if (w.type === 'cut') w.t += hours * (w.bandaged ? 30 * q : 20); else if (w.type === 'sprain') w.t += hours * 30 * q; }
    if (surv.rest(hours, !soaked && (roofed || warmNight))) setTimeout(() => msg('La fiebre bajó. Te sentís mejor.'), 3000);
    // Pasar la noche a la intemperie sin que el fuego aguante te resfría.
    if (night && !roofed && !warmNight && !disturbed) { surv.chill = 130; setTimeout(() => msg('Amaneciste con fiebre. Dormir al descubierto y sin fuego pasa factura.'), 3200); }
    if (bed) stats.sanity = clamp(stats.sanity + hours * 1.5);
    // Sin cama (la cabaña cuenta como cama) dormís sobre el suelo: bichos colorados. Solo pican. En el suelo pelado, seguro; en el catre, nunca.
    if (!bed && !cot && !disturbed && Math.random() < (ground ? 1 : roofed ? 0.35 : 0.7)) { surv.hurt('rash', true); setTimeout(() => msg('Amaneciste con picaduras de bichos colorados en las piernas.'), 3600); }
    if (fire) { stats.warmth = clamp(Math.max(stats.warmth, 55)); world.burnFire(fire, burn); if (fire.fuel <= 0 && fire.stone) fire.embers = 300; }
    else if (night) stats.warmth = clamp(stats.warmth - (cot ? 15 : 25));
    if (soaked) { surv.wet = 1; stats.warmth = clamp(stats.warmth - 25); stats.health = clamp(stats.health - 6); }
    surv.soil(cot ? 0 : bed ? 5 : 15);
    surv.insomnia = q < 0.45 ? Math.min(2, surv.insomnia + 1) : q >= 0.75 ? 0 : surv.insomnia; surv.lastSleep = q;
    $('fade').classList.remove('on');
    game.sleeping = false;
    if (disturbed) {
      msg('Algo te despertó.');
      mind.trigger(0, Math.random() < 0.5 ? 'breath' : 'whisper');
    } else if (soaked) msg('Dormiste bajo la lluvia. Estás empapado y helado.');
    else if (fire) msg(fire.fuel > 0 ? 'Dormiste. El fuego sigue encendido.' : 'Dormiste. El fuego se apagó.');
    else if (ground) msg('Dormiste en el suelo. Te levantás molido.');
    else msg(night ? 'Dormiste en el refugio. Sin fuego, la noche se hizo larga.' : 'Dormiste un rato en el refugio.');
    // Y el porqué, en un renglón: lo primero que restó (o las dos cosas, si dormiste mal).
    setTimeout(() => msg(q >= 0.85 ? 'Dormiste bien. Te levantás entero.' : q >= 0.55 ? 'Dormiste más o menos' + (why[0] ? ': ' + why[0] + '.' : '.') : why.length ? 'Dormiste mal: ' + why.slice(0, 2).join(' y ') + '.' : 'Dormiste mal.'), 1400);
  };
  // Con la cabeza mal, antes de despertar hay un sueño.
  setTimeout(() => (stats.sanity < 40 || params.has('sueno') ? dream(fire, wake) : wake()), 1600);
}

// ---------- Sueños ----------
// Tu propia fogata vista desde lejos, con alguien sentado. Es el único lugar donde aparece una figura, y no es real.
const figure = new THREE.Group();
{
  const dark = new THREE.MeshBasicMaterial({ color: 0x030303 });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.42, 4, 8), dark); torso.position.y = 0.52; torso.rotation.x = 0.18;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 10, 8), dark); head.position.set(0, 1.0, 0.07);
  figure.add(torso, head);
  for (const sd of [-1, 1]) { const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.5, 3, 6).rotateX(Math.PI / 2), dark); leg.position.set(sd * 0.13, 0.14, 0.38); figure.add(leg); }
  figure.visible = false;
  scene.add(figure);
}
function dream(fire, done) {
  const fx = fire ? fire.x : player.pos.x, fz = fire ? fire.z : player.pos.z, a = Math.random() * 6.28;
  game.dream = { t: 4.4, fx, fz, a, done };
  const sx = fx + Math.cos(a + 2.3) * 1.35, sz = fz + Math.sin(a + 2.3) * 1.35;
  figure.position.set(sx, heightAt(sx, sz), sz); figure.lookAt(fx, figure.position.y, fz); figure.visible = true;
  hands.show(false);
  document.body.classList.add('dreaming');   // sin interfaz: es un sueño
  canvas.style.filter = 'saturate(.4) contrast(1.25) brightness(1.5) hue-rotate(160deg)';
  $('fade').classList.remove('on');
}
function dreamTick(dt) {
  const d = game.dream;
  d.t -= dt; tSec += dt;
  const r = 7 - (4.4 - d.t) * 0.7, cx = d.fx + Math.cos(d.a) * r, cz = d.fz + Math.sin(d.a) * r, fy = heightAt(d.fx, d.fz);
  camera.position.set(cx, heightAt(cx, cz) + 1.45, cz); camera.lookAt(d.fx, fy + 0.7, d.fz);
  world.update(18.25, dt, camera.position, tSec, weather); skyLight(dt);   // siempre al caer la tarde, sea la hora que sea
  fireFX.update(dt, world.env.fire);
  figure.visible = d.t > 0.75;   // un instante antes de despertar, ya no está
  if (d.t > 0) return;
  diary('Soñé con mi fogata. Había alguien sentado, de espaldas.');
  game.dream = null; figure.visible = false; canvas.style.filter = ''; hands.show(true); document.body.classList.remove('dreaming');
  $('fade').classList.add('on');
  setTimeout(() => { d.done(); setTimeout(() => msg('Soñaste con tu fogata. Había alguien sentado.'), 2600); }, 600);
}

function advance(seconds) {
  advanceHours(seconds / hourSec(game.time));
}
function advanceHours(h) {
  game.time += h;
  game.alive += h * HOUR;
  while (game.time >= 24) {
    game.time -= 24; game.dayN++;
    game.fogDay = Math.random() < 0.35;   // algunas mañanas amanece con niebla cerrada
    // El diario se escribe solo, según cómo llegaste al día nuevo.
    const st = game.stats, bits = [];
    if (st.hunger < 35) bits.push('Tengo hambre todo el tiempo.');
    if (st.thirst < 35) bits.push('La sed no afloja.');
    if (surv.wounds.some((w) => w.type === 'cut')) bits.push('La herida me late.');
    if (surv.fever) bits.push('Tengo fiebre.');
    if (st.sanity < 40) bits.push('Anoche no estaba solo. O sí. No sé.');
    if (game.dayN === 4) bits.push('Amaneció con escarcha. Las noches vienen más frías.');
    diary(bits.length ? bits.join(' ') : 'Otro día. Sigo entero.');
  }
  // La marca se pasa cuando se cumple el día sobrevivido (a la hora en que empezó la partida), no a medianoche. Dormido no se anuncia: sale al despertar.
  if (game.best > 0 && !game.beat && !game.sleeping && Math.floor(game.alive / HOUR / 24) > game.best) { game.beat = true; pop('Nueva marca', 'big'); audio.sting(); }
}

// ---------- Bucle ----------
// Brújula: una cinta arriba con los rumbos, y marcas de lo que ya sabés dónde queda.
const compassEls = [];
{
  const box = $('compass');
  ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'].forEach((t, i) => { const el = document.createElement('span'); el.textContent = t; if (i % 2) el.className = 'minor'; box.appendChild(el); compassEls.push({ el, b: () => (i * Math.PI) / 4 }); });
  const mark = (t, where, when) => { const el = document.createElement('span'); el.textContent = t; el.className = 'mark'; box.appendChild(el); compassEls.push({ el, b: () => { const w = where(); return Math.atan2(w.x - player.pos.x, -(w.z - player.pos.z)); }, when }); };
  mark('ruta', () => PATHS[1].pts[PATHS[1].pts.length - 1], () => game.notes.length >= NOTES.length);
  mark('paró', () => world.places.last, () => game.lastKnown && !game.docs.includes('last'));
}
function drawCompass() {
  for (const c of compassEls) {
    if (c.when && !c.when()) { c.el.style.opacity = 0; continue; }
    let d = c.b() + player.yaw;   // el rumbo al que mirás es -yaw
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const o = Math.abs(d) > 1.1 ? 0 : 1 - Math.pow(Math.abs(d) / 1.1, 4);
    c.el.style.opacity = o.toFixed(2);
    if (o > 0) c.el.style.transform = `translateX(${(d * 105).toFixed(1)}px) translateX(-50%)`;
  }
}
let lastHealth = 100;
function update(dt) {
  tSec += dt;
  advance(dt);
  weather.update(dt);
  const sheltered = world.sheltered(player.pos);

  // Movimiento
  let mx = input.x, my = input.y;
  if (keys.has('KeyW') || keys.has('ArrowUp')) my -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) my += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
  if (game.bodyOpen) mx = my = 0;
  const mag = Math.min(1, Math.hypot(mx, my));
  const moving = mag > 0.05;
  const sprint = (keys.has('ShiftLeft') || Math.hypot(input.x, input.y) > 0.93) && moving && my < 0 && !surv.winded && stats.energy > 5 && !surv.sprained;
  const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
  fwd.set(-sin, 0, -cos);
  const depth = waterDepth(player.pos.x, player.pos.z);
  const wading = depth > 0.25;
  const legHurt = surv.wounds.some((w) => w.part > 1 && w.type === 'cut' && !w.bandaged);
  const speed = (sprint ? 5.6 : 3.2) * (wading ? 0.55 : 1) * (stats.energy < 10 ? 0.7 : 1) * (surv.overloaded ? 0.8 : 1) * (legHurt ? 0.85 : 1) * (surv.sprained ? 0.72 : surv.limping ? 0.88 : 1);
  if (moving) {
    const n = Math.hypot(mx, my);
    const dx = (mx / n) * cos + (my / n) * sin, dz = -(mx / n) * sin + (my / n) * cos;
    const bx = player.pos.x, bz = player.pos.z;
    // Pendientes fuertes: se bajan y suben despacio; corriendo cuesta abajo te caés. El barro de la orilla frena.
    const h0 = heightAt(bx, bz), slope = (heightAt(bx + dx * 0.7, bz + dz * 0.7) - h0) / 0.7;
    let terrain = depth > -0.45 && depth <= 0.25 ? 0.78 : 1;
    game.steep = Math.abs(slope) > 0.55;
    if (game.steep) {
      terrain *= 0.45;
      if (sprint && slope < -0.55 && tSec - fellT > 5) {
        fellT = tSec;
        surv.hurt('cut', true); stats.health = clamp(stats.health - 9); stats.stamina = clamp(stats.stamina - 45); surv.soil(15);
        msg('Corriste cuesta abajo y rodaste por la pendiente.' + (twist(0.45) ? ' Te torciste el tobillo.' : ''));
      }
    }
    player.pos.x += dx * speed * terrain * mag * dt;
    player.pos.z += dz * speed * terrain * mag * dt;
    world.collide(player.pos);
    const moved = Math.hypot(player.pos.x - bx, player.pos.z - bz);
    stepDist += moved; bob += moved * 3.6;
    if (stepDist > (sprint ? 2.1 : 1.6)) {
      stepDist = 0;
      audio.step(wading ? 0.35 : 0.22, null, depth > 0.05); mind.onStep();
      if (depth > -0.7 && depth < 0.05) prints.add(player.pos.x, heightAt(player.pos.x, player.pos.z), player.pos.z, player.yaw);
    }
  }
  const ground = heightAt(player.pos.x, player.pos.z);
  player.pos.y = ground + EYE;
  if (game.busy) {
    const b = game.busy;
    if (Math.hypot(player.pos.x - b.x, player.pos.z - b.z) > 1.2) stopBusy(false);
    else { b.t += dt; $('progress').lastChild.firstChild.style.width = Math.min(100, (b.t / b.dur) * 100) + '%'; if (b.t >= b.dur) stopBusy(true); }
  }

  // Cámara: balanceo al caminar, inclinación al girar y al ir de costado, pulso cuando estás mal
  const mad = Math.max(0, 1 - stats.sanity / 40), sick = surv.poison > 0 || surv.fever ? 1 : 0;
  const turn = (player.yaw - lastYaw) / Math.max(dt, 0.001);
  lastYaw = player.yaw;
  pitchRate = (player.pitch - lastPitch) / Math.max(dt, 0.001); lastPitch = player.pitch;
  roll += ((-mx * 0.018 * (moving ? 1 : 0) + clamp(turn * 0.006, -0.03, 0.03)) - roll) * Math.min(1, dt * 6);
  camera.position.copy(player.pos);
  camera.position.y -= hands.dip * 0.3;   // te agachás un poco al agarrar algo del suelo
  camera.position.y += Math.sin(bob * 2) * 0.035 * (sprint ? 1.5 : 1) + Math.sin(tSec * 1.6) * 0.006;
  camera.position.x += Math.cos(bob) * 0.02 * cos; camera.position.z -= Math.cos(bob) * 0.02 * sin;
  // Golpecito de cámara al hacer algo, y sacudida cuando te lastimás
  kickV += (-kickA * 180 - kickV * 16) * dt; kickA += kickV * dt;
  shakeT = Math.max(0, shakeT - dt);
  const shk = shakeT * 0.05;
  camera.rotation.set(player.pitch + Math.sin(bob * 2) * 0.004 + kickA + Math.sin(tSec * 61) * shk, player.yaw + Math.sin(tSec * 47) * shk, roll + Math.sin(tSec * 0.7) * 0.025 * (mad + sick * 0.6) + Math.sin(tSec * 53) * shk);
  camera.updateMatrixWorld();
  if (surv.tools.brujula) drawCompass();

  weather.mist = game.fogDay ? 1 : 0;
  weather.burn = game.diff.burn * pace();   // la leña rinde lo mismo por noche aunque la noche dure más
  weather.grow = game.diff.grow;
  world.update(game.time, dt, player.pos, tSec, weather); skyLight(dt);
  const night = 1 - world.day, env = world.env;
  // El plano lejano acompaña a la niebla: lo que ya no se ve tampoco se procesa.
  const far = Math.min(Q.far, env.fogRange * 1.3 + 25);
  if (Math.abs(far - camera.far) > 6) { camera.far = far; camera.updateProjectionMatrix(); }
  U.sunV.value.copy(env.lightDir).transformDirection(camera.matrixWorldInverse);
  U.sunC.value.copy(env.lightCol).multiplyScalar(env.lightPow * 0.5);

  // Linterna: gasta pilas, y con poca carga se apaga de a ratos
  if (game.lightOn) {
    game.battery -= dt * (100 / 700);
    if (game.battery <= 0) {
      if (inv.pila > 0) { inv.pila--; game.battery = 100; msg('Cambiaste las pilas de la linterna.'); }
      else { game.battery = 0; game.lightOn = false; msg('La linterna se quedó sin pilas.'); }
    }
  }
  if (game.flicker > 0) game.flicker -= dt;
  const weak = game.battery < 20;
  const flick = game.flicker > 0 || (weak && Math.random() < 0.04) ? (Math.random() > 0.55 ? 1 : 0.05) : 1;
  const lit = game.lightOn ? flick * (weak ? 0.35 + game.battery / 31 : 1) : 0;
  torch.intensity = 90 * lit * hands.gate(game.lightOn);
  if (game.brand > 0 && Math.random() < dt * 28) fireFX.flame(hands.brandTip(tmpV));
  torch.target.position.set(0.02 + hands.aim.x, -0.02 + hands.aim.y, -2);
  // Antorcha: alumbra menos y se consume, más rápido bajo la lluvia.
  if (game.brand > 0) {
    game.brand -= dt * (1 + (sheltered ? 0 : weather.rain * 2.5));
    if (game.brand <= 0) { game.brand = 0; msg('La antorcha se consumió.'); }
  }
  brandLight.intensity = game.brand > 0 ? 16 * Math.min(1, game.brand / 12) * (0.85 + Math.random() * 0.25) : 0;
  tickSignal(dt);
  if (!game.running) return;
  if ((seenT -= dt) <= 0) { seenT = 0.5; reveal(); }
  if ((saveT -= dt) <= 0) { saveT = 15; saveGame(); }

  // Supervivencia
  const fireNear = world.litFire(player.pos);
  const byFire = !!(fireNear && fireNear.dist < 7 && !fireNear.fire.fake);
  surv.update(dt, { day: world.day, cloud: weather.cloud, rain: weather.rain, byFire, wading, sheltered, moving, sprint, lightOn: game.lightOn || game.brand > 0, need: game.diff.need, cold: game.diff.cold - Math.min(9, (game.dayN - 1) * 1.5), pace: pace(), walled: !!(world.shelterAt(player.pos) || {}).wall, spoil: game.diff.spoil });
  if (lastHealth - stats.health > 2.5 && shakeT <= 0) { shakeT = 0.3; buzz(60); flash('pain'); }
  lastHealth = stats.health;
  if (game.calm) stats.sanity = clamp(stats.sanity + dt * 0.05);   // ya sabés que estás solo de verdad: la cabeza afloja
  if (stats.health <= 0) return die();
  if (world.roadDist(player.pos) < 2.4) return escape();
  // Tropezar corriendo a oscuras, y sanguijuelas en el agua
  const dark = night > 0.7 && !game.lightOn && game.brand <= 0 && !byFire;
  // Caminar a oscuras se puede, pero cuesta: tropezones que te dejan sin aliento.
  if (moving && !sprint && dark && Math.random() < dt * 0.012) { stats.stamina = clamp(stats.stamina - 22); msg('Tropezás a oscuras. Sin luz no ves dónde pisás.'); }
  if (sprint && depth > 0.05 && !inPond() && Math.random() < dt * 0.22) { surv.wet = 1; stats.stamina = clamp(stats.stamina - 30); msg('Resbalaste en las piedras del arroyo. Quedaste empapado.'); }
  if (sprint && dark && Math.random() < dt * 0.05) {
    surv.hurt('cut', true); stats.stamina = clamp(stats.stamina - 35); surv.soil(10);
    msg('Tropezaste con una raíz. Te cortaste la pierna.' + (twist(0.25) ? ' Te torciste el tobillo.' : ''));
  }
  if (wading && Math.random() < dt * 0.035 && surv.wounds.filter((w) => w.type === 'leech').length < 3) {
    surv.hurt('leech', true);
    if (tSec - leechWarn > 40) { leechWarn = tSec; setTimeout(() => msg('Sentís algo pegado en la pierna.'), 4000); }
  }

  // Objetivo de interacción
  target = null;
  let best = 2.7;
  const consider = (x, z, t) => {
    const dx = x - player.pos.x, dz = z - player.pos.z, d = Math.hypot(dx, dz);
    if (d >= best) return;
    if (d > 1.1 && (dx * fwd.x + dz * fwd.z) / d < 0.35) return;
    best = d; target = t;
  };
  for (const f of world.fires) consider(f.x, f.z, { type: 'fire', fire: f });
  for (const r of world.rigs) consider(r.x, r.z, { type: 'rig', rig: r });
  for (const it of world.itemsNear(player.pos.x, player.pos.z)) {
    if (!it.alive || it.full === false) continue;
    if (it.type === 'reed' && depth > -0.3) continue;   // los juncos están en la línea del agua: desde el agua mandan beber, llenar la lata y pescar; se cortan desde la orilla
    if (Math.abs(it.x - player.pos.x) > 7 || Math.abs(it.z - player.pos.z) > 7) continue;
    if (it.len) {   // tronco: el punto más cercano a lo largo
      const s = clamp((player.pos.x - it.x) * it.dx + (player.pos.z - it.z) * it.dz, -it.len / 2, it.len / 2);
      consider(it.x + it.dx * s, it.z + it.dz * s, { type: 'log', item: it, px: it.x + it.dx * s, pz: it.z + it.dz * s });
    } else consider(it.x, it.z, { type: it.type, item: it });
  }
  if (!target && depth > -0.3) target = { type: 'water' };

  mind.update(dt);
  camera.getWorldDirection(fwd3);

  // Vaho con frío
  if ((stats.warmth < 45 || night > 0.6) && (breathT -= dt) <= 0) { breathT = sprint ? 1.2 : 3.4; fireFX.breath(camera.position, fwd3); }
  fireFX.update(dt, env.fire);

  // Lluvia y luciérnagas
  rain.visible = weather.rain > 0.02;
  const ru = rain.material.uniforms;
  ru.uTime.value = tSec; ru.uCam.value.copy(camera.position); ru.uAmount.value = weather.rain; ru.uWind.value = weather.wind; ru.uRoof.value = sheltered ? 1 : 0;
  ru.uTint.value.setScalar(0.25 + world.day * 0.6 + weather.flash);
  const fu = flies.material.uniforms;
  fu.uTime.value = tSec; fu.uCam.value.copy(camera.position); fu.uAmount.value = Math.max(0, night - 0.5) * 2 * (1 - Math.min(1, weather.rain * 3));
  flies.visible = fu.uAmount.value > 0.01;
  air.update(tSec, camera.position, env, world.day, weather.rain, weather.wind);

  const scared = Math.max(mad, stats.energy < 10 ? 0.6 : 0, stats.warmth < 25 ? 0.8 : 0);
  hands.update(dt, { torch: game.lightOn, brand: game.brand > 0, spear: !!game.fishing, lit, warm: byFire && !moving && fireNear.dist < 3.2, bob, tremble: scared, moving: moving ? 1 : 0, sprint, yawRate: turn, pitchRate, t: tSec });
  prey.update(dt, { pos: player.pos, moving, sprint, slow: mag < 0.6, day: world.day, rain: weather.rain, stock: world.stock.game });
  fauna.update(dt, { pos: player.pos, yaw: player.yaw, day: world.day, moving, lightOn: game.lightOn, sanity: stats.sanity, rain: weather.rain, fogRange: env.fogRange, t: tSec });

  if ((waterT -= dt) <= 0) {
    waterT = 0.5; water = world.nearestWater(player.pos);
    game.byWater = waterDepth(player.pos.x, player.pos.z) > -1.2 || !!lineDist(STREAM, player.pos.x, player.pos.z, 12);
    // Mosquitos: cerca del agua, al amanecer y al atardecer, sin lluvia y lejos del humo. Solo pican.
    if (game.byWater && !byFire && weather.rain < 0.2 && ((game.time >= 17.5 && game.time < 21.5) || (game.time >= 5 && game.time < 7.5)) && Math.random() < (surv.tools.poncho ? 0.003 : 0.006)) {
      surv.hurt('rash', Math.random() < 0.5);
      if (tSec - biteWarn > 60) { biteWarn = tSec; msg('Los mosquitos te están comiendo.'); }
    }
  }
  audio.update(dt, {
    pos: player.pos, fwd: fwd3, day: world.day, hour: game.time, cloud: weather.cloud, sanity: stats.sanity, fire: env.fire, water,
    rain: weather.rain, wind: weather.wind, roofed: sheltered, exert: clamp((45 - stats.stamina) / 45, 0, 1),
  });
  if (post) { post.uniforms.uTime.value = tSec; post.uniforms.uMad.value = Math.max(0, 1 - stats.sanity / 55); post.uniforms.uSick.value += (sick - post.uniforms.uSick.value) * Math.min(1, dt); }
  hud(dt);
}

// Medidores circulares: [estadística, color, dibujo del ícono]
const GAUGES = [
  ['health', 'Salud', '#c9584c', '<path d="M22 31s-8-5.200-8-11.200a4.400 4.400 0 0 1 8-2.600 4.400 4.400 0 0 1 8 2.600c0 6-8 11.200-8 11.200z"/>'],
  ['energy', 'Energía', '#b7c060', '<path d="M28.500 24.800A8 8 0 0 1 19.200 14a8 8 0 1 0 9.300 10.800z"/>'],
  ['warmth', 'Calor', '#d27a3c', '<path d="M22 12c1 4.400 5.600 6 5.600 11a5.600 5.600 0 0 1-11.200 0c0-2.200 1-3.400 2.200-4.600.2 2.200 1 3 1.800 3C19.800 18.600 20 15 22 12z"/>'],
  ['sanity', 'Cordura', '#9a86c4', '<path d="M11.500 22s3.800-6.200 10.500-6.200S32.500 22 32.500 22s-3.800 6.200-10.500 6.200S11.500 22 11.500 22z"/><circle cx="22" cy="22" r="2.800"/>'],
  ['stamina', 'Aliento', '#aab4a0', '<path d="M13 18h10.500a3 3 0 1 0-3-3M13 22h15.500a3 3 0 1 1-3 3M13 26h6.500"/>'],
];
$('gauges').innerHTML = GAUGES.map(([k, name, c, icon]) =>
  `<div class="g" data-k="${k}" data-name="${name}" style="--c:${c}" title="${name}"><svg viewBox="0 0 44 44"><circle class="bg" cx="22" cy="22" r="19"/><circle class="val" cx="22" cy="22" r="19"/><g class="ic">${icon}</g></svg></div>`).join('');
const gaugeEls = [...document.querySelectorAll('.g')].map((el) => ({ el, k: el.dataset.k, val: el.querySelector('.val') }));
// Lo que el cuerpo pide va aparte, en un dial de cuatro cuadrantes: proteínas, carbohidratos, grasas y agua.
const macroEls = [...document.querySelectorAll('#macros .mq[data-k]')].map((arc) => ({ k: arc.dataset.k, arc, li: document.querySelector(`#macro-legend li[data-k="${arc.dataset.k}"]`), v: -1 }));

// Lo que sigue: el dato más urgente para seguir vivo, en un renglón. Se lee al levantar el reloj.
const NEED_MACRO = { prot: 'Te faltan proteínas: carne, pescado o huevos.', carb: 'Te faltan carbohidratos: bayas, raíces u hongos.', fat: 'Te faltan grasas: nueces, huevos o carne.' };
function nextNeed() {
  let cut = false, inf = false;
  for (const w of surv.wounds) { if (w.infected) inf = true; else if (w.type === 'cut' && !w.bandaged) cut = true; }
  if (cut) return 'Sangrás. Vendate: libreta, Cuerpo.';
  if (inf) return surv.herbKey() ? 'Herida infectada. Ponele la hierba: libreta, Cuerpo.' : 'Herida infectada. Buscá hierba de flores blancas.';   // también vale la planta de heridas que ya conocés
  if (surv.sprained) return 'Tobillo torcido. Entablillalo: libreta, Cuerpo.';
  if (stats.warmth < 35) return 'Tenés frío. Arrimate a un fuego o metete bajo techo.';
  if (stats.thirst < 35) return surv.can === 'limpia' || surv.canteen > 0 ? 'Sed. Tenés agua limpia: tomá.' : surv.can ? 'Sed. Llená la lata y hervila.' : 'Sed. Buscá agua.';
  let low = 'prot';
  if (stats.carb < stats[low]) low = 'carb';
  if (stats.fat < stats[low]) low = 'fat';
  if (stats[low] < 30) return NEED_MACRO[low];
  if (stats.energy < 25) return 'Agotado. Dormí junto al fuego o bajo techo.';
  if (surv.fever) return 'Fiebre. Dormí seco y abrigado.';
  if (surv.parasites > 0) return 'Parásitos. Comé y tomá de más hasta que pasen.';
  if (surv.poison > 0) return 'Intoxicado. Quedate quieto y tomá agua limpia.';
  if (game.time >= 15 && game.time < 18) {
    const lf = world.litFire(player.pos);
    if ((lf && lf.dist < 7 ? lf.fire.fuel : 0) + inv.palo * 36 + inv.lena * 125 < 150) return `Quedan ${Math.ceil(18 - game.time)} h de luz. Te falta leña para la noche.`;
  }
  if (surv.dirt > 70) return 'Estás sucio. Lavate antes de comer o vendarte.';
  return 'Todo en orden. Juntá de más para mañana.';
}
game.nextNeed = nextNeed;

// Pistas: cada una aparece una sola vez, cuando la situación se da por primera vez.
let hintT = 6;
function hint(id, text, force) {
  if (game.hints[id] || (hintT > 0 && !force)) return;
  game.hints[id] = 1; hintT = 16;
  game.hintLog.push(text);
  const el = $('hint');
  el.firstChild.textContent = text; el.hidden = false;
  el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
}
// Un toque (o Enter) saca el papel de la pantalla. Queda guardado en la libreta, pestaña Papeles.
function dismissHint() { if ($('hint').hidden) return; $('hint').hidden = true; hintT = Math.min(hintT, 2.5); }
$('hint').addEventListener('click', dismissHint);
addEventListener('keydown', (e) => { if (e.code === 'Enter') dismissHint(); });
function hints() {
  hintT -= 0.2;
  if (hintT > 0) return;
  $('hint').hidden = true;
  const lit = world.litFire(player.pos);
  if (inv.palo >= 1) hint('palo', 'Con 3 palos armás una fogata desde la mochila. Para encenderla hace falta pasto seco.');
  if (inv.yesca >= 1) hint('yesca', 'El pasto seco es yesca: enciende la fogata y sirve para hacer antorchas.');
  if (inv.piedra >= 1) hint('piedra', 'Dos piedras hacen un filo. Con el filo se hacen la lanza y la trampa de peces.');
  if (game.time > 18.2 && !lit) hint('noche', 'Está por anochecer. Sin fuego la noche enfría, cansa mucho más y baja la cordura.');
  if (stats.thirst < 45) hint('sed', 'El agua de la laguna y del arroyo puede enfermarte. Con una lata se hierve en el fuego.');
  if (stats.prot < 45 || stats.carb < 45 || stats.fat < 45) hint('macros', 'El hambre son tres cosas: proteínas, carbohidratos y grasas. Cada comida da algo distinto; comer siempre lo mismo no alcanza.');
  if (surv.wounds.some((w) => w.type === 'cut')) hint('herida', 'Estás herido. En la libreta, pestaña Cuerpo, tocá la herida para tratarla con una hoja.');
  if (surv.wet > 0.4) hint('mojado', 'Mojado perdés calor rápido. Secate junto al fuego o bajo un refugio.');
  if (stats.sanity < 50) hint('cordura', 'La cordura baja en la oscuridad. Sube junto al fuego y con la luz del día.');
  if (game.notes.length && !game.panel) hint('notas', 'Todo lo escrito queda en la libreta, pestaña Papeles. El mapa se completa al caminar y marca los lugares que encontrás.');
  if (game.alive > 150) hint('reloj', 'El reloj (el botón redondo con un reloj) muestra la hora, lo que tu cuerpo pide (proteínas, carbohidratos, grasas y agua) y el resto de tus medidores.');
  if (surv.can) hint('lata', 'Con la lata: llenala en el agua, hervila en la fogata y tomá sin riesgo.');
  if (inv.hongo >= 1) hint('hongo', 'Los hongos con pintas claras son tóxicos, y asarlos no lo arregla.');
  if (game.steep) hint('pendiente', 'Las pendientes fuertes se bajan despacio. Corriendo, te caés.');
  if (world.shelters.length) hint('refugio', 'Dentro del refugio, la mochila ofrece una cama de hojas y una pared de ramas.');
  if (surv.fever) hint('fiebre', 'Tenés fiebre. Se va durmiendo seco y abrigado.');
  if (game.battery < 25) hint('pilas', 'Quedan pocas pilas. Una antorcha de palo y yesca alumbra sin gastarlas.');
  if (prey.near && prey.near.d < 14) hint('presa', 'Un animal chico. Si te acercás despacio te deja llegar; con la lanza se caza, o dejá un lazo y alejate.');
  if (surv.tools.filo && !surv.tools.lanza) hint('filo', 'Con el filo y un palo hacés una lanza para pescar en la laguna.');
  if (target && target.type === 'flora') hint('planta', 'Hay plantas que no conocés. Probá una punta: el gusto dice algo. Lo dulce no hace mal; de las tres amargas, una es veneno. Lo que aprendas queda en la libreta, en Saber.');
  if (surv.wounds.some((w) => w.type === 'rash')) hint('picaduras', 'Las picaduras no lastiman, pero pican y bajan la cordura. Se van solas en un rato. Una hierba machacada las calma antes, pero guardá alguna para las heridas. El humo de un fuego aleja a los mosquitos.');
  if (inv.carne + inv.pescado >= 2 && surv.known['r:Secadero']) hint('secadero', 'Lo que no vas a comer hoy, colgalo en un secadero: seco no se echa a perder.');
  if (surv.limping) hint('torcedura', 'Te torciste el tobillo. Entablillalo en la libreta, pestaña Cuerpo, con un palo y una hoja. Hasta entonces no podés correr.');
  if (pickedAny) hint('rebrote', 'Lo que juntás vuelve a crecer, pero tarda días, y más despacio cerca de donde vivís. Cada vez hay que salir a buscar más lejos.');
  if (weather.kind === 'rain' || weather.kind === 'storm') rainSeen = true; else if (rainSeen) hint('lluvia', 'Después de la lluvia salen hongos. Después del viento hay ramas caídas.');
  if (world.stock.game < 1) hint('caza', 'Los animales también se acaban. Si cazás todo lo que anda cerca, tardan días en volver.');
  if (surv.dirt > 50) hint('sucio', 'Tenés las manos sucias. Comer o vendarte así te puede enfermar: lavate en el agua.');
}

let hudT = 0, actT = 0, warned = {}, invSig = '', statusSig = '', needSig = '', needN = 0;
function hud(dt) {
  if ((actT -= dt) <= 0) { actT = 0.1; renderActions(); $('cross').classList.toggle('hot', !!target); }
  if ((hudT -= dt) > 0) return;
  hudT = 0.2;
  for (const g of gaugeEls) {
    const v = stats[g.k];
    g.val.style.strokeDashoffset = (119.4 * (1 - v / 100)).toFixed(1);
    g.el.classList.toggle('low', v < 25);
  }
  let anyLow = false;
  for (const e of macroEls) {
    const v = Math.round(stats[e.k]);
    if (v < 25) anyLow = true;
    if (v !== e.v) { e.v = v; e.arc.style.strokeDasharray = (27.85 * v / 100).toFixed(1) + ' 119.4'; e.arc.classList.toggle('low', v < 25); e.li.classList.toggle('low', v < 25); }
  }
  $('macros').classList.toggle('low', anyLow);
  // Los males se anotan en Saber la primera vez que aparecen, tengan o no etiqueta en pantalla.
  if (surv.condDirty) {
    surv.condDirty = false;
    let fresh = false;
    for (const c of surv.conditions(true)) if (!surv.known['a:' + c.id]) { surv.known['a:' + c.id] = 1; fresh = true; }
    if (fresh) { if (game.panel === 'know') drawKnow(); else $('tab-know').classList.add('alert'); }   // si estás mirando Saber, se escribe ahí mismo
  }
  // Lo que tenés en la mano por primera vez anota recetas. Recorre claves, sin armar textos.
  for (const k in inv) if (inv[k] > 0 && !surv.seen[k]) see(k);
  for (const k in surv.tools) if (surv.tools[k] && !surv.seen[k]) see(k);
  if (--needN <= 0) {
    needN = 5;
    if (game.peekUntil || opts.classic) { const t = nextNeed(); if (t !== needSig) { needSig = t; $('need').textContent = t; } }
  }
  const h = Math.floor(game.time), m = Math.floor((game.time - h) * 60);
  $('clock-time').textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  $('clock-day').textContent = 'Día ' + game.dayN + (game.best ? ' · marca ' + game.best + ' d' : '');
  $('dial-orb').style.transform = `rotate(${((game.time - 12) / 24) * 360}deg)`;
  $('dial-orb').style.opacity = 0.45 + world.day * 0.55;

  // Mochila: una etiqueta por cosa que llevás, y una barra de peso
  const chips = Object.keys(inv).filter((k) => inv[k] > 0).map((k) => [ITEMS[k].name, inv[k]]);
  if (surv.tools.filo) chips.push(['Filo', surv.wearWord('filo')]);
  if (surv.tools.lanza) chips.push(['Lanza', surv.wearWord('lanza')]);
  if (game.brand > 0) chips.push(['Antorcha', Math.ceil(game.brand) + ' s']);
  if (surv.tools.poncho) chips.push(['Poncho', '']);
  if (surv.tools.hacha) chips.push(['Hacha', surv.wearWord('hacha')]);
  if (surv.tools.bolsa) chips.push(['Mochila grande', '']);
  if (surv.tools.brujula) chips.push(['Brújula', '']);
  if (surv.tools.cantimplora) chips.push(['Cantimplora', surv.canteen + '/3']);
  if (surv.tools.manta) chips.push(['Manta', '']);
  if (surv.can) chips.push(['Lata', surv.can === 'vacia' ? 'vacía' : surv.can === 'sucia' ? 'sin hervir' : surv.can === 'brasas' ? 'con brasas' : 'agua limpia']);
  const sig = chips.join('|');
  if (sig !== invSig) { invSig = sig; $('inv').innerHTML = chips.map(([n, v]) => `<span>${n}<b>${v}</b></span>`).join(''); }
  $('weight').firstChild.style.width = Math.min(100, (surv.weight() / surv.maxW()) * 100) + '%';
  $('weight').classList.toggle('heavy', surv.overloaded);
  const st = surv.statuses().join('|');
  if (st !== statusSig) { statusSig = st; $('status').innerHTML = st ? st.split('|').map((t) => `<span>${t}</span>`).join('') : ''; }

  $('batt').style.strokeDashoffset = (135.1 * (1 - game.battery / 100)).toFixed(1);
  $('q-light').classList.toggle('on', game.lightOn);
  $('q-light').classList.toggle('weak', game.battery < 20);
  const hurtNow = surv.wounds.some((w) => !w.bandaged && w.type !== 'rash');
  $('q-book').classList.toggle('alert', hurtNow);
  if (game.peekUntil && performance.now() > game.peekUntil) lowerWatch();
  // Sin medidores, el cuerpo avisa: bordes rojos con poca salud, azulados con frío.
  $('hurt').style.opacity = clamp((38 - stats.health) / 38, 0, 1).toFixed(2);
  $('cold').style.opacity = clamp((30 - stats.warmth) / 30, 0, 1).toFixed(2);
  const nn = game.notes.length;
  const pc = paperCount(), pt = paperTotal(), lastPl = world.places.last;
  if (game.lastKnown && !game.panel) hint('solved', `Juntaste todo lo que dejó escrito. Puestas en orden, las hojas dicen dónde paró por última vez: hacia el ${dirTo(lastPl)}, cerca de la ruta. Quedó marcado en el mapa, en rojo.`, true);
  $('goal').textContent = pc === 0 ? 'Alguien acampó acá antes. Buscá sus cosas.'
    : game.lastKnown && !game.docs.includes('last') ? `Donde paró por última vez: hacia el ${dirTo(lastPl)}. Está en el mapa.`
    : nn < NOTES.length ? `Papeles ${pc} de ${pt}`
    : `La ruta: al final del sendero largo, hacia el ${ROAD_DIR}.` + (pc < pt ? ` Papeles ${pc} de ${pt}.` : '');
  $('compass').hidden = !surv.tools.brujula;
  $('q-book').dataset.n = nn || '';
  $('vignette').style.opacity = clamp((65 - stats.sanity) / 65, 0, 1).toFixed(2);
  if (game.panel === 'body' && surv.dirty) { drawBody(); markTabs(); }
  const warn = (k, text) => {
    if (stats[k] < 25 && !warned[k]) { warned[k] = true; msg(text); }
    if (stats[k] > 45) warned[k] = false;
  };
  warn('carb', 'Te faltan carbohidratos.'); warn('prot', 'Te faltan proteínas.'); warn('fat', 'Te faltan grasas.');
  warn('thirst', 'Tenés mucha sed.');
  warn('energy', 'Estás agotado. Necesitás dormir.');
  warn('warmth', 'Te estás congelando.');
  hints();
}

// ---------- Registro de partidas terminadas ----------
function logRun(end) {
  const hours = Math.floor(game.alive / HOUR);
  let log = [];
  try { log = JSON.parse(localStorage.getItem('nadie-mas-log')) || []; } catch { /* vacío */ }
  log.unshift({ days: Math.floor(hours / 24), hours: hours % 24, end, notes: game.notes.length, diff: game.diffName });
  try { localStorage.setItem('nadie-mas-log', JSON.stringify(log.slice(0, 12))); } catch { /* nada */ }
}
// La marca a pasar: la mayor cantidad de días entre las partidas terminadas en esta dificultad.
function readBest() {
  let log = [];
  try { log = JSON.parse(localStorage.getItem('nadie-mas-log')) || []; } catch { /* vacío */ }
  game.best = log.reduce((a, r) => (r.diff === game.diffName && r.days > a ? r.days : a), 0);
}
function showLog() {
  let log = [];
  try { log = JSON.parse(localStorage.getItem('nadie-mas-log')) || []; } catch { /* vacío */ }
  if (!log.length) return;
  const best = log.reduce((a, b) => (b.days * 24 + b.hours > a.days * 24 + a.hours ? b : a));
  const line = (r) => `${r.days} d ${r.hours} h · ${r.end} · ${r.notes} nota(s) · ${r.diff}`;
  $('log').hidden = false;
  $('log').innerHTML = '<b>Partidas anteriores</b>' + log.slice(0, 4).map((r) => `<span>${line(r)}</span>`).join('') + `<span class="best">Mejor marca: ${best.days} d ${best.hours} h</span>`;
}

function die() {
  game.running = false;
  logRun('murió por ' + surv.cause); hideSheet();
  if (document.exitPointerLock) document.exitPointerLock();
  const hours = Math.floor(game.alive / HOUR);
  $('ov-text').textContent = `Te venció ${surv.cause}. Sobreviviste ${Math.floor(hours / 24)} día(s) y ${hours % 24} hora(s). Nadie te encontró.`;
  $('ov-help').hidden = true;
  for (const el of document.querySelectorAll('.hint')) el.hidden = true;
  $('start').textContent = 'Volver a intentar';
  $('start').onclick = () => location.reload();
  $('overlay').hidden = false;
  clearSave();
  for (const id of ['hud', 'actions', 'cross', 'quick', 'book', 'progress']) $(id).hidden = true;
}

// Señal de humo: de día, sin lluvia y desde un claro puede verla alguien.
function tickSignal(dt) {
  for (const f of world.fires) {
    if (!f.signal) continue;
    if (f.fuel <= 0) { f.signal = 0; continue; }
    if (Math.random() < dt * 9) fireFX.signal({ x: f.x, y: f.y, z: f.z });
    if ((f.signal -= dt) > 0) continue;
    f.signal = 0;
    const open = world.isClearing(f.x, f.z), ok = world.day > 0.6 && weather.rain < 0.2;
    const chance = ok ? (open ? 0.42 : 0.12) + Math.min(0.2, game.dayN * 0.05) + (game.radio ? 0.4 : 0) : 0;   // si avisaste por radio, están mirando
    if (Math.random() < chance) return rescued();
    msg(!ok ? 'De noche o con lluvia el humo no se ve.' : open ? 'Nadie vio el humo. Habrá que insistir.' : 'El humo se pierde entre las copas. Desde un claro se vería mejor.');
    diary('Hice humo para que me vean. Nadie vino.');
  }
}
function rescued() {
  game.running = false; hideSheet();
  if (document.exitPointerLock) document.exitPointerLock();
  const hours = Math.floor(game.alive / HOUR);
  logRun('lo rescataron');
  document.querySelector('.over').textContent = 'Te encontraron';
  $('ov-text').textContent = `Primero un zumbido lejos. Después el motor encima, y la copa de los árboles aplastada por el viento. Alguien vio tu humo. Aguantaste ${Math.floor(hours / 24)} día(s) y ${hours % 24} hora(s).`
    + (game.notes.length ? ` Te llevás ${game.notes.length} nota(s) de quien no tuvo esa suerte.` : '');
  $('ov-help').hidden = true;
  for (const el of document.querySelectorAll('.hint')) el.hidden = true;
  $('start').textContent = 'Volver a jugar';
  $('start').onclick = () => location.reload();
  $('overlay').hidden = false;
  clearSave();
  for (const id of ['hud', 'actions', 'cross', 'quick', 'book', 'progress']) $(id).hidden = true;
}

function escape() {
  game.running = false; hideSheet();
  if (document.exitPointerLock) document.exitPointerLock();
  const hours = Math.floor(game.alive / HOUR), nn = game.notes.length;
  logRun('salió del bosque');
  document.querySelector('.over').textContent = 'Saliste del bosque';
  const nightEnd = world.day < 0.4, lost = stats.sanity < 40, days = Math.floor(hours / 24);
  const arrive = nightEnd ? 'Pisás el asfalto a oscuras. A lo lejos, dos faros que se acercan.' : 'Pisás el asfalto con el sol en la cara. A lo lejos, un auto.';
  const mind2 = lost ? ' Levantás la mano y, por un momento, no estás seguro de que sean reales. Mirás atrás: en el borde del bosque hay una pila de piedras que no estaba.'
    : ' Levantás la mano. Frenan.';
  const know = game.docs.includes('last') ? ' Llevás su última hoja en el bolsillo. Sus botas quedaron a cien pasos de acá, una al lado de la otra. Vos seguiste caminando.'
    : nn === NOTES.length ? ' Llevás sus cuatro notas en el bolsillo: él vio esta ruta y nunca llegó a pisarla.'
    : nn > 0 ? ` Leíste ${nn} de sus ${NOTES.length} notas. El resto se queda en el bosque, con él.` : ' Nunca supiste que alguien estuvo ahí antes que vos.';
  const time = ` Aguantaste ${days} día(s) y ${hours % 24} hora(s).` + (days >= 3 ? ' Más de lo que él escribió.' : '');
  $('ov-text').textContent = arrive + mind2 + know + time;
  $('ov-help').hidden = true;
  for (const el of document.querySelectorAll('.hint')) el.hidden = true;
  $('start').textContent = 'Volver a jugar';
  $('start').onclick = () => location.reload();
  $('overlay').hidden = false;
  clearSave();
  for (const id of ['hud', 'actions', 'cross', 'quick', 'book', 'progress']) $(id).hidden = true;
}

function setPaused(p) {
  if (!game.running) return;
  game.paused = p;
  $('overlay').hidden = !p;
  if (p) {
    hideSheet();
    $('ov-text').textContent = 'Pausa.';
    $('ov-help').hidden = true;
    $('start').textContent = 'Continuar';
    if (audio.ctx) audio.ctx.suspend();
  } else if (audio.ctx) audio.ctx.resume();
}

const bind = (id, key, min, apply) => {
  const el = $(id);
  el.value = Math.round(opts[key] * 100);
  el.oninput = () => { opts[key] = Math.max(min, el.value / 100); apply(); try { localStorage.setItem('nadie-mas-opts', JSON.stringify(opts)); } catch { /* nada */ } };
  apply();
};
bind('o-vol', 'vol', 0, () => audio.setVolume(opts.vol));
bind('o-sens', 'sens', 0.3, () => {});
bind('o-btn', 'btn', 0.8, () => document.documentElement.style.setProperty('--btn', opts.btn));
const check = (id, key, apply) => { const el = $(id); el.checked = !!opts[key]; el.onchange = () => { opts[key] = el.checked; apply(); try { localStorage.setItem('nadie-mas-opts', JSON.stringify(opts)); } catch { /* nada */ } }; apply(); };
check('o-classic', 'classic', () => document.body.classList.toggle('classic', opts.classic));
check('o-caps', 'caps', () => {});
const dSel = $('diff');
dSel.onchange = () => { if (!game.running) { game.diffName = dSel.value; game.diff = DIFFS[dSel.value]; readBest(); } };
const qSel = $('quality');
qSel.value = Q.chosen;
qSel.onchange = () => { saveQuality(qSel.value); location.reload(); };

$('start').onclick = () => {
  audio.start();
  if (!game.running) {
    game.running = true; dSel.disabled = true; $('log').hidden = true;
    for (const id of ['hud', 'actions', 'cross', 'quick']) $(id).hidden = false;
    setTimeout(() => msg('Recién amaneció. Tenés todo el día por delante.'), 1500);
    setTimeout(() => msg('Hay un sendero. Juntá palos y pasto seco para el fuego.'), 7500);
  }
  game.paused = false;
  $('overlay').hidden = true; $('newgame').hidden = true;
  lockPointer();
};

let last = performance.now(), idleFrames = 0;
// Pantalla de carga: el botón de empezar se habilita cuando bajaron texturas y modelos.
let startLabel = $('start').textContent, loaded = false;
$('start').disabled = true; $('start').textContent = 'Cargando…';
THREE.DefaultLoadingManager.onProgress = (url, n, total) => { if (!loaded) { $('loadbar').firstChild.style.width = Math.round((n / total) * 100) + '%'; $('start').textContent = `Cargando ${Math.round((n / total) * 100)}%`; } };
THREE.DefaultLoadingManager.onLoad = () => {
  idleFrames = 0;
  if (loaded) return;
  loaded = true; $('start').disabled = false; $('start').textContent = startLabel; $('loadbar').hidden = true;
};   // al terminar de cargar texturas, redibuja el fondo del menú
addEventListener('resize', () => { idleFrames = 0; });
function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - last) / 1000, dt = Math.min(0.05, raw);
  last = now;
  if (game.dream) { dreamTick(dt); if (post) post.render(); else renderer.render(scene, camera); return; }
  const live = game.running && !game.paused && !game.sleeping && !window.__freeze;
  if (live) { update(dt); if (raw < 0.5) adaptResolution(raw); }
  // En pausa, en el menú o con la pestaña oculta no se vuelve a dibujar: ahorra batería.
  if (document.hidden || (!live && idleFrames++ > 2)) return;
  if (live) idleFrames = 0;
  if (post) post.render(); else renderer.render(scene, camera);
}
// Partida guardada: se carga antes del menú, que ofrece continuarla o empezar de nuevo.
if (!params.has('nuevo') && loadGame()) {
  statParams();
  if (params.has('hora')) game.time = +params.get('hora');
  const h = Math.floor(game.time);
  $('ov-text').textContent = `Tenés una partida guardada: día ${game.dayN}, ${String(h).padStart(2, '0')}:${String(Math.floor((game.time - h) * 60)).padStart(2, '0')}.`;
  startLabel = 'Continuar'; if (loaded) $('start').textContent = startLabel;
  $('newgame').hidden = false; dSel.disabled = true;
}
$('newgame').onclick = () => { clearSave(); location.reload(); };
dSel.value = game.diffName;
readBest();
showLog();
// Primer cuadro detrás del menú.
player.pos.y = heightAt(player.pos.x, player.pos.z) + EYE;
camera.position.copy(player.pos);
camera.rotation.set(0, player.yaw, 0);
world.update(game.time, 0, player.pos, 0, weather); skyLight(0);
requestAnimationFrame(frame);
