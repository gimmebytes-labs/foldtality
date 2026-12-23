"""Origami pigeon: Level 1 target ('pigeon' type in src/models/birds.ts).

Plump folded body (two pleats per side), a pleated tail fan, a faceted head with a teal
neck ruff and coral beak, and short rounded wings with darker tips.

Node tree (three.js axes, faces +Z, origin = body centre):

    bird_pigeon
      body       body + tail fan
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

F, B = (0, 0.04, 0.36), (0, 0.08, -0.32)
T1, T2 = (0, 0.28, 0.08), (0, 0.22, -0.16)
D1, D2 = (0, -0.22, 0.06), (0, -0.12, -0.16)
L1, L2 = (-0.2, 0.05, 0.1), (-0.16, 0.07, -0.16)
half = [([F, L1, T1], 0), ([T1, L1, L2], 0), ([T1, L2, T2], 0), ([T2, L2, B], 0),
        ([F, D1, L1], 0), ([L1, D1, D2], 0), ([L1, D2, L2], 0), ([L2, D2, B], 0)]
body = half + [(og.mirror(p), m) for p, m in half]
# Pleated tail fan (alternating mountain/valley tips).
tb = (0, 0.1, -0.26)
tips = [(-0.24, 0.06, -0.7), (-0.12, 0.13, -0.74), (0, 0.06, -0.76), (0.12, 0.13, -0.74), (0.24, 0.06, -0.7)]
body += [([tb, tips[i], tips[i + 1]], 1) for i in range(4)]

hT, hF, hBk = (0, 0.44, 0.42), (0, 0.33, 0.58), (0, 0.3, 0.28)
hL, hR, hD = (-0.1, 0.31, 0.43), (0.1, 0.31, 0.43), (0, 0.13, 0.38)
head = [([hT, hL, hF], 0), ([hT, hF, hR], 0), ([hT, hBk, hL], 0), ([hT, hR, hBk], 0),
        ([hD, hF, hL], 2), ([hD, hR, hF], 2), ([hD, hL, hBk], 2), ([hD, hBk, hR], 2),
        ([hF, (-0.03, 0.31, 0.57), (0, 0.27, 0.74)], 3), ([hF, (0, 0.27, 0.74), (0.03, 0.31, 0.57)], 3)]

RF, RB = (-0.15, 0.17, 0.2), (-0.15, 0.17, -0.2)
LE, TP, TE, C = (-0.62, 0.27, 0.15), (-1.12, 0.24, -0.3), (-0.6, 0.15, -0.32), (-0.52, 0.29, -0.06)
wing = og.fan(C, [RF, LE, TP, TE, RB])


def sag(v):
    s = max(0.0, abs(v.x) - 0.15) / 0.97
    v.y -= 0.05 * s * s
    return v


parts = {
    "body": {"polys": body, "mats": ["paper_slate", "paper_slate_dk"]},
    "head": {"polys": head, "mats": ["paper_slate", "paper_slate", "paper_teal", "paper_coral"],
             "pivot": (0, 0.2, 0.3)},
    **og.wing_pair(wing, (-0.15, 0.17, 0.0), mats=["paper_slate", "paper_slate_dk"], subdivide=1, bend=sag,
                   paint=lambda c: 1 if abs(c.x) > 0.78 else 0),
}
og.build_bird("bird_pigeon", args, pal, parts)
