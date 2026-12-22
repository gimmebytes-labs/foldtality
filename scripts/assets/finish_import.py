"""Finish an external GLB (Image->3D output, asset packs) for Foldtality.

    blender -b --factory-startup --python finish_import.py -- \
        --in raw_from_rodin.glb --name sheep --out .build/raw/sheep.glb \
        [--height 0.9] [--budget 15000] [--report r.json]

Runs the same ``ftasset.finish`` as the authored models, with the import-only
extras switched on: uniform scale to --height, pivot bottom-center, normals
recalculated, decimation down to the triangle budget, and materials snapped to
the matte palette defaults (roughness ~0.8, metallic 0). Base colour textures
are kept; gltf-transform recompresses them to WebP afterwards.
"""

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import bpy  # noqa: E402
import ftasset as ft  # noqa: E402


def extra(p):
    p.add_argument("--in", dest="inp", required=True)
    p.add_argument("--name", required=True)
    p.add_argument("--height", type=float, default=None, help="target height in metres")


args = ft.parse_args(extra)
ft.reset_scene()
bpy.ops.import_scene.gltf(filepath=args.inp)

# Image->3D exports sometimes carry cameras/lights; they never belong in a game asset.
for o in list(bpy.context.scene.objects):
    if o.type in {"CAMERA", "LIGHT"}:
        bpy.data.objects.remove(o)

# Wrap everything in one named root so the game can find the asset by name.
root = ft.empty(args.name)
for o in list(bpy.context.scene.objects):
    if o is not root and o.parent is None:
        mw = o.matrix_world.copy()
        o.parent = root
        o.matrix_world = mw

ft.finish(args.name, args, target_height=args.height, decimate=True, fix_normals=True,
          restyle=True, allow_hard_edges=10 ** 9, extras={"source": os.path.basename(args.inp)})
