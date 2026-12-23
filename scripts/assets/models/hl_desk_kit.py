"""Hype Lab: workstation kit (desk, two monitors, keyboard, swivel chair).

One complete hot-desk setup, pivot at the bottom-centre of the desk footprint; clone
``workstation`` and place it in rows. The monitor screens carry UVs for a shared
CanvasTexture (``monitor_screen_0`` u 0..0.5, ``monitor_screen_1`` u 0.5..1, material
``ft_screen``), so the game can show fake dashboards / "AGI ETA: 2 weeks".

    hl_desk_kit
      workstation
        desk                top (oak grain), cream legs, cable tray
        monitor_0, monitor_1   bezel + stand (front faces -Y)
        monitor_screen_0, monitor_screen_1
        keyboard            keyboard + mouse
        chair               pivot on the gas lift, swivel = rotation.y in three.js
          chair_seat, chair_base
"""

import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import ftasset as ft  # noqa: E402
from mathutils import Matrix  # noqa: E402

DESK_W, DESK_D, DESK_H = 1.6, 0.8, 0.74

args = ft.parse_args()
ft.reset_scene()
pal = ft.Palette(args.palette)
top_mat = pal.textured("wood_light", ft.grain_image("desk_grain", pal.colors["wood_light"]["hex"], 256, 8.0), "ft_desk_top")
trim, steel, dark = pal.mat("trim_cream"), pal.mat("steel_soft"), pal.mat("drone_rubber")
screen, fabric, coral = pal.mat("screen"), pal.mat("fabric_sage"), pal.mat("awning")

root = ft.empty("hl_desk_kit")
ft.tag(root, ft_asset="hl_desk_kit", ft_world="hype_lab")
ws = ft.empty("workstation", root)
ft.tag(ws, ft_role="kit_module", ft_desk_height_m=DESK_H)

# --- Desk -------------------------------------------------------------------------
top = ft.mesh("desk_top", ft.bm_rounded_slab(DESK_W, DESK_D, 0.04, 0.08, 4, "XY", (0, 0, DESK_H - 0.02)), top_mat, ws,
              bevel=0.012, segments=2)
ft.box_uv(top, scale=0.9)
legs = []
for x in (-DESK_W / 2 + 0.1, DESK_W / 2 - 0.1):
    legs.append(ft.bm_box((0.06, DESK_D - 0.12, 0.05), (x, 0, 0.025)))
    legs.append(ft.bm_box((0.06, 0.06, DESK_H - 0.09), (x, 0, (DESK_H - 0.04) / 2 + 0.02)))
legs.append(ft.bm_box((DESK_W - 0.3, 0.16, 0.06), (0, 0.22, DESK_H - 0.1)))
ft.mesh("desk", ft.bm_merge(*legs), trim, ws, bevel=0.012, segments=2)

# --- Monitors ---------------------------------------------------------------------
for i, x in enumerate((-0.33, 0.33)):
    yaw = math.radians(10 if i == 0 else -10)
    rot = Matrix.Translation((x, 0.18, 0)) @ Matrix.Rotation(yaw, 4, "Z")
    bezel = ft.bm_mat(ft.bm_rounded_slab(0.6, 0.36, 0.03, 0.025, 3, "XZ", (0, 0, DESK_H + 0.36)), 0)
    neck = ft.bm_mat(ft.bm_box((0.05, 0.03, 0.2), (0, 0.03, DESK_H + 0.12)), 1)
    foot = ft.bm_mat(ft.bm_rounded_slab(0.22, 0.16, 0.015, 0.05, 3, "XY", (0, 0.02, DESK_H + 0.008)), 1)
    ft.mesh(f"monitor_{i}", ft.bm_transform(ft.bm_merge(bezel, neck, foot), rot), [dark, steel], ws, bevel=0.006, segments=1)
    face = ft.bm_plane_rounded(0.56, 0.32, 0.015, 3, "XZ", (0, -0.0165, DESK_H + 0.36), (0.0, 0.5) if i == 0 else (0.5, 1.0))
    ft.tag(ft.mesh(f"monitor_screen_{i}", ft.bm_transform(face, rot), screen, ws), ft_role="canvas_screen")

# --- Keyboard + mouse --------------------------------------------------------------
kb = ft.bm_mat(ft.bm_rounded_slab(0.44, 0.14, 0.02, 0.02, 3, "XY", (0, -0.14, DESK_H + 0.01)), 0)
keys = ft.bm_mat(ft.bm_rounded_slab(0.4, 0.1, 0.008, 0.012, 2, "XY", (0, -0.14, DESK_H + 0.022)), 1)
mouse = ft.bm_mat(ft.bm_revolve([(0.0, 0.0), (0.03, 0.0), (0.028, 0.015), (0.015, 0.025), (0.0, 0.027)], 12,
                                (0.33, -0.14, DESK_H)), 0)
ft.mesh("keyboard", ft.bm_merge(kb, keys, mouse), [trim, dark], ws, bevel=0.004, segments=1)

# --- Swivel chair ---------------------------------------------------------------------
chair = ft.empty("chair", ws, location=(0, -0.72, 0))
ft.tag(chair, ft_role="spin", ft_spin_axis="y")
base = [ft.bm_mat(ft.bm_cylinder(0.03, 0.42, 10, center=(0, 0, 0.27)), 1)]
for k in range(5):
    a = k * math.tau / 5
    spoke = ft.bm_box((0.3, 0.05, 0.04), (0.15, 0, 0.09))
    ft.bm_transform(spoke, Matrix.Rotation(a, 4, "Z"))
    base.append(ft.bm_mat(spoke, 1))
    base.append(ft.bm_mat(ft.bm_cylinder(0.03, 0.04, 10, axis="X", center=(0.3 * math.cos(a), 0.3 * math.sin(a), 0.03)), 0))
ft.mesh("chair_base", ft.bm_merge(*base), [dark, steel], chair, bevel=0.008, segments=1)
seat = ft.bm_mat(ft.bm_rounded_slab(0.5, 0.48, 0.09, 0.14, 4, "XY", (0, 0, 0.5)), 0)
back = ft.bm_mat(ft.bm_rounded_slab(0.46, 0.55, 0.07, 0.16, 4, "XZ", (0, 0.24, 0.86)), 0)
post = ft.bm_mat(ft.bm_box((0.06, 0.04, 0.32), (0, 0.24, 0.6)), 1)
ft.mesh("chair_seat", ft.bm_merge(seat, back, post), [fabric, coral], chair, bevel=0.02, segments=2)

ft.finish("hl_desk_kit", args, extras={"desk_height_m": DESK_H})
