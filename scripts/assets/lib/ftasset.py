"""Shared bpy helpers for Foldtality hero assets.

Used by the model scripts in ``scripts/assets/models/`` (hard-surface assets built
from code). Imports have their own finish in ``finish_import.py``. Everything runs headless:

    blender -b --factory-startup --python <script.py> -- --out raw.glb --report r.json

Conventions (Blender is Z-up, the glTF exporter converts to Y-up):
  * 1 Blender unit = 1 m = 1 three.js unit (same scale the game already uses).
  * Front of an asset faces -Y in Blender (= +Z in three.js, towards the game camera).
  * Every finished asset has unit scale, applied rotation and its pivot at bottom-center.
"""

import argparse
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS_DIR = os.path.dirname(HERE)
DEFAULT_PALETTE = os.path.join(ASSETS_DIR, "palette.json")

# Dihedral angle above which an edge counts as a hard, unbevelled edge.
HARD_EDGE_DEG = 65.0  # a 3-segment bevel corner patch reaches ~60°, a raw box edge is 90°


# ---------------------------------------------------------------------------
# CLI / scene
# ---------------------------------------------------------------------------

def parse_args(extra=None):
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--out", required=True, help="raw .glb output path")
    p.add_argument("--report", help="JSON report output path")
    p.add_argument("--palette", default=DEFAULT_PALETTE)
    p.add_argument("--budget", type=int, default=0, help="triangle budget (0 = unlimited)")
    if extra:
        extra(p)
    return p.parse_args(argv)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"


def fail(msg):
    print(f"[ftasset] ERROR: {msg}", file=sys.stderr)
    sys.exit(2)


# ---------------------------------------------------------------------------
# Palette / materials
# ---------------------------------------------------------------------------

def _hex_to_linear(hex_str):
    h = hex_str.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255.0
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (*out, 1.0)


def _principled(mat):
    if mat.node_tree is None:
        mat.use_nodes = True
    for n in mat.node_tree.nodes:
        if n.type == "BSDF_PRINCIPLED":
            return n
    raise RuntimeError(f"material {mat.name} has no Principled BSDF")


class Palette:
    def __init__(self, path):
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        self.defaults = data.get("defaults", {})
        self.colors = data["colors"]
        self._cache = {}

    def mat(self, key):
        """Material ``ft_<key>`` built from the palette entry (cached)."""
        if key in self._cache:
            return self._cache[key]
        if key not in self.colors:
            fail(f"palette has no color '{key}'")
        spec = {**self.defaults, **self.colors[key]}
        mat = bpy.data.materials.new(f"ft_{key}")
        bsdf = _principled(mat)
        rgba = _hex_to_linear(spec["hex"])
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Roughness"].default_value = spec.get("roughness", 0.8)
        bsdf.inputs["Metallic"].default_value = spec.get("metallic", 0.0)
        if "emissive" in spec:
            bsdf.inputs["Emission Color"].default_value = _hex_to_linear(spec["emissive"])
            bsdf.inputs["Emission Strength"].default_value = spec.get("emissiveStrength", 1.0)
        if spec.get("alpha", 1.0) < 1.0:
            # Exported as glTF alphaMode BLEND (holo beams, soft glow shells).
            bsdf.inputs["Alpha"].default_value = spec["alpha"]
            mat.surface_render_method = "BLENDED"
        mat.diffuse_color = rgba  # viewport colour
        self._cache[key] = mat
        return mat

    def textured(self, key, image, name=None):
        """Palette material whose base colour comes from ``image`` (colour baked in)."""
        mat = self.mat(key).copy()
        mat.name = name or f"ft_{key}_tex"
        bsdf = _principled(mat)
        tex = mat.node_tree.nodes.new("ShaderNodeTexImage")
        tex.image = image
        mat.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        return mat


def grain_image(name, base_hex, size=256, stripes=9.0, contrast=0.08, seed=1):
    """Procedural soft wood-grain texture with the palette colour baked in.

    Grain runs along U. The texture is low-contrast on purpose: it only adds a
    hint of material under the soft PBR lighting, the palette colour still reads.
    """
    base = _hex_to_linear(base_hex)
    img = bpy.data.images.new(name, size, size, alpha=False)
    px = [0.0] * (size * size * 4)

    def h(n):
        n = (n * 374761393 + seed * 668265263) & 0xFFFFFFFF
        n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
        return (n & 0xFFFF) / 65535.0

    for y in range(size):
        v = y / size
        for x in range(size):
            u = x / size
            warp = 0.012 * math.sin(u * 6.283 * 1.5 + seed) + 0.006 * math.sin(u * 6.283 * 4 + v * 3)
            g = 0.5 + 0.5 * math.sin((v + warp) * 6.283 * stripes)
            g = g ** 3
            fleck = (h(x // 3 + (y // 2) * 977) - 0.5) * 0.05
            k = 1.0 - contrast * g + fleck
            i = (y * size + x) * 4
            px[i] = base[0] * k
            px[i + 1] = base[1] * k
            px[i + 2] = base[2] * k
            px[i + 3] = 1.0
    img.pixels.foreach_set(px)
    img.pack()
    return img


# ---------------------------------------------------------------------------
# Geometry primitives (return bmesh, local coordinates, Z-up)
# ---------------------------------------------------------------------------

def bm_box(size, center=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.transform(bm, verts=bm.verts,
                        matrix=Matrix.Translation(center) @ Matrix.Diagonal((*size, 1.0)))
    return bm


def bm_cylinder(radius, depth, segments=24, radius_top=None, axis="Z", center=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segments,
                          radius1=radius, radius2=radius if radius_top is None else radius_top,
                          depth=depth)
    rot = {"Z": Matrix.Identity(4),
           "X": Matrix.Rotation(math.pi / 2, 4, "Y"),
           "Y": Matrix.Rotation(math.pi / 2, 4, "X")}[axis]
    bmesh.ops.transform(bm, verts=bm.verts, matrix=Matrix.Translation(center) @ rot)
    return bm


def rounded_rect_points(w, h, r, segs=6):
    """Counter-clockwise rounded rectangle outline centred on the origin."""
    r = min(r, w / 2 - 1e-4, h / 2 - 1e-4)
    pts = []
    corners = [(w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90),
               (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)]
    for cx, cy, a0 in corners:
        for i in range(segs + 1):
            a = math.radians(a0 + 90 * i / segs)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def bm_rounded_slab(w, h, depth, radius, segs=6, plane="XZ", center=(0, 0, 0), uv=False):
    """Rounded rectangle (w x h) extruded by ``depth``.

    plane="XZ": outline in X/Z, thickness along Y (phone halves, screens, frames).
    plane="XY": outline in X/Y, thickness along Z (table tops, roofs, plates).
    """
    bm = bmesh.new()
    pts = rounded_rect_points(w, h, radius, segs)
    verts = [bm.verts.new((x, y, -depth / 2)) for x, y in pts]
    face = bm.faces.new(verts)
    res = bmesh.ops.extrude_face_region(bm, geom=[face])
    top = [g for g in res["geom"] if isinstance(g, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=top, vec=(0, 0, depth))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if uv:
        layer = bm.loops.layers.uv.verify()
        for f in bm.faces:
            for loop in f.loops:
                x, y, _ = loop.vert.co
                loop[layer].uv = (x / w + 0.5, y / h + 0.5)
    if plane == "XZ":
        bmesh.ops.transform(bm, verts=bm.verts, matrix=Matrix.Rotation(math.pi / 2, 4, "X"))
    bmesh.ops.translate(bm, verts=bm.verts, vec=center)
    return bm


def bm_plane_rounded(w, h, radius, segs=6, plane="XZ", center=(0, 0, 0), u_range=(0.0, 1.0)):
    """Single-sided rounded quad with 0..1 UVs (u remapped into ``u_range``)."""
    bm = bmesh.new()
    pts = rounded_rect_points(w, h, radius, segs)
    verts = [bm.verts.new((x, y, 0)) for x, y in pts]
    face = bm.faces.new(verts)
    layer = bm.loops.layers.uv.verify()
    u0, u1 = u_range
    for loop in face.loops:
        x, y, _ = loop.vert.co
        loop[layer].uv = (u0 + (x / w + 0.5) * (u1 - u0), y / h + 0.5)
    if plane == "XZ":
        # Rotate so the face normal points to -Y (front).
        bmesh.ops.transform(bm, verts=bm.verts, matrix=Matrix.Rotation(math.pi / 2, 4, "X"))
    bmesh.ops.translate(bm, verts=bm.verts, vec=center)
    return bm


def bm_revolve(profile, segments=64, center=(0, 0, 0), angle=2 * math.pi):
    """Lathe a closed (r, z) profile (counter-clockwise in r/z) around Z."""
    bm = bmesh.new()
    full = abs(angle - 2 * math.pi) < 1e-6
    steps = segments if full else segments + 1
    rings = []
    for s in range(steps):
        a = angle * s / segments
        ca, sa = math.cos(a), math.sin(a)
        rings.append([bm.verts.new((center[0] + r * ca, center[1] + r * sa, center[2] + z))
                      for r, z in profile])
    n = len(profile)
    for s in range(segments):
        ra, rb = rings[s], rings[(s + 1) % steps]
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((ra[i], rb[i], rb[j], ra[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def bm_torus(major, minor, segments=48, minor_segments=12, center=(0, 0, 0)):
    prof = [(major + minor * math.cos(2 * math.pi * i / minor_segments),
             minor * math.sin(2 * math.pi * i / minor_segments)) for i in range(minor_segments)]
    return bm_revolve(prof, segments, center)


def bm_merge(*bms):
    """Concatenate several bmeshes into the first one (keeps material indices)."""
    out = bmesh.new()
    for b in bms:
        me = bpy.data.meshes.new("_tmp")
        b.to_mesh(me)
        out.from_mesh(me)
        bpy.data.meshes.remove(me)
        b.free()
    return out


def bm_text(text, size, depth, center=(0, 0, 0), align="CENTER", spacing=1.0):
    """Extruded text (Blender's built-in font) standing in the XZ plane, facing -Y.

    ``size`` is the cap height-ish font size in metres, ``depth`` the total extrusion.
    """
    cu = bpy.data.curves.new("_txt", "FONT")
    cu.body = text
    cu.size = size
    cu.extrude = depth / 2
    cu.align_x = align
    cu.align_y = "CENTER"
    cu.space_character = spacing
    cu.resolution_u = 3
    ob = bpy.data.objects.new("_txt", cu)
    bpy.context.scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), depsgraph=dg)
    bpy.data.objects.remove(ob)
    bpy.data.curves.remove(cu)
    bm = bmesh.new()
    bm.from_mesh(me)
    bpy.data.meshes.remove(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.transform(bm, verts=bm.verts, matrix=Matrix.Rotation(math.pi / 2, 4, "X"))
    bmesh.ops.translate(bm, verts=bm.verts, vec=center)
    return bm


def bm_blob(radius, center=(0, 0, 0), subdiv=3, squash=(1.0, 1.0, 1.0)):
    """Smooth icosphere puff (clouds, cushions), optionally squashed per axis."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=radius)
    bmesh.ops.transform(bm, verts=bm.verts,
                        matrix=Matrix.Translation(center) @ Matrix.Diagonal((*squash, 1.0)))
    return bm


def bm_transform(bm, matrix):
    bmesh.ops.transform(bm, verts=bm.verts, matrix=matrix)
    return bm


def bm_mat(bm, index):
    """Set the material slot index of every face (use before ``bm_merge``)."""
    for f in bm.faces:
        f.material_index = index
    return bm


# ---------------------------------------------------------------------------
# Objects
# ---------------------------------------------------------------------------

def link(obj, parent=None, location=(0, 0, 0), rotation=(0, 0, 0)):
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = parent
    obj.location = location
    obj.rotation_euler = rotation
    return obj


def empty(name, parent=None, location=(0, 0, 0), rotation=(0, 0, 0)):
    obj = bpy.data.objects.new(name, None)
    obj.empty_display_size = 0.2
    return link(obj, parent, location, rotation)


def mesh(name, bm, material, parent=None, location=(0, 0, 0), rotation=(0, 0, 0),
         bevel=0.0, segments=3, angle=30.0, smooth=True):
    """Create a mesh object from ``bm``; optionally soften it with an applied bevel."""
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    mats = material if isinstance(material, (list, tuple)) else [material]
    for m in mats:
        me.materials.append(m)
    if smooth:
        me.shade_smooth()
    obj = link(bpy.data.objects.new(name, me), parent, location, rotation)
    if bevel > 0:
        soften(obj, bevel, segments, angle)
    return obj


def soften(obj, width, segments=3, angle=30.0):
    """Angle-limited bevel with hardened normals, applied immediately.

    This is the 'no sharp 90° edges' rule: every crease above ``angle`` gets a
    rounded chamfer, while flat faces keep flat shading via harden_normals.
    """
    mod = obj.modifiers.new("ft_bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(angle)
    mod.use_clamp_overlap = True
    mod.harden_normals = True
    mod.miter_outer = "MITER_ARC"
    apply_modifiers(obj)
    return obj


def apply_modifiers(obj):
    if obj.type != "MESH" or not obj.modifiers:
        return obj
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    new = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
    old = obj.data
    name = old.name
    old.name = name + "_pre"
    obj.modifiers.clear()
    obj.data = new
    new.name = name
    if old.users == 0:
        bpy.data.meshes.remove(old)
    return obj


def box_uv(obj, scale=1.0):
    """Planar box projection (grain along X on top/sides). Call after bevel."""
    me = obj.data
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")
    uv = me.uv_layers.active.data
    for poly in me.polygons:
        n = poly.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            if ax == 2:
                uv[li].uv = (co.x * scale, co.y * scale)
            elif ax == 1:
                uv[li].uv = (co.x * scale, co.z * scale)
            else:
                uv[li].uv = (co.y * scale, co.z * scale)


def tag(obj, **props):
    """Custom properties -> glTF extras -> three.js ``userData``."""
    for k, v in props.items():
        obj[k] = v
    return obj


# ---------------------------------------------------------------------------
# Finish: the shared cleanup every asset goes through before export
# ---------------------------------------------------------------------------

def _mesh_objects():
    return [o for o in bpy.context.scene.objects if o.type == "MESH"]


def _world_bbox(objs):
    lo = Vector((math.inf,) * 3)
    hi = Vector((-math.inf,) * 3)
    for o in objs:
        mw = o.matrix_world
        for v in o.data.vertices:
            w = mw @ v.co
            lo = Vector(map(min, lo, w))
            hi = Vector(map(max, hi, w))
    return lo, hi


def _tris(me):
    return sum(len(p.vertices) - 2 for p in me.polygons)


def _signed_volume(me):
    vol = 0.0
    for p in me.polygons:
        vs = [me.vertices[i].co for i in p.vertices]
        for i in range(1, len(vs) - 1):
            vol += vs[0].dot(vs[i].cross(vs[i + 1])) / 6.0
    return vol


def _hard_edges(me):
    bm = bmesh.new()
    bm.from_mesh(me)
    limit = math.radians(HARD_EDGE_DEG)
    count = 0
    for e in bm.edges:
        if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > limit:
            count += 1
    closed = all(len(e.link_faces) == 2 for e in bm.edges) if bm.edges else False
    bm.free()
    return count, closed


def _bake_scale_rotation(obj):
    """Bake rotation+scale of a childless mesh into its vertices."""
    loc, rot, scl = obj.matrix_basis.decompose()
    if (scl - Vector((1, 1, 1))).length < 1e-6 and rot.angle < 1e-6:
        return
    obj.data.transform(Matrix.LocRotScale(None, rot, scl))
    obj.matrix_basis = Matrix.Translation(loc)


def finish(name, args, pivot="bottom-center", target_height=None, decimate=False,
           fix_normals=False, restyle=False, allow_hard_edges=0, extras=None, pivot_filter=None,
           vertex_colors=False):
    """Shared cleanup + checks + GLB export. Returns the report dict.

    1. apply modifiers, bake rotation/scale (unit scale everywhere)
    2. optional uniform scale to ``target_height`` (metres, Z extent)
    3. pivot bottom-center (combined bbox: x/y centred, min z = 0)
    4. normals: inverted closed meshes are flipped (fix_normals) or reported
    5. bevel check: hard edges above HARD_EDGE_DEG are counted and reported
    6. triangle budget: decimate (imports) or fail (authored models)
    7. restyle (imports): roughness/metallic snapped to palette defaults

    pivot="origin" keeps the authored origin (flying assets pivot on their body centre).
    vertex_colors=True exports the active colour attribute as COLOR_0 (baked crease AO).
    """
    warnings = []
    objs = _mesh_objects()
    if not objs:
        fail("scene contains no meshes")

    for o in objs:
        apply_modifiers(o)
    for o in objs:
        if not o.children:
            _bake_scale_rotation(o)
    for o in bpy.context.scene.objects:
        if o.type != "MESH" and (o.scale - Vector((1, 1, 1))).length > 1e-6:
            warnings.append(f"{o.name}: non-unit scale on empty {tuple(round(s, 3) for s in o.scale)}")
    bpy.context.view_layer.update()

    if target_height:
        lo, hi = _world_bbox(objs)
        s = target_height / max(hi.z - lo.z, 1e-6)
        for o in bpy.context.scene.objects:
            o.location = o.location * s
            if o.type == "MESH":
                o.data.transform(Matrix.Scale(s, 4))
        bpy.context.view_layer.update()

    roots = [o for o in bpy.context.scene.objects if o.parent is None]
    if pivot == "bottom-center":
        # pivot_filter: only these meshes define the pivot (e.g. the phone body,
        # not the orbiting shield plates around it).
        lo, hi = _world_bbox([o for o in objs if pivot_filter is None or pivot_filter(o)])
        off = Vector((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z))
        if off.length > 1e-5:
            for o in roots:
                o.location += off
        bpy.context.view_layer.update()

    # Normals
    for o in objs:
        _, closed = _hard_edges(o.data)
        if closed and _signed_volume(o.data) < 0:
            if fix_normals:
                bm = bmesh.new()
                bm.from_mesh(o.data)
                bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
                bm.to_mesh(o.data)
                bm.free()
                warnings.append(f"{o.name}: inverted normals fixed")
            else:
                fail(f"{o.name}: closed mesh with inverted normals")
    if fix_normals:
        for o in objs:
            o.data.shade_smooth()

    # Budget
    total = sum(_tris(o.data) for o in objs)
    if args.budget and total > args.budget:
        if not decimate:
            fail(f"{name}: {total} triangles exceed budget {args.budget}")
        ratio = args.budget / total * 0.97
        for o in objs:
            mod = o.modifiers.new("ft_decimate", "DECIMATE")
            mod.ratio = ratio
            apply_modifiers(o)
        warnings.append(f"decimated {total} -> {sum(_tris(o.data) for o in objs)} tris")
        total = sum(_tris(o.data) for o in objs)

    if restyle:
        rough = Palette(args.palette).defaults.get("roughness", 0.8)
        for m in bpy.data.materials:
            if m.node_tree is None:
                continue
            for n in m.node_tree.nodes:
                if n.type == "BSDF_PRINCIPLED":
                    n.inputs["Roughness"].default_value = rough
                    n.inputs["Metallic"].default_value = 0.0

    # Report
    nodes = []
    hard_total = 0
    for o in sorted(objs, key=lambda o: o.name):
        hard, _ = _hard_edges(o.data)
        hard_total += hard
        nodes.append({"name": o.name, "parent": o.parent.name if o.parent else None,
                      "tris": _tris(o.data), "hard_edges": hard,
                      "materials": [m.name for m in o.data.materials if m]})
    if hard_total > allow_hard_edges:
        warnings.append(f"{hard_total} hard edges > {HARD_EDGE_DEG:.0f}° (allowed {allow_hard_edges})")
    lo, hi = _world_bbox(objs)
    dims = [round(v, 4) for v in (hi - lo)]

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    color_opts = {"export_vertex_color": "ACTIVE", "export_all_vertex_colors": False} if vertex_colors else {}
    bpy.ops.export_scene.gltf(
        filepath=args.out, export_format="GLB", export_yup=True, export_apply=True,
        export_extras=True, export_cameras=False, export_lights=False,
        export_animations=False, export_image_format="AUTO", use_selection=False,
        **color_opts,
    )

    report = {
        "name": name, "tris": total, "budget": args.budget or None,
        "dimensions_m": {"x": dims[0], "y_depth": dims[1], "z_height": dims[2]},
        "pivot": pivot, "hard_edges": hard_total, "warnings": warnings,
        "nodes": nodes, **(extras or {}),
    }
    if args.report:
        os.makedirs(os.path.dirname(os.path.abspath(args.report)), exist_ok=True)
        with open(args.report, "w", encoding="utf-8") as f:
            json.dump(report, f, indent=2)
    for w in warnings:
        print(f"[ftasset] WARN {name}: {w}")
    print(f"[ftasset] {name}: {total} tris, {len(nodes)} meshes, dims {dims} m, hard edges {hard_total}")
    return report
