import physics from '../../data/physics.json' with { type: 'json' }
export { physics }
import worldgen from '../../data/worldgen.json' with { type: 'json' }
export { worldgen }
import scenery from '../../data/scenery.json' with { type: 'json' }
export { scenery }
import sceneryEditor from '../../data/scenery-editor.json' with { type: 'json' }
export { sceneryEditor }
import modelEffects from '../../data/model-effects.json' with { type: 'json' }
export { modelEffects }
import beacons from '../../data/beacons.json' with { type: 'json' }
export { beacons }
import gameplay from '../../data/gameplay.json' with { type: 'json' }
export { gameplay }
import resonance from '../../data/resonance.json' with { type: 'json' }
export { resonance }
import tools from '../../data/tools.json' with { type: 'json' }
export { tools }
import skycraft from '../../data/skycraft.json' with { type: 'json' }
export { skycraft }
import audio from '../../data/audio.json' with { type: 'json' }
export { audio }
import core from '../../data/core.json' with { type: 'json' }
export { core }
import aliveness from '../../data/aliveness.json' with { type: 'json' }
export { aliveness }
import presets from '../../data/presets.json' with { type: 'json' }
export { presets }
export const difficulties = [
  {
    name: 'Observer',
    cost: 0,
    jet: 0.3,
    reward: 0,
    cap: 1,
    damage: 0,
    range: 1.5,
    lines: Infinity,
  },
  {
    name: 'Explorer',
    cost: 1,
    jet: 1,
    reward: 1,
    cap: 1,
    damage: 1,
    range: 1,
    lines: tools.zipline.max_ziplines,
  },
  {
    name: 'Wanderer',
    cost: 1.5,
    jet: 1.2,
    reward: 0.75,
    cap: 0.85,
    damage: 1.3,
    range: 0.85,
    lines: 4,
  },
  { name: 'Architect', cost: 2, jet: 1.5, reward: 0.5, cap: 0.7, damage: 2, range: 0.7, lines: 2 },
]
