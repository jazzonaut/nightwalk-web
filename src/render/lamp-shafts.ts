/** Volumetric light cones below the streetlamps, ray-marched per pixel. */

import * as T from 'three'

import { scenery, worldgen } from '../core/config.ts'

import { Batch } from './batch.ts'
import type { CameraVolumes } from './visibility.ts'

/** Width of each shaft's bounding box as a fraction of the lamp height. */
const shaftWidth = 0.81

// The box only bounds the pixels to shade. Integrate the widening beam
// along each viewing ray in lamp-local space, including views from below.
export class LampShafts extends Batch {
  private bounds = new T.Sphere()
  private size = new T.Vector3()
  private amber = new T.Color(worldgen.street_lights.light_color)

  constructor(scene: T.Scene, uniforms: Record<string, T.IUniform>) {
    super(
      scene,
      new T.BoxGeometry(),
      1,
      2048,
      new T.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        vertexShader: `
        uniform vec3 detailEye;
        uniform float detailFadeStart,squareEnd,fogDensity,volumeDensity,volumeRange;
        varying vec3 local;
        flat out vec3 eye,center,size,tint;
        void main(){
          center=instanceMatrix[3].xyz;
          size=vec3(instanceMatrix[0].x,instanceMatrix[1].y,instanceMatrix[2].z);
          eye=(cameraPosition-center)/size;
          // The ray starts on an entry face when outside and ends on an
          // exit face when inside. Reflect the symmetric box in local X to
          // reverse winding inside, so hardware culling keeps the right face.
          bool inside=all(lessThanEqual(abs(eye),vec3(.5)));
          local=position;
          if(inside)local.x=-local.x;
          float d=distance(detailEye,center);
          // Extinguish scattered light on its return path through the street fog.
          float transmission=exp(-fogDensity*d-volumeDensity*min(d,volumeRange));
          tint=instanceColor*transmission*(1.-smoothstep(detailFadeStart*squareEnd,squareEnd,d));
          gl_Position=projectionMatrix*viewMatrix*vec4(center+size*local,1.);
        }`,
        fragmentShader: `
        uniform highp sampler3D mistVolume;
        uniform float volumeDensity,lampShafts,time;
        uniform vec2 cityWind;
        varying vec3 local;
        flat in vec3 eye,center,size,tint;
        void main(){
          bool inside=all(lessThanEqual(abs(eye),vec3(.5)));
          vec3 ray=normalize(local-eye);
          vec3 inv=sign(ray+1e-8)/max(abs(ray),vec3(1e-6));
          vec3 end=(sign(inv)*.5-eye)*inv;
          float span=min(end.x,min(end.y,end.z))-(inside?0.:length(local-eye));
          // Resolve the narrow neck below the lamp even at oblique angles.
          const int steps=10;
          vec3 stepRay=ray*max(span,0.)/float(steps);
          vec3 p=(inside?eye:local)+stepRay*.5;
          float depth=0.;
          for(int i=0;i<steps;i++){
            float h=.5-p.y;
            float radius=.104+.384*h;
            float edge=max(0.,1.-dot(p.xz,p.xz)/(radius*radius));
            depth+=edge*edge*edge*(1.-h*.94)*smoothstep(.0,.09,h);
            p+=stepRay;
          }
          if(depth==0.){
            gl_FragColor=vec4(0.,0.,0.,1.);
            return;
          }
          vec3 mid=center+size*(p-.5*float(steps+1)*stepRay);
          mid.xz-=cityWind*time*.21;
          float drift=textureLod(mistVolume,mid*.061,1.).r;
          float density=depth*length(stepRay*size)*volumeDensity*lampShafts;
          gl_FragColor=vec4(tint*density*(3.8+drift*6.2),1.);
        }`,
      }),
    )
    this.name = 'Light shafts'
  }

  /** One box per visible lamp head in `lamps`, from the ground up to the lamp. */
  update(eye: T.Vector3, lamps: T.Vector3[], view: CameraVolumes) {
    this.count = 0
    const end = scenery.visibility.facade_end
    if (scenery.street.lamp_shafts > 0)
      for (const lamp of lamps) {
        const bounds = this.bounds
        this.size.set(shaftWidth * lamp.y, lamp.y, shaftWidth * lamp.y)
        bounds.center.copy(lamp).y *= 0.5
        bounds.radius = this.size.length() * 0.5
        if (bounds.center.distanceToSquared(eye) < end * end && view.intersects(bounds))
          this.put(bounds.center, this.size, this.amber)
      }
    this.flush()
  }
}
