// Pass the model's light sockets to the wall, street fitting and wet surface shaders.
import { owlLamps } from './models/night-owl.ts'
import spill from './shaders/night-owl.glsl?raw'

const { postX, postZ, lip, sconceY, wingX, step, pendantY, pendantZ } = owlLamps

/** Analytic falloff in metres for the paired Night Owl lamp rows. */
export const cafeShader =
  `
const vec3 sconce=vec3(${postX},${sconceY},${postZ + lip});
const vec2 pendantYZ=vec2(${pendantY},${pendantZ});
const float wingX=${wingX},pendantPitch=${step};
` + spill
