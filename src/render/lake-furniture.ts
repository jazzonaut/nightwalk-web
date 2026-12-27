// Rigid lake assemblies with grain, fasteners, enamel and frosted glass.
import * as T from 'three'
import { core } from '../core/config.ts'
import { Batch } from './batch.ts'
import fade from './shaders/detail-fade.glsl?raw'
import finish from './shaders/lake-furniture.glsl?raw'
import { StaticInstances } from './visibility.ts'

/** One shared box batch. Heights are relative to the pond's absolute water level. */
export class LakeFurniture extends Batch {
  readonly visibleParts: StaticInstances
  private spec: T.InstancedBufferAttribute
  level = 0
  finish = 0
  lampDistance = 0

  constructor(
    scene: T.Scene,
    atmosphere: string,
    uniforms: Record<string, T.IUniform>,
    capacity: number,
  ) {
    const geometry = new T.BoxGeometry()
    const spec = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
    geometry.setAttribute('spec', spec)
    super(
      scene,
      geometry,
      1,
      capacity,
      new T.ShaderMaterial({
        uniforms,
        defines: { RIGID_GRADE: 1, FITTING_GRADE: 1 },
        vertexShader: `
        attribute vec4 spec;
        varying vec3 P,face,tint,local;
        flat out vec3 dimensions;
        flat out vec3 surface;
        void main(){
          mat3 basis=mat3(instanceMatrix);
          dimensions=vec3(length(basis[0]),length(basis[1]),length(basis[2]));
          face=normalize(basis*normal);
          local=position;
          surface=vec3(spec.x,dot(instanceMatrix[3].xz,vec2(.372,1.77)),spec.w);
          tint=instanceColor;
          P=(instanceMatrix*vec4(position,1.)).xyz;
          gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
        }`,
        fragmentShader: atmosphere + fade + finish,
      }),
    )
    this.name = 'Lake bridges and garden fittings'
    this.spec = spec
    this.visibleParts = new StaticInstances(this, spec)
  }

  /** Stamp finish, fade radius in metres and the water datum on boxes and rails alike. */
  override putMatrix(matrix: T.Matrix4, color: T.Color) {
    if (this.count >= this.spec.count) throw RangeError('Lake furniture capacity exceeded')
    this.spec.setXYZW(
      this.count,
      this.finish,
      core.graphics.waterways.bridge_structure_end,
      this.level,
      this.lampDistance,
    )
    super.putMatrix(matrix, color)
  }
}
