"""The Cloud: cooling pod with a spinning fan (sits next to the racks on a cloud island).

A rounded cream cooling tower with teal louvre bands, coolant pipes and a big top fan
behind a guard ring. The fan is its own node for a constant spin; the glow band
(``cooling_glow``) can be retinted when the data centre "overheats".

    cl_cooling_pod
      cooling_body     tower shell, louvres, pipes, feet
      cooling_glow     status band (ft_led_teal)
      cooling_guard    fan guard ring + spokes
      cooling_fan      pivot on the fan axis, spin = rotation.y in three.js
"""

import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import ftasset as ft  # noqa: E402
from mathutils import Matrix  # noqa: E402

R, H = 1.3, 2.8

args = ft.parse_args()
ft.reset_scene()
pal = ft.Palette(args.palette)
trim, teal, steel, shell = pal.mat("trim_cream"), pal.mat("plaster_teal"), pal.mat("steel_soft"), pal.mat("server_shell")

root = ft.empty("cl_cooling_pod")
ft.tag(root, ft_asset="cl_cooling_pod", ft_world="the_cloud")

body = ft.bm_mat(ft.bm_revolve([(0.0, 0.15), (R, 0.15), (R + 0.05, 0.4), (R - 0.12, 1.6), (R - 0.05, H - 0.25),
                                (R + 0.08, H - 0.1), (R + 0.08, H), (R - 0.12, H), (R - 0.12, H - 0.2), (0.0, H - 0.2)],
                               segments=32), 0)
louvres = [ft.bm_mat(ft.bm_torus(R - 0.02 - 0.05 * (z - 0.5), 0.045, 32, 6, center=(0, 0, z)), 1) for z in (0.55, 0.8, 1.05)]
feet = [ft.bm_mat(ft.bm_rounded_slab(0.4, 0.4, 0.16, 0.08, 2, "XY", (0.95 * math.cos(a), 0.95 * math.sin(a), 0.08)), 2)
        for a in (math.pi / 4 + i * math.pi / 2 for i in range(4))]
pipes = []
for a in (math.radians(200), math.radians(240)):
    x, y = (R + 0.15) * math.cos(a), (R + 0.15) * math.sin(a)
    pipes.append(ft.bm_mat(ft.bm_cylinder(0.08, 1.6, 12, center=(x, y, 0.95)), 2))
    elbow = ft.bm_cylinder(0.08, 0.3, 12, axis="X", center=(0.15, 0, 0))
    ft.bm_transform(elbow, Matrix.Translation(((R - 0.05) * math.cos(a), (R - 0.05) * math.sin(a), 1.75)) @ Matrix.Rotation(a, 4, "Z"))
    pipes.append(ft.bm_mat(elbow, 2))
ft.mesh("cooling_body", ft.bm_merge(body, *louvres, *feet, *pipes), [trim, teal, steel], root, bevel=0.03, segments=2)
ft.mesh("cooling_glow", ft.bm_torus(R - 0.08, 0.04, 40, 6, center=(0, 0, 1.9)), pal.mat("led_teal"), root)

guard = [ft.bm_torus(R - 0.1, 0.04, 40, 6, center=(0, 0, H + 0.12))]
for i in range(6):
    sp = ft.bm_box((2 * (R - 0.1), 0.04, 0.04), (0, 0, H + 0.12))
    ft.bm_transform(sp, Matrix.Rotation(i * math.pi / 6, 4, "Z"))
    guard.append(sp)
ft.mesh("cooling_guard", ft.bm_merge(*guard), steel, root, bevel=0.01, segments=1)

fan = ft.empty("cooling_fan", root, location=(0, 0, H - 0.05))
ft.tag(fan, ft_role="spin", ft_spin_axis="y")
hub = ft.bm_mat(ft.bm_revolve([(0.0, 0.0), (0.22, 0.0), (0.2, 0.12), (0.0, 0.16)], 20), 0)
blades = []
for i in range(5):
    b = ft.bm_rounded_slab(0.85, 0.32, 0.03, 0.12, 3, "XY", (0.62, 0, 0.06))
    ft.bm_transform(b, Matrix.Rotation(i * math.tau / 5, 4, "Z") @ Matrix.Rotation(math.radians(18), 4, "X"))
    blades.append(ft.bm_mat(b, 1))
ft.mesh("cooling_fan_blades", ft.bm_merge(hub, *blades), [pal.mat("awning"), shell], fan, bevel=0.008, segments=1)

ft.finish("cl_cooling_pod", args, extras={"fan_node": "cooling_fan"})
