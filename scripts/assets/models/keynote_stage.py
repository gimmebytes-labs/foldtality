"""Keynote stage (Level 3): deck, keynote screen, speaker towers, podium.

Same footprint as the procedural stage in src/models/biomes/applePark.ts
(deck 26 x 9 m, top at 1.2 m, screen 22 x 11 m). Front faces -Y (three.js +Z).

Nodes: keynote_stage > stage_deck, stage_trim, stage_screen (ft_screen, UV 0..1,
swap for the keynote CanvasTexture), stage_screen_frame, speaker_tower_left,
speaker_tower_right, podium, stage_footlights.
"""

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import ftasset as ft  # noqa: E402

DECK_W, DECK_D, DECK_H = 26.0, 9.0, 1.2

args = ft.parse_args()
ft.reset_scene()
pal = ft.Palette(args.palette)
root = ft.empty("keynote_stage")
ft.tag(root, ft_asset="keynote_stage")

deck = pal.mat("stage_deck")
# Two front steps (0.4 m and 0.8 m) in front of the deck centre.
steps = [ft.bm_rounded_slab(5.0, 0.75, h, 0.2, 4, "XY", (0, -DECK_D / 2 - y, h / 2))
         for h, y in ((0.4, 1.05), (0.8, 0.35))]
ft.mesh("stage_deck", ft.bm_merge(ft.bm_rounded_slab(DECK_W, DECK_D, DECK_H, 0.8, 6, "XY", (0, 0, DECK_H / 2)),
                                  *steps), deck, root, bevel=0.12)

ft.mesh("stage_trim", ft.bm_rounded_slab(DECK_W - 1.4, 0.16, 0.14, 0.07, 3, "XY",
                                         (0, -DECK_D / 2 - 0.02, DECK_H - 0.16)),
        pal.mat("stage_trim"), root, bevel=0.03, segments=2)

# Screen + frame (frame stands on two feet behind the deck centre line).
sy, sz = 3.6, 7.8
frame_parts = [ft.bm_rounded_slab(23.0, 12.0, 0.4, 0.6, 6, "XZ", (0, sy + 0.25, sz))]
for x in (-7.5, 7.5):
    frame_parts.append(ft.bm_box((0.6, 0.6, sz - 6.0 - DECK_H + 0.2), (x, sy + 0.25, DECK_H + (sz - 6.0 - DECK_H) / 2)))
ft.mesh("stage_screen_frame", ft.bm_merge(*frame_parts), pal.mat("speaker"), root, bevel=0.1)
ft.mesh("stage_screen", ft.bm_plane_rounded(22.0, 11.0, 0.35, 6, "XZ", (0, sy + 0.04, sz)),
        pal.mat("screen"), root)

# Speaker towers: rounded cabinets with three soft cones on the front face.
for side, x in (("left", -12.0), ("right", 12.0)):
    tower = ft.bm_mat(ft.bm_rounded_slab(2.0, 2.0, 9.0, 0.35, 4, "XY", (x, 2.0, DECK_H + 4.5)), 0)
    cones = [ft.bm_mat(ft.bm_cylinder(0.62 if j else 0.5, 0.18, 20, axis="Y",
                                      center=(x, 0.98, DECK_H + 2.0 + j * 2.6)), 1) for j in range(3)]
    ft.mesh(f"speaker_tower_{side}", ft.bm_merge(tower, *cones),
            [pal.mat("speaker"), pal.mat("speaker_cone")], root, bevel=0.06, segments=2)

# Podium: rounded lectern stage-right.
podium = ft.bm_merge(
    ft.bm_rounded_slab(1.4, 0.9, 1.5, 0.3, 5, "XY", (6.5, -1.5, DECK_H + 0.75)),
    ft.bm_rounded_slab(1.6, 1.0, 0.12, 0.3, 5, "XY", (6.5, -1.55, DECK_H + 1.56)),
)
ft.mesh("podium", podium, pal.mat("podium"), root, bevel=0.05)

lights = [ft.bm_cylinder(0.22, 0.35, 14, radius_top=0.14, center=(x, -3.8, DECK_H + 0.175))
          for x in (-9, -5, -1.5, 1.5, 5, 9)]
ft.mesh("stage_footlights", ft.bm_merge(*lights), pal.mat("speaker_cone"), root, bevel=0.03, segments=2)

ft.finish("keynote_stage", args, extras={"deck_top_z_m": DECK_H})
