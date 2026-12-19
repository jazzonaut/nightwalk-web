// One synthesized two-tone siren, attenuated and panned toward the nearest moving unit.
import type { Game } from '../core/game.ts'
import { police } from '../core/config.ts'

/** Attach one reusable voice to the effects mixer. Silence it outside an active pursuit. */
export class Siren {
  private readonly tone: OscillatorNode
  private readonly gain: GainNode
  private readonly pan: StereoPannerNode
  constructor(ctx: AudioContext, output: AudioNode) {
    this.gain = ctx.createGain()
    this.gain.gain.value = 0
    this.pan = ctx.createStereoPanner()
    this.tone = ctx.createOscillator()
    this.tone.type = 'triangle'
    this.tone.connect(this.gain).connect(this.pan).connect(output)
    this.tone.start()
  }

  /** Schedule smooth changes in audio seconds, using the physical player's heading. */
  update(game: Game, when: number, playing: boolean) {
    const response = game.range?.deployment?.police
    let nearest = police.siren_range_m,
      pan = 0
    if (playing && response?.level)
      for (const unit of response.units) {
        const car = unit.car
        if (!car?.response || car.response.holding) continue
        const d = car.p.distanceTo(game.position)
        if (d >= nearest) continue
        nearest = d
        pan =
          ((car.p.x - game.position.x) * Math.cos(game.yaw) -
            (car.p.z - game.position.z) * Math.sin(game.yaw)) /
          Math.max(1, d)
      }
    const high = Math.sin(game.time * Math.PI * police.flash_hz) > 0
    this.tone.frequency.setTargetAtTime(
      Math.min(this.tone.context.sampleRate / 2, police.siren_hz * (high ? 1.5 : 1)),
      when,
      0.06,
    )
    this.gain.gain.setTargetAtTime(
      police.siren_gain * (1 - nearest / police.siren_range_m),
      when,
      0.1,
    )
    this.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), when, 0.06)
  }
}
