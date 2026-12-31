"""Headless Blender Cycles product renderer for SkyTrack 3D Object Studio.

Target runtime: Blender 5.2.2 LTS on macOS Apple Silicon (Metal GPU) with CPU fallback.

Usage:
  blender -b --factory-startup -P scripts/render-cycles.py -- <config.json> <input.glb> <out_dir>
"""

from __future__ import annotations

import json
import math
import os
import re
import sys
import time
from typing import Any

import bpy
from mathutils import Vector


def clamp_int(val: Any, default: int, lo: int, hi: int) -> int:
    try:
        num = int(round(float(val)))
    except (TypeError, ValueError):
        num = default
    return max(lo, min(hi, num))


def clamp_float(val: Any, default: float, lo: float, hi: float) -> float:
    try:
        num = float(val)
    except (TypeError, ValueError):
        num = default
    if not math.isfinite(num):
        return default
    return max(lo, min(hi, num))


def srgb_channel_to_linear(c: float) -> float:
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear_rgba(hex_str: Any, fallback: tuple[float, float, float] = (0.933, 0.941, 0.957)) -> tuple[float, float, float, float]:
    if not isinstance(hex_str, str):
        return (
            srgb_channel_to_linear(fallback[0]),
            srgb_channel_to_linear(fallback[1]),
            srgb_channel_to_linear(fallback[2]),
            1.0,
        )
    cleaned = hex_str.strip().lstrip("#")
    if len(cleaned) == 3:
        cleaned = "".join(ch * 2 for ch in cleaned)
    if len(cleaned) != 6:
        return (
            srgb_channel_to_linear(fallback[0]),
            srgb_channel_to_linear(fallback[1]),
            srgb_channel_to_linear(fallback[2]),
            1.0,
        )
    try:
        r = int(cleaned[0:2], 16) / 255.0
        g = int(cleaned[2:4], 16) / 255.0
        b = int(cleaned[4:6], 16) / 255.0
    except ValueError:
        return (
            srgb_channel_to_linear(fallback[0]),
            srgb_channel_to_linear(fallback[1]),
            srgb_channel_to_linear(fallback[2]),
            1.0,
        )
    return (
        srgb_channel_to_linear(r),
        srgb_channel_to_linear(g),
        srgb_channel_to_linear(b),
        1.0,
    )


def t2b(v: list[float] | tuple[float, float, float]) -> Vector:
    """Convert Three.js Y-up coordinates (x, y, z) to Blender Z-up (x, -z, y)."""
    return Vector((float(v[0]), -float(v[2]), float(v[1])))


def set_input(bsdf: Any, name: str, value: Any) -> bool:
    sock = bsdf.inputs.get(name)
    if sock is None:
        return False
    if sock.is_linked:
        return False
    try:
        sock.default_value = value
        return True
    except Exception:
        return False


def get_input(bsdf: Any, name: str) -> Any:
    sock = bsdf.inputs.get(name)
    if sock is None:
        return None
    return sock.default_value


def configure_cycles(scene: Any, samples: int, exposure: float, transparent_bg: bool) -> str:
    scene.render.engine = "CYCLES"
    device_label = "CPU"

    try:
        prefs = bpy.context.preferences.addons.get("cycles")
        if prefs is not None:
            cprefs = prefs.preferences
            cprefs.compute_device_type = "METAL"
            cprefs.get_devices()
            metal_devices: list[str] = []
            for dev in cprefs.devices:
                if getattr(dev, "type", "") == "METAL":
                    dev.use = True
                    metal_devices.append(str(getattr(dev, "name", "Metal GPU")))
                else:
                    dev.use = False
            if metal_devices:
                scene.cycles.device = "GPU"
                device_label = f"METAL ({', '.join(metal_devices)})"
            else:
                scene.cycles.device = "CPU"
                device_label = "CPU"
        else:
            scene.cycles.device = "CPU"
    except Exception as exc:
        print(f"[cycles] Metal GPU init failed, falling back to CPU: {exc}", flush=True)
        scene.cycles.device = "CPU"
        device_label = "CPU"

    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.015
    scene.cycles.use_denoising = True
    try:
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
    except Exception:
        pass
    try:
        scene.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    except Exception:
        pass

    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 4
    scene.cycles.transmission_bounces = 8
    scene.cycles.transparent_max_bounces = 8
    scene.cycles.volume_bounces = 0
    scene.cycles.sample_clamp_indirect = 8.0

    try:
        scene.view_settings.view_transform = "AgX"
        try:
            scene.view_settings.look = "AgX - Medium High Contrast"
        except Exception:
            scene.view_settings.look = "None"
    except Exception:
        pass
    scene.view_settings.exposure = exposure
    scene.view_settings.gamma = 1.0

    scene.render.film_transparent = transparent_bg
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA" if transparent_bg else "RGB"
    scene.render.image_settings.color_depth = "8"
    scene.render.use_compositing = False
    scene.render.use_sequencer = False

    return device_label


def compute_scene_bounds(scene: Any) -> tuple[Vector, Vector, float]:
    depsgraph = bpy.context.evaluated_depsgraph_get()
    min_pt = Vector((math.inf, math.inf, math.inf))
    max_pt = Vector((-math.inf, -math.inf, -math.inf))
    found = False

    for obj in scene.objects:
        if obj.type != "MESH":
            continue
        eval_obj = obj.evaluated_get(depsgraph)
        for corner in eval_obj.bound_box:
            wc = eval_obj.matrix_world @ Vector(corner)
            min_pt.x = min(min_pt.x, wc.x)
            min_pt.y = min(min_pt.y, wc.y)
            min_pt.z = min(min_pt.z, wc.z)
            max_pt.x = max(max_pt.x, wc.x)
            max_pt.y = max(max_pt.y, wc.y)
            max_pt.z = max(max_pt.z, wc.z)
            found = True

    if not found:
        return Vector((-0.5, -0.5, 0.0)), Vector((0.5, 0.5, 1.0)), 0.75

    radius = max(0.08, (max_pt - min_pt).length * 0.5)
    return min_pt, max_pt, radius


def setup_world(scene: Any, backdrop_hex: str, transparent_bg: bool) -> None:
    if scene.world is None:
        scene.world = bpy.data.worlds.new("StudioWorld")
    world = scene.world
    if world.node_tree is None:
        world.use_nodes = True

    nt = world.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputWorld")
    out.location = (480, 0)

    ambient_bg = nt.nodes.new("ShaderNodeBackground")
    ambient_bg.location = (0, 120)
    ambient_bg.inputs["Color"].default_value = hex_to_linear_rgba("#e8edf5")
    ambient_bg.inputs["Strength"].default_value = 0.50

    if transparent_bg:
        nt.links.new(ambient_bg.outputs["Background"], out.inputs["Surface"])
        return

    cam_bg = nt.nodes.new("ShaderNodeBackground")
    cam_bg.location = (0, -80)
    cam_bg.inputs["Color"].default_value = hex_to_linear_rgba(backdrop_hex)
    cam_bg.inputs["Strength"].default_value = 1.0

    lp = nt.nodes.new("ShaderNodeLightPath")
    lp.location = (0, 320)

    mix = nt.nodes.new("ShaderNodeMixShader")
    mix.location = (260, 60)
    nt.links.new(lp.outputs["Is Camera Ray"], mix.inputs["Fac"])
    nt.links.new(ambient_bg.outputs["Background"], mix.inputs[1])
    nt.links.new(cam_bg.outputs["Background"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])


def add_studio_floor(scene: Any, ctr_b: Vector, min_z: float, r: float, transparent_bg: bool) -> None:
    floor_size = max(16.0, r * 36.0)
    bpy.ops.mesh.primitive_plane_add(size=floor_size, location=(ctr_b.x, ctr_b.y, min_z))
    floor = bpy.context.active_object
    floor.name = "Studio_Cyclorama_Floor"

    if transparent_bg:
        floor.is_shadow_catcher = True

    mat = bpy.data.materials.new(name="Studio_Floor_Mat")
    if mat.node_tree is None:
        mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is None:
        mat.node_tree.nodes.clear()
        out = mat.node_tree.nodes.new("ShaderNodeOutputMaterial")
        bsdf = mat.node_tree.nodes.new("ShaderNodeBsdfPrincipled")
        mat.node_tree.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    set_input(bsdf, "Base Color", hex_to_linear_rgba("#edf0f5"))
    set_input(bsdf, "Roughness", 0.68)
    set_input(bsdf, "Specular IOR Level", 0.24)
    set_input(bsdf, "Metallic", 0.0)

    if floor.data.materials:
        floor.data.materials[0] = mat
    else:
        floor.data.materials.append(mat)


def add_area_softbox(
    scene: Any,
    name: str,
    ctr_b: Vector,
    three_offset: tuple[float, float, float],
    energy: float,
    size_x: float,
    size_y: float,
    color: tuple[float, float, float],
    spread_deg: float | None = None,
) -> None:
    ldata = bpy.data.lights.new(name=name, type="AREA")
    ldata.shape = "RECTANGLE"
    ldata.energy = energy
    ldata.size = size_x
    ldata.size_y = size_y
    ldata.color = color
    if spread_deg is not None:
        try:
            ldata.spread = math.radians(spread_deg)
        except Exception:
            pass

    lobj = bpy.data.objects.new(name=name, object_data=ldata)
    lobj.location = ctr_b + t2b(three_offset)
    direction = ctr_b - lobj.location
    if direction.length > 1e-5:
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(lobj)


def setup_softbox_rig(scene: Any, ctr_b: Vector, r: float) -> None:
    # Energy scales with distance squared so exposure stays consistent across model sizes.
    e_scale = max(0.02, r * r * 2.5)

    add_area_softbox(
        scene,
        "Key_Softbox",
        ctr_b,
        (-2.4 * r, 3.4 * r, 1.5 * r),
        energy=17.0 * e_scale,
        size_x=2.4 * r,
        size_y=1.8 * r,
        color=(1.0, 0.99, 0.98),
        spread_deg=74.0,
    )
    add_area_softbox(
        scene,
        "Fill_Softbox",
        ctr_b,
        (2.3 * r, 1.8 * r, 1.1 * r),
        energy=4.5 * e_scale,
        size_x=2.8 * r,
        size_y=2.0 * r,
        color=(0.92, 0.96, 1.0),
        spread_deg=115.0,
    )
    add_area_softbox(
        scene,
        "Rim_Back_Left",
        ctr_b,
        (-2.2 * r, 2.2 * r, -2.5 * r),
        energy=3.0 * e_scale,
        size_x=2.0 * r,
        size_y=1.4 * r,
        color=(0.86, 0.90, 1.0),
        spread_deg=92.0,
    )
    add_area_softbox(
        scene,
        "Rim_Back_Right",
        ctr_b,
        (2.3 * r, 2.1 * r, -2.4 * r),
        energy=3.5 * e_scale,
        size_x=2.0 * r,
        size_y=1.4 * r,
        color=(0.90, 0.86, 1.0),
        spread_deg=92.0,
    )


def composite_ground_shadow(nt: Any, layers: Any) -> Any:
    """Combine the isolated Cycles catcher under the untouched foreground."""
    def node(kind: str, inputs: dict[Any, Any], **props: Any) -> Any:
        n = nt.nodes.new(kind)
        for key, value in props.items():
            setattr(n, key, value)
        for key, value in inputs.items():
            if isinstance(value, bpy.types.NodeSocket):
                nt.links.new(value, n.inputs[key])
            else:
                n.inputs[key].default_value = value
        return n

    # Camera-space falloff keeps the outer penumbra clear of all four output
    # edges, independent of lens, aspect ratio, and turntable orientation.
    catcher = layers.outputs["Shadow Catcher"]
    uv = node("CompositorNodeImageCoordinates", {"Image": catcher}).outputs["Normalized"]
    radius = node("ShaderNodeVectorMath", {
        0: uv, 1: (0.5, 0.5, 0),
    }, operation="DISTANCE").outputs["Value"]
    # Soften the shadow elliptically, preserving the contact region and a
    # fully clear rim. Never attenuate foreground pixels or move the camera.
    weight = node("ShaderNodeMapRange", {
        "Value": radius, "From Min": 0.36, "From Max": 0.485,
        "To Min": 1.0, "To Max": 0.0,
    }, interpolation_type="SMOOTHERSTEP", clamp=True).outputs[0]
    opacity = node("ShaderNodeMath", {0: 1.0, 1: catcher}, operation="SUBTRACT", use_clamp=True).outputs[0]
    alpha = node("ShaderNodeMath", {0: opacity, 1: weight}, operation="MULTIPLY").outputs[0]
    shadow = node("CompositorNodeSetAlpha", {"Image": (0, 0, 0, 1), "Alpha": alpha}).outputs[0]
    return node("CompositorNodeAlphaOver", {
        "Background": shadow, "Foreground": layers.outputs["Image"],
    }).outputs[0]


def setup_optional_glow(scene: Any) -> bool:
    """Standalone deck export scripts use the unmodified glow-only path."""
    return setup_compositor(scene, enable_glow=True)


def setup_compositor(
    scene: Any, *, enable_glow: bool, ground_shadow: bool = False,
    transparent_bg: bool = True, backdrop_hex: str = "#eef0f4",
) -> bool:
    try:
        scene.render.use_compositing = True
        if hasattr(scene, "compositing_node_group"):
            nt = scene.compositing_node_group
            if nt is None:
                nt = bpy.data.node_groups.new("CyclesStudioCompositor", "CompositorNodeTree")
                scene.compositing_node_group = nt
        elif hasattr(scene, "node_tree"):
            if hasattr(scene, "use_nodes"):
                scene.use_nodes = True
            nt = scene.node_tree
        else:
            raise RuntimeError("No compositor node tree API available")

        if nt is None:
            raise RuntimeError("Compositor node tree is None")

        nt.nodes.clear()
        rl = nt.nodes.new("CompositorNodeRLayers")
        rl.location = (-320, 0)

        source = composite_ground_shadow(nt, rl) if ground_shadow else rl.outputs["Image"]
        if not transparent_bg:
            backdrop = nt.nodes.new("CompositorNodeAlphaOver")
            backdrop.inputs["Background"].default_value = hex_to_linear_rgba(backdrop_hex)
            nt.links.new(source, backdrop.inputs["Foreground"])
            source = backdrop.outputs["Image"]
        if enable_glow:
            glare = nt.nodes.new("CompositorNodeGlare")
            glare.location = (0, 0)
            for sock_name, val in (
                ("Type", "Fog Glow"),
                ("Quality", "High"),
                ("Threshold", 0.9),
                ("Size", 0.32),
                ("Strength", 0.16),
                ("Saturation", 1.15),
            ):
                sock = glare.inputs.get(sock_name)
                if sock is not None and not sock.is_linked:
                    try:
                        sock.default_value = val
                    except Exception:
                        pass
            nt.links.new(source, glare.inputs["Image"])
            source = glare.outputs["Image"]

        try:
            comp = nt.nodes.new("NodeGroupOutput")
            comp.location = (320, 0)
            if hasattr(nt, "interface") and not comp.inputs.get("Image"):
                nt.interface.new_socket(name="Image", in_out="OUTPUT", socket_type="NodeSocketColor")
            out_sock = comp.inputs.get("Image")
        except Exception:
            comp = nt.nodes.new("CompositorNodeComposite")
            comp.location = (320, 0)
            out_sock = comp.inputs.get("Image")

        nt.links.new(source, out_sock)
        print(f"[cycles] compositor groundShadow={ground_shadow} glow={enable_glow}", flush=True)
        return True
    except Exception as exc:
        if ground_shadow or not transparent_bg:
            raise
        scene.render.use_compositing = False
        print(f"[cycles] glow compositor skipped: {exc}", flush=True)
        return False


def attach_transparent_shadow_ray(nt: Any, bsdf: Any, tint: tuple[float, float, float, float] = (0.94, 0.96, 0.99, 1.0)) -> bool:
    """Let shadow rays pass cleanly through frosted lids so internal PCB bays receive crisp direct light."""
    out = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"), None)
    if out is None or out.inputs.get("Surface") is None:
        return False
    lp = nt.nodes.new("ShaderNodeLightPath")
    lp.location = (bsdf.location.x - 120, bsdf.location.y - 260)
    transp = nt.nodes.new("ShaderNodeBsdfTransparent")
    transp.location = (bsdf.location.x, bsdf.location.y - 160)
    transp.inputs["Color"].default_value = tint
    mix = nt.nodes.new("ShaderNodeMixShader")
    mix.location = (bsdf.location.x + 260, bsdf.location.y)
    nt.links.new(lp.outputs["Is Shadow Ray"], mix.inputs["Fac"])
    nt.links.new(bsdf.outputs["BSDF"], mix.inputs[1])
    nt.links.new(transp.outputs["BSDF"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])
    return True


def find_principled_bsdf(mat: Any) -> Any | None:
    if mat is None or not getattr(mat, "node_tree", None):
        return None
    for node in mat.node_tree.nodes:
        if node.type == "BSDF_PRINCIPLED":
            return node
    return None


def is_near_white(rgba: Any) -> bool:
    if rgba is None or len(rgba) < 3:
        return False
    return float(rgba[0]) > 0.72 and float(rgba[1]) > 0.72 and float(rgba[2]) > 0.72


def _apply_sock(
    bsdf: Any,
    name: str,
    value: Any,
    linked_sockets: list[str],
    skipped_sockets: list[str],
) -> bool:
    sock = bsdf.inputs.get(name)
    if sock is None:
        skipped_sockets.append(f"{name}:missing")
        return False
    if sock.is_linked:
        linked_sockets.append(name)
        return False
    try:
        sock.default_value = value
        return True
    except Exception:
        skipped_sockets.append(f"{name}:error")
        return False


def _link_base_to_emission(
    nt: Any,
    bsdf: Any,
    linked_sockets: list[str],
    skipped_sockets: list[str],
    *,
    force_copy_unlinked: bool = False,
) -> bool:
    base_sock = bsdf.inputs.get("Base Color")
    em_color_sock = bsdf.inputs.get("Emission Color")
    if base_sock is None or em_color_sock is None:
        skipped_sockets.append("Emission Color:missing")
        return False
    if em_color_sock.is_linked:
        linked_sockets.append("Emission Color")
        return False
    if base_sock.is_linked:
        linked_sockets.append("Base Color")
        nt.links.new(base_sock.links[0].from_socket, em_color_sock)
        return True
    em_val = em_color_sock.default_value
    if force_copy_unlinked or max(float(em_val[0]), float(em_val[1]), float(em_val[2])) < 0.05:
        em_color_sock.default_value = tuple(base_sock.default_value)
        return True
    return False


# Exact slot-name rules for skytrack-pipeline-frosted-ref (WI-11).
# Checked after stripping Blender duplicate suffixes (e.g. ".001") and before fuzzy fallbacks.
EXACT_MATERIAL_VALUES: dict[str, dict[str, float]] = {
    "platform-frosted-shell": {
        "Transmission Weight": 0.90,
        "Roughness": 0.095,
        "IOR": 1.32,
        "Coat Weight": 0.55,
        "Coat Roughness": 0.04,
        "Specular IOR Level": 0.52,
    },
    "chassis-gunmetal": {
        "Metallic": 0.72,
        "Roughness": 0.30,
        "Coat Weight": 0.14,
        "Coat Roughness": 0.18,
    },
    "bezel-frosted-glass": {
        "Transmission Weight": 0.88,
        "Roughness": 0.11,
        "IOR": 1.32,
        "Coat Weight": 0.65,
        "Coat Roughness": 0.04,
    },
    "mouse-frosted-shell": {
        "Transmission Weight": 0.56,
        "Roughness": 0.16,
        "IOR": 1.49,
        "Coat Weight": 0.72,
    },
    "drone-prop-frosted": {
        "Transmission Weight": 0.42,
        "Roughness": 0.31,
        "IOR": 1.46,
        "Coat Weight": 0.40,
    },
    "drone-lens-dark": {
        "Transmission Weight": 0.08,
        "Roughness": 0.08,
        "Coat Weight": 0.80,
    },
    "uplink-column-glass": {
        "Transmission Weight": 0.72,
        "Roughness": 0.24,
        "IOR": 1.49,
    },
    "conduit-frosted-track": {
        "Transmission Weight": 0.0,
        "Roughness": 0.12,
        "Metallic": 0.65,
        "Coat Weight": 0.78,
        "Coat Roughness": 0.06,
    },
    "pad-surface-white": {
        "Transmission Weight": 0.0,
        "Roughness": 0.36,
        "Coat Weight": 0.18,
    },
    "dial-violet": {
        "Transmission Weight": 0.0,
        "Roughness": 0.23,
        "Coat Weight": 0.38,
        "Emission Strength": 0.0,
    },
    "globe-core": {
        "Transmission Weight": 0.20,
        "Roughness": 0.10,
        "IOR": 1.48,
        "Coat Weight": 0.72,
        "Coat Roughness": 0.04,
        "Specular IOR Level": 0.65,
    },
    "globe-glass": {
        "Transmission Weight": 0.90,
        "Roughness": 0.035,
        "IOR": 1.08,
        "Coat Weight": 1.0,
        "Coat Roughness": 0.02,
        "Specular IOR Level": 0.70,
    },
}

EXACT_EMISSIVE_RULES: dict[str, dict[str, Any]] = {
    "rail-led-cyan": {"link_base": True, "values": {"Emission Strength": 1.35}},
    "rail-led-violet": {"link_base": True, "values": {"Emission Strength": 1.65}},
    "drone-led-green": {"link_base": True, "values": {"Emission Strength": 1.3}},
    "globe-atlas": {"link_base": True, "values": {"Emission Strength": 1.85, "Roughness": 0.22}},
    "globe-cage": {"link_base": True, "values": {"Emission Strength": 1.45}},
    "stream-violet": {
        "link_base": True,
        "values": {"Emission Strength": 1.15, "Coat Weight": 0.72, "Roughness": 0.12},
    },
    "stream-cyan": {
        "link_base": True,
        "values": {"Emission Strength": 1.15, "Coat Weight": 0.72, "Roughness": 0.12},
    },
    "accent-violet": {
        "link_base": True,
        "values": {"Emission Strength": 0.35, "Coat Weight": 0.58, "Roughness": 0.18},
    },
    "accent-cyan": {
        "link_base": True,
        "values": {"Emission Strength": 0.35, "Coat Weight": 0.58, "Roughness": 0.18},
    },
    "emissive-screen-monitor": {"link_base": True, "values": {"Emission Strength": 1.25}},
    "emissive-screen-mobile": {"link_base": True, "values": {"Emission Strength": 1.35}},
    "emissive-screen-chip-v": {"link_base": True, "values": {"Emission Strength": 1.15}},
    "emissive-screen-chip-c": {"link_base": True, "values": {"Emission Strength": 1.15}},
}

EXACT_DECAL_RULES: dict[str, dict[str, float]] = {
    "helipad-decal-plate": {"Coat Weight": 0.12, "Roughness": 0.40},
    "deck-decal-plate": {"Coat Weight": 0.12, "Roughness": 0.40},
}


def upgrade_materials() -> int:
    upgraded = 0
    for mat in bpy.data.materials:
        if mat.name == "Studio_Floor_Mat":
            continue
        bsdf = find_principled_bsdf(mat)
        if bsdf is None:
            continue
        nt = mat.node_tree
        name = mat.name.lower()
        exact_id = re.sub(r"\.\d{3}$", "", name)
        linked_sockets: list[str] = []
        skipped_sockets: list[str] = []

        # 0. Exact slot-name rules (checked before any fuzzy fallback).
        if exact_id in EXACT_MATERIAL_VALUES:
            for sock_name, val in EXACT_MATERIAL_VALUES[exact_id].items():
                _apply_sock(bsdf, sock_name, val, linked_sockets, skipped_sockets)
            if exact_id == "chassis-gunmetal":
                _apply_sock(
                    bsdf,
                    "Base Color",
                    hex_to_linear_rgba("#525c6c"),
                    linked_sockets,
                    skipped_sockets,
                )
            elif exact_id == "platform-frosted-shell":
                _apply_sock(
                    bsdf,
                    "Base Color",
                    hex_to_linear_rgba("#dbe3f0"),
                    linked_sockets,
                    skipped_sockets,
                )
            elif exact_id == "globe-core":
                _apply_sock(
                    bsdf,
                    "Base Color",
                    hex_to_linear_rgba("#041d46"),
                    linked_sockets,
                    skipped_sockets,
                )
            elif exact_id == "globe-glass":
                _apply_sock(
                    bsdf,
                    "Base Color",
                    hex_to_linear_rgba("#d8f0ff"),
                    linked_sockets,
                    skipped_sockets,
                )
            if exact_id in ("platform-frosted-shell", "bezel-frosted-glass", "mouse-frosted-shell", "globe-core", "globe-glass"):
                attach_transparent_shadow_ray(nt, bsdf)
                linked_sockets.append("ShadowRay:Transparent")
            if bsdf.inputs.get("Base Color") is not None and bsdf.inputs["Base Color"].is_linked:
                linked_sockets.append("Base Color")
            print(
                f"[cycles-mat] name={mat.name} rule=exact:{exact_id} "
                f"linked={linked_sockets} skipped={skipped_sockets}",
                flush=True,
            )
            upgraded += 1
            continue

        if exact_id in EXACT_EMISSIVE_RULES:
            rule = EXACT_EMISSIVE_RULES[exact_id]
            if rule.get("link_base"):
                _link_base_to_emission(nt, bsdf, linked_sockets, skipped_sockets)
            for sock_name, val in rule["values"].items():
                _apply_sock(bsdf, sock_name, val, linked_sockets, skipped_sockets)
            print(
                f"[cycles-mat] name={mat.name} rule=exact:{exact_id} "
                f"linked={linked_sockets} skipped={skipped_sockets}",
                flush=True,
            )
            upgraded += 1
            continue

        if exact_id in EXACT_DECAL_RULES:
            for s_name in ("Base Color", "Alpha"):
                s = bsdf.inputs.get(s_name)
                if s is not None and s.is_linked:
                    linked_sockets.append(s_name)
            for sock_name, val in EXACT_DECAL_RULES[exact_id].items():
                _apply_sock(bsdf, sock_name, val, linked_sockets, skipped_sockets)
            print(
                f"[cycles-mat] name={mat.name} rule=exact:{exact_id} "
                f"linked={linked_sockets} skipped={skipped_sockets}",
                flush=True,
            )
            upgraded += 1
            continue

        # 1. Fuzzy fallback: preserve UV-mapped decal / UI overlay planes cleanly.
        if any(k in name for k in ("decal", "graphic", "helipad", "deck-ui")):
            _apply_sock(bsdf, "Coat Weight", 0.35, linked_sockets, skipped_sockets)
            _apply_sock(bsdf, "Coat Roughness", 0.08, linked_sockets, skipped_sockets)
            if not bsdf.inputs.get("Roughness") or not bsdf.inputs["Roughness"].is_linked:
                _apply_sock(bsdf, "Roughness", 0.32, linked_sockets, skipped_sockets)
            else:
                linked_sockets.append("Roughness")
            print(
                f"[cycles-mat] name={mat.name} rule=fuzzy:decal "
                f"linked={linked_sockets} skipped={skipped_sockets}",
                flush=True,
            )
            upgraded += 1
            continue

        # 2. Fuzzy fallback: emissive UI screens & accent light tubes.
        if any(
            k in name
            for k in (
                "emissive",
                "screen",
                "display",
                "led",
                "glow",
                "stream",
                "accent-violet",
                "accent-cyan",
                "neon",
            )
        ):
            is_screen = any(k in name for k in ("screen", "display"))
            is_stream = "stream" in name
            base_sock = bsdf.inputs.get("Base Color")
            em_color_sock = bsdf.inputs.get("Emission Color")
            if is_screen and base_sock is not None and em_color_sock is not None:
                if base_sock.is_linked and not em_color_sock.is_linked:
                    linked_sockets.append("Base Color")
                    nt.links.new(base_sock.links[0].from_socket, em_color_sock)
                elif not em_color_sock.is_linked:
                    base_val = tuple(base_sock.default_value)
                    _apply_sock(bsdf, "Emission Color", base_val, linked_sockets, skipped_sockets)
            elif em_color_sock is not None and not em_color_sock.is_linked:
                em_val = em_color_sock.default_value
                if max(float(em_val[0]), float(em_val[1]), float(em_val[2])) < 0.05 and base_sock is not None and not base_sock.is_linked:
                    _apply_sock(bsdf, "Emission Color", tuple(base_sock.default_value), linked_sockets, skipped_sockets)

            # Keep AgX saturation rich instead of clipping neon tubes to pastel white
            if is_screen:
                target_strength = 1.65
            elif is_stream:
                target_strength = 1.55
            else:
                target_strength = 0.72
            _apply_sock(bsdf, "Emission Strength", target_strength, linked_sockets, skipped_sockets)
            print(
                f"[cycles-mat] name={mat.name} rule=fuzzy:emissive "
                f"linked={linked_sockets} skipped={skipped_sockets}",
                flush=True,
            )
            upgraded += 1
            continue

        # 2b. Fuzzy fallback: keep dark glossy conduit tracks opaque for strong arrow contrast.
        if "conduit-frosted" in name:
            _apply_sock(bsdf, "Coat Weight", 0.72, linked_sockets, skipped_sockets)
            _apply_sock(bsdf, "Coat Roughness", 0.06, linked_sockets, skipped_sockets)
            _apply_sock(bsdf, "Roughness", 0.24, linked_sockets, skipped_sockets)
            print(
                f"[cycles-mat] name={mat.name} rule=fuzzy:conduit-frosted "
                f"linked={linked_sockets} skipped={skipped_sockets}",
                flush=True,
            )
            upgraded += 1
            continue

        # 3. Fuzzy fallback: frosted polycarbonate, acrylic, glass shells, lenses.
        if any(
            k in name
            for k in (
                "frosted",
                "polycarbonate",
                "acrylic",
                "glass",
                "shell-clear",
                "lens",
                "bezel-glass",
                "plinth-glass",
            )
        ):
            if "lens" in name or "clear" in name:
                _apply_sock(bsdf, "Transmission Weight", 0.95, linked_sockets, skipped_sockets)
                _apply_sock(bsdf, "Roughness", 0.04, linked_sockets, skipped_sockets)
                _apply_sock(bsdf, "IOR", 1.50, linked_sockets, skipped_sockets)
                _apply_sock(bsdf, "Coat Weight", 0.90, linked_sockets, skipped_sockets)
                _apply_sock(bsdf, "Coat Roughness", 0.02, linked_sockets, skipped_sockets)
            else:
                _apply_sock(bsdf, "Transmission Weight", 0.88, linked_sockets, skipped_sockets)
                _apply_sock(bsdf, "Roughness", 0.14, linked_sockets, skipped_sockets)
                _apply_sock(bsdf, "IOR", 1.49, linked_sockets, skipped_sockets)
                _apply_sock(bsdf, "Coat Weight", 0.78, linked_sockets, skipped_sockets)
                _apply_sock(bsdf, "Coat Roughness", 0.04, linked_sockets, skipped_sockets)
                base_sock = bsdf.inputs.get("Base Color")
                if base_sock is not None and not base_sock.is_linked and is_near_white(base_sock.default_value):
                    _apply_sock(bsdf, "Base Color", (0.94, 0.96, 0.99, 1.0), linked_sockets, skipped_sockets)
            _apply_sock(bsdf, "Specular IOR Level", 0.55, linked_sockets, skipped_sockets)
            print(
                f"[cycles-mat] name={mat.name} rule=fuzzy:glass "
                f"linked={linked_sockets} skipped={skipped_sockets}",
                flush=True,
            )
            upgraded += 1
            continue

        # 4. Fuzzy fallback: brushed dark gunmetal / anodized chassis / metal accents.
        if any(k in name for k in ("gunmetal", "anodized", "chassis", "conduit", "plinth", "metal", "steel")):
            rough_sock = bsdf.inputs.get("Roughness")
            if rough_sock is not None and not rough_sock.is_linked:
                orig_r = float(rough_sock.default_value)
                if orig_r > 0.55 or orig_r < 0.08:
                    rough_sock.default_value = 0.30
            elif rough_sock is not None and rough_sock.is_linked:
                linked_sockets.append("Roughness")
            _apply_sock(bsdf, "Specular IOR Level", 0.55, linked_sockets, skipped_sockets)
            _apply_sock(bsdf, "Coat Weight", 0.18, linked_sockets, skipped_sockets)
            _apply_sock(bsdf, "Coat Roughness", 0.12, linked_sockets, skipped_sockets)
            print(
                f"[cycles-mat] name={mat.name} rule=fuzzy:metal "
                f"linked={linked_sockets} skipped={skipped_sockets}",
                flush=True,
            )
            upgraded += 1

    return upgraded


def setup_camera(scene: Any, cfg: dict[str, Any], ctr_b: Vector, r: float) -> tuple[Any, Vector]:
    cam_cfg = cfg.get("camera") if isinstance(cfg.get("camera"), dict) else {}
    target_raw = cam_cfg.get("target")
    tgt_b = t2b(target_raw) if isinstance(target_raw, (list, tuple)) and len(target_raw) == 3 else ctr_b.copy()

    pos_raw = cam_cfg.get("position")
    if isinstance(pos_raw, (list, tuple)) and len(pos_raw) == 3:
        cam_pos = t2b(pos_raw)
    else:
        cam_pos = tgt_b + Vector((r * 2.4, -r * 2.6, r * 1.6))

    cam_data = bpy.data.cameras.new(name="StudioCamera")
    is_ortho = cam_cfg.get("projectionMode") == "orthographic"
    cam_data.type = "ORTHO" if is_ortho else "PERSP"
    cam_data.sensor_fit = "VERTICAL"
    if is_ortho:
        cam_data.ortho_scale = max(0.02, float(cam_cfg.get("orthoScale", r * 2.4)))
    else:
        fov_deg = clamp_float(cam_cfg.get("fovDeg"), 36.0, 10.0, 120.0)
        cam_data.angle = math.radians(fov_deg)
    cam_data.clip_start = max(0.001, r * 0.01)
    cam_data.clip_end = max(25.0, r * 50.0)

    cam_obj = bpy.data.objects.new("StudioCamera", cam_data)
    scene.collection.objects.link(cam_obj)
    aim_camera(cam_obj, cam_pos, tgt_b)
    scene.camera = cam_obj
    return cam_obj, tgt_b


def aim_camera(cam_obj: Any, location: Vector, target: Vector) -> None:
    cam_obj.location = location
    look_vec = target - location
    if look_vec.length > 1e-6:
        cam_obj.rotation_euler = look_vec.to_track_quat("-Z", "Y").to_euler()


def main() -> None:
    t0 = time.perf_counter()
    argv = sys.argv
    if "--" not in argv:
        raise RuntimeError("Missing '-- <config.json> <input.glb> <out_dir>' arguments.")
    idx = argv.index("--")
    cfg_path, glb_path, out_dir = argv[idx + 1], argv[idx + 2], argv[idx + 3]

    os.makedirs(out_dir, exist_ok=True)
    with open(cfg_path, "r", encoding="utf-8") as f:
        cfg = json.load(f)

    viewport_w = clamp_int(cfg.get("viewportWidth"), 1280, 320, 5120)
    viewport_h = clamp_int(cfg.get("viewportHeight"), 800, 240, 3600)
    samples = clamp_int(cfg.get("samples"), 48, 8, 256)
    mode = "turntable" if cfg.get("mode") == "turntable" else "still"
    turntable_frames = clamp_int(cfg.get("turntableFrames"), 24, 4, 120)
    backdrop_color = str(cfg.get("backdropColor") or "#eef0f4")
    exposure = clamp_float(cfg.get("exposure"), 0.0, -5.0, 5.0)
    transparent_bg = bool(cfg.get("transparentBg", False))
    ground_shadow = cfg.get("groundShadow", True) is not False
    upgrade_frosted = bool(cfg.get("upgradeFrostedMaterials", True))
    enable_glow = cfg.get("enableGlow") is True

    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)

    bpy.ops.import_scene.gltf(filepath=glb_path)

    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    scene.render.resolution_x = viewport_w
    scene.render.resolution_y = viewport_h
    scene.render.resolution_percentage = 100

    device_label = configure_cycles(scene, samples, exposure, transparent_bg)

    min_pt, max_pt, auto_r = compute_scene_bounds(scene)
    auto_center = (min_pt + max_pt) * 0.5

    raw_center = cfg.get("center")
    if isinstance(raw_center, (list, tuple)) and len(raw_center) == 3:
        ctr_b = t2b(raw_center)
    else:
        ctr_b = auto_center

    raw_r = cfg.get("boundRadius")
    r = max(0.08, float(raw_r)) if isinstance(raw_r, (int, float)) and raw_r > 0 else auto_r

    setup_world(scene, backdrop_color, transparent_bg)
    # Composite the same clean backdrop in both modes, avoiding denoiser
    # artifacts in the background and preserving the requested RGB/RGBA file.
    scene.render.film_transparent = True
    if ground_shadow:
        scene.view_layers[0].cycles.use_pass_shadow_catcher = True
        add_studio_floor(scene, ctr_b, min_pt.z, r, True)
    setup_softbox_rig(scene, ctr_b, r)
    if enable_glow or ground_shadow or not transparent_bg:
        setup_compositor(
            scene, enable_glow=enable_glow, ground_shadow=ground_shadow,
            transparent_bg=transparent_bg, backdrop_hex=backdrop_color,
        )

    upgraded_count = upgrade_materials() if upgrade_frosted else 0
    cam_obj, tgt_b = setup_camera(scene, cfg, ctr_b, r)

    print(
        f"[cycles] device={device_label} blender={bpy.app.version_string} "
        f"res={viewport_w}x{viewport_h} samples={samples} mode={mode} upgradedMaterials={upgraded_count}",
        flush=True,
    )

    frame_files: list[str] = []
    if mode == "still":
        fname = "frame_000.png"
        scene.render.filepath = os.path.join(out_dir, fname)
        bpy.ops.render.render(write_still=True)
        frame_files.append(fname)
    else:
        base_offset = cam_obj.location - tgt_b
        for i in range(turntable_frames):
            angle = (2.0 * math.pi * i) / turntable_frames
            cos_a = math.cos(angle)
            sin_a = math.sin(angle)
            rot_offset = Vector(
                (
                    base_offset.x * cos_a - base_offset.y * sin_a,
                    base_offset.x * sin_a + base_offset.y * cos_a,
                    base_offset.z,
                )
            )
            aim_camera(cam_obj, tgt_b + rot_offset, tgt_b)
            fname = f"frame_{i:03d}.png"
            scene.render.filepath = os.path.join(out_dir, fname)
            bpy.ops.render.render(write_still=True)
            frame_files.append(fname)

    duration_ms = int(round((time.perf_counter() - t0) * 1000.0))
    manifest = {
        "engine": "CYCLES",
        "device": device_label,
        "blenderVersion": bpy.app.version_string,
        "frames": frame_files,
        "durationMs": duration_ms,
    }
    manifest_path = os.path.join(out_dir, "manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)

    print(f"[cycles] done frames={len(frame_files)} durationMs={duration_ms}", flush=True)


if __name__ == "__main__":
    main()
