import * as THREE from 'three';
import { createWorld, heightAt, waterDepth, WORLD } from './world.js';
import { PATHS, STREAM, ROAD, GULLIES, ROAD_DIR, lineDist } from './terrain.js';
import { GameAudio } from './audio.js';
import { Mind } from './mind.js';
import { pickQuality, saveQuality } from './quality.js';
import { loadTextures, ATLAS } from './textures.js';
import { createFireFX, createPost, createRain, createFireflies, createFootprints } from './fx.js';
import { U } from './vegetation.js';
import { Weather } from './weather.js';
import { Survival, renderBody, bodySummary, ITEMS } from './survival.js';
import { createHands } from './hands.js';
import { createFauna } from './fauna.js';
import { createPrey } from './prey.js';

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

const tex = loadTextures(Math.min(Q.aniso, renderer.capabilities.getMaxAnisotropy()), Q.atlas);
const world = createWorld(scene, tex, Q);
const fireFX = createFireFX(scene, tex.dot, Q.particles);
const rain = createRain(scene, Q.rain);
const flies = createFireflies(scene, tex.dot, Q.flies);
const prints = createFootprints(scene, tex.dot);
const hands = createHands(camera, Q, tex, ATLAS);
const post = Q.post ? createPost(renderer, scene, camera, Q) : null;
if (post) { post.uniforms.uExposure.value = 1.15; $('vignette').hidden = true; }

function resize() {
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(innerWidth, innerHeight, false);
  if (post) { post.composer.setPixelRatio(pixelRatio); post.composer.setSize(innerWidth, innerHeight); }
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  const scale = (innerHeight * pixelRatio) / (2 * Math.tan((camera.fov * Math.PI) / 360));
  fireFX.setScale(scale); flies.material.uniforms.uScale.value = scale;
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

// ---------- Estado ----------
// ---------- Opciones (se recuerdan en el dispositivo) y dificultad (se elige al empezar la partida) ----------
const opts = { vol: 1, sens: 1, btn: 1, classic: false, caps: false };
try { Object.assign(opts, JSON.parse(localStorage.getItem('nadie-mas-opts')) || {}); } catch { /* valores por defecto */ }
const DIFFS = {
  tranquila: { burn: 0.7, cold: 8, need: 0.8, scare: 1.5 },
  normal: { burn: 1, cold: 0, need: 1, scare: 1 },
  dura: { burn: 1.25, cold: -6, need: 1.2, scare: 0.7 },
};
const audio = new GameAudio(Q.hrtf);
audio.setVolume(opts.vol);
const surv = new Survival(msg);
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
};
if (params.has('cordura')) game.stats.sanity = +params.get('cordura');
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
window.__game = game; game.hands = hands; game.debugPrey = prey; game.do = (id) => doAction(id);
game.step = (n) => { for (let i = 0; i < n && game.running; i++) update(0.05); idleFrames = 0; };   // para pruebas

const { player, stats } = game;
const inv = surv.inv;
const fwd = new THREE.Vector3(), fwd3 = new THREE.Vector3(), tmpV = new THREE.Vector3();
let seenT = 0, saveT = 15, fellT = -9;
let stepDist = 0, bob = 0, target = null, tSec = 0, lastYaw = player.yaw, lastPitch = 0, pitchRate = 0, roll = 0;
let breathT = 2, waterT = 0, water = null, leechWarn = 0;

// ---------- Entrada ----------
const keys = new Set();
const input = { x: 0, y: 0 };
let locked = false, everLocked = false, dragging = false;
const KEYMAP = { KeyU: 'smoke', KeyZ: 'ember', KeyY: 'signal', KeyP: 'pause', KeyC: 'watch', KeyI: 'book', KeyJ: 'diary', KeyM: 'map', KeyK: 'k', KeyX: 'brand', KeyN: 'notes', KeyE: 'use', KeyG: 'alt', KeyH: 'boil', KeyQ: 'fire', KeyT: 'shelter', KeyR: 'sleep', KeyF: 'light', KeyB: 'body', KeyV: 'sip' };

addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (!game.running || game.paused || e.repeat) return;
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
  if (locked) { everLocked = true; setPaused(false); }
  else if (everLocked && game.running && !game.bodyOpen) setPaused(true);
});
function lockPointer() {
  if (isTouch || !canvas.requestPointerLock) return;
  try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch { /* sin bloqueo: se mira arrastrando */ }
}

const touchEl = $('touch'), stickEl = $('stick');
let joyId = null, lookId = null, joy0 = null, lookLast = null;
touchEl.addEventListener('pointerdown', (e) => {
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
const USE_LABEL = {
  crate: 'Abrir el cajón', tower: 'Subir a la torre', truck: 'Revisar la camioneta', well: 'Sacar agua del aljibe', blind: 'Subir al puesto', graves: 'Mirar las cruces', radio: 'Revisar la caseta', stone: 'Agarrar piedra', nut: 'Juntar nueces', root: 'Arrancar raíz', nest: 'Sacar los huevos',
  stick: 'Agarrar palo', bush: 'Comer bayas', mushroom: 'Juntar hongos', tinder: 'Juntar pasto seco (yesca)',
  leaf: 'Cortar hojas', herb: 'Juntar hierba', can: 'Agarrar lata', pack: 'Revisar mochila', log: 'Juntar leña', water: 'Beber',
};
function availableActions() {
  const a = [];
  if (game.busy) return a;
  if (target) {
    if (target.type === 'fire') {
      const f = target.fire;
      if (f.fuel <= 0) a.push(['use', surv.can === 'brasas' ? 'Encender con las brasas' : inv.yesca > 0 ? 'Encender (1 yesca)' : 'Encender (falta yesca)', 'E']);
      else {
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
      else {
        a.push(['use', r.n > 0 ? `Beber del colector (${r.n})` : 'Colector vacío', 'E']);
        if (r.n > 0 && surv.can && surv.can !== 'limpia') a.push(['alt', 'Llenar la lata', 'G']);
      }
    } else {
      a.push(['use', USE_LABEL[target.type], 'E']);
      if (target.type === 'water' && surv.can && surv.can !== 'limpia') a.push(['alt', 'Llenar la lata', 'G']);
      if (target.type === 'water' && surv.tools.lanza && inPond()) a.push(['k', 'Pescar', 'K']);
    }
  }
  const lit = target && target.type === 'fire' && target.fire.fuel > 0;
  if (lit || world.sheltered(player.pos)) a.push(['sleep', 'Dormir', 'R']);
  if (surv.can === 'sucia' || surv.can === 'limpia') a.push(['sip', surv.can === 'limpia' ? 'Beber de la lata' : 'Beber de la lata (sin hervir)', 'V']);
  if (surv.tools.lanza && prey.near && prey.near.d < 6 && !(target && (target.type === 'fire' || target.type === 'water'))) a.push(['k', 'Lanzar la lanza', 'K']);
  if (game.brand > 0) a.push(['brand', 'Apagar antorcha', 'X']);
  return a;
}
let actionSig = '';
function renderActions() {
  const acts = availableActions();
  const sig = acts.map((a) => a[0] + a[1]).join('|');
  if (sig === actionSig) return;
  actionSig = sig;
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
  hands.work(dur, holding);
  $('progress').hidden = false; $('progress').firstChild.textContent = label;
}
function stopBusy(finished) {
  const b = game.busy;
  game.busy = null; $('progress').hidden = true; actionSig = '';
  hands.stop();
  if (finished) b.done(); else { game.fishing = false; msg('Te moviste y lo dejaste a medias.'); }
}

function lightFire(f) {
  const ember = surv.can === 'brasas';   // con brasas no hace falta yesca y no falla
  if (!ember && inv.yesca < 1) { msg('Necesitás yesca: pasto seco, del amarillento.'); return; }
  audio.strike();
  startBusy('Encendiendo…', ember ? 2 : 3.5, () => {
    if (ember) { surv.can = 'vacia'; surv.ember = 0; f.fuel = 110; f.fake = false; msg('Las brasas prendieron enseguida.'); return; }
    inv.yesca--;
    const exposed = weather.rain > 0.1 && !f.roofed;
    const chance = exposed ? 0.5 - weather.rain * 0.3 : 0.92;
    if (Math.random() < chance) { f.fuel = 110; f.fake = false; msg('Prendió. Echale palos o leña para que dure.'); if (!game.firstFire) { game.firstFire = true; diary('Prendí fuego. Con fuego la noche es otra cosa.'); } }
    else msg(exposed ? 'La lluvia mojó la yesca. No prendió.' : 'La yesca se consumió sin prender. Probá de nuevo.');
  });
}

function lowerWatch() { game.peekUntil = 0; document.body.classList.remove('peek'); hands.lower(); }

function doAction(id) {
  if (game.sleeping || !game.running) return;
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
    inv.palo -= 3;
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
      world.buildShelter(p.x, p.z, player.yaw);
      msg('Refugio listo. Ahí abajo no te mojás, y podés dormir.');
    });
    return;
  }
  if (id === 'sleep') {
    const fire = target && target.type === 'fire' && target.fire.fuel > 0 ? target.fire : null;
    if (fire || world.sheltered(player.pos)) sleep(fire);
    else msg('Solo podés dormir junto a una fogata encendida o en un refugio.');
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
        inv[raw]--; inv[raw + 'C']++;
        msg('Listo: ' + RAW[raw][0] + ' al fuego.');
      }, RAW[raw][1]);
    } else if (surv.tools.lanza && prey.near && prey.near.d < 6 && !(target && target.type === 'water')) {
      game.fishing = true; hands.thrust(); setTimeout(() => { game.fishing = false; }, 520);
      const got = prey.hunt();
      if (got) { if (surv.add('carne')) { gotMeat(); msg(got === 'rabbit' ? 'Le diste al conejo.' : 'Le diste a la perdiz.'); setTimeout(() => hands.take('meat'), 560); } }
      else msg('Erraste. Salió disparado.');
    } else if (target && target.type === 'water' && surv.tools.lanza && inPond()) {
      game.fishing = true;
      startBusy('Pescando…', 6, () => {
        hands.thrust(); setTimeout(() => { game.fishing = false; }, 420);
        surv.wet = Math.max(surv.wet, 0.5);
        const good = (game.time > 5 && game.time < 8.5) || (game.time > 17 && game.time < 20.5);   // pican más al amanecer y al atardecer
        if (Math.random() < (good ? 0.7 : 0.42)) { if (surv.add('pescado')) { hands.take('fish'); msg('Ensartaste uno.'); } }
        else msg('Se te escapó.');
      });
    }
    return;
  }
  if (!target) return;
  const it = target.item;

  if (target.type === 'rig') {
    const r = target.rig;
    if (r.n < 1) { if (id === 'use') msg(r.type === 'collector' ? 'Está seco. Se llena cuando llueve.' : r.type === 'snare' ? 'Nada todavía. Los animales no se acercan si estás cerca.' : 'Todavía no cayó nada. Volvé más tarde.'); return; }
    if (r.type === 'snare' && id === 'use') { if (surv.add('carne')) { r.n = 0; hands.take('meat'); gotMeat(); } return; }
    if (r.type === 'trap' && id === 'use') { if (surv.add('pescado')) { r.n--; hands.take('fish'); } }
    else if (r.type === 'collector' && id === 'use') { r.n--; surv.drink(35, true); audio.drink(); hands.drink(null, tmpV.set(r.x, heightAt(r.x, r.z) + 0.6, r.z)); }
    else if (r.type === 'collector' && id === 'alt' && surv.can && surv.can !== 'limpia') { r.n--; surv.can = 'limpia'; audio.drink(); hands.take('can'); }
    return;
  }
  if (target.type === 'fire') {
    const f = target.fire;
    if (id === 'use' && f.fuel <= 0) return lightFire(f);
    if (id === 'use' && inv.palo > 0) { inv.palo--; f.fuel = Math.min(600, f.fuel + 36); f.fake = false; audio.pickup(); hands.give('stick'); }
    if (id === 'alt' && inv.lena > 0 && f.fuel > 0) { inv.lena--; f.fuel = Math.min(600, f.fuel + 125); f.fake = false; audio.pickup(); hands.give('log'); }
    if (id === 'smoke' && f.fuel > 0 && (inv.carne > 0 || inv.pescado > 0)) {
      const k = inv.carne > 0 ? 'carne' : 'pescado';
      startBusy('Ahumando…', 9, () => { if (inv[k] < 1) return; inv[k]--; inv.ahumado++; msg('Ahumado. Así no se echa a perder.'); }, RAW[k][1]);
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
  const take = (k, held, n = 1) => { if (!surv.add(k, n)) return false; it.alive = false; hands.take(held, at, grab); return true; };
  switch (target.type) {
    case 'stick': take('palo', 'stick'); break;
    case 'tinder': take('yesca', 'tinder'); break;
    case 'herb': take('hierba', 'herb'); break;
    case 'stone': take('piedra', 'stone'); break;
    case 'crate':
      startBusy('Abriendo el cajón…', 2.5, () => {
        it.alive = false; it.mesh.visible = false;
        surv.tools.manta = true; surv.add('pila', 2);
        msg('Una manta apolillada y dos pilas. La manta abriga igual.'); findDoc('cabin'); diary('Encontré una cabaña caída. Adentro, una manta. Alguien vivió acá.');
      });
      break;
    case 'truck':
      if (game.docs.includes('truck')) { msg('Ya la revisaste. No queda nada.'); break; }
      startBusy('Revisando la camioneta…', 3, () => { surv.add('pila'); if (!surv.can) surv.can = 'vacia'; else surv.add('yesca', 2); diary('Encontré una camioneta abandonada. Sin nafta. Se fue caminando.'); findDoc('truck'); });
      break;
    case 'well':
      surv.drink(40, true); audio.drink(); hands.drink(null, at);
      if (surv.can && surv.can !== 'limpia' && surv.can !== 'brasas') { surv.can = 'limpia'; msg('Llenaste la lata. Esta agua no hace falta hervirla.'); }
      if (findDoc('well')) diary('Hay un aljibe con agua buena. Lo marco en el mapa.');
      break;
    case 'blind':
      if (game.docs.includes('blind')) { msg('Desde acá arriba no se ve a nadie.'); break; }
      startBusy('Subiendo al puesto…', 3, () => { if (!surv.tools.filo) surv.tools.filo = true; else surv.add('hierba', 2); stats.sanity = clamp(stats.sanity - 5); diary('Un puesto de caza. Quien lo usó dejó un cuchillo y una libreta que prefiero no releer.'); findDoc('blind'); });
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
    case 'tower':
      startBusy('Subiendo a la torre…', 4, () => {
        seen.fill(1);
        msg(`Desde arriba se ve todo el bosque. La ruta queda hacia el ${ROAD_DIR}. Lo anotás en el mapa.`); diary('Subí a una torre de vigilancia. Dibujé el mapa entero.');
      });
      break;
    case 'nut': take('nuez', 'nut', 2); break;
    case 'root': take('raiz', 'root'); break;
    case 'nest': take('huevo', 'egg', 2); break;
    case 'leaf':
      if (!surv.add('hoja', 3)) break;
      it.full = false; it.regrow = HOUR * 20; it.mesh.scale.multiplyScalar(0.5); it.mesh.updateMatrix(); audio.pickup(); hands.take('leaf', at);
      break;
    case 'log':
      if (it.left <= 0) { msg('A este tronco no le queda leña suelta.'); break; }
      if (!surv.add('lena')) break;
      it.left--; audio.pickup(); hands.take('log', at);
      if (!surv.tools.filo && Math.random() < 0.12) { surv.hurt('cut', false); msg('Te clavaste una astilla en el brazo.'); }
      break;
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
      it.full = false; it.regrow = HOUR * 30;
      surv.eat(20, it.toxic); stats.thirst = clamp(stats.thirst + 3); hands.eat('berry', at, () => { it.part.visible = false; audio.eat(); });
      if (it.toxic) msg('Estas bayas eran más oscuras. Tienen un gusto amargo.');
      break;
    case 'mushroom':
      if (take('hongo', 'mushroom') && it.toxic) surv.toxicMush++;
      break;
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
// La libreta tiene cinco pestañas: cuerpo, mochila, mapa, notas y diario. `name` es la sección abierta.
const SECTIONS = ['body', 'pack', 'notes', 'diary'];
let lastTab = 'pack';
function openPanel(name, arg) {
  for (const id of SECTIONS) $(id).hidden = id !== name;
  $('book').hidden = !name;
  game.panel = name; game.bodyOpen = !!name; game.notesOpen = name === 'notes';
  if (name === 'body') drawBody();
  if (name === 'notes') {
    noteTab = (arg && arg.tab) || 'notas';
    reading = arg && arg.page !== undefined ? arg.page : null;   // sin página pedida se abre la lista
    noteGlitch = stats.sanity < 35 && !(arg && arg.page !== undefined) && Math.random() < 0.6;
    drawNotes();
  }
  if (name === 'pack') drawPack();
  if (name === 'diary') drawDiary();
  if (name) lastTab = name === 'notes' && noteTab === 'mapa' ? 'map' : name;
  markTabs();
  if (name) { if (document.exitPointerLock && locked) document.exitPointerLock(); } else lockPointer();
}
function markTabs() {
  const on = game.panel === 'notes' ? (noteTab === 'mapa' ? 'map' : 'notes') : game.panel;
  for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('on', b.dataset.t === on);
  $('tab-body').classList.toggle('alert', surv.wounds.some((w) => !w.bandaged));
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
game.docs = []; game.hintLog = [];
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
  openPanel('notes', { page: game.notes.length + game.docs.length - 1 });
  return true;
}
function findNote() {
  const text = NOTES[game.notes.length];
  if (!text) { msg('La mochila está vacía.'); return; }
  game.notes.push(text);
  diary('Encontré una mochila con una nota. No soy el primero que se pierde acá.');
  openPanel('notes', { page: game.notes.length - 1 });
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
  $('body-info').textContent = bodySummary(surv);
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
  ['Filo de piedra', '2 piedras', () => inv.piedra >= 2 && !surv.tools.filo, () => { inv.piedra -= 2; surv.tools.filo = true; msg('Tallaste un filo. Cortar leña ya no te lastima.'); }],
  ['Lanza', '1 palo, y tener un filo', () => inv.palo >= 1 && surv.tools.filo && !surv.tools.lanza, () => { inv.palo--; surv.tools.lanza = true; msg('Afilaste una lanza. Sirve para pescar en la laguna.'); }],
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
    inv.palo -= 4; world.buildRig('trap', player.pos.x, player.pos.z);
    openPanel(null); msg('Dejaste la trampa en la corriente. Volvé en unas horas.');
  }, () => !surv.tools.filo],
  ['Colector de lluvia', '2 palos y 4 hojas', () => inv.palo >= 2 && inv.hoja >= 4 && waterDepth(player.pos.x + fwd.x * 1.5, player.pos.z + fwd.z * 1.5) < -0.2, () => {
    inv.palo -= 2; inv.hoja -= 4; world.buildRig('collector', player.pos.x + fwd.x * 1.5, player.pos.z + fwd.z * 1.5);
    openPanel(null); msg('Cuando llueva se va a llenar de agua limpia.');
  }],
);
RECIPES.push(['Poncho de hojas', '8 hojas', () => inv.hoja >= 8, () => { inv.hoja -= 8; surv.tools.poncho = true; msg('Con el poncho te mojás menos y pasás menos frío.'); }, () => surv.tools.poncho]);
RECIPES.push(['Trampa de lazo', '2 palos y 2 hojas, en tierra seca', () => inv.palo >= 2 && inv.hoja >= 2 && waterDepth(player.pos.x + fwd.x * 1.5, player.pos.z + fwd.z * 1.5) < -0.2, () => {
  inv.palo -= 2; inv.hoja -= 2; world.buildRig('snare', player.pos.x + fwd.x * 1.5, player.pos.z + fwd.z * 1.5);
  openPanel(null); msg('Dejaste el lazo. Alejate: mientras estés cerca no cae nada.');
}]);
// La carne y el pescado frescos se echan a perder; se anota cuándo los conseguiste.
function gotMeat() { surv.fresh.carne = Math.max(surv.fresh.carne || 0, 0) || FRESH; }
const FRESH = 1500;   // un día entero de juego
const FOODS = [
  ['ahumado', 'Ahumado', () => surv.eat(36, false)],
  ['carneC', 'Carne asada', () => surv.eat(50, false)],
  ['carne', 'Carne cruda', () => { surv.eat(14, false); if (Math.random() < 0.6) surv.parasiteIn = 25; msg('Cruda. Mala idea, probablemente.'); }],
  ['pescadoC', 'Pescado asado', () => surv.eat(45, false)],
  ['pescado', 'Pescado crudo', () => { surv.eat(12, false); if (Math.random() < 0.5) surv.parasiteIn = 25; msg('Crudo. Ojalá no te caiga mal.'); }],
  ['nuez', 'Nueces', () => surv.eat(9, false)],
  ['huevoC', 'Huevo asado', () => surv.eat(26, false)],
  ['huevo', 'Huevo crudo', () => { surv.eat(10, false); if (Math.random() < 0.2) surv.parasiteIn = 25; }],
  ['raizC', 'Raíz asada', () => surv.eat(20, false)],
  ['raiz', 'Raíz cruda', () => { surv.eat(6, false); stats.thirst = clamp(stats.thirst - 4); msg('Dura y amarga. Asada debe ser otra cosa.'); }],
  ['hongoC', 'Hongos asados', (bad) => surv.eat(22, bad)],
  ['hongo', 'Hongos', (bad) => surv.eat(13, bad)],
];
function drawPack() {
  const box = $('pack-list');
  box.textContent = '';
  const row = (name, detail, ok, run, verb) => {
    const b = document.createElement('button');
    b.className = 'rec'; b.disabled = !ok;
    b.innerHTML = `<b>${name}</b><span>${detail}</span><i>${verb}</i>`;
    b.onclick = () => { run(); audio.pickup(); if (game.panel === 'pack') drawPack(); };
    box.appendChild(b);
  };
  const head = (t) => { const h = document.createElement('h3'); h.textContent = t; box.appendChild(h); };
  const tools = [surv.tools.filo && 'filo de piedra', surv.tools.lanza && 'lanza'].filter(Boolean);
  head('Fabricar');
  for (const [name, need, ok, run, hide] of RECIPES) {
    if (hide && hide()) continue;
    const done = (name === 'Filo de piedra' && surv.tools.filo) || (name === 'Lanza' && surv.tools.lanza);
    if (!done) row(name, need, ok(), run, 'Hacer');
  }
  if (tools.length) { const pp = document.createElement('p'); pp.textContent = 'Tenés: ' + tools.join(', ') + '.'; box.appendChild(pp); }
  const foods = FOODS.filter(([k]) => inv[k] > 0);
  if (foods.length) head('Comer');
  for (const [k, name, eat] of foods) row(name, `tenés ${inv[k]}`, true, () => { const bad = k.startsWith('hongo') && surv.mushroomIsBad(); inv[k]--; eat(bad); audio.eat(); }, 'Comer');
}

// ---------- Guardado ----------
const SAVE_KEY = 'nadie-mas-1';
function saveGame() {
  if (!game.running) return;
  const gone = [], empty = [], logs = [];
  world.items.forEach((it, i) => {
    if (!it.alive) gone.push(i); else if (it.full === false) empty.push([i, Math.round(it.regrow)]);
    if (it.left !== undefined && it.left < 3) logs.push([i, it.left]);
  });
  const data = {
    v: 1, seed: WORLD.seed, diff: game.diffName, time: game.time, dayN: game.dayN, alive: game.alive, pos: [player.pos.x, player.pos.z, player.yaw], battery: game.battery, brand: game.brand, notes: game.notes.length,
    surv: surv.save(), weather: [weather.kind, weather.left, weather.cloud, weather.rain, weather.wind],
    fires: world.fires.map((f) => [f.x, f.z, f.fuel]), shelters: world.shelters.map((sh) => [sh.x, sh.z, sh.yaw, sh.bed ? 1 : 0, sh.wall ? 1 : 0]),
    rigs: world.rigs.map((r) => [r.type, r.x, r.z, r.n, Math.round(r.t)]), ghost: game.ghostMarks, hints: game.hints, hintLog: game.hintLog, docs: game.docs, radio: game.radio ? 1 : 0, diary: game.diary, fogDay: game.fogDay ? 1 : 0, firstFire: game.firstFire ? 1 : 0,
    cairns: world.cairns.map((c) => [c.position.x, c.position.z, c.userData.mine ? 1 : 0]), ni: world.items.length, gone, empty, logs, seen: Array.from(seen).join(''),
  };
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch { /* sin almacenamiento: se juega sin guardar */ }
}
function clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch { /* nada */ } }
function loadGame() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { return false; }
  if (!d || d.v !== 1) return false;
  game.diffName = DIFFS[d.diff] ? d.diff : 'normal'; game.diff = DIFFS[game.diffName];
  game.time = d.time; game.dayN = d.dayN; game.alive = d.alive; game.battery = d.battery; game.brand = d.brand || 0;
  player.pos.x = d.pos[0]; player.pos.z = d.pos[1]; player.yaw = d.pos[2];
  surv.load(d.surv);
  [weather.kind, weather.left, weather.cloud, weather.rain, weather.wind] = d.weather;
  game.notes = NOTES.slice(0, d.notes);
  for (const [x, z, fuel] of d.fires) world.buildFire(x, z).fuel = fuel;
  for (const [x, z, yaw, bed, wall] of d.shelters) { const sh = world.buildShelter(x, z, yaw); if (bed) world.upgradeShelter(sh, 'bed'); if (wall) world.upgradeShelter(sh, 'wall'); }
  for (const [type, x, z, n, t] of d.rigs || []) world.buildRig(type, x, z, n, t);
  game.ghostMarks = d.ghost || []; game.hints = d.hints || {}; game.hintLog = d.hintLog || []; game.docs = d.docs || []; game.radio = !!d.radio; game.diary = d.diary || []; game.fogDay = !!d.fogDay; game.firstFire = !!d.firstFire;
  for (const [x, z, mine] of d.cairns) world.addCairn(x, z, !!mine);
  // Si cambió la cantidad de objetos del mundo (versión nueva del juego), las listas viejas no sirven.
  if (d.ni !== world.items.length) { d.gone = []; d.empty = []; d.logs = []; }
  for (const i of d.gone) { const it = world.items[i]; if (it) { it.alive = false; it.mesh.visible = false; } }
  for (const [i, regrow] of d.empty) {
    const it = world.items[i]; if (!it) continue;
    it.full = false; it.regrow = regrow;
    if (it.part) it.part.visible = false; else { it.mesh.scale.multiplyScalar(0.5); it.mesh.updateMatrix(); }
  }
  for (const [i, left] of d.logs) if (world.items[i]) world.items[i].left = left;
  for (let i = 0; i < 400; i++) seen[i] = d.seen[i] === '1' ? 1 : 0;
  return true;
}
addEventListener('pagehide', saveGame);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveGame(); });

function sleep(fire) {
  game.sleeping = true;
  $('fade').classList.add('on');
  const wake = () => {
    const night = game.time >= 19 || game.time < 6;
    let hours = night ? ((6.5 - game.time + 24) % 24) : 3;
    hours = Math.min(hours, 9);
    const disturbed = stats.sanity < 40;
    if (disturbed) hours = Math.min(hours, 1.5 + Math.random() * 2);
    const roofed = world.sheltered(player.pos), soaked = weather.rain > 0.2 && !roofed;
    advanceHours(hours);
    weather.left -= hours * HOUR * 0.5;
    const sh = world.shelterAt(player.pos), bed = !!(sh && sh.bed);
    stats.energy = clamp(stats.energy + hours * (bed ? 16 : roofed ? 13 : 10));
    stats.hunger = clamp(stats.hunger - hours * 2.5);
    stats.thirst = clamp(stats.thirst - hours * 3.5);
    stats.sanity = clamp(stats.sanity + (disturbed ? 3 : hours * (roofed ? 6 : 5)));
    stats.stamina = 100;
    const warmNight = !!fire && fire.fuel - hours * 14 > 0;
    if (surv.rest(hours, !soaked && (roofed || warmNight))) setTimeout(() => msg('La fiebre bajó. Te sentís mejor.'), 3000);
    // Pasar la noche a la intemperie sin que el fuego aguante te resfría.
    if (night && !roofed && !warmNight && !disturbed) { surv.chill = 130; setTimeout(() => msg('Amaneciste con fiebre. Dormir al descubierto y sin fuego pasa factura.'), 3200); }
    if (bed) stats.sanity = clamp(stats.sanity + hours * 1.5);
    if (fire) { stats.warmth = clamp(Math.max(stats.warmth, 55)); fire.fuel = Math.max(0, fire.fuel - hours * 14); }
    else if (night) stats.warmth = clamp(stats.warmth - 25);
    if (soaked) { surv.wet = 1; stats.warmth = clamp(stats.warmth - 25); stats.health = clamp(stats.health - 6); }
    $('fade').classList.remove('on');
    game.sleeping = false;
    if (disturbed) {
      msg('Algo te despertó.');
      mind.trigger(0, Math.random() < 0.5 ? 'breath' : 'whisper');
    } else if (soaked) msg('Dormiste bajo la lluvia. Estás empapado y helado.');
    else if (fire) msg(fire.fuel > 0 ? 'Dormiste. El fuego sigue encendido.' : 'Dormiste. El fuego se apagó.');
    else msg('Dormiste en el refugio. Sin fuego, la noche se hizo larga.');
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
  world.update(18.25, dt, camera.position, tSec, weather);   // siempre al caer la tarde, sea la hora que sea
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
    if (surv.wounds.length) bits.push('La herida me late.');
    if (surv.fever) bits.push('Tengo fiebre.');
    if (st.sanity < 40) bits.push('Anoche no estaba solo. O sí. No sé.');
    if (game.dayN === 4) bits.push('Amaneció con escarcha. Las noches vienen más frías.');
    diary(bits.length ? bits.join(' ') : 'Otro día. Sigo entero.');
  }
}

// ---------- Bucle ----------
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
  const sprint = (keys.has('ShiftLeft') || Math.hypot(input.x, input.y) > 0.93) && moving && my < 0 && !surv.winded && stats.energy > 5;
  const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
  fwd.set(-sin, 0, -cos);
  const depth = waterDepth(player.pos.x, player.pos.z);
  const wading = depth > 0.25;
  const legHurt = surv.wounds.some((w) => w.part > 1 && w.type === 'cut' && !w.bandaged);
  const speed = (sprint ? 5.6 : 3.2) * (wading ? 0.55 : 1) * (stats.energy < 10 ? 0.7 : 1) * (surv.overloaded ? 0.8 : 1) * (legHurt ? 0.85 : 1);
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
        surv.hurt('cut', true); stats.health = clamp(stats.health - 9); stats.stamina = clamp(stats.stamina - 45);
        msg('Corriste cuesta abajo y rodaste por la pendiente.');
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
  camera.rotation.set(player.pitch + Math.sin(bob * 2) * 0.004, player.yaw, roll + Math.sin(tSec * 0.7) * 0.025 * (mad + sick * 0.6));
  camera.updateMatrixWorld();

  weather.mist = game.fogDay ? 1 : 0;
  weather.burn = game.diff.burn * pace();   // la leña rinde lo mismo por noche aunque la noche dure más
  world.update(game.time, dt, player.pos, tSec, weather);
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
  surv.update(dt, { day: world.day, cloud: weather.cloud, rain: weather.rain, byFire, wading, sheltered, moving, sprint, lightOn: game.lightOn || game.brand > 0, need: game.diff.need, cold: game.diff.cold - Math.min(9, (game.dayN - 1) * 1.5), pace: pace(), walled: !!(world.shelterAt(player.pos) || {}).wall });
  if (stats.health <= 0) return die();
  if (world.roadDist(player.pos) < 2.4) return escape();
  // Tropezar corriendo a oscuras, y sanguijuelas en el agua
  const dark = night > 0.7 && !game.lightOn && game.brand <= 0 && !byFire;
  // Caminar a oscuras se puede, pero cuesta: tropezones que te dejan sin aliento.
  if (moving && !sprint && dark && Math.random() < dt * 0.012) { stats.stamina = clamp(stats.stamina - 22); msg('Tropezás a oscuras. Sin luz no ves dónde pisás.'); }
  if (sprint && depth > 0.05 && !inPond() && Math.random() < dt * 0.22) { surv.wet = 1; stats.stamina = clamp(stats.stamina - 30); msg('Resbalaste en las piedras del arroyo. Quedaste empapado.'); }
  if (sprint && dark && Math.random() < dt * 0.05) {
    surv.hurt('cut', true); stats.stamina = clamp(stats.stamina - 35);
    msg('Tropezaste con una raíz. Te cortaste la pierna.');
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

  const scared = Math.max(mad, stats.energy < 10 ? 0.6 : 0, stats.warmth < 25 ? 0.8 : 0);
  hands.update(dt, { torch: game.lightOn, brand: game.brand > 0, spear: !!game.fishing, lit, warm: byFire && !moving && fireNear.dist < 3.2, bob, tremble: scared, moving: moving ? 1 : 0, sprint, yawRate: turn, pitchRate, t: tSec });
  prey.update(dt, { pos: player.pos, moving, sprint, slow: mag < 0.6, day: world.day, rain: weather.rain });
  fauna.update(dt, { pos: player.pos, yaw: player.yaw, day: world.day, moving, lightOn: game.lightOn, sanity: stats.sanity, rain: weather.rain, fogRange: env.fogRange, t: tSec });

  if ((waterT -= dt) <= 0) { waterT = 0.5; water = world.nearestWater(player.pos); }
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
  ['hunger', 'Hambre', '#c99a4c', '<path d="M22 17c-3.500-2.200-8 .2-8 5.600 0 4.600 3 8.200 5.400 8.200 1.100 0 1.600-.6 2.600-.6s1.500.6 2.600.6c2.400 0 5.400-3.600 5.400-8.200 0-5.400-4.500-7.800-8-5.600zM22 17c0-2.200 1-3.800 3-4.600"/>'],
  ['thirst', 'Sed', '#5c9cc4', '<path d="M22 12.500s6.500 7.400 6.500 12a6.500 6.500 0 0 1-13 0c0-4.600 6.500-12 6.500-12z"/>'],
  ['energy', 'Energía', '#b7c060', '<path d="M28.500 24.800A8 8 0 0 1 19.200 14a8 8 0 1 0 9.300 10.800z"/>'],
  ['warmth', 'Calor', '#d27a3c', '<path d="M22 12c1 4.400 5.600 6 5.600 11a5.600 5.600 0 0 1-11.200 0c0-2.200 1-3.400 2.200-4.600.2 2.200 1 3 1.800 3C19.800 18.600 20 15 22 12z"/>'],
  ['sanity', 'Cordura', '#9a86c4', '<path d="M11.500 22s3.800-6.200 10.500-6.200S32.500 22 32.500 22s-3.800 6.200-10.500 6.200S11.500 22 11.500 22z"/><circle cx="22" cy="22" r="2.800"/>'],
  ['stamina', 'Aliento', '#aab4a0', '<path d="M13 18h10.500a3 3 0 1 0-3-3M13 22h15.500a3 3 0 1 1-3 3M13 26h6.500"/>'],
];
$('gauges').innerHTML = GAUGES.map(([k, name, c, icon]) =>
  `<div class="g" data-k="${k}" data-name="${name}" style="--c:${c}" title="${name}"><svg viewBox="0 0 44 44"><circle class="bg" cx="22" cy="22" r="19"/><circle class="val" cx="22" cy="22" r="19"/><g class="ic">${icon}</g></svg></div>`).join('');
const gaugeEls = [...document.querySelectorAll('.g')].map((el) => ({ el, k: el.dataset.k, val: el.querySelector('.val') }));

// Pistas: cada una aparece una sola vez, cuando la situación se da por primera vez.
let hintT = 6;
function hint(id, text) {
  if (game.hints[id] || hintT > 0) return;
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
  if (surv.wounds.length) hint('herida', 'Estás herido. En la libreta, pestaña Cuerpo, tocá la herida para tratarla con una hoja.');
  if (surv.wet > 0.4) hint('mojado', 'Mojado perdés calor rápido. Secate junto al fuego o bajo un refugio.');
  if (stats.sanity < 50) hint('cordura', 'La cordura baja en la oscuridad. Sube junto al fuego y con la luz del día.');
  if (game.notes.length && !game.panel) hint('notas', 'Todo lo escrito queda en la libreta, pestaña Papeles. El mapa se completa al caminar y marca los lugares que encontrás.');
  if (game.alive > 150) hint('reloj', 'El reloj (el botón redondo con un reloj) muestra la hora y tus medidores: salud, hambre, sed, energía, calor, cordura y aliento.');
  if (surv.can) hint('lata', 'Con la lata: llenala en el agua, hervila en la fogata y tomá sin riesgo.');
  if (inv.hongo >= 1) hint('hongo', 'Los hongos con pintas claras son tóxicos, y asarlos no lo arregla.');
  if (game.steep) hint('pendiente', 'Las pendientes fuertes se bajan despacio. Corriendo, te caés.');
  if (world.shelters.length) hint('refugio', 'Dentro del refugio, la mochila ofrece una cama de hojas y una pared de ramas.');
  if (surv.fever) hint('fiebre', 'Tenés fiebre. Se va durmiendo seco y abrigado.');
  if (game.battery < 25) hint('pilas', 'Quedan pocas pilas. Una antorcha de palo y yesca alumbra sin gastarlas.');
  if (prey.near && prey.near.d < 14) hint('presa', 'Un animal chico. Si te acercás despacio te deja llegar; con la lanza se caza, o dejá un lazo y alejate.');
  if (surv.tools.filo && !surv.tools.lanza) hint('filo', 'Con el filo y un palo hacés una lanza para pescar en la laguna.');
}

let hudT = 0, actT = 0, warned = {}, invSig = '', statusSig = '';
function hud(dt) {
  if ((actT -= dt) <= 0) { actT = 0.1; renderActions(); $('cross').classList.toggle('hot', !!target); }
  if ((hudT -= dt) > 0) return;
  hudT = 0.2;
  for (const g of gaugeEls) {
    const v = stats[g.k];
    g.val.style.strokeDashoffset = (119.4 * (1 - v / 100)).toFixed(1);
    g.el.classList.toggle('low', v < 25);
  }
  const h = Math.floor(game.time), m = Math.floor((game.time - h) * 60);
  $('clock-time').textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  $('clock-day').textContent = `Día ${game.dayN}`;
  $('dial-orb').style.transform = `rotate(${((game.time - 12) / 24) * 360}deg)`;
  $('dial-orb').style.opacity = 0.45 + world.day * 0.55;

  // Mochila: una etiqueta por cosa que llevás, y una barra de peso
  const chips = Object.keys(inv).filter((k) => inv[k] > 0).map((k) => [ITEMS[k].name, inv[k]]);
  if (surv.tools.filo) chips.push(['Filo', '']);
  if (surv.tools.lanza) chips.push(['Lanza', '']);
  if (game.brand > 0) chips.push(['Antorcha', Math.ceil(game.brand) + ' s']);
  if (surv.tools.poncho) chips.push(['Poncho', '']);
  if (surv.tools.manta) chips.push(['Manta', '']);
  if (surv.can) chips.push(['Lata', surv.can === 'vacia' ? 'vacía' : surv.can === 'sucia' ? 'sin hervir' : surv.can === 'brasas' ? 'con brasas' : 'agua limpia']);
  const sig = chips.join('|');
  if (sig !== invSig) { invSig = sig; $('inv').innerHTML = chips.map(([n, v]) => `<span>${n}<b>${v}</b></span>`).join(''); }
  $('weight').firstChild.style.width = Math.min(100, surv.weight() * 10) + '%';
  $('weight').classList.toggle('heavy', surv.overloaded);
  const st = surv.statuses().join('|');
  if (st !== statusSig) { statusSig = st; $('status').innerHTML = st ? st.split('|').map((t) => `<span>${t}</span>`).join('') : ''; }

  $('batt').style.strokeDashoffset = (135.1 * (1 - game.battery / 100)).toFixed(1);
  $('q-light').classList.toggle('on', game.lightOn);
  $('q-light').classList.toggle('weak', game.battery < 20);
  const hurtNow = surv.wounds.some((w) => !w.bandaged);
  $('q-book').classList.toggle('alert', hurtNow);
  if (game.peekUntil && performance.now() > game.peekUntil) lowerWatch();
  // Sin medidores, el cuerpo avisa: bordes rojos con poca salud, azulados con frío.
  $('hurt').style.opacity = clamp((38 - stats.health) / 38, 0, 1).toFixed(2);
  $('cold').style.opacity = clamp((30 - stats.warmth) / 30, 0, 1).toFixed(2);
  const nn = game.notes.length;
  $('goal').textContent = nn === 0 ? 'Alguien acampó acá antes. Buscá sus cosas.' : nn < NOTES.length ? `Notas ${nn} de ${NOTES.length}` : `La ruta: al final del sendero largo, hacia el ${ROAD_DIR}.`;
  $('q-book').dataset.n = nn || '';
  $('vignette').style.opacity = clamp((65 - stats.sanity) / 65, 0, 1).toFixed(2);
  if (game.panel === 'body' && surv.dirty) { drawBody(); markTabs(); }
  const warn = (k, text) => {
    if (stats[k] < 25 && !warned[k]) { warned[k] = true; msg(text); }
    if (stats[k] > 45) warned[k] = false;
  };
  warn('hunger', 'Tenés hambre.');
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
  logRun('murió por ' + surv.cause);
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
  game.running = false;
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
  game.running = false;
  if (document.exitPointerLock) document.exitPointerLock();
  const hours = Math.floor(game.alive / HOUR), nn = game.notes.length;
  logRun('salió del bosque');
  document.querySelector('.over').textContent = 'Saliste del bosque';
  const nightEnd = world.day < 0.4, lost = stats.sanity < 40, days = Math.floor(hours / 24);
  const arrive = nightEnd ? 'Pisás el asfalto a oscuras. A lo lejos, dos faros que se acercan.' : 'Pisás el asfalto con el sol en la cara. A lo lejos, un auto.';
  const mind2 = lost ? ' Levantás la mano y, por un momento, no estás seguro de que sean reales. Mirás atrás: en el borde del bosque hay una pila de piedras que no estaba.'
    : ' Levantás la mano. Frenan.';
  const know = nn === NOTES.length ? ' Llevás sus cuatro notas en el bolsillo: él vio esta ruta y nunca llegó a pisarla.'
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
dSel.onchange = () => { if (!game.running) { game.diffName = dSel.value; game.diff = DIFFS[dSel.value]; } };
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
  if (game.dream) { dreamTick(dt); if (post) post.composer.render(); else renderer.render(scene, camera); return; }
  const live = game.running && !game.paused && !game.sleeping && !window.__freeze;
  if (live) { update(dt); if (raw < 0.5) adaptResolution(raw); }
  // En pausa, en el menú o con la pestaña oculta no se vuelve a dibujar: ahorra batería.
  if (document.hidden || (!live && idleFrames++ > 2)) return;
  if (live) idleFrames = 0;
  if (post) post.composer.render(); else renderer.render(scene, camera);
}
// Partida guardada: se carga antes del menú, que ofrece continuarla o empezar de nuevo.
if (!params.has('nuevo') && loadGame()) {
  if (params.has('cordura')) game.stats.sanity = +params.get('cordura');
  if (params.has('hora')) game.time = +params.get('hora');
  const h = Math.floor(game.time);
  $('ov-text').textContent = `Tenés una partida guardada: día ${game.dayN}, ${String(h).padStart(2, '0')}:${String(Math.floor((game.time - h) * 60)).padStart(2, '0')}.`;
  startLabel = 'Continuar'; if (loaded) $('start').textContent = startLabel;
  $('newgame').hidden = false; dSel.disabled = true;
}
$('newgame').onclick = () => { clearSave(); location.reload(); };
dSel.value = game.diffName;
showLog();
// Primer cuadro detrás del menú.
player.pos.y = heightAt(player.pos.x, player.pos.z) + EYE;
camera.position.copy(player.pos);
camera.rotation.set(0, player.yaw, 0);
world.update(game.time, 0, player.pos, 0, weather);
requestAnimationFrame(frame);
