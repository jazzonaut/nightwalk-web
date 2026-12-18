// Draws player-built ziplines: glowing anchor posts, cable spans and the placement preview dot.

import * as T from 'three'

import { tools } from '../core/config.ts'
import type { Game } from '../core/game.ts'
import { Batch } from './batch.ts'
import type { ObjectLights } from './object-lights.ts'
import cableFragment from './shaders/zipline.glsl?raw'

const zipline = tools.zipline

const anchorColor = new T.Color(zipline.anchor_color),
  highlightColor = new T.Color(zipline.highlight_color)

/** Instance colour of an unselected cable: black, so the shader shows no highlight. */
const plainCableColor = new T.Color(0)

const unitScale = new T.Vector3(1, 1, 1)

// Per-frame scratch; batches and lights copy values immediately.
const segment = new T.Line3()
const closest = new T.Vector3()
const instanceColor = new T.Color()

/** Ellipsoid anchor marker of the given radius in metres and the configured anchor height. */
const marker = (radius: number) =>
  new T.SphereGeometry(1, 32, 20).scale(radius, zipline.anchor_height / 2, radius)

/** Instanced renderer for all ziplines and the placement preview; redraw each frame. */
export class Ziplines {
  private anchors: Batch
  private preview: Batch
  private spans: Batch

  constructor(scene: T.Scene) {
    this.anchors = new Batch(scene, marker(zipline.anchor_radius), 1, 512)
    this.preview = new Batch(scene, marker(zipline.preview_dot_radius), 0.7, 1)
    this.spans = new Batch(
      scene,
      new T.CylinderGeometry(1, 1, 1, 8, 1, true),
      1,
      6144,
      new T.ShaderMaterial({
        side: T.DoubleSide,
        uniforms: { emission: { value: zipline.cable_emission } },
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

  /** Add one glowing anchor post and its point light. */
  private anchor(point: T.Vector3, highlight: boolean, lights: ObjectLights) {
    const tint = highlight ? highlightColor : anchorColor
    this.anchors.put(
      point,
      unitScale,
      instanceColor.copy(tint).multiplyScalar(zipline.anchor_emission),
    )
    lights.add(point, tint, zipline.anchor_light_energy, zipline.anchor_light_range)
  }

  /**
   * Rebuild every zipline batch for this frame. The hovered cable is highlighted, cable
   * segments passing through the camera are skipped, and the preview dot shows only while
   * placing a zipline in first-person play.
   */
  draw(game: Game, camera: T.Camera, playing: boolean, lights: ObjectLights) {
    this.spans.count = this.anchors.count = this.preview.count = 0
    const selected = game.hoveredCable

    for (const line of game.cables) {
      const highlight = line === selected
      this.anchor(line[0], highlight, lights)
      this.anchor(line.at(-1)!, highlight, lights)
      for (let i = 1; i < line.length; i++) {
        segment.set(line[i - 1], line[i]).closestPointToPoint(camera.position, true, closest)
        if (closest.distanceTo(camera.position) > zipline.cable_thickness * 2)
          this.spans.link(
            line[i - 1],
            line[i],
            zipline.cable_thickness / 2,
            highlight ? highlightColor : plainCableColor,
          )
      }
    }

    if (game.anchor) this.anchor(game.anchor.point, false, lights)
    if (
      playing &&
      !game.overheadView &&
      !game.flyby &&
      !game.viewPrism &&
      game.tool === 'Zipline' &&
      !selected
    ) {
      const { point, valid, obstructed } = game.preview()
      const color = valid
        ? zipline.valid_placement_color
        : obstructed
          ? zipline.obstructed_placement_color
          : zipline.invalid_placement_color
      this.preview.put(
        point,
        unitScale,
        instanceColor.set(color).multiplyScalar(zipline.preview_emission),
      )
    }

    this.spans.flush()
    this.anchors.flush()
    this.preview.flush()
  }
}
