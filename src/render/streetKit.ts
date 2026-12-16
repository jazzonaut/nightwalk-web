import * as T from 'three'
import { Batch, uploadInstances } from './batch.ts'
import fade from './shaders/detail-fade.glsl?raw'
import { scenery } from '../core/config.ts'

export const V = T.Vector3
export const iron = new T.Color('#34374a'),
  wood = new T.Color('#694334'),
  concrete = new T.Color('#535467'),
  amber = new T.Color(1.7, 0.76, 0.24),
  teal = new T.Color(0.08, 0.78, 0.91)
export const signJazz = 1,
  signCafe = 2,
  signPier = 3,
  net = 4,
  runoff = 5
// A single shared material handles all opaque parts. Per-instance data
// selects a stencil, a perforated mesh or a rain stream.
export class StreetKit extends Batch {
  readonly details: T.InstancedBufferAttribute
  range = scenery.visibility.facade_end
  private transformPart = new T.Matrix4()
  constructor(
    scene: T.Scene,
    shared: string,
    uniforms: Record<string, T.IUniform>,
    capacity: number,
  ) {
    const geometry = new T.BoxGeometry()
    const details = new T.InstancedBufferAttribute(new Float32Array(capacity * 2), 2)
    geometry.setAttribute('spec', details)
    super(
      scene,
      geometry,
      1,
      capacity,
      new T.ShaderMaterial({
        uniforms,
        vertexShader: `
 uniform vec3 detailEye;
 attribute vec2 spec;
 varying vec3 P,tint,local;
 flat out vec2 tag;
 void main(){
 P=(instanceMatrix*vec4(position,1.)).xyz;
 tag=spec;local=position;
 tint=instanceColor*(.74+.22*normal.y+.12*normal.x);
 // Cull whole parts beyond their bounding sphere before rasterisation.
 vec3 delta=instanceMatrix[3].xyz-detailEye;
 float radius=.5*length(mat3(instanceMatrix)*vec3(1.));
 gl_Position=dot(delta,delta)>(spec.y+radius)*(spec.y+radius)?vec4(2.,2.,2.,1.):projectionMatrix*viewMatrix*vec4(P,1.);
 }`,
        fragmentShader:
          shared +
          fade +
          `
 uniform sampler2D lettering;
 uniform float waterFlow;
 varying vec3 tint,local;
 flat in vec2 tag;
 void main(){
 vec3 c=tint;
 if(tag.x>.5&&tag.x<3.5){
 vec2 st=vec2(.5+local.x*sign(local.z),.5+local.y);
 float ink=texture2D(lettering,vec2(st.x,(3.-tag.x+st.y)*.25)).r;
 c=c*(.035+ink*1.35);
 }else if(tag.x==4.){
 vec2 thread=fract(local.xy*vec2(80.,44.));
 if(min(thread.x,thread.y)>.28&&fract(dot(floor(gl_FragCoord.xy),vec2(.75488,.56984)))>.28)discard;
 c*=.5+.45*abs(cos(local.x*45.+local.y*3.));
 }else if(tag.x==5.){
 // Each filament breaks up at a different height as the water accelerates.
 float phase=P.x*83.+time*14.+P.y*(4.6+.46*P.y);
 float stream=.55+.3*sin(phase)+.15*sin(phase*2.7);
 if(waterFlow<.02||stream<.45-local.y*.51-waterFlow*.22)discard;
 c*=waterFlow*(.29+stream*stream);
 }
 fadeDetail(tag.y);
 gl_FragColor=vec4(fog(c),1.);
 }`,
      }),
    )
    this.details = details
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, c: T.Color, kind = 0) {
    if (this.count >= this.details.count) throw RangeError('Street scenery capacity exceeded')
    this.details.setXY(this.count, kind, this.range)
    this.transformPart.makeScale(w, h, d).setPosition(x, y, z)
    this.putMatrix(this.transformPart, c)
  }
  bar(a: T.Vector3, b: T.Vector3, r: number, c: T.Color) {
    if (this.count >= this.details.count) throw RangeError('Street scenery capacity exceeded')
    this.details.setXY(this.count, 0, this.range)
    this.link(a, b, r, c)
  }
  override flush() {
    super.flush()
    if (this.count) uploadInstances(this.details, this.count)
  }
}
