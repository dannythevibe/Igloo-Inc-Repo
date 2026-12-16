"""
The danfo: a real Toyota HiAce H100 (CC-BY, see public/assets/CREDITS.md;
the source mesh was reconstructed from photos of a real van), repainted as a
Lagos danfo: custard yellow with the two black bands, keeping all the grime,
dents and shading of the original texture.

  1. orient (+X forward), scale to the H100's 4.69 m, ground, centre
  2. masks from the shape itself, painted into vertex colours on the full mesh:
     body (yellow), window band (left as is), the two black bands
  3. the masks baked into the van's own texture layout (Cycles), then the
     texture repainted: white/grey paint -> yellow, blue -> black, bands -> black
  4. decimated to the budget (UVs kept), exported with the repainted texture

  blender -b --factory-startup --python tools/blender/danfo.py -- src.glb out_dir tris [--flip]
"""
import bpy, bmesh, colorsys, json, math, os, sys
import numpy as np
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT, TRIS = argv[0], argv[1], int(argv[2])
FLIP = "--flip" in argv
LENGTH = 4.69
os.makedirs(OUT, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
sc = bpy.context.scene
meshes = [o for o in sc.objects if o.type == "MESH"]
bpy.ops.object.select_all(action="DESELECT")
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.ops.object.join()
van = bpy.context.active_object
van.name = "Body"
me = van.data


def bounds():
    a = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get("co", a)
    a = a.reshape(-1, 3)
    return a.min(0), a.max(0)


lo, hi = bounds()
ext = hi - lo
R = Matrix.Identity(4)
if ext[1] > ext[0]:
    R = Matrix.Rotation(math.radians(-90), 4, "Z")
if FLIP:
    R = Matrix.Rotation(math.pi, 4, "Z") @ R
me.transform(R)
lo, hi = bounds()
k = LENGTH / (hi[0] - lo[0])
c = (lo + hi) / 2
me.transform(Matrix.Scale(k, 4) @ Matrix.Translation(Vector((-c[0], -c[1], -lo[2]))))
me.update()
lo, hi = bounds()
H = hi[2]
print("SIZE", np.round(hi - lo, 3))

# ── masks from the shape ──────────────────────────────────────────────────────
# R: paint it yellow   G: black band   B: window band (only near-grey white goes yellow)   A: inside
W2 = (hi[1] - lo[1]) / 2
col = me.color_attributes.new("mask", "FLOAT_COLOR", "CORNER")
bm = bmesh.new()
bm.from_mesh(me)
lay = bm.loops.layers.float_color["mask"]
belt = 0.565 * H  # bottom of the side windows
for f in bm.faces:
    cn = f.calc_center_median()
    n = f.normal
    z = cn.z / H
    side = abs(n.y) > 0.55
    front = n.x > 0.45
    roof = n.z > 0.75 and z > 0.85
    screen = front and z > 0.64 and cn.x > 1.6
    windows = (side and 0.605 < z < 0.86 and -2.0 < cn.x < 2.05) or (n.x < -0.6 and 0.6 < z < 0.86)
    low = z < 0.13  # bumpers, sills, tyres
    wheel = cn.z < 0.4 and min(abs(cn.x - 1.27), abs(cn.x + 1.3)) < 0.42 and abs(cn.y) > W2 - 0.35
    inside = abs(cn.y) < W2 - 0.12 and 0.12 < z < 0.9 and -2.0 < cn.x < 1.7 and not roof and abs(n.y) < 0.9
    paint = (not windows) and (not low or side) and not wheel and not inside
    band = side and (0.50 < z < 0.545 or 0.30 < z < 0.335) and -2.2 < cn.x < 2.15
    paint = paint and not screen
    # B: 1 = side/rear windows (frames get painted), 0.5 = windscreen (glass only)
    v = (1.0 if paint else 0.0, 1.0 if band else 0.0, 1.0 if windows and not inside else 0.5 if screen else 0.0, 1.0 if inside else 0.0)
    for l in f.loops:
        l[lay] = v
bm.to_mesh(me)
bm.free()

# ── bake the masks into the van's own UV layout ───────────────────────────────
mat = me.materials[0]
nt = mat.node_tree
tex_node = next(n for n in nt.nodes if n.type == "TEX_IMAGE")
src_img = tex_node.image
W, Hh = src_img.size
mask_img = bpy.data.images.new("mask", W, Hh, alpha=True, float_buffer=False)
out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
old = [l.from_socket for l in nt.links if l.to_socket == out.inputs["Surface"]]
attr = nt.nodes.new("ShaderNodeVertexColor")
attr.layer_name = "mask"
em = nt.nodes.new("ShaderNodeEmission")
nt.links.new(attr.outputs["Color"], em.inputs["Color"])
nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
bake_node = nt.nodes.new("ShaderNodeTexImage")
bake_node.image = mask_img
nt.nodes.active = bake_node
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = 1
sc.render.bake.margin = 4
bpy.ops.object.select_all(action="DESELECT")
van.select_set(True)
bpy.context.view_layer.objects.active = van
bpy.ops.object.bake(type="EMIT", margin=4)
nt.links.new(old[0], out.inputs["Surface"])
for n in (attr, em, bake_node):
    nt.nodes.remove(n)

# ── repaint ───────────────────────────────────────────────────────────────────
tex = np.array(src_img.pixels[:]).reshape(Hh, W, 4)
mask = np.array(mask_img.pixels[:]).reshape(Hh, W, 4)
rgb = tex[..., :3]
mx = rgb.max(-1)
mn = rgb.min(-1)
sat = np.where(mx > 1e-4, (mx - mn) / np.maximum(mx, 1e-4), 0)
lum = rgb @ np.array([0.2126, 0.7152, 0.0722])
paint, band, inner = mask[..., 0] > 0.5, mask[..., 1] > 0.5, mask[..., 3] > 0.5
win = mask[..., 2] > 0.75
screen = (mask[..., 2] > 0.25) & ~win
# hue of the blue livery
r_, g_, b_ = rgb[..., 0], rgb[..., 1], rgb[..., 2]
blue = (b_ > r_ * 1.35) & (b_ > g_ * 1.1) & (sat > 0.3)
whiteish = (sat < 0.22) & (lum > 0.28)
# shading of the original paint, kept: yellow scaled by how bright the white was there
ref = np.median(lum[paint & whiteish]) if np.any(paint & whiteish) else 0.7
shade = np.clip(lum / max(ref, 1e-3), 0.25, 1.25)[..., None]
YELLOW = np.array([0.93, 0.66, 0.02])  # linear-ish custard yellow (sRGB ~ #f6c21c after display)
BLACK = np.array([0.025, 0.025, 0.028])
new = rgb.copy()
# window band: frames and pillars are painted too; glass (bluish, or showing the cabin) is left alone
frame = win & (sat < 0.09) & (lum > 0.45)
to_yellow = (paint | frame) & whiteish & ~band
new[to_yellow] = (YELLOW * shade)[to_yellow]
# the cabin: worn dark seat fabric and trim, not paint
cabin = inner & ~to_yellow
new[cabin] = (np.array([0.11, 0.095, 0.085]) * np.clip(shade, 0.3, 1.6))[cabin]
# the windscreen: tinted glass with the sky's reflection kept faint
new[screen] = (rgb * 0.35 + np.array([0.03, 0.045, 0.055]) * 0.65)[screen]
to_black = (band | (paint & blue))
new[to_black] = (BLACK * np.clip(shade, 0.6, 1.4))[to_black]
tex[..., :3] = np.clip(new, 0, 1)
src_img.pixels[:] = tex.reshape(-1)
src_img.filepath_raw = os.path.join(OUT, "danfo_body.png")
src_img.file_format = "PNG"
src_img.save()
# the source image is packed in the GLB: point the material at the repainted file so the export carries it
tex_node.image = bpy.data.images.load(src_img.filepath_raw)
print("REPAINT yellow", int(to_yellow.sum()), "black", int(to_black.sum()), "of", W * Hh)

# roughness/metal: glossy enamel on the paint, duller elsewhere
orm = np.ones((Hh, W, 4))
orm[..., 1] = np.where(paint, 0.42, 0.75)
orm[..., 1] = np.where(win | screen, 0.1, orm[..., 1])
orm[..., 2] = 0.0
o_img = bpy.data.images.new("orm", W, Hh, alpha=True)
o_img.pixels[:] = orm.reshape(-1)
o_img.filepath_raw = os.path.join(OUT, "danfo_body_orm.png")
o_img.file_format = "PNG"
o_img.save()

# ── decimate (UVs kept) and export ────────────────────────────────────────────
me.color_attributes.remove(me.color_attributes["mask"])
n = sum(len(p.vertices) - 2 for p in me.polygons)
# TRIS 0: export at full detail (tools/blender/real_vehicle.py then bakes it onto a clean low-poly)
if TRIS and n > TRIS:
    mod = van.modifiers.new("dec", "DECIMATE")
    mod.ratio = TRIS / n
    mod.use_collapse_triangulate = True
    mod.delimit = {"UV", "SEAM"}  # keep the texture's seams: no torn islands
    bpy.ops.object.modifier_apply(modifier=mod.name)
print("TRIS", sum(len(p.vertices) - 2 for p in me.polygons))
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "danfo.glb"), export_format="GLB", use_selection=True, export_image_format="WEBP", export_image_quality=85, export_yup=True)
json.dump({"wheel": None, "size": [round(float(v), 3) for v in (hi - lo)]}, open(os.path.join(OUT, "danfo.json"), "w"))
print("ALL_DONE danfo")
