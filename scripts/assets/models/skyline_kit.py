"""Skyline facade kit (Level 2): four modular, rounded building pieces.

All modules share a 6 x 6 m footprint so they stack: one ``facade_base``, n x
``facade_floor`` (3.2 m each), then ``facade_roof`` or ``facade_crown``.
Each module is its own node with its pivot at its own bottom-center; in the
file they are laid out side by side along X, so the game should clone the
module node and reset its position:

    const floor = kit.getObjectByName('facade_floor').clone(); floor.position.set(x, y, z);

Window glass uses two materials (``ft_window_lit`` / ``ft_window_dark``) so the
game can retint or swap them for the night look.
"""

import math
import os
import random
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import ftasset as ft  # noqa: E402
from mathutils import Matrix  # noqa: E402

FOOT = 6.0
FLOOR_H = 3.2
BASE_H = 4.2
SPACING = 9.0

args = ft.parse_args()
ft.reset_scene()
pal = ft.Palette(args.palette)
rng = random.Random(7)
trim, lit, dark = pal.mat("trim_cream"), pal.mat("window_lit"), pal.mat("window_dark")

kit = ft.empty("skyline_kit")


def around(make, sides=4):
    """Build ``make(rotation_matrix)`` for each facade side (front first)."""
    out = []
    for i in range(sides):
        out.extend(make(Matrix.Rotation(i * math.pi / 2, 4, "Z")))
    return out


def window(x, z, w, h):
    """Framed window on the front face (y = -FOOT/2): returns (frame bm, glass bm)."""
    frame = ft.bm_rounded_slab(w + 0.3, h + 0.3, 0.16, 0.18, 4, "XZ", (x, -FOOT / 2 - 0.02, z))
    glass = ft.bm_rounded_slab(w, h, 0.1, 0.12, 4, "XZ", (x, -FOOT / 2 - 0.07, z))
    sill = ft.bm_rounded_slab(w + 0.5, 0.16, 0.3, 0.06, 2, "XZ", (x, -FOOT / 2 - 0.1, z - h / 2 - 0.2))
    return ft.bm_merge(frame, sill), glass


def module(name, x, wall_key, height):
    node = ft.empty(name, kit, location=(x, 0, 0))
    ft.tag(node, ft_role="kit_module", ft_height_m=height, ft_footprint_m=FOOT)
    ft.mesh(f"{name}_wall", ft.bm_rounded_slab(FOOT, FOOT, height, 0.6, 6, "XY", (0, 0, height / 2)),
            pal.mat(wall_key), node, bevel=0.08)
    return node


def windows_mesh(name, node, centers, w, h):
    frames, glass = [], []
    for rot in (Matrix.Rotation(i * math.pi / 2, 4, "Z") for i in range(4)):
        for cx, cz in centers:
            f, g = window(cx, cz, w, h)
            frames.append(ft.bm_transform(f, rot))
            glass.append(ft.bm_mat(ft.bm_transform(g, rot), 0 if rng.random() < 0.55 else 1))
    ft.mesh(f"{name}_frames", ft.bm_merge(*frames), trim, node, bevel=0.03, segments=2)
    ft.mesh(f"{name}_windows", ft.bm_merge(*glass), [lit, dark], node, bevel=0.025, segments=2)


# 1) Ground floor: storefront, door, striped awning, plinth.
base = module("facade_base", -1.5 * SPACING, "plaster_rose", BASE_H)
shop_frame, shop_glass = window(-0.9, 1.7, 3.0, 2.0)
door = ft.bm_rounded_slab(1.1, 2.4, 0.16, 0.45, 6, "XZ", (1.9, -FOOT / 2 - 0.04, 1.2))
ft.mesh("facade_base_frames", ft.bm_merge(shop_frame, ft.bm_box((FOOT + 0.3, FOOT + 0.3, 0.35), (0, 0, 0.175))),
        trim, base, bevel=0.05)
ft.mesh("facade_base_windows", ft.bm_merge(ft.bm_mat(shop_glass, 0), ft.bm_mat(door, 1)), [lit, pal.mat("roof_plum")],
        base, bevel=0.03, segments=2)
awning = ft.bm_box((3.8, 1.1, 0.12))
ft.bm_transform(awning, Matrix.Translation((-0.9, -FOOT / 2 - 0.5, 3.15)) @ Matrix.Rotation(math.radians(-18), 4, "X"))
ft.mesh("facade_base_awning", awning, pal.mat("awning"), base, bevel=0.05)

# 2) Stackable floor: three windows per side.
floor = module("facade_floor", -0.5 * SPACING, "plaster_sand", FLOOR_H)
windows_mesh("facade_floor", floor, [(-1.8, 1.65), (0, 1.65), (1.8, 1.65)], 1.0, 1.5)
ft.mesh("facade_floor_band", ft.bm_rounded_slab(FOOT + 0.25, FOOT + 0.25, 0.22, 0.7, 6, "XY", (0, 0, 0.11)),
        trim, floor, bevel=0.06)

# 3) Roof cap: cornice, parapet, roof slab, AC unit.
roof = module("facade_roof", 0.5 * SPACING, "plaster_teal", 1.0)
ft.mesh("facade_roof_cornice", ft.bm_merge(
    ft.bm_rounded_slab(FOOT + 0.7, FOOT + 0.7, 0.35, 0.9, 6, "XY", (0, 0, 1.15)),
    ft.bm_rounded_slab(FOOT + 0.2, FOOT + 0.2, 0.6, 0.7, 6, "XY", (0, 0, 1.6))), trim, roof, bevel=0.08)
ac = ft.bm_merge(ft.bm_mat(ft.bm_rounded_slab(1.6, 1.2, 0.9, 0.2, 3, "XY", (1.2, 0.8, 2.35)), 0),
                 ft.bm_mat(ft.bm_cylinder(0.4, 0.14, 16, center=(1.2, 0.8, 2.84)), 1),
                 ft.bm_mat(ft.bm_cylinder(0.75, 1.4, 18, center=(-1.4, -0.9, 2.6)), 0),
                 ft.bm_mat(ft.bm_cylinder(0.85, 0.5, 18, radius_top=0.18, center=(-1.4, -0.9, 3.55)), 1))
ft.mesh("facade_roof_props", ac, [pal.mat("trim_cream"), pal.mat("roof_plum")], roof, bevel=0.05)

# 4) Crown: stepped tower top with spire (skyline silhouette piece).
crown = module("facade_crown", 1.5 * SPACING, "plaster_sage", 1.2)
steps = [ft.bm_rounded_slab(FOOT - 0.6 - i * 1.3, FOOT - 0.6 - i * 1.3, 1.4, 0.9 - i * 0.15, 6, "XY",
                            (0, 0, 1.2 + 0.7 + i * 1.4)) for i in range(3)]
spire = ft.bm_cylinder(0.32, 4.5, 16, radius_top=0.15, center=(0, 0, 1.2 + 4.2 + 2.25))
ft.mesh("facade_crown_steps", ft.bm_merge(*[ft.bm_mat(s, 0) for s in steps], ft.bm_mat(spire, 1)),
        [trim, pal.mat("roof_plum")], crown, bevel=0.08)
ft.mesh("facade_crown_beacon", ft.bm_cylinder(0.22, 0.35, 14, center=(0, 0, 1.2 + 4.2 + 4.6)),
        pal.mat("awning"), crown, bevel=0.06, segments=2)

ft.finish("skyline_kit", args, extras={"footprint_m": FOOT, "floor_height_m": FLOOR_H,
                                       "base_height_m": BASE_H,
                                       "modules": ["facade_base", "facade_floor", "facade_roof", "facade_crown"]})
