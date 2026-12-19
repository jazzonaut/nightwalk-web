// Peripheral bearings use the physical player's heading, never the guided bullet's camera.
import { Vector3 } from 'three'
import { awareness as cfg } from '../core/config.ts'
import type { Game } from '../core/game.ts'
import type { Blacklist } from '../core/blacklist.ts'
import type { RivalRifle } from '../core/rival-rifle.ts'

type Signal = 'aim' | 'fire' | 'hit' | 'miss' | 'light' | 'watch'

class Arc {
  readonly node = document.createElement('div')
  private point = new Vector3()
  private strength = 0
  private seen = -Infinity

  constructor(root: HTMLElement) {
    this.node.className = 'awareness'
    this.node.setAttribute('aria-hidden', 'true')
    root.append(this.node)
  }

  show(kind: Signal, origin: Vector3, time: number, strength: number) {
    if (this.node.dataset.kind !== kind) this.node.dataset.kind = kind
    this.point.copy(origin)
    this.strength = strength
    this.seen = time
  }

  rifle(rifle: RivalRifle, game: Game, aim: number, watching: boolean, eye: Vector3) {
    const time = game.time
    const impact = 1 - (time - rifle.hitAt) / cfg.impact_s
    const miss = 1 - (time - rifle.missedAt) / cfg.miss_s
    if (impact > 0) this.show('hit', rifle.traceStart, time, impact)
    else if (miss > 0) this.show('miss', rifle.traceStart, time, miss)
    else if (game.range?.resolved) return
    else if (rifle.incomingThreat) this.show('fire', rifle.traceStart, time, 0.8)
    else if (aim > 0) this.show('aim', eye, time, 0.35 + 0.38 * aim)
    else if (watching)
      this.show('watch', eye, time, 0.27 + 0.12 * Math.cos((2 * Math.PI * time) / cfg.pulse_s))
  }

  draw(game: Game) {
    const opacity = this.strength * (1 - (game.time - this.seen) / cfg.fade_s)
    if (!(opacity > 0)) {
      this.node.hidden = true
      return
    }
    // Map compass bearings onto a rounded rectangle. Ahead is top, behind is bottom.
    const dx = this.point.x - game.position.x
    const dz = this.point.z - game.position.z
    const angle = Math.atan2(dx, -dz) + game.yaw
    const x = Math.sin(angle),
      y = -Math.cos(angle)
    const radius = 1 / Math.pow(x ** 8 + y ** 8, 1 / 8)
    const turn = Math.atan2(x ** 7, -(y ** 7))
    this.node.hidden = false
    this.node.style.opacity = String(opacity)
    this.node.style.transform =
      'translate(-50%,-50%) translate(' +
      x * radius * 49.5 +
      'vw,' +
      y * radius * 49.5 +
      'vh) rotate(' +
      turn +
      'rad)'
  }
}

/** Pool one independent bearing per source. Forget fading positions between attempts. */
export function createAwareness(root: HTMLElement) {
  const arcs: Arc[] = []
  let owner: unknown
  let count = 0
  function next() {
    if (count === arcs.length) arcs.push(new Arc(root))
    return arcs[count++]
  }
  return (range: Blacklist, game: Game) => {
    const run = range.deployment
    const duel = range.duel
    if (owner !== (run ?? duel)) {
      owner = run ?? duel
      for (const arc of arcs) arc.node.remove()
      arcs.length = 0
    }
    count = 0
    if (!range.tracking && (!range.resolved || range.health.dead)) {
      if (duel) next().rifle(duel, game, duel.mind.aimProgress, false, duel.muzzle)
      if (run) {
        for (const sniper of run.snipers)
          next().rifle(
            sniper,
            game,
            sniper.down ? 0 : sniper.mind.aimProgress,
            sniper.watching,
            sniper.muzzle,
          )
        for (const guard of run.guards)
          next().rifle(
            guard,
            game,
            guard.progress,
            guard.observer.watching,
            guard.observer.person.position,
          )
        if (run.police)
          for (const unit of run.police.units)
            if (unit.watching && !unit.person.present && unit.car)
              next().show('watch', unit.car.p, game.time, 0.55)
        const air = run.police?.helicopter
        if (!range.resolved && air?.lit)
          next().show('light', air.origin, game.time, Math.max(0.5, air.progress))
        const drone = run.drone
        if (!range.resolved && drone && !drone.down && drone.proximity)
          next().show('light', drone.origin, game.time, drone.proximity * 0.72)
      }
    }
    for (const arc of arcs) arc.draw(game)
  }
}
