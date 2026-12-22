"""Encode the Chrome journey frames with Blender 5.3 in a factory-startup process."""

from pathlib import Path

import bpy


root = Path(__file__).resolve().parents[1] / "artifacts"
files = sorted((root / "court-film").glob("*.jpg"))
if not files:
    raise RuntimeError("Run tests/court-journey.mjs with COURT_FRAMES=1 first")

scene = bpy.context.scene
editor = scene.sequence_editor_create()
sequence = editor.strips.new_image("S30", str(files[0]), channel=1, frame_start=1)
for frame in files[1:]:
    sequence.elements.append(frame.name)
sequence.frame_final_duration = len(files)
scene.frame_start = 1
scene.frame_end = len(files)
scene.view_settings.view_transform = "Standard"

render = scene.render
render.resolution_x = 1152
render.resolution_y = 648
render.resolution_percentage = 100
render.fps = 20
render.use_sequencer = True
render.image_settings.media_type = "VIDEO"
render.image_settings.file_format = "FFMPEG"
render.ffmpeg.format = "MPEG4"
render.ffmpeg.codec = "H264"
render.ffmpeg.constant_rate_factor = "HIGH"
render.ffmpeg.ffmpeg_preset = "GOOD"
render.filepath = str(root / "court-ride.mp4")
bpy.ops.render.render(animation=True)
