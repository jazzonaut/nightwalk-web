/** Water falling from gutter spouts in the rain, as GPU-animated drops. */

import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

import { core } from '../core/config.ts'

import { uploadInstances } from './batch.ts'

/** Drops per spout. Each is one four-vertex quad in the merged geometry. */
const drops = 32

/**
 * One instance per spout. The indexed planes share a four-vertex layout.
 * Each drop carries its launch phase through free fall and the rebound.
 * Instance matrix [0].x is the fall height and [1].y the fade end, in metres.
 */
export class Runoff extends T.InstancedMesh {
  constructor(parent: T.Object3D, uniforms: Record<string, T.IUniform>, capacity: number) {
    const quad = new T.PlaneGeometry()
    super(
      mergeGeometries(Array(drops).fill(quad)),
      new T.ShaderMaterial({
        uniforms: {
          ...uniforms,
          drift: { value: new T.Vector2(core.weather.wind_x, core.weather.wind_z) },
        },
        transparent: true,
        depthWrite: false,
        vertexShader: `
      uniform vec3 detailEye;
      uniform vec2 drift;
      uniform float waterFlow,time,detailFadeStart;
      varying vec2 q;
      varying float alpha;
      // Terrestrial gravity in metres per second squared.
      const float g=9.81;
      float randomDrop(float x){return fract(sin(x)*43758.5453);}
      void main(){
        vec3 origin=instanceMatrix[3].xyz;
        float h=instanceMatrix[0].x,end=instanceMatrix[1].y;
        gl_Position=vec4(2.,2.,2.,1.);
        if(waterFlow<=.001 || distance(origin,detailEye)>end+h+1.+length(drift)*(.044*h/g))return;
        float id=float(gl_VertexID/4);
        float seed=dot(origin,vec3(3.31,.82,1.77));
        float lane=randomDrop(seed+id*13.);
        float fall=sqrt(2.*h/g);
        float rebound=.14+.12*lane;
        float cycle=fall+rebound;
        float clock=time/cycle+randomDrop(seed+id);
        float age=fract(clock)*cycle;
        float launch=time-age;
        float pulse=.67+.33*sin(launch*4.+seed+sin(launch*2.4));
        float key=floor(clock)+id*31.+seed;
        float flow=waterFlow*pulse;
        if(randomDrop(key+1.)>sqrt(flow))return;
        float angle=randomDrop(key+2.)*6.2831853;
        vec2 dir=vec2(cos(angle),sin(angle));
        float t=min(fall,age),s=max(0.,age-fall);
        vec3 p=origin;
        p.y+=.5*g*(s*(rebound-s)-t*t);
        p.xz+=dir*(.012+.024*lane+.055*t*t+s*.81)+drift*(.022*t*t);
        float d=distance(p,detailEye);
        alpha=(1.-smoothstep(end*detailFadeStart,end,d))*smoothstep(.0,.035,age)*(1.-smoothstep(.5,1.,s/rebound));
        alpha*=sqrt(flow)*(.57+.54*lane);
        if(alpha<.002)return;
        vec4 v=viewMatrix*vec4(p,1.);
        vec3 velocity=s>0.?vec3(dir.x*.81,g*(.5*rebound-s),dir.y*.81):vec3(0.,-g*t,0.);
        vec2 speed=(mat3(viewMatrix)*velocity).xy;
        vec2 axis=normalize(speed+vec2(.00001,0.));
        float width=(.014+.018*lane)*(s>0.?.69:1.);
        q=position.xy*2.;
        v.xy+=position.y*axis*(width+length(speed)*.016)+position.x*vec2(axis.y,-axis.x)*width;
        gl_Position=projectionMatrix*v;
      }`,
        fragmentShader: `
      varying vec2 q;
      varying float alpha;
      void main(){
        float r=dot(q,q);
        float bead=1.-smoothstep(.04,1.,r);
        vec3 c=mix(vec3(.13,.28,.42),vec3(1.14,1.38,1.65),bead);
        gl_FragColor=vec4(c,alpha*bead);
      }`,
      }),
      capacity,
    )
    this.name = 'Gutter drops'
    this.frustumCulled = false
    this.count = 0
    parent.add(this)
  }

  /** Upload the spouts written this frame and hide the mesh when there are none. */
  flush() {
    this.visible = this.count > 0
    uploadInstances(this.instanceMatrix, this.count)
  }
}
