"""
Builds the Lagos traffic for the hero scene and exports one GLB per vehicle.

Run (no UI):
  blender -b --factory-startup --python tools/blender/vehicles.py -- <out_dir>

Each vehicle is modelled the way car bodies are: a low-poly control cage of
cross-sections, smoothed with subdivision; windows are cut out of the same skin
(so pillars stay painted), wheel arches are cut with dark liners behind them, a
simple interior sits inside, and ambient occlusion is baked into a colour
attribute (soft contact shading that costs nothing at runtime).

Blender axes: x = forward, y = width, z = up. The glTF exporter turns that into
three.js's y-up (x stays forward, width ends up on z).

Materials are named for the site to map onto its own shared materials:
  Paint, Stripe, Glass, Interior, Chrome, Trim, Rubber, HeadLens, TailLens, Plate, Liner
"""
import bpy, bmesh, math, os, sys
from mathutils import Vector

OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else os.path.abspath("public/assets/vehicles")
os.makedirs(OUT, exist_ok=True)

MATS = ["Paint", "Stripe", "Accent", "Glass", "Interior", "Chrome", "Trim", "Canopy", "Rubber", "HeadLens", "TailLens", "Plate", "Liner"]


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for name in MATS:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 48
    # a world for the AO bake to see
    w = bpy.data.worlds.new("w")
    sc.world = w


def mat(name):
    return bpy.data.materials[name]


def link(obj):
    bpy.context.scene.collection.objects.link(obj)
    return obj


def mesh_obj(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return link(bpy.data.objects.new(name, me))


def superellipse(cy, hh, w, wt, n, segs):
    """Ring points (y, z) for a section: centre height cy, half-height hh, half-width w (wt at the top)."""
    pts = []
    for i in range(segs):
        a = i / segs * math.tau
        c, s = math.cos(a), math.sin(a)
        e = 2 / n
        y = math.copysign(abs(c) ** e, c)
        z = math.copysign(abs(s) ** e, s)
        up = max(0.0, min(1.0, (z + 0.3) / 1.3))
        up = up * up * (3 - 2 * up)
        ww = w + (wt - w) * up
        pts.append((y * ww, cy + z * hh))
    return pts


def _interp(xs, vs, x):
    """Monotone cubic (PCHIP) interpolation: smooth, and it never overshoots between sections (no lumps)."""
    n = len(xs)
    h = [xs[i + 1] - xs[i] for i in range(n - 1)]
    d = [(vs[i + 1] - vs[i]) / h[i] for i in range(n - 1)]
    m = [0.0] * n
    m[0], m[-1] = d[0], d[-1]
    for i in range(1, n - 1):
        if d[i - 1] * d[i] <= 0:
            m[i] = 0.0
        else:
            w1, w2 = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])
    i = max(0, min(n - 2, next((k for k in range(n - 1) if xs[k] <= x <= xs[k + 1]), n - 2)))
    t = (x - xs[i]) / h[i]
    t2, t3 = t * t, t * t * t
    return (2 * t3 - 3 * t2 + 1) * vs[i] + (t3 - 2 * t2 + t) * h[i] * m[i] + (-2 * t3 + 3 * t2) * vs[i + 1] + (t3 - t2) * h[i] * m[i + 1]


def cage(name, secs, n=4, segs=40, rings=72):
    """A closed skin through the sections [(x, zb, zt, w, wt)], resampled smoothly along x, ends capped."""
    xs = [s[0] for s in secs]
    cols = list(zip(*[s[1:] for s in secs]))
    bm = bmesh.new()
    R = []
    for k in range(rings):
        u = k / (rings - 1)
        # denser rings towards the ends, where the shape turns fastest
        u = 0.5 - 0.5 * math.cos(u * math.pi)
        x = xs[0] + (xs[-1] - xs[0]) * u
        zb, zt, w, wt = (_interp(xs, list(c), x) for c in cols)
        R.append([bm.verts.new((x, y, z)) for (y, z) in superellipse((zb + zt) / 2, (zt - zb) / 2, w, wt, n, segs)])
    for a, b in zip(R, R[1:]):
        for i in range(segs):
            j = (i + 1) % segs
            bm.faces.new((a[i], b[i], b[j], a[j]))
    bm.faces.new(list(reversed(R[0])))
    bm.faces.new(R[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return mesh_obj(name, bm)


def apply_mods(obj):
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    for m in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)
    obj.select_set(False)


def subdivide(obj, levels=2):
    m = obj.modifiers.new("sub", "SUBSURF")
    m.levels = levels
    m.render_levels = levels
    apply_mods(obj)


def smooth(obj):
    for p in obj.data.polygons:
        p.use_smooth = True


def assign(obj, names):
    obj.data.materials.clear()
    for nm in names:
        obj.data.materials.append(mat(nm))


def box(name, size, loc, material, bevel=0.0, segs=2):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2])) + Vector(loc)
    o = mesh_obj(name, bm)
    assign(o, [material])
    if bevel > 0:
        b = o.modifiers.new("bev", "BEVEL")
        b.width = bevel
        b.segments = segs
        apply_mods(o)
    smooth(o)
    return o


def cylinder(name, r, depth, loc, material, axis="Y", verts=24):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=verts, radius1=r, radius2=r, depth=depth)
    rot = {"X": (0, math.pi / 2, 0), "Y": (math.pi / 2, 0, 0), "Z": (0, 0, 0)}[axis]
    from mathutils import Euler
    M = Euler(rot).to_matrix()
    for v in bm.verts:
        v.co = M @ v.co + Vector(loc)
    o = mesh_obj(name, bm)
    assign(o, [material])
    smooth(o)
    return o


def boolean(target, cutter, op="DIFFERENCE"):
    m = target.modifiers.new("bool", "BOOLEAN")
    m.object = cutter
    m.operation = op
    m.solver = "EXACT"
    apply_mods(target)
    bpy.data.objects.remove(cutter, do_unlink=True)


def windows(body, test):
    """Move faces whose centres pass test(center, normal) to the Glass slot."""
    gi = body.data.materials.find("Glass")
    vs = body.data.vertices
    for p in body.data.polygons:
        c = body.matrix_world @ p.center
        if test(c, p.normal) and all(test(vs[i].co, p.normal) for i in p.vertices):
            p.material_index = gi


def split_glass(body):
    """Glass faces become their own object (a thin sheet, no solidify)."""
    bpy.ops.object.select_all(action="DESELECT")
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="DESELECT")
    bpy.ops.object.mode_set(mode="OBJECT")
    gi = body.data.materials.find("Glass")
    for p in body.data.polygons:
        p.select = p.material_index == gi
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.separate(type="SELECTED")
    bpy.ops.object.mode_set(mode="OBJECT")
    glass = [o for o in bpy.context.selected_objects if o != body][0]
    glass.name = body.name + "_glass"
    assign(glass, ["Glass"])
    return glass


def shell(body, thickness=0.025):
    """Give the skin a thickness with the inside face in the Interior slot (what you see through the windows)."""
    m = body.modifiers.new("sol", "SOLIDIFY")
    m.thickness = thickness
    m.offset = -1
    m.use_rim = True
    m.material_offset = body.data.materials.find("Interior") - body.data.materials.find("Paint")
    apply_mods(body)


def arches(body, wheels, r, width):
    for i, (x, z) in enumerate(wheels):
        c = cylinder(f"arch{i}", r + 0.06, width * 2.6, (x, 0, z), "Liner", axis="Y", verts=32)
        boolean(body, c)
        # the liner behind the opening
        liner = cylinder(f"liner{i}", r + 0.05, width * 2 - 0.16, (x, 0, z), "Liner", axis="Y", verts=32)
        # keep only its upper half
        bm = bmesh.new()
        bm.from_mesh(liner.data)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < z - 0.02], context="VERTS")
        bm.to_mesh(liner.data)
        bm.free()
        for p in liner.data.polygons:
            p.use_smooth = True


def seats(rows, w, floor, color="Interior"):
    out = []
    for (x, ys) in rows:
        for y in ys:
            out.append(box("seat", (0.48, 0.46, 0.12), (x, y, floor + 0.24), color, 0.04))
            out.append(box("back", (0.12, 0.46, 0.56), (x - 0.24, y, floor + 0.56), color, 0.04))
            out.append(box("head", (0.1, 0.24, 0.16), (x - 0.25, y, floor + 0.92), color, 0.04))
    return out


def lamp(name, x, y, z, w, h, lens, dirx=1):
    """A light cluster: chrome reflector behind a lens."""
    a = box(name + "_ref", (0.06, w, h), (x - dirx * 0.03, y, z), "Chrome", 0.015)
    b = box(name + "_lens", (0.04, w * 0.94, h * 0.9), (x, y, z), lens, 0.012)
    return [a, b]


def bake_ao(objs):
    """Ambient occlusion into a colour attribute on each object (the whole vehicle occludes itself)."""
    sc = bpy.context.scene
    sc.cycles.bake_type = "AO"
    for o in objs:
        if o.type != "MESH" or len(o.data.polygons) == 0:
            continue
        if "AO" not in o.data.color_attributes:
            o.data.color_attributes.new("AO", "FLOAT_COLOR", "POINT")
        o.data.color_attributes.active_color = o.data.color_attributes["AO"]
    for o in objs:
        if o.type != "MESH" or len(o.data.polygons) == 0:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        try:
            bpy.ops.object.bake(type="AO", target="VERTEX_COLORS", use_clear=True, margin=0)
        except Exception as e:
            print("bake failed", o.name, e)


def ground():
    """A floor under the vehicle for the bake (so the underside darkens), removed before export."""
    g = box("ground", (12, 6, 0.02), (0, 0, -0.01), "Trim")
    return g


def export(name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in bpy.context.scene.objects:
        if o.name != "ground":
            o.select_set(True)
    path = os.path.join(OUT, name + ".glb")
    kw = dict(filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_yup=True, export_texcoords=False, export_normals=True, export_materials="EXPORT")
    for key, val in (("export_vertex_color", "ACTIVE"), ("export_colors", True)):
        try:
            bpy.ops.export_scene.gltf(**kw, **{key: val})
            break
        except TypeError:
            continue
    else:
        bpy.ops.export_scene.gltf(**kw)
    print("EXPORTED", path)


# ── the vehicles ──────────────────────────────────────────────────────────────
def sedan():
    reset()
    W = 0.9
    # one cage for body and glasshouse: (x, z-bottom, z-top, half-width, half-width at top)
    secs = [
        (-2.33, 0.40, 0.80, 0.80, 0.78),
        (-2.22, 0.32, 0.96, 0.88, 0.86),
        (-1.75, 0.30, 1.02, 0.90, 0.86),
        (-1.35, 0.29, 1.12, 0.90, 0.78),
        (-1.0, 0.29, 1.32, 0.90, 0.70),
        (-0.6, 0.28, 1.43, 0.90, 0.67),
        (0.15, 0.28, 1.46, 0.90, 0.67),
        (0.6, 0.28, 1.38, 0.90, 0.68),
        (1.0, 0.29, 1.15, 0.90, 0.76),
        (1.35, 0.29, 0.98, 0.90, 0.84),
        (1.9, 0.30, 0.88, 0.89, 0.86),
        (2.22, 0.33, 0.76, 0.86, 0.84),
        (2.34, 0.40, 0.64, 0.78, 0.76),
    ]
    body = cage("sedan", secs, n=4)
    assign(body, ["Paint", "Glass", "Interior", "Stripe"])
    smooth(body)
    belt = 0.98

    def is_window(c, n):
        if c.z < belt + 0.05 or c.z > 1.39:
            return False
        # side windows: front door, rear door (B-pillar at x≈-0.15 stays paint), quarter glass
        side = abs(n.y) > 0.55
        if side:
            return (-1.12 < c.x < -0.24) or (-0.08 < c.x < 0.88)
        # windscreen and rear screen: the sloping faces, clear of the A/C pillars
        if abs(c.y) > 0.54:
            return False
        return (0.66 < c.x < 1.26 and n.x > 0.3) or (-1.38 < c.x < -0.76 and n.x < -0.3)

    windows(body, is_window)
    glass = split_glass(body)
    wheels = [(1.38, 0.32), (-1.4, 0.32)]
    arches(body, wheels, 0.32, W)
    shell(body)
    parts = [body, glass]
    parts += seats([(0.1, (-0.4, 0.4)), (-0.6, (-0.4, 0.0, 0.4))], W, 0.3)
    parts.append(box("dash", (0.5, 1.62, 0.28), (0.85, 0, 0.92), "Interior", 0.06))
    sw = bpy.data.objects.new("wheel", bpy.data.meshes.new("wheel"))
    bpy.ops.mesh.primitive_torus_add(major_radius=0.18, minor_radius=0.02, location=(0.55, -0.4, 1.02), rotation=(0, math.radians(65), 0))
    st = bpy.context.active_object
    assign(st, ["Trim"])
    parts.append(st)
    # bumpers, grille, sills, mirrors, handles, plates, lamps
    parts.append(box("fbump", (0.16, 1.7, 0.2), (2.27, 0, 0.42), "Trim", 0.05))
    parts.append(box("rbump", (0.16, 1.7, 0.2), (-2.27, 0, 0.44), "Trim", 0.05))
    parts.append(box("grille", (0.05, 0.9, 0.14), (2.3, 0, 0.6), "Trim", 0.02))
    for y in (-1, 1):
        parts.append(box("mirror", (0.2, 0.1, 0.1), (0.95, y * (W + 0.07), 1.02), "Paint", 0.03))
        parts.append(box("mirrorglass", (0.02, 0.07, 0.07), (0.86, y * (W + 0.08), 1.02), "Chrome", 0.01))
        for hx in (0.35, -0.7):
            parts.append(box("handle", (0.15, 0.03, 0.03), (hx, y * (W + 0.005), 0.86), "Chrome", 0.01))
        parts += lamp("head", 2.25, y * 0.6, 0.72, 0.36, 0.1, "HeadLens")
        parts += lamp("tail", -2.27, y * 0.58, 0.86, 0.42, 0.11, "TailLens", -1)
    parts.append(box("fplate", (0.02, 0.5, 0.12), (2.36, 0, 0.42), "Plate", 0.005))
    parts.append(box("rplate", (0.02, 0.5, 0.12), (-2.36, 0, 0.62), "Plate", 0.005))
    g = ground()
    bake_ao(parts)
    bpy.data.objects.remove(g, do_unlink=True)
    export("sedan")


def suv():
    reset()
    W = 0.96
    secs = [
        (-2.42, 0.44, 1.05, 0.86, 0.84),
        (-2.36, 0.38, 1.72, 0.93, 0.82),
        (-2.15, 0.36, 1.84, 0.95, 0.82),
        (0.45, 0.36, 1.86, 0.96, 0.82),
        (0.95, 0.36, 1.62, 0.96, 0.85),
        (1.42, 0.37, 1.18, 0.95, 0.92),
        (2.2, 0.38, 1.06, 0.93, 0.92),
        (2.43, 0.44, 0.88, 0.86, 0.84),
    ]
    body = cage("suv", secs, n=6)
    assign(body, ["Paint", "Glass", "Interior", "Stripe"])
    smooth(body)
    belt = 1.16

    def is_window(c, n):
        if c.z < belt + 0.04 or c.z > 1.78:
            return False
        if abs(n.y) > 0.55:
            return (-2.2 < c.x < -1.5) or (-1.38 < c.x < -0.6) or (-0.45 < c.x < 0.82)
        if abs(c.y) > 0.66:
            return False
        return (0.9 < c.x < 1.45 and n.x > 0.25) or (c.x < -2.3 and n.x < -0.3)

    windows(body, is_window)
    glass = split_glass(body)
    wheels = [(1.45, 0.38), (-1.5, 0.38)]
    arches(body, wheels, 0.38, W)
    shell(body)
    parts = [body, glass]
    parts += seats([(-0.05, (-0.42, 0.42)), (-1.0, (-0.42, 0.0, 0.42))], W, 0.48)
    parts.append(box("dash", (0.5, 1.7, 0.3), (0.9, 0, 1.1), "Interior", 0.06))
    parts.append(box("fbump", (0.18, 1.84, 0.26), (2.38, 0, 0.5), "Trim", 0.06))
    parts.append(box("rbump", (0.18, 1.84, 0.26), (-2.38, 0, 0.52), "Trim", 0.06))
    parts.append(box("grille", (0.05, 1.0, 0.24), (2.42, 0, 0.8), "Chrome", 0.03))
    for y in (-1, 1):
        parts.append(box("rail", (2.4, 0.05, 0.05), (-0.8, y * 0.66, 1.9), "Chrome", 0.015))
        parts.append(box("mirror", (0.24, 0.12, 0.13), (1.05, y * (W + 0.07), 1.22), "Paint", 0.03))
        parts.append(box("cladding", (3.4, 0.03, 0.12), (0, y * (W - 0.005), 0.5), "Trim", 0.01))
        parts += lamp("head", 2.36, y * 0.6, 0.98, 0.42, 0.12, "HeadLens")
        parts += lamp("tail", -2.38, y * 0.82, 1.32, 0.12, 0.32, "TailLens", -1)
    parts.append(box("fplate", (0.02, 0.52, 0.13), (2.47, 0, 0.5), "Plate", 0.005))
    parts.append(box("rplate", (0.02, 0.52, 0.13), (-2.47, 0, 0.78), "Plate", 0.005))
    g = ground()
    bake_ao(parts)
    bpy.data.objects.remove(g, do_unlink=True)
    export("suv")


def danfo():
    reset()
    W = 0.93
    secs = [
        (-2.38, 0.46, 1.96, 0.88, 0.86),
        (-2.3, 0.42, 2.07, 0.92, 0.9),
        (-1.9, 0.42, 2.1, 0.93, 0.91),
        (1.55, 0.42, 2.1, 0.93, 0.91),
        (1.85, 0.42, 2.03, 0.93, 0.9),
        (2.1, 0.42, 1.7, 0.925, 0.91),
        (2.28, 0.43, 1.32, 0.915, 0.9),
        (2.38, 0.46, 1.02, 0.9, 0.88),
        (2.41, 0.52, 0.84, 0.86, 0.84),
    ]
    body = cage("danfo", secs, n=8, segs=48)
    assign(body, ["Paint", "Glass", "Interior", "Stripe"])
    smooth(body)

    def is_window(c, n):
        if c.z < 1.4 or c.z > 1.88:
            return False
        if abs(n.y) > 0.6:
            # five side windows with pillars between, and the driver's door glass
            for a, b in ((-2.2, -1.32), (-1.18, -0.38), (-0.24, 0.58), (0.72, 1.5), (1.64, 2.18)):
                if a < c.x < b:
                    return True
            return False
        if abs(c.y) > 0.78:
            return False
        return (c.x > 1.86 and n.x > 0.3) or (c.x < -2.25 and n.x < -0.3 and abs(c.y) < 0.7)

    windows(body, is_window)
    glass = split_glass(body)
    wheels = [(1.5, 0.34), (-1.45, 0.34)]
    arches(body, wheels, 0.34, W)
    shell(body)
    parts = [body, glass]
    parts += seats([(1.5, (-0.5, 0.05, 0.5)), (0.65, (-0.55, 0.0, 0.55)), (-0.15, (-0.55, 0.55)), (-0.95, (-0.55, 0.0, 0.55)), (-1.75, (-0.55, 0.0, 0.55))], W, 0.6)
    parts.append(box("dash", (0.45, 1.75, 0.3), (2.05, 0, 1.1), "Interior", 0.06))
    parts.append(box("fbump", (0.16, 1.9, 0.24), (2.43, 0, 0.56), "Trim", 0.05))
    parts.append(box("rbump", (0.16, 1.9, 0.24), (-2.43, 0, 0.56), "Trim", 0.05))
    parts.append(box("grille", (0.05, 1.0, 0.28), (2.42, 0, 0.86), "Trim", 0.02))
    # roof rack
    for y in (-0.7, 0.7):
        parts.append(box("rail", (3.4, 0.04, 0.04), (-0.25, y, 2.24), "Trim", 0.01))
    for x in (-1.8, -1.0, -0.2, 0.6, 1.3):
        parts.append(box("slat", (0.04, 1.44, 0.04), (x, 0, 2.24), "Trim", 0.01))
    for x in (-1.8, 1.3):
        for y in (-0.7, 0.7):
            parts.append(box("leg", (0.04, 0.04, 0.14), (x, y, 2.16), "Trim"))
    for y in (-1, 1):
        parts.append(box("mirrorarm", (0.3, 0.03, 0.03), (2.04, y * (W + 0.06), 1.58), "Chrome", 0.008))
        parts.append(box("mirror", (0.06, 0.08, 0.3), (2.15, y * (W + 0.15), 1.6), "Trim", 0.02))
        parts += lamp("head", 2.4, y * 0.66, 0.9, 0.3, 0.17, "HeadLens")
        parts += lamp("tail", -2.39, y * 0.8, 1.02, 0.14, 0.36, "TailLens", -1)
    # the two black bands of a Lagos danfo, along both flanks and across the back
    for y in (-1, 1):
        for z in (0.975, 1.235):
            parts.append(box("band", (4.5, 0.012, 0.1), (-0.12, y * (W + 0.004), z), "Stripe"))
    for z in (0.975, 1.235):
        parts.append(box("bandback", (0.012, 1.7, 0.1), (-2.385, 0, z), "Stripe"))
    parts.append(box("fplate", (0.02, 0.52, 0.13), (2.5, 0, 0.56), "Plate", 0.005))
    parts.append(box("rplate", (0.02, 0.52, 0.13), (-2.5, 0, 0.6), "Plate", 0.005))
    g = ground()
    bake_ao(parts)
    bpy.data.objects.remove(g, do_unlink=True)
    export("danfo")


def wheel():
    """One wheel of unit radius (the site scales it per vehicle): a tyre with a rounded shoulder and a five-spoke rim."""
    reset()
    bpy.ops.mesh.primitive_torus_add(major_radius=0.78, minor_radius=0.22, major_segments=40, minor_segments=12, location=(0, 0, 0), rotation=(math.pi / 2, 0, 0))
    tyre = bpy.context.active_object
    tyre.scale = (1, 1, 1.0)
    assign(tyre, ["Rubber"])
    smooth(tyre)
    # fill the tread band so it reads as a solid tyre
    band = cylinder("tread", 0.98, 0.22, (0, 0, 0), "Rubber", axis="Y", verts=40)
    rim = cylinder("rim", 0.6, 0.2, (0, 0, 0), "Chrome", axis="Y", verts=32)
    hub = cylinder("hub", 0.16, 0.24, (0, 0, 0), "Chrome", axis="Y", verts=16)
    parts = [tyre, band, rim, hub]
    for k in range(5):
        a = k / 5 * math.tau
        s = box("spoke", (0.1, 0.06, 0.46), (0, 0.11, 0), "Chrome", 0.02)
        s.rotation_euler = (0, a, 0)
        s.location = (math.sin(a) * 0.3, 0.11, math.cos(a) * 0.3)
        parts.append(s)
    # the dark of the rim between the spokes
    parts.append(cylinder("dish", 0.56, 0.02, (0, 0.06, 0), "Liner", axis="Y", verts=32))
    g = ground()
    g.location.z = -1.0
    bake_ao(parts)
    bpy.data.objects.remove(g, do_unlink=True)
    export("wheel")


def keke():
    """A tricycle taxi: a rounded rear tub on two wheels, a nose cowl over the front wheel, a canopy on posts."""
    reset()
    W = 0.62
    tub = cage("keke", [
        (-1.36, 0.36, 0.86, 0.56, 0.54),
        (-1.26, 0.30, 0.98, 0.62, 0.6),
        (0.1, 0.30, 0.98, 0.62, 0.6),
        (0.42, 0.32, 1.02, 0.56, 0.52),
        (0.7, 0.36, 1.32, 0.48, 0.4),
        (1.0, 0.44, 1.32, 0.42, 0.34),
        (1.2, 0.52, 1.14, 0.3, 0.24),
        (1.28, 0.6, 0.96, 0.2, 0.16),
    ], n=4, segs=40)
    assign(tub, ["Paint", "Glass", "Interior", "Stripe"])
    smooth(tub)
    # open the cabin: take the top off the rear tub (it's a seat, not a box)
    bm = bmesh.new(); bm.from_mesh(tub.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z > 0.9 and f.calc_center_median().x < 0.38], context="FACES")
    bm.to_mesh(tub.data); bm.free()
    arches(tub, [(1.05, 0.24)], 0.24, 0.24)
    shell(tub)
    parts = [tub]
    # the open cabin: a floor, the passengers' bench and the driver's saddle
    parts.append(box("floor", (1.5, 1.1, 0.04), (-0.45, 0, 0.56), "Interior"))
    parts += seats([(-0.62, (-0.36, 0.02, 0.4))], W, 0.5)
    parts.append(box("saddle", (0.42, 0.36, 0.12), (0.5, 0, 0.92), "Interior", 0.05))
    # windscreen on the cowl, wiper, handlebar with grips
    parts.append(box("screen", (0.03, 0.7, 0.46), (1.02, 0, 1.52), "Glass", 0.02))
    parts.append(box("screenframe", (0.04, 0.74, 0.03), (1.02, 0, 1.76), "Trim", 0.01))
    parts.append(box("bar", (0.06, 0.66, 0.05), (0.86, 0, 1.18), "Chrome", 0.015))
    for y in (-0.34, 0.34):
        parts.append(box("grip", (0.06, 0.12, 0.07), (0.86, y, 1.18), "Rubber", 0.02))
    # the canopy: a black roof on four posts, rolled-up side curtains, a back panel
    parts.append(box("roof", (2.5, 1.38, 0.07), (-0.12, 0, 1.84), "Canopy", 0.035))
    parts.append(box("valance", (2.5, 1.4, 0.1), (-0.12, 0, 1.77), "Canopy", 0.02))
    for x in (-1.18, 0.86):
        for y in (-0.6, 0.6):
            parts.append(cylinder("post", 0.022, 0.92, (x, y, 1.36), "Chrome", axis="Z", verts=10))
    for y in (-0.66, 0.66):
        parts.append(cylinder("roll", 0.05, 1.9, (-0.2, y, 1.74), "Canopy", axis="X", verts=10))
    parts.append(box("back", (0.04, 1.2, 0.62), (-1.22, 0, 1.4), "Canopy", 0.02))
    # rear mudguards over the rear wheels, and the front fork and guard
    for y in (-0.66, 0.66):
        g = cylinder("guard", 0.3, 0.2, (-0.85, y, 0.24), "Paint", axis="Y", verts=24)
        bm = bmesh.new(); bm.from_mesh(g.data)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < 0.3], context="VERTS")
        bm.to_mesh(g.data); bm.free()
        parts.append(g)
    for y in (-0.08, 0.08):
        parts.append(box("fork", (0.05, 0.03, 0.5), (1.08, y, 0.42), "Chrome", 0.01))
    # the green band along the tub
    for y in (-1, 1):
        parts.append(box("band", (1.6, 0.012, 0.09), (-0.5, y * (W + 0.004), 0.7), "Accent"))
    # lamps and plates
    parts.append(cylinder("headref", 0.1, 0.05, (1.27, 0, 0.96), "Chrome", axis="X", verts=18))
    parts.append(cylinder("head", 0.085, 0.04, (1.3, 0, 0.96), "HeadLens", axis="X", verts=18))
    for y in (-0.48, 0.48):
        parts += lamp("tail", -1.35, y, 0.76, 0.1, 0.12, "TailLens", -1)
    parts.append(box("rplate", (0.02, 0.4, 0.12), (-1.37, 0, 0.6), "Plate", 0.005))
    g = ground()
    bake_ao(parts)
    bpy.data.objects.remove(g, do_unlink=True)
    export("keke")


if __name__ == "__main__":
    which = sys.argv[sys.argv.index("--") + 2:] if "--" in sys.argv and len(sys.argv) > sys.argv.index("--") + 2 else ["sedan", "suv", "danfo", "keke", "wheel"]
    for w in which:
        print("BUILDING", w)
        globals()[w]()
    print("ALL_DONE")
