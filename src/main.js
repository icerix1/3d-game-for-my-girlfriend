import * as THREE from 'three';
import { createWorld, heightAt, waterDepth, lerp, WORLD } from './world.js';
import { GameAudio } from './audio.js';
import { Mind } from './mind.js';
import { pickQuality, saveQuality } from './quality.js';
import { loadTextures } from './textures.js';
import { createFireFX, createPost } from './fx.js';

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
const camera = new THREE.PerspectiveCamera(72, 1, 0.1, Q.far);
camera.rotation.order = 'YXZ';
scene.add(camera);
const torch = new THREE.SpotLight(0xfff0d0, 0, 45, 0.5, 0.7, 1.4);
torch.position.set(0.25, -0.2, 0);
torch.target.position.set(0, 0, -1);
camera.add(torch, torch.target);

const tex = loadTextures(Math.min(Q.aniso, renderer.capabilities.getMaxAnisotropy()));
const world = createWorld(scene, tex, Q);
const fireFX = createFireFX(scene, tex.dot, Q.particles);
const post = Q.post ? createPost(renderer, scene, camera, Q) : null;
if (post) { post.uniforms.uExposure.value = 1.15; $('vignette').hidden = true; }

function resize() {
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(innerWidth, innerHeight, false);
  if (post) { post.composer.setPixelRatio(pixelRatio); post.composer.setSize(innerWidth, innerHeight); }
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  fireFX.setScale((innerHeight * pixelRatio) / (2 * Math.tan((camera.fov * Math.PI) / 360)));
}
addEventListener('resize', resize);
resize();

// La resolución baja sola si no se llega a los fps, y vuelve a subir si sobra.
let fpsT = 0, fpsN = 0;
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
}

// ---------- Estado ----------
const audio = new GameAudio();
const game = {
  world, audio, Q, renderer,
  player: { pos: new THREE.Vector3(0, 0, 0), yaw: -2.2, pitch: 0 },
  stats: { health: 100, hunger: 70, thirst: 60, energy: 80, warmth: 60, sanity: 85 },
  time: 16.5, dayN: 1, alive: 0,
  sticks: 0, lightOn: false, flicker: 0,
  running: false, paused: false, sleeping: false,
};
if (params.has('cordura')) game.stats.sanity = +params.get('cordura');
if (params.has('hora')) game.time = +params.get('hora');
if (params.has('palos')) game.sticks = +params.get('palos');
const mind = game.mind = new Mind(game);
window.__game = game;

const { player, stats } = game;
const fwd = new THREE.Vector3();
let stepDist = 0, bob = 0, target = null, nearWater = false, tSec = 0;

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

// ---------- Entrada ----------
const keys = new Set();
const input = { x: 0, y: 0 };
let locked = false, everLocked = false, dragging = false;

addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (!game.running || game.paused || e.repeat) return;
  const map = { KeyE: 'use', KeyQ: 'fire', KeyR: 'sleep', KeyF: 'light' };
  if (map[e.code]) doAction(map[e.code]);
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
  else if (everLocked && game.running) setPaused(true);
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
function availableActions() {
  const a = [];
  if (target) {
    if (target.type === 'stick') a.push(['use', 'Agarrar palo', 'E']);
    if (target.type === 'bush') a.push(['use', 'Comer bayas', 'E']);
    if (target.type === 'water') a.push(['use', 'Beber', 'E']);
    if (target.type === 'fire') {
      if (game.sticks > 0) a.push(['use', target.fire.fuel > 0 ? 'Echar un palo' : 'Reavivar (1 palo)', 'E']);
      if (target.fire.fuel > 0) a.push(['sleep', 'Dormir', 'R']);
    }
  }
  if (game.sticks >= 3) a.push(['fire', 'Hacer fogata (3 palos)', 'Q']);
  a.push(['light', game.lightOn ? 'Apagar linterna' : 'Linterna', 'F']);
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
  for (const [id, label, key] of acts) {
    const b = document.createElement('button');
    b.textContent = label;
    const k = document.createElement('kbd'); k.textContent = key; b.appendChild(k);
    b.addEventListener('click', () => doAction(id));
    box.appendChild(b);
  }
}

function doAction(id) {
  if (game.sleeping || !game.running) return;
  if (id === 'light') { game.lightOn = !game.lightOn; audio.pickup(); return; }
  if (id === 'fire') {
    if (game.sticks < 3) { msg('Necesitás 3 palos para una fogata.'); return; }
    const x = player.pos.x + fwd.x * 2.2, z = player.pos.z + fwd.z * 2.2;
    if (waterDepth(x, z) > -0.15) { msg('Acá está demasiado mojado.'); return; }
    game.sticks -= 3;
    world.buildFire(x, z);
    msg('Encendiste una fogata. Echale palos para que no se apague.');
    return;
  }
  if (id === 'sleep') {
    if (target && target.type === 'fire' && target.fire.fuel > 0) sleep(target.fire);
    else msg('Solo podés dormir junto a una fogata encendida.');
    return;
  }
  if (id !== 'use' || !target) return;
  if (target.type === 'stick') {
    target.item.alive = false; target.item.mesh.visible = false;
    game.sticks++; audio.pickup();
  } else if (target.type === 'bush') {
    const it = target.item;
    if (!it.full) { msg('No le quedan bayas.'); return; }
    it.full = false; it.berries.visible = false; it.regrow = HOUR * 30;
    stats.hunger = clamp(stats.hunger + 20); stats.thirst = clamp(stats.thirst + 3);
    audio.eat();
  } else if (target.type === 'water') {
    stats.thirst = clamp(stats.thirst + 35); audio.drink();
    if (Math.random() < 0.25) {
      stats.hunger = clamp(stats.hunger - 12); stats.sanity = clamp(stats.sanity - 6);
      msg('El agua tenía un gusto raro. Te revuelve el estómago.');
    }
  } else if (target.type === 'fire') {
    if (game.sticks < 1) return;
    game.sticks--;
    const f = target.fire;
    f.fuel = Math.min(420, f.fuel + 55); f.fake = false;
    audio.pickup();
  }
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
    advance(hours * HOUR);
    stats.energy = clamp(stats.energy + hours * 12);
    stats.hunger = clamp(stats.hunger - hours * 2.5);
    stats.thirst = clamp(stats.thirst - hours * 3.5);
    stats.sanity = clamp(stats.sanity + (disturbed ? 3 : hours * 5));
    stats.warmth = clamp(Math.max(stats.warmth, 55));
    fire.fuel = Math.max(0, fire.fuel - hours * 14);
    $('fade').classList.remove('on');
    game.sleeping = false;
    if (disturbed) {
      msg('Algo te despertó.');
      mind.trigger(0, Math.random() < 0.5 ? 'breath' : 'whisper');
    } else msg(fire.fuel > 0 ? 'Dormiste. El fuego sigue encendido.' : 'Dormiste. El fuego se apagó.');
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

  // Movimiento
  let mx = input.x, my = input.y;
  if (keys.has('KeyW') || keys.has('ArrowUp')) my -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) my += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
  const mag = Math.min(1, Math.hypot(mx, my));
  const sprint = keys.has('ShiftLeft') && stats.energy > 5 && my < 0;
  const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
  fwd.set(-sin, 0, -cos);
  const wading = waterDepth(player.pos.x, player.pos.z) > 0.25;
  let speed = (sprint ? 5.6 : 3.2) * (wading ? 0.55 : 1) * (stats.energy < 10 ? 0.7 : 1);
  if (mag > 0.05) {
    const n = Math.hypot(mx, my);
    const dx = (mx / n) * cos + (my / n) * sin, dz = -(mx / n) * sin + (my / n) * cos;
    const before = player.pos.clone();
    player.pos.x += dx * speed * mag * dt;
    player.pos.z += dz * speed * mag * dt;
    world.collide(player.pos);
    const moved = Math.hypot(player.pos.x - before.x, player.pos.z - before.z);
    stepDist += moved; bob += moved * 3.6;
    if (stepDist > (sprint ? 2.1 : 1.6)) { stepDist = 0; audio.step(wading ? 0.35 : 0.22); mind.onStep(); }
  }
  const ground = heightAt(player.pos.x, player.pos.z);
  player.pos.y = ground + EYE;
  const mad = Math.max(0, 1 - stats.sanity / 40);
  camera.position.copy(player.pos);
  camera.position.y += Math.sin(bob) * 0.045;
  camera.rotation.set(player.pitch, player.yaw, Math.sin(tSec * 0.7) * 0.025 * mad);

  world.update(game.time, dt, player.pos, tSec);
  const night = 1 - world.day;

  // Linterna
  if (game.flicker > 0) game.flicker -= dt;
  const flick = game.flicker > 0 ? (Math.random() > 0.55 ? 1 : 0.05) : 1;
  torch.intensity = game.lightOn ? 90 * flick : 0;

  // Supervivencia
  const lit = world.litFire(player.pos);
  const byFire = lit && lit.dist < 7 && !lit.fire.fake;
  stats.hunger = clamp(stats.hunger - 0.14 * dt);
  stats.thirst = clamp(stats.thirst - 0.2 * dt);
  stats.energy = clamp(stats.energy - (mag > 0.05 ? (sprint ? 0.32 : 0.13) : 0.08) * dt);
  let ambient = lerp(18, 70, world.day) - (wading ? 25 : 0);
  if (byFire) ambient = 95;
  stats.warmth = clamp(stats.warmth + (ambient - stats.warmth) * 0.03 * dt);

  let ds = lerp(-0.25, 0.15, world.day);
  if (night > 0.5 && game.lightOn) ds += 0.12;
  if (byFire) ds += 0.75;
  if (stats.hunger < 25) ds -= 0.1;
  if (stats.thirst < 25) ds -= 0.1;
  if (stats.energy < 20) ds -= 0.15;
  if (stats.warmth < 25) ds -= 0.1;
  stats.sanity = clamp(stats.sanity + ds * dt);

  let dh = 0;
  if (stats.hunger <= 0) dh -= 0.35;
  if (stats.thirst <= 0) dh -= 0.5;
  if (stats.energy <= 0) dh -= 0.2;
  if (stats.warmth < 25) dh -= 0.25;
  if (dh === 0 && stats.hunger > 40 && stats.thirst > 40) dh = 0.12;
  stats.health = clamp(stats.health + dh * dt);
  if (stats.health <= 0) return die();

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
  for (const it of world.items) if (it.alive && (it.type !== 'bush' || it.full)) consider(it.x, it.z, { type: it.type, item: it });
  nearWater = waterDepth(player.pos.x, player.pos.z) > -0.3;
  if (!target && nearWater) target = { type: 'water' };

  mind.update(dt);
  camera.getWorldDirection(fwd3);
  audio.update(dt, { pos: player.pos, fwd: fwd3, day: world.day, sanity: stats.sanity, fire: world.env.fire });
  fireFX.update(dt, world.env.fire);
  if (post) { post.uniforms.uTime.value = tSec; post.uniforms.uMad.value = Math.max(0, 1 - stats.sanity / 55); }
  hud(dt);
}
const fwd3 = new THREE.Vector3();

let hudT = 0, warned = {};
function hud(dt) {
  renderActions();
  if ((hudT -= dt) > 0) return;
  hudT = 0.2;
  for (const el of document.querySelectorAll('.bar')) {
    const v = stats[el.dataset.k];
    el.querySelector('i').style.width = v + '%';
    el.classList.toggle('low', v < 25);
  }
  const h = Math.floor(game.time), m = Math.floor((game.time - h) * 60);
  $('clock').textContent = `Día ${game.dayN} · ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  $('inv').textContent = `Palos: ${game.sticks}`;
  $('vignette').style.opacity = clamp((65 - stats.sanity) / 65, 0, 1).toFixed(2);
  const warn = (k, text) => {
    if (stats[k] < 25 && !warned[k]) { warned[k] = true; msg(text); }
    if (stats[k] > 45) warned[k] = false;
  };
  warn('hunger', 'Tenés hambre.');
  warn('thirst', 'Tenés mucha sed.');
  warn('energy', 'Estás agotado. Necesitás dormir junto a un fuego.');
  warn('warmth', 'Te estás congelando.');
}

function die() {
  game.running = false;
  if (document.exitPointerLock) document.exitPointerLock();
  const cause = stats.thirst <= 0 ? 'la sed' : stats.hunger <= 0 ? 'el hambre' : stats.warmth < 25 ? 'el frío' : 'el agotamiento';
  const hours = Math.floor(game.alive / HOUR);
  $('ov-text').textContent = `Te venció ${cause}. Sobreviviste ${Math.floor(hours / 24)} día(s) y ${hours % 24} hora(s). Nadie te encontró.`;
  $('ov-help').hidden = true;
  document.querySelector('.hint').hidden = true;
  $('start').textContent = 'Volver a intentar';
  $('start').onclick = () => location.reload();
  $('overlay').hidden = false;
  for (const id of ['hud', 'actions', 'cross']) $(id).hidden = true;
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
    audio.setWater(WORLD.pond.x, WORLD.waterY, WORLD.pond.z);
    for (const id of ['hud', 'actions', 'cross']) $(id).hidden = false;
    setTimeout(() => msg('Hace frío. Pronto va a oscurecer.'), 1500);
  }
  game.paused = false;
  $('overlay').hidden = true;
  lockPointer();
};

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - last) / 1000, dt = Math.min(0.05, raw);
  last = now;
  if (game.running && !game.paused && !game.sleeping) { update(dt); if (raw < 0.5) adaptResolution(raw); }
  if (post) post.composer.render(); else renderer.render(scene, camera);
}
// Primer cuadro detrás del menú.
player.pos.y = heightAt(0, 0) + EYE;
camera.position.copy(player.pos);
camera.rotation.set(0, player.yaw, 0);
world.update(game.time, 0, player.pos, 0);
requestAnimationFrame(frame);
