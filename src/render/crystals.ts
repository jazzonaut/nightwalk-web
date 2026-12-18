// Geometry and shader materials for the crystal pickups and beam prisms: platonic solids,
// their wireframe struts, glowing pickup shells, tinted glass lenses and additive halos.

import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

import { beacons, gameplay } from '../core/config.ts'

const V = T.Vector3,
  up = new V(0, 1, 0)

/** Radial segments of each strut tube. */
const STRUT_SIDES = 6

/**
 * Build a strut wireframe for `geometry`: one open tube of `radius` metres per visible edge,
 * merged into a single geometry. Coplanar triangle diagonals are excluded. Call once per solid.
 */
export function strutFrame(geometry: T.BufferGeometry, radius: number) {
  const edges = new T.EdgesGeometry(geometry)
  const ends = edges.getAttribute('position'),
    parts: T.BufferGeometry[] = []
  for (let i = 0; i < ends.count; i += 2) {
    const start = new V().fromBufferAttribute(ends, i),
      end = new V().fromBufferAttribute(ends, i + 1)
    const strut = new T.CylinderGeometry(
      radius,
      radius,
      start.distanceTo(end),
      STRUT_SIDES,
      1,
      true,
    )
    strut.applyQuaternion(
      new T.Quaternion().setFromUnitVectors(up, end.clone().sub(start).normalize()),
    )
    strut.translate(...start.lerp(end, 0.5).toArray())
    parts.push(strut)
  }
  edges.dispose()
  return mergeGeometries(parts)
}

/**
 * The five platonic solids (tetrahedron, cube, octahedron, dodecahedron, icosahedron), each
 * rotated so its first vertex points straight up. The cube side 2/sqrt(3) gives it the same
 * unit circumradius as the others.
 */
export function platonicSolids() {
  const side = 2 / Math.sqrt(3)
  return [
    new T.TetrahedronGeometry(),
    new T.BoxGeometry(side, side, side),
    new T.OctahedronGeometry(),
    new T.DodecahedronGeometry(),
    new T.IcosahedronGeometry(),
  ].map((geometry) => {
    const apex = new V().fromBufferAttribute(geometry.getAttribute('position'), 0).normalize()
    return geometry.applyQuaternion(new T.Quaternion().setFromUnitVectors(apex, up))
  })
}

/**
 * Rim-lit pickup shell for an instanced mesh. Instance colour carries state: red is opacity,
 * green is emission strength (0 to 1).
 */
export function pickupMaterial() {
  const collectibles = gameplay.collectibles
  return new T.ShaderMaterial({
    uniforms: {
      glow: { value: new T.Color(collectibles.glow_color) },
      strength: { value: collectibles.glow_intensity },
    },
    transparent: true,
    depthWrite: false,
    vertexShader: `varying vec3 N,E;
    varying vec2 state;
    void main(){
      mat4 view=modelViewMatrix*instanceMatrix;
      vec4 pos=view*vec4(position,1.);
      E=-pos.xyz;
      N=normalize(mat3(view)*normal);
      state=instanceColor.rg;
      gl_Position=projectionMatrix*pos;
    }`,
    fragmentShader: `uniform vec3 glow;
    uniform float strength;
    varying vec3 N,E;
    varying vec2 state;
    void main(){
      float rim=pow(max(0.,1.-abs(dot(normalize(N),normalize(E)))),3.);
      vec3 base=glow*(.9-.3*rim);
      vec3 emission=glow*strength*state.y*(.3+2.*rim);
      // Compress the rim for the browser bloom pass, keeping the dark wires legible.
      gl_FragColor=vec4(base*.15+emission/(1.65+1.18*strength*state.y*rim),state.x);
    }`,
  })
}

/**
 * A two-sided tinted shell, lit from the inside by the source or refracted beam (instance
 * colour). `pyramid` places the light at the solid's centre; otherwise the shader treats it as
 * the beam prism lens, lit from just behind its back face and brighter on the narrow sides.
 */
export function glassMaterial(tint: string, opacity: number, pyramid: boolean) {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    uniforms: { tint: { value: new T.Color(tint) }, opacity: { value: opacity } },
    vertexShader: `varying vec3 local,N,E,lightColor;
    void main(){
      mat4 view=modelViewMatrix*instanceMatrix;
      vec4 pos=view*vec4(position,1.);
      local=position;
      lightColor=instanceColor;
      N=normalize(mat3(view)*normal);
      E=-pos.xyz;
      gl_Position=projectionMatrix*pos;
    }`,
    fragmentShader: `uniform vec3 tint;
    uniform float opacity;
    varying vec3 local,N,E,lightColor;
    void main(){
      float rim=pow(1.-clamp(abs(dot(normalize(N),normalize(E))),0.,1.),3.);
      vec3 d=local-vec3(0.,0.,${pyramid ? '0.' : (-beacons.prism.length / 2 - 0.2).toFixed(4)});
      float falloff=1./(.35+dot(d,d));
      vec3 lit=tint*(.002+.035*rim)+lightColor*falloff*(.72+.28*abs(dot(normalize(N),normalize(E))));
      // Use stronger reflections on the narrow side faces of the lens.
      ${pyramid ? '' : 'lit*=1.+2.4*(1.-step(' + (beacons.prism.length * 0.499).toFixed(4) + ',abs(local.z)));'}
      gl_FragColor=vec4(lit,opacity);
    }`,
  })
}

/** Strut material in instance colour that keeps the far struts faintly visible through the glowing face. */
export function wireMaterial() {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `varying float alpha;
     varying vec3 colorWire;
     void main(){
       mat4 m=modelViewMatrix*instanceMatrix;
       vec4 pos=m*vec4(position,1.);
       float facing=dot(normalize(mat3(m)*position),normalize(-pos.xyz));
       alpha=mix(.57,.955,smoothstep(-.22,.14,facing));
       colorWire=instanceColor;
       gl_Position=projectionMatrix*pos;
     }`,
    fragmentShader: `varying float alpha;
     varying vec3 colorWire;
     void main(){gl_FragColor=vec4(colorWire,alpha);}`,
  })
}

/** Additive camera-facing glow disc; instance colour is the light power, matrix X scale its radius. */
export function haloMaterial() {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `varying vec2 disk;
      varying vec3 power;
      void main(){
        vec4 center=modelViewMatrix*instanceMatrix[3];
        center.xy+=position.xy*instanceMatrix[0].x;
        disk=position.xy*2.;
        power=instanceColor;
        gl_Position=projectionMatrix*center;
      }`,
    fragmentShader: `varying vec2 disk;
      varying vec3 power;
      void main(){
        float r=dot(disk,disk);
        gl_FragColor=vec4(power,exp(-6.*r)*(1.-smoothstep(.6,1.,r)));
      }`,
  })
}
