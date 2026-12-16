"""
Rebuilds a real, textured model (CC-BY; see public/assets/CREDITS.md) as a
static prop for the site, keeping its own materials and textures: transforms
applied (mirrored imports included), the long side along +x (three.js), scaled
to its real length, sat on the ground and centred, an optional triangle budget,
and believable surface values where the source had none (a roughness of 0
would turn painted steel into a mirror). Exported as Draco GLB, WebP textures.

  blender -b --factory-startup --python tools/blender/prop_rebuild.py -- \
      src.gl(b|tf) out.glb length_m [--flip] [--side] [--tris N] [--rough 0.5] [--size 2048]

  --flip  turn it end for end (so the front is at +x)
  --side  mirror it across its long axis (so the other flank faces +z); only for
          models with no lettering, which would read backwards
"""
import bpy, math, sys
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT, LENGTH = argv[0], argv[1], float(argv[2])
opt = argv[3:]


def flag(name, default=None):
    if name in opt:
        i = opt.index(name)
        return opt[i + 1] if i + 1 < len(opt) and not opt[i + 1].startswith("--") else True
    return default


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
for o in meshes:
    o.data = o.data.copy()
bpy.ops.object.select_all(action="DESELECT")
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
# applying a mirrored (negative) scale also turns the faces back the right way out
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for o in list(bpy.context.scene.objects):
    if o.type != "MESH":
        bpy.data.objects.remove(o)
if len(meshes) > 1:
    bpy.ops.object.join()
obj = bpy.context.view_layer.objects.active
obj.name = "Prop"


def bounds():
    ws = [obj.matrix_world @ v.co for v in obj.data.vertices]
    return Vector(map(min, *ws)), Vector(map(max, *ws))


lo, hi = bounds()
R = Matrix.Identity(4)
if (hi - lo).y > (hi - lo).x:
    R = Matrix.Rotation(math.radians(-90), 4, "Z")
if flag("--flip"):
    R = Matrix.Rotation(math.pi, 4, "Z") @ R
if flag("--side"):
    # the other flank towards +z, keeping the front: a mirror across the long axis
    R = Matrix.Scale(-1, 4, Vector((0, 1, 0))) @ R
obj.data.transform(R)
if flag("--side"):
    obj.data.flip_normals()
lo, hi = bounds()
k = LENGTH / (hi.x - lo.x)
c = (lo + hi) / 2
obj.data.transform(Matrix.Scale(k, 4) @ Matrix.Translation(Vector((-c.x, -c.y, -lo.z))))
obj.data.update()
lo, hi = bounds()
print("SIZE", tuple(round(v, 3) for v in (hi - lo)))

tris = int(flag("--tris", "0"))
n = sum(len(p.vertices) - 2 for p in obj.data.polygons)
if tris and n > tris:
    mod = obj.modifiers.new("dec", "DECIMATE")
    mod.ratio = tris / n
    mod.delimit = {"UV", "SEAM"}
    bpy.ops.object.modifier_apply(modifier=mod.name)
print("TRIS", sum(len(p.vertices) - 2 for p in obj.data.polygons))

rough = float(flag("--rough", "0.5"))
size = int(flag("--size", "2048"))
for s in obj.material_slots:
    m = s.material
    if not m or not m.use_nodes:
        continue
    b = next((x for x in m.node_tree.nodes if x.type == "BSDF_PRINCIPLED"), None)
    if b and not b.inputs["Roughness"].is_linked and b.inputs["Roughness"].default_value < 0.05:
        b.inputs["Roughness"].default_value = rough
    for x in m.node_tree.nodes:
        if x.type == "TEX_IMAGE" and x.image and max(x.image.size) > size:
            x.image.scale(size, size)

bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    export_image_format="WEBP",
    export_image_quality=86,
    export_yup=True,
    export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=7,
    export_draco_position_quantization=14,
    export_draco_normal_quantization=10,
    export_draco_texcoord_quantization=12,
)
print("ALL_DONE", OUT)
