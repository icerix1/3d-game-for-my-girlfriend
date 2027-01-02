import * as THREE from 'three';
import { FullScreenQuad } from '../vendor/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from '../vendor/addons/postprocessing/UnrealBloomPass.js';

// ---------- Cielo: degradado, sol, luna, estrellas y nubes ----------
// vol: pasos del trazado de las nubes con volumen (0 = la capa plana de antes).
// Las nubes con volumen no se calculan en cada píxel de la pantalla: se pintan cada tanto en una textura que cubre
// toda la bóveda (res x res), y el cielo solo la lee. Cambian despacio, así que no se nota, y cuesta casi nada.
export function createSky(scene, octaves, vol = 0, res = 384, every = 0.5) {
  const cloudRT = vol > 0 ? new THREE.WebGLRenderTarget(res, res, { type: THREE.HalfFloatType, depthBuffer: false }) : null;
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    defines: { OCT: octaves, VOL: vol },
    uniforms: {
      uHorizon: { value: new THREE.Color() }, uZenith: { value: new THREE.Color() },
      uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 0.9, 0.7) },
      uMoon: { value: new THREE.Vector3(0, -1, 0) }, uNight: { value: 0 }, uDay: { value: 1 }, uDusk: { value: 0 },
      uCloud: { value: 0 }, uTime: { value: 0 }, uFlash: { value: 0 }, uDrift: { value: new THREE.Vector2() }, tClouds: { value: cloudRT ? cloudRT.texture : null },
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
      #if VOL > 0
        uniform sampler2D tClouds;
      #endif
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
        #if VOL > 0
        // La bóveda está aplanada en la textura: el cenit en el centro, el horizonte en el borde.
        vec4 cl = texture2D(tClouds, d.xz / (1.0 + max(d.y, 0.0)) * 0.5 + 0.5) * step(0.0, d.y);
        col = col * (1.0 - cl.a) + cl.rgb + vec3(0.9, 0.95, 1.0) * uFlash * 0.6 * cl.a;
        col += vec3(0.6, 0.7, 0.9) * uFlash * 0.25;
        #else
        // Nubes: una capa plana proyectada, más cubierta cuanto peor el clima.
        vec2 cp = d.xz / (d.y + 0.12) * 1.3 + uTime * vec2(0.012, 0.005);
        float cover = mix(0.62, 0.22, uCloud);
        float c = smoothstep(cover, cover + 0.3, fbm(cp)) * smoothstep(0.0, 0.12, d.y);
        vec3 lit = mix(uHorizon * 1.25 + uSunCol * 0.25 * uDay, uHorizon * 0.55, uCloud);
        col = mix(col, lit + vec3(0.9, 0.95, 1.0) * uFlash * (0.4 + fbm(cp * 2.0)), c * (0.75 + 0.25 * uCloud));
        col += vec3(0.6, 0.7, 0.9) * uFlash * 0.25;
        #endif
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const bake = cloudRT && new FullScreenQuad(new THREE.ShaderMaterial({
    defines: { VOL: vol }, uniforms: mat.uniforms, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `varying vec2 vUv;
      uniform vec3 uHorizon, uZenith, uSun, uSunCol, uMoon; uniform float uNight, uDay, uCloud, uTime;
      float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        // Nubes con volumen: una losa de aire entre dos alturas que se recorre a pasos, sumando densidad y luz.
        uniform vec2 uDrift;
        float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
                     mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
        float cloudD(vec3 p, float cover) {
          float h = p.y - 1.0;                                            // 0 en la base de la losa, 1 en el tope
          float shape = smoothstep(0.0, 0.12, h) * smoothstep(1.0, 0.3, h);   // base chata, copa redondeada
          vec3 q = p * vec3(0.8, 1.25, 0.8) + vec3(uTime * 0.016 + uDrift.x, 0.0, uTime * 0.007 + uDrift.y);
          // Un ruido grande decide dónde hay nubes y dónde cielo abierto; otro más fino les da los bultos.
          float d = clamp((n3(q * 0.42 + 5.1) * 0.5 + n3(q) * 0.32 + n3(q * 2.13 + 3.7) * 0.18) * shape - cover, 0.0, 1.0) * 9.0;
          #if VOL > 10
            d -= (n3(q * 5.3 + 9.1) * 0.6 + n3(q * 11.7 + 1.3) * 0.3) * (1.0 - smoothstep(0.0, 1.6, d));   // los bordes se deshilachan
          #endif
              return clamp(d, 0.0, 1.0);
        }
      void main() {
        gl_FragColor = vec4(0.0);
        vec2 v = vUv * 2.0 - 1.0; float r2 = dot(v, v);
        if (r2 > 1.0) return;
        vec3 d = vec3(2.0 * v.x, 1.0 - r2, 2.0 * v.y) / (1.0 + r2);   // de la textura a la dirección en el cielo
        if (d.y > 0.012) {
          float cover = mix(0.47, 0.2, uCloud);
          float t0 = 1.0 / d.y, t1 = min(2.0 / d.y, t0 + 5.0);
          float stp = (t1 - t0) / float(VOL);
          float t = t0 + stp * 0.5;   // sin tramado: en una textura que después se estira, se vería como una grilla de puntos
          vec3 L = uSun.y > -0.08 ? uSun : uMoon;
          float back = max(dot(d, L), 0.0);
          // Luz directa (sol o luna), con el borde brillante de mirar a contraluz, y luz del cielo que llega de todos lados.
          vec3 direct = (uSunCol * uDay * 1.25 + vec3(0.3, 0.38, 0.55) * uNight * 0.2) * (0.8 + 1.2 * pow(back, 6.0)) * (1.0 - 0.72 * uCloud);
          vec3 amb = mix(uZenith, uHorizon, 0.55) * (1.0 - 0.35 * uCloud);
          float T = 1.0; vec3 acc = vec3(0.0);
          for (int i = 0; i < VOL; i++) {
            vec3 p = d * t;
            float dn = cloudD(p, cover);
            if (dn > 0.01) {
              float sh = exp(-cloudD(p + L * 0.25, cover) * 2.6 - dn * 0.9);   // cuánta nube hay entre este punto y la luz
              float a = 1.0 - exp(-dn * stp * 5.0);
              acc += T * a * (amb * (0.42 + 0.5 * (p.y - 1.0)) + direct * sh);
              T *= 1.0 - a;
              if (T < 0.03) break;
            }
            t += stp;
          }
          float al = (1.0 - T) * smoothstep(0.012, 0.11, d.y);
          vec3 cc = mix(acc / max(1.0 - T, 0.001), uHorizon * 1.05, (1.0 - smoothstep(0.02, 0.3, d.y)) * 0.75);   // lejos se funden con la bruma
          gl_FragColor = vec4(cc * al, al);
        }
      }`,
  }));
  let wait = 0;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(20, 24, 12), mat);
  sky.renderOrder = -10; sky.frustumCulled = false;
  scene.add(sky);
  // Repinta las nubes si ya pasó el intervalo (o ahora mismo, con force).
  sky.bake = (renderer, dt, force) => {
    if (!bake || ((wait -= dt) > 0 && !force)) return;
    wait = every;
    const rt = renderer.getRenderTarget();
    renderer.setRenderTarget(cloudRT); bake.render(renderer); renderer.setRenderTarget(rt);
  };
  return sky;
}

// ---------- Agua (laguna y arroyo comparten material) ----------
// ssr: pasos del rayo de reflejo en pantalla (0 = solo refleja el cielo).
export function createWaterMaterial(ssr = 0) {
  return new THREE.ShaderMaterial({
    transparent: true, fog: true, defines: { SSR: ssr },
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uHorizon: { value: new THREE.Color() }, uZenith: { value: new THREE.Color() },
      uLightDir: { value: new THREE.Vector3(0, 1, 0) }, uLightCol: { value: new THREE.Color() }, uRain: { value: 0 },
      tScene: { value: null }, tDepth: { value: null }, uProj: { value: new THREE.Matrix4() }, uProjInv: { value: new THREE.Matrix4() }, uInvRes: { value: new THREE.Vector2(1, 1) }, uSSR: { value: 0 },
    }]),
    vertexShader: `varying vec3 vW;
      #include <fog_pars_vertex>
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `varying vec3 vW;
      uniform float uTime, uRain; uniform vec3 uHorizon, uZenith, uLightDir, uLightCol;
      #include <fog_pars_fragment>
      #if SSR > 0
        uniform sampler2D tScene, tDepth; uniform mat4 uProj, uProjInv; uniform vec2 uInvRes; uniform float uSSR;
        float viewZ(vec2 uv) { vec4 q = uProjInv * vec4(uv * 2.0 - 1.0, texture2D(tDepth, uv).r * 2.0 - 1.0, 1.0); return q.z / q.w; }
      #endif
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
        float alpha = mix(0.8, 0.98, fres);
        #if SSR > 0
        if (uSSR > 0.5) {
          // La escena sin el agua ya está dibujada en una textura, con su profundidad: de ahí salen el fondo y los reflejos.
          vec2 suv = gl_FragCoord.xy * uInvRes;
          vec3 vp = (viewMatrix * vec4(vW, 1.0)).xyz;
          // Fondo: se ve torcido por las ondas y se apaga con la profundidad del agua.
          vec2 ruv = suv + n.xz * 1.6 / (1.0 + -vp.z * 0.18);
          float bz = viewZ(ruv);
          if (bz > vp.z) { ruv = suv; bz = viewZ(suv); }              // no torcer hacia algo que está delante del agua
          float th = max(0.0, vp.z - bz);
          vec3 body = texture2D(tScene, ruv).rgb * exp(-th * vec3(1.5, 0.8, 1.0)) + deep * (1.0 - exp(-th * 1.3));
          // Reflejo: el rayo rebotado avanza a pasos cada vez más largos hasta tocar algo dibujado.
          vec3 rd = reflect(normalize(vp), normalize((viewMatrix * vec4(n, 0.0)).xyz));
          vec3 refl = sky; vec3 q = vp; float stp = 0.3;
          for (int i = 0; i < SSR; i++) {
            q += rd * stp;
            vec4 c = uProj * vec4(q, 1.0);
            vec2 u = c.xy / c.w * 0.5 + 0.5;
            if (c.w <= 0.0 || u.x < 0.0 || u.x > 1.0 || u.y < 0.0 || u.y > 1.0) break;
            float z = viewZ(u);
            if (z > q.z + 0.04) {
              if (z < q.z + 1.0 + stp * 2.0) {
                // Afinar: medio paso atrás y adelante hasta quedar sobre la superficie.
                float h = stp * 0.5; q -= rd * h;
                for (int k = 0; k < 4; k++) { c = uProj * vec4(q, 1.0); u = c.xy / c.w * 0.5 + 0.5; h *= 0.5; q += rd * (viewZ(u) > q.z + 0.04 ? -h : h); }
                c = uProj * vec4(q, 1.0); u = clamp(c.xy / c.w * 0.5 + 0.5, 0.0, 1.0);
                vec2 e = smoothstep(0.0, 0.1, u) * smoothstep(1.0, 0.9, u);   // cerca del borde de la pantalla se desvanece
                refl = mix(sky, texture2D(tScene, u).rgb, e.x * e.y);
              }
              break;
            }
            stp *= 1.2;
          }
          col = mix(body, refl, 0.03 + 0.97 * fres) + uLightCol * spec * 0.9;
          alpha = 1.0;
        }
        #endif
        gl_FragColor = vec4(col, alpha);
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
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uProjInv: { value: new THREE.Matrix4() }, uProjScale: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 }, uMad: { value: 0 }, uExposure: { value: 1 }, uSick: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uMad, uExposure, uSick; varying vec2 vUv;
    vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    #ifdef AO
      // Oclusión ambiental: con la profundidad de cada píxel se arma su posición, y se mira cuánto lo tapan los vecinos.
      uniform sampler2D tDepth; uniform mat4 uProjInv; uniform vec2 uProjScale;
      vec3 vpos(vec2 uv) { vec4 p = uProjInv * vec4(uv * 2.0 - 1.0, texture2D(tDepth, uv).r * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
      float occlusion(vec2 uv) {
        if (texture2D(tDepth, uv).r > 0.99995) return 1.0;               // cielo
        vec3 P = vpos(uv);
        float dist = -P.z;
        if (dist > 42.0) return 1.0;
        vec3 N = normalize(cross(dFdx(P), dFdy(P)));
        vec2 rad = min(vec2(0.09), 0.55 * uProjScale / dist);
        float ang = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832, occ = 0.0;
        for (int i = 0; i < AO; i++) {
          float a = ang + float(i) * 2.4;
          vec3 v = vpos(uv + vec2(cos(a), sin(a)) * rad * ((float(i) + 0.6) / float(AO))) - P;
          float l = length(v);
          occ += max(0.0, dot(N, v) / (l + 0.0001) - 0.16) * smoothstep(1.1, 0.25, l);
        }
        return 1.0 - clamp(occ / float(AO) * 2.1, 0.0, 0.8) * smoothstep(42.0, 24.0, dist);
      }
    #endif
    void main() {
      vec2 uv = vUv + vec2(sin(vUv.y * 9.0 + uTime * 1.3), cos(vUv.x * 8.0 + uTime * 1.1)) * 0.006 * uSick;
      vec2 c = uv - 0.5; float r2 = dot(c, c);
      #ifdef CHROMA
        float ca = 0.002 + uMad * 0.01;
        vec3 col = vec3(texture2D(tDiffuse, uv + c * ca).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - c * ca).b);
      #else
        vec3 col = texture2D(tDiffuse, uv).rgb;
      #endif
      #ifdef AO
        col *= occlusion(uv);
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

// La escena se dibuja en una textura (color y profundidad). Con eso: el agua toma reflejos y fondo de lo ya dibujado,
// el brillo de lo muy claro se desparrama (bloom), y el pase final oscurece rincones y hace el revelado.
export function createPost(renderer, scene, camera, Q) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const needDepth = Q.ao > 0 || Q.ssr > 0;
  const depth = needDepth ? new THREE.DepthTexture(size.x, size.y, THREE.UnsignedIntType) : null;
  const rtA = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: Q.msaa, depthTexture: depth });
  const rtB = Q.ssr > 0 ? new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType }) : null;
  const bloom = Q.bloom ? new UnrealBloomPass(new THREE.Vector2(size.x * Q.bloom, size.y * Q.bloom), 0.32, 0.55, 1.0) : null;
  const final = new THREE.ShaderMaterial({ uniforms: THREE.UniformsUtils.clone(FinalShader.uniforms), vertexShader: FinalShader.vertexShader, fragmentShader: FinalShader.fragmentShader, depthTest: false, depthWrite: false, defines: {} });
  if (Q.bloom && Q.msaa) final.defines.CHROMA = 1;
  if (Q.ao > 0) { final.defines.AO = Q.ao; final.uniforms.tDepth.value = depth; }
  const quad = new FullScreenQuad(final);
  // Copia de la escena (con su profundidad) sobre la que después se dibuja el agua.
  const copy = rtB && new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: { tColor: { value: rtA.texture }, tDepth: { value: depth } }, depthFunc: THREE.AlwaysDepth,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform sampler2D tColor, tDepth; varying vec2 vUv; void main() { gl_FragColor = texture2D(tColor, vUv); gl_FragDepth = texture2D(tDepth, vUv).r; }',
  }));
  let water = null, waterNear = () => false;
  return {
    uniforms: final.uniforms,
    // El agua va en la capa 1: así se puede dibujar aparte, después de todo lo demás.
    setWater(mat, near) { if (!rtB) return; water = mat; waterNear = near; mat.uniforms.tScene.value = rtA.texture; mat.uniforms.tDepth.value = depth; },
    setSize(w, h, pr) {
      const W = Math.max(1, Math.floor(w * pr)), H = Math.max(1, Math.floor(h * pr));
      if (depth) { depth.image.width = W; depth.image.height = H; depth.needsUpdate = true; }
      rtA.setSize(W, H); if (rtB) rtB.setSize(W, H);
      if (bloom) bloom.setSize(W * Q.bloom, H * Q.bloom);
      if (water) water.uniforms.uInvRes.value.set(1 / W, 1 / H);
    },
    render() {
      const split = !!water && waterNear();
      if (water) water.uniforms.uSSR.value = split ? 1 : 0;
      if (needDepth) {
        final.uniforms.uProjInv.value.copy(camera.projectionMatrixInverse);
        final.uniforms.uProjScale.value.set(camera.projectionMatrix.elements[0] * 0.5, camera.projectionMatrix.elements[5] * 0.5);
      }
      let cur = rtA;
      if (split) camera.layers.set(0);
      renderer.setRenderTarget(rtA); renderer.render(scene, camera);
      if (split) {
        water.uniforms.uProj.value.copy(camera.projectionMatrix); water.uniforms.uProjInv.value.copy(camera.projectionMatrixInverse);
        renderer.setRenderTarget(rtB); copy.render(renderer);
        const sa = renderer.shadowMap.autoUpdate;
        renderer.autoClear = false; renderer.shadowMap.autoUpdate = false; camera.layers.set(1);
        renderer.render(scene, camera);
        renderer.autoClear = true; renderer.shadowMap.autoUpdate = sa; camera.layers.set(0); camera.layers.enable(1);
        cur = rtB;
      }
      if (bloom) bloom.render(renderer, null, cur, 0, false);
      final.uniforms.tDiffuse.value = cur.texture;
      renderer.setRenderTarget(null); quad.render(renderer);
    },
  };
}

// ---------- Luz del cielo sobre los materiales (reflejos suaves y relleno) ----------
// Un cielo chico, solo degradado y resplandor del sol, se convierte en mapa de entorno. Se rehace cuando el color cambia.
export function createEnvLight(renderer, scene, every) {
  const pm = new THREE.PMREMGenerator(renderer);
  const s = new THREE.Scene();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthTest: false,
    uniforms: { uHorizon: { value: new THREE.Color() }, uZenith: { value: new THREE.Color() }, uGround: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() } },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vDir; uniform vec3 uHorizon, uZenith, uGround, uSun, uSunCol;
      void main() { vec3 d = normalize(vDir);
        vec3 col = d.y > 0.0 ? mix(uHorizon, uZenith, pow(d.y, 0.5)) : mix(uHorizon, uGround, smoothstep(0.0, 0.25, -d.y));
        col += uSunCol * pow(max(dot(d, uSun), 0.0), 6.0) * 0.5;
        gl_FragColor = vec4(col, 1.0); }`,
  });
  s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 16, 8), mat));
  const last = new THREE.Color(-1, -1, -1), lastDir = new THREE.Vector3();
  let rt = null, wait = 0;
  return {
    // env: colores del momento (world.env); ground: color del suelo iluminado.
    update(dt, env, ground) {
      wait -= dt;
      const dc = Math.abs(env.horizon.r - last.r) + Math.abs(env.horizon.g - last.g) + Math.abs(env.horizon.b - last.b);
      if (rt && (wait > 0 || (dc < 0.035 && lastDir.distanceToSquared(env.lightDir) < 0.02))) return;
      wait = every; last.copy(env.horizon); lastDir.copy(env.lightDir);
      const u = mat.uniforms;
      u.uHorizon.value.copy(env.horizon); u.uZenith.value.copy(env.zenith); u.uGround.value.copy(ground);
      u.uSun.value.copy(env.lightDir); u.uSunCol.value.copy(env.lightCol).multiplyScalar(env.lightPow * 0.3);
      const next = pm.fromScene(s, 0, 0.1, 50);
      scene.environment = next.texture;
      if (rt) rt.dispose();
      rt = next;
    },
  };
}

// ---------- Aire: polvo y polen que flotan a la luz, y hojas que caen ----------
// Todo se mueve en el shader (una caja que se repite alrededor de la cámara): no cuesta nada por cuadro en JavaScript.
export function createAir(scene, dot, atlas, cell, motes, leaves) {
  const geo = (n, h) => { const a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = Math.random() * 24; a[i * 3 + 1] = Math.random() * h; a[i * 3 + 2] = Math.random() * 24; } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(a, 3)); return g; };
  const shared = { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uScale: { value: 500 }, uWind: { value: 0 } };
  const dust = new THREE.Points(geo(motes, 7), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { ...shared, uMap: { value: dot }, uCol: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3(0, 1, 0) } },
    vertexShader: `uniform float uTime, uScale, uWind; uniform vec3 uCam, uSun; varying float vA;
      void main() {
        vec3 box = vec3(24.0, 7.0, 24.0);
        vec3 drift = vec3(sin(uTime * 0.21 + position.z * 1.7) * 0.5 + uTime * (0.05 + uWind * 0.5), sin(uTime * 0.33 + position.x * 2.1) * 0.3 - uTime * 0.02, cos(uTime * 0.18 + position.y * 2.3) * 0.5);
        vec3 p = mod(position + drift - uCam, box) - box * 0.5;
        vec4 mv = viewMatrix * vec4(p + uCam, 1.0);
        // A contraluz brillan más: es lo que hace visible el polvo en un rayo de sol.
        float back = pow(max(dot(normalize(p), uSun), 0.0), 3.0);
        vA = (0.25 + 0.75 * back) * (1.0 - smoothstep(8.0, 12.0, length(p))) * smoothstep(0.4, 1.6, -mv.z) * (0.5 + 0.5 * sin(uTime * 0.9 + position.x * 7.0));
        gl_Position = projectionMatrix * mv; gl_PointSize = clamp(0.022 * uScale / -mv.z, 1.0, 5.0);
      }`,
    fragmentShader: `uniform sampler2D uMap; uniform vec3 uCol; varying float vA;
      void main() { gl_FragColor = vec4(uCol, 1.0) * texture2D(uMap, gl_PointCoord).a * vA;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  const fall = leaves > 0 ? new THREE.Points(geo(leaves, 14), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: { ...shared, uMap: { value: atlas }, uCell: { value: new THREE.Vector4(...cell) }, uLight: { value: new THREE.Color() }, uAmount: { value: 1 } },
    vertexShader: `uniform float uTime, uScale, uWind, uAmount; uniform vec3 uCam; varying float vA, vRot;
      void main() {
        vec3 box = vec3(24.0, 14.0, 24.0);
        float id = fract(position.x * 3.71 + position.z * 1.93);
        float fallT = uTime * (0.55 + id * 0.5);
        // Caen balanceándose, y el viento las empuja de costado.
        vec3 drift = vec3(sin(fallT * 1.3 + id * 40.0) * 0.6 + uTime * uWind * 1.6, -fallT, cos(fallT * 1.1 + id * 17.0) * 0.6 + uTime * uWind * 0.6);
        vec3 p = mod(position + drift - uCam, box) - box * 0.5;
        vec4 mv = viewMatrix * vec4(p + uCam, 1.0);
        vRot = fallT * (1.5 + id * 2.0) + id * 6.28;
        vA = step(id, uAmount) * (1.0 - smoothstep(8.0, 12.0, length(p.xz))) * smoothstep(0.5, 1.5, -mv.z) * smoothstep(7.0, 5.5, p.y);
        gl_Position = projectionMatrix * mv; gl_PointSize = clamp((0.09 + id * 0.05) * uScale / -mv.z, 0.0, 40.0) * step(0.01, vA);
      }`,
    fragmentShader: `uniform sampler2D uMap; uniform vec4 uCell; uniform vec3 uLight; varying float vA, vRot;
      void main() {
        vec2 c = gl_PointCoord - 0.5; float s = sin(vRot), k = cos(vRot);
        c = vec2(c.x * k - c.y * s, c.x * s + c.y * k) * vec2(1.0, 1.0 + 0.8 * abs(sin(vRot * 0.7)));   // gira y se pone de canto
        if (abs(c.x) > 0.5 || abs(c.y) > 0.5) discard;
        // Un pedazo chico de la celda de hojas secas: una o dos hojas, no el montón entero.
        vec4 t = texture2D(uMap, mix(uCell.xy, uCell.zw, vec2(0.36, 0.36) + (c + 0.5) * 0.28));
        if (t.a < 0.45) discard;
        gl_FragColor = vec4(t.rgb * uLight, vA);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })) : null;
  const tmp = new THREE.Color();
  dust.frustumCulled = false; scene.add(dust);
  if (fall) { fall.frustumCulled = false; scene.add(fall); }
  return {
    setScale(v) { shared.uScale.value = v; },
    // day 0..1, rain 0..1, wind 0..1; env: colores y dirección de la luz.
    update(t, cam, env, day, rain, wind) {
      shared.uTime.value = t; shared.uCam.value.copy(cam); shared.uWind.value = wind;
      const du = dust.material.uniforms;
      dust.visible = day > 0.05 && rain < 0.5;
      du.uCol.value.copy(env.lightCol).multiplyScalar(0.5 * day * (1 - rain * 2) * Math.min(1, env.lightPow));
      du.uSun.value.copy(env.lightDir);
      if (fall) { const fu = fall.material.uniforms; fu.uAmount.value = 0.25 + wind * 0.75; fu.uLight.value.copy(env.lightCol).multiplyScalar(env.lightPow * 0.12).add(tmp.copy(env.horizon).multiplyScalar(0.55)); }
    },
  };
}

