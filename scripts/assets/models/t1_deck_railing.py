"""Terminal 1: viewing-deck railing kit (foreground, next to the folding table).

Modules sit side by side along X in the file; clone a module node and reset its
position in the game (like skyline_kit). Each module has its pivot at its own
bottom-centre, front faces -Y (three.js +Z, towards the runway).

    t1_deck_railing
      railing_segment      4 m: posts, glass panes, cream handrail
        railing_segment_frame, railing_segment_glass
      railing_end_post     chunky end/corner post with a coral cap
      deck_viewer          coin-operated binocular viewer
        deck_viewer_stand
        deck_viewer_head   pivot on the yoke, pan = rotation.y, tilt = rotation.x
"""

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import ftasset as ft  # noqa: E402

SEG_W = 4.0
RAIL_H = 1.1

args = ft.parse_args()
ft.reset_scene()
pal = ft.Palette(args.palette)
trim, steel, glass = pal.mat("trim_cream"), pal.mat("steel_soft"), pal.mat("glass_terminal")
teal, coral, dark = pal.mat("plaster_teal"), pal.mat("awning"), pal.mat("lens")

kit = ft.empty("t1_deck_railing")
ft.tag(kit, ft_asset="t1_deck_railing", ft_world="terminal1", ft_segment_m=SEG_W)

# --- 4 m railing segment ---------------------------------------------------------------
seg = ft.empty("railing_segment", kit, location=(-4.0, 0, 0))
ft.tag(seg, ft_role="kit_module", ft_width_m=SEG_W)
parts = []
for x in (-SEG_W / 2 + 0.06, 0.0, SEG_W / 2 - 0.06):
    parts.append(ft.bm_mat(ft.bm_rounded_slab(0.1, 0.1, RAIL_H, 0.03, 2, "XY", (x, 0, RAIL_H / 2)), 1))
rail = ft.bm_cylinder(0.055, SEG_W, 14, axis="X", center=(0, 0, RAIL_H))
parts.append(ft.bm_mat(rail, 0))
parts.append(ft.bm_mat(ft.bm_box((SEG_W, 0.08, 0.06), (0, 0, 0.12)), 1))
ft.mesh("railing_segment_frame", ft.bm_merge(*parts), [trim, steel], seg, bevel=0.012, segments=2)
panes = [ft.bm_rounded_slab(SEG_W / 2 - 0.2, RAIL_H - 0.3, 0.025, 0.06, 3, "XZ", (sx * (SEG_W / 4), 0, 0.15 + (RAIL_H - 0.3) / 2))
         for sx in (-1, 1)]
ft.mesh("railing_segment_glass", ft.bm_merge(*panes), glass, seg, bevel=0.006, segments=1)

# --- End / corner post ----------------------------------------------------------------
post = ft.empty("railing_end_post", kit, location=(0, 0, 0))
ft.tag(post, ft_role="kit_module")
body = ft.bm_mat(ft.bm_rounded_slab(0.26, 0.26, RAIL_H + 0.1, 0.06, 3, "XY", (0, 0, (RAIL_H + 0.1) / 2)), 0)
cap = ft.bm_mat(ft.bm_cylinder(0.17, 0.12, 16, center=(0, 0, RAIL_H + 0.16)), 1)
ft.mesh("railing_end_post_body", ft.bm_merge(body, cap), [trim, coral], post, bevel=0.02, segments=2)

# --- Binocular viewer ------------------------------------------------------------------
viewer = ft.empty("deck_viewer", kit, location=(3.0, 0, 0))
ft.tag(viewer, ft_role="kit_module")
stand = ft.bm_merge(
    ft.bm_mat(ft.bm_cylinder(0.26, 0.08, 18, center=(0, 0, 0.04)), 0),
    ft.bm_mat(ft.bm_cylinder(0.07, 1.05, 12, radius_top=0.06, center=(0, 0, 0.6)), 0),
    ft.bm_mat(ft.bm_cylinder(0.12, 0.1, 14, center=(0, 0, 1.15)), 1))
ft.mesh("deck_viewer_stand", stand, [teal, trim], viewer, bevel=0.015, segments=2)
head = ft.empty("deck_viewer_head", viewer, location=(0, 0, 1.25))
ft.tag(head, ft_role="pan_tilt")
housing = ft.bm_mat(ft.bm_rounded_slab(0.46, 0.34, 0.3, 0.12, 4, "XY", (0, 0, 0.1)), 0)
tubes = [ft.bm_mat(ft.bm_cylinder(0.07, 0.2, 14, axis="Y", center=(x, -0.24, 0.12)), 1) for x in (-0.1, 0.1)]
lenses = [ft.bm_mat(ft.bm_cylinder(0.05, 0.02, 14, axis="Y", center=(x, -0.345, 0.12)), 2) for x in (-0.1, 0.1)]
eyes = [ft.bm_mat(ft.bm_cylinder(0.045, 0.1, 12, axis="Y", center=(x, 0.2, 0.14)), 1) for x in (-0.09, 0.09)]
coin = ft.bm_mat(ft.bm_box((0.12, 0.06, 0.03), (0.16, 0.0, 0.26)), 3)
ft.mesh("deck_viewer_binoculars", ft.bm_merge(housing, *tubes, *lenses, *eyes, coin), [teal, trim, dark, coral], head,
        bevel=0.012, segments=2)

ft.finish("t1_deck_railing", args, pivot="origin",
          extras={"modules": ["railing_segment", "railing_end_post", "deck_viewer"], "rail_height_m": RAIL_H})
