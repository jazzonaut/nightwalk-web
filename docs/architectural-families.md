# Building an architectural family in Nightwalk

Use Tea Crescent as a worked example of taking a concept through a reproducible Blender study, a playable Nightwalk site and a set of variations. **Keep the relationships that make the place recognizable.** At Tea Crescent a column opens into a fan vault. Its ribs recur in the roof lights and floor inlay. The same bay sets the rhythm of the counters, planting, pendants and shoppers. A shorter arcade can lose a bay and still read as Tea Crescent.

Start with [architecture](architecture.md), [verification](verification.md) and the [S30 site notes](sky-courts.md#tea-crescent). On the default seed, take the lift at Crescent Junction (X 640, Z −402.5) to the market. Walk from the west promenade to a counter, turn back toward the station, then fly under and around the east gallery. These views expose different construction problems.

## 1. Define the family before building the landmark

Read several concepts together. Mark the street section, skyline, public route, structural rhythm, repeated shapes and light sources. Pick a recognizable feature at each viewing distance. Keep one matched camera per distance and a second angle that exposes the back of the feature.

| Decision            | Tea Crescent example                                           | Question for the next family                                 |
| ------------------- | -------------------------------------------------------------- | ------------------------------------------------------------ |
| City silhouette     | Stepped towers, lanterns and a crossing over the avenue        | What identifies the district through rain and haze?          |
| Street section      | Stacked public streets, platforms and sheltered market         | Where do people enter, wait, cross and leave?                |
| Structural unit     | Column, fan vault and six-metre market bay                     | What repeats, turns a corner and terminates cleanly?         |
| Materials and light | Pale stone, dark lacquer, bronze, opal pendants and warm rooms | Which surfaces carry light, catch a reflection or stay dark? |
| Close view          | Bowed tea bars, labelled tins, flowers and browsing shoppers   | What gives someone a reason to stop here?                    |

Keep the primary route, structural supports and landmark positions stable. Vary secondary massing, window occupancy, shop stock, planting and people with independent seeded streams. Give variation a reason, such as a sheltered garden, sunny terrace or busy transfer point. Check a second seed early. A family must work on short, long, constrained and ineligible sites.

## 2. Build the study in Blender

The local source is `C:\Stuff\NW\ArtDeco\Generator`. Each study has its own script and README. The disk script is the editable source. The Python text saved inside the blend is a snapshot.

| Study                 | What to resolve before moving on                                                                                                             |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `crescent.py`         | Compose the boulevard, skyline, station and public spaces in one scene. Lock the Panorama, Boulevard and Station cameras.                    |
| `II/crescent-ii.py`   | Build curved concourses, glazing, carriage profiles, shop interiors and surface finishes. Inspect joints and silhouettes with grazing light. |
| `III/crescent-iii.py` | Develop linked plant meshes, leaf UVs and botanical groupings by location. Add a planter close-up.                                           |
| `IV/crescent-iv.py`   | Integrate Lantern Hall, the lower crossing, reading rooms and lift. Check the original views again alongside the new ones.                   |

Work in metres. Blender uses Z up and this avenue follows Y. Nightwalk uses Y up and this boulevard follows Z. Define a local origin, travel direction, outward normal and floor height. Check a known left or right landing before copying offsets. Use a shared path for the guideway, platforms and their trim. Model repeated parts in local coordinates and link their meshes. Group collections by construction pass so you can inspect structure with planting and people hidden.

Use solid mode for silhouette and seams. Render in Cycles for glazing, surface scale, leaf translucency, wet highlights and depth haze. Compare the same camera and frame against the previous study and the concept. In IV, Arcade uses frame 2 and the other cameras use frame 1. These frames stage different trains. Walking, boarding, clearance and weather cover need separate game tests.

### Reproduce the reference

Run in PowerShell on the workstation with Blender 5.3 and the external study. Draft mode writes images beside the script and skips saving a blend. Use an unused seed for new output. The verification command reads the existing seed 72 reference.

```powershell
$blender = 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe'
$study = 'C:\Stuff\NW\ArtDeco\Generator\IV'
Push-Location $study
try {
  & $blender -b --python-exit-code 1 -P crescent-iv.py -- --seed 94 --draft --width 960 --samples 5 --views Panorama,Boulevard,Arcade
  & $blender -b Tea-Crescent-IV-72.blend --python-exit-code 1 -P verify.py
} finally {
  Pop-Location
}
```

For a full study omit `--draft`, use `--width 1920 --samples 24` and include `Boulevard,Vault,Panorama,Gallery,Arcade,Station,Landing,Tram`. Verify the newly saved blend by its seed. Adapt the verifier for each family. IV checks packed leaf maps, UVs, finite positions, camera count, staged vehicles and named landmarks. Keep the reference views and generator version together.

## 3. Fit the design to the live city

Tea Crescent uses a procedural Three.js reconstruction. Blender supplies the visual reference and a baked plant atlas. Nightwalk owns the layout, walkable surfaces, materials, animation and streaming. The game runs without the external study.

1. **Survey the host site.** Draw a plan and section through the neighbouring lots, pavement, entrances, rail sweeps, overhead routes and roof destinations. Reserve the full moving envelope of vehicles, bends, door approaches and both landings. Decide which spaces the player can enter and which rooms are scenery.
2. **Fit complete modules.** In [the court planner](../src/core/sky-courts.ts), `teaBays` reserves 18 m at each end for station approaches. For eligible courts the count is `max(0, min(tea_bays, floor(2 × (reach − 18) / 6)))`. With zero-based index `i`, the local centre is `(i + 0.5 − count / 2) × 6` metres. Use the family's own dimensions. Finish leftover space with returns or landings. Omit the feature and any associated spawn if no module fits.
3. **Share the section.** Derive contacts, shelter, visual surfaces, lights and visitor anchors from the same centres and profiles. Keep contacts simple and test the largest visible projection. Tea Crescent's bowed bar stays within 13 cm of its box. That tolerance belongs to this bar. Test the next shape against its actual walking clearance.
4. **Preserve the city.** Keep site IDs, seeded draw order, routes, rooftop access and existing addresses stable. Use a separate deterministic seed for decoration. Stream out, return and compare. Test negative coordinates and missing sites.
5. **Give settings one home.** Put seeded layout and shared dimensions in [worldgen.json](../data/worldgen.json), visual controls in [scenery.json](../data/scenery.json), graphics and weather in [core.json](../data/core.json) and looks in [presets.json](../data/presets.json). Expose through [config.ts](../src/core/config.ts). Document units and bounds, validate bad combinations and derive shader constants from the same inputs. Keep fixed mesh topology in code.

### Resolve the back, underside and junctions

The first east gallery looked convincing from the promenade. From the street its rear was a single window sheet between two pairs of bare beams. The fix started with a section through the adjacent lots. Only about half a metre remained beyond the old wall. Recessing parts of the wall made room for relief inside the building line.

- [Shared profiles](../src/core/skyway.ts) divide the wall into whole three-window bays. The glass, ledges, roof, soffit and contacts follow the same bow. Align the shader grid to those bays so a pier never splits a lit room.
- [Street elevation and links](../src/render/models/gallery-exterior.ts) return the floor bands around corners. Piers end in capitals. Crossbeams span the actual depth between the two faces. A roof seen from above gets coping, planting and roof lights.
- Short gaps take trimmed bearings. Long spans carry a glazed arcade on an elliptical arch with planted lower sills. Continue the floor lines into both host walls and give the loads visible supports. Follow the arch with short contact strips so the opening remains flyable. Test the centre, springing points and both ends.
- Fly around the whole block. Look along the joint, straight up from beneath it and down from the next tower. Check for floating beams, blocked windows, unfinished ends, light leaks and geometry crossing the lot line. A good front view can hide every one of these faults.

## 4. Spend detail where the player can see it

| Layer               | Technique                                                                                                                                                                                                                          | Tea Crescent implementation                                |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Permanent structure | Keep silhouettes, supports, open voids, deep reveals and the underside in the shell. Sweep profiles continuously through bends.                                                                                                    | [Shell and fixtures](../src/render/models/tea-crescent.ts) |
| Close construction  | Give glass a frame, metal an edge that catches light, and awnings a thickness. Reuse a single bow for the cabinet, canvas and shelves. Turn labels toward the aisle.                                                               | [Arcade fittings](../src/render/models/tea-arcade.ts)      |
| Repetition          | Instance repeated domes, ribs, planter trim and stock. Keep unique layout in the transforms. Tea fixtures use translation only because the shader expects template-local metres. Revisit that assumption before rotating a module. | [Streamed batches](../src/render/sky-courts.ts)            |
| Surface detail      | Use metre-scaled grain, inlay, room depth and varied occupancy. Keep pane divisions continuous around curves. Inspect highlights in motion for shimmer and coplanar faces.                                                         | [Port shader](../src/render/shaders/moonport.glsl)         |

**Lighting.** Start with the unlit material hierarchy, then identify the source of each pool of light. Give a pendant a visible fitting, a luminous element, nearby spill and a response in wet paving or metal. Tea pendants use the shared shop light pool and `street.shop_spill`. The shader uses the bay centre and market elevation to place reflections. Check the floor below for leaks. Disable bloom and reflections separately to inspect the underlying light falloff. Keep the same physical eye for reflection and main-pass detail decisions.

**Planting.** Plan beds with the architecture. Give roots a trough or soil, trails a lip to spill over and large crowns room to clear windows. Layer upright structure, broad leaves, small flowers and hanging stems at different depths. Vary form, age, direction and density. Repeat a local palette in groups. Tea Crescent uses copper and gold foliage, ivory margins, plum flowers and blue rosettes alongside green. Leave some ledges clear so the masonry rhythm survives.

At arm's length use [folded leaf geometry and stems](../src/render/models/tea-botany.ts) with separate underside normals. Use layered textured sprays for flowers and depth. The [Blender bake](../tests/bake-tea-garden.py) renders eight cultivars into a transparent 2048 × 1024 atlas. Keep the four-column, two-row slot order synchronized with `teaGarden`. Inspect the alpha edges against both bright windows and dark stone. Check oblique views for flat cards and look for repeating silhouettes across multiple bays.

To reproduce the bake from the repository root with the PowerShell variables above, write a review copy first. Compare it with the [shipped texture](../src/render/textures/tea-garden.png) before replacing the asset. Keep runtime files local and resolve them relative to the module for Vite.

```powershell
New-Item -ItemType Directory -Force artifacts | Out-Null
& $blender -b "$study\Tea-Crescent-IV-72.blend" --python-exit-code 1 -P tests/bake-tea-garden.py -- "$PWD\artifacts\tea-garden-review.png"
```

**Activity.** Place people where the architecture gives them a purpose. [Tea visitors](../src/render/tea-visitors.ts) put one shopper at each stall and circulate walkers in two lanes. Derive the number of walkers from usable length and spacing. Stagger turns, pauses and gestures. Sample the body and [contact shadow](../src/render/shaders/tea-shadow.frag.glsl) from the same route and simulation time. Attach garments to the appropriate rig joints. Keep ambient visitors separate from passenger queues and test the full gait against furniture, rails and doors.

**Streaming.** Keep rules and collisions usable from Node in `src/core/`. Put visual work in `src/render/`. Share geometry, textures and materials across sites. Release a site's instance buffers and unique geometry when it leaves range. Retain the shared templates. Reuse scratch objects during animation. Fade detail by camera distance before removing it. Include the object's full bounds and camera travel between uploads in the removal margin. Cross the boundary in both directions at walking and flight speed.

## Shared street and station fittings

Follow the backs of public buildings in flight. A counter facing the pedestrian deck also needs an exterior across the alley. At Lantern Row the six shops have twelve rear lights, a moon medallion at each end and a clear service side. The [row builder](../src/render/models/lantern-row.ts) uses the occupied intervals **between** terrace slabs to fit the floor pitch. Keep the residential openings clear of the full slab thickness, including the last partial storey. The Tea Crescent backing carries a second course of rooms above its market.

Use the [casting batches](../src/render/city-castings.ts) for repeated near detail. Keep permanent trim and shade geometry in the streamed shell. The palmette is two metres wide and sits on its lintel. Its colour atlas includes Cycles bounce and shadows. The ribbed pendant hangs down from its ceiling attachment. Its opal emission stays live, and the station lamps contribute to the existing nearby light pool. The shared mineral field supplies relief, roughness and crevice shading across the street kit. On walls and pavement reuse its roughness for weathering to stay within the WebGL sampler limit.

Run `tests/bake-palmette.py` and `tests/bake-pendant.py` separately in background Blender 5.3 with the Python option shown below. Both build from scratch. Verify the surface channels and placement with `node --test tests/city-castings.test.mjs tests/sky-courts.test.mjs`. Inspect the rear from (−29, 74, 413) looking towards (−13, 73, 402.5) and the opposite counter from (−3, 73, 410). For the Tea Crescent rear, look from (620, 34, −394) towards (626, 34, −401).

## Indigo Tower II in Nightwalk

Use **F2 → Indigo gardens** and **Indigo lantern** in the default city (seed 12345). The reference mixed-use parcel `-4/5/r2/-240/320/0` has four fitted tiers and a 211.25 m roof. These coordinates live in the preview list. [Family selection](../src/core/indigo-tower.ts) reads the regional land use, fitted sections and actual boulevard approaches. A separate seed derived from the parcel and street block controls the glaze, curved corners, bay pitch, fan lobes and crown proportions.

The `indigo_tower` group in [worldgen.json](../data/worldgen.json) sets the minimum height and span in metres, the integer minimum tier count and a chance from 0 to 1 per eligible parcel. Zero disables the family. Ground shops keep their original entry points. Station attachments, rooftop rooms, returning wings and reserved galleries exclude a site. Test the centred West Gardens and offset parcel with `node --test tests/indigo-tower.test.mjs`.

[Tier geometry](../src/render/models/indigo-tower.ts) uses the fitted box at each height. A common fillet keeps flush corners aligned. The next footprint determines which edges can carry gardens. The shell follows the cell lifetime. Near trim and planting use the physical eye and the ordinary façade fade. The collision envelope stays rectangular, including at rounded corners and the recessed lantern. The salon is a visual recess. The roof lens leaves the playable centre clear.

Edit corner radius (1.5–3.5 m), lantern height (7–18 m) and the glaze palette under **F2 → Indigo Tower**. The room and stone textures are shared with the city, and the flower sprays use the Tea Crescent atlas. Tune the façade with `stone_brightness` (0.5–3), `salon_spill` (0–3 for the neighbouring stone) and `module_fade_seconds` (0.1–2 seconds after loading).

### Transferring Blender details to fitted parcels

Keep the parcel, storey heights and access routes in the planner. Export repeating details in a local frame with +Y up and +Z out in the GLB. The [tier generator](../src/render/models/indigo-tower.ts) places a six-metre salon across three bays, a unit sash inside each straight reveal and a seeded myrtle in each deep setback planter. Adjust width and height independently and retain the depth of the recess. The entrance and trees have procedural stand-ins. The sash adds detail to the existing glass.

[ArchitecturalModule](../src/render/architectural-module.ts) expects one indexed primitive with linear vertex pigment, UV0 for baked colour and UV1 for metal and emission. Reserve UV0 (0, 1) in glTF for unbaked fittings. Bake the large surfaces with diffuse bounce and shadows in Cycles. Exclude glossy reflections, transmission and camera haze. The shader adds wet reflections, highlights and atmospheric effects in the live scene. The shared 2048² mineral tile uses RG for tangent slopes, B for roughness and A for crevices.

The salon loads inside the trim range. Sashes and ledge trees use the frame range. Keep fallback geometry until its replacement is available and use complementary pixel masks in both shaders. All trees on one ledge share a transition. Inspect the threshold, both sides of the arch, the terrace from below, and the crown during flight. Cross a cell boundary and return with the same weather and time.

To regenerate the GLBs, 2048² light atlas, mineral tile and distant reception image in PowerShell, run these scripts from the checkout with Blender 5.3 and the Indigo II study sources.

```powershell
$scripts = Resolve-Path tests/bake-indigo-module.py, tests/bake-mineral.py, tests/bake-indigo.py
Push-Location 'C:\Stuff\NW\ArtDeco\Generator\Indigo-Tower\II'
try {
  foreach ($script in $scripts) {
    & 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' -b --python-exit-code 1 -P $script.Path
    if ($LASTEXITCODE) { throw "Bake failed for $script" }
  }
} finally {
  Pop-Location
}
```

## S30 family reference

The six families are building systems that can coexist at one address. Sky Court, Crescent Junction and The Underpass are district layouts. The default Sky Court at X 0, Z 80 has the incline. Visit Crescent Junction at X 960, Z 400 for the tea market. All coordinates are metres.

| Family            | Host and construction                                                                                                            | Review angle                                                                      |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Fan Vault         | Existing boulevard piers branch into ribs sampled from `vaultHeight`.                                                            | Look up along the street and across the spring.                                   |
| Indigo Tower      | Rounded station wings carry continuous jambs and three receding crown courses. Leave the outside lift faces clear.               | Fly past the window reveals and over the tower.                                   |
| Tea Crescent      | The west market and east residential gallery share the S30 approaches.                                                           | Walk into a shop and fly beneath the station links.                               |
| Sky Conservatory  | A glazed barrel covers the upper orchard. Brass branches, hanging beds and two open tea alcoves follow the frame spacing.        | Approach from the upper lane, cross to the west tables and fly above the glazing. |
| Funicular Tower   | Only courts with an incline receive diagonal stringers and framed arrival recesses. The lower mouth allows for the rising cabin. | Ride both ways between the market and Lantern Row.                                |
| Sky Tram Terminal | Curved eaves cantilever from the station toward the existing suspended guideway.                                                 | Watch an arrival from the market and walk to the kiosk.                           |

See [construction profiles](../src/render/models/court-families.ts) and [station wings and guideways](../src/render/models/sky-courts.ts). The [planner](../src/core/sky-courts.ts) owns the conservatory section, roof contacts and furniture. Keep the two garden crossings open when changing the spacing of the posts.

### Rebuild a Blender section from Nightwalk

Run from the repository root with Node 24 on PATH. Pass the centre of an existing court as X and Z. The [Blender importer](../tests/court-study.py) runs the [Node exporter](../tests/export-court-study.mjs) and saves `artifacts/S30-0-80.blend` for this example. Each run replaces the study at that address.

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' -b --python-exit-code 1 -P tests/court-study.py -- 0 80
```

This is a geometry review in court-local metres with five cameras. Blender X, Y, Z correspond to game X, negative Z, Y relative to the district centre at street height. The file contains the merged permanent shell, glazing and simplified materials. Use the game for procedural windows, close furnishings, plants, passengers, vehicles and reflections. Edit the TypeScript profiles to regenerate a change across all sites.

## 5. Review the family in the game

Capture the old site before editing. Record seed, camera, time, weather, preset, resolution and antialiasing. Keep them fixed for comparisons. Save images and benchmark logs under ignored `artifacts/`. The following Tea Crescent views use game seed 0, simulation time 42 s and a 1120 × 700 viewport. Coordinates are **eye** positions in metres. Subtract the current eye height from Y when assigning the player's feet.

| View          | X, Y, Z       | Yaw, pitch in radians | Inspect                                  |
| ------------- | ------------- | --------------------- | ---------------------------------------- |
| Street        | 989, 1.8, 400 | 1.57, 1.16            | Relief against the skyline and both ends |
| Beneath link  | 981, 23, 433  | 1.83, 1.01            | Loads, lighting and underside            |
| Oblique joint | 983, 42, 423  | 2.25, 0.25            | Landing depth and planted sill           |
| East wall     | 1001, 54, 404 | 1.51, 0.19            | Windows, piers and repetition            |
| Roof          | 991, 100, 431 | 1.02, −0.44           | Coping, planting and adjacent roofs      |

Run the following for game changes with Node 24 and the repository's pnpm version. Start or reuse `pnpm dev` on port 5181 for Chrome checks. Format touched files with `pnpm exec prettier --write`.

```powershell
pnpm test
pnpm build
pnpm test:graphics
pnpm test:pavement
pnpm test:city-motion
pnpm test:performance
```

Use [court tests](../tests/sky-courts.test.mjs) for examples of reproducible planting, fixture alignment, walks, shopping and boarding. Use [skyway tests](../tests/skyway.test.mjs) for geometry bounds, open arches and traffic sweeps. Add tests for the new family's constraints. Inspect failures before changing expectations.

The standard performance route may miss a new district. Measure the same local walk and flight with the previous and current geometry back to back. Warm both runs, hold hardware and settings fixed and repeat noisy results. Record median and tail frame times separately from GPU time. Inspect streaming spikes even when the median looks good. See [performance verification](verification.md#rendering-performance).

## Handoff checklist for the next family

- [ ] Name the identity at skyline, street and hand distance. Save reference views, generator version, seed and rebuild instructions.
- [ ] Draw the host section and label public paths, private shells, load paths, module centres, end treatments and clearance limits.
- [ ] Check the shortest eligible site, a long run, a constrained plot, an ineligible site and another seed.
- [ ] Walk the public route, ride through it and fly around it. Inspect the rear, underside, roof and neighbouring interiors at oblique angles.
- [ ] Review material scale, light spill, planting roots, moving shadows and pedestrian clearance in dry and rainy conditions.
- [ ] Revisit after streaming away. Confirm stable placement, smooth fades, intact routes, passing checks and measured local cost.
