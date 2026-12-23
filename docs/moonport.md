# Moonport · river architecture and P04

[Open the local visual review](../artifacts/moonport-review.html) on the authoring machine. The gallery and raw captures are ignored by Git.

At water level, the two foundations frame the ferry passage. Each has recessed stone bays and bronze grilles with fanlights. Amber strips mark both entrances. The bays are sealed, and the original solid foundations still define collision. Check the waterline and passage captures after changing the port shell.

## Take the route

Start Explorer and cycle **Shift + T** until **P04** appears. Follow the guide to the quay. The guide clears on arrival. If the car is out, wait on the quay until the boarding prompt appears. Walk down the centre of the car and stop. No board key is required. Each ride takes 14 seconds and each stop lasts six seconds.

At the gallery, step forward toward the arch. The centre path leads out onto the bridge. To go up to the tea bar, stay on the gallery, walk east past the centre path and turn back toward the quay to board the lift. Exit toward the building again at the top. Reverse the trip to come down. The cars have open ends. Walking out in motion can drop you into the river.

**To cross the river**, follow the centre path through the opening instead. When the express arrives at the bridge, walk through the carriages toward the other bank. Leave through the far end at North Station, turn west to the bank lift, then turn north to board it. Step off toward the north quay at street height. In reverse, leave the north lift to the south and walk east along the platform to the train. Wait for the next vehicle if the countdown is short. The timetable repeats every 40 seconds.

For seed 12345 the first entrance is near **X 60, Z −76.6**, about 98 m from spawn. The gallery is 42 m above street level and the lift at X 100 reaches the 88 m roof. These are sample coordinates. The guide looks up nearby entrances even outside the loaded chunks and can be unavailable if there is no suitable site in its search area.

## What changes

- **Blender pass IV** is the art reference. The asymmetric terraces step around the opening. Trailing plants, lanterns, tea rooms and patrons give the planted wings a different scale from the main wall. Seed 72 has a hero camera and a separate tea terrace view. The script, scene and images live beside the prior passes under `C:/Stuff/MoonPort/MoonGate/` on the authoring machine. The separate Upper Crossing composition stages a suspended three-car train, a quayside passenger, distant vessels and a lower viaduct around the same generator. Both Blender studies are independent of the Vite build.
- **Nightwalk** reconstructs the design with a lightweight local mesh and material. Three opening families (Moon Gate, Lantern Court and Twin Moons) combine with different side towers, planted terraces, keyhole cuts, roof rings, stepped crowns and spires. Hanging Gardens replaces the masonry arch with staggered glasshouses and suspended planted decks. A tall court with the spire variant becomes an open High Viaduct. Different sites can repeat a family. Seeded variation continues as the player explores new river reaches.
- **Transport** uses a suspended gondola to the gallery and a separate roof lift. Paint, window divisions, handrails and ceiling lamps distinguish the cars. Where clearance allows, a three-car suspended express and north bank lift complete a crossing. The express uses a straight beam, continuous walkable floor and one moving mesh. The curved approach, posed passengers and foreground balcony belong to the Blender study. All P04 services run locally on each building, independently of the shuttles, ferry and rail schedules. They do not carry simulated commuters or connect different port sites.
- **Limits** include decorative rooms behind windows, static tea staff and planting, and approximate contacts around curved openings. The upper crowns are landmarks for flight. The main roof is the highest regular pedestrian stop. Ordinary building IDs and generation draws stay unchanged. New masonry can block a line of sight or a cable that previously crossed open water. Moving cars support players but do not participate in static world ray queries.

## How to extend a building

1. Start with `src/core/moonport.ts`. Candidate addresses are signed waterway and road-span indices. Every fourth waterway is sampled at the region interval. The bank, landform and motorway checks reject unsuitable sites. The north extension requires another dry landing, motorway clearance and room for both train positions. The bounded cache holds 96 successes or misses. Hash a new independent salt for a new feature so existing random draws keep their meaning. Changing the length of a random choice list can remap old sites.
2. Add load-bearing pieces in the local plan. Coordinates are metres relative to the river centre at street height. The builder takes a bottom height and stores a centre. Keep the shipping channel, gallery and all landing thresholds clear. Update site bounds if a piece extends beyond its span. Each overlapping cell receives static contacts for player movement and for rays after eviction. Curved walls use 32 strips per semicircle with midpoint box contacts and sloped render faces.
3. Add shapes and colour in `src/render/models/moonport.ts`. Bake fixed features together. Reserve a separate mesh for each independently moving part. `src/render/moonport.ts` owns the shared shader, streamed geometry lifetime and car transforms. `src/render/shaders/moonport.glsl` uses the physical eye fade, city atmosphere, masonry texture and local window parallax. Opaque shells render early to avoid shading the city behind them. No Blender file is downloaded.
4. For another service, define endpoints and phase in `src/core/port-transit.ts`. Use the same eased simulation clock in movement and drawing. Add landing clearance, HUD directions and a walk-on test in both directions. Check skycraft clearance in `src/core/traffic.ts` and guide selection in `src/core/street-play.ts`.
5. Exercise a negative address, revisit a site after eviction and capture a matched view. Keep the grid and the existing renderer until profiling identifies a specific bottleneck. A larger streaming cell does not add architectural detail.

## Layout audit

For seed 12345, a square query extending 8.5 km in each direction from the origin returned 176 sites and 17 distinct site names. Of those, 164 had the north extension and 12 used the shorter route. The automated test checks the swept cabin bounds against each site's own static contacts. It excludes a 1 mm surface margin at boarding thresholds. This test catches blocked platforms and guideways. It does not check every decorative mesh, NPC trip or player-created cable.

## Settings

Edit `moonport` in `data/worldgen.json` and reload the world. Setting `enabled` to `false` switches off the kit and guide destination. The validator rejects invalid dimensions at startup.

| Key                                        | Units and constraints                                                                                                                                                             |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `radius_m`                                 | Ordered pair of radii from 16 to 40 m. Defaults to 21–28 m.                                                                                                                       |
| `pier_width_m`                             | At least 12 m. Maximum radius plus pier width and 6 m clearance must fit between the span centre and road crossing.                                                               |
| `depth_m`, `gallery_m`                     | Main wall depth 12–32 m and exterior walkway depth 4–10 m.                                                                                                                        |
| `channel_half_width_m`, `channel_height_m` | At least 8 m on each side and at most the minimum radius minus 3 m. Clearance height 8–18 m.                                                                                      |
| `tram_offset_m`                            | Signed lateral offset. Negative puts the gondola west and north bank lift west, with the roof lift east. Keep half a car width plus 2 m clear of both the channel and outer edge. |
| `car_width_m`, `car_length_m`              | Width 3–8 m and length 4–10 m.                                                                                                                                                    |
| `ride_s`, `dwell_s`                        | Travel at least 6 s. Wait at least 2 s and less than travel time. A cycle lasts twice their sum.                                                                                  |

## Verification

Run `pnpm test` and `pnpm build`. With Chrome and `pnpm dev` on port 5181, run `node tests/moonport.mjs`, `pnpm test:graphics`, `pnpm test:pavement` and `pnpm test:performance`. Moonport captures go to ignored `artifacts/moonport-*.jpg`. The browser fixture poses the camera at each stage and checks P04 through the real keyboard handler. The Node tests separately walk a simulated player onto all four services.

For matched performance cameras use a fresh Chrome process for each run.

```powershell
$env:MOONPORT = 'off'
pnpm test:performance
$env:MOONPORT = 'on'
pnpm test:performance
Remove-Item Env:MOONPORT
```

### Measurements on the authoring machine

Chrome ran at 1920 × 1080 with 4× MSAA on Intel Graphics through ANGLE D3D11. These are individual runs, with 30 warmup and 90 measured frames per camera. Times are milliseconds. Lower is better. The matched river tests remove the building entirely for the off camera, so the amount of visible city changes.

| River camera | GPU median off → on | GPU p95 off → on | Frame median off → on | Frame p95 off → on |
| ------------ | ------------------- | ---------------- | --------------------- | ------------------ |
| Quay         | 50.95 → 52.18       | 53.34 → 54.56    | 50 → 50               | 116.7 → 133.3      |
| Flight       | 48.94 → 48.91       | 50.51 → 51.52    | 49.9 → 49.8           | 133.6 → 116.6      |
| Roof         | 48.04 → 43.35       | 49.53 → 45.01    | 50 → 49.9             | 66.7 → 66.5        |
| Express      | 57.66 → 55.77       | 60.94 → 56.82    | 50.1 → 50             | 150.1 → 166.6      |

The median frame interval held near 50 ms across those cameras. The quay showed a repeatable small GPU cost and a higher p95 frame interval. The express had a higher frame p95 despite lower GPU timing. At the roof the early opaque pass can hide more distant fragments. The first implementation using the heavier surface shader had taken about 60 ms GPU time there.

| Standard route | GPU median before → after | Frame median before → after | Frame p95 before → after |
| -------------- | ------------------------- | --------------------------- | ------------------------ |
| Street         | 100.16 → 100.56           | 100 → 100                   | 283.2 → 266.7            |
| Skyline        | 35.36 → 36.01             | 33.3 → 33.3                 | 66.8 → 66.8              |
| Storm          | 35.33 → 35.9              | 33.4 → 33.4                 | 66.9 → 67                |
| Sky            | 23.95 → 23.6              | 31.4 → 17                   | 33.5 → 33.5              |

The standard route compares the original checkout with the enabled build. Frame pacing is uneven on this machine, particularly on the street. Treat the sky interval change cautiously because the GPU median moved by less than half a millisecond. These fixed camera runs do not establish parity during long streaming sessions or on other GPUs. Raw logs are in `artifacts/port-{before,perf,review-off,review-on}.txt` on the authoring machine.

## Pass V · walking-distance detail

[Compare the original and updated Chrome captures](../artifacts/moonport-detail.html) on the authoring machine. Each slider uses the same camera, weather, time and render size. The captures are local files in the ignored artifacts directory. The previous visual review remains a record of pass IV.

- `src/render/models/port-garden.ts` builds timber beds, branching trunks, flowering crowns, ferns and trailing vines. A single instanced mesh per site carries the sprays. The four cutout textures in `src/render/textures/garden-atlas.ts` are generated once per renderer. Individual leaves are painted onto intersecting planes. The shader interpolates fog across each spray and displaces the tips slightly in the wind.
- `src/render/models/moonport-fixtures.ts` builds turned cast bases, bronze collars, caged glass lanterns, ribbed paper shades and glazed ceramics. Three repeated lighting templates are instanced per site. The other details share the shell and vehicle meshes.
- `src/render/textures/apartment-atlas.ts` draws 16 room elevations. A stable window hash selects the background and the viewing direction offsets it behind fixed mullions. The effect is decorative. The roof and decks use a separate stone finish. The surface shader approximates pools of light, brass tarnish, timber grain and leather.
- `tests/moonport.mjs` includes the roof garden, the quay lamp, the rear crossing and a close view of the apartments. `MOONPORT=on` adds the garden to the river performance comparison. The site test verifies repeatable plant transforms, finite bounds and the light instance data.

This is a visual pass on Moonport. The plan, ride timings, player support, citywide street models and Blender scenes are unchanged. Extra decoration does not create new collision surfaces.

### Pass IV and V timing comparison

Chrome on Intel Graphics at 1920 × 1080 with 4× MSAA. Both runs had Moonport enabled. The figures below are individual camera runs in milliseconds. Each pair shows IV → V.

| Camera  | GPU median    | Frame median | Frame p95     |
| ------- | ------------- | ------------ | ------------- |
| quay    | 53.97 → 56.38 | 50 → 50      | 133.4 → 150   |
| gate    | 50.23 → 52.91 | 50 → 50      | 116.8 → 133.2 |
| roof    | 43.89 → 49.37 | 49.9 → 50    | 67.2 → 83.2   |
| orchard | 41.76 → 46.94 | 49.8 → 49.9  | 83.3 → 116.1  |
| express | 60.32 → 62.13 | 50.2 → 66.1  | 166.4 → 150.3 |

The standard street, skyline, storm and sky run returned median frame intervals of 100.2, 33.4, 33.4, 33.1 ms respectively. The raw logs are in `artifacts/port-v-base.txt`, `artifacts/port-v-checked.txt` and `artifacts/port-v-standard.txt`. Frame pacing varies on this machine. These samples do not establish parity across hardware.
