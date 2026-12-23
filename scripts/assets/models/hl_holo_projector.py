"""Hype Lab: hologram projector pedestal for the "AGI" hologram.

Stepped round plinth with a coral trim ring, a glowing emitter lens and a soft
translucent light cone (alphaMode BLEND). The game spawns its hologram content at the
``holo_anchor`` empty (top of the cone) and can pulse ``holo_emitter`` / ``holo_beam``.

    hl_holo_projector
      holo_base       plinth, trim ring, vents
      holo_emitter    lens + glow ring (ft_light_teal)
      holo_anchor     empty, 1.9 m above the floor (spawn the hologram here)
        holo_beam     translucent cone (ft_holo_beam, alpha 0.32)
"""

import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import ftasset as ft  # noqa: E402

args = ft.parse_args()
ft.reset_scene()
pal = ft.Palette(args.palette)
trim, server, coral = pal.mat("trim_cream"), pal.mat("server_shell"), pal.mat("awning")

root = ft.empty("hl_holo_projector")
ft.tag(root, ft_asset="hl_holo_projector", ft_world="hype_lab")

plinth = ft.bm_mat(ft.bm_revolve([(0.0, 0.0), (0.72, 0.0), (0.72, 0.16), (0.6, 0.2), (0.56, 0.5), (0.44, 0.56),
                                  (0.42, 0.68), (0.0, 0.68)], segments=36), 0)
ring = ft.bm_mat(ft.bm_torus(0.62, 0.035, 48, 8, center=(0, 0, 0.22)), 1)
vents = []
for i in range(8):
    a = i * math.tau / 8
    vents.append(ft.bm_mat(ft.bm_box((0.08, 0.03, 0.18), (0.585 * math.cos(a), 0.585 * math.sin(a), 0.36)), 2))
ft.mesh("holo_base", ft.bm_merge(plinth, ring, *vents), [trim, coral, server], root, bevel=0.015, segments=2)

lens = ft.bm_revolve([(0.0, 0.68), (0.26, 0.68), (0.22, 0.73), (0.0, 0.75)], segments=28)
glow = ft.bm_torus(0.33, 0.025, 36, 6, center=(0, 0, 0.69))
ft.mesh("holo_emitter", ft.bm_merge(lens, glow), pal.mat("light_teal"), root, bevel=0.006, segments=1)
# The beam hangs under the anchor: an empty without children would be pruned by gltf-transform.
anchor = ft.tag(ft.empty("holo_anchor", root, location=(0, 0, 1.9)), ft_role="anchor")
ft.mesh("holo_beam", ft.bm_cylinder(0.22, 1.2, 32, radius_top=0.62, center=(0, 0, 0.75 + 0.6)), pal.mat("holo_beam"),
        anchor, location=(0, 0, -1.9), smooth=True)

ft.finish("hl_holo_projector", args, allow_hard_edges=64, extras={"anchor_height_m": 1.9})
