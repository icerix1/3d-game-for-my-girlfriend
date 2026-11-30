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
      // Tonos de piel pintados por vértice: palma más clara, yemas rosadas, uñas pálidas, nudillos más oscuros.
      const g = o.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, names = o.skeleton.bones.map((bn) => bn.name);
      const pos = g.attributes.position, nor = g.attributes.normal, col = new Float32Array(si.count * 3);
      const vp = new THREE.Vector3(), vn = new THREE.Vector3(), nm3 = new THREE.Matrix3().getNormalMatrix(o.matrixWorld);
      const ends = {}, knuckles = FINGERS.map((f) => wp(`${f}-finger-phalanx-proximal`));
      for (const f of [...FINGERS.map((x) => x + '-finger'), 'thumb']) ends[f] = { d: wp(`${f}-phalanx-distal`), t: wp(`${f}-tip`) };
      for (let i = 0; i < si.count; i++) {
        vp.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); vn.fromBufferAttribute(nor, i).applyMatrix3(nm3).normalize();
        let tip = 0, who = '';
        for (let k = 0; k < 4; k++) {
          const n = names[si.getComponent(i, k)] || '', w = sw.getComponent(i, k);
          if (n.includes('distal') || n.includes('tip')) { tip += w; if (w > 0.3) who = n.replace(/-(phalanx-distal|tip)$/, ''); }
        }
        const palmSide = Math.max(0, vn.dot(palm)), back = Math.max(0, -vn.dot(palm));
        let r = 1 + palmSide * 0.1 + tip * 0.05, gg = 1 + palmSide * 0.03 - tip * 0.07, b = 1 + palmSide * 0.02 - tip * 0.07;
        for (const kn of knuckles) { const d = vp.distanceTo(kn); if (d < 0.016 && back > 0.3) { const q = (1 - d / 0.016) * 0.14; r -= q * 0.6; gg -= q; b -= q; } }
        const e = ends[who];
        if (e && tip > 0.5) {   // uña: cara de arriba de la última falange
          const dir = e.t.clone().sub(e.d), len = dir.length(); dir.normalize();
          const along = vp.clone().sub(e.d).dot(dir) / len;
          const up = who === 'thumb' ? vn.dot(e.d.clone().sub(center).normalize()) : back;
          if (along > 0.3 && up > 0.72) { r = 1.2; gg = 1.1; b = 1.08; }
        }
        col[i * 3] = r; col[i * 3 + 1] = gg; col[i * 3 + 2] = b;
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
  // per: cuánto cierra cada dedo respecto de `curl` (índice, medio, anular, meñique)
  const setPose = (curl, spread, tp, per) => {
    if (!rig) return;
    rig.fingers.forEach((f, i) => { const m = per ? per[i] : 1; turn(f.j[0], curl[0] * m, f.splay * spread); turn(f.j[1], curl[1] * m); turn(f.j[2], curl[2] * m); });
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
  // Cuánto cerrar los dedos para envolver algo de cierto radio, y dónde queda ese algo.
  const fitGrip = (radius, thumbPose) => {
    const base = [1.25, 1.5, 0.85];
    let best = null;
    for (let k = 0.3; k <= 1.3; k += 0.025) {
      const curl = base.map((c) => c * k);
      setPose(curl, 0, thumbPose);
      const cav = gripCavity(), err = Math.abs(cav.radius - radius);
      if (!best || err < best.err) best = { err, curl, center: cav.center, axis: cav.axis };
    }
    return best;
  };
  // Cada dedo se cierra por separado hasta tocar un cilindro (centro, eje, radio): así ninguno queda
  // flotando ni lo atraviesa. Devuelve el multiplicador de cada dedo.
  const wrapFingers = (curl, thumbPose, center, axis, r) => {
    const P = new THREE.Vector3(), d = new THREE.Vector3(), per = [1, 1, 1, 1];
    rig.fingers.forEach((f, i) => {
      for (let m = 1.45; m >= 0.5; m -= 0.025) {
        per[i] = m; setPose(curl, 0, thumbPose, per); arm.updateWorldMatrix(true, true);
        let min = 1;
        for (const b of [f.j[1].b, f.j[2].b, f.j[2].b.children[0]]) { d.copy(hand.worldToLocal(b.getWorldPosition(P))).sub(center); d.addScaledVector(axis, -d.dot(axis)); min = Math.min(min, d.length()); }
        if (min >= r + 0.0078) break;
      }
    });
    return per;
  };
  // Busca la postura del pulgar que deja la yema lo más cerca posible de un punto (por ejemplo, un botón).
  const fitThumb = (curl, per, target) => {
    const P = new THREE.Vector3(), tip = rig.thumb[2].b.children[0];
    let best = null;
    for (let a = 0; a <= 1.001; a += 0.2) for (let b = 0; b <= 1.401; b += 0.175) for (let c = 0; c <= 1.001; c += 0.2) {
      setPose(curl, 0, [a, b, c], per); arm.updateWorldMatrix(true, true);
      const dist = hand.worldToLocal(tip.getWorldPosition(P)).distanceTo(target);
      if (!best || dist < best.dist) best = { dist, thumb: [a, b, c] };
    }
    return best;
  };
  // Para sostener un cilindro de radio r apoyado en la palma: dónde va, y cuánto se pueden cerrar los
  // dedos sin atravesarlo (se mide la distancia real de cada falange al eje del objeto).
  const palmGrip = (r, thumbPose) => {
    arm.updateWorldMatrix(true, true);
    const P = new THREE.Vector3(), loc = (b) => hand.worldToLocal(b.getWorldPosition(P).clone());
    const kn = rig.fingers.map((f) => loc(f.j[0].b));
    const K = kn.reduce((a, b) => a.add(b.clone()), new THREE.Vector3()).multiplyScalar(0.25);
    const axis = kn[3].clone().sub(kn[0]).normalize();
    const center = new THREE.Vector3(K.x, K.y - (0.0255 + r), K.z - 0.005);
    const base = [1.25, 1.5, 0.85], d = new THREE.Vector3();
    let curl = base.map((c) => c * 0.2);
    for (let k = 1.3; k >= 0.2; k -= 0.025) {
      const c = base.map((v) => v * k);
      setPose(c, 0, thumbPose);
      arm.updateWorldMatrix(true, true);
      let min = 1;
      for (const f of rig.fingers) for (const b of [f.j[1].b, f.j[2].b, f.j[2].b.children[0]]) {
        d.copy(loc(b)).sub(center); d.addScaledVector(axis, -d.dot(axis));
        min = Math.min(min, d.length());
      }
      if (min >= r + 0.0078) { curl = c; break; }
    }
    return { curl, center, axis, palm: new THREE.Vector3(K.x, K.y - 0.02, K.z * 0.62) };
  };
  const api = { arm, hand, setPose, gripCavity, fitGrip, palmGrip, wrapFingers, fitThumb, onReady: null, ready: () => !!rig };
  return api;
}

export function createHands(camera, Q, tex, ATLAS) {
  const std = Q.post;   // en calidad media y alta la piel tiene algo de brillo
  const M = {
    hand: std ? new THREE.MeshStandardMaterial({ color: 0xb98a6d, roughness: 0.66, metalness: 0, emissive: 0x120b08, vertexColors: true, bumpMap: pores(), bumpScale: 0.6 })
      : new THREE.MeshLambertMaterial({ color: 0xb98a6d, emissive: 0x120b08, vertexColors: true }),
    sleeve: new THREE.MeshLambertMaterial({ map: fabric(), color: 0xb9bfae, emissive: 0x070806, side: THREE.DoubleSide }),
  };
  const R = buildArm(-1, M), L = buildArm(1, M);
  camera.add(R.arm, L.arm);
  // Reloj en la muñeca izquierda, sobre la manga.
  {
    const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.041, 0.041, 0.02, 14, 1, true).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x2a211a, side: THREE.DoubleSide }));
    const face = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.007, 16), new THREE.MeshLambertMaterial({ color: 0x8a8d90 }));
    const dial = new THREE.Mesh(new THREE.CircleGeometry(0.016, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xd8d2bc, fog: false }));
    strap.position.z = 0.04; face.position.set(0, 0.04, 0.04); dial.position.set(0, 0.0441, 0.04);
    L.arm.add(strap, face, dial);
  }
  const lam = (o) => new THREE.MeshLambertMaterial(o);

  // Linterna: va atravesada en el puño derecho y sale por el lado del meñique.
  const torch = new THREE.Group();
  const metal = lam({ color: 0x3c4046, emissive: 0x08090a });
  const cyl = (r0, r1, len, x, mat = metal) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, len, 14).rotateZ(-Math.PI / 2), mat); m.position.x = x; return m; };
  torch.add(cyl(0.0165, 0.0165, 0.13, 0.02), cyl(0.027, 0.018, 0.04, 0.105), cyl(0.027, 0.027, 0.012, 0.131), cyl(0.0185, 0.0185, 0.012, -0.05));
  for (let i = 0; i < 4; i++) torch.add(cyl(0.0175, 0.0175, 0.004, -0.02 + i * 0.012));   // estrías del mango
  const button = cyl(0.009, 0.009, 0.008, -0.06, lam({ color: 0x5a2c24 }));
  torch.add(button, cyl(0.0285, 0.0285, 0.004, 0.118), cyl(0.0195, 0.0195, 0.006, 0.07));
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.023, 14).rotateY(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xfff4d0, fog: false }));
  lens.position.x = 0.1375;
  torch.add(lens);
  R.hand.add(torch);

  // Antorcha: un palo con la punta envuelta, que arde. Va en la derecha, con el pulgar hacia arriba.
  const brand = new THREE.Group();
  brand.add(cyl(0.012, 0.014, 0.42, -0.12, lam({ map: tex.bark.map, color: 0xd8c0a0 })), cyl(0.024, 0.02, 0.08, -0.35, lam({ color: 0x1c1410 })));
  // Llama: dos gotas alargadas, una dentro de otra, que se mezclan con lo que hay detrás.
  const drop = (r, len, color, op) => new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8).scale(len, r, r).translate(-len * 0.75, 0, 0),
    new THREE.MeshBasicMaterial({ color, fog: false, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false }));
  const flame = drop(0.034, 0.085, 0xff7a1c, 0.85), core = drop(0.02, 0.055, 0xffd070, 0.9);
  flame.position.x = -0.37; core.position.x = -0.37;
  brand.add(flame, core); brand.visible = false;
  // Lanza para pescar: la punta sale por el lado del meñique, hacia abajo y adelante.
  const spear = new THREE.Group();
  spear.add(cyl(0.012, 0.014, 1.06, 0.36, lam({ map: tex.bark.map, color: 0xd8c0a0 })), (() => { const m = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.12, 6).rotateZ(-Math.PI / 2), lam({ color: 0xe6dcc0 })); m.position.x = 0.885; return m; })());
  spear.visible = false;
  R.hand.add(spear);
  R.hand.add(brand);

  // Lo que puede llevar la mano izquierda. Cada cosa indica el grosor por donde se agarra.
  const card = (rect, w, h) => {
    const g = new THREE.PlaneGeometry(w, h), [u0, v0, u1, v1] = rect, uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), v0 + (v1 - v0) * uv.getY(i));
    return new THREE.Mesh(g, lam({ map: tex.atlas, alphaTest: 0.4, side: THREE.DoubleSide, color: 0xa0a890 }));
  };
  const wood = lam({ map: tex.bark.map, color: 0xd8c0a0 });
  const group = (...ms) => { const g = new THREE.Group(); g.add(...ms); return g; };
  // kind: 'grip' = cilindro atravesado en el puño; 'stem' = se sostiene por el tallo y asoma del puño;
  // 'cup' = suelto en la palma hacia arriba. r = radio real por donde se agarra.
  const stem = (rect, w, h, alongX) => { const m = card(rect, w, h); m.geometry.translate(alongX ? w / 2 - 0.015 : 0, alongX ? 0 : h / 2 - 0.015, 0); return m; };
  const PROPS = {
    stick: { kind: 'grip', r: 0.0135, mesh: cyl(0.012, 0.015, 0.62, 0.1, wood) },
    log: { kind: 'grip', r: 0.032, mesh: cyl(0.03, 0.034, 0.28, 0.02, lam({ map: tex.bark.map })), thumb: [0.55, 0.45, 0.25] },
    can: { kind: 'grip', r: 0.028, mesh: cyl(0.028, 0.028, 0.1, 0.005, lam({ color: 0x9aa0a3 })), thumb: [0.5, 0.5, 0.25] },
    battery: { kind: 'cup', mesh: group(cyl(0.007, 0.007, 0.05, 0, lam({ color: 0x8a7a30 })), (() => { const m = cyl(0.007, 0.007, 0.05, 0, lam({ color: 0x8a7a30 })); m.position.z = 0.016; return m; })()) },
    leaf: { kind: 'stem', r: 0.006, mesh: stem(ATLAS.bigleaf, 0.26, 0.15, true), alongX: true },
    tinder: { kind: 'stem', r: 0.009, mesh: stem(ATLAS.dry, 0.2, 0.2, false) },
    herb: { kind: 'stem', r: 0.007, mesh: stem(ATLAS.herb, 0.2, 0.22, false) },
    stone: { kind: 'cup', mesh: group((() => { const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.024, 0), lam({ map: tex.rock.map })); m.scale.y = 0.7; return m; })()) },
    fish: { kind: 'grip', r: 0.019, mesh: group((() => { const m = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 7).scale(0.085, 0.02, 0.03), lam({ color: 0x6f7a78 })); m.position.x = 0.03; return m; })(),
      (() => { const m = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.045, 4).rotateZ(Math.PI / 2).scale(1, 0.3, 1), lam({ color: 0x66747a })); m.position.x = 0.125; return m; })()) },
    nut: { kind: 'cup', mesh: group(...[0, 1, 2].map((i) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.011, 7, 6), lam({ color: 0x6a4a2c })); m.position.set(i * 0.02 - 0.02, 0, (i % 2) * 0.016); return m; })) },
    egg: { kind: 'cup', mesh: group((() => { const m = new THREE.Mesh(new THREE.SphereGeometry(1, 9, 7).scale(0.02, 0.016, 0.016), lam({ color: 0xd8d2c0 })); return m; })()) },
    root: { kind: 'grip', r: 0.012, mesh: group(cyl(0.006, 0.014, 0.16, 0.04, lam({ color: 0x8a6a4a })), cyl(0.003, 0.006, 0.08, 0.15, lam({ color: 0x8a6a4a }))) },
    meat: { kind: 'grip', r: 0.02, mesh: group((() => { const m = new THREE.Mesh(new THREE.SphereGeometry(1, 9, 7).scale(0.07, 0.026, 0.04), lam({ color: 0x8a4a40 })); m.position.x = 0.03; return m; })()) },
    berry: { kind: 'cup', mesh: group(...[0, 1, 2, 3].map((i) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.0095, 8, 6), lam({ color: 0xa8182c })); m.position.set((i % 2) * 0.019 - 0.009, 0, (i >> 1) * 0.018 - 0.009); return m; })) },
    mushroom: { kind: 'cup', mesh: group(new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.008, 0.04, 6).rotateZ(1.2), lam({ color: 0xd8cdb4 })),
      (() => { const c = new THREE.Mesh(new THREE.SphereGeometry(0.022, 9, 5, 0, 6.29, 0, 1.5).scale(1, 0.6, 1).rotateZ(1.2), lam({ color: 0x8a5a32 })); c.position.set(-0.02, 0.008, 0); return c; })()) },
  };
  for (const k in PROPS) { PROPS[k].mesh.visible = false; L.hand.add(PROPS[k].mesh); }

  // Orientaciones: columnas = hacia dónde apuntan los ejes X, Y, Z de la mano.
  const basis = (x, y, z) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x.normalize(), y.normalize(), z.normalize()));
  const euler = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
  // Marco ortonormal a partir de hacia dónde apunta el eje X de la mano y, aproximadamente, el antebrazo (Z).
  const frame = (x, z) => { x.normalize(); z.addScaledVector(x, -z.dot(x)).normalize(); return basis(x, new THREE.Vector3().crossVectors(z, x), z); };
  const FIST = [1.25, 1.5, 0.85], THUMB = [0.1, 1.0, 0.55];
  const POSE = {
    hide: { p: V(0.3, -0.75, -0.25), q: euler(0.9, 0, 0), curl: [0.5, 0.6, 0.4], spread: 0.3, thumb: [0.5, 0.2, 0.3] },
    // Puño con algo atravesado: antebrazo que sube desde abajo, palma hacia adentro.
    // Agarre alto, con el pulgar sobre el botón de la cola: el antebrazo sube desde abajo a la derecha.
    torch: { p: V(0.19, -0.19, -0.42), q: frame(V(-0.45, 0.3, -1), V(0.42, -0.86, 0.28)), curl: FIST, spread: 0, thumb: THUMB, wrist: -0.12 },
    spear: { p: V(0.22, -0.12, -0.42), q: frame(V(-0.3, -0.45, -0.86), V(0.5, -0.45, 0.7)), curl: FIST, spread: 0, thumb: THUMB },
    brand: { p: V(0.24, -0.3, -0.5), q: frame(V(0.05, -1, -0.12), V(0.35, -0.25, 0.9)), curl: FIST, spread: 0, thumb: THUMB },
    hold: { p: V(0.19, -0.2, -0.4), q: frame(V(-0.45, 0.3, -1), V(0.45, -0.88, 0.05)), curl: FIST, spread: 0, thumb: THUMB },
    mouth: { p: V(0.07, -0.17, -0.27), q: frame(V(-0.85, 0.35, -0.3), V(0.25, -0.8, 0.55)), curl: FIST, spread: 0, thumb: THUMB },
    over: { p: V(0.1, -0.33, -0.5), q: frame(V(-0.3, 0.1, -1), V(0.5, -0.5, 0.7)), curl: FIST, spread: 0, thumb: THUMB },   // sobre el fuego
    work: { p: V(0.12, -0.3, -0.42), q: euler(0.55, 0, -0.25), curl: [1.0, 1.2, 0.7], spread: 0, thumb: [0.2, 0.7, 0.4] },
    cup: { p: V(0.05, -0.17, -0.22), q: euler(0.2, 0.5, -1.3), curl: [0.45, 0.5, 0.3], spread: 0, thumb: [0.2, 0.4, 0.2] },   // mano ahuecada a la boca
    warm: { p: V(0.17, -0.31, -0.45), q: euler(0.98, 0, -0.22), curl: [0.12, 0.22, 0.16], spread: 1, thumb: [0.75, 0.1, 0.15] },
    // tomar de la lata: el puño la inclina con la boca hacia la cara
    sip: { p: V(0.09, -0.2, -0.3), q: frame(V(0, -0.8, -0.6), V(0.5, -0.6, 0.6)), curl: FIST, spread: 0, thumb: THUMB },
    palmup: { p: V(0.15, -0.3, -0.44), q: euler(-0.35, 0.1, 2.9), curl: [0.4, 0.45, 0.3], spread: 0.3, thumb: [0.6, 0.2, 0.2] },
    // mano a la boca: dedos hacia arriba, palma hacia la cara, antebrazo que sube desde abajo
    mouthup: { p: V(0.08, -0.2, -0.28), q: frame(V(-0.94, -0.2, -0.02), V(0.2, -0.95, 0.1)), curl: [0.4, 0.45, 0.3], spread: 0.3, thumb: [0.6, 0.2, 0.2] },
    // mirar el reloj: el antebrazo cruza por delante, con el dorso de la muñeca hacia la cara
    watch: { p: V(0.03, -0.2, -0.36), q: frame(V(0.45, 0.25, -0.8), V(0.8, -0.3, 0.45)), curl: [0.7, 0.8, 0.5], spread: 0, thumb: [0.3, 0.5, 0.3] },
    reach: { p: V(0.13, -0.3, -0.52), q: euler(0.2, 0.15, -0.25), curl: [0.45, 0.5, 0.35], spread: 0.7, thumb: [0.7, 0.25, 0.3] },
    fist: { p: V(0.17, -0.31, -0.45), q: euler(0.98, 0, -0.22), curl: FIST, spread: 0, thumb: THUMB },
  };
  const mirror = (pose) => ({ ...pose, p: V(-pose.p.x, pose.p.y, pose.p.z), q: new THREE.Quaternion(pose.q.x, -pose.q.y, -pose.q.z, pose.q.w) });
  const LP = {};
  for (const k in POSE) LP[k] = mirror(POSE[k]);

  // Al cargar cada mano se mide el hueco de los dedos y se encaja lo que sostiene.
  const seat = (obj, fit, s) => {
    obj.quaternion.setFromUnitVectors(V(1, 0, 0), fit.axis.clone().multiplyScalar(s < 0 ? 1 : -1));
    obj.position.copy(fit.center);
  };
  R.onReady = () => {
    const fit = R.fitGrip(0.0165, THUMB);
    POSE.torch.curl = fit.curl; POSE.fist.curl = fit.curl;
    seat(torch, fit, -1);
    torch.position.addScaledVector(fit.axis, 0.004);
    // cada dedo envuelve el mango por separado, y el pulgar busca el botón de la cola
    const per = R.wrapFingers(fit.curl, THUMB, torch.position, fit.axis, 0.0165);
    const tail = torch.position.clone().addScaledVector(fit.axis, -0.068);
    const th = R.fitThumb(fit.curl, per, tail.clone().addScaledVector(fit.axis, -0.008));
    POSE.torch.per = per; POSE.torch.thumb = th.thumb; POSE.fist.per = per;
    const bf = R.fitGrip(0.0135, THUMB);
    POSE.brand.curl = bf.curl; seat(brand, bf, -1); POSE.brand.per = R.wrapFingers(bf.curl, THUMB, brand.position, bf.axis, 0.0135);
    const sf = R.fitGrip(0.014, THUMB);
    POSE.spear.curl = sf.curl; seat(spear, sf, -1); POSE.spear.per = R.wrapFingers(sf.curl, THUMB, spear.position, sf.axis, 0.014);
  };
  L.onReady = () => {
    for (const k in PROPS) {
      const pr = PROPS[k];
      if (pr.kind === 'cup') {   // suelto sobre la palma abierta
        const g = L.palmGrip(0.02, THUMB);
        pr.fit = { curl: [0.4, 0.45, 0.3], thumb: [0.6, 0.2, 0.2] }; pr.pose = 'palmup';
        pr.mesh.position.copy(g.palm).add(V(0, -0.012, 0));
        continue;
      }
      const g = L.palmGrip(pr.r, pr.thumb || THUMB);
      pr.fit = { curl: g.curl, thumb: pr.thumb || THUMB };
      if (pr.kind === 'grip') { seat(pr.mesh, g, 1); continue; }
      // tallo: sale del puño por el lado del pulgar, con la cara hacia quien mira (el eje del antebrazo)
      const out = g.axis.clone().negate(), nz = V(0, 0, 1).addScaledVector(out, -out.z).normalize(), side = new THREE.Vector3().crossVectors(out, nz);
      pr.mesh.quaternion.setFromRotationMatrix(pr.alongX ? new THREE.Matrix4().makeBasis(out, side.negate(), nz) : new THREE.Matrix4().makeBasis(side, out, nz));
      pr.mesh.position.copy(g.center);
    }
  };

  const ONES = [1, 1, 1, 1];
  const state = (pose) => ({ p: pose.p.clone(), q: pose.q.clone(), curl: [...pose.curl], spread: pose.spread, thumb: [...pose.thumb], wrist: pose.wrist || 0, per: [...(pose.per || ONES)] });
  const cur = { r: state(POSE.hide), l: state(LP.hide) };
  const copyState = (a, b) => { a.p.copy(b.p); a.q.copy(b.q); a.spread = b.spread; a.wrist = b.wrist; for (let i = 0; i < 3; i++) { a.curl[i] = b.curl[i]; a.thumb[i] = b.thumb[i]; } for (let i = 0; i < 4; i++) a.per[i] = b.per[i]; };
  // Mezcla entre dos estados (e de 0 a 1). `fit` reemplaza los dedos por los del agarre de un objeto.
  const blend = (c, a, t, e, fit) => {
    c.p.lerpVectors(a.p, t.p, e); c.q.slerpQuaternions(a.q, t.q, e);
    const tc = fit ? fit.curl : t.curl, tt = fit ? fit.thumb : t.thumb;
    for (let i = 0; i < 3; i++) { c.curl[i] = a.curl[i] + (tc[i] - a.curl[i]) * e; c.thumb[i] = a.thumb[i] + (tt[i] - a.thumb[i]) * e; }
    const tp = (fit && fit.per) || t.per || ONES;
    for (let i = 0; i < 4; i++) c.per[i] = a.per[i] + (tp[i] - a.per[i]) * e;
    c.spread = a.spread + (t.spread - a.spread) * e; c.wrist = a.wrist + ((t.wrist || 0) - a.wrist) * e;
  };
  const ease = (c, t, k) => blend(c, c, t, k);
  const smooth = (u) => u * u * (3 - 2 * u);

  // ---------- Mano izquierda: secuencias de pasos ----------
  // Cada paso va de donde estaba la mano a una postura, con aceleración y frenado, en `move` segundos,
  // y se sostiene hasta `t`. prop = qué lleva; cb = se llama al empezar el paso (el momento de cerrar los dedos).
  const OPEN = { curl: [0.22, 0.28, 0.18], thumb: [0.85, 0.05, 0.1] };
  const from = state(LP.hide), tmp = new THREE.Vector3(), mB = new THREE.Matrix4();
  let seq = [], prop = null, working = 0, stepT = 0, dip = 0;
  const show = (name) => { for (const k in PROPS) PROPS[k].mesh.visible = k === name; prop = name ? PROPS[name] : null; };
  const play = (steps) => { for (const st of seq) if (st.cb) st.cb(); seq = steps; stepT = 0; copyState(from, cur.l); };
  // Postura para estirarse hacia un punto del mundo: el antebrazo viene del hombro, la muñeca baja hacia el objeto.
  const SHOULDER = V(-0.24, -0.34, 0.08);
  const reachPose = (world, extra, closed) => {
    const d = world ? camera.worldToLocal(tmp.copy(world)) : tmp.set(-0.1, -0.5, -0.85);
    if (d.z > -0.25) d.set(-0.1, -0.5, -0.85);
    d.normalize();
    d.x = Math.max(-0.55, Math.min(0.3, d.x)); d.y = Math.max(-0.5, Math.min(0.15, d.y)); d.normalize();
    const pos = d.clone().multiplyScalar(0.46 + extra).add(V(-0.04, -0.03, 0));
    const z = SHOULDER.clone().sub(pos).normalize(), y = V(0, 1, 0).addScaledVector(z, -z.y).normalize(), x = new THREE.Vector3().crossVectors(y, z);
    return { p: pos, q: new THREE.Quaternion().setFromRotationMatrix(mB.makeBasis(x, y, z)), curl: OPEN.curl, spread: closed ? 0.2 : 0.9, thumb: OPEN.thumb, wrist: Math.max(-0.9, d.y * 1.1 - 0.15) };
  };
  const pick = (name, world, cb, after) => {
    const pr = PROPS[name], grip = pr.kind === 'cup' ? undefined : name;
    return [{ dyn: reachPose(world, 0), t: 0.27, dip: 1 }, { dyn: reachPose(world, 0.07, true), t: 0.17, move: 0.11, prop: grip, fitOf: name, cb, dip: 1 }, ...after];
  };

  // ---------- Mano derecha: linterna ----------
  let lastTorch = false, clickT = 9, lagX = 0, lagY = 0, thrustT = 0;
  const aim = { x: 0, y: 0 };

  return {
    aim,
    get dip() { return dip; },
    // La luz enciende recién cuando el pulgar aprieta el botón, no al levantar la mano.
    // La luz enciende cuando el pulgar aprieta, y sube de a poco en vez de aparecer de golpe.
    // Se consulta con el estado actual para no quedar un cuadro atrasada (eso hacía un parpadeo).
    gate(on) {
      if (on !== lastTorch) { lastTorch = on; clickT = 0; }
      return on ? Math.max(0, Math.min(1, (clickT - 0.24) / 0.14)) : 0;
    },
    // Punta de la antorcha en el mundo (para las llamas).
    brandTip(out) { return flame.localToWorld(out.set(-0.06, 0, 0)); },
    thrust() { thrustT = 0.3; },
    reach() { play([{ dyn: reachPose(null, 0), t: 0.4 }]); },
    // El reloj queda arriba hasta que se lo baja (lower) o empieza otra acción.
    watch() { play([{ pose: 'watch', t: 600, move: 0.32, arc: 0.02 }]); },
    lower() { if (seq[0] && seq[0].pose === 'watch') play([]); },
    // Agarrar algo del mundo: estirarse, cerrar los dedos, mirarlo un instante y guardarlo.
    take(name, world, cb) {
      const pr = PROPS[name], look = { pose: pr.pose || 'hold', t: 0.6, prop: name, arc: 0.035 }, stow = { pose: 'hide', t: 0.26, prop: name };
      play(world ? pick(name, world, cb, [look, stow]) : [{ ...look, cb }, stow]);
    },
    // Sacar algo de la mochila y echarlo al fuego.
    give(name) { play([{ pose: 'hold', t: 0.32, prop: name }, { pose: 'over', t: 0.2, move: 0.16, prop: name }, { pose: 'over', t: 0.14 }]); },
    eat(name, world, cb) {
      const up = PROPS[name].pose, m = up ? 'mouthup' : 'mouth';
      play(pick(name, world, cb, [{ pose: up || 'hold', t: 0.26, prop: name }, { pose: m, t: 0.5, prop: name, arc: 0.03 }, { pose: m, t: 0.3 }]));
    },
    drink(name, world) {
      play(name ? [{ pose: 'hold', t: 0.34, prop: name }, { pose: 'sip', t: 1.0, move: 0.34, prop: name }, { pose: 'hold', t: 0.22, prop: name }]
        : [{ dyn: reachPose(world, 0.05), t: 0.4, dip: 1 }, { pose: 'cup', t: 0.9, move: 0.36, arc: 0.03 }]);
    },
    // Tareas largas: frotar, atar, revolver. Con `name` la izquierda sostiene eso sobre el fuego.
    work(dur, name = null) { working = dur; play(name ? [{ pose: 'over', t: dur, move: 0.4, prop: name }] : []); if (!name) show(null); },
    stop() { working = 0; play([]); },
    show(v) { R.arm.visible = L.arm.visible = v; },

    // s: { torch, lit (0..1), warm, bob, tremble, moving, sprint, yawRate, pitchRate, t }
    update(dt, s) {
      const k = Math.min(1, dt * 9), dbg = window.__handPose;
      working = Math.max(0, working - dt);

      // --- izquierda ---
      let step = seq[0];
      if (step && (stepT += dt) >= step.t) { seq.shift(); stepT = 0; copyState(from, cur.l); step = seq[0]; }
      if (step && step.cb) { const cb = step.cb; step.cb = null; cb(); }
      const dp = window.__handProp;   // solo para revisar agarres
      if (dp) step = { pose: dbg || PROPS[dp].pose || 'hold', prop: dp, t: 1, move: 0.01 };
      const want = step && step.prop ? step.prop : null;
      if ((prop ? PROPS[want] !== prop : !!want)) show(want);
      const busyHands = working > 0 && !step && !s.spear;
      if (step) {
        const fitOf = step.fitOf || step.prop, e = smooth(Math.min(1, stepT / (step.move || Math.min(step.t, 0.26))));
        blend(cur.l, from, step.dyn || LP[step.pose], dp ? 1 : e, fitOf && PROPS[fitOf].fit ? PROPS[fitOf].fit : null);
        cur.l.p.y += Math.sin(Math.PI * e) * (step.arc || 0);   // la mano sube en arco, no en línea recta
      } else ease(cur.l, dbg && !dp ? LP[dbg] || LP.hide : busyHands ? LP.work : s.warm ? LP.warm : LP.hide, k);
      dip += ((step && step.dip ? 1 : 0) - dip) * Math.min(1, dt * 9);

      // --- derecha ---
      clickT += dt; thrustT = Math.max(0, thrustT - dt);
      const holding = !s.brand && (s.torch || clickT < 0.2);   // al apagar, la mano se queda un instante antes de bajar
      ease(cur.r, dbg && !dp ? POSE[dbg] || POSE.hide : s.spear ? POSE.spear : s.brand ? POSE.brand : holding ? POSE.torch : busyHands ? POSE.work : s.warm ? POSE.warm : POSE.hide, Math.min(1, dt * (holding ? 7 : 9)));
      const press = Math.exp(-(((clickT - (s.torch ? 0.26 : 0.05)) / 0.07) ** 2)) * 0.22;   // el pulgar aprieta el botón

      // Inercia: al girar, las manos (y el haz de la linterna) llegan un poco después que la mirada.
      const cl = (v, m) => Math.max(-m, Math.min(m, v));
      lagX += (cl((s.yawRate || 0) * 0.014, 0.06) - lagX) * Math.min(1, dt * 7);
      lagY += (cl(-(s.pitchRate || 0) * 0.012, 0.05) - lagY) * Math.min(1, dt * 7);
      aim.x = lagX * 7; aim.y = lagY * 7;

      const ax = Math.min(1, camera.aspect * 0.8);   // en pantalla vertical las manos se acercan al centro
      const amp = s.moving * (s.sprint ? 2 : 1);
      const sway = Math.sin(s.bob) * 0.012 * amp, lift = Math.abs(Math.cos(s.bob)) * 0.01 * amp, breathe = Math.sin(s.t * 1.6) * 0.004;
      const tr = () => (Math.random() - 0.5) * 0.012 * s.tremble;
      for (const [a, c, sign] of [[R, cur.r, 1], [L, cur.l, -1]]) {
        const mine = sign === 1 ? holding || !!s.brand : !!step;
        // al trabajar, las manos van y vienen a contratiempo
        const rub = busyHands && !mine ? Math.sin(s.t * 13) * 0.035 * sign : 0;
        a.arm.position.set(c.p.x * ax + sway + tr() + lagX, c.p.y + lift + breathe + tr() + Math.abs(rub) * 0.3 + lagY, c.p.z + rub);
        a.arm.quaternion.copy(c.q);
        const view = window.__handView;   // solo para revisar la mano desde otros ángulos
        if (view && sign === (view.left ? -1 : 1)) { a.arm.position.fromArray(view.p); a.arm.rotation.fromArray(view.e); }
        else {
          // pulso natural: nunca del todo quietas
          a.arm.rotateZ(Math.sin(s.t * 0.9 + sign) * 0.012 + lagX * 0.8); a.arm.rotateX(Math.sin(s.t * 0.7 + sign * 2) * 0.01 - lagY * 0.8);
        }
        if (s.tremble > 0) a.arm.rotateX(tr() * 4);
        a.hand.rotation.set(c.wrist + Math.sin(s.bob + sign) * 0.03 * amp, 0, 0);   // la muñeca acompaña el paso
        const th = sign === 1 ? [c.thumb[0], c.thumb[1], c.thumb[2] + press] : c.thumb;
        a.setPose(c.curl, c.spread, th, c.per);
      }
      torch.visible = !s.brand && !s.spear && (holding || cur.r.p.y < -0.5 || dbg === 'torch');
      brand.visible = (!!s.brand && !s.spear) || dbg === 'brand';
      spear.visible = !!s.spear || dbg === 'spear';
      if (spear.visible) { const k2 = Math.sin((thrustT / 0.3) * Math.PI) * 0.28; R.arm.position.addScaledVector(tmp.set(-0.12, -0.5, -0.86), k2); }
      if (brand.visible) { const f = 0.85 + Math.sin(s.t * 17) * 0.1 + Math.random() * 0.15; flame.scale.set(f, 0.9 + Math.random() * 0.2, 1); core.scale.set(0.8 + Math.random() * 0.3, 1, 1); }
      lens.material.color.setScalar(s.torch ? 0.15 + s.lit * 0.75 : 0.05);
    },
  };
}
