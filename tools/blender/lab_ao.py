"""
Bakes ambient occlusion for the lab building (the hero's brutalist block).

Input: the exact box geometry the site builds (dumped from the page with
?dumplab, see Desert.tsx), so the bake lines up with what's drawn.
Output: lab-ao.png (one shared atlas) and lab-ao.json (per box, a UV pair for
every triangle corner, in the site's own vertex order).

  blender -b --factory-startup --python tools/blender/lab_ao.py -- boxes.json out_dir [size] [samples]
"""
import bpy, bmesh, json, math, os, sys

args = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT = args[0], args[1]
SIZE = int(args[2]) if len(args) > 2 else 2048
SAMPLES = int(args[3]) if len(args) > 3 else 96
os.makedirs(OUT, exist_ok=True)

boxes = json.load(open(SRC))
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = SAMPLES
w = bpy.data.worlds.new("w")
sc.world = w
w.light_settings.distance = 7.0  # how far occlusion reaches (metres)

img = bpy.data.images.new("LabAO", SIZE, SIZE, alpha=False, float_buffer=False)
bake_mat = bpy.data.materials.new("bake")
bake_mat.use_nodes = True
node = bake_mat.node_tree.nodes.new("ShaderNodeTexImage")
node.image = img
bake_mat.node_tree.nodes.active = node
plain = bpy.data.materials.new("plain")


def to_blender(x, y, z):
    # three.js is y-up; Blender is z-up
    return (x, -z, y)


objs = []
for i, b in enumerate(boxes):
    cx, cy, cz = b["c"]
    p = b["pos"]
    bm = bmesh.new()
    orig = bm.faces.layers.int.new("orig")
    for t in range(len(p) // 9):
        vs = []
        for k in range(3):
            j = t * 9 + k * 3
            vs.append(bm.verts.new(to_blender(p[j] + cx, p[j + 1] + cy, p[j + 2] + cz)))
        try:
            f = bm.faces.new(vs)
            f[orig] = t
        except ValueError:
            pass
    # weld, so each flat side unwraps as one island instead of loose triangles
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    me = bpy.data.meshes.new(f"box{i}")
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(f"box{i}", me)
    sc.collection.objects.link(o)
    o["k"] = b["k"]
    o["i"] = i
    objs.append(o)

concrete = [o for o in objs if o["k"] in ("c", "l")]
for o in objs:
    o.data.materials.append(bake_mat if o in concrete else plain)

# the ground the building stands on (it darkens the foot of every wall)
bpy.ops.mesh.primitive_plane_add(size=600, location=(0, 0, 0))
ground = bpy.context.active_object
ground.data.materials.append(plain)

# one shared atlas for every concrete surface, uniform texel density
bpy.ops.object.select_all(action="DESELECT")
for o in concrete:
    o.select_set(True)
bpy.context.view_layer.objects.active = concrete[0]
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, area_weight=0.0, scale_to_bounds=False)
bpy.ops.uv.pack_islands(margin=0.004, rotate=True)
bpy.ops.object.mode_set(mode="OBJECT")
print("UNWRAPPED", len(concrete))

sc.cycles.bake_type = "AO"
sc.render.bake.margin = 6
bpy.ops.object.bake(type="AO", target="IMAGE_TEXTURES", margin=6, use_clear=True)
img.filepath_raw = os.path.join(OUT, "lab-ao.png")
img.file_format = "PNG"
img.save()
print("BAKED", img.filepath_raw)

# UVs back out, per box, in the site's triangle-corner order (matched by position)
out = {}
for o in concrete:
    i = o["i"]
    p = boxes[i]["pos"]
    cx, cy, cz = boxes[i]["c"]
    n = len(p) // 3
    uv = [0.0] * (n * 2)
    me = o.data
    lay = me.uv_layers.active.data
    bm = bmesh.new()
    bm.from_mesh(me)
    orig = bm.faces.layers.int.get("orig")
    uvl = bm.loops.layers.uv.active
    for f in bm.faces:
        t = f[orig]
        corners = [to_blender(p[t * 9 + k * 3] + cx, p[t * 9 + k * 3 + 1] + cy, p[t * 9 + k * 3 + 2] + cz) for k in range(3)]
        for loop in f.loops:
            co = loop.vert.co
            k = min(range(3), key=lambda q: (co.x - corners[q][0]) ** 2 + (co.y - corners[q][1]) ** 2 + (co.z - corners[q][2]) ** 2)
            u, v = loop[uvl].uv
            uv[(t * 3 + k) * 2] = round(u, 5)
            uv[(t * 3 + k) * 2 + 1] = round(v, 5)
    bm.free()
    out[str(i)] = uv
json.dump(out, open(os.path.join(OUT, "lab-ao.json"), "w"))
print("ALL_DONE", len(out))
