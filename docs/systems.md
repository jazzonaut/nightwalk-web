# Systems and configuration

The files under `data/` define the browser defaults. TypeScript infers their shape through JSON imports. Vite rebuilds affected modules in development. Rebuild the production bundle after edits. Saved settings take precedence over the corresponding defaults. Use **Settings → Reset All** to restore defaults and key bindings.

| File             | Main controls                                                                                   |
| ---------------- | ----------------------------------------------------------------------------------------------- |
| physics.json     | Walk and run speeds, acceleration, gravity, jump impulse, jet cost, flight speed, FOV and drain |
| gameplay.json    | Energy, fall threshold, combo, pickup values, overhead limits, tour and flyby speed             |
| tools.json       | Kinesis, spotlight cone, cable costs, spans, sag, ride speed and transfers                      |
| city-combat.json | Rifle, projectile motion, optics, slow motion and blast health                                  |
| worldgen.json    | Seed, streaming, roads, clusters, facades, windows, neon, lamps, manholes and wetness           |
| core.json        | Render scale, tone mapping, fog, bloom, rain and lightning                                      |
| aliveness.json   | Road adjacency, lane animation, trail colors, silhouette density and blur                       |
| skycraft.json    | Pool size, spawn and despawn distances, profiles, landing and turn behavior                     |
| audio.json       | MP3 paths, looping, crossfade, effect gain, thrust timing, falling wind and extra ambience      |

Use positive distances and time intervals. Skycraft density is a percentage of the pool. The default 50 yields six express craft, 24 commuters and 30 drifters. The original controller compares a 0–1 roll directly with landing_chance. The supplied values of 5 and 1.5 therefore always pass for eligible stops. Set this field to 0.05 for a 5% chance. Keep plot margins below half the space available between roads. Changing the streaming radius or tower complexity can require increasing the wall and prop capacities in City. The difficulty table is centralized in core/config.ts.

## Interface

The left edge shows the current ability keys. Hold Alt to reveal all available labels together. Each label also slides out independently on a toggle and stays visible for `core.ui.ability_label_seconds` (positive, in real seconds). Holding Alt leaves those timers unchanged. Active keys stay highlighted after the label retracts.

The `ui` section in core.json controls the initial FPS display. The eight-block fuel meter pulses below one-third fuel. Mode announcements stay up for three seconds and fade over one second. Score changes animate at simulation speed. Consecutive losses within 250 ms share a popup to avoid flooding the screen during flight.

## Audio

The original audio.toml sets music volume to 0.3 and effects volume to 1.0. Saved browser preferences take priority. Godot chooses a random ambient track and loops it. Disable looping in the browser for a rotating playlist.

The synth generates pickups, both anchor impacts, cable creation and fall penalties at 44.1 kHz. The original sampled sound bank is empty. Browser-only rain, city hum, footsteps and jump tones are off by default.

Jetpack sound starts after 120 ms of airborne thrust. Its rumble and harmonics follow remaining energy, with a 180 ms attack and 200 ms release. Wind begins above 25 m/s downward, reaches full intensity at 50 m/s and fades over 100 ms. AudioWorklet needs a secure browser context. Music and one-shots still work without it.

## Traversal and rewards

Walk at 7 m/s or run at 12. Jump provides 8 m/s upward. Held thrust caps ascent at 12 m/s and costs 40 energy per second in Explorer. The 50-unit reserve restores at 20 per second when thrust is off and vertical velocity is nonnegative. The first jump tick applies only the impulse. Jet thrust starts on the next tick. Flight uses the camera pitch and preserves velocity on entry and exit. WASD accelerates each axis at 40 m/s² toward 15 m/s or 75 m/s with Shift. Releasing the keys brakes along the velocity vector at 30 m/s². Explorer charges 100 points per second of movement input, with free coasting. Hard landings above 20 m/s reset the combo and deduct 10–500 points.

Each roof has a shape worth 30 plus half its height. Empty plots pay 150. The combo grows by 0.25 up to 4 and decays by 0.5 per second after two seconds of inactivity. Reaching a roof animates adjacent traffic and changes the windows. Pickups fade between 55 and 75 m. On collection the solid shrinks while 16 violet plasma bolts extend over 0.2 s and fade during the second half of their one-second lifetime. In the collectibles section of `data/gameplay.json`, `particle_speed` controls maximum bolt length in metres, following Godot.

| Difficulty | Placement | Jet cost | Reward | Cable limit | Cable reach |
| ---------- | --------- | -------- | ------ | ----------- | ----------- |
| Observer   | Free      | 0.3×     | Off    | Unlimited   | 75 m        |
| Explorer   | 1×        | 1×       | 1×     | 10          | 50 m        |
| Wanderer   | 1.5×      | 1.2×     | 0.75×  | 4           | 42.5 m      |
| Architect  | 2×        | 1.5×     | 0.5×   | 2           | 35 m        |

## Storefronts

Café signs repeat on a staggered grid. `scenery.shops.branch_spacing_m` sets its cell width in metres (at least 1, default 18). Adjacent cells, including diagonals, use different names. Two cafés within the same cell may share a name. Opposite record shops use separate colour pairs, with the cross street selecting the colour on corners. These visual choices leave the tenant, door and opening hours unchanged.

### Parkour

In `physics.wall_run`, all values are positive. `reach_m` is the maximum distance to a building face, below one chunk width. Keep `offset_m` between the body radius and that reach to clear projecting trim. The runner steers around booth signs and moves closer when a street fixture narrows the gap. This adjustment is swept at up to the wall speed and removed from the stored velocity before a release, blink or rewind. A head-on approach within `climb_cone_deg` of the inward normal climbs at `climb_mps`. Side runs travel at `speed_mps` with an initial upward `rise_mps` below the climb speed and a gravity fraction in (0, 1].

`duration_s` limits a single attachment in simulation seconds. Kick-off combines outward `kick_mps`, upward `jump_mps` and the forward speed of a side run. `coast_s` preserves launch momentum and `ease_s` is the camera time constant. Both are shorter than the attachment limit. `jump_window_s` is shorter than the coast. It accepts a single airborne jump just before capture or just after losing grip and prevents an immediate recapture in narrow alleys. `pulse_s` controls contact effects and the amber warning as the runner nears a section edge, roof or timeout. Side runs roll through `bank_deg` (up to 90°) over the shorter of `coast_s` and three times `ease_s`. The climb cone angle stays below 90° and `look_up_deg` must stay inside the pitch limit. Speed effects controls automatic camera rotation and screen streaks. Dynamic FOV controls widening.

### Pedestrian ragdolls

All `physics.ragdoll` settings must be positive. `solver_passes` is an integer from 2 to 12 per substep. `max_substeps` is an integer from 2 to 24 per simulation tick. The solver increases the substep count with joint and chassis speeds. `launch_spin_rad_s` sets pitch speed at full Kinesis throw speed and is capped at four turns per second. `joint_damping_per_s` controls exponential decay of motion relative to the centre of mass. Once supported on static ground, the mass-weighted RMS speed must stay below `roadTraffic.stopped_mps` for `sleep_s` seconds before simulation stops.

## Tools

Rejected placements show the reason. The cable readout measures the straight span between anchors, before sag. The maximum span is `zipline.max_distance` multiplied by the difficulty's range factor.

Start empty-handed. Scroll down for Kinesis, Zipline, Spotlight and Rifle. Scroll up to reverse the order. The wheel changes tether distance while holding a target and zooms raised optics.

### Kinesis

In `tools.json`, all Kinesis values are positive. `reach_m` limits grabs, blinks and wall selection. It must exceed `hold_m`, which must exceed twice the player height. Each wheel step changes the hold distance by `reel_m`. The tether follows aim with an exponential time constant of `follow_s`, capped at `pull_mps`. Launch speed is `throw_mps`. The road vehicle and pedestrian solvers take over after release. Grabbing a bus detaches it from its route. Dropped aircraft hover immediately. Thrown aircraft coast under gravity for `air_coast_s` (positive, at most 10 seconds, default 1.25) before braking to a hover with the same `follow_s` time constant.

The ledge projects `ledge_depth_m` from its host, with its top at the hit height. Width and depth must exceed the player's diameter, height must be less than depth, and reach plus the larger of depth and half-width must fit in one chunk. The oldest ledge retracts when adding one beyond `ledge_limit` (1–32). `pulse_s` controls the extrusion animation and power bursts.

The ring buffer keeps `rewind_s` (1–60) seconds of fixed-step position, orientation, velocity, flight and ground state. Each real-time tick consumes `rewind_rate` samples (integer 1–10), even during Overclock. Riding, sitting, queuing, switching walking mode, overhead view and death break the recording. New obstacles stop playback. The session clock and rewards continue independently.

### Cables

Click two points on walls, streets or roofs. The translucent dot turns green for a valid point, orange for a blocked path and red for other invalid placements. Each placed anchor glows cyan. Aiming at the cable with Zipline equipped highlights the cable and both anchors in orange. Right-click a highlighted cable to remove it, or right-click empty space to cancel a pending anchor. The endpoints must be at least 5 m apart and the sagging path must clear buildings. Explorer charges 15 points on completion. Approach within 2 m to ride. W and S drive relative to your view, Shift boosts speed and gravity slides you downhill. With the zipline tool selected, aim at another cable within 8 m and press E or Space to transfer. Attachment takes 0.4 seconds. Jumping off carries your speed along the cable and adds a 5 m/s upward impulse.

### Cameras

B locks the body and moves the camera to 120 m above the body origin over 0.35 seconds. Wheel steps change the target height by 10 m, with a zoom speed of 120 m/s. B or Tab restores the original aim and returns to walking.
