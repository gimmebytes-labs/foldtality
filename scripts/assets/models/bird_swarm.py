"""Swarm-bird LOD: one merged, low-poly origami pigeon for the instanced flock
(src/game/flock.ts, up to 24 instances in one draw call).

White paper (the flock tints every instance), crease AO in COLOR_0. Wings are part of the
single mesh: the flock's vertex shader flaps every vertex by its distance from the body
axis (|x| > 0.1 m), so no wing attribute has to survive the export.
"""

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import ftasset as ft  # noqa: E402
import origami as og  # noqa: E402

args = ft.parse_args()
ft.reset_scene()
pal = ft.Palette(args.palette)

polys = og.body_diamond(F=(0, 0, 0.5), B=(0, 0.04, -0.4), T=(0, 0.15, 0.05), D=(0, -0.11, 0.05), half_w=0.1)
# Head pyramid and a two-pleat tail fan.
hT, hF, hL, hR = (0, 0.2, 0.42), (0, 0.08, 0.62), (-0.05, 0.08, 0.4), (0.05, 0.08, 0.4)
polys += [([hT, hL, hF], 0), ([hT, hF, hR], 0), ([hL, (0, 0.0, 0.4), hF], 0), ([(0, 0.0, 0.4), hR, hF], 0)]
tb = (0, 0.05, -0.34)
polys += [([tb, (-0.18, 0.05, -0.68), (0, 0.1, -0.7)], 0), ([tb, (0, 0.1, -0.7), (0.18, 0.05, -0.68)], 0)]
RF, RB = (-0.09, 0.03, 0.22), (-0.09, 0.03, -0.18)
LE, TP, TE, C = (-0.42, 0.08, 0.14), (-0.8, 0.07, -0.3), (-0.42, 0.02, -0.3), (-0.38, 0.11, -0.05)
wing = og.fan(C, [RF, LE, TP, TE, RB])
polys += wing + [(og.mirror(p), m) for p, m in wing]

parts = {"bird_swarm_mesh": {"polys": polys, "mats": ["paper_white"]}}
og.build_bird("bird_swarm", args, pal, parts, extras={"lod": "swarm"})
