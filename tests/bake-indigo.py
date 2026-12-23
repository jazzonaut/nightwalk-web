"""Bake the recessed salon behind the real-time doors from Indigo Tower II (Blender 5.3).
Run from the study directory with blender -b -P path/to/bake-indigo.py.
"""
from pathlib import Path
import sys

study = Path.cwd() / 'indigo.py'
source = study.read_text(encoding='utf-8-sig').split('for k,level in enumerate(levels):')[0]
__file__ = str(study)
exec(compile(source, str(study), 'exec'))
reception(Bay(0,0,0,2), 0, 3.6, 2.64)
group('Done')
camera('Bake',(0,-3.6,1.8),(0,2.1,1.8),48)
s.camera = cameras['Bake']
s.camera.data.type = 'ORTHO'
s.camera.data.ortho_scale = 3.6
softbox('Fill',(0,0,2.3),(0,2,1.65),3,54,(1,.68,.39))
s.render.resolution_x = s.render.resolution_y = 1536
s.cycles.samples = 32
s.render.image_settings.file_format='WEBP'
s.render.image_settings.quality=94
s.render.filepath=str(Path(sys.argv[sys.argv.index('-P')+1]).resolve().parent.parent/'src/render/textures/indigo-salon.webp')
bpy.ops.render.render(write_still=True)
