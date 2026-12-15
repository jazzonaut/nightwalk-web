import { cues, synthesize, type Cue } from './synth.ts'

function render(cue: Cue) {
  const pcm = synthesize(cue)
  self.postMessage({ cue, pcm }, { transfer: [pcm.buffer] })
}
self.onmessage = ({ data }: MessageEvent<Cue>) => render(data)
// Prime one of each, then replenish with new pitch and noise variations on demand.
for (const cue of cues) render(cue)
