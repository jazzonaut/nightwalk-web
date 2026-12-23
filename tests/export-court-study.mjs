// Stream the actual S30 shell to Blender. Binary blocks follow each JSON header.
import { courtsNear, winterGarden } from '../src/core/sky-courts.ts'
import { courtShell } from '../src/render/models/sky-courts.ts'
import { barrelGlass } from '../src/render/models/court-families.ts'

const [x = 0, z = 80] = process.argv.slice(2).map(Number)
const c = courtsNear(x, z, 1).find((site) => site.x === x && site.z === z)
if (!c) throw Error('Provide an existing court centre in world metres')
function mesh(name, geometry) {
  const { position, paint } = geometry.attributes
  const indices = Uint32Array.from(geometry.index.array)
  const finishes = new Uint8Array(indices.length / 3)
  for (let i = 0; i < finishes.length; i++) finishes[i] = paint ? paint.getW(indices[i * 3]) : 255
  process.stdout.write(
    JSON.stringify({
      name,
      vertices: position.count,
      faces: finishes.length,
      market: c.market,
      upper: c.upper,
      reach: c.reach,
    }) + '\n',
  )
  for (const array of [position.array, indices, finishes])
    process.stdout.write(Buffer.from(array.buffer, array.byteOffset, array.byteLength))
}
mesh(c.name, courtShell(c))
mesh(
  'Garden glazing',
  barrelGlass.clone().translate(winterGarden.x, c.upper + winterGarden.spring, 0),
)
