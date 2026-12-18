// Worker that synthesises sound-effect cues off the main thread. It posts one
// buffer per cue at startup, then a fresh variation each time a cue is used.

import { cues, synthesize, type Cue } from './synth.ts'

/** Synthesise a cue and transfer its PCM samples to the main thread. */
function render(cue: Cue) {
  const pcm = synthesize(cue)
  self.postMessage({ cue, pcm }, { transfer: [pcm.buffer] })
}

self.onmessage = ({ data }: MessageEvent<Cue>) => render(data)

// Prime one of each, then replenish with new pitch and noise variations on demand.
for (const cue of cues) render(cue)
