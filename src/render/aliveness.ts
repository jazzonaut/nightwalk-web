/**
 * Signs of progress in the city: light trails on roads brought back to life,
 * and beams and rising particles over collected beacon sites.
 */

import * as T from 'three'

import { AliveRoads } from '../core/aliveness.ts'
import { core, aliveness, gameplay, worldgen } from '../core/config.ts'
import type { Game } from '../core/game.ts'
import { chunkSize } from '../core/roads.ts'

import trails from './shaders/trails.glsl?raw'

const trailSettings = aliveness.car_trails
// Beam and particle settings for highlighting collected sites.
const highlight = gameplay.buildings

// Every car_trails setting becomes a uniform of the same name; trails.glsl declares the ones it reads.
const trailUniforms = Object.fromEntries(
  Object.entries(trailSettings).map(([key, value]) => [
    key,
    { value: typeof value === 'string' ? new T.Color(value) : value },
  ]),
)

/** Shared shader clock in seconds for all three batches. */
const clock = { value: 0 }

const glow = { transparent: true, depthWrite: false, blending: T.AdditiveBlending }

const placement = new T.Matrix4()

/** Rebuilds the trail, beam and particle batches when progress or streaming changes. */
export class Aliveness {
  private roads = new AliveRoads()
  private last?: Game
  private cells?: Game['world']['cells']
  private climbed = -1
  private collected = -1

  // Two crossed planes per collected site.
  private beams = new T.InstancedMesh(
    new T.PlaneGeometry(highlight.beam_width, highlight.beam_height),
    new T.ShaderMaterial({
      ...glow,
      side: T.DoubleSide,
      forceSinglePass: true,
      uniforms: {
        time: clock,
        tint: {
          value: new T.Color(highlight.beam_color.slice(0, 7)).multiplyScalar(
            highlight.beam_intensity,
          ),
        },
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
      uniforms: { ...trailUniforms, time: clock },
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
 visibility=1.-smoothstep(${(trailSettings.visibility_range - trailSettings.visibility_margin).toFixed(1)},${trailSettings.visibility_range.toFixed(1)},distance(cameraPosition,world_pos));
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
        color: {
          value: new T.Color((highlight.particle_color || highlight.beam_color).slice(0, 7)),
        },
      },
      vertexShader: `
 uniform float time;
 varying float intensity;
 varying vec2 tex;
 void main(){
 float seed=float(gl_InstanceID%${highlight.particle_count});
 float age=fract(time/${highlight.particle_lifetime.toFixed(2)}+seed*.618);
 vec3 p=instanceMatrix[3].xyz;
 p.y+=age*${(highlight.particle_lifetime * highlight.particle_rise_speed).toFixed(2)};
 p.xz+=vec2(sin(seed*17.),cos(seed*17.))*(.8+.2*fract(seed*.357))*${highlight.particle_spawn_radius.toFixed(2)};
 intensity=(1.-smoothstep(.55,1.,age))*(1.-smoothstep(${(highlight.particle_visibility_range - highlight.particle_visibility_margin).toFixed(1)},${highlight.particle_visibility_range.toFixed(1)},distance(cameraPosition,p)));
 vec4 center=viewMatrix*vec4(p,1.);
 center.xy+=position.xy*${highlight.particle_size.toFixed(2)};
 tex=uv-.5;
 gl_Position=projectionMatrix*center;
 }`,
      fragmentShader: `uniform vec3 color; varying vec2 tex;varying float intensity;
 void main(){gl_FragColor=vec4(color,intensity*(1.-smoothstep(.04,.5,length(tex))));}`,
    }),
    highlight.particle_count * 128,
  )

  constructor(scene: T.Scene) {
    this.beams.frustumCulled = this.lanes.frustumCulled = this.particles.frustumCulled = false
    scene.add(this.lanes, this.particles, this.beams)
  }

  /** Advance the clock to `time` in seconds and rebuild the batches if needed. */
  update(game: Game, time: number) {
    clock.value = time
    this.lanes.material.uniforms.motion_blur_strength.value = core.graphics.full_detail
      ? trailSettings.motion_blur_strength
      : 0
    if (this.last !== game) {
      this.roads = new AliveRoads()
      this.last = game
      this.cells = undefined
    }
    if (
      this.cells === game.world.cells &&
      this.climbed === game.climbed.size &&
      this.collected === game.collected.size
    )
      return
    this.cells = game.world.cells
    this.climbed = game.climbed.size
    this.collected = game.collected.size
    this.roads.update(game.world, game.climbed)
    const centerX = (game.world.center.x + 0.5) * chunkSize,
      centerZ = (game.world.center.z + 0.5) * chunkSize
    const matrix = placement
    this.beams.count = this.lanes.count = this.particles.count = 0
    if (trailSettings.enabled)
      for (const { x, z, half, axis } of this.roads.values) {
        if (Math.hypot(centerX - x, centerZ - z) > trailSettings.visibility_range + chunkSize * 1.5)
          continue
        matrix
          .makeScale(axis ? half * 2 : chunkSize, 1, axis ? chunkSize : half * 2)
          .setPosition(x, worldgen.roads.road_height + trailSettings.height_offset, z)
        this.lanes.setMatrixAt(this.lanes.count++, matrix)
      }
    for (const { id, p } of game.world.sites) {
      if (!game.collected.has(id) || p.y === 0) continue
      if (highlight.highlight_beam)
        for (const angle of [0, Math.PI / 2]) {
          matrix
            .makeRotationY(angle)
            .setPosition(p.x, p.y + highlight.beam_start_offset + highlight.beam_height / 2, p.z)
          this.beams.setMatrixAt(this.beams.count++, matrix)
        }
      if (
        !highlight.highlight_particles ||
        Math.hypot(centerX - p.x, centerZ - p.z) > highlight.particle_visibility_range + chunkSize
      )
        continue
      matrix.makeTranslation(p.x, p.y + highlight.particle_start_offset, p.z)
      for (
        let i = 0;
        i < highlight.particle_count && this.particles.count < this.particles.instanceMatrix.count;
        i++
      )
        this.particles.setMatrixAt(this.particles.count++, matrix)
    }

    // Unlike uploadInstances, also clear stale ranges when a batch empties.
    for (const mesh of [this.lanes, this.particles, this.beams]) {
      mesh.instanceMatrix.clearUpdateRanges()
      if (mesh.count) {
        mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16)
        mesh.instanceMatrix.needsUpdate = true
      }
    }
  }
}
