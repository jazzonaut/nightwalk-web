import { Pavement, pavementVertex, pavementConstants, lampConstants } from './pavement.ts'
import { uploadInstances } from './batch.ts'
import { ObjectLights, objectLightShader } from './objectLights.ts'
import { CraftLights, craftLightShader } from './craftLights.ts'
import { SkyMap, distantCity } from './sky.ts'
import windowShader from './shaders/windows.glsl?raw'
import noise from './shaders/noise.glsl?raw'
import mistVolume from './ground-mist.bin?url&inline'
import atmosphere from './shaders/atmosphere.glsl?raw'
import { hash } from '../core/seed.ts'
import streetLight from './shaders/street-light.glsl?raw'
import wetSurface from './shaders/wet.glsl?raw'
import { Street } from './street.ts'
import { Signage } from './signage.ts'
import * as T from 'three'
import { worldgen as cfg, core, tools, aliveness } from '../core/config.ts'
import { chunkSize, clearance } from '../core/roads.ts'
import { random } from '../core/world.ts'
import type { Game } from '../core/game.ts'

const shared =
  `
uniform float time,flash,lightOn;
uniform vec3 facing,ambientScale,torchOrigin,torchPower;
const float torchRange=${tools.spotlight.range.toFixed(2)},torchCutoff=${Math.cos(T.MathUtils.degToRad(tools.spotlight.spot_angle)).toFixed(6)},torchFalloff=${tools.spotlight.attenuation.toFixed(2)};
varying vec3 P;
${noise}
` + atmosphere
const litSurface = shared + lampConstants + streetLight
const variants = cfg.materials.building_variants
const wallVertex = `
attribute vec4 facade;
attribute vec4 panel0,panel1,panel2;
flat out vec4 blockers[3];
attribute vec3 tint0,tint1,tint2;
flat out vec3 spill[3];
flat out vec4 detail;
flat out uint towerSeed;
varying vec3 P,N,D,L,info;
void main(){
D=vec3(instanceMatrix[0].x,instanceMatrix[1].y,instanceMatrix[2].z);
L=(position+.5)*D;N=normal;info=instanceColor;
detail=facade;
spill[0]=tint0;spill[1]=tint1;spill[2]=tint2;
blockers[0]=panel0;blockers[1]=panel1;blockers[2]=panel2;
towerSeed=uint(facade.x)|(uint(facade.y)<<16u);
P=(instanceMatrix*vec4(position,1.)).xyz;
gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);}`
const silhouettes = aliveness.silhouettes
const windows = cfg.windows.variation
const blinds = windows.blinds_closed_chance + windows.blinds_half_chance
const wallFragment =
  litSurface +
  craftLightShader +
  objectLightShader +
  windowShader +
  `
uniform sampler2D windowMasks;
uniform vec4 wallMaterials[${variants.length}];
flat in vec4 detail;
flat in vec4 blockers[3];
flat in vec3 spill[3];
flat in uint towerSeed;
uint combine(uint a,uint b){return (a^b)*16777619u;}
uint maskHash(uint level,uint index){return combine(combine(combine(2166136261u,towerSeed),level),index);}
float unitFloat(uint value){return float(value)/4294967296.;}
const float spacingX=${cfg.facades.window_spacing.toFixed(3)};
const float floorHeight=${cfg.facades.floor_height.toFixed(3)};
const vec2 windowHalf=vec2(${cfg.facades.window_width.toFixed(3)}/spacingX,${cfg.facades.window_height.toFixed(3)}/floorHeight)*.5;
const float darkChance=${cfg.windows.variation.dark_floor_chance.toFixed(4)};
const float fullChance=darkChance+${cfg.windows.variation.fully_lit_floor_chance.toFixed(4)};
const float checkerChance=fullChance+${cfg.windows.variation.checkerboard_floor_chance.toFixed(4)};
varying vec3 N,D,L,info;
void main(){
float seed=info.x;
float w=abs(N.x)>.5?D.z:D.x;
float u=abs(N.x)>.5?L.z:L.x;
if(N.x+N.z<0.)u=w-u;
vec2 uv=vec2(u,L.y);

float bottom=P.y-L.y;
float ground=bottom<.01?${cfg.facades.ground_floor_height.toFixed(3)}:0.;
float columns=max(0.,floor((w-2.)/spacingX));
float start=(w-columns*spacingX)*.5;
float columnX=abs(N.x)>.5?L.z:L.x;
vec2 grid=vec2((columnX-start)/spacingX,(L.y-ground)/floorHeight);
vec2 cell=floor(grid),q=fract(grid)-.5;
// The C# renderer numbers opposite faces in pairs, Z faces first.
uint level=uint(max(0.,floor((bottom+ground)/floorHeight)+cell.y));
uint index=2u*uint(max(0.,cell.x))+(N.x+N.z<0.?1u:0u);
if(abs(N.x)>.5)index+=2u*uint(max(0.,floor((D.x-2.)/spacingX)));
uint floorSeed=combine(combine(2166136261u,towerSeed),level);
float floorRand=unitFloat(combine(floorSeed,5u));
float r=unitFloat(combine(combine(floorSeed,index),6u));
float stain=noise(uv*vec2(4.,.2))*.4+noise(uv*.42)*.6;
vec3 c=mix(vec3(.001,.0016,.005),vec3(.009,.011,.025),seed*stain);
c*=ambientScale*(.32+.22*abs(N.x)+.25*step(.46,q.y));
c+=flashPower*flash*boltLight*.011*max(0.,dot(N,stormDirection));
vec2 a=max(fwidth(grid),vec2(.004));
// Integrate the window rectangle over the projected pixel footprint.
vec2 lo=max(q-.5*a,-windowHalf), hi=min(q+.5*a,windowHalf);
vec2 mask=clamp((hi-lo)/a,0.,1.);
vec4 material=wallMaterials[int(detail.w)];
vec3 direct=lampLight(N,normalize(cameraPosition-P),material.rgb*(.6+.8*stain),material.a,.5);
if(abs(N.y)>.5){
// Roofs share the tower's material. Ground grime fades over the first 60 m.
float grime=(1.-smoothstep(0.,60.,P.y))*noise(P.xz*.1)*.4;
c=material.rgb*ambientScale*vec3(.1,.12,.22)*(1.-grime);
c+=flash*flashPower*boltLight*.012;}
else{
if(detail.z<0.){gl_FragColor=vec4(fog(c+direct+craftLight(N)+objectLight(N)),1.);return;}
bool blocked=false;
// Signs suppress whole overlapping windows, including the visible edges.
vec2 windowCenter=vec2((abs(N.x)>.5?P.z:P.x)-q.x*spacingX,P.y-q.y*floorHeight);
for(int i=0;i<3;i++){
    vec4 signBounds=blockers[i];
    if(signBounds.z==0.)break;
    if(sign(signBounds.z)!=N.x+N.z||sign(signBounds.w)!=(abs(N.x)>.5?-1.:1.))continue;
    vec2 overlap=abs(windowCenter-signBounds.xy)-abs(signBounds.zw)-windowHalf*vec2(spacingX,floorHeight);
    blocked=blocked||(overlap.x<0.&&overlap.y<=0.);
    vec2 separation=max(abs(vec2(abs(N.x)>.5?P.z:P.x,P.y)-signBounds.xy)-abs(signBounds.zw),0.);
    float light=exp(-length(separation)*.72)*(1.-smoothstep(30.,55.,distance(P,cameraPosition)));
    c+=spill[i]*light;
}
float windowTop=ground+(cell.y+.5+windowHalf.y)*floorHeight;
if(!blocked&&cell.x>=0.&&cell.x<columns&&cell.y>=0.&&windowTop<=D.y-1.){
float lit=floorRand<darkChance?float(r<.1):floorRand<fullChance?1.:
floorRand<checkerChance?float((level+index)%2u==0u):float(r<detail.z);
uint face=(abs(N.x)>.5?2u:0u)+(index&1u);
float variation=unitFloat(combine(maskHash(level,index),face));
vec3 col=windowLight(detail.x/65535.,variation);
// Match SilhouetteState.Generate. Only cats can drift in the original atlas.
if(info.y>.5&&lit>.5&&distance(cameraPosition,P)<${silhouettes.visibility_range.toFixed(1)}&&
   unitFloat(combine(maskHash(level,index),100u))<${(silhouettes.enabled ? silhouettes.density : 0).toFixed(4)}){
 int kind=int(maskHash(level+100u,index)%15u);
 vec2 local=q/(2.*windowHalf)+.5;
 if(kind>=4&&kind<=6&&unitFloat(maskHash(level+200u,index))<.5){
   float phase=time+unitFloat(maskHash(level+300u,index))*10.+unitFloat(maskHash(level+400u,index))*6.28;
   local+=vec2(.08*sin(phase*.942),-.03*cos(phase*.6));
 }
 const float blur[15]=float[15](.25,.25,.4,.3,.6,.6,.6,.7,.7,.7,.8,.9,1.2,.5,.6);
 vec2 atlas=(vec2(float(kind%4),float(3-kind/4))+clamp(local,.05,.95))*.25;
 float lod=log2(max(1.,128.*${silhouettes.blur_radius.toFixed(3)}*blur[kind]));
 float shadow=textureLod(windowMasks,atlas,lod).r;
 float fade=1.-smoothstep(${(silhouettes.visibility_range - silhouettes.visibility_margin).toFixed(1)},${silhouettes.visibility_range.toFixed(1)},distance(P,cameraPosition));
 col*=1.-shadow*fade*${silhouettes.opacity.toFixed(3)};
}
c=mix(c,col*lit+vec3(.001,.002,.006),mask.x*mask.y);
}

}
gl_FragColor=vec4(fog(c+direct+craftLight(N)+objectLight(N)),1.);
}`
const skyFragment =
  shared +
  `
void main(){
vec3 v=normalize(P-cameraPosition);
gl_FragColor=vec4(air(v),1.);}`
const groundFragment =
  litSurface +
  craftLightShader +
  objectLightShader +
  `
const float spacing=${cfg.roads.minor_spacing.toFixed(2)};
const float major=${cfg.roads.major_spacing.toFixed(2)};
const float clearance=${clearance.toFixed(2)};
// Return the closest valid centerline and its half width. A minor road
// that would crowd a major intersection is suppressed on the CPU too.
vec2 street(float x){
    vec2 found=vec2(round(x/major)*major,${(cfg.roads.major_width / 2).toFixed(2)});
    for(int i=0;i<2;i++){
        float candidate=(floor(x/spacing)+float(i))*spacing;
        if(abs(candidate-round(candidate/major)*major)>=clearance&&abs(candidate-x)<abs(found.x-x))
            found=vec2(candidate,${(cfg.roads.minor_width / 2).toFixed(2)});
    }
    return found;
}
uniform sampler2D reflection;
uniform vec2 resolution;
uniform float wet;
${pavementConstants}
${wetSurface}`
const gfx = core.graphics,
  storm = core.sky_effects
const surface = cfg.wet_surface
// R8 slices from the original RainSystem's NoiseTexture3D, in Z order.
function groundMistTexture() {
  const raw = atob(mistVolume.slice(mistVolume.indexOf(',') + 1))
  const voxels = Uint8Array.from(raw, (c) => c.charCodeAt(0))
  const texture = new T.Data3DTexture(voxels, 64, 16, 64)
  texture.wrapS = texture.wrapR = T.MirroredRepeatWrapping
  texture.format = T.RedFormat
  texture.generateMipmaps = true
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.magFilter = T.LinearFilter
  texture.needsUpdate = true
  return texture
}
export class City {
  wetness = cfg.wet_surface.wetness
  mirror = new T.WebGLRenderTarget(512, 288, {
    type: T.HalfFloatType,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  })
  skyMap = new SkyMap()
  craftLights = new CraftLights()
  objectLights = new ObjectLights()
  uniforms = {
    ...this.craftLights.uniforms,
    ...this.objectLights.uniforms,
    wallMaterials: {
      value: variants.map(
        ({ color, roughness }) => new T.Vector4(...new T.Color(color).toArray(), roughness),
      ),
    },
    windowWarm: { value: new T.Color(windows.warm_color) },
    windowCool: { value: new T.Color(windows.cool_color) },
    accentPink: { value: new T.Color(windows.accent_magenta) },
    accentCyan: { value: new T.Color(windows.accent_cyan) },
    windowEmission: { value: cfg.windows.emission_strength },
    windowChances: {
      value: new T.Vector4(
        windows.blinds_closed_chance,
        blinds,
        blinds + windows.curtain_chance,
        windows.accent_chance,
      ),
    },
    windowMasks: { value: new T.TextureLoader().load('window-masks.png') },
    skyMap: { value: this.skyMap.target.texture },
    skyTop: { value: new T.Color(gfx.sky_top_color).multiplyScalar(gfx.sky_energy) },
    skyHorizon: { value: new T.Color(gfx.sky_horizon_color).multiplyScalar(gfx.sky_energy) },
    groundHorizon: {
      value: new T.Color(gfx.sky_ground_horizon_color.slice(0, 7)).multiplyScalar(
        gfx.sky_ground_energy,
      ),
    },
    groundBottom: {
      value: new T.Color(gfx.sky_ground_color).multiplyScalar(gfx.sky_ground_energy),
    },
    skyCurve: { value: gfx.sky_curve },
    stormDirection: { value: new T.Vector3() },
    mistRadius: { value: core.weather.ground_mist_coverage_radius },
    fogDensity: { value: gfx.fog_density },
    aerial: { value: gfx.fog_aerial_perspective },
    ambientScale: { value: new T.Vector3(1, 1, 1) },
    fogTint: { value: new T.Color(gfx.fog_color) },
    volumeDensity: { value: gfx.volumetric_fog_density },
    volumeRange: { value: gfx.volumetric_fog_length },
    volumeLight: {
      value: new T.Color(gfx.volumetric_fog_emission).multiplyScalar(
        gfx.volumetric_fog_emission_energy,
      ),
    },
    mistVolume: { value: groundMistTexture() },
    mistDensity: { value: gfx.ground_mist_density },
    mistFalloff: { value: gfx.ground_mist_height_falloff },
    mistAmbient: { value: gfx.ground_mist_ambient },
    mistEmission: { value: gfx.ground_mist_emission },
    mistHeight: { value: gfx.ground_mist_height },
    mistLight: { value: new T.Color(gfx.ground_mist_color) },
    boltLight: {
      value: new T.Color(storm.lightning_color).multiplyScalar(
        storm.lightning_volumetric_fog_energy,
      ),
    },
    flashPower: { value: storm.lightning_world_illumination },
    puddleSettings: {
      value: new T.Vector3(
        surface.puddles_enabled ? surface.puddle_scale : 0,
        surface.puddle_threshold,
        surface.puddle_edge_softness,
      ),
    },
    asphalt: {
      value: new T.Vector4(
        surface.texture_scale,
        surface.texture_variation,
        surface.wet_darkening,
        surface.wet_roughness,
      ),
    },
    wetNoise: { value: new T.Vector2(surface.wetness_noise_scale, surface.wetness_noise_strength) },
    time: { value: 0 },
    flash: { value: 0 },
    lightOn: { value: 0 },
    torchOrigin: { value: new T.Vector3() },
    torchPower: {
      value: new T.Color(tools.spotlight.color).multiplyScalar(tools.spotlight.energy),
    },
    facing: { value: new T.Vector3() },
    resolution: { value: new T.Vector2() },
    mirrorVP: { value: new T.Matrix4() },
    reflection: { value: this.mirror.texture },
    baseWetness: { value: surface.wetness },
    wet: { value: surface.wetness },
  }
  facade = new T.InstancedBufferAttribute(new Float32Array(6000 * 4), 4)
  panelTints = Array.from(
    { length: 3 },
    () => new T.InstancedBufferAttribute(new Float32Array(6000 * 3), 3),
  )
  blockers = Array.from(
    { length: 3 },
    () => new T.InstancedBufferAttribute(new Float32Array(6000 * 4), 4),
  )
  walls = new T.InstancedMesh(
    new T.BoxGeometry(),
    new T.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: wallVertex,
      fragmentShader: wallFragment,
    }),
    6000,
  )
  // Ledges and pipes share the facade's scattering, particularly during a flash.
  props = new T.InstancedMesh(
    new T.BoxGeometry(),
    new T.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: `
      varying vec3 P,tint,N;
      void main(){
        P=(instanceMatrix*vec4(position,1.)).xyz;
        N=normal;
        tint=instanceColor;
        gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
      }`,
      fragmentShader:
        litSurface +
        `
      varying vec3 tint,N;
      void main(){
        vec3 albedo=vec3(${new T.Color(cfg.materials.ledge.color).toArray().join(',')});
        vec3 direct=lampLight(N,normalize(cameraPosition-P),albedo,${cfg.materials.ledge.roughness.toFixed(3)},.5);
        gl_FragColor=vec4(fog(tint*ambientScale+direct),1.);
      }`,
    }),
    24000,
  )
  street: Street
  signage: Signage
  pavement: Pavement
  ground: T.Mesh
  sky: T.Mesh
  last?: Game['world']['cells']
  alive = -1
  private wallIds: string[] = []
  constructor(scene: T.Scene) {
    const surface = (fragmentShader: string) =>
      new T.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader:
          'varying vec3 P;void main(){P=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);}',
        fragmentShader,
        side: T.BackSide,
      })
    this.walls.geometry.setAttribute('facade', this.facade)
    this.panelTints.forEach((b, i) => this.walls.geometry.setAttribute('tint' + i, b))
    this.blockers.forEach((b, i) => this.walls.geometry.setAttribute('panel' + i, b))
    this.sky = new T.Mesh(new T.SphereGeometry(1390, 32, 20), surface(skyFragment))
    const ground = {
      uniforms: this.uniforms,
      vertexShader: pavementVertex,
      fragmentShader: groundFragment,
    }
    this.pavement = new Pavement(
      scene,
      new T.ShaderMaterial({ ...ground, defines: { SIDEWALK: 1 } }),
    )
    // Shorter triangles keep interpolated pavement coordinates stable at grazing angles.
    this.ground = new T.Mesh(new T.PlaneGeometry(2000, 2000, 32, 32), new T.ShaderMaterial(ground))
    this.street = new Street(scene, this.uniforms, shared)
    this.signage = new Signage(scene, this.uniforms, shared)
    scene.add(distantCity(shared, this.uniforms))
    this.sky.renderOrder = 3
    this.ground.renderOrder = 1
    this.ground.rotation.x = -Math.PI / 2
    scene.add(this.walls, this.sky, this.ground, this.props)
  }
  update(game: Game) {
    const { world, climbed } = game
    if (this.last === world.cells) {
      if (this.alive === climbed.size) return
      this.alive = climbed.size
      // A newly reached roof changes only its window activation channel.
      const colors = this.walls.instanceColor!
      for (let i = 0; i < this.walls.count; i++) {
        const active = Number(climbed.has(this.wallIds[i]))
        if (colors.getY(i) === active) continue
        colors.setY(i, active)
        colors.addUpdateRange(i * 3 + 1, 1)
        colors.needsUpdate = true
      }
      return
    }
    this.signage.update(world.cells.values())
    this.last = world.cells
    this.alive = climbed.size
    const centerX = (world.center.x + 0.5) * chunkSize,
      centerZ = (world.center.z + 0.5) * chunkSize
    const mat = new T.Matrix4(),
      v = new T.Vector3()
    let count = 0,
      props = 0
    const box = (x: number, y: number, z: number, w: number, h: number, d: number, c: T.Color) => {
      this.props.setMatrixAt(props, mat.makeScale(w, h, d).setPosition(x, y, z))
      this.props.setColorAt(props++, c)
    }
    const steel = new T.Color('#111424')
    // Submit nearby opaque walls first so depth testing rejects hidden facades.
    const distance = ({ i, j }: { i: number; j: number }) =>
      (i - world.center.x) ** 2 + (j - world.center.z) ** 2
    const cells = Array.from(world.cells.values()).sort((a, b) => distance(a) - distance(b))
    const size = new T.Vector3(),
      color = new T.Color()
    for (const cell of cells)
      for (const { box: bounds, id, seed, roof, lit, panels } of cell.blocks) {
        const tint = (seed & 65535) / 65535
        this.facade.setXYZW(
          count,
          seed & 65535,
          seed >>> 16,
          roof ? -1 : lit,
          hash(seed, 0) % variants.length,
        )
        // Encode face normal and axis in the signs of the two half extents.
        for (let i = 0; i < 3; i++) {
          const panel = panels?.[i]
          if (!panel) {
            this.blockers[i].setXYZW(count, 0, 0, 0, 0)
            continue
          }
          const tint = new T.Color(panel.color).multiplyScalar(0.006 * panel.intensity)
          this.panelTints[i].setXYZ(count, tint.r, tint.g, tint.b)
          const side = Math.abs(panel.angle) === Math.PI / 2
          const positive = panel.angle === 0 || panel.angle === Math.PI / 2
          this.blockers[i].setXYZW(
            count,
            side ? panel.z : panel.x,
            panel.y,
            panel.w * (positive ? 0.5 : -0.5),
            panel.h * (side ? -0.5 : 0.5),
          )
        }
        bounds.getSize(size)
        this.wallIds[count] = id
        this.walls.setMatrixAt(
          count,
          mat.makeScale(size.x, size.y, size.z).setPosition(bounds.getCenter(v)),
        )
        this.walls.setColorAt(
          count++,
          color.setRGB(tint, climbed.has(id) ? 1 : 0, (tint * 3.1) % 1),
        )
        if (roof || Math.hypot(v.x - centerX, v.z - centerZ) > 145) continue
        const r = random(Math.floor(v.x), Math.floor(v.z))
        const start = bounds.min.y + (bounds.min.y === 0 ? cfg.facades.ground_floor_height : 0)
        const lip = cfg.facades.ledge_depth * 2
        for (let y = start; y < bounds.max.y - 1; y += cfg.facades.floor_height) {
          box(v.x, y, v.z, size.x + lip, cfg.facades.ledge_height, size.z + lip, steel)
          if (y > 6 && r() < 0.15) box(v.x, y + 0.7, bounds.max.z + 0.24, 0.9, 0.6, 0.5, steel)
        }
        if (tint < 0.6) box(bounds.min.x + 1, v.y, bounds.max.z + 0.12, 0.19, size.y, 0.19, steel)
      }
    for (const b of [this.facade, ...this.panelTints, ...this.blockers]) uploadInstances(b, count)
    this.pavement.update(world, centerX, centerZ)
    this.street.update(world.cells.values(), centerX, centerZ)
    for (const mesh of [this.walls, this.props]) {
      mesh.count = mesh === this.walls ? count : props
      uploadInstances(mesh.instanceMatrix, mesh.count)
      uploadInstances(mesh.instanceColor!, mesh.count)
      // Both city-wide batches surround the camera throughout the loaded grid.
      mesh.frustumCulled = false
    }
  }
}
