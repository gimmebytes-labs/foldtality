"""Terminal 1: runway / taxiway light kit for the blue-hour runway in front of the deck.

Each module sits side by side along X, pivot at its own bottom-centre (ground level).
Clone a module and instance it along the runway. The glowing parts are separate
meshes with their own emissive materials so the game can pulse them (sequenced
approach strobes) by changing ``emissiveIntensity``.

    t1_runway_lights
      edge_light            stalk + amber dome     -> edge_light_lamp (ft_light_amber)
      taxi_light            flush teal taxiway stud -> taxi_light_lamp (ft_light_teal)
      approach_bar          frame with 5 white lamps -> approach_bar_lamps (ft_light_white)
      papi_unit             PAPI box, 2 white + 2 coral lenses -> papi_unit_lamps
      runway_sign           mustard sign board     -> runway_sign_face (ft_screen, UV 0..1)
"""

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import ftasset as ft  # noqa: E402

args = ft.parse_args()
ft.reset_scene()
pal = ft.Palette(args.palette)
steel, trim, mustard, tarmac = pal.mat("steel_soft"), pal.mat("trim_cream"), pal.mat("signal_mustard"), pal.mat("tarmac")
amber, teal, white, coral = pal.mat("light_amber"), pal.mat("light_teal"), pal.mat("light_white"), pal.mat("light_coral")

kit = ft.empty("t1_runway_lights")
ft.tag(kit, ft_asset="t1_runway_lights", ft_world="terminal1")


def module(name, x):
    node = ft.empty(name, kit, location=(x, 0, 0))
    ft.tag(node, ft_role="kit_module")
    return node


# Edge light: frangible stalk with an amber dome.
edge = module("edge_light", -4.0)
ft.mesh("edge_light_stalk", ft.bm_merge(ft.bm_cylinder(0.09, 0.05, 12, center=(0, 0, 0.025)),
                                        ft.bm_cylinder(0.025, 0.32, 8, center=(0, 0, 0.2))), steel, edge,
        bevel=0.006, segments=1)
ft.mesh("edge_light_lamp", ft.bm_revolve([(0.0, 0.34), (0.06, 0.34), (0.055, 0.4), (0.03, 0.44), (0.0, 0.45)],
                                         segments=14), amber, edge, bevel=0.004, segments=1)

# Taxiway stud: low dome in the tarmac.
taxi = module("taxi_light", -2.5)
ft.mesh("taxi_light_base", ft.bm_cylinder(0.14, 0.03, 16, center=(0, 0, 0.015)), tarmac, taxi, bevel=0.008, segments=1)
ft.mesh("taxi_light_lamp", ft.bm_revolve([(0.0, 0.03), (0.08, 0.03), (0.05, 0.06), (0.0, 0.07)], segments=14), teal, taxi,
        bevel=0.008, segments=2, angle=25.0)

# Approach bar: crossbar on two legs with five lamps.
bar = module("approach_bar", 0.0)
frame = ft.bm_merge(*[ft.bm_cylinder(0.04, 1.2, 8, center=(x, 0, 0.6)) for x in (-1.0, 1.0)],
                    ft.bm_cylinder(0.045, 2.6, 10, axis="X", center=(0, 0, 1.22)))
ft.mesh("approach_bar_frame", frame, steel, bar, bevel=0.008, segments=1)
lamps = ft.bm_merge(*[ft.bm_cylinder(0.09, 0.12, 14, axis="Y", center=(x, -0.06, 1.3)) for x in (-1.0, -0.5, 0, 0.5, 1.0)])
ft.mesh("approach_bar_lamps", lamps, white, bar, bevel=0.012, segments=1)

# PAPI unit: low box with four lenses (two white, two coral).
papi = module("papi_unit", 2.8)
ft.mesh("papi_unit_body", ft.bm_merge(ft.bm_mat(ft.bm_rounded_slab(1.4, 0.5, 0.36, 0.08, 3, "XY", (0, 0, 0.38)), 0),
                                      *[ft.bm_mat(ft.bm_cylinder(0.03, 0.2, 6, center=(x, 0, 0.1)), 1) for x in (-0.55, 0.55)]),
        [trim, steel], papi, bevel=0.015, segments=2)
lenses = [ft.bm_mat(ft.bm_cylinder(0.1, 0.05, 14, axis="Y", center=(x, -0.265, 0.39)), 0 if i < 2 else 1)
          for i, x in enumerate((-0.48, -0.16, 0.16, 0.48))]
ft.mesh("papi_unit_lamps", ft.bm_merge(*lenses), [white, coral], papi, bevel=0.008, segments=1)

# Taxiway sign: mustard board on two legs, face for a CanvasTexture ("F4 ← 04").
sign = module("runway_sign", 5.6)
board = ft.bm_mat(ft.bm_rounded_slab(1.8, 0.75, 0.22, 0.12, 3, "XZ", (0, 0, 0.75)), 0)
legs = [ft.bm_mat(ft.bm_cylinder(0.035, 0.4, 8, center=(x, 0, 0.2)), 1) for x in (-0.6, 0.6)]
ft.mesh("runway_sign_board", ft.bm_merge(board, *legs), [mustard, steel], sign, bevel=0.012, segments=2, angle=25.0)
ft.tag(ft.mesh("runway_sign_face", ft.bm_plane_rounded(1.6, 0.58, 0.08, 3, "XZ", (0, -0.115, 0.75)), pal.mat("screen"), sign),
       ft_role="canvas_screen")

ft.finish("t1_runway_lights", args, pivot="origin",
          extras={"modules": ["edge_light", "taxi_light", "approach_bar", "papi_unit", "runway_sign"]})
