"""
Bakes ambient occlusion for a whole interior (Cycles), the way games bake it.

Input: the room's exact triangles as the site draws them, dumped from the page
(see components/story/bakedAO.ts, dumpRoom): surfaces that receive the bake,
by id, and every other solid thing in the room as occluders.
Output: <name>-ao.png (one shared atlas, uniform texel density) and
<name>-ao.json (per receiver, a UV pair for every triangle corner, in the
site's own vertex order).

  blender -b --factory-startup --python tools/blender/room_ao.py -- room.json out_dir name [size] [samples] [distance]
"""
import bpy, bmesh, json, math, os, sys

args = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT, NAME = args[0], args[1], args[2]
SIZE = int(args[3]) if len(args) > 3 else 2048
SAMPLES = int(args[4]) if len(args) > 4 else 128
DIST = float(args[5]) if len(args) > 5 else 4.0
os.makedirs(OUT, exist_ok=True)

room = json.load(open(SRC))
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = SAMPLES
w = bpy.data.worlds.new("w")
sc.world = w
w.light_settings.distance = DIST  # how far occlusion reaches (metres)

img = bpy.data.images.new(f"{NAME}AO", SIZE, SIZE, alpha=False, float_buffer=False)
bake_mat = bpy.data.materials.new("bake")
bake_mat.use_nodes = True
node = bake_mat.node_tree.nodes.new("ShaderNodeTexImage")
node.image = img
bake_mat.node_tree.nodes.active = node
plain = bpy.data.materials.new("plain")


def to_blender(x, y, z):
    # three.js is y-up; Blender is z-up
    return (x, -z, y)


def corners(p, t):
    return [to_blender(p[t * 9 + k * 3], p[t * 9 + k * 3 + 1], p[t * 9 + k * 3 + 2]) for k in range(3)]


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
    # weld, so each flat surface unwraps as one island instead of loose triangles
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    me = bpy.data.meshes.new(r["id"])
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(r["id"], me)
    sc.collection.objects.link(o)
    o.data.materials.append(bake_mat)
    receivers.append((o, r))

# everything else in the room, as one occluder
p = room["occluders"]
me = bpy.data.meshes.new("occluders")
verts = [to_blender(p[i], p[i + 1], p[i + 2]) for i in range(0, len(p), 3)]
me.from_pydata(verts, [], [(i, i + 1, i + 2) for i in range(0, len(verts), 3)])
occ = bpy.data.objects.new("occluders", me)
sc.collection.objects.link(occ)
occ.data.materials.append(plain)
print("RECEIVERS", len(receivers), "OCCLUDER TRIS", len(verts) // 3)

# one shared atlas for every receiving surface, uniform texel density
bpy.ops.object.select_all(action="DESELECT")
for o, _ in receivers:
    o.select_set(True)
bpy.context.view_layer.objects.active = receivers[0][0]
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, area_weight=0.0, scale_to_bounds=False)
bpy.ops.uv.pack_islands(margin=0.003, rotate=True)
bpy.ops.object.mode_set(mode="OBJECT")
print("UNWRAPPED")

sc.cycles.bake_type = "AO"
sc.render.bake.margin = 8
bpy.ops.object.bake(type="AO", target="IMAGE_TEXTURES", margin=8, use_clear=True)
img.filepath_raw = os.path.join(OUT, f"{NAME}-ao.png")
img.file_format = "PNG"
img.save()
print("BAKED", img.filepath_raw)

# UVs back out, per receiver, in the site's triangle-corner order (matched by position)
out = {}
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
    out[r["id"]] = uv
json.dump(out, open(os.path.join(OUT, f"{NAME}-ao.json"), "w"))
print("ALL_DONE", len(out))
