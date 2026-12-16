"""
Turns a real, high-detail vehicle model (CC-BY, from Sketchfab via public
mirrors; see public/assets/CREDITS.md) into a game-ready asset for the site,
the way a games studio would:

  1. import, put the front along +X (three.js +x), scale to the real car's
     length, sit it on the ground, centre it
  2. a decimated copy to the triangle budget, with one fresh UV atlas
  3. bake the high-detail original onto it in Cycles: base colour, roughness,
     metalness, a paint mask (so traffic can repaint every car), ambient
     occlusion multiplied into the colour
  4. glass stays separate (own material, see-through); wheels are split out
     (one wheel, centred on its axle) so they can spin; their positions and
     radius go into <kind>.json
  5. export <kind>.glb with WebP textures

  blender -b --factory-startup --python tools/blender/real_vehicle.py -- \
      src.glb out_dir kind length_m tris [--paint REGEX] [--glass REGEX] [--flip] [--size 2048] [--list]
      [--wheel REGEX] [--glass-names-only] [--drop REGEX] [--wheel-corner fl|fr|rl|rr] [--ao] [--dumphi out.glb]

  After decimating, every face is turned to look out of the car (the site draws front faces only),
  and the wheel gets its own ambient occlusion so the dish behind the spokes reads as depth.
  SketchUp exports (every face doubled with a back-side copy): --drop the back-side material.
"""
import bpy, bmesh, json, math, os, re, sys
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT, KIND, LENGTH, TRIS = argv[0], argv[1], argv[2], float(argv[3]), int(argv[4])
opt = argv[5:]


def flag(name, default=None):
    if name in opt:
        i = opt.index(name)
        return opt[i + 1] if i + 1 < len(opt) and not opt[i + 1].startswith("--") else True
    return default


PAINT = re.compile(flag("--paint", r"paint|body|carpaint|exterior|coat"), re.I)
GLASS = re.compile(flag("--glass", r"glass|window|windshield|windscreen|glas"), re.I)
WHEEL = re.compile(flag("--wheel", r"wheel|tire|tyre|rim|rueda|felge|disk|brake|caliper"), re.I)
# paint that lives in a texture, not its own material: texels near this colour are paint
# (linear r,g,b and a tolerance, e.g. "1,0.73,0,0.3" for keke yellow)
PAINT_COLOR = [float(v) for v in flag("--paint-color", "").split(",")] if flag("--paint-color") else None
# materials to leave out entirely (a baked ground-shadow card, a showroom floor)
DROP = re.compile(flag("--drop", r"(?!)"), re.I)
SIZE = int(flag("--size", "2048"))
FLIP = bool(flag("--flip", False))
# only materials named as glass are glass (not every translucent one: tail-light and headlamp lenses keep their colour)
GLASS_NAMES_ONLY = bool(flag("--glass-names-only", False))
os.makedirs(OUT, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
sc = bpy.context.scene


def principled(m):
    if not m or not m.use_nodes:
        return None
    return next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)


def is_glass(m):
    if GLASS.search(m.name):
        return True
    if GLASS_NAMES_ONLY:
        return False
    b = principled(m)
    if b is None:
        return False
    a = b.inputs["Alpha"]
    t = b.inputs.get("Transmission Weight") or b.inputs.get("Transmission")
    return (not a.is_linked and a.default_value < 0.9) or (t is not None and not t.is_linked and t.default_value > 0.4)


# ── 1. one object per role, in world space ────────────────────────────────────
meshes = [o for o in sc.objects if o.type == "MESH"]
for o in meshes:
    o.data = o.data.copy()  # instanced meshes: make each its own before applying transforms
bpy.ops.object.select_all(action="DESELECT")
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

if flag("--list"):
    areas = {}
    for o in meshes:
        for p in o.data.polygons:
            if p.material_index < len(o.material_slots):
                m = o.material_slots[p.material_index].material
                if m:
                    areas[(m.name, o.name)] = areas.get((m.name, o.name), 0) + p.area
    for (mn, on), a in sorted(areas.items(), key=lambda kv: -kv[1])[:80]:
        m = bpy.data.materials[mn]
        b = principled(m)
        col = tuple(round(x, 2) for x in b.inputs["Base Color"].default_value[:3]) if b else None
        print(f"LIST area={a:8.3f} mat={mn!r} obj={on!r} glass={is_glass(m)} paint={bool(PAINT.search(mn))} wheel={bool(WHEEL.search(on) or WHEEL.search(mn))} col={col}")
    sys.exit(0)

def invisible(m):
    """Materials drawn fully see-through (SketchUp's edge lines come through as these)."""
    b = principled(m)
    return b is not None and not b.inputs["Alpha"].is_linked and b.inputs["Alpha"].default_value < 0.05


# split every mesh by role: glass / wheel / body (and nothing at all, for the invisible)
roles = {"glass": [], "wheel": [], "body": [], "none": []}
for o in meshes:
    names = [s.material.name if s.material else "" for s in o.material_slots]
    wheel_obj = bool(WHEEL.search(o.name))
    bm = bmesh.new()
    bm.from_mesh(o.data)
    parts = {"glass": [], "wheel": [], "body": [], "none": []}
    for f in bm.faces:
        mn = names[f.material_index] if f.material_index < len(names) else ""
        m = bpy.data.materials.get(mn)
        r = "none" if (m and (invisible(m) or DROP.search(mn))) else "glass" if (m and is_glass(m)) else "wheel" if (wheel_obj or WHEEL.search(mn)) else "body"
        parts[r].append(f.index)
    bm.free()
    for r, idx in parts.items():
        if not idx or r == "none":
            continue
        c = o.copy()
        c.data = o.data.copy()
        sc.collection.objects.link(c)
        bm = bmesh.new()
        bm.from_mesh(c.data)
        keep = set(idx)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index not in keep], context="FACES")
        bm.to_mesh(c.data)
        bm.free()
        roles[r].append(c)
    bpy.data.objects.remove(o)


def join(objs, name):
    if not objs:
        return None
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    return o


hi = join(roles["body"], "hi")
glass = join(roles["glass"], "glass")
wheels = join(roles["wheel"], "wheels")
everything = [o for o in (hi, glass, wheels) if o]

# ── 2. orientation, scale, ground ─────────────────────────────────────────────
def bounds(objs):
    lo, hi_ = Vector((1e9,) * 3), Vector((-1e9,) * 3)
    for o in objs:
        for v in o.data.vertices:
            w = o.matrix_world @ v.co
            lo = Vector(map(min, lo, w))
            hi_ = Vector(map(max, hi_, w))
    return lo, hi_


lo, up = bounds(everything)
ext = up - lo
R = Matrix.Identity(4)
if ext.y > ext.x:  # long axis along Blender Y: turn it onto X
    R = Matrix.Rotation(math.radians(-90), 4, "Z")
if FLIP:
    R = Matrix.Rotation(math.pi, 4, "Z") @ R
for o in everything:
    o.data.transform(R)
lo, up = bounds(everything)
k = LENGTH / (up.x - lo.x)
c = (lo + up) / 2
T = Matrix.Scale(k, 4) @ Matrix.Translation(Vector((-c.x, -c.y, -lo.z)))
for o in everything:
    o.data.transform(T)
    o.data.update()
lo, up = bounds(everything)
print("SIZE", tuple(round(v, 3) for v in (up - lo)))

# ── 3. wheels: find the four, keep one centred on its axle ────────────────────
def loose_parts(bm):
    """Connected pieces of a mesh, as lists of faces."""
    seen = set()
    parts = []
    for f in bm.faces:
        if f.index in seen:
            continue
        stack, part = [f], []
        seen.add(f.index)
        while stack:
            g = stack.pop()
            part.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in seen:
                        seen.add(h.index)
                        stack.append(h)
        parts.append(part)
    return parts


def detect_wheels(obj):
    """No wheel objects by name: find the tyres (round, upright, at ground level, near the four
    corners) and take every loose part nested inside them (rims, discs, nuts) as wheel."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    parts = loose_parts(bm)
    boxes = []
    for p in parts:
        vs = {v for f in p for v in f.verts}
        a = np.array([[v.co.x, v.co.y, v.co.z] for v in vs])
        boxes.append((a.min(0), a.max(0)))
    tyres = []
    for (lo_, hi_) in boxes:
        e = hi_ - lo_
        if lo_[2] < 0.06 and 0.45 < e[2] < 0.95 and abs(e[0] - e[2]) < 0.12 and e[1] < 0.45 and abs((lo_[0] + hi_[0]) / 2) > 0.6:
            tyres.append((lo_ - 0.02, hi_ + 0.02))
    if len(tyres) < 4:
        bm.free()
        print("WHEEL DETECT: found", len(tyres), "tyres")
        return None
    wheel_faces = []
    for p, (lo_, hi_) in zip(parts, boxes):
        if any(np.all(lo_ >= t0) and np.all(hi_ <= t1) for t0, t1 in tyres):
            wheel_faces.extend(f.index for f in p)
    bm.free()
    if not wheel_faces:
        return None
    w = obj.copy()
    w.data = obj.data.copy()
    sc.collection.objects.link(w)
    keep = set(wheel_faces)
    for o, inside in ((w, True), (obj, False)):
        b = bmesh.new()
        b.from_mesh(o.data)
        b.faces.ensure_lookup_table()
        bmesh.ops.delete(b, geom=[f for f in b.faces if (f.index in keep) != inside], context="FACES")
        b.to_mesh(o.data)
        b.free()
    w.name = "wheels"
    print("WHEEL DETECT:", len(tyres), "tyres,", len(wheel_faces), "faces")
    return w


if not wheels:
    wheels = detect_wheels(hi)
wheel_info = None
if wheels:
    bm = bmesh.new()
    bm.from_mesh(wheels.data)
    bm.verts.ensure_lookup_table()
    groups = {}
    for v in bm.verts:
        q = (v.co.x > 0, v.co.y > 0)
        groups.setdefault(q, []).append(v.co.copy())
    bm.free()
    axles = {}
    for q, pts in groups.items():
        a = np.array([[p.x, p.y, p.z] for p in pts])
        lo_, hi_ = a.min(0), a.max(0)
        axles[q] = ((lo_ + hi_) / 2, (hi_[2] - lo_[2]) / 2)
    if len(axles) == 4:
        r = float(np.median([v[1] for v in axles.values()]))
        # three.js: x forward, y up, z = -Blender y
        pos = [[round(float(cn[0]), 3), round(r, 3), round(float(-cn[1]), 3)] for cn, _ in axles.values()]
        wheel_info = {"r": round(r, 3), "at": pos}
        # keep one wheel, centred on its axle, as a left-hand one (Blender y > 0 is three -z: the left
        # side), outer face to +y. Normally the front-left; some models copy one wheel to all four
        # corners without mirroring it, so half of them face the brakes outward: --wheel-corner picks
        # one that faces out (fl fr rl rr), and a right-hand one is turned round to the left
        corner = flag("--wheel-corner", "fl")
        q = (corner[0] == "f", corner[1] == "l")
        fl = axles[q][0]
        bm = bmesh.new()
        bm.from_mesh(wheels.data)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not ((v.co.x > 0) == q[0] and (v.co.y > 0) == q[1])], context="VERTS")
        bmesh.ops.translate(bm, verts=bm.verts, vec=Vector((-fl[0], -fl[1], -fl[2])))
        if not q[1]:
            bmesh.ops.rotate(bm, verts=bm.verts, cent=Vector(), matrix=Matrix.Rotation(math.pi, 3, "Z"))
        bm.to_mesh(wheels.data)
        bm.free()
        print("WHEELS", wheel_info)
    else:
        print("WHEELS not four groups", len(axles), "- leaving them on the body")
        hi = join([hi, wheels], "hi")
        wheels = None

# paint panels are often modelled as a skin coincident with the body shell: lift them a few
# millimetres so the bake's rays always meet the paint first (no camouflage of shell and paint)
def lift_paint(obj, d=0.003):
    names = [sl.material.name if sl.material else "" for sl in obj.material_slots]
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    move = {}
    for f in bm.faces:
        if f.material_index < len(names) and PAINT.search(names[f.material_index]):
            for v in f.verts:
                move[v.index] = v
    bm.normal_update()
    for v in move.values():
        v.co += v.normal * d
    bm.to_mesh(obj.data)
    bm.free()
    print("LIFTED paint verts", len(move))


def drop_transparent(obj):
    """Faces whose material is see-through there (alpha from a texture, sampled at the face) carry
    nothing to bake and would hide what's under them from the bake's rays: remove them."""
    alpha_imgs = {}
    for i, sl in enumerate(obj.material_slots):
        b = principled(sl.material)
        if b is None or not b.inputs["Alpha"].is_linked:
            continue
        n = b.inputs["Alpha"].links[0].from_node
        if n.type == "TEX_IMAGE" and n.image and n.image.size[0] > 0:
            w, h = n.image.size
            alpha_imgs[i] = (np.array(n.image.pixels[:]).reshape(h, w, 4)[..., 3], w, h)
    if not alpha_imgs:
        return
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    uvl = bm.loops.layers.uv.active
    gone = []
    for f in bm.faces:
        a = alpha_imgs.get(f.material_index)
        if a is None or uvl is None:
            continue
        img, w, h = a
        u = sum(l[uvl].uv.x for l in f.loops) / len(f.loops)
        v = sum(l[uvl].uv.y for l in f.loops) / len(f.loops)
        if img[int((v % 1) * (h - 1)), int((u % 1) * (w - 1))] < 0.5:
            gone.append(f)
    bmesh.ops.delete(bm, geom=gone, context="FACES")
    bm.to_mesh(obj.data)
    bm.free()
    print("DROPPED transparent faces", len(gone))


def drop_under_paint(obj, reach=0.03):
    """Body shells modelled under the paint skin: a face with paint just above it (along its
    normal) can never be seen, and once decimated it would show through the paint. Remove it."""
    names = [sl.material.name if sl.material else "" for sl in obj.material_slots]
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    paint = [f for f in bm.faces if f.material_index < len(names) and PAINT.search(names[f.material_index])]
    if not paint:
        bm.free()
        return
    verts = [v.co.copy() for v in bm.verts]
    tree = BVHTree.FromPolygons(verts, [[v.index for v in f.verts] for f in paint])
    gone = []
    for f in bm.faces:
        if f.material_index < len(names) and PAINT.search(names[f.material_index]):
            continue
        c = f.calc_center_median()
        hit = tree.ray_cast(c + f.normal * 1e-4, f.normal, reach)
        if hit[0] is not None:
            gone.append(f)
    bmesh.ops.delete(bm, geom=gone, context="FACES")
    bm.to_mesh(obj.data)
    bm.free()
    print("DROPPED under-paint faces", len(gone))


if flag("--dumphi"):
    bpy.ops.object.select_all(action="DESELECT")
    hi.select_set(True)
    bpy.ops.export_scene.gltf(filepath=flag("--dumphi"), export_format="GLB", use_selection=True)
    if wheels:
        bpy.ops.object.select_all(action="DESELECT")
        wheels.select_set(True)
        bpy.ops.export_scene.gltf(filepath=flag("--dumphi").replace(".glb", "_wheel.glb"), export_format="GLB", use_selection=True)
    sys.exit(0)

# body clean-up, after the wheels are out (their rims are often textured discs with see-through
# gaps, which the transparency pass would otherwise delete)
drop_transparent(hi)
drop_under_paint(hi)
lift_paint(hi)

# ── 4. the low-poly copy, one atlas ───────────────────────────────────────────
def orient_outward(obj):
    """Welding and decimating a model of mixed winding leaves faces pointing into the car; the site
    draws front faces only, so those show as holes (a door panel you can see the seats through).
    Each face looks out along both of its sides: it faces whichever side escapes the car. A sheet
    that escapes both ways (a single-skin panel) faces away from the car's middle; faces that
    can't see out either way (cabin, seats) are left as modelled."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    tree = BVHTree.FromBMesh(bm)
    lo_, hi_ = bounds([obj])
    mid = (lo_ + hi_) / 2
    half = (hi_ - lo_) / 2
    flip, sheet = [], 0
    for f in bm.faces:
        n = f.normal
        if n.length < 0.5:
            continue
        c = f.calc_center_median()
        t = n.orthogonal().normalized()
        b = n.cross(t)
        out_ = in_ = 0
        for k in range(6):
            d = n if k == 0 else (n + 0.8 * (t * math.cos(k * 1.2566) + b * math.sin(k * 1.2566))).normalized()
            out_ += tree.ray_cast(c + n * 1e-3, d, 30)[0] is None
            in_ += tree.ray_cast(c - n * 1e-3, -d, 30)[0] is None
        if in_ - out_ >= 2:
            flip.append(f)
        elif out_ >= 4 and in_ >= 4:
            sheet += 1
            r = c - mid
            g = Vector((r.x / half.x ** 2, r.y / half.y ** 2, r.z / half.z ** 2))  # ellipsoid outward
            if n.dot(g) < 0:
                flip.append(f)
    bmesh.ops.reverse_faces(bm, faces=flip)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    print("ORIENTED", obj.name, "flipped", len(flip), "of", len(obj.data.polygons), "single sheets", sheet)


def lowpoly(src, name, budget):
    lo_ = src.copy()
    lo_.data = src.data.copy()
    lo_.name = name
    sc.collection.objects.link(lo_)
    # glTF imports split vertices at every seam: weld, so the surface decimates as one skin
    # and unwraps into large islands instead of thousands of loose triangles
    bm = bmesh.new()
    bm.from_mesh(lo_.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0008)
    # welding pieces of mixed winding leaves some faces pointing inward; the bake casts from
    # a cage pushed out along the normals, so those would bake the cabin instead of the paint
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(lo_.data)
    bm.free()
    n = sum(len(p.vertices) - 2 for p in lo_.data.polygons)
    if n > budget:
        mod = lo_.modifiers.new("dec", "DECIMATE")
        mod.ratio = budget / n
        mod.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = lo_
        bpy.ops.object.modifier_apply(modifier=mod.name)
    orient_outward(lo_)
    for u in list(lo_.data.uv_layers):
        lo_.data.uv_layers.remove(u)
    lo_.data.uv_layers.new(name="atlas")
    bpy.ops.object.select_all(action="DESELECT")
    lo_.select_set(True)
    bpy.context.view_layer.objects.active = lo_
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(70), island_margin=0.002, area_weight=1.0)
    bpy.ops.uv.pack_islands(margin=0.002, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")
    lo_.data.materials.clear()
    # decimation smooths across the creases: shade by angle so panel lines stay crisp
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(32))
    print("LOWPOLY", name, sum(len(p.vertices) - 2 for p in lo_.data.polygons))
    return lo_


# one wheel, drawn instanced four times per car: keep it at full detail (spokes survive)
lo_body = lowpoly(hi, "Body", TRIS)
lo_wheel = lowpoly(wheels, "Wheel", 16000) if wheels else None

# ── 5. bake the original onto the low-poly ────────────────────────────────────
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.render.bake.use_selected_to_active = True
sc.render.bake.cage_extrusion = 0.03
sc.render.bake.max_ray_distance = 0.15
sc.render.bake.margin = 10
sc.render.bake.margin_type = "EXTEND"

hi_mats = {s.material for o in ([hi] + ([wheels] if wheels else [])) for s in o.material_slots if s.material}


def target(lo_, label, size):
    img = bpy.data.images.new(f"{lo_.name}_{label}", size, size, alpha=False, float_buffer=False)
    m = bpy.data.materials.new(f"bake_{lo_.name}")
    m.use_nodes = True
    t = m.node_tree.nodes.new("ShaderNodeTexImage")
    t.image = img
    m.node_tree.nodes.active = t
    lo_.data.materials.clear()
    lo_.data.materials.append(m)
    return img


def bake(src, lo_, kind, size, label, **kw):
    img = target(lo_, label, size)
    bpy.ops.object.select_all(action="DESELECT")
    src.select_set(True)
    lo_.select_set(True)
    bpy.context.view_layer.objects.active = lo_
    bpy.ops.object.bake(type=kind, **kw)
    a = np.array(img.pixels[:]).reshape(size, size, 4)
    print("BAKE", lo_.name, label, "mean", np.round(a[..., :3].mean((0, 1)), 3))
    return a


def emit_override(value_of):
    """Point every source material's output at an emission of a per-material value (for masks)."""
    saved = []
    for m in hi_mats:
        nt = m.node_tree
        out = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"), None)
        if out is None:
            continue
        old = [l.from_socket for l in nt.links if l.to_socket == out.inputs["Surface"]]
        e = nt.nodes.new("ShaderNodeEmission")
        v = value_of(m)
        if isinstance(v, (int, float)):
            e.inputs["Color"].default_value = (v, v, v, 1)
        elif isinstance(v, tuple):
            e.inputs["Color"].default_value = v
        else:
            nt.links.new(v, e.inputs["Color"])
        nt.links.new(e.outputs["Emission"], out.inputs["Surface"])
        saved.append((m, out, old, e))
    return saved


def emit_restore(saved):
    for m, out, old, e in saved:
        nt = m.node_tree
        if old:
            nt.links.new(old[0], out.inputs["Surface"])
        nt.nodes.remove(e)


def metal_of(m):
    b = principled(m)
    if b is None:
        return 0.0
    s = b.inputs["Metallic"]
    return s.links[0].from_socket if s.is_linked else float(s.default_value)


def texture_paint(m):
    """For --paint-color: (paint mask, base colour with the paint turned white) as shader sockets, or None."""
    b = principled(m)
    if not PAINT_COLOR or b is None or not b.inputs["Base Color"].is_linked or is_glass(m):
        return None
    nt = m.node_tree
    col = b.inputs["Base Color"].links[0].from_socket
    d = nt.nodes.new("ShaderNodeVectorMath")
    d.operation = "DISTANCE"
    nt.links.new(col, d.inputs[0])
    d.inputs[1].default_value = PAINT_COLOR[:3]
    r = nt.nodes.new("ShaderNodeMapRange")
    r.inputs["From Min"].default_value = PAINT_COLOR[3] * 0.6
    r.inputs["From Max"].default_value = PAINT_COLOR[3]
    r.inputs["To Min"].default_value = 1.0
    r.inputs["To Max"].default_value = 0.0
    nt.links.new(d.outputs["Value"], r.inputs["Value"])
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    nt.links.new(r.outputs["Result"], mix.inputs["Factor"])
    nt.links.new(col, mix.inputs[6])
    mix.inputs[7].default_value = (0.9, 0.9, 0.9, 1)
    return r.outputs["Result"], mix.outputs[2]


def base_of(m):
    """Base colour as authored (texture or value); paint as white, so each car's colour can go on top."""
    if PAINT.search(m.name) and not is_glass(m):
        return (0.9, 0.9, 0.9, 1)
    tp = texture_paint(m)
    if tp:
        return tp[1]
    b = principled(m)
    if b is None:
        return (0.5, 0.5, 0.5, 1)
    s = b.inputs["Base Color"]
    return s.links[0].from_socket if s.is_linked else tuple(s.default_value)


def paint_of(m):
    tp = texture_paint(m)
    if tp:
        return tp[0]
    return 1.0 if PAINT.search(m.name) and not is_glass(m) else 0.0


def make_white(on):
    """Paint materials bake as white so per-car colour can be multiplied on top."""
    saved = []
    for m in hi_mats:
        if not paint_of(m):
            continue
        b = principled(m)
        if b is None:
            continue
        s = b.inputs["Base Color"]
        links = [l.from_socket for l in s.links]
        for l in list(s.links):
            m.node_tree.links.remove(l)
        old = tuple(s.default_value)
        s.default_value = (0.9, 0.9, 0.9, 1)
        saved.append((m, s, links, old))
    return saved


def unwhite(saved):
    for m, s, links, old in saved:
        s.default_value = old
        for l in links:
            m.node_tree.links.new(l, s)


def bake_set(src, lo_, size, name, wheel=False):
    sc.cycles.samples = 4
    # the authored base colour, straight (a diffuse-colour bake reads black on metallic paint)
    s = emit_override(base_of)
    color = bake(src, lo_, "EMIT", size, "color")
    emit_restore(s)
    rough = bake(src, lo_, "ROUGHNESS", size, "rough")
    s = emit_override(metal_of)
    metal = bake(src, lo_, "EMIT", size, "metal")
    emit_restore(s)
    s = emit_override(paint_of)
    mask = bake(src, lo_, "EMIT", size, "mask")
    emit_restore(s)
    # occlusion of the low-poly on itself (and, for the body, the ground under it)
    sc.cycles.samples = 64
    sc.render.bake.use_selected_to_active = False
    sc.world = sc.world or bpy.data.worlds.new("w")
    # the wheel sits at the origin, inside the car's floor: it sees only itself while it bakes,
    # over a short reach (the barrel and brake behind the spokes, the recess round the hub)
    hidden = [o for o in sc.objects if wheel and o is not lo_ and not o.hide_render]
    for o in hidden:
        o.hide_render = True
    sc.world.light_settings.distance = 0.22 if wheel else 1.2
    ao = bake(lo_, lo_, "AO", size, "ao")
    for o in hidden:
        o.hide_render = False
    sc.render.bake.use_selected_to_active = True
    # self-occlusion of a decimated shell is unreliable (any inward face bakes the dark cabin into the
    # paint), and the site adds its own ambient occlusion and contact shadow: off unless asked for.
    # The wheel keeps its full detail, and without it spokes and the dish behind them read as one disc.
    if wheel:
        occl = 0.08 + 0.92 * ao[..., :1] ** 1.5
    elif flag("--ao"):
        occl = 0.35 + 0.65 * ao[..., :1]
    else:
        occl = np.ones_like(ao[..., :1])
    rgb = np.clip(color[..., :3] * occl, 0, 1)
    # texels that baked as the paint's white are paint, whatever the (aliased) mask said at that edge
    pw = np.all(np.abs(color[..., :3] - 0.9) < 0.02, axis=-1, keepdims=True)
    m = np.maximum(mask[..., :1], pw.astype(float))
    base = np.concatenate([rgb, m], axis=-1)  # alpha = paint mask
    orm = np.concatenate([ao[..., :1], rough[..., :1], metal[..., :1], np.ones_like(ao[..., :1])], axis=-1)
    imgs = {}
    for label, arr in (("base", base), ("orm", orm)):
        img = bpy.data.images.new(f"{name}_{label}", size, size, alpha=True)
        img.pixels[:] = arr.reshape(-1)
        img.filepath_raw = os.path.join(OUT, f"{KIND}_{name}_{label}.png")
        img.file_format = "PNG"
        img.save()
        imgs[label] = img
    return imgs


# the ground plane only for occlusion: added just for the AO bakes
bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0))
ground = bpy.context.active_object
ground.name = "ground_tmp"

body_imgs = bake_set(hi, lo_body, SIZE, "Body")
wheel_imgs = bake_set(wheels, lo_wheel, SIZE // 2, "Wheel", wheel=True) if lo_wheel else None
bpy.data.objects.remove(ground)


def final_material(name, imgs):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = principled(m)
    tb = nt.nodes.new("ShaderNodeTexImage")
    tb.image = imgs["base"]
    nt.links.new(tb.outputs["Color"], b.inputs["Base Color"])
    to = nt.nodes.new("ShaderNodeTexImage")
    to.image = imgs["orm"]
    to.image.colorspace_settings.name = "Non-Color"
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(to.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], b.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], b.inputs["Metallic"])
    return m


lo_body.data.materials.clear()
lo_body.data.materials.append(final_material("Body", body_imgs))
if lo_wheel:
    lo_wheel.data.materials.clear()
    lo_wheel.data.materials.append(final_material("Wheel", wheel_imgs))
if glass:
    n = sum(len(p.vertices) - 2 for p in glass.data.polygons)
    if n > TRIS * 0.06:
        mod = glass.modifiers.new("dec", "DECIMATE")
        mod.ratio = TRIS * 0.06 / n
        bpy.context.view_layer.objects.active = glass
        bpy.ops.object.modifier_apply(modifier=mod.name)
    for u in list(glass.data.uv_layers):
        glass.data.uv_layers.remove(u)
    glass.data.materials.clear()
    g = bpy.data.materials.new("Glass")
    glass.data.materials.append(g)
    glass.name = "Glass"

# ── 6. export ─────────────────────────────────────────────────────────────────
bpy.ops.object.select_all(action="DESELECT")
keep = [o for o in (lo_body, lo_wheel, glass) if o]
for o in sc.objects:
    if o not in keep:
        o.hide_set(True)
for o in keep:
    o.hide_set(False)
    o.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT, f"{KIND}.glb"),
    export_format="GLB",
    use_selection=True,
    export_image_format="WEBP",
    export_image_quality=88,
    export_apply=True,
    export_yup=True,
    export_materials="PLACEHOLDER",  # geometry only: the site loads the baked textures itself
)
json.dump({"wheel": wheel_info, "size": [round(v, 3) for v in (up - lo)]}, open(os.path.join(OUT, f"{KIND}.json"), "w"))
print("ALL_DONE", KIND)
