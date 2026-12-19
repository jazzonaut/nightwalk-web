// Blue Hour owns the contract, terrace subjects and rooftop security.
import { Box3, Vector3 } from 'three'
import { blacklist, blueHour, contracts, tools } from './config.ts'
import { generate } from './world.ts'
import { chunkSize } from './roads.ts'
import { PoliceResponse } from './police-response.ts'
import { ShotReplay } from './shot-replay.ts'
import { cabinet, offers, type Contract } from './contracts.ts'
import { solidDistance, venueCover } from './mission-cover.ts'
import { sweptContact } from './ballistics.ts'
import { ThrowArc } from './distraction.ts'
import { SearchDrone } from './search-drone.ts'
import { GuardRifle } from './guard-rifle.ts'
import { Overwatch } from './overwatch.ts'
import { TerraceSecurity } from './terrace-security.ts'
import { BlueHour, type Subject } from './blue-hour.ts'
import type { WorldEvents } from './world-events.ts'
import type { Game } from './game.ts'

const cfg = blueHour.deployment

// Keep the entire orbit above the highest intersecting tower, including both fans and bob.
function orbitHeight(game: Game) {
  const drone = blueHour.drone
  const radius = drone.fan_offset_m + drone.fan_radius_m + drone.fan_rim_m
  const [rx, rz] = drone.orbit_m
  const p = new Vector3().fromArray(game.assignment.site.start_m)
  let height = contracts.drone_altitude_m
  const dx = rx + radius,
    dz = rz + radius
  for (let i = Math.floor((p.x - dx) / chunkSize); i <= Math.floor((p.x + dx) / chunkSize); i++)
    for (let j = Math.floor((p.z - dz) / chunkSize); j <= Math.floor((p.z + dz) / chunkSize); j++) {
      const cell = game.world.cells.get(i + ',' + j) ?? generate(i, j, true)
      for (const group of [cell.blocks, game.world.contacts(cell)])
        for (const { box } of group) {
          if (
            box.max.x < p.x - rx - radius ||
            box.min.x > p.x + rx + radius ||
            box.max.z < p.z - rz - radius ||
            box.min.z > p.z + rz + radius
          )
            continue
          height = Math.max(height, box.max.y - p.y + radius + drone.bob_m)
        }
    }
  return height
}

/** Placed lure in city metres with remaining life in simulated seconds. */
export type Decoy = { p: Vector3; life: number }

/** One attempt. Scope zero is the surveyed club distance and remains fixed in flight. */
export class Deployment {
  readonly police: PoliceResponse
  readonly replay = new ShotReplay()
  readonly arc = new ThrowArc()
  thrown?: ReturnType<ThrowArc['launch']>

  /** Pressure from currently observable threats, normalized for the music mix. */
  get pressure() {
    if (this.phase !== 'active') return 0
    let level = this.drone?.proximity ?? 0
    for (const sniper of this.snipers)
      level = Math.max(level, sniper.incomingThreat ? 1 : sniper.down ? 0 : sniper.mind.aimProgress)
    for (const guard of this.guards) level = Math.max(level, guard.progress)
    return level
  }

  /** Predicted audibility at the patrol's current position. */
  get audible() {
    return (
      this.watch.patrol.present &&
      this.watch.patrol.position.distanceToSquared(this.arc.landing) <= tools.decoy.range ** 2
    )
  }

  /** Release one distraction. A new throw is available after impact. */
  toss(game: Game) {
    if (this.phase !== 'active' || this.thrown) return
    if (!this.arc.trace(game).last) return game.say('Aim lower')
    this.thrown = this.arc.launch()
  }

  readonly decoys: Decoy[] = []

  /** Start a decoy pulse at a fixed world position in metres. */
  lure(point: Vector3, time: number) {
    if (this.decoys.length >= tools.decoy.max_active) this.decoys.pop()
    this.decoys.unshift({ p: point.clone(), life: tools.decoy.duration_s })
    this.police.sound(point, false)
    this.events.publish({ kind: 'decoy', source: 'lure', time, position: point })
  }

  readonly watch: BlueHour
  readonly terrace: Vector3
  readonly solids: Box3[]
  readonly pier?: Box3
  readonly cabinet?: Box3
  readonly panels: { box: Box3 }[]
  private readonly previous: Vector3[]
  private candidate?: Subject | Overwatch | 'drone' | 'helicopter'
  choices: Contract[] = []
  private selected = 0
  get next() {
    return this.choices[this.selected]
  }
  /** Cycle the next offers during the result replay. */
  select(step: number) {
    if (this.choices.length)
      this.selected = (this.selected + Math.sign(step) + this.choices.length) % this.choices.length
  }
  location = 'Exchange'
  private outcome: 'active' | 'success' | 'failure' = 'active'
  /** Confirmed actor of the most recent hit, including non-terrace targets. */
  victim?: number | 'helicopter' | 'rival' | 'second' | 'drone'

  get struck() {
    if (typeof this.victim !== 'number') return
    return (
      this.watch.subjects[this.victim] ??
      this.police.units.find((u) => u.person.index === this.victim)?.person
    )
  }

  readonly security: TerraceSecurity
  readonly snipers: Overwatch[]
  /** Highest priority live rifle, including a round fired before its owner fell. */
  get overwatch() {
    let best: Overwatch | undefined
    for (const sniper of this.snipers) {
      if (sniper.incomingThreat || sniper.defeated) return sniper
      if (!sniper.down && (!best || sniper.mind.aimProgress > best.mind.aimProgress)) best = sniper
    }
    return best ?? this.snipers[0]
  }
  readonly guards: GuardRifle[]

  /** Most immediate guard threat, or none while the team lacks a firing solution. */
  get guardThreat() {
    let best: GuardRifle | undefined
    for (const guard of this.guards) if (guard.progress > (best?.progress ?? 0)) best = guard
    return best
  }
  readonly drone?: SearchDrone
  readonly awards: typeof blueHour.points
  get rivalHit() {
    return this.snipers.length > 0 && this.snipers.every((sniper) => sniper.down)
  }

  private readonly firingPosition = new Vector3()
  private clearSeconds = 0
  private separation = 0
  private readonly acceptedAt: Vector3
  readonly initialHP: number
  private relocated = false
  private unhurt = true
  private spotted = ''

  /** Preserve the launch point even if the shooter moves before impact. */
  fired(position: Vector3) {
    if (!this.escaping) {
      const { x, z } = this.acceptedAt
      this.relocated = Math.hypot(position.x - x, position.z - z) >= cfg.escape_radius_m
    }
    this.firingPosition.copy(position)
    this.shots++
    if (this.escaping) {
      this.separation = 0
      this.needsCover = false
      this.police.sound(position, true)
      this.clearSeconds = 0
    }
  }

  /** Post-hit pursuit keeps the live deployment and all movement controls active. */
  get escaping() {
    return this.phase === 'active' && this.watch.principal.down
  }

  private readonly coverEye = new Vector3()
  private readonly coverAxis = new Vector3()
  needsCover = false

  /** Minimum horizontal separation from the latest shot in metres. */
  get escapeRadius() {
    return this.watch.contract.escape === 'shadow' ? contracts.shadow_m : contracts.cordon_m
  }

  /** Horizontal metres left. Altitude cannot substitute for relocation. */
  get remainingMetres() {
    return Math.max(0, this.escapeRadius - this.separation)
  }

  private get escapeSeconds() {
    return this.spotted ? blueHour.security.search_s : blueHour.check_s
  }

  /** Simulated seconds left on the current uninterrupted escape attempt. */
  get escapeSecondsLeft() {
    // Snap accumulated fixed-step roundoff at the exact end of the interval.
    const left = this.escapeSeconds - this.clearSeconds
    return left < 1e-9 ? 0 : left
  }

  /** Fraction of the uninterrupted quiet interval completed away from the shot. */
  get escapeProgress() {
    return 1 - this.escapeSecondsLeft / this.escapeSeconds
  }

  /** First unmet condition, shared by the escape timer and both HUD prompts. */
  get escapeStep() {
    if (this.pursuitContact) return 'seen'
    if (this.remainingMetres) return 'move'
    if (this.needsCover) return 'cover'
    if (this.game.street.aboard) return 'vehicle'
    if (this.game.riddenCable) return 'cable'
    if (!this.game.ground) return 'air'
    if (this.game.range?.state === 'flight') return 'shot'
    if (this.police.helicopter?.lit) return 'beam'
    return 'clear'
  }

  /** First compromise during the hit or escape, retained for the score. */
  get compromise() {
    return this.spotted
  }

  /** A confirmed hit starts extraction. Health and escape determine the final outcome. */
  get phase() {
    return this.outcome
  }

  /** Evidence for scoring, including a remembered flash at the time of impact. */
  get exposure() {
    if (this.police.contact && this.police.contact !== 'Security') return this.police.contact
    for (const rival of this.snipers) {
      if (
        rival.incomingThreat ||
        (!rival.down && (rival.mind.action === 'tracking' || rival.mind.action === 'committed'))
      )
        return 'Sniper lock'
      if (rival.watching && this.escaping) return 'Overwatch sight'
    }
    if (this.drone?.progress === 1) return 'Drone sight'
    if (this.security.observers.some((o) => o.seesGlint)) return 'Scope glint'
    if (this.security.observers.some((o) => o.lead?.cause === 'flash')) return 'Flash seen'
    if (this.security.observers.some((o) => o.watching)) return 'Guard sight'
    return ''
  }

  get clean() {
    return !this.snipers.some((s) => s.down) && !this.guards.some((g) => g.observer.person.down)
  }

  /** Direct pursuit only. A remembered flash or reported anchor cannot pin the player. */
  get contactReason() {
    return this.pursuitContact || (this.police.helicopter?.lit ? 'Air searchlight' : '')
  }

  private get pursuitContact() {
    if (this.snipers.some((s) => s.incomingThreat) || this.guardThreat?.incomingThreat)
      return 'Incoming shot'
    if (this.snipers.some((s) => s.watching)) return 'Overwatch'
    if (this.police.contact && this.police.contact !== 'Security') return this.police.contact
    if (this.drone?.lit) return 'Searchlight'
    if (this.security.observers.some((o) => o.watching)) return 'Guard sight'
    return ''
  }

  private escape(game: Game, dt: number) {
    this.unhurt = game.range?.health.hp === this.initialHP
    this.separation = Math.hypot(
      game.position.x - this.firingPosition.x,
      game.position.z - this.firingPosition.z,
    )
    this.needsCover = false
    if (this.watch.contract.escape === 'shadow' && !this.remainingMetres) {
      const eye = this.coverEye.copy(game.position)
      eye.y += game.eyeHeight
      const axis = this.coverAxis.copy(this.terrace).sub(eye)
      const distance = axis.length()
      this.needsCover =
        solidDistance(game, eye, axis.normalize(), distance, this.solids) >= distance - 1e-5
    }
    this.spotted ||= this.exposure
    const step = this.escapeStep
    // A sweeping beam pauses an otherwise valid escape until identification or cover.
    if (step === 'beam') return
    if (step !== 'clear') {
      this.clearSeconds = 0
      return
    }
    this.clearSeconds += dt
    if (this.escapeProgress === 1) {
      this.police.release()
      this.outcome = 'success'
      game.score += this.points
      game.cleared++
      game.streak++
      this.followUp(game)
    }
  }

  /** Points actually lost on a nonlethal failure, capped by the current bank. */
  penalty = 0

  /** Set only for a hit on a protected double, including during extraction. */
  wrongSuspect = false

  private failContract() {
    const game = this.game
    this.police.release()
    this.outcome = 'failure'
    this.penalty = Math.min(
      game.score,
      Math.round(contracts.escape_penalty * game.contractLevel.blacklist.score_scale),
    )
    game.score -= this.penalty
    game.streak = 0
    this.followUp(game)
  }

  private followUp(game: Game) {
    this.choices = offers(
      game,
      this.watch.contract,
      game.contract + 1,
      game.runSeed,
      '',
      game.streak,
    )
  }

  /** Optional contract condition evaluated at extraction. */
  get bonusEarned() {
    switch (this.watch.contract.bonus) {
      case 'identify':
        return this.watch.confirmed
      case 'relocate':
        return this.relocated
      case 'unhurt':
        return this.unhurt
    }
  }

  /** Score is banked only once the player gets away. */
  get points() {
    const awards = this.awards
    return this.phase === 'success'
      ? awards.target +
          (this.spotted ? 0 : awards.unseen) +
          (this.clean ? awards.clean : 0) +
          (this.bonusEarned ? awards.bonus : 0)
      : 0
  }

  /** Keep decorative equipment off the insertion roof, venue and sniper lanes. */
  readonly reservedRoofs = new Set<string>()
  readonly visited = new Set<string>()
  shots = 0
  private readonly game: Game
  private readonly events: WorldEvents

  constructor(game: Game, events: WorldEvents) {
    this.game = game
    this.events = events
    this.initialHP = game.range?.health.hp ?? blacklist.max_hp
    this.acceptedAt = game.position.clone()
    const { detection_time_scale, score_scale } = game.contractLevel.blacklist
    const job = game.assignment
    const site = job.site
    this.watch = new BlueHour(job)
    this.police = new PoliceResponse(events, this.watch.subjects.length)
    this.previous = this.watch.subjects.map((person) => person.position.clone())
    this.terrace = new Vector3().fromArray(site.deck_m)
    this.solids = venueCover(site.deck_m, site.type === 'island')
    if (site.type === 'island') this.pier = this.solids.at(-1)
    this.cabinet = cabinet(site)
    if (this.cabinet) this.solids.push(this.cabinet)

    const multiplier = score_scale * job.streak
    const { target, clean, unseen } = blueHour.points
    this.awards = {
      bonus: Math.round(blueHour.points.bonus * multiplier),
      target: Math.round(target * multiplier),
      clean: Math.round(clean * multiplier),
      unseen: Math.round(unseen * multiplier),
    }
    this.security = new TerraceSecurity(this.watch, game, events)
    this.terrace.y += blacklist.height_m * 0.64
    this.firingPosition.copy(game.position)
    game.world.update(game.position)
    for (const [x, y, z] of [site.start_m, site.deck_m, ...job.posts]) {
      const i = Math.floor(x / chunkSize),
        j = Math.floor(z / chunkSize)
      const cell = game.world.cells.get(i + ',' + j) ?? generate(i, j, true)
      for (const { id, box } of cell.blocks)
        if (
          x >= box.min.x &&
          x <= box.max.x &&
          z >= box.min.z &&
          z <= box.max.z &&
          Math.abs(y - box.max.y) < game.eyeHeight
        )
          this.reservedRoofs.add(id)
    }
    if (job.drone) {
      if (site.start_m === cfg.start_m)
        this.drone = new SearchDrone(detection_time_scale, game.contract)
      else
        this.drone = new SearchDrone(detection_time_scale, game.contract, site, orbitHeight(game))
    }
    this.onFoot(game)
    this.snipers = job.posts.map((post, i) => new Overwatch(game, events, post, this.solids, i))
    this.panels = this.solids.map((box) => ({ box }))
    this.guards = this.security.observers.map((observer) => new GuardRifle(game, events, observer))
    this.security.onReport = (lead) => {
      this.police.report(lead)
      for (const sniper of this.snipers) sniper.report(lead)
      this.drone?.investigate(lead)
    }
  }

  /** Record actual landings without constraining foot or cable movement to a roof. */
  onFoot(game: Game) {
    if (game.riddenCable) {
      this.location = 'Zipline'
      return
    }
    if (!game.ground) {
      this.location = 'Airborne'
      return
    }
    const p = game.position
    for (const { id, box } of game.world.near) {
      if (
        Math.abs(box.max.y - p.y) > 1e-5 ||
        p.x < box.min.x ||
        p.x > box.max.x ||
        p.z < box.min.z ||
        p.z > box.max.z
      )
        continue
      this.visited.add(id)
      this.location = id === cfg.hub_id ? 'Exchange' : 'Rooftop'
      return
    }
    this.location = 'Street'
  }

  /** Advance routines, saving the beginning of each subject's swept segment. */
  tick(game: Game, dt: number) {
    if (this.phase !== 'active') return
    if (game.range?.health.dead) {
      this.police.release()
      this.outcome = 'failure'
      return
    }
    for (const person of this.watch.subjects) this.previous[person.index].copy(person.position)
    for (let i = this.decoys.length - 1; i >= 0; i--)
      if ((this.decoys[i].life -= dt) <= 0) this.decoys.splice(i, 1)
    if (this.thrown?.advance(dt)) {
      this.lure(this.thrown.position, game.time)
      this.thrown = undefined
      game.cues.push('Clatter')
    }
    this.security.observe(game, dt, this.decoys)
    const report = this.drone?.tick(game, game.cables, dt)
    if (report) {
      this.police.report(report)
      this.security.relay(report)
      for (const sniper of this.snipers) sniper.report(report)
    }
    this.watch.tick(game, dt, this.security)
    for (const sniper of this.snipers) sniper.tick(game, dt)
    if (this.escaping) {
      const visual =
        this.security.observers.some((o) => o.watching && o.progress >= 1) ||
        this.drone?.progress === 1
      this.police.tick(game, dt, visual, this.snipers.find((s) => s.watching)?.observation)
      const base = this.security.observers.length
      while (this.guards.length < base + this.police.units.length)
        this.guards.push(this.police.units[this.guards.length - base].weapon)
    }
    for (const guard of this.guards) guard.tick(game, dt)
    if (game.range?.health.dead) {
      this.police.release()
      this.outcome = 'failure'
    } else if (this.security.escaped) {
      this.failContract()
      this.replay.finish()
    } else if (this.escaping) this.escape(game, dt)
  }

  /** First relative contact along a projectile step, including moving guards. */
  contact(origin: Vector3, delta: Vector3, fraction: number) {
    this.candidate = undefined
    let first = Infinity
    for (const person of this.watch.subjects) {
      if (!person.present) continue
      const t = sweptContact(
        origin,
        delta,
        this.previous[person.index],
        person.position,
        fraction,
        person.height,
      )
      if (t < first) {
        this.candidate = person
        first = t
      }
    }
    for (const rival of this.snipers) {
      if (rival.down) continue
      const guard = sweptContact(
        origin,
        delta,
        rival.previous,
        rival.target,
        fraction,
        blacklist.height_m,
      )
      if (guard < first) {
        this.candidate = rival
        first = guard
      }
    }
    for (const unit of this.police.units) {
      if (!unit.person.present) continue
      const hit = sweptContact(
        origin,
        delta,
        unit.previous,
        unit.person.position,
        fraction,
        unit.person.height,
      )
      if (hit < first) {
        first = hit
        this.candidate = unit.person
      }
    }
    const air = this.police.helicopter?.contact(origin, delta, fraction) ?? Infinity
    if (air < first) {
      first = air
      this.candidate = 'helicopter'
    }
    const drone = this.drone?.contact(origin, delta, fraction) ?? Infinity
    if (drone < first) {
      this.candidate = 'drone'
      first = drone
    }
    return first
  }

  /** Only confirm after testing the nearer world surfaces. */
  confirm() {
    if (this.phase !== 'active') return
    const target = this.candidate
    if (!target) return
    this.candidate = undefined
    if (target === 'helicopter') {
      this.victim = target
      this.police.helicopter!.retiring = true
      this.police.escalate(true)
      return
    }
    if (target === 'drone' || target instanceof Overwatch) {
      this.victim = target === 'drone' ? 'drone' : target.actor
      if (target === 'drone') this.drone?.destroy()
      else target.down = true
      return
    }
    this.victim = target.index
    if (target === this.watch.principal) {
      this.spotted = this.exposure
      this.security.principalDown()
      this.police.begin(this.game, target.position)
    } else if (target.index >= this.watch.subjects.length) {
      target.fall(this.watch.elapsed)
      this.police.units.find((u) => u.person === target)!.observer.standDown()
      this.police.escalate()
    } else if (this.watch.impostor?.doubles.includes(target)) {
      target.fall(this.watch.elapsed)
      this.wrongSuspect = true
      this.failContract()
    } else this.security.guardDown(target)
  }
}
