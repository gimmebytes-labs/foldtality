"""bpy finish for imported GLBs (Image->3D, asset packs) in Foldtality.

Single import finish of the asset pipeline. Driven by ``pipeline.mjs`` (``import``
command and the ``finishImport`` helper that ``fal-props.mjs`` uses):

    blender -b --factory-startup --python finish_import.py -- \\
        --in raw.glb --out clean.glb --report r.json --name sheep \\
        --fit height --size 0.9 --budget 6000 [--split-lid] [--yaw 90] [--long-axis y] [--keep-nodes]

Steps: join all meshes into one named object (``--keep-nodes`` keeps them separate),
optional footprint alignment (minimum-area rectangle, long side snapped onto --long-axis)
plus manual yaw, uniform scale so `--fit` (height | max) equals `--size` metres, pivot
bottom-centre, weld + drop loose specks + decimate to the triangle budget, smooth-by-angle
normals, matte stylized PBR (metallic 0, roughness clamped to the given range, no
metallic-roughness or emission maps). `--split-lid` separates a kettle-grill lid at its
widest seam into `<name>_lid` (origin at the seam centre, so it can lift/tilt) and `<name>_body`.

Authored models do not come through here; they use ``ftasset.finish`` (lib/ftasset.py).
Conventions are the same: 1 unit = 1 m, Blender -Y = front = three.js +Z, Z-up in
Blender -> Y-up in glTF.
"""

import argparse
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--in", dest="inp", required=True)
ap.add_argument("--out", required=True)
ap.add_argument("--report", required=True)
ap.add_argument("--name", required=True)
ap.add_argument("--fit", choices=["height", "max"], default="height")
ap.add_argument("--size", type=float, default=None, help="target size in metres along --fit (default: keep size)")
ap.add_argument("--height", type=float, default=None, help="shorthand for --fit height --size <m>")
ap.add_argument("--budget", type=int, default=8000)
ap.add_argument("--texture", type=int, default=1024)
ap.add_argument("--roughness-min", type=float, default=0.78)
ap.add_argument("--roughness-max", type=float, default=0.85)
ap.add_argument("--metallic", type=float, default=0.0)
ap.add_argument("--split-lid", action="store_true")
ap.add_argument("--keep-nodes", action="store_true", help="keep the meshes separate instead of joining them")
ap.add_argument("--yaw", type=float, default=0.0, help="extra rotation around Z in degrees (after alignment)")
ap.add_argument("--long-axis", choices=["none", "x", "y"], default="none",
                help="snap the footprint's long side onto this axis (y = front/back, e.g. cars and animals)")
args = ap.parse_args(argv)
if args.height is not None:
    args.fit, args.size = "height", args.height
if args.split_lid and args.keep_nodes:
    ap.error("--split-lid needs a single joined mesh, drop --keep-nodes")


def log(msg):
    print(f"[finish] {args.name}: {msg}")


def tri_count(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def select_only(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


# ---------------------------------------------------------------------------
# import + join
# ---------------------------------------------------------------------------

bpy.ops.wm.read_factory_settings(use_empty=True)
if args.inp.lower().endswith(".obj"):
    # OBJ from Hunyuan: Y-up like glTF, texture referenced by the MTL next to it.
    bpy.ops.wm.obj_import(filepath=args.inp, forward_axis="NEGATIVE_Z", up_axis="Y")
else:
    bpy.ops.import_scene.gltf(filepath=args.inp)
scene = bpy.context.scene

meshes = [o for o in scene.objects if o.type == "MESH"]
if not meshes:
    print(f"[finish] ERROR: {args.inp} contains no meshes", file=sys.stderr)
    sys.exit(2)

# Bake world transforms into the mesh data, then drop every non-mesh object (empties, cameras, lights).
for o in meshes:
    mw = o.matrix_world.copy()
    o.parent = None
    o.matrix_world = mw
for o in list(scene.objects):
    if o.type != "MESH":
        bpy.data.objects.remove(o)
for o in meshes:
    select_only(o)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

if args.keep_nodes:
    # Separate meshes stay separate (flat, world transforms baked); names come from the source file.
    parts = sorted(meshes, key=lambda o: o.name)
    for o in parts:
        o.data.name = o.name
else:
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = obj.data.name = args.name
    parts = [obj]
raw_tris = sum(tri_count(o) for o in parts)


# ---------------------------------------------------------------------------
# orientation, scale, pivot
# ---------------------------------------------------------------------------

def bbox(objs):
    objs = objs if isinstance(objs, list) else [objs]
    vs = [o.matrix_world @ v.co for o in objs for v in o.data.vertices]
    lo = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
    hi = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
    return lo, hi


def footprint_angle(objs, steps=90):
    """Yaw (radians) that minimises the XY bounding-rectangle area, long side on X."""
    verts = [v for o in objs for v in o.data.vertices]
    step = max(1, len(verts) // 4000)
    pts = [(v.co.x, v.co.y) for i, v in enumerate(verts) if i % step == 0]
    best = (math.inf, 0.0, 1.0, 1.0)
    for i in range(steps):
        a = math.radians(i * 90.0 / steps)
        c, s = math.cos(a), math.sin(a)
        xs = [x * c - y * s for x, y in pts]
        ys = [x * s + y * c for x, y in pts]
        w, d = max(xs) - min(xs), max(ys) - min(ys)
        if w * d < best[0]:
            best = (w * d, a, w, d)
    _, a, w, d = best
    a += math.pi / 2 if d > w else 0.0  # long side on X now
    return a + (math.pi / 2 if args.long_axis == "y" else 0.0)


def apply_matrix(o, m):
    o.data.transform(m)
    o.data.update()


align = args.long_axis != "none"
yaw = footprint_angle(parts) if align else 0.0
# Only snap when the shape has a clear long axis; round props keep the generator's orientation.
if align:
    rot = Matrix.Rotation(yaw, 4, "Z")
    xs, ys = [], []
    for o in parts:
        tmp = o.data.copy()
        tmp.transform(rot)
        xs += [v.co.x for v in tmp.vertices]
        ys += [v.co.y for v in tmp.vertices]
        bpy.data.meshes.remove(tmp)
    w, d = max(xs) - min(xs), max(ys) - min(ys)
    elong = max(w, d) / max(1e-6, min(w, d))
    if elong < 1.12:
        yaw = 0.0
    # Of the two equivalent solutions (yaw, yaw - 180°) keep the smaller turn: the generator's facing stays.
    yaw = math.atan2(math.sin(yaw), math.cos(yaw))
    if yaw > math.pi / 2:
        yaw -= math.pi
    elif yaw < -math.pi / 2:
        yaw += math.pi
total_yaw = yaw + math.radians(args.yaw)
if abs(total_yaw) > 1e-4:
    for o in parts:
        apply_matrix(o, Matrix.Rotation(total_yaw, 4, "Z"))
    log(f"yaw {math.degrees(total_yaw):.1f}°")

lo, hi = bbox(parts)
dims = hi - lo
ref = dims.z if args.fit == "height" else max(dims)
# Without --size the asset keeps its scale; size_m is only the reference for weld/seam tolerances.
size_m = args.size if args.size else ref
scale = size_m / max(ref, 1e-6)
center = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
for o in parts:
    apply_matrix(o, Matrix.Diagonal((scale, scale, scale, 1.0)) @ Matrix.Translation(-center))


# ---------------------------------------------------------------------------
# topology: weld, decimate, normals
# ---------------------------------------------------------------------------

def clean_topology(obj):
    """Weld vertices and drop loose fragments (floating specks Image->3D sometimes leaves)."""
    select_only(obj)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=size_m * 1e-5)
    # Drop loose fragments (floating specks Image->3D sometimes leaves) below 0.3 % of the faces.
    islands, seen = [], set()
    for f in bm.faces:
        if f.index in seen:
            continue
        stack, isl = [f], []
        seen.add(f.index)
        while stack:
            cur = stack.pop()
            isl.append(cur)
            for e in cur.edges:
                for nb in e.link_faces:
                    if nb.index not in seen:
                        seen.add(nb.index)
                        stack.append(nb)
        islands.append(isl)
    bm.faces.ensure_lookup_table()
    limit = max(8, int(len(bm.faces) * 0.003))
    specks = [f for isl in islands if len(isl) < limit for f in isl]
    if specks and len(specks) < len(bm.faces) * 0.05:
        bmesh.ops.delete(bm, geom=specks, context="FACES")
        log(f"removed {len(specks)} faces of loose specks")
    bm.to_mesh(obj.data)
    bm.free()


for obj in parts:
    clean_topology(obj)

# One decimation ratio for all parts, so the budget holds for the whole asset.
tris = sum(tri_count(o) for o in parts)
for obj in parts:
    select_only(obj)
    if args.budget and tris > args.budget:
        mod = obj.modifiers.new("decimate", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = args.budget / tris * 0.98
        mod.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
    for p in obj.data.polygons:
        p.use_smooth = True
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(50), keep_sharp_edges=False)


# ---------------------------------------------------------------------------
# materials: matte stylized PBR
# ---------------------------------------------------------------------------

def principled(mat):
    if mat.node_tree is None:
        return None
    return next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)


r_mid = (args.roughness_min + args.roughness_max) / 2
for mat in {s.material for o in parts for s in o.material_slots if s.material}:
    bsdf = principled(mat)
    if bsdf is None:
        continue
    nt = mat.node_tree
    for key in ("Metallic", "Roughness", "Emission Color", "Specular Tint"):
        inp = bsdf.inputs.get(key)
        if inp is None:
            continue
        for link in list(inp.links):
            nt.links.remove(link)
    bsdf.inputs["Metallic"].default_value = args.metallic
    r = bsdf.inputs["Roughness"].default_value
    bsdf.inputs["Roughness"].default_value = r_mid if r < args.roughness_min or r > args.roughness_max else r
    bsdf.inputs["Emission Strength"].default_value = 0.0
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.0
    # Remove now-unused texture nodes so the exporter does not ship metallic-roughness/emissive maps.
    for n in list(nt.nodes):
        if n.type in {"TEX_IMAGE", "SEPARATE_COLOR", "SEPARATE_RGB"} and not any(o.links for o in n.outputs):
            nt.nodes.remove(n)
    mat.name = f"{args.name}_{mat.name}" if not mat.name.startswith(args.name) else mat.name


# ---------------------------------------------------------------------------
# optional: split kettle-grill lid
# ---------------------------------------------------------------------------

nodes = parts


def widest_seam_z(o):
    """Height of the widest horizontal slice in the upper 65 % (kettle equator = lid seam)."""
    vs = [v.co for v in o.data.vertices]
    h = max(v.z for v in vs)
    bins = 60
    radius = [0.0] * bins
    for v in vs:
        b = min(bins - 1, int(v.z / h * bins))
        radius[b] = max(radius[b], math.hypot(v.x, v.y))
    lo_bin = int(bins * 0.35)
    # The lid seam sits at the top of the widest band (bowl rim); take the highest bin within 2 % of max.
    rmax = max(radius[lo_bin:])
    cand = [b for b in range(lo_bin, bins) if radius[b] >= rmax * 0.98]
    return (max(cand) + 0.5) / bins * h


if args.split_lid:
    obj = parts[0]
    z = widest_seam_z(obj)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, z), plane_no=(0, 0, 1), dist=1e-5)
    bm.to_mesh(obj.data)
    bm.free()
    select_only(obj)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="DESELECT")
    bpy.ops.object.mode_set(mode="OBJECT")
    for p in obj.data.polygons:
        p.select = p.center.z > z
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.separate(type="SELECTED")
    bpy.ops.object.mode_set(mode="OBJECT")
    lid = next(o for o in scene.objects if o.type == "MESH" and o is not obj)
    body = obj
    body.name = body.data.name = f"{args.name}_body"
    lid.name = lid.data.name = f"{args.name}_lid"
    # Close the cut rims so a lifted lid does not show the inside of an open shell.
    inner = bpy.data.materials.new(f"{args.name}_inner")
    inner.use_nodes = True
    ib = principled(inner)
    ib.inputs["Base Color"].default_value = (0.05, 0.045, 0.045, 1.0)
    ib.inputs["Roughness"].default_value = args.roughness_max
    ib.inputs["Metallic"].default_value = 0.0
    for part in (body, lid):
        part.data.materials.append(inner)
        idx = len(part.data.materials) - 1
        bm = bmesh.new()
        bm.from_mesh(part.data)
        boundary = [e for e in bm.edges if e.is_boundary and all(abs(v.co.z - z) < size_m * 0.01 for v in e.verts)]
        res = bmesh.ops.holes_fill(bm, edges=boundary, sides=0)
        for f in res["faces"]:
            f.material_index = idx
            f.smooth = False
        bm.to_mesh(part.data)
        bm.free()
    # Lid origin at the seam centre: the game can lift (translate Y) or tilt it in place.
    apply_matrix(lid, Matrix.Translation((0, 0, -z)))
    lid.location = (0, 0, z)
    nodes = [body, lid]
    log(f"lid split at z={z:.3f} m ({tri_count(lid)} lid tris)")


# ---------------------------------------------------------------------------
# export + report
# ---------------------------------------------------------------------------

os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=args.out, export_format="GLB", export_yup=True, export_apply=True,
    export_cameras=False, export_lights=False, export_animations=False,
    export_image_format="AUTO", use_selection=False,
)

lo = Vector((math.inf,) * 3)
hi = Vector((-math.inf,) * 3)
for n in nodes:
    a, b = bbox(n)
    lo = Vector(map(min, lo, a))
    hi = Vector(map(max, hi, b))
d = hi - lo
report = {
    "name": args.name,
    "raw_tris": raw_tris,
    "tris": sum(tri_count(n) for n in nodes),
    "budget": args.budget,
    "nodes": [n.name for n in nodes],
    # three.js axes: x = width, y = height, z = depth
    "dimensions_m": {"x": round(d.x, 3), "y": round(d.z, 3), "z": round(d.y, 3)},
    "pivot": "bottom-centre",
    "materials": sorted({s.material.name for n in nodes for s in n.material_slots if s.material}),
}
os.makedirs(os.path.dirname(os.path.abspath(args.report)), exist_ok=True)
with open(args.report, "w", encoding="utf-8") as f:
    json.dump(report, f, indent=2)
log(f"{raw_tris} → {report['tris']} tris, {d.x:.2f}×{d.z:.2f}×{d.y:.2f} m (w×h×d), nodes {report['nodes']}")
