# City of Landmarks

Open **F2 → City of Landmarks**. Choose a destination, then **Full view** to hide the controls. **Return to current camera** restores the original view. The preview uses a separate game instance and leaves the player where they were. The 24 camera positions in [scenery-editor.json](../data/scenery-editor.json) are curated for seed 12345. Changing the seed or regional settings can move a subject out of frame.

For the local review, open [the comparison viewer](../artifacts/landmarks/index.html). Drag the divider or use Before and After. The first 24 views correspond to the panel. The last four cover street level, flight and both sides of the 64 m chunk boundary. The captures and [complete patch](../artifacts/landmarks/city-of-landmarks.patch) are local, ignored artifacts. The public showcase is unchanged.

[Compare the two cleared islands](../artifacts/landmarks/shores.html) with the first pass or [review the refinement patch](../artifacts/landmarks/refinements.patch) separately. Both former sites now keep their native trees and trails.

## River route

From spawn, head toward negative Z until you reach the broad river, then follow it east. The X coordinates below are metres east or west of spawn.

|    X | F2 destination       | Details to check                                                                 |
| ---: | -------------------- | -------------------------------------------------------------------------------- |
|  560 | Tidewheel            | Double rim, crossed spokes, 24 cabins that stay upright as the rim turns         |
| 1200 | Meridian Observatory | Splayed feet, twin observation galleries, tapered mast and beacon                |
| 1680 | Floodlight Stadium   | Elliptical stands, crossed perimeter truss, striped pitch, goals and light banks |
| 2000 | Glasswater Twins     | Tapered towers with opposing roof slopes and two illuminated skybridges          |

Each region keeps its last bridge span free and uses the broadest existing island among the remaining spans. Regions with no island stay empty. Each six-region cycle includes four designs and two natural regions. The island must fit the deck across its central section. A recessed retaining wall follows the deck, and trees stay outside its perimeter. The original island terrain, roads, plots, pickup sites and building collisions remain in place.

The new landmark structures and civic props are scenery. They have no new collision, rides, enterable rooms or landing surfaces. Players and aircraft can pass through them. Existing market interactions and rooftop puzzle routes still use the original simulation geometry.

## Neighbourhoods

Quarter centres use an independent seed and jitter within the middle half of each planning tile. Each ground parcel passes its quarter to the floors above it. The three existing street districts still determine frontage and signage. Quarters add a second scale of architectural detail and influence walking destinations via the existing nightly demand curves. Vehicle demand keeps the original network rules.

| Quarter           | Architectural detail                            | Local activity |
| ----------------- | ----------------------------------------------- | -------------- |
| Exchange          | Vertical fins and progressive office lights-out | Office         |
| Lantern Row       | Warm window lintels                             | Market         |
| Foundry           | Cross ties, brick and late-shift windows        | Depot          |
| West Gardens      | Trellis pattern and fewer occupied windows      | Residential    |
| Theatre Mile      | Animated marquee strips                         | Clubs          |
| Northline Central | Alternating floor bands                         | Rail           |
| Museum Quarter    | Masonry and grouped pilasters                   | Office         |
| Marina            | Paired horizontal rails                         | Quay           |

Waterfront and station access take priority when selecting pedestrian destinations. Quiet side streets generally retain residential demand. The update varies the apparent density of occupation. It preserves the underlying density and height of buildings.

## Civic spaces and roofs

Large plots with operating stalls retain the **Lantern market**. Other civic plots close to a bank get the **Quay promenade**. Inland, the quarter biases the choice of a **Winter garden**, **Compass plaza**, **Cascade fountain**, **Streetball court**, **Sculpture walk** or **Crane yard**. Crane yards are limited to Foundry and Northline Central. The centre of each plot remains open for the pickup. The compass plaza keeps the existing bench arcades.

The existing local height comparison selects the roof winners. A quarter of seed values retain the original clock, gallery or terraces. Other winners get one of twelve perimeter frames.

| Form                      | F2 destinations                        |
| ------------------------- | -------------------------------------- |
| Curved or pitched ribs    | Lyre, Catenary, Butterfly, Sail, Vault |
| Spires and serrated edges | Needles, Diadem, Sawtooth              |
| Circular galleries        | Halo, Helix                            |
| Stacked tiers             | Setback, Lantern                       |

## Diff guide

| Area                   | Files                                                                                                                                                                          | Review focus                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| Placement              | [places.ts](../src/core/places.ts), [worldgen.json](../data/worldgen.json)                                                                                                     | Independent random draws, negative coordinates, region edges, island selection    |
| People and parcels     | [frontage.ts](../src/core/frontage.ts), [city-life.ts](../src/core/city-life.ts), [foot-traffic.ts](../src/core/foot-traffic.ts)                                               | Inherited quarter and pedestrian demand                                           |
| Facades                | [city-shaders.ts](../src/render/city-shaders.ts)                                                                                                                               | Packed quarter and district index, illuminated motifs and night cycle             |
| Roofs and plazas       | [landmarks.ts](../src/render/landmarks.ts), [crowns.ts](../src/render/crowns.ts), [public-spaces.ts](../src/render/public-spaces.ts)                                           | Frame profiles, pavement inlays, open pickup space                                |
| Island geometry        | [river-models.ts](../src/render/river-models.ts), [metalwork.ts](../src/render/metalwork.ts)                                                                                   | Indexed design templates, local pivots and finishes                               |
| Streaming and lighting | [river-terrain.ts](../src/render/river-terrain.ts), [river-landmarks.ts](../src/render/river-landmarks.ts), [river-landmarks.glsl](../src/render/shaders/river-landmarks.glsl) | Shared meshes and materials, physical-eye fades, wheel motion and wet reflections |
| Configuration          | [config.ts](../src/core/config.ts), [scenery.json](../data/scenery.json)                                                                                                       | Wheel period and palette validation                                               |
| Preview                | [scenery.ts](../src/ui/scenery.ts), [scenery.css](../src/ui/scenery.css), [scenery-editor.json](../data/scenery-editor.json)                                                   | Camera navigation, named colour swatches, missing café spacing range              |
| Tests                  | [places.test.mjs](../tests/places.test.mjs), [scenery.mjs](../tests/scenery.mjs)                                                                                               | Geometry, site stability, default cameras, F2 controls and return                 |

## Performance sample

Chrome at 1920 × 1080 on the same Radeon RX 9060 XT, using the standard performance route. Times are milliseconds. This fixed route samples steady rendering and does not measure first-time mesh construction or a close pass by every landmark.

| Route   | Median frame before / after | Median GPU before / after | 95th percentile GPU before / after |
| ------- | --------------------------- | ------------------------- | ---------------------------------- |
| Street  | 32.2 / 31.2                 | 31.80 / 29.55             | 35.01 / 33.47                      |
| Skyline | 32.3 / 31.3                 | 7.75 / 7.81               | 7.97 / 8.12                        |
| Storm   | 32.2 / 31.2                 | 7.71 / 7.64               | 7.92 / 8.09                        |
| Sky     | 32.4 / 31.3                 | 4.29 / 4.22               | 4.46 / 4.52                        |

## Tuning and verification

- In **worldgen.places**, `quarter_m` defaults to 224 m and accepts one to eight major road spacings. `spans_per_region` is an integer from 3 to 8, including the free span. The default is 3.
- `waterfront_fraction`, `station_fraction` and `promenade_fraction` are each in [0, 1]. They multiply the major road spacing to give the maximum distance to a bank, rail line or promenade bank respectively.
- Under **F2 → City**, `quarter_colors` follows the quarter table above. `wheel_period_s` controls one revolution in 60–360 seconds. The new frames are capped at `crown_span_fraction` times the shorter roof span (0.25–1, default 0.44). Existing crown height, square lighting, district strength and detail ranges still apply.
- Run `pnpm test` and `pnpm build`. With Chrome and `pnpm dev` on port 5181, run `pnpm test:scenery`, `pnpm test:graphics`, `pnpm test:pavement` and `pnpm test:performance` individually.
- The local review compares commit `eda5e62` with the working tree. Both use Chrome, seed 12345, difficulty 0, Default, 1280 × 720, 100% render scale, wet reflections and render time 4 s after furnishings load. The pose files record eye X, Y and Z in metres followed by yaw and pitch in radians.
