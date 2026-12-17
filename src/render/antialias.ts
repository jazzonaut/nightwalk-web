import * as T from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js'
import { TexturePass } from 'three/addons/postprocessing/TexturePass.js'
import contact from './shaders/contact.glsl?raw'
import { core, supportedSamples } from '../core/config.ts'

// Subpixel offsets from the first eight samples of the Halton (2,3) sequence.
const offsets = [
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
function history() {
  return new T.WebGLRenderTarget(1, 1, { ...hdr, depthBuffer: false })
}

export class AntiAlias {
  fxaa = new FXAAPass()
  private target = new T.WebGLRenderTarget(1, 1, hdr)
  input = new TexturePass(this.target.texture)
  readonly supported: number[]
  private previous = history()
  private next = history()
  private temporal = false
  private contactProjection = new T.Vector3()
  private index = 0
  private last = new T.Matrix4()
  private current = new T.Matrix4()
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
    const colors = samples(gl.RGBA16F),
      depth = samples(gl.DEPTH_COMPONENT24)
    this.supported = [0, ...[2, 4, 8].filter((n) => colors.includes(n) && depth.includes(n))]
    this.configure(core.graphics.msaa, core.graphics.fxaa, core.graphics.taa)
  }
  configure(request: number, fxaa: boolean, taa: boolean) {
    this.fxaa.enabled = fxaa
    const samples = supportedSamples(this.supported, request)
    const { width, height } = this.target
    const shadows = core.graphics.city_shadows
    this.input.material.uniforms.contactStrength.value = shadows.enabled
      ? shadows.contact_strength
      : 0
    const depth = taa || (shadows.enabled && shadows.contact_strength > 0)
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
  reset() {
    this.index = 0
    this.uniforms.valid.value = false
  }
  resize(w: number, h: number) {
    this.target.setSize(w, h)
    for (const rt of [this.previous, this.next])
      rt.setSize(this.temporal ? w : 1, this.temporal ? h : 1)
    this.reset()
  }
  jitter(camera: T.PerspectiveCamera) {
    if (!this.temporal) return
    const [x, y] = offsets[this.index++ % offsets.length]
    camera.projectionMatrix.elements[8] += ((x - 0.5) * 2) / this.target.width
    camera.projectionMatrix.elements[9] += ((y - 0.5) * 2) / this.target.height
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  }
  render(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera) {
    renderer.setRenderTarget(this.target)
    renderer.render(scene, camera)
    renderer.setRenderTarget(null)
    this.input.map = this.target.texture
    const p = camera.projectionMatrix.elements
    this.contactProjection.set(p[14], p[10], p[5] * this.target.height * 0.5)
    if (!this.temporal) return
    this.current.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    const u = this.uniforms
    u.reproject.value.copy(this.current).invert().premultiply(this.last)
    u.historyColor.value = this.previous.texture
    renderer.setRenderTarget(this.next)
    this.resolve.render(renderer)
    renderer.setRenderTarget(null)
    u.valid.value = true
    this.last.copy(this.current)
    this.input.map = this.next.texture
    ;[this.previous, this.next] = [this.next, this.previous]
  }
}
