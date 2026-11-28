import * as THREE from 'three';
import { createWorld, heightAt, waterDepth } from './world.js';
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

const HOUR = 25;            // segundos reales por hora de juego (un día = 10 min)
const EYE = 1.65;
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
const audio = new GameAudio(Q.hrtf);
const surv = new Survival(msg);
const weather = new Weather(params.get('clima'));
weather.onThunder = (far) => audio.thunder(far);
const fauna = createFauna(scene, audio);
const game = {
  world, audio, Q, renderer, surv, weather, fauna,
  player: { pos: new THREE.Vector3(0, 0, 0), yaw: -2.2, pitch: 0 },
  stats: surv.stats,
  time: 16.5, dayN: 1, alive: 0,
  lightOn: false, battery: 100, flicker: 0,
  running: false, paused: false, sleeping: false, bodyOpen: false, busy: null,
};
if (params.has('cordura')) game.stats.sanity = +params.get('cordura');
if (params.has('hora')) game.time = +params.get('hora');
if (params.has('palos')) { surv.inv.palo = +params.get('palos'); surv.inv.yesca = 3; surv.inv.hoja = 6; }
const mind = game.mind = new Mind(game);
window.__game = game; game.hands = hands;
game.step = (n) => { for (let i = 0; i < n && game.running; i++) update(0.05); idleFrames = 0; };   // para pruebas

const { player, stats } = game;
const inv = surv.inv;
const fwd = new THREE.Vector3(), fwd3 = new THREE.Vector3(), tmpV = new THREE.Vector3();
let stepDist = 0, bob = 0, target = null, tSec = 0, lastYaw = player.yaw, lastPitch = 0, pitchRate = 0, roll = 0, sprintToggle = false;
let breathT = 2, waterT = 0, water = null, leechWarn = 0;

// ---------- Entrada ----------
const keys = new Set();
const input = { x: 0, y: 0 };
let locked = false, everLocked = false, dragging = false;
const KEYMAP = { KeyN: 'notes', KeyE: 'use', KeyG: 'alt', KeyH: 'boil', KeyQ: 'fire', KeyT: 'shelter', KeyR: 'sleep', KeyF: 'light', KeyB: 'body', KeyV: 'sip' };

addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (!game.running || game.paused || e.repeat) return;
  if (KEYMAP[e.code]) doAction(KEYMAP[e.code]);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

function look(dx, dy, k) {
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
    const d = Math.hypot(dx, dy), max = 50;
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
const USE_LABEL = {
  stick: 'Agarrar palo', bush: 'Comer bayas', mushroom: 'Comer hongos', tinder: 'Juntar pasto seco (yesca)',
  leaf: 'Cortar hojas', herb: 'Juntar hierba', can: 'Agarrar lata', pack: 'Revisar mochila', log: 'Juntar leña', water: 'Beber',
};
function availableActions() {
  const a = [];
  if (game.busy) return a;
  if (target) {
    if (target.type === 'fire') {
      const f = target.fire;
      if (f.fuel <= 0) a.push(['use', inv.yesca > 0 ? 'Encender (1 yesca)' : 'Encender (falta yesca)', 'E']);
      else {
        if (inv.palo > 0) a.push(['use', 'Echar un palo', 'E']);
        if (inv.lena > 0) a.push(['alt', 'Echar leña', 'G']);
        if (surv.can === 'sucia') a.push(['boil', 'Hervir el agua', 'H']);
      }
    } else {
      a.push(['use', USE_LABEL[target.type], 'E']);
      if (target.type === 'water' && surv.can && surv.can !== 'limpia') a.push(['alt', 'Llenar la lata', 'G']);
    }
  }
  const lit = target && target.type === 'fire' && target.fire.fuel > 0;
  if (lit || world.sheltered(player.pos)) a.push(['sleep', 'Dormir', 'R']);
  if (surv.can === 'sucia' || surv.can === 'limpia') a.push(['sip', surv.can === 'limpia' ? 'Beber de la lata' : 'Beber de la lata (sin hervir)', 'V']);
  if (inv.palo >= 3) a.push(['fire', 'Hacer fogata (3 palos)', 'Q']);
  if (inv.palo >= 6 && inv.hoja >= 6) a.push(['shelter', 'Armar refugio (6 palos, 6 hojas)', 'T']);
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
  if (finished) b.done(); else msg('Te moviste y lo dejaste a medias.');
}

function lightFire(f) {
  if (inv.yesca < 1) { msg('Necesitás yesca: pasto seco, del amarillento.'); return; }
  audio.strike();
  startBusy('Encendiendo…', 3.5, () => {
    inv.yesca--;
    const exposed = weather.rain > 0.1 && !f.roofed;
    const chance = exposed ? 0.5 - weather.rain * 0.3 : 0.92;
    if (Math.random() < chance) { f.fuel = 110; f.fake = false; msg('Prendió. Echale palos o leña para que dure.'); }
    else msg(exposed ? 'La lluvia mojó la yesca. No prendió.' : 'La yesca se consumió sin prender. Probá de nuevo.');
  });
}

function doAction(id) {
  if (game.sleeping || !game.running) return;
  if (id === 'body') { if (game.notesOpen) toggleNotes(); return toggleBody(); }
  if (id === 'notes') { if (game.bodyOpen && !game.notesOpen) toggleBody(); return toggleNotes(); }
  if (id === 'run') { sprintToggle = !sprintToggle; $('q-run').classList.toggle('on', sprintToggle); return; }
  if (id === 'light') {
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
    if (inv.yesca > 0) lightFire(f); else msg('Armaste la fogata. Para encenderla necesitás yesca (pasto seco).');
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
  if (!target) return;
  const it = target.item;

  if (target.type === 'fire') {
    const f = target.fire;
    if (id === 'use' && f.fuel <= 0) return lightFire(f);
    if (id === 'use' && inv.palo > 0) { inv.palo--; f.fuel = Math.min(600, f.fuel + 45); f.fake = false; audio.pickup(); hands.give('stick'); }
    if (id === 'alt' && inv.lena > 0 && f.fuel > 0) { inv.lena--; f.fuel = Math.min(600, f.fuel + 160); f.fake = false; audio.pickup(); hands.give('log'); }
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
    case 'leaf':
      if (!surv.add('hoja', 3)) break;
      it.full = false; it.regrow = HOUR * 20; it.mesh.scale.multiplyScalar(0.5); it.mesh.updateMatrix(); audio.pickup(); hands.take('leaf', at);
      break;
    case 'log':
      if (it.left <= 0) { msg('A este tronco no le queda leña suelta.'); break; }
      if (!surv.add('lena')) break;
      it.left--; audio.pickup(); hands.take('log', at);
      if (Math.random() < 0.12) { surv.hurt('cut', false); msg('Te clavaste una astilla en el brazo.'); }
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
      it.alive = false;
      surv.eat(13, it.toxic); hands.eat('mushroom', at, () => { it.mesh.visible = false; audio.eat(); });
      if (it.toxic) msg('Tenían pintas claras en el sombrero. Saben raro.');
      break;
  }
}

// ---------- Notas: lo que dejó escrito quien estuvo antes ----------
const NOTES = [
  'Día 2. Perdí el sendero ayer a la tarde. Armé un fuego con pasto seco y me quedé al lado. De noche escuché pasos que frenaban cuando yo frenaba. Era el eco. Tiene que ser el eco.',
  'Día 5. El agua me cayó mal hasta que empecé a hervirla en la lata. Las bayas oscuras, no. Los hongos con pintas, no. Anoche alguien apiló piedras junto al fuego. No hay nadie más acá. Las apilé yo y no me acuerdo.',
  'Día 9. Ya no duermo sin fuego. Con el fuego prendido el bosque se calla. Encontré marcas mías en árboles que no conozco. Dejo la mochila: pesa demasiado. Voy a volver por ella.',
  'Último. Desde la loma vi la ruta. Está al final del sendero largo, el que se aleja de la laguna hacia donde se pone el sol. Nunca hubo nadie siguiéndome. Era yo, sin dormir y sin comer. Si leés esto: comé, dormí, y caminá de día.',
];
game.notes = []; game.notesOpen = false;
let notePage = 0;
function drawNotes() {
  const n = game.notes.length;
  $('note-text').textContent = n ? game.notes[notePage] : 'Todavía no encontraste nada escrito.';
  $('note-nav').hidden = n < 2;
  $('note-count').textContent = `${notePage + 1} / ${n}`;
}
function toggleNotes(page) {
  game.notesOpen = !game.notesOpen; game.bodyOpen = game.notesOpen;   // bodyOpen = hay un panel abierto
  $('notes').hidden = !game.notesOpen;
  if (game.notesOpen) { notePage = page ?? Math.max(0, game.notes.length - 1); drawNotes(); if (document.exitPointerLock && locked) document.exitPointerLock(); }
  else lockPointer();
}
function findNote() {
  const text = NOTES[game.notes.length];
  if (!text) { msg('La mochila está vacía.'); return; }
  game.notes.push(text);
  toggleNotes(game.notes.length - 1);
}
$('notes-close').onclick = () => toggleNotes();
$('note-prev').onclick = () => { notePage = Math.max(0, notePage - 1); drawNotes(); };
$('note-next').onclick = () => { notePage = Math.min(game.notes.length - 1, notePage + 1); drawNotes(); };

function toggleBody() {
  game.bodyOpen = !game.bodyOpen;
  $('body').hidden = !game.bodyOpen;
  if (game.bodyOpen) { surv.dirty = true; if (document.exitPointerLock && locked) document.exitPointerLock(); }
  else lockPointer();
}
$('body-close').onclick = toggleBody;
function drawBody() {
  renderBody(surv, $('limbs'), (i) => { const r = surv.treat(i); if (r) msg(r); audio.pickup(); });
  $('body-info').textContent = bodySummary(surv);
}

function sleep(fire) {
  game.sleeping = true;
  $('fade').classList.add('on');
  setTimeout(() => {
    const night = game.time >= 19 || game.time < 6;
    let hours = night ? ((6.5 - game.time + 24) % 24) : 3;
    hours = Math.min(hours, 9);
    const disturbed = stats.sanity < 40;
    if (disturbed) hours = Math.min(hours, 1.5 + Math.random() * 2);
    const roofed = world.sheltered(player.pos), soaked = weather.rain > 0.2 && !roofed;
    advance(hours * HOUR);
    weather.left -= hours * HOUR * 0.5;
    stats.energy = clamp(stats.energy + hours * (roofed ? 13 : 11));
    stats.hunger = clamp(stats.hunger - hours * 2.5);
    stats.thirst = clamp(stats.thirst - hours * 3.5);
    stats.sanity = clamp(stats.sanity + (disturbed ? 3 : hours * (roofed ? 6 : 5)));
    stats.stamina = 100;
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
  }, 1600);
}

function advance(seconds) {
  game.time += seconds / HOUR;
  game.alive += seconds;
  while (game.time >= 24) { game.time -= 24; game.dayN++; }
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
  const sprint = (keys.has('ShiftLeft') || sprintToggle) && moving && my < 0 && !surv.winded && stats.energy > 5;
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
    player.pos.x += dx * speed * mag * dt;
    player.pos.z += dz * speed * mag * dt;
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

  world.update(game.time, dt, player.pos, tSec, weather);
  const night = 1 - world.day, env = world.env;
  // El plano lejano acompaña a la niebla: lo que ya no se ve tampoco se procesa.
  const far = Math.min(Q.far, env.fogRange * 1.3 + 25);
  if (Math.abs(far - camera.far) > 6) { camera.far = far; camera.updateProjectionMatrix(); }
  U.sunV.value.copy(env.lightDir).transformDirection(camera.matrixWorldInverse);
  U.sunC.value.copy(env.lightCol).multiplyScalar(env.lightPow * 0.5);

  // Linterna: gasta pilas, y con poca carga se apaga de a ratos
  if (game.lightOn) {
    game.battery -= dt * (100 / 420);
    if (game.battery <= 0) {
      if (inv.pila > 0) { inv.pila--; game.battery = 100; msg('Cambiaste las pilas de la linterna.'); }
      else { game.battery = 0; game.lightOn = false; msg('La linterna se quedó sin pilas.'); }
    }
  }
  if (game.flicker > 0) game.flicker -= dt;
  const weak = game.battery < 20;
  const flick = game.flicker > 0 || (weak && Math.random() < 0.04) ? (Math.random() > 0.55 ? 1 : 0.05) : 1;
  const lit = game.lightOn ? flick * (weak ? 0.35 + game.battery / 31 : 1) : 0;
  torch.intensity = 90 * lit * hands.lightGate;
  torch.target.position.set(0.02 + hands.aim.x, -0.02 + hands.aim.y, -2);

  // Supervivencia
  const fireNear = world.litFire(player.pos);
  const byFire = !!(fireNear && fireNear.dist < 7 && !fireNear.fire.fake);
  surv.update(dt, { day: world.day, cloud: weather.cloud, rain: weather.rain, byFire, wading, sheltered, moving, sprint, lightOn: game.lightOn });
  if (stats.health <= 0) return die();
  if (world.roadDist(player.pos) < 2.4) return escape();
  // Tropezar corriendo a oscuras, y sanguijuelas en el agua
  if (sprint && night > 0.6 && !game.lightOn && Math.random() < dt * 0.03) {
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
  hands.update(dt, { torch: game.lightOn, lit, warm: byFire && !moving && fireNear.dist < 3.2, bob, tremble: scared, moving: moving ? 1 : 0, sprint, yawRate: turn, pitchRate, t: tSec });
  fauna.update(dt, { pos: player.pos, yaw: player.yaw, day: world.day, moving, lightOn: game.lightOn, sanity: stats.sanity, rain: weather.rain, fogRange: env.fogRange, t: tSec });

  if ((waterT -= dt) <= 0) { waterT = 0.5; water = world.nearestWater(player.pos); }
  audio.update(dt, {
    pos: player.pos, fwd: fwd3, day: world.day, sanity: stats.sanity, fire: env.fire, water,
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
  `<div class="g" data-k="${k}" style="--c:${c}" title="${name}"><svg viewBox="0 0 44 44"><circle class="bg" cx="22" cy="22" r="19"/><circle class="val" cx="22" cy="22" r="19"/><g class="ic">${icon}</g></svg></div>`).join('');
const gaugeEls = [...document.querySelectorAll('.g')].map((el) => ({ el, k: el.dataset.k, val: el.querySelector('.val') }));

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
  if (surv.can) chips.push(['Lata', surv.can === 'vacia' ? 'vacía' : surv.can === 'sucia' ? 'sin hervir' : 'agua limpia']);
  const sig = chips.join('|');
  if (sig !== invSig) { invSig = sig; $('inv').innerHTML = chips.map(([n, v]) => `<span>${n}<b>${v}</b></span>`).join(''); }
  $('weight').firstChild.style.width = Math.min(100, surv.weight() * 10) + '%';
  $('weight').classList.toggle('heavy', surv.overloaded);
  const st = surv.statuses().join('|');
  if (st !== statusSig) { statusSig = st; $('status').innerHTML = st ? st.split('|').map((t) => `<span>${t}</span>`).join('') : ''; }

  $('batt').style.strokeDashoffset = (135.1 * (1 - game.battery / 100)).toFixed(1);
  $('q-light').classList.toggle('on', game.lightOn);
  $('q-light').classList.toggle('weak', game.battery < 20);
  $('q-body').classList.toggle('alert', surv.wounds.some((w) => !w.bandaged));
  const nn = game.notes.length;
  $('goal').textContent = nn === 0 ? 'Alguien acampó acá antes. Buscá sus cosas.' : nn < NOTES.length ? `Notas ${nn} de ${NOTES.length}` : 'La ruta: al final del sendero largo, hacia el poniente.';
  $('q-notes').dataset.n = nn || '';
  $('vignette').style.opacity = clamp((65 - stats.sanity) / 65, 0, 1).toFixed(2);
  if (game.bodyOpen && surv.dirty) drawBody();
  const warn = (k, text) => {
    if (stats[k] < 25 && !warned[k]) { warned[k] = true; msg(text); }
    if (stats[k] > 45) warned[k] = false;
  };
  warn('hunger', 'Tenés hambre.');
  warn('thirst', 'Tenés mucha sed.');
  warn('energy', 'Estás agotado. Necesitás dormir.');
  warn('warmth', 'Te estás congelando.');
}

function die() {
  game.running = false;
  if (document.exitPointerLock) document.exitPointerLock();
  const hours = Math.floor(game.alive / HOUR);
  $('ov-text').textContent = `Te venció ${surv.cause}. Sobreviviste ${Math.floor(hours / 24)} día(s) y ${hours % 24} hora(s). Nadie te encontró.`;
  $('ov-help').hidden = true;
  for (const el of document.querySelectorAll('.hint')) el.hidden = true;
  $('start').textContent = 'Volver a intentar';
  $('start').onclick = () => location.reload();
  $('overlay').hidden = false;
  for (const id of ['hud', 'actions', 'cross', 'quick', 'body', 'notes', 'progress']) $(id).hidden = true;
}

function escape() {
  game.running = false;
  if (document.exitPointerLock) document.exitPointerLock();
  const hours = Math.floor(game.alive / HOUR), nn = game.notes.length;
  document.querySelector('.over').textContent = 'Saliste del bosque';
  $('ov-text').textContent = `Pisás el asfalto. A lo lejos, dos faros. Aguantaste ${Math.floor(hours / 24)} día(s) y ${hours % 24} hora(s), y leíste ${nn} de ${NOTES.length} notas. `
    + (nn === NOTES.length ? 'Sabés que él nunca llegó hasta acá.' : 'Nunca vas a saber del todo quién estuvo antes.');
  $('ov-help').hidden = true;
  for (const el of document.querySelectorAll('.hint')) el.hidden = true;
  $('start').textContent = 'Volver a jugar';
  $('start').onclick = () => location.reload();
  $('overlay').hidden = false;
  for (const id of ['hud', 'actions', 'cross', 'quick', 'body', 'notes', 'progress']) $(id).hidden = true;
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

const qSel = $('quality');
qSel.value = Q.chosen;
qSel.onchange = () => { saveQuality(qSel.value); location.reload(); };

$('start').onclick = () => {
  audio.start();
  if (!game.running) {
    game.running = true;
    for (const id of ['hud', 'actions', 'cross', 'quick']) $(id).hidden = false;
    setTimeout(() => msg('Hace frío. Pronto va a oscurecer.'), 1500);
    setTimeout(() => msg('Hay un sendero. Juntá palos y pasto seco para el fuego.'), 7500);
  }
  game.paused = false;
  $('overlay').hidden = true;
  lockPointer();
};

let last = performance.now(), idleFrames = 0;
THREE.DefaultLoadingManager.onLoad = () => { idleFrames = 0; };   // al terminar de cargar texturas, redibuja el fondo del menú
addEventListener('resize', () => { idleFrames = 0; });
function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - last) / 1000, dt = Math.min(0.05, raw);
  last = now;
  const live = game.running && !game.paused && !game.sleeping && !window.__freeze;
  if (live) { update(dt); if (raw < 0.5) adaptResolution(raw); }
  // En pausa, en el menú o con la pestaña oculta no se vuelve a dibujar: ahorra batería.
  if (document.hidden || (!live && idleFrames++ > 2)) return;
  if (live) idleFrames = 0;
  if (post) post.composer.render(); else renderer.render(scene, camera);
}
// Primer cuadro detrás del menú.
player.pos.y = heightAt(0, 0) + EYE;
camera.position.copy(player.pos);
camera.rotation.set(0, player.yaw, 0);
world.update(game.time, 0, player.pos, 0, weather);
requestAnimationFrame(frame);
