// Renders the skycraft fleet: one instanced batch per airframe sharing a
// fleet shader, headlight and tail-light glow sprites, and the drive effects.

import * as T from 'three'

import { roadTraffic, scenery, skycraft } from '../core/config.ts'
import type { RenderedFlight as Craft } from '../core/traffic.ts'
import { shuttleCapacity } from '../core/transit.ts'
import { airframe, landing, fleetLivery, airframeNames, airframeEnds } from './airframes.ts'
import { uploadInstances } from './batch.ts'
import type { City } from './city.ts'
import { DriveEffects } from './drive-effects.ts'
import { CameraVolumes } from './visibility.ts'
import detailFade from './shaders/detail-fade.glsl?raw'
import finishShader from './shaders/finish.glsl?raw'
import passengers from './shaders/passengers.glsl?raw'
import glass from './shaders/vehicle-glass.glsl?raw'
import lampShader from './shaders/vehicle-lamps.glsl?raw'

/** Instances per airframe batch: the full flight pool plus every shuttle. */
const capacity = skycraft.pool.max_pool_size + shuttleCapacity
const renderConfig = skycraft.render

/**
 * A 4x4 glyph sheet (512 x 256 px) shared by all fleet numbers and destination boards.
 * Cells 0-9 hold digits, 10 the taxi sign, 11 and 12 the Northline and A02 shuttle boards.
 */
function letteringSheet() {
  const sheet = document.createElement('canvas')
  sheet.width = 512
  sheet.height = 256
  const context = sheet.getContext('2d')!
  context.fillRect(0, 0, 512, 256)
  context.fillStyle = 'white'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  for (let i = 0; i < 13; i++) {
    context.font = '900 58px Arial'
    context.fillText(
      i === 10 ? 'T A X I' : i === 11 ? 'NORTHLINE' : i === 12 ? 'A02 AIR' : String(i),
      128 * (i % 4) + 64,
      64 * Math.floor(i / 4) + 35,
      113,
    )
  }
  return new T.CanvasTexture(sheet)
}

/**
 * The shared fleet material. `surface` IDs come from airframes.ts; the instanced
 * `service` attribute is (gear travel m, idle 0-1, fleet number or board, trim/door channel).
 * The last channel mixes the trim towards cyan (0-1) on regular craft. A negative value
 * marks a Northline shuttle; its offset from -2 is the door travel.
 */
function fleetMaterial(atmosphere: City['atmosphere']) {
  return new T.ShaderMaterial({
    uniforms: {
      ...atmosphere.uniforms,
      trimStrength: { value: scenery.fleet.trim_strength },
      windowGlow: { value: scenery.fleet.window_glow },
      lettering: { value: letteringSheet() },
    },
    vertexShader: `
 attribute float surface;
 attribute float occupied;
 flat out float seatsTaken;
 attribute vec4 service;
 attribute vec3 lightTint;
 flat out vec3 accent;
 flat out float tag;
 flat out vec4 state;
 varying vec3 N,P,paint,local,vLocalNormal;
 varying vec2 st;
 void main(){
 seatsTaken=occupied;tag=surface; state=service;accent=lightTint;
 if((tag==9.||tag==15.)&&abs(normal.z)<.5 || tag==10.&&abs(normal.x)<.5 || tag==11.&&abs(normal.y)>.5)tag=1.;
 local=position;vLocalNormal=normal;

 if(tag==12.)local.y-=service.x*clamp((-.565-position.y)/.25,0.,1.);
 if(tag==13.)local.y-=service.x;
 N=normalize(mat3(instanceMatrix)*normal);paint=instanceColor;st=uv;
 P=(instanceMatrix*vec4(local,1.)).xyz;
 if(tag==2.)st.x=abs(normal.z)>.82?position.x:position.z;
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 }`,
    fragmentShader:
      atmosphere.shader +
      finishShader +
      glass +
      lampShader +
      detailFade +
      passengers +
      `
 uniform float trimStrength,windowGlow;
 uniform sampler2D lettering;
 flat in float tag;
 flat in vec4 state;
 flat in vec3 accent;
 varying vec3 N,paint,local,vLocalNormal;
 varying vec2 st;
 float glyph(float id, vec2 uv){
 return texture2D(lettering,(vec2(mod(id,4.),3.-floor(id/4.))+(.03+.94*uv))/vec2(4.,4.)).r;
 }
 void main(){
 vec3 view=cameraPosition-P,n=normalize(N),v=normalize(view),r=reflect(-v,n);
 if(state.w<0.)fadeDetail(${roadTraffic.fade_end.toFixed(3)});
 float idle=state.y;
 float edge=pow(1.-clamp(dot(n,v),0.,1.),3.);
 float sky=max(0.,r.y);
 vec3 neon=mix(accent,vec3(.04,.88,1.),max(state.w,0.))*trimStrength;
 vec3 metal=vec3(.13,.17,.27);
 vec3 spec=vec3(.24,.41,.72)*(edge*.65+sky*sky*.68)+vec3(.58,.22,.46)*pow(max(0.,1.-abs(r.y-.18)),24.)*.54;
 vec3 color=paint*(.265+.235*n.y+.34*sky+flash)*(.83+.17*sin(local.y*13.))+spec*.5;
 if(tag==1.||tag==13.)color=metal*.089+spec*.16;
 if(tag==3.||tag==12.)color=metal*(.44+.31*n.y+flash)+spec;
 if(tag==2.){
 // Tinted side windows with rows of seat backs and headrests.
 float row=abs(fract(st.x+.47)-.5);
 float seats=(1.-smoothstep(.13,.175,row))*(1.-smoothstep(.44,.52,local.y));
 float cabin=smoothstep(.05,.95,local.y)*windowGlow*(.22+.78*idle);
 float inside=cabin*(1.-seats*.95);
 color=vehicleGlass(vec3(.009,.022,.043)+vec3(.69,.31,.12)*inside,n,v);
 if(state.w<0. && abs(vLocalNormal.x)>.7){
   float rowId=local.z<0.?0.:local.z<1.46?1.:2.;
   float center=rowId==0.?-1.23:rowId==1.?1.04:1.86;
   color=passengers(color,rowId,local.x,vec2(local.z-center,local.y-.69),length(fwidth(local)));
 }
 }
 if(tag==16.)color=foundryBrass(faceMetres(local,normalize(vLocalNormal)),n,v);
 if(tag==4.)color=neon*1.2;
 if(tag==5.)color=vec3(1.3,1.86,2.5)*(1.-.8*idle);
 if(tag==6.)color=ribbedLens(vec3(1.75,.034,.013)*(.68+idle),st*2.-1.,max(0.,dot(n,v)));
 if(tag==7.)color=neon*(1.8-1.71*idle);
 if(tag==8.)color=vec3(1.65,.42,.035);
 if(tag==9.)color=vec3(1.6,.77,.07)*(1.08-glyph(10.,st));
 if(tag==11.)color=metal*.08+vec3(1.5,.54,.08)*glyph(state.z==2.?12.:11.,st);
 if(tag==10.||tag==15.){
 float j=floor(st.x*3.);
 float digit=mod(floor(state.z/pow(10.,2.-j)),10.);
 color=metal*.084+vec3(.98,.82,.48)*glyph(digit,vec2(.28+.44*fract(st.x*3.),st.y));
 }
 if(tag==14.){
 vec2 cell=vec2(local.z,local.y+.071)*16.;
 float checker=mod(floor(cell.x)+floor(cell.y),2.);
 color=mix(vec3(.013,.017,.03),paint,mix(checker,.5,smoothstep(.32,1.,fwidth(cell.x))));
 }
 if((tag<=3. && tag!=2.) || tag==12. || tag==13.){
  color=finishSurface(color,n,v,faceMetres(local,normalize(vLocalNormal)),.28,1.);
 }
 // Northline's service channel is negative. Its offset from -2 is
 // the signed door travel. Clip the two leaves over a lit stairwell.
 if(state.w<0. && abs(local.x)>.83 && local.y>-.46 && local.y<1.04 && abs(local.z)<.59){
   float opening=clamp(sign(local.x)*(2.+state.w),0.,1.)*.53;
   float jamb=abs(local.z)-opening;
   float height=local.y+.46;
   if(jamb<0.){
     float stepLight=1.-smoothstep(.012,.034,abs(mod(height,.19)-.095));
     color=vec3(.034,.026,.035)+vec3(.34,.18,.064)*smoothstep(.41,1.51,height);
     color+=vec3(1.2,.67,.24)*stepLight*(1.-smoothstep(.28,.41,height));
     color+=accent*1.7*smoothstep(1.39,1.49,height);
   }else if(jamb<.034 || abs(local.z)>.54 || height<.045 || height>1.45){
     color=accent*(opening>.01?1.55:.46);
   }else if(height>.57&&height<1.35&&jamb>.084&&abs(local.z)<.47){
     color=vehicleGlass(vec3(.049,.08,.105),n,v);
   }else color=metal*.44+spec*.5;
 }
 gl_FragColor=vec4(fog(color),1.);
 }`,
  })
}

/** Camera-facing additive lamp glows. Instance scale X is the sprite size in metres. */
function lampGlowMaterial() {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `
 varying vec2 offset;
 varying vec3 tint;
 void main(){
 vec4 origin=viewMatrix*instanceMatrix[3];
 offset=position.xy*2.;
 origin.xy+=position.xy*instanceMatrix[0].x;
 tint=instanceColor;
 gl_Position=projectionMatrix*origin;
 }`,
    fragmentShader: `
 varying vec2 offset;
 varying vec3 tint;
 void main(){float r=length(offset);gl_FragColor=vec4(tint,(1.-smoothstep(.05,1.,r))/(1.+90.*r*r));}
 `,
  })
}

/** Draws every visible skycraft, its lamp glows and drive effects each frame. */
export class SkycraftRenderer {
  private material: T.ShaderMaterial
  private batches: T.InstancedMesh[]

  // Per-frame scratch, reused to avoid allocation.
  private matrix = new T.Matrix4()
  private tint = new T.Color()
  private scale = new T.Vector3()
  private rotation = new T.Quaternion()

  /** Up to two headlights and two tail lights per craft. */
  private lights = new T.InstancedMesh(new T.PlaneGeometry(), lampGlowMaterial(), capacity * 4)

  private drives = new DriveEffects()
  private origin = new T.Vector3()
  private direction = new T.Vector3()
  private offset = new T.Vector3()
  private angles = new T.Euler()
  private bounds = new T.Sphere()

  /** Main and mirror camera frusta used to cull craft for both passes at once. */
  readonly visibility = new CameraVolumes()

  constructor(scene: T.Scene, atmosphere: City['atmosphere']) {
    this.material = fleetMaterial(atmosphere)
    this.batches = airframeNames.map((name) => {
      const geometry = airframe(name)
      geometry.setAttribute(
        'occupied',
        new T.InstancedBufferAttribute(new Float32Array(capacity), 1),
      )
      geometry.setAttribute(
        'service',
        new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4),
      )
      geometry.setAttribute(
        'lightTint',
        new T.InstancedBufferAttribute(new Float32Array(capacity * 3), 3),
      )
      geometry.computeBoundingSphere()
      const batch = new T.InstancedMesh(geometry, this.material, capacity)
      batch.frustumCulled = false
      return batch
    })

    for (const mesh of [...this.batches, this.lights]) mesh.setColorAt(0, new T.Color())
    this.lights.frustumCulled = false
    scene.add(...this.batches, this.lights, this.drives.mesh)
  }

  /** Append one lamp glow at a craft-local position (metres before scaling). */
  private addLampGlow(
    craft: Craft,
    x: number,
    z: number,
    size: number,
    color: string,
    energy: number,
  ) {
    const position = this.offset
      .set(x, -0.08, z)
      .multiplyScalar(craft.scale)
      .applyQuaternion(this.rotation)
      .add(this.origin)
    this.lights.setMatrixAt(
      this.lights.count,
      this.matrix.makeScale(size, size, 1).setPosition(position),
    )
    this.lights.setColorAt(this.lights.count++, this.tint.set(color).multiplyScalar(energy))
  }

  /**
   * Rebuild all instances for this frame. `eye` and the optional `mirror` camera
   * share the same batches; `time` is in seconds and drives the jet animation.
   */
  update(
    crafts: (Craft & { occupied?: number })[],
    eye: T.Camera,
    mirror?: T.Camera,
    time = 0,
    hullView = this.visibility,
  ) {
    this.drives.begin(time)
    this.visibility.update(eye, mirror)
    const camera = eye.position
    const uniforms = this.material.uniforms
    uniforms.trimStrength.value = scenery.fleet.trim_strength
    uniforms.windowGlow.value = scenery.fleet.window_glow
    for (const mesh of this.batches) mesh.count = 0
    this.lights.count = 0
    const matrix = this.matrix,
      rotation = this.rotation
    const headSize = renderConfig.headlight_glow_size,
      tailSize = renderConfig.backlight_range * renderConfig.backlight_glow_fraction
    const beam = Math.cos(T.MathUtils.degToRad(renderConfig.headlight_cone_degrees))

    for (const craft of crafts) {
      const { p, yaw, pitch, profile, scale } = craft
      const { model, paint, number } = fleetLivery(profile, craft.fleetId)
      const mesh = this.batches[model]
      rotation.setFromEuler(this.angles.set(pitch, yaw + Math.PI, 0, 'YXZ'))
      const { idle, travel, drop } = landing(craft)
      this.origin.copy(p).y -= drop
      matrix.compose(this.origin, rotation, this.scale.setScalar(scale))

      // Both passes use the same batch. Include the moving shoes and the full
      // diagonal of the largest lamp billboard beyond the body.
      const bounds = this.bounds.copy(mesh.geometry.boundingSphere!).applyMatrix4(matrix)
      const hullRadius = bounds.radius + travel * scale
      bounds.radius +=
        this.drives.reach(scale) +
        travel * scale +
        Math.max(headSize, tailSize) * Math.SQRT1_2 +
        0.1 * scale
      if (craft.shuttle && bounds.distanceToPoint(camera) > roadTraffic.fade_end) continue
      if (!this.visibility.intersects(bounds)) continue

      // A drive plume or lamp can extend beyond an obscured hull. Test
      // the moving gear with the body and keep the effects independent.
      bounds.radius = hullRadius
      if (hullView.intersects(bounds)) {
        // Body instance: paint colour, accent tint, occupancy and service channel.
        mesh.setMatrixAt(mesh.count, matrix)
        mesh.setColorAt(
          mesh.count,
          this.tint.set(craft.shuttle ? scenery.fleet.shuttle_paint : scenery.fleet.paint[paint]),
        )
        this.tint
          .set(craft.shuttle ? scenery.fleet.shuttle_accent : skycraft[profile].accent_color)
          .offsetHSL(craft.hue, 0, 0)
        mesh.geometry.attributes.lightTint.setXYZ(mesh.count, this.tint.r, this.tint.g, this.tint.b)
        mesh.geometry.attributes.occupied.setX(mesh.count, craft.occupied ?? 0)
        mesh.geometry.attributes.service.setXYZW(
          mesh.count++,
          travel,
          idle,
          craft.shuttle ? 2 : number,
          craft.shuttle
            ? -2 + (craft.door ?? 0)
            : profile === 'drifter' && paint % 2 === 0
              ? 0.87
              : 0,
        )
      }

      // Drive effects and lamp glows only for the near tier.
      const distance = camera.distanceTo(p)
      const fade =
        1 -
        T.MathUtils.smoothstep(
          distance,
          renderConfig.near_tier_distance - renderConfig.near_tier_hysteresis,
          renderConfig.near_tier_distance + renderConfig.near_tier_hysteresis,
        )
      if (!fade) continue
      if (profile === 'drifter' || craft.shuttle)
        this.drives.add(craft, airframeNames[model], this.origin, rotation, fade, idle)

      // Headlights brighten as the nose turns towards the camera, tail lights as it turns away.
      const facing = this.direction
        .set(0, 0, -1)
        .applyQuaternion(rotation)
        .dot(this.offset.subVectors(camera, p).normalize())
      const strength =
        T.MathUtils.smoothstep(facing, beam - 0.2, 1) *
        (1 -
          T.MathUtils.smoothstep(
            distance,
            renderConfig.headlight_range * 0.5,
            renderConfig.headlight_range,
          ))
      const [front, back] = airframeEnds[airframeNames[model]]
      for (const side of [-1, 1]) {
        if (strength > 0)
          this.addLampGlow(
            craft,
            side * (profile === 'express' ? 0.19 : 0.56),
            front - 0.1,
            headSize,
            renderConfig.headlight_color,
            strength *
              fade *
              T.MathUtils.lerp(
                renderConfig.headlight_energy,
                renderConfig.headlight_dwell_energy,
                idle,
              ) *
              0.5,
          )
        if (facing < 0)
          this.addLampGlow(
            craft,
            side * (profile === 'express' ? 1.02 : 0.61),
            back + 0.1,
            tailSize,
            renderConfig.backlight_color,
            -facing *
              fade *
              T.MathUtils.lerp(
                renderConfig.backlight_energy,
                renderConfig.backlight_dwell_energy,
                idle,
              ),
          )
      }
    }

    this.drives.flush()
    for (const mesh of this.batches) {
      for (const key of ['service', 'lightTint', 'occupied'])
        uploadInstances(mesh.geometry.attributes[key] as T.InstancedBufferAttribute, mesh.count)
    }
    for (const mesh of [...this.batches, this.lights]) {
      uploadInstances(mesh.instanceMatrix, mesh.count)
      if (mesh.instanceColor) uploadInstances(mesh.instanceColor, mesh.count)
    }
  }
}
