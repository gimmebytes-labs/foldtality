"""Apple Park ring ("Spaceship"), Level 3 backdrop.

Real game scale: radius 72 m, 15 m tall (see src/models/biomes/applePark.ts).
Pivot is the ring centre on the ground, so the game places it at ringCenter.

Nodes: apple_park_ring > ring_glass, ring_slabs (plinth, floor canopies, roof),
ring_solar, ring_mullions.
"""

import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import ftasset as ft  # noqa: E402
from mathutils import Matrix  # noqa: E402

R = 72.0
HEIGHT = 15.0
SEG = 112

args = ft.parse_args()
ft.reset_scene()
pal = ft.Palette(args.palette)
root = ft.empty("apple_park_ring")
ft.tag(root, ft_asset="apple_park_ring", radius_m=R)


def band(r0, r1, z0, z1):
    """Closed rectangular (r, z) profile, counter-clockwise."""
    return [(r0, z0), (r1, z0), (r1, z1), (r0, z1)]


ft.mesh("ring_glass", ft.bm_revolve(band(R - 6.4, R + 6.4, 0.6, HEIGHT), SEG),
        pal.mat("glass_ring"), root, bevel=0.3, segments=2)

slabs = [ft.bm_revolve(band(R - 7.4, R + 7.4, 0.0, 0.6), SEG)]
for z in (3.9, 7.6, 11.3):
    slabs.append(ft.bm_revolve(band(R - 7.8, R + 7.8, z, z + 0.45), SEG))
slabs.append(ft.bm_revolve(band(R - 9.6, R + 9.6, HEIGHT, HEIGHT + 0.9), SEG))
ft.mesh("ring_slabs", ft.bm_merge(*slabs), pal.mat("canopy"), root, bevel=0.2, segments=3)

ft.mesh("ring_solar", ft.bm_revolve(band(R - 6.0, R + 6.0, HEIGHT + 0.9, HEIGHT + 1.15), SEG),
        pal.mat("solar"), root, bevel=0.1, segments=2)

# Vertical mullions on both glass faces (chamfered, one segment keeps tris low).
mullions = []
for r, count in ((R + 6.55, 132), (R - 6.55, 100)):
    for i in range(count):
        a = 2 * math.pi * (i + 0.5) / count
        bm = ft.bm_box((0.32, 0.22, HEIGHT - 0.6))
        ft.bm_transform(bm, Matrix.Rotation(a, 4, "Z") @ Matrix.Translation((r, 0, 0.6 + (HEIGHT - 0.6) / 2)))
        mullions.append(bm)
ft.mesh("ring_mullions", ft.bm_merge(*mullions), pal.mat("mullion"), root, bevel=0.06, segments=1, angle=30)

ft.finish("apple_park_ring", args, extras={"radius_m": R, "height_m": HEIGHT})
