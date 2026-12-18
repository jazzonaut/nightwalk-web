// Neon signage: instanced glyph and billboard panels with parallax layers,
// and the box batch for neon tubes, outlines and corner strips. Each
// retained cell replays its packed instance runs instead of rebuilding them.

import * as T from 'three'

import { worldgen } from '../core/config.ts'
import type { Neon } from '../core/neon.ts'
import { captureRun, uploadInstances } from './batch.ts'
import billboard from './shaders/billboard.glsl?raw'
import kanji from './shaders/kanji.glsl?raw'
import common from './shaders/panel.glsl?raw'

const neonConfig = worldgen.neon

/** Instance capacity of each panel program. */
const panelCapacity = 4096

/** Instance capacity of the tube batch. */
const tubeCapacity = 24000

/** Thickness in metres of outline and corner strip tubes. */
const outlineBar = 0.15
const stripBar = 0.08

/**
 * Panel vertex shader. `options` = (seed, broken, size class, intensity) and
 * `alternate` = (secondary colour, layer index). Parallax layers above 0 are
 * clipped beyond `lod_parallax_distance` metres from the camera.
 */
const panelVertex = `
attribute vec4 options,alternate;
varying vec3 P;
varying vec2 UV;
flat out vec4 settings;
flat out vec3 primary_color,secondary_color;
flat out float layer;
void main(){
    settings=options;
    primary_color=instanceColor;
    secondary_color=alternate.rgb;
    layer=alternate.w;
    UV=vec2(uv.x,1.-uv.y);
    P=(instanceMatrix*vec4(position,1.)).xyz;
    gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
    if(layer>0. && distance(cameraPosition,instanceMatrix[3].xyz)>${neonConfig.lod_parallax_distance.toFixed(2)})
        gl_Position=vec4(2.,2.,2.,1.);
}`

/**
 * Tube vertex shader. Instances flagged `small` fade out over the last
 * `lod_small_element_visibility_margin` metres of their visibility range.
 */
const tubeVertex = `
 attribute float small;
 varying vec3 P,tint;
 void main(){
 P=(instanceMatrix*vec4(position,1.)).xyz;
 float fade=1.-smoothstep(${(neonConfig.lod_small_element_visibility_range - neonConfig.lod_small_element_visibility_margin).toFixed(2)},${neonConfig.lod_small_element_visibility_range.toFixed(2)},length(cameraPosition-P));
 tint=instanceColor*(small>.5?fade:1.);
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 }`

// Scratch values for building instances. Each is consumed before the next write.
const panelColor = new T.Color()
const panelSecondary = new T.Color()
const panelMatrix = new T.Matrix4()
const panelScale = new T.Vector3()
const tubeMatrix = new T.Matrix4()
const tubeColor = new T.Color()

/** All panels of one program share a draw, including their close-up layers. */
class Panels extends T.InstancedMesh {
  /** Per instance: seed, broken, size class (2 above 2.5 m wide, else 1), intensity. */
  options = new T.InstancedBufferAttribute(new Float32Array(panelCapacity * 4), 4)

  /** Per instance: secondary colour and layer index. */
  alternate = new T.InstancedBufferAttribute(new Float32Array(panelCapacity * 4), 4)

  constructor(
    scene: T.Scene,
    uniforms: Record<string, T.IUniform>,
    atmosphereShader: string,
    program: string,
  ) {
    super(
      new T.PlaneGeometry(),
      new T.ShaderMaterial({
        uniforms,
        side: T.DoubleSide,
        vertexShader: panelVertex,
        fragmentShader: [
          atmosphereShader,
          common,
          program,
          `void main(){gl_FragColor=vec4(fog(display()*${program === kanji ? '0.54' : '1.0'}),1.);}`,
        ].join('\n'),
      }),
      panelCapacity,
    )
    this.geometry.setAttribute('options', this.options)
    this.geometry.setAttribute('alternate', this.alternate)
    scene.add(this)
  }

  /** Appends one instance per layer, spread across the sign's depth along its facing. */
  put(sign: Neon) {
    panelColor.set(sign.color)
    panelSecondary.set(sign.secondary ?? sign.color)
    panelMatrix.makeRotationY(sign.angle).scale(panelScale.set(sign.w, sign.h, 1))
    const layers = sign.layers!
    for (let i = 0; i < layers; i++) {
      const offset = (i / (layers - 1) - 0.5) * sign.depth!
      this.setMatrixAt(
        this.count,
        panelMatrix.setPosition(
          sign.x + Math.sin(sign.angle) * offset,
          sign.y,
          sign.z + Math.cos(sign.angle) * offset,
        ),
      )
      this.options.setXYZW(
        this.count,
        sign.seed!,
        sign.broken!,
        sign.w > 2.5 ? 2 : 1,
        sign.intensity,
      )
      this.alternate.setXYZW(this.count, panelSecondary.r, panelSecondary.g, panelSecondary.b, i)
      this.setColorAt(this.count++, panelColor)
    }
  }
}

/** Renders every neon element of the streamed cells. */
export class Signage {
  // A retained cell keeps the same neon array. Copy its packed attributes
  // in streaming order instead of rebuilding every tube and sign layer.
  private packed = new WeakMap<Neon[], (() => void)[]>()

  private glyphs: Panels

  private ads: Panels

  /** 1 for tubes that fade with distance, 0 for outlines, corner strips and full-height strips. */
  private small = new T.InstancedBufferAttribute(new Float32Array(tubeCapacity), 1)

  private tubes: T.InstancedMesh

  constructor(scene: T.Scene, uniforms: Record<string, T.IUniform>, atmosphereShader: string) {
    this.glyphs = new Panels(scene, uniforms, atmosphereShader, kanji)
    this.ads = new Panels(scene, uniforms, atmosphereShader, billboard)
    this.tubes = new T.InstancedMesh(
      new T.BoxGeometry(),
      new T.ShaderMaterial({
        uniforms,
        vertexShader: tubeVertex,
        fragmentShader:
          atmosphereShader + 'varying vec3 tint;void main(){gl_FragColor=vec4(fog(tint),1.);}',
      }),
      tubeCapacity,
    )
    this.tubes.geometry.setAttribute('small', this.small)
    scene.add(this.tubes)
  }

  /**
   * Appends one tube box to the batch. Sizes and offsets are in the sign's
   * frame (`dx` along the face, `dz` outward) and swapped for faces at +-90 degrees.
   */
  private bar(
    sign: Neon,
    facesX: boolean,
    small: number,
    width: number,
    height: number,
    depth: number,
    dx = 0,
    dy = 0,
    dz = 0,
  ) {
    tubeMatrix
      .makeScale(facesX ? depth : width, height, facesX ? width : depth)
      .setPosition(sign.x + (facesX ? dz : dx), sign.y + dy, sign.z + (facesX ? dx : dz))
    const index = this.tubes.count++
    this.small.setX(index, small)
    this.tubes.setMatrixAt(index, tubeMatrix)
    this.tubes.setColorAt(index, tubeColor)
  }

  /** Appends the tube boxes for one non-panel sign. */
  private tube(sign: Neon) {
    tubeColor.set(sign.color).multiplyScalar(sign.intensity)
    const { w, h, kind } = sign
    const facesX = Math.abs(sign.angle) === Math.PI / 2
    const small = Number(kind !== 'Outline' && kind !== 'CornerStrip' && kind !== 'FullHeightStrip')
    if (kind === 'Outline') {
      for (const dir of [-1, 1]) {
        this.bar(sign, facesX, small, w, outlineBar, 0.1, 0, (dir * (h - outlineBar)) / 2)
        this.bar(
          sign,
          facesX,
          small,
          outlineBar,
          h - 2 * outlineBar,
          0.1,
          (dir * (w - outlineBar)) / 2,
        )
      }
    } else if (kind === 'CornerStrip') {
      // Strips wrap a building corner. `arm` in metres is the unit for the strip lengths.
      const arm = w * 1.5
      switch (sign.style) {
        case 0:
          this.bar(sign, facesX, small, 2 * arm, h, stripBar, 0, 0, arm)
          this.bar(sign, facesX, small, stripBar, h, 2 * arm, arm)
          break
        case 1:
          this.bar(sign, facesX, small, stripBar, h, 3 * arm, arm)
          this.bar(sign, facesX, small, 2 * arm, h, stripBar, 0, 0, arm)
          this.bar(sign, facesX, small, 1.2 * arm, h, stripBar, 1.5 * arm, 0, arm)
          break
        case 2:
          this.bar(sign, facesX, small, 4 * arm, h, stripBar)
          this.bar(sign, facesX, small, stripBar, h, 4 * arm)
          break
        case 3:
          this.bar(sign, facesX, small, stripBar, h, 2 * arm, arm)
          for (const dir of [-1, 1])
            this.bar(sign, facesX, small, arm, 0.16, stripBar, arm / 2, dir * (h / 2 - 0.3), arm)
      }
    } else {
      const depth = kind === 'LargeSign' ? 0.25 : kind === 'Sign' ? 0.15 : 0.1
      this.bar(sign, facesX, small, w, h, depth)
    }
  }

  /** Rebuilds the instance buffers from `cells` in iteration order and uploads them. */
  update(cells: Iterable<{ neons: Neon[] }>) {
    const batches = [this.tubes, this.ads, this.glyphs]
    for (const batch of batches) batch.count = 0
    for (const cell of cells) {
      if (!cell.neons.length) continue
      const saved = this.packed.get(cell.neons)
      if (saved) {
        for (const append of saved) append()
        continue
      }

      const starts = batches.map((batch) => batch.count)
      for (const sign of cell.neons) {
        if (sign.kind === 'Billboard') this.ads.put(sign)
        else if (sign.kind === 'KanjiSign') this.glyphs.put(sign)
        else this.tube(sign)
      }

      // Record this cell's runs so a later update can replay them.
      const runs: (() => void)[] = []
      for (const [i, batch] of batches.entries()) {
        const append =
          batch instanceof Panels
            ? captureRun(batch, starts[i], batch.options, batch.alternate)
            : captureRun(batch, starts[i], this.small)
        if (append) runs.push(append)
      }
      this.packed.set(cell.neons, runs)
    }

    uploadInstances(this.small, this.tubes.count)
    for (const batch of batches) {
      uploadInstances(batch.instanceMatrix, batch.count)
      if (batch.instanceColor) uploadInstances(batch.instanceColor, batch.count)
      if (batch instanceof Panels) {
        uploadInstances(batch.options, batch.count)
        uploadInstances(batch.alternate, batch.count)
      }
      batch.frustumCulled = false
    }
  }
}
