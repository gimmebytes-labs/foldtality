"""Origami seagull: Level 2 ambient bird ('seagull' type in src/models/birds.ts).

Slim white keel, small faceted head with a gold beak and long gull wings folded at the
elbow (inner panel up, outer panel down and swept back) with charcoal tips.

Node tree (three.js axes, faces +Z, origin = body centre):

    bird_seagull
      body       keel + tail
      head       pivot at the neck (nod = rotation.x)
      wing_l     pivot at the wing root (flap = rotation.z)
      wing_r
"""

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import ftasset as ft  # noqa: E402
import origami as og  # noqa: E402

args = ft.parse_args()
ft.reset_scene()
pal = ft.Palette(args.palette)

body = og.body_diamond(F=(0, 0.0, 0.55), B=(0, 0.04, -0.48), T=(0, 0.16, 0.05), D=(0, -0.12, 0.06), half_w=0.12,
                       side_up=0.02)
tb = (0, 0.05, -0.38)
body += [([tb, (-0.17, 0.06, -0.7), (0, 0.1, -0.66)], 1), ([tb, (0, 0.1, -0.66), (0.17, 0.06, -0.7)], 1)]

hT, hF, hBk = (0, 0.24, 0.55), (0, 0.13, 0.74), (0, 0.12, 0.42)
hL, hR, hD = (-0.08, 0.12, 0.56), (0.08, 0.12, 0.56), (0, 0.0, 0.52)
bk = (0, 0.08, 0.93)
head = [([hT, hL, hF], 0), ([hT, hF, hR], 0), ([hT, hBk, hL], 0), ([hT, hR, hBk], 0),
        ([hD, hF, hL], 0), ([hD, hR, hF], 0), ([hD, hL, hBk], 0), ([hD, hBk, hR], 0),
        ([hF, (-0.028, 0.11, 0.72), bk], 1), ([hF, bk, (0.028, 0.11, 0.72)], 1),
        ([(-0.028, 0.11, 0.72), (0, 0.06, 0.74), bk], 1), ([(0, 0.06, 0.74), (0.028, 0.11, 0.72), bk], 1)]

RF, RB = (-0.1, 0.11, 0.24), (-0.1, 0.11, -0.14)
EF, EB = (-0.72, 0.34, 0.24), (-0.68, 0.31, -0.1)
MF, TP = (-1.15, 0.22, 0.06), (-1.62, 0.1, -0.4)
wing = [([RF, EF, EB], 0), ([RF, EB, RB], 0), ([EF, MF, EB], 0), ([MF, TP, EB], 0)]

parts = {
    "body": {"polys": body, "mats": ["paper_white", "paper_grey"], "subdivide": 1},
    "head": {"polys": head, "mats": ["paper_white", "paper_gold"], "pivot": (0, 0.08, 0.45)},
    **og.wing_pair(wing, (-0.1, 0.11, 0.05), mats=["paper_grey", "paper_charcoal"], subdivide=1,
                   paint=lambda c: 1 if abs(c.x) > 1.22 else 0),
}
og.build_bird("bird_seagull", args, pal, parts)
