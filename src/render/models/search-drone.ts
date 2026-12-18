// Twin ducted fans, navigation lights and the articulated lamp above Blue Hour.
import * as T from 'three'
import { blacklist, blueHour } from '../../core/config.ts'
import type { SearchDrone } from '../../core/search-drone.ts'
import { glintMap } from '../textures/glint.ts'
import { Model } from '../night-models.ts'

const cfg = blueHour.drone
const steel = 0x374359
const ink = 0x0a1020
const brass = 0xaf6633
const ceramic = 0x9aaaba
const cyan = new T.Color(0.06, 2.2, 3.5)

// Two interrupted light guides sit under each duct. Leave a gap for the bearing struts.
function duct(m: Model, x: number) {
  const radius = cfg.fan_radius_m
  const rim = cfg.fan_rim_m
  for (const side of [-1, 1]) {
    const arc = new T.TorusGeometry(radius, rim, 8, 32, Math.PI * 0.84)
    arc.rotateZ((side * Math.PI) / 2 - Math.PI * 0.42).rotateX(Math.PI / 2)
    m.part(arc, ceramic, x, cfg.fan_y_m, 0)
    const strip = new T.TorusGeometry(radius, rim * 0.23, 6, 32, Math.PI * 0.72)
    strip.rotateZ((side * Math.PI) / 2 - Math.PI * 0.36).rotateX(Math.PI / 2)
    m.part(strip, cyan, x, cfg.fan_y_m - rim, 0)
  }
  for (let i = 0; i < 3; i++) {
    const a = (i * 2 * Math.PI) / 3
    m.rod(
      new v(x, 0.48, 0),
      new v(x + Math.sin(a) * radius, cfg.fan_y_m - rim, Math.cos(a) * radius),
      0.021,
      steel,
    )
  }
  m.drum(x, 0.45, 0, 0.085, 0.05, ink, 0.13)
  m.drum(x, 0.419, 0, 0.05, 0.012, cyan)
}

function turbine() {
  const rotor = new Model()
  const span = cfg.fan_radius_m - cfg.fan_rim_m
  for (let i = 0; i < 7; i++) {
    const blade = new T.BoxGeometry(span * 0.83, 0.016, span * 0.17)
    blade
      .rotateX(0.28)
      .translate(span * 0.55, 0, 0)
      .rotateY((i * 2 * Math.PI) / 7)
    rotor.part(blade, steel, 0, 0, 0)
  }
  return rotor.build()
}
const white = new T.Color(5, 9, 14)
const red = new T.Color(9, 0.12, 0.015)
const v = T.Vector3

function hull() {
  const m = new Model()
  m.ball(0, cfg.hull_y_m, 0, cfg.hull_rx_m, cfg.hull_ry_m, cfg.hull_rz_m, ink)
  // Faceted armour over a recessed thermal visor, with paired sensor lenses.
  m.part(new T.CylinderGeometry(0.68, 1, 0.29, 8).scale(0.54, 1, 0.79), ceramic, 0, 0.66, 0)
  m.box(0, 0.54, 0.71, 0.61, 0.16, 0.17, ink)
  for (let i = 0; i < 5; i++) m.box(0, 0.814, -0.42 + i * 0.094, 0.32, 0.018, 0.04, steel)
  for (const side of [-1, 1]) {
    m.ball(side * 0.165, 0.53, 0.798, 0.095, 0.065, 0.045, steel)
    m.ball(side * 0.165, 0.53, 0.83, 0.054, 0.048, 0.024, side < 0 ? red : cyan)
    m.box(side * 0.48, 0.5, 0.02, 0.12, 0.2, 0.82, brass)
    m.rod(new v(side * 0.33, 0.67, -0.42), new v(side * 0.44, 0.95, -0.77), 0.027, steel)
    m.box(side * 0.44, 0.95, -0.77, 0.063, 0.033, 0.085, red)
  }

  for (const side of [-1, 1]) {
    const x = side * cfg.fan_offset_m
    m.rod(new v(0, 0.5, -0.4), new v(x, 0.52, 0), 0.105, steel)
    m.rod(new v(0, 0.5, 0.4), new v(x, 0.52, 0), 0.105, steel)
    m.part(
      new T.TorusGeometry(cfg.fan_radius_m, cfg.fan_rim_m * 0.94, 6, 32).rotateX(Math.PI / 2),
      ink,
      x,
      cfg.fan_y_m,
      0,
    )
    duct(m, x)
    m.drum(x, 0.57, 0, 0.14, 0.21, brass)
    m.box(x, 0.6, 0.58, 0.21, 0.084, 0.108, side > 0 ? red : white)
    m.box(side * 0.36, 0.36, 0.19, 0.11, 0.46, 0.42, brass)
    m.rod(new v(side * 0.26, 0.44, -0.53), new v(side * 0.47, 0.12, -0.52), 0.04, steel)
    m.box(side * 0.47, 0.12, -0.34, 0.07, 0.07, 0.72, ink)
  }
  m.box(0, 0.59, -0.84, 0.42, 0.07, 0.05, red)
  return m.build()
}

function lens() {
  const lamp = new Model()
  lamp.rod(new v(0, 0, -cfg.lamp_length_m), new v(0, 0, -0.05), cfg.lamp_radius_m, ink)
  lamp.rod(new v(0, 0, -0.12), new v(0, 0, -0.04), 0.31, steel)
  lamp.part(new T.TorusGeometry(cfg.lamp_radius_m * 0.87, 0.024, 6, 32), cyan, 0, 0, -0.017)
  lamp.rod(new v(0, 0, -0.04), new v(0, 0, 0), cfg.lamp_radius_m * 0.68, white)
  for (let i = 0; i < 4; i++)
    lamp.part(new T.TorusGeometry(cfg.lamp_radius_m, 0.015, 5, 32), brass, 0, 0, -0.16 - i * 0.06)
  return lamp.build()
}

/** Reused model with local +Z aligned to the simulation's light axis. */
export class DroneView extends T.Group {
  private readonly halo = new T.Sprite(
    new T.SpriteMaterial({
      map: glintMap(),
      color: new T.Color(0.75, 1.65, 3.4),
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
      fog: false,
    }),
  )
  private readonly finish = new T.MeshBasicMaterial({ vertexColors: true })
  private readonly unpowered = new T.MeshMatcapMaterial({ color: 0x384052 })
  private readonly lamp: T.Mesh
  private readonly body: T.Mesh
  private readonly fans: T.Mesh[] = []
  private readonly aim = new v()
  constructor() {
    super()
    this.lamp = new T.Mesh(lens(), this.finish)
    this.body = new T.Mesh(hull(), this.finish)
    this.halo.scale.set(9, 4, 1)
    this.halo.position.z = 0.08
    this.lamp.add(this.halo)
    this.add(this.lamp, this.body)
    const rotor = turbine()
    const metal = new T.MeshBasicMaterial({ vertexColors: true })
    for (const side of [-1, 1]) {
      const fan = new T.Mesh(rotor, metal)
      fan.position.set(side * cfg.fan_offset_m, cfg.fan_y_m + 0.04, 0)
      this.fans.push(fan)
      this.body.add(fan)
    }
  }

  /** Place the emitting lens in world metres. Rotor phase follows simulated seconds. */
  update(drone: SearchDrone, time: number) {
    this.position.copy(drone.origin)
    this.body.rotation.y = Math.atan2(drone.direction.x, drone.direction.z)
    const fall = drone.fallSeconds
    const roll = fall * cfg.tumble_rad_s
    this.rotation.set(roll / 2, 0, roll)
    if (!drone.down) this.lamp.lookAt(this.aim.copy(this.position).add(drone.direction))
    this.lamp.material = this.body.material = drone.down ? this.unpowered : this.finish
    // Reuse the lens flare for a short electrical flash as the rotors lose power.
    const charge = Math.max(0, 1 - fall / blacklist.impact_s)
    this.halo.visible = charge > 0
    this.halo.material.opacity = charge
    if (drone.down) this.halo.material.color.setRGB(8, 2.5, 0.4)
    else this.halo.material.color.setRGB(0.75, 1.65, 3.4)
    const coast = Math.min(fall, blacklist.impact_s)
    const phase = 82 * (time - fall + coast * (1 - coast / (2 * blacklist.impact_s)))
    this.fans[0].rotation.y = phase
    this.fans[1].rotation.y = -phase
  }
}
