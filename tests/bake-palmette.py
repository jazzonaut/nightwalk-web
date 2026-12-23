"""Blender 5.3 background build of a two-metre enamel and brass window head.
Local X spans the opening. -Y faces the street. Z starts at the lintel.
"""
from pathlib import Path
from math import cos, sin, pi
import bpy
import bmesh
from mathutils import Vector

out = Path(__file__).resolve().parents[1] / 'src/render'
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 18
scene.cycles.max_bounces = 3
scene.world = bpy.data.worlds.new('Midnight')
scene.world.color = (.09, .13, .24)
mesh = bpy.data.meshes.new('Palmette')
obj = bpy.data.objects.new('Palmette', mesh)
scene.collection.objects.link(obj)
bpy.context.view_layer.objects.active = obj
obj.select_set(True)
atlas = bpy.data.images.new('Enamel', width=1024, height=1024, float_buffer=True, alpha=False)
finishes = [((.025,.18,.19), .21, 0), ((.77,.39,.11), .79, 0),
            ((.044,.074,.14), .15, 0), ((1,.54,.17), 0, 1.4)]
for colour, metal, emission in finishes:
    mat = bpy.data.materials.new('Finish')
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    shader = nodes['Principled BSDF'].inputs
    shader['Base Color'].default_value = (*colour,1)
    shader['Metallic'].default_value = metal
    shader['Roughness'].default_value = .33
    shader['Emission Color'].default_value = (*colour,1)
    shader['Emission Strength'].default_value = emission
    target = nodes.new('ShaderNodeTexImage')
    target.image = atlas
    nodes.active = target
    mesh.materials.append(mat)

bm = bmesh.new()


def strut(a, b, width, depth, finish, bevel=0):
    axis = Vector(b)-Vector(a)
    up = Vector((-axis.z,0,axis.x)).normalized()*width
    offset = Vector((0,depth,0))
    verts = bmesh.ops.create_cube(bm,size=1)['verts']
    for v in verts:
        x,y,z = v.co
        v.co = Vector(a)+axis*(x+.5)+up*z+offset*y
    for v in verts:
        for face in v.link_faces:
            face.material_index = finish
    if bevel:
        edges = list({e for v in verts for e in v.link_edges})
        bmesh.ops.bevel(bm,geom=edges,offset=bevel,segments=2,affect='EDGES',material=finish)


def course(x, h, reach, width, depth, finish, bevel=0):
    strut((-x,-reach,h),(x,-reach,h),width,depth,finish,bevel)


course(1,.21,.03,.42,.09,2,.014)
course(.96,.205,.074,.338,.043,0,.009)
for h in (.039,.385):
    course(.99,h,.102,.027,.049,1,.005)
course(1,.441,.067,.053,.172,2,.012)
course(.95,.454,.155,.012,.008,1)
for sign in (-1,1):
    for i in range(5):
        x = sign*(.685+.055*i)
        strut((x,-.11,.07),(x,-.11,.33-i*.03),.023,.024,1)
    for i in range(3):
        x = sign*(.54+.049*i)
        strut((x,-.108,.076),(x+sign*.17,-.108,.35),.016,.013,1)
for radius, thickness in ((.59,.019),(.52,.011),(.217,.023)):
    def point(t):
        return (radius*cos(t),-.121,.064+radius*.507*sin(t))
    for k in range(24):
        strut(point(pi*k/24),point(pi*(k+1)/24),thickness,.023,1)
for k in range(1,14):
    a = pi*k/14
    def spoke(r):
        return (r*cos(a),-.104,.064+r*.507*sin(a))
    strut(spoke(.19),spoke(.53),.015,.016,1)
for i in range(-2,3):
    x = i*.047
    strut((x,-.121,.064),(x,-.121,.157-.012*abs(i)),.035,.037,3,.005)
bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
bm.to_mesh(mesh)
bm.free()
mesh.update()
mesh.uv_layers.new(name='Light')
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=1.14, island_margin=.003, margin_method='FRACTION')
bpy.ops.object.mode_set(mode='OBJECT')
mesh.uv_layers.new(name='Finish',do_init=False)
mesh.uv_layers.active_index = 0
mesh.uv_layers[0].active_render = True
pigment = mesh.color_attributes.new(name='Pigment',type='BYTE_COLOR',domain='CORNER')
mesh.color_attributes.active_color = pigment
for face in mesh.polygons:
    colour, metal, emission = finishes[face.material_index]
    for i in face.loop_indices:
        pigment.data[i].color = (*colour,1)
        mesh.uv_layers[1].data[i].uv = (metal,1-emission)

for position, colour, power in [((0,-.8,.02),(1,.49,.21),14),((-1,-1,2),(.42,.64,1),66)]:
    lamp = bpy.data.lights.new('Bounce','POINT')
    lamp.energy = power
    lamp.color = colour
    lamp.shadow_soft_size = .41
    light = bpy.data.objects.new('Light',lamp)
    light.location = position
    scene.collection.objects.link(light)
scene.render.bake.use_pass_glossy = False
scene.render.bake.use_pass_transmission = False
bpy.ops.object.bake(type='COMBINED', margin=3, margin_type='EXTEND')
scene.render.image_settings.file_format='WEBP'
scene.render.image_settings.quality=98
atlas.save_render(str(out/'textures/palmette-light.webp'),scene=scene)
bpy.ops.export_scene.gltf(filepath=str(out/'models/palmette.glb'),
    export_format='GLB', use_selection=True, export_materials='NONE',
    export_vertex_color='ACTIVE', export_texcoords=True, export_normals=True,
    export_yup=True, export_animations=False)
