"""Courier drone: Level 2 target ('drone' type in src/models/birds.ts).

Soft hard-surface toy quadcopter in the Tidepost palette: coral shell with a cream dome
and two glowing teal eyes, cream arms, teal rotor guards and a kraft-paper parcel hanging
from two straps. Everything is bevelled (no hard 90° edges).

Node tree (three.js: ``gltf.scene.getObjectByName(...)``; origin = body centre):

    courier_drone
      drone_body     shell + dome + eyes
      drone_frame    arms, motor pods, rotor guards
      rotor_0..3     pivot on the motor axis, spin = rotation.y in three.js
      parcel         parcel + tape + straps, pivot at the strap top (drop it on a hit)
"""

import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import ftasset as ft  # noqa: E402
from mathutils import Matrix  # noqa: E402

args = ft.parse_args()
ft.reset_scene()
pal = ft.Palette(args.palette)
shell, cream, teal = pal.mat("drone_shell"), pal.mat("drone_cream"), pal.mat("drone_teal")
rubber, kraft, tape, eye = pal.mat("drone_rubber"), pal.mat("kraft"), pal.mat("tape"), pal.mat("drone_eye")

root = ft.empty("courier_drone")

# --- Body: rounded shell, cream dome on top, two eyes on the front (-Y) -------------
body = ft.bm_mat(ft.bm_rounded_slab(0.62, 0.5, 0.2, 0.16, segs=6, plane="XY"), 0)
dome = ft.bm_mat(ft.bm_revolve([(0.0, 0.0), (0.2, 0.0), (0.19, 0.05), (0.15, 0.1), (0.08, 0.128), (0.0, 0.132)],
                               segments=16, center=(0, 0.02, 0.09)), 1)
eyes = [ft.bm_mat(ft.bm_cylinder(0.045, 0.03, 14, axis="Y", center=(x, -0.245, 0.01)), 2) for x in (-0.12, 0.12)]
ft.mesh("drone_body", ft.bm_merge(body, dome, *eyes), [shell, cream, eye], root, bevel=0.012, segments=2)

# --- Frame: 4 arms, motor pods and rotor guards --------------------------------------
MOTORS = [(-0.6, -0.46), (0.6, -0.46), (-0.6, 0.46), (0.6, 0.46)]
frame = []
for mx, my in MOTORS:
    length = math.hypot(mx, my) - 0.12
    ang = math.atan2(my, mx)
    arm = ft.bm_cylinder(0.035, length, 10, axis="X", center=(length / 2 + 0.12, 0, 0.02))
    ft.bm_transform(arm, Matrix.Rotation(ang, 4, "Z"))
    frame.append(ft.bm_mat(arm, 0))
    frame.append(ft.bm_mat(ft.bm_cylinder(0.07, 0.12, 16, center=(mx, my, 0.04)), 1))
    frame.append(ft.bm_mat(ft.bm_torus(0.29, 0.022, 24, 6, center=(mx, my, 0.09)), 2))
    # Two struts from the pod to the guard ring.
    for a in (ang + math.pi / 2, ang - math.pi / 2):
        strut = ft.bm_cylinder(0.014, 0.22, 6, axis="X", center=(0.18, 0, 0))
        ft.bm_transform(strut, Matrix.Translation((mx, my, 0.09)) @ Matrix.Rotation(a, 4, "Z"))
        frame.append(ft.bm_mat(strut, 2))
ft.mesh("drone_frame", ft.bm_merge(*frame), [cream, rubber, teal], root, bevel=0.006, segments=1)

# --- Rotors: hub + two blades each, pivot on the motor axis --------------------------
for i, (mx, my) in enumerate(MOTORS):
    hub = ft.bm_mat(ft.bm_cylinder(0.035, 0.04, 12, center=(0, 0, 0)), 1)
    blades = []
    for a in (0.0, math.pi):
        b = ft.bm_rounded_slab(0.24, 0.06, 0.012, 0.028, segs=3, plane="XY", center=(0.14, 0, 0))
        ft.bm_transform(b, Matrix.Rotation(a + i * 0.7, 4, "Z") @ Matrix.Rotation(math.radians(8), 4, "X"))
        blades.append(ft.bm_mat(b, 0))
    ft.mesh(f"rotor_{i}", ft.bm_merge(hub, *blades), [cream, rubber], root, location=(mx, my, 0.13),
            bevel=0.004, segments=1)

# --- Parcel: kraft box with tape, hanging from two straps -----------------------------
box = ft.bm_mat(ft.bm_box((0.36, 0.3, 0.28), (0, 0, -0.3)), 0)
band = ft.bm_mat(ft.bm_box((0.372, 0.07, 0.292), (0, 0, -0.3)), 1)
band2 = ft.bm_mat(ft.bm_box((0.07, 0.312, 0.292), (0, 0, -0.3)), 1)
straps = [ft.bm_mat(ft.bm_cylinder(0.012, 0.16, 6, center=(x, 0, -0.08)), 2) for x in (-0.12, 0.12)]
ft.mesh("parcel", ft.bm_merge(box, band, band2, *straps), [kraft, tape, rubber], root, location=(0, 0, -0.1),
        bevel=0.018, segments=2)

ft.finish("courier_drone", args, pivot="origin")
