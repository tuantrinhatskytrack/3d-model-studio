"""Render the mission deck's locked-camera scroll sequence with Blender 5.2 Cycles."""
from __future__ import annotations

import importlib.util
import json
import math
import os
import sys
import time
from typing import Any

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, SCRIPT_DIR)
_spec = importlib.util.spec_from_file_location("render_cycles_helpers", os.path.join(SCRIPT_DIR, "render-cycles.py"))
if _spec is None or _spec.loader is None:
    raise RuntimeError("Could not load scripts/render-cycles.py")
render_cycles = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(render_cycles)

LAYERS = ("fleet", "client", "cloud")
TIMELINE = {"stacked": [0.0, 0.12], "cloudLift": [0.12, 0.44], "clientLift": [0.44, 0.78], "explodedHold": [0.78, 1.0], "curve": "ease_out_cubic"}


def parse_options(raw: str | None) -> dict[str, Any]:
    defaults: dict[str, Any] = {"mode": "all", "stillRes": 1600, "stillSamples": 56, "seqRes": 1024, "seqSamples": 28, "seqFrames": 60, "stackMode": "safe", "transparentBg": True, "enableGlow": True, "cameraDrift": False}
    if raw:
        parsed = json.loads(raw)
        if isinstance(parsed, dict):
            defaults.update(parsed)
    if defaults["mode"] not in ("stills", "sequence", "all"):
        raise ValueError("mode must be stills, sequence, or all")
    if defaults["stackMode"] not in ("safe", "tight"):
        raise ValueError("stackMode must be safe or tight")
    defaults["seqFrames"] = render_cycles.clamp_int(defaults["seqFrames"], 60, 2, 600)
    return defaults


def pose_for(t: float, manifest: dict[str, Any], stack_mode: str) -> dict[str, float]:
    by_id = {item["id"]: item for item in manifest["layers"]}
    key = "stackedSafeY" if stack_mode == "safe" else "stackedTightY"
    fleet = float(by_id["deck-03-fleet"][key])
    client_start = float(by_id["deck-02-client"][key])
    cloud_start = float(by_id["deck-01-cloud"][key])
    cloud_end = float(by_id["deck-01-cloud"]["explodedY"])
    client_end = float(by_id["deck-02-client"]["explodedY"])

    def ease_out_cubic(x: float) -> float:
        x = min(1.0, max(0.0, x))
        return 1.0 - (1.0 - x) ** 3

    cloud = cloud_start
    client = client_start
    if t > 0.12:
        cloud = cloud_start + (cloud_end - cloud_start) * ease_out_cubic((t - 0.12) / 0.32)
    if t >= 0.44:
        client = client_start + (client_end - client_start) * ease_out_cubic((t - 0.44) / 0.34)
    return {"fleet": fleet, "client": client, "cloud": cloud}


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
    return Vector(tuple(min(p[i] for p in corners) for i in range(3))), Vector(tuple(max(p[i] for p in corners) for i in range(3)))


def box_corners(lo: Vector, hi: Vector) -> list[Vector]:
    return [Vector((x, y, z)) for x in (lo.x, hi.x) for y in (lo.y, hi.y) for z in (lo.z, hi.z)]


def aim_locked_camera(scene: Any, target: Vector, corners: list[Vector], manifest_camera: dict[str, Any]) -> Any:
    az = math.radians(float(manifest_camera.get("azimuthDeg", 43)))
    el = math.radians(float(manifest_camera.get("elevationDeg", 27)))
    direction = Vector((math.cos(el) * math.sin(az), -math.cos(el) * math.cos(az), math.sin(el)))
    cam_data = bpy.data.cameras.new("Deck_Locked_Ortho_Camera")
    cam_data.type = "ORTHO"
    cam_data.sensor_fit = "VERTICAL"
    cam = bpy.data.objects.new("Deck_Locked_Ortho_Camera", cam_data)
    scene.collection.objects.link(cam)
    cam.location = target + direction * 10.0
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam
    bpy.context.view_layer.update()
    aspect = scene.render.resolution_x / max(1, scene.render.resolution_y)
    inv = cam.matrix_world.inverted()
    half_h = 0.0
    half_w = 0.0
    for point in corners:
        local = inv @ point
        half_h = max(half_h, abs(local.y))
        half_w = max(half_w, abs(local.x))
    cam_data.ortho_scale = max(0.1, 2.0 * max(half_h, half_w / aspect) * 1.12)
    cam_data.clip_start = 0.01
    cam_data.clip_end = 200.0
    return cam


def apply_pose(empties: dict[str, Any], pose: dict[str, float]) -> None:
    for key, empty in empties.items():
        empty.location = (0.0, 0.0, pose[key])
    bpy.context.view_layer.update()


def anchor_world(layer_key: str, anchor: list[float], empty: Any) -> Vector:
    # glTF import converts Three.js (x,y,z) to Blender (x,-z,y).
    return empty.matrix_world @ Vector((float(anchor[0]), -float(anchor[2]), float(anchor[1])))


def project_anchors(scene: Any, cam: Any, entries: list[dict[str, Any]], empties: dict[str, Any]) -> dict[str, dict[str, list[float] | None]]:
    result: dict[str, dict[str, list[float] | None]] = {}
    for item in entries:
        layer_key = item["id"].removeprefix("deck-0").split("-", 1)[1]
        anchors: dict[str, list[float] | None] = {}
        for name, xyz in item.get("calloutAnchors", {}).items():
            p = world_to_camera_view(scene, cam, anchor_world(layer_key, xyz, empties[layer_key]))
            anchors[name] = [round(float(p.x), 6), round(float(1.0 - p.y), 6)] if p.z > 0 and 0.0 <= p.x <= 1.0 and 0.0 <= p.y <= 1.0 else None
        result[item["id"]] = anchors
    return result


def render_one(scene: Any, path: str, resolution: int, samples: int) -> None:
    scene.render.resolution_x = resolution
    scene.render.resolution_y = resolution
    scene.render.resolution_percentage = 100
    scene.cycles.samples = samples
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if len(argv) < 2:
        raise RuntimeError("Usage: blender -b -P render-deck-cycles-sequence.py -- <raw_dir> <out_dir> [options_json]")
    raw_dir, out_dir = os.path.abspath(argv[0]), os.path.abspath(argv[1])
    options = parse_options(argv[2] if len(argv) > 2 else None)
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(raw_dir, "deck-manifest.json"), encoding="utf-8") as stream:
        manifest = json.load(stream)

    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    empties: dict[str, Any] = {}
    layer_objects: dict[str, list[Any]] = {}
    for key in LAYERS:
        glb = os.path.join(raw_dir, f"deck-{'03' if key == 'fleet' else '02' if key == 'client' else '01'}-{key}.glb")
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
    by_id = {item["id"]: item for item in manifest["layers"]}
    for key in LAYERS:
        item = by_id[f"deck-0{'3' if key == 'fleet' else '2' if key == 'client' else '1'}-{key}"]
        empties[key].location.z = float(item["explodedY"])
    bpy.context.view_layer.update()
    all_corners = [p for objs in layer_objects.values() for p in box_corners(*layer_bounds(objs))]
    center = sum(all_corners, Vector()) / len(all_corners)
    radius = max((p - center).length for p in all_corners)

    scene.render.resolution_x = int(options["seqRes"])
    scene.render.resolution_y = int(options["seqRes"])
    transparent = bool(options["transparentBg"])
    device = render_cycles.configure_cycles(scene, int(options["seqSamples"]), 0.0, transparent)
    render_cycles.setup_world(scene, "#f4f6fa", transparent)
    render_cycles.add_studio_floor(scene, center, 0.0, radius, transparent)
    render_cycles.setup_softbox_rig(scene, center, radius)
    if options["enableGlow"]:
        render_cycles.setup_optional_glow(scene)
    cam = aim_locked_camera(scene, center, all_corners, manifest.get("camera", {}))
    print(f"[deck-cycles] device={device} upgradedMaterials={upgraded} explodedRadius={radius:.4f} orthoScale={cam.data.ortho_scale:.4f}", flush=True)

    still_dir = os.path.join(out_dir, "stills")
    seq_dir = os.path.join(out_dir, "sequence")
    os.makedirs(still_dir, exist_ok=True)
    os.makedirs(seq_dir, exist_ok=True)
    mode = options["mode"]
    projection_manifest: dict[str, Any] = {"timeline": TIMELINE, "frameCount": options["seqFrames"], "res": options["seqRes"], "anchors": {}}
    if mode in ("stills", "all"):
        specs = (("hero-stacked.png", 0.0), ("hero-mid-cloud.png", 0.44), ("hero-exploded.png", 1.0))
        for filename, t in specs:
            apply_pose(empties, pose_for(t, manifest, options["stackMode"]))
            projection_manifest["anchors"][filename] = project_anchors(scene, cam, manifest["layers"], empties)
            render_one(scene, os.path.join(still_dir, filename), int(options["stillRes"]), int(options["stillSamples"]))
        original_pose = {key: empty.location.copy() for key, empty in empties.items()}
        original_ortho_scale = cam.data.ortho_scale
        for key in LAYERS:
            for other in LAYERS:
                is_hidden = other != key
                empties[other].hide_render = is_hidden
                for obj in layer_objects[other]:
                    obj.hide_render = is_hidden
                empties[other].location.z = 0.0
            bpy.context.view_layer.update()
            lo, hi = layer_bounds(layer_objects[key])
            solo_center = (lo + hi) * 0.5
            solo_corners = box_corners(lo, hi)
            # Keep the established camera direction while fitting this isolated layer tightly.
            old_target = center
            cam.location += solo_center - old_target
            bpy.context.view_layer.update()
            inv = cam.matrix_world.inverted()
            aspect = scene.render.resolution_x / max(1, scene.render.resolution_y)
            half_h = max(abs((inv @ p).y) for p in solo_corners)
            half_w = max(abs((inv @ p).x) for p in solo_corners)
            scene.camera.data.ortho_scale = max(1.2, 2.0 * max(half_h, half_w / aspect) * 1.12)
            bpy.context.view_layer.update()
            filename = f"layer-0{'3' if key == 'fleet' else '2' if key == 'client' else '1'}-{key}.png"
            layer_item = [item for item in manifest["layers"] if item["id"].endswith(key)]
            projection_manifest["anchors"][filename] = project_anchors(scene, cam, layer_item, empties)
            render_one(scene, os.path.join(still_dir, filename), int(options["stillRes"]), int(options["stillSamples"]))
            cam.location -= solo_center - old_target
        for key, empty in empties.items():
            empty.hide_render = False
            for obj in layer_objects[key]:
                obj.hide_render = False
            empty.location = original_pose[key]
        cam.data.ortho_scale = original_ortho_scale
        bpy.context.view_layer.update()

    if mode in ("sequence", "all"):
        count = int(options["seqFrames"])
        for frame in range(count):
            t = frame / max(1, count - 1)
            pose = pose_for(t, manifest, options["stackMode"])
            apply_pose(empties, pose)
            if frame in (0, round((count - 1) * 0.44), count - 1):
                projection_manifest["anchors"][f"sequence_t_{t:.3f}"] = project_anchors(scene, cam, manifest["layers"], empties)
            render_one(scene, os.path.join(seq_dir, f"frame_{frame:03d}.png"), int(options["seqRes"]), int(options["seqSamples"]))

    projection_manifest["engine"] = "CYCLES"
    projection_manifest["device"] = device
    projection_manifest["transparentBg"] = transparent
    projection_manifest["stackMode"] = options["stackMode"]
    with open(os.path.join(out_dir, "cycles-manifest.json"), "w", encoding="utf-8") as stream:
        json.dump(projection_manifest, stream, indent=2)
        stream.write("\n")
    print(f"[deck-cycles] complete mode={mode} output={out_dir}", flush=True)


if __name__ == "__main__":
    main()
