// Three lookalikes share one wardrobe. Only witnessed behaviour establishes identity.
import type { BlueHour, Subject } from './blue-hour.ts'
import { blueHour as cfg } from './config.ts'
import { hash, Rng } from './seed.ts'

/** A recurring conversation and two calls. The two clues can be recorded across cycles. */
export class Impostor {
  readonly suspects: Subject[]
  readonly doubles: Subject[]
  private readonly watch: BlueHour
  private readonly left: Subject
  private readonly right: Subject
  private readonly callerOnLeft: boolean
  private readonly caller: Subject
  private readonly conversations = new Set<Subject>()
  private readonly calls = new Set<Subject>()
  private remaining = 0

  constructor(watch: BlueHour, partner: Subject, caller: Subject) {
    this.watch = watch
    this.doubles = [partner, caller]
    this.caller = caller
    const rng = new Rng(hash(watch.contract.seed))
    this.callerOnLeft = rng.double() < 0.5
    const pair = rng.double() < 0.5 ? [watch.principal, partner] : [partner, watch.principal]
    this.left = pair[0]
    this.right = pair[1]
    const pool = [...pair, caller]
    this.suspects = []
    while (pool.length) this.suspects.push(pool.splice(rng.int(pool.length), 1)[0])

    for (const person of this.suspects) {
      const x = this.lane(person)
      person.position.x = person.origin[0] + x
      person.position.z = person.origin[2] + cfg.patrol_m[0][1]
      person.yaw = 0
      person.gesture = 'walk'
    }
    watch.escort.position.x = watch.escort.origin[0] + cfg.rail_m[0] + cfg.escort_gap_m
    watch.escort.gesture = 'scan'
    watch.stop = 'returning'
  }

  private lane(person: Subject) {
    if (person === (this.callerOnLeft ? this.caller : this.left)) return cfg.window_m[0]
    if (person === (this.callerOnLeft ? this.right : this.caller)) return cfg.rail_m[0]
    return cfg.meeting_m[0]
  }

  get confirmed() {
    return this.conversations.has(this.watch.principal) && this.calls.has(this.watch.principal)
  }

  /** Anonymous letters are stable for this offer, independent of actor indices. */
  alias(person: Subject) {
    return 'Suspect ' + 'ABC'[this.suspects.indexOf(person)]
  }

  label(person: Subject) {
    if (!this.suspects.includes(person)) return person.name
    if (this.confirmed) return person.name
    return this.alias(person)
  }

  notes(person: Subject) {
    return (
      this.alias(person) +
      (this.conversations.has(person) ? ' / Talk' : '') +
      (this.calls.has(person) ? ' / Call' : '')
    )
  }

  /** Count only the actual exchange and handset animation, never a defensive gesture. */
  record(person: Subject) {
    if (!this.suspects.includes(person)) return
    if (
      this.watch.stop !== 'returning' &&
      (person.gesture === 'speak' || person.gesture === 'listen')
    )
      this.conversations.add(person)
    if (person.gesture === 'phone') this.calls.add(person)
  }

  /** Leave the protected pair to security and restart the meeting after regrouping. */
  interrupt() {
    this.watch.stop = 'returning'
    for (const person of this.doubles) {
      person.speed = 0
      person.gesture = 'brace'
    }
  }

  /** Walk to local terrace coordinates in metres and wait for the other participants. */
  private move(person: Subject, x: number, z: number, dt: number) {
    if (!person.approach(x, z, dt)) return false
    person.gesture = 'view'
    person.face(0, dt)
    return true
  }

  /** Advance the three routes in simulation seconds, including the seeded arrival offset. */
  tick(dt: number) {
    const { watch, left, right, caller } = this
    const [x, z] = cfg.meeting_m
    const [railX, railZ] = cfg.rail_m
    const windowZ = cfg.window_m[1]
    const escort = watch.escort
    if (escort.present && escort.approach(railX + cfg.escort_gap_m, z, dt)) {
      escort.face(Math.sin(watch.elapsed / cfg.patrol_pause_s), dt)
      escort.gesture = 'scan'
    }
    this.remaining -= dt
    switch (watch.stop) {
      case 'returning': {
        const meetingX = this.callerOnLeft ? x : x - cfg.escort_gap_m
        const leftReady = this.move(left, meetingX, z, dt)
        const rightReady = this.move(right, meetingX + cfg.escort_gap_m, z, dt)
        const callerReady = this.move(caller, this.lane(caller), windowZ, dt)
        if (leftReady && rightReady && callerReady) {
          watch.stop = 'meeting'
          this.remaining = cfg.meet_s
        }
        break
      }
      case 'meeting': {
        left.face(Math.PI / 2, dt)
        right.face(-Math.PI / 2, dt)
        const reply = this.remaining < cfg.meet_s / 2
        left.gesture = reply ? 'listen' : 'speak'
        right.gesture = reply ? 'speak' : 'listen'
        caller.gesture = 'check'
        if (this.remaining <= 0) watch.stop = 'crossing'
        break
      }
      case 'crossing': {
        const leftReady = this.move(left, this.lane(left), railZ, dt)
        const rightReady = this.move(right, this.lane(right), railZ, dt)
        const callerReady = this.move(caller, this.lane(caller), railZ, dt)
        if (leftReady && rightReady && callerReady) {
          watch.stop = 'call'
          this.remaining = cfg.call_s
        }
        break
      }
      case 'call':
        watch.principal.gesture = caller.gesture = 'phone'
        if (this.remaining <= 0) watch.stop = 'returning'
        break
    }
  }
}
