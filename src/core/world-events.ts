// Local simulation events. Listeners decide what their observer can see or hear.
import { Vector3 } from 'three'
import { blacklist } from './config.ts'

/** Rifle sources identify the observer responsible for a hit. */
export type Shooter = 'player' | 'rival' | 'escort' | 'patrol' | 'sentry' | 'police'
type Actor = Shooter | 'second' | 'practice' | 'pedestrian' | 'helicopter' | 'drone' | number

/** Immutable city coordinates in metres and simulation time in seconds. Numeric actors are terrace subject indices. */
export type WorldEvent = Readonly<
  {
    time: number
    position: Readonly<{ x: number; y: number; z: number }>
  } & (
    | { kind: 'decoy'; source: 'lure' }
    | ({ source: Shooter; shot: number } & (
        | { kind: 'flash' | 'gunshot' }
        | { kind: 'impact'; surface: 'body' | 'solid' }
        | { kind: 'near-pass' | 'hit'; actor: Actor }
      ))
  )
>

type Listener = (event: WorldEvent) => void

/** One session, synchronous delivery in registration order, no retained event history. */
export class WorldEvents {
  private readonly listeners = new Set<Listener>()

  /** Return a disposer for observers that leave before the session ends. */
  subscribe(listener: Listener) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Snapshot coordinates before another physics step can mutate them. */
  publish(event: WorldEvent) {
    const { x, y, z } = event.position
    const snapshot = Object.freeze({ ...event, position: Object.freeze({ x, y, z }) })
    for (const listener of this.listeners) listener(snapshot)
  }
}

/** One reusable emitter per rifle. Source and shot number identify a round within a session. */
export class RifleEvents {
  private readonly events: WorldEvents
  readonly source: Shooter
  private shot = 0
  private readonly stride: number
  private readonly passed = new Set<Actor>()
  private readonly offset = new Vector3()

  constructor(events: WorldEvents, source: Shooter, unit = 0) {
    // Additional rifles of a role own a separate sequence above the 32-bit range.
    this.stride = unit * 2 ** 32
    this.events = events
    this.source = source
  }

  /** Light and sound originate together. Hearing delay belongs to the listener. */
  launch(time: number, position: Vector3) {
    this.passed.clear()
    const pulse = { time, position, source: this.source, shot: this.stride + ++this.shot }
    this.events.publish({ ...pulse, kind: 'flash' })
    this.events.publish({ ...pulse, kind: 'gunshot' })
  }

  /** Test closest approach on the travelled segment only, once per actor per shot. */
  pass(
    time: number,
    origin: Vector3,
    unit: Vector3,
    metres: number,
    actor: Actor,
    feet: Vector3,
    height: number,
  ) {
    if (this.passed.has(actor)) return
    const offset = this.offset.subVectors(feet, origin)
    offset.y += height / 2
    const along = offset.dot(unit)
    if (along < 0 || along > metres) return
    if (offset.addScaledVector(unit, -along).lengthSq() > blacklist.near_pass_m ** 2) return

    this.passed.add(actor)
    const position = offset.copy(origin).addScaledVector(unit, along)
    this.events.publish({
      kind: 'near-pass',
      actor,
      position,
      time,
      source: this.source,
      shot: this.stride + this.shot,
    })
    return true
  }

  /** A body hit follows its physical impact. Range expiry produces neither event. */
  impact(time: number, position: Vector3, actor?: Actor) {
    const pulse = { time, position, source: this.source, shot: this.stride + this.shot }
    this.events.publish({
      ...pulse,
      kind: 'impact',
      surface: actor === undefined ? 'solid' : 'body',
    })
    if (actor !== undefined) this.events.publish({ ...pulse, kind: 'hit', actor })
  }
}
