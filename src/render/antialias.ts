import * as T from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js'
import { TexturePass } from 'three/addons/postprocessing/TexturePass.js'
import { core } from '../core/config.ts'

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
    this.input.material.fragmentShader = `
      uniform sampler2D tDiffuse;
      varying vec2 vUv;
      void main(){gl_FragColor=vec4(texture2D(tDiffuse,vUv).rgb,1.);}`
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
    const samples = this.supported.findLast((n) => n <= request) ?? 0
    const { width, height } = this.target
    if (samples !== this.target.samples || !!this.target.depthTexture !== taa) {
      this.target.dispose()
      this.target = new T.WebGLRenderTarget(width, height, {
        ...hdr,
        samples,
        resolveDepthBuffer: taa,
        depthTexture: taa ? new T.DepthTexture(width, height, T.UnsignedIntType) : null,
      })
      this.uniforms.sceneColor.value = this.target.texture
      this.uniforms.sceneDepth.value = this.target.depthTexture
      this.resize(width, height)
    }
    return samples
  }
  reset() {
    this.index = 0
    this.uniforms.valid.value = false
  }
  resize(w: number, h: number) {
    this.target.setSize(w, h)
    for (const rt of [this.previous, this.next])
      rt.setSize(this.target.depthTexture ? w : 1, this.target.depthTexture ? h : 1)
    this.reset()
  }
  jitter(camera: T.PerspectiveCamera) {
    if (!this.target.depthTexture) return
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
    if (!this.target.depthTexture) return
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
