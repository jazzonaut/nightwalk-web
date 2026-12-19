# Nightwalk · Afterglow review guide

[Open the local comparison viewer](../artifacts/afterglow/index.html) or unpack [the offline review](../artifacts/afterglow-review.zip) and open index.html. Both live in the ignored artifacts folder of this workspace. This guide remains with the source. The public showcase is unchanged.

Drag across a picture to compare the old city on the left with the new one on the right. Use Before or After for the full picture. The arrow buttons advance through 48 comparisons. Each scene has its own URL fragment and lists the eye position in metres and yaw and pitch in radians. For a quick review, try Ember Market, Third flight, Moon Garden, Foundry, Side Two and F01 crossing.

## Street furniture and fleet

[Compare 24 views](../artifacts/afterglow/street/catalogue/index.html), [read the print catalogue](../artifacts/afterglow/street/catalogue/Street-and-fleet.pdf) or [download the offline copy](../artifacts/nightwalk-street-and-fleet.zip). For offline review, extract the ZIP and open index.html. Select a photograph, drag the divider and enlarge the details. Each pair uses the same camera and Default preset at four seconds. The baseline includes the After hours work below.

| Plates | Where to look                                                                                 | What changed                                                                                                                             |
| ------ | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 01–08  | [Market garden](../artifacts/afterglow/street/catalogue/index.html#tub) to the bus stop       | Planter foliage, cast bands, fluted posts, table settings, quay seats, lantern guards, timetable panels, card readers and tactile paving |
| 09–16  | [Northline saloon](../artifacts/afterglow/street/catalogue/index.html#busglass) to City Works | Lit rails and straps behind glass, engine vents, delivery and freight markings, hinges, catches, warning plates and reflectors           |
| 17–24  | [Night Cab](../artifacts/afterglow/street/catalogue/index.html#taxidoor) to the superbike     | Taxi roof lenses, cab trim, registrations, tyre grooves, hub fasteners, truck steps and engine covers                                    |

The first eight views show furniture in place. The remaining vehicles were staged individually at the starting junction with traffic cleared and the ID held constant within each pair. In play, the three plate digits follow the vehicle ID and may repeat. The cabin details use layered shading, and the stop readers are decorative. This pass leaves vehicle physics, boarding, collisions and route generation unchanged.

The street models live in `after-hours.ts`, `street-gardens.ts` and `waterways.ts`, with shared finishes in `street-kit.ts`. Fleet geometry lives in `motor-models.ts`. The fleet atlas in `textures/fleet.ts` and shading in `motors.ts` and `shaders/motor-detail.glsl` share the existing instanced renderer. Distant glowing trim and route lettering soften as a pixel covers more of the surface.

All 473 unit tests, the production build and Chrome graphics, pavement, motor and traffic checks passed. The build retains the large chunk warning. At 4× MSAA on the RX 9060 XT the previous street GPU median was 8.33 ms and the 95th percentile was 8.55 ms. Two runs after this pass measured 8.49 / 8.71 ms and 8.46 / 8.77 ms respectively. The browser frame interval median varied between 12.1 and 6.1 ms, with the 95th percentile unchanged at 12.2 ms. [First run](../artifacts/afterglow/street/performance-a.log) · [Repeat](../artifacts/afterglow/street/performance.log)

## After hours · product catalogue

[Open the product viewer](../artifacts/afterglow/products/index.html) or [read the 12-page catalogue](../artifacts/afterglow/products/Nightwalk-catalogue.pdf). The [offline bundle](../artifacts/nightwalk-products.zip) contains the viewer, PDF and photographs. This is a separate set of comparisons using the city immediately after the R03 pass as its baseline. The earlier gallery remains available as a record of that stage.

Choose a photograph and drag over it to compare the same view. Detail shows a closer view of each revised shop. The first eight entries cover the tea tins, pressure gauges, records, bottles, seedlings, books, parcels and station lockers. The last eight document the pavement and road finish under different lights, including Ember Market and the quay.

The double paving grid is gone. One softer joint pattern remains, with fine surface grain sampled in two directions. The light rings in puddles are animated rain impacts. These changes live in src/render/shaders/wet.glsl.

The cases have new fittings, 32 printed variations, improved materials and a dedicated mesh for round stock. The prints share the shop sign atlas. The cabinet footprints and collision boundaries are unchanged. See src/render/window-cases.ts, src/render/textures/stock.ts, src/render/shaders/stock.glsl and src/render/street-kit.ts.

## R03 close-ups

[Open the ten new rail comparisons](../artifacts/afterglow/index.html#rail-side). For a street-level inspection, go to **173, 77**, look up along the station supports, then use F to join the queue and look down the line during the ride.

- **Side and cab** — Rounded shells, paired headlamps, wipers, destination lettering, enamel panels, seals and doors. Look for cool and warm window bays, hand straps and silhouettes. The interior is a painted elevation.
- **Roof and undercarriage** — Twin grilles, cable runs, roof channels, coupling blocks, bogie frames and separate wheel discs. All moving components share one track-centred position.
- **Permanent way** — Polished rail heads on weathered webs, individual sleeper bays, mounting plates, drainage edges and two-aspect signals. A signal turns red while the train spans it. It displays occupancy and does not control the timetable.
- **Below the tracks** — Horizontal girders, cross ribs, riveted panels, utility runs, reflectors and hazard markings break up the underside. The R03 and F01 entrances share illuminated trim, a route diagram and a decorative reader. The elevated platform has a ribbed canopy, lift casing and rail infill.

The modelling and shaders live in src/render/corridor.ts, src/render/textures/night-express.ts, src/render/shaders/night-express.glsl and src/render/night-platforms.ts. The existing collision envelopes and passenger routes are unchanged.

## Walk from street level to Moon Garden

Coordinates below are **X, Z in metres** on the default map. South increases Z. Use V for walking only.

1. From the starting crossroads head west to **−48, 11** and face south into Ember Market. The stairs are on your right. Walk under the lanterns and listen to the street from between the shop walls.
2. Climb the switchback to **Market at 8 m**. Head south along the gallery to **−48, 40**. Turn left to **−45, 40** and climb back north to **Skywalk at 16 m**. The shops on the bridge are one way across.
3. Take the west stairs under the Moon Garden sign to **24 m**. Walk south along the timber deck. At **−48, 45**, step into either planted bay for a view down the street.
4. Continue to **−48, 66**, then turn east to the far lift. L calls the car. Inside, use K or the wheel to choose Street and L to descend. Head north through Iris Court to return.
5. For a second walk, enter the passage at **91, 27** facing west. Compare the blue rail district with the orange frontage of Night Tea at **28, 75**. Visit a covered lane in rain and listen as you step back out.

## Ride the network

T cycles through the original N07 bus and A02 air shuttle. Shift + T cycles through available additional routes. A local bus route can be skipped if no suitable stop is loaded. Cycle past the last route to clear the guide. F boards or joins a queue. Press F again to cancel waiting. On coaches, E requests the next stop or gets you off at the kerb.

| Service | Where to try it | What to check                                                                              |
| ------- | --------------- | ------------------------------------------------------------------------------------------ |
| M05     | 216, −12        | Westbound local with signed street stops                                                   |
| X09     | 125, 149        | Limited service on alternate blocks                                                        |
| C01     | 72, 1269        | Clockwise loop on eligible dry blocks with two free bays                                   |
| R03     | 173, 77         | Wait by the east pavement sign, ride above the road and return to the next usable entrance |
| F01     | 84, −79         | Queue beside the passenger pier, ride across the channel and return from the opposite bank |

Rail and ferry boarding places you on the moving observation deck. Look around during the trip. You leave automatically on arrival. Freight vessels are excluded. These rides have no walkable carriage or cabin interiors.

## Change catalogue

| Viewer section          | Changes to inspect                                                                                                                                                                                                                                                                  | Main source locations                                                                                                                      |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Night Arcade · 11 views | Amber catenaries at Ember, stepped cyan braces at Northline, planted pendants at Iris, an extra gallery, return stair, upper crossing and planted overlooks. Stair and deck contacts follow the walkable geometry. Upper routes depend on adjacent stations and overhead clearance. | src/core/skywalks.ts, src/render/skywalks.ts, src/render/night-galleries.ts                                                                |
| Passages · 9 views      | Discover facing walls 3–6 m apart on both axes. Look for projecting shop signs, strings of bulbs, garments, grilles and steam. Glazed lanes shelter the player. Pedestrians can cross a block where both paths to the pavement are clear and favour sheltered cuts in rain.         | src/core/passages.ts, src/core/foot-traffic-graph.ts, src/core/foot-traffic-walker.ts, src/render/laneways.ts                              |
| Shop windows · 8 views  | Tea tins and steamers, luggage lockers, pressure gauges and coils, parcels, seedlings, labelled bottles, records and books. The cases occupy blind walls with enough space and have solid contacts. The sign atlas has four designs per quarter.                                    | src/render/window-cases.ts, src/render/textures/laneway.ts, src/core/world.ts                                                              |
| Transport · 4 views     | Rail entrances, train movement and the ferry quay. Check the three new bus services in motion using the table above. Route boards, kerb reservations, passenger handling and guides use the service IDs. Rail motion, station demand and sound share timing.                        | src/core/crosstown.ts, src/core/night-lines.ts, src/core/rail.ts, src/core/harbour.ts, src/render/motors.ts, src/render/night-platforms.ts |
| Wider city · 6 views    | Eight quarter treatments with three facade rhythms each on eligible street faces. Look for pilasters, horizontal trim, seams, masonry, road aggregate, changes in window light and moving rain bands. The aerial and rooftop pictures are reference views for checking continuity.  | src/render/relief.ts, src/render/city-shaders.ts, src/render/shaders/wet.glsl, src/render/weather.ts                                       |

### Things to check in motion or by ear

- Walk across a chunk boundary, look back at the same balcony and follow a coach through a junction. The existing street grid, seeded building footprints and beacon sites are retained.
- Stand near the railway as a train slows and accelerates. Move around a corner from a sound source. Walls reduce gain and high frequencies. In data/audio.json, behind_wall_gain is a multiplier from 0 to 1 (default 0.38) and behind_wall_cutoff_hz accepts 80–8000 Hz (default 850).
- The 24 facade combinations reuse the existing building volumes. Displays are scenery. The larger proposed library of 80–120 standalone assets, a full set of unique landmark interiors and individual nightly schedules for every resident remain outside this pass.

## Verification record

The 38 original comparisons use e71abd0 as the baseline. The ten R03 close-ups use the city immediately before the rail detail pass. Both captures use the same Chrome camera, default look, 1104 × 621 viewport, 1.25 render scale and four-second render time. The simulation is held still for these pictures. A train may appear at a different location because its timing changed.

The new simulation checks in tests/night-lines.test.mjs and tests/skywalks.test.mjs cover all five new journeys, queue cancellation, rail spacing, audio limits, rain cover, both directions of the lower gallery and the upper walk to the far lift.

All 472 tests passed with pnpm test. The production build passed with a Vite warning about the main chunk exceeding 500 kB. Chrome checks passed for browser, graphics, pavement, traffic, motor, audio and performance. The benchmark used the same Radeon RX 9060 XT with 4× MSAA in both runs.

| Route   | GPU before, median / p95 (ms) | GPU after, median / p95 (ms) |
| ------- | ----------------------------- | ---------------------------- |
| Street  | 8.12 / 8.38                   | 8.26 / 8.44                  |
| Skyline | 4.02 / 4.24                   | 4.03 / 4.10                  |
| Storm   | 3.94 / 4.16                   | 4.01 / 4.09                  |
| Sky     | 2.94 / 3.01                   | 2.86 / 2.91                  |

Street frame time measured 12.0 / 12.2 ms in both runs. These are individual runs on one machine. The initial source logs are artifacts/night-before.log and artifacts/afterglow/rail/pre.log. The standard benchmark after the rail pass measured 8.32 / 8.82 ms of street GPU time. The default street camera is outside the track detail range.

### R03 rendering cost

The extra benchmark uses the same 1920 × 1080 Chrome setup and four fixed camera positions from the rail gallery. It compares the previous and revised corridor renderer with the same R03 timetable and revised station in both runs. The times include the full scene. Each row measures 90 frames after warm-up.

| Camera                  | GPU before, median / p95 (ms) | GPU after, median / p95 (ms) |
| ----------------------- | ----------------------------- | ---------------------------- |
| Beside the cars         | 8.67 / 8.97                   | 8.82 / 9.12                  |
| Looking along the track | 7.85 / 8.16                   | 8.31 / 8.54                  |
| Below the viaduct       | 7.82 / 8.05                   | 8.05 / 8.33                  |
| Observation deck        | 8.41 / 8.67                   | 8.62 / 8.97                  |

The biggest median GPU increase was 0.46 ms looking down the track. The observation deck's median browser frame interval changed from 6.1 to 12.1 ms. Its 95th percentile stayed at 12.2 ms, as it did in the other three views. The offline archive includes before-benchmark.log and after-benchmark.log.

A 300-frame repeat of the ride with Chrome's frame limiter and GPU vsync disable flags reversed the median frame interval difference (12.0 ms before and 6.1 ms after). Both runs again had a 12.2 ms 95th percentile. The GPU measurements were more consistent at 8.33 ms before and 8.67 ms after. The review includes both repeat logs. A separate streaming pass sampled 111 positions along both rail lines and between them, including negative coordinates, with no WebGL error.
