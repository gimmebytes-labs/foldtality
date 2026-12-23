"""Terminal 1: airport control tower (backdrop silhouette, blue hour).

Tapered cream shaft with a sage band, a wide glazed cab with warm interior glow, a
coral obstruction beacon and a rotating radar on a mast. About 30 m tall, sized to
read from the viewing deck as a mid-distance landmark.

Node tree (three.js: ``gltf.scene.getObjectByName(...)``):

    t1_control_tower
      tower_shaft       shaft, base, service balcony
      tower_cab         cab walls, roof, mullions
      tower_glass       cab glazing (ft_glass_terminal, faint warm glow)
      tower_beacon      obstruction light (ft_light_coral, blink via emissiveIntensity)
      tower_radar       pivot on the mast axis, spin = rotation.y in three.js
"""

import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import ftasset as ft  # noqa: E402
from mathutils import Matrix  # noqa: E402

SHAFT_H = 22.0
CAB_Z = SHAFT_H + 1.2
CAB_H = 3.6

args = ft.parse_args()
ft.reset_scene()
pal = ft.Palette(args.palette)
trim, sage, plum = pal.mat("trim_cream"), pal.mat("plaster_sage"), pal.mat("roof_plum")
steel, glass = pal.mat("steel_soft"), pal.mat("glass_terminal")

root = ft.empty("t1_control_tower")
ft.tag(root, ft_asset="t1_control_tower", ft_world="terminal1")

# --- Shaft: lathe profile, wide foot, slim waist, flared head ------------------------
shaft = ft.bm_mat(ft.bm_revolve([
    (0.0, 0.0), (4.2, 0.0), (4.2, 0.6), (3.4, 1.0), (2.5, 3.0), (2.1, 12.0), (2.2, 19.5),
    (3.4, SHAFT_H - 0.6), (4.6, SHAFT_H), (4.6, SHAFT_H + 0.5), (0.0, SHAFT_H + 0.5)], segments=28), 0)
band = ft.bm_mat(ft.bm_revolve([(0.0, 8.0), (2.25, 8.0), (2.25, 9.4), (0.0, 9.4)], segments=28), 1)
balcony = ft.bm_mat(ft.bm_torus(4.75, 0.09, 48, 6, center=(0, 0, SHAFT_H + 1.0)), 2)
posts = [ft.bm_mat(ft.bm_cylinder(0.05, 0.5, 6, center=(4.75 * math.cos(a), 4.75 * math.sin(a), SHAFT_H + 0.75)), 2)
         for a in (i * math.tau / 16 for i in range(16))]
ft.mesh("tower_shaft", ft.bm_merge(shaft, band, balcony, *posts), [trim, sage, steel], root, bevel=0.07, segments=2)

# --- Cab: octagon-ish lathe, sloped glazing, roof cap --------------------------------
cab_floor = ft.bm_mat(ft.bm_revolve([(0.0, CAB_Z - 0.7), (3.9, CAB_Z - 0.7), (4.3, CAB_Z), (0.0, CAB_Z)], segments=12), 0)
roof = ft.bm_mat(ft.bm_revolve([(0.0, CAB_Z + CAB_H), (5.0, CAB_Z + CAB_H), (5.0, CAB_Z + CAB_H + 0.45),
                                (3.2, CAB_Z + CAB_H + 1.0), (0.0, CAB_Z + CAB_H + 1.05)], segments=12), 1)
mullions = []
for i in range(12):
    a = (i + 0.5) * math.tau / 12
    m = ft.bm_box((0.16, 0.16, CAB_H + 0.2))
    # Lean outwards with the glazing (wider at the top, like real tower cabs).
    ft.bm_transform(m, Matrix.Translation((4.55 * math.cos(a), 4.55 * math.sin(a), CAB_Z + CAB_H / 2))
                    @ Matrix.Rotation(a, 4, "Z") @ Matrix.Rotation(math.radians(-8), 4, "Y"))
    mullions.append(ft.bm_mat(m, 0))
ft.mesh("tower_cab", ft.bm_merge(cab_floor, roof, *mullions), [trim, plum], root, bevel=0.06, segments=3, angle=25.0)
ft.mesh("tower_glass", ft.bm_revolve([(4.2, CAB_Z), (4.42, CAB_Z), (4.92, CAB_Z + CAB_H), (4.7, CAB_Z + CAB_H)],
                                     segments=12), glass, root, bevel=0.03, segments=2)

# --- Mast with beacon and radar ------------------------------------------------------
top = CAB_Z + CAB_H + 1.05
mast = ft.bm_cylinder(0.16, 2.4, 10, center=(0, 0, top + 1.2))
ft.mesh("tower_mast", mast, steel, root, bevel=0.02)
ft.mesh("tower_beacon", ft.bm_cylinder(0.28, 0.45, 14, center=(1.8, 0, top + 0.25)), pal.mat("light_coral"), root,
        bevel=0.08, segments=2)

radar = ft.empty("tower_radar", root, location=(0, 0, top + 2.4))
ft.tag(radar, ft_role="spin", ft_spin_axis="y")
hub = ft.bm_mat(ft.bm_cylinder(0.32, 0.4, 14, center=(0, 0, 0.2)), 0)
arm = ft.bm_mat(ft.bm_box((0.18, 0.9, 0.18), (0, 0.4, 0.5)), 0)
dish = ft.bm_box((3.4, 0.26, 0.9))
ft.bm_transform(dish, Matrix.Translation((0, 0.9, 0.75)) @ Matrix.Rotation(math.radians(12), 4, "X"))
ft.mesh("tower_radar_dish", ft.bm_merge(hub, arm, ft.bm_mat(dish, 1)), [steel, trim], radar, bevel=0.06, segments=2)

ft.finish("t1_control_tower", args, extras={"radar_node": "tower_radar", "height_m": round(top + 3.4, 2)})
