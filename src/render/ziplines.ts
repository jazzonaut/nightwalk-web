import * as T from 'three'
import type { Game } from '../core/game.ts'
import { tools } from '../core/config.ts'
import { Batch } from './batch.ts'
import type { ObjectLights } from './objectLights.ts'
import cableFragment from './shaders/zipline.glsl?raw'

const z = tools.zipline
const cyan = new T.Color(z.anchor_color),
  orange = new T.Color(z.highlight_color)
const normalCable = new T.Color(0)
const unit = new T.Vector3(1, 1, 1)
const marker = (radius: number) =>
  new T.SphereGeometry(1, 32, 20).scale(radius, z.anchor_height / 2, radius)

export class Ziplines {
  private anchors: Batch
  private preview: Batch
  private spans: Batch
  constructor(scene: T.Scene) {
    this.anchors = new Batch(scene, marker(z.anchor_radius), 1, 512)
    this.preview = new Batch(scene, marker(z.preview_dot_radius), 0.7, 1)
    this.spans = new Batch(
      scene,
      new T.CylinderGeometry(1, 1, 1, 8, 1, true),
      1,
      6144,
      new T.ShaderMaterial({
        side: T.DoubleSide,
        uniforms: { emission: { value: z.cable_emission } },
        vertexShader: `
       varying vec3 N,E,highlight;
       void main(){
         mat4 mv=modelViewMatrix*instanceMatrix;
         vec4 positionVS=mv*vec4(position,1.);
         E=-positionVS.xyz;
         N=mat3(mv)*normal;
         highlight=instanceColor;
         gl_Position=projectionMatrix*positionVS;
       }`,
        fragmentShader: cableFragment,
      }),
    )
  }
  private anchor(point: T.Vector3, highlight: boolean, lights: ObjectLights) {
    const tint = highlight ? orange : cyan
    this.anchors.put(point, unit, tint.clone().multiplyScalar(z.anchor_emission))
    lights.add(point, tint, z.anchor_light_energy, z.anchor_light_range)
  }
  draw(g: Game, camera: T.Camera, playing: boolean, lights: ObjectLights) {
    this.spans.count = this.anchors.count = this.preview.count = 0
    const selected = g.hoveredCable
    const segment = new T.Line3(),
      closest = new T.Vector3()
    for (const line of g.lines) {
      const highlight = line === selected
      this.anchor(line[0], highlight, lights)
      this.anchor(line.at(-1)!, highlight, lights)
      for (let i = 1; i < line.length; i++) {
        segment.set(line[i - 1], line[i]).closestPointToPoint(camera.position, true, closest)
        if (closest.distanceTo(camera.position) > z.cable_thickness * 2)
          this.spans.link(
            line[i - 1],
            line[i],
            z.cable_thickness / 2,
            highlight ? orange : normalCable,
          )
      }
    }
    if (g.anchor) this.anchor(g.anchor.point, false, lights)
    if (playing && !g.bird && !g.flyby && !g.pov && g.tool === 'Zipline' && !selected) {
      const { point, valid, obstructed } = g.preview()
      const color = valid
        ? z.valid_placement_color
        : obstructed
          ? z.obstructed_placement_color
          : z.invalid_placement_color
      this.preview.put(point, unit, new T.Color(color).multiplyScalar(z.preview_emission))
    }
    this.spans.flush()
    this.anchors.flush()
    this.preview.flush()
  }
}
