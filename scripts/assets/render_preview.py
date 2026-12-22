"""Render a soft studio preview of a (Draco/WebP-optimised) GLB with EEVEE.

    blender -b --factory-startup --python render_preview.py -- \
        --in public/assets/iphone_duo.glb --out preview.png [--pose '{"half_left": [0,0,30]}']

Importing the *optimised* file doubles as a round-trip check: if Draco or WebP
broke something, it shows up here.
"""

import argparse
import json
import math
import os
import sys

import bpy
from mathutils import Euler, Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
p = argparse.ArgumentParser()
p.add_argument("--in", dest="inp", required=True)
p.add_argument("--out", required=True)
p.add_argument("--pose", default="{}", help='JSON {node: [rx, ry, rz] degrees, Blender axes}')
p.add_argument("--yaw", type=float, default=-32.0)
p.add_argument("--pitch", type=float, default=20.0)
p.add_argument("--zoom", type=float, default=1.0)
p.add_argument("--res", default="1280x960")
p.add_argument("--samples", type=int, default=64)
args = p.parse_args(argv)


def hex_lin(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=args.inp)

for name, rot in json.loads(args.pose).items():
    obj = bpy.data.objects.get(name)
    if obj is None:
        print(f"[preview] WARN pose node '{name}' not found")
        continue
    obj.rotation_mode = "XYZ"
    obj.rotation_euler = Euler([math.radians(a) for a in rot], "XYZ")
bpy.context.view_layer.update()

meshes = [o for o in scene.objects if o.type == "MESH"]
lo = Vector((math.inf,) * 3)
hi = Vector((-math.inf,) * 3)
for o in meshes:
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c)
        lo = Vector(map(min, lo, w))
        hi = Vector(map(max, hi, w))
center = (lo + hi) / 2
radius = (hi - lo).length / 2

# Ground: warm paper-cream, catches the soft sun shadow.
# Ground at z=0 (= asset pivot), not at the lowest vertex: floating parts stay floating.
bpy.ops.mesh.primitive_plane_add(size=radius * 40, location=(center.x, center.y, 0.0))
ground = bpy.context.active_object
gmat = bpy.data.materials.new("preview_ground")
if gmat.node_tree is None:
    gmat.use_nodes = True
bsdf = next(n for n in gmat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
bsdf.inputs["Base Color"].default_value = hex_lin("#F4E4C8")
bsdf.inputs["Roughness"].default_value = 0.95
ground.data.materials.append(gmat)

# World: soft sky-blue ambient (stand-in for the game's SkyEnvironment IBL).
world = bpy.data.worlds.new("preview_world")
scene.world = world
if world.node_tree is None:
    world.use_nodes = True
bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs["Color"].default_value = hex_lin("#CFE3EA")
bg.inputs["Strength"].default_value = 0.55

sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.energy = 3.6
sun.data.angle = math.radians(12)
sun.data.color = (1.0, 0.93, 0.82)
sun.rotation_euler = Euler((math.radians(50), 0, math.radians(-40)))
scene.collection.objects.link(sun)

# Camera framed on the bounding sphere.
cam_data = bpy.data.cameras.new("cam")
cam_data.lens = 50
cam = bpy.data.objects.new("cam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
w, h = (int(v) for v in args.res.split("x"))
scene.render.resolution_x, scene.render.resolution_y = w, h
fov = 2 * math.atan(cam_data.sensor_width / (2 * cam_data.lens)) * min(1.0, h / w)
dist = radius / math.sin(fov / 2) * 1.08 / args.zoom
yaw, pitch = math.radians(args.yaw), math.radians(args.pitch)
direction = Vector((math.sin(yaw) * math.cos(pitch), -math.cos(yaw) * math.cos(pitch), math.sin(pitch)))
cam.location = center + direction * dist
cam.rotation_euler = (-direction).to_track_quat("-Z", "Y").to_euler()
cam_data.clip_end = dist * 20
cam_data.clip_start = dist / 1000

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
print(f"[preview] wrote {args.out}")
