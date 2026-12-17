import { railSpan as run, carriageLength, carriageCount as cars } from '../core/rail.ts'
import { touchesChannel } from '../core/waterways.ts'
import * as T from 'three'
import { ceiling, motorwayCell } from '../core/motorways.ts'
import { chunkSize } from '../core/roads.ts'
import { scenery, worldgen } from '../core/config.ts'
import { boulevard, lineAt, district, linePhase } from './districts.ts'
import { uploadInstances } from './batch.ts'
import { nearestRoad, roadsBetween } from '../core/roads.ts'
import { fraction, hash } from '../core/seed.ts'
import finish from './shaders/finish.glsl?raw'
import fade from './shaders/detail-fade.glsl?raw'

// The line follows a major road for its entire length. The nearest train is
// periodic in world space, so streaming track spans cannot restart the trip.
const { roads } = worldgen
const refreshStep = 16
// Each pair of lights is bolted to a rail portal. Taper the shafts into the
// low cloud and turn them slowly along the boulevard, clear of either wall.
function shaftBatch(uniforms: Record<string, T.IUniform>) {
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
  const mesh = new T.InstancedMesh(new T.PlaneGeometry(1, 1, 1, 14), material, 16)
  mesh.frustumCulled = false
  mesh.name = 'Northline lights'
  return mesh
}
export class Corridor {
  private beams: ReturnType<typeof shaftBatch>
  private anchor = new T.Vector3(Infinity, 0, 0)
  private mesh: T.InstancedMesh<T.BoxGeometry, T.ShaderMaterial>
  constructor(scene: T.Scene, uniforms: Record<string, T.IUniform>, shared: string) {
    this.beams = shaftBatch(uniforms)
    scene.add(this.beams)
    const geometry = new T.BoxGeometry()
    geometry.setAttribute('kind', new T.InstancedBufferAttribute(new Float32Array(2048), 1))
    const material = new T.ShaderMaterial({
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
        shared +
        finish +
        fade +
        `
      varying vec3 tint,N,metres;
      varying vec2 st;
      flat in float part;
      uniform vec2 limits;
      void main(){
        fadeDetail(part<0.?limits.y:limits.x);
        vec3 c=tint*(.58+.42*max(N.y,0.));
        if(part>=1.&&part<=${cars}.){
          vec3 eye=normalize(cameraPosition-P);
          c=finishSurface(c,N,eye,faceMetres(metres,N),.53,1.);
          float y=st.y;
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
    this.mesh = new T.InstancedMesh(geometry, material, 2048)
    this.mesh.frustumCulled = false
    this.mesh.name = 'Night line'
    scene.add(this.mesh)
  }
  invalidate() {
    this.anchor.x = Infinity
  }
  update(eye: T.Vector3, time: number) {
    const { train_speed: speed, train_interval: interval, cable_chance: chance } = scenery.blocks
    const mesh = this.mesh
    const range = Math.min(135, scenery.visibility.aerial_end)
    const cables = Math.min(78, scenery.visibility.trim_end)
    mesh.material.uniforms.service.value.set(speed * time, speed * interval)
    mesh.material.uniforms.limits.value.set(range, cables)
    if (eye.distanceToSquared(this.anchor) < refreshStep ** 2) return
    this.anchor.copy(eye)
    mesh.count = 0
    this.beams.count = 0
    const mat = new T.Matrix4()
    const metal = new T.Color('#203450'),
      light = new T.Color('#21bddc'),
      rubber = new T.Color('#0a1020')
    const add = (
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      c: T.Color,
      kind = 0,
    ) => {
      mat.makeScale(w, h, d).setPosition(x, y, z)
      mesh.setMatrixAt(mesh.count, mat)
      mesh.setColorAt(mesh.count, c)
      mesh.geometry.attributes.kind.setX(mesh.count++, kind)
    }
    const height = scenery.blocks.rail_height
    const period = speed * interval
    if (!Number.isFinite(period) || period < cars * carriageLength)
      throw new RangeError('Train spacing must fit the full train')
    const line = lineAt(eye.x)
    for (const x of [line - 2 * boulevard, line, line + 2 * boulevard]) {
      if (Math.abs(x - eye.x) < 166 && scenery.blocks.beam_strength > 0) {
        const station = Math.round((eye.z - run) / boulevard)
        for (let j = station - 1; j <= station + 1; j++) {
          const z = j * boulevard + run
          const cross = nearestRoad(z)
          if (Math.abs(cross.position - z) < cross.half + 1) continue
          for (const side of [-1, 1]) {
            const mount = x + side * (roads.major_width * 0.5 + 0.45)
            this.beams.setMatrixAt(
              this.beams.count++,
              mat.makeScale(side, 1, 1).setPosition(mount, height - 1.38, z),
            )
          }
        }
      }
      if (Math.abs(x - eye.x) > range + 30 || Math.abs(height - eye.y) > range + 38) continue
      const center = Math.round(eye.z / run)
      const spans = Math.ceil((range + 24) / run)
      for (let i = center - spans; i <= center + spans; i++) {
        const z = i * run
        add(x, height - 1, z, 4.4, 1.2, run, metal)
        for (const sign of [-1, 1]) {
          add(x + sign * 1.3, height - 0.23, z, 0.19, 0.36, run, rubber)
          add(x + sign * 2.23, height - 0.73, z, 0.09, 0.08, run - 0.4, light)
        }
        const cross = nearestRoad(z)
        if (Math.abs(z - cross.position) < cross.half + 1) continue
        const pier = roads.major_width * 0.5 + 0.45
        for (const sign of [-1, 1])
          add(x + sign * pier, (height - 2.5) / 2, z, 0.65, height - 2.5, 1, metal)
        add(x, height - 2.05, z, 2 * pier + 0.72, 0.9, 1.4, metal)
        if ((z - run) % boulevard === 0)
          for (const sign of [-1, 1]) {
            add(x + sign * pier, height - 1.46, z, 0.85, 0.28, 0.88, rubber)
            add(x + sign * pier, height - 1.29, z, 0.64, 0.08, 0.65, light)
          }
      }
      // Cover the full fade radius on both sides, even at minimum headway.
      const repeats = Math.ceil((range + 46) / period + 0.5)
      for (let n = -repeats; n <= repeats; n++)
        for (let car = 0; car < cars; car++) {
          const centerZ = n * period + (car - (cars - 1) / 2) * carriageLength
          add(x, height + 3.08, centerZ, 3.26, 0.18, 13.26, metal, cars + 1)
          for (const s of [-1, 1]) {
            add(x, height + 3.31, centerZ + s * 3.9, 2.58, 0.29, 2.56, rubber, cars + 1)
            add(x + s * 1.79, height + 0.84, centerZ, 0.048, 0.105, 13.52, light, cars + 1)
          }
          add(x, height + 1.49, centerZ, 3.55, 3, carriageLength - 0.28, metal, car + 1)
        }
    }
    if (Math.abs(eye.y - 9) < cables + 22) {
      // Cable bundles only span the smaller market lanes, away from intersections.
      for (const { position: x, half } of roadsBetween(eye.x - cables - 30, eye.x + cables + 30)) {
        if (half !== roads.minor_width / 2) continue
        const lane = roads.minor_spacing / 2
        for (
          let i = Math.floor((eye.z - cables - 20) / lane);
          i <= Math.ceil((eye.z + cables + 20) / lane);
          i++
        ) {
          const z = i * lane + 1
          const cross = nearestRoad(z)
          if (
            touchesChannel(x - half - 1, z, x + half + 1, z) ||
            district(x, z) !== 0 ||
            Math.abs(cross.position - z) < cross.half + 4 ||
            fraction(hash(x, i), 47) >= chance ||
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
            add(x + sign * span, 5.15, z, 0.14, 10.3, 0.14, metal, -1)
            add(x + sign * span, 9.96, z, 0.17, 0.14, 1.16, metal, -1)
          }
          for (let j = 0; j < 3; j++) {
            // Twelve connected segments follow a parabola suspended from the poles.
            const sag = 1.1 + j * 0.28
            for (let k = 0; k < 12; k++) {
              const a = k / 12,
                b = (k + 1) / 12
              const y = (u: number) => 9.98 - sag * 4 * u * (1 - u)
              const dy = y(b) - y(a),
                dx = span / 6
              add(
                x + span * (a + b - 1),
                (y(a) + y(b)) * 0.5,
                z + (j - 1) * 0.44,
                dx,
                0.05,
                0.05,
                rubber,
                -2,
              )
              mat.elements[1] = dy
              mesh.setMatrixAt(mesh.count - 1, mat)
            }
          }
        }
      }
    }
    this.beams.visible = this.beams.count > 0
    if (this.beams.visible) uploadInstances(this.beams.instanceMatrix, this.beams.count)
    mesh.visible = mesh.count > 0
    if (!mesh.count) return
    uploadInstances(mesh.instanceMatrix, mesh.count)
    uploadInstances(mesh.instanceColor!, mesh.count)
    uploadInstances(mesh.geometry.attributes.kind as T.InstancedBufferAttribute, mesh.count)
  }
}
