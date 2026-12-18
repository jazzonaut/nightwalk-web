// Rooftop duels. Translate world events into incomplete evidence for the opposing mind.
import { actions } from './actions.ts'
import { Box3, MathUtils, Vector3 } from 'three'
import { blacklist as rifle, duel as cfg, physics } from './config.ts'
import { CounterSniper, type Sighting } from './counter-sniper.ts'
import type { Game } from './game.ts'
import type { Blacklist } from './blacklist.ts'
import { solidDistance } from './mission-cover.ts'
import type { RifleEvents, WorldEvent } from './world-events.ts'
import { hash } from './seed.ts'
import { barricade, RivalRifle } from './rival-rifle.ts'

/** A single exchange on a pair of parallel roofs. Distances are metres, clocks simulated seconds. */
export class Duel extends RivalRifle {
  readonly mind: CounterSniper
  readonly cover: Box3[]
  readonly home: Vector3
  inspecting = false
  drop = 0
  charge = 1
  visible = false
  private sample = 0
  private flashTime = 0
  private reports: { time: number; delay: number; sector: number }[] = []

  /** Player offset in metres for the HUD, independent of the opponent's observations. */
  get playerOffset() {
    return this.eye.x - this.home.x
  }

  private point = new Vector3()
  private readonly before = new Vector3()
  private direction = new Vector3()
  private eye = new Vector3()
  private contact: Sighting = { x: 0, scoped: false, flash: false }

  constructor(station: number, round: number, events: RifleEvents, aimScale: number) {
    super(events)
    this.home = new Vector3().fromArray(rifle.stations_m[station])
    this.eye.copy(this.home)
    this.cover = [
      ...barricade(this.home, -1),
      ...barricade(new Vector3().fromArray(rifle.target_m), 1),
    ]
    this.mind = new CounterSniper(hash(station, round), cfg.lane_m, aimScale)
  }

  /** Convert player events into limited evidence. Vision still checks cover on the next sample. */
  perceive(event: WorldEvent, distance: number) {
    if (event.source !== 'player') return
    const origin = event.position
    if (event.kind === 'flash') this.flashTime = cfg.flash_s
    if (
      event.kind === 'impact' &&
      event.surface === 'solid' &&
      this.point.copy(origin).distanceTo(this.muzzle) < rifle.patrol_half_width_m
    )
      this.mind.threatened()
    if (event.kind !== 'gunshot') return

    const delay = distance / cfg.sound_mps
    const sector = Math.round((origin.x - this.home.x) / cfg.lane_m) * cfg.lane_m
    this.reports.push({ time: this.time + delay, sector, delay })
  }

  private move(game: Game, range: Blacklist, dt: number, realSeconds: number) {
    const held = game.keys
    const step = cfg.strafe_mps * dt
    const direction = Number(held.has(actions.right)) - Number(held.has(actions.left))
    const low = game.eyeHeight - cfg.wall_height_m * 0.68
    if (!range.tracking) {
      game.position.x = MathUtils.clamp(
        game.position.x + direction * step,
        this.home.x - cfg.lane_m,
        this.home.x + cfg.lane_m,
      )
      this.drop = MathUtils.clamp(
        this.drop + ((held.has(actions.back) ? 1 : -1) * low * dt) / cfg.duck_s,
        0,
        low,
      )
    }
    this.eye.copy(game.position)
    this.eye.y += game.eyeHeight - this.drop
    if (range.overclock) {
      this.charge = Math.max(0, this.charge - realSeconds / cfg.focus_s)
      if (!this.charge) range.overclock = false
    } else if (this.drop === low) this.charge = Math.min(1, this.charge + dt / cfg.recover_s)
  }

  private sense(game: Game, range: Blacklist) {
    const mind = this.mind
    while (this.reports.length && this.reports[0].time <= this.time) {
      const report = this.reports.shift()!
      mind.hear(report.sector, report.delay)
    }
    if (this.time < this.sample) return
    this.sample = this.time + cfg.sight_interval_s
    this.visible = false
    if (mind.stance === 1 && mind.action !== 'ducking') {
      const x = this.eye.x - this.home.x
      const axis = this.direction.subVectors(this.eye, this.muzzle)
      const length = axis.length()
      axis.normalize()
      const flash = this.flashTime > 0
      if (
        (flash || Math.abs(x - mind.watch) < cfg.peripheral_m) &&
        solidDistance(game, this.muzzle, axis, length, this.cover) >= length - 1e-5
      ) {
        this.visible = true
        this.contact.x = x
        // Only the lens facing the rival picks up a specular reflection.
        this.contact.scoped = range.scoped && game.dir.dot(axis) < -Math.cos(cfg.lens_angle_rad)
        this.contact.flash = flash
      }
    }
    mind.observe(this.visible ? this.contact : undefined)
  }

  private place(target: Vector3) {
    this.placeAt(target, rifle.target_m, this.mind.x, this.mind.stance)
  }

  private shoot(game: Game, offset: number) {
    this.point.copy(this.home)
    this.point.x += offset
    this.point.y += game.eyeHeight - this.aimDrop
    this.fireAt(game, this.point)
  }

  /** Update the combatants from the same simulation clock as the patrol and bullet. */
  tick(game: Game, range: Blacklist, dt: number, realSeconds: number) {
    this.advanceEffects(game, dt)
    if (this.defeated) return
    this.before.copy(game.position)
    this.move(game, range, dt, realSeconds)
    if (this.shotTime > 0)
      this.advanceIncoming(game, dt, physics.body.height - this.drop, this.cover, this.before)
    if (range.hit || this.defeated) {
      this.visible = false
      return
    }
    this.place(range.target)
    this.sense(game, range)
    this.flashTime = Math.max(0, this.flashTime - dt)
    const shot = this.mind.tick(dt, range.distance / rifle.speed_mps)
    this.place(range.target)
    if (shot !== undefined) {
      this.shoot(game, shot)
    }
  }
}
