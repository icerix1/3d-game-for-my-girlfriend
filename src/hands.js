import * as THREE from 'three';
import { GLTFLoader } from '../vendor/addons/loaders/GLTFLoader.js';

// Brazos en primera persona. Las manos son un modelo con esqueleto (el genérico de WebXR, licencia MIT):
// cada postura gira los huesos de los dedos, así se cierran de verdad alrededor de la linterna,
// se abren hacia el fuego o se estiran para agarrar.

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// Superficie que une secciones elípticas a lo largo de Z: [z, medioAncho, medioAlto, x, y]
function loft(secs, n = 14, box = 0.75) {
  const pos = [], idx = [];
  secs.forEach(([z, hw, hh, x = 0, y = 0], k) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      pos.push(x + Math.sign(c) * Math.abs(c) ** box * hw, y + Math.sign(s) * Math.abs(s) ** box * hh, z);
    }
    if (k) for (let i = 0; i < n; i++) {
      const a = (k - 1) * n + i, b = (k - 1) * n + ((i + 1) % n);
      idx.push(a, b, a + n, b, b + n, a + n);
    }
  });
  for (const k of [0, secs.length - 1]) {   // tapas
    const [z, , , x = 0, y = 0] = secs[k], c = pos.length / 3;
    pos.push(x, y, z);
    for (let i = 0; i < n; i++) idx.push(c, k * n + i, k * n + ((i + 1) % n));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Relieve fino de la piel (poros y pliegues chicos), repetido sobre toda la mano.
function pores() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  g.fillStyle = '#808080'; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.25})`; g.fillRect(Math.random() * 128, Math.random() * 128, 1.5, 1.5); }
  g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 1;
  for (let i = 0; i < 90; i++) { const x = Math.random() * 128, y = Math.random() * 128; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 8 + Math.random() * 10, y + (Math.random() - 0.5) * 6); g.stroke(); }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(14, 14);
  return t;
}

function fabric() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  g.fillStyle = '#5a5f50'; g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 64; i += 2) { g.fillStyle = `rgba(0,0,0,${0.06 + (i % 4) * 0.03})`; g.fillRect(i, 0, 1, 64); g.fillRect(0, i, 64, 1); }
  for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},0.05)`; g.fillRect(Math.random() * 64, Math.random() * 64, 2, 2); }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 10); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const FINGERS = ['index', 'middle', 'ring', 'pinky'];
const loader = new GLTFLoader();

// s = +1 mano izquierda (pulgar hacia +X), -1 derecha.
// El antebrazo se arma acá; la mano es un modelo con esqueleto que se carga aparte.
function buildArm(s, M) {
  const arm = new THREE.Group(), hand = new THREE.Group();
  arm.add(hand);
  arm.add(new THREE.Mesh(loft([[0.004, 0.032, 0.026], [0.014, 0.037, 0.031], [0.03, 0.035, 0.03], [0.2, 0.043, 0.04], [0.42, 0.055, 0.052]], 12, 1), M.sleeve));

  let rig = null;   // se completa cuando carga el modelo
  loader.load(`assets/hands/${s > 0 ? 'left' : 'right'}.glb`, (gltf) => {
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const bone = (n) => root.getObjectByName(n);
    const wp = (n) => bone(n).getWorldPosition(new THREE.Vector3());
    // El modelo trae los 25 huesos sueltos; se encadenan (muñeca > metacarpo > falanges) para que al
    // girar un nudillo se mueva el resto del dedo. attach() conserva la posición de cada uno.
    const chain = (names) => { bone('wrist').attach(bone(names[0])); for (let i = 1; i < names.length; i++) bone(names[i - 1]).attach(bone(names[i])); };
    for (const f of FINGERS) chain(['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip'].map((part) => `${f}-finger-${part}`));
    chain(['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip']);
    root.updateMatrixWorld(true);
    // Ejes de la mano en el espacio del modelo: hacia los dedos, hacia el pulgar, y hacia donde mira la palma.
    const W = wp('wrist'), F = wp('middle-finger-phalanx-proximal').sub(W).normalize();
    const Lat = wp('index-finger-phalanx-proximal').sub(wp('pinky-finger-phalanx-proximal'));
    Lat.addScaledVector(F, -Lat.dot(F)).normalize();
    const palm = new THREE.Vector3().crossVectors(F, Lat).multiplyScalar(s);
    const center = wp('middle-finger-phalanx-proximal').addScaledVector(palm, 0.035).addScaledVector(F, -0.03);

    // Eje (en el espacio local del hueso) para girarlo hacia una dirección dada del modelo.
    const local = (b, axisModel) => axisModel.clone().applyQuaternion(b.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize();
    const joint = (name, next, toward) => {
      const b = bone(name), dir = wp(next).sub(wp(name)).normalize();
      const t = toward || palm;
      return { b, rest: b.quaternion.clone(), curl: local(b, new THREE.Vector3().crossVectors(dir, t).normalize()), splay: local(b, palm) };
    };
    const fingers = FINGERS.map((f, i) => ({
      j: [joint(`${f}-finger-phalanx-proximal`, `${f}-finger-phalanx-intermediate`), joint(`${f}-finger-phalanx-intermediate`, `${f}-finger-phalanx-distal`),
        joint(`${f}-finger-phalanx-distal`, `${f}-finger-tip`)],
      splay: s * (0.1 - i * 0.075),
    }));
    const toC = (n) => center.clone().sub(wp(n)).normalize();
    const thumb = [joint('thumb-metacarpal', 'thumb-phalanx-proximal', toC('thumb-metacarpal')), joint('thumb-phalanx-proximal', 'thumb-phalanx-distal', toC('thumb-phalanx-proximal')),
      joint('thumb-phalanx-distal', 'thumb-tip', toC('thumb-phalanx-distal'))];

    // Se acomoda el modelo al sistema de la mano: dedos hacia -Z, palma hacia -Y, muñeca en el origen.
    const basis = new THREE.Matrix4().makeBasis(Lat.clone().multiplyScalar(s), palm.clone().negate(), F.clone().negate());
    const holder = new THREE.Group();
    holder.quaternion.setFromRotationMatrix(basis).invert();
    holder.position.copy(W).applyQuaternion(holder.quaternion).negate();
    holder.add(root);
    hand.add(holder);
    root.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      // Yemas y nudillos algo más rojizos, según el hueso que mueve cada vértice.
      const g = o.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, names = o.skeleton.bones.map((bn) => bn.name);
      const col = new Float32Array(si.count * 3);
      for (let i = 0; i < si.count; i++) {
        let tip = 0;
        for (let k = 0; k < 4; k++) { const n = names[si.getComponent(i, k)] || ''; if (n.includes('distal') || n.includes('tip')) tip += sw.getComponent(i, k); }
        col[i * 3] = 1 + tip * 0.06; col[i * 3 + 1] = 1 - tip * 0.1; col[i * 3 + 2] = 1 - tip * 0.1;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      o.material = M.hand; o.frustumCulled = false; o.castShadow = false;
    });
    rig = { fingers, thumb };
    if (api.onReady) api.onReady();
  });

  const q = new THREE.Quaternion();
  const turn = (jt, curl, splay = 0) => {
    jt.b.quaternion.copy(jt.rest).multiply(q.setFromAxisAngle(jt.curl, curl));
    if (splay) jt.b.quaternion.multiply(q.setFromAxisAngle(jt.splay, splay));
  };
  // curl: [nudillo, medio, punta] en radianes; tp (pulgar): [abrir, cruzar hacia la palma, flexión]
  const setPose = (curl, spread, tp) => {
    if (!rig) return;
    for (const f of rig.fingers) { turn(f.j[0], curl[0], f.splay * spread); turn(f.j[1], curl[1]); turn(f.j[2], curl[2]); }
    turn(rig.thumb[0], tp[1] * 0.45, -s * tp[0] * 0.35); turn(rig.thumb[1], tp[1] * 0.4 + tp[2] * 0.35); turn(rig.thumb[2], tp[2]);
  };
  // Hueco que forman los dedos al cerrarse (en el espacio de la mano): centro, eje de índice a meñique,
  // y el radio libre. Sirve para encajar ahí lo que se sostiene.
  const gripCavity = () => {
    arm.updateWorldMatrix(true, true);
    const P = new THREE.Vector3(), cents = [];
    let radius = 0;
    for (const f of rig.fingers) {
      const pts = [f.j[0].b, f.j[1].b, f.j[2].b, f.j[2].b.children[0]].map((b) => hand.worldToLocal(b.getWorldPosition(P).clone()));
      const c = pts.reduce((a, b) => a.add(b), new THREE.Vector3()).multiplyScalar(0.25);
      radius += pts.reduce((a, b) => a + b.distanceTo(c), 0) / 4;
      cents.push(c);
    }
    const center = cents.reduce((a, b) => a.add(b.clone()), new THREE.Vector3()).multiplyScalar(0.25);
    return { center, axis: cents[3].clone().sub(cents[0]).normalize(), radius: radius / 4 - 0.0085 };   // menos medio dedo de grosor
  };
  const api = { arm, hand, setPose, gripCavity, onReady: null };
  return api;
}

export function createHands(camera, Q) {
  const std = Q.post;   // en calidad media y alta la piel tiene algo de brillo
  const M = {
    hand: std ? new THREE.MeshStandardMaterial({ color: 0xb98a6d, roughness: 0.66, metalness: 0, emissive: 0x120b08, vertexColors: true, bumpMap: pores(), bumpScale: 0.6 })
      : new THREE.MeshLambertMaterial({ color: 0xb98a6d, emissive: 0x120b08, vertexColors: true }),
    sleeve: new THREE.MeshLambertMaterial({ map: fabric(), color: 0xb9bfae, emissive: 0x070806, side: THREE.DoubleSide }),
  };
  const R = buildArm(-1, M), L = buildArm(1, M);
  camera.add(R.arm, L.arm);

  // Linterna: va atravesada en el puño derecho y sale por el lado del meñique.
  const torch = new THREE.Group();
  const metal = new THREE.MeshLambertMaterial({ color: 0x3c4046, emissive: 0x08090a });
  const cyl = (r0, r1, len, x) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, len, 14).rotateZ(-Math.PI / 2), metal); m.position.x = x; return m; };
  torch.add(cyl(0.0165, 0.0165, 0.13, 0.02), cyl(0.027, 0.018, 0.04, 0.105), cyl(0.027, 0.027, 0.012, 0.131), cyl(0.0185, 0.0185, 0.012, -0.05));
  for (let i = 0; i < 4; i++) torch.add(cyl(0.0175, 0.0175, 0.004, -0.02 + i * 0.012));   // estrías del mango
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.023, 14).rotateY(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xfff4d0, fog: false }));
  lens.position.x = 0.1375;
  torch.add(lens);
  R.hand.add(torch);

  // Orientaciones: columnas = hacia dónde apuntan los ejes X, Y, Z de la mano.
  const basis = (x, y, z) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x.normalize(), y.normalize(), z.normalize()));
  const euler = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
  // Puño con la linterna hacia adelante: antebrazo que sube desde abajo a la derecha, palma mirando a la izquierda.
  // Marco ortonormal a partir de hacia dónde apunta el eje X de la mano y, aproximadamente, el antebrazo (Z).
  const frame = (x, z) => { x.normalize(); z.addScaledVector(x, -z.dot(x)).normalize(); return basis(x, new THREE.Vector3().crossVectors(z, x), z); };
  const grip = frame(V(-0.3, 0.22, -1), V(0.5, -0.86, -0.02));
  const POSE = {
    hide: { p: V(0.3, -0.75, -0.25), q: euler(0.9, 0, 0), curl: [0.5, 0.6, 0.4], spread: 0.3, thumb: [0.5, 0.2, 0.3] },
    torch: { p: V(0.2, -0.185, -0.4), q: grip, curl: [1.25, 1.5, 0.85], spread: 0, thumb: [0.1, 1.0, 0.55] },
    warm: { p: V(0.17, -0.31, -0.45), q: euler(0.98, 0, -0.22), curl: [0.12, 0.22, 0.16], spread: 1, thumb: [0.75, 0.1, 0.15] },
    fist: { p: V(0.17, -0.31, -0.45), q: euler(0.98, 0, -0.22), curl: [1.25, 1.5, 0.85], spread: 0, thumb: [0.15, 0.95, 0.75] },
    reach: { p: V(0.13, -0.3, -0.52), q: euler(0.2, 0.15, -0.25), curl: [0.45, 0.5, 0.35], spread: 0.7, thumb: [0.7, 0.25, 0.3] },
  };
  // Cuando carga la mano derecha: se busca cuánto cerrar los dedos para que el hueco tenga justo el
  // grosor del mango, y se encaja la linterna en ese hueco, apoyada en la palma.
  const HANDLE = 0.0165;
  R.onReady = () => {
    const base = [1.25, 1.5, 0.85];
    let best = null;
    for (let k = 0.55; k <= 1.25; k += 0.025) {
      const curl = base.map((c) => c * k);
      R.setPose(curl, 0, POSE.torch.thumb);
      const cav = R.gripCavity();
      const err = Math.abs(cav.radius - HANDLE);
      if (!best || err < best.err) best = { err, curl, cav };
    }
    POSE.torch.curl = best.curl; POSE.fist.curl = best.curl;
    torch.quaternion.setFromUnitVectors(V(1, 0, 0), best.cav.axis);
    torch.position.copy(best.cav.center).addScaledVector(best.cav.axis, -0.02);
  };
  const mirror = (pose) => ({ ...pose, p: V(-pose.p.x, pose.p.y, pose.p.z), q: new THREE.Quaternion(pose.q.x, -pose.q.y, -pose.q.z, pose.q.w) });
  const LP = { hide: mirror(POSE.hide), warm: mirror(POSE.warm), reach: mirror(POSE.reach), fist: mirror(POSE.fist) };

  const state = (pose) => ({ p: pose.p.clone(), q: pose.q.clone(), curl: [...pose.curl], spread: pose.spread, thumb: [...pose.thumb] });
  const cur = { r: state(POSE.hide), l: state(LP.hide) };
  const ease = (c, t, k) => {
    c.p.lerp(t.p, k); c.q.slerp(t.q, k);
    for (let i = 0; i < 3; i++) { c.curl[i] += (t.curl[i] - c.curl[i]) * k; c.thumb[i] += (t.thumb[i] - c.thumb[i]) * k; }
    c.spread += (t.spread - c.spread) * k;
  };
  let reach = 0;

  return {
    reach() { reach = 0.45; },
    // s: { torch, lit (0..1), warm, bob, tremble, moving, t }
    update(dt, s) {
      reach = Math.max(0, reach - dt);
      const k = Math.min(1, dt * 9), dbg = window.__handPose;
      const rt = dbg ? POSE[dbg] || POSE.hide : s.torch ? POSE.torch : s.warm ? POSE.warm : POSE.hide;
      const lt = dbg ? LP[dbg] || LP.hide : reach > 0 ? LP.reach : s.warm ? LP.warm : LP.hide;
      ease(cur.r, rt, k); ease(cur.l, lt, reach > 0 ? Math.min(1, dt * 16) : k);

      const ax = Math.min(1, camera.aspect * 0.8);   // en pantalla vertical las manos se acercan al centro
      const sway = Math.sin(s.bob) * 0.012 * s.moving, lift = Math.abs(Math.cos(s.bob)) * 0.01 * s.moving, breathe = Math.sin(s.t * 1.6) * 0.004;
      const tr = () => (Math.random() - 0.5) * 0.012 * s.tremble;
      for (const [a, c, sign] of [[R, cur.r, 1], [L, cur.l, -1]]) {
        a.arm.position.set(c.p.x * ax + sway + tr(), c.p.y + lift + breathe + tr(), c.p.z);
        a.arm.quaternion.copy(c.q);
        const view = window.__handView;   // solo para revisar la mano desde otros ángulos
        if (view && sign === 1) { a.arm.position.fromArray(view.p); a.arm.rotation.fromArray(view.e); }
        if (s.tremble > 0) a.arm.rotateX(tr() * 4);
        // la muñeca acompaña un poco el paso
        a.hand.rotation.set(Math.sin(s.bob + sign) * 0.03 * s.moving, 0, 0);
        a.setPose(c.curl, c.spread, c.thumb);
      }
      torch.visible = !!s.torch || cur.r.p.y < -0.5 || dbg === 'torch';
      lens.material.color.setScalar(s.torch ? 0.15 + s.lit * 0.75 : 0.05);
    },
  };
}
