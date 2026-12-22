# ![Nightwalk](docs/media/nightwalk-logo.png)

**[Play in your browser](https://jazzonaut.github.io/nightwalk-web/)** · [Run locally](#run-locally) · [Controls](#controls) · [Scenery comparisons](https://jazzonaut.github.io/nightwalk-web/catalog/)

**Nightwalk** is a first-person game about routing light between rooftops in a rain-soaked city. Fly up to a beacon, find its match across the skyline and bend the beam around towers with prisms.

![A view over the night market and a city bus beneath neon-lit towers](docs/media/nightwalk-avenue.jpg)

## Start playing

Use a browser with WebGL 2 and either a touchscreen or a keyboard and mouse. Silence is the default mode. Choose **New game → Silence → Observer → Start game** to learn the routes without spending points. On desktop, click the game to capture the mouse and press **Esc** to pause. For a hands-free flight through the streets, choose **City tour** on the title screen.

- **Explore on foot.** Head towards the first pink pickup to reach the night market. Watch commuters queue for the bus, walk into an open shop or follow the river past piers and bridges. The city seed determines each neighbourhood’s colours, public spaces and rooftop landmarks.
- **Ride or pilot.** Press **T** to find the N07 bus or A02 air shuttle. For a flight of your own, use **Tab** to reach a low drifter, aim at it and press **F** to board, then **G** to pilot.
- **Take a street challenge.** Press **C** for a courier job or **R** to race through six checkpoints. You can switch between walking, flying and riding along the way.
- **Play Blacklist.** Select **New game → Blacklist → Deploy** to start a [continuous run](docs/blacklist.md#playing-stage-4b--deployment). Accept a job on the street with Interact. Scout with binoculars, distract the patrol and choose a rooftop. Training includes the shooting range, counter-sniper duel and surveillance watch.

## Mobile and offline play

Drag the stick to move and push past the ring to run. Swipe the view to look around. Hold **Jump** to use the jetpack. Use **+** and **−** to switch equipment or zoom. Tap **Actions** for flight and nearby interactions, or pause for the full list and **Controls & help**. New touch players start on **Very low**. Adjust the performance preset under **Settings → Graphics**.

Open the release over HTTPS and wait for **Ready offline** before disconnecting. The initial download includes music and models (about 43 MB). Browser storage can be cleared or evicted. Reopen online to restore it. Choose **Install app** when offered, or use **Share → Add to Home Screen** on iPhone and iPad. **Fullscreen** appears on the title and pause screens where supported. Close all open copies of the game to allow a downloaded update to take effect.

## Your first rooftop

1. Walk to the pink pickup. Press **Tab**, look almost straight up and hold **W** to clear the towers across the street.
2. Look slightly left of your starting direction for a gold pyramid beside a taller building, about 149 m above the street. Fly just above its roof and press **Tab** to land.
3. Approach the crystal and press **E**. Find a matching column of light in the distance. Aim above the skyline and press **E** again to leave prism view.
4. Fly alongside the beam. From within 50 m, look across it and click when the preview snaps into place. Drag the prism to redirect the beam, or point at it and press **E** for precise aiming. Leave prism view before placing the next one.
5. Each segment can reach 150 m. Keep extending the beam towards the matching column, then aim down at its pyramid. A successful link triggers a flyby.

**Explorer** charges 10 points per prism, including the first. Removing a prism gives no refund. **Wanderer** and **Architect** increase costs and reduce rewards.

## Controls

Silence and Blacklist share street travel, driving and rifle controls. Middle click to open the action wheel. Change bindings in **Settings → Controls**.

Equip the **Rifle** to shoot in either city, including between contracts. **Q** toggles Overclock. **F** arms Thread for the next shot. With the scope down, boarding takes priority when a vehicle or stop is within reach. Raise the scope to arm Thread there. In flight, steer with the mouse, toggle steering with **T** or right click to return. Shots can hit street traffic and pedestrians in both modes. Drivers brake and sound their horns, and nearby pedestrians flee. Damage carries over when you take the wheel. Free shots leave pending jobs untouched.

| Default input       | Action                                                                                      |
| ------------------- | ------------------------------------------------------------------------------------------- |
| Mouse, WASD, Shift  | Look, move and sprint                                                                       |
| Space               | Jump, hold for thrust, detach from a cable or transfer to another                           |
| Tab, mouse, W       | Toggle flight in Silence, aim up or down and fly forward                                    |
| Q, wheel            | Toggle overhead view and zoom in Silence with the rifle stowed                              |
| Wheel               | Cycle equipment or zoom raised optics                                                       |
| Left click          | Fire, place a prism or cable anchor, drag a prism to rotate, or throw a Blacklist decoy     |
| Right click         | Toggle optics, remove a cable or editable prism, or cancel a pending anchor                 |
| E                   | Interact with a beacon, prism or cable, or accept a Blacklist offer on foot                 |
| Wheel in prism view | Zoom                                                                                        |
| F                   | Board a vehicle, join a queue at a stop or step onto a vehicle roof                         |
| T                   | Find the N07 bus or A02 shuttle with the rifle stowed                                       |
| G                   | Take the wheel or return to passenger mode in an open lane                                  |
| W, S                | Accelerate or brake while driving. S reverses immediately at rest                           |
| A, D                | Steer on the road or roll in the air                                                        |
| Q while driving     | Apply the handbrake                                                                         |
| Shift while driving | Hold for progressively stronger Nitro                                                       |
| Space while driving | Jump with all four wheels loaded                                                            |
| Q + Space           | High jump for flips                                                                         |
| Q + W / S in air    | Pitch forward / backward                                                                    |
| Q + A / D in air    | Fast barrel roll                                                                            |
| E while driving     | Right a stopped, overturned vehicle                                                         |
| Shift+G             | Start guided driving as a passenger                                                         |
| M                   | Request or cancel a motorway ramp                                                           |
| C, R                | Start a courier job or checkpoint race. Press either again to cancel                        |
| N                   | Enter the street tour. Any key returns                                                      |
| 1–5, 0              | Select equipment in wheel order, skipping empty hands. Use 0 for empty hands when available |
| ↑ / ↓               | Previous / next visual preset                                                               |
| Escape              | Pause or release the pointer                                                                |

### Skycraft and public transport

Aim at a vehicle or shelter to see what you can do there. When several vehicles are in reach, looking at one selects it for boarding.

To pilot a **skycraft**, use **Tab** to fly up to a low drifter over an avenue, or approach a landed craft. Aim at a drifter, commuter or express and press **F** to ride, then **G** to take control. Use **W/S** for forward and reverse, **A/D** to turn, **Space** to climb, **Q** to descend and **Shift** to boost. **G** switches between piloting and hovering once you take over. **F** leaves the craft hovering under your feet. A02 remains a scheduled passenger service.

Press **T** to find a nearby N07 bus stop, again for A02 and once more to hide the guide. At a stop, **T** points to a connecting line. Follow the arrow and the lit marker. Press **F** at the platform to board or join the queue. Walk away or press **F** again to cancel.

- **N07** runs north and south. Amber stops show how far away the next bus is. Press **E** to request or cancel the next stop, or to step onto the pavement while the doors are open. **F** exits to the roof, just like in a car.
- **A02** flies east and west between paired cyan platforms on dry avenues. The board counts down to arrival. Stay aboard through the turn and descent for automatic exit at the other end.

### Street runs

At the starting intersection, look along the avenue for a teal N07 bus. Walk up to the door and press **F**. As a passenger you can ride the route hands-free. Press **G** to take the wheel on city streets. Steer with **A/D** and accelerate with **W**. Hold **Shift** to accelerate with Nitro, even from a stop. Release it to coast or press **S** to brake before a corner. To drift, steer into the turn and briefly hold **Q**, then release it and steer into the slide. Rain reduces grip. Watch for crossing traffic and parked vehicles.

Carry speed over a raised bridge to launch off the crest, or tap **Space** on the road to jump. Let go of **A/D** for a level jump. While airborne, use short taps to roll and countersteer to slow the rotation. The suspension compresses on landing. A hard impact can tip the car onto its roof. Wait until it stops, then press **E** to right it.

For a front flip, hold **Q**, tap **Space** and hold **W**. As the roof turns toward the ground, switch from **W** to **S** for about the same amount of time to slow the rotation. Release **Q** before touchdown. Reverse the order for a backflip, or use **A/D** for a barrel roll. Rotation continues after you release the keys.

Aim a rifle or binoculars at a car to see its damage percentage. Drivers see damage beside their speed. Hard impacts and gunfire dent panels and reduce power. Recovery leaves damage in place. At 65% damage the engine starts smoking. At 100% the vehicle catches fire and explodes after 2.4 seconds.

When driving, you can knock pedestrians down in either mode. A crawl nudges walkers, a direct hit throws them forward and a glancing hit can send them sideways. Driving over someone on the ground can push them along the road. AI traffic still yields.

Blasts can flip nearby cars and set off chain reactions. Heavier vehicles move less. Exposed pedestrians within 5 metres are thrown clear, and a blast can also knock you back on foot. Damage to you and other vehicles is strongest within 2.5 metres and falls to zero at 10 metres. Solid cover shields you. In Silence, press **R** after a fatal blast to respawn with your score and placed equipment. In Blacklist, a fatal blast ends the run.

To hand control back, line up with an open lane and press **G**. Press **F** to climb onto the roof and let the car brake to a stop. As a passenger, **Shift+G** starts guided driving. Use **A/D** to choose turns and **Shift+A/D** to change lanes on avenues. **M** requests a ramp from an open lane and switches to guided driving. You can also steer directly onto a ramp to stay in free driving. Once back on a city street, switch to passenger mode and press **G** again to steer freely.

Step onto a roof and jump to a different vehicle within four seconds for a chain bonus. Gold parcels pay once when you land or board. Press **C** to mark a delivery, then catch it before its timer or travel allowance runs out. Press **R** to race through six cyan gates in order on foot, by jetpack or in traffic. Switch off flight to score a gate.

## Interface

The upper left shows your score and combo on scored difficulties. The fuel gauge appears during flight or while jetpack fuel is below full. **Settings → Gameplay** lets you show FPS, adjust mouse sensitivity or compare both mode descriptions. **Reset all** restores browser defaults including key bindings.

Use **Jump to section** on wider screens to find a group in Settings. On smaller screens, scroll within the selected tab. Preferences are saved in this browser.

- **Gameplay → Vehicles & transit** adjusts road traffic from 25% to 150% and the extra chase camera gap from 1 to 10 metres. Changes to road density take effect as vehicles enter and leave. Bus and shuttle service continues. You can use mph, hide driving prompts or hide optional courier markers. Active route boards and objectives remain available.
- **Gameplay → Camera** lets you invert vertical look and disable the widening field of view during flight. To reduce motion further, turn off **Graphics → Color & motion → Speed effects**.
- **Graphics → City detail** controls shadow strength, apartment interiors and windblown debris. **Weather & sky** separates lightning flashes, ground mist, street haze and aurora.

### Performance

Under **Settings → Graphics → Performance preset**, choose **Very low**, **Low**, **Medium**, **High** or **Ultra** (default). **Ultra** renders at 150% of the window dimensions and **High** at 125%. **Medium** renders at 100% with 75% road traffic. **Low** uses 75% scale and half traffic, and **Very low** uses 50% scale and quarter traffic. These three levels turn off MSAA, wet reflections, city shadows and ground mist. They also shorten the range of facade and character detail and simplify road trails. Traffic changes gradually as vehicles enter and leave.

Anti-Aliasing offers Off, 2×, 4× and 8× MSAA. Unsupported levels are disabled. The default is 4× or the highest supported lower level, with FXAA enabled. Turn on TAA to reduce shimmer during movement. It can leave trails on fast-moving objects, so it starts off. Color grading, chromatic aberration, vignette and film grain can each be switched independently of the selected preset.

### Visual presets

[Compare the original nine presets](docs/media/presets.jpg). Use **↑ / ↓** during play or a city tour, or choose **Visual preset** while paused. New players start with **Neon Wash**. Press **↑** for Blue Hour and again for Deep Indigo, or **↓** from Neon Wash for Original. The game remembers your selection. Settings → Controls lists tool slots and lets you rebind the preset arrows. The rain and bloom switches in Graphics still take priority.

| Key | Preset       | Key | Preset      | Key | Preset    |
| --- | ------------ | --- | ----------- | --- | --------- |
| 1   | Default      | 4   | Nightfall   | 7   | Cinematic |
| 2   | Clean        | 5   | Burning Sky | 8   | Downpour  |
| 3   | Blade Runner | 6   | Synthwave   | 9   | Noir      |

### Audio

Click or press a key to start music. In **Settings → Audio**, adjust music, effects and ambience independently.

- **Music** starts with a random track from the three original Neon Rooftop Drift songs. Turn off **Loop current song** to cycle through them with two-second crossfades.
- **SFX** covers movement and gameplay. The **Footsteps** slider adjusts walking, running and landing within that mix. Jetpack and falling sounds use AudioWorklet and need localhost or HTTPS.
- **City and weather ambience** adds city hum, rooftop wind, rain and thunder. Lower **Rain hiss** to soften steady rain and tyre spray while keeping individual drops and thunder.
- **Spatial city sounds** pans nearby sounds as you move. Under **City sound mix**, adjust road and air traffic, elevated trains, the waterfront and street life separately.

## Live scenery editor

Press **F2** or choose **Scenery** from Pause. Gameplay and the tour camera stop while the city keeps animating. Use the preview list to inspect balconies, storefronts, street furniture and rooftops without moving your player. Choose **Full view** to hide the panel while keeping the selected camera, then **Show controls** to continue editing. Press **F2** or **Esc** to return.

Sliders, number fields and color swatches apply immediately. Reset one group or all groups to the project defaults. Edits last until reload. To keep a look, choose **Export JSON** and replace [data/scenery.json](data/scenery.json) with the downloaded file.

## Run locally

This is the Three.js and TypeScript port of the original Godot game. Use Node.js 24 and pnpm 10.6.5.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open [localhost on port 5181](http://localhost:5181/).

For a static release run `pnpm build`. Serve the entire `dist/` folder over HTTPS or localhost for offline support. The relative asset paths support subdirectories. Run `pnpm preview` to test the build at [localhost on port 4181](http://localhost:4181/). Music and fonts are served locally. There is no backend or Godot runtime.

### GitHub Pages

Pushes to `main` run the tests and production build, then publish `dist/` through GitHub Actions. To redeploy manually, run the **Deploy Nightwalk** workflow from the Actions tab. Keep public asset URLs relative so the game works under the repository subdirectory.

## Development

- [Systems and configuration](docs/systems.md) covers the gameplay rules, JSON files and tuning units.
- [Architecture and port decisions](docs/architecture.md) describes the simulation, rendering pipeline, browser adaptations and known differences.
- [Verification](docs/verification.md) includes test commands, capture locations and manual checks.
- [Browser screenshots](docs/screenshots.md) shows the city, traversal, prism camera and mode selection.

Run `pnpm test` for the simulation tests, `pnpm build` for strict type checking and the release bundle, and `pnpm format` to format source and docs. Browser checks use Playwright with locally installed Chrome.

Copyright © 2026 Nightwalk contributors. See [LICENSE](LICENSE). The three original Neon Rooftop Drift tracks and icon come from the supplied project. Three.js and Noto Sans retain their respective licenses.
