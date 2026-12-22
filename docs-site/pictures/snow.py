"""The pictures of the site: fresh snow, and the tracks of real runs in it. See README.md for how to run this.

blender -b --factory-startup -P snow.py -- <out.png> --scene start|open|marked|one|row|walk --light day|night
        [--tall] [--plain] [--lit 0,2,5] [--size 1440x860] [--samples 64]

It prints where every print and every pole is in the picture, in percent. The page puts its words there.
The snow is a grid with about one point for each pixel: every point lies on a ray of the camera.
one is a single print from near. row is five prints side by side, each in a fifth of the picture. walk is the way back through both trails: seen from above, the newest print at the
top. --tall is for phones. --lit gives the prints with these numbers their light: amber by day, lamps by night.
"""
import argparse, json, math, sys
import bpy, mathutils
import numpy as np
from bpy_extras.object_utils import world_to_camera_view

ask = argparse.ArgumentParser()
ask.add_argument('out'); ask.add_argument('--scene', default='start'); ask.add_argument('--light', default='day')
ask.add_argument('--tall', action='store_true'); ask.add_argument('--plain', action='store_true'); ask.add_argument('--lit', default='')
ask.add_argument('--size', default='1440x860'); ask.add_argument('--samples', type=int, default=64)
ask = ask.parse_args(sys.argv[sys.argv.index('--') + 1:])
W, H = map(int, ask.size.split('x')); DAY = ask.light == 'day'; LIT = [int(i) for i in ask.lit.split(',') if i]
START, WALK = ask.scene == 'start', ask.scene == 'walk'

# ---- The places. x goes to the right, y away from us, z up. A boot is 2 long, so 1 is about 15 centimetres.
# The open field: one print for each finished action on a screen, wherever the walker went.
OPEN = [(-16.4, 1.9, -38), (-13.2, -1.3, -28), (-9.8, -0.2, 52), (-7.2, 3.0, 8), (-4.2, 0.6, -46)]
# The marked way: a pole for each step that a flow can take, and a print for each step that it took.
MARKED = [(0.4, -0.5, 4), (3.9, 0.35, -3), (7.4, -0.5, 2), (10.9, -2.5, -22), (14.7, -0.6, 24)]
POLES = [(0.4, 1.5), (3.9, 2.35), (7.4, 1.5), (10.9, -0.5), (14.7, 1.4), (10.9, 3.6)]
# The way back: both trails in one line, with untouched snow between them. Each print has as much room as its words need.
ALONG = [0, 4.2, 7.6, 11.8, 15.2, 26.8, 31.0, 35.2, 39.4, 42.8]
ASIDE = [(1.7, -34), (-0.6, -20), (0.5, 26), (1.9, -8), (0.3, -24), (-0.5, 6), (0.35, -4), (-0.5, 3), (-1.3, -16), (-0.4, 18)]
if WALK:
    slim, beside, other = (0.55, 1.5, 3.0) if ask.tall else (1, 1.9, 4.3)
    if ask.tall: ALONG = [x + (3 if i > 4 else 0) for i, x in enumerate(ALONG)]  # on a phone the words between the two records need more lines
    STEPS = [(x, y * slim, a) for x, (y, a) in zip(ALONG, ASIDE)]
    POLES = [(x - 0.1, y + beside) for x, y, _ in STEPS[5:]] + [(STEPS[8][0] - 0.1, STEPS[8][1] + other)]
else: STEPS = dict(open=OPEN, marked=MARKED, one=[(0, 0, 62)], row=[(4 * i, 0.46 if i % 2 else -0.46, 5 if i % 2 else -5) for i in range(5)]).get(ask.scene, [])
def above(x, y, wide, tilt=math.radians(40), far=170):
    """From far away, so that every print is about equally large. The trail goes up in the picture."""
    return (x - far * math.sin(tilt), y, far * math.cos(tilt)), (x, y, 0.0), 36 * far / wide / max(1, H / W), (62, -40)
CAMERAS = {  # where it stands, what it looks at, its lens, and where the sun comes from
    'start': ((-1.5, -13.5, 7.4), (3.2, 13.0, 0.0), 34, (76, 72)),
    'start tall': ((0.6, -13.0, 6.6), (0.4, 7.0, 3.6), 30, (76, 66)),
    'open': ((-10.3, -17.5, 19.5), (-10.3, 0.2, 0.0), 52, (72, -128)),
    'marked': ((7.9, -17.5, 19.5), (7.9, 0.5, 0.0), 50, (72, -128)),
    'row': ((8.0, -105.0, 134.0), (8.0, 0.0, 0.0), 306.4, (72, -128)),
    'one': ((-0.55, -3.9, 3.5), (0.05, 0.02, -0.12), 50, (74, 64)),
    'walk': above(20.6, -5.0, 26), 'walk tall': above(22.0, -2.5, 10.8),
}
at, look, lens, sun_from = CAMERAS[ask.scene + (' tall' if ask.tall else '')]
eye = np.array(at, float); fwd = np.array(look, float) - eye; fwd /= np.linalg.norm(fwd)
right = np.cross(fwd, [0, 0, 1.0]); right /= np.linalg.norm(right); up = np.cross(right, fwd)
SENSOR = 36.0; half_w = SENSOR / 2 / lens * min(1, W / H); half_h = SENSOR / 2 / lens * min(1, H / W)


# ---- The ground: a few layers of smooth noise, from wide dunes to grains.
rng = np.random.default_rng(7); GRIDS = [rng.random((256, 256)) for _ in range(8)]
def noise(x, y, k):
    g = GRIDS[k]; n = len(g); xi, yi = np.floor(x), np.floor(y); fx, fy = x - xi, y - yi
    fx = fx ** 3 * (fx * (fx * 6 - 15) + 10); fy = fy ** 3 * (fy * (fy * 6 - 15) + 10)
    a, b = xi.astype(int) % n, yi.astype(int) % n; a1, b1 = (a + 1) % n, (b + 1) % n
    return (g[a, b] * (1 - fx) + g[a1, b] * fx) * (1 - fy) + (g[a, b1] * (1 - fx) + g[a1, b1] * fx) * fy - 0.5
def ground(x, y):
    dunes = 1.5 * noise(x / 17 + 3.1, y / 23 + 8.7, 0) + 0.42 * noise(x / 6.3 + 40, y / 8.1 + 11, 1)
    return (1 if START else 0.55) * dunes + 0.05 * noise(x / 1.7, y / 2.1, 2) + 0.012 * noise(x / 0.5, y / 0.55, 3) + 0.005 * noise(x / 0.17, y / 0.17, 4) + 0.0022 * noise(x / 0.07, y / 0.07, 5)
def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


# ---- The prints.
def walk():
    """The opening picture: one line of prints that goes away from us, over the dunes. (x, y, direction, which foot)"""
    def way(s):
        if ask.tall: return 0.7 + 1.3 * math.sin(s * 0.19 + 0.4) + s * 0.03, -11.5 + s * 0.98
        return 0.4 + 2.9 * math.sin(s * 0.115 - 0.5) + s * 0.2, -11.5 + s * 0.98
    for i in range(40):
        (x, y), (x2, y2) = way(i * 2.55), way(i * 2.55 + 0.1); a = math.atan2(y2 - y, x2 - x); foot = 1 if i % 2 else -1
        yield x - math.sin(a) * 0.46 * foot, y + math.cos(a) * 0.46 * foot, a - foot * 0.09, foot
POLES = [] if ask.scene in ('start', 'open', 'one', 'row') or ask.plain else POLES
PRINTS = [] if ask.plain else list(walk()) if START else [(x, y, math.radians(a), 1 if i % 2 else -1) for i, (x, y, a) in enumerate(STEPS)]

BOOT = [(-1.0, .02), (-.965, .17), (-.83, .265), (-.56, .29), (-.27, .25), (.03, .265), (.33, .345), (.62, .365), (.85, .275), (.975, .11), (.995, -.04), (.94, -.19), (.76, -.31), (.5, -.335), (.24, -.27), (-.02, -.2), (-.27, -.2), (-.56, -.26), (-.83, -.245), (-.965, -.14)]
def sole(foot, fine=6):
    p = np.array(BOOT, float); n = len(p); made = []
    for i in range(n):
        a, b, c, d = p[i - 1], p[i], p[(i + 1) % n], p[(i + 2) % n]
        made += [0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3) for t in np.arange(fine) / fine]
    return np.array(made) * [1, foot]
SOLES = {foot: sole(foot) for foot in (1, -1)}
def distance(px, py, poly):
    """How far a point is from the edge of a boot. Inside it is negative."""
    d = np.full(px.shape, 1e9); inside = np.zeros(px.shape, bool)
    for (ax, ay), (bx, by) in zip(poly, np.roll(poly, -1, 0)):
        ex, ey = bx - ax, by - ay; t = np.clip(((px - ax) * ex + (py - ay) * ey) / max(ex * ex + ey * ey, 1e-12), 0, 1)
        d = np.minimum(d, (px - ax - t * ex) ** 2 + (py - ay - t * ey) ** 2)
        if ay != by: inside ^= ((ay > py) != (by > py)) & (px < (bx - ax) * (py - ay) / (by - ay) + ax)
    return np.where(inside, -np.sqrt(d), np.sqrt(d))
def in_print(x, y, one):
    """The points near one print, seen from its boot: along it, across it, and how far from its edge."""
    cx, cy, a, foot = one; near = (np.abs(x - cx) < 1.6) & (np.abs(y - cy) < 1.6); dx, dy = x[near] - cx, y[near] - cy
    u, v = dx * math.cos(a) + dy * math.sin(a), -dx * math.sin(a) + dy * math.cos(a)
    return near, u, v, distance(u, v, SOLES[foot]) if near.any() else u
def press(x, y, z):
    for i, one in enumerate(PRINTS):
        near, u, v, d = in_print(x, y, one)
        if not near.any(): continue
        crumbs = 0.016 * noise(x[near] * 5 + i * 3.7, y[near] * 5, 6) + 0.012 * noise(x[near] * 14, y[near] * 14 + i, 7); d = d + crumbs
        level = ground(np.array([one[0]]), np.array([one[1]]))[0]
        arch = smooth(-0.46, -0.36, u) * (1 - smooth(-0.10, 0.02, u))
        deep = 0.40 - 0.13 * arch + 0.05 * smooth(0.55, 1.0, u) + 0.02 * smooth(-0.6, -1.0, u)
        bars = np.where(u > -0.1, np.cos((u + 0.35 * np.abs(v)) * 2 * math.pi / 0.235), np.cos((u - 0.35 * np.abs(v)) * 2 * math.pi / 0.2))
        floor = 0.45 * z[near] + 0.55 * level - deep + 0.11 * smooth(0.1, 0.62, bars) * smooth(-0.05, -0.11, d) * (1 - arch) + 0.4 * crumbs
        wall = smooth(0.012, -0.10, d); rim = 0.055 * np.exp(-((d - 0.09) / 0.075) ** 2) * (0.75 + 9 * np.abs(crumbs)) * (d > -0.02)
        z[near] = z[near] * (1 - wall) + floor * wall + rim * (1 - wall)
    return z


# ---- The snow as a mesh. It is a little larger than the picture, so that shadows can come in from outside.
scene = bpy.context.scene
for one in list(bpy.data.objects): bpy.data.objects.remove(one)
BEYOND, FINE = 0.44, 0.75 if WALK else 1
us = np.linspace(-1 - BEYOND, 1 + BEYOND, int(W * (1 + BEYOND) * FINE)) * half_w; vs = np.linspace(-1 - BEYOND, 1 if START else 1.4, int(H * (1 + BEYOND) * FINE)) * half_h
U, V = np.meshgrid(us, vs); rays = fwd + U[..., None] * right + V[..., None] * up; rays = rays[rays[..., 2].max(axis=1) < -0.012]
far = -eye[2] / rays[..., 2]; X, Y = eye[0] + rays[..., 0] * far, eye[1] + rays[..., 1] * far
Z = press(X, Y, ground(X, Y)) * (1 - smooth(60, 260, Y))
rows, cols = X.shape; i = np.arange((rows - 1) * cols).reshape(rows - 1, cols)[:, :-1].ravel(); quads = np.stack([i, i + 1, i + 1 + cols, i + cols], 1).astype(np.int32)
mesh = bpy.data.meshes.new('snow'); mesh.vertices.add(rows * cols); mesh.vertices.foreach_set('co', np.stack([X, Y, Z], -1).astype(np.float32).ravel())
mesh.loops.add(quads.size); mesh.loops.foreach_set('vertex_index', quads.ravel()); mesh.polygons.add(len(quads))
mesh.polygons.foreach_set('loop_start', np.arange(0, quads.size, 4, dtype=np.int32)); mesh.polygons.foreach_set('use_smooth', np.ones(len(quads), bool)); mesh.update()
tint = np.zeros(X.shape, np.float32)
for one in [PRINTS[i] for i in LIT]:
    near, _, _, d = in_print(X, Y, one)
    if near.any(): tint[near] = smooth(0.015, -0.075, d)
mesh.attributes.new('tint', 'FLOAT', 'POINT').data.foreach_set('value', tint.ravel())
scene.collection.objects.link(bpy.data.objects.new('snow', mesh))


# ---- What things are made of, and the light.
DIM = dict(start=0.75, walk=0.5).get(ask.scene, 0.65)  # the moon shines on what the camera sees more or less
LIGHT = dict(low=(0.90, 0.945, 1.0), high=(0.50, 0.70, 0.98), sky=0.72, sun=(1.0, 0.80, 0.58), power=3.3, soft=1.6, haze=(0.93, 0.955, 0.985), top=(0.70, 0.84, 1.0), exposure=0.1) if DAY else \
    dict(low=(0.08, 0.16, 0.42), high=(0.02, 0.05, 0.20), sky=0.34 * DIM, sun=(0.42, 0.63, 1.0), power=0.66 * DIM, soft=2.4, haze=(0.040, 0.078, 0.19), top=(0.006, 0.014, 0.05), exposure=0.0)
AMBER = (1.0, 0.47, 0.035)
def material(name, colour, rough=0.8):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*colour, 1); b.inputs['Roughness'].default_value = rough; return m, m.node_tree.nodes, m.node_tree.links, b
snow, nodes, links, body = material('snow', (0.93, 0.955, 0.985), 0.62); mesh.materials.append(snow)
def node(kind, **values):
    made = nodes.new(kind)
    for name, value in values.items(): made.inputs[name.replace('_', ' ')].default_value = value
    return made
for name, value in {'Specular IOR Level': 0.25, 'Subsurface Weight': 0.85, 'Subsurface Radius': (0.9, 1.0, 1.15), 'Subsurface Scale': 0.055}.items(): body.inputs[name].default_value = value
lit = node('ShaderNodeAttribute'); lit.attribute_name = 'tint'; paint = nodes.new('ShaderNodeMix'); paint.data_type = 'RGBA'
paint.inputs['A'].default_value = (0.93, 0.955, 0.985, 1); paint.inputs['B'].default_value = (*AMBER, 1); links.new(lit.outputs['Fac'], paint.inputs['Factor']); links.new(paint.outputs['Result'], body.inputs['Base Color'])
grain = node('ShaderNodeTexNoise', Scale=26, Detail=6, Roughness=0.72); links.new(node('ShaderNodeNewGeometry').outputs['Position'], grain.inputs['Vector'])
bump = node('ShaderNodeBump', Strength=0.22, Distance=0.03); links.new(grain.outputs['Fac'], bump.inputs['Height']); links.new(bump.outputs['Normal'], body.inputs['Normal'])
haze = nodes.new('ShaderNodeMapRange'); haze.interpolation_type = 'SMOOTHSTEP'; haze.inputs['From Min'].default_value = 30 if START else 1e4; haze.inputs['From Max'].default_value = 190 if START else 2e4
links.new(node('ShaderNodeCameraData').outputs['View Distance'], haze.inputs['Value']); air = node('ShaderNodeEmission', Color=(*LIGHT['haze'], 1)); mix = nodes.new('ShaderNodeMixShader')
links.new(haze.outputs['Result'], mix.inputs['Fac']); links.new(body.outputs['BSDF'], mix.inputs[1]); links.new(air.outputs['Emission'], mix.inputs[2]); links.new(mix.outputs['Shader'], next(n for n in nodes if n.type == 'OUTPUT_MATERIAL').inputs['Surface'])

def put(made): scene.collection.objects.link(made); return made
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy, sun.color, sun.angle = LIGHT['power'], LIGHT['sun'], math.radians(LIGHT['soft'])
put(bpy.data.objects.new('sun', sun)).rotation_euler = (math.radians(sun_from[0]), 0, math.radians(sun_from[1]))
if not DAY:  # by night a lamp stands in each lit print
    for x, y, a, _ in [PRINTS[i] for i in LIT]:
        for along in (-0.55, 0.45):
            lamp = bpy.data.lights.new('lamp', 'POINT'); lamp.energy, lamp.color, lamp.shadow_soft_size = 3.4, (1.0, 0.50, 0.08), 0.12
            put(bpy.data.objects.new('lamp', lamp)).location = (x + along * math.cos(a), y + along * math.sin(a), float(ground(np.array([x]), np.array([y]))[0]) - 0.17)
if POLES:
    wood, top = material('wood', (0.36, 0.20, 0.10))[0], material('top', (0.90, 0.93, 0.97))[0]
    for x, y in POLES:
        foot = mathutils.Vector((x, y, float(ground(np.array([x]), np.array([y]))[0]))); lean = mathutils.Euler((math.radians(2.0 * math.sin(x * 3)), math.radians(2.4 * math.cos(x * 5)), 0)); high = lean.to_matrix() @ mathutils.Vector((0, 0, 3.0))
        bpy.ops.mesh.primitive_cylinder_add(radius=0.055, depth=3.6, location=foot + high * 0.4, rotation=lean); bpy.context.object.data.materials.append(wood)
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.13, location=foot + high, segments=24, ring_count=12); bpy.context.object.data.materials.append(top); bpy.ops.object.shade_smooth()

# The sky that lights the snow, and the sky that the camera sees: that one begins with the colour of the haze, so snow and sky have no edge.
world = bpy.data.worlds.new('sky'); scene.world = world; world.use_nodes = True; nodes, links = world.node_tree.nodes, world.node_tree.links
high = nodes.new('ShaderNodeSeparateXYZ'); links.new(node('ShaderNodeTexCoord').outputs['Generated'], high.inputs['Vector'])
def sky(low, top, until, strength):
    ramp = nodes.new('ShaderNodeValToRGB'); links.new(high.outputs['Z'], ramp.inputs['Fac']); a, b = ramp.color_ramp.elements; a.color, b.color, b.position = (*low, 1), (*top, 1), until
    made = nodes.new('ShaderNodeBackground'); made.inputs['Strength'].default_value = strength; links.new(ramp.outputs['Color'], made.inputs['Color']); return made.outputs['Background']
seen = nodes.new('ShaderNodeMixShader'); links.new(node('ShaderNodeLightPath').outputs['Is Camera Ray'], seen.inputs['Fac']); links.new(sky(LIGHT['low'], LIGHT['high'], 0.75, LIGHT['sky']), seen.inputs[1]); links.new(sky(LIGHT['haze'], LIGHT['top'], 0.5, 1.0), seen.inputs[2])
links.new(seen.outputs['Shader'], next(n for n in nodes if n.type == 'OUTPUT_WORLD').inputs['Surface'])


# ---- The camera and the picture.
camera = bpy.data.cameras.new('camera'); camera.lens, camera.sensor_width, camera.clip_end = lens, SENSOR, 5000
view = put(bpy.data.objects.new('camera', camera)); view.matrix_world = mathutils.Matrix([[right[k], up[k], -fwd[k], eye[k]] for k in range(3)] + [[0, 0, 0, 1]]); scene.camera = view
scene.render.engine = 'CYCLES'; cycles = scene.cycles; cycles.samples, cycles.use_denoising, cycles.denoiser, cycles.max_bounces = ask.samples, True, 'OPENIMAGEDENOISE', 6
drivers = bpy.context.preferences.addons['cycles'].preferences
try: drivers.compute_device_type = 'METAL'; drivers.get_devices(); cycles.device = 'GPU'
except TypeError: pass  # no graphics card that Blender knows: it takes longer
for one in drivers.devices: one.use = one.type != 'CPU'
scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage, scene.render.filepath = W, H, 100, ask.out
scene.view_settings.view_transform, scene.view_settings.exposure = 'Standard', LIGHT['exposure']
bpy.ops.render.render(write_still=True)
def spot(x, y, z=None):
    p = world_to_camera_view(scene, view, mathutils.Vector((x, y, float(ground(np.array([x]), np.array([y]))[0]) if z is None else z))); return [round(100 * p.x, 2), round(100 * (1 - p.y), 2)]
print('SPOTS', json.dumps(dict(prints=[spot(x, y) for x, y, *_ in PRINTS], poles=[spot(x, y) for x, y in POLES], tops=[spot(x, y, 3.0) for x, y in POLES])))
