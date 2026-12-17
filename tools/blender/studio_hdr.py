"""
Builds a product-photography studio in Blender and renders it, from where the
subject would sit, as a 360° HDR environment (Cycles, equirectangular): the
light the TOS coin and the vault's steel reflect, the way a studio shoot is lit.

  - a large overhead softbox (hot in the middle, falling off to its edges)
  - two tall strip boxes either side, one warm, one cool
  - a thin rim strip behind, and a low fill bounced off the floor
  - a couple of small hard sources for sparkle
  - a dark cyclorama (floor curving into the wall) so reflections have shape

  blender -b --factory-startup --python tools/blender/studio_hdr.py -- out.hdr [width] [samples]
"""
import bpy, math, sys

a = sys.argv[sys.argv.index("--") + 1:]
OUT = a[0]
W = int(a[1]) if len(a) > 1 else 1024
SAMPLES = int(a[2]) if len(a) > 2 else 256

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = SAMPLES
sc.cycles.use_denoising = True
sc.render.resolution_x, sc.render.resolution_y = W, W // 2
sc.render.resolution_percentage = 100
sc.view_settings.view_transform = "Standard"
w = bpy.data.worlds.new("w")
w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = (0.004, 0.004, 0.005, 1)
sc.world = w


def emitter(name, size, loc, rot, color, strength, soft=True):
    """A rectangular light panel; `soft` gives it a softbox's falloff from a hot centre."""
    bpy.ops.mesh.primitive_plane_add(size=1, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = (size[0], size[1], 1)
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.remove(nt.nodes["Principled BSDF"])
    e = nt.nodes.new("ShaderNodeEmission")
    e.inputs["Color"].default_value = (*color, 1)
    if soft:
        # strength falls off from the centre: a diffusion panel lit from behind
        tc = nt.nodes.new("ShaderNodeTexCoord")
        g = nt.nodes.new("ShaderNodeTexGradient")
        g.gradient_type = "SPHERICAL"
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Location"].default_value = (0.5, 0.5, 0)
        nt.links.new(tc.outputs["Generated"], mp.inputs["Vector"])
        mp.vector_type = "TEXTURE"
        mp.inputs["Scale"].default_value = (2.0, 2.0, 1)
        nt.links.new(mp.outputs["Vector"], g.inputs["Vector"])
        mr = nt.nodes.new("ShaderNodeMapRange")
        mr.inputs["To Min"].default_value = strength * 0.55
        mr.inputs["To Max"].default_value = strength * 1.25
        nt.links.new(g.outputs["Fac"], mr.inputs["Value"])
        nt.links.new(mr.outputs["Result"], e.inputs["Strength"])
    else:
        e.inputs["Strength"].default_value = strength
    nt.links.new(e.outputs["Emission"], nt.nodes["Material Output"].inputs["Surface"])
    o.data.materials.append(m)
    return o


def diffuse(name, color, rough=0.6):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    return m


# the cyclorama: a floor that sweeps up into the back wall, deep charcoal
bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, -1.6))
floor = bpy.context.active_object
floor.data.materials.append(diffuse("floor", (0.03, 0.03, 0.032), 0.35))
bpy.ops.mesh.primitive_cylinder_add(radius=9, depth=12, location=(0, 0, 4.4), vertices=96)
wall = bpy.context.active_object
wall.data.materials.append(diffuse("wall", (0.018, 0.018, 0.02), 0.9))
# normals inward
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.flip_normals()
bpy.ops.object.mode_set(mode="OBJECT")

D = math.radians
# Blender is z-up; the subject sits at the origin, the viewer stands at -y looking +y
emitter("key_top", (3.6, 2.2), (0, 0.4, 3.2), (0, 0, 0), (1.0, 0.98, 0.95), 9.0)
emitter("strip_warm", (3.4, 0.7), (3.0, -0.6, 0.4), (0, D(90), D(-20)), (1.0, 0.86, 0.7), 7.0)
emitter("strip_cool", (3.4, 0.6), (-3.1, -0.2, 0.3), (0, D(-90), D(15)), (0.78, 0.86, 1.0), 5.0)
emitter("rim", (4.0, 0.25), (0, 3.6, 1.6), (D(80), 0, 0), (1.0, 1.0, 1.0), 6.0, soft=False)
emitter("fill_low", (3.0, 1.0), (0, -3.4, -1.2), (D(-70), 0, 0), (0.9, 0.92, 1.0), 1.2)
# small hard sources: the sparkle in a chrome edge
emitter("spark_a", (0.18, 0.18), (1.6, -2.4, 2.2), (D(-50), D(20), 0), (1.0, 1.0, 1.0), 60.0, soft=False)
emitter("spark_b", (0.12, 0.12), (-1.9, -2.1, 1.7), (D(-50), D(-25), 0), (1.0, 0.95, 0.88), 50.0, soft=False)

# the camera where the subject is, looking at the viewer's side (-y): three.js's equirect centre
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
sc.collection.objects.link(cam)
sc.camera = cam
cam.data.type = "PANO"
cam.data.panorama_type = "EQUIRECTANGULAR"
cam.location = (0, 0, 0)
cam.rotation_euler = (D(90), 0, 0)  # looking along +y with z up

sc.render.image_settings.file_format = "HDR"
sc.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print("STUDIO_DONE", OUT)
