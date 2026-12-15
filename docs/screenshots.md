# Browser captures

## Visual presets

![The same intersection with each of the nine number-row presets](media/presets.jpg)

## Views from above

Both engines use the same camera positions, a 75° vertical field of view and 150% rendering at 800 × 576. The HUD is hidden. Weather and traffic follow separate clocks.

| View                 | Godot                                               | Three.js                                            |
| -------------------- | --------------------------------------------------- | --------------------------------------------------- |
| Intersection at 45 m | ![ref Intersection at 45 m](media/ref-overhead.png) | ![web Intersection at 45 m](media/web-overhead.png) |
| Beacon roof at 166 m | ![ref Beacon roof at 166 m](media/ref-rooftop.png)  | ![web Beacon roof at 166 m](media/web-rooftop.png)  |
| Skyline at 320 m     | ![ref Skyline at 320 m](media/ref-high-city.png)    | ![web Skyline at 320 m](media/web-high-city.png)    |

## Pavement and lighting

![Street lighting with the new 150% scale and overscan](media/street-150.jpg)

The current default renders this 960 × 540 street view at 1440 × 810. Bloom and wet reflections include lights just outside the visible frame.

### Ground mist

The camera is 3.4 m above the ground in both pairs. The upper row looks along the street. The lower row shows the unlit asphalt between reflections.

| Godot                                         | Three.js                                         |
| --------------------------------------------- | ------------------------------------------------ |
| ![Godot street haze](media/ref-mist.png)      | ![Three.js street haze](media/web-mist.png)      |
| ![Godot close asphalt](media/ref-asphalt.png) | ![Three.js close asphalt](media/web-asphalt.png) |

### Street lighting

At the first corner, the same lamp illuminates the lower facade, sidewalk and asphalt. Both cameras are at (2, 6, 20) with a 75° vertical field of view. The browser uses 150% resolution scale. Window emission, bloom and fog differ between renderers.

| Godot                                                  | Three.js                                                  |
| ------------------------------------------------------ | --------------------------------------------------------- |
| ![Streetlamp and facade in Godot](media/ref-lamps.jpg) | ![Streetlamp and facade in Three.js](media/web-lamps.jpg) |

Matched cameras at the starting intersection. The Godot captures include the HUD. These browser captures used 4× MSAA and FXAA at the previous 85% render scale. Weather and traffic timing differ.

| Godot                                             | Three.js                                             |
| ------------------------------------------------- | ---------------------------------------------------- |
| ![Raised corner in Godot](media/ref-curb2.jpg)    | ![Raised corner in Three.js](media/web-curb2.jpg)    |
| ![Wet asphalt in Godot](media/ref-curb0.jpg)      | ![Wet asphalt in Three.js](media/web-curb0.jpg)      |
| ![Lamp reflections in Godot](media/ref-curb1.jpg) | ![Lamp reflections in Three.js](media/web-curb1.jpg) |

## Collectibles, beacons and prisms

![Godot above and Three.js below, showing the pickup, beacon, prism view and link](media/crystals.jpg)

Godot is on top and Three.js is below. From left to right, the crops show the starting icosahedron, an idle gold beacon, the view through its first prism and the active link from the side. Both games ran at 960 × 540. Weather, pulse timing and plasma directions vary. The browser fixture hides the HUD.

| Godot                                       | Three.js                                      |
| ------------------------------------------- | --------------------------------------------- |
| ![Godot pickup burst](media/ref-plasma.jpg) | ![Browser pickup burst](media/web-plasma.jpg) |

[Looking up through the prism in Three.js](media/web-sky.jpg)

## Menus and HUD

Captured at 1280 × 720 in Godot and Chrome. The animated background is at a different point in its cycle in each image.

| Godot                                       | Three.js                                |
| ------------------------------------------- | --------------------------------------- |
| ![Godot title](media/godot-title.jpg)       | ![Browser title](media/title.jpg)       |
| ![Godot new](media/godot-new.jpg)           | ![Browser new](media/new.jpg)           |
| ![Godot settings](media/godot-settings.jpg) | ![Browser settings](media/settings.jpg) |

[Expanded mode cards](media/modes.jpg) · [Paused](media/pause.jpg) · [Resonance meters](media/resonance.jpg)

[Compare the earlier city layouts with Godot](media/layout.jpg). The two browser columns use identical locations and camera angles. The reference views come from the supplied Godot gallery and use different camera positions.

## Zipline anchors

| Placed anchor                                          | Targeted for removal                                    |
| ------------------------------------------------------ | ------------------------------------------------------- |
| ![Cyan anchor on a building](media/zipline-placed.jpg) | ![Orange cable and anchor](media/zipline-highlight.jpg) |

## Skycraft and city activity

The first drifter approaches the starting intersection at 1.2 seconds. The camera faces along the road. The simulation controls the vehicle position.

![Drifter approaching just above street level](media/street-flight.jpg)

The aircraft close-ups use controlled poses after a minute of simulated traffic. The street and window captures show the area around the first tower after a climb. Collecting the rooftop pickup adds the beam and particles.

| Express                       | Commuter                        | Drifter                       |
| ----------------------------- | ------------------------------- | ----------------------------- |
| ![Express](media/express.jpg) | ![Commuter](media/commuter.jpg) | ![Drifter](media/drifter.jpg) |

| Occupied windows              | Road trails                      | Rooftop pickup                        |
| ----------------------------- | -------------------------------- | ------------------------------------- |
| ![Windows](media/windows.jpg) | ![Road trails](media/trails.jpg) | ![Particles and beam](media/roof.jpg) |

## Sky and weather

[Compare Godot and Three.js at matching viewpoints](media/weather.jpg). The rows show the street, the skyline at 260 m, the sky at 300 m and the horizon at 350 m. The original game and the browser use different clocks and storm seeds. Godot includes the HUD. [See the peak of a browser lightning stroke](media/cloudflash.jpg).

## Fog, lighting and wet streets

[View the lighting comparison](media/atmosphere.jpg). The left column shows Godot screenshots 02, 06, 05, 01, 08 and 04. The two browser columns show the same locations, camera angles and times before and after the atmosphere changes. The Godot camera positions differ. Look for the light around the lamps, the reflections below them and the way windows fade across the skyline.

## Earlier lighting comparison

[Compare the Godot reference, previous Three.js version and updated lighting](media/comparison.jpg). The three rows show street level, lightning over the skyline and a high downward view. The browser pairs use the same camera positions and times. The Godot references are screenshots 02, 08 and 04 from the original project. Their city layouts and camera positions differ.

These are frames from the Three.js build in Chrome. The close-ups use seeded test camera positions.

## Current build

![Street](media/street.jpg)
![Intersection lamps and wet pavement](media/corner.jpg)
![Procedural glyph panel](media/glyphs.jpg)
![Damaged billboard](media/billboard.jpg)
![Flight](media/flight.jpg)
![Overhead](media/overhead.jpg)
![City tour](media/tour.jpg)
![Beacon](media/beacon.jpg)
![Prism view](media/pov.jpg)
![Warden vulnerability](media/warden.jpg)
