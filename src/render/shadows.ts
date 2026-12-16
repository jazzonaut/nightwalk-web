import * as T from 'three'
import { core, worldgen } from '../core/config.ts'

const settings = core.graphics.city_shadows
const { resolution, span_m: span } = settings
// Layer 1 is reserved for isolated lighting probes in the pavement checks.
const layer = 2
export function castCityShadow(mesh: T.Mesh) {
  mesh.layers.enable(layer)
}

// The shadow camera only sees opaque, stationary instances. Keep the normal
// layer enabled for the main camera and the wet street reflection.
export class CityShadows {
  private camera = new T.OrthographicCamera(
    -span / 2,
    span / 2,
    span / 2,
    -span / 2,
    0,
    2 * (span + worldgen.buildings.max_height * worldgen.buildings.downtown_height_multiplier),
  )
  private target: T.WebGLRenderTarget
  private depth = new T.ShaderMaterial({
    colorWrite: false,
    side: T.DoubleSide,
    uniforms: { scaleFactor: { value: 1 } },
    vertexShader: `
      uniform float scaleFactor;
      void main(){
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position*scaleFactor,1.);
      }`,
    fragmentShader: 'void main(){gl_FragColor=vec4(0.);}',
  })
  private center = new T.Vector3()
  private local = new T.Vector3()
  private inverse = new T.Quaternion()
  private version = -1
  uniforms = {
    cityDepth: { value: null as T.DepthTexture | null },
    lightVP: { value: new T.Matrix4() },
    shadowEye: { value: new T.Vector3() },
    shadowLight: { value: new T.Vector3().fromArray(settings.direction).normalize() },
    shadowStrength: { value: 0 },
  }
  constructor() {
    const depthTexture = new T.DepthTexture(resolution, resolution, T.UnsignedIntType)
    depthTexture.compareFunction = T.LessEqualCompare
    depthTexture.minFilter = depthTexture.magFilter = T.LinearFilter
    this.target = new T.WebGLRenderTarget(resolution, resolution, {
      depthTexture,
      format: T.RedFormat,
    })
    this.depth.onBeforeRender = (_renderer, _scene, _camera, _geometry, object) => {
      const material = (object as T.Mesh).material as T.ShaderMaterial
      this.depth.uniforms.scaleFactor.value = material.uniforms.scaleFactor?.value ?? 1
      this.depth.uniformsNeedUpdate = true
    }
    this.camera.layers.set(layer)
    this.camera.position.copy(this.uniforms.shadowLight.value)
    this.camera.lookAt(0, 0, 0)
    this.inverse.copy(this.camera.quaternion).invert()
  }
  invalidate() {
    this.version = -1
  }
  update(renderer: T.WebGLRenderer, scene: T.Scene, eye: T.Vector3, version: number) {
    const u = this.uniforms
    u.shadowStrength.value = settings.enabled ? settings.strength : 0
    if (!u.shadowStrength.value) return
    u.shadowEye.value.copy(eye)
    // Move an integral number of texels in light space. Hysteresis avoids
    // repeated refreshes when the camera bobs across a cell boundary.
    const step = span / 8
    const local = this.local.copy(eye).applyQuaternion(this.inverse)
    if (version === this.version && local.distanceToSquared(this.center) < step * step) return
    this.center.copy(local).divideScalar(step).round().multiplyScalar(step)
    const c = this.camera
    c.position.copy(this.center)
    c.position.z += c.far / 2
    c.position.applyQuaternion(c.quaternion)
    c.updateMatrixWorld()
    u.lightVP.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse)
    const target = renderer.getRenderTarget(),
      override = scene.overrideMaterial
    try {
      scene.overrideMaterial = this.depth
      renderer.setRenderTarget(this.target)
      renderer.render(scene, c)
      u.cityDepth.value = this.target.depthTexture
      this.version = version
    } finally {
      scene.overrideMaterial = override
      renderer.setRenderTarget(target)
    }
  }
}

export const shadowShader = `
uniform highp sampler2DShadow cityDepth;
uniform mat4 lightVP;
uniform vec3 shadowEye,shadowLight;
uniform float shadowStrength;
float skyExposure(vec3 point,vec3 normal){
  const float spanM=${span.toFixed(5)};
  const float texel=1./${resolution.toFixed(1)};
  // Finish fading before the camera can reach the edge of the cached map.
  float weight=shadowStrength*(1.-smoothstep(.24,.37,distance(point,shadowEye)/spanM));
  if(weight<=0.) return 1.;
  float sun=dot(normal,shadowLight);
  if(sun<=0.) return 1.-.38*weight;
  // Offset the receiver normal beyond the bilinear comparison footprint.
  vec3 q=(lightVP*vec4(point+normal*((1.7-1.04*sun)*spanM*texel),1.)).xyz*.5+.5;
  vec2 d=vec2(.62,-.62)*texel;
  float light=.25*(texture(cityDepth,q+vec3(d.xx,0.))+texture(cityDepth,q+vec3(d.xy,0.))
                   +texture(cityDepth,q+vec3(d.yx,0.))+texture(cityDepth,q+vec3(d.yy,0.)));
  return 1.+weight*(light-.50);
}
`
