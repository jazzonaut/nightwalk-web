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

Open [localhost on port 5181](http://localhost:5181/). Choose **Enter**. Use the mode switch in the lower right to pick Silence or Resonance. Select a difficulty card to start immediately. Click the game to capture the mouse if the browser asks for another gesture. Press Escape to pause or resume. **City tour** flies through the streets without starting a session.

For a static release run `pnpm build`. Serve the entire `dist/` folder over HTTP. The relative asset paths support subdirectories. Run `pnpm preview` to test the build at [localhost on port 4181](http://localhost:4181/). Music and fonts are served locally. There is no backend or Godot runtime.

## GitHub Pages

Pushes to `main` run the tests and production build, then publish `dist/` through GitHub Actions. To redeploy manually, run the **Deploy Nightwalk** workflow from the Actions tab. Keep public asset URLs relative so the game works under the repository subdirectory.

## Interface

The blue number shows your score and the orange multiplier shows your combo. The eight cyan blocks show remaining jetpack fuel. In Resonance, orange and red bars appear when alert or exposure rises. Observer hides the score. **Settings → Gameplay** lets you hide FPS, adjust mouse sensitivity or show both game modes as cards. **Reset All** restores browser defaults including key bindings.

**Settings → Graphics → Resolution Scale** defaults to 150%. A 1920 × 1080 window renders at 2880 × 1620 before the browser scales the game back to the window. Existing profiles keep their saved scale. For a lighter GPU workload, try 100%.

Anti-Aliasing offers Off, 2×, 4× and 8× MSAA. Unsupported levels are disabled. The default is 4× or the highest supported lower level, with FXAA enabled. Turn on TAA to reduce shimmer during movement. It can leave trails on fast-moving objects, so it starts off. Color grading, chromatic aberration, vignette and film grain can each be switched independently of the selected preset.

### Visual presets

[Compare all nine presets](docs/media/presets.jpg). Use the number row during play or a city tour. The game shows the preset name briefly and remembers your selection on this device. Press **1** to restore the Default preset. Press **0** to compare Muted Neon on and off without changing presets. This switch starts on and is also available under **Settings → Graphics**. The rain and bloom switches in Graphics still take priority.

| Key | Preset       | Key | Preset      | Key | Preset    |
| --- | ------------ | --- | ----------- | --- | --------- |
| 1   | Default      | 4   | Nightfall   | 7   | Cinematic |
| 2   | Clean        | 5   | Burning Sky | 8   | Downpour  |
| 3   | Blade Runner | 6   | Synthwave   | 9   | Noir      |

## Live scenery editor

Press **F2** or choose **Scenery** from Pause. Gameplay and the tour camera stop while the city keeps animating. Use the preview list to inspect balconies, storefronts, street furniture and rooftops without moving your player. Press **F2** or **Esc** to return.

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
| N                   | Enter the street tour. Any key returns                                           |
| 1–9                 | Switch visual preset and save the choice                                         |
| Escape              | Pause or release the pointer                                                     |

The spotlight shines while equipped. Prism view is for aiming and zooming. Exit it before placing another prism. **Explorer** charges 10 points per prism including the first one. Removing a prism gives no refund. **Wanderer** and **Architect** increase costs and reduce rewards. In **Resonance**, pickups attract Seekers. Hold the decoy tool on a distant spot to lure them away. When the Warden core turns orange, keep a beam on it for four seconds.

## Development

- [Systems and configuration](docs/systems.md) covers the gameplay rules, JSON files and tuning units.
- [Architecture and port decisions](docs/architecture.md) describes the simulation, rendering pipeline, browser adaptations and known differences.
- [Verification](docs/verification.md) includes test commands, capture locations and manual checks.
- [Browser screenshots](docs/screenshots.md) shows the city, traversal, prism camera and Warden.

Run `pnpm test` for the simulation tests, `pnpm build` for strict type checking and the release bundle, and `pnpm format` to format source and docs. Browser checks use Playwright with locally installed Chrome.

Copyright © 2026 Nightwalk contributors. See [LICENSE](LICENSE). The three original Neon Rooftop Drift tracks and icon come from the supplied project. Three.js and Noto Sans retain their respective licenses.
