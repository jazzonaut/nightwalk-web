// Elevated night line: the rail viaduct, its looping trains, the searchlight
// shafts on the station portals and the overhead cable bundles of the market lanes.
// The line follows a major road for its entire length. The nearest train is
// periodic in world space, so streaming track spans cannot restart the trip.

import * as T from 'three'

import { scenery, worldgen } from '../core/config.ts'
import { ceiling, motorwayCell } from '../core/motorways.ts'
import { railSpan, carriageLength, carriageCount } from '../core/rail.ts'
import { chunkSize, nearestRoad, roadsBetween } from '../core/roads.ts'
import { fraction, hash } from '../core/seed.ts'
import { touchesChannel } from '../core/waterways.ts'
import { uploadInstances } from './batch.ts'
import { boulevard, lineAt, district, linePhase } from './districts.ts'
import fade from './shaders/detail-fade.glsl?raw'
import finish from './shaders/finish.glsl?raw'

const { roads } = worldgen

/** The eye must move this far in metres before the instances are rebuilt. */
const refreshDistance = 16

/** Instance capacity of the track, train and cable batch. */
const boxCapacity = 2048

/** Instance capacity of the searchlight batch. At most two lines are in reach, each with three portal pairs. */
const beamCapacity = 16

/** Upper bounds in metres for the track and cable ranges taken from the visibility settings. */
const trackRangeCap = 135
const cableRangeCap = 78

/** Lateral distance in metres from the eye within which portal searchlights are placed. */
const beamReach = 166

/** Height in metres of the pole tops the cable bundles hang from. */
const cableTop = 9.98

/** Number of straight segments approximating each sagging cable. */
const cableSegments = 12

/**
 * Values of the per-instance `kind` attribute. Negative kinds fade at the cable
 * range and positive kinds at the track range. Kinds 1 to `carriageCount` are
 * carriage bodies, shaded with windows and doors; `trainKind` marks the moving
 * roof and underframe parts that share the train motion without that shading.
 */
const staticKind = 0
const cablePoleKind = -1
const cableKind = -2
const trainKind = carriageCount + 1

const metalColor = new T.Color('#203450')
const lightColor = new T.Color('#21bddc')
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
      service: { value: new T.Vector2() },
      limits: { value: new T.Vector2() },
    },
    vertexShader: `
      uniform float time;
      uniform vec2 cityWind;
      attribute float kind;
      uniform vec2 service; uniform vec3 detailEye;
      varying vec3 P,tint,N,metres;
      varying vec2 st;
      flat out float part;
      void main(){
        P=(instanceMatrix*vec4(position,1.)).xyz;
        // Adjacent segments evaluate the same motion at their shared ends.
        if(kind==-2.){
          float sag=max(0.,9.98-P.y);
          P.z+=sag*.035*cityWind.y*sin(1.62*time+P.z*.37);
        }
        // Wrap train parts to the repeat nearest the eye. service = (offset, period).
        if(kind>=1.){
          float phase=service.x+instanceMatrix[3].x*${linePhase};
          float repeatLength=service.y;
          P.z+=phase+floor((detailEye.z-phase)/repeatLength+.5)*repeatLength;
        }
        metres=mat3(instanceMatrix)*position;
        part=kind;st=uv;N=normal;tint=instanceColor;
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
      void main(){
        // limits = (track range, cable range) in metres.
        fadeDetail(part<0.?limits.y:limits.x);
        vec3 c=tint*(.58+.42*max(N.y,0.));
        if(part>=1.&&part<=${carriageCount}.){
          vec3 eye=normalize(cameraPosition-P);
          c=finishSurface(c,N,eye,faceMetres(metres,N),.53,1.);
          float y=st.y;
          // Carriage sides: ten bays with doors, glazing, seated riders and brass trim.
          if(abs(N.x)>.5){
            float x=st.x*10.;
            float bay=floor(x);
            float door=step(.5,mod(bay,4.))*step(mod(bay,4.),1.5);
            float pane=1.-smoothstep(.39,.44,abs(fract(x)-.5));
            float seam=abs(fract(x)-.5);
            c*=.43+.57*smoothstep(.0,.045,.5-seam);
            c+=vec3(.019,.062,.057)*step(.27,y)*step(y,.825);
            vec3 brass=foundryBrass(metres.zy,N,eye);
            c+=brass*(1.-smoothstep(.006,.014,abs(y-.811)));
            c+=brass*step(y,.235)*smoothstep(.44,.49,seam);
            c+=brass*step(.27,y)*step(y,.82)*smoothstep(.467,.49,seam)*.76;
            c+=vec3(.066,.069,.074)*door*step(.1,y)*step(y,.84)*pane;
            c+=vec3(.71,.21,.028)*door*step(.8,y)*step(y,.827)*pane;
            c+=vec3(.07,.124,.19)*step(.84,y)*(.51+.49*cos(y*219.));
            float window=pane*smoothstep(.36,.4,y)*(1.-smoothstep(.74,.78,y));
            float group=hash(vec2(part,bay));
            vec2 rider=vec2(fract(x)-.27-.45*group,y-.52-.06*group);
            float person=min(length(rider*vec2(1.55,2.)),length((rider+vec2(0.,.14))*vec2(.8,1.25)));
            float seat=1.-.89*step(group,.58)*(1.-smoothstep(.115,.15,person));
            seat*=smoothstep(.35,.49,y);
            vec3 glass=mix(vec3(.22,.68,1.),vec3(1.,.66,.37),step(.74,hash(vec2(part,bay))));
            c+=vec3(.02,.055,.076)*door*pane;
            c+=glass*window*(.15+.79*seat)*(.21+.7*hash(vec2(bay,part)));
            c*=1.-.66*door*(1.-smoothstep(.01,.025,abs(fract(x)-.5)));
            c+=vec3(.015,.75,1.)*(1.-smoothstep(.012,.025,abs(y-.25)));
            c+=vec3(.018,.05,.085)*smoothstep(.74,.93,y);
          // Carriage ends: cab window, destination strip and head or tail lamps.
          }else if(abs(N.z)>.5){
            float d=length(vec2(abs(st.x-.5)-.33,y-.27));
            float pane=step(.42,y)*step(y,.81)*step(.067,st.x)*step(st.x,.933);
            c+=vec3(.035,.16,.25)*pane*smoothstep(.008,.018,abs(st.x-.5));
            c+=vec3(1.,.55,.16)*step(.85,y)*step(y,.92)*step(abs(st.x-.5),.23)*step(.27,fract(st.x*38.));
            c+=vec3(.08,.14,.23)*step(.15,y)*step(y,.18);
            c*=1.-.74*pane*step(abs(y-.51-.32*abs(st.x-.5)),.01);
            c+=(N.z>0.?vec3(1.7,2.2,2.7):vec3(1.7,.015,.01))*(1.-smoothstep(.05,.073,d));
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
  private kinds: T.InstancedBufferAttribute

  /** Eye position at the last rebuild. Infinite x forces the next update to rebuild. */
  private anchor = new T.Vector3(Infinity, 0, 0)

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
  }

  /** Forces a rebuild on the next update, for example after a settings change. */
  invalidate() {
    this.anchor.x = Infinity
  }

  /** Updates the train service uniforms and rebuilds the instances when the eye has moved. */
  update(eye: T.Vector3, time: number) {
    const {
      train_speed: speed,
      train_interval: interval,
      cable_chance: cableChance,
    } = scenery.blocks
    const trackRange = Math.min(trackRangeCap, scenery.visibility.aerial_end)
    const cableRange = Math.min(cableRangeCap, scenery.visibility.trim_end)
    const uniforms = this.mesh.material.uniforms
    uniforms.service.value.set(speed * time, speed * interval)
    uniforms.limits.value.set(trackRange, cableRange)
    if (eye.distanceToSquared(this.anchor) < refreshDistance ** 2) return
    this.anchor.copy(eye)

    this.mesh.count = 0
    this.beams.count = 0
    const railHeight = scenery.blocks.rail_height
    const trainPeriod = speed * interval
    if (!Number.isFinite(trainPeriod) || trainPeriod < carriageCount * carriageLength)
      throw new RangeError('Train spacing must fit the full train')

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

  /** Places the deck, rails and edge lights of each span, plus piers and portal lamps off the crossings. */
  private placeTrack(x: number, eye: T.Vector3, railHeight: number, trackRange: number) {
    const center = Math.round(eye.z / railSpan)
    const spans = Math.ceil((trackRange + 24) / railSpan)
    const pier = roads.major_width * 0.5 + 0.45
    for (let i = center - spans; i <= center + spans; i++) {
      const z = i * railSpan
      this.addBox(x, railHeight - 1, z, 4.4, 1.2, railSpan, metalColor)
      for (const sign of [-1, 1]) {
        this.addBox(x + sign * 1.3, railHeight - 0.23, z, 0.19, 0.36, railSpan, rubberColor)
        this.addBox(x + sign * 2.23, railHeight - 0.73, z, 0.09, 0.08, railSpan - 0.4, lightColor)
      }

      const cross = nearestRoad(z)
      if (Math.abs(z - cross.position) < cross.half + 1) continue
      for (const sign of [-1, 1])
        this.addBox(
          x + sign * pier,
          (railHeight - 2.5) / 2,
          z,
          0.65,
          railHeight - 2.5,
          1,
          metalColor,
        )
      this.addBox(x, railHeight - 2.05, z, 2 * pier + 0.72, 0.9, 1.4, metalColor)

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
    const repeats = Math.ceil((trackRange + 46) / trainPeriod + 0.5)
    for (let n = -repeats; n <= repeats; n++)
      for (let car = 0; car < carriageCount; car++) {
        const centerZ = n * trainPeriod + (car - (carriageCount - 1) / 2) * carriageLength
        this.addBox(x, railHeight + 3.08, centerZ, 3.26, 0.18, 13.26, metalColor, trainKind)
        for (const end of [-1, 1]) {
          this.addBox(
            x,
            railHeight + 3.31,
            centerZ + end * 3.9,
            2.58,
            0.29,
            2.56,
            rubberColor,
            trainKind,
          )
          this.addBox(
            x + end * 1.79,
            railHeight + 0.84,
            centerZ,
            0.048,
            0.105,
            13.52,
            lightColor,
            trainKind,
          )
        }
        this.addBox(
          x,
          railHeight + 1.49,
          centerZ,
          3.55,
          3,
          carriageLength - 0.28,
          metalColor,
          car + 1,
        )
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
