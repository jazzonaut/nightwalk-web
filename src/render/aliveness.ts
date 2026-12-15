import * as T from 'three'
import { AliveRoads } from '../core/aliveness.ts'
import { aliveness, gameplay, worldgen } from '../core/config.ts'
import type { Game } from '../core/game.ts'
import { chunkSize } from '../core/roads.ts'
import trails from './shaders/trails.glsl?raw'

const c = aliveness.car_trails,
  b = gameplay.buildings
const uniforms = Object.fromEntries(
  Object.entries(c).map(([key, v]) => [key, { value: typeof v === 'string' ? new T.Color(v) : v }]),
)
const clock = { value: 0 }
const glow = { transparent: true, depthWrite: false, blending: T.AdditiveBlending }
export class Aliveness {
  private roads = new AliveRoads()
  private last?: Game
  private cells?: Game['world']['cells']
  private climbed = -1
  private collected = -1
  private beams = new T.InstancedMesh(
    new T.PlaneGeometry(b.beam_width, b.beam_height),
    new T.ShaderMaterial({
      ...glow,
      side: T.DoubleSide,
      forceSinglePass: true,
      uniforms: {
        time: clock,
        tint: { value: new T.Color(b.beam_color.slice(0, 7)).multiplyScalar(b.beam_intensity) },
      },
      vertexShader: `
 varying vec3 P,N;
 varying float fraction;
 void main(){
 P=(instanceMatrix*vec4(position,1.)).xyz;
 N=mat3(instanceMatrix)*normal;
 fraction=uv.y;
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 }`,
      fragmentShader: `
 uniform float time;
 uniform vec3 tint;
 varying vec3 P,N;
 varying float fraction;
 void main(){
 float fade=(1.-smoothstep(.1,1.,fraction))*smoothstep(0.,.05,fraction);
 float edge=pow(max(0.,1.-abs(dot(N,normalize(cameraPosition-P)))),.4);
 float flicker=.925+.0375*(sin(time*9.25+P.y*.5)+sin(time*5.75+P.y*.3+1.5));
 gl_FragColor=vec4(tint,fade*edge*flicker*exp(-.004*distance(P,cameraPosition)));
 }`,
    }),
    8192,
  )
  private lanes = new T.InstancedMesh(
    new T.PlaneGeometry().rotateX(-Math.PI / 2),
    new T.ShaderMaterial({
      ...glow,
      uniforms: { ...uniforms, time: clock },
      vertexShader: `
 varying vec3 world_pos;
 varying float visibility;
 flat out float road_center,road_half_width;
 flat out int axis;
 void main(){
 world_pos=(instanceMatrix*vec4(position,1.)).xyz;
 axis=instanceMatrix[0].x>instanceMatrix[2].z?0:1;
 road_center=axis==0?instanceMatrix[3].z:instanceMatrix[3].x;
 road_half_width=min(instanceMatrix[0].x,instanceMatrix[2].z)*.5;
 visibility=1.-smoothstep(${(c.visibility_range - c.visibility_margin).toFixed(1)},${c.visibility_range.toFixed(1)},distance(cameraPosition,world_pos));
 gl_Position=projectionMatrix*viewMatrix*vec4(world_pos,1.);
 }`,
      fragmentShader: trails,
    }),
    512,
  )
  private particles = new T.InstancedMesh(
    new T.PlaneGeometry(),
    new T.ShaderMaterial({
      ...glow,
      uniforms: {
        time: clock,
        color: { value: new T.Color((b.particle_color || b.beam_color).slice(0, 7)) },
      },
      vertexShader: `
 uniform float time;
 varying float intensity;
 varying vec2 tex;
 void main(){
 float seed=float(gl_InstanceID%${b.particle_count});
 float age=fract(time/${b.particle_lifetime.toFixed(2)}+seed*.618);
 vec3 p=instanceMatrix[3].xyz;
 p.y+=age*${(b.particle_lifetime * b.particle_rise_speed).toFixed(2)};
 p.xz+=vec2(sin(seed*17.),cos(seed*17.))*(.8+.2*fract(seed*.357))*${b.particle_spawn_radius.toFixed(2)};
 intensity=(1.-smoothstep(.55,1.,age))*(1.-smoothstep(${(b.particle_visibility_range - b.particle_visibility_margin).toFixed(1)},${b.particle_visibility_range.toFixed(1)},distance(cameraPosition,p)));
 vec4 center=viewMatrix*vec4(p,1.);
 center.xy+=position.xy*${b.particle_size.toFixed(2)};
 tex=uv-.5;
 gl_Position=projectionMatrix*center;
 }`,
      fragmentShader: `uniform vec3 color; varying vec2 tex;varying float intensity;
 void main(){gl_FragColor=vec4(color,intensity*(1.-smoothstep(.04,.5,length(tex))));}`,
    }),
    b.particle_count * 128,
  )
  constructor(scene: T.Scene) {
    this.beams.frustumCulled = this.lanes.frustumCulled = this.particles.frustumCulled = false
    scene.add(this.lanes, this.particles, this.beams)
  }
  update(g: Game, time: number) {
    clock.value = time
    if (this.last !== g) {
      this.roads = new AliveRoads()
      this.last = g
      this.cells = undefined
    }
    if (
      this.cells === g.world.cells &&
      this.climbed === g.climbed.size &&
      this.collected === g.collected.size
    )
      return
    this.cells = g.world.cells
    this.climbed = g.climbed.size
    this.collected = g.collected.size
    this.roads.update(g.world, g.climbed)
    const cx = (g.world.center.x + 0.5) * chunkSize,
      cz = (g.world.center.z + 0.5) * chunkSize
    const m = new T.Matrix4()
    this.beams.count = this.lanes.count = this.particles.count = 0
    if (c.enabled)
      for (const { x, z, half, axis } of this.roads.values) {
        if (Math.hypot(cx - x, cz - z) > c.visibility_range + chunkSize * 1.5) continue
        m.makeScale(axis ? half * 2 : chunkSize, 1, axis ? chunkSize : half * 2).setPosition(
          x,
          worldgen.roads.road_height + c.height_offset,
          z,
        )
        this.lanes.setMatrixAt(this.lanes.count++, m)
      }
    for (const { id, p } of g.world.sites) {
      if (!g.collected.has(id) || p.y === 0) continue
      if (b.highlight_beam)
        for (const angle of [0, Math.PI / 2]) {
          m.makeRotationY(angle).setPosition(
            p.x,
            p.y + b.beam_start_offset + b.beam_height / 2,
            p.z,
          )
          this.beams.setMatrixAt(this.beams.count++, m)
        }
      if (
        !b.highlight_particles ||
        Math.hypot(cx - p.x, cz - p.z) > b.particle_visibility_range + chunkSize
      )
        continue
      m.makeTranslation(p.x, p.y + b.particle_start_offset, p.z)
      for (
        let i = 0;
        i < b.particle_count && this.particles.count < this.particles.instanceMatrix.count;
        i++
      )
        this.particles.setMatrixAt(this.particles.count++, m)
    }
    for (const mesh of [this.lanes, this.particles, this.beams]) {
      mesh.instanceMatrix.clearUpdateRanges()
      if (mesh.count) {
        mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16)
        mesh.instanceMatrix.needsUpdate = true
      }
    }
  }
}
