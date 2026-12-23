"""Folded-paper helpers for the origami bird family (crane, pigeon, seagull, swarm LOD).

Shapes are authored in three.js axes, which is how the game code thinks about birds:
``P(x, up, fwd)`` with +x = right wing side, +up = sky, +fwd = flight direction (beak).
They are converted to Blender axes (front = -Y, Z up) on the way in, so the exported GLB
faces +Z in three.js like every other asset.

Paper look:
  * every facet is a real flat fold (flat shading, no bevel: paper has crisp creases)
  * one-sided sheets, exported double-sided (``use_backface_culling = False``)
  * a low-contrast fibre texture with the palette colour baked in (``paper_image``)
  * crease AO baked into a corner colour attribute (``bake_crease_ao``), exported as COLOR_0
"""

import math

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import ftasset as ft


def P(x, up, fwd):
    """three.js (x, up, forward) -> Blender (x, -forward, up)."""
    return Vector((x, -fwd, up))


def mirror(points):
    """Mirror a list of three.js-space tuples to the other wing side (x -> -x)."""
    return [(-p[0], p[1], p[2]) for p in points]


def sheet(polys, pivot=(0.0, 0.0, 0.0), subdivide=0, bend=None, paint=None):
    """bmesh from polygons given in three.js space, translated so ``pivot`` is the origin.

    polys: list of (points, material_index); points are (x, up, fwd) tuples.
    subdivide: cuts per edge (adds facets for a curved sheet), then ``bend(v)`` may move
    vertices (three.js space Vector in, Vector out) to give the paper some sag.
    paint(centroid) -> material index | None recolours facets after subdividing (wing tips).
    """
    bm = bmesh.new()
    cache = {}
    piv = P(*pivot)

    def vert(p):
        key = tuple(round(c, 5) for c in p)
        if key not in cache:
            cache[key] = bm.verts.new(P(*p) - piv)
        return cache[key]

    for pts, mat in polys:
        vs = [vert(p) for p in pts]
        try:
            f = bm.faces.new(vs)
        except ValueError:  # duplicate face
            continue
        f.material_index = mat
    if subdivide:
        bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=subdivide, use_grid_fill=True)
    if bend:
        for v in bm.verts:
            w = v.co + piv  # back to asset space (Blender axes)
            t = Vector((w.x, w.z, -w.y))  # three.js axes
            t = bend(t)
            v.co = P(t.x, t.y, t.z) - piv
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    if paint:
        for f in bm.faces:
            w = f.calc_center_median() + piv
            m = paint(Vector((w.x, w.z, -w.y)))
            if m is not None:
                f.material_index = m
    return bm


def fan(center, ring, mat=0):
    """Triangles from ``center`` to each consecutive pair of the closed ``ring``."""
    n = len(ring)
    return [([center, ring[i], ring[(i + 1) % n]], mat) for i in range(n)]


def paper_image(name, base_hex, size=128, seed=3):
    """Matte paper: soft cloudy fibre noise plus faint long fibres, colour baked in."""
    base = ft._hex_to_linear(base_hex)
    img = bpy.data.images.new(name, size, size, alpha=False)
    px = [0.0] * (size * size * 4)

    def h(n):
        n = (n * 374761393 + seed * 668265263) & 0xFFFFFFFF
        n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
        return (n & 0xFFFF) / 65535.0

    def value_noise(x, y, cell):
        gx, gy = x / cell, y / cell
        x0, y0 = int(gx), int(gy)
        fx, fy = gx - x0, gy - y0
        fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
        cells = size // cell
        def g(i, j):
            return h((i % cells) + (j % cells) * 7919)
        a, b = g(x0, y0), g(x0 + 1, y0)
        c, d = g(x0, y0 + 1), g(x0 + 1, y0 + 1)
        return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy

    for y in range(size):
        for x in range(size):
            cloud = value_noise(x, y, 16) * 0.6 + value_noise(x, y, 8) * 0.4
            fibre = 1.0 if h((x * 3 + y // 9) * 131 + (y % 9 == 0) * 17) > 0.985 else 0.0
            k = 0.965 + (cloud - 0.5) * 0.06 + fibre * 0.025 + (h(x + y * size) - 0.5) * 0.02
            i = (y * size + x) * 4
            px[i], px[i + 1], px[i + 2], px[i + 3] = base[0] * k, base[1] * k, base[2] * k, 1.0
    img.pixels.foreach_set(px)
    img.pack()
    return img


def paper_mat(pal, key, size=128):
    """Double-sided, textured paper material ``ft_paper_<key>`` (palette colour + fibres)."""
    img = paper_image(f"paper_{key}", pal.colors[key]["hex"], size=size)
    mat = pal.textured(key, img, f"ft_paper_{key}")
    mat.use_backface_culling = False
    return mat


def origami_mesh(name, bm, mats, parent=None, location=(0.0, 0.0, 0.0), uv_scale=2.5):
    """Flat-shaded paper mesh; ``location`` is given in three.js axes."""
    obj = ft.mesh(name, bm, mats, parent, location=P(*location), smooth=False)
    ft.box_uv(obj, scale=uv_scale)
    return obj


def _fib_dirs(n):
    out = []
    golden = math.pi * (3 - math.sqrt(5))
    for i in range(n):
        z = 1 - (i + 0.5) * 2 / n
        r = math.sqrt(max(0.0, 1 - z * z))
        a = golden * i
        out.append(Vector((math.cos(a) * r, math.sin(a) * r, z)))
    return out


def bake_crease_ao(objs, dist=0.45, strength=0.6, floor=0.55, samples=96, inset=0.12):
    """Ray-cast ambient occlusion into a CORNER colour attribute (deterministic).

    Paper is a single sheet seen from both sides, so each corner averages the occlusion of
    both hemispheres. Valley folds (wing roots, neck pleats, tail fans) come out darker,
    which is what makes the folds read under soft sky lighting.
    """
    bpy.context.view_layer.update()
    verts, polys = [], []
    for o in objs:
        mw = o.matrix_world
        base = len(verts)
        verts.extend(mw @ v.co for v in o.data.vertices)
        polys.extend([base + i for i in p.vertices] for p in o.data.polygons)
    tree = BVHTree.FromPolygons(verts, polys, epsilon=0.0)
    dirs = _fib_dirs(samples)

    for o in objs:
        me = o.data
        mw = o.matrix_world
        nmat = mw.to_3x3().inverted().transposed()
        attr = me.color_attributes.new("Color", "BYTE_COLOR", "CORNER")
        me.color_attributes.active_color = attr
        for poly in me.polygons:
            n = (nmat @ poly.normal).normalized()
            c = mw @ poly.center
            for li in poly.loop_indices:
                p = mw @ me.vertices[me.loops[li].vertex_index].co
                p = p.lerp(c, inset)
                occ_sides = []
                for side in (n, -n):
                    origin = p + side * 0.003
                    hit, total = 0.0, 0.0
                    for d in dirs:
                        w = d.dot(side)
                        if w <= 0:
                            continue
                        total += w
                        loc, _, _, dd = tree.ray_cast(origin, d, dist)
                        if loc is not None:
                            hit += w * (1 - dd / dist) ** 0.5
                    occ_sides.append(hit / max(total, 1e-6))
                occ = sum(occ_sides) / len(occ_sides)
                v = max(floor, 1 - strength * occ)
                attr.data[li].color = (v, v, v, 1.0)


def build_bird(name, args, pal, parts, extras=None):
    """Root empty ``name`` with one flat-shaded paper mesh per entry of ``parts``.

    parts: {node_name: {"polys": [...], "mats": [palette keys], "pivot": (x, up, fwd),
            "subdivide": n, "bend": fn, "paint": fn}}. Node pivots are hinge points
    (wing roots, neck base) so the game can flap/nod them by rotating the node.
    The asset keeps its authored origin (body centre), which is what the flight code moves.
    """
    root = ft.empty(name)
    mats = {}
    objs = []
    for node, spec in parts.items():
        keys = spec["mats"]
        for k in keys:
            if k not in mats:
                mats[k] = paper_mat(pal, k)
        pivot = spec.get("pivot", (0.0, 0.0, 0.0))
        bm = sheet(spec["polys"], pivot, spec.get("subdivide", 0), spec.get("bend"), spec.get("paint"))
        objs.append(origami_mesh(node, bm, [mats[k] for k in keys], root, location=pivot))
    bake_crease_ao(objs)
    return ft.finish(name, args, pivot="origin", allow_hard_edges=100000, vertex_colors=True,
                     extras={"paper": True, "nodes_animated": [n for n in parts if n != "body"], **(extras or {})})


def wing_pair(left_polys, pivot_l, **spec):
    """Left wing spec plus its mirror image as the right wing."""
    right = [(mirror(pts), m) for pts, m in left_polys]
    pivot_r = (-pivot_l[0], pivot_l[1], pivot_l[2])
    out = {"wing_l": {"polys": left_polys, "pivot": pivot_l, **spec},
           "wing_r": {"polys": right, "pivot": pivot_r, **spec}}
    return out


def body_diamond(F, B, T, D, half_w, side_up=0.03):
    """Closed folded keel: nose F, tail B, ridge T, keel D, side corners at +-half_w."""
    L = (-half_w, side_up, (F[2] + B[2]) * 0.5)
    R = (half_w, side_up, L[2])
    return [([F, L, T], 0), ([F, T, R], 0), ([B, T, L], 0), ([B, R, T], 0),
            ([F, D, L], 0), ([F, R, D], 0), ([B, L, D], 0), ([B, D, R], 0)]
