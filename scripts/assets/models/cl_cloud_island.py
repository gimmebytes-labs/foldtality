"""The Cloud: floating cloud-island platform that carries racks and cooling pods.

A 12 m rounded deck (warm stone with a cream rim and teal guide lights) resting on a
puffy cloud underside made of soft blobs, plus a hanging cable bundle. The pivot is the
centre of the deck surface (``pivot="origin"``): place racks at y = 0 and the island
floats wherever the game puts it.

    cl_cloud_island
      island_deck          deck slab + rim (top at y = 0)
      island_deck_lights   rim guide lights (ft_led_teal)
      island_cloud         puffy underside (ft_cloud_puff / ft_cloud_shade)
      island_cables        hanging cable bundle with a little plug
"""

import math
import os
import random
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import ftasset as ft  # noqa: E402

R = 6.0
DECK_T = 0.5

args = ft.parse_args()
ft.reset_scene()
pal = ft.Palette(args.palette)
rng = random.Random(7)
stone, trim, puff, shade = pal.mat("stone"), pal.mat("trim_cream"), pal.mat("cloud_puff"), pal.mat("cloud_shade")

root = ft.empty("cl_cloud_island")
ft.tag(root, ft_asset="cl_cloud_island", ft_world="the_cloud", ft_deck_radius_m=R)

deck = ft.bm_mat(ft.bm_revolve([(0.0, -DECK_T), (R - 0.3, -DECK_T), (R, -DECK_T + 0.2), (R, -0.12), (R - 0.35, 0.0),
                                (0.0, 0.0)], segments=48), 0)
rim = ft.bm_mat(ft.bm_torus(R - 0.1, 0.14, 64, 8, center=(0, 0, -0.08)), 1)
ft.mesh("island_deck", ft.bm_merge(deck, rim), [stone, trim], root, bevel=0.04, segments=2)
lights = [ft.bm_cylinder(0.09, 0.08, 10, center=((R - 0.1) * math.cos(a), (R - 0.1) * math.sin(a), 0.08))
          for a in (i * math.tau / 16 for i in range(16))]
ft.mesh("island_deck_lights", ft.bm_merge(*lights), pal.mat("led_teal"), root, bevel=0.02, segments=1)

blobs = [ft.bm_mat(ft.bm_blob(R * 0.62, (0, 0, -DECK_T - 1.2), 3, (1.0, 1.0, 0.55)), 0)]
for i in range(9):
    a = i * math.tau / 9 + rng.uniform(-0.2, 0.2)
    rr = rng.uniform(R * 0.55, R * 0.8)
    size = rng.uniform(1.6, 2.4)
    blobs.append(ft.bm_mat(ft.bm_blob(size, (rr * math.cos(a), rr * math.sin(a), -DECK_T - 0.6 - rng.uniform(0, 0.6)), 2,
                                      (1.0, 1.0, 0.7)), 0))
for i in range(5):
    a = i * math.tau / 5 + 0.4
    blobs.append(ft.bm_mat(ft.bm_blob(rng.uniform(1.3, 1.8), (2.2 * math.cos(a), 2.2 * math.sin(a), -DECK_T - 2.6), 2,
                                      (1.0, 1.0, 0.8)), 1))
ft.mesh("island_cloud", ft.bm_merge(*blobs), [puff, shade], root, smooth=True)

cables = []
for x, y, length in [(1.2, -0.4, 4.8), (1.45, -0.2, 4.2), (1.0, -0.1, 5.4)]:
    cables.append(ft.bm_mat(ft.bm_cylinder(0.06, length, 8, center=(x, y, -DECK_T - 1.5 - length / 2)), 0))
cables.append(ft.bm_mat(ft.bm_rounded_slab(0.3, 0.2, 0.36, 0.06, 2, "XY", (1.0, -0.1, -DECK_T - 7.05)), 1))
ft.mesh("island_cables", ft.bm_merge(*cables), [pal.mat("server_shell"), pal.mat("awning")], root, bevel=0.015, segments=1)

ft.finish("cl_cloud_island", args, pivot="origin", extras={"deck_radius_m": R, "deck_top_m": 0.0})
