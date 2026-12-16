"""
Denoises a baked atlas (a lightmap from room_light.py) with Blender's own
denoiser (OpenImageDenoise, through the compositor): a bake has far fewer
samples per texel than a render can afford, and the grain shows on flat walls.

  blender -b --factory-startup --python tools/blender/denoise_atlas.py -- in.png out.png
"""
import bpy, sys

a = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
img = bpy.data.images.load(a[0])
sc.render.resolution_x, sc.render.resolution_y = img.size
sc.render.resolution_percentage = 100
ng = bpy.data.node_groups.new("denoise", "CompositorNodeTree")
sc.compositing_node_group = ng
src = ng.nodes.new("CompositorNodeImage")
src.image = img
dn = ng.nodes.new("CompositorNodeDenoise")
out = ng.nodes.new("NodeGroupOutput")
ng.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
ng.links.new(src.outputs["Image"], dn.inputs["Image"])
ng.links.new(dn.outputs["Image"], out.inputs[0])
# the image round-trips unchanged apart from the denoise (sRGB in, sRGB out)
sc.view_settings.view_transform = "Standard"
sc.render.image_settings.file_format = "PNG"
sc.render.filepath = a[1]
bpy.ops.render.render(write_still=True)
print("DENOISED", a[1])
