"""iPhone Duo (Level 3 boss): foldable phone with separate, animatable parts.

Rest pose is fully unfolded (both halves flat). The game drives the fold by
rotating ``half_left`` / ``half_right`` around their local Z (three.js: Y) axis;
both pivots sit on the hinge axis. Proportions match src/models/iphoneDuo.ts
(panel 1.05 x 2.1 x 0.09 m).

Node tree (three.js: ``gltf.scene.getObjectByName(...)``):

    iphone_duo
      hinge_core                     hinge cylinder + caps (phase 2 weak spot target)
      phase2_weak_spot_ring          glowing ring in front of the hinge (phase 2)
      half_left                      pivot on hinge axis
        half_left_body, screen_left, back_left, phase3_heat_fins
      half_right                     pivot on hinge axis
        half_right_body, screen_right, back_right, dynamic_island,
        camera_bump, camera_lenses, camera_flash
      phase1_shield                  rotate this group for the orbit
        shield_plate_0 .. shield_plate_5

Screens carry UVs so one canvas spans the unfolded display: screen_left uses
u 0..0.5, screen_right u 0.5..1 (material ``ft_screen``, swap for a CanvasTexture).
"""

import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import ftasset as ft  # noqa: E402
from mathutils import Matrix  # noqa: E402

W, H, D = 1.05, 2.1, 0.09
CORNER = 0.13
GAP = 0.012  # clearance between body and hinge

args = ft.parse_args()
ft.reset_scene()
pal = ft.Palette(args.palette)
ti, ti_dark = pal.mat("titanium"), pal.mat("titanium_dark")
screen, back, lens = pal.mat("screen"), pal.mat("glass_back"), pal.mat("lens")

root = ft.empty("iphone_duo")
ft.tag(root, ft_asset="iphone_duo", ft_rest_pose="unfolded")

# --- Hinge -------------------------------------------------------------------
hinge = ft.bm_merge(
    ft.bm_cylinder(0.065, H * 0.98, 24),
    ft.bm_cylinder(0.078, 0.05, 24, center=(0, 0, H * 0.49)),
    ft.bm_cylinder(0.078, 0.05, 24, center=(0, 0, -H * 0.49)),
)
ft.tag(ft.mesh("hinge_core", hinge, ti_dark, root, bevel=0.01), ft_role="weak_spot")

ring = ft.bm_torus(0.21, 0.028, 40, 10)
ft.bm_transform(ring, Matrix.Rotation(math.pi / 2, 4, "X"))
ft.tag(ft.mesh("phase2_weak_spot_ring", ring, pal.mat("weak_spot"), root,
               location=(0, -D / 2 - 0.05, 0)), ft_phase=2)


# --- Halves -----------------------------------------------------------------
def half(side):
    s = -1 if side == "left" else 1
    pivot = ft.empty(f"half_{side}", root)
    ft.tag(pivot, ft_role="fold_half", ft_fold_axis="y")
    cx = s * (W / 2 + GAP)
    ft.mesh(f"half_{side}_body", ft.bm_rounded_slab(W, H, D, CORNER, 8, "XZ", (cx, 0, 0)),
            ti, pivot, bevel=0.022, segments=3)
    u = (0.0, 0.5) if side == "left" else (0.5, 1.0)
    ft.mesh(f"screen_{side}", ft.bm_plane_rounded(W * 0.9, H * 0.93, CORNER * 0.75, 8, "XZ",
                                                  (cx, -D / 2 - 0.002, 0), u), screen, pivot)
    bk = ft.bm_plane_rounded(W * 0.92, H * 0.95, CORNER * 0.8, 8, "XZ", (0, 0, 0))
    ft.bm_transform(bk, Matrix.Translation((cx, D / 2 + 0.002, 0)) @ Matrix.Rotation(math.pi, 4, "Z"))
    ft.mesh(f"back_{side}", bk, back, pivot)
    return pivot, cx


left, lx = half("left")
right, rx = half("right")

# Phase 3: overclock heat fins on the back of the left half.
fins = [ft.bm_rounded_slab(0.07, H * 0.55, 0.05, 0.03, 4, "XZ", (lx + (i - 2) * 0.16, D / 2 + 0.03, -0.1))
        for i in range(5)]
ft.tag(ft.mesh("phase3_heat_fins", ft.bm_merge(*fins), pal.mat("overclock"), left, bevel=0.012),
       ft_phase=3)

# Right half front: dynamic island.
ft.mesh("dynamic_island", ft.bm_rounded_slab(0.26, 0.07, 0.012, 0.034, 6, "XZ",
                                             (rx, -D / 2 - 0.008, H * 0.41)), lens, right, bevel=0.004)

# Right half back: camera bump, three lenses, flash.
bx, bz = rx + W * 0.12, H * 0.3
ft.mesh("camera_bump", ft.bm_rounded_slab(0.46, 0.46, 0.05, 0.12, 8, "XZ", (bx, D / 2 + 0.025, bz)),
        ti_dark, right, bevel=0.012)
lens_parts = []
for lx_, lz_ in ((-0.1, 0.1), (-0.1, -0.1), (0.1, -0.02)):
    lens_parts.append(ft.bm_mat(ft.bm_cylinder(0.085, 0.04, 24, axis="Y",
                                               center=(bx + lx_, D / 2 + 0.065, bz + lz_)), 0))
    lens_parts.append(ft.bm_mat(ft.bm_cylinder(0.06, 0.026, 24, axis="Y",
                                               center=(bx + lx_, D / 2 + 0.082, bz + lz_)), 1))
ft.mesh("camera_lenses", ft.bm_merge(*lens_parts), [ti, lens], right, bevel=0.006, segments=2)
ft.mesh("camera_flash", ft.bm_cylinder(0.035, 0.02, 16, axis="Y", center=(bx + 0.11, D / 2 + 0.06, bz + 0.13)),
        pal.mat("flash"), right, bevel=0.005, segments=2)

# --- Phase 1: Ceramic Shield plates ------------------------------------------
shield = ft.empty("phase1_shield", root)
ft.tag(shield, ft_phase=1, ft_role="orbit_group")
shield_mat = pal.mat("shield")
for i in range(6):
    a = 2 * math.pi * i / 6 + math.pi / 6
    r = 1.55
    plate = ft.bm_cylinder(0.32, 0.035, 6, axis="Y")
    ft.bm_transform(plate, Matrix.Rotation(-a, 4, "Y") @ Matrix.Rotation(math.radians(18), 4, "Z"))
    ft.mesh(f"shield_plate_{i}", plate, shield_mat, shield,
            location=(math.cos(a) * r, -0.35, math.sin(a) * r), bevel=0.012, segments=2)

body_parts = {"hinge_core", "half_left_body", "half_right_body"}
ft.finish("iphone_duo", args, pivot_filter=lambda o: o.name in body_parts,
          extras={"rest_pose": "unfolded", "panel_m": [W, H, D]})
