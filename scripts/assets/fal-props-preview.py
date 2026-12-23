"""Preview renders + contact sheet for the fal.ai props (Blender, headless).

    blender -b --factory-startup --python fal-props-preview.py -- render --in prop.glb --out prop.png --label "sheep"
    blender -b --factory-startup --python fal-props-preview.py -- sheet --out sheet.png --columns 5 --images a.png b.png …

`render` imports the *optimised* GLB (Draco + WebP), which doubles as a round-trip
check, and frames it three-quarter from the front (-Y) on a warm paper ground
under a soft sky-blue ambient + warm sun (stand-in for the game's SkyEnvironment IBL).
"""

import argparse
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Euler, Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("mode", choices=["render", "sheet"])
ap.add_argument("--in", dest="inp")
ap.add_argument("--out", required=True)
ap.add_argument("--label", default="")
ap.add_argument("--yaw", type=float, default=-35.0)
ap.add_argument("--pitch", type=float, default=18.0)
ap.add_argument("--res", type=int, default=640)
ap.add_argument("--samples", type=int, default=48)
ap.add_argument("--lift-lid", action="store_true", help="raise and tilt every *_lid node (split check)")
ap.add_argument("--columns", type=int, default=5)
ap.add_argument("--images", nargs="*", default=[])
args = ap.parse_args(argv)


def hex_lin(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)


def principled(mat):
    return next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def render():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=args.inp)
    meshes = [o for o in scene.objects if o.type == "MESH"]
    if args.lift_lid:
        top = max((o.matrix_world @ Vector(c)).z for o in meshes for c in o.bound_box)
        for o in meshes:
            if o.name.endswith("_lid"):
                o.location.z += top * 0.3
                o.location.y += top * 0.12
                o.rotation_mode = "XYZ"
                o.rotation_euler.x += math.radians(-28)
        bpy.context.view_layer.update()
    lo = Vector((math.inf,) * 3)
    hi = Vector((-math.inf,) * 3)
    for o in meshes:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w))
            hi = Vector(map(max, hi, w))
    center = (lo + hi) / 2
    radius = (hi - lo).length / 2

    bpy.ops.mesh.primitive_plane_add(size=radius * 60, location=(center.x, center.y, 0.0))
    ground = bpy.context.active_object
    gmat = bpy.data.materials.new("ground")
    gmat.use_nodes = True
    principled(gmat).inputs["Base Color"].default_value = hex_lin("#F4E4C8")
    principled(gmat).inputs["Roughness"].default_value = 0.95
    ground.data.materials.append(gmat)

    world = bpy.data.worlds.new("world")
    scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = hex_lin("#CFE3EA")
    bg.inputs["Strength"].default_value = 0.6

    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3.4
    sun.data.angle = math.radians(14)
    sun.data.color = (1.0, 0.93, 0.82)
    sun.rotation_euler = Euler((math.radians(50), 0, math.radians(-40)))
    scene.collection.objects.link(sun)

    cam_data = bpy.data.cameras.new("cam")
    cam_data.lens = 50
    cam = bpy.data.objects.new("cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.resolution_x = scene.render.resolution_y = args.res
    fov = 2 * math.atan(cam_data.sensor_width / (2 * cam_data.lens))
    dist = radius / math.sin(fov / 2) * 1.12
    yaw, pitch = math.radians(args.yaw), math.radians(args.pitch)
    direction = Vector((math.sin(yaw) * math.cos(pitch), -math.cos(yaw) * math.cos(pitch), math.sin(pitch)))
    cam.location = center + direction * dist
    cam.rotation_euler = (-direction).to_track_quat("-Z", "Y").to_euler()
    cam_data.clip_start = dist / 1000
    cam_data.clip_end = dist * 50

    if args.label:
        t = dist * 0.25
        half = math.tan(fov / 2) * t
        curve = bpy.data.curves.new("label", "FONT")
        curve.body = args.label
        curve.align_x = "CENTER"
        curve.size = half * 0.11
        label = bpy.data.objects.new("label", curve)
        scene.collection.objects.link(label)
        label.parent = cam
        label.location = (0, -half * 0.86, -t)
        lmat = bpy.data.materials.new("label")
        lmat.use_nodes = True
        b = principled(lmat)
        b.inputs["Base Color"].default_value = hex_lin("#3D3646")
        b.inputs["Emission Color"].default_value = hex_lin("#3D3646")
        b.inputs["Emission Strength"].default_value = 1.0
        curve.materials.append(lmat)
        label.visible_shadow = False

    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = args.samples
    if hasattr(scene.eevee, "use_raytracing"):
        scene.eevee.use_raytracing = True
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.render.image_settings.file_format = "PNG"
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    scene.render.filepath = args.out
    bpy.ops.render.render(write_still=True)
    print(f"[fal-props] preview {args.out}")


def sheet():
    imgs = [bpy.data.images.load(p) for p in args.images]
    w, h = imgs[0].size
    cols = max(1, min(args.columns, len(imgs)))
    rows = math.ceil(len(imgs) / cols)
    gap = 8
    W, H = cols * w + (cols + 1) * gap, rows * h + (rows + 1) * gap
    canvas = np.ones((H, W, 4), dtype=np.float32)
    canvas[..., :3] = 0.93
    for i, im in enumerate(imgs):
        px = np.empty(w * h * 4, dtype=np.float32)
        im.pixels.foreach_get(px)
        px = px.reshape(h, w, 4)
        r, c = divmod(i, cols)
        # Blender image rows start at the bottom.
        y0 = H - gap - (r + 1) * h - r * gap
        x0 = gap + c * (w + gap)
        canvas[y0:y0 + h, x0:x0 + w] = px
    out = bpy.data.images.new("sheet", W, H, alpha=False)
    out.pixels.foreach_set(canvas.ravel())
    out.filepath_raw = args.out
    out.file_format = "PNG"
    out.save()
    print(f"[fal-props] sheet {args.out} ({cols}x{rows})")


render() if args.mode == "render" else sheet()
