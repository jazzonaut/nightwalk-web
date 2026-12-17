# Nightwalk

**[Play Nightwalk in your browser](https://jazzonaut.github.io/nightwalk-web/)**

[Explore the interactive before-and-after scenery catalog](https://jazzonaut.github.io/nightwalk-web/catalog/)

A first-person game about crossing a rain-soaked city and routing light between rooftops. This is the Three.js and TypeScript port of the original Godot game.

![Nightwalk in Chrome](docs/media/street.jpg)

## Run locally

Use Node.js 24, pnpm 10.6.5 and a desktop browser with WebGL 2, a keyboard and a mouse.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open [localhost on port 5181](http://localhost:5181/). Choose **New game**, pick a mode and difficulty, then select **Start game**. New games open on Observer. Silence is the initial mode and the game remembers your last mode. Click the game to capture the mouse if the browser asks for another gesture. Press Escape to pause or resume. **City tour** flies through the streets without starting a session.

For a static release run `pnpm build`. Serve the entire `dist/` folder over HTTP. The relative asset paths support subdirectories. Run `pnpm preview` to test the build at [localhost on port 4181](http://localhost:4181/). Music and fonts are served locally. There is no backend or Godot runtime.

## GitHub Pages

Pushes to `main` run the tests and production build, then publish `dist/` through GitHub Actions. To redeploy manually, run the **Deploy Nightwalk** workflow from the Actions tab. Keep public asset URLs relative so the game works under the repository subdirectory.

## Interface

The upper left shows your score and combo on scored difficulties. The fuel gauge appears during flight or while jetpack fuel is below full. In Resonance, orange and red bars appear when alert or exposure rises. **Settings → Gameplay** lets you show FPS, adjust mouse sensitivity or compare both mode descriptions. **Reset all** restores browser defaults including key bindings.

Use **Jump to section** on wider screens to find a group in Settings. On smaller screens, scroll within the selected tab. Preferences are saved in this browser.

- **Gameplay → Vehicles & transit** adjusts road traffic from 25% to 150% and the extra chase camera gap from 1 to 10 metres. Changes to road density take effect as vehicles enter and leave. Bus and shuttle service continues. You can use mph, hide driving prompts or hide optional courier markers. Active route boards and objectives remain available.
- **Gameplay → Camera** lets you invert vertical look and disable the widening field of view during flight. To reduce motion further, turn off **Graphics → Color & motion → Speed effects**.
- **Graphics → City detail** controls shadow strength, apartment interiors and windblown debris. **Weather & sky** separates lightning flashes, ground mist, street haze and aurora.
- **Audio → City sound mix** has separate levels for road and air traffic, elevated trains, the waterfront and street life. Enable SFX and spatial city sounds to use them.

**Settings → Graphics → Resolution Scale** defaults to 150%. A 1920 × 1080 window renders at 2880 × 1620 before the browser scales the game back to the window. Existing profiles keep their saved scale. For a lighter GPU workload, try 100%.

Anti-Aliasing offers Off, 2×, 4× and 8× MSAA. Unsupported levels are disabled. The default is 4× or the highest supported lower level, with FXAA enabled. Turn on TAA to reduce shimmer during movement. It can leave trails on fast-moving objects, so it starts off. Color grading, chromatic aberration, vignette and film grain can each be switched independently of the selected preset.

### Visual presets

[Compare the original nine presets](docs/media/presets.jpg). Use the number row during play or a city tour. The game shows the preset name briefly and remembers your selection on this device. Press **1** to restore the Default preset. Press **0** for Long Walk Home, a softer blue night with more subdued neon. The rain and bloom switches in Graphics still take priority.

| Key | Preset       | Key | Preset      | Key | Preset    |
| --- | ------------ | --- | ----------- | --- | --------- |
| 1   | Default      | 4   | Nightfall   | 7   | Cinematic |
| 2   | Clean        | 5   | Burning Sky | 8   | Downpour  |
| 3   | Blade Runner | 6   | Synthwave   | 9   | Noir      |

The east–west motorway runs above the starting junction. Look up along the avenue to see the curved supports, or fly up beside it to follow the traffic. Walk straight towards the first pink pickup to enter the night market. The two rows of counters leave the diagonal approach clear.

## Live scenery editor

Press **F2** or choose **Scenery** from Pause. Gameplay and the tour camera stop while the city keeps animating. Use the preview list to inspect balconies, storefronts, street furniture and rooftops without moving your player. Choose **Full view** to hide the panel while keeping the selected camera, then **Show controls** to continue editing. Press **F2** or **Esc** to return.

Sliders, number fields and color swatches apply immediately. Reset one group or all groups to the project defaults. Edits last until reload. To keep a look, choose **Export JSON** and replace [data/scenery.json](data/scenery.json) with the downloaded file.

## Audio

Click or press a key to start music. Each page load picks one of the three original Neon Rooftop Drift tracks at random. In **Settings → Audio**, turn off **Loop current song** to cycle through all three with two-second crossfades. Enable **Extra rain, hum and movement** for the browser version’s rain, city hum, footsteps and jump sounds. Use localhost or HTTPS for jetpack and falling audio, which use AudioWorklet.

## Your first rooftop

Try **Observer** and **Silence** to learn the controls without costs. Walk forward to the pink pickup. From the pickup, press Tab, look almost straight up and hold W to rise above the narrow towers across the street. Look slightly left of your starting direction for a gold pyramid about 149 m above the street, beside a taller building. Fly just above the pyramid’s roof and press Tab to land. Approach the crystal and press E. Look for distant matching columns of light. Aim above the skyline and press E to leave prism view. Fly alongside the beam, look across it within 50 m and click when the preview snaps into place. Drag that prism to redirect the beam or press E while pointing at it for precise aiming. Continue toward a matching column, then aim down at its pyramid. Each segment can travel 150 m. A successful link plays a flyby.

| Default input       | Action                                                                           |
| ------------------- | -------------------------------------------------------------------------------- |
| Mouse, WASD, Shift  | Look, move and sprint                                                            |
| Space               | Jump, hold for thrust, detach from a cable or transfer to another                |
| Tab, mouse, W       | Toggle flight, aim up or down and fly forward                                    |
| Q, wheel            | Toggle overhead view and zoom. Q or Tab returns to walking                       |
| Wheel               | Cycle empty hands → Spotlight → Prism → Zipline → Decoy (Resonance only)         |
| Left click          | Place a prism or cable anchor, drag a prism to rotate, or hold to charge a decoy |
| Right click         | Remove the targeted cable, editable prism or decoy, or cancel a pending anchor   |
| E                   | Start or cancel a sync near a beacon, aim a prism or leave its view              |
| Wheel in prism view | Zoom                                                                             |
| F                   | Board a parked or moving vehicle or step onto its roof                           |
| G                   | Take the wheel or return to passenger mode in an open lane                       |
| W, S                | Accelerate or brake while driving. S reverses immediately at rest                |
| A, D                | Steer on the road or roll in the air                                             |
| Q while driving     | Apply the handbrake                                                              |
| Shift while driving | Hold for progressively stronger Nitro                                            |
| Space while driving | Jump with all four wheels loaded                                                 |
| Q + Space           | High jump for flips                                                              |
| Q + W / S in air    | Pitch forward / backward                                                         |
| Q + A / D in air    | Fast barrel roll                                                                 |
| E while driving     | Right a stopped, overturned vehicle                                              |
| Shift+G             | Start guided driving as a passenger                                              |
| M                   | Request or cancel a motorway ramp                                                |
| C, R                | Start a courier job or checkpoint race. Press either again to cancel             |
| N                   | Enter the street tour. Any key returns                                           |
| 1–9                 | Switch visual preset and save the choice                                         |
| Escape              | Pause or release the pointer                                                     |

The spotlight shines while equipped. Prism view is for aiming and zooming. Exit it before placing another prism. **Explorer** charges 10 points per prism including the first one. Removing a prism gives no refund. **Wanderer** and **Architect** increase costs and reduce rewards. In **Resonance**, pickups attract Seekers. Hold the decoy tool on a distant spot to lure them away. When the Warden core turns orange, keep a beam on it for four seconds.

### Public transport

Open **Settings → Controls → Driving & public transport** for the current key bindings. Aim at a vehicle or shelter to see what you can do there. When several vehicles are in reach, looking at one selects it for boarding.

To pilot a **skycraft**, use **Tab** to fly up to a low drifter over an avenue, or approach a landed craft. Aim at a drifter, commuter or express and press **F** to ride, then **G** to take control. Use **W/S** for forward and reverse, **A/D** to turn, **Space** to climb, **Q** to descend and **Shift** to boost. **G** switches between piloting and hovering once you take over. **F** leaves the craft hovering under your feet. A02 remains a scheduled passenger service.

Press **T** to find a nearby N07 bus stop, again for A02 and once more to hide the guide. At a stop, **T** points to a connecting line. Follow the arrow and the lit marker. Press **F** at the platform to board or join the queue. Walk away or press **F** again to cancel.

- **N07** runs north and south. Amber stops show how far away the next bus is. Press **E** to request or cancel the next stop, or to step onto the pavement while the doors are open. **F** exits to the roof, just like in a car.
- **A02** flies east and west between paired cyan platforms on dry avenues. The board counts down to arrival. Stay aboard through the turn and descent for automatic exit at the other end.

### Street runs

At the starting intersection, look along the avenue for a teal N07 bus. Walk up to the door and press **F**. As a passenger you can ride the route hands-free. Press **G** to take the wheel on city streets. Steer with **A/D** and accelerate with **W**. Hold **Shift** to accelerate with Nitro, even from a stop. Release it to coast or press **S** to brake before a corner. To drift, steer into the turn and briefly hold **Q**, then release it and steer into the slide. Rain reduces grip. Watch for crossing traffic and parked vehicles.

Carry speed over a raised bridge to launch off the crest, or tap **Space** on the road to jump. Let go of **A/D** for a level jump. While airborne, use short taps to roll and countersteer to slow the rotation. The suspension compresses on landing. A hard impact can tip the car onto its roof. Wait until it stops, then press **E** to right it.

For a front flip, hold **Q**, tap **Space** and hold **W**. As the roof turns toward the ground, switch from **W** to **S** for about the same amount of time to slow the rotation. Release **Q** before touchdown. Reverse the order for a backflip, or use **A/D** for a barrel roll. Rotation continues after you release the keys.

The condition percentage next to your speed drops after hard impacts. Look for dents on the struck panels and expect slower acceleration and a lower top speed. Recovery leaves the damage in place. Even at zero condition you can limp to a stop and board another car.

To hand control back, line up with an open lane and press **G**. Press **F** to climb onto the roof and let the car brake to a stop. As a passenger, **Shift+G** starts guided driving. Use **A/D** to choose turns and **Shift+A/D** to change lanes on avenues. **M** requests a ramp from an open lane and switches to guided driving. You can also steer directly onto a ramp to stay in free driving. Once back on a city street, switch to passenger mode and press **G** again to steer freely.

Step onto a roof and jump to a different vehicle within four seconds for a chain bonus. Gold parcels pay once when you land or board. Press **C** to mark a delivery, then catch it before its timer or travel allowance runs out. Press **R** to race through six cyan gates in order on foot, by jetpack or in traffic. Switch off flight to score a gate. In Resonance, a high-sided van, bus or truck can hide you from a Seeker.

## Development

- [Systems and configuration](docs/systems.md) covers the gameplay rules, JSON files and tuning units.
- [Architecture and port decisions](docs/architecture.md) describes the simulation, rendering pipeline, browser adaptations and known differences.
- [Verification](docs/verification.md) includes test commands, capture locations and manual checks.
- [Browser screenshots](docs/screenshots.md) shows the city, traversal, prism camera and Warden.

Run `pnpm test` for the simulation tests, `pnpm build` for strict type checking and the release bundle, and `pnpm format` to format source and docs. Browser checks use Playwright with locally installed Chrome.

Copyright © 2026 Nightwalk contributors. See [LICENSE](LICENSE). The three original Neon Rooftop Drift tracks and icon come from the supplied project. Three.js and Noto Sans retain their respective licenses.
