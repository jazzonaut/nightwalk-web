"""Generate the reusable salon GLB and Cycles light atlas from Indigo Tower II.
Run Blender in the external study directory. The working tree holds all runtime outputs.
"""
from pathlib import Path
import bmesh

destination = Path(__file__).resolve().parents[1] / "src/render"
study = Path.cwd() / "indigo.py"
source = study.read_text(encoding="utf-8-sig").split("for k,level in enumerate(levels):")[0]
__file__ = str(study)
exec(compile(source, str(study), "exec"))

# Remove clear sheets, leaf veins, and unseen interior tessellation. Keep the physical
# room behind the threshold. The runtime adds highlights to the bronze frames.
original_box, original_leaf, original_pipe = box, leaf, pipe


def box(m, *args):
    if m != "pane":
        original_box(m, *args)


def leaf(p, angle, length, slope, detail=False):
    original_leaf(p, angle, length, slope, False)


def pipe(m, points, radius, n=12):
    original_pipe(m, points, radius, min(n, 8))


group("Indigo salon")
shell_portico(Bay(0, 0, 0, 2), 0, 7.5, False)
group("Done")
obj = bpy.data.objects["Indigo salon"]
scene = bpy.context.scene
active = bpy.context.view_layer.objects
active.active = obj
obj.select_set(True)
# Weld the box panels and bevel cut stone and wood. Leave the rounded pipes smooth.
bm = bmesh.new()
bm.from_mesh(obj.data)
bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=.00008)
edges = [e for e in bm.edges if e.is_manifold and e.calc_face_angle() > 1.3
         and e.calc_length() > .13 and all(f.calc_area() > .035 for f in e.link_faces)]
bmesh.ops.bevel(bm, geom=edges, offset=.012, segments=3, affect="EDGES")
bm.to_mesh(obj.data)
bm.free()
obj.data.update()
# Use separate UV islands for broad light receivers. Small metal filigree retains
# a parameterised finish with specular highlights driven by the live street probe.
mesh = obj.data
names = [m.name for m in mesh.materials]
receivers = {"slate","basalt","jasper","bronze","wood","cream","lacquer","patina","dim"}
mesh.uv_layers.new(name="Light",do_init=False)
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="DESELECT")
bpy.ops.object.mode_set(mode="OBJECT")
bpy.context.tool_settings.mesh_select_mode = (False,False,True)
for face in mesh.polygons:
    material = names[face.material_index]
    face.select = material in receivers and (face.area > .035 or
        (material in {"jasper","bronze","slate"} and face.center.z > 3.64))
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.uv.smart_project(angle_limit=1.12, island_margin=.0045, margin_method='FRACTION')
bpy.ops.object.mode_set(mode="OBJECT")
# Exclude zero-area UVs from light sampling. UV1 packs finish coefficients.
def assign(o):
    data = o.data
    if o != obj:
        while data.uv_layers:
            data.uv_layers.remove(data.uv_layers[0])
        data.uv_layers.new(name="Light",do_init=False)
    data.uv_layers.new(name="Finish", do_init=False)
    data.uv_layers.active_index = 0
    data.uv_layers[0].active_render = True
    albedo = data.color_attributes.new(name="Pigment", type="BYTE_COLOR", domain="CORNER")
    data.color_attributes.active_color = albedo
    for face in data.polygons:
        material = data.materials[face.material_index]
        bsdf = material.node_tree.nodes.get("Principled BSDF")
        metal = bsdf.inputs["Metallic"].default_value
        emission = bsdf.inputs["Emission Strength"].default_value
        for i in face.loop_indices:
            if o != obj or not face.select:
                data.uv_layers[0].data[i].uv = (0,0)
            albedo.data[i].color = material.diffuse_color
            data.uv_layers[1].data[i].uv = (metal, 1-emission)
assign(obj)
# Turn the study's sign into real lettering before exporting the merged mesh.
for sign in list(scene.objects):
    if sign.type != "FONT":
        continue
    obj.select_set(False)
    active.active = sign
    sign.select_set(True)
    sign.data.resolution_u = 5
    sign.data.bevel_resolution = 0
    bpy.ops.object.convert(target="MESH")
    sign = active.active
    assign(sign)
    obj.select_set(True)
    active.active = obj
    bpy.ops.object.join()

img = bpy.data.images.new("Irradiance", width=2048, height=2048, float_buffer=True, alpha=False)
for mat in obj.data.materials:
    nodes = mat.node_tree
    target = nodes.nodes.new("ShaderNodeTexImage")
    target.image = img
    nodes.nodes.active = target
    # Studio haze is camera dependent and must not enter the bake.
    nodes.links.new(nodes.nodes.get("Principled BSDF").outputs[0],
                   nodes.nodes.get("Material Output").inputs[0])
softbox("Moon", (5,-9,10),(0,0,3),11,1750,(.39,.53,1))
softbox("Terrace", (-4,-5,2),(0,1,2),6,270,(1,.55,.25))
scene.cycles.samples = 24
scene.cycles.max_bounces = 4
scene.render.bake.margin = 7
scene.render.bake.margin_type = 'EXTEND'
scene.render.bake.use_pass_glossy = False
scene.render.bake.use_pass_transmission = False
print("Baking",len(obj.data.polygons),"faces",flush=True)
bpy.ops.object.bake(type="COMBINED", margin=7, margin_type="EXTEND")
scene.render.image_settings.file_format="WEBP"
scene.render.image_settings.quality=96
img.save_render(str(destination / "textures/indigo-light.webp"),scene=scene)
bpy.ops.export_scene.gltf(filepath=str(destination / "models/indigo-salon.glb"),
    export_format="GLB", use_selection=True, export_materials="NONE",
    export_vertex_color="ACTIVE", export_texcoords=True, export_normals=True,
    export_yup=True, export_animations=False)

# A unit-width and unit-height window insert. Depth remains in metres.
# The opening stays clear for the live room shader and the reveal sits on the sill.
for old in list(bpy.context.selected_objects):
    old.select_set(False)
group("Indigo sash")
for side in (-1,1):
    box("bronze", side*.946, -.03, 0, .084, .06, 3.86)
    box("gold", side*.918, -.068, 0, .012, .018, 3.85)
    box("ink", 0, -.052, side*1.889, 1.94,.104,.074)
    box("gold", 0, -.106, side*1.854, 1.94,.012,.018)
box("ink",0,-.041,0,.063,.078,3.8)
box("gold",0,-.083,0,.016,.009,3.8)
box("ink",0,-.044,.86,1.98,.094,.084)
box("bronze",0,-.099,.86,1.98,.018,.024)
for side in (-1,1):
    box("bronze",.5*side,-.043,1.39,.025,.061,.987)
    box("patina",side*.455,-.036,-2.548,.808,.059,.404)
    box("basalt",side*.455,-.083,-2.548,.726,.061,.308)
    box("gold",side*.455,-.121,-2.548,.04,.027,.207)
group("Complete")
sash = bpy.data.objects["Indigo sash"]
active.active = sash
sash.select_set(True)
bm = bmesh.new()
bm.from_mesh(sash.data)
bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=.00001)
bmesh.ops.bevel(bm,geom=[e for e in bm.edges if e.calc_length()>.3], offset=.004,segments=2,affect="EDGES")
bm.to_mesh(sash.data)
bm.free()
for vertex in sash.data.vertices:
    vertex.co.x /= 2
    vertex.co.z /= 3.8
sash.data.update()
assign(sash)
bpy.ops.export_scene.gltf(filepath=str(destination / "models/indigo-sash.glb"),
    export_format="GLB", use_selection=True, export_materials="NONE",
    export_vertex_color="ACTIVE", export_texcoords=True, export_normals=True,
    export_yup=True, export_animations=False)

# Folded leaves and tapered branches for the ledge trees. Reduce foliage density
# at source, preserving the study's random draws, and instance the resulting crown.
sash.select_set(False)
group("Indigo myrtle")
rng.seed(927)
leaf_number = 0


def leaf(p, angle, length, slope, detail=False):
    global leaf_number
    leaf_number += 1
    if leaf_number % 3:
        # Draw the vein inclination and pigment without emitting the blade.
        R(-.44, .44)
        rng.choice(["moss", "leaf", "leaf", "lime"])
        return
    original_leaf(p,angle,length*1.35,slope,False)


tree(0,0,.01,2.18)
group("Done")
plant = bpy.data.objects["Indigo myrtle"]
active.active = plant
plant.select_set(True)
assign(plant)
bpy.ops.export_scene.gltf(filepath=str(destination / "models/indigo-myrtle.glb"),
    export_format="GLB", use_selection=True, export_materials="NONE",
    export_vertex_color="ACTIVE", export_texcoords=True, export_normals=True,
    export_yup=True, export_animations=False)
