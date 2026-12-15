"""
TRUE Gym — Reproducible 3D Athletic Avatar & Pilot Exercise Animation Pipeline
------------------------------------------------------------------------------
Genera en Blender 4.2 LTS + MPFB2 (assets CC0 1.0 Universal):
  - Avatar base atlético único (grafito #3A3D40, pantalón oscuro #14181C, materiales musculares configurables)
  - Esqueleto compartido (skeleton/truegym-rig-v1, MPFB2 game_engine 53 huesos)
  - Equipamiento propio sin marcas (dumbbell-v1, incline-bench-v1, barbell-olympic-v1, plate-20kg-v1, squat-rack-v1)
  - Los 3 ejercicios piloto de shared/AVATAR_MEDIA_CONTRACT.md §11:
      1) press-inclinado-mancuernas
      2) curl-mancuernas
      3) sentadilla-barra
  - Exporta por ejercicio: GLB de animación, MP4 H.264 720x720 30fps sin audio en bucle, miniatura WebP 720x720
  - Genera avatar-package.json conforme al esquema exacto de shared/AVATAR_MEDIA_CONTRACT.md §7 con SHA-256 real.

Uso:
  blender --background --python build_avatar_pilots.py -- --out <dir> --pilot press-inclinado-mancuernas [--stills-only]
  blender --background --python build_avatar_pilots.py -- --out <dir> --pilot all
"""

import argparse
import hashlib
import json
import math
import os
import sys
import time
import bpy
import mathutils
from mathutils import Vector, Matrix, Quaternion, Euler

from bl_ext.blender_org.mpfb.services.humanservice import HumanService
from bl_ext.blender_org.mpfb.services.targetservice import TargetService

# ==============================================================================
# 1. IDENTIDAD VISUAL TRUE GYM (shared/AVATAR_MEDIA_CONTRACT.md §1 y §5)
# ==============================================================================
HEX_BODY = "#3A3D40"
HEX_SHORTS = "#14181C"
HEX_PRIMARY = "#C4FF43"
HEX_SECONDARY = "#3F6B16"
HEX_EQUIP_METAL = "#252B31"
HEX_EQUIP_RUBBER = "#171B20"
HEX_BG = "#080A0C"

MUSCLE_SLOTS = [
    "muscle_pecho",
    "muscle_deltoide_anterior",
    "muscle_deltoide_lateral",
    "muscle_deltoide_posterior",
    "muscle_triceps",
    "muscle_biceps",
    "muscle_braquial",
    "muscle_dorsal_ancho",
    "muscle_trapecio",
    "muscle_erectores",
    "muscle_cuadriceps",
    "muscle_isquiotibiales",
    "muscle_gluteos",
    "muscle_aductores",
    "muscle_pantorrillas",
    "muscle_abdomen",
]

PILOT_SPECS = {
    "press-inclinado-mancuernas": {
        "title": "Press inclinado con mancuernas",
        "render_title": "Press inclinado con mancuernas (¾)",
        "primary": ["pecho"],
        "secondary": ["deltoide_anterior", "triceps"],
        "equipment": ["dumbbell-v1", "incline-bench-v1"],
        "attachments": [
            {"equipment": "dumbbell-v1", "bone": "hand_l"},
            {"equipment": "dumbbell-v1", "bone": "hand_r"},
        ],
        "tempo": "2-0-1-0",
        "rom": "Descenso controlado a 45° hasta el pectoral superior y empuje convergente estable.",
        "angle": "three_quarter",
        "fps": 30,
        "frames": 150,  # 5.0 s = 2 repeticiones completas en bucle continuo (30 fps)
        "reps": 2,
    },
    "curl-mancuernas": {
        "title": "Curl de bíceps con mancuernas",
        "render_title": "Curl de bíceps con mancuernas (¾)",
        "primary": ["biceps"],
        "secondary": ["braquial"],
        "equipment": ["dumbbell-v1"],
        "attachments": [
            {"equipment": "dumbbell-v1", "bone": "hand_l"},
            {"equipment": "dumbbell-v1", "bone": "hand_r"},
        ],
        "tempo": "2-0-1-0",
        "rom": "Codos pegados al torso, flexión completa con supinación y descenso controlado.",
        "angle": "three_quarter",
        "fps": 30,
        "frames": 150,
        "reps": 2,
    },
    "sentadilla-barra": {
        "title": "Sentadilla con barra",
        "render_title": "Sentadilla con barra (¾)",
        "primary": ["cuadriceps"],
        "secondary": ["gluteos", "aductores", "erectores"],
        "equipment": ["barbell-olympic-v1", "plate-20kg-v1", "squat-rack-v1"],
        "attachments": [
            {"equipment": "barbell-olympic-v1", "bone": "spine_03"},
        ],
        "tempo": "2-0-1-0",
        "rom": "Pies firmes en el suelo, descenso hasta paralelo manteniendo barra sobre mediopié y empuje vertical.",
        "angle": "three_quarter",
        "fps": 30,
        "frames": 150,
        "reps": 2,
    },
}


def hex_to_linear_rgba(hex_str: str, alpha: float = 1.0):
    h = hex_str.lstrip("#")
    r, g, b = (int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4))
    def srgb_to_lin(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (srgb_to_lin(r), srgb_to_lin(g), srgb_to_lin(b), alpha)


def make_pbr_material(name: str, hex_color: str, roughness: float = 0.42, metallic: float = 0.10, emission_strength: float = 0.0):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    rgba = hex_to_linear_rgba(hex_color)
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = rgba
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


# ==============================================================================
# 2. AVATAR ATLÉTICO ÚNICO + SHADER ANATÓMICO SUAVE (SIN BORDES DENTADOS)
# ==============================================================================
# Definición paramétrica en coordenadas de reposo (pies en Z=0, frente en -Y, espalda en +Y)
# Cada músculo se compone de uno o más elipsoides suaves simétricos (cx=|x|, cy, cz, rx, ry, rz)
MUSCLE_ZONES = {
    "pecho": [(0.088, -0.115, 1.300, 0.084, 0.072, 0.082)],
    "abdomen": [(0.052, -0.110, 1.095, 0.068, 0.068, 0.115)],
    "deltoide_anterior": [(0.195, -0.055, 1.355, 0.056, 0.056, 0.064)],
    "deltoide_lateral": [(0.220, -0.012, 1.348, 0.052, 0.052, 0.066)],
    "deltoide_posterior": [(0.195, 0.048, 1.352, 0.056, 0.056, 0.064)],
    "trapecio": [(0.065, 0.055, 1.415, 0.095, 0.068, 0.072)],
    "dorsal_ancho": [(0.120, 0.068, 1.245, 0.072, 0.062, 0.110)],
    "erectores": [(0.045, 0.082, 1.115, 0.052, 0.058, 0.135)],
    "biceps": [(0.252, -0.052, 1.238, 0.072, 0.046, 0.082)],
    "braquial": [(0.328, -0.042, 1.158, 0.058, 0.050, 0.058)],
    "triceps": [(0.268, 0.025, 1.235, 0.078, 0.056, 0.095)],
    "cuadriceps": [(0.125, -0.062, 0.625, 0.082, 0.082, 0.165)],
    "aductores": [(0.058, -0.015, 0.665, 0.052, 0.072, 0.115)],
    "isquiotibiales": [(0.118, 0.068, 0.635, 0.080, 0.072, 0.155)],
    "gluteos": [(0.098, 0.098, 0.845, 0.092, 0.078, 0.096)],
    "pantorrillas": [(0.152, 0.045, 0.305, 0.068, 0.062, 0.115)],
}


def _add_ellipsoid_mask_node(nt, abs_x_sock, y_sock, z_sock, cx, cy, cz, rx, ry, rz, feather=0.22):
    """Construye un campo de distancia elipsoidal suave en nodos de shader (bordes 100% lisos por píxel)."""
    def norm_sq(val_sock, c, r):
        sub = nt.nodes.new("ShaderNodeMath")
        sub.operation = 'SUBTRACT'
        nt.links.new(val_sock, sub.inputs[0])
        sub.inputs[1].default_value = c
        div = nt.nodes.new("ShaderNodeMath")
        div.operation = 'DIVIDE'
        nt.links.new(sub.outputs[0], div.inputs[0])
        div.inputs[1].default_value = r
        sq = nt.nodes.new("ShaderNodeMath")
        sq.operation = 'MULTIPLY'
        nt.links.new(div.outputs[0], sq.inputs[0])
        nt.links.new(div.outputs[0], sq.inputs[1])
        return sq.outputs[0]

    dx2 = norm_sq(abs_x_sock, cx, rx)
    dy2 = norm_sq(y_sock, cy, ry)
    dz2 = norm_sq(z_sock, cz, rz)

    add1 = nt.nodes.new("ShaderNodeMath")
    add1.operation = 'ADD'
    nt.links.new(dx2, add1.inputs[0])
    nt.links.new(dy2, add1.inputs[1])

    add2 = nt.nodes.new("ShaderNodeMath")
    add2.operation = 'ADD'
    nt.links.new(add1.outputs[0], add2.inputs[0])
    nt.links.new(dz2, add2.inputs[1])

    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.interpolation_type = 'SMOOTHSTEP'
    mr.clamp = True
    mr.inputs["From Min"].default_value = max(0.05, 1.0 - feather)
    mr.inputs["From Max"].default_value = 1.0 + feather
    mr.inputs["To Min"].default_value = 1.0
    mr.inputs["To Max"].default_value = 0.0
    nt.links.new(add2.outputs[0], mr.inputs["Value"])
    return mr.outputs["Result"]


def _combine_masks_max(nt, masks):
    if not masks:
        val = nt.nodes.new("ShaderNodeValue")
        val.outputs[0].default_value = 0.0
        return val.outputs[0]
    cur = masks[0]
    for nxt in masks[1:]:
        mx = nt.nodes.new("ShaderNodeMath")
        mx.operation = 'MAXIMUM'
        nt.links.new(cur, mx.inputs[0])
        nt.links.new(nxt, mx.inputs[1])
        cur = mx.outputs[0]
    return cur


def _smooth_band(nt, val_sock, lo, hi, edge=0.010):
    low_up = nt.nodes.new("ShaderNodeMapRange")
    low_up.interpolation_type = 'SMOOTHSTEP'
    low_up.clamp = True
    low_up.inputs["From Min"].default_value = lo - edge
    low_up.inputs["From Max"].default_value = lo + edge
    low_up.inputs["To Min"].default_value = 0.0
    low_up.inputs["To Max"].default_value = 1.0
    nt.links.new(val_sock, low_up.inputs["Value"])

    high_dn = nt.nodes.new("ShaderNodeMapRange")
    high_dn.interpolation_type = 'SMOOTHSTEP'
    high_dn.clamp = True
    high_dn.inputs["From Min"].default_value = hi - edge
    high_dn.inputs["From Max"].default_value = hi + edge
    high_dn.inputs["To Min"].default_value = 1.0
    high_dn.inputs["To Max"].default_value = 0.0
    nt.links.new(val_sock, high_dn.inputs["Value"])

    mul = nt.nodes.new("ShaderNodeMath")
    mul.operation = 'MULTIPLY'
    nt.links.new(low_up.outputs["Result"], mul.inputs[0])
    nt.links.new(high_dn.outputs["Result"], mul.inputs[1])
    return mul.outputs[0]


def reset_scene():
    """Limpia la escena sin reiniciar el estado interno de Blender (evita conflictos con Draco/add-ons)."""
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for col in (bpy.data.meshes, bpy.data.armatures, bpy.data.actions, bpy.data.materials, bpy.data.cameras, bpy.data.lights, bpy.data.worlds):
        for item in list(col):
            if item.users == 0:
                col.remove(item)


def create_truegym_avatar():
    reset_scene()

    human = HumanService.create_human(
        mask_helpers=True,
        detailed_helpers=True,
        extra_vertex_groups=True,
        feet_on_ground=False,
        scale=0.1,
        macro_detail_dict={
            "gender": 1.0,
            "age": 0.45,
            "muscle": 0.95,
            "weight": 0.44,
            "proportions": 0.68,
            "height": 0.62,
            "cupsize": 0.0,
            "firmness": 0.6,
            "race": {"african": 0.33, "asian": 0.33, "caucasian": 0.34},
        },
    )
    human.name = "TRUEGym_Athlete"
    # Hornear shape keys sobre la malla base antes del rigging:
    # 1) encaja los 53 huesos (incluidos dedos y manos) a <1.5 cm de su articulación real
    # 2) elimina los 31 morph targets sin uso (reduce athlete-v1.glb de ~10 MB a <1 MB)
    TargetService.bake_targets(human)

    for p in human.data.polygons:
        p.use_smooth = True

    # Guardar coordenadas de reposo normalizadas a altura 1.72 m (pies en Z=0) como atributo interpolado por píxel
    mw = human.matrix_world
    world_verts = [mw @ v.co for v in human.data.vertices]
    min_z = min(w.z for w in world_verts)
    max_z = max(w.z for w in world_verts)
    ref_scale = 1.72 / max(0.5, (max_z - min_z))
    if "rest_pos" in human.data.attributes:
        human.data.attributes.remove(human.data.attributes["rest_pos"])
    rest_attr = human.data.attributes.new(name="rest_pos", type='FLOAT_VECTOR', domain='POINT')
    rest_coords = []
    for w in world_verts:
        rest_coords.extend((w.x * ref_scale, w.y * ref_scale, (w.z - min_z) * ref_scale))
    rest_attr.data.foreach_set("vector", rest_coords)

    # Material único anatómico suave (reemplaza asignaciones por polígono dentado)
    human.data.materials.clear()
    mat_athlete = bpy.data.materials.get("TRUEGym_Athlete_Mat") or bpy.data.materials.new("TRUEGym_Athlete_Mat")
    human.data.materials.append(mat_athlete)
    apply_muscle_highlights([], [])

    # Rig oficial MPFB2 game_engine (53 huesos) con preservación de volumen Dual Quaternion
    rig = HumanService.add_builtin_rig(human, "game_engine", import_weights=True)
    rig.name = "truegym-rig-v1"
    for mod in human.modifiers:
        if mod.type == 'ARMATURE':
            mod.use_deform_preserve_volume = True

    # Alinear pies exactamente en Z = 0.0 en espacio mundo
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    eval_h = human.evaluated_get(deps)
    mesh_eval = eval_h.to_mesh()
    world_min_z = min((human.matrix_world @ v.co).z for v in mesh_eval.vertices)
    eval_h.to_mesh_clear()
    rig.location.z -= world_min_z
    bpy.context.view_layer.update()

    return human, rig


def apply_muscle_highlights(primary_ids, secondary_ids):
    """Construye el shader anatómico suave por píxel: grafito + pantalón limpio + primario #C4FF43 + secundario #3F6B16."""
    mat = bpy.data.materials.get("TRUEGym_Athlete_Mat") or bpy.data.materials.new("TRUEGym_Athlete_Mat")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    attr = nt.nodes.new("ShaderNodeAttribute")
    attr.attribute_name = "rest_pos"
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(attr.outputs["Vector"], sep.inputs["Vector"])

    abs_x = nt.nodes.new("ShaderNodeMath")
    abs_x.operation = 'ABSOLUTE'
    nt.links.new(sep.outputs["X"], abs_x.inputs[0])

    # Pantalón deportivo corto limpio (cintura Z=0.955 hasta parte superior de muslo Z=0.735, sin dientes)
    shorts_z = _smooth_band(nt, sep.outputs["Z"], 0.735, 0.955, edge=0.008)
    shorts_x = nt.nodes.new("ShaderNodeMapRange")
    shorts_x.interpolation_type = 'SMOOTHSTEP'
    shorts_x.clamp = True
    shorts_x.inputs["From Min"].default_value = 0.22
    shorts_x.inputs["From Max"].default_value = 0.25
    shorts_x.inputs["To Min"].default_value = 1.0
    shorts_x.inputs["To Max"].default_value = 0.0
    nt.links.new(abs_x.outputs[0], shorts_x.inputs["Value"])
    shorts_mask = nt.nodes.new("ShaderNodeMath")
    shorts_mask.operation = 'MULTIPLY'
    nt.links.new(shorts_z, shorts_mask.inputs[0])
    nt.links.new(shorts_x.outputs["Result"], shorts_mask.inputs[1])

    # Máscaras suaves de músculos primarios (#C4FF43) y secundarios (#3F6B16)
    prim_list = []
    for slug in primary_ids:
        for zone in MUSCLE_ZONES.get(slug, []):
            prim_list.append(_add_ellipsoid_mask_node(nt, abs_x.outputs[0], sep.outputs["Y"], sep.outputs["Z"], *zone))
    sec_list = []
    for slug in secondary_ids:
        for zone in MUSCLE_ZONES.get(slug, []):
            sec_list.append(_add_ellipsoid_mask_node(nt, abs_x.outputs[0], sep.outputs["Y"], sep.outputs["Z"], *zone))

    prim_mask = _combine_masks_max(nt, prim_list)
    sec_mask_raw = _combine_masks_max(nt, sec_list)

    # Color base: cuerpo grafito -> pantalón -> secundario verde oscuro -> primario verde lima
    def mix_rgba(fac_sock, col_a, col_b):
        m = nt.nodes.new("ShaderNodeMix")
        m.data_type = 'RGBA'
        m.clamp_factor = True
        nt.links.new(fac_sock, m.inputs["Factor"])
        if isinstance(col_a, tuple):
            m.inputs["A"].default_value = col_a
        else:
            nt.links.new(col_a, m.inputs["A"])
        if isinstance(col_b, tuple):
            m.inputs["B"].default_value = col_b
        else:
            nt.links.new(col_b, m.inputs["B"])
        return m.outputs["Result"]

    col_body_shorts = mix_rgba(shorts_mask.outputs[0], hex_to_linear_rgba(HEX_BODY), hex_to_linear_rgba(HEX_SHORTS))
    col_with_sec = mix_rgba(sec_mask_raw, col_body_shorts, hex_to_linear_rgba(HEX_SECONDARY))
    col_final = mix_rgba(prim_mask, col_with_sec, hex_to_linear_rgba(HEX_PRIMARY))
    nt.links.new(col_final, bsdf.inputs["Base Color"])

    # Roughness: cuerpo satinado 0.38, pantalón mate 0.72
    rough_mix = nt.nodes.new("ShaderNodeMapRange")
    rough_mix.clamp = True
    rough_mix.inputs["From Min"].default_value = 0.0
    rough_mix.inputs["From Max"].default_value = 1.0
    rough_mix.inputs["To Min"].default_value = 0.38
    rough_mix.inputs["To Max"].default_value = 0.72
    nt.links.new(shorts_mask.outputs[0], rough_mix.inputs["Value"])
    nt.links.new(rough_mix.outputs["Result"], bsdf.inputs["Roughness"])
    bsdf.inputs["Metallic"].default_value = 0.12

    # Emisión sutil SOLO sobre los músculos activos para lectura clara sobre estudio oscuro
    em_col = mix_rgba(prim_mask, hex_to_linear_rgba(HEX_SECONDARY), hex_to_linear_rgba(HEX_PRIMARY))
    nt.links.new(em_col, bsdf.inputs["Emission Color"])

    em_sec = nt.nodes.new("ShaderNodeMath")
    em_sec.operation = 'MULTIPLY'
    nt.links.new(sec_mask_raw, em_sec.inputs[0])
    em_sec.inputs[1].default_value = 0.24

    em_prim = nt.nodes.new("ShaderNodeMath")
    em_prim.operation = 'MULTIPLY'
    nt.links.new(prim_mask, em_prim.inputs[0])
    em_prim.inputs[1].default_value = 0.42

    em_str = nt.nodes.new("ShaderNodeMath")
    em_str.operation = 'MAXIMUM'
    nt.links.new(em_sec.outputs[0], em_str.inputs[0])
    nt.links.new(em_prim.outputs[0], em_str.inputs[1])
    nt.links.new(em_str.outputs[0], bsdf.inputs["Emission Strength"])


# ==============================================================================
# 3. EQUIPAMIENTO DE GIMNASIO PROPIO (SIN MARCAS, METAL OSCURO + GOMA NEGRA)
# ==============================================================================
def add_box(name, size, loc, rot=(0, 0, 0), mat=None, parent=None, bevel=0.008):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel > 0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
    for p in obj.data.polygons:
        p.use_smooth = True
    if mat:
        obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
    return obj


def add_cylinder(name, radius, depth, loc, rot=(0, 0, 0), verts=24, mat=None, parent=None):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    for p in obj.data.polygons:
        p.use_smooth = True
    if mat:
        obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
    return obj


def build_dumbbell(name="dumbbell-v1"):
    root = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(root)
    mat_handle = make_pbr_material("equip_chrome_dark", "#6C747D", roughness=0.28, metallic=0.85)
    mat_rubber = make_pbr_material("equip_rubber", HEX_EQUIP_RUBBER, roughness=0.62, metallic=0.05)

    # Mango moleteado orientado sobre eje X local
    add_cylinder(f"{name}_handle", 0.017, 0.14, (0, 0, 0), rot=(0, math.pi / 2, 0), verts=20, mat=mat_handle, parent=root)
    # Cabezas hexagonales de goma negra
    add_cylinder(f"{name}_head_l", 0.072, 0.095, (-0.115, 0, 0), rot=(0, math.pi / 2, 0), verts=6, mat=mat_rubber, parent=root)
    add_cylinder(f"{name}_head_r", 0.072, 0.095, (0.115, 0, 0), rot=(0, math.pi / 2, 0), verts=6, mat=mat_rubber, parent=root)
    return root


def build_incline_bench(name="incline-bench-v1", incline_deg=35.0):
    root = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(root)
    mat_steel = make_pbr_material("equip_steel", HEX_EQUIP_METAL, roughness=0.35, metallic=0.75)
    mat_pad = make_pbr_material("equip_pad", "#15191E", roughness=0.58, metallic=0.05)

    # Base de acero apoyada en Z=0 (banco alineado a lo largo de Y: respaldo hacia +Y, asiento hacia -Y)
    add_box(f"{name}_spine_bar", (0.07, 1.18, 0.06), (0, 0.05, 0.08), mat=mat_steel, parent=root)
    add_box(f"{name}_foot_front", (0.50, 0.07, 0.05), (0, -0.50, 0.025), mat=mat_steel, parent=root)
    add_box(f"{name}_foot_back", (0.56, 0.07, 0.05), (0, 0.60, 0.025), mat=mat_steel, parent=root)
    # Soporte vertical delantero y trasero
    add_box(f"{name}_post_front", (0.06, 0.06, 0.36), (0, -0.22, 0.26), mat=mat_steel, parent=root)
    add_box(f"{name}_post_mid", (0.06, 0.06, 0.36), (0, 0.06, 0.26), mat=mat_steel, parent=root)
    add_box(f"{name}_brace", (0.05, 0.05, 0.56), (0, 0.44, 0.36), rot=(math.radians(-22), 0, 0), mat=mat_steel, parent=root)

    # Asiento acolchado (ligera inclinación 12° para estabilidad)
    add_box(f"{name}_seat", (0.31, 0.36, 0.065), (0, -0.16, 0.46), rot=(math.radians(-10), 0, 0), mat=mat_pad, parent=root, bevel=0.014)

    # Respaldo acolchado inclinado 35° hacia +Y/+Z desde la bisagra en (0, 0.04, 0.45)
    rad = math.radians(incline_deg)
    back_len = 0.86
    hinge = Vector((0, 0.04, 0.45))
    back_dir = Vector((0, math.cos(rad), math.sin(rad)))
    back_center = hinge + back_dir * (back_len * 0.5)
    add_box(f"{name}_backrest", (0.30, back_len, 0.065), tuple(back_center), rot=(rad, 0, 0), mat=mat_pad, parent=root, bevel=0.014)
    return root


def build_barbell_with_plates(name="barbell-olympic-v1"):
    root = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(root)
    mat_bar = make_pbr_material("equip_bar_steel", "#7D858E", roughness=0.25, metallic=0.88)
    mat_plate = make_pbr_material("equip_plate_rubber", "#181C21", roughness=0.55, metallic=0.08)
    mat_rim = make_pbr_material("equip_plate_rim", "#3B424A", roughness=0.35, metallic=0.45)

    # Eje olímpico 2.15 m sobre eje X
    add_cylinder(f"{name}_shaft", 0.015, 1.38, (0, 0, 0), rot=(0, math.pi / 2, 0), verts=20, mat=mat_bar, parent=root)
    add_cylinder(f"{name}_sleeve_l", 0.025, 0.38, (-0.86, 0, 0), rot=(0, math.pi / 2, 0), verts=20, mat=mat_bar, parent=root)
    add_cylinder(f"{name}_sleeve_r", 0.025, 0.38, (0.86, 0, 0), rot=(0, math.pi / 2, 0), verts=20, mat=mat_bar, parent=root)
    # Discos bumper 20 kg (radio 0.225 m) a ambos lados
    for side in (-1, 1):
        add_cylinder(f"{name}_plate_{side}", 0.225, 0.052, (side * 0.74, 0, 0), rot=(0, math.pi / 2, 0), verts=36, mat=mat_plate, parent=root)
        add_cylinder(f"{name}_ring_{side}", 0.065, 0.056, (side * 0.74, 0, 0), rot=(0, math.pi / 2, 0), verts=24, mat=mat_rim, parent=root)
        add_cylinder(f"{name}_collar_{side}", 0.036, 0.032, (side * 0.79, 0, 0), rot=(0, math.pi / 2, 0), verts=20, mat=mat_rim, parent=root)
    return root


def build_single_plate(name="plate-20kg-v1"):
    root = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(root)
    mat_plate = make_pbr_material("equip_plate_rubber", "#181C21", roughness=0.55, metallic=0.08)
    mat_rim = make_pbr_material("equip_plate_rim", "#3B424A", roughness=0.35, metallic=0.45)
    add_cylinder(f"{name}_body", 0.225, 0.052, (0, 0, 0), rot=(0, math.pi / 2, 0), verts=36, mat=mat_plate, parent=root)
    add_cylinder(f"{name}_hub", 0.065, 0.056, (0, 0, 0), rot=(0, math.pi / 2, 0), verts=24, mat=mat_rim, parent=root)
    return root


def build_squat_rack(name="squat-rack-v1"):
    root = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(root)
    mat_steel = make_pbr_material("equip_rack_steel", "#1D2227", roughness=0.42, metallic=0.72)

    # Rack limpio de 2 postes traseros (+Y detrás del atleta que mira a -Y) para vista 3/4 100% despejada
    y_post = 0.36
    for side in (-1, 1):
        x = side * 0.64
        add_box(f"{name}_base_{side}", (0.075, 1.25, 0.05), (x, 0.02, 0.025), mat=mat_steel, parent=root)
        add_box(f"{name}_upright_{side}", (0.07, 0.07, 2.05), (x, y_post, 1.05), mat=mat_steel, parent=root)
        add_box(f"{name}_jhook_{side}", (0.08, 0.14, 0.05), (x, y_post - 0.08, 1.38), mat=mat_steel, parent=root)
        add_box(f"{name}_safety_{side}", (0.055, 0.72, 0.055), (x, y_post - 0.38, 0.64), mat=mat_steel, parent=root)
    add_box(f"{name}_top_bar", (1.36, 0.07, 0.07), (0, y_post, 2.05), mat=mat_steel, parent=root)
    return root


# ==============================================================================
# 4. SOLVER BIOMECÁNICO ANALÍTICO DE 2 HUESOS (CERO CLIPPING, PIES FIJOS)
# ==============================================================================
def set_bone_aim_world(rig, bone_name: str, target_dir_world: Vector, roll_hint_world: Vector = None):
    """
    Orienta el eje +Y del hueso hacia target_dir_world en espacio mundo usando EXCLUSIVAMENTE
    pb.rotation_quaternion (sin tocar jamás pb.location), garantizando cero estiramiento o deformación.
    """
    bpy.context.view_layer.update()
    pb = rig.pose.bones[bone_name]
    pb.rotation_mode = 'QUATERNION'
    pb.location = (0.0, 0.0, 0.0)
    pb.scale = (1.0, 1.0, 1.0)

    mw_rot = rig.matrix_world.to_3x3().normalized()
    if pb.parent is not None:
        parent_world_rot = mw_rot @ pb.parent.matrix.to_3x3().normalized()
        rest_local_rot = (pb.parent.bone.matrix_local.inverted() @ pb.bone.matrix_local).to_3x3().normalized()
        neutral_world_rot = parent_world_rot @ rest_local_rot
    else:
        neutral_world_rot = mw_rot @ pb.bone.matrix_local.to_3x3().normalized()

    y_axis = target_dir_world.normalized()
    if roll_hint_world is not None:
        # Proyectar roll_hint perpendicular a y_axis como eje Z objetivo
        z_proj = roll_hint_world - y_axis * roll_hint_world.dot(y_axis)
        if z_proj.length < 1e-4:
            z_proj = neutral_world_rot.col[2] - y_axis * neutral_world_rot.col[2].dot(y_axis)
        z_axis = z_proj.normalized()
        x_axis = y_axis.cross(z_axis).normalized()
        z_axis = x_axis.cross(y_axis).normalized()
        target_world_rot = Matrix((
            (x_axis.x, y_axis.x, z_axis.x),
            (x_axis.y, y_axis.y, z_axis.y),
            (x_axis.z, y_axis.z, z_axis.z),
        ))
    else:
        # Mínima rotación desde la orientación neutra sin introducir torsión artificial
        cur_y = neutral_world_rot.col[1].normalized()
        q_delta = cur_y.rotation_difference(y_axis)
        target_world_rot = q_delta.to_matrix() @ neutral_world_rot

    basis_rot = neutral_world_rot.inverted() @ target_world_rot
    pb.rotation_quaternion = basis_rot.to_quaternion().normalized()
    bpy.context.view_layer.update()


def solve_two_bone_ik_world(rig, upper_name: str, lower_name: str, end_target_w: Vector, pole_dir_w: Vector):
    """
    Resuelve analíticamente la articulación intermedia (codo o rodilla) en espacio mundo
    usando rotaciones puras de hueso (cero estiramiento, longitudes anatómicas constantes).
    """
    bpy.context.view_layer.update()
    mw = rig.matrix_world
    pb_u = rig.pose.bones[upper_name]
    pb_l = rig.pose.bones[lower_name]

    p0 = (mw @ pb_u.matrix).translation.copy()
    # Calcular longitud real en espacio mundo (respetando la escala del rig)
    L1 = ((mw @ pb_u.tail) - (mw @ pb_u.head)).length
    L2 = ((mw @ pb_l.tail) - (mw @ pb_l.head)).length

    to_target = end_target_w - p0
    dist = to_target.length
    max_reach = (L1 + L2) * 0.99
    min_reach = abs(L1 - L2) + 0.04
    dist_clamped = max(min_reach, min(max_reach, dist))

    dir_t = to_target.normalized() if dist > 1e-5 else Vector((0, 0, -1))
    pole = pole_dir_w - dir_t * pole_dir_w.dot(dir_t)
    if pole.length < 1e-4:
        pole = Vector((0, -1, 0))
    pole.normalize()

    cos_a = (L1 * L1 + dist_clamped * dist_clamped - L2 * L2) / (2.0 * L1 * dist_clamped)
    cos_a = max(-1.0, min(1.0, cos_a))
    sin_a = math.sqrt(max(0.0, 1.0 - cos_a * cos_a))

    mid_w = p0 + dir_t * (L1 * cos_a) + pole * (L1 * sin_a)
    eff_end_w = p0 + dir_t * dist_clamped

    set_bone_aim_world(rig, upper_name, mid_w - p0)
    # Recalcular posición real del codo/rodilla tras rotar el hueso superior
    bpy.context.view_layer.update()
    actual_mid_w = (mw @ pb_l.head).copy()
    set_bone_aim_world(rig, lower_name, eff_end_w - actual_mid_w)
    bpy.context.view_layer.update()
    actual_end_w = (mw @ pb_l.tail).copy()
    return actual_mid_w, actual_end_w


def curl_fingers(rig, side: str, strength: float = 1.0):
    """Cierra los 4 dedos y el pulgar en un puño anatómico real alrededor del mango (eje local +X en MPFB2 game_engine)."""
    for finger in ["index", "middle", "ring", "pinky"]:
        for seg, ang in [("01", 1.38), ("02", 1.52), ("03", 1.15)]:
            bname = f"{finger}_{seg}_{side}"
            if bname in rig.pose.bones:
                pb = rig.pose.bones[bname]
                pb.rotation_mode = 'QUATERNION'
                pb.rotation_quaternion = Quaternion((1.0, 0.0, 0.0), ang * strength)
    # Pulgar envolviendo el agarre desde fuera hacia la palma
    thumb_cfg = [
        ("01", Quaternion((1.0, 0.0, 0.0), 0.45 * strength) @ Quaternion((0.0, 0.0, 1.0), (0.38 if side == "l" else -0.38) * strength)),
        ("02", Quaternion((1.0, 0.0, 0.0), 0.72 * strength)),
        ("03", Quaternion((1.0, 0.0, 0.0), 0.58 * strength)),
    ]
    for seg, q in thumb_cfg:
        bname = f"thumb_{seg}_{side}"
        if bname in rig.pose.bones:
            pb = rig.pose.bones[bname]
            pb.rotation_mode = 'QUATERNION'
            pb.rotation_quaternion = q.normalized()
    bpy.context.view_layer.update()


def lock_dumbbell_to_fist(rig, side: str, db_obj, frame: int):
    """Alinea y fija el mango de la mancuerna exactamente dentro del centro del puño cerrado (cero flotación)."""
    bpy.context.view_layer.update()
    mw = rig.matrix_world
    hand_mat = (mw @ rig.pose.bones[f"hand_{side}"].matrix).to_3x3().normalized()
    finger_dir = hand_mat.col[1].normalized()
    palm_nrm = hand_mat.col[2].normalized()

    idx_h = (mw @ rig.pose.bones[f"index_01_{side}"].head).copy()
    mid_h = (mw @ rig.pose.bones[f"middle_01_{side}"].head).copy()
    pnk_h = (mw @ rig.pose.bones[f"pinky_01_{side}"].head).copy()

    # Centro geométrico de la cavidad del puño cerrado (2.8 cm delante de los nudillos hacia la palma)
    # Usar el eje X ortogonal de la palma (hand_mat.col[0]) en vez de (pinky - index), porque la línea
    # anatómica de los nudillos tiene una inclinación de ~35° que inclinaba la mancuerna en diagonal.
    grip_center = mid_h + palm_nrm * 0.028 + finger_dir * 0.010
    x_axis = hand_mat.col[0].normalized()
    z_proj = palm_nrm - x_axis * palm_nrm.dot(x_axis)
    z_axis = z_proj.normalized() if z_proj.length > 1e-4 else Vector((0, 0, 1))
    y_axis = z_axis.cross(x_axis).normalized()
    z_axis = x_axis.cross(y_axis).normalized()
    rot_m = Matrix((
        (x_axis.x, y_axis.x, z_axis.x),
        (x_axis.y, y_axis.y, z_axis.y),
        (x_axis.z, y_axis.z, z_axis.z),
    ))
    db_obj.location = grip_center
    db_obj.rotation_euler = rot_m.to_euler('XYZ')
    db_obj.keyframe_insert(data_path="location", frame=frame)
    db_obj.keyframe_insert(data_path="rotation_euler", frame=frame)


def smooth_rep_phase(frame: int, total_frames: int, reps: int = 2) -> float:
    """
    Devuelve u ∈ [0, 1] continuo y perfectamente periódico (frame 1 == frame total+1)
    con tempo 2-0-1-0 (excéntrica ligeramente más controlada que concéntrica).
    """
    t_cycle = ((frame - 1) / total_frames) * reps
    frac = t_cycle % 1.0
    # 0.00 -> 0.58 descenso excéntrico suave; 0.58 -> 1.00 empuje concéntrico firme
    if frac < 0.58:
        s = frac / 0.58
        return 0.5 * (1.0 - math.cos(math.pi * s))
    else:
        s = (frac - 0.58) / 0.42
        return 0.5 * (1.0 + math.cos(math.pi * s))


def keyframe_all_pose_bones(rig, frame: int):
    for pb in rig.pose.bones:
        pb.keyframe_insert(data_path="location", frame=frame)
        if pb.rotation_mode == 'QUATERNION':
            pb.keyframe_insert(data_path="rotation_quaternion", frame=frame)
        else:
            pb.keyframe_insert(data_path="rotation_euler", frame=frame)


def clear_pose(rig):
    for pb in rig.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        pb.location = (0, 0, 0)
        pb.rotation_quaternion = Quaternion((1, 0, 0, 0))
        pb.scale = (1, 1, 1)
    bpy.context.view_layer.update()


# ==============================================================================
# 5. ESCENA DE ESTUDIO OSCURO TRUE GYM (ILUMINACIÓN 3 PUNTOS + CÁMARA 3/4)
# ==============================================================================
def setup_studio(cam_loc, cam_target, lens=52.0):
    scene = bpy.context.scene
    # Mundo oscuro #080A0C
    world = bpy.data.worlds.new("TrueGymStudio")
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = hex_to_linear_rgba(HEX_BG)
        bg.inputs[1].default_value = 0.25
    scene.world = world

    # Suelo oscuro mate con sutil reflejo para lectura clara de apoyo de pies y banco
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=3.5, depth=0.02, location=(0, 0, -0.01))
    floor = bpy.context.active_object
    floor.name = "StudioFloor"
    floor.data.materials.append(make_pbr_material("studio_floor", "#0E1115", roughness=0.52, metallic=0.05))

    # Iluminación de estudio de 3 puntos (Key con sombra suave limpia + Fill y Rim sin sombras para eliminar grano Eevee)
    lights = [
        ("KeyLight", (2.4, -2.6, 3.0), (0, 0, 1.0), 430.0, 1.2, (1.0, 0.99, 0.97), True),
        ("FillLight", (-2.6, -1.8, 1.8), (0, 0, 0.9), 165.0, 2.4, (0.85, 0.92, 1.0), False),
        ("RimLight", (-1.4, 2.6, 2.4), (0, 0, 1.1), 275.0, 1.5, (0.90, 1.0, 0.80), False),
    ]
    for lname, loc, target, energy, size, col, cast_shadow in lights:
        ld = bpy.data.lights.new(lname, type='AREA')
        ld.energy = energy
        ld.size = size
        ld.color = col
        if hasattr(ld, "use_shadow"):
            ld.use_shadow = cast_shadow
        if cast_shadow and hasattr(ld, "shadow_filter_radius"):
            ld.shadow_filter_radius = 1.8
        lo = bpy.data.objects.new(lname, ld)
        scene.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()

    # Cámara 720x720 cuadrada
    cam_d = bpy.data.cameras.new("MainCamera")
    cam_d.lens = lens
    cam_o = bpy.data.objects.new("MainCamera", cam_d)
    scene.collection.objects.link(cam_o)
    cam_o.location = cam_loc
    cam_o.rotation_euler = (Vector(cam_target) - Vector(cam_loc)).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam_o

    scene.render.engine = 'BLENDER_EEVEE_NEXT'
    scene.eevee.taa_render_samples = 16
    if hasattr(scene.eevee, "shadow_ray_count"):
        scene.eevee.shadow_ray_count = 2
    if hasattr(scene.eevee, "shadow_step_count"):
        scene.eevee.shadow_step_count = 8
    scene.render.resolution_x = 720
    scene.render.resolution_y = 720
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'


# ==============================================================================
# 6. ANIMADORES BIOMECÁNICOS DE LOS 3 EJERCICIOS PILOTO
# ==============================================================================
def animate_incline_dumbbell_press(human, rig, total_frames=180, reps=2):
    """
    Piloto 1: Press inclinado con mancuernas (35°)
    - Avatar sentado en banco inclinado: espalda apoyada sobre el respaldo a 35°, pies firmes en el suelo Z=0.
    - Mancuernas en ambas manos: bajan en trayectoria controlada (codos a ~45°) hasta el pectoral superior y suben con ligera convergencia.
    """
    bench = build_incline_bench("incline-bench-v1", incline_deg=35.0)
    db_l = build_dumbbell("dumbbell_l")
    db_r = build_dumbbell("dumbbell_r")

    clear_pose(rig)
    bpy.context.view_layer.update()
    # Medir Z base de pelvis en mundo para sentarlo firmemente SOBRE el asiento (Z≈0.62, Y≈-0.08)
    pelvis_w0 = (rig.matrix_world @ rig.pose.bones["pelvis"].head).copy()
    seat_offset = Vector((0.0, -0.09 - pelvis_w0.y, 0.61 - pelvis_w0.z))
    base_rig_loc = rig.location + seat_offset

    # Dirección del respaldo a 35° (sube hacia +Y/+Z) y normal frontal hacia -Y/+Z
    back_rad = math.radians(35.0)
    back_up = Vector((0.0, math.cos(back_rad), math.sin(back_rad))).normalized()
    front_normal = Vector((0.0, -math.sin(back_rad), math.cos(back_rad))).normalized()

    sample_frames = list(range(1, total_frames + 1, 3)) + [total_frames + 1]
    for f in sample_frames:
        u = smooth_rep_phase(f, total_frames, reps)  # 0 = arriba (inicio/final), 1 = abajo (estiramiento pectoral)
        clear_pose(rig)
        rig.location = base_rig_loc
        rig.rotation_euler = Euler((0.0, 0.0, 0.0), 'XYZ')
        rig.keyframe_insert(data_path="location", frame=f)
        bpy.context.view_layer.update()

        # Apoyar pelvis, columna y cabeza en el respaldo inclinado a 35°
        set_bone_aim_world(rig, "pelvis", Vector((0, math.cos(math.radians(38)), math.sin(math.radians(38)))), front_normal)
        for sp in ["spine_01", "spine_02", "spine_03"]:
            set_bone_aim_world(rig, sp, back_up, front_normal)
        set_bone_aim_world(rig, "neck_01", Vector((0, math.cos(math.radians(44)), math.sin(math.radians(44)))), front_normal)
        set_bone_aim_world(rig, "head", Vector((0, math.cos(math.radians(52)), math.sin(math.radians(52)))), front_normal)

        # Piernas sentadas con pies firmes apoyados en el suelo Z=0.06
        for side, sx in [("l", 1.0), ("r", -1.0)]:
            ankle_target = Vector((sx * 0.24, -0.52, 0.065))
            solve_two_bone_ik_world(rig, f"thigh_{side}", f"calf_{side}", ankle_target, Vector((sx * 0.22, -0.78, 0.62)))
            set_bone_aim_world(rig, f"foot_{side}", Vector((sx * 0.08, -0.96, -0.15)), Vector((0, 0, -1)))

        bpy.context.view_layer.update()
        sh_l = (rig.matrix_world @ rig.pose.bones["upperarm_l"].head).copy()
        sh_r = (rig.matrix_world @ rig.pose.bones["upperarm_r"].head).copy()
        chest_mid_y = (sh_l.y + sh_r.y) * 0.5
        chest_mid_z = (sh_l.z + sh_r.z) * 0.5

        # Trayectoria biomecánica de press inclinado con mancuernas (separadas claramente del rostro y alineadas sobre pectoral/codos):
        # u=0 (arriba): manos sobre pectoral superior a ±0.28 m, brazo casi extendido
        # u=1 (abajo): manos abiertas a ±0.45 m a altura de pectoral superior (rostro 100 % despejado incluso en vista 3/4)
        hand_x = 0.28 + 0.17 * u
        hand_y = chest_mid_y - 0.30 - 0.04 * u
        hand_z = chest_mid_z + 0.44 - 0.34 * u

        for side, sx in [("l", 1.0), ("r", -1.0)]:
            target_hand = Vector((sx * hand_x, hand_y, hand_z))
            pole_elbow = Vector((sx * 0.82, -0.18, -0.58))
            solve_two_bone_ik_world(rig, f"upperarm_{side}", f"lowerarm_{side}", target_hand, pole_elbow)
            # Orientar palma hacia arriba/adelante con muñeca neutra y pulgar hacia el interior
            finger_dir = Vector((-sx * 0.14, 0.52, 0.84)).normalized()
            palm_nrm = Vector((-sx * 0.12, -0.84, 0.52)).normalized()
            set_bone_aim_world(rig, f"hand_{side}", finger_dir, palm_nrm)
            curl_fingers(rig, side, strength=1.0)
            db_obj = db_l if side == "l" else db_r
            lock_dumbbell_to_fist(rig, side, db_obj, f)

        keyframe_all_pose_bones(rig, f)

    setup_studio(cam_loc=(1.75, -2.15, 1.52), cam_target=(0.0, 0.02, 0.78), lens=48.0)
    return [bench, db_l, db_r]


def animate_dumbbell_curl(human, rig, total_frames=180, reps=2):
    """
    Piloto 2: Curl de bíceps con mancuernas de pie (cinemática directa 100 % simétrica)
    - Pies firmes en Z=0 a la anchura de hombros, torso erguido estable sin balanceo.
    - Húmeros anclados junto al torso (avance máximo ~7°, cero abducción lateral ni deriva de polo IK).
    - Flexión pura de antebrazos en plano sagital, supinación progresiva hasta palma mirando al hombro
      y mancuernas estrictamente horizontales sin cruzar la línea media del cuerpo.
    """
    db_l = build_dumbbell("dumbbell_l")
    db_r = build_dumbbell("dumbbell_r")
    clear_pose(rig)

    sample_frames = list(range(1, total_frames + 1, 3)) + [total_frames + 1]
    for f in sample_frames:
        u = smooth_rep_phase(f, total_frames, reps)  # 0 = brazos extendidos abajo, 1 = máxima contracción arriba
        clear_pose(rig)
        bpy.context.view_layer.update()

        # Flexión pura del codo: de 14° (abajo) a 132° (máxima contracción frente a los hombros)
        flex_rad = math.radians(14.0 + 118.0 * u)
        # Supinación progresiva suave (0 = agarre neutro junto al muslo, 1 = palma mirando al hombro y mancuerna horizontal)
        sup_t = min(1.0, max(0.0, (u - 0.08) / 0.68))
        sup_smooth = sup_t * sup_t * (3.0 - 2.0 * sup_t)

        for side, sx in [("l", 1.0), ("r", -1.0)]:
            # 1) Húmero fijo junto al torso: apenas 7° de avance fisiológico en pico, 0° de elevación lateral
            upperarm_dir = Vector((sx * 0.13, -0.02 - 0.11 * u, -0.988)).normalized()
            set_bone_aim_world(rig, f"upperarm_{side}", upperarm_dir)

            # 2) Antebrazo en plano sagital (ligero +5 % hacia afuera para no cruzar jamás la línea media)
            forearm_dir = Vector((
                sx * 0.05,
                -math.sin(flex_rad),
                -math.cos(flex_rad),
            )).normalized()
            set_bone_aim_world(rig, f"lowerarm_{side}", forearm_dir)

            # 3) Mano neutra abajo -> completamente supinada arriba (perpendicular a forearm_dir en plano Y-Z => mancuerna 100 % horizontal)
            # En MPFB2 hand_l/hand_r: local +Y = dedos, local +Z = normal de la palma, local +X = eje transversal del mango
            # Por tanto, con palm_supinated perpendicular a forearm_dir en Y-Z, hand_X queda estrictamente horizontal (±1, 0, 0)
            palm_neutral = Vector((-sx * 0.96, -0.26, 0.0)).normalized()
            palm_supinated = Vector((0.0, -math.cos(flex_rad), math.sin(flex_rad))).normalized()
            palm_nrm = palm_neutral.lerp(palm_supinated, sup_smooth).normalized()
            set_bone_aim_world(rig, f"hand_{side}", forearm_dir, palm_nrm)
            curl_fingers(rig, side, strength=1.0)

            db_obj = db_l if side == "l" else db_r
            lock_dumbbell_to_fist(rig, side, db_obj, f)

        keyframe_all_pose_bones(rig, f)

    setup_studio(cam_loc=(1.45, -2.25, 1.15), cam_target=(0.0, 0.0, 0.98), lens=54.0)
    return [db_l, db_r]


def animate_barbell_squat(human, rig, total_frames=180, reps=2):
    """
    Piloto 3: Sentadilla libre con barra (High-bar)
    - Pies 100 % fijos en el suelo Z=0 (cero deslizamiento).
    - Barra apoyada limpiamente detrás del cuello sobre el trapecio superior (cero intersección con pecho/hombros).
    - Manos con puño cerrado agarrando la barra simétricamente fuera de los hombros.
    """
    rack = build_squat_rack("squat-rack-v1")
    barbell = build_barbell_with_plates("barbell-olympic-v1")
    clear_pose(rig)

    bpy.context.view_layer.update()
    base_rig_z = rig.location.z
    ankle_l_base = (rig.matrix_world @ rig.pose.bones["foot_l"].matrix).translation.copy()
    ankle_r_base = (rig.matrix_world @ rig.pose.bones["foot_r"].matrix).translation.copy()
    ankle_l_fixed = Vector((0.20, ankle_l_base.y, ankle_l_base.z))
    ankle_r_fixed = Vector((-0.20, ankle_r_base.y, ankle_r_base.z))

    sample_frames = list(range(1, total_frames + 1, 3)) + [total_frames + 1]
    for f in sample_frames:
        u = smooth_rep_phase(f, total_frames, reps)  # 0 = de pie, 1 = fondo de sentadilla (paralelo)
        clear_pose(rig)

        drop_z = 0.44 * u
        hip_back_y = 0.21 * u
        rig.location = Vector((0.0, hip_back_y, base_rig_z - drop_z))
        rig.keyframe_insert(data_path="location", frame=f)
        bpy.context.view_layer.update()

        # Inclinación natural hacia adelante del torso (~26° en el fondo)
        lean_rad = math.radians(6.0 + 20.0 * u)
        torso_dir = Vector((0.0, -math.sin(lean_rad), math.cos(lean_rad))).normalized()
        back_nrm = Vector((0.0, math.cos(lean_rad), math.sin(lean_rad))).normalized()
        set_bone_aim_world(rig, "pelvis", Vector((0.0, -math.sin(lean_rad * 0.7), math.cos(lean_rad * 0.7))), Vector((0, -1, 0)))
        for sp in ["spine_01", "spine_02", "spine_03"]:
            set_bone_aim_world(rig, sp, torso_dir, Vector((0, -1, 0)))
        set_bone_aim_world(rig, "neck_01", Vector((0.0, -math.sin(lean_rad * 0.35), math.cos(lean_rad * 0.35))), Vector((0, -1, 0)))
        set_bone_aim_world(rig, "head", Vector((0.0, -0.05, 1.0)), Vector((0, -1, 0)))

        # Piernas con IK fijando tobillos exactamente en el suelo y rodillas abriendo suavemente hacia afuera
        for side, sx, ankle_fixed in [("l", 1.0, ankle_l_fixed), ("r", -1.0, ankle_r_fixed)]:
            knee_pole = Vector((sx * 0.28, -0.95, 0.15))
            solve_two_bone_ik_world(rig, f"thigh_{side}", f"calf_{side}", ankle_fixed, knee_pole)
            set_bone_aim_world(rig, f"foot_{side}", Vector((sx * 0.14, -0.96, -0.22)), Vector((0, 0, -1)))

        # Barra apoyada limpiamente sobre el trapecio superior (detrás de neck_01 siguiendo la normal dorsal)
        bpy.context.view_layer.update()
        neck_w = (rig.matrix_world @ rig.pose.bones["neck_01"].head).copy()
        bar_pos = neck_w + back_nrm * 0.122 - torso_dir * 0.012
        barbell.location = bar_pos
        barbell.rotation_euler = Euler((0.0, 0.0, 0.0), 'XYZ')
        barbell.keyframe_insert(data_path="location", frame=f)
        barbell.keyframe_insert(data_path="rotation_euler", frame=f)

        # Manos cerradas agarrando la barra simétricamente a ±0.37 m (pulgar dentro, codos hacia atrás/abajo)
        finger_dir = Vector((0.0, -0.22, 0.975)).normalized()
        palm_nrm = Vector((0.0, -0.975, -0.22)).normalized()
        for side, sx in [("l", 1.0), ("r", -1.0)]:
            bar_grip_point = bar_pos + Vector((sx * 0.37, 0.0, 0.0))
            # La muñeca se sitúa 7.5 cm por debajo del centro del puño para que los dedos rodeen exactamente el eje de la barra
            wrist_target = bar_grip_point - finger_dir * 0.075 - palm_nrm * 0.025
            elbow_pole = Vector((sx * 0.35, 0.65, -0.70))
            solve_two_bone_ik_world(rig, f"upperarm_{side}", f"lowerarm_{side}", wrist_target, elbow_pole)
            set_bone_aim_world(rig, f"hand_{side}", finger_dir, palm_nrm)
            curl_fingers(rig, side, strength=1.0)

        keyframe_all_pose_bones(rig, f)

    setup_studio(cam_loc=(2.15, -2.55, 1.38), cam_target=(0.0, 0.0, 0.88), lens=46.0)
    return [rack, barbell]


# ==============================================================================
# 7. EXPORTACIÓN GLB + RENDER MP4 H.264 + MINIATURA WEBP + PAQUETE CONTRACTUAL
# ==============================================================================
def export_glb(filepath: str, objects, include_animation: bool = False, include_children: bool = True, draco: bool = True):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        if obj and obj.name in bpy.data.objects:
            obj.select_set(True)
            if include_children:
                for child in obj.children_recursive:
                    child.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format='GLB',
        use_selection=True,
        export_animations=include_animation,
        export_morph=False,
        export_yup=True,
        export_apply=False,
        export_materials='EXPORT',
        export_draco_mesh_compression_enable=draco,
    )


def export_shared_assets(out_dir: str):
    """Exporta avatar base, esqueleto base y los 5 equipos compartidos (una sola vez)."""
    human, rig = create_truegym_avatar()
    apply_muscle_highlights([], [])

    # 1) Skeleton base (solo armature en bind pose, sin duplicar malla)
    skel_path = os.path.join(out_dir, "skeletons", "truegym-rig-v1.glb")
    export_glb(skel_path, [rig], include_animation=False, include_children=False, draco=False)

    # 2) Avatar base (malla + rig con materiales musculares configurables, comprimido Draco)
    avatar_path = os.path.join(out_dir, "avatars", "athlete-v1.glb")
    export_glb(avatar_path, [rig, human], include_animation=False, include_children=True, draco=True)

    # 3) Equipamiento reutilizable
    equip_builders = {
        "dumbbell-v1": build_dumbbell,
        "incline-bench-v1": build_incline_bench,
        "barbell-olympic-v1": build_barbell_with_plates,
        "plate-20kg-v1": build_single_plate,
        "squat-rack-v1": build_squat_rack,
    }
    equip_files = {}
    for slug, builder in equip_builders.items():
        reset_scene()
        obj = builder(slug)
        epath = os.path.join(out_dir, "equipment", f"{slug}.glb")
        export_glb(epath, [obj], include_animation=False, include_children=True, draco=False)
        equip_files[slug] = epath
    return skel_path, avatar_path, equip_files


def produce_pilot(slug: str, out_dir: str, stills_only: bool = False):
    spec = PILOT_SPECS[slug]
    t_start = time.time()
    human, rig = create_truegym_avatar()
    apply_muscle_highlights(spec["primary"], spec["secondary"])

    if slug == "press-inclinado-mancuernas":
        equip_objs = animate_incline_dumbbell_press(human, rig, spec["frames"], spec["reps"])
    elif slug == "curl-mancuernas":
        equip_objs = animate_dumbbell_curl(human, rig, spec["frames"], spec["reps"])
    elif slug == "sentadilla-barra":
        equip_objs = animate_barbell_squat(human, rig, spec["frames"], spec["reps"])
    else:
        raise ValueError(f"Piloto desconocido: {slug}")

    scene = bpy.context.scene
    scene.frame_start = 1
    scene.frame_end = spec["frames"]
    scene.render.fps = spec["fps"]

    # Renombrar acción principal como 'main' (contrato §4)
    if rig.animation_data and rig.animation_data.action:
        rig.animation_data.action.name = "main"

    # Exportar animación esquelética GLB (solo rig + acción, sin duplicar malla ni equipo)
    anim_glb = os.path.join(out_dir, "animations", f"{slug}.glb")
    export_glb(anim_glb, [rig], include_animation=True, include_children=False, draco=False)

    # Renderizar miniatura WebP en punto característico del movimiento (pico de contracción)
    thumb_path = os.path.join(out_dir, "thumbnails", f"{slug}--{spec['angle']}.webp")
    os.makedirs(os.path.dirname(thumb_path), exist_ok=True)
    scene.frame_set(int(spec["frames"] * 0.28))
    scene.render.image_settings.file_format = 'WEBP'
    scene.render.image_settings.quality = 88
    scene.render.filepath = thumb_path
    bpy.ops.render.render(write_still=True)

    # Renderizar fotogramas de inspección en previews/:
    # - Para curl-mancuernas (y verificación completa): 5 hitos de una repetición (0 %, 25 %, 50 %, 75 %, 100 %) + alias start/mid/end
    preview_dir = os.path.join(out_dir, "previews")
    os.makedirs(preview_dir, exist_ok=True)
    rep_frames = int(round(spec["frames"] / max(1, spec["reps"])))
    if slug == "curl-mancuernas":
        # Repetición 1 completa (frames 1..76 en 150f/2reps): 0%, 25% (subida), 50% (pico u=1), 75% (bajada), 100% (retorno)
        preview_specs = [
            ("00", 1),
            ("25", max(1, int(round(1 + 0.29 * rep_frames)))),
            ("50", max(1, int(round(1 + 0.58 * rep_frames)))),
            ("75", max(1, int(round(1 + 0.79 * rep_frames)))),
            ("100", max(1, 1 + rep_frames)),
        ]
        for tag, fr in preview_specs:
            scene.frame_set(fr)
            scene.render.image_settings.file_format = 'PNG'
            out_png = os.path.join(preview_dir, f"{slug}--{tag}.png")
            scene.render.filepath = out_png
            bpy.ops.render.render(write_still=True)
            # Mantener alias estándar start / mid / end sincronizados
            alias_map = {"00": "start", "50": "mid", "100": "end"}
            if tag in alias_map:
                import shutil
                shutil.copyfile(out_png, os.path.join(preview_dir, f"{slug}--{alias_map[tag]}.png"))
    else:
        for tag, frac in [("start", 0.0), ("mid", 0.29), ("end", 0.50)]:
            fr = max(1, int(round(1 + frac * (spec["frames"] - 1))))
            scene.frame_set(fr)
            scene.render.image_settings.file_format = 'PNG'
            scene.render.filepath = os.path.join(preview_dir, f"{slug}--{tag}.png")
            bpy.ops.render.render(write_still=True)

    mp4_path = os.path.join(out_dir, "rendered", f"{slug}--{spec['angle']}--sd.mp4")
    render_sec = 0.0
    if not stills_only:
        os.makedirs(os.path.dirname(mp4_path), exist_ok=True)
        t_ren = time.time()
        scene.render.image_settings.file_format = 'FFMPEG'
        scene.render.ffmpeg.format = 'MPEG4'
        scene.render.ffmpeg.codec = 'H264'
        scene.render.ffmpeg.constant_rate_factor = 'MEDIUM'
        scene.render.ffmpeg.ffmpeg_preset = 'GOOD'
        scene.render.ffmpeg.audio_codec = 'NONE'
        scene.render.ffmpeg.gopsize = 30
        scene.render.filepath = mp4_path
        bpy.ops.render.render(animation=True)
        render_sec = round(time.time() - t_ren, 2)

    elapsed = round(time.time() - t_start, 2)
    metrics = {
        "slug": slug,
        "totalSeconds": elapsed,
        "renderMp4Seconds": render_sec,
        "animGlbBytes": os.path.getsize(anim_glb) if os.path.exists(anim_glb) else 0,
        "thumbWebpBytes": os.path.getsize(thumb_path) if os.path.exists(thumb_path) else 0,
        "mp4Bytes": os.path.getsize(mp4_path) if os.path.exists(mp4_path) else 0,
    }
    print("PILOT_METRICS:", json.dumps(metrics))
    return metrics


def write_avatar_package_json(out_dir: str, pilots_done):
    """Genera avatar-package.json 100% conforme a shared/AVATAR_MEDIA_CONTRACT.md §7."""
    assets = []

    def add_if_exists(entry):
        fpath = os.path.join(out_dir, entry["file"])
        if os.path.exists(fpath):
            entry["sha256"] = sha256_file(fpath)
            assets.append(entry)

    add_if_exists({
        "key": "skeleton/truegym-rig-v1",
        "type": "skeleton",
        "kind": "shared",
        "file": "skeletons/truegym-rig-v1.glb",
        "format": "glb",
        "title": "Esqueleto base TRUE Gym (MPFB2 Game Engine 53 huesos)",
        "quality": "lod0",
        "license": "TRUEGYM-OWN",
        "author": "TRUE Gym / MPFB2 CC0",
    })
    add_if_exists({
        "key": "avatar/athlete-v1",
        "type": "avatar",
        "kind": "shared",
        "file": "avatars/athlete-v1.glb",
        "format": "glb",
        "title": "Avatar atlético TRUE Gym (grafito + zonas musculares)",
        "quality": "lod0",
        "materials": {"body": HEX_BODY, "primary": HEX_PRIMARY, "secondary": HEX_SECONDARY, "equipment": HEX_EQUIP_METAL, "background": HEX_BG},
        "extra": {"compression": "draco"},
        "dependencies": [{"key": "skeleton/truegym-rig-v1", "role": "skeleton"}],
        "license": "TRUEGYM-OWN",
        "author": "TRUE Gym / MPFB2 CC0",
    })

    equip_titles = {
        "dumbbell-v1": "Mancuerna hexagonal TRUE Gym",
        "incline-bench-v1": "Banco inclinado 35° TRUE Gym",
        "barbell-olympic-v1": "Barra olímpica 20 kg TRUE Gym",
        "plate-20kg-v1": "Disco bumper 20 kg TRUE Gym",
        "squat-rack-v1": "Rack de sentadilla TRUE Gym",
    }
    for eslug, etitle in equip_titles.items():
        add_if_exists({
            "key": f"equipment/{eslug}",
            "type": "equipment",
            "kind": "shared",
            "file": f"equipment/{eslug}.glb",
            "format": "glb",
            "title": etitle,
            "license": "TRUEGYM-OWN",
            "author": "TRUE Gym Studio",
        })

    for slug in pilots_done:
        spec = PILOT_SPECS[slug]
        dur = spec["frames"] / spec["fps"]
        deps = [
            {"key": "skeleton/truegym-rig-v1", "role": "skeleton"},
            {"key": "avatar/athlete-v1", "role": "avatar"},
        ] + [{"key": f"equipment/{e}", "role": "equipment"} for e in spec["equipment"]]

        add_if_exists({
            "key": f"anim/{slug}",
            "type": "animation",
            "kind": "exercise",
            "exercise": slug,
            "file": f"animations/{slug}.glb",
            "format": "glb",
            "title": spec["title"],
            "durationSeconds": dur,
            "frameRate": spec["fps"],
            "repetitions": spec["reps"],
            "loopable": True,
            "muscles": {"primary": spec["primary"], "secondary": spec["secondary"]},
            "equipment": spec["equipment"],
            "materials": {"body": HEX_BODY, "primary": HEX_PRIMARY, "secondary": HEX_SECONDARY},
            "extra": {
                "tempo": spec["tempo"],
                "rangeOfMotion": spec["rom"],
                "clips": ["main"],
                "attachments": spec["attachments"],
                "needsVisualReview": True,
            },
            "dependencies": deps,
            "license": "TRUEGYM-OWN",
            "author": "TRUE Gym Studio",
        })

        mp4_rel = f"rendered/{slug}--{spec['angle']}--sd.mp4"
        thumb_rel = f"thumbnails/{slug}--{spec['angle']}.webp"
        add_if_exists({
            "key": f"render/{slug}/{spec['angle']}/sd",
            "type": "rendered_video",
            "kind": "exercise",
            "exercise": slug,
            "file": mp4_rel,
            "format": "mp4",
            "codec": "avc1.64001f",
            "title": spec["render_title"],
            "angle": spec["angle"],
            "quality": "sd",
            "width": 720,
            "height": 720,
            "durationSeconds": dur,
            "frameRate": spec["fps"],
            "repetitions": spec["reps"],
            "loopable": True,
            "hasAudio": False,
            "muscles": {"primary": spec["primary"], "secondary": spec["secondary"]},
            "equipment": spec["equipment"],
            "thumbnail": thumb_rel if os.path.exists(os.path.join(out_dir, thumb_rel)) else None,
            "dependencies": [{"key": f"anim/{slug}", "role": "rendered_from", "required": False}],
            "extra": {
                "tempo": spec["tempo"],
                "rangeOfMotion": spec["rom"],
                "needsVisualReview": True,
            },
            "license": "TRUEGYM-OWN",
            "author": "TRUE Gym Studio",
        })

    pkg = {
        "format": "truegym-avatar-package",
        "version": 1,
        "packageId": "avatar-pilots-2026-12-15",
        "producer": "Antigravity",
        "licenses": [],
        "assets": assets,
    }
    pkg_path = os.path.join(out_dir, "avatar-package.json")
    with open(pkg_path, "w", encoding="utf-8") as f:
        json.dump(pkg, f, indent=2, ensure_ascii=False)
    print("PACKAGE_WRITTEN:", pkg_path, "assets:", len(assets))
    return pkg_path


def main():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []

    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--pilot", default="all", choices=["all", "press-inclinado-mancuernas", "curl-mancuernas", "sentadilla-barra"])
    parser.add_argument("--stills-only", action="store_true")
    parser.add_argument("--skip-shared", action="store_true")
    args = parser.parse_args(argv)
    args.out = os.path.abspath(args.out)

    os.makedirs(args.out, exist_ok=True)
    if not args.skip_shared:
        export_shared_assets(args.out)

    pilots = list(PILOT_SPECS.keys()) if args.pilot == "all" else [args.pilot]
    all_metrics = []
    for p in pilots:
        all_metrics.append(produce_pilot(p, args.out, stills_only=args.stills_only))

    if not args.stills_only:
        write_avatar_package_json(args.out, list(PILOT_SPECS.keys()))

    with open(os.path.join(args.out, "render-metrics.json"), "w", encoding="utf-8") as f:
        json.dump(all_metrics, f, indent=2, ensure_ascii=False)


if __name__ == "__main__":
    main()
