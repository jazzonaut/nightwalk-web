# Verification

Use Node.js 24 and locally installed Google Chrome. The Playwright scripts launch headless Chrome, use a 960 × 540 viewport and write JPEGs into the ignored artifacts directory. The scripts close their own browsers on success or failure.

Run `node tests/fold.mjs` to capture matching flat and folded street, rooftop, flight and Spectral Vision frames under `artifacts/fold/`. In the overhead view, check that the road continues upside down beyond the camera. Compare the flight and crossing pairs on either side of the chunk boundary. In play, press I twice during the transition to check reversal.

## Hills and street galleries

Run `node --test tests/underpasses.test.mjs` to check cross streets, footways, driving in both directions and wall contacts after streaming. In F2, inspect Lantern tunnel, Tunnel murals and Northlight arcade. Look for overhead clearance at the signs, visible storefronts along the arcade and clear footways beside the tiled walls.

Run **tests/road-pose.test.mjs** for axle contact and cross slopes. Inspect the shops at (192, 344) facing both ways across the street. At (320, 344) face west to see stepped hoods and east to see the transit shelter. Check that the bus window uprights are perpendicular to the chassis and that the junction at (320, 320) is level across both streets.

Run `node --test tests/street-elevation.test.mjs tests/uplands.test.mjs` to check the signed district plan, cache eviction, floor and ceiling rays, roof sites, guideway and cabin travel. Run `pnpm test:city-map` for the contour overlay in the online and offline maps. Try alternate seeds with the audit command below.

The ridge tests intersect complete building and station boxes with the actual triangles. Check the west roof near (−552, 367) and the northern terrace around (−82, −753) from above. Fly south from (−82, 12.25, −727.6) into the retaining face and verify that the camera stops below the crest. Follow the pedestrian street to the lift hall at (−48, −696) and check the upper landings for terrain intrusions.

Check the uphill shop sills at (−197, −345) looking west, the N07 seat feet at (317, 352) looking west and the takeaway at (168.5, 344.49) looking east. **tests/footing.test.mjs** checks the full surface under sloping foundations, including a crest between the corners.

From F2 → Hillside market, climb to the counter and return to the aisle. Check the stool feet, trays and awning edges on both rows. **tests/market-terrace.test.mjs** walks all six staircases in four markets in both directions.

From F2 → Lakeside walk, follow the loop past both shelters and use X beside a bench. Check the reflected lights and reeds from the seat. F2 → Lantern bridge faces the pickup. Cross the arch and walk out to the street. **tests/lakes.test.mjs** exercises four districts, including elevated sites.

Use F2 → Valley telescope and walk north to the end of the boardwalk. Press X to look down the avenue, pan to check the compass, then press X to return to the deck. Check the south-facing telescope at X = 432, Z = 394. F2 → Cascade garden shows the five stepped pools. Confirm that the water flows from the trail toward the street and stops at the last basin. The movement and siting checks are in **tests/ridge-lookout.test.mjs**.

For ridge textures, inspect the ground at (−89, 23, −719) looking east and the steep face from (−96, 2, −748) looking south. Check that the ferns, outcrops and roots stay attached across the X = −2176 streaming boundary near Z = −384. Switch between the Summit trail and East heights views to compare the ground under tree cover and open sky.

Start with Avenue crest and Downhill in F2. Follow X = 192 from Z = 330 through the crest near Z = 430 and down the other side. Check storefronts, crossing approaches and traffic from the pavement and in flight. The city map shows street contours in blue and ridge contours in green at 10 m intervals.

In Chrome inspect North ridge, Summit trail and East heights in F2. Compare Underhill with the view from the trail above the same street. In play, ride the cabin at (−140, −713) across the chunk boundary to the summit. Check that the player stays in the car in motion and can get off when stopped. Follow the street below and confirm that the roof catches upward thrust and tool rays. Cross X = 384 near Z = 402 in flight to check streaming.

## City planning audit

Run `pnpm audit:city` to compare the current city with the [original city fabric sample](city-fabric.md). Open the reported
`index.html` directly or through Vite. Its sibling `report.json` contains the same data in metres.
Both files stay in `artifacts/city-audit/<seed>_<i>_<j>_<radius>_regional/`. Repeating a scan replaces that
sample. Copy the directory before comparing two generator revisions.

```sh
pnpm audit:city --seed 91 --i=-8 --j=-2 --radius 5
pnpm audit:city --i=-2 --j=-1 --radius 2 --strict
pnpm test:city-map
```

Each process loads one unsigned 32-bit seed before importing generation modules. The centre is
the intersection of chunk boundaries at (i × chunk size, j × chunk size). The radius counts
whole chunks on either side. The default 25 covers 50 × 50 chunks. In `worldgen.json`,
`audit.radius_chunks` must be a positive integer up to `max_radius_chunks` (50 by default).
Cost and map size grow with area. Use overlapping samples to inspect pairs across the outer edge.

- A positive-volume overlap between distinct building IDs or disagreement between street
  approach masks returns exit code 1 after writing the report. Contact is allowed. Only generated
  building sections participate in the ordinary wall sweep. The map draws their combined envelopes.
- **Structure clearance** checks parcel sections against S30, P04, the skyway, R03 and motorway contacts.
  A failure marks the worst conflict per structure and parcel on the map and returns exit code 1.
  The measurement is the separating distance on the wider horizontal axis where heights overlap.
  Free motorway piers and occupied S30 frontages reserve the alley width plus the balcony projection.
  Low station attachments and motorway crossheads allow contact. Paired motorway feet leave the
  2 m pedestrian strip. The audit uses structural boxes and projection allowances. Individual
  plants, moving vehicles and decorative meshes are outside this check.
- Missing R03 landings fail in `--strict` mode. Boundary gaps are informational in both modes.
  Each gap must straddle a chunk seam, measure the configured alley width and have at least `facing_width_m` shared frontage and `facing_height_m`
  vertical overlap (both positive). The report keeps one witness per rule and pair. Its XYZ
  extent is negative on the separated axis. A service alley can be intentional.
- Eastbound spans start at major junctions inside the sample and end one avenue interval east.
  A02 counts potential allocations without live kerb reservations. R03 counts dwell centres
  in the sample. Bounds include the left and top edges and exclude the right and bottom.
  These counts alone do not measure passenger journeys or pedestrian access.

Run `node --test tests/city-audit.test.mjs` for synthetic contacts, signed samples and the
regional baseline. Run `pnpm test:city-map` with Vite listening on port 5181 to exercise Chrome
over HTTP and offline. Review any baseline change against the map before updating expected counts.

### Regional layout

The regional audit appends `_regional` to the sample directory. Toggle the region, chunk,
parcel and alley layers separately. The alley layer counts individual facing ground-wall
segments at the configured alley width, so a lane crossing a court can contribute twice.
It does not certify complete walking routes. Use `node --test tests/regional-plan.test.mjs`
for signed ownership, section containment, eviction, remote rays and the pedestrian connection
around a shelter west of spawn.

In the regional map, switch between Land use and Street hierarchy. Click a gold
square to highlight its buildings. The square near (−125, −27) should show Compass
plaza and an R03 entrance. Click buildings for their planned use and walking distance
from the nearest connected block corner to the square. Click a street for its role.
Run `node --test tests/neighbourhoods.test.mjs` to check civic reservations, market
collisions, workplace frontages and street roles in both directions.

Run `pnpm audit:city --strict` and enable Coach stops in the map.
Click a stop for its service and heading, or a square to trace its shortest bus walk
in white. Orange links carry M05 and gold links carry X09. Stop totals count both
kerbs by the midpoint of the underlying segment. The walking search includes an
extra avenue outside the map, so a square at the edge can reach an off-map stop.
It counts walking along dry links from a square corner to the position along the
street, excluding kerb crossing time, door access, live ramp reservations and waits.

Run `node --test tests/regional-transit.test.mjs` for two-way M05 journeys,
paired stops, terminal turns, walking coverage and R03 travel across the river.
At track X = −480 and train centre Z = −141.6, check that the lift reaches the
bank and the platform remains beside the train. Compare seeds 91 and 701 with
the same audit bounds. Use `pnpm test:motor` for the default driving checks.

In Chrome, look east along the
3 m lane from (−146, 1.95, −72.8) at yaw −π/2 and pitch 0.12. Cross x = −128 on foot and in
flight. Check the two sides of the shared court, then move beyond the streaming radius and
return. Run `pnpm test:performance` on the same poses.

## Mobile and offline play

Run `node tests/mobile.mjs` against `pnpm dev` for touch input, rotation and pause. Run `pnpm build`, start `pnpm preview` and use `node tests/mobile.mjs http://localhost:4181/` for Chrome installability, offline reload, gameplay and music byte ranges. The script uses a temporary Chrome profile.

On a phone, open the HTTPS release, install it and launch it once online. Wait for **Ready offline**, close it, switch on airplane mode and relaunch. Try dragging both thumbs, rotating the screen with a held stick, backgrounding the app and resuming. Check notch clearance on both sides in landscape.

## Equipment and action wheel

Run `pnpm test:actions` in Chrome on port 5181. Check equipment, pointer lock, pause and boarding. Run the street shot, vehicle blast and tool registry unit tests for projectile cover, health, respawn and control priority.

Run `node tests/wall-run.mjs` for matching views with and without the Parkour shader. Inspect the street pier, café marquee, amber edge warning, right bank, rooftop, chunk crossing, vertical climb and wall jump. The test checks that camera up aligns with the wall normal on either side while the reticle stays on target. Check the rails stay on the wall as the camera rolls and the centre remains clear for aiming.

Run `node tests/ragdoll.mjs` to review the Kinesis release, wall impact, rebound, Spectral Vision silhouette, landing and car recoil. The Node tests cover a thin wall, joint lengths, opposing spins, a moving bus and catching a wrist.

Run `node tests/kinesis.mjs` for paired Chrome captures of pickup and throw with a car, a route bus and a flying car, an orbital pedestrian catch and release, a wall ledge, a blink landing and a rewind through a chunk boundary. Check the street-level tether, the top face after landing and the countdown in flight. The action wheel test also exercises Ctrl with both physical mouse buttons.

## Automated checks

Run `pnpm install --frozen-lockfile`, then `pnpm test` and `pnpm build`. Start `pnpm dev` in a separate terminal. Run `pnpm test:scenes` against that server. For the production browser test start `pnpm preview` in another terminal and use the following PowerShell commands.

```powershell
$env:GAME_URL = 'http://localhost:4181'
pnpm test:browser
```

Without GAME_URL the browser test uses the development server on port 5181.

- **game.test.mjs** checks movement, scoring, cable placement and traffic.
- **world.test.mjs** checks signed regional snapshots and remote ray intersections.
- **details.test.mjs** compares seeded neon, lamps and covers within 1 mm.
- **harbour.test.mjs** checks both signs of the world grid, clearance for hulls at each berth, repeatable crossing times, valid weather layers and positive cycle durations. In F2, use Night Line pier and Room lights to inspect the movement. At seed 12345 check the transfer at the opposite bank from (84, 2.4, −258), yaw 0.52 and pitch −0.5 at 70.4 seconds. Check the return from (84.3, 2.15, −94), yaw 2.74 and pitch −0.38 at 169.6 seconds. Watch the feet cross the gap beside the door, then follow the graded boards. The catalog captures the shutter halfway down at 130.5 seconds and the apartment handover at 277.91 seconds.
- **waterways.test.mjs** covers signed junctions, dry lots, seeded terrain after cache eviction, tool hits, wading, walking over a deck and crossing beneath it. The graphics suite checks the waterfront views for invalid HDR values and missing surfaces. It also sweeps across raised bridges at deck height and checks for bright outliers before bloom.

- **player.test.mjs** replays a 60 Hz Godot 4.6.3 Observer run along the original downtown road at yaw zero. The rows in `fixtures/player.json` contain tick, camera Y, position Z, velocity Y, velocity Z and vertical FOV in degrees. Hold W from tick 0, sprint at 30, tap jump at 60, set pitch to 0.5 radians and toggle flight at 100, release W at 150, then toggle overhead at 170 and 200. The test compares the simulation before render interpolation. It skips the original overhead height reset and checks smooth zoom separately.
- **audio.test.mjs** checks the length and RMS level of successive 100 ms windows for each generated cue against `fixtures/audio.json`. The reference runs the original C# SfxSynth sample equations with NextDouble fixed at 0.375 and converts to signed 16-bit PCM. Each row begins with the total sample count. The test allows 0.0001 absolute RMS error for floating-point differences.
- **window-life.test.mjs** checks local bedtime offsets, generated sound levels and filter bounds. The stereo check in **audio.mjs** verifies panning, sleep and vertical distance. To inspect the scenes in seed 0 at four seconds, face negative Z from Z = −11.6 m. Use eye coordinates (X, Y) of (18.75, 10.625) for piano, (−20.75, 21.875) for the dance, (−32.75, 25.625) for supper and (−24.75, 18.125) for the TV. Return after a chunk crossing and check that each routine persists.
- **audio.mjs** runs with `pnpm test:audio` against the development server. Chrome samples the effects bus to check pickup, thrust, falling wind, silence after release, optional ambience and mute. The test seeks near the end of the MP3 to exercise crossfade and handoff.
- **walk-pose.test.mjs** checks both walking directions, stance across a crest, body scaling and reuse on level floors. For a close visual check, look across the sidewalk near (328, 344) and (200, 344) at shoe height. Compare heel and toe contact through a stride and check that umbrella shafts stay straight.
- **pavement.mjs** runs with `pnpm test:pavement` on the development server. It compares the first street corner with and without lamp energy, keeping the fixtures visible and disabling bloom and planar reflections. It checks that the wall, sidewalk and road brighten while the upper floor stays unchanged. At 150% scale it measures the light gradient across a wall and sidewalk to catch straight cutoffs from intersecting glow geometry. It also checks road and plot heights with raycasts, compares warm highlights over an 80-frame walk through a streaming boundary and checks display alpha, brightness and WebGL errors for supported MSAA levels with and without temporal accumulation.
- **last-stop.test.mjs** checks the parcel after streaming, clearance around the stools, both shop entrances, shelter seating and the merged geometry. On seed 12345, compare the record shop at 4 and 200 seconds (2 AM on the default city clock) from eye (51, 2, 16) m, yaw −2.22 and pitch 0.25 radians. The shutter should come down while the upstairs window stays lit. From the counter at (60, 2, 6), face south and look for the taped menu. Check the cat beneath the raised tailgate just past the shelter.
- **objects.mjs** checks the opening market pickup and its plasma burst.

- **loading.mjs** runs with `pnpm test:loading` on the development server or GAME_URL. Chrome blocks the entry script, retries it, holds a required texture and delays optional models. It checks reduced motion, menu access during loading and entry before optional props arrive. The Loading comparison in the catalog holds the entry script at 1280 × 720 before the first game frame.
- **scenery.mjs** runs with `pnpm test:scenery` against port 5181 or GAME_URL. It checks the pause button on short screens, F2, preview cameras, Full view, the 11 categories, resets, JSON export and editor layout at four viewport sizes.
- **menus.mjs** runs with `pnpm test:menus` against the development server or GAME_URL. It captures the title, difficulty choices and settings, tests saving, resetting, dependent controls and section jumps, and checks the four settings tabs at 375 × 667, 960 × 540 and 1280 × 720.
  The three menu backgrounds use seed 12345, Observer, Default, wet reflections, one simulation tick, 1920 × 1080 at 100% scale and render time 4 seconds. Wait for the furnishings, pedestrians and courier models. Capture the game canvas with WebP quality 0.94. Use the Night Line pier and Market cables views in **data/scenery-editor.json** for New game and Settings. For the title, use Night express with yaw −1.93 radians to keep the train clear of the logo.
- **browser.mjs** uses menu and keyboard input, checks music looping, verifies both motion processors and a pickup buffer during play, switches cameras, exercises pause and session replacement, selects Observer, changes tools and verifies saved controls on reload. It reports a 30-frame street sample. This sample includes browser scheduling and does not predict performance on other hardware.
- **transit.test.mjs** checks approach exclusions, A02 continuity through streaming, boarding after a missed departure, transfers, bus stop requests, roof exits and repeat dispatch. The Chrome motor route checks prompts when aiming at a vehicle, looking away, boarding and driving. It also captures the A02 chase camera during cruise.
- **preferences.test.mjs** checks menu coverage, invalid saved preferences, independent sound levels, camera settings and changes to traffic density.
- **controls.test.mjs** checks keyboard defaults, live prompt rebinding, template placeholders, reserved keys and fleet editor ranges.
- **garage.mjs** runs with `node tests/garage.mjs` in Chrome against port 5181. It cycles parked previews, takes the wheel and renders a drift, wheelie, hydraulic hop, boosted flight, slam landing and double jump. It checks active batches, finite transforms, Speed Effects and zero gain. Compare the six `artifacts/fx-*.jpg` captures at 960 × 540 using the same simulation tick and camera for each vehicle.

- **motor.test.mjs** checks road geometry, signal phases, boarding parked and moving vehicles, vacant bays after streaming, guided turns, free acceleration and immediate reverse, steering, wet grip, handbrake recovery, wall and vehicle impacts, lane rejoining, spring compression, bridge launches, front and back flips, barrel rolls, mixed-axis tumbles across the fleet, roof recovery, side impacts, low ceilings, hard drops, damage persistence, seeded replay. The three-minute downtown run checks stop-line entries each tick and tests oriented body footprints every 0.2 seconds. Run `pnpm test:motor` in Chrome against port 5181 for jump and recovery prompts, steering past a bus, driving across chunk boundaries, roof transfer, flight and rooftop views. Captures go to `artifacts/road-*.jpg`.
- **traffic.test.mjs** checks the starting chunk against the C# registry sequence, population budgets, recycling, turn continuity, both landing types and activation across road and chunk boundaries. A larger C# comparison matched 2,259 destinations across 364 chunks within 1 mm per coordinate.
- **traffic.mjs** runs with `pnpm test:traffic` against the development server. It captures a natural low flyby at 1.2 seconds, advances traffic to one minute and checks six controlled before-and-after views for visual changes, shader failures and browser errors. It also measures how much a taxi darkens the same patch of street haze at 40 and 256 metres.
- **rain-cover.test.mjs** checks overlapping shelter edges, streaming invalidation, manual modes and returning to automatic weather. Run `node tests/rain-cover.mjs` to check the actual GPU streak at both edges of a 25 cm awning and above the roof. `pnpm test:actions` checks the pause selector and the weather key in play.
- **weather-volume.test.mjs** checks shelter continuity across a negative-coordinate chunk boundary and invalid shader budgets. In Chrome, compare (0, 205, 0), yaw −0.68, pitch −0.38 at 4 and 142 seconds. Fly through the cloud base and check nearby tower edges for light bleeding. At (112, 2, −720), yaw −1.57, pitch 0.14 at 34 seconds, check for rain beneath Lantern Tunnel and mist past the exit.
- **weather.test.mjs** checks the four lightning curves and verifies that pausing, seeking and changing frame rate preserve the multi-stroke sequence.
- **graphics.mjs** runs with `pnpm test:graphics` against the development server. It captures seventeen fixed camera and time combinations without the HUD, checks for browser errors, tests broad color bounds and checks that lightning actually brightens the skyline. Two street views compare the vanishing point against the facades on either side to catch a dark gap at the streaming edge. The haze check shades the same dark wall from 10 to 470 m downtown and over the river and fails if its brightness drops behind a bright band. The graphics checks also cover bloom, optional vignette edge detail, neutral grading, rain counts across all presets, drying pavement and noodle counter lighting with and without reflections. A separate pixel comparison toggles reflections at street level and at 90 m. Only the low view should change. It also checks that rain changes the image at a fixed time and that the sky moves with rain disabled. Set `CAPTURE` to change the output filename prefix. The [layout comparison](media/layout.jpg) uses crossing, storm and above.
- **scenes.mjs** checks zipline previews, placement and highlighting.

## Visual and interaction checks

Save routine comparisons in ignored `artifacts/` with the camera, time and preset held constant. The [public showcase](nightwalk/index.html) includes selected comparisons. The capture recipes below also cover historical studies. To recover the full catalog before curation, run `git archive --format=zip -o artifacts/nightwalk-catalog.zip b47e92c docs/nightwalk` from the repository root with `artifacts/` present.

The driving and bus hint pairs use Observer, Default, seed 12345 and a 1280 × 720 viewport with the HUD visible. Start one tick in, take the first coupe in free driving mode, then switch to the first bus as passenger. Advance one tick for each seat change and use the chase camera with render time fixed at 4 seconds.

The vehicle physics catalog uses seed 12345, Observer, Default, 1280 × 720 at 100% scale, 4 seconds and the first coupe at (0, 0.05, 0) facing positive Z. Hold the scene clock fixed while advancing the car at 60 Hz. Jump with left held. At ticks 24 and 96 use eye (4.6, 1.6, −3.5) looking at (0, 1.4, 0). For rear damage, right the car, apply a 35 m/s hit to the rear and use eye (2.3, 1.55, −4.8) looking at (0, 0.85, 0). The left images use the original free driving model without jump or damage.

The front flip and inversion pairs use the same stationary coupe, preset and scene clock as the vehicle physics catalog. Hold Space, jump and keep W held. Capture ticks 21 and 31 from (5.8, 2.6, −3.2) facing (0, 2.5, 0). The left images use the earlier suspension model with no pitch control.

The road traffic catalog uses seed 12345, Observer, Default, render scale 100%, clock 4 seconds and the initial traffic state. Fleet uses eye (8, 3, −16), yaw 1.05 and pitch −0.14. Avenue uses eye (−13, 24, 35), yaw −0.47 and pitch −0.60. Airlink uses eye (19, 2.8, 3), yaw −2.16 and pitch −0.08. Interchange uses eye (−15, 19, 51), yaw −0.55 and pitch −0.46. All four pairs are 1440 × 810.

The Brass and enamel comparisons in the [showcase](nightwalk/index.html#steam) use the Default preset at 1440 × 810, 100% render scale, level 0, world seed 12345 and time 4 seconds except for the moving ferry and freight at 18 seconds. The before views use revision `cbf7ee7`. The Muted Neon comparisons isolate the switch on the new renderer. Use F2 views Night Line pier, Waiting for transit, Wall vent, Night express, Roof terrace, Window reveals, Recycling point, Cooling fans, Street canyon and Shopfronts. Additional camera positions are in metres with yaw and pitch in radians.

| View          | Eye (x, y, z)   | Yaw   | Pitch  |
| ------------- | --------------- | ----- | ------ |
| Night Line 07 | 71, 2.4, −95    | −2.03 | −0.03  |
| Wake          | 92, 6.3, −190   | 2.424 | −0.203 |
| Freight       | −230, 4.7, −299 | 2.48  | −0.14  |

The Café lighting comparisons use the same settings with Muted Neon on. Use Night coffee for Kissa and eye (−26.5, 2, −6), yaw −0.015 and pitch 0.03375 for Blue Hour. The left views show the original sign and fitting shaders.

The **Local streets** comparisons use level 0, seed 12345, Default with Muted Neon, 1440 × 810 at 4 seconds. Use Local junction, Market bend and Shopping walk in F2. The overhead view uses (48, 29, 72, 3.14, −1.39). The left images use the previous street plan. The street plan tests check detours, opposite ends of bends, cache eviction and camera turns. The pavement test casts vertical rays at both sides of the angled lanes and at the pedestrian links.

The **Collection round and brickwork** pairs use level 0, seed 12345, Default with Muted Neon at 1440 × 810. At 100.846 seconds use the side view (−24.6, 2.35, 1.6, 2.94, −0.085) and the Collection truck and Street cleaner cameras. At 4 seconds use Court windows and Warehouse sign. Compare the same poses with the previous renderer. The F2 Street cleaner view also shows both grips moving together during the active part of the nightly cycle.

The **100 m skyline** pairs compare the 80 m and 98.5 m medians from the square and south block cameras below. The downtown test checks that the measured median lies within one floor of the configured high-rise target.

The **80 m skyline** pairs compare the 60.1 m and 80 m medians with the City blocks capture settings. Use the same square view and the avenue at (−94, 83, 49, −0.93, −0.46).

The **Taller skyline** pairs reuse the square and east block cameras and settings from City blocks, comparing the first stepped skyline with the taller version.

The **City blocks** comparisons use level 0, seed 12345, Default with Muted Neon, 1440 × 810 at 4 seconds. Camera tuples give eye in metres, yaw and pitch in radians. The square uses (8, 2, −9, −0.82, 0.42), east blocks (100, 52, 3, 0.92, −0.35), west passage (−97, 49, −45, −0.56, −0.36) and south blocks (3, 77, 94, −0.84, −0.55). The left images use the previous generator and renderer. The Godot reference checks use the original building shapes. `tests/massing.test.mjs` compares both layouts across the downtown streaming area and checks terrace collisions after eviction.

The **Street frontages** comparisons use level 0, world seed 12345, Default with Muted Neon, 1440 × 810 and time 4 seconds. The square view uses eye (8, 2, −9), yaw −0.82 and pitch 0.42. The other views use the current Balconies, Wall vent and Night Line pier cameras, with time 18 seconds for the boat. The left images use the previous layout rules at the same poses. The earlier City details balcony view used eye (23.945, 21.39, 7.87), yaw 2.901 and pitch 0.08.

The **City details** comparisons use the same seed, preset, resolution and clock as Café lighting. The F2 views in order are Ramen bar, Delivery pad, Laundry, Market clock, Scaffold and Roof garden.

Run `pnpm test:city-motion` with Chrome and the dev server on port 5181 after changing models or lighting. The test visits every saved editor view and three chunk crossings. It freezes time at 4 seconds and measures 11 frames per turn at 150% scale. The first number after each name is the largest absolute linear channel before bloom. The second is the largest change in mean display brightness on a 0–255 scale. A change of 0.5 or more over a subpixel step fails the test. Check the affected view frame by frame to distinguish overlapping geometry from a lighting error. Small local changes can escape a whole-frame average. The model surface tests also check rectangular light panels against their backing geometry, and the pavement suite tracks individual sign edges.

When adding lit props, sweep the camera past thin edges in small increments with MSAA enabled. Use `checkHighlights` from `tests/hdr.mjs` to check the resolved scene before bloom. The graphics suite checks all 17 fixed views plus the rooftop, bridges and waterfront. The pavement suite turns through both cafés, tracks the upper and lower borders on three signs and injects an extreme light to verify that the bloom limit works independently. Investigate unexpected peaks at the material before changing the limit.

Press **0** in City Tour, reload and check that Long Walk Home is still selected. Press **1** to return to Default.

The **Motorway network** catalog pairs use level 0, Default, scale 100%, 1280 × 720, clock 4 seconds and the initial traffic population. Each camera specifies eye X, Y, Z in metres followed by yaw and pitch in radians.

| View                   | Camera                       |
| ---------------------- | ---------------------------- |
| Cloverleaf interchange | 1600, 196, 1280, 0, −1.56    |
| Northbound bend        | 1600, 147, 578, −0.08, −0.69 |
| Upper deck             | 1586, 68, 106, −0.16, −0.22  |
| Joining the motorway   | 1172, 71, 45, −0.38, −0.56   |
| Avenue lanes           | 0, 34, 3, −1.59, −0.91       |
| Kerb opening           | 803, 19, −14, −2.19, −0.49   |
| Street entrance        | 815, 12, 6, −1.64, −0.21     |
| City exit              | 2510, 12, −18, −2.68, −0.37  |

`tests/motorways.test.mjs` checks regional continuity, replay after eviction, clearances, barrier openings, simulated turns, stacked deck selection and both free and guided driving from the avenue back to the surface. For a manual trip, board an eastbound car on the avenue at Z = 0 just east of X = 800. Take control with G and press M before X = 817.5. Hold W through the stacked crossing. Press M again after X = 1856 to take the city exit near X = 1984. Check the roadside shelters, taper, lane lines and divider ends using the F2 entrance and merge cameras.

The **Parallel traffic** comparison uses the same settings as the network pairs. Advance the fleet by 240 ticks at 60 Hz per view without resetting it. Use (−8, 21, −10), (−9, 17, −6), (−15, 27, 38), then (7, 20, 7) with yaw 1.8 and pitch −0.52 on the last view. Check that the two east–west lanes queue independently. The street tests also cover waiting for a gap, passing a stopped car and crossing a junction side by side.

The **Shuttle stop** and **Room to walk** pairs isolate the pavement clearance change with the motorway already in place. They use the same clock, preset and scale as the network pairs. Check the shelter at (208, 4, 5, −2.36, −0.21) and walk east from (12, 1.75, 13.2, −1.57, −0.035). The column should stand clear of the shelter and leave a continuous path along the shopfront.

The **Night motorway** pairs use level 0, Default, 1280 × 720 at 100% scale and 4 seconds. The left images use the previous street layout. Use F2 views Motorway soffit, Elevated traffic and Market court. The remaining two views use (26.75, 3, −20) with yaw 0 and pitch −0.04 and (38, 10, −9) with yaw −0.96 and pitch 0.1 radians.

Compare the captures to [the gallery](screenshots.md) after shader edits. Check warm and cool windows, wet street reflections, bloom around the pickup, rooftop silhouettes and zipline anchors beneath the reticle. Exact pixel equality is unsuitable because rain, timing and installed fonts vary.

For a longer session, fly across multiple districts and return to a collected item. Confirm the item stays gone. Turn off Loop current song and listen across the end of a track for the overlap. Toggle reflections and bloom at street level to assess frame cost. Test at native resolution separately from the headless sample. Settings persist by origin, so the preview and development ports have independent preferences.

## Rendering performance

Set `FOLD=on` for `pnpm test:performance` to repeat the standard route with Reality Bending at full curvature. Compare each camera with the same run without the variable.

For the [Moonport cameras and performance comparison](moonport.md#verification), run `node tests/moonport.mjs` and compare the `MOONPORT=off` and `MOONPORT=on` performance runs. The dedicated capture script uses 1120 × 700 and checks the P04 keyboard guide.

The [S30 checks](sky-courts.md#verification-and-captures) include the walk-on Chrome journey, the wider district survey and the matched `COURTS=off` and `COURTS=on` cameras. Run the catalog generator after the captures.

### Gravity Well and pedestrian poses

Run `node tests/ragdoll-performance.mjs` with Chrome against port 5181. It defaults to Medium at 1920 × 1080. Set `LEVEL` to an exact preset name to repeat on another level. The four samples cover normal traffic, the orbit, the first second of the release and the settled street. Each pair reports median and p95 over 60 frames. The fixture takes one simulation step per frame for a matched trajectory. Frame intervals include browser scheduling. Tick time measures the whole simulation. Neither figure predicts frame rate on another device.

The test counts actual WebGL pose texture transfers. A changed slot occupies 640 bytes. Repeated static poses should upload nothing, and forcing the texture to be recreated must reproduce the same picture. Run `node tests/ragdoll.mjs` as well for a close view of limbs and Spectral Vision.

### Performance presets

In Settings → Graphics, the performance preset matches resolution scale, MSAA, wet reflections, city shadows, ground mist, full city detail and road traffic. Each level in `data/settings.json` inherits omitted fields from the game defaults. MSAA falls back to the highest supported sample count within the request. Changing a managed setting can yield Custom. The up and down arrows cycle the separate color looks.

For a 1920 × 1200 display set `LEVEL=Medium` and `VIEWPORT_HEIGHT=1200`. Run `pnpm benchmark` with normal frame pacing for production gameplay including simulation and streaming. Run `pnpm test:performance` separately to isolate rendering. Both commands default to 1920 × 1080 and the default graphics level.

With Full city detail disabled, `core.graphics.reduced_detail_fraction` scales facade fade distances and the distance where pedestrians and cyclists finish switching to simpler models. It must be greater than zero and at most one. Simulation and collision ranges stay unchanged. Road trails use one sample without motion blur.

For all levels in the rendering test, clear `LEVEL` and set `LEVELS=1`. Run `pnpm test:performance` with `UNCAPPED=1` and Chrome against the development server. Use `GAME_URL` to override the server origin. Each level starts with a fresh page and traffic population. The historical table below predates the integrated graphics changes to Very low, Low and Medium. It records median GPU milliseconds over 90 frames after 30 warm-up frames at 1920 × 1080 on a Radeon RX 9060 XT. Lower is faster. Displayed frame rate also depends on CPU work, scheduling and the display.

| Level           | Scale | MSAA | Reflections and shadows | Road traffic | Street | Skyline | Storm |  Sky |
| --------------- | ----: | ---: | ----------------------- | -----------: | -----: | ------: | ----: | ---: |
| Very low        |   60% |  Off | Off                     |          25% |   1.89 |    1.00 |  1.00 | 0.48 |
| Low             |   90% |  Off | On                      |          50% |   4.01 |    1.21 |  1.20 | 0.71 |
| Medium          |  100% |   4× | On                      |         100% |   4.71 |    1.81 |  1.83 | 1.22 |
| High            |  125% |   4× | On                      |         100% |   6.16 |    2.66 |  2.61 | 1.57 |
| Ultra (default) |  150% |   4× | On                      |         100% |   8.06 |    3.65 |  3.67 | 2.29 |

In a separate street sweep with 20 warm-up and 60 measured frames per setting, the default measured 7.75 ms before and 7.73 ms after. Changing only scale to 100% gave 4.42 ms. Disabling one effect at a time gave 6.12 ms without wet reflections, 6.66 without MSAA, 7.18 without shadows and 7.41 without bloom. Reflections had negligible effect at skyline height. All levels keep the player's bloom choice.

Run `pnpm test:simulation` separately with `LEVELS=1` for the CPU comparison. Node 24 runs the starting junction in both density orders with 600 warm-up ticks and 2,400 timed ticks per population. Mean tick costs averaged across the two orders were 0.574, 0.611 and 0.653 ms at 25%, 50% and 100% road density. Timings varied between runs. Vehicle counts ended at 46, 70 and 108 respectively. In ongoing games, population changes take effect as traffic enters and leaves.

### HDR and static scenery bandwidth

Against 63acfbe, alternate three runs per build with `UNCAPPED=1 pnpm test:performance`, Chrome, 1920 × 1080, Ultra and a Radeon RX 9060 XT. The table shows the median of each build's three results in GPU milliseconds. The small storm increase is within the spread of individual p95 results. These measurements do not establish frame rates on integrated graphics.

| View    | Original median | Updated median | Original p95 | Updated p95 |
| ------- | --------------: | -------------: | -----------: | ----------: |
| Street  |            8.48 |           8.31 |         8.75 |        8.64 |
| Skyline |            4.03 |           3.97 |         4.50 |        4.47 |
| Storm   |            3.99 |           4.01 |         4.41 |        4.56 |
| Sky     |            2.43 |           2.38 |         2.77 |        2.57 |

To measure partial uploads, count bytes in WebGL `bufferSubData` calls to `ARRAY_BUFFER`, respecting the source element offset and length. Exclude the first draw at each pose. In a 960 × 540 viewport at 150% scale, load the furnishings, pedestrians and courier, then draw Game(0) at time 4 s with zero delta, wet reflections and the default look. Start at eye positions (0, 2, 0), (60, 40, 12) and (−68, 46, 42) m with pitches 0.12, −0.48 and −0.42 radians respectively. For each route, start at yaw −0.25 and advance 0.15 m along X and 0.009 radians in yaw per frame for 60 frames. Compare frames 26 and 27 around the ±64 m boundaries on the last two routes. Total uploads fell from 50.58 to 41.93 MB. This measures submitted buffer updates only. It excludes texture transfers, initial allocations and internal GPU traffic.

### Wall occlusion and wet surfaces

Repeat the three routes above with the HDR changes as the baseline. To count submitted triangles across all passes, turn off `renderer.info.autoReset` and reset the counters before the initial draw of each route. Include that draw in the triangle totals. Compare the same six captures at the chunk boundaries. On the RX 9060 XT, street, flight and rooftop submissions fell from 159.13, 159.96 and 185.92 million to 157.41, 158.31 and 178.69 million respectively. The largest difference across those captures was one 8-bit step per colour channel.

In the standard uncapped performance test, median street GPU time changed from 8.32 to 8.25 ms and p95 from 8.69 to 9.17 ms. A repeat with extra views measured 8.30 ms median and 8.60 ms p95. Street frame time was effectively unchanged. To check the CPU cost, time `View.populate` separately. In the extra views use pitch −0.72 at the street and (−69, 44, 45) m with pitch −0.45 on the roof. Keep the yaw sweep, clock and reflections. Median rooftop preparation rose from 1.1 to 1.3 ms. Testing every candidate wall had cost 3.4–3.5 ms there. Recheck the tradeoff on integrated graphics before assuming a frame rate gain.

Run `node --test tests/visibility.test.mjs` for the six face directions, near clipping, partial coverage, ambiguous direction cells, an open portal and objects visible only in reflections. For the pavement checks use the same reflection scale and camera motion in both builds. Check the per-tile lamp list against the closest point on the tile in XZ, including tiles across negative coordinates.

### Live reflection cost

Set `MIRROR=1` and `UNCAPPED=1` for `pnpm test:performance` in Chrome. This mode measures the reflected scene draw in isolation. The GPU median and p95 in milliseconds exclude skipped draws. Frame intervals still cover the whole game view. Each pose measures 90 frames after 30 warm-up frames. Check `draws` even when GPU queries are unavailable. A zero draw count means the whole pass was skipped. `meanHeightFraction` is the share of the full target height submitted per measured frame, counting skipped frames as zero. Clear `MIRROR` for the standard whole-frame GPU benchmark.

For building and window shader changes, clear `MIRROR` and run `pnpm test:performance` with `WALLS=1` and `UNCAPPED=1`. GPU times cover the main camera's instanced wall colour draw, including roofs and shopfronts. The depth prepass and reflected buildings are excluded. This route swaps the pavement view for a flight over the buildings. Check for 90 draws per pose. For the asphalt draw alone, clear `WALLS` and set `ROAD=1`. The road route includes a downward pavement view and excludes the separate sidewalk and water meshes. Clear all three pass flags to measure whole frames again.

The following paired runs used the Radeon RX 9060 XT at 1920 × 1080 on Ultra. The original includes wall occlusion and the wet surface shader changes. The updated pass clips unused rows and shades facades after opaque props. Timings cover only the mirror. The rooftop result was effectively unchanged.

| View       | Original GPU median (ms) | Updated GPU median (ms) | Target height drawn |
| ---------- | -----------------------: | ----------------------: | ------------------: |
| Street     |                     1.82 |                    1.71 |                 70% |
| Horizon    |                     1.87 |                    1.76 |                 77% |
| Looking up |                     1.46 |                    1.36 |                 42% |
| Overhead   |                     0.64 |                 Skipped |                  0% |
| Turn       |                     2.00 |                    1.90 |                 89% |
| Pavement   |                     2.47 |                    2.30 |                100% |
| Wet roof   |                     2.71 |                    2.72 |                100% |

Run `node --test tests/mirror-coverage.test.mjs` for projection offsets, camera roll, low views, rain, small targets and raised walks. In `pnpm test:pavement`, the mirror starts with alternating magenta and green clears. Check that the street and river views shade a partial target, looking down uses the whole target, looking up skips it, and the clear colours never leak into the displayed image. The moving-window checks exercise the reflection filter during walking and turning.

### Measuring simulation and frame costs

Run `pnpm test:simulation` with Node 24 to isolate the fixed-step simulation. After 600 warm-up ticks it measures 3,600 ticks at the starting junction and another 3,600 in flight, moving one metre per tick. Each sample includes world streaming. Use the mean to track total work and p99 to spot stalls during route and chunk updates. The timing excludes rendering, audio and the HUD.

In `pnpm benchmark`, `frame` measures callback intervals. `active` measures elapsed time from the start of the benchmark hook through the audio update, including any blocking on GPU submission. `simulation` covers the initial part through world streaming and `game.advance`. It can include zero or multiple ticks per callback. GPU queries overlap CPU work, so the timings cannot be added together. For comparisons, alternate builds on the same machine and report the median of repeated runs. Use `UNCAPPED=1` to investigate work hidden by display pacing.

### Full game comparison

Run `pnpm benchmark` with Chrome installed. It builds a separate production bundle under `artifacts/benchmark-dist`, serves it on loopback port 4185 and drives the real menu, simulation, HUD, renderer and audio. Timing hooks exist only in this build. Raw browser timings go to `artifacts/web-bench.json`.

For the reference, run the following from the browser project root with the original C# project already built. Set `GODOT_EXE` to the Godot Mono executable and `NIGHTWALK_GODOT` to the directory containing the original `project.godot`. The Godot script opens an offscreen window, enters Observer and exits after the four views. Run one engine at a time on an otherwise idle machine.

```powershell
$exe = $env:GODOT_EXE
$project = $env:NIGHTWALK_GODOT
$script = (Resolve-Path tests/benchmark.gd).Path
New-Item -ItemType Directory -Force artifacts | Out-Null
Start-Process -FilePath $exe -WindowStyle Hidden -Wait -ArgumentList @(
    '--path', "`"$project`"", '--script', "`"$script`"", '--windowed', '--position', '-3000,0'
) -RedirectStandardOutput "$pwd\artifacts\godot-bench.log" -RedirectStandardError "$pwd\artifacts\godot-err.log"
pnpm benchmark artifacts/godot-bench.log
```

Both runs use a 1920 × 1080 window, 75° vertical FOV and a slow yaw sweep. The browser benchmark now uses 150% resolution scale. The Godot reference and earlier browser measurements used 85%. Allow 600 warm-up frames on the street and 240 for each subsequent view. Each sample covers 600 frames. Traversal moves the player 599 m across ten chunk boundaries at 260 m altitude, one metre per frame. This stresses streaming and exceeds ordinary flight speed. Each row reports mean, median, p95, p99 and maximum milliseconds. Lower is faster.

### City streaming and rendering, 17 December 2026

The comparison used revision `435579bf` as the baseline, with the same timing hooks in both production builds. Chrome used ANGLE D3D11 on a Radeon RX 9060 XT and a Ryzen 7 7700. The 1920 × 1080 viewport rendered at 150% scale in both builds. These are medians of four uncapped runs per build, alternating build order. Each pair gives baseline → optimized milliseconds.

| View      | Frame median |    Frame p95 |     Frame p99 |  GPU median |
| --------- | -----------: | -----------: | ------------: | ----------: |
| Street    |  9.20 → 8.40 | 10.45 → 9.80 | 11.90 → 13.15 | 7.23 → 6.92 |
| Skyline   |  4.00 → 3.60 |  6.80 → 6.30 |   8.50 → 7.45 | 3.37 → 3.28 |
| Sky       |  2.90 → 2.70 |  5.15 → 4.85 |   6.00 → 5.75 | 2.42 → 2.39 |
| Traversal |  3.95 → 3.90 |  8.75 → 7.95 | 26.20 → 17.65 | 3.70 → 3.55 |

The largest improvement was in the slowest traversal frames. Street p99 increased despite a faster median. With normal browser pacing, median frame intervals stayed around 32 ms on this machine. Uncapped intervals measure available throughput and cannot predict displayed frame rates.

Two longer uncapped street sweeps per build with GPU timer queries disabled also showed the tradeoff. Of 4,800 intervals per build, 3 exceeded 16.67 ms at baseline and 7 after optimization. The full game sets the requested position before simulation, so the final street camera varied by up to 0.28 m between runs. In a separate fixed-camera comparison alternating 300 GPU samples per build, street GPU time fell from 7.14 to 6.76 ms and market GPU time from 9.89 to 7.62 ms. The street draw count fell from 219 to 199 across all passes.

In four Node 24 runs per build, mean simulation time fell from 0.549 to 0.476 ms per stationary tick and from 1.094 to 0.866 ms during traversal. Traversal p99 fell from 13.24 to 9.35 ms while p95 rose from 2.17 to 2.53 ms. After four 3,072 m laps in Chrome, the optimized build retained 1.22 MiB more JavaScript heap and 1.71 MiB more backing storage after garbage collection. Both builds held 152 geometries and 86 textures across the four laps. These measurements exclude GPU memory.

### Asphalt and ground mist

The pavement suite compares 960 × 540 captures with a 75° field of view. In the dark foreground patch of the downward view, the median blue channel is 6 in Godot and 9 in Chrome. Looking down the street, the median foreground road luma is 8.0 in Godot and 6.4 in Chrome, measured on a 0–255 scale. A more distant road patch measures 18.0 and 16.5 respectively. The sky between the towers measures 76.6 in Godot and 75.9 in Chrome. At four positions along the street, the test checks sky brightness and looks for a bright band on the road between 30 and 60 m. The test also disables the ground volume and checks that an upward view above the layer stays unchanged. These measurements describe the displayed result. The browser uses a different balance of ambient light and fog scattering.

### Reflected windows in motion

At 150% scale, `pnpm test:pavement` tracks points on the road over 17 frames of a slow turn and 17 frames of forward travel. It renders each pose twice, disabling window emission in the mirror only for the control frame. The difference in green-channel values isolates reflected windows. The test bounds the largest variation at any tracked point and checks peak brightness so a missing reflection fails.

On the Radeon RX 9060 XT, the largest range during the turn fell from 11.8 to 3.7 on a 0–255 scale. During forward travel it fell from 12.4 to 6.6. Translation also changes the physical viewing angle. An alternating comparison at 2880 × 1620 measured median GPU times of 3.98 ms for both versions over 300 frames each, looking toward the wet street at pitch −0.21 radians.

### Views from above

The [paired captures](screenshots.md#views-from-above) use the same world seed and camera angles. The pavement test measures the corresponding central regions at 960 × 540. It checks that disabling the ground layer changes the downward view but leaves the upward view alone. It also checks the unlit roof near the starting junction and the brightness of the aurora.

| Eye position in metres | Yaw and pitch in radians | Measurement              | Godot | Chrome |
| ---------------------- | ------------------------ | ------------------------ | ----: | -----: |
| (1, 45, 2)             | (0, −1.471)              | Median intersection luma |  14.0 |   12.2 |
| (−27, 166, 34)         | (0, −1.06)               | Median roof blue channel |     1 |      0 |
| (1, 320, 8)            | (0.9, −0.3)              | Median sky luma          |  61.9 |   62.3 |

These values use 800 × 576 captures on a 0–255 scale. Luma in a small patch varies with weather, bloom and the visible skyline.

### 150% resolution and viewport edges

Chrome on the Radeon RX 9060 XT rendered a 2880 × 1620 canvas with 97 additional pixels per side for bloom and reflections. The mean interval between callbacks was 6.06 ms in all four scenes. The 95th percentile was 6.20 ms. GPU medians were 4.02 ms on the street, 3.70 ms at the skyline, 2.95 ms facing the sky and 3.97 ms during traversal. The higher scale increases GPU work even when frame pacing stays display-limited.

The pavement regression test isolates an HDR emitter and pans it across the right edge at one pixel per frame. A 20 × 32 pixel patch beside the edge measures the remaining glow. At 85% scale the maximum change in average red intensity dropped from 36.78 to 6.52 on a 0–255 scale. At the new 150% default the maximum change was 6.03.

### Local traffic and tools

On the Radeon RX 9060 XT, the production benchmark at 1632 × 918 internal resolution recorded 6.06 ms mean and 6.20 ms p95 callback intervals across all four scenes. Each scene has 600 samples. GPU medians were 1.76 ms for street, 1.22 ms for skyline, 0.89 ms for sky and 1.27 ms for traversal. The street median increased by 0.32 ms relative to the previous recorded run. These runs do not isolate the cost of individual changes.

The default fleet still has 60 vehicles. In a six-minute simulation with the camera at the starting junction, the nearest drifter at 30 seconds was 60 m away, down from 218 m with ring-only spawning. At every 30-second sample at least one drifter was within 120 m. This measures proximity, including parked craft, without testing visibility behind buildings.

### Raised sidewalks and anti-aliasing

With the new pavement and tiled lights, 4× MSAA and FXAA on and TAA off, the Radeon RX 9060 XT recorded browser GPU medians of 1.44 ms on the street, 1.03 ms at the skyline, 0.78 ms facing the sky and 1.11 ms in traversal. The same full-game test averaged 6.06 ms between callbacks in every view. The 95th percentile was 6.20 ms or lower in all four.

### Radeon RX 9060 XT results before raised sidewalks and anti-aliasing

Godot 4.6.3 Mono and Chrome with ANGLE D3D11, December 2026. The reference runs the supplied project in the editor executable. The browser runs headless under normal frame scheduling. Two optimized runs gave the same rounded browser GPU medians.

| Scene     | Godot median GPU ms | Browser before | Browser after | Godot p95 frame ms | Browser p95 frame ms |
| --------- | ------------------: | -------------: | ------------: | -----------------: | -------------------: |
| Street    |                4.72 |           1.77 |          1.18 |              10.85 |                 6.20 |
| Skyline   |                4.46 |           0.85 |          0.64 |               6.46 |                 6.20 |
| Sky       |                3.92 |           0.45 |          0.45 |               6.50 |                 6.20 |
| Traversal |                4.76 |           0.86 |          0.70 |              20.70 |                 6.20 |

The mean browser frame interval was 6.06 ms in all four views before and after optimization. Godot averaged 6.60, 6.06, 6.06 and 9.27 ms respectively. During traversal the final browser run had a 6.30 ms p99 and 10.50 ms maximum. Godot recorded 48.03 and 154.87 ms. The engine's incremental streaming and debug logging were active. These are steady-state measurements excluding startup.

GPU timers cover different work. Godot times the viewport, while WebGL timer queries exclude browser compositing and DOM painting. Frame intervals include scheduling and can be display-limited. They measure application callbacks, not frames presented on screen. The games use different renderers and effects. Weather, traffic and physics interpolation can differ. In particular the recorded Godot street eye height was 3.35 m versus 3 m in Chrome. Godot can warn about camera interpolation because this test drives the body each render frame. The pre-optimization browser run allowed residual movement during warm-up. Treat the cross-engine timings as local estimates.

### Street scale

The [street scale comparisons](nightwalk/index.html#street-scale) use seed 12345, difficulty index 1, Default, 1280 × 720 at 100%, one simulation tick and a render time of 4 seconds. Use the Transit shelter, Vending machine and Holographic kiosk views and (−6, 5, −12) with yaw −0.32 and pitch −0.37 radians for the avenue. Check the vending machines against the standing passenger and the narrow dashes between through traffic and the kerb. The player replay accounts for the original Godot eye offset during the overhead transition.

The [kerb comparison](nightwalk/index.html#scale-curb) uses the same settings at (−6, 1.8, −15), yaw 0.48 and pitch −0.38 radians. Both frames hold the camera at 1.8 m to isolate the step beside the drain.

### Street wind

Select Windblown paper in F2 and open Street. Follow a sheet through its lift, tumble and landing, then set Windblown leaves and paper to zero. The static curb decals should remain. The catalog compares zero to the default density at seed 12345, Default with Muted Neon, 1440 × 810 at 100%. Use Windblown paper at 3.38 seconds and (−26, 1.34, 54) with yaw −0.85 and pitch −0.24 radians at 4 seconds. For the Gusts and skids comparisons, use the same seed and preset at (−24, 0.68, 53.4) with yaw −0.65, pitch −0.28 at 3.45 seconds and (−10.2, 0.67, 3.8) with yaw −0.83, pitch −0.28 at 3.85 seconds. Compare the spacing and height of individual leaves, and watch for a shadow under sliding paper. The cache and road exclusion checks are in `tests/wind-debris.test.mjs`.

### City shadows

In Graphics, switch City Shadows off and on at a fixed camera. The catalog uses seed 12345 at 4 seconds, Default with Muted Neon, 1440 × 810 at 100%. Compare Shopping walk, the flight view at (3, 77, 94) with yaw −0.84 and pitch −0.55 radians, and Roof garden. Look for a diagonal shadow across the shopping walk, shading below balconies and shade under the garden furniture. Check that neon and the reflected shop lights stay bright.

`tests/shadows.test.mjs` checks disabled rendering, reuse, whole-texel motion, invalidation and renderer state restoration. Use `pnpm test:city-motion` for the street, flight and rooftop chunk crossings. The standard performance route mainly measures reuse. For refresh cost, force `view.city.shadows.invalidate()` before each timed draw on the same warmed street route and compare GPU medians.

### Rendering-only diagnostic

With the development server running, use `pnpm test:performance`. The script warms up each view for 30 frames, then collects 90 frames at 1920 × 1080 and the configured default scale. Each pair reports median and 95th percentile milliseconds. GPU time uses WebGL timer queries when available. Missing or disjoint samples may yield null. Set `UNCAPPED=1` to inspect submission timing without Chrome's frame limiter. Those intervals can be shorter than GPU execution and do not measure displayed FPS.

### Delivery scooter

The two [courier capture setups](nightwalk/index.html#courier) use difficulty 1, seed 12345, Default, 1280 × 720 at 100% and render time 4 seconds. After one tick, keep the first active bike and clear parked traffic. Set its current and previous position to (6.3, 0.05, 16), with zero pitch and yaw. For angle a in radians, the eye is (6.3 − 1.88 cos a, 1.25, 16 + 1.88 sin a), yaw is a − π/2 and pitch is −0.15. Use 0.72 for the front view and 0 for the profile. The original images use 9fc8df2.

Run `pnpm test:motor` to check the bike fits its simulation envelope and both detail levels render through the transition. Check the wheel spokes in motion, the warm front light, the brake lamp and the parked state. The original mesh remains available during loading.

### City life

Run `node --test tests/cityLife.test.mjs` for the district clock, legal route continuity, passenger queues and identity across streaming, exclusive parking, paired walking and transfers at stationary ferries. The simulation uses the default seed. The N07 test follows the northbound bus from the opening queue through two stops. Watch the A02 near (27, 11) from the end of the shelter. Compare the empty window before the doors open with the occupied window three seconds later. For a longer soak, tick the starting street at 30 Hz for 15 minutes, vary rain from zero to one and check once a second for duplicate IDs across the pavement, active transfers and passenger lists. Compare the number of walkers, people seen within 55 m, boardings, alightings and moving cars at one-minute intervals. Confirm returning services replenish the crowd.

The parked driver test follows a coupe through a visit and checks the car stays in its bay until the driver gets back in. For a street view use the default seed and difficulty 1, eye (70, 2.1, −9.5), yaw −0.64 and pitch −0.14. Advance traffic from spawn at 30 Hz. Look towards the record shop around 20–25 seconds. Check that the doors open before the last step, close during the visit and reopen for departure. Check for bags on shoppers leaving shops and parcels on outbound delivery walks.

In Chrome open F2, expand City life and cycle between nearby people and vehicles. Close F2 to resume. Watch the platforms from the road side of the shelter so the rear glass does not hide the queue. Check both arrivals and departures, then ride the N07 across a chunk boundary and request the next stop. Check the street, roof and flight captures from `pnpm test:motor`.

For matching A02 and N07 captures use the default preset and seed, level 0 at 1280 × 720 and render scale 1. Advance the game one tick, draw once and await pedestrian loading. Tick the traffic at 60 Hz from the origin with its rain input fixed at zero. Use the traffic clock for rendering. At 2,571 additional ticks set eye (32.85, 2.6, 10.88), facing (26.75, 11.36) in XZ. Continue to 3,811 additional ticks for eye (7.96, 2.75, 116.7) facing (8.4, 123.4). Set pitch to −0.23 radians for both. Inspect the queue from the kerb and check that the air coach opens its doors on the platform side.

### Street pedestrians

The [pedestrian comparisons](nightwalk/index.html#rainwalk) use seed 12345, difficulty 1, Default, 1280 × 720, render scale 100%, one tick and render time 4 seconds. The original views use 733ae36. Keep the first active car and clear parked traffic. Place a single raised walk along Z at (10.35, 17.5), half-width 4 m, offset 0. Set the traffic clock to (5.4 + 0.19) / 1.23 seconds. The walker camera uses eye (8.39, 1.64, 19.26), yaw −0.9 and pitch −0.1. The waiting passenger camera uses eye (9.5, 1.86, 28.62), yaw −1.16 and pitch −0.22.

The graphics check measures each person's height from the soles, excluding umbrella parts. At default scale the walker is 1.84 m and the passenger is 1.72 m. Compare them with the 2.00 m vending machine and 2.85 m shelter. In F2 change the pedestrian scale under Street and check that feet stay on the same surface. Check the gait in the Rain walk clip and the pause at either kerb in Crosswalk.

### Walk-in interiors

Run `node --test tests/interior.test.mjs` for the four approach directions, closed shops, exit after closing, ceiling, rear wall, doorway and counter contacts. Run `node tests/interiors.mjs` against the development server to capture each venue from the street, inside and looking out. For a manual Chrome check use the default seed and difficulty 1. At (11.1, 0, 17.59349), look east with yaw −π/2 and pitch −0.14. Let the doors open and walk forward for 50 ticks. Inspect the shelves, turn round and walk back to the street. Compare the seven 960 × 540 interior captures to their street views. At (−14.5, 16.33) check that the green clinic display opens onto a pharmacy counter with boxed supplies. Also check the ramen bar, robot workshop and capsule hotel against the corresponding storefronts. The hotel approach starts closer to clear the bus shelter. Check the shop attendant, vinyl bins and sleeve art, the studio desk screens and chairs, and the lounge rug, lamps and seating. The parcel test checks for furniture overlaps, wall clearance, indoor activity paths and a clear route from the entrance. The pharmacy preview compares a patch of window pixels with the room visible and hidden at 6 m, with the door still shut. Check that the same room is visible through the glass and the open door. Turn around inside to check the view out to the street. Walk along the window and verify that the glass blocks the player. Check the workbench, hotel seating, slatted partitions and moving occupants at the counters and shelves. Check the floor from both directions, the view through the aperture, the door panels and the absence of indoor rain. The browser test also walks into the hillside hotel at (231, 463.93) and pharmacy at (495.92, 201). It compares the lower interior view with and without the outdoor street and pavement meshes to detect paving through the floor. Apartment and office examples have entrances near (−14.5, 27.95) and (−26.75, −14.5). At the office, verify that the path between the café tables lines up with the open door and the street is visible from inside.

### Pavements and cyclists

Run `node --test tests/navigation.test.mjs` for blocked paths, shop exits, cycle overtaking, narrow gaps and driver detours. At the A02 platform near (27, 172), watch riders pass behind the queue. Stand across a clear section of their path and check that they slow before passing. In a narrow gap they should wait and resume once you move.

The [street life comparisons](nightwalk/index.html#bikelane) use 42f7917 for the originals, seed 12345, difficulty 1, Default, 1280 × 720 at 100% scale, one 1/60 s tick and traffic time (10π − 58.5) × 22 / (2π) + 110 seconds. To make the original bicycle visible, draw the original cycle mesh in robot slots for the baseline captures. This illustrates the model, not original rider density.

| Scene          | Eye (m)           | Yaw    | Pitch | Render time (s) |
| -------------- | ----------------- | ------ | ----- | --------------- |
| Cyclists       | 45.8, 1.54, 27.85 | −1.107 | −0.18 | 4               |
| Street cleaner | −20.6, 1.65, 10.8 | 2.48   | −0.17 | 100.846         |
| Pavements      | 10, 1.95, 14      | −2.94  | −0.13 | 4               |

Use the clips for wheel rotation, broom movement and pavement travel. Check the cleaner clears the support by the crates. The pavement clip runs the traffic simulation on the opposite side of the avenue. Run the foot traffic tests for route continuity across chunks, crossing behaviour and rider spacing. Check the N07 journey in the transit tests after changes to gap acceptance.

The [painted character comparisons](nightwalk/index.html#portrait) use 0d827fd as the baseline. Use the same one-tick setup as the pedestrian views with traffic time zero, render time 4 seconds, the first active car and no parked cars. For the passenger use eye (11.635, 1.944, 27.75), yaw −0.94, pitch −0.499 and street eye (10.07, 1.71, 28.83), yaw −0.97, pitch −0.23. Check the iris highlights at close range and the softer eyelids at street distance.

For the four clothing studies, isolate one instance at (10.35, 0.3, 17.5) facing +Z, at unit scale with zero motion, variant 0.2 and the cleaner's range set to 120 m. Keep the courier lamps on with zero travel. Use eye (10.04, 1.96, 18.27), yaw −0.5, pitch −0.24. For the seated courier use eye (10.04, 1.55, 18.8) with the same angles. These controlled poses show materials and leave live spawn positions unchanged.

### Pavement journeys

The [shelter clip](nightwalk/index.html#errand) and historical cornering clip compare e066938 with the revised street simulation. Use seed 12345, difficulty 1, Default, 1280 × 720 and 100% scale. Start after one 1/60 s tick. Advance motor traffic twice per frame at 30 fps with the camera fixed, starting the render clock at 4 seconds. Use eye (7, 1.79, 23.92), yaw −2.21 and pitch −0.22 for the shelter at frame 152. For cornering use eye (7.8, 2.35, −8.45), yaw −0.69 and pitch −0.19 at frame 175. Both clips show eight seconds of live simulation.

Run `node --test tests/footTraffic.test.mjs` for continuous strides, goal visits, cornering, braking, player avoidance, fixture clearance and streaming. On foot, stand in the path of a cyclist, let the bike come to a stop and then step aside. Check the rider starts again without a jump in wheel rotation.

### After dark

The [After dark collection](nightwalk/index.html#nwcanopy) compares 3e9e75c with the updated city in Chrome. Use seed 12345, difficulty 1, Default, 1280 × 720, 100% scale, wet reflections, one tick at 1/60 s and loaded furnishings. The angles are radians and the eye is in metres.

| Scene         | Eye                 |  Yaw |  Pitch | Render time (s) |
| ------------- | ------------------- | ---: | -----: | --------------: |
| Blue Hour     | −24.8, 2.16, −9     | 0.42 | −0.059 |               4 |
| Late wash     | 131.5, 1.85, 32.875 |  π/2 |  0.032 |      162.392079 |
| Repair shop   | 67, 2.1, 23         | 3.36 |   0.05 |               4 |
| Roof pavilion | −69, 44, 45         | 0.42 |  −0.36 |               4 |
| Fireworks     | −75, 56, 53         | −0.1 |   0.44 |          844.48 |

Clips are seven seconds at 24 fps. For the shutter use render time 140.1 s onward. For the display start at 842.17 s. The Blue Hour clip moves from the listed pose toward the middle of the booth at (−26.75, 1.64, −12.41), yaw 1.07 and pitch 0.081. Check the drip rail, the reflected light as the shutter rises and the trails fading after each burst.

Run `node --test tests/afterDark.test.mjs` for sitting, walking, event timing and configuration validation. Try both booths in the [walking guide](after-dark.md). Confirm that movement stands the player up, the HUD restores after H and the camera settles without a second sway after releasing movement. Check that Camera bob under Gameplay → Camera persists across reloads and Reset all restores it. Test the F2 limits with all three new chances and roof terrace chance set to 1, facade range 220 m and aerial range 400 m. Cross signed chunk boundaries and check for exhausted instance capacity, loss of shelter or shader errors.

### Skywalks

Run `node --test tests/skywalks.test.mjs` for the approach from spawn, stairs, escalator, lift gates, rooftop site, chunk crossing and return after eviction. Follow the [Night Arcade route](skywalks.md) with V enabled. Check both directions through the landing gates, the arrival chime, rain over the bridge edges and the transition to the roof. Compare the view through the lift glass with the tour clip.

The bridge market route test also walks into each bay, sits on each bench and checks both counter faces. In Chrome, follow the [night market walk](skywalks.md#night-market-on-the-bridge). Check the sheltered benches in rain, customer turns, counter gestures and the open centre lane. The approach comparison faces south from x −48, eye height 17.95 m, z 38.5, yaw π, pitch −0.07 and render time 4 s on Default. The browser test checks movement and flight key hints, the pause shortcut and remapping.
