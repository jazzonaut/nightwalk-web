# Systems and configuration

The ten files under `data/` are browser defaults derived from the original TOML. TypeScript infers their shape through JSON imports. Vite rebuilds affected modules in development. Rebuild the production bundle after edits. Saved settings take precedence over the corresponding defaults. Use **Settings → Reset All** to restore defaults and key bindings.

| File           | Main controls                                                                                   |
| -------------- | ----------------------------------------------------------------------------------------------- |
| physics.json   | Walk and run speeds, acceleration, gravity, jump impulse, jet cost, flight speed, FOV and drain |
| gameplay.json  | Energy, fall threshold, combo, pickup values, overhead limits, tour and flyby speed             |
| tools.json     | Spotlight cone, cable costs, spans, sag, ride speed, transfers and decoy timing                 |
| beacons.json   | Frequencies, activation distance, snap radius, prism placement, zoom, beam range and reward     |
| resonance.json | Alert, detection, Warden, Seekers, decoys and repel                                             |
| worldgen.json  | Seed, streaming, roads, clusters, facades, windows, neon, lamps, manholes and wetness           |
| core.json      | Render scale, tone mapping, fog, bloom, rain and lightning                                      |
| aliveness.json | Road adjacency, lane animation, trail colors, silhouette density and blur                       |
| skycraft.json  | Pool size, spawn and despawn distances, profiles, landing and turn behavior                     |
| audio.json     | MP3 paths, looping, crossfade, effect gain, thrust timing, falling wind and extra ambience      |

Use positive distances and time intervals. Skycraft density is a percentage of the pool. The default 50 yields six express craft, 24 commuters and 30 drifters. The original controller compares a 0–1 roll directly with landing_chance. The supplied values of 5 and 1.5 therefore always pass for eligible stops. Set this field to 0.05 for a 5% chance. Keep eight beacon colors in the lattice. Keep plot margins below half the space available between roads. Changing the streaming radius or tower complexity can require increasing the wall and prop capacities in City. The difficulty table is centralized in core/config.ts.

## Interface

The `ui` section in core.json controls the initial FPS display and mode cards. The HUD follows the original eight-block meters, with a pulse below one-third fuel, at 70% alert or higher and at positive exposure. Both Resonance meters hide when both values are at or below 1%. Mode announcements stay up for three seconds and fade over one second. Score changes animate at simulation speed. Consecutive losses within 250 ms share a popup to avoid flooding the screen during flight.

## Audio

The original audio.toml sets music volume to 0.3 and effects volume to 1.0. Saved browser preferences take priority. Godot chooses a random ambient track and loops it. Disable looping in the browser for a rotating playlist.

The synth generates pickups, beacon activation, prism placement, both anchor impacts, cable creation and fall penalties at 44.1 kHz. The browser also plays the original BeaconSync synth at completion. The Godot source defines that voice without wiring it to the completion event. The original sampled sound bank is empty. Browser-only rain, city hum, footsteps and jump tones are off by default.

Jetpack sound starts after 120 ms of airborne thrust. Its rumble and harmonics follow remaining energy, with a 180 ms attack and 200 ms release. Wind begins above 25 m/s downward, reaches full intensity at 50 m/s and fades over 100 ms. AudioWorklet needs a secure browser context. Music and one-shots still work without it.

## Traversal and rewards

Walk at 7 m/s or run at 12. Jump provides 8 m/s upward. Held thrust caps ascent at 12 m/s and costs 40 energy per second in Explorer. The 50-unit reserve restores at 20 per second when thrust is off and vertical velocity is nonnegative. The first jump tick applies only the impulse. Jet thrust starts on the next tick. Flight uses the camera pitch and preserves velocity on entry and exit. WASD accelerates each axis at 40 m/s² toward 15 m/s or 75 m/s with Shift. Releasing the keys brakes along the velocity vector at 30 m/s². Explorer charges 100 points per second of movement input, with free coasting. Hard landings above 20 m/s reset the combo and deduct 10–500 points.

Each roof without a beacon has a shape worth 30 plus half its height. Empty plots pay 150. The combo grows by 0.25 up to 4 and decays by 0.5 per second after two seconds of inactivity. Reaching a roof animates adjacent traffic and changes the windows. Pickups fade between 55 and 75 m. On collection the solid shrinks while 16 violet plasma bolts extend over 0.2 s and fade during the second half of their one-second lifetime. In the collectibles section of `data/gameplay.json`, `particle_speed` controls maximum bolt length in metres, following Godot.

| Difficulty | Placement | Jet cost | Reward | Cable limit | Cable reach |
| ---------- | --------- | -------- | ------ | ----------- | ----------- |
| Observer   | Free      | 0.3×     | Off    | Unlimited   | 75 m        |
| Explorer   | 1×        | 1×       | 1×     | 10          | 50 m        |
| Wanderer   | 1.5×      | 1.2×     | 0.75×  | 4           | 42.5 m      |
| Architect  | 2×        | 1.5×     | 0.5×   | 2           | 35 m        |

## Storefronts

Café signs repeat on a staggered grid. `scenery.shops.branch_spacing_m` sets its cell width in metres (at least 1, default 18). Adjacent cells, including diagonals, use different names. Two cafés within the same cell may share a name. Opposite record shops use separate colour pairs, with the cross street selecting the colour on corners. These visual choices leave the tenant, door and opening hours unchanged.

## Tools

The decoy preview diameter is capped by `tools.decoy.dot_max_screen_fraction` as a fraction of the visible screen height in (0, 1]. It fades between two marker radii and one radius from the camera. Keep `dot_radius` positive and below the decoy range in metres. The cap and fade affect only the preview.

Rejected placements show the reason. The cable readout measures the straight span between anchors, before sag. The maximum span is `zipline.max_distance` multiplied by the difficulty's range factor.

Start empty-handed. Scroll down for Spotlight, Prism, Zipline and, in Resonance, Decoy. Scroll up to reverse the order. The spotlight illuminates a 20° cone up to 100 m while equipped. Changing tools cancels a pending anchor, rotation or decoy charge.

### Cables

Click two points on walls, streets or roofs. The translucent dot turns green for a valid point, orange for a blocked path and red for other invalid placements. Each placed anchor glows cyan. Aiming at the cable with Zipline equipped highlights the cable and both anchors in orange. Right-click a highlighted cable to remove it, or right-click empty space to cancel a pending anchor. The endpoints must be at least 5 m apart and the sagging path must clear buildings. Explorer charges 15 points on completion. Approach within 2 m to ride. W and S drive relative to your view, Shift boosts speed and gravity slides you downhill. With the zipline tool selected, aim at another cable within 8 m and press E or Space to transfer. Attachment takes 0.4 seconds. Jumping off carries your speed along the cable and adds a 5 m/s upward impulse.

### Cameras

Q locks the body and moves the camera to 120 m above the body origin over 0.35 seconds. Wheel steps change the target height by 10 m, with a zoom speed of 120 m/s. Q or Tab restores the original aim and returns to walking. Prism views blend over 0.3 seconds and have separate rotation sensitivity in beacons.json.

### Beacons and prisms

Approach a pyramid within 3 m and press E. Its prism appears 3 m above the base and faces horizontally away from you. Each prism, including this one, costs 0, 10, 15 or 20 points in ascending difficulty order. Removal gives no refund. Move the mouse to aim and use the wheel to zoom. Press E to return to your body.

With Prism equipped, click a surface within 50 m. The lens floats 3 m above a roof or road, or 1.5 m out from a wall. A candidate within 2 m of a beam snaps to it. For a suspended lens, look across the beam against open sky. The preview snaps where the sight line passes closest to the beam. A red preview means placement is unavailable. Drag a lens to rotate, press E over it for the zoom view, or right-click to remove it.

Press E near the source while looking away from a prism to cancel. Loose prisms remain editable. Only lenses carrying a completed link lock in place. Each outgoing ray travels up to 150 m and snaps within 2 m. Match the source frequency to complete a route. Explorer pays 200 plus the integer beam distance plus 10 per unused prism. Beams connect at pyramid tips. The active frequency tints prism glass and edges. Glass opacity drops from 40% to 15% in prism view. Completed routes stay illuminated with dimmed endpoints. Their sky markers disappear and the endpoints leave the pool of available targets. A key skips the flyby.

## Resonance

Each pickup adds 0.08 alert and creates a noise ping. Alert decays by 0.02 per second after three quiet seconds. At 0.30 the Warden appears and dispatches Seekers. Break sight behind a building or hold the decoy tool steady on a surface within 50 m for two seconds. An orange ring and pillar pulse for eight seconds. Right-click a highlighted decoy to recall it. Exposure rises under sustained scans. Score drains in proportion to exposure. Full exposure costs 500 points and adds 0.2 alert, with a reset threshold before another penalty.

Cross 0.80 alert to expose the orange core for ten seconds. Aim a beam through the core for four seconds to earn 500 points, lower alert by 0.5 and start a twenty-second calm interval. Interrupted contact decays over time.
