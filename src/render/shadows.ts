/**
 * A cached orthographic shadow map of the static city, refreshed only when
 * the camera moves a whole step or the wall instances change, plus the GLSL
 * `skyExposure` lookup that every lit city surface shares.
 */

import * as T from 'three'

import { core, worldgen } from '../core/config.ts'
import type { StaticInstances } from './visibility.ts'

const settings = core.graphics.city_shadows
const { resolution, span_m: span } = settings

// Layer 1 is reserved for isolated lighting probes in the pavement checks.
const shadowLayer = 2

/** The map recentres after the eye moves this far in metres in light space. */
const refreshStep = span / 8

/** Add `mesh` to the shadow camera's layer. Use only for opaque, stationary instances. */
export function castCityShadow(mesh: T.Mesh) {
  mesh.layers.enable(shadowLayer)
}

/**
 * The shadow camera only sees opaque, stationary instances. Keep the normal
 * layer enabled for the main camera and the wet street reflection.
 */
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

  // Depth-only override. Copies each mesh's `scaleFactor` uniform so inflated
  // props cast the same silhouette they draw.
  private depth = new T.ShaderMaterial({
    colorWrite: false,
    side: T.DoubleSide,
    uniforms: { scaleFactor: { value: 1 } },
    vertexShader: `
      uniform float scaleFactor;
      void main(){
        vec4 p=vec4(position*scaleFactor,1.);
        #ifdef USE_INSTANCING
          p=instanceMatrix*p;
        #endif
        gl_Position=projectionMatrix*modelViewMatrix*p;
      }`,
    fragmentShader: 'void main(){gl_FragColor=vec4(0.);}',
  })

  private casters = new Map<T.InstancedMesh, StaticInstances>()
  private frustum = new T.Frustum()
  private projection = new T.Matrix4()

  // Snapped map centre and the eye, both in light space.
  private center = new T.Vector3()
  private local = new T.Vector3()

  // Rotation from world to light space.
  private inverse = new T.Quaternion()

  // Wall instance version the map was last rendered with.
  private version = -1

  /** Uniforms read by `shadowShader`. Spread these into a material's table. */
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
    this.camera.layers.set(shadowLayer)
    this.camera.position.copy(this.uniforms.shadowLight.value)
    this.camera.lookAt(0, 0, 0)
    this.inverse.copy(this.camera.quaternion).invert()
  }

  /** Register a shadow-only copy of a world-space batch before its first capture. */
  addCasters(scene: T.Scene, mesh: T.InstancedMesh, source: StaticInstances) {
    const shadow = new T.InstancedMesh(mesh.geometry, mesh.material, mesh.instanceMatrix.count)
    shadow.layers.set(shadowLayer)
    shadow.frustumCulled = false
    shadow.count = 0
    this.casters.set(shadow, source)
    scene.add(shadow)
  }

  /** Re-render on the next update, for example after a scenery or context change. */
  invalidate() {
    this.version = -1
  }

  /**
   * Re-render the map around `eye` when needed. `version` is the wall
   * instance matrix version, so a rebuilt skyline forces a refresh.
   */
  update(renderer: T.WebGLRenderer, scene: T.Scene, eye: T.Vector3, version: number) {
    const uniforms = this.uniforms
    uniforms.shadowStrength.value = settings.enabled ? settings.strength : 0
    if (!uniforms.shadowStrength.value) return
    uniforms.shadowEye.value.copy(eye)
    // Move an integral number of texels in light space. Hysteresis avoids
    // repeated refreshes when the camera bobs across a cell boundary.
    const local = this.local.copy(eye).applyQuaternion(this.inverse)
    if (
      version === this.version &&
      local.distanceToSquared(this.center) < refreshStep * refreshStep
    )
      return
    this.center.copy(local).divideScalar(refreshStep).round().multiplyScalar(refreshStep)
    const camera = this.camera
    camera.position.copy(this.center)
    camera.position.z += camera.far / 2
    camera.position.applyQuaternion(camera.quaternion)
    camera.updateMatrixWorld()
    uniforms.lightVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.project(renderer, scene, camera, this.target)
    uniforms.cityDepth.value = this.target.depthTexture
    this.version = version
  }

  /** Draw the same opaque casters from a moving light or the cached sky camera. */
  project(
    renderer: T.WebGLRenderer,
    scene: T.Scene,
    camera: T.Camera,
    target: T.WebGLRenderTarget,
  ) {
    camera.layers.set(shadowLayer)
    // Both the moving searchlight and the sky camera supply an updated view.
    // Never use the player's frustum or distance fades for these silhouettes.
    this.frustum.setFromProjectionMatrix(
      this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    )
    for (const [shadow, source] of this.casters) source.copyCasters(shadow, this.frustum)

    const previousTarget = renderer.getRenderTarget(),
      previousOverride = scene.overrideMaterial
    try {
      scene.overrideMaterial = this.depth
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
    } finally {
      scene.overrideMaterial = previousOverride
      renderer.setRenderTarget(previousTarget)
    }
  }
}

/**
 * GLSL `skyExposure(point, normal)`: 1 in open sky, darker in the city's
 * shadow and on faces turned from the light. Fades out before the map edge.
 */
export const shadowShader = `
uniform highp sampler2DShadow cityDepth;
uniform mat4 lightVP;
uniform vec3 shadowEye,shadowLight;
uniform float shadowStrength;
float skyExposure(vec3 point,vec3 normal){
  #ifdef NO_MIST_SHADOWS_OR_MIRROR
  return 1.;
  #else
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
  #endif
}
`
