"""Terminal 1: towbarless aircraft pushback tug (built in bpy after two fal.ai attempts came back
as pickup trucks; the real thing is a knee-high slab, which is easy to model directly).

About 5.2 x 2.6 m and 1.1 m tall (cab bubble 1.7 m). Mustard body, cream bumpers, sunken cab
on the front-left corner, nose-wheel cradle at the back. Front (driving direction) faces -Y.

    t1_pushback_tug
      tug_body       slab body, bumpers, cradle
      tug_cab        cab bubble + window band
      tug_beacon     amber beacon (ft_light_amber, blink via emissiveIntensity)
      tug_wheel_0..3 pivot on the axle, roll = rotation.x in three.js
"""

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import ftasset as ft  # noqa: E402

L, W, H = 5.2, 2.6, 0.75
Z0 = 0.35

args = ft.parse_args()
ft.reset_scene()
pal = ft.Palette(args.palette)
mustard, trim, rubber, dark = pal.mat("signal_mustard"), pal.mat("trim_cream"), pal.mat("drone_rubber"), pal.mat("window_dark")

root = ft.empty("t1_pushback_tug")
ft.tag(root, ft_asset="t1_pushback_tug", ft_world="terminal1")

body = ft.bm_mat(ft.bm_rounded_slab(W, L, H, 0.5, 5, "XY", (0, 0, Z0 + H / 2)), 0)
top = ft.bm_mat(ft.bm_rounded_slab(W - 0.3, L - 0.6, 0.12, 0.4, 5, "XY", (0, 0.1, Z0 + H + 0.06)), 0)
bumpers = [ft.bm_mat(ft.bm_rounded_slab(W + 0.1, 0.3, 0.32, 0.12, 3, "XY", (0, y, Z0 + 0.22)), 1) for y in (-L / 2, L / 2)]
cradle = [ft.bm_mat(ft.bm_rounded_slab(0.28, 1.3, 0.22, 0.08, 2, "XY", (x, L / 2 - 0.55, Z0 + H + 0.2)), 2)
          for x in (-0.55, 0.55)]
stripe = ft.bm_mat(ft.bm_rounded_slab(W + 0.02, L - 0.6, 0.1, 0.45, 5, "XY", (0, 0, Z0 + H * 0.62)), 1)
ft.mesh("tug_body", ft.bm_merge(body, top, *bumpers, *cradle, stripe), [mustard, trim, rubber], root, bevel=0.04, segments=2)

CX, CY = -W / 2 + 0.6, -L / 2 + 0.85
cab = ft.bm_mat(ft.bm_rounded_slab(1.0, 1.2, 0.62, 0.38, 5, "XY", (CX, CY, Z0 + H + 0.31)), 0)
glass = ft.bm_mat(ft.bm_rounded_slab(1.04, 1.24, 0.26, 0.4, 5, "XY", (CX, CY, Z0 + H + 0.4)), 1)
ft.mesh("tug_cab", ft.bm_merge(cab, glass), [trim, dark], root, bevel=0.04, segments=2)
ft.mesh("tug_beacon", ft.bm_cylinder(0.11, 0.16, 14, center=(CX, CY, Z0 + H + 0.7)), pal.mat("light_amber"), root,
        bevel=0.03, segments=2)

for i, (x, y) in enumerate([(-W / 2 + 0.35, -L / 2 + 0.9), (W / 2 - 0.35, -L / 2 + 0.9),
                            (-W / 2 + 0.35, L / 2 - 0.9), (W / 2 - 0.35, L / 2 - 0.9)]):
    wheel = ft.empty(f"tug_wheel_{i}", root, location=(x, y, 0.36))
    ft.tag(wheel, ft_role="wheel")
    tyre = ft.bm_mat(ft.bm_cylinder(0.36, 0.34, 20, axis="X"), 0)
    hub = ft.bm_mat(ft.bm_cylinder(0.18, 0.36, 14, axis="X"), 1)
    ft.mesh(f"tug_wheel_{i}_mesh", ft.bm_merge(tyre, hub), [rubber, trim], wheel, bevel=0.05, segments=2)

ft.finish("t1_pushback_tug", args, extras={"length_m": L})
