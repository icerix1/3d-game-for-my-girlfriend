import * as THREE from 'three';
import { WORLD, STREAM, PATHS, mulberry32, vnoise, smooth, lerp, heightAt, waterDepth, lineDist, pathDist, density, forestZone, ROAD, GULLIES } from './terrain.js';
import { createForest, variantTable, Builder, Scatter, grassGeometry, carpetGeometry, rosetteGeometry, bushGeometry, leafMaterial, U } from './vegetation.js';
import { ATLAS } from './textures.js';
import { SPECIES } from './flora.js';
import { createSky, createWaterMaterial } from './fx.js';
import { mergeGeometries } from '../vendor/addons/utils/BufferGeometryUtils.js';

export { WORLD, heightAt, waterDepth, lerp };
// Lo que juntás vuelve a crecer: segundos hasta que reaparece (a ritmo 1). Lo que no está acá (piedras, latas, mochilas) no vuelve.
export const REGROW = { stick: 2400, tinder: 2250, mushroom: 3000, herb: 4500, root: 4500, nut: 3000, nest: 3750 };

export function createWorld(scene, tex, Q) {
  const rng = mulberry32(1337 + WORLD.seed);
  const rand = (a, b) => a + rng() * (b - a);
  const S = WORLD.size;
  const shadows = Q.shadow > 0;
  // Con pbr los materiales tienen rugosidad y reciben la luz del cielo; sin pbr (celulares lentos), el sombreado simple de siempre.
  const Mat = Q.pbr ? THREE.MeshStandardMaterial : THREE.MeshLambertMaterial;
  const tune = (m, roughness, metalness = 0) => { if (Q.pbr) { m.roughness = roughness; m.metalness = metalness; } return m; };
  const pondDist = (x, z) => Math.hypot(x - WORLD.pond.x, z - WORLD.pond.z);
  const streamDist = (x, z, max) => { const h = lineDist(STREAM, x, z, max); return h ? h.d : max; };
  const dry = (x, z) => waterDepth(x, z) < -0.25 && streamDist(x, z, 4) >= 4 && pondDist(x, z) > 23;

  // ---------- Colisiones ----------
  const grid = new Map();
  const CELL = 4;
  const addSolid = (x, z, r) => {
    const k = Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push({ x, z, r });
  };

  // ---------- Árboles: densos en unas zonas, claros en otras ----------
  // Qué crece depende de la zona: rodales de coníferas, bosque mixto, y robledales con manchones de abedul.
  const MIX = {
    conifer: [['spruce', 0.55], ['scots', 0.3], ['birch', 0.05], ['oak', 0.04], ['dead', 0.06]],
    mixed: [['spruce', 0.2], ['scots', 0.15], ['oak', 0.35], ['birch', 0.22], ['dead', 0.08]],
    broad: [['oak', 0.62], ['birch', 0.24], ['spruce', 0.05], ['scots', 0.03], ['dead', 0.06]],
    birch: [['birch', 0.72], ['oak', 0.16], ['spruce', 0.06], ['dead', 0.06]],
  };
  const TINT = { spruce: [0.72, 0.8, 0.76], scots: [0.84, 0.88, 0.78], oak: [0.94, 0.94, 0.8], birch: [1.08, 1.06, 0.84], dead: [1, 1, 1] };
  const VT = variantTable(Q), VARIANTS_OF = VT.of;
  const placements = [];
  let tries = 0;
  while (placements.length < 2500 && tries++ < 40000) {
    const x = rand(-S / 2, S / 2), z = rand(-S / 2, S / 2);
    if (pondDist(x, z) < 23 || Math.hypot(x, z) < 5 || pathDist(x, z, 2.2) < 2.2 || streamDist(x, z, 4.5) < 4.5 || lineDist(ROAD, x, z, 4.5)) continue;
    if (rng() > 0.12 + 0.88 * density(x, z)) continue;
    const zone = forestZone(x, z), grove = vnoise(x * 0.02 + 7, z * 0.02 + 90);
    const table = MIX[zone < 0.42 ? 'conifer' : zone < 0.6 ? 'mixed' : grove > 0.6 ? 'birch' : 'broad'];
    let q = rng(), kind = table[0][0];
    for (const [k, w] of table) { if ((q -= w) <= 0) { kind = k; break; } }
    const opts = VARIANTS_OF[kind], v = opts[Math.floor(rng() * opts.length)];
    // Uno de cada cinco es un renoval: el mismo árbol, chico.
    const sapling = kind !== 'dead' && kind !== 'scots' && rng() < 0.2;
    const s = sapling ? rand(0.2, 0.45) : rand(0.72, 1.32), c = rand(0.86, 1.14), t = TINT[kind], tilt = kind === 'dead' ? 0.28 : 0.07;
    placements.push({ x, z, y: heightAt(x, z) - 0.1, rot: rand(0, 6.28), s, sx: s * rand(0.85, 1.25), v, kind, sapling,
      tx: rand(-tilt, tilt), tz: rand(-tilt, tilt), tint: [t[0] * c, t[1] * rand(0.9, 1.1), t[2] * c] });
  }
  const forest = createForest(scene, tex, Q, placements, mulberry32(4242 + WORLD.seed), VT.kinds);   // azar propio: así los objetos caen igual en toda calidad
  for (const p of placements) addSolid(p.x, p.z, forest.variants[p.v].radius * p.sx);

  // ---------- Terreno: tierra y cubierta verde mezcladas, sombra bajo los árboles ----------
  const SEG = Q.terrainSeg, step = S / SEG;
  const tGeo = new THREE.PlaneGeometry(S, S, SEG, SEG);
  tGeo.rotateX(-Math.PI / 2);
  const tp = tGeo.attributes.position, tuv = tGeo.attributes.uv;
  const colors = new Float32Array(tp.count * 3), mix = new Float32Array(tp.count * 2);
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), z = tp.getZ(i);
    const y = heightAt(x, z);
    tp.setY(i, y);
    tuv.setXY(i, x / 4.5, z / 4.5);
    const n = vnoise(x * 0.06 + 7, z * 0.06), n2 = vnoise(x * 0.25, z * 0.25 + 3);
    let c = lerp(0.62, 0.95, n) * (0.85 + n2 * 0.3);
    const wd = waterDepth(x, z);
    const mud = wd > -0.7 ? smooth(-0.7, 0.1, wd) : 0;
    c *= 1 - mud * 0.5;
    colors[i * 3] = c; colors[i * 3 + 1] = c; colors[i * 3 + 2] = c * 0.95;
    const open = smooth(0.7, 2.6, pathDist(x, z, 3)) * (1 - mud), zone = forestZone(x, z);
    // Pasto en los claros y donde entra luz; hojarasca en las zonas de hoja ancha.
    mix[i * 2] = (0.18 + vnoise(x * 0.045 + 3, z * 0.045 + 8) * 0.8 + (1 - density(x, z)) * 0.35) * open;
    mix[i * 2 + 1] = (smooth(0.42, 0.62, zone) * 0.55 + vnoise(x * 0.07 + 31, z * 0.07) * 0.3) * open;
  }
  for (const p of placements) {   // al pie de cada árbol: sombra, y el suelo que le corresponde
    if (p.sapling) continue;
    const ix = Math.round((p.x + S / 2) / step), iz = Math.round((p.z + S / 2) / step);
    const leafy = p.kind === 'oak' || p.kind === 'birch', conifer = p.kind === 'spruce' || p.kind === 'scots';
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      const jx = ix + a, jz = iz + b;
      if (jx < 0 || jz < 0 || jx > SEG || jz > SEG) continue;
      const i = jz * (SEG + 1) + jx, d = Math.hypot(tp.getX(i) - p.x, tp.getZ(i) - p.z);
      const near = Math.max(0, 1 - d / (step * 2.2));
      const k = 1 - 0.3 * Math.max(0, 1 - d / (step * 1.5));
      colors[i * 3] *= k; colors[i * 3 + 1] *= k; colors[i * 3 + 2] *= k;
      if (leafy) mix[i * 2 + 1] += near * 0.45;                // hojas caídas
      if (conifer) { mix[i * 2] -= near * 0.4; mix[i * 2 + 1] -= near * 0.3; }   // agujas: casi no crece pasto
    }
  }
  tGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  tGeo.setAttribute('aMix', new THREE.BufferAttribute(mix, 2));
  tGeo.computeVertexNormals();
  const wet = { value: 0 };
  const nm = (t) => (Q.normalMaps ? t : null);   // en calidad baja no se usa relieve por píxel
  const terrainMat = new (Q.pbr > 1 ? Mat : THREE.MeshLambertMaterial)({ map: tex.ground.map, normalMap: nm(tex.ground.normalMap), vertexColors: true });
  terrainMat.onBeforeCompile = (sh) => {
    sh.uniforms.uMap2 = { value: tex.ground2 }; sh.uniforms.uMap3 = { value: tex.ground3 }; sh.uniforms.uWet = wet;
    sh.vertexShader = 'attribute vec2 aMix;\nvarying vec2 vMix;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vMix = aMix;');
    sh.fragmentShader = 'uniform sampler2D uMap2;\nuniform sampler2D uMap3;\nuniform float uWet;\nvarying vec2 vMix;\n' + sh.fragmentShader.replace('#include <map_fragment>',
      `vec4 d1 = texture2D(map, vMapUv); vec4 d2 = texture2D(uMap2, vMapUv * 0.61); vec4 d3 = texture2D(uMap3, vMapUv * 0.83);
       float gm = smoothstep(0.38, 0.62, vMix.x + (d1.g - 0.3) * 0.5);
       float lm = smoothstep(0.36, 0.6, vMix.y + (d2.r - 0.35) * 0.5);
       vec4 gc = mix(d1 * vec4(0.82, 0.78, 0.72, 1.0), d2 * vec4(0.5, 0.54, 0.38, 1.0), gm);
       diffuseColor *= mix(gc, d3 * vec4(1.15, 1.05, 0.9, 1.0), lm * (1.0 - gm * 0.55));
       diffuseColor.rgb *= 1.0 - 0.4 * uWet;`)
      // Mojado, el suelo brilla: más en la tierra pelada que en el pasto.
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(0.96, mix(0.34, 0.7, gm), uWet);');
  };
  // El terreno se parte en bloques: así solo se dibujan los que están a la vista y dentro de la niebla.
  const TC = 7, terrainChunks = [];
  {
    const src = { position: tGeo.attributes.position, normal: tGeo.attributes.normal, uv: tGeo.attributes.uv, color: tGeo.attributes.color, aMix: tGeo.attributes.aMix };
    for (let cz = 0; cz < TC; cz++) for (let cx = 0; cx < TC; cx++) {
      const x0 = Math.round((cx * SEG) / TC), x1 = Math.round(((cx + 1) * SEG) / TC), z0 = Math.round((cz * SEG) / TC), z1 = Math.round(((cz + 1) * SEG) / TC);
      const w = x1 - x0 + 1, h = z1 - z0 + 1, g = new THREE.BufferGeometry();
      for (const name in src) {
        const a = src[name], n = a.itemSize, out = new Float32Array(w * h * n);
        for (let j = 0; j < h; j++) out.set(a.array.subarray(((z0 + j) * (SEG + 1) + x0) * n, ((z0 + j) * (SEG + 1) + x1 + 1) * n), j * w * n);
        g.setAttribute(name, new THREE.BufferAttribute(out, n));
      }
      const idx = new (w * h > 65535 ? Uint32Array : Uint16Array)((w - 1) * (h - 1) * 6);
      let k = 0;
      for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
        const a = j * w + i, b = a + w;
        idx[k++] = a; idx[k++] = b; idx[k++] = a + 1; idx[k++] = b; idx[k++] = b + 1; idx[k++] = a + 1;
      }
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, terrainMat);
      m.receiveShadow = shadows; m.matrixAutoUpdate = false;
      scene.add(m);
      terrainChunks.push({ m, x: g.boundingSphere.center.x, z: g.boundingSphere.center.z, r: g.boundingSphere.radius });
    }
    tGeo.dispose();
  }

  // ---------- Agua: laguna y arroyo ----------
  const waterMat = createWaterMaterial(Q.post ? Q.ssr : 0);
  const pond = new THREE.Mesh(new THREE.CircleGeometry(WORLD.pond.r, 40).rotateX(-Math.PI / 2), waterMat);
  pond.position.set(WORLD.pond.x, WORLD.waterY, WORLD.pond.z);
  pond.layers.set(1);   // el agua va en su propia capa: con reflejos se dibuja después del resto
  scene.add(pond);
  {
    const pos = [], idx = [], P = STREAM.pts;
    for (let i = 0; i < P.length; i++) {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
      const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz), y = STREAM.level[i] + 0.01;
      pos.push(P[i].x - (dz / l) * 2.3, y, P[i].z + (dx / l) * 2.3, P[i].x + (dz / l) * 2.3, y, P[i].z - (dx / l) * 2.3);
      if (i) { const k = (i - 1) * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    const streamMesh = new THREE.Mesh(g, waterMat);
    streamMesh.layers.set(1);
    scene.add(streamMesh);
  }
  const sky = createSky(scene, Q.cloudOct, Q.vol, Q.volRes, Q.volEvery);

  // ---------- Rocas y tocones ----------
  const dummy = new THREE.Object3D();
  const rockGeo = new THREE.IcosahedronGeometry(1, 2);
  const rp = rockGeo.attributes.position;
  for (let i = 0; i < rp.count; i++) {
    const x = rp.getX(i), y = rp.getY(i), z = rp.getZ(i);
    const k = 0.72 + vnoise(x * 1.6 + 5, y * 1.6 + z * 1.6) * 0.55;
    rp.setXYZ(i, x * k, y * k * 0.75, z * k);
  }
  rockGeo.computeVertexNormals();
  const rockMat = tune(new Mat({ map: tex.rock.map, normalMap: nm(tex.rock.normalMap) }), 0.9);   // piedra de las construcciones (textura que se repite)
  // Rocas sueltas: cuatro modelos esculpidos en Blender, con su relieve, color, oclusión y rugosidad horneados en un atlas.
  // Si los modelos no cargaron, queda la bola deformada de antes.
  const stoneGeos = tex.models ? tex.models.rocks : [rockGeo];
  const stoneMat = !tex.models ? rockMat : new Mat({ map: tex.stone.map, normalMap: nm(tex.stone.normalMap), ...(Q.pbr ? { aoMap: tex.stone.orm, roughnessMap: tex.stone.orm, roughness: 1 } : {}) });
  if (tex.models) {
    // El atlas alcanza para la forma y las manchas; el grano fino lo pone la textura de piedra de siempre, repetida encima.
    stoneMat.onBeforeCompile = (sh) => {
      sh.uniforms.uDetail = { value: tex.rock.map };
      sh.fragmentShader = 'uniform sampler2D uDetail;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= 0.5 + 1.25 * texture2D(uDetail, vMapUv * 9.0).g;');
    };
  }
  if (tex.models && stoneMat.normalScale) stoneMat.normalScale.set(1, -1);   // relieve horneado con las UV de glTF y sin tangentes: el eje vertical va al revés
  const stoneBase = stoneGeos.map((g) => (tex.models ? -g.boundingBox.min.y : 0.15));   // cuánto hay que subirla para que apoye
  const ROCKS = 260, NV = stoneGeos.length, bigRocks = [];
  // Las rocas no se mueven: en vez de dibujar siempre las 260, se funden en una sola malla por zona de 50 m,
  // que se descarta si queda fuera de la vista o detrás de la niebla. Las chicas usan el modelo liviano.
  const stoneLods = tex.models && tex.models.lods ? tex.models.lods : stoneGeos;
  const RN = 8, rockCells = new Map(), rockChunks = [];
  for (let i = 0; i < ROCKS; i++) {
    let x = rand(-S / 2, S / 2), z = rand(-S / 2, S / 2);
    if (i < 26) { const p = STREAM.pts[i % STREAM.pts.length]; x = p.x + rand(-4, 4); z = p.z + rand(-4, 4); }   // piedras del arroyo
    const big = i >= 26 && i < 75 && Math.hypot(x, z) > 8 && pondDist(x, z) > 26 && pathDist(x, z, 3) >= 3;
    const s = big ? rand(1.2, 2.6) : rand(0.2, 0.7), v = i % NV;
    const rx = rand(0, 6), ry = rand(0, 6), rz = rand(0, 6);
    if (tex.models) {
      // Apoyadas y apenas hundidas, con el musgo para arriba: giran libres solo sobre el eje vertical.
      dummy.position.set(x, heightAt(x, z) + s * (stoneBase[v] - 0.1), z);
      dummy.rotation.set((rx - 3) * 0.07, ry, (rz - 3) * 0.07);
    } else { dummy.position.set(x, heightAt(x, z) + s * 0.15, z); dummy.rotation.set(rx, ry, rz); }
    dummy.scale.set(s, s, s); dummy.updateMatrix();
    const cx = Math.min(RN - 1, Math.max(0, Math.floor((x + S / 2) / (S / RN)))), cz = Math.min(RN - 1, Math.max(0, Math.floor((z + S / 2) / (S / RN))));
    const key = cx * RN + cz;
    if (!rockCells.has(key)) rockCells.set(key, []);
    rockCells.get(key).push((big ? stoneGeos : stoneLods)[v].clone().applyMatrix4(dummy.matrix));
    if (big) { addSolid(x, z, s * 0.85); bigRocks.push({ x, z, s }); }
  }
  for (const list of rockCells.values()) {
    const g = mergeGeometries(list); list.forEach((q) => q.dispose());
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, stoneMat);
    m.castShadow = shadows; m.receiveShadow = shadows; m.matrixAutoUpdate = false; scene.add(m);
    rockChunks.push({ m, x: g.boundingSphere.center.x, z: g.boundingSphere.center.z, r: g.boundingSphere.radius });
  }
  let stoneN = 0;
  const stoneGeo = () => stoneGeos[stoneN++ % NV];   // las piedras chicas van rotando de modelo

  const barkMat = new Mat({ map: tex.bark.map, normalMap: nm(tex.bark.normalMap) });
  const woodMat = new Mat({ map: tex.bark.map, color: 0xd8c0a0 });
  const stumpGeo = new Builder()
    .add(new THREE.CylinderGeometry(0.3, 0.42, 0.55, 9, 1, true).translate(0, 0.27, 0))
    .add(new THREE.CircleGeometry(0.3, 9).rotateX(-Math.PI / 2).translate(0, 0.55, 0)).build();
  const STUMPS = 70;
  const stumps = new THREE.InstancedMesh(stumpGeo, barkMat, STUMPS);
  for (let i = 0; i < STUMPS; i++) {
    let x, z, n = 0;
    do { x = rand(-S / 2 + 8, S / 2 - 8); z = rand(-S / 2 + 8, S / 2 - 8); } while ((!dry(x, z) || Math.hypot(x, z) < 6) && n++ < 20);
    const s = rand(0.7, 1.5);
    dummy.position.set(x, heightAt(x, z) - 0.05, z); dummy.rotation.set(0, rand(0, 6), 0); dummy.scale.set(s, rand(0.6, 1.4), s); dummy.updateMatrix();
    stumps.setMatrixAt(i, dummy.matrix);
    addSolid(x, z, 0.4 * s);
  }
  stumps.frustumCulled = false; stumps.castShadow = shadows; stumps.receiveShadow = shadows; stumps.matrixAutoUpdate = false;
  scene.add(stumps);

  // ---------- Sotobosque que sigue al jugador ----------
  const cover = (min, wetOk) => (x, z, h) => {
    if (h < min || Math.abs(x) > S / 2 || Math.abs(z) > S / 2 || pathDist(x, z, 1.4) < 1.4) return null;
    if (lineDist(ROAD, x, z, 3.2)) return null;   // nada crece sobre el asfalto
    const wd = waterDepth(x, z);
    if (wd > (wetOk ? 0 : -0.5)) return null;
    return vnoise(x * 0.09, z * 0.09 + 20) < 0.24 ? null : heightAt(x, z);
  };
  // El pasto crece tupido donde el suelo es verde (claros, bordes de sendero) y ralo bajo los árboles.
  const meadow = (x, z, h) => {
    const y = cover(0, false)(x, z, h);
    if (y === null) return null;
    const g = 0.18 + vnoise(x * 0.045 + 3, z * 0.045 + 8) * 0.8 + (1 - density(x, z)) * 0.35;
    return g > 0.5 || h > 0.72 ? y : null;
  };
  // Bajo los árboles no hay pradera, pero sí manchones de pasto corto.
  const forestFloor = (x, z, h) => {
    const y = cover(0, false)(x, z, h);
    if (y === null) return null;
    const g = 0.18 + vnoise(x * 0.045 + 3, z * 0.045 + 8) * 0.8 + (1 - density(x, z)) * 0.35;
    return g > 0.36 || h > 0.5 ? y : null;
  };
  const grass = new Scatter(scene, grassGeometry(ATLAS.grass, Q.treeRows > 2 ? 3 : 2), leafMaterial(tex, 0xd6d4c0, 'grass', Q.grassR), Q.grass, Q.grassR, meadow, 11, 0.45, 1.25, true);
  const carpet = new Scatter(scene, carpetGeometry(), leafMaterial(tex, 0xc8c6b2, 'grass', Q.carpetR), Q.carpet, Q.carpetR, forestFloor, 71, 0.7, 1.5, true);
  const fernR = Q.grassR * 1.5;
  const ferns = new Scatter(scene, rosetteGeometry(ATLAS.fern, 7, 0.42, 0.2, 0.12, 0.22, Q.treeRows), leafMaterial(tex, 0x8f9c80, 'grass', fernR),
    Q.ferns, fernR, cover(0.2, true), 23, 0.7, 1.5);
  const leafyR = Q.grassR * 1.9;
  const leafy = new Scatter(scene, rosetteGeometry(ATLAS.bigleaf, 7, 0.55, 0.36, 0.25, 0.4, Q.treeRows), leafMaterial(tex, 0x8a9a7c, 'grass', leafyR),
    Math.round(Q.leafy * 0.5), leafyR, (x, z, h) => (density(x, z) < 0.35 ? null : cover(0.3, true)(x, z, h)), 37, 0.6, 1.3);
  // Arbustos sin fruto entre los troncos: llenan el bosque a la altura de los ojos.
  const shrubR = Q.grassR * 2.6;
  const shrubs = new Scatter(scene, bushGeometry(rng), leafMaterial(tex, 0x74846a, 'shrub', shrubR), Q.shrubs, shrubR,
    (x, z, h) => (density(x, z) < 0.3 || h < 0.25 ? null : cover(0, false)(x, z, h)), 53, 0.9, 1.6);
  for (const s of [grass, carpet, ferns, leafy]) s.mesh.castShadow = false;
  shrubs.mesh.castShadow = shadows;

  // ---------- Objetos con los que se interactúa ----------
  const items = [], itemGrid = new Map(), ICELL = 8, nearList = [];
  const spot = (range, ok = dry, minSpawn = 3) => {
    for (let n = 0; n < 40; n++) {
      const x = rand(-range, range), z = rand(-range, range);
      if (ok(x, z) && Math.hypot(x, z) > minSpawn && Math.hypot(x, z) < WORLD.radius - 6) return { x, z };
    }
    return null;
  };
  const addItem = (type, mesh, x, z, extra = {}) => {
    mesh.position.x = x; mesh.position.z = z;
    if (extra.y === undefined) mesh.position.y = heightAt(x, z) + (extra.lift || 0);
    scene.add(mesh);
    mesh.updateMatrix(); mesh.matrixAutoUpdate = false;   // no se mueven: la matriz se calcula una sola vez
    mesh.traverse((o) => { if (o !== mesh) { o.updateMatrix(); o.matrixAutoUpdate = false; } });
    const it = { type, x, z, mesh, alive: true, ...extra };
    items.push(it);
    const k = Math.floor(x / ICELL) + ',' + Math.floor(z / ICELL);
    if (!itemGrid.has(k)) itemGrid.set(k, []);
    itemGrid.get(k).push(it);
    return it;
  };
  const far = S / 2 - 10;

  // Palos
  const stickGeo = new THREE.CylinderGeometry(0.035, 0.055, 1.3, 6, 3).rotateZ(Math.PI / 2);
  const sp = stickGeo.attributes.position;
  for (let i = 0; i < sp.count; i++) sp.setZ(i, sp.getZ(i) + Math.sin(sp.getX(i) * 2.4) * 0.07);
  stickGeo.computeVertexNormals();
  for (let i = 0; i < 190; i++) {
    const p = spot(i < 16 ? 24 : far); if (!p) continue;
    const m = new THREE.Mesh(stickGeo, woodMat);
    m.rotation.y = rand(0, 6.28); m.castShadow = shadows;
    addItem('stick', m, p.x, p.z, { lift: 0.06 });
  }

  // Troncos caídos: dan leña y estorban el paso
  for (let i = 0; i < 46; i++) {
    const p = spot(i < 3 ? 32 : far, (x, z) => dry(x, z) && pathDist(x, z, 3) >= 3, 8); if (!p) continue;
    const L = rand(3.5, 7), r = rand(0.22, 0.38), a = rand(0, Math.PI);
    const geo = new THREE.CylinderGeometry(r * 0.85, r, L, 9, 1).rotateZ(Math.PI / 2);
    const uv = geo.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * 2, uv.getY(k) * L / 2.5);
    const m = new THREE.Mesh(geo, barkMat);
    m.rotation.y = a; m.castShadow = shadows; m.receiveShadow = shadows;
    const dx = Math.cos(a), dz = -Math.sin(a);
    addItem('log', m, p.x, p.z, { lift: r * 0.75, len: L, dx, dz, left: 3 });
    for (let s = -L / 2 + r; s <= L / 2 - r; s += r * 1.6) addSolid(p.x + dx * s, p.z + dz * s, r * 0.9);
  }

  // Arbustos de bayas: las rojas se comen, las oscuras son tóxicas
  const bushGeo = bushGeometry(rng);
  const bushMat = leafMaterial(tex, 0x7f8f72);
  const berryGeo = new THREE.SphereGeometry(0.045, 6, 5);
  const bb = new Builder();
  for (let j = 0; j < 12; j++) {
    const a = rand(0, 6.28), e = rand(0.1, 1.2);
    bb.add(berryGeo, new THREE.Matrix4().makeTranslation(Math.cos(a) * Math.cos(e) * 0.7, 0.35 + Math.sin(e) * 0.65, Math.sin(a) * Math.cos(e) * 0.7));
  }
  const berriesGeo = bb.build();
  const berryMat = [tune(new Mat({ color: 0xc0142c, emissive: 0x200004 }), 0.35), tune(new Mat({ color: 0x6a1038, emissive: 0x12000a }), 0.35)];
  for (let i = 0; i < 90; i++) {
    const p = spot(i < 5 ? 30 : far, dry, 4); if (!p) continue;
    const toxic = i >= 5 && rng() < 0.35;
    const g = new THREE.Group();
    const b = new THREE.Mesh(bushGeo, bushMat);
    b.scale.setScalar(1.35); g.add(b);
    const berries = new THREE.Mesh(berriesGeo, berryMat[toxic ? 1 : 0]);
    g.add(berries); g.rotation.y = rand(0, 6.28);
    addItem('bush', g, p.x, p.z, { part: berries, full: true, regrow: 0, toxic });
  }

  // Hongos: los de sombrero liso se comen; los de pintas claras y anillo, no
  const capGeo = new THREE.SphereGeometry(0.05, 9, 5, 0, 6.29, 0, 1.5).scale(1, 0.6, 1);
  const stemGeo = new THREE.CylinderGeometry(0.011, 0.016, 0.08, 6).translate(0, 0.04, 0);
  const dotGeo = new THREE.SphereGeometry(0.007, 4, 3);
  const mushGeo = [0, 1].map((toxic) => {
    const pale = new Builder(), cap = new Builder();
    for (let k = 0; k < 3; k++) {
      const m = new THREE.Matrix4().makeScale(0.8 + k * 0.25, 0.8 + k * 0.3, 0.8 + k * 0.25).setPosition(Math.cos(k * 2.1) * 0.07, 0, Math.sin(k * 2.1) * 0.07);
      pale.add(stemGeo, m);
      const top = 0.08 * (0.8 + k * 0.3);
      cap.add(capGeo, new THREE.Matrix4().makeScale(0.8 + k * 0.25, 1, 0.8 + k * 0.25).setPosition(Math.cos(k * 2.1) * 0.07, top - 0.005, Math.sin(k * 2.1) * 0.07));
      if (toxic) {
        pale.add(new THREE.TorusGeometry(0.017, 0.004, 4, 8).rotateX(Math.PI / 2), new THREE.Matrix4().makeTranslation(Math.cos(k * 2.1) * 0.07, top * 0.6, Math.sin(k * 2.1) * 0.07));
        for (let d = 0; d < 5; d++) pale.add(dotGeo, new THREE.Matrix4().makeTranslation(Math.cos(k * 2.1) * 0.07 + Math.cos(d * 1.3) * 0.025, top + 0.02, Math.sin(k * 2.1) * 0.07 + Math.sin(d * 1.3) * 0.025));
      }
    }
    return { pale: pale.build(), cap: cap.build() };
  });
  const paleMat = new Mat({ color: 0xd8cdb4 });
  const capMat = [new Mat({ color: 0x8a5a32 }), new Mat({ color: 0x8c4a2c })];
  for (let i = 0; i < 70; i++) {
    const p = spot(i < 4 ? 28 : far, (x, z) => dry(x, z) && density(x, z) > 0.4); if (!p) continue;
    const toxic = i >= 4 && rng() < 0.4 ? 1 : 0;
    const g = new THREE.Group();
    g.add(new THREE.Mesh(mushGeo[toxic].pale, paleMat), new THREE.Mesh(mushGeo[toxic].cap, capMat[toxic]));
    g.scale.setScalar(rand(1.3, 1.9)); g.rotation.y = rand(0, 6.28);
    addItem('mushroom', g, p.x, p.z, { toxic: !!toxic });
  }

  // Plantas útiles
  const plantMat = leafMaterial(tex, 0xa0a890);
  const plant = (type, geo, n, near, scale, extra) => {
    for (let i = 0; i < n; i++) {
      const p = spot(i < near ? 26 : far); if (!p) continue;
      const m = new THREE.Mesh(geo, plantMat);
      m.scale.setScalar(scale * rand(0.85, 1.2)); m.rotation.y = rand(0, 6.28);
      addItem(type, m, p.x, p.z, { ...extra });
    }
  };
  // Piedras sueltas: sirven para tallar un filo o apilar una marca. Hay más cerca del arroyo.
  for (let i = 0; i < 46; i++) {
    let p = null;
    if (i < 14) { const sp2 = STREAM.pts[(i * 3) % STREAM.pts.length], x = sp2.x + rand(-6, 6), z = sp2.z + rand(-6, 6); if (waterDepth(x, z) < -0.1) p = { x, z }; }
    else p = spot(i < 18 ? 26 : far);
    if (!p) continue;
    const m = new THREE.Mesh(stoneGeo(), stoneMat);
    m.scale.setScalar(rand(0.09, 0.13)); m.rotation.set(rand(0, 6), rand(0, 6), 0); m.castShadow = shadows;
    addItem('stone', m, p.x, p.z, { lift: 0.05 });
  }
  // Nueces al pie de algunos robles, raíces comestibles y nidos con huevos.
  const nutGeo = (() => { const nb = new Builder(); for (let i = 0; i < 6; i++) nb.add(new THREE.SphereGeometry(0.028, 6, 5), new THREE.Matrix4().makeTranslation(rand(-0.14, 0.14), 0.02, rand(-0.14, 0.14))); return nb.build(); })();
  const nutMat = new Mat({ color: 0x6a4a2c });
  let nuts = 0;
  for (const p of placements) {
    if (p.kind !== 'oak' || p.sapling || nuts >= 38 || rng() > 0.12) continue;
    const a = rand(0, 6.28), x = p.x + Math.cos(a) * 1.4, z = p.z + Math.sin(a) * 1.4;
    if (!dry(x, z)) continue;
    addItem('nut', new THREE.Mesh(nutGeo, nutMat), x, z, {}); nuts++;
  }
  const nestGeo = new Builder().add(new THREE.TorusGeometry(0.13, 0.045, 5, 10).rotateX(Math.PI / 2).translate(0, 0.04, 0)).build();
  const eggGeo = new Builder().add(new THREE.SphereGeometry(0.035, 7, 6).scale(1.25, 1, 1).translate(-0.04, 0.07, 0)).add(new THREE.SphereGeometry(0.035, 7, 6).scale(1, 1, 1.25).translate(0.045, 0.07, 0.02)).build();
  const eggMat = tune(new Mat({ color: 0xd8d2c0 }), 0.45);
  for (let i = 0; i < 18; i++) {
    const p = spot(far); if (!p) continue;
    const g = new THREE.Group();
    g.add(new THREE.Mesh(nestGeo, woodMat), new THREE.Mesh(eggGeo, eggMat));
    addItem('nest', g, p.x, p.z, {});
  }
  plant('tinder', grassGeometry(ATLAS.dry, 3), 90, 6, 1.5, {});
  plant('leaf', rosetteGeometry(ATLAS.bigleaf, 9, 0.7, 0.46, 0.25, 0.45), 80, 5, 1.0, { full: true, regrow: 0 });
  plant('herb', grassGeometry(ATLAS.herb, 3), 34, 1, 1.25, {});
  plant('root', rosetteGeometry(ATLAS.fern, 5, 0.5, 0.26, 0.05, 0.75), 36, 2, 1.0, {});

  // Campamentos abandonados: una mochila, restos de fogata, y a veces una lata
  const canGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.11, 10, 1).rotateZ(Math.PI / 2);
  const canMat = tune(new Mat({ color: 0x9aa0a3 }), 0.42, 0.85);
  const packGeo = new Builder().add(new THREE.BoxGeometry(0.34, 0.44, 0.2).translate(0, 0.22, 0))
    .add(new THREE.BoxGeometry(0.26, 0.16, 0.08).translate(0, 0.14, 0.14)).build();
  const packMat = new Mat({ color: 0x3d4a34 });
  const ashMat = new Mat({ color: 0x1a1512 });
  const logGeo = new THREE.CylinderGeometry(0.07, 0.085, 0.95, 6).rotateZ(Math.PI / 2);
  const camps = [];
  // Rastros: carpa, soga con ropa, y troncos con rayas talladas (una por día).
  const clothMat = [0x7a6a4a, 0x5a4038, 0x56604e].map((c) => new Mat({ color: c, side: THREE.DoubleSide }));
  const FULL = [0, 0, 1, 1];
  const still = (m) => { m.updateMatrix(); m.matrixAutoUpdate = false; m.traverse((o) => { if (o !== m) { o.updateMatrix(); o.matrixAutoUpdate = false; } if (o.isMesh) o.castShadow = shadows; }); scene.add(m); return m; };
  const tent = (x, z, rot, collapsed) => {
    const b = new Builder(), y0 = collapsed ? 0.3 : 1.15, y1 = collapsed ? 0.85 : 1.15;
    for (const sd of [-1, 1]) b.quad(new THREE.Vector3(0, (y0 + y1) / 4, sd * 0.45), new THREE.Vector3(1.1, (y1 - y0) / 4, 0), new THREE.Vector3(0, (y0 + y1) / 4, -sd * 0.45), FULL, new THREE.Vector3(0, 0.6, sd * 0.8));
    const m = new THREE.Mesh(b.build(), clothMat[0]);
    m.position.set(x, heightAt(x, z), z); m.rotation.y = rot;
    still(m);
  };
  const clothesline = (x, z, rot) => {
    const g = new THREE.Group(), b = new Builder();
    for (const sd of [-1, 1]) b.add(new THREE.CylinderGeometry(0.03, 0.035, 1.6, 5).translate(sd * 1.2, 0.8, 0));
    b.add(new THREE.CylinderGeometry(0.006, 0.006, 2.4, 4).rotateZ(Math.PI / 2).translate(0, 1.5, 0));
    g.add(new THREE.Mesh(b.build(), woodMat));
    [[-0.5, 1], [0.35, 2]].forEach(([px, mi]) => { const c = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.6), clothMat[mi]); c.position.set(px, 1.2, 0); c.rotation.y = 0.15 * mi; g.add(c); });
    g.position.set(x, heightAt(x, z), z); g.rotation.y = rot;
    still(g);
  };
  const tallyTex = (n) => {
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 64;
    const c = cv.getContext('2d'); c.strokeStyle = '#e6dcc0'; c.lineWidth = 3; c.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const gx = 10 + Math.floor(i / 5) * 38 + (i % 5) * 6, gy = 10 + (Math.floor(i / 15)) * 26;
      c.beginPath();
      if (i % 5 === 4) { c.moveTo(gx - 28, gy + 16); c.lineTo(gx - 2, gy + 2); } else { c.moveTo(gx + (i % 2), gy); c.lineTo(gx, gy + 18); }
      c.stroke();
    }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  };
  const tallyPost = (x, z, n) => {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 1.7, 8).translate(0, 0.85, 0), barkMat));
    const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.17), new Mat({ map: tallyTex(n), transparent: true, alphaTest: 0.3 }));
    mark.position.set(0, 1.25, 0.17); g.add(mark);
    g.position.set(x, heightAt(x, z) - 0.05, z); g.rotation.y = Math.atan2(-x, -z) + rand(-0.6, 0.6);
    still(g); addSolid(x, z, 0.22);
  };
  const campAt = (x, z) => {
    camps.push({ x, z });
    const pack = new THREE.Mesh(packGeo, packMat);
    pack.rotation.set(0.25, rand(0, 6), 0); pack.castShadow = shadows;
    addItem('pack', pack, x, z, {});
    const can = new THREE.Mesh(canGeo, canMat);
    can.rotation.y = rand(0, 6); can.castShadow = shadows;
    addItem('can', can, x + 0.9, z + 0.5, { lift: 0.04 });
    for (let i = 0; i < 4; i++) {
      const l = new THREE.Mesh(logGeo, ashMat);
      l.position.set(x - 1.4, heightAt(x - 1.4, z + 0.6) + 0.08, z + 0.6); l.rotation.y = i * 0.8;
      scene.add(l);
    }
  };
  // Cuatro campamentos, siempre en los mismos lugares, siguiendo los recorridos: así la historia se puede encontrar.
  for (const [line, i, ox, oz] of [[PATHS[0], 7, 3, -2.5], [STREAM, 1, 6, -4], [PATHS[2], 14, -3.5, 2], [PATHS[1], 15, 3, 3]]) {
    const p = line.pts[i]; campAt(p.x + ox, p.z + oz);
    const n = camps.length, cx = p.x + ox, cz = p.z + oz;
    if (n === 1) tent(cx - 2.2, cz - 1.6, 0.6, false);
    if (n === 2) { clothesline(cx + 2, cz + 2.2, 1.1); tallyPost(cx - 2.4, cz - 1, 5); }
    if (n === 3) { tent(cx + 2.4, cz - 1.8, 2.2, true); tallyPost(cx - 2, cz + 2, 9); }
    if (n === 4) { clothesline(cx - 2.4, cz + 1.5, 0.3); tallyPost(cx + 2.2, cz + 1.2, 14); }
  }

  // Sobre el sendero largo también dejó marcas: cada vez más rayas cuanto más cerca de la ruta.
  [[5, 2], [10, 4], [14, 7], [19, 11]].forEach(([i, n]) => { const p = PATHS[1].pts[i]; if (dry(p.x + 2.6, p.z + 1.5)) tallyPost(p.x + 2.6, p.z + 1.5, n); });

  // Lugares únicos: una cabaña derrumbada (techo y un cajón) y una torre de vigilancia (desde arriba se ve todo).
  const places = {};
  {
    const lone = (x, z) => dry(x, z) && Math.hypot(x, z) > 75 && pathDist(x, z, 9) >= 9 && density(x, z) < 0.75;
    // La cabaña busca primero un lugar plano; si no hay, se conforma con uno despejado.
    const flat = (x, z) => lone(x, z) && [[3, 0], [-3, 0], [0, 3], [0, -3]].every(([ax, az]) => Math.abs(heightAt(x + ax, z + az) - heightAt(x, z)) < 0.3);
    const c = spot(far, flat, 75) || spot(far, flat, 75) || spot(far, lone, 75), t = spot(far, (x, z) => lone(x, z) && (!c || Math.hypot(x - c.x, z - c.z) > 90), 75);
    if (c) {
      // Cabaña de troncos a medio caer: tres paredes en pie, una vencida, medio techo, chimenea de piedra.
      const logs = new Builder(), planks = new Builder(), stones = new Builder();
      const R = 0.115, STEP = 0.215, W = 2.0, D = 1.7, COURSES = 10;
      const logX = (z, y, x0, x1) => logs.add(new THREE.CylinderGeometry(R * rand(0.9, 1.08), R * rand(0.9, 1.08), x1 - x0, 7).rotateZ(Math.PI / 2).translate((x0 + x1) / 2, y, z));
      const logZ = (x, y, z0, z1) => logs.add(new THREE.CylinderGeometry(R * rand(0.9, 1.08), R * rand(0.9, 1.08), z1 - z0, 7).rotateX(Math.PI / 2).translate(x, y, (z0 + z1) / 2));
      for (let i = 0; i < COURSES; i++) {
        const y = R + i * STEP, o = 0.24;   // los troncos se cruzan y sobresalen en las esquinas
        logX(-D, y, -W - o, W + o);                                   // fondo, entero
        logZ(-W, y + STEP / 2, -D - o, D + o);                        // costado izquierdo, entero
        if (i < 9 - Math.floor(i * 0.9)) logZ(W, y + STEP / 2, -D - o, D + o - i * 0.42);   // costado derecho: se viene abajo hacia el frente
        if (i < 8) { logX(D, y, -W - o, -0.55); if (i < 6) logX(D, y, 0.55, W + o - i * 0.2); }   // frente, con el hueco de la puerta
        else logX(D, y, -W - o, 0.9);                                 // dintel
      }
      // cimiento de piedra que baja hasta el suelo aunque el terreno no sea parejo
      for (const [x0, z0, x1, z1] of [[-W, -D, W, -D], [-W, D, W, D], [-W, -D, -W, D], [W, -D, W, D]]) {
        for (let t = 0; t <= 1.001; t += 0.125) stones.add(new THREE.BoxGeometry(rand(0.5, 0.62), 1.1, rand(0.34, 0.42)), new THREE.Matrix4().makeRotationY((x0 === x1 ? Math.PI / 2 : 0) + rand(-0.08, 0.08)).setPosition(x0 + (x1 - x0) * t, -0.52, z0 + (z1 - z0) * t));
      }
      planks.add(new THREE.BoxGeometry(W * 2, 1, D * 2).translate(0, -0.5, 0));   // relleno bajo el piso
      // troncos caídos de la pared vencida
      for (const [x, z, ry, rz] of [[2.9, 1.2, 0.5, 0.05], [3.3, 0.2, 1.2, 0.1], [2.5, 2.4, -0.3, 0]]) {
        logs.add(new THREE.CylinderGeometry(R, R, 3.2, 7).rotateZ(Math.PI / 2), new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, ry, rz)).setPosition(x, R, z));
      }
      // techo a dos aguas: la falda del fondo sigue entera; de la del frente quedan los tirantes y algunas tablas
      const top = COURSES * STEP + 0.05, ridge = top + 1.15, slope = Math.atan2(ridge - top, D + 0.3), len = Math.hypot(ridge - top, D + 0.3);
      for (let i = 0; i <= 5; i++) {
        const x = -W + (i / 5) * W * 2;
        logs.add(new THREE.CylinderGeometry(0.05, 0.06, len + 0.3, 5).rotateX(Math.PI / 2 - slope).translate(x, (top + ridge) / 2, -(D + 0.3) / 2));
        if (i !== 3 && i !== 4) logs.add(new THREE.CylinderGeometry(0.05, 0.06, len + 0.3, 5).rotateX(Math.PI / 2 + slope).translate(x, (top + ridge) / 2, (D + 0.3) / 2));
      }
      logs.add(new THREE.CylinderGeometry(0.07, 0.07, W * 2 + 0.5, 6).rotateZ(Math.PI / 2).translate(0, ridge, 0));
      for (let i = 0; i < 9; i++) {
        const z = -(D + 0.3) + (i + 0.5) * ((D + 0.3) / 9), y = top + (ridge - top) * ((i + 0.5) / 9) + 0.07;
        planks.add(new THREE.BoxGeometry(W * 2 + 0.5, 0.035, (D + 0.3) / 9 + 0.03).rotateX(-slope).translate(rand(-0.04, 0.04), y, z));
      }
      for (const [i, x0, x1] of [[1, -2.2, -0.2], [2, -2.2, 0.4], [4, -2.2, -0.9], [6, -2.2, -1.3]]) {
        const z = (D + 0.3) - (i + 0.5) * ((D + 0.3) / 9), y = top + (ridge - top) * ((i + 0.5) / 9) + 0.07;
        planks.add(new THREE.BoxGeometry(x1 - x0, 0.035, (D + 0.3) / 9).rotateX(slope).translate((x0 + x1) / 2, y, z));
      }
      // piso de tablas, y el marco de la puerta
      for (let i = 0; i < 9; i++) planks.add(new THREE.BoxGeometry(W * 2 - 0.3, 0.04, 0.34).translate(0, 0.03 + (i % 2) * 0.008, -D + 0.25 + i * 0.37));
      for (const sx of [-0.55, 0.55]) planks.add(new THREE.BoxGeometry(0.1, 1.75, 0.16).translate(sx, 0.87, D));
      planks.add(new THREE.BoxGeometry(0.85, 1.6, 0.05), new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.12, 1.15, 0.2)).setPosition(-0.95, 0.75, D + 0.55));   // la puerta, descolgada
      // chimenea de piedra contra la pared izquierda
      for (let i = 0; i < 12; i++) {
        const w = 0.78 - i * 0.022;
        stones.add(new THREE.BoxGeometry(w * rand(0.92, 1.05), 0.3, w * rand(0.92, 1.05)), new THREE.Matrix4().makeRotationY(rand(-0.12, 0.12)).setPosition(-W - 0.42 + rand(-0.03, 0.03), 0.15 + i * 0.29, -0.3));
      }
      for (let i = 0; i < 5; i++) stones.add(new THREE.BoxGeometry(rand(0.2, 0.34), rand(0.14, 0.22), rand(0.2, 0.3)), new THREE.Matrix4().makeRotationY(rand(0, 3)).setPosition(-W - 0.9 + rand(-0.5, 0.3), 0.08, 0.5 + rand(-0.5, 0.9)));

      const g = new THREE.Group(), plankMat = new Mat({ map: tex.bark.map, color: 0xa89678 });
      const parts = [new THREE.Mesh(logs.build(), barkMat), new THREE.Mesh(planks.build(), plankMat), new THREE.Mesh(stones.build(), rockMat)];
      for (const m of parts) { m.receiveShadow = shadows; g.add(m); }
      const rot = rand(0, 6.28), cs = Math.cos(rot), sn = Math.sin(rot);
      g.position.set(c.x, heightAt(c.x, c.z) + 0.02, c.z); g.rotation.y = rot;
      still(g);
      // paredes sólidas, menos el hueco de la puerta y el tramo caído
      const solid = (lx, lz, r = 0.3) => addSolid(c.x + lx * cs + lz * sn, c.z - lx * sn + lz * cs, r);
      for (let t = -W; t <= W; t += 0.5) { solid(t, -D); if (Math.abs(t) > 0.6) solid(t, D); }
      for (let t = -D; t <= D; t += 0.5) { solid(-W, t); if (t < 0.3) solid(W, t); }
      solid(-W - 0.42, -0.3, 0.5);
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.4, 0.45).translate(0, 0.22, 0), plankMat); crate.castShadow = shadows;
      addItem('crate', crate, c.x + 0.9 * cs - 0.8 * sn, c.z - 0.9 * sn - 0.8 * cs, { y: 0 });
      crate.position.y = heightAt(c.x, c.z) + 0.05; crate.rotation.y = rot + 0.3; crate.updateMatrix();
      places.cabin = c;
    }
    if (t) {
      const b = new Builder(), H = 7.5;
      for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.add(new THREE.CylinderGeometry(0.09, 0.12, H, 6).translate(px, H / 2, pz));
      b.add(new THREE.BoxGeometry(2.6, 0.12, 2.6).translate(0, H, 0));
      for (const [px, pz, rw, rd] of [[0, -1.3, 2.6, 0.06], [0, 1.3, 2.6, 0.06], [-1.3, 0, 0.06, 2.6], [1.3, 0, 0.06, 2.6]]) b.add(new THREE.BoxGeometry(rw, 0.08, rd).translate(px, H + 0.9, pz));
      for (let y = 0.4; y < H; y += 0.45) b.add(new THREE.CylinderGeometry(0.025, 0.025, 0.5, 4).rotateZ(Math.PI / 2).translate(0, y, 1.08));
      for (const lx of [-0.25, 0.25]) b.add(new THREE.CylinderGeometry(0.03, 0.03, H, 4).translate(lx, H / 2, 1.08));
      const m = new THREE.Mesh(b.build(), woodMat);
      m.position.set(t.x, heightAt(t.x, t.z), t.z);
      still(m);
      for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) addSolid(t.x + px, t.z + pz, 0.2);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 0.01), woodMat);
      addItem('tower', foot, t.x, t.z + 1.4, {});
      places.tower = t;
    }

    // Más lugares para explorar. Cada uno guarda algo y un papel que cuenta un pedazo de la historia.
    const metal = tune(new Mat({ color: 0x5a3f30 }), 0.72, 0.45), dark = tune(new Mat({ color: 0x15171a }), 0.5), board = new Mat({ map: tex.bark.map, color: 0xa89678 });
    const taken = () => Object.values(places);
    const site = (min = 70) => spot(far, (x, z) => lone(x, z) && taken().every((q) => Math.hypot(x - q.x, z - q.z) > min), 60) || spot(far, (x, z) => dry(x, z) && Math.hypot(x, z) > 60 && taken().every((q) => Math.hypot(x - q.x, z - q.z) > 40), 60);
    const put = (key, parts, p, rot, solids) => {
      const g = new THREE.Group();
      for (const [b, mat] of parts) g.add(new THREE.Mesh(b.build(), mat));
      g.position.set(p.x, heightAt(p.x, p.z), p.z); g.rotation.y = rot;
      still(g);
      const cs = Math.cos(rot), sn = Math.sin(rot);
      for (const [lx, lz, r] of solids) addSolid(p.x + lx * cs + lz * sn, p.z - lx * sn + lz * cs, r);
      places[key] = p;
      return (lx, lz) => ({ x: p.x + lx * cs + lz * sn, z: p.z - lx * sn + lz * cs });
    };
    const marker = (type, pos) => addItem(type, new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 0.01), dark), pos.x, pos.z, {});
    const box = (b, w, h, d, x, y, z, ry = 0, rz = 0) => b.add(new THREE.BoxGeometry(w, h, d), new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, ry, rz)).setPosition(x, y, z));
    const post = (b, r, h, x, z, y0 = 0) => b.add(new THREE.CylinderGeometry(r, r * 1.15, h, 6).translate(x, y0 + h / 2, z));
    let p, lastTry = null;

    // Camioneta abandonada, hundida de una rueda
    if ((p = site())) {
      const body = new Builder(), trim = new Builder();
      box(body, 1.75, 0.55, 4.2, 0, 0.75, 0); box(body, 1.7, 0.75, 1.5, 0, 1.4, -0.55); box(body, 1.75, 0.35, 0.08, 0, 1.2, 2.06);
      for (const sx of [-0.85, 0.85]) box(body, 0.07, 0.4, 1.9, sx, 1.22, 1.1);
      box(trim, 1.5, 0.5, 0.05, 0, 1.45, -1.31); box(trim, 1.5, 0.5, 0.05, 0, 1.45, 0.21); for (const sx of [-0.86, 0.86]) box(trim, 0.04, 0.45, 1.1, sx, 1.45, -0.55);
      for (const [wx, wz] of [[-0.85, -1.35], [0.85, -1.35], [-0.85, 1.35], [0.85, 1.35]]) trim.add(new THREE.CylinderGeometry(0.38, 0.38, 0.26, 12).rotateZ(Math.PI / 2).translate(wx, 0.38, wz));
      const at = put('truck', [[body, metal], [trim, dark]], p, rand(0, 6.28), [[0, -1.4, 1], [0, 0, 1], [0, 1.4, 1]]);
      marker('truck', at(1.5, -0.5));
    }
    // Aljibe de piedra: el único agua que no enferma
    if ((p = site())) {
      const st = new Builder(), wd = new Builder();
      for (let i = 0; i < 12; i++) { const a2 = (i / 12) * 6.283; for (let k = 0; k < 3; k++) box(st, 0.42, 0.26, 0.3, Math.cos(a2 + k * 0.26) * 0.78, 0.13 + k * 0.25, Math.sin(a2 + k * 0.26) * 0.78, -a2 - k * 0.26 + Math.PI / 2); }
      for (const sx of [-0.85, 0.85]) post(wd, 0.05, 1.9, sx, 0);
      wd.add(new THREE.CylinderGeometry(0.06, 0.06, 1.9, 6).rotateZ(Math.PI / 2).translate(0, 1.85, 0));
      box(wd, 2.1, 0.05, 0.9, 0, 2.05, 0.3, 0, 0); wd.add(new THREE.CylinderGeometry(0.13, 0.1, 0.24, 8).translate(0.2, 0.92, 0.75)); wd.add(new THREE.CylinderGeometry(0.008, 0.008, 0.95, 4).translate(0.2, 1.4, 0.55));
      const at = put('well', [[st, rockMat], [wd, woodMat]], p, rand(0, 6.28), [[0, 0, 0.95]]);
      marker('well', at(0, 1.25));
    }
    // Puesto de caza sobre postes
    if ((p = site())) {
      const wd = new Builder(), H = 2.7;
      for (const [px, pz] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) post(wd, 0.07, H + 1.1, px, pz);
      box(wd, 1.9, 0.08, 1.9, 0, H, 0); box(wd, 1.9, 0.6, 0.05, 0, H + 0.35, -0.93); for (const sx of [-0.93, 0.93]) box(wd, 0.05, 0.6, 1.9, sx, H + 0.35, 0);
      box(wd, 2.2, 0.06, 2.2, 0, H + 1.15, 0, 0, 0.08);
      for (let y = 0.35; y < H; y += 0.42) wd.add(new THREE.CylinderGeometry(0.022, 0.022, 0.5, 4).rotateZ(Math.PI / 2).translate(0, y, 1.0));
      for (const lx of [-0.25, 0.25]) post(wd, 0.028, H, lx, 1.0);
      const at = put('blind', [[wd, woodMat]], p, rand(0, 6.28), [[-0.8, -0.8, 0.18], [0.8, -0.8, 0.18], [-0.8, 0.8, 0.18], [0.8, 0.8, 0.18]]);
      marker('blind', at(0, 1.5));
    }
    // Cuatro cruces: tres viejas y una con la tierra removida
    if ((p = site())) {
      const wd = new Builder(), earth = new Builder(), st = new Builder();
      for (let i = 0; i < 4; i++) {
        const x = -2.1 + i * 1.4, lean = rand(-0.12, 0.12);
        wd.add(new THREE.CylinderGeometry(0.035, 0.04, 1.15, 5), new THREE.Matrix4().makeRotationZ(lean).setPosition(x, 0.55, -0.7));
        wd.add(new THREE.CylinderGeometry(0.03, 0.03, 0.6, 5).rotateZ(Math.PI / 2), new THREE.Matrix4().makeRotationZ(lean).setPosition(x, 0.82, -0.7));
        earth.add(new THREE.SphereGeometry(1, 8, 6).scale(0.42, i === 3 ? 0.22 : 0.12, 0.95).translate(x, 0.02, 0.25));
        if (i < 3) for (let k = 0; k < 4; k++) box(st, 0.16, 0.1, 0.14, x + rand(-0.3, 0.3), 0.1, 0.25 + rand(-0.7, 0.7), rand(0, 3));
      }
      const at = put('graves', [[wd, woodMat], [earth, new Mat({ color: 0x3a2c20 })], [st, rockMat]], p, rand(0, 6.28), []);
      marker('graves', at(2.1, 1.0));
    }
    // Caseta de radio con antena
    if ((p = site())) {
      const wd = new Builder(), mt = new Builder(), dk = new Builder();
      box(wd, 2.2, 2.1, 0.1, 0, 1.05, -1.1); for (const sx of [-1.1, 1.1]) box(wd, 0.1, 2.1, 2.2, sx, 1.05, 0);
      box(wd, 0.7, 2.1, 0.1, -0.75, 1.05, 1.1); box(wd, 0.7, 2.1, 0.1, 0.75, 1.05, 1.1); box(wd, 0.8, 0.35, 0.1, 0, 1.93, 1.1);
      box(wd, 2.6, 0.07, 2.7, 0, 2.2, 0, 0, 0.1); box(wd, 1.9, 0.06, 0.6, 0, 0.9, -0.75);
      box(dk, 0.6, 0.32, 0.34, 0.2, 1.1, -0.78); box(dk, 0.75, 1.7, 0.03, 0, 0.9, 1.13);
      post(mt, 0.035, 9.5, 1.5, -1.5); for (let y = 6; y < 9.4; y += 0.8) mt.add(new THREE.CylinderGeometry(0.012, 0.012, 1.5 - (y - 6) * 0.3, 4).rotateZ(Math.PI / 2).translate(1.5, y, -1.5));
      const at = put('radio', [[wd, board], [mt, metal], [dk, dark]], p, rand(0, 6.28), [[-1.1, -0.8, 0.3], [-1.1, 0, 0.3], [-1.1, 0.8, 0.3], [1.1, -0.8, 0.3], [1.1, 0, 0.3], [1.1, 0.8, 0.3], [-0.6, -1.1, 0.3], [0.6, -1.1, 0.3], [-0.8, 1.1, 0.3], [0.8, 1.1, 0.3], [1.5, -1.5, 0.15]]);
      marker('radio', at(0.2, -0.3));
    }
    // Donde paró por última vez: a la vista de la ruta, fuera del sendero. Sin azar, para no mover lo demás.
    {
      const pts = PATHS[1].pts, n = pts.length;
      let best = null;
      for (const i of [n - 4, n - 5, n - 6, n - 3]) {
        const a0 = pts[i - 1], b0 = pts[i], dx = b0.x - a0.x, dz = b0.z - a0.z, l = Math.hypot(dx, dz) || 1;
        for (const off of [14, -14, 18, -18, 23, -23]) {
          const c = { x: b0.x + (-dz / l) * off, z: b0.z + (dx / l) * off, rot: Math.atan2(dx, dz) };
          const ok = dry(c.x, c.z) && !lineDist(ROAD, c.x, c.z, 10) && taken().every((q) => Math.hypot(c.x - q.x, c.z - q.z) > 18);
          if (ok && !best) best = c;
          if (!best && !ok && !lastTry) lastTry = c;
        }
      }
      p = best || lastTry;
      const wd = new Builder(), st = new Builder(), dk = new Builder(), cl = new Builder(), pg = new Builder();
      // reparo bajo: dos horquetas, un travesaño y ramas apoyadas
      post(wd, 0.045, 1.25, -1.1, -0.6); post(wd, 0.045, 1.25, 1.1, -0.6);
      wd.add(new THREE.CylinderGeometry(0.04, 0.04, 2.5, 6).rotateZ(Math.PI / 2).translate(0, 1.22, -0.6));
      for (let i = 0; i < 9; i++) wd.add(new THREE.CylinderGeometry(0.025, 0.03, 2.1, 5), new THREE.Matrix4().makeRotationX(-0.95).setPosition(-1 + i * 0.25, 0.62, -1.42));
      // fogón frío
      for (let i = 0; i < 8; i++) { const a2 = (i / 8) * 6.283; box(st, 0.24, 0.16, 0.2, Math.cos(a2) * 0.5, 0.07, 1.1 + Math.sin(a2) * 0.5, -a2); }
      dk.add(new THREE.CylinderGeometry(0.4, 0.42, 0.04, 10).translate(0, 0.02, 1.1));
      // las botas, una al lado de la otra, apuntando a la ruta
      for (const bx of [1.25, 1.5]) { box(dk, 0.13, 0.26, 0.15, bx, 0.13, 0.42); box(dk, 0.13, 0.11, 0.32, bx, 0.055, 0.55); }
      // la mochila vacía, caída, y la hoja bajo una piedra
      box(cl, 0.5, 0.2, 0.62, -0.45, 0.1, -0.55, 0.4); box(cl, 0.34, 0.06, 0.3, -0.2, 0.03, -0.05, 0.9);
      box(pg, 0.2, 0.012, 0.27, 0.35, 0.02, -0.5, 0.3); box(st, 0.14, 0.09, 0.12, 0.38, 0.06, -0.48, 0.7);
      const at = put('last', [[wd, woodMat], [st, rockMat], [dk, dark], [cl, clothMat[0]], [pg, new Mat({ color: 0xcfc6a8 })]], p, p.rot, [[-1.1, -0.6, 0.15], [1.1, -0.6, 0.15]]);
      marker('last', at(0.35, -0.3));
    }
  }

  // Cuántos objetos había al terminar cada tanda. Las tandas nuevas solo agregan al final y con azar propio,
  // así las listas de una partida guardada con menos tandas siguen valiendo (ver loadGame).
  const counts = [items.length];

  // ---------- Plantas que no conocés: seis especies, cada una en su rincón ----------
  {
    const rng2 = mulberry32(7777 + WORLD.seed + 1), rand2 = (a, b) => a + rng2() * (b - a);
    const spot2 = (range, ok) => {
      for (let n = 0; n < 60; n++) {
        const x = rand2(-range, range), z = rand2(-range, range);
        if (ok(x, z) && Math.hypot(x, z) > 3 && Math.hypot(x, z) < WORLD.radius - 6) return { x, z };
      }
      return null;
    };
    const lam = (color) => new Mat({ color });
    const ball = (b, r, x, y, z, flat = 1) => b.add(new THREE.SphereGeometry(r, 6, 5), new THREE.Matrix4().makeScale(1, flat, 1).setPosition(x, y, z));
    // Por especie: [hoja (o null), material de la hoja, lo que se junta, su color]. Una sola geometría de cada cosa.
    const parts = SPECIES.map(() => new Builder());
    for (let j = 0; j < 5; j++) {   // cada flor con su tallito, para que no quede flotando sobre la roseta
      const a = rand2(0, 6.28), d = rand2(0, 0.12), y = rand2(0.28, 0.4);
      ball(parts[0], 0.035, Math.cos(a) * d, y, Math.sin(a) * d, 0.5);
      parts[0].add(new THREE.CylinderGeometry(0.004, 0.004, y, 4).translate(Math.cos(a) * d, y / 2, Math.sin(a) * d));
    }
    for (let j = 0; j < 9; j++) { const a = rand2(0, 6.28), e = rand2(0.1, 1.2); ball(parts[1], 0.03, Math.cos(a) * Math.cos(e) * 0.38, 0.16 + Math.sin(e) * 0.36, Math.sin(a) * Math.cos(e) * 0.38); }   // por fuera de las hojas, que se vean
    for (let j = 0; j < 3; j++) ball(parts[2], 0.03, Math.cos(j * 2.1) * 0.03, 0.12 + j * 0.09, Math.sin(j * 2.1) * 0.03);
    // repisas: medios discos apilados, con el lado plano contra el tronco (hacia -x). Van por encima del pasto: más abajo no se veían.
    for (let j = 0; j < 3; j++) parts[3].add(new THREE.CylinderGeometry(0.13, 0.15, 0.035, 8, 1, false, 0, Math.PI), new THREE.Matrix4().makeTranslation(-0.28, 0.75 + j * 0.125, (j - 1) * 0.06));
    parts[4].add(new THREE.CylinderGeometry(0.008, 0.008, 0.6, 5).translate(0, 0.3, 0));
    for (let j = 0; j < 7; j++) parts[4].add(new THREE.ConeGeometry(0.02, 0.05, 5), new THREE.Matrix4().makeTranslation(Math.cos(j * 2.4) * 0.016, 0.36 + j * 0.04, Math.sin(j * 2.4) * 0.016));
    for (let j = 0; j < 4; j++) ball(parts[5], 0.018, Math.cos(j * 1.7) * 0.07, 0.06, Math.sin(j * 1.7) * 0.07);
    const kit = [
      [rosetteGeometry(ATLAS.grass, 6, 0.3, 0.14, 0.3, 0.2), plantMat, 0xd8b21c],
      [bushGeometry(rng2).scale(0.55, 0.55, 0.55), bushMat, 0xe6e2d2],
      [rosetteGeometry(ATLAS.fern, 6, 0.62, 0.3, 0.22, 0.5), leafMaterial(tex, 0xc0704a), 0x8a3a22],
      [null, null, 0xc8802e],
      [rosetteGeometry(ATLAS.grass, 5, 0.22, 0.1, 0.3, 0.2), plantMat, 0x7b4bb0],
      [rosetteGeometry(ATLAS.leaves, 8, 0.24, 0.2, 0.05, 0.08), leafMaterial(tex, 0xa8d070), 0xf0f0e0],
    ].map(([geo, mat, color], sp) => ({ geo, mat, part: parts[sp].build(), pmat: lam(color) }));
    const grow = (sp, p, yaw = rand2(0, 6.28)) => {
      const k = kit[sp], g = new THREE.Group(), part = new THREE.Mesh(k.part, k.pmat);
      if (k.geo) g.add(new THREE.Mesh(k.geo, k.mat));
      g.add(part); g.rotation.y = yaw;
      addItem('flora', g, p.x, p.z, { sp, part, full: true, regrow: 0, lift: 0 });
    };
    // Al costado de una línea (barranco o arroyo): un punto de la línea y un paso hacia un lado.
    const beside = (line, k, d) => {
      const P = line.pts, a = P[Math.max(0, k - 1)], b = P[Math.min(P.length - 1, k + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      return { x: P[k].x - ((b.z - a.z) / l) * d, z: P[k].z + ((b.x - a.x) / l) * d };
    };
    const WHERE = [
      (x, z) => dry(x, z) && density(x, z) < 0.3,
      (x, z) => dry(x, z) && forestZone(x, z) < 0.42 && density(x, z) > 0.45,
      (x, z) => dry(x, z) && forestZone(x, z) > 0.6 && density(x, z) > 0.5,
    ];
    // Las tres primeras tienen una planta cerca del punto de inicio, si el lugar se presta.
    for (let sp = 0; sp < 3; sp++) for (let i = 0, n = [16, 14, 14][sp]; i < n; i++) {
      const p = (i === 0 && spot2(45, WHERE[sp])) || spot2(far, WHERE[sp]);
      if (p) grow(sp, p);
    }
    let shelf = 0;
    for (const t of placements) {
      // Solo troncos dentro del mapa: hay árboles más allá de donde se puede caminar y esos hongos quedaban fuera de alcance.
      if (t.kind !== 'dead' || shelf >= 12 || Math.hypot(t.x, t.z) > WORLD.radius - 7 || rng2() >= 0.5) continue;
      const a = rand2(0, 6.28), r = forest.variants[t.v].radius * t.sx + 0.25, p = { x: t.x + Math.cos(a) * r, z: t.z + Math.sin(a) * r };
      if (!dry(t.x, t.z)) continue;   // por el tronco y no por p: el radio cambia unos centímetros con la calidad, y la cuenta tiene que dar igual en todas
      grow(3, p, -a); shelf++;
    }
    for (let i = 0; i < 10; i++) {
      let p = null;
      for (let n = 0; n < 60 && !p && GULLIES.length; n++) {
        const gl = GULLIES[Math.floor(rng2() * GULLIES.length)], q = beside(gl, Math.floor(rng2() * gl.pts.length), rand2(6, 10) * (rng2() < 0.5 ? -1 : 1));
        if (dry(q.x, q.z) && Math.hypot(q.x, q.z) < WORLD.radius - 6) p = q;
      }
      if (!p) p = spot2(far, (x, z) => dry(x, z) && pathDist(x, z, 12) >= 12);
      if (p) grow(4, p);
    }
    for (let i = 0; i < 12; i++) {
      let p = null;
      for (let n = 0; n < 60 && !p; n++) {
        const q = beside(STREAM, Math.floor(rng2() * STREAM.pts.length), rand2(3, 4.6) * (rng2() < 0.5 ? -1 : 1));
        if (waterDepth(q.x, q.z) < -0.1 && pondDist(q.x, q.z) > WORLD.pond.r + 2) p = q;
      }
      if (p) grow(5, p);
    }
    counts.push(items.length);
  }

  // ---------- Juncos: en la orilla de la laguna y a lo largo del arroyo. Se cortan para sacar fibra. ----------
  {
    const rr3 = mulberry32(7331 + WORLD.seed), reedGeo = grassGeometry(ATLAS.dry, 4);
    const reed = (x, z) => {
      const m = new THREE.Mesh(reedGeo, plantMat);
      m.scale.set(1.1, 2.6, 1.1); m.rotation.y = rr3() * 6.283; m.castShadow = false;
      addItem('reed', m, x, z, { full: true, regrow: 0 });
    };
    // Se cortan parado en tierra firme (desde el agua mandan beber y pescar): tiene que haberla a menos de 2 m, bien dentro del alcance.
    const bank = (x, z) => { for (let a = 0; a < 6.2; a += 0.785) for (const d of [1, 2]) if (waterDepth(x + Math.cos(a) * d, z + Math.sin(a) * d) < -0.32) return true; return false; };
    // Laguna: sobre la línea del agua (para eso waterDepth no sirve: fuera del radio devuelve -99).
    for (let n = 0, made = 0; n < 60 && made < 16; n++) {
      const a = rr3() * 6.283, r = WORLD.pond.r - 7 + rr3() * 4.5, x = WORLD.pond.x + Math.cos(a) * r, z = WORLD.pond.z + Math.sin(a) * r, h = heightAt(x, z) - WORLD.waterY;
      if (h > -0.15 && h < 0.5 && bank(x, z)) { reed(x, z); made++; }
    }
    // Arroyo: a un par de metros de la corriente, fuera del agua. Solo dentro de lo que se puede caminar.
    for (let n = 0, made = 0; n < 120 && made < 20; n++) {
      const q = STREAM.pts[Math.floor(rr3() * STREAM.pts.length)], a = rr3() * 6.283, d = 2.2 + rr3() * 2.3, x = q.x + Math.cos(a) * d, z = q.z + Math.sin(a) * d, h = lineDist(STREAM, x, z, 6);
      if (h && h.d >= 2 && h.d <= 4.6 && waterDepth(x, z) < 0.05 && pondDist(x, z) > WORLD.pond.r + 2 && Math.hypot(x, z) < WORLD.radius - 6 && bank(x, z)) { reed(x, z); made++; }
    }
    counts.push(items.length);
  }

  // La ruta: una cinta de asfalto gastado con postes al costado.
  {
    // Se arma con muchos tramos cortos y varias franjas a lo ancho para que copie el relieve
    // (con tramos largos quedaba enterrada bajo el terreno).
    const pos = [], idx = [], uv = [], P = ROAD.pts, W = 5;
    let row = 0, dist = 0;
    for (let i = 0; i < P.length - 1; i++) {
      const a = P[i], b = P[i + 1], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz), n = Math.ceil(l);
      for (let k = i ? 1 : 0; k <= n; k++) {
        const cx = a.x + (dx * k) / n, cz = a.z + (dz * k) / n;
        if (k) dist += l / n;
        for (let j = 0; j < W; j++) {
          const o = (j / (W - 1) - 0.5) * 5.2, x = cx - (dz / l) * o, z = cz + (dx / l) * o;
          pos.push(x, heightAt(x, z) + 0.17, z); uv.push(j / (W - 1), dist / 8);
        }
        if (row) for (let j = 0; j < W - 1; j++) { const q = (row - 1) * W + j; idx.push(q, q + 1, q + W, q + 1, q + W + 1, q + W); }
        row++;
      }
      if (i % 3 === 0) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1, 0.12).translate(0, 0.5, 0), new Mat({ color: 0xb8b6ae }));
        const x = a.x + (dz / l) * 3.3, z = a.z - (dx / l) * 3.3;
        post.position.set(x, heightAt(x, z), z); post.updateMatrix(); post.matrixAutoUpdate = false;
        scene.add(post);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    const road = new THREE.Mesh(g, new Mat({ map: tex.asphalt }));
    road.receiveShadow = shadows; road.matrixAutoUpdate = false;
    scene.add(road);
  }

  // ---------- Luces ----------
  const hemi = new THREE.HemisphereLight(0xbfd3e6, 0x3a3426, 1);
  const sun = new THREE.DirectionalLight(0xfff0dd, 2);
  if (shadows) {
    sun.castShadow = true;
    sun.shadow.autoUpdate = false;
    sun.shadow.mapSize.set(Q.shadow, Q.shadow);
    const c = sun.shadow.camera;
    c.left = c.bottom = -Q.shadowR; c.right = c.top = Q.shadowR; c.near = 1; c.far = 220;
    sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.06;
  }
  scene.add(hemi, sun, sun.target);
  scene.fog = new THREE.FogExp2(0x7f8f8a, 0.02);
  const fireLight = new THREE.PointLight(0xff8a3c, 0, 24, 1.5);
  if (Q.fireShadow) {
    fireLight.castShadow = true;
    fireLight.shadow.autoUpdate = false;
    fireLight.shadow.mapSize.set(512, 512);
    fireLight.shadow.camera.near = 0.3; fireLight.shadow.camera.far = 24;
    fireLight.shadow.bias = -0.004;
  }
  scene.add(fireLight);

  const col = (h) => new THREE.Color(h);
  const C = {
    horD: col(0xb3bcbd), horN: col(0x04070c), horDusk: col(0xc08a66),
    zenD: col(0x6f8aa6), zenN: col(0x010308), zenDusk: col(0x3a4258),
    hemiD: col(0xc9d0cf), hemiN: col(0x22335e), gndD: col(0x3a3a2e), gndN: col(0x07090a),
    sunHi: col(0xfff3e2), sunLo: col(0xf2a570), moon: col(0x9db4ff), grey: col(0x7b858b), flash: col(0xdfe8ff),
  };
  const env = { horizon: new THREE.Color(), zenith: new THREE.Color(), lightDir: new THREE.Vector3(), lightCol: new THREE.Color(), lightPow: 0, fogRange: 100, fire: null, ground: new THREE.Color(), waterNear: false };
  const sunDir = new THREE.Vector3(), snap = new THREE.Vector3(), tmpC = new THREE.Color();

  // ---------- Fogatas y refugios ----------
  const fires = [];
  const emberGeo = new THREE.CircleGeometry(0.3, 10).rotateX(-Math.PI / 2);
  function buildFire(x, z) {
    const g = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const l = new THREE.Mesh(logGeo, woodMat);
      l.rotation.set(0, (i / 5) * Math.PI, 0.12); l.position.y = 0.14 + i * 0.025;
      l.castShadow = shadows;
      g.add(l);
    }
    for (let i = 0; i < 8; i++) {   // anillo de piedras
      const r = new THREE.Mesh(stoneGeo(), stoneMat);
      r.scale.setScalar(0.11); r.position.set(Math.cos(i * 0.785) * 0.62, 0.05, Math.sin(i * 0.785) * 0.62);
      g.add(r);
    }
    const ember = new THREE.Mesh(emberGeo, new THREE.MeshBasicMaterial({ color: 0xff5a14, fog: false }));
    ember.position.y = 0.09; ember.visible = false;
    g.add(ember);
    g.position.set(x, heightAt(x, z), z);
    scene.add(g);
    // coal: carbón listo para sacar; burnt: lo quemado desde el último pedazo; stone/cover: fogón y reparo; embers: segundos de brasas vivas
    const fire = { x, z, y: g.position.y, group: g, ember, fuel: 0, fake: false, roofed: false, coal: 0, burnt: 0, stone: false, cover: false, embers: 0 };
    fires.push(fire);
    return fire;
  }

  const shelters = [];
  const leafRoofMat = leafMaterial(tex, 0x7c8a6c);
  // Mejoras del fuego: fogón de piedras (la leña rinde más y quedan brasas) y reparo de hojas (la lluvia no le llega).
  function upgradeFire(f, kind) {
    if (f[kind]) return;
    f[kind] = true;
    const b = new Builder(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    if (kind === 'stone') {
      for (let i = 0; i < 10; i++) {
        const a = i * 0.6283;
        b.add(stoneGeos[i % NV], m.compose(v.set(Math.cos(a) * 0.72, i % 2 ? 0.2 : 0.08, Math.sin(a) * 0.72), q.setFromEuler(e.set(i * 1.7, i * 2.3, i * 0.9)), one.setScalar(0.2)));
      }
      f.group.add(new THREE.Mesh(b.build(), stoneMat));
    } else {
      // Tres varas que se juntan arriba del fuego y seis hojas grandes que caen desde la punta.
      const top = new THREE.Vector3(0, 1.9, 0), up = new THREE.Vector3(0, 1, 0), leaves = new Builder();
      for (let i = 0; i < 3; i++) {
        const a = 0.5 + i * 2.094, foot = new THREE.Vector3(Math.cos(a) * 0.62, 0, Math.sin(a) * 0.62);
        b.add(new THREE.CylinderGeometry(0.03, 0.03, 2.0, 5), m.compose(v.copy(foot).lerp(top, 0.5), q.setFromUnitVectors(up, top.clone().sub(foot).normalize()), one));
      }
      for (let i = 0; i < 6; i++) leaves.strip(v.set(0, 1.75, 0), i * 1.0472, 1.0, 0.62, 0.35, 0.1, ATLAS.bigleaf, 0, 3);
      f.group.add(new THREE.Mesh(b.build(), woodMat), new THREE.Mesh(leaves.build(), leafRoofMat));
    }
  }

  function buildShelter(x, z, yaw) {
    // Media agua: dos horcones, un travesaño y varas apoyadas, tapadas con hojas grandes.
    const wood = new Builder(), roof = new Builder();
    const pole = (ax, ay, az, bx, by, bz, r) => {
      const a = new THREE.Vector3(ax, ay, az), b = new THREE.Vector3(bx, by, bz), L = a.distanceTo(b);
      const m = new THREE.Matrix4().compose(a.clone().lerp(b, 0.5),
        new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()), new THREE.Vector3(1, 1, 1));
      wood.add(new THREE.CylinderGeometry(r, r, L, 5, 1), m);
    };
    pole(-1.2, 0, 0.9, -1.2, 1.5, 0.9, 0.04); pole(1.2, 0, 0.9, 1.2, 1.5, 0.9, 0.04); pole(-1.35, 1.48, 0.9, 1.35, 1.48, 0.9, 0.035);
    for (let i = 0; i < 7; i++) {
      const px = -1.15 + i * 0.383;
      pole(px, 1.5, 0.9, px, 0.02, -1.1, 0.025);
      for (let k = 0; k < 3; k++) roof.strip(new THREE.Vector3(px + (k - 1) * 0.1, 1.5 - k * 0.42, 0.95 - k * 0.56), -Math.PI / 2 + (i % 2 ? 0.2 : -0.2), 1.0, 0.6, 0.55, 0.12, ATLAS.bigleaf, 0, 3);
    }
    const g = new THREE.Group();
    const w = new THREE.Mesh(wood.build(), woodMat), r = new THREE.Mesh(roof.build(), leafRoofMat);
    w.castShadow = r.castShadow = shadows;
    g.add(w, r);
    g.position.set(x, heightAt(x, z), z); g.rotation.y = yaw;
    scene.add(g);
    const s = { x, z, yaw };
    s.group = g; s.bed = false; s.wall = false; s.cot = false;
    shelters.push(s);
    return s;
  }
  const COT_Z = 0.25;   // el catre va corrido hacia la parte alta del techo
  // Mejoras del refugio: cama de hojas (se descansa mejor), pared de ramas (corta el viento) y catre (la cama, separada del suelo).
  function upgradeShelter(s, kind) {
    if (s[kind]) return;
    s[kind] = true;
    const b = new Builder();
    if (kind === 'bed') {
      for (let i = 0; i < 9; i++) b.strip(new THREE.Vector3(-0.8 + (i % 3) * 0.75, 0.06 + (i % 2) * 0.02, -0.5 + Math.floor(i / 3) * 0.45), i * 2.1, 0.9, 0.5, 0.02, 0.03, ATLAS.bigleaf, 0, 3);
      const m = new THREE.Mesh(b.build(), leafRoofMat); m.receiveShadow = shadows; s.group.add(m); s.bedMesh = m;
    } else if (kind === 'cot') {
      // Cuatro patas, dos largueros y seis travesaños; la cama de hojas sube y queda encima.
      for (const sx of [-0.9, 0.9]) for (const sz of [-0.35, 0.35]) b.add(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 5).translate(sx, 0.15, COT_Z + sz));
      for (const sz of [-0.35, 0.35]) b.add(new THREE.CylinderGeometry(0.025, 0.025, 1.9, 5).rotateZ(Math.PI / 2).translate(0, 0.28, COT_Z + sz));
      for (let i = 0; i < 6; i++) b.add(new THREE.CylinderGeometry(0.02, 0.02, 0.8, 5).rotateX(Math.PI / 2).translate(-0.8 + i * 0.32, 0.31, COT_Z));
      const m = new THREE.Mesh(b.build(), woodMat); m.castShadow = shadows; s.group.add(m);
      if (s.bedMesh) { s.bedMesh.position.set(0, 0.3, COT_Z); s.bedMesh.scale.set(0.62, 1, 0.45); s.bedMesh.updateMatrix(); }   // las hojas, juntas sobre el catre
    } else {
      for (const side of [-1, 1]) for (let i = 0; i < 6; i++) {
        const z = 0.85 - i * 0.36, top = 1.5 - i * 0.27;
        b.add(new THREE.CylinderGeometry(0.022, 0.026, top, 5).translate(side * (1.28 + (i % 2) * 0.04), top / 2, z));
      }
      const m = new THREE.Mesh(b.build(), woodMat); m.castShadow = shadows; s.group.add(m);
    }
  }

  // Cosas que dejás armadas y trabajan solas: trampa de peces (en el arroyo) y colector de lluvia.
  const rigs = [];
  // Secadero y canasto: la forma es siempre la misma, así que se arma una vez y la comparten todos.
  // Lo colgado tiene una geometría por cantidad de piezas (1 a 4) y dos materiales: fresco y seco. Se lee de lejos.
  const DRY = { carne: 600, pescado: 450 };   // segundos al sol para que una pieza quede seca
  const rackFrame = new Builder();
  for (const sx of [-0.7, 0.7]) for (const sd of [-1, 1]) rackFrame.add(new THREE.CylinderGeometry(0.025, 0.03, 1.35, 5).rotateX(sd * 0.35).translate(sx, 0.634, -sd * 0.188));   // dos pares en X que se cruzan a la altura de la vara
  const rackFrameGeo = rackFrame.add(new THREE.CylinderGeometry(0.02, 0.02, 1.6, 5).rotateZ(Math.PI / 2).translate(0, 1.15, 0)).build();
  const rackGeo = [null];
  for (let k = 1; k <= 4; k++) { const hb = new Builder(); for (let i = 0; i < k; i++) hb.add(new THREE.BoxGeometry(0.05, 0.24, 0.13).translate(-0.5 + i * 0.33, 1.0, 0)); rackGeo.push(hb.build()); }
  const freshMat = new Mat({ color: 0x8a4a40 }), dryMat = new Mat({ color: 0x4e3226 });
  const cacheMat = new Mat({ map: tex.bark.map, color: 0xd8c0a0, side: THREE.DoubleSide });
  const cacheB = new Builder().add(new THREE.CylinderGeometry(0.34, 0.27, 0.45, 10, 1, true).translate(0, 0.25, 0)).add(new THREE.CircleGeometry(0.27, 10).rotateX(-Math.PI / 2).translate(0, 0.03, 0));
  for (const y of [0.08, 0.25, 0.45]) cacheB.add(new THREE.TorusGeometry(0.31, 0.015, 4, 12).rotateX(Math.PI / 2).translate(0, y, 0));
  const cacheGeo = cacheB.build();
  function buildRig(type, x, z, n = 0, t = 0, data = null) {
    const g = new THREE.Group(), b = new Builder();
    let hang = null;
    if (type === 'snare') {
      // Lazo: una vara doblada con un nudo corredizo a ras del suelo.
      b.add(new THREE.CylinderGeometry(0.014, 0.02, 0.9, 5).rotateZ(0.5).translate(-0.2, 0.4, 0));
      b.add(new THREE.TorusGeometry(0.11, 0.008, 4, 12).translate(0.02, 0.13, 0));
      b.add(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 4).translate(0.16, 0.12, 0));
      g.add(new THREE.Mesh(b.build(), woodMat));
      g.position.set(x, heightAt(x, z), z);
    } else if (type === 'trap') {
      for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.283; b.add(new THREE.CylinderGeometry(0.012, 0.012, 0.75, 4).rotateZ(Math.PI / 2 + 0.35 * Math.cos(a)).rotateY(0.35 * Math.sin(a)).translate(0, 0.2 + Math.sin(a) * 0.17, Math.cos(a) * 0.17)); }
      for (const x0 of [-0.3, 0, 0.3]) b.add(new THREE.TorusGeometry(0.2 - Math.abs(x0) * 0.15, 0.012, 4, 10).rotateY(Math.PI / 2).translate(x0, 0.2, 0));
      g.add(new THREE.Mesh(b.build(), woodMat));
      g.position.set(x, heightAt(x, z) + Math.max(0.1, waterDepth(x, z) - 0.14), z);   // asoma apenas del agua
    } else if (type === 'rack') {
      hang = new THREE.Mesh(rackGeo[1], freshMat);
      g.add(new THREE.Mesh(rackFrameGeo, woodMat), hang);
      g.position.set(x, heightAt(x, z), z);
    } else if (type === 'cache') {
      g.add(new THREE.Mesh(cacheGeo, cacheMat));
      g.position.set(x, heightAt(x, z), z);
    } else {
      for (let i = 0; i < 3; i++) { const a = i * 2.094; b.add(new THREE.CylinderGeometry(0.02, 0.024, 0.8, 5).translate(Math.cos(a) * 0.3, 0.4, Math.sin(a) * 0.3)); }
      g.add(new THREE.Mesh(b.build(), woodMat));
      const bowl = new THREE.Mesh(rosetteGeometry(ATLAS.bigleaf, 8, 0.5, 0.36, -0.25, 0.05), leafRoofMat);
      bowl.position.y = 0.62; g.add(bowl);
      g.position.set(x, heightAt(x, z), z);
    }
    if (!hang && type !== 'cache') g.traverse((o) => { if (o.isMesh) o.castShadow = shadows; });   // secadero y canasto: cosas chicas, sin sombra
    scene.add(g);
    const r = { type, x, z, n, t, group: g };
    if (type === 'rack') { r.slots = data || []; r.hang = hang; r.rotted = n > 0; r.wet = false; syncRack(r); }   // slots: { k: 'carne' | 'pescado', p: 0..1 de seco, a: segundos colgado }; rotted se guarda en n, que el secadero no usa
    else if (type === 'cache') r.store = data || {};   // { clave: cantidad }
    rigs.push(r);
    return r;
  }
  // Lo que cuelga del secadero: tantas piezas como haya, oscuras cuando están todas secas.
  function syncRack(r) {
    const n = r.slots.length;
    r.hang.visible = n > 0;
    if (!n) return;
    let dry = true;
    for (let i = 0; i < n; i++) if (r.slots[i].p < 1) dry = false;
    r.hang.geometry = rackGeo[n]; r.hang.material = dry ? dryMat : freshMat;
  }

  // La cabaña también da techo, pero no es un refugio tuyo: va aparte.
  const roofs = places.cabin ? [{ x: places.cabin.x, z: places.cabin.z, fixed: true, bed: true, wall: true, group: new THREE.Group() }] : [];
  const nearShelter = (x, z, r) => shelters.some((s) => Math.hypot(s.x - x, s.z - z) < r) || roofs.some((s) => Math.hypot(s.x - x, s.z - z) < r + 0.6);

  const cairns = [];
  function addCairn(x, z, mine = false) {
    const g = new THREE.Group();
    let y = 0;
    [0.34, 0.26, 0.19, 0.12].forEach((s, i) => {
      const r = new THREE.Mesh(stoneGeos[i % NV], stoneMat);
      r.scale.set(s, s * 0.75, s); r.position.y = y + s * 0.4; r.rotation.y = i * 1.3;
      r.castShadow = shadows;
      y += s * 0.85; g.add(r);
    });
    g.position.set(x, heightAt(x, z), z);
    scene.add(g);
    g.userData.mine = mine;
    cairns.push(g);
  }

  // Peces de la laguna y del arroyo, y caza menor: se gastan y vuelven de a uno (kT: segundos juntados para el próximo).
  const stock = { pond: 6, pondT: 0, stream: 4, streamT: 0, game: 4, gameT: 0 };
  // Lo que pasa solo con el tiempo: rebrote, trampas, secadero y lo que se repone. sec: segundos que pasaron.
  // Despierto se llama unas veces por segundo; dormido (asleep), una vez con toda la noche, sin tocar lo que se ve.
  const SMALL = new Set(['stone', 'stick', 'mushroom', 'nut', 'can', 'tinder', 'herb', 'root', 'flora', 'nest']);
  function tick(sec, p, wx, asleep) {
    for (const it of items) {
      // Cerca de donde andás todo tarda el doble: hay que salir a buscar más lejos.
      const d = Math.abs(it.x - p.x) + Math.abs(it.z - p.z), k = (d < 40 ? 0.5 : 1) * (wx.grow || 1);
      // Lo chico (palos, piedras, hongos) de lejos ocupa un par de píxeles: no se dibuja, y son muchas llamadas menos.
      if (!asleep && it.alive) it.mesh.visible = d < (SMALL.has(it.type) ? Math.min(env.fogRange, Q.view * 0.6) : env.fogRange);
      if (it.full === false) {
        if ((it.regrow -= sec * k) <= 0) {
          it.full = true; (it.part || it.mesh).visible = true;
          if (!it.part) { it.mesh.scale.multiplyScalar(2); it.mesh.updateMatrix(); }
        }
      } else if (!it.alive && it.back > 0) {
        // El viento tira ramas, la yesca no se seca con el suelo mojado y los hongos salen con la lluvia.
        const f = it.type === 'stick' ? (wx.wind > 0.6 ? 3 : 1) : it.type === 'tinder' ? (wet.value > 0.5 ? 0 : 1) : it.type === 'mushroom' ? (wet.value > 0.5 ? 10 : 1) : 1;
        it.back -= sec * k * f;
        if (it.back <= 0) { if (d > 25) { it.alive = true; it.back = 0; } else it.back = 1; }   // no aparece delante tuyo: espera a que te alejes
      }
      if (it.left !== undefined && it.left < 3) { it.back = (it.back || 4500) - sec * k; if (it.back <= 0) { it.left++; it.back = 0; } }   // al tronco se le va soltando leña
    }
    for (const r of rigs) {
      // El lazo: cae algo solo si no estás cerca y si queda qué cazar. La trampa: un pez cada unas 4 horas de juego, mientras haya en el arroyo.
      if (r.type === 'snare') { if (r.n < 1 && stock.game > 0 && Math.hypot(r.x - p.x, r.z - p.z) > 18 && (r.t += sec) > 150) { r.t = 0; r.n = 1; stock.game--; } }
      else if (r.type === 'trap') {
        if (r.n < 2 && stock.stream > 0) {
          r.t += sec;
          while (r.n < 2 && r.t > 110 && stock.stream > 0) { r.t -= 110; r.n++; stock.stream--; }
          if (r.n >= 2) r.t = 0;
        }
      } else if (r.type === 'collector') { if (wx.rain > 0.15 && r.n < 3 && (r.t += sec * wx.rain) > 22) { r.t = 0; r.n++; } }
      else if (r.type === 'rack') {
        // Seca rápido con un fuego al lado, a su ritmo con sol, casi nada de noche; la lluvia sin techo lo deshace.
        // wet queda a la vista (el botón y el mensaje del secadero lo dicen): si no, lo secado se pierde sin que se sepa por qué.
        const wetting = r.wet = wx.rain > 0.15 && !nearShelter(r.x, r.z, 3.6);
        if (!r.slots.length) continue;
        let lit = false;
        for (const f of fires) if (f.fuel > 0 && Math.hypot(f.x - r.x, f.z - r.z) < 3.5) lit = true;
        const rate = wetting ? -0.5 : lit ? 2.5 : world.day > 0.5 ? 1 : 0.15;
        for (let i = r.slots.length - 1; i >= 0; i--) {
          const s = r.slots[i];
          if (s.p < 1) s.p = Math.min(1, Math.max(0, s.p + rate * sec / DRY[s.k]));   // lo que ya secó no se vuelve a mojar
          if (s.p < 1 && (s.a += sec) > 2400) { r.slots.splice(i, 1); r.rotted = true; }   // demasiado tiempo colgado sin secarse: se pudre
        }
        syncRack(r);
      }
    }
    // Se reponen de a uno. Dormido pueden entrar varios en la misma llamada; con el cupo lleno el reloj no corre.
    const s = stock;
    if (s.pond < 6) { s.pondT += sec; while (s.pond < 6 && s.pondT >= 400) { s.pondT -= 400; s.pond++; } if (s.pond >= 6) s.pondT = 0; }
    if (s.stream < 4) { s.streamT += sec; while (s.stream < 4 && s.streamT >= 600) { s.streamT -= 600; s.stream++; } if (s.stream >= 4) s.streamT = 0; }
    if (s.game < 4) { s.gameT += sec; while (s.game < 4 && s.gameT >= 750) { s.gameT -= 750; s.game++; } if (s.game >= 4) s.gameT = 0; }
  }

  let slowT = 1, ticked = false, shadowT = 1, fireShadowT = 1;   // slowT arranca pasado para que la primera pasada sea enseguida
  const lastDir = new THREE.Vector3(), lastSnap = new THREE.Vector3(1e9, 0, 0);
  const world = {
    items, fires, shelters, cairns, camps, day: 1, fireLight, buildFire, buildShelter, addCairn, env, waterMat, bigRocks, sky,
    sheltered: (p) => nearShelter(p.x, p.z, 1.7),
    shelterAt: (p) => shelters.find((s) => Math.hypot(s.x - p.x, s.z - p.z) < 1.7) || roofs.find((s) => Math.hypot(s.x - p.x, s.z - p.z) < 2.3) || null,
    upgradeShelter, upgradeFire, rigs, buildRig, syncRack, places, counts, stock, isClearing: (x, z) => density(x, z) < 0.4,
    // Juntar algo del suelo: desaparece y, si es de lo que vuelve, empieza a contar.
    pick(it) { it.alive = false; it.back = REGROW[it.type] || 0; },
    // Pasan `sec` segundos de mundo de una vez (dormido): rebrote, peces, caza, trampas y secadero.
    elapse(sec, p, wx) { tick(sec, p, wx, true); },
    // Quema leña de una fogata. Cada 200 quemados dejan un pedazo de carbón (hasta 3), que se saca cuando se apaga.
    burnFire(f, amount) {
      const use = Math.min(f.fuel, amount);
      f.fuel -= use; f.burnt += use;
      while (f.burnt >= 200) { f.burnt -= 200; if (f.coal < 3) f.coal++; }
      return use;
    },
    // Distancia al asfalto (hasta 30 m).
    roadDist(p) { const h = lineDist(ROAD, p.x, p.z, 30); return h ? h.d : 30; },
    // Objetos en las celdas alrededor de un punto (para no recorrer los 600 del mapa).
    itemsNear(x, z) {
      nearList.length = 0;
      const cx = Math.floor(x / ICELL), cz = Math.floor(z / ICELL);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const l = itemGrid.get((cx + i) + ',' + (cz + j));
        if (l) for (const it of l) nearList.push(it);
      }
      return nearList;
    },
    setDetail(f) { for (const s of [grass, carpet, ferns, leafy, shrubs]) s.setDetail(f); },

    // Punto de agua más cercano (para el sonido): la laguna o el arroyo.
    nearestWater(p) {
      let bx = WORLD.pond.x, bz = WORLD.pond.z, by = 0, bd = Math.max(0, pondDist(p.x, p.z) - WORLD.pond.r * 0.7);
      for (let i = 0; i < STREAM.pts.length; i += 2) {
        const s = STREAM.pts[i], d = Math.hypot(s.x - p.x, s.z - p.z);
        if (d < bd) { bd = d; bx = s.x; bz = s.z; by = STREAM.level[i]; }
      }
      return { x: bx, y: by, z: bz, stream: by > 0.05 };
    },

    // Empuja la posición fuera de troncos, rocas grandes y fogatas.
    collide(p) {
      const cx = Math.floor(p.x / CELL), cz = Math.floor(p.z / CELL);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const list = grid.get((cx + i) + ',' + (cz + j));
        if (!list) continue;
        for (const t of list) push(p, t.x, t.z, t.r + 0.35);
      }
      for (const f of fires) push(p, f.x, f.z, 0.85);
      const d = Math.hypot(p.x, p.z);
      if (d > WORLD.radius) { p.x *= WORLD.radius / d; p.z *= WORLD.radius / d; }
    },

    litFire(p) {
      let best = null, bd = Infinity;
      for (const f of fires) {
        if (f.fuel <= 0) continue;
        const d = Math.hypot(f.x - p.x, f.z - p.z);
        if (d < bd) { bd = d; best = f; }
      }
      return best ? { fire: best, dist: bd } : null;
    },

    // wx: { cloud, rain, wind, flash } del clima, todos de 0 a 1.
    update(time, dt, p, t, wx) {
      const ang = ((time - 6) / 24) * Math.PI * 2;
      const elev = Math.sin(ang);
      const day = smooth(-0.22, 0.25, elev);
      world.day = day;
      sunDir.set(Math.cos(ang), elev, 0.35).normalize();
      const dusk = Math.max(0, 1 - Math.abs(elev) * 2.6) * 0.8 * smooth(-0.2, 0, elev) * (1 - wx.cloud);

      // Una sola luz direccional: sol de día, luna de noche.
      const dim = 1 - wx.cloud * 0.82;
      if (elev > 0) {
        env.lightDir.copy(sunDir);
        env.lightCol.lerpColors(C.sunLo, C.sunHi, smooth(0, 0.45, elev));
        env.lightPow = smooth(0, 0.18, elev) * 3.4 * dim;
      } else {
        env.lightDir.copy(sunDir).negate();
        env.lightCol.copy(C.moon);
        env.lightPow = smooth(0, 0.2, -elev) * 0.32 * dim;
      }
      sun.color.copy(env.lightCol).lerp(C.flash, Math.min(1, wx.flash));
      sun.intensity = env.lightPow + wx.flash * 5;
      snap.set(Math.round(p.x / 4) * 4, 0, Math.round(p.z / 4) * 4);
      sun.target.position.copy(snap);
      sun.position.copy(snap).addScaledVector(env.lightDir, 110);
      // El mapa de sombras del sol se rehace solo si te moviste de zona, si el sol giró, o cada tanto.
      if (shadows && ((shadowT += dt) > 1.5 || !snap.equals(lastSnap) || lastDir.distanceToSquared(env.lightDir) > 1e-5)) {
        sun.shadow.needsUpdate = true; shadowT = 0; lastSnap.copy(snap); lastDir.copy(env.lightDir);
      }

      // Con el sol en el horizonte casi no hay luz directa: se compensa con luz de cielo para que amanecer y atardecer no queden a oscuras.
      const low = Math.max(0, 1 - Math.abs(elev) / 0.3) * day;
      hemi.intensity = (lerp(0.13, 1.2, day) + low * 0.75) * (1 - wx.cloud * 0.35) + wx.flash * 1.5;
      hemi.color.lerpColors(C.hemiN, C.hemiD, day);
      hemi.groundColor.lerpColors(C.gndN, C.gndD, day);
      // Para la luz del cielo sobre los materiales: el suelo visto desde abajo, y cuánto pesa según la hora y las nubes.
      env.ground.copy(hemi.groundColor).multiplyScalar(0.6 + 0.5 * day);
      if (Q.pbr) {
        scene.environmentIntensity = 0.5;
        const w = wet.value; stoneMat.roughness = 1 - 0.45 * w; rockMat.roughness = 0.9 - 0.4 * w; barkMat.roughness = 0.95 - 0.3 * w;
      }
      env.waterNear = Math.min(pondDist(p.x, p.z) - WORLD.pond.r, streamDist(p.x, p.z, 60)) < Math.min(60, env.fogRange);
      tmpC.copy(C.grey).multiplyScalar(lerp(0.035, 1, day));
      env.horizon.lerpColors(C.horN, C.horD, day).lerp(C.horDusk, dusk * 0.3).lerp(tmpC, wx.cloud * 0.85);
      env.zenith.lerpColors(C.zenN, C.zenD, day).lerp(C.zenDusk, dusk).lerp(tmpC.multiplyScalar(0.8), wx.cloud * 0.85);
      scene.fog.color.copy(env.horizon).lerp(C.flash, wx.flash * 0.15);
      // Niebla: más densa de noche, al amanecer, con lluvia, y en calidades bajas (tapa el recorte).
      const dawn = Math.max(0, 1 - Math.abs(time - 6.8) / 2.6);
      scene.fog.density = Math.max(lerp(0.045, 0.016, day) * (1 - 0.2 * smooth(0.6, 1, elev)) + dawn * 0.016 * (1 + (wx.mist || 0) * 1.7) + wx.rain * 0.012, 2.3 / Q.view);
      env.fogRange = 2.3 / scene.fog.density;

      const su = sky.material.uniforms;
      sky.position.copy(p);
      su.uHorizon.value.copy(env.horizon); su.uZenith.value.copy(env.zenith);
      su.uSun.value.copy(sunDir); su.uMoon.value.copy(sunDir).negate();
      su.uSunCol.value.copy(C.sunLo).lerp(C.sunHi, smooth(0, 0.45, elev));
      su.uDusk.value = dusk; su.uNight.value = 1 - day; su.uDay.value = smooth(-0.08, 0.05, elev);
      if (su.uDrift) su.uDrift.value.set(p.x * 0.0009, p.z * 0.0009);
      su.uCloud.value = wx.cloud; su.uTime.value = t * (1 + wx.wind * 3); su.uFlash.value = wx.flash;
      const wu = waterMat.uniforms;
      wu.uTime.value = t; wu.uHorizon.value.copy(env.horizon); wu.uZenith.value.copy(env.zenith); wu.uRain.value = wx.rain;
      wu.uLightDir.value.copy(env.lightDir); wu.uLightCol.value.copy(env.lightCol).multiplyScalar(env.lightPow);

      U.time.value = t; U.player.value.copy(p); U.wind.value = 0.7 + wx.wind * 2.6;
      wet.value += ((wx.rain > 0.1 ? 1 : 0) - wet.value) * Math.min(1, dt * 0.05);
      forest.cull(p.x, p.z, env.fogRange);
      for (const c of rockChunks) c.m.visible = Math.hypot(c.x - p.x, c.z - p.z) < env.fogRange + c.r;
      grass.update(p.x, p.z); carpet.update(p.x, p.z); ferns.update(p.x, p.z); leafy.update(p.x, p.z); shrubs.update(p.x, p.z);

      // Visibilidad y rebrote se revisan unas pocas veces por segundo, no en cada cuadro.
      if ((slowT += dt) > 0.3) {
        tick(ticked ? slowT : 0, p, wx, false); ticked = true;   // la primera pasada solo acomoda lo que se ve: al cargar no pasa tiempo
        for (const c of terrainChunks) c.m.visible = Math.hypot(c.x - p.x, c.z - p.z) < env.fogRange * 1.15 + c.r;
        slowT = 0;
      }

      // Fogatas: consumo (más rápido bajo la lluvia sin techo), brasas, y la "mentira" de verla apagada.
      let lightFire = null, ld = Infinity;
      for (const f of fires) {
        f.roofed = f.cover || nearShelter(f.x, f.z, 3.6);
        const rainK = 1 + (f.roofed ? 0 : wx.rain * 3);
        if (f.fuel > 0) {
          world.burnFire(f, dt * (wx.burn || 1) * (f.stone ? 0.75 : 1) * rainK);
          if (f.fuel <= 0) f.embers = f.stone ? 300 : 0;   // el fogón guarda brasas; la fogata suelta se apaga del todo
        } else if (f.embers > 0) f.embers -= dt * rainK;
        const d = Math.hypot(f.x - p.x, f.z - p.z);
        if (f.fake && d < 4.5) f.fake = false;
        const shown = f.fuel > 0 && !f.fake;
        f.ember.visible = shown || f.embers > 0;   // las brasas se ven; la luz necesita leña
        f.ember.material.color.setHex(shown ? 0xff5a14 : 0x8a2408);
        if (shown && d < ld) { ld = d; lightFire = f; }
      }
      if (lightFire) {
        const k = Math.min(1, lightFire.fuel / 40);
        fireLight.position.set(lightFire.x, lightFire.y + 0.7, lightFire.z);
        fireLight.intensity = 30 * k * (0.85 + Math.sin(t * 11) * 0.06 + Math.random() * 0.14);
        env.fire = { x: lightFire.x, y: lightFire.y, z: lightFire.z, k };
        if (Q.fireShadow && (fireShadowT += dt) > 0.4) { fireLight.shadow.needsUpdate = true; fireShadowT = 0; }
      } else { fireLight.intensity = 0; env.fire = null; }
    },
  };

  function push(p, x, z, r) {
    const dx = p.x - x, dz = p.z - z;
    const d2 = dx * dx + dz * dz;
    if (d2 < r * r && d2 > 1e-6) {
      const d = Math.sqrt(d2);
      p.x = x + (dx / d) * r; p.z = z + (dz / d) * r;
    }
  }

  return world;
}
