/**
 * Scene anti-aliasing: an MSAA HDR target with optional depth, temporal
 * accumulation with neighbourhood clamping, FXAA, and the screen-space
 * contact shadow applied when the scene target enters the composer.
 */

import * as T from 'three'
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { TexturePass } from 'three/addons/postprocessing/TexturePass.js'

import { core, supportedSamples } from '../core/config.ts'

import { Searchlight } from './searchlight.ts'
import type { CityShadows } from './shadows.ts'
import type { Deployment } from '../core/deployment.ts'
import contact from './shaders/contact.glsl?raw'

// Subpixel offsets from the first eight samples of the Halton (2,3) sequence.
const jitterOffsets = [
  [0.5, 1 / 3],
  [0.25, 2 / 3],
  [0.75, 1 / 9],
  [0.125, 4 / 9],
  [0.625, 7 / 9],
  [0.375, 2 / 9],
  [0.875, 5 / 9],
  [0.0625, 8 / 9],
]

const hdr = { type: T.HalfFloatType }

/** A colour-only HDR target for one frame of temporal history. */
function historyTarget() {
  return new T.WebGLRenderTarget(1, 1, { ...hdr, depthBuffer: false })
}

/**
 * Renders the scene into the HDR target and resolves it for the composer.
 * `input` applies depth effects and `fxaa` runs after tone mapping.
 */
export class AntiAlias {
  fxaa = new FXAAPass()
  private target = new T.WebGLRenderTarget(1, 1, hdr)

  /** The resolved HDR source, including temporal accumulation when active. */
  get resolved() {
    return this.temporal ? this.previous : this.target
  }

  /** Optional contact shadows and searchlight on the resolved scene. */
  input = new TexturePass(this.target.texture)

  /** MSAA sample counts supported for both the HDR colour and depth formats, including 0. */
  readonly supported: number[]

  // History ping-pong targets. `previous` is read while `next` is written.
  private previous = historyTarget()
  private next = historyTarget()
  private temporal = false
  private lamp?: Searchlight
  private lit = false

  // Near/far depth terms and the vertical focal length in pixels, for the contact shader.
  private contactProjection = new T.Vector3()

  private jitterIndex = 0
  private previousViewProjection = new T.Matrix4()
  private viewProjection = new T.Matrix4()

  private uniforms = {
    sceneColor: { value: this.target.texture },
    sceneDepth: { value: null as T.DepthTexture | null },
    historyColor: { value: this.previous.texture },
    reproject: { value: new T.Matrix4() },
    valid: { value: false },
  }
  private resolve = new FullScreenQuad(
    new T.ShaderMaterial({
      uniforms: this.uniforms,
      depthTest: false,
      depthWrite: false,
      vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: `
    uniform sampler2D sceneColor,sceneDepth,historyColor;
    uniform mat4 reproject;
    uniform bool valid;
    void main(){
      vec2 size=vec2(textureSize(sceneColor,0)),uv=gl_FragCoord.xy/size;
      vec3 rgb=texture2D(sceneColor,uv).rgb;
      float depth=texture2D(sceneDepth,uv).r;
      // Store inverse depth in alpha to retain precision in a half-float target.
      gl_FragColor=vec4(rgb,1.-depth);
      vec4 prev=reproject*vec4(vec3(uv,depth)*2.-1.,1.);
      vec3 p=.5+.5*prev.xyz/prev.w;
      if(!valid||prev.w<=0.||any(lessThan(p,vec3(0.)))||any(greaterThan(p,vec3(1.))))return;
      vec4 old=texture2D(historyColor,p.xy);
      if(abs(old.a-(1.-p.z))>max(.00001,.025*old.a))return;
      // Clamp moving lights and transparent effects to the current neighborhood.
      vec3 lo=rgb,hi=rgb;
      for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
        vec3 c=texture2D(sceneColor,uv+vec2(x,y)/size).rgb;
        lo=min(lo,c);hi=max(hi,c);
      }
      float motion=length((p.xy-uv)*size);
      float weight=mix(.88,.35,smoothstep(1.,12.,motion));
      gl_FragColor.rgb=mix(rgb,clamp(old.rgb,lo,hi),weight);
    }`,
    }),
  )

  constructor(renderer: T.WebGLRenderer) {
    // The scene is opaque. Inverse depth belongs to history alone.
    const shadows = core.graphics.city_shadows
    Object.assign(this.input.material.uniforms, {
      sceneDepth: this.uniforms.sceneDepth,
      projectionInfo: { value: this.contactProjection },
      contactRadius: { value: shadows.contact_radius_m },
      contactStrength: { value: 0 },
    })
    this.input.material.fragmentShader = contact
    const gl = renderer.getContext() as WebGL2RenderingContext
    gl.getExtension('EXT_color_buffer_float')
    const samples = (format: number): Int32Array =>
      gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES)
    const colorSamples = samples(gl.RGBA16F),
      depthSamples = samples(gl.DEPTH_COMPONENT24)
    this.supported = [
      0,
      ...[2, 4, 8].filter((n) => colorSamples.includes(n) && depthSamples.includes(n)),
    ]
    this.configure(core.graphics.msaa, core.graphics.fxaa, core.graphics.taa)
  }

  /**
   * Choose the nearest supported MSAA count to `request` and enable FXAA and
   * TAA. Returns the sample count in use. Depth is resolved only when TAA or
   * contact shadows or the live searchlight need it.
   */
  configure(request: number, fxaa: boolean, taa: boolean) {
    this.fxaa.enabled = fxaa
    const samples = supportedSamples(this.supported, request)
    const { width, height } = this.target
    const shadows = core.graphics.city_shadows
    this.input.material.uniforms.contactStrength.value = shadows.enabled
      ? shadows.contact_strength
      : 0
    this.input.enabled = this.lit || this.input.material.uniforms.contactStrength.value > 0
    const depth = taa || this.input.enabled
    this.temporal = taa
    if (samples !== this.target.samples || !!this.target.depthTexture !== depth) {
      this.target.dispose()
      this.target = new T.WebGLRenderTarget(width, height, {
        ...hdr,
        samples,
        resolveDepthBuffer: depth,
        depthTexture: depth ? new T.DepthTexture(width, height, T.UnsignedIntType) : null,
      })
      this.uniforms.sceneColor.value = this.target.texture
      this.uniforms.sceneDepth.value = this.target.depthTexture
    }
    this.resize(width, height)
    return samples
  }

  /** Only the live contract needs a shadowed searchlight and resolved scene depth. */
  illuminate(
    renderer: T.WebGLRenderer,
    scene: T.Scene,
    camera: T.PerspectiveCamera,
    shadows: CityShadows,
    rain: number,
    run?: Deployment,
  ) {
    if (!!run !== this.lit) {
      this.lit = !!run
      if (run) this.lamp ??= new Searchlight()
      const material = this.input.material
      if (this.lamp) Object.assign(material.uniforms, this.lamp.uniforms)
      material.fragmentShader = run ? this.lamp!.shader + contact : contact
      material.needsUpdate = true
      this.configure(this.target.samples, this.fxaa.enabled, this.temporal)
    }
    if (run) this.lamp!.update(renderer, scene, camera, shadows, rain, run)
  }

  /** Discard the temporal history, for example after a cut or resize. */
  reset() {
    this.jitterIndex = 0
    this.uniforms.valid.value = false
  }

  /** Resize the scene target in pixels. History targets shrink to 1x1 without TAA. */
  resize(width: number, height: number) {
    this.target.setSize(width, height)
    for (const history of [this.previous, this.next])
      history.setSize(this.temporal ? width : 1, this.temporal ? height : 1)
    this.reset()
  }

  /** Offset the projection by this frame's subpixel jitter when TAA is on. */
  jitter(camera: T.PerspectiveCamera) {
    if (!this.temporal) return
    const [x, y] = jitterOffsets[this.jitterIndex++ % jitterOffsets.length]
    camera.projectionMatrix.elements[8] += ((x - 0.5) * 2) / this.target.width
    camera.projectionMatrix.elements[9] += ((y - 0.5) * 2) / this.target.height
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  }

  /** Render the scene and, with TAA, blend it into the reprojected history. */
  render(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera) {
    renderer.setRenderTarget(this.target)
    renderer.render(scene, camera)
    renderer.setRenderTarget(null)
    const projection = camera.projectionMatrix.elements
    this.contactProjection.set(
      projection[14],
      projection[10],
      projection[5] * this.target.height * 0.5,
    )
    if (!this.temporal) return
    this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    const uniforms = this.uniforms
    uniforms.reproject.value
      .copy(this.viewProjection)
      .invert()
      .premultiply(this.previousViewProjection)
    uniforms.historyColor.value = this.previous.texture
    renderer.setRenderTarget(this.next)
    this.resolve.render(renderer)
    renderer.setRenderTarget(null)
    uniforms.valid.value = true
    this.previousViewProjection.copy(this.viewProjection)
    ;[this.previous, this.next] = [this.next, this.previous]
  }
}
