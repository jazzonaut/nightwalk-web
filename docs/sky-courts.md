# Sky Court and the S30 network

[Visual catalog](../artifacts/sky-courts.html) · [Ride film](../artifacts/court-ride.mp4) · [Architecture](architecture.md) · [Verification](verification.md)

S30 turns a pair of existing high-rise frontages at each end of a block into a station. A public street at market height links the two ends. A second street above it has a planted common, two lift landings and berths for the next district. Taller residential sites can support a third street between them. The original boulevard, shops, kerbs, bus routes and ground-level addresses stay in place.

## Fan Vault II

On the default seed stand near X −2.3, Z 492.5 at street height and face north along −Z. Look up towards the south entrance of Sky Court. Triple-deck courts offset the centre lantern on the north entrance to leave room for climbing aircraft. The inner face serves the existing longitudinal tram and boarding platforms. Compare the outer facades at The Underpass (X −640) and Crescent Junction (X 640, Z −492.5).

The Blender reference at `C:\Stuff\NW\ArtDeco\Generator\Fan-Vault\II` has a transverse train. Nightwalk gives its three glazed bays to a fixed gallery above the boulevard. The moving tram follows the original timetable. The elevated road limits the crown height, so steep approaches use a single central reading floor.

- [Court sections](../src/core/sky-courts.ts) define the meridian, clearance envelope, side braces and rain cover. Keep the rear face beyond the lift sweep. `fanExtent` includes the projecting roof and is used by both streaming and visibility.
- [Fan construction](../src/render/models/fan-vault.ts) uses the study's twenty angular panels, six horizontal courses and flared profile. Both ends share the arch and gallery casting. The station side uses a parabolic return with the same six courses. Match `fanKit.returnRatio` in the collision profile and keep trim inside the 0.91 m lift clearance. The closest drums have a 160 mm joint, so the end jambs turn inward and the mouldings taper to a 65 mm projection on each side. The profile cache depends on the market height, reach and central crown height.
- [Moonport finishes](../src/render/shaders/moonport.glsl) read continuous panel coordinates from the pivot attribute. Finish 52 shades the fluted enamel and lamps. Finishes 53 and 54 map the room atlas around the reading rooms and lower gallery respectively.

## Tea Crescent

See [Building an architectural family in Nightwalk](architectural-families.md) for the Blender studies, procedural reconstruction and review checklist.

On the default seed, take the Crescent Junction lift to the market. Tea Crescent is on the west promenade at X 633.75, Y 30, Z −385.5 metres. Walk north to the Comet platform, or turn left between the fluted columns to reach the tea counters.

The worldgen setting `sky_courts.tea_bays` limits each arcade to 1–12 six-metre bays. Short sites reserve the two ends for the station arches before fitting complete bays.

Each stall has a shopper. Set `street.tea_walker_spacing_m` in `data/scenery.json` between 6 and 36 metres to control passing foot traffic. The default 11 metres gives seven walkers over the two lanes of a six-bay market. The shared walking speed and browsing time control the gait and stops. `src/render/tea-visitors.ts` samples both the commuter rig and its contact shadow from the same clock. These are ambient residents, so they leave boarding queues and player movement alone.

`src/render/models/tea-botany.ts` supplies the curled leaves and hanging stems at arm’s length. The layered flowers use the Blender atlas. Pendants contribute to the existing shop light pool, controlled by `street.shop_spill`. The port shader uses the bay centre and market height for the brass reflections and paving.

Use `teaArcade` in `src/core/sky-courts.ts` for contacts and cover. The matching model in `src/render/models/tea-crescent.ts` separates permanent geometry from close furnishings, instanced stock and garden sprays. The curves in `src/render/models/tea-arcade.ts` share one bow profile for the bar, canvas and shelving. The rear stays flush with the cabinet. The projected face stays within 13 cm of the collision box. `teaFixtures` instances the dome, ribs and planter trim once per bay. Keep those instances translation-only so the lighting shader can work in local metres. The two market hats in `src/render/outfits.ts` use the stroller's head and torso joints. Street walkers who never carry umbrellas or phones and have no regular prop share the market wardrobe. Their seeded variant selects a fedora, cloche or uncovered head. Hats replace the built-in cap and bring a scarf and coat detailing. Only visitors inside Tea Crescent receive the additional counter lighting.

Keep the two rows of four cultivars in sync with `tests/bake-tea-garden.py`. The shipped atlas works without Blender. To regenerate it from the original study with Blender 5.3, run this from the repository root in PowerShell.

```powershell
blender -b "C:/Stuff/NW/ArtDeco/Generator/IV/Tea-Crescent-IV-72.blend" --python-exit-code 1 -P tests/bake-tea-garden.py -- "$PWD/src/render/textures/tea-garden.png"
```

## Driving the elevated grid

[Road map and six chase-camera views](../artifacts/skyway-guide.html)

From the starting court, head south to Z 320, then east along the boulevard. Approach X 320 in the outside eastbound lane. The signed ramp starts at X 339 on the south side. It climbs above the train tracks and merges at X 605. Turn right at X 640 to continue south on the next elevated boulevard. To descend, approach the same fork travelling west on the upper street. The return slip joins the westbound surface lane at X 339. These directions use the default seed and metres.

| Action                                                 | Default control                   |
| ------------------------------------------------------ | --------------------------------- |
| Board a nearby car or exit to its roof                 | F                                 |
| Take the wheel with free steering                      | G                                 |
| Take control with lane guidance                        | Shift + G                         |
| Accelerate or brake in guided mode                     | W or S                            |
| Request the next elevated left or right in guided mode | A or D, repeat to cancel          |
| Request the next eligible ramp in guided mode          | M, repeat to cancel               |
| Hand back control                                      | G while aligned with a clear lane |

In free driving, steer onto the ramp and through the junctions yourself. The guided exit request works on westbound cross streets with a descending slip. Follow the signs or use the map to find one. The long-distance motorway retains its own interchanges and uses the same surface streets. There are no direct interchange ramps between the two elevated networks.

### Layout and traffic

- `skyway-layout.ts` reserves cross streets on major road rows. The default grid has north–south streets every 320 m and targets east–west crossings every 640 m. Crossings shift away from Moon Port river corridors. The network streams even when no stations are in view. Street ramps require a long outside lane and a dry block.
- `skyway-network.ts` builds directed paths from signed block addresses. Adjacent blocks share lane endpoints. `skyway-grade.ts` limits deck height beneath the motorway, and lower station halls compress their arches to suit. `skyway-access.ts` supplies the approach, taper and tyre support samples for each pair of ramps. The shell and connector meshes use those same profiles.
- At both ends of each motor hall, tiled panels cover the exposed slab edges down to the bearing above the market arch. The bronze grilles and lights share the station mesh. The `portal` and `hall` captures show the approach and interior.
- The two through lanes replace the old turning drums. Express traffic uses the street fleet, weather controls and junction signal timing. Cars yield at ramps and reserve space through the crossing before entering. Address-based seeds reproduce the road layout. Live traffic changes with the simulation and player actions.
- `tests/skyway.test.mjs` exercises signed seams, clearances, vehicle separation, manual steering, boarding and guided rejoining. `node tests/skyway-drive.mjs` runs two separate Chrome trips with a controlled starting car and live traffic. It saves the climb, turn and descent in `artifacts/skyway-*.jpg`. The browser drifter check climbs at the open junction before turning on forward thrust. The ground mist check looks down at the same intersection from X 8 to keep its sample off the new deck.

### Connected grid performance

Median frame intervals in milliseconds from Chrome on Intel Graphics 0x7D67 at 1920 × 1080. The regular district benchmark uses 30 warmup and 90 timed frames per camera. These are rendering samples with a fixed game clock. They do not measure simulation time during a full drive.

| Camera       | Earlier Ultra | Connected Ultra | Connected Medium |
| ------------ | ------------: | --------------: | ---------------: |
| Arcade       |         116.6 |           116.7 |             33.3 |
| Tram saloon  |          83.4 |           100.0 |             33.3 |
| Upper common |          50.0 |            50.0 |             16.7 |
| Crossing     |          83.4 |           100.0 |             33.2 |

In a second Ultra run, hiding only the connector meshes reduced median GPU time at the crossing by 4.29 ms, at the common by 2.28 ms and in the saloon by 1.47 ms. It increased the arcade measurement by 5.16 ms. This shorter 45-frame comparison includes occlusion changes and run-to-run variation. Medium remains the better choice here.

## Earlier elevated avenue study

[Compare twelve matched views](../artifacts/skyways.html) · [Watch the traffic](../artifacts/skyways.mp4)

Look east from the Sky Court incline, or fly to (645, 59, 103) and look north along the Underpass bend. The road is solid. To fly a drifter over the starting district, climb above the roofline in the open junction before accelerating along the boulevard. At (633.75, 30, 80), walk either way to check the market arch. The stepped masonry that cut into those approaches is gone. Deck trims, terrace edges and the shop canopy now have separate surfaces to reduce flicker.

Each eligible S30 district gets a through street. Its address selects one of four road profiles, one to three curved bays, the deck elevation, the residential height and the initial traffic mix. Sky Court limits the bend to leave the incline clear. The same address regenerates after eviction. Districts recur in new combinations as the player travels, with gaps wherever anchor buildings or clearances rule out a station.

- `src/core/skyway.ts` defines the street section, the east facade and lane positions. The residential gallery is accessible by flight. The street wall, roof and soffit follow `galleryBack`. Court siting reads the original parcels from `building-plan.ts`. After siting, `buildings.ts` reserves the terminal wings, fan vaults, east gallery and links, west arcade, tea houses, common and curved ribs. Upper floors step back from these structures to leave `planner.alley_m` beyond the opposite balcony guard. Supports connect to the lower walls, which omit projecting signs and facade relief on the attachment side. Ground-floor entrances stay on the pavement. If the remaining wing would be too narrow, the building ends on its last supported terrace. The station wings and gallery share two bearings at each end. Long spans carry a glazed arcade on an elliptical arch. Keep the centre clear for flight when changing the profile in `archSpring` or the matching contacts in `sky-courts.ts`. The stone returns and planting live in `src/render/models/gallery-exterior.ts`. Its lit doorways and rooms are scenery.
- `src/render/models/skyway.ts` sweeps adjoining strips along the same curves. Cars, residents and hanging plants reuse the fleet, commuter and foliage batches. Each district uses an independent decoration seed.
- `tests/skyway.test.mjs` walks both market approaches, samples vehicle footprints at the merge and regenerates distant neighbourhoods. Set `SKYWAYS=1` for `node tests/sky-courts.mjs` and `node tests/court-atrium.mjs` to rebuild the comparison. Preserve the earlier capture as `artifacts/court-oldway-*.jpg` before making the later `court-way-*.jpg` captures.

### Elevated avenue verification

In Chrome on Intel Graphics 0x7D67 at 1920 × 1080 with 4× MSAA, `COURTS=on pnpm test:performance` gave these frame intervals in milliseconds. Each column pair is a single run. Visibility changes and GPU load affect the comparison, so the numbers describe these cameras only.

| View         | Earlier median | Revised median | Earlier p95 | Revised p95 |
| ------------ | -------------: | -------------: | ----------: | ----------: |
| Arcade       |          133.4 |          116.6 |       166.8 |       116.8 |
| Tram saloon  |          116.7 |           83.4 |       150.1 |       100.1 |
| Upper common |           66.7 |           50.0 |       149.9 |       116.7 |
| Crossing     |          116.6 |           83.4 |       133.5 |       100.2 |

The default seed produced all three families and all four bend profiles around both (32000, −45000) and (−32000, 45000) with a 1500 m query radius. The positions are horizontal world coordinates in metres. The market regression checks the baked arch triangles at all three sample districts and walks the full bridge from its midpoint in each direction at The Underpass.

## Tram corridor

At Sky Court, fly to (1.75, 35.9, 62) and face south towards the arch. Check the reverse approach from (−2, 36, 103), then walk the market platform at X −5. The train and portal should be easy to pick out against the housing. The shops stay brighter than the apartments.

The west arcade uses two windows per pilaster bay starting above the market terrace. The east windows match the curved frontage posts. Finishes 55 and 56 read the bay width and sill elevation in metres from the two pivot components. Keep the lamp rows broken at the balcony centres and group planting at the returns so the open railing remains visible.

The motor deck tapers under its outer edges. Its full-width collision envelope, centre depth and driving surface remain fixed.

## West galleries art pass

[Compare the earlier and revised court](../artifacts/sky-court-atrium.html) in twelve matched Chrome views. A good place to see the change on foot is the west walk at L08. Watch the night tram approach, then look back towards the shops. On the incline, face west for the stepped residential gardens. Follow the inlaid compass around the trees on L30.

The reference was the vertical composition in _Inland Atrium of the Hanging Tram_. The long night tram now follows a bend in three sections. Each pair of saloons meets at a joint on the guideway, with a plate over the gap. The line straightens at both ends so the doors meet the original thresholds. At Crescent Junction, the single Comet car climbs and bends east around the market walk. Watch a passenger board at the south arcade, cross the cabin and wait on the north platform for a return trip. The new west frontage fills the space between the market and Lantern Row, with warm display windows, a ribbed soffit, folded awnings and a crescent at each end of the upper shops. These new displays and private balconies are scenery. The six public shop bays on L19 remain open. The elevated avenues pass followed this study.

- `terraceLevels` in `src/core/sky-courts.ts` defines the seeded balcony profiles, including which ones accept planting. Rounded returns use short collision strips. The arcade and shelves participate in rain cover. Only sites with Lantern Row get the additional west stack.
- `src/render/models/court-atrium.ts` caches castings by plan and reuses their side faces for trim. It bakes the curved bridge supports, residential bays and terrace ledges into the shell. Foliage, lanterns and the brass garden compass use the close-range batch and an independent decoration seed.
- The tram windbreak follows the existing gate clock. The glass shader adds exterior reflections and interior light on the two long sides, leaving the view from inside unobstructed. The street lift columns sit inboard so the pharmacy blade sign stays visible while the lift is parked.
- `tests/sky-courts.test.mjs` checks the three walking lanes against baked triangles and lamp positions and verifies shelter under the arcade. The normal graphics check covers the pharmacy sign.

For a new comparison, set `ATRIUM=1` and run `node tests/sky-courts.mjs` on both revisions using the same poses. Before the second capture, copy the first run's `artifacts/court-new-*.jpg` camera files to the corresponding `court-first-*.jpg` names. Run `node tests/court-atrium.mjs` after the second capture. Clear `ATRIUM` for the regular district catalog, then run `node tests/court-catalog.mjs` to include the link. All the captures stay in the ignored artifacts directory.

## First trip

In Explorer, hold **Shift** and tap **T** until **S30** appears. Follow the arrow. Use the same combination once more to dismiss the guide if it covers the floor board. With the default seed 12345, the first entrance is at X −331.2, Z 15.2. Face south, towards increasing Z. Wait for the bar to open, walk into the middle of the car and release movement. Follow the exit indicator when the car stops. All S30 rides use walk-on boarding.

| Level at X −320, Z 77.5 | Where to go                                                                                                                                                                                                                                              |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Boulevard               | Both entrances are on the west pavement. The street board points towards a nearby surface service.                                                                                                                                                       |
| L08, 30 m               | Leave towards the interior of the block. The night tram runs between the two markets. The west footbridge runs parallel to the train. For a direct ride to the gardens, cross the concourse to the east lift.                                            |
| L19, 71.25 m            | Take the incline just east of the tram at North Arcade. It arrives at the south end of Lantern Row. Walk west for the shops and local garden lift. The shop street leads back to another local lift at the north end.                                    |
| L30, 112.5 m            | Walk the east bridge. Turn towards the trees halfway across to reach the common. Use **X** near a bench to sit or stand. Look for an outward-facing liner sign at either end of the district. The southern service arrives in the next court near Z 880. |

**Crescent Junction** near X 640, Z −402.5 wraps curved ribs around the short Comet service. **The Underpass** near X −640, Z 80 carries a residential crosspiece over a keyhole opening and the long night tram. Both have a walkable market, upper garden street and exterior lifts. Addresses describe the middle of a district. The map in the catalog lists each northern entrance and the next destinations.

The original ride film predates the west galleries. The comparison viewer and the catalog stills show the new artwork. The film follows 131 simulated seconds from the entrance through the incline, local lift and interdistrict liner. It cuts out some walks and waits. Chrome rendered the frames with the game camera. Blender encoded the silent 77-second edit at 20 fps. Playback rate says nothing about live frame rate.

## City planning

- `src/core/sky-courts.ts` considers the non-rail north–south major avenues at 320 m intervals, divided into 160 m road spans. A station needs two overlapping dry, level frontages and a free entrance. Each district needs four anchor building IDs and enough distance for the longer train. The planner excludes channel and motorway conflicts, checks street fixtures and shelters, and keeps space for the corner frontage. Candidate addresses include negative coordinates. The bounded cache also remembers rejected sites.
- The city seed and address determine the service, shop stock, apartment ledges, crown heights and colours. The planner uses the existing building generator without consuming additional draws from it. A tall anchor or a seeded selection favours Sky Court. The other two designs use the same circulation rules.
- `src/core/sky-links.ts` pairs adjacent gardens along the same boulevard. It searches past the active chunks so the floor stays under a rider even with both stations out of view. Cars travel in both directions. The cubic timetable limits peak horizontal and vertical speed, including on routes between different storeys. A terminal without a reachable neighbour keeps a closed railing. Riders can descend to street services.
- `src/core/port-transit.ts` shares timing and moving floors with P04. Both rendering and collision derive boarding sides from the same functions. Street lifts open on opposing sides, upper lifts return passengers to the same concourse, and trains open only at the platform end. The HUD uses the simulation clock. Air traffic reserves clearance over each district and route while low median traffic keeps the undercroft.
- The default seed has 41 district centres in the square from −2000 to +2000 m on both axes. Of these, 21 are Sky Courts, 16 are Underpasses and four are Crescent Junctions. All have a liner. In a larger sample of boulevard columns −16 through 16 and road spans −32 through 31, 249 districts had both departures, 50 had one and three had neither. At the three isolated northern entrances, the closest N07 kerb was 7–12 m away in the simulation. The mix varies outside this sample.

## Extending the kit

`data/worldgen.json` supplies `sky_courts` through the core configuration. Restart the simulation after changing the plan. Lengths are metres, times are seconds and floors count from the boulevard.

| Setting                              | Default    | Relationship                                                                                                                                                           |
| ------------------------------------ | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enabled`                            | true       | Switches local sites and through routes together.                                                                                                                      |
| `traffic_speed_mps`                  | 8          | Straight lane speed in m/s, 5–10.                                                                                                                                      |
| `turn_speed_mps`                     | 3.6        | Turning speed in m/s, 3–5.                                                                                                                                             |
| `traffic_spacing_m`                  | 28         | Target spacing in metres, 24–52. Live density also scales with the road traffic setting.                                                                               |
| `market_floor`                       | 8          | Integer giving at least 30 m of height with the facade storey height.                                                                                                  |
| `upper_floors`                       | 20, 24, 30 | Nonempty list of integers up to 48 with at least 32 m above the market. Put the tallest option last for Sky Court. Lantern Row requires a difference of at least 60 m. |
| `comet_bend_m`                       | 1.24       | Peak eastward bend for both trams, 0 to 1.4 m. Short runs reduce the bend to limit the angle at the joints.                                                            |
| `comet_climb_m`                      | 1.8        | Height gained at midspan, 0 to 2 m. The level cabin stays below the motor deck.                                                                                        |
| `minimum_run_m`                      | 32         | At least 20 m. Leave room within a major road span for the long train, both platforms and lift cars.                                                                   |
| `liner_spans`                        | 12         | Integer from 1 to 12. Bounds the address search in each direction and the allowed gap between stops.                                                                   |
| `liner_speed_mps`, `liner_climb_mps` | 32, 6      | Peak speed limits from 1 to 48 m/s. The liner takes at least the shared local ride time.                                                                               |

Car dimensions, 6 s dwell and 14 s local trip come from `moonport`. The two systems can be enabled independently. Keep the platform cross-section in `courtKit` consistent with the car envelope when changing dimensions.

Use the role-tagged contacts in the core for anything a walker should touch. Update the shell in `src/render/models/sky-courts.ts` and the matching role in the clearance tests. Keep small props in `court-detail.ts`. This separates the long-range silhouette from the short-range shop stock, lamps, trees and seating. The Sky liner has its own shared model variants. The renderer culls a whole court only when both the main and wet reflection views miss its bounds. Liners stream separately so an approaching car can appear before the station. The renderer reuses P04 materials, carriage parts, foliage and the pedestrian batch. Station signs use a local canvas atlas. Steam, lamp glow and falling petals fade with distance to the physical eye.

The public decks and shop fronts are enterable. Apartment windows suggest occupied rooms. Private apartment interiors, shop purchases and persistent journeys for the decorative residents are outside this pass. The liner network runs along each boulevard. Surface transfers still matter for travel across the city. Contact boxes approximate ornamental curves and trim.

## Verification and captures

With Node 24, pnpm 10.6.5 and Chrome, run `pnpm dev --port 5181` in another terminal. Keep the following commands separate from other GPU workloads.

```powershell
pnpm test
pnpm build
pnpm test:graphics
pnpm test:pavement
node tests/sky-courts.mjs
node tests/court-journey.mjs
node tests/court-survey.mjs
node tests/court-catalog.mjs
$env:COURTS='off'
pnpm test:performance
$env:COURTS='on'
pnpm test:performance
Remove-Item Env:COURTS
pnpm test:performance
```

The test suite checks swept cabin volumes against the anchor buildings, collision geometry and individual shell and furnishing triangles at the three example stations. It samples 101 poses for the incline. Other checks include air traffic, invalid settings, regeneration after eviction, shelter, resting, the shop walk and an out-and-back liner ride through signed chunk boundaries. The separate survey replays the nearest sloping trip and the longest departure to the south in the 302-district sample. The longest covers 1817.8 m horizontally and descends 22.5 m from L30 to L24.

The catalog generator embeds 20 matched comparisons and an entrance guide from the capture run. It includes a video player when the sibling MP4 exists. To rebuild the film, use the following commands with Blender 5.3 installed. The frame directory and both deliverables live under ignored `artifacts/`. The existing Nightwalk showcase stays separate.

```powershell
$env:COURT_FRAMES='1'
node tests/court-journey.mjs
Remove-Item Env:COURT_FRAMES
& 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe' -b --factory-startup --python-exit-code 1 --python tests/court-movie.py
node tests/court-catalog.mjs
```

## Measured performance

### West galleries comparison

Matched Chrome runs at 1920 × 1080 with S30 enabled on the same Intel GPU, Ultra and 4× MSAA. The first column of each pair is the earlier Sky Court. The second is the revised version. Timings are in milliseconds. Use these as individual runs, not a frame rate guarantee.

| View     | GPU median      | GPU p95         | Frame median  |
| -------- | --------------- | --------------- | ------------- |
| Arcade   | 115.35 → 119.48 | 132.88 → 148.33 | 116.7 → 116.7 |
| Saloon   | 88.15 → 91.17   | 106.39 → 111.40 | 83.5 → 99.9   |
| Common   | 55.38 → 58.55   | 63.00 → 89.46   | 50.1 → 66.6   |
| Crossing | 88.56 → 87.59   | 94.78 → 105.11  | 83.4 → 83.4   |

An intermediate build measured 106.51 ms median GPU time at the crossing. The final trim geometry omits the hidden top and bottom faces of each metal band. GPU timings varied across runs, and the longer frames at the common still warrant attention.

### Original S30 rollout

Chrome on Intel Graphics 0x7D67, 1920 × 1080, Ultra with 4× MSAA. Each sample has 30 warmup frames and 90 timed frames. Times are milliseconds, lower is better. The first four rows compare the original build with the finished build. The last four compare the same S30 cameras with the districts disabled and enabled. A new deck can hide a large area of expensive city shading, so gains are specific to those views.

| Camera   | GPU median      | GPU p95         | Frame median    | Frame p95       |
| -------- | --------------- | --------------- | --------------- | --------------- |
| street   | 102.73 → 104.18 | 105.09 → 106.06 | 100.00 → 100.00 | 249.90 → 283.50 |
| skyline  | 36.83 → 37.42   | 38.35 → 40.05   | 33.40 → 33.50   | 83.30 → 67.00   |
| storm    | 37.13 → 37.26   | 39.96 → 38.49   | 33.50 → 33.40   | 83.20 → 67.00   |
| sky      | 23.71 → 23.20   | 25.00 → 24.56   | 17.00 → 16.90   | 33.40 → 33.40   |
| arcade   | 107.04 → 110.41 | 108.86 → 112.10 | 100.10 → 116.60 | 116.90 → 116.90 |
| saloon   | 98.03 → 81.24   | 99.77 → 82.68   | 100.00 → 83.30  | 116.60 → 100.00 |
| common   | 61.86 → 50.71   | 64.27 → 52.78   | 66.60 → 50.00   | 133.20 → 100.00 |
| crossing | 98.61 → 84.87   | 101.21 → 86.83  | 100.00 → 83.30  | 116.70 → 100.00 |

The arcade adds 3.37 ms of median GPU work. Its median frame interval shifts by a display refresh. Testing the district bounds against both camera volumes avoids offscreen draws, but has little effect while looking directly at the station. The 42 matched JPEGs were byte-identical across that optimization. The standard street view remains expensive and uneven. A repeat Ultra run measured 100 ms median, 266.7 ms p95 and 104.26 ms median GPU time on that street. Plan for frame pacing work on integrated graphics.

**For this machine, try Medium.** With S30 enabled the median frame interval was 33.1 ms at the arcade and 16.7 ms in each of the other three district views. The corresponding p95s were 50.0, 33.5, 16.8 and 33.5 ms. Reproduce with `LEVEL=Medium` and `COURTS=on`. The game still uses the original defaults.
