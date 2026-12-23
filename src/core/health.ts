// Player health and blast damage.
import { cityCombat } from './config.ts'
import type { Game } from './game.ts'

/** Physical damage sources, shared with hit notices and the final report. */
export type DamageSource = 'explosion'

/** Integer HP. Respawning restores full health. No passive regeneration. */
export class Health {
  hp = cityCombat.max_hp
  loss = 0
  source?: DamageSource
  noticeUntil = 0

  /** Lethal damage is final until the next attempt. */
  get dead() {
    return this.hp === 0
  }

  /** Blast exposure falls from one at the core to zero at the outer radius. */
  blast(game: Game, exposure: number) {
    if (exposure > 0) this.apply(game, 'explosion', Math.ceil(cityCombat.max_hp * exposure))
  }

  private apply(game: Game, source: DamageSource, amount: number) {
    if (this.dead) return
    this.source = source
    this.loss = Math.min(this.hp, amount)
    this.hp -= this.loss
    this.noticeUntil = game.time + cityCombat.damage_notice_s
    game.cues.push(this.dead ? 'Down' : 'FallPenalty')
  }
}
