// Player health for city play, contracts and training duels.
import { blacklist, gameplay } from './config.ts'
import type { Game } from './game.ts'
import type { Shooter } from './world-events.ts'

/** Physical damage sources, shared with hit notices and the final report. */
export type DamageSource = Exclude<Shooter, 'player'> | 'fall' | 'explosion'

/** Integer HP. A new night or training rematch restores full health. No passive regeneration. */
export class Health {
  hp = blacklist.max_hp
  loss = 0
  source?: DamageSource
  noticeUntil = 0

  /** Lethal damage is final until the next attempt. */
  get dead() {
    return this.hp === 0
  }

  /** Restore a training rematch without preserving the previous impact. */
  reset() {
    this.hp = blacklist.max_hp
    this.loss = this.noticeUntil = 0
    this.source = undefined
  }

  /** Downward landing speed in m/s. Normal jumps share the city's safe threshold. */
  land(game: Game, speed: number) {
    const excess = speed - gameplay.fall_damage.velocity_threshold
    if (excess > 0)
      this.apply(game, 'fall', Math.ceil(excess * game.difficulty.blacklist.fall_hp_per_mps))
  }

  /** Blast exposure falls from one at the core to zero at the outer radius. */
  blast(game: Game, exposure: number) {
    if (exposure > 0) this.apply(game, 'explosion', Math.ceil(blacklist.max_hp * exposure))
  }

  /** Only a swept body impact can cause rifle damage. */
  hit(game: Game, source: Exclude<Shooter, 'player'>) {
    const level = game.difficulty.blacklist
    this.apply(game, source, source === 'rival' ? level.sniper_damage : level.guard_damage)
  }

  private apply(game: Game, source: DamageSource, amount: number) {
    if (this.dead) return
    this.source = source
    this.loss = Math.min(this.hp, amount)
    this.hp -= this.loss
    this.noticeUntil = game.time + blacklist.damage_notice_s
    game.cues.push(this.dead ? 'Down' : 'FallPenalty')
  }
}
