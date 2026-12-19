// Pooled patrol markings, uniformed responders and a rotorcraft with an articulated lamp.
import * as T from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { police as cfg, roadTraffic, tools } from '../../core/config.ts'
import type { PoliceResponse } from '../../core/police-response.ts'
import { beamSlope } from '../../core/search-drone.ts'
import { terraceActor } from './terrace-actor.ts'
import { glintMap } from '../textures/glint.ts'
import { Model } from '../night-models.ts'

const navy = 0x12213a,
  metal = 0x516583,
  white = 0xbfd9ed
const red = new T.Color(6, 0.02, 0.015),
  blue = new T.Color(0.018, 0.44, 6)
const V = T.Vector3
const down = new V(0, -1, 0)

function body(model: Model) {
  return new T.Mesh(model.build(), new T.MeshBasicMaterial({ vertexColors: true }))
}

function beacon(color: T.Color, span: number) {
  const light = new T.Sprite(
    new T.SpriteMaterial({
      map: glintMap(),
      color,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  )
  light.scale.setScalar(span)
  return light
}

function insignia() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 128
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#d5e5ee'
  ctx.fillRect(0, 0, 512, 128)
  ctx.fillStyle = '#13304c'
  ctx.font = '900 84px sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('POLICE', 256, 90)
  for (let i = 0; i < 32; i++) ctx.fillRect(i * 16, i % 2 ? 112 : 0, 16, 16)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  return new T.Mesh(new T.PlaneGeometry(1.58, 0.395), new T.MeshBasicMaterial({ map }))
}

// Metre-scale vest attached to the patrol rig's upper spine, below the neck joint.
function vest(badge: ReturnType<typeof insignia>) {
  const m = new Model()
  m.box(0, -0.095, 0, 0.407, 0.315, 0.31, navy)
  for (const side of [-1, 1]) {
    m.box(side * 0.143, 0.018, 0, 0.065, 0.14, 0.28, navy)
    m.box(0, -0.19, side * 0.157, 0.4, 0.018, 0.012, white)
  }
  const root = body(m)
  for (const side of [-1, 1]) {
    const label = badge.clone()
    label.position.set(0, -0.064, side * 0.16)
    label.rotation.y = side < 0 ? Math.PI : 0
    label.scale.setScalar(0.2)
    root.add(label)
  }
  return root
}

function cruiser(badge: ReturnType<typeof insignia>) {
  const [length, width, height] = roadTraffic.fleet.coupe
  const m = new Model()
  m.box(0, height, 0, 1.54, 0.12, 0.36, navy)
  for (const side of [-1, 1]) {
    m.box(side * 0.45, height + 0.09, 0, 0.65, 0.12, 0.29, side < 0 ? red : blue)
    m.box(side * 0.47, 0.48, length / 2, 0.075, 0.61, 0.1, metal)
    m.box((side * width) / 2, 0.42, 0, 0.04, 0.045, 1.9, white)
  }
  m.box(0, 0.54, length / 2, 1.32, 0.065, 0.105, navy)
  const root = body(m)
  const signs = badge.material.clone()
  signs.transparent = root.material.transparent = true
  for (const side of [-1, 1]) {
    const door = badge.clone()
    door.material = signs
    door.position.set(side * (width / 2 + 0.01), 0.68, 0)
    door.rotation.y = (side * Math.PI) / 2
    root.add(door)
  }
  const lamps = [beacon(red, 5), beacon(blue, 5)]
  lamps[0].position.set(-0.48, height + 0.19, 0)
  lamps[1].position.set(0.48, height + 0.19, 0)
  root.add(...lamps)
  return { root, lamps, signs }
}

function aircraft(badge: ReturnType<typeof insignia>) {
  const m = new Model()
  m.ball(0, 0, 0, 1.32, 1.34, 2.67, navy)
  m.ball(0, 0.15, 1.18, 1.24, 1.1, 1.61, 0x305570)
  m.rod(new V(0, 1.26, 0.91), new V(0, 0, 2.79), 0.055, metal)
  m.ball(0, 1, -0.45, 0.92, 0.52, 1.48, metal)
  m.rod(new V(0, 0, -1.65), new V(0, 0.62, -7.3), 0.25, navy)
  m.box(0, 0.95, -7.15, 0.13, 2.34, 0.69, white)
  m.box(0, 0.52, -5.77, 2.35, 0.1, 0.57, metal)
  m.drum(0, 1.56, 0, 0.13, 0.7, metal)
  m.drum(0, 1.96, 0, 0.34, 0.18, white)
  m.ball(0, -1.25, 0, 0.34, 0.35, 0.34, white)
  for (const side of [-1, 1]) {
    m.box(side * 1.24, 0, -0.28, 0.19, 1.45, 1.58, navy)
    m.box(side * 1.35, 0.35, -0.28, 0.04, 0.63, 1.38, 0x345371)
    m.box(side * 1.36, -0.56, -0.28, 0.035, 0.06, 1.52, white)
    m.ball(side * 1.34, 0.74, -0.77, 0.11, 0.11, 0.11, side < 0 ? red : blue)
    for (const z of [-1, 1])
      m.rod(new V(side * 0.65, -0.85, z), new V(side * 1.36, -1.65, z), 0.075, metal)
    m.rod(new V(side * 1.36, -1.65, -2), new V(side * 1.36, -1.65, 1.95), 0.09, white)
    m.rod(new V(side * 1.36, -1.65, 1.95), new V(side * 1.36, -1.32, 2.41), 0.09, white)
  }
  const root = body(m)
  for (const side of [-1, 1]) {
    const door = badge.clone()
    door.position.set(side * 1.37, -0.24, -0.28)
    door.rotation.y = (side * Math.PI) / 2
    root.add(door)
  }
  const blades = new Model()
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2
    blades.part(
      new T.BoxGeometry(0.27, 0.043, 5.86).translate(0, 0, 3.09).rotateY(angle),
      metal,
      0,
      0,
      0,
    )
    blades.part(
      new T.BoxGeometry(0.27, 0.044, 0.32).translate(0, 0, 6.18).rotateY(angle),
      white,
      0,
      0,
      0,
    )
  }
  const rotor = body(blades)
  rotor.position.y = 1.95
  const tail = rotor.clone()
  tail.scale.setScalar(0.17)
  tail.position.set(0.31, 0.91, -7.12)
  tail.rotation.z = Math.PI / 2
  const strobe = beacon(red, 6)
  strobe.position.set(0, 2.12, -7.15)
  root.add(rotor, tail, strobe)
  const lamp = beacon(new T.Color(3, 6, 9), 8)
  const cone = new T.ConeGeometry(beamSlope, 1, 32, 1, true).translate(0, -0.5, 0)
  const beam = new T.Mesh(
    cone,
    new T.MeshBasicMaterial({
      color: 0x98dfff,
      transparent: true,
      blending: T.AdditiveBlending,
      side: T.DoubleSide,
      opacity: 0.085,
      depthWrite: false,
    }),
  )
  const pool = beacon(new T.Color(0.38, 0.74, 1), 1)
  return { root, rotor, tail, strobe, lamp, beam, pool }
}

/** Persistent models shared by all live deployments. Livery follows the interpolated traffic pose. */
export class PoliceView extends T.Group {
  private badge = insignia()
  private air = aircraft(this.badge)
  private cars = Array.from({ length: 3 }, () => cruiser(this.badge))
  private line: T.Mesh
  private officers: ReturnType<typeof terraceActor>[] = []
  constructor(asset: GLTF) {
    super()
    this.add(this.air.root, this.air.lamp, this.air.beam, this.air.pool)
    const radius = tools.zipline.cable_thickness / 4
    const geometry = new T.CylinderGeometry(radius, radius, 1, 8)
    const material = new T.MeshBasicMaterial({ color: 0x89bbe0 })
    const uniform = vest(this.badge)
    this.line = new T.Mesh(geometry, material)
    this.add(this.line)
    for (const car of this.cars) this.add(car.root)
    // One additional rig travels in the air unit.
    for (let i = 0; i <= this.cars.length; i++) {
      const officer = terraceActor({ ...asset, scene: clone(asset.scene) as T.Group }, 2, true)
      officer.root.getObjectByName('mixamorigSpine2')!.add(uniform.clone())
      this.officers.push(officer)
      this.add(officer.root)
    }
  }

  /** Lag is the fractional physics tick remaining. Time is in simulation seconds. */
  update(response: PoliceResponse | undefined, time: number, eye: T.Vector3, lag: number) {
    this.visible = !!response?.level
    if (!response || !this.visible) return
    this.line.visible = false
    for (const [index, actor] of this.officers.entries()) {
      const unit = response.units[index]
      actor.root.visible = !!unit && (unit.person.present || unit.person.down)
      if (!actor.root.visible) continue
      const cable = unit.route.cable
      const suspended = !!cable && unit.person.present && !response.helicopter?.retiring
      actor.update(unit.person, time, unit.weapon, suspended)
      actor.root.position.lerp(unit.previous, lag)
      if (suspended && cable) {
        this.line.visible = true
        this.line.position.lerpVectors(cable.landing, cable.top, 0.5)
        this.line.scale.y = cable.top.y - cable.landing.y
      }
    }
    for (const [index, car] of this.cars.entries()) {
      const motor = response.units[index]?.car
      car.root.visible = !!motor && eye.distanceToSquared(motor.p) < roadTraffic.fade_end ** 2
      if (!motor || !car.root.visible) continue
      car.root.position.lerpVectors(motor.p, motor.prev, lag)
      const delta = motor.lastYaw - motor.yaw
      car.root.rotation.set(
        motor.pitch,
        motor.yaw + Math.atan2(Math.sin(delta), Math.cos(delta)) * lag,
        0,
        'YXZ',
      )
      const fade =
        1 -
        T.MathUtils.smoothstep(
          eye.distanceTo(motor.p),
          roadTraffic.fade_start,
          roadTraffic.fade_end,
        )
      car.signs.opacity = car.root.material.opacity = fade
      const flash = Math.sin(time * cfg.flash_hz * Math.PI * 2 + index)
      car.lamps[0].material.opacity = fade * Math.max(0, flash)
      car.lamps[1].material.opacity = fade * Math.max(0, -flash)
    }
    const helicopter = response.helicopter
    const { root, rotor, tail, strobe, lamp, beam, pool } = this.air
    root.visible = !!helicopter
    lamp.visible = beam.visible = pool.visible = !!helicopter && !helicopter.retiring
    if (!helicopter) return
    root.position.copy(helicopter.position)
    const { yaw, velocity } = helicopter
    const forward = velocity.x * Math.sin(yaw) + velocity.z * Math.cos(yaw)
    const lateral = velocity.x * Math.cos(yaw) - velocity.z * Math.sin(yaw)
    const tilt = beamSlope / cfg.flight_mps
    root.rotation.set(forward * tilt, yaw, -lateral * tilt, 'YXZ')
    rotor.rotation.y = time * cfg.rotor_rad_s
    tail.rotation.y = rotor.rotation.y * 3
    strobe.visible = Math.sin(time * cfg.flash_hz * Math.PI) > 0
    lamp.position.copy(helicopter.origin)
    beam.position.copy(lamp.position)
    beam.quaternion.setFromUnitVectors(down, helicopter.direction)
    beam.scale.setScalar(helicopter.length)
    pool.position.copy(lamp.position).addScaledVector(helicopter.direction, helicopter.length)
    pool.scale.setScalar(helicopter.length * beamSlope * 2)
    pool.visible = lamp.visible && helicopter.length < cfg.beam_range_m
  }
}
