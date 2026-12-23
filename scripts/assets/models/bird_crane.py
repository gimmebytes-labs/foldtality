"""Origami crane (orizuru): Level 1 target ('goose' type in src/models/birds.ts).

Classic folded crane in flight: diamond body, thin pleated neck with a reverse-folded
head (coral crown), thin tail spike and two broad, gently curved wing sheets.

Node tree (three.js axes, faces +Z, origin = body centre):

    bird_crane
      body       keel + tail spike
      head       neck + head, pivot at the neck base (nod = rotation.x)
      wing_l     pivot at the left wing root (flap = rotation.z)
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

body = og.body_diamond(F=(0, 0.02, 0.42), B=(0, 0.04, -0.42), T=(0, 0.26, 0), D=(0, -0.2, 0.02), half_w=0.16)
# Tail spike: a thin three-sided blade folded up and back.
tL, tR, tK, tip = (-0.05, 0.06, -0.3), (0.05, 0.06, -0.3), (0, -0.08, -0.36), (0, 0.7, -1.0)
body += [([tL, tK, tip], 0), ([tK, tR, tip], 0), ([tR, tL, tip], 0)]

nL, nR, nK, N = (-0.05, 0.06, 0.3), (0.05, 0.06, 0.3), (0, -0.08, 0.36), (0, 0.78, 0.92)
H, hL, hR, hK = (0, 0.64, 1.2), (-0.035, 0.75, 0.99), (0.035, 0.75, 0.99), (0, 0.68, 0.95)
head = [([nL, nK, N], 0), ([nK, nR, N], 0), ([nR, nL, N], 0),
        ([N, hL, H], 1), ([N, H, hR], 1), ([hL, hK, H], 0), ([hK, hR, H], 0)]

RF, RB = (-0.12, 0.13, 0.3), (-0.12, 0.13, -0.32)
LE, TP, TE, C = (-0.9, 0.3, 0.16), (-1.75, 0.42, -0.3), (-0.85, 0.18, -0.45), (-0.72, 0.33, -0.08)
wing = og.fan(C, [RF, LE, TP, TE, RB])


def sag(v):
    s = max(0.0, abs(v.x) - 0.12) / 1.63
    v.y -= 0.07 * s * s - 0.03 * s
    return v


parts = {
    "body": {"polys": body, "mats": ["paper_white"], "subdivide": 1},
    "head": {"polys": head, "mats": ["paper_white", "paper_coral"], "pivot": (0, 0.06, 0.32)},
    **og.wing_pair(wing, (-0.12, 0.13, 0.0), mats=["paper_white"], subdivide=1, bend=sag),
}
og.build_bird("bird_crane", args, pal, parts)
