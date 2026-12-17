import { captureRun, uploadInstances } from './batch.ts'
import * as T from 'three'
import { worldgen } from '../core/config.ts'
import type { Neon } from '../core/neon.ts'
import common from './shaders/panel.glsl?raw'
import kanji from './shaders/kanji.glsl?raw'
import billboard from './shaders/billboard.glsl?raw'

const c = worldgen.neon
const capacity = 4096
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
    if(layer>0. && distance(cameraPosition,instanceMatrix[3].xyz)>${c.lod_parallax_distance.toFixed(2)})
        gl_Position=vec4(2.,2.,2.,1.);
}`

/** All panels of one program share a draw, including their close-up layers. */
class Panels extends T.InstancedMesh {
  options = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
  alternate = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
  constructor(
    scene: T.Scene,
    uniforms: Record<string, T.IUniform>,
    shared: string,
    program: string,
  ) {
    super(
      new T.PlaneGeometry(),
      new T.ShaderMaterial({
        uniforms,
        side: T.DoubleSide,
        vertexShader: panelVertex,
        fragmentShader: [
          shared,
          common,
          program,
          `void main(){gl_FragColor=vec4(fog(display()*${program === kanji ? '0.54' : '1.0'}),1.);}`,
        ].join('\n'),
      }),
      capacity,
    )
    this.geometry.setAttribute('options', this.options)
    this.geometry.setAttribute('alternate', this.alternate)
    scene.add(this)
  }
  put(s: Neon) {
    const color = new T.Color(s.color),
      secondary = new T.Color(s.secondary ?? s.color)
    const matrix = new T.Matrix4().makeRotationY(s.angle).scale(new T.Vector3(s.w, s.h, 1))
    const layers = s.layers!
    for (let i = 0; i < layers; i++) {
      const offset = (i / (layers - 1) - 0.5) * s.depth!
      this.setMatrixAt(
        this.count,
        matrix.setPosition(s.x + Math.sin(s.angle) * offset, s.y, s.z + Math.cos(s.angle) * offset),
      )
      this.options.setXYZW(this.count, s.seed!, s.broken!, s.w > 2.5 ? 2 : 1, s.intensity)
      this.alternate.setXYZW(this.count, secondary.r, secondary.g, secondary.b, i)
      this.setColorAt(this.count++, color)
    }
  }
}

export class Signage {
  // A retained cell keeps the same neon array. Copy its packed attributes
  // in streaming order instead of rebuilding every tube and sign layer.
  private packed = new WeakMap<Neon[], (() => void)[]>()
  private glyphs: Panels
  private ads: Panels
  private small = new T.InstancedBufferAttribute(new Float32Array(24000), 1)
  private tubes: T.InstancedMesh
  constructor(scene: T.Scene, uniforms: Record<string, T.IUniform>, shared: string) {
    this.glyphs = new Panels(scene, uniforms, shared, kanji)
    this.ads = new Panels(scene, uniforms, shared, billboard)
    this.tubes = new T.InstancedMesh(
      new T.BoxGeometry(),
      new T.ShaderMaterial({
        uniforms,
        vertexShader: `
 attribute float small;
 varying vec3 P,tint;
 void main(){
 P=(instanceMatrix*vec4(position,1.)).xyz;
 float fade=1.-smoothstep(${(c.lod_small_element_visibility_range - c.lod_small_element_visibility_margin).toFixed(2)},${c.lod_small_element_visibility_range.toFixed(2)},length(cameraPosition-P));
 tint=instanceColor*(small>.5?fade:1.);
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 }`,
        fragmentShader: shared + 'varying vec3 tint;void main(){gl_FragColor=vec4(fog(tint),1.);}',
      }),
      24000,
    )
    this.tubes.geometry.setAttribute('small', this.small)
    scene.add(this.tubes)
  }
  update(cells: Iterable<{ neons: Neon[] }>) {
    const batches = [this.tubes, this.ads, this.glyphs]
    for (const b of batches) b.count = 0
    const m = new T.Matrix4(),
      color = new T.Color()
    for (const cell of cells) {
      if (!cell.neons.length) continue
      const saved = this.packed.get(cell.neons)
      if (saved) {
        for (const append of saved) append()
        continue
      }
      const starts = batches.map((b) => b.count)
      for (const s of cell.neons) {
        if (s.kind === 'Billboard' || s.kind === 'KanjiSign') {
          ;(s.kind === 'Billboard' ? this.ads : this.glyphs).put(s)
          continue
        }
        color.set(s.color).multiplyScalar(s.intensity)
        const { x, y, z, w, h, kind } = s
        const side = Math.abs(s.angle) === Math.PI / 2
        const bar = (width: number, height: number, depth: number, dx = 0, dy = 0, dz = 0) => {
          m.makeScale(side ? depth : width, height, side ? width : depth).setPosition(
            x + (side ? dz : dx),
            y + dy,
            z + (side ? dx : dz),
          )
          this.small.setX(
            this.tubes.count,
            Number(kind !== 'Outline' && kind !== 'CornerStrip' && kind !== 'FullHeightStrip'),
          )
          this.tubes.setMatrixAt(this.tubes.count, m)
          this.tubes.setColorAt(this.tubes.count++, color)
        }
        if (kind === 'Outline') {
          for (const dir of [-1, 1]) {
            bar(w, 0.15, 0.1, 0, (dir * (h - 0.15)) / 2)
            bar(0.15, h - 0.3, 0.1, (dir * (w - 0.15)) / 2)
          }
        } else if (kind === 'CornerStrip') {
          const a = w * 1.5
          switch (s.style) {
            case 0:
              bar(2 * a, h, 0.08, 0, 0, a)
              bar(0.08, h, 2 * a, a)
              break
            case 1:
              bar(0.08, h, 3 * a, a)
              bar(2 * a, h, 0.08, 0, 0, a)
              bar(1.2 * a, h, 0.08, 1.5 * a, 0, a)
              break
            case 2:
              bar(4 * a, h, 0.08)
              bar(0.08, h, 4 * a)
              break
            case 3:
              bar(0.08, h, 2 * a, a)
              for (const dir of [-1, 1]) bar(a, 0.16, 0.08, a / 2, dir * (h / 2 - 0.3), a)
          }
        } else bar(w, h, kind === 'LargeSign' ? 0.25 : kind === 'Sign' ? 0.15 : 0.1)
      }
      const chunks: (() => void)[] = []
      for (const [i, b] of batches.entries()) {
        const append =
          b instanceof Panels
            ? captureRun(b, starts[i], b.options, b.alternate)
            : captureRun(b, starts[i], this.small)
        if (append) chunks.push(append)
      }
      this.packed.set(cell.neons, chunks)
    }
    uploadInstances(this.small, this.tubes.count)
    for (const b of batches) {
      uploadInstances(b.instanceMatrix, b.count)
      if (b.instanceColor) uploadInstances(b.instanceColor, b.count)
      if (b instanceof Panels) {
        uploadInstances(b.options, b.count)
        uploadInstances(b.alternate, b.count)
      }
      b.frustumCulled = false
    }
  }
}
