# Rocas del juego, hechas en Blender (se corre con el módulo bpy: `pip install bpy` y `python3 tools/blender/rocks.py`).
#
# Para cada una de las cuatro variantes: se esculpe una malla densa (planos que la facetan + ruido), se saca de ella
# una malla liviana, y se hornea de la densa a la liviana el relieve (normal map), el color, la oclusión y la rugosidad.
# Las cuatro comparten un solo atlas de 2x2. Sale: assets/models/rocks.glb, rocks_d.jpg, rocks_n.jpg y rocks_orm.jpg
# (R = oclusión, G = rugosidad, B = metal, siempre 0).
import math, os, random, sys
import bpy, bmesh
import numpy as np
from mathutils import Vector, noise

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'assets', 'models')
SIZE = int(os.environ.get('ROCK_TEX', 1024))
LOD_TRIS = 84
TRIS = 260                      # triángulos de la malla liviana: se dibujan cientos a la vez, también en celular
os.makedirs(OUT, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = int(os.environ.get('ROCK_SAMPLES', 48))
scene.view_settings.view_transform = 'Standard'   # sin esto las texturas se guardan con el contraste de una foto
bk = scene.render.bake
bk.use_selected_to_active = True
bk.cage_extrusion = 0.09
bk.max_ray_distance = 0.3
bk.margin = 10
bk.use_clear = False


def image(name, color, srgb):
    img = bpy.data.images.new(name, SIZE, SIZE, alpha=False, float_buffer=False)
    img.generated_color = color
    img.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
    return img


IMG = {
    'd': image('rocks_d', (0.2, 0.2, 0.19, 1), True),
    'n': image('rocks_n', (0.5, 0.5, 1, 1), False),
    'ao': image('rocks_ao', (1, 1, 1, 1), False),
    'r': image('rocks_r', (0.9, 0.9, 0.9, 1), False),
}


def rock_material():
    """Piedra gris parda con vetas, grietas más oscuras, líquenes claros y musgo donde mira hacia arriba."""
    m = bpy.data.materials.new('roca')
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    N = lambda t: nt.nodes.new(t)
    L = nt.links.new
    out, bsdf, geo, coord = N('ShaderNodeOutputMaterial'), N('ShaderNodeBsdfPrincipled'), N('ShaderNodeNewGeometry'), N('ShaderNodeTexCoord')
    L(bsdf.outputs['BSDF'], out.inputs['Surface'])

    def noise_tex(scale, detail, rough=0.55):
        n = N('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail; n.inputs['Roughness'].default_value = rough
        L(coord.outputs['Object'], n.inputs['Vector']); return n

    def ramp(src, stops):
        r = N('ShaderNodeValToRGB'); e = r.color_ramp.elements
        e[0].position, e[0].color = stops[0]; e[1].position, e[1].color = stops[-1]
        for pos, col in stops[1:-1]: el = e.new(pos); el.color = col
        L(src, r.inputs['Fac']); return r

    def mix(fac, a, b, kind='MIX'):
        x = N('ShaderNodeMix'); x.data_type = 'RGBA'; x.blend_type = kind
        if isinstance(fac, float): x.inputs['Factor'].default_value = fac
        else: L(fac, x.inputs['Factor'])
        for sock, v in ((x.inputs['A'], a), (x.inputs['B'], b)):
            if isinstance(v, tuple): sock.default_value = v
            else: L(v, sock)
        return x.outputs['Result']

    g = lambda v: (v, v, v, 1)
    # Color de base: dos grises pardos mezclados por un ruido grande, con grano fino encima.
    base = ramp(noise_tex(2.2, 6).outputs['Fac'], [(0.3, (0.055, 0.052, 0.047, 1)), (0.5, (0.1, 0.095, 0.086, 1)), (0.72, (0.155, 0.148, 0.135, 1))]).outputs['Color']
    grain = ramp(noise_tex(34, 3, 0.7).outputs['Fac'], [(0.3, g(0.7)), (0.7, g(1.15))]).outputs['Color']
    col = mix(1.0, base, grain, 'MULTIPLY')
    # Vetas: un ruido estirado en vertical.
    vein = N('ShaderNodeTexNoise'); vein.inputs['Scale'].default_value = 5; vein.inputs['Detail'].default_value = 4
    mp = N('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1, 1, 5.5); mp.inputs['Rotation'].default_value = (0.5, 0.3, 0)
    L(coord.outputs['Object'], mp.inputs['Vector']); L(mp.outputs['Vector'], vein.inputs['Vector'])
    col = mix(ramp(vein.outputs['Fac'], [(0.54, g(0)), (0.6, g(0.4))]).outputs['Color'], col, (0.2, 0.19, 0.175, 1))
    # Grietas y huecos: lo hundido junta tierra y queda oscuro; los cantos, gastados y más claros.
    cav = ramp(geo.outputs['Pointiness'], [(0.44, g(0.4)), (0.5, g(1)), (0.58, g(1.12))]).outputs['Color']
    col = mix(1.0, col, cav, 'MULTIPLY')
    # Líquenes: manchas claras sueltas.
    vor = N('ShaderNodeTexVoronoi'); vor.inputs['Scale'].default_value = 7; L(coord.outputs['Object'], vor.inputs['Vector'])
    lich = N('ShaderNodeMath'); lich.operation = 'MULTIPLY'
    L(ramp(vor.outputs['Distance'], [(0.1, g(1)), (0.22, g(0))]).outputs['Color'], lich.inputs[0])
    L(ramp(noise_tex(3.1, 2).outputs['Fac'], [(0.55, g(0)), (0.68, g(0.75))]).outputs['Color'], lich.inputs[1])
    col = mix(lich.outputs['Value'], col, (0.22, 0.22, 0.18, 1))
    # Musgo: arriba y en lo hundido, cortado por un ruido.
    sep = N('ShaderNodeSeparateXYZ'); L(geo.outputs['Normal'], sep.inputs['Vector'])
    up = N('ShaderNodeMath'); up.operation = 'ADD'; L(sep.outputs['Z'], up.inputs[0])
    L(ramp(noise_tex(4.3, 5).outputs['Fac'], [(0.38, g(-1.1)), (0.72, g(0.3))]).outputs['Color'], up.inputs[1])
    moss = ramp(up.outputs['Value'], [(0.7, g(0)), (0.95, g(0.92))]).outputs['Color']
    mosscol = ramp(noise_tex(21, 3).outputs['Fac'], [(0.3, (0.022, 0.032, 0.014, 1)), (0.7, (0.05, 0.062, 0.026, 1))]).outputs['Color']
    col = mix(moss, col, mosscol)
    L(col, bsdf.inputs['Base Color'])
    L(ramp(moss, [(0, g(0.8)), (1, g(0.97))]).outputs['Color'], bsdf.inputs['Roughness'])
    return m


def sculpt(seed, squash, cuts, rough):
    """La malla densa: una esfera a la que se le rebanan planos al azar (caras de fractura) y se le suma ruido."""
    R = random.Random(seed)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=6, radius=1)
    ob = bpy.context.active_object
    me = ob.data
    planes = []
    for _ in range(cuts):
        n = Vector((R.uniform(-1, 1), R.uniform(-1, 1), R.uniform(-0.8, 1))).normalized()
        planes.append((n, R.uniform(0.52, 0.86), R.uniform(0.78, 0.96)))
    off = Vector((seed * 7.3, seed * 3.1, seed * 5.7))
    for v in me.vertices:
        p = v.co.copy()
        d = p.normalized()
        # Bulto grande: que no sea una esfera.
        p *= 0.82 + 0.34 * noise.noise(d * 1.15 + off)
        for n, dist, k in planes:
            over = p.dot(n) - dist
            if over > 0: p -= n * over * k
        # Relieve medio (escalones y hoyos) y fino (grano), a lo largo de la dirección del centro.
        ridged = 1 - abs(noise.noise(p * 2.6 + off))
        p += d * (0.085 * rough * (ridged * ridged - 0.55) + 0.05 * rough * noise.fractal(p * 6 + off, 1.0, 2.0, 4)
                  + 0.012 * noise.fractal(p * 26 + off, 1.0, 2.0, 3))
        # Grietas: líneas finas donde un ruido cruza cero.
        crack = abs(noise.noise(p * 3.4 - off))
        if crack < 0.035: p -= d * (0.035 - crack) * 1.1
        p.z *= squash
        # Base aplastada: apoya en el suelo en vez de ser una pelota.
        if p.z < -0.42 * squash: p.z = -0.42 * squash + (p.z + 0.42 * squash) * 0.12
        v.co = p
    for poly in me.polygons: poly.use_smooth = True
    me.update()
    return ob


def low_from(high, cell):
    bpy.ops.object.select_all(action='DESELECT')
    high.select_set(True); bpy.context.view_layer.objects.active = high
    bpy.ops.object.duplicate()
    low = bpy.context.active_object
    dec = low.modifiers.new('dec', 'DECIMATE'); dec.ratio = TRIS / len(low.data.polygons)
    bpy.ops.object.modifier_apply(modifier=dec.name)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(72), island_margin=0.035)
    bpy.ops.object.mode_set(mode='OBJECT')
    # Cada variante ocupa un cuarto del atlas.
    cx, cy = cell % 2, cell // 2
    uv = low.data.uv_layers.active.data
    for l in uv: l.uv = Vector(((l.uv.x * 0.96 + 0.02 + cx) * 0.5, (l.uv.y * 0.96 + 0.02 + cy) * 0.5))
    # Normales suaves, salvo en los cantos vivos: así el relieve horneado no pelea con el sombreado.
    for poly in low.data.polygons: poly.use_smooth = True
    return low


def bake_material():
    m = bpy.data.materials.new('horno')
    m.use_nodes = True
    node = m.node_tree.nodes.new('ShaderNodeTexImage')
    m.node_tree.nodes.active = node
    return m, node


high_mat = rock_material()
low_mat, target = bake_material()
# seed, aplastado, cortes, aspereza: un bloque, una laja, un canto rodado y una piedra partida.
VARIANTS = [(3, 0.78, 9, 1.0), (11, 0.5, 7, 0.8), (23, 0.86, 3, 0.55), (37, 0.68, 13, 1.25)]
lows = []
for i, (seed, squash, cuts, rough) in enumerate(VARIANTS):
    high = sculpt(seed, squash, cuts, rough)
    high.data.materials.append(high_mat)
    low = low_from(high, i)
    low.data.materials.clear(); low.data.materials.append(low_mat)
    low.name = low.data.name = f'rock{i}'
    # La malla liviana envuelve a la densa: si no se la saca de los rayos, le hace sombra y la oclusión sale negra.
    for flag in ('visible_camera', 'visible_diffuse', 'visible_glossy', 'visible_transmission', 'visible_volume_scatter', 'visible_shadow'):
        setattr(low, flag, False)
    bpy.ops.object.select_all(action='DESELECT')
    high.select_set(True); low.select_set(True); bpy.context.view_layer.objects.active = low
    for key, kind, extra in (('n', 'NORMAL', {}), ('d', 'DIFFUSE', {'pass_filter': {'COLOR'}}), ('ao', 'AO', {}), ('r', 'ROUGHNESS', {})):
        target.image = IMG[key]
        bpy.ops.object.bake(type=kind, **extra)
        print('horneado', low.name, kind, flush=True)
    bpy.data.objects.remove(high, do_unlink=True)
    lows.append(low)

# Oclusión y rugosidad van juntas en una sola imagen (R y G), que es como las lee three.js.
px = lambda img: np.array(img.pixels[:], dtype=np.float32).reshape(SIZE, SIZE, 4)
orm = image('rocks_orm', (1, 1, 0, 1), False)
a = px(IMG['ao']); r = px(IMG['r']); o = np.zeros_like(a); o[..., 0] = a[..., 0]; o[..., 1] = r[..., 0]; o[..., 3] = 1
orm.pixels[:] = o.ravel()
scene.render.image_settings.file_format = 'JPEG'
scene.render.image_settings.quality = 88
for name, img in (('rocks_d', IMG['d']), ('rocks_n', IMG['n']), ('rocks_orm', orm)):
    img.save_render(os.path.join(OUT, name + '.jpg'), scene=scene)

# Una versión todavía más liviana de cada una, con las mismas UV, para las piedras chicas (que son la mayoría).
lods = []
for low in list(lows):
    bpy.ops.object.select_all(action='DESELECT')
    low.select_set(True); bpy.context.view_layer.objects.active = low
    bpy.ops.object.duplicate()
    lod = bpy.context.active_object
    dec = lod.modifiers.new('dec', 'DECIMATE'); dec.ratio = LOD_TRIS / len(lod.data.polygons)
    bpy.ops.object.modifier_apply(modifier=dec.name)
    lod.name = lod.data.name = low.name + '_lod'
    lods.append(lod)

# Las mallas van solas, sin material: el juego les pone el suyo con estas tres texturas.
bpy.ops.object.select_all(action='DESELECT')
for low in lows + lods:
    low.data.materials.clear(); low.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'rocks.glb'), export_format='GLB', use_selection=True, export_materials='NONE',
                          export_apply=True, export_yup=True, export_normals=True, export_texcoords=True)
print('listo', [len(l.data.polygons) for l in lows + lods])
