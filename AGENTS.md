# Nightwalk

This is a Three.js and TypeScript game. Start with [architecture](docs/architecture.md) and [verification](docs/verification.md) for the subsystem you are changing.

## Configuration

- Give each tunable value one home under `data/`. Use snake_case keys and expose JSON through `src/core/config.ts`. Reuse an existing setting before adding another.
- Use `worldgen.json` for seeded layouts and shared building dimensions, `scenery.json` for visual detail, model scales and visibility, `core.json` for graphics and weather, and `presets.json` for selectable looks.
- Use metres for world distances and seconds for time. Include units in names when ambiguous. Document ranges and relationships, especially fractions, angles and values that control loops.
- Derive squared distances, padding and shader constants from the same inputs as the CPU. Keep mathematical identities, buffer layout, asset topology and fixed algorithm coefficients in code. Name or explain non-obvious constants.
- Preserve current defaults when moving settings. Test invalid combinations that can break streaming, produce invalid shaders or stall generation.

## Code style

- Name source files in kebab-case (`foot-traffic-walker.ts`). Keep `src/core/` for rules, `src/render/` for GPU work, `src/audio/` for sound and `src/ui/` for DOM. Put textures in `src/render/textures/`, models in `src/render/models/` and GLSL in `src/render/shaders/`.
- Start each module with a short comment saying what it owns. Give exported functions, classes and types a doc comment with units and invariants. Separate declarations and the phases of long functions with blank lines.
- Use descriptive names outside tight math. Split long functions into named steps that run in the original order, and reuse scratch objects instead of allocating per frame.

## Simulation and rendering

- Keep `src/core/` usable from Node without a browser or WebGL. Keep visual decoration in `src/render/`. Preserve seeded draw order, site IDs, collisions and puzzle routes when changing scenery.
- Use camera distance for detail transitions. Fade geometry before removing it from the batch. Allow for camera movement between uploads and the full bounds of each object. Use the same physical eye for the main and reflection passes.
- Reuse meshes, materials and textures. Prefer instancing for repeated props. Check frame times on comparable routes when changing rendering or streaming.
- Keep runtime assets local and compatible with the relative Vite base. Keep credentials, including `scenario.key`, out of source control, logs, browser code and public assets.

## Working and verifying

- Inspect staged and unstaged changes first. Preserve existing work and keep unrelated edits separate. Use the repository's pnpm version and Node.js 24. Format touched files with `pnpm exec prettier --write`.
- Run `pnpm test` and `pnpm build` for code or configuration changes. Run relevant browser checks against `pnpm dev` on port 5181 with Chrome. Reuse an existing server when available.
- For city rendering changes, run `pnpm test:graphics` and `pnpm test:pavement`. Check street, flight and rooftop views, including chunk crossings. Use `pnpm test:performance` for performance-sensitive work. Investigate regressions before changing test expectations.
- Save captures and benchmark output in ignored `artifacts/` by default. For deliberate visual changes, match the camera, time and preset across before-and-after views. Keep the [showcase](docs/nightwalk/index.html) curated at 20–30 comparisons. Update it only when requested.
