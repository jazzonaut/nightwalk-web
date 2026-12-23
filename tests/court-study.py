"""Create a static S30 section study in background Blender from the live Node planner."""
import io
import json
from pathlib import Path
import subprocess
import sys

import bpy
import numpy as np
from mathutils import Vector

if not bpy.app.background:
    raise RuntimeError("Run in background mode")
root = Path(__file__).resolve().parents[1]
args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if args:
    if len(args) != 2:
        raise ValueError("Supply the court centre as X Z")
    args = [str(int(value)) for value in args]
data = io.BytesIO(subprocess.check_output(
    ["node", str(root / "tests/export-court-study.mjs"), *args], cwd=root))
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 12
scene.render.resolution_x, scene.render.resolution_y = 1280, 800
scene.render.resolution_percentage = 100
scene.world = bpy.data.worlds.new("Indigo night")
scene.world.color = (0.025, 0.045, 0.11)
palette = {13: (.56,.27,.078), 14: (1,.56,.19), 15: (.02,.065,.08),
           16: (.16,.06,.02), 30: (.047,.074,.15), 35: (.23,.26,.38),
           255: (.17,.47,.54)}

def surface(code):
    mat = bpy.data.materials.new(f"S30 {code}")
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    rgb = (*palette.get(code, (.11,.14,.23)),1)
    mat.diffuse_color = rgb
    shader.inputs["Base Color"].default_value = rgb
    if code == 13:
        shader.inputs["Metallic"].default_value = .83
    if code in (2,5,14,18):
        shader.inputs["Emission Color"].default_value = (1,.46,.115,1)
        shader.inputs["Emission Strength"].default_value = 5
    if code == 255:
        shader.inputs["Transmission Weight"].default_value = .93
        shader.inputs["Roughness"].default_value = .1
    return mat

while header := data.readline():
    site = json.loads(header)
    xyz = np.frombuffer(data.read(12*site["vertices"]), "<f4").reshape(-1,3)
    triangles = np.frombuffer(data.read(12*site["faces"]), "<u4").reshape(-1,3)
    codes = np.frombuffer(data.read(site["faces"]), "u1")
    assert np.isfinite(xyz).all() and triangles.max() < len(xyz)
    mesh = bpy.data.meshes.new(site["name"])
    mesh.from_pydata((xyz[:,[0,2,1]] * [1,-1,1]).tolist(), [], triangles.tolist())
    unique, slots = np.unique(codes, return_inverse=True)
    for code in unique:
        mesh.materials.append(surface(int(code)))
    mesh.polygons.foreach_set("material_index", slots.astype(np.int32))
    mesh.update()
    scene.collection.objects.link(bpy.data.objects.new(mesh.name, mesh))

def camera(name, eye, target):
    bpy.ops.object.camera_add(location=eye)
    obj = bpy.context.object
    obj.name = name
    obj.data.lens = 24
    obj.rotation_euler = (Vector(target)-obj.location).to_track_quat("-Z","Y").to_euler()
    scene.camera = obj

y, top, end = site["market"], site["upper"], site["reach"]
camera("Indigo Tower", (22,12,top+9), (0,end,top))
camera("Sky Conservatory", (9,-17,top+10), (-3,0,top+3))
camera("Incline approach", (-2,20,y+10), (6,end,y+6))
camera("Tram terminal", (-4,17,y+2), (0,end,y+4))
camera("Fan Vault", (0,end-25,5), (0,end,y-5))
bpy.ops.object.light_add(type="SUN", rotation=(.63,.24,-.35))
bpy.context.object.data.energy = 2
out = root / "artifacts"
out.mkdir(exist_ok=True)
address = "-".join(args or ["0","80"])
bpy.ops.wm.save_as_mainfile(filepath=str(out / f"S30-{address}.blend"))

