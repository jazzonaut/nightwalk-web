"""Blender background build for the fluted opal drop, in metres below a ceiling socket."""
import bpy
from math import cos, sin, tau
from pathlib import Path

bpy.ops.wm.read_factory_settings(use_empty=True)
vertices, faces, finishes = [], [], []
# Bronze, jade enamel, inner opal glass, pale opal beads.
palette = [((.69,.34,.087),.83,0), ((.014,.104,.123),.26,0),
           ((1,.54,.164),0,1.58), ((1,.76,.35),0,1.93)]


def turn(profile, finish, count=36, fluting=0):
    start = len(vertices)
    for r, height in profile:
        for i in range(count):
            angle = tau*i/count
            radius = r*(1+fluting*cos(12*angle))
            vertices.append((radius*cos(angle),radius*sin(angle),-height))
    for j in range(len(profile)-1):
        for i in range(count):
            a = start+j*count+i
            b = start+j*count+(i+1)%count
            faces.append((a,a+count,b+count,b))
            finishes.append(finish)


turn([(.14,-.012),(.15,.016),(.148,.033),(.12,.049),(.067,.064),(.042,.095),
      (.026,.103),(.023,.27),(.066,.277),(.079,.31),(.16,.36)],0)
turn([(.05,.301),(.081,.315),(.085,.324),(.193,.38),(.197,.413),(.16,.424)],1)
turn([(.137,.39),(.166,.435),(.157,.503),(.132,.755),(.102,.83),
      (.057,.859),(.001,.88)],2,72,.047)
for r,h in [(.062,.107),(.046,.228),(.134,.347),(.198,.405),(.167,.489),(.128,.763),(.1,.838)]:
    turn([(r-.026,h-.019),(r+.003,h-.012),(r+.009,h),(r+.005,h+.01),(r-.026,h+.013)],0)
turn([(.118,.787),(.117,.817),(.086,.851),(.047,.869),(.028,.91),(.001,.93)],1)
turn([(.046,.859),(.045,.882),(.029,.904),(.001,.929)],3)
for i in range(12):
    a=tau*i/12
    start=len(vertices)
    for r,h in [(.191,.408),(.177,.449),(.167,.511),(.141,.747),(.124,.795),(.083,.845)]:
        for dx,dy in [(-1,-1),(1,-1),(1,1),(-1,1)]:
            width=.009 if i%2 else .013
            vertices.append(((r+dx*.009)*cos(a)-dy*width*sin(a),
                             (r+dx*.009)*sin(a)+dy*width*cos(a),-h))
    for j in range(5):
        for k in range(4):
            u=start+j*4+k
            v=start+j*4+(k+1)%4
            faces.append((u,u+4,v+4,v))
            finishes.append(0 if i%2 else 1)

mesh=bpy.data.meshes.new('Opal drop')
mesh.from_pydata(vertices,[],faces)
mesh.update()
obj=bpy.data.objects.new('Opal drop',mesh)
bpy.context.scene.collection.objects.link(obj)
bpy.context.view_layer.objects.active=obj
obj.select_set(True)
mesh.uv_layers.new(name='Light',do_init=False)
mesh.uv_layers.new(name='Finish',do_init=False)
pigment=mesh.color_attributes.new(name='Pigment',type='BYTE_COLOR',domain='CORNER')
mesh.color_attributes.active_color=pigment
for face,finish in zip(mesh.polygons,finishes):
    colour,metal,glow=palette[finish]
    for i in face.loop_indices:
        pigment.data[i].color=(*colour,1)
        mesh.uv_layers[1].data[i].uv=(metal,1-glow)
out=Path(__file__).resolve().parents[1]/'src/render/models/opal-drop.glb'
bpy.ops.export_scene.gltf(filepath=str(out), export_format='GLB', use_selection=True,
    export_materials='NONE',export_vertex_color='ACTIVE',export_texcoords=True,
    export_normals=True,export_yup=True,export_animations=False)
