"""Folding garden table: foreground anchor of Level 1 (Backyard Blitz).

Matches the procedural table in src/models/environment.ts: the top surface sits
exactly at 1.20 m, planks run along X (2.4 m), the top is ~2.2 m deep.

Nodes: folding_table > table_top (wood-grain texture), table_frame, table_legs.
"""

import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import ftasset as ft  # noqa: E402
from mathutils import Matrix  # noqa: E402

TOP_Z = 1.20
LENGTH = 2.4
PLANK_W = 0.42
PLANK_PITCH = 0.45
PLANK_T = 0.07

args = ft.parse_args()
ft.reset_scene()
pal = ft.Palette(args.palette)

root = ft.empty("folding_table")

# --- Top: five soft planks with a baked, low-contrast grain texture ----------
grain = ft.grain_image("wood_grain", pal.colors["wood_light"]["hex"], size=256, stripes=7.0)
top_mat = pal.textured("wood_light", grain, "ft_wood_top")
planks = [ft.bm_rounded_slab(LENGTH, PLANK_W - 0.03, PLANK_T, 0.05, segs=4, plane="XY",
                             center=(0, i * PLANK_PITCH, TOP_Z - PLANK_T / 2))
          for i in range(-2, 3)]
top = ft.mesh("table_top", ft.bm_merge(*planks), top_mat, root, bevel=0.022, segments=3)
ft.box_uv(top, scale=0.55)

# --- Frame: aprons under the planks -----------------------------------------
dark = pal.mat("wood_dark")
frame_parts = [
    ft.bm_box((2.1, 0.06, 0.12), (0, y, TOP_Z - PLANK_T - 0.06)) for y in (-0.92, 0.92)
] + [
    ft.bm_box((0.07, 1.78, 0.1), (x, 0, TOP_Z - PLANK_T - 0.05)) for x in (-0.98, 0.98)
]
ft.mesh("table_frame", ft.bm_merge(*frame_parts), dark, root, bevel=0.018)

# --- Legs: an X-frame on each short side, pivot bolts + floor stretcher ------
iron = pal.mat("iron_warm")
leg_parts = []
foot_y, leg_top_z = 0.8, TOP_Z - PLANK_T - 0.1
dy, dz = 2 * foot_y, leg_top_z
theta = math.atan2(dy, dz)
# Leg length chosen so the rotated box touches z=0 and z=leg_top_z exactly
# (the pivot step moves min z to 0, so overshoot would lift the table top).
half_t = 0.085 / 2
length = (leg_top_z - 2 * half_t * math.sin(theta)) / math.cos(theta)
for x in (-0.86, 0.86):
    for side, sign in ((-0.035, 1), (0.035, -1)):
        bm = ft.bm_box((0.045, 0.085, length))
        ft.bm_transform(bm, Matrix.Translation((x + side, 0, leg_top_z / 2))
                        @ Matrix.Rotation(sign * theta, 4, "X"))
        leg_parts.append(ft.bm_mat(bm, 0))
        # Flat rubber foot: the bevel rounds the leg tip up, the pad defines z=0.
        foot_y_end = -sign * math.sin(theta) * -(length / 2)
        leg_parts.append(ft.bm_mat(ft.bm_cylinder(0.05, 0.03, 14, center=(x + side, foot_y_end, 0.015)), 1))
    # Stretchers between the two X-frames, low on the legs.
for y in (-0.62, 0.62):
    z = leg_top_z / 2 - (abs(y) / foot_y) * leg_top_z / 2
    leg_parts.append(ft.bm_mat(ft.bm_cylinder(0.028, 1.78, 12, axis="X", center=(0, y, z)), 0))
for x in (-0.86, 0.86):
    leg_parts.append(ft.bm_mat(ft.bm_cylinder(0.05, 0.13, 14, axis="X", center=(x, 0, leg_top_z / 2)), 1))
ft.mesh("table_legs", ft.bm_merge(*leg_parts), [dark, iron], root, bevel=0.014)

ft.finish("folding_table", args, extras={"top_surface_z_m": TOP_Z})
