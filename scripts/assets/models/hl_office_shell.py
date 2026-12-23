"""Hype Lab: open-plan AI start-up office shell (interior diorama, neon evening).

A 16 x 11 m room open towards the camera (-Y): warm oak floor, plaster back and side
walls with a baseboard, a glass meeting-room partition with a hinged door on the right
and ceiling beams with glowing light strips. The front stays open like a doll's house.

Node tree:

    hl_office_shell
      office_floor            floor slab (top at z = 0.2 m, ft_deck_height_m)
      office_walls            back + left wall, baseboard, window band frame
      office_windows          night windows in the back wall (ft_window_dark)
      office_glass_wall       glass partition panes (right side, meeting room)
      office_glass_frame      partition mullions
      office_glass_door       pivot on the hinge, open = rotation.y in three.js
      office_ceiling          ceiling beams
      office_ceiling_lights   light strips (ft_ceiling_light, dim/flicker via emissiveIntensity)
"""

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import ftasset as ft  # noqa: E402

W, D, H = 16.0, 11.0, 4.2
FLOOR_T = 0.2
BACK = D / 2

args = ft.parse_args()
ft.reset_scene()
pal = ft.Palette(args.palette)
floor_mat = pal.textured("office_floor", ft.grain_image("oak_grain", pal.colors["office_floor"]["hex"], 256, 11.0), "ft_office_floor_tex")
wall, wall2, trim = pal.mat("plaster_sand"), pal.mat("plaster_rose"), pal.mat("trim_cream")
glass, steel, lights = pal.mat("glass_ring"), pal.mat("steel_soft"), pal.mat("ceiling_light")

root = ft.empty("hl_office_shell")
ft.tag(root, ft_asset="hl_office_shell", ft_world="hype_lab", ft_deck_height_m=FLOOR_T)

floor = ft.mesh("office_floor", ft.bm_rounded_slab(W, D, FLOOR_T, 0.25, 4, "XY", (0, 0, FLOOR_T / 2)), floor_mat, root,
                bevel=0.03, segments=2)
ft.box_uv(floor, scale=0.35)

# --- Walls: back wall with window band, left wall, baseboards --------------------------
z0 = FLOOR_T
back = ft.bm_mat(ft.bm_box((W, 0.3, H), (0, BACK - 0.15, z0 + H / 2)), 0)
left = ft.bm_mat(ft.bm_box((0.3, D, H), (-W / 2 + 0.15, 0, z0 + H / 2)), 1)
base_b = ft.bm_mat(ft.bm_box((W - 0.3, 0.06, 0.14), (0, BACK - 0.33, z0 + 0.07)), 2)
base_l = ft.bm_mat(ft.bm_box((0.06, D - 0.3, 0.14), (-W / 2 + 0.33, 0, z0 + 0.07)), 2)
frames, panes = [], []
for x in (-4.8, -1.6, 1.6, 4.8):
    frames.append(ft.bm_mat(ft.bm_rounded_slab(2.7, 2.1, 0.12, 0.12, 3, "XZ", (x, BACK - 0.33, z0 + 2.3)), 2))
    panes.append(ft.bm_rounded_slab(2.4, 1.8, 0.06, 0.08, 3, "XZ", (x, BACK - 0.38, z0 + 2.3)))
ft.mesh("office_walls", ft.bm_merge(back, left, base_b, base_l, *frames), [wall, wall2, trim], root, bevel=0.03, segments=2)
ft.mesh("office_windows", ft.bm_merge(*panes), pal.mat("window_dark"), root, bevel=0.01, segments=1)

# --- Glass partition (meeting room on the right, along Y) -----------------------------
GX = W / 2 - 4.2
pane_list, mull = [], []
for i, (y0, y1) in enumerate([(-D / 2 + 1.0, -1.6), (-0.1, 1.9), (1.9, BACK - 0.3)]):
    pane_list.append(ft.bm_rounded_slab(0.04, y1 - y0 - 0.12, H - 0.3, 0.04, 2, "XY", (GX, (y0 + y1) / 2, z0 + H / 2 - 0.05)))
for y in (-D / 2 + 1.0, -1.6, -0.1, 1.9, BACK - 0.3):
    mull.append(ft.bm_box((0.12, 0.12, H), (GX, y, z0 + H / 2)))
mull.append(ft.bm_box((0.12, D - 1.3, 0.12), (GX, 0.35, z0 + H - 0.06)))
mull.append(ft.bm_box((0.12, D - 1.3, 0.08), (GX, 0.35, z0 + 0.04)))
ft.mesh("office_glass_wall", ft.bm_merge(*pane_list), glass, root, bevel=0.01, segments=1)
ft.mesh("office_glass_frame", ft.bm_merge(*mull), steel, root, bevel=0.02, segments=2)
door = ft.empty("office_glass_door", root, location=(GX, -1.6 + 0.06, z0))
ft.tag(door, ft_role="hinge", ft_hinge_axis="y")
leaf = ft.bm_mat(ft.bm_rounded_slab(0.05, 1.36, 2.4, 0.04, 2, "XY", (0, 0.72, 1.22)), 0)
handle = ft.bm_mat(ft.bm_cylinder(0.02, 0.6, 8, center=(-0.06, 1.25, 1.1)), 1)
ft.mesh("office_glass_door_leaf", ft.bm_merge(leaf, handle), [glass, steel], door, bevel=0.01, segments=1)

# --- Ceiling: beams + light strips --------------------------------------------------
beams, strips = [], []
for x in (-5.0, 0.0, 5.0):
    beams.append(ft.bm_box((0.35, D - 0.3, 0.3), (x, 0.15, z0 + H - 0.15)))
    strips.append(ft.bm_rounded_slab(0.16, D - 2.0, 0.05, 0.06, 2, "XY", (x, 0.5, z0 + H - 0.33)))
ft.mesh("office_ceiling", ft.bm_merge(*beams), trim, root, bevel=0.04, segments=2)
ft.mesh("office_ceiling_lights", ft.bm_merge(*strips), lights, root, bevel=0.012, segments=1)

ft.finish("hl_office_shell", args, extras={"floor_top_m": FLOOR_T, "room_m": [W, D, H]})
