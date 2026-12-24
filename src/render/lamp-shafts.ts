/** Volumetric light cones below the streetlamps, ray-marched per pixel. */

import * as T from 'three'

import { scenery, worldgen } from '../core/config.ts'

import { Batch } from './batch.ts'
import type { CameraVolumes } from './visibility.ts'

/** Width of each shaft's bounding box as a fraction of the lamp height. */
const shaftWidth = 0.81

/** Light volumes shared by the reflected scene and the depth-resolved main view. */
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
        uniforms: { ...uniforms, shaftDepth: { value: null }, clipShaft: { value: false } },
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        vertexShader: `
        uniform vec3 detailEye;
        uniform bool clipShaft;
        uniform float detailFadeStart,squareEnd,fogDensity,volumeDensity,volumeRange;
        varying vec3 local;
        flat out vec3 eye,center,size,tint;
        void main(){
          center=instanceMatrix[3].xyz;
          size=vec3(instanceMatrix[0].x,instanceMatrix[1].y,instanceMatrix[2].z);
          eye=(cameraPosition-center)/size;
          // Use exit faces in the resolved pass so the near plane can cross the box.
          bool inside=all(lessThanEqual(abs(eye),vec3(.5)));
          local=position;
          if(clipShaft||inside)local.x=-local.x;
          float d=distance(detailEye,center);
          // Extinguish scattered light on its return path through the street fog.
          float transmission=exp(-fogDensity*d-volumeDensity*min(d,volumeRange));
          tint=instanceColor*transmission*(1.-smoothstep(detailFadeStart*squareEnd,squareEnd,d));
          gl_Position=projectionMatrix*viewMatrix*vec4(center+size*local,1.);
        }`,
        fragmentShader: `
        uniform highp sampler3D mistVolume;
        uniform highp sampler2D shaftDepth;
        uniform bool clipShaft;
        uniform mat4 projectionMatrix;
        uniform float volumeDensity,lampShafts,time;
        uniform vec2 cityWind;
        varying vec3 local;
        flat in vec3 eye,center,size,tint;
        void main(){
          vec3 ray=normalize(local-eye);
          vec3 inv=mix(vec3(-1.),vec3(1.),step(vec3(0.),ray))/max(abs(ray),vec3(1e-6));
          vec3 entry=(-sign(inv)*.5-eye)*inv;
          vec3 exitAt=(sign(inv)*.5-eye)*inv;
          float start=max(0.,max(entry.x,max(entry.y,entry.z)));
          float end=min(exitAt.x,min(exitAt.y,exitAt.z));
          if(clipShaft){
            // Convert visible view depth to distance on the same local ray.
            // gl_FragCoord.w is the reciprocal view depth at the box exit.
            float z=texelFetch(shaftDepth,ivec2(gl_FragCoord.xy),0).r;
            float visible=projectionMatrix[3][2]/(2.*z-1.+projectionMatrix[2][2]);
            end=min(end,length(local-eye)*visible*gl_FragCoord.w);
          }
          if(end<=start)discard;
          // Resolve the narrow neck below the lamp even at oblique angles.
          const int steps=10;
          vec3 stepRay=ray*(end-start)/float(steps);
          vec3 p=eye+ray*start+stepRay*.5;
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

  /** Add the visible beam segments to the linear HDR buffer before bloom. */
  drawResolved(renderer: T.WebGLRenderer, camera: T.PerspectiveCamera, depth: T.DepthTexture) {
    const uniforms = (this.material as T.ShaderMaterial).uniforms
    const autoClear = renderer.autoClear
    renderer.autoClear = false
    uniforms.shaftDepth.value = depth
    uniforms.clipShaft.value = true
    try {
      renderer.render(this, camera)
    } finally {
      renderer.autoClear = autoClear
      uniforms.clipShaft.value = false
      uniforms.shaftDepth.value = null
    }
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
