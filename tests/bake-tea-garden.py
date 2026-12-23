"""Bake the eight Tea Crescent IV cultivars into a transparent 4 by 2 sheet.

Run with Blender in background mode. The final argument is the absolute PNG path.
Only the new scene is rendered. The input file stays unchanged.
"""

import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

CULTIVARS = (
    "Wisteria", "Creeping fig", "Painted fern", "Ivory hosta",
    "Tea rose", "Plum camellia", "Amber azalea", "Frost agave",
)


def link(scene, data):
    obj = bpy.data.objects.new(data.name, data)
    scene.collection.objects.link(obj)
    return obj


def plate():
    scene = bpy.data.scenes.new("Herbarium")
    bpy.context.window.scene = scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 6
    scene.cycles.max_bounces = 2
    scene.render.film_transparent = True
    scene.render.resolution_x = 2048
    scene.render.resolution_y = 1024
    scene.render.resolution_percentage = 100
    scene.world = bpy.data.worlds.new("Sky")
    scene.world.color = (0.72, 0.8, 0.94)

    camera = link(scene, bpy.data.cameras.new("Plate"))
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = 4
    camera.location = (2, -6, 1)
    camera.rotation_euler.x = math.pi / 2
    scene.camera = camera
    sun = link(scene, bpy.data.lights.new("Key", "SUN"))
    sun.data.energy = 3
    sun.rotation_euler = (0.78, -0.56, 0)
    return scene


def frame_plant(scene, index, name):
    obj = link(scene, bpy.data.meshes[name + " • 01"])
    corners = [Vector(point) for point in obj.bound_box]
    # Leave a transparent gutter for filtering. The game sets each spray's aspect.
    for axis, center in ((0, index % 4 + 0.5), (2, 1.5 - index // 4)):
        low = min(p[axis] for p in corners)
        high = max(p[axis] for p in corners)
        obj.scale[axis] = 0.95 / (high - low)
        obj.location[axis] = center - (high + low) * 0.5 * obj.scale[axis]
    obj.scale.y = min(obj.scale.x, obj.scale.z)


if __name__ == "__main__":
    output = Path(sys.argv[-1])
    if not output.is_absolute() or output.suffix.lower() != ".png":
        raise ValueError("Pass an absolute output PNG path after --")
    sheet = plate()
    for slot, cultivar in enumerate(CULTIVARS):
        frame_plant(sheet, slot, cultivar)
    sheet.render.filepath = str(output)
    sheet.render.image_settings.file_format = "PNG"
    sheet.render.image_settings.color_mode = "RGBA"
    bpy.ops.render.render(write_still=True)
