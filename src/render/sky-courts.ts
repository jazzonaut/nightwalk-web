// Stream one continuous shell per boulevard, then layer short-range furnishings and rolling stock.
import * as T from 'three'
import { barrelGlass } from './models/court-families.ts'
import { winterGarden, fanExtent } from '../core/sky-courts.ts'

import type { CameraVolumes } from './visibility.ts'
import { StaticSections } from './static-sections.ts'
import { scenery, worldgen } from '../core/config.ts'
import type { WayBlock } from '../core/skyway-network.ts'
import { wayMesh } from './models/skyway-links.ts'
import type { ObjectLights } from './object-lights.ts'
import { TeaVisitor, teaVisitorCount } from './tea-visitors.ts'
import shadowFragment from './shaders/tea-shadow.frag.glsl?raw'
import { teaBotany } from './models/tea-botany.ts'
import { teaDisplays, teaGarden, teaFixtures } from './models/tea-crescent.ts'
import { courtKit, teaBays, type Court } from '../core/sky-courts.ts'
import {
  floorX,
  carY,
  carProgress,
  openSide,
  platformSide,
  safetyBar,
  type PortLine,
} from '../core/port-transit.ts'
import {
  linerGantry,
  courtShell,
  observationCar,
  tramNose,
  threshold,
} from './models/sky-courts.ts'
import { courtDetail, stallKind } from './models/court-detail.ts'
import paneFragment from './shaders/court-glass.frag.glsl?raw'
import airVertex from './shaders/court-air.vert.glsl?raw'
import airFragment from './shaders/court-air.frag.glsl?raw'
import { portCar, portExpress } from './models/moonport.ts'
import { connection, type SkyLink } from '../core/sky-links.ts'
import { skyLiner } from './models/sky-liner.ts'
import { PortShell } from './models/moonport-fixtures.ts'
import { PortGarden } from './models/port-garden.ts'

const gardenGlass = new T.MeshBasicMaterial({
  color: 0x568b9b,
  transparent: true,
  opacity: 0.24,
  depthWrite: false,
  side: T.DoubleSide,
})
gardenGlass.onBeforeCompile = (shader) => {
  shader.vertexShader = '#define COURT_GRADE\n' + shader.vertexShader
}
// Glass and guard vertices keep the car origin, including on the moving street lifts.
const glassCentre = 1.96
const footPlane = new T.PlaneGeometry(1.8, 1.26).rotateX(-Math.PI / 2)
const visitor = new TeaVisitor(),
  footMatrix = new T.Matrix4()

type Mesh = T.Mesh<T.BufferGeometry, T.ShaderMaterial>
const guards = new WeakMap<T.BufferGeometry, Map<number, T.BufferGeometry>>()
function guardGeometry(bar: T.BufferGeometry, offset: number) {
  let pair = guards.get(bar)
  if (!pair) guards.set(bar, (pair = new Map()))
  let geometry = pair.get(offset)
  if (!geometry) pair.set(offset, (geometry = bar.clone().translate(0, 0, offset)))
  return geometry
}

// The same gate transforms work on a building-local platform and a world-space through service.
class Service {
  readonly cars: Mesh[]
  private bars: { gate: Mesh; guard: Mesh; sign: number }[] = []
  constructor(
    private line: PortLine,
    private centre: number,
    parent: T.Object3D,
    body: T.BufferGeometry,
    bar: T.BufferGeometry,
    material: T.ShaderMaterial,
    private x = 0,
    private z = 0,
    nose?: T.BufferGeometry,
    ends?: [T.BufferGeometry, T.BufferGeometry],
  ) {
    this.cars = (ends ? [ends[0], body, ends[1]] : [body]).map((geometry) => {
      const car = new T.Mesh(geometry, material)
      car.renderOrder = -1
      car.name = 'S30 · ' + line.kind
      parent.add(car)
      return car
    })
    for (const sign of [-1, 1]) {
      const end = sign === 1
      const gate = new T.Mesh(bar, material)
      const offset = sign * (line.length / this.cars.length / 2 - safetyBar.inset)
      const guard = new T.Mesh(nose ?? guardGeometry(bar, offset), material)
      if (nose && sign < 0) guard.rotation.y = Math.PI
      const dir = platformSide(line, end, centre)
      gate.position.set(
        line.x - x,
        line.y + (end ? line.rise : 0),
        line.z - z + (end ? line.run : 0) + dir * (line.length / 2 + safetyBar.offset),
      )
      if (nose) guard.position.z = offset
      this.cars[end ? this.cars.length - 1 : 0].add(guard)
      parent.add(gate)
      this.bars.push({ gate, guard, sign })
    }
  }

  move(time: number) {
    const l = this.line
    const t = carProgress(time + l.phase, l.ride)
    const d = l.length / this.cars.length
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i],
        offset = (i - (this.cars.length - 1) / 2) * d
      const a = floorX(l, t, offset - d / 2),
        b = floorX(l, t, offset + d / 2)
      car.position.set((a + b) / 2 - this.x, carY(l, t), l.z - this.z + t * l.run + offset)
      car.rotation.y = Math.atan2(b - a, d)
      car.scale.z = Math.hypot(b - a, d) / d
    }
    const open = openSide(l, t, this.centre)
    for (const { gate, guard, sign } of this.bars) {
      gate.visible = t !== (sign === 1 ? 1 : 0)
      guard.visible = open !== sign
    }
  }

  detach() {
    for (const car of this.cars) car.removeFromParent()
    for (const { gate } of this.bars) gate.removeFromParent()
  }
}

type District = {
  building: StaticSections
  bounds: T.Box3
  detail?: ReturnType<SkyCourts['furnish']>
}

function air(c: Court, shell: PortShell) {
  const geo = new T.BufferGeometry(),
    pts: number[] = [],
    kinds: number[] = []
  const puff = (kind: number, x: number, y: number, z: number, count: number) => {
    for (let i = 0; i < count; i++) {
      pts.push(x, y, z)
      kinds.push(kind)
    }
  }
  for (const side of [-1, 1]) {
    if (stallKind(c, side) % 2 === 0) puff(0, 1.37, c.market + 1.39, side * (c.reach + 3.97), 20)
    puff(1, -3 + side * 2.35, c.upper + 4.4, 0, 17)
  }
  for (const part of c.contacts) {
    if (part.role === 'teaBar')
      puff(0, -11.42, c.market + 1.39, (part.box.max.z + part.box.min.z) / 2 - c.z, 15)
    if (part.role !== 'counter') continue
    const z = (part.box.max.z + part.box.min.z) / 2 - c.z
    if ((Math.floor((z + 18) / 6) + c.seed) % 2 === 0)
      puff(0, -11.44, c.middle! + 1.39, z + 1.36, 16)
  }
  for (const lamps of shell.fittings.slice(1))
    for (const transform of lamps) {
      const m = transform.elements
      puff(2, m[12], m[13], m[14], 1)
    }
  geo.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
  geo.setAttribute('effect', new T.Float32BufferAttribute(kinds, 1))
  geo.computeBoundingSphere()
  geo.boundingSphere!.radius += 6
  return geo
}

/** Static and moving surfaces share the Moonport palette and the physical eye. */
export class SkyCourts {
  private approach: T.ShaderMaterial
  private roads = new Map<WayBlock, StaticSections>()
  private lastWays?: readonly WayBlock[]
  private streamRoads(ways: readonly WayBlock[]) {
    if (this.lastWays === ways) return
    this.lastWays = ways
    for (const [b, mesh] of this.roads) {
      if (ways.includes(b)) continue
      mesh.removeFromParent()
      mesh.geometry.dispose()
      this.roads.delete(b)
    }
    for (const b of ways) {
      if (this.roads.has(b)) continue
      const mesh = new StaticSections(wayMesh(b), this.approach, b.x, b.z)
      mesh.position.set(b.x, 0, b.z)
      mesh.name = 'S30 · Elevated street'
      mesh.renderOrder = -1
      this.scene.add(mesh)
      this.roads.set(b, mesh)
    }
  }
  private through = new Map<SkyLink, Service>()
  private carBounds = new T.Box3()
  private liners: T.BufferGeometry[] = []
  private gantry = linerGantry()
  private jetty = threshold(courtKit.lane)
  private live = new Map<Court, District>()
  private lifts = [observationCar(false), observationCar(true), observationCar(true, true)]
  private gates = [threshold(worldgen.moonport.car_width_m), threshold(courtKit.width)]
  private nose = tramNose(worldgen.moonport.car_width_m)
  private cabin: T.ShaderMaterial
  private glazing: T.ShaderMaterial
  private panes = new Map<string, T.BoxGeometry>()
  private trim: T.ShaderMaterial
  private foliage: T.ShaderMaterial
  private botanical?: T.ShaderMaterial
  private shadows: T.ShaderMaterial
  private steam: T.ShaderMaterial
  constructor(
    private scene: T.Scene,
    private main: T.ShaderMaterial,
    plants: T.ShaderMaterial,
  ) {
    // The Moonport also uses this palette at street grade. Keep its shader independent.
    this.approach = new T.ShaderMaterial({
      defines: { COURT_GRADE: 1, APPROACH_GRADE: 1 },
      uniforms: main.uniforms,
      vertexShader: main.vertexShader,
      fragmentShader: main.fragmentShader,
    })
    this.main = new T.ShaderMaterial({
      defines: { COURT_GRADE: 1 },
      uniforms: main.uniforms,
      vertexShader: main.vertexShader,
      fragmentShader: main.fragmentShader,
    })
    this.trim = new T.ShaderMaterial({
      defines: { COURT_GRADE: 1 },
      uniforms: { ...main.uniforms, riverEnd: { value: scenery.visibility.facade_end } },
      vertexShader: main.vertexShader,
      fragmentShader: main.fragmentShader,
    })
    this.cabin = new T.ShaderMaterial({
      defines: { COURT_GRADE: 1, CABIN_GRADE: 1 },
      uniforms: this.trim.uniforms,
      vertexShader: main.vertexShader,
      fragmentShader: main.fragmentShader,
    })
    this.glazing = new T.ShaderMaterial({
      defines: { COURT_GRADE: 1, CABIN_GRADE: 1 },
      uniforms: { ...this.trim.uniforms, carLength: { value: worldgen.moonport.car_length_m } },
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
      vertexShader: `
      varying vec3 P,local;
      void main(){
       local=position-vec3(0.,${glassCentre},0.);
       P=(modelMatrix*vec4(position,1.)).xyz;
       gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
      }`,
      fragmentShader: paneFragment,
    })
    this.foliage = new T.ShaderMaterial({
      defines: { COURT_GRADE: 1 },
      uniforms: { ...plants.uniforms, gardenEnd: { value: scenery.visibility.facade_end } },
      side: T.DoubleSide,
      vertexShader: plants.vertexShader,
      fragmentShader: plants.fragmentShader,
    })
    this.shadows = new T.ShaderMaterial({
      defines: { COURT_GRADE: 1 },
      uniforms: { detailEye: main.uniforms.detailEye, endDistance: { value: 0 } },
      vertexShader: `
       varying vec3 P;
       varying vec2 offset;
       void main(){
         offset=uv*2.-1.;
         vec4 world=modelMatrix*instanceMatrix*vec4(position,1.);
         P=world.xyz;
         gl_Position=projectionMatrix*viewMatrix*world;
       }`,
      fragmentShader: shadowFragment,
      transparent: true,
      depthWrite: false,
    })
    this.steam = new T.ShaderMaterial({
      defines: { COURT_GRADE: 1 },
      uniforms: main.uniforms,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: airVertex,
      fragmentShader: airFragment,
    })
  }

  private teaFoliage() {
    if (!this.botanical) {
      const map = new T.TextureLoader().load(
        new URL('./textures/tea-garden.png', import.meta.url).href,
      )
      map.premultiplyAlpha = true
      this.botanical = new T.ShaderMaterial({
        uniforms: { ...this.foliage.uniforms, gardenMap: { value: map } },
        defines: { GARDEN_COLUMNS: 4, COURT_GRADE: 1 },
        side: T.DoubleSide,
        vertexShader: this.foliage.vertexShader,
        fragmentShader: this.foliage.fragmentShader,
      })
    }
    return this.botanical
  }

  /** Build only when the full district envelope reaches the close range. Coordinates are local. */
  furnish(c: Court) {
    const shell = new PortShell(),
      garden = new PortGarden()
    const group = new StaticSections(courtDetail(c, shell, garden), this.trim, c.x, c.z)
    const lights = shell.lights(this.trim)
    const leaves = new T.Mesh(garden.build(), this.foliage)
    const flowers = teaBays(c) ? new T.Mesh(teaGarden(c), this.teaFoliage()) : undefined
    const fittings = flowers ? [...teaBotany(c, this.trim), teaFixtures(c, this.trim)] : []
    if (fittings.length) group.add(...fittings)
    const displays = flowers && teaDisplays(c, this.trim)
    if (flowers && displays) group.add(flowers, displays)
    const spill: T.Vector3[] = []
    const shadows = flowers && new T.InstancedMesh(footPlane, this.shadows, teaVisitorCount(c))
    if (shadows) {
      for (const row of shell.fittings[2]) {
        const p = new T.Vector3().setFromMatrixPosition(row)
        if (Math.abs(p.z) < (teaBays(c) * courtKit.teaBay) / 2 && Math.abs(p.y - c.market) < 4)
          spill.push(p.add(new T.Vector3(c.x, 0, c.z)))
      }
      // Positions change every tick. Use the existing district visibility test.
      shadows.frustumCulled = false
      group.add(shadows)
    }
    const mist = air(c, shell)
    const plume = new T.Points(mist, this.steam)
    group.add(...lights, leaves, plume)
    const closures = [-1, 1].map((s) => {
      const bar = new T.Mesh(this.jetty, this.trim)
      bar.position.set(courtKit.walk, c.upper, s * (c.reach + courtKit.half))
      group.add(bar)
      const sign = new T.Mesh(this.gantry, this.trim)
      sign.position.copy(bar.position)
      if (s < 0) sign.rotation.y = Math.PI
      group.add(sign)
      return { sign, bar, s }
    })
    const cars = c.lines.map((l) => {
      const index = l.width ? 1 : 0
      const model = !l.width
        ? l.kind === 'Comet'
          ? portCar(c, false, true)
          : portExpress(c, 0)
        : this.lifts[l.run ? 2 : l.kind !== 'Street lift' ? 1 : 0]
      const service = new Service(
        l,
        c.z,
        group,
        model,
        this.gates[index],
        this.cabin,
        c.x,
        c.z,
        l.width ? undefined : this.nose,
        l.kind === 'Night tram' ? [portExpress(c, -1), portExpress(c, 1)] : undefined,
      )
      const key = l.kind
      let pane = this.panes.get(key)
      if (!pane) {
        pane = new T.BoxGeometry(
          l.width ? l.width - 0.1 : worldgen.moonport.car_width_m - 0.29,
          2.06,
          l.length / service.cars.length - 0.38,
        )
        // The two X faces only. Leave both boarding doors completely clear.
        pane.translate(0, glassCentre, 0)
        pane.setDrawRange(0, 12)
        this.panes.set(key, pane)
      }
      for (const car of service.cars) {
        const glass = new T.Mesh(pane, this.glazing)
        car.add(glass)
      }
      return service
    })
    group.traverse((o) => {
      if (o !== plume) o.renderOrder = -1
    })
    return {
      group,
      cars,
      closures,
      spill,
      shadows,
      dispose() {
        group.removeFromParent()
        for (const light of lights) light.dispose()
        shadows?.dispose()
        for (const mesh of fittings) mesh.dispose()
        displays?.dispose()
        flowers?.geometry.dispose()
        leaves.geometry.dispose()
        group.geometry.dispose()
        mist.dispose()
        for (const car of cars[0].cars) car.geometry.dispose()
      },
    }
  }

  /** Offer pendant centres to the city's nearest-four display light pool in world metres. */
  marketLights(pool: ObjectLights, tint: T.Color) {
    for (const site of this.live.values()) {
      if (!site.detail) continue
      for (const p of site.detail.spill)
        pool.add(p, tint, 9 * scenery.street.shop_spill, courtKit.teaBay)
    }
  }

  private serve(links: readonly SkyLink[], time: number) {
    for (const [link, service] of this.through) {
      if (links.includes(link)) continue
      service.detach()
      this.through.delete(link)
    }
    for (const link of links) {
      let service = this.through.get(link)
      if (!service) {
        const style = link.seed % 3
        const liner = (this.liners[style] ??= skyLiner(style))
        service = new Service(link.lines[0], link.z, this.scene, liner, this.jetty, this.cabin)
        this.through.set(link, service)
      }
      service.move(time)
    }
  }

  /** Reject the entire hierarchy only when both cameras miss it.
   * A bounding sphere around a tall tower can enclose the eye a full block away.
   * Interdistrict cars have their own bounds independent of the two stations.
   */
  filter(view: CameraVolumes, eye: T.Vector3) {
    for (const road of this.roads.values()) road.filter(view, eye)
    // Through cars move in world space. Keep child guards independent of
    // the hull's visibility and use the same end distance as its material.
    for (const service of this.through.values()) {
      for (const car of service.cars) {
        if (!car.geometry.boundingBox) car.geometry.computeBoundingBox()
        car.updateMatrix()
        const bounds = this.carBounds.copy(car.geometry.boundingBox!).applyMatrix4(car.matrix)
        if (
          bounds.distanceToPoint(eye) <= car.material.uniforms.riverEnd.value &&
          view.intersectsBox(bounds)
        )
          car.layers.enable(0)
        else car.layers.disable(0)
      }
    }
    for (const site of this.live.values()) {
      site.building.visible = view.intersectsBox(site.bounds)
      if (!site.building.visible) continue
      site.building.filter(view, eye)
      if (site.detail?.group.visible) site.detail.group.filter(view, eye)
    }
  }

  /** Animate on simulation seconds. Fully faded batches are released beyond the hysteresis band. */
  update(
    ways: readonly WayBlock[],
    active: readonly Court[],
    links: readonly SkyLink[],
    eye: T.Vector3,
    time: number,
  ) {
    const near = scenery.visibility.facade_end
    this.shadows.uniforms.endDistance.value = Math.min(
      scenery.visibility.model_end,
      scenery.blocks.activity_range,
    )
    this.trim.uniforms.riverEnd.value = near
    this.foliage.uniforms.gardenEnd.value = near
    this.streamRoads(ways)
    this.serve(links, time)
    for (const [c, site] of this.live)
      if (!active.includes(c)) {
        site.detail?.dispose()
        site.building.removeFromParent()
        site.building.geometry.dispose()
        this.live.delete(c)
      }
    for (const c of active) {
      let site = this.live.get(c)
      if (!site) {
        const building = new StaticSections(courtShell(c), this.main, c.x, c.z)
        building.position.set(c.x, 0, c.z)
        const barrel = new T.Mesh(barrelGlass, gardenGlass)
        barrel.position.set(winterGarden.x, c.upper + winterGarden.spring, 0)
        building.add(barrel)
        building.name = 'S30 · ' + c.name
        building.renderOrder = -1
        this.scene.add(building)
        // Include both lift skirts below the kerb, guide rails and projecting signs.
        const extent = fanExtent(c)
        const bounds = new T.Box3(
          new T.Vector3(c.x - 15, -1, c.z - extent),
          new T.Vector3(c.x + 15, c.top + 1, c.z + extent),
        )
        this.live.set(c, (site = { building, bounds }))
      }
      const d = site.bounds.distanceToPoint(eye)
      if (d > near) {
        if (site.detail && d > near + scenery.visibility.architecture_step) {
          site.detail.dispose()
          site.detail = undefined
        }
        if (site.detail) site.detail.group.visible = false
        continue
      }
      if (!site.detail) {
        site.detail = this.furnish(c)
        site.building.add(site.detail.group)
      }
      site.detail.group.visible = true
      const { shadows } = site.detail
      if (shadows) {
        for (let i = 0; i < shadows.count; i++) {
          visitor.sample(c, i, time)
          shadows.setMatrixAt(i, footMatrix.makeTranslation(visitor.x, c.market + 0.008, visitor.z))
        }
        shadows.instanceMatrix.needsUpdate = true
      }
      for (const { sign, bar, s } of site.detail.closures) {
        sign.visible = !!connection(links, c, s)
        bar.visible = !sign.visible
      }
      for (const car of site.detail.cars) car.move(time)
    }
  }
}
