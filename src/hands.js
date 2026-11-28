import * as THREE from 'three';

// Brazos en primera persona. Cada mano tiene palma modelada, cuatro dedos de tres
// falanges y un pulgar de dos, todos articulados, así cada postura cierra los dedos de verdad:
// puño alrededor de la linterna, palmas abiertas hacia el fuego, mano que se estira a agarrar.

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

// s = +1 mano izquierda (pulgar hacia +X), -1 derecha.
function buildArm(s, M) {
  const arm = new THREE.Group(), hand = new THREE.Group();
  arm.add(hand);
  // antebrazo: muñeca descubierta, puño de la campera y manga
  arm.add(new THREE.Mesh(loft([[0.005, 0.027, 0.019], [0.03, 0.026, 0.02], [0.07, 0.029, 0.024]], 12, 0.9), M.skin));
  arm.add(new THREE.Mesh(loft([[0.05, 0.036, 0.031], [0.062, 0.039, 0.034], [0.075, 0.036, 0.032], [0.2, 0.043, 0.04], [0.42, 0.055, 0.052]], 12, 1), M.sleeve));

  // palma: más ancha en los nudillos, con el bulto de la base del pulgar
  hand.add(new THREE.Mesh(loft([[0.008, 0.026, 0.017], [-0.02, 0.035, 0.016], [-0.06, 0.042, 0.0145], [-0.092, 0.041, 0.0125], [-0.101, 0.035, 0.008]], 14, 0.72), M.skin));
  const thenar = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8).scale(0.019, 0.014, 0.03), M.skin);
  thenar.position.set(s * 0.024, -0.011, -0.034); thenar.rotation.y = -s * 0.35;
  hand.add(thenar);

  const digit = (lens, r, withNail = true) => {
    const joints = [];
    let parent = new THREE.Group();
    const root = parent;
    lens.forEach((len, i) => {
      const j = i ? new THREE.Group() : parent;
      if (i) { j.position.z = -lens[i - 1]; parent.add(j); }
      const rr = r * (1 - i * 0.11);
      j.add(new THREE.Mesh(new THREE.CapsuleGeometry(rr, len, 3, 8).rotateX(Math.PI / 2).translate(0, 0, -len / 2), M.skin));
      if (withNail && i === lens.length - 1) {
        const nail = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6).scale(rr * 0.78, rr * 0.3, len * 0.42), M.nail);
        nail.position.set(0, rr * 0.82, -len * 0.62);
        j.add(nail);
      }
      joints.push(j); parent = j;
    });
    return { root, joints };
  };
  // índice, medio, anular, meñique
  const spec = [[0.03, -0.094, 0.074, 0.0092], [0.0098, -0.098, 0.082, 0.0095], [-0.0108, -0.095, 0.076, 0.009], [-0.03, -0.087, 0.06, 0.008]];
  const fingers = spec.map(([x, z, L, r], i) => {
    const d = digit([L * 0.46, L * 0.3, L * 0.24], r);
    d.root.position.set(s * x, 0.001, z); d.splay = s * (0.13 - i * 0.09);
    hand.add(d.root);
    return d;
  });
  const thumb = digit([0.036, 0.03], 0.0108);
  thumb.root.position.set(s * 0.034, -0.006, -0.03);
  hand.add(thumb.root);

  // curl: [nudillo, medio, punta] en radianes; thumbPose: [abrir hacia el costado, girar hacia la palma, flexión]
  const setPose = (curl, spread, tp) => {
    for (const f of fingers) {
      f.root.rotation.set(-curl[0], f.splay * spread, 0);
      f.joints[1].rotation.x = -curl[1]; f.joints[2].rotation.x = -curl[2];
    }
    thumb.root.rotation.set(-tp[1], -s * tp[0], -s * tp[1] * 0.8, 'YZX');
    thumb.joints[1].rotation.x = -tp[2];
  };
  return { arm, hand, setPose };
}

export function createHands(camera, Q) {
  const std = Q.post;   // en calidad media y alta la piel tiene algo de brillo
  const M = {
    skin: std ? new THREE.MeshStandardMaterial({ color: 0xb98a6d, roughness: 0.72, metalness: 0, emissive: 0x120b08, side: THREE.DoubleSide })
      : new THREE.MeshLambertMaterial({ color: 0xb98a6d, emissive: 0x120b08, side: THREE.DoubleSide }),
    nail: new THREE.MeshLambertMaterial({ color: 0xd4ab9c, emissive: 0x120b08 }),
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
  torch.position.set(0, -0.027, -0.098);
  R.hand.add(torch);

  // Orientaciones: columnas = hacia dónde apuntan los ejes X, Y, Z de la mano.
  const basis = (x, y, z) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x.normalize(), y.normalize(), z.normalize()));
  const euler = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
  // Puño con la linterna hacia adelante: antebrazo que sube desde abajo a la derecha, palma mirando a la izquierda.
  const grip = basis(V(0.06, 0.05, -1), V(0.86, 0.5, 0.08), V(0.5, -0.86, -0.02));
  const POSE = {
    hide: { p: V(0.3, -0.75, -0.25), q: euler(0.9, 0, 0), curl: [0.5, 0.6, 0.4], spread: 0.3, thumb: [0.5, 0.2, 0.3] },
    torch: { p: V(0.2, -0.185, -0.4), q: grip, curl: [1.25, 1.5, 0.85], spread: 0, thumb: [0.15, 0.95, 0.75] },
    warm: { p: V(0.17, -0.31, -0.45), q: euler(0.98, 0, -0.22), curl: [0.12, 0.22, 0.16], spread: 1, thumb: [0.75, 0.1, 0.15] },
    reach: { p: V(0.13, -0.3, -0.52), q: euler(0.2, 0.15, -0.25), curl: [0.45, 0.5, 0.35], spread: 0.7, thumb: [0.7, 0.25, 0.3] },
  };
  const mirror = (pose) => ({ ...pose, p: V(-pose.p.x, pose.p.y, pose.p.z), q: new THREE.Quaternion(pose.q.x, -pose.q.y, -pose.q.z, pose.q.w) });
  const LP = { hide: mirror(POSE.hide), warm: mirror(POSE.warm), reach: mirror(POSE.reach) };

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
