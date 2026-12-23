// Elevated night line: the rail viaduct, its looping trains, the searchlight
// shafts on the station portals and the overhead cable bundles of the market lanes.
// The line follows a major road for its entire length. The nearest train is
// periodic in world space, so streaming track spans cannot restart the trip.

import * as T from 'three'

import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import {
  bendAmplitude,
  stationHalf,
  stationOffset,
  railX,
  bogieOffset,
  axleOffset,
  trainProgress,
  trainSpacing,
} from '../core/rail.ts'
import { expressAtlas } from './textures/night-express.ts'
import expressShader from './shaders/night-express.glsl?raw'
import { scenery, worldgen } from '../core/config.ts'
import { ceiling, motorwayCell } from '../core/motorways.ts'
import { railSpan, carriageLength, carriageCount } from '../core/rail.ts'
import { chunkSize, nearestRoad, roadsBetween } from '../core/roads.ts'
import { fraction, hash } from '../core/seed.ts'
import { touchesChannel } from '../core/waterways.ts'
import { Batch, uploadInstances } from './batch.ts'
import { boulevard, lineAt, district, linePhase } from './districts.ts'
import fade from './shaders/detail-fade.glsl?raw'
import finish from './shaders/finish.glsl?raw'

const { roads } = worldgen

/** The eye must move this far in metres before the instances are rebuilt. */
const refreshDistance = 16

/** Instance capacity of the track, train and cable batch. */
// Two corridors with subdivided girders, plus the market cables.
const boxCapacity = 16384

/** Instance capacity of the searchlight batch. At most two lines are in reach, each with three portal pairs. */
const beamCapacity = 16

/** Upper bounds in metres for the track and cable ranges taken from the visibility settings. */
const trackRangeCap = 135
const cableRangeCap = 78

// The shader wraps the central train to within half a period of the eye.
// The next copy can only reach the fade if (n - 0.5) * period <= range + extent.
// Allow an extra carriage length for rotated fittings and bogies at either end.
function trainRepeats(range: number, period: number) {
  const extent = (carriageCount / 2 + 1) * carriageLength
  return Math.floor((range + extent) / period + 0.5)
}

/** Lateral distance in metres from the eye within which portal searchlights are placed. */
const beamReach = 166

/** Height in metres of the pole tops the cable bundles hang from. */
const cableTop = 9.98

/** Number of straight segments approximating each sagging cable. */
const cableSegments = 12

/**
 * Cable kinds -1 and -2 fade at the cable range. Other parts fade at the track range. Kinds 1 to `carriageCount` are
 * carriage bodies, shaded with windows and doors; `trainKind` marks the moving
 * roof and underframe parts that share the train motion without that shading.
 */
const staticKind = 0
const plated = -3,
  polished = -4,
  hazard = -5,
  signal = -6
const steel = new T.Color('#637489'),
  charcoal = new T.Color('#354150'),
  rust = new T.Color('#6e4639'),
  warning = new T.Color('#ff9639')
const cablePoleKind = -1
const cableKind = -2
const trainKind = carriageCount + 1
const bellows = trainKind + 3
const bogie = trainKind + 4
const brass = new T.Color(0xc8934f)

const stopLamp = new T.Color('#ff3920'),
  clearLamp = new T.Color('#27ffac')

const metalColor = new T.Color('#203450')
const lightColor = new T.Color('#f7b564')
const rubberColor = new T.Color('#0a1020')

/** Scratch transform shared by every instance write. */
const boxMatrix = new T.Matrix4()

/** Height in metres of a cable at fraction `u` along its span, for a midpoint drop of `sag`. */
function cableHeight(u: number, sag: number) {
  return cableTop - sag * 4 * u * (1 - u)
}

/**
 * Builds the additive searchlight batch. Each pair of lights is bolted to a rail
 * portal. The shafts taper into the low cloud and turn slowly along the
 * boulevard, clear of either wall. The x scale of each instance carries the side.
 */
function createBeamBatch(uniforms: Record<string, T.IUniform>) {
  const material = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
    vertexShader: `
      uniform float time;
      uniform vec3 detailEye;
      varying vec2 section;
      varying float fade;
      void main(){
        vec3 base=instanceMatrix[3].xyz;
        float side=instanceMatrix[0].x;
        float sweep=.29*sin(.16*time+base.z*.11+side*.75);
        vec3 axis=normalize(vec3(-side*.071,1.,sweep));
        // Billboard the shaft around its own axis to face the camera.
        vec3 width=cross(axis,cameraPosition-base);
        float alignment=length(width);
        width/=max(.001,alignment);
        section=vec2(uv.x*2.-1.,uv.y);
        float height=uv.y*315.;
        vec3 world=base+axis*height+width*section.x*(.79+.075*height);
        fade=smoothstep(.4,3.,alignment)*(1.-smoothstep(74.,132.,distance(detailEye.xz,base.xz)));
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader: `
      uniform float beamStrength;
      varying vec2 section;
      varying float fade;
      void main(){
        float density=exp(-5.*section.x*section.x)*(1.-smoothstep(.43,1.,section.y));
        float halo=.13/(1.+section.y*19.)+.036;
        gl_FragColor=vec4(vec3(.38,.58,1.),fade*density*halo*beamStrength);
      }`,
  })
  material.forceSinglePass = true
  const mesh = new T.InstancedMesh(new T.PlaneGeometry(1, 1, 1, 14), material, beamCapacity)
  mesh.frustumCulled = false
  mesh.name = 'Northline lights'
  return mesh
}

/**
 * Builds the instanced box material for the viaduct, trains and cables. Train
 * parts are wrapped in the vertex shader to the repeat nearest the detail eye,
 * so only the service phase uniform changes per frame.
 */
function createBoxMaterial(uniforms: Record<string, T.IUniform>, atmosphereShader: string) {
  return new T.ShaderMaterial({
    uniforms: {
      ...uniforms,
      expressPaint: { value: expressAtlas() },
      service: { value: new T.Vector3() },
      limits: { value: new T.Vector2() },
    },
    vertexShader: `
      uniform float time;
      uniform vec2 cityWind;
      attribute float kind;
      uniform vec3 service; uniform vec3 detailEye;
      varying vec3 P,tint,N,metres;
      varying vec2 st;
      flat out float part;
      // Same three quartic lobes as railX, with a straight through every berth.
      float bend(float track,float z){
        float run=service.y-${(2 * stationHalf).toFixed(5)};
        if(run<=0.)return 0.;
        float along=z-track*${linePhase}-${stationOffset.toFixed(5)};
        float u=(mod(along,service.y)-${stationHalf.toFixed(5)})*3./run;
        if(u<=0.||u>=3.)return 0.;
        float t=fract(u);
        float reverse=mod(floor(along/service.y)+floor(track/${(2 * boulevard).toFixed(1)}),2.);
        return (1.-2.*reverse)*(u>=1.&&u<2.?-1.:1.)*service.z*16.*t*t*(1.-t)*(1.-t);
      }
      void main(){
        P=(instanceMatrix*vec4(position,1.)).xyz;
        // Adjacent segments evaluate the same motion at their shared ends.
        if(kind==-2.){
          float sag=max(0.,9.98-P.y);
          P.z+=sag*.035*cityWind.y*sin(1.62*time+P.z*.37);
        }
        // Wrap train parts to the repeat nearest the eye. service = (offset, period).
        tint=instanceColor;N=normal;
        if(kind>=1.||kind==-6.){
          // All moving parts use the centre of the same rail corridor, including offset wheels.
          float spacing=${(2 * boulevard).toFixed(1)};
          float track=(floor(instanceMatrix[3].x/spacing)+.5)*spacing;
          float phase=service.x+track*${linePhase};
          // The aspect protects the length of one train beyond the signal.
          if(kind==-6.){
            float front=phase+.5*${(carriageCount * carriageLength).toFixed(1)};
            bool occupied=mod(front-instanceMatrix[3].z,service.y)<${(carriageCount * carriageLength).toFixed(1)};
            tint*=occupied==(tint.r>tint.g)?2.4:.035;
          }else{
            float repeatLength=service.y;
            float shift=phase+floor((detailEye.z-phase)/repeatLength+.5)*repeatLength;
            // Each wheel pair follows the rail. All body fittings rotate together about
            // the chord joining the two bogies. Gangways bisect adjoining carriages.
            float z=instanceMatrix[3].z;
            float train=floor(z/repeatLength+.5)*repeatLength;
            float centre=train+floor((z-train)/${carriageLength}.+.5)*${carriageLength}.;
            float axle=${bogieOffset};
            if(kind==${bellows}.)centre=z;
            if(kind==${trainKind + 2}.||kind==${bogie}.){
              centre+=sign(z-centre)*axle;
              axle=${axleOffset};
            }
            float a=bend(track,centre+shift-axle),b=bend(track,centre+shift+axle);
            vec2 dir=normalize(vec2(b-a,2.*axle));
            mat2 turn=mat2(dir.y,-dir.x,dir.x,dir.y);
            P.xz=vec2(track+.5*(a+b),centre+shift)+turn*(P.xz-vec2(track,centre));
            N.xz=turn*normal.xz;
          }
        }
        metres=mat3(instanceMatrix)*position;
        part=kind;st=uv;
        gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
      }`,
    fragmentShader:
      atmosphereShader +
      finish +
      fade +
      `
      varying vec3 tint,N,metres;
      varying vec2 st;
      flat in float part;
      uniform vec2 limits;
      uniform vec3 service;
      const float carCount=${carriageCount}.;
      ${expressShader}
      void main(){
        fadeDetail(part==-1.||part==-2.?limits.y:limits.x);
        vec3 c=tint*(.58+.42*max(N.y,0.));
        vec3 eye=normalize(cameraPosition-P);
        if(part>=1.&&part<=carCount)c=expressBody(N,eye);
        else if(part<=-3.&&part!=-6.){
          c=railFinish(N,eye);
          if(inkWeight>0.){
            float spacing=${(2 * boulevard).toFixed(1)};
            float track=(floor(P.x/spacing)+.5)*spacing;
            float front=service.x+track*${linePhase}+.5*${(carriageCount * carriageLength).toFixed(1)};
            float dz=mod(P.z-front+.5*service.y,service.y)-.5*service.y;
            c=mix(c,c*.18+vec3(.24,.097,.022)*max(N.y,0.)*exp(-abs(dz-1.6)*.86),inkWeight);
          }
        }
        else if(part>carCount){
          c=finishSurface(c,N,eye,faceMetres(metres,N),.53,1.);
          if(part==${bellows}.)c*=.46+.54*smoothstep(-.8,.8,cos(metres.z*67.));
          if(part==carCount+2.&&N.y>.5)c=compressor(c);
          if(part==carCount+3.&&abs(N.x)>.5){
            float r=length(metres.yz);
            c*=.27+.73*step(.31,r);
            c+=vec3(.14,.18,.2)*(1.-step(.14,r));
          }
        }
        gl_FragColor=vec4(fog(c),1.);
      }`,
  })
}

/**
 * Streams the elevated rail corridor around the eye. Geometry is rebuilt only
 * after the eye moves `refreshDistance` metres; train motion runs on the GPU.
 */
export class NightLine {
  private beams: T.InstancedMesh<T.PlaneGeometry, T.ShaderMaterial>
  private mesh: T.InstancedMesh<T.BoxGeometry, T.ShaderMaterial>
  private bodies: Batch
  private wheels: Batch
  private kinds: T.InstancedBufferAttribute

  /** Eye position at the last rebuild. Infinite x forces the next update to rebuild. */
  private anchor = new T.Vector3(Infinity, 0, 0)
  private trackReachSquared = 0

  constructor(scene: T.Scene, uniforms: Record<string, T.IUniform>, atmosphereShader: string) {
    this.beams = createBeamBatch(uniforms)
    scene.add(this.beams)

    const geometry = new T.BoxGeometry()
    this.kinds = new T.InstancedBufferAttribute(new Float32Array(boxCapacity), 1)
    geometry.setAttribute('kind', this.kinds)
    this.mesh = new T.InstancedMesh(
      geometry,
      createBoxMaterial(uniforms, atmosphereShader),
      boxCapacity,
    )
    this.mesh.frustumCulled = false
    this.mesh.name = 'Night line'
    scene.add(this.mesh)
    // Two neighbouring corridors at minimum legal headway, with eight wheel discs per car.
    const capacity =
      2 * carriageCount * (2 * trainRepeats(trackRangeCap, carriageCount * carriageLength) + 1)
    const body = new RoundedBoxGeometry(3.55, 2.69, carriageLength - 0.28, 2, 0.23)
    body.setAttribute(
      'kind',
      new T.InstancedBufferAttribute(
        Float32Array.from({ length: capacity }, (_, i) => (i % carriageCount) + 1),
        1,
      ),
    )
    this.bodies = new Batch(scene, body, 1, capacity, this.mesh.material)
    this.bodies.name = 'Northline carriages'
    const wheel = new T.CylinderGeometry(0.37, 0.37, 0.17, 16).rotateZ(Math.PI / 2)
    wheel.setAttribute(
      'kind',
      new T.InstancedBufferAttribute(new Float32Array(capacity * 8).fill(trainKind + 2), 1),
    )
    this.wheels = new Batch(scene, wheel, 1, capacity * 8, this.mesh.material)
    this.wheels.name = 'Northline wheels'
  }

  /** Forces a rebuild on the next update, for example after a settings change. */
  invalidate() {
    this.anchor.x = Infinity
  }

  /** Updates the train service uniforms and rebuilds the instances when the eye has moved. */
  update(eye: T.Vector3, time: number) {
    const { cable_chance: cableChance } = scenery.blocks
    const trainPeriod = trainSpacing()
    const trackRange = Math.min(trackRangeCap, scenery.visibility.aerial_end)
    const cableRange = Math.min(cableRangeCap, scenery.visibility.trim_end)
    const uniforms = this.mesh.material.uniforms
    const changed =
      uniforms.service.value.y !== trainPeriod || uniforms.limits.value.x !== trackRange
    uniforms.service.value.set(trainProgress(time), trainPeriod, bendAmplitude(trainPeriod))
    uniforms.limits.value.set(trackRange, cableRange)
    if (!changed && eye.distanceToSquared(this.anchor) < refreshDistance ** 2) return
    this.anchor.copy(eye)
    this.trackReachSquared = (trackRange + refreshDistance) ** 2

    this.bodies.count = this.wheels.count = this.mesh.count = 0
    this.beams.count = 0
    const railHeight = scenery.blocks.rail_height
    // The visible line and its neighbours one boulevard pair either side.
    const line = lineAt(eye.x)
    for (const x of [line - 2 * boulevard, line, line + 2 * boulevard]) {
      if (Math.abs(x - eye.x) < beamReach && scenery.blocks.beam_strength > 0)
        this.placeBeams(x, eye, railHeight)
      if (Math.abs(x - eye.x) > trackRange + 30 || Math.abs(railHeight - eye.y) > trackRange + 38)
        continue
      this.placeTrack(x, eye, railHeight, trackRange)
      this.placeTrains(x, railHeight, trackRange, trainPeriod)
    }
    if (Math.abs(eye.y - 9) < cableRange + 22) this.placeCables(eye, cableRange, cableChance)

    this.bodies.flush()
    this.wheels.flush()
    this.upload()
  }

  /** Appends one box instance centred at (x, y, z) with size (w, h, d) in metres. */
  private addBox(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: T.Color,
    kind = staticKind,
  ) {
    const mesh = this.mesh
    if (mesh.count >= boxCapacity) throw new RangeError('Rail batch full')
    boxMatrix.makeScale(w, h, d).setPosition(x, y, z)
    mesh.setMatrixAt(mesh.count, boxMatrix)
    mesh.setColorAt(mesh.count, color)
    this.kinds.setX(mesh.count++, kind)
  }

  /** Places a searchlight pair on each station portal near the eye, skipping road crossings. */
  private placeBeams(x: number, eye: T.Vector3, railHeight: number) {
    const station = Math.round((eye.z - railSpan) / boulevard)
    for (let j = station - 1; j <= station + 1; j++) {
      const z = j * boulevard + railSpan
      const cross = nearestRoad(z)
      if (Math.abs(cross.position - z) < cross.half + 1) continue
      for (const side of [-1, 1]) {
        const mount = x + side * (roads.major_width * 0.5 + 0.45)
        this.beams.setMatrixAt(
          this.beams.count++,
          boxMatrix.makeScale(side, 1, 1).setPosition(mount, railHeight - 1.38, z),
        )
      }
    }
  }

  // Subdivide only longitudinal members. A shear keeps both edges watertight
  // at the joins and leaves the fixed street portals centred over the kerbs.
  private trackBox(
    track: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: T.Color,
    kind = staticKind,
  ) {
    const steps = Math.ceil(d / (railSpan / 16)),
      step = d / steps
    let a = railX(track, z - d / 2)
    for (let i = 0; i < steps; i++) {
      const b = railX(track, z - d / 2 + (i + 1) * step)
      const cx = x - track + (a + b) / 2
      const cz = z - d / 2 + (i + 0.5) * step
      // Include both ends of the shear and one full upload step of eye
      // travel. Only fixed fittings use this path, never moving carriages.
      const dx = Math.max(0, Math.abs(cx - this.anchor.x) - (w + Math.abs(b - a)) / 2)
      const dz = Math.max(0, Math.abs(cz - this.anchor.z) - step / 2)
      if (dx * dx + dz * dz <= this.trackReachSquared) {
        this.addBox(cx, y, cz, w, h, step, color, kind)
        boxMatrix.elements[8] = b - a
        this.mesh.setMatrixAt(this.mesh.count - 1, boxMatrix)
      }
      a = b
    }
  }

  /** Places the deck, rails and edge lights of each span, plus piers and portal lamps off the crossings. */
  private placeTrack(x: number, eye: T.Vector3, railHeight: number, trackRange: number) {
    const center = Math.round(eye.z / railSpan)
    const spans = Math.ceil((trackRange + 24) / railSpan)
    const pier = roads.major_width * 0.5 + 0.45
    for (let i = center - spans; i <= center + spans; i++) {
      const z = i * railSpan
      this.trackBox(x, x, railHeight - 1, z, 4.4, 1.2, railSpan, charcoal, plated)
      // Forty sleeper bays per span. Rail heads meet the bottom of the wheel discs at y=0.
      const pitch = railSpan / 40
      for (let j = 0; j < 40; j++) {
        const along = z - railSpan / 2 + (j + 0.5) * pitch
        this.trackBox(x, x, railHeight - 0.31, along, 3.42, 0.18, 0.26, steel, plated)
        for (const side of [-1, 1])
          this.trackBox(x, x + side * 1.3, railHeight - 0.19, along, 0.44, 0.08, 0.22, rust, plated)
      }
      for (const side of [-1, 1]) {
        const rail = x + side * 1.3
        this.trackBox(x, rail, railHeight - 0.115, z, 0.085, 0.18, railSpan, rust, plated)
        this.trackBox(x, rail, railHeight - 0.038, z, 0.15, 0.076, railSpan, steel, polished)
        this.trackBox(
          x,
          x + side * 1.99,
          railHeight - 0.25,
          z,
          0.31,
          0.31,
          railSpan - 0.04,
          steel,
          plated,
        )
        this.trackBox(x, x + side * 2.2, railHeight - 0.54, z, 0.22, 0.2, railSpan, steel, plated)
        if (i % 3 === 0)
          this.trackBox(
            x,
            x + side * 2.23,
            railHeight - 0.73,
            z,
            0.09,
            0.08,
            railSpan - 0.4,
            lightColor,
          )
        this.trackBox(x, x + side * 2.19, railHeight - 1.43, z, 0.28, 0.19, railSpan, steel, plated)
        this.trackBox(x, x + side * 1.32, railHeight - 1.65, z, 0.19, 0.22, railSpan, rust, plated)
        for (let j = -7; j <= 7; j += 2) {
          const brace = z + (j * railSpan) / 16
          this.trackBox(
            x,
            x + side * 2.21,
            railHeight - 1.1,
            brace,
            0.18,
            0.58,
            0.13,
            steel,
            plated,
          )
          this.trackBox(x, x + side * 2.31, railHeight - 0.57, brace, 0.04, 0.1, 0.36, warning)
        }
      }
      for (let j = -3; j <= 3; j++)
        this.trackBox(
          x,
          x,
          railHeight - 1.69,
          z + (j * railSpan) / 8,
          4.4,
          0.17,
          0.22,
          steel,
          plated,
        )

      // A two-aspect signal every second span, opposite the station platform.
      if (i % 2 === 0) {
        const mast = x - 2.38
        this.trackBox(x, mast, railHeight + 0.85, z, 0.11, 1.94, 0.11, steel, plated)
        this.trackBox(x, mast, railHeight + 1.96, z, 0.4, 0.88, 0.21, rubberColor)
        for (const side of [-1, 1]) {
          this.trackBox(
            x,
            mast,
            railHeight + 1.96 + side * 0.19,
            z - 0.116,
            0.19,
            0.19,
            0.04,
            side === 1 ? stopLamp : clearLamp,
            signal,
          )
          this.trackBox(
            x,
            mast,
            railHeight + 2.11 + side * 0.19,
            z - 0.17,
            0.34,
            0.045,
            0.26,
            charcoal,
            plated,
          )
        }
      }

      const cross = nearestRoad(z)
      if (Math.abs(z - cross.position) < cross.half + 1) continue
      for (const side of [-1, 1]) {
        const post = x + side * pier
        this.addBox(post, (railHeight - 2.5) / 2, z, 0.65, railHeight - 2.5, 1, charcoal, plated)
        this.addBox(post, 0.64, z, 0.79, 1.28, 1.1, steel, hazard)
        this.addBox(post, railHeight - 2.86, z, 1.06, 0.72, 1.24, steel, plated)
        for (const face of [-1, 1])
          this.addBox(
            post,
            railHeight / 2 - 0.88,
            z + face * 0.52,
            0.16,
            railHeight - 4.32,
            0.09,
            steel,
            plated,
          )
        this.addBox(
          post - side * 0.35,
          railHeight / 2 - 1,
          z,
          0.08,
          railHeight - 3,
          0.12,
          lightColor,
        )
      }
      this.addBox(x, railHeight - 2.05, z, 2 * pier + 0.72, 0.9, 1.4, charcoal, plated)
      for (const side of [-1, 1]) {
        this.addBox(
          x,
          railHeight - 2.05 + side * 0.42,
          z,
          2 * pier + 0.84,
          0.13,
          1.6,
          steel,
          plated,
        )
        this.addBox(x + side * 5.9, railHeight - 2.54, z, 5, 0.1, 0.23, lightColor)
      }
      for (let j = -5; j <= 5; j++)
        this.addBox(x + (j * pier) / 5, railHeight - 2.05, z, 0.12, 0.78, 1.52, steel, plated)

      // Station portals carry a lamp housing on each pier.
      if ((z - railSpan) % boulevard === 0)
        for (const sign of [-1, 1]) {
          this.addBox(x + sign * pier, railHeight - 1.46, z, 0.85, 0.28, 0.88, rubberColor)
          this.addBox(x + sign * pier, railHeight - 1.29, z, 0.64, 0.08, 0.65, lightColor)
        }
    }
  }

  /**
   * Places one train per service period around the origin. The vertex shader
   * shifts each repeat by the service phase and wraps it near the eye.
   */
  private placeTrains(x: number, railHeight: number, trackRange: number, trainPeriod: number) {
    // Cover the full fade radius on both sides, even at minimum headway.
    const repeats = trainRepeats(trackRange, trainPeriod)
    for (let n = -repeats; n <= repeats; n++)
      for (let car = 0; car < carriageCount; car++) {
        const centerZ = n * trainPeriod + (car - (carriageCount - 1) / 2) * carriageLength
        this.bodies.putMatrix(boxMatrix.makeTranslation(x, railHeight + 1.79, centerZ), steel)
        this.addBox(x, railHeight + 0.49, centerZ, 2.38, 0.42, 12.9, rubberColor, trainKind)
        this.addBox(x, railHeight + 3.12, centerZ, 3.02, 0.11, 13.06, steel, trainKind)
        if (car > 0)
          this.addBox(
            x,
            railHeight + 1.66,
            centerZ - carriageLength / 2,
            2.55,
            2.37,
            0.78,
            rubberColor,
            bellows,
          )
        for (const end of [-1, 1]) {
          // Brass waist mouldings, with a matching drip rail at the roof.
          for (const h of [0.94, 1.04, 2.77])
            this.addBox(
              x + end * 1.782,
              railHeight + h,
              centerZ,
              0.037,
              h === 1.04 ? 0.056 : 0.026,
              carriageLength - 0.72,
              brass,
              trainKind,
            )
          const axle = centerZ + end * bogieOffset
          this.addBox(x, railHeight + 3.27, axle, 2.54, 0.23, 2.18, steel, trainKind + 1)
          this.addBox(x, railHeight + 0.42, axle, 2.99, 0.26, 2.9, charcoal, bogie)
          this.addBox(
            x + end * 1.45,
            railHeight + 3.18,
            centerZ,
            0.08,
            0.11,
            12.97,
            metalColor,
            trainKind,
          )
          this.addBox(
            x + end * 1.59,
            railHeight + 0.43,
            centerZ,
            0.15,
            0.12,
            12.86,
            steel,
            trainKind,
          )
          for (const side of [-1, 1]) {
            this.addBox(
              x + side * 0.93,
              railHeight + 3.2,
              axle - end * 2.36,
              0.07,
              0.09,
              2.8,
              charcoal,
              trainKind,
            )
            for (const offset of [-axleOffset, axleOffset])
              this.wheels.putMatrix(
                boxMatrix.makeTranslation(x + side * 1.3, railHeight + 0.37, axle + offset),
                steel,
              )
          }
        }
        if (car === 0 || car === carriageCount - 1) {
          const end = car === 0 ? -1 : 1
          // The headboard projects just ahead of the cab glass.
          for (const h of [0.74, 2.86, 2.93])
            this.addBox(
              x,
              railHeight + h,
              centerZ + end * 6.87,
              2.92,
              0.036,
              0.05,
              brass,
              trainKind,
            )
          this.addBox(
            x,
            railHeight + 0.39,
            centerZ + end * 6.49,
            2.97,
            0.32,
            0.52,
            metalColor,
            trainKind,
          )
          this.addBox(
            x,
            railHeight + 0.48,
            centerZ + end * 6.77,
            0.58,
            0.35,
            0.4,
            charcoal,
            trainKind,
          )
        }
      }
  }

  /** Strings seeded cable bundles across the market lanes, away from crossings, water and decks. */
  private placeCables(eye: T.Vector3, cableRange: number, cableChance: number) {
    // Cable bundles only span the smaller market lanes, away from intersections.
    const lane = roads.minor_spacing / 2
    for (const { position: x, half } of roadsBetween(
      eye.x - cableRange - 30,
      eye.x + cableRange + 30,
    )) {
      if (half !== roads.minor_width / 2) continue
      const first = Math.floor((eye.z - cableRange - 20) / lane)
      const last = Math.ceil((eye.z + cableRange + 20) / lane)
      for (let i = first; i <= last; i++) {
        const z = i * lane + 1
        const cross = nearestRoad(z)
        if (
          touchesChannel(x - half - 1, z, x + half + 1, z) ||
          district(x, z) !== 0 ||
          Math.abs(cross.position - z) < cross.half + 4 ||
          fraction(hash(x, i), 47) >= cableChance ||
          ceiling(
            motorwayCell(Math.floor(x / chunkSize), Math.floor(z / chunkSize)),
            x - half - 1,
            z - 1,
            x + half + 1,
            z + 1,
          ) < 11
        )
          continue

        const span = half + 1
        for (const sign of [-1, 1]) {
          this.addBox(x + sign * span, 5.15, z, 0.14, 10.3, 0.14, metalColor, cablePoleKind)
          this.addBox(x + sign * span, 9.96, z, 0.17, 0.14, 1.16, metalColor, cablePoleKind)
        }
        for (let strand = 0; strand < 3; strand++) {
          // Connected segments follow a parabola suspended from the poles.
          const sag = 1.1 + strand * 0.28
          for (let k = 0; k < cableSegments; k++) {
            const a = k / cableSegments
            const b = (k + 1) / cableSegments
            const ya = cableHeight(a, sag)
            const yb = cableHeight(b, sag)
            this.addBox(
              x + span * (a + b - 1),
              (ya + yb) * 0.5,
              z + (strand - 1) * 0.44,
              span / 6,
              0.05,
              0.05,
              rubberColor,
              cableKind,
            )
            // Shear y by x so the unit box spans the segment's drop.
            boxMatrix.elements[1] = yb - ya
            this.mesh.setMatrixAt(this.mesh.count - 1, boxMatrix)
          }
        }
      }
    }
  }

  /** Uploads the written instance ranges and hides empty batches. */
  private upload() {
    const { beams, mesh } = this
    beams.visible = beams.count > 0
    if (beams.visible) uploadInstances(beams.instanceMatrix, beams.count)
    mesh.visible = mesh.count > 0
    if (!mesh.count) return
    uploadInstances(mesh.instanceMatrix, mesh.count)
    uploadInstances(mesh.instanceColor!, mesh.count)
    uploadInstances(this.kinds, mesh.count)
  }
}
