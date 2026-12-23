"""Hype Lab: motivational whiteboard "Move fast and fold things" on a rolling stand.

The headline is real extruded geometry (no texture needed). The board surface below it
carries UVs for an optional CanvasTexture (``whiteboard_surface``, material
``ft_whiteboard``), e.g. a scribbled "roadmap to AGI". Front faces -Y.

    hl_whiteboard
      whiteboard_frame     cream frame, marker tray, rolling stand
      whiteboard_surface   writable area (UV 0..1)
      whiteboard_headline  "MOVE FAST AND FOLD THINGS" (ft_marker_ink + coral FOLD)
      whiteboard_notes     a few sticky notes
"""

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import ftasset as ft  # noqa: E402

BW, BH = 2.4, 1.4
BZ = 0.75 + BH / 2

args = ft.parse_args()
ft.reset_scene()
pal = ft.Palette(args.palette)
trim, steel, rubber = pal.mat("trim_cream"), pal.mat("steel_soft"), pal.mat("drone_rubber")
ink, coral, board = pal.mat("marker_ink"), pal.mat("awning"), pal.mat("whiteboard")

root = ft.empty("hl_whiteboard")
ft.tag(root, ft_asset="hl_whiteboard", ft_world="hype_lab", ft_headline="Move fast and fold things")

frame = ft.bm_mat(ft.bm_rounded_slab(BW + 0.12, BH + 0.12, 0.05, 0.06, 3, "XZ", (0, 0, BZ)), 0)
tray = ft.bm_mat(ft.bm_rounded_slab(BW * 0.7, 0.08, 0.03, 0.02, 2, "XY", (0, -0.06, BZ - BH / 2 - 0.02)), 0)
stand = []
for x in (-BW / 2 + 0.1, BW / 2 - 0.1):
    stand.append(ft.bm_mat(ft.bm_cylinder(0.025, BZ + BH / 2 - 0.1, 10, center=(x, 0.04, (BZ + BH / 2 - 0.1) / 2 + 0.08)), 1))
    stand.append(ft.bm_mat(ft.bm_cylinder(0.025, 0.6, 10, axis="Y", center=(x, 0.04, 0.1)), 1))
    for y in (-0.24, 0.32):
        stand.append(ft.bm_mat(ft.bm_cylinder(0.04, 0.03, 12, axis="X", center=(x, y, 0.04)), 2))
markers = [ft.bm_mat(ft.bm_cylinder(0.012, 0.12, 8, axis="X", center=(x, -0.07, BZ - BH / 2 - 0.0)), 3 if i else 4)
           for i, x in enumerate((-0.3, -0.12, 0.08))]
ft.mesh("whiteboard_frame", ft.bm_merge(frame, tray, *stand, *markers), [trim, steel, rubber, ink, coral], root,
        bevel=0.008, segments=2)
ft.tag(ft.mesh("whiteboard_surface", ft.bm_plane_rounded(BW, BH, 0.03, 2, "XZ", (0, -0.027, BZ)), board, root),
       ft_role="canvas_screen")

# Headline in two lines: "MOVE FAST AND" / "FOLD THINGS" with a coral FOLD.
line1 = ft.bm_mat(ft.bm_text("MOVE FAST AND", 0.2, 0.012, (0, -0.034, BZ + 0.38)), 0)
fold = ft.bm_mat(ft.bm_text("FOLD", 0.24, 0.014, (-0.5, -0.035, BZ + 0.1)), 1)
things = ft.bm_mat(ft.bm_text("THINGS", 0.24, 0.012, (0.32, -0.034, BZ + 0.1)), 0)
ft.mesh("whiteboard_headline", ft.bm_merge(line1, fold, things), [ink, coral], root, smooth=False)

notes = []
for i, (x, z) in enumerate([(-0.85, BZ - 0.35), (-0.62, BZ - 0.42), (0.7, BZ - 0.3), (0.92, BZ - 0.4)]):
    notes.append(ft.bm_mat(ft.bm_box((0.16, 0.006, 0.16), (x, -0.032, z)), i % 3))
ft.mesh("whiteboard_notes", ft.bm_merge(*notes),
        [pal.mat("signal_mustard"), pal.mat("plaster_rose"), pal.mat("plaster_teal")], root, bevel=0.002, segments=1)

ft.finish("hl_whiteboard", args, allow_hard_edges=100000, extras={"headline": "Move fast and fold things"})
