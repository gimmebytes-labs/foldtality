"""The Cloud: modular server rack (neon night data centre on cloud islands).

A 0.8 x 1.1 x 2.2 m rack with a soft charcoal-blue cabinet, ten server blades and
blinking status LEDs. The LEDs are split into three meshes by colour, each with its own
emissive material, so the game can blink/chase them independently ("overheating" racks
switch to coral). Racks butt together along X (``ft_footprint_m``).

    cl_server_rack
      rack_cabinet       cabinet shell, plinth, top vent
      rack_blades        server blade fronts + handles
      rack_leds_teal     ft_led_teal   (healthy)
      rack_leds_amber    ft_led_amber  (busy)
      rack_leds_coral    ft_led_coral  (overheating)
      rack_door          pivot on the left hinge (rest pose open), close = rotation.y -> 0 in three.js
"""

import math
import os
import random
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import ftasset as ft  # noqa: E402

RW, RD, RH = 0.8, 1.1, 2.2
FRONT = -RD / 2
BLADES = 10

args = ft.parse_args()
ft.reset_scene()
pal = ft.Palette(args.palette)
rng = random.Random(404)
shell, face, steel, trim = pal.mat("server_shell"), pal.mat("server_face"), pal.mat("steel_soft"), pal.mat("trim_cream")

root = ft.empty("cl_server_rack")
ft.tag(root, ft_asset="cl_server_rack", ft_world="the_cloud", ft_footprint_m=[RW, RD])

# --- Cabinet: side walls, top, plinth (open front) ------------------------------------
parts = [ft.bm_mat(ft.bm_box((0.06, RD, RH - 0.1), (x, 0, 0.1 + (RH - 0.1) / 2)), 0) for x in (-RW / 2 + 0.03, RW / 2 - 0.03)]
parts.append(ft.bm_mat(ft.bm_box((RW, RD, 0.08), (0, 0, RH - 0.04)), 0))
parts.append(ft.bm_mat(ft.bm_box((RW - 0.12, 0.05, RH - 0.2), (0, RD / 2 - 0.025, 0.1 + (RH - 0.2) / 2)), 0))
parts.append(ft.bm_mat(ft.bm_rounded_slab(RW + 0.02, RD + 0.02, 0.1, 0.05, 2, "XY", (0, 0, 0.05)), 1))
parts.append(ft.bm_mat(ft.bm_rounded_slab(RW * 0.6, 0.2, 0.04, 0.05, 2, "XY", (0, 0.1, RH + 0.02)), 1))
ft.mesh("rack_cabinet", ft.bm_merge(*parts), [shell, trim], root, bevel=0.015, segments=2)

# --- Blades + LEDs -----------------------------------------------------------------
pitch = (RH - 0.4) / BLADES
blades, leds = [], {"teal": [], "amber": [], "coral": []}
for i in range(BLADES):
    z = 0.2 + pitch * (i + 0.5)
    blades.append(ft.bm_mat(ft.bm_rounded_slab(RW - 0.14, pitch - 0.025, 0.04, 0.02, 2, "XZ", (0, FRONT + 0.06, z)), 0))
    for x in (-RW / 2 + 0.12, RW / 2 - 0.12):
        blades.append(ft.bm_mat(ft.bm_box((0.03, 0.04, pitch * 0.55), (x, FRONT + 0.025, z)), 1))
    for k in range(4):
        roll = rng.random()
        key = "teal" if roll < 0.62 else ("amber" if roll < 0.88 else "coral")
        leds[key].append(ft.bm_box((0.035, 0.02, 0.022), (-0.18 + k * 0.06, FRONT + 0.033, z + pitch * 0.18)))
ft.mesh("rack_blades", ft.bm_merge(*blades), [face, steel], root, bevel=0.006, segments=1)
for key, items in leds.items():
    ft.mesh(f"rack_leds_{key}", ft.bm_merge(*items), pal.mat(f"led_{key}"), root, bevel=0.004, segments=1)

# --- Perforated glass door on the left hinge -------------------------------------------
# Rest pose: swung open ~105° so the blinking blades stay visible; rotation.y = 0 in three.js closes it.
door = ft.empty("rack_door", root, location=(-RW / 2 + 0.02, FRONT - 0.02, 0.1), rotation=(0, 0, math.radians(-105)))
ft.tag(door, ft_role="hinge", ft_hinge_axis="y", ft_closed_rotation_y=0.0)
frame = ft.bm_mat(ft.bm_rounded_slab(RW - 0.02, RH - 0.14, 0.03, 0.03, 2, "XZ", ((RW - 0.02) / 2, 0, (RH - 0.14) / 2)), 0)
handle = ft.bm_mat(ft.bm_box((0.03, 0.05, 0.3), (RW - 0.1, -0.03, RH / 2 - 0.1)), 1)
ft.mesh("rack_door_frame", ft.bm_merge(frame, handle), [pal.mat("glass_ring"), steel], door, bevel=0.006, segments=1)

ft.finish("cl_server_rack", args, pivot_filter=lambda o: o.parent is None or o.parent.name != "rack_door", extras={"footprint_m": [RW, RD], "led_nodes": [f"rack_leds_{k}" for k in leds]})
