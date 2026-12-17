"""
Bakes the full lighting of an interior (Cycles), the way games bake lightmaps:
every light fitting in the room, bounced off every surface in its own colour,
with the soft shadows under doors, frames and furniture.

Input: the room as the site draws it, dumped from the page (components/story/
bakedAO.ts, dumpRoomLight): receivers by id, occluders grouped by the colour
light bounces off them in, and emitters (the light fittings) with a strength.
Output: <name>-light.png, one atlas holding the square root of the light that
leaves a white surface (more precision in the dark), normalised by `scale`; and
<name>-light.json: { scale, uv: { id: [u, v per triangle corner, in the site's
own vertex order] } }.

  blender -b --factory-startup --python tools/blender/room_light.py -- room.json out_dir name [size] [samples] [exposure]
"""
import bpy, bmesh, json, math, os, sys
import numpy as np

args = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT, NAME = args[0], os.path.abspath(args[1]), args[2]  # absolute: Blender saves images relative to its own folder
SIZE = int(args[3]) if len(args) > 3 else 2048
SAMPLES = int(args[4]) if len(args) > 4 else 256
EXPOSURE = float(args[5]) if len(args) > 5 else 1.0  # multiplies every emitter's strength
os.makedirs(OUT, exist_ok=True)

room = json.load(open(SRC))
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = SAMPLES
sc.cycles.max_bounces = 6
sc.cycles.diffuse_bounces = 4
sc.cycles.glossy_bounces = 0
sc.cycles.transmission_bounces = 0
sc.cycles.caustics_reflective = False
sc.cycles.caustics_refractive = False
# an interior: no sky
w = bpy.data.worlds.new("w")
w.use_nodes = True
w.node_tree.nodes["Background"].inputs[1].default_value = 0.0
sc.world = w

img = bpy.data.images.new(f"{NAME}Light", SIZE, SIZE, alpha=False, float_buffer=True)


def diffuse(name, albedo, bake_target=False):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*albedo[:3], 1)
    b.inputs["Roughness"].default_value = 1.0
    b.inputs["Specular IOR Level"].default_value = 0.0
    if bake_target:
        t = m.node_tree.nodes.new("ShaderNodeTexImage")
        t.image = img
        m.node_tree.nodes.active = t
    return m


def emission(name, color, power):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.remove(nt.nodes["Principled BSDF"])
    e = nt.nodes.new("ShaderNodeEmission")
    e.inputs["Color"].default_value = (*color[:3], 1)
    e.inputs["Strength"].default_value = power * EXPOSURE
    nt.links.new(e.outputs["Emission"], nt.nodes["Material Output"].inputs["Surface"])
    return m


def to_blender(x, y, z):
    return (x, -z, y)  # three.js is y-up; Blender z-up


def corners(p, t):
    return [to_blender(p[t * 9 + k * 3], p[t * 9 + k * 3 + 1], p[t * 9 + k * 3 + 2]) for k in range(3)]


def soup(name, p, mat):
    me = bpy.data.meshes.new(name)
    verts = [to_blender(p[i], p[i + 1], p[i + 2]) for i in range(0, len(p), 3)]
    me.from_pydata(verts, [], [(i, i + 1, i + 2) for i in range(0, len(verts), 3)])
    o = bpy.data.objects.new(name, me)
    sc.collection.objects.link(o)
    o.data.materials.append(mat)
    return o


receivers = []
for r in room["receivers"]:
    p = r["pos"]
    bm = bmesh.new()
    orig = bm.faces.layers.int.new("orig")
    for t in range(len(p) // 9):
        vs = [bm.verts.new(c) for c in corners(p, t)]
        try:
            bm.faces.new(vs)[orig] = t
        except ValueError:
            pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    me = bpy.data.meshes.new(r["id"])
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(r["id"], me)
    sc.collection.objects.link(o)
    o.data.materials.append(diffuse("r_" + r["id"], r["albedo"], bake_target=True))
    receivers.append((o, r))

for i, g in enumerate(room["occluders"]):
    soup(f"occ{i}", g["pos"], diffuse(f"occ{i}", g["albedo"]))
for i, e in enumerate(room["emitters"]):
    soup(f"emit{i}", e["pos"], emission(f"emit{i}", e["color"], e["power"]))
print("RECEIVERS", len(receivers), "OCCLUDER GROUPS", len(room["occluders"]), "EMITTERS", len(room["emitters"]))

# one shared atlas for every receiving surface, uniform texel density
bpy.ops.object.select_all(action="DESELECT")
for o, _ in receivers:
    o.select_set(True)
bpy.context.view_layer.objects.active = receivers[0][0]
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, area_weight=0.0, scale_to_bounds=False)
bpy.ops.uv.pack_islands(margin=0.004, rotate=True)
bpy.ops.object.mode_set(mode="OBJECT")
print("UNWRAPPED")

# the light arriving at each surface, as it leaves a white one (no surface colour)
sc.render.bake.use_pass_direct = True
sc.render.bake.use_pass_indirect = True
sc.render.bake.use_pass_color = False
sc.render.bake.margin = 8
sc.render.bake.margin_type = "EXTEND"
bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, target="IMAGE_TEXTURES", margin=8, use_clear=True)
a = np.array(img.pixels[:], dtype=np.float32).reshape(SIZE, SIZE, 4)[..., :3]
lum = a.max(axis=-1)
lit = lum[lum > 1e-5]
# normalise to a bright but not peak level (the lights' own hot spots may clip)
scale = float(np.percentile(lit, 99.6)) if lit.size else 1.0
enc = np.sqrt(np.clip(a / scale, 0, 1))
print("BAKED mean", np.round(a.mean((0, 1)), 4), "scale", round(scale, 4))

out = bpy.data.images.new(f"{NAME}LightOut", SIZE, SIZE, alpha=False)
out.colorspace_settings.name = "Non-Color"
out.pixels[:] = np.concatenate([enc, np.ones_like(enc[..., :1])], axis=-1).reshape(-1)
out.filepath_raw = os.path.join(OUT, f"{NAME}-light.png")
out.file_format = "PNG"
out.save()

# UVs back out, per receiver, in the site's triangle-corner order (matched by position)
uvs = {}
for o, r in receivers:
    p = r["pos"]
    uv = [0.0] * ((len(p) // 3) * 2)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    orig = bm.faces.layers.int.get("orig")
    uvl = bm.loops.layers.uv.active
    for f in bm.faces:
        t = f[orig]
        cs = corners(p, t)
        for loop in f.loops:
            co = loop.vert.co
            k = min(range(3), key=lambda q: (co.x - cs[q][0]) ** 2 + (co.y - cs[q][1]) ** 2 + (co.z - cs[q][2]) ** 2)
            u, v = loop[uvl].uv
            uv[(t * 3 + k) * 2] = round(u, 5)
            uv[(t * 3 + k) * 2 + 1] = round(v, 5)
    bm.free()
    uvs[r["id"]] = uv
json.dump({"scale": round(scale, 5), "uv": uvs}, open(os.path.join(OUT, f"{NAME}-light.json"), "w"))
print("ALL_DONE", len(uvs))
