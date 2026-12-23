"""Terminal 1: suitcase kit for the baggage train (fal.ai ``baggage_cart`` carries them).

Four soft toy suitcases, each its own node with the pivot at its bottom-centre, so the
game can stack them on the cart and fling them off one by one on a hit (``suitcase_0..3``).
In the file they stand side by side along X.

    t1_suitcase_kit
      suitcase_0    coral hard-shell trolley case with handle
      suitcase_1    teal duffel-ish case with a cream strap
      suitcase_2    mustard compact case with stickers
      suitcase_3    sage tall case with a luggage tag
"""

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import ftasset as ft  # noqa: E402
import bmesh  # noqa: E402


def tri(bm):
    """Triangulate small cylinders up front: keeps the bevel check at 0 hard edges."""
    bmesh.ops.triangulate(bm, faces=bm.faces, quad_method="BEAUTY", ngon_method="BEAUTY")
    return bm

args = ft.parse_args()
ft.reset_scene()
pal = ft.Palette(args.palette)
trim, rubber, tape = pal.mat("trim_cream"), pal.mat("drone_rubber"), pal.mat("tape")

kit = ft.empty("t1_suitcase_kit")
ft.tag(kit, ft_asset="t1_suitcase_kit", ft_world="terminal1")

CASES = [
    # name, colour, (w, d, h), handle style
    ("suitcase_0", "awning", (0.46, 0.26, 0.66), "trolley"),
    ("suitcase_1", "plaster_teal", (0.6, 0.32, 0.36), "strap"),
    ("suitcase_2", "signal_mustard", (0.4, 0.22, 0.5), "top"),
    ("suitcase_3", "plaster_sage", (0.44, 0.28, 0.78), "tag"),
]

for i, (name, color, (w, d, h), style) in enumerate(CASES):
    node = ft.empty(name, kit, location=(-1.5 + i * 1.0, 0, 0))
    ft.tag(node, ft_role="throwable")
    shell = ft.bm_mat(ft.bm_rounded_slab(w, d, h - 0.05, min(w, d) * 0.35, 3, "XY", (0, 0, 0.05 + (h - 0.05) / 2)), 0)
    rib = ft.bm_mat(ft.bm_rounded_slab(w + 0.012, d + 0.012, 0.03, min(w, d) * 0.36, 3, "XY", (0, 0, 0.05 + (h - 0.05) * 0.5)), 1)
    feet = [ft.bm_mat(tri(ft.bm_cylinder(0.028, 0.05, 10, center=(x, y, 0.025))), 2)
            for x in (-w / 2 + 0.06, w / 2 - 0.06) for y in (-d / 2 + 0.05, d / 2 - 0.05)]
    extra = []
    if style in ("trolley", "tag"):
        for x in (-w / 2 + 0.08, w / 2 - 0.08):
            extra.append(ft.bm_mat(tri(ft.bm_cylinder(0.012, 0.2, 6, center=(x, d / 2 - 0.04, h + 0.1))), 2))
        extra.append(ft.bm_mat(tri(ft.bm_cylinder(0.018, w - 0.12, 8, axis="X", center=(0, d / 2 - 0.04, h + 0.2))), 2))
    if style == "top":
        extra.append(ft.bm_mat(tri(ft.bm_cylinder(0.02, 0.16, 8, axis="X", center=(0, 0, h + 0.04))), 2))
        extra.append(ft.bm_mat(ft.bm_rounded_slab(0.12, 0.09, 0.02, 0.03, 2, "XZ", (0.08, -d / 2 - 0.008, h * 0.62)), 3))
    if style == "strap":
        extra.append(ft.bm_mat(ft.bm_box((0.06, d + 0.02, h + 0.004), (0.1, 0, h / 2 + 0.02)), 1))
        extra.append(ft.bm_mat(tri(ft.bm_cylinder(0.02, 0.2, 8, axis="X", center=(0, 0, h + 0.05))), 2))
    if style == "tag":
        extra.append(ft.bm_mat(ft.bm_rounded_slab(0.08, 0.12, 0.02, 0.02, 2, "XZ", (w / 2 - 0.02, -d / 2 - 0.012, h - 0.08)), 3))
    ft.mesh(f"{name}_body", ft.bm_merge(shell, rib, *feet, *extra), [pal.mat(color), trim, rubber, tape], node,
            bevel=0.008, segments=2)

ft.finish("t1_suitcase_kit", args, pivot="origin", extras={"nodes": [c[0] for c in CASES]})
