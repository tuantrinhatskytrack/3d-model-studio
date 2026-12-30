"""Render 5K (5120x5120) Ortho ISO hero stills of the Mission Deck layers via Blender 5.2 Cycles.

Outputs (inside <out_dir>):
  - layer-01-cloud-5k.png   (transparent RGBA, auto-framed)
  - layer-02-client-5k.png  (transparent RGBA, auto-framed)
  - layer-03-fleet-5k.png   (transparent RGBA, auto-framed)
  - stack-all-5k.png        (with #f4f6fa studio backdrop, auto-framed)

Usage:
  blender -b --factory-startup -P scripts/render-deck-5k.py -- <raw_dir> <out_dir> [samples]
"""
from __future__ import annotations

import importlib.util
import json
import math
import os
import sys
import time
from typing import Any

import bpy
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, SCRIPT_DIR)
_spec = importlib.util.spec_from_file_location(
    "render_cycles_helpers", os.path.join(SCRIPT_DIR, "render-cycles.py")
)
if _spec is None or _spec.loader is None:
    raise RuntimeError("Could not load scripts/render-cycles.py")
render_cycles = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(render_cycles)

RES = 5120
PAD_FACTOR = 1.09
LAYERS = ("fleet", "client", "cloud")
FILE_FOR = {
    "cloud": "deck-01-cloud.glb",
    "client": "deck-02-client.glb",
    "fleet": "deck-03-fleet.glb",
}
OUT_NAME_FOR = {
    "cloud": "layer-01-cloud-5k.png",
    "client": "layer-02-client-5k.png",
    "fleet": "layer-03-fleet-5k.png",
}


def layer_bounds(objects: list[Any]) -> tuple[Vector, Vector]:
    corners: list[Vector] = []
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for obj in objects:
        if obj.type != "MESH":
            continue
        evaluated = obj.evaluated_get(depsgraph)
        corners.extend(evaluated.matrix_world @ Vector(c) for c in evaluated.bound_box)
    if not corners:
        return Vector((-0.79, -0.79, 0.0)), Vector((0.79, 0.79, 0.2))
    return (
        Vector(tuple(min(p[i] for p in corners) for i in range(3))),
        Vector(tuple(max(p[i] for p in corners) for i in range(3))),
    )


def box_corners(lo: Vector, hi: Vector) -> list[Vector]:
    return [Vector((x, y, z)) for x in (lo.x, hi.x) for y in (lo.y, hi.y) for z in (lo.z, hi.z)]


def auto_frame_ortho(
    scene: Any,
    cam: Any,
    corners: list[Vector],
    az_deg: float,
    el_deg: float,
    pad: float = PAD_FACTOR,
) -> tuple[Vector, float]:
    az = math.radians(az_deg)
    el = math.radians(el_deg)
    direction = Vector((math.cos(el) * math.sin(az), -math.cos(el) * math.cos(az), math.sin(el)))
    raw_center = sum(corners, Vector()) / len(corners)

    cam.location = raw_center + direction * 12.0
    cam.rotation_euler = (raw_center - cam.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.view_layer.update()

    inv = cam.matrix_world.inverted()
    xs = [(inv @ p).x for p in corners]
    ys = [(inv @ p).y for p in corners]
    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)

    # Shift camera target in camera XY plane so the projected silhouette is dead-centered.
    offset_local = Vector(((min_x + max_x) * 0.5, (min_y + max_y) * 0.5, 0.0))
    cam_right = cam.matrix_world.to_3x3() @ Vector((1.0, 0.0, 0.0))
    cam_up = cam.matrix_world.to_3x3() @ Vector((0.0, 1.0, 0.0))
    true_target = raw_center + cam_right * offset_local.x + cam_up * offset_local.y
    cam.location = true_target + direction * 12.0
    cam.rotation_euler = (true_target - cam.location).to_track_quat("-Z", "Y").to_euler()

    aspect = scene.render.resolution_x / max(1, scene.render.resolution_y)
    half_w = (max_x - min_x) * 0.5
    half_h = (max_y - min_y) * 0.5
    ortho_scale = max(0.2, 2.0 * max(half_h, half_w / aspect) * pad)
    cam.data.ortho_scale = ortho_scale
    cam.data.clip_start = 0.01
    cam.data.clip_end = 200.0
    bpy.context.view_layer.update()
    radius = max((p - true_target).length for p in corners)
    return true_target, radius


def configure_5k_tiling(scene: Any) -> None:
    # Smaller 512px auto-tiles keep Apple M4 Metal memory flat and avoid deadlocks on 5120x5120.
    if hasattr(scene.cycles, "use_auto_tile"):
        scene.cycles.use_auto_tile = True
    if hasattr(scene.cycles, "tile_size"):
        scene.cycles.tile_size = 512
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.025
    scene.cycles.use_denoising = True


def clear_lights_and_floor(scene: Any) -> None:
    for obj in list(bpy.data.objects):
        if obj.type == "LIGHT" or obj.name == "Studio_Cyclorama_Floor":
            bpy.data.objects.remove(obj, do_unlink=True)


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if len(argv) < 2:
        raise RuntimeError("Usage: blender -b -P render-deck-5k.py -- <raw_dir> <out_dir> [samples] [only]")
    raw_dir = os.path.abspath(argv[0])
    out_dir = os.path.abspath(argv[1])
    samples = int(argv[2]) if len(argv) > 2 else 32
    only = argv[3] if len(argv) > 3 else "all"
    os.makedirs(out_dir, exist_ok=True)

    with open(os.path.join(raw_dir, "deck-manifest.json"), encoding="utf-8") as stream:
        manifest = json.load(stream)
    by_id = {item["id"]: item for item in manifest["layers"]}
    cam_meta = manifest.get("camera", {})
    az_deg = float(cam_meta.get("azimuthDeg", 43))
    el_deg = float(cam_meta.get("elevationDeg", 27))

    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0

    empties: dict[str, Any] = {}
    layer_objects: dict[str, list[Any]] = {}
    for key in LAYERS:
        glb = os.path.join(raw_dir, FILE_FOR[key])
        bpy.ops.import_scene.gltf(filepath=glb)
        imported = list(bpy.context.selected_objects)
        empty = bpy.data.objects.new(f"layer_{key}", None)
        scene.collection.objects.link(empty)
        empty.location = (0.0, 0.0, 0.0)
        for obj in imported:
            if obj.parent is None:
                world = obj.matrix_world.copy()
                obj.parent = empty
                obj.matrix_world = world
        empties[key] = empty
        layer_objects[key] = imported

    upgraded = render_cycles.upgrade_materials()
    cam_data = bpy.data.cameras.new("Deck_5K_Ortho")
    cam_data.type = "ORTHO"
    cam_data.sensor_fit = "VERTICAL"
    cam = bpy.data.objects.new("Deck_5K_Ortho", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    scene.render.resolution_x = RES
    scene.render.resolution_y = RES
    scene.render.resolution_percentage = 100
    print(f"[5k] upgradedMaterials={upgraded} res={RES}x{RES} samples={samples} az={az_deg} el={el_deg}", flush=True)

    # 1. Three individual layer cutouts (transparent background, auto-framed 5K)
    device = render_cycles.configure_cycles(scene, samples, 0.0, True)
    configure_5k_tiling(scene)
    render_cycles.setup_world(scene, "#f4f6fa", True)
    render_cycles.setup_optional_glow(scene)
    scene.render.image_settings.color_mode = "RGBA"

    for key in ("cloud", "client", "fleet"):
        if only not in ("all", key):
            continue
        t0 = time.time()
        clear_lights_and_floor(scene)
        for other in LAYERS:
            hidden = other != key
            empties[other].hide_render = hidden
            empties[other].location = (0.0, 0.0, 0.0)
            for obj in layer_objects[other]:
                obj.hide_render = hidden
        bpy.context.view_layer.update()

        lo, hi = layer_bounds(layer_objects[key])
        corners = box_corners(lo, hi)
        target, radius = auto_frame_ortho(scene, cam, corners, az_deg, el_deg, pad=PAD_FACTOR)
        render_cycles.add_studio_floor(scene, target, lo.z, radius, True)
        render_cycles.setup_softbox_rig(scene, target, radius)

        out_path = os.path.join(out_dir, OUT_NAME_FOR[key])
        scene.render.filepath = out_path
        print(f"[5k] rendering {OUT_NAME_FOR[key]} device={device} ortho={cam.data.ortho_scale:.4f}", flush=True)
        bpy.ops.render.render(write_still=True)
        print(f"[5k] DONE {OUT_NAME_FOR[key]} in {time.time() - t0:.1f}s bytes={os.path.getsize(out_path)}", flush=True)

    # 2. Combined separated 3-layer hero render (matching classic 1.05m spacing, #f4f6fa studio backdrop, auto-framed 5K)
    if only not in ("all", "stack"):
        print(f"[5k] DONE only={only}", flush=True)
        return
    t0 = time.time()
    clear_lights_and_floor(scene)
    render_cycles.configure_cycles(scene, samples, 0.0, False)
    configure_5k_tiling(scene)
    render_cycles.setup_world(scene, "#f4f6fa", False)
    render_cycles.setup_optional_glow(scene)
    scene.render.image_settings.color_mode = "RGB"

    stack_z = {"fleet": 0.0, "client": 1.05, "cloud": 2.10}
    for key in LAYERS:
        empties[key].hide_render = False
        empties[key].location = (0.0, 0.0, stack_z[key])
        for obj in layer_objects[key]:
            obj.hide_render = False
    bpy.context.view_layer.update()

    all_corners = [p for objs in layer_objects.values() for p in box_corners(*layer_bounds(objs))]
    min_z = min(p.z for p in all_corners)
    target, radius = auto_frame_ortho(scene, cam, all_corners, az_deg, el_deg, pad=PAD_FACTOR)
    render_cycles.add_studio_floor(scene, target, min_z, radius, False)
    render_cycles.setup_softbox_rig(scene, target, radius)

    out_path = os.path.join(out_dir, "stack-all-5k.png")
    scene.render.filepath = out_path
    print(f"[5k] rendering stack-all-5k.png device={device} ortho={cam.data.ortho_scale:.4f}", flush=True)
    bpy.ops.render.render(write_still=True)
    print(f"[5k] DONE stack-all-5k.png in {time.time() - t0:.1f}s bytes={os.path.getsize(out_path)}", flush=True)
    print("[5k] ALL COMPLETE", flush=True)


if __name__ == "__main__":
    main()
