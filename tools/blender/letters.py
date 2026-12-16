"""
The lab's name in solid letters, for the front of the big cantilever.

  blender -b --factory-startup --python tools/blender/letters.py -- out.glb "TOS LABS"

Letters are 1 unit tall (cap height), extruded and bevelled, standing on y = 0
in three.js terms, facing +z, centred on x = 0.
"""
import bpy, sys

args = sys.argv[sys.argv.index("--") + 1:]
OUT = args[0]
TEXT = args[1] if len(args) > 1 else "TOS LABS"

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.object.text_add(location=(0, 0, 0))
t = bpy.context.active_object
t.data.body = TEXT
t.data.align_x = "CENTER"
t.data.size = 1.38  # cap height ≈ 1 unit with the built-in font
t.data.space_character = 1.06
t.data.extrude = 0.09
t.data.bevel_depth = 0.018
t.data.bevel_resolution = 2
t.data.resolution_u = 10
bpy.ops.object.convert(target="MESH")
m = bpy.data.materials.new("Letters")
t.data.materials.clear()
t.data.materials.append(m)
# stand it up: Blender text lies in XY; face it towards -Y (three's +z), base on the ground
t.rotation_euler = (1.5707963, 0, 0)
bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
zmin = min(v.co.z for v in t.data.vertices)
for v in t.data.vertices:
    v.co.z -= zmin
for p in t.data.polygons:
    p.use_smooth = False
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=False, export_yup=True, export_texcoords=False, export_normals=True)
print("EXPORTED", OUT)
