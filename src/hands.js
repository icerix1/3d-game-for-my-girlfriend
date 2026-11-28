import * as THREE from 'three';

// Brazos en primera persona, hechos con primitivas: la derecha lleva la linterna,
// las dos se acercan al fuego para calentarse, y la izquierda se estira al agarrar algo.

function arm(skin, sleeve, side) {
  const g = new THREE.Group();
  const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.042, 0.36, 10).rotateX(Math.PI / 2).translate(0, 0, 0.2), sleeve);
  const palm = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8).scale(0.038, 0.017, 0.05).translate(0, 0, -0.035), skin);
  g.add(fore, palm);
  for (let i = 0; i < 4; i++) {
    const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.0085, 0.05, 3, 6).rotateX(Math.PI / 2).translate(0, 0, -0.03), skin);
    f.position.set(-0.027 + i * 0.018, -0.002, -0.075); f.rotation.x = -0.9;
    g.add(f); (g.userData.fingers ||= []).push(f);
  }
  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.01, 0.035, 3, 6).rotateX(Math.PI / 2).translate(0, 0, -0.022), skin);
  thumb.position.set(0.038 * side, 0, -0.025); thumb.rotation.set(-0.3, -0.7 * side, 0);
  g.add(thumb);
  return g;
}

export function createHands(camera) {
  const skin = new THREE.MeshLambertMaterial({ color: 0xc49a7c, emissive: 0x140d09 });
  const sleeve = new THREE.MeshLambertMaterial({ color: 0x59604f, emissive: 0x080907 });
  const right = arm(skin, sleeve, -1), left = arm(skin, sleeve, 1);
  const torch = new THREE.Group();
  const metal = new THREE.MeshLambertMaterial({ color: 0x4a4f55, emissive: 0x08090a });
  torch.add(new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.15, 10).rotateX(Math.PI / 2), metal),
    new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.019, 0.05, 10).rotateX(-Math.PI / 2).translate(0, 0, -0.095), metal));
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.024, 10), new THREE.MeshBasicMaterial({ color: 0xfff4d0, fog: false }));
  lens.position.z = -0.121; lens.rotation.y = Math.PI;
  torch.add(lens);
  torch.position.set(0, -0.03, -0.07);
  right.add(torch);
  camera.add(right, left);

  const P = {   // [x, y, z, rotX, rotY, rotZ]
    rHide: [0.3, -0.62, -0.25, 0.9, 0, 0], rTorch: [0.2, -0.2, -0.36, 0.05, 0.08, 0.05], rWarm: [0.17, -0.3, -0.46, 0.95, 0, -0.3],
    lHide: [-0.3, -0.62, -0.25, 0.9, 0, 0], lWarm: [-0.17, -0.3, -0.46, 0.95, 0, 0.3], lReach: [-0.08, -0.3, -0.5, -0.5, -0.2, 0.4],
  };
  const cur = { r: [...P.rHide], l: [...P.lHide] };
  let reach = 0, fingers = 0.9;
  const ease = (a, b, k) => { for (let i = 0; i < 6; i++) a[i] += (b[i] - a[i]) * k; };

  return {
    reach() { reach = 0.45; },
    // s: { torch, lit (0..1), warm, bob, tremble, moving, t }
    update(dt, s) {
      reach = Math.max(0, reach - dt);
      const k = Math.min(1, dt * 9);
      ease(cur.r, s.torch ? P.rTorch : s.warm ? P.rWarm : P.rHide, k);
      ease(cur.l, reach > 0 ? P.lReach : s.warm ? P.lWarm : P.lHide, reach > 0 ? Math.min(1, dt * 16) : k);
      const sway = Math.sin(s.bob) * 0.012 * s.moving, lift = Math.abs(Math.cos(s.bob)) * 0.01 * s.moving;
      const tr = () => (Math.random() - 0.5) * 0.012 * s.tremble;
      const breathe = Math.sin(s.t * 1.6) * 0.004;
      const ax = Math.min(1, camera.aspect * 0.8);   // en pantalla vertical las manos se acercan al centro
      right.position.set(cur.r[0] * ax + sway + tr(), cur.r[1] + lift + breathe + tr(), cur.r[2]);
      right.rotation.set(cur.r[3] + tr() * 4, cur.r[4], cur.r[5]);
      left.position.set(cur.l[0] * ax + sway + tr(), cur.l[1] + lift + breathe + tr(), cur.l[2]);
      left.rotation.set(cur.l[3] + tr() * 4, cur.l[4], cur.l[5]);
      torch.visible = cur.r[1] > -0.5 && !s.warm || s.torch;
      lens.material.color.setScalar(s.torch ? 0.15 + s.lit * 0.75 : 0.05);
      // dedos: cerrados sobre la linterna, abiertos hacia el fuego
      const target = s.warm && !s.torch ? 0.15 : 0.9;
      fingers += (target - fingers) * k;
      for (const f of right.userData.fingers) f.rotation.x = -fingers;
      for (const f of left.userData.fingers) f.rotation.x = reach > 0 ? -0.5 : s.warm ? -0.15 : -0.9;
    },
  };
}
