// Stream one continuous shell per boulevard, then layer short-range furnishings and rolling stock.
import * as T from 'three'
import type { CameraVolumes } from './visibility.ts'
import { scenery, worldgen } from '../core/config.ts'
import type { WayBlock } from '../core/skyway-network.ts'
import { wayMesh } from './models/skyway-links.ts'
import { courtKit, type Court } from '../core/sky-courts.ts'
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

type Mesh = T.Mesh<T.BufferGeometry, T.ShaderMaterial>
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
      const guard = new T.Mesh(nose ?? bar, material)
      if (nose && sign < 0) guard.rotation.y = Math.PI
      const dir = platformSide(line, end, centre)
      gate.position.set(
        line.x - x,
        line.y + (end ? line.rise : 0),
        line.z - z + (end ? line.run : 0) + dir * (line.length / 2 + safetyBar.offset),
      )
      guard.position.z = sign * (line.length / this.cars.length / 2 - safetyBar.inset)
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

type District = { building: Mesh; bounds: T.Box3; detail?: ReturnType<SkyCourts['furnish']> }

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
  private roads = new Map<WayBlock, T.Mesh>()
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
      const mesh = new T.Mesh(wayMesh(b), this.main)
      mesh.position.set(b.x, 0, b.z)
      mesh.name = 'S30 · Elevated street'
      mesh.renderOrder = -1
      this.scene.add(mesh)
      this.roads.set(b, mesh)
    }
  }
  private through = new Map<SkyLink, Service>()
  private liners: T.BufferGeometry[] = []
  private gantry = linerGantry()
  private jetty = threshold(courtKit.lane)
  private live = new Map<Court, District>()
  private lifts = [observationCar(false), observationCar(true), observationCar(true, true)]
  private gates = [threshold(worldgen.moonport.car_width_m), threshold(courtKit.width)]
  private nose = tramNose(worldgen.moonport.car_width_m)
  private glazing: T.ShaderMaterial
  private panes = new Map<string, T.BoxGeometry>()
  private trim: T.ShaderMaterial
  private foliage: T.ShaderMaterial
  private steam: T.ShaderMaterial
  constructor(
    private scene: T.Scene,
    private main: T.ShaderMaterial,
    plants: T.ShaderMaterial,
  ) {
    this.trim = new T.ShaderMaterial({
      uniforms: { ...main.uniforms, riverEnd: { value: scenery.visibility.facade_end } },
      vertexShader: main.vertexShader,
      fragmentShader: main.fragmentShader,
    })
    this.glazing = new T.ShaderMaterial({
      uniforms: { ...this.trim.uniforms, carLength: { value: worldgen.moonport.car_length_m } },
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
      vertexShader: `
      varying vec3 P,local;
      void main(){
       local=position;
       P=(modelMatrix*vec4(position,1.)).xyz;
       gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
      }`,
      fragmentShader: paneFragment,
    })
    this.foliage = new T.ShaderMaterial({
      uniforms: { ...plants.uniforms, gardenEnd: { value: scenery.visibility.facade_end } },
      side: T.DoubleSide,
      vertexShader: plants.vertexShader,
      fragmentShader: plants.fragmentShader,
    })
    this.steam = new T.ShaderMaterial({
      uniforms: main.uniforms,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: airVertex,
      fragmentShader: airFragment,
    })
  }

  /** Build only when the full district envelope reaches the close range. Coordinates are local. */
  furnish(c: Court) {
    const shell = new PortShell(),
      garden = new PortGarden()
    const group = new T.Mesh(courtDetail(c, shell, garden), this.trim)
    const lights = shell.lights(this.trim)
    const leaves = new T.Mesh(garden.build(), this.foliage)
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
        this.trim,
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
        pane.setDrawRange(0, 12)
        this.panes.set(key, pane)
      }
      for (const car of service.cars) {
        const glass = new T.Mesh(pane, this.glazing)
        glass.position.y = 1.96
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
      dispose() {
        group.removeFromParent()
        for (const light of lights) light.dispose()
        leaves.geometry.dispose()
        group.geometry.dispose()
        mist.dispose()
        for (const car of cars[0].cars) car.geometry.dispose()
      },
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
        service = new Service(link.lines[0], link.z, this.scene, liner, this.jetty, this.trim)
        this.through.set(link, service)
      }
      service.move(time)
    }
  }

  /** Reject the entire hierarchy only when both cameras miss it.
   * A bounding sphere around a tall tower can enclose the eye a full block away.
   * Interdistrict cars have their own bounds independent of the two stations.
   */
  filter(view: CameraVolumes) {
    for (const site of this.live.values()) site.building.visible = view.intersectsBox(site.bounds)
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
        const building = new T.Mesh(courtShell(c), this.main)
        building.position.set(c.x, 0, c.z)
        building.name = 'S30 · ' + c.name
        building.renderOrder = -1
        this.scene.add(building)
        // Include both lift skirts below the kerb, guide rails and projecting signs.
        const extent = c.reach + courtKit.half + courtKit.depth + 2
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
      for (const { sign, bar, s } of site.detail.closures) {
        sign.visible = !!connection(links, c, s)
        bar.visible = !sign.visible
      }
      for (const car of site.detail.cars) car.move(time)
    }
  }
}
