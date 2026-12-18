// Background music through HTML media elements, with an optional playlist
// crossfade between two decks.

import { audio } from '../core/config.ts'
import { musicGain } from './levels.ts'

const { music } = audio

/**
 * Like Godot, starts on a random ambient track and loops it. Playlist mode
 * preloads the following track on a second deck and crossfades into it over
 * `crossfade_duration` seconds. `current` and `next` swap after each fade.
 */
export class Music {
  current = new Audio()
  next = new Audio()
  private index = Math.floor(Math.random() * music.tracks.length)
  private fading = false
  private loading = false

  /** Path of the track `offset` places after the current one. */
  private track(offset: number) {
    return music.tracks[(this.index + offset) % music.tracks.length].path
  }

  /** Start playback after a user gesture. `volume` is the 0 to 1 slider value. */
  start(volume: number, loop: boolean) {
    if (!music.enabled || !music.tracks.length) return
    if (!this.current.src) this.current.src = this.track(0)
    this.update(volume, loop)
    if (this.current.paused) void this.current.play().catch(() => {})
  }

  /** Per-frame volume, loop and crossfade update. `setting` is the 0 to 1 slider value. */
  update(setting: number, loop: boolean) {
    if (!this.current.src) return
    const volume = musicGain(setting)
    const repeat = loop || music.tracks.length === 1
    if (this.current.loop !== repeat) this.current.loop = repeat
    if (repeat) {
      if (!this.next.paused) this.next.pause()
      this.fading = false
      if (this.current.volume !== volume) this.current.volume = volume
      return
    }

    if (!this.next.src) this.next.src = this.track(1)
    const remaining = this.current.duration - this.current.currentTime
    if (remaining <= music.crossfade_duration && !this.fading && !this.loading) this.cueNext()

    const mix = this.fading
      ? Math.max(0, 1 - remaining / Math.max(0.001, music.crossfade_duration))
      : 0
    this.current.volume = volume * (1 - mix)
    this.next.volume = volume * mix

    if (this.current.ended && this.fading) this.swapDecks()
  }

  /** Start the next deck silently; the crossfade begins once it is playing. */
  private cueNext() {
    this.loading = true
    const incoming = this.next
    incoming.currentTime = 0
    incoming.volume = 0
    void incoming
      .play()
      .then(() => {
        // Looping may have been switched on while the track was loading.
        if (this.current.loop) incoming.pause()
        else this.fading = true
      })
      .catch(() => {})
      .finally(() => {
        this.loading = false
      })
  }

  /** Promote the faded-in deck and load the following track on the other. */
  private swapDecks() {
    const finished = this.current
    this.current = this.next
    this.next = finished
    this.index++
    this.next.src = this.track(1)
    this.fading = false
  }
}
