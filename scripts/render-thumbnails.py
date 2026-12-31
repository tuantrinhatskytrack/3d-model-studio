"""Batch headless Blender EEVEE thumbnail renderer for 3D Object Studio.

Usage:
  blender -b --factory-startup -P scripts/render-thumbnails.py -- <manifest.json>
"""

from __future__ import annotations

import json
import math
import os
import sys
import time

import bpy
from mathutils import Vector


def t2b_dir(azimuth_deg: float, elevation_deg: float) -> Vector:
    """Unit direction vector from origin toward camera (Three.js Y-up -> Blender Z-up)."""
    az = math.radians(azimuth_deg)
    el = math.radians(elevation_deg)
    tx = math.cos(el) * math.sin(az)
    ty = math.sin(el)
    tz = math.cos(el) * math.cos(az)
    return Vector((tx, -tz, ty)).normalized()


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def setup_world_and_render(width: int, height: int) -> None:
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.compression = 65

    if hasattr(scene, "eevee"):
        eevee = scene.eevee
        if hasattr(eevee, "taa_render_samples"):
            eevee.taa_render_samples = 16
        if hasattr(eevee, "use_raytracing"):
            eevee.use_raytracing = False

    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        pass
    scene.view_settings.exposure = 0.0

    world = bpy.data.worlds.new("ThumbWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg is not None:
        bg.inputs[0].default_value = (0.94, 0.95, 0.98, 1.0)
        bg.inputs[1].default_value = 0.9


def collect_mesh_corners(scene: bpy.types.Scene) -> list[Vector]:
    depsgraph = bpy.context.evaluated_depsgraph_get()
    corners: list[Vector] = []
    for obj in scene.objects:
        if obj.type != "MESH" or obj.hide_render:
            continue
        eval_obj = obj.evaluated_get(depsgraph)
        mesh = eval_obj.data
        if mesh is None or len(mesh.vertices) == 0:
            continue
        for corner in eval_obj.bound_box:
            corners.append(eval_obj.matrix_world @ Vector(corner))
    return corners


def add_area_light(
    scene: bpy.types.Scene,
    name: str,
    location: Vector,
    target: Vector,
    energy: float,
    size: float,
    color: tuple[float, float, float] = (1.0, 1.0, 1.0),
) -> None:
    ldata = bpy.data.lights.new(name=name, type="AREA")
    ldata.energy = energy
    ldata.size = size
    ldata.color = color
    lobj = bpy.data.objects.new(name=name, object_data=ldata)
    lobj.location = location
    direction = target - location
    if direction.length > 1e-5:
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(lobj)


def render_one(item: dict, width: int, height: int) -> None:
    clear_scene()
    setup_world_and_render(width, height)
    scene = bpy.context.scene

    glb_path = item["glbPath"]
    out_path = item["outPath"]
    azimuth = float(item.get("azimuthDeg", 42.0))
    elevation = float(item.get("elevationDeg", 28.0))

    bpy.ops.import_scene.gltf(filepath=glb_path)

    corners = collect_mesh_corners(scene)
    if not corners:
        raise RuntimeError(f"No mesh geometry found in {glb_path}")

    xs = [c.x for c in corners]
    ys = [c.y for c in corners]
    zs = [c.z for c in corners]
    min_v = Vector((min(xs), min(ys), min(zs)))
    max_v = Vector((max(xs), max(ys), max(zs)))
    center = (min_v + max_v) * 0.5
    size_v = max_v - min_v
    radius = max(0.05, size_v.length * 0.5)

    # Frame camera using orthographic projection fitted tightly to projected bbox extents
    view_dir = t2b_dir(azimuth, elevation)
    world_up = Vector((0.0, 0.0, 1.0))
    if abs(view_dir.dot(world_up)) > 0.98:
        world_up = Vector((0.0, 1.0, 0.0))
    right = world_up.cross(view_dir).normalized()
    up = view_dir.cross(right).normalized()

    proj_x = [((c - center).dot(right)) for c in corners]
    proj_y = [((c - center).dot(up)) for c in corners]
    proj_z = [((c - center).dot(view_dir)) for c in corners]

    span_x = max(1e-4, max(proj_x) - min(proj_x))
    span_y = max(1e-4, max(proj_y) - min(proj_y))
    mid_x = 0.5 * (max(proj_x) + min(proj_x))
    mid_y = 0.5 * (max(proj_y) + min(proj_y))
    fit_center = center + right * mid_x + up * mid_y

    aspect = width / float(height)
    pad = 1.18
    cam_data = bpy.data.cameras.new("ThumbCam")
    cam_data.type = "PERSP"
    cam_data.sensor_fit = "VERTICAL"
    fov_deg = 32.0
    cam_data.angle = math.radians(fov_deg)
    cam_data.clip_start = max(0.001, radius * 0.01)
    cam_data.clip_end = max(50.0, radius * 40.0)

    half_tan_v = math.tan(math.radians(fov_deg * 0.5))
    half_tan_h = half_tan_v * aspect
    dist_v = (span_y * 0.5 * pad) / half_tan_v
    dist_h = (span_x * 0.5 * pad) / half_tan_h
    front_offset = max(proj_z)
    dist = max(dist_v, dist_h) + front_offset * 0.55

    cam_obj = bpy.data.objects.new("ThumbCam", cam_data)
    scene.collection.objects.link(cam_obj)
    cam_obj.location = fit_center + view_dir * dist
    look = fit_center - cam_obj.location
    cam_obj.rotation_euler = look.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    # Relative 3-point soft studio lights anchored to camera frame so every angle reads clearly
    key_pos = fit_center + (view_dir * 2.1 + right * 1.45 + up * 1.9) * radius
    fill_pos = fit_center + (view_dir * 1.5 - right * 2.2 + up * 1.1) * radius
    rim_pos = fit_center + (-view_dir * 1.8 - right * 0.6 + up * 2.2) * radius

    energy_scale = radius * radius * 22.0
    add_area_light(scene, "Key", key_pos, fit_center, 3.2 * energy_scale, 2.6 * radius, (1.0, 0.99, 0.97))
    add_area_light(scene, "Fill", fill_pos, fit_center, 1.5 * energy_scale, 3.2 * radius, (0.90, 0.94, 1.0))
    add_area_light(scene, "Rim", rim_pos, fit_center, 1.8 * energy_scale, 2.2 * radius, (0.98, 0.99, 1.0))

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)


def main() -> None:
    argv = sys.argv
    if "--" not in argv:
        raise SystemExit("Missing -- <manifest.json> argument.")
    manifest_path = argv[argv.index("--") + 1]
    with open(manifest_path, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    width = int(manifest.get("width", 384))
    height = int(manifest.get("height", 288))
    items = manifest.get("items", [])

    t0 = time.time()
    for idx, item in enumerate(items, start=1):
        ts = time.time()
        try:
            render_one(item, width, height)
            dt = time.time() - ts
            size_kb = os.path.getsize(item["outPath"]) / 1024.0
            print(
                f"[thumb] {idx}/{len(items)} OK {item['id']} ({dt:.1f}s, {size_kb:.1f}KB)",
                flush=True,
            )
        except Exception as exc:
            print(f"[thumb] {idx}/{len(items)} FAIL {item['id']}: {exc}", flush=True)

    print(f"[thumb] Done in {time.time() - t0:.1f}s", flush=True)


if __name__ == "__main__":
    main()
