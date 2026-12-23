"""Terminal 1: gate facade seen from the viewing deck (blue hour).

A 24 m wide terminal pier section: cream plinth, a tall glass curtain wall with soft
mullions and warm interior glow, a gently curved coral-trimmed roof canopy, a gate sign
panel and a jet bridge whose rotunda pivot lets the game swing it towards FL-404.

Front faces -Y (three.js +Z). Node tree:

    t1_gate_facade
      gate_structure     plinth, piers, back wall
      gate_glass         curtain wall glazing (ft_glass_terminal)
      gate_mullions      mullion grid
      gate_roof          curved canopy + coral fascia
      gate_sign          sign panel face (ft_screen, UV 0..1, swap for a CanvasTexture "GATE F4/04")
      gate_sign_frame    sign housing
      jet_bridge         pivot on the rotunda axis, swing = rotation.y in three.js
        jet_bridge_tunnel, jet_bridge_cab, jet_bridge_legs
"""

import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import ftasset as ft  # noqa: E402
from mathutils import Matrix  # noqa: E402

W, D, H = 24.0, 8.0, 9.0
PLINTH = 1.2
FRONT = -D / 2

args = ft.parse_args()
ft.reset_scene()
pal = ft.Palette(args.palette)
trim, sand, coral = pal.mat("trim_cream"), pal.mat("plaster_sand"), pal.mat("awning")
steel, glass, teal = pal.mat("steel_soft"), pal.mat("glass_terminal"), pal.mat("plaster_teal")

root = ft.empty("t1_gate_facade")
ft.tag(root, ft_asset="t1_gate_facade", ft_world="terminal1", ft_width_m=W)

# --- Structure: plinth, end piers, back wall -----------------------------------------
plinth = ft.bm_mat(ft.bm_rounded_slab(W + 0.6, D + 0.6, PLINTH, 0.4, 4, "XY", (0, 0, PLINTH / 2)), 0)
piers = [ft.bm_mat(ft.bm_rounded_slab(1.4, D, H - PLINTH, 0.35, 4, "XY", (x, 0, PLINTH + (H - PLINTH) / 2)), 1)
         for x in (-W / 2 + 0.7, W / 2 - 0.7)]
back = ft.bm_mat(ft.bm_rounded_slab(W - 1.4, 0.6, H - PLINTH, 0.2, 3, "XY", (0, D / 2 - 0.3, PLINTH + (H - PLINTH) / 2)), 1)
ft.mesh("gate_structure", ft.bm_merge(plinth, *piers, back), [trim, sand], root, bevel=0.08, segments=2)

# --- Curtain wall: glass slab + mullion grid -----------------------------------------
GW, GH = W - 2.8, H - PLINTH - 0.9
gz = PLINTH + GH / 2 + 0.1
ft.mesh("gate_glass", ft.bm_rounded_slab(GW, GH, 0.12, 0.1, 2, "XZ", (0, FRONT + 0.4, gz)), glass, root,
        bevel=0.02, segments=1)
cols, rows = 9, 3
mull = []
for i in range(cols + 1):
    x = -GW / 2 + i * GW / cols
    mull.append(ft.bm_box((0.18, 0.3, GH), (x, FRONT + 0.3, gz)))
for j in range(rows + 1):
    z = PLINTH + 0.1 + j * GH / rows
    mull.append(ft.bm_box((GW, 0.3, 0.16), (0, FRONT + 0.3, z)))
ft.mesh("gate_mullions", ft.bm_merge(*mull), trim, root, bevel=0.03, segments=2)

# --- Roof: curved canopy (arched slab) with coral fascia -----------------------------
roof = []
SEG = 14
for i in range(SEG):
    t0, t1 = i / SEG, (i + 1) / SEG
    y0, y1 = FRONT - 2.2 + t0 * (D + 2.6), FRONT - 2.2 + t1 * (D + 2.6)
    z0 = H + 0.9 * math.sin(math.pi * t0)
    z1 = H + 0.9 * math.sin(math.pi * t1)
    seg = ft.bm_box((W + 1.6, abs(y1 - y0) + 0.05, 0.35))
    ang = math.atan2(z1 - z0, y1 - y0)
    ft.bm_transform(seg, Matrix.Translation((0, (y0 + y1) / 2, (z0 + z1) / 2)) @ Matrix.Rotation(ang, 4, "X"))
    roof.append(ft.bm_mat(seg, 0))
fascia = ft.bm_mat(ft.bm_rounded_slab(W + 1.8, 0.7, 0.3, 0.12, 2, "XZ", (0, FRONT - 2.25, H - 0.05)), 1)
ft.mesh("gate_roof", ft.bm_merge(*roof, fascia), [trim, coral], root, bevel=0.06, segments=2)

# --- Gate sign ------------------------------------------------------------------------
SX, SZ = -W / 2 + 4.2, PLINTH + GH + 0.2
ft.mesh("gate_sign_frame", ft.bm_rounded_slab(4.4, 1.5, 0.3, 0.3, 4, "XZ", (SX, FRONT - 0.05, SZ)), teal, root,
        bevel=0.04, segments=2)
ft.tag(ft.mesh("gate_sign", ft.bm_plane_rounded(4.0, 1.15, 0.22, 4, "XZ", (SX, FRONT - 0.22, SZ)),
               pal.mat("screen"), root), ft_role="canvas_screen")

# --- Jet bridge: rotunda + telescoping tunnel + cab, pivot on the rotunda axis ---------
RX = W / 2 - 5.0
bridge = ft.empty("jet_bridge", root, location=(RX, FRONT - 0.6, 0))
ft.tag(bridge, ft_role="swing", ft_swing_axis="y")
rotunda = ft.bm_mat(ft.bm_cylinder(1.6, 3.2, 20, center=(0, -1.0, 5.4)), 0)
tunnel = ft.bm_mat(ft.bm_rounded_slab(2.8, 2.9, 10.0, 0.7, 4, "XY", (0, 0, 0)), 0)
ft.bm_transform(tunnel, Matrix.Translation((0, -7.2, 5.4)) @ Matrix.Rotation(math.pi / 2, 4, "X"))
stripe = ft.bm_mat(ft.bm_box((2.86, 10.0, 0.3), (0, -7.2, 4.5)), 1)
ft.mesh("jet_bridge_tunnel", ft.bm_merge(rotunda, tunnel, stripe), [trim, coral], bridge, bevel=0.06, segments=2)
cab = ft.bm_mat(ft.bm_rounded_slab(3.4, 3.4, 3.3, 0.6, 4, "XY", (0, -13.6, 5.4)), 0)
bellows = ft.bm_mat(ft.bm_rounded_slab(2.6, 0.8, 2.8, 0.3, 3, "XY", (0, -15.6, 5.4)), 1)
ft.mesh("jet_bridge_cab", ft.bm_merge(cab, bellows), [trim, pal.mat("window_dark")], bridge, bevel=0.06, segments=2)
legs = [ft.bm_mat(ft.bm_cylinder(0.22, 3.8, 10, center=(x, -12.4, 1.9)), 0) for x in (-0.9, 0.9)]
wheels = [ft.bm_mat(ft.bm_cylinder(0.45, 0.35, 16, axis="X", center=(x, -12.4, 0.45)), 1) for x in (-0.9, 0.9)]
ft.mesh("jet_bridge_legs", ft.bm_merge(*legs, *wheels), [steel, pal.mat("drone_rubber")], bridge, bevel=0.04, segments=2)

ft.finish("t1_gate_facade", args, pivot_filter=lambda o: not o.name.startswith("jet_bridge"),
          extras={"width_m": W, "jet_bridge_node": "jet_bridge"})
