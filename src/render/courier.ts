// The delivery courier scooter loaded from a GLB: a detailed near mesh with
// spinning wheels and a vertex-coloured distant mesh, each one instanced batch.

import * as T from 'three'

import { roadTraffic } from '../core/config.ts'
import { Batch } from './batch.ts'
import courierUrl from './models/courier.glb?url'
import { shadowShader } from './shadows.ts'
import detailFadeShader from './shaders/detail-fade.glsl?raw'
import finishShader from './shaders/finish.glsl?raw'
import paintedPeople from './shaders/painted-people.glsl?raw'
import lampShader from './shaders/vehicle-lamps.glsl?raw'

/** Shared vertex shader; `DISTANT` selects the low-detail vertex-colour path. */
const vertexShader = `
#define RIGID_GRADE
attribute vec4 state;
#ifndef DISTANT
attribute vec4 tangent;
#endif
// GLB _AXLE holds hub height, longitudinal position and material ID.
// 0 body, 1 rubber, 2 rim, 3 rack, 4 headlight, 5 tail light, 6 indicator.
attribute vec3 _axle;
varying vec3 P,N;
varying vec3 local;
#ifdef DISTANT
varying vec3 albedo;
#else
varying vec3 U,B;
varying vec2 st;
#endif
flat out vec4 lamps;
void main(){
  local=position;
  lamps=vec4(state.xy,_axle.z,state.w);
  vec3 p=position,n=normal;
#ifdef DISTANT
  albedo=color.rgb;
#else
  st=uv;

  vec3 u=tangent.xyz;
  // A zero radius marks the static body. The axle height is the rolling radius.
  if(_axle.x>0.){
    float angle=state.z/_axle.x;
    mat2 spin=mat2(cos(angle),sin(angle),-sin(angle),cos(angle));
    p.yz=_axle.xy+spin*(p.yz-_axle.xy);
    n.yz=spin*n.yz;
    u.yz=spin*u.yz;
  }
  U=mat3(instanceMatrix)*u;
#endif
  P=(instanceMatrix*vec4(p,1.)).xyz;
  N=mat3(instanceMatrix)*n;
  #ifndef DISTANT
  B=cross(N,U)*tangent.w;
  #endif
  gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`

/**
 * Fragment shader. The near and distant meshes dither against each other using
 * `state.w` as the distant-mesh coverage (0 near only, 1 distant only), so the swap
 * never pops.
 */
const fragmentShader = `
uniform float motorTime;
uniform sampler2D paint, relief, finish;
varying vec3 N;
varying vec3 local;
#ifdef DISTANT
varying vec3 albedo;
#else
varying vec3 U,B;
varying vec2 st;
#endif
flat in vec4 lamps;
void main(){
  fadeDetail(${roadTraffic.fade_end.toFixed(2)});
  // Complementary masks share the same physical-eye distance in both passes.
  float threshold=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  float part=lamps.z;
#ifdef DISTANT
  if(threshold>=lamps.w)discard;
  vec3 col=albedo*ambientScale*(.24+.62*max(0.,normalize(N).y))*vec3(.72,.81,1.);
#else
  if(threshold<lamps.w)discard;
  vec3 base=texture2D(paint,st).rgb;
  vec3 n=normalize(mat3(U,B,N)*(texture2D(relief,st).xyz*2.-1.));
  vec2 surface=texture2D(finish,st).gb;
  if(part>0.){
    n=normalize(N);
    base=part==2.?vec3(.36,.38,.4):part==1.?vec3(.019):vec3(.065);
    surface=part==2.?vec2(.35,.78):vec2(.76,0.);
  }
  // The rider and scooter share the body material. Bound the jacket,
  // visor and trousers in the seated pose, clear of the box and fairing.
  float jacket=smoothstep(.58,.76,local.y)*(1.-smoothstep(.35,.45,abs(local.z-.04)));
  float leg=smoothstep(.25,.34,local.y)*smoothstep(.10,.14,abs(local.x))*
    (1.-smoothstep(.20,.30,abs(local.z-.12)));
  float rider=part==0.?max(jacket,leg):0.;
  float cloth=1.-smoothstep(1.04,1.13,local.y);
  float stroke=brushStroke(local);
  base*=1.+rider*cloth*(stroke-.5)*.27;
  n=normalize(mix(n,normalize(N),rider));
  surface=mix(surface,vec2(.88,0.),rider*cloth);
  vec3 v=normalize(cameraPosition-P);
  vec3 key=normalize(vec3(-.5,.7,.4));
  float light=.24+.62*max(0.,dot(n,key));
  float gloss=pow(max(0.,dot(n,normalize(v+key))),mix(80.,8.,surface.x));
  vec3 col=base*light*vec3(.72,.81,1.)*ambientScale;
  col+=gloss*mix(vec3(.06),base,surface.y)*.48;
  col*=skyExposure(P,normalize(N));
  col+=lampLight(n,v,base,surface.x,.5);
  col+=flashPower*flash*boltLight*base*.16;
  vec3 paintCoat=col+paintedRim(n,v,stroke*cloth);
  col=mix(finishSurface(col,n,v,faceMetres(local,normalize(N)),.1+.45*(1.-surface.x),1.),paintCoat,rider);
#endif
  // Lens centres and half extents in the shared courier rest mesh.
  float facing=clamp(dot(normalize(N),normalize(cameraPosition-P)),0.,1.);
  if(part==4.)col=projector(lamps.x<0.?vec3(.09):vec3(3.8,3.18,2.54),(local.xy-vec2(0.,.886))/.057,facing);
  if(part==5.)col=ribbedLens(vec3(1.7,.027,.01)*(lamps.x<0.?.06:lamps.x==1.?2.8:1.),(local.xy-vec2(0.,.54))/vec2(.0715,.0245),facing);
  if(part==6.){
    float phase=fract(motorTime*${roadTraffic.indicator_hz.toFixed(3)})-.3*abs(local.x);
    bool on=(lamps.y==-sign(local.x)||lamps.y==2.)&&phase>0.&&phase<.52;
    col=ribbedLens(vec3(2.9,.76,.14)*(on?.5+phase*2.:.022),(vec2(abs(local.x),local.y)-vec2(.105,.542))/vec2(.0215,.0145),facing);
  }
  gl_FragColor=vec4(fog(col),1.);
}`

/**
 * Load the courier GLB and return its `[near, distant]` batches, added to `scene`
 * with `capacity` instances each. The instanced `state` attribute is
 * (lamp mode: negative off, 1 braking; indicator side -1, 1 or 2 for hazards;
 * wheel roll distance in model metres; distant-mesh coverage 0-1).
 * `prepare` is awaited per batch, e.g. to precompile its shader.
 */
export async function loadCourier(
  scene: T.Scene,
  lighting: string,
  uniforms: Record<string, T.IUniform>,
  capacity: number,
  prepare: (mesh: T.Object3D) => Promise<unknown>,
) {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
  const asset = await new GLTFLoader().loadAsync(courierUrl)
  // Both meshes sample the near mesh's texture set.
  const { material: source } = asset.scene.getObjectByName('courier') as T.Mesh<
    T.BufferGeometry,
    T.MeshStandardMaterial
  >
  const batches = ['courier', 'distant'].map((name) => {
    const { geometry } = asset.scene.getObjectByName(name) as T.Mesh
    const distant = name === 'distant'
    if (!distant) geometry.computeTangents()
    geometry.computeBoundingSphere()
    geometry.setAttribute(
      'state',
      new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4),
    )
    const material = new T.ShaderMaterial({
      vertexColors: distant,
      defines: distant ? { DISTANT: 1 } : {},
      uniforms: {
        ...uniforms,
        paint: { value: source.map },
        relief: { value: source.normalMap },
        finish: { value: source.metalnessMap },
      },
      vertexShader,
      fragmentShader:
        lighting +
        shadowShader +
        finishShader +
        paintedPeople +
        lampShader +
        detailFadeShader +
        fragmentShader,
    })
    const batch = new Batch(scene, geometry, 1, capacity, material)
    batch.name = name
    return batch
  })

  for (const batch of batches) await prepare(batch)
  return batches
}
