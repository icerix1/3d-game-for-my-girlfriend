import * as THREE from 'three';
import { EffectComposer } from '../vendor/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/addons/postprocessing/RenderPass.js';
import { ShaderPass } from '../vendor/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from '../vendor/addons/postprocessing/UnrealBloomPass.js';

// ---------- Cielo: degradado, sol, luna, estrellas y nubes ----------
export function createSky(scene, octaves) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    defines: { OCT: octaves },
    uniforms: {
      uHorizon: { value: new THREE.Color() }, uZenith: { value: new THREE.Color() },
      uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 0.9, 0.7) },
      uMoon: { value: new THREE.Vector3(0, -1, 0) }, uNight: { value: 0 }, uDay: { value: 1 }, uDusk: { value: 0 },
      uCloud: { value: 0 }, uTime: { value: 0 }, uFlash: { value: 0 },
    },
    vertexShader: `varying vec3 vDir;
      void main() { vDir = position; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; }`,
    fragmentShader: `varying vec3 vDir;
      uniform vec3 uHorizon, uZenith, uSun, uSunCol, uMoon; uniform float uNight, uDay, uDusk, uCloud, uTime, uFlash;
      float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < OCT; i++) { s += a * vn(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 col = mix(uHorizon, uZenith, pow(h, 0.5));
        float s = max(dot(d, uSun), 0.0);
        col = mix(col, vec3(0.95, 0.45, 0.2), pow(s, 2.5) * uDusk * (1.0 - h) * 0.9);
        float clear = 1.0 - uCloud * 0.9;
        col += uSunCol * (smoothstep(0.9990, 0.9996, s) * 6.0 + pow(s, 24.0) * 0.5 + pow(s, 4.0) * 0.12) * uDay * clear;
        float m = max(dot(d, uMoon), 0.0);
        col += vec3(0.75, 0.82, 1.0) * (smoothstep(0.9993, 0.9996, m) * 1.6 + pow(m, 90.0) * 0.12) * uNight * clear;
        vec3 p = d * 140.0; vec3 ip = floor(p);
        float star = step(0.992, hash(ip)) * smoothstep(0.45, 0.05, length(fract(p) - 0.5));
        col += vec3(star) * uNight * smoothstep(0.05, 0.35, d.y) * (0.5 + 0.5 * hash(ip + 3.0)) * clear;
        // Nubes: una capa plana proyectada, más cubierta cuanto peor el clima.
        vec2 cp = d.xz / (d.y + 0.12) * 1.3 + uTime * vec2(0.012, 0.005);
        float cover = mix(0.62, 0.22, uCloud);
        float c = smoothstep(cover, cover + 0.3, fbm(cp)) * smoothstep(0.0, 0.12, d.y);
        vec3 lit = mix(uHorizon * 1.25 + uSunCol * 0.25 * uDay, uHorizon * 0.55, uCloud);
        col = mix(col, lit + vec3(0.9, 0.95, 1.0) * uFlash * (0.4 + fbm(cp * 2.0)), c * (0.75 + 0.25 * uCloud));
        col += vec3(0.6, 0.7, 0.9) * uFlash * 0.25;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(20, 24, 12), mat);
  sky.renderOrder = -10; sky.frustumCulled = false;
  scene.add(sky);
  return sky;
}

// ---------- Agua (laguna y arroyo comparten material) ----------
export function createWaterMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uHorizon: { value: new THREE.Color() }, uZenith: { value: new THREE.Color() },
      uLightDir: { value: new THREE.Vector3(0, 1, 0) }, uLightCol: { value: new THREE.Color() }, uRain: { value: 0 },
    }]),
    vertexShader: `varying vec3 vW;
      #include <fog_pars_vertex>
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `varying vec3 vW;
      uniform float uTime, uRain; uniform vec3 uHorizon, uZenith, uLightDir, uLightCol;
      #include <fog_pars_fragment>
      void main() {
        vec2 p = vW.xz;
        float a1 = dot(p, vec2(0.83, 0.56)) * 1.1 + uTime * 0.8, a2 = dot(p, vec2(-0.38, 0.92)) * 2.3 - uTime * 1.1;
        float a3 = dot(p, vec2(0.97, -0.26)) * 5.3 + uTime * 1.7, a4 = dot(p, vec2(-0.71, -0.7)) * 9.1 - uTime * 2.2;
        float k = 1.0 + uRain * 2.5;
        vec3 n = normalize(vec3((cos(a1) * 0.025 - cos(a2) * 0.012 + cos(a3) * 0.016 - cos(a4) * 0.008) * k, 1.0,
                                (cos(a1) * 0.017 + cos(a2) * 0.03 - cos(a3) * 0.005 - cos(a4) * 0.008) * k));
        vec3 V = normalize(cameraPosition - vW);
        float fres = pow(1.0 - max(dot(n, V), 0.0), 4.0);
        vec3 Rf = reflect(-V, n);
        vec3 sky = mix(uHorizon, uZenith, clamp(Rf.y, 0.0, 1.0));
        float spec = pow(max(dot(Rf, uLightDir), 0.0), 220.0);
        vec3 deep = vec3(0.012, 0.03, 0.028) * (0.25 + dot(uHorizon, vec3(0.6)));
        vec3 col = mix(deep, sky, 0.12 + 0.88 * fres) + uLightCol * spec * 0.9;
        gl_FragColor = vec4(col, mix(0.8, 0.98, fres));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

// ---------- Lluvia: líneas que se reciclan alrededor de la cámara ----------
export function createRain(scene, count) {
  const base = new Float32Array(count * 6), end = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const x = Math.random() * 26, y = Math.random() * 18, z = Math.random() * 26;
    base.set([x, y, z, x, y, z], i * 6); end[i * 2 + 1] = 1;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(base, 3));
  g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uAmount: { value: 0 }, uWind: { value: 0 }, uRoof: { value: 0 }, uTint: { value: new THREE.Color(1, 1, 1) } },
    vertexShader: `attribute float aEnd; uniform float uTime, uWind, uRoof; uniform vec3 uCam; varying float vA;
      void main() {
        vec3 box = vec3(26.0, 18.0, 26.0), vel = vec3(uWind * 5.0, -19.0, uWind * 2.0);
        vec3 p = mod(position + vel * uTime - uCam, box) - box * 0.5;
        vA = (1.0 - smoothstep(9.0, 13.0, length(p.xz))) * mix(1.0, smoothstep(2.2, 3.4, length(p.xz)), uRoof);
        p += normalize(vel) * aEnd * 0.8;
        gl_Position = projectionMatrix * viewMatrix * vec4(p + uCam, 1.0);
      }`,
    fragmentShader: `uniform float uAmount; uniform vec3 uTint; varying float vA;
      void main() { gl_FragColor = vec4(uTint * vec3(0.8, 0.86, 0.95), vA * (0.12 + uAmount * 0.2));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const rain = new THREE.LineSegments(g, mat);
  rain.frustumCulled = false; rain.visible = false;
  scene.add(rain);
  return rain;
}

// ---------- Luciérnagas ----------
export function createFireflies(scene, tex, count) {
  const base = new Float32Array(count * 3);
  for (let i = 0; i < count * 3; i++) base[i] = Math.random() * 30;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(base, 3));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uAmount: { value: 0 }, uScale: { value: 500 }, uMap: { value: tex } },
    vertexShader: `uniform float uTime, uScale; uniform vec3 uCam; varying float vA;
      void main() {
        vec3 box = vec3(30.0, 5.0, 30.0);
        vec3 drift = vec3(sin(uTime * 0.3 + position.z), sin(uTime * 0.5 + position.x) * 0.4, cos(uTime * 0.25 + position.y * 3.0)) * 1.2;
        vec3 p = mod(position + drift - vec3(uCam.x, 0.0, uCam.z), box) - vec3(15.0, 0.0, 15.0);
        vA = max(0.0, sin(uTime * 1.6 + position.x * 5.0 + position.z * 3.0)) * (1.0 - smoothstep(10.0, 14.0, length(p.xz)));
        vec4 mv = viewMatrix * vec4(p.x + uCam.x, uCam.y - 1.4 + p.y * 0.6, p.z + uCam.z, 1.0);
        gl_Position = projectionMatrix * mv; gl_PointSize = clamp(0.055 * uScale / -mv.z, 1.5, 4.5);
      }`,
    fragmentShader: `uniform sampler2D uMap; uniform float uAmount; varying float vA;
      void main() { gl_FragColor = vec4(vec3(0.8, 1.3, 0.3) * 1.6, 1.0) * texture2D(uMap, gl_PointCoord) * vA * uAmount;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const f = new THREE.Points(g, mat);
  f.frustumCulled = false;
  scene.add(f);
  return f;
}

// ---------- Huellas en el barro ----------
export function createFootprints(scene, tex) {
  const N = 28;
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.16, 0.34).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: tex, color: 0x050403, transparent: true, opacity: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), N);
  const d = new THREE.Object3D();
  d.scale.setScalar(0.0001); d.updateMatrix();
  for (let i = 0; i < N; i++) mesh.setMatrixAt(i, d.matrix);
  mesh.frustumCulled = false;
  scene.add(mesh);
  let next = 0, side = 1;
  return {
    add(x, y, z, yaw) {
      side = -side;
      d.position.set(x + Math.cos(yaw) * 0.13 * side, y + 0.03, z - Math.sin(yaw) * 0.13 * side);
      d.rotation.set(0, yaw, 0); d.scale.setScalar(1); d.updateMatrix();
      mesh.setMatrixAt(next, d.matrix); next = (next + 1) % N;
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

// ---------- Partículas (fuego, chispas, humo, aliento) ----------
class Particles {
  constructor(scene, tex, n, additive) {
    this.n = n; this.next = 0;
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 4); this.size = new Float32Array(n);
    this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n).fill(1); this.kind = new Uint8Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uMap: { value: tex }, uScale: { value: 500 } },
      vertexShader: `attribute vec4 aCol; attribute float aSize; uniform float uScale; varying vec4 vCol;
        void main() { vCol = aCol; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aSize * uScale / -mv.z; }`,
      fragmentShader: `uniform sampler2D uMap; varying vec4 vCol;
        void main() { gl_FragColor = vCol * texture2D(uMap, gl_PointCoord);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
  spawn(kind, x, y, z, vx, vy, vz, life) {
    const i = this.next; this.next = (i + 1) % this.n;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3);
    this.life[i] = life; this.max[i] = life; this.kind[i] = kind;
  }
  update(dt) {
    const { pos, vel, col, size, life, max, kind } = this;
    for (let i = 0; i < this.n; i++) {
      if (life[i] <= 0) { col[i * 4 + 3] = 0; size[i] = 0; continue; }
      life[i] -= dt;
      const t = 1 - Math.max(0, life[i]) / max[i], j = i * 3, c = i * 4;
      pos[j] += vel[j] * dt; pos[j + 1] += vel[j + 1] * dt; pos[j + 2] += vel[j + 2] * dt;
      if (kind[i] === 0) {        // llama: de amarillo a rojo
        vel[j] *= 1 - dt * 2; vel[j + 2] *= 1 - dt * 2;
        col[c] = 1.0; col[c + 1] = 0.62 - t * 0.5; col[c + 2] = 0.16 - t * 0.15; col[c + 3] = Math.sin(Math.min(1, t * 1.1) * Math.PI) * 0.4;
        size[i] = (0.42 - t * 0.3) * (max[i] < 0.43 ? 0.38 : 1);
      } else if (kind[i] === 1) { // chispa
        vel[j + 1] -= dt * 0.6; vel[j] += (Math.random() - 0.5) * dt * 3; vel[j + 2] += (Math.random() - 0.5) * dt * 3;
        col[c] = 1.6; col[c + 1] = 0.7; col[c + 2] = 0.2; col[c + 3] = 1 - t;
        size[i] = 0.05;
      } else if (kind[i] === 2) { // humo
        vel[j] += dt * 0.12;
        col[c] = col[c + 1] = col[c + 2] = 0.09; col[c + 3] = Math.sin(t * Math.PI) * 0.22;
        size[i] = 0.5 + t * 1.6;
      } else {                    // aliento
        col[c] = col[c + 1] = col[c + 2] = 0.3; col[c + 3] = Math.sin(t * Math.PI) * 0.03;
        size[i] = 0.08 + t * 0.22;
      }
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = a.aCol.needsUpdate = a.aSize.needsUpdate = true;
  }
}

export function createFireFX(scene, tex, amount) {
  const glow = new Particles(scene, tex, Math.round(90 * amount), true);
  const smoke = new Particles(scene, tex, Math.round(34 * amount), false);
  const r = (a) => (Math.random() - 0.5) * a;
  let acc = 0;
  return {
    setScale(v) { glow.mat.uniforms.uScale.value = v; smoke.mat.uniforms.uScale.value = v; },
    // Vaho al respirar con frío: sale delante de la cara.
    // Llama suelta en un punto (la punta de la antorcha).
    flame(p) { glow.spawn(0, p.x + r(0.03), p.y, p.z + r(0.03), r(0.15), 0.5 + Math.random() * 0.4, r(0.15), 0.22 + Math.random() * 0.2); if (Math.random() < 0.06) glow.spawn(1, p.x, p.y + 0.05, p.z, r(0.5), 0.8 + Math.random(), r(0.5), 0.7); },
    // Humo espeso de hojas verdes: la señal de rescate.
    signal(p) { for (let i = 0; i < 2; i++) smoke.spawn(2, p.x + r(0.3), p.y + 1 + Math.random(), p.z + r(0.3), r(0.3), 1.6 + Math.random(), r(0.3), 3.5 + Math.random() * 2); },
    breath(p, fwd) {
      for (let i = 0; i < 3; i++) smoke.spawn(3, p.x + fwd.x * 0.35 + r(0.05), p.y - 0.12, p.z + fwd.z * 0.35 + r(0.05), fwd.x * 0.5 + r(0.1), 0.12, fwd.z * 0.5 + r(0.1), 1.1 + Math.random() * 0.5);
    },
    // fire: {x, y, z, k} de la fogata visible más cercana, o null.
    update(dt, fire) {
      if (fire) {
        acc += dt * 70 * amount * fire.k;
        while (acc > 1) {
          acc -= 1;
          const q = Math.random();
          if (q < 0.8) glow.spawn(0, fire.x + r(0.3), fire.y + 0.15, fire.z + r(0.3), r(0.5), 0.9 + Math.random() * 0.8, r(0.5), 0.45 + Math.random() * 0.45);
          else if (q < 0.9) glow.spawn(1, fire.x + r(0.2), fire.y + 0.4, fire.z + r(0.2), r(0.9), 1.3 + Math.random() * 1.6, r(0.9), 0.8 + Math.random() * 1.2);
          else smoke.spawn(2, fire.x + r(0.2), fire.y + 0.9, fire.z + r(0.2), r(0.2), 0.7 + Math.random() * 0.4, r(0.2), 2.5 + Math.random() * 2);
        }
      }
      glow.update(dt); smoke.update(dt);
    },
  };
}

// ---------- Postprocesado: tonos, grano, viñeta, y distorsión por cordura o fiebre ----------
const FinalShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uMad: { value: 0 }, uExposure: { value: 1 }, uSick: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uMad, uExposure, uSick; varying vec2 vUv;
    vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 uv = vUv + vec2(sin(vUv.y * 9.0 + uTime * 1.3), cos(vUv.x * 8.0 + uTime * 1.1)) * 0.006 * uSick;
      vec2 c = uv - 0.5; float r2 = dot(c, c);
      #ifdef CHROMA
        float ca = 0.002 + uMad * 0.01;
        vec3 col = vec3(texture2D(tDiffuse, uv + c * ca).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - c * ca).b);
      #else
        vec3 col = texture2D(tDiffuse, uv).rgb;
      #endif
      col = aces(col * uExposure);
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(l), col, 0.93 - uMad * 0.55);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.22);          // algo más de contraste
      col *= mix(vec3(0.93, 1.0, 1.04), vec3(1.05, 1.0, 0.94), l);  // sombras frías, luces cálidas
      col = mix(col, col * vec3(0.9, 1.05, 0.7), uSick * 0.5);
      col *= 1.0 - r2 * (0.85 + uMad * 1.9);
      col = pow(max(col, 0.0), vec3(1.0 / 2.2));
      col += (hash(vUv * 937.0 + fract(uTime) * 61.0) - 0.5) * (0.03 + uMad * 0.06);
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export function createPost(renderer, scene, camera, Q) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: Q.msaa });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  if (Q.bloom) composer.addPass(new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.3, 0.5, 1.0));
  const final = new ShaderPass(FinalShader);
  if (Q.bloom) { final.material.defines.CHROMA = 1; }
  composer.addPass(final);
  return { composer, uniforms: final.uniforms };
}
