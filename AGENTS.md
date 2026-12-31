# Happy Hare Console

A web interface for [Happy Hare](https://github.com/moggieuk/Happy-Hare) that animates the MMU from
a printer or the Happy Hare simulator, live or from a recording. This file is the always-loaded
orientation; deeper knowledge lives in `.agents/skills/` as [Agent Skills](https://agentskills.io),
listed at the end.

## Layout

- The application is Vue 3 with Pinia, built by Vite into `dist/` (not committed). The code is
  TypeScript and `<script setup>` components.
  - `src/core/`: the logic, with no DOM access, and its tests (`*.test.mjs`).
  - `src/scene/`: the drawn scene: `model/` works a frame out into a drawing, `parts/` are the Vue
    components that render it.
  - `src/engine.ts`: the session: connection, source, playback and the frame loop, wired to the stores.
  - `src/stores/`, `src/composables/`, `src/components/`, `src/panels/`: the page, one component a panel.
  - `src/styles/style.css`: the one stylesheet.
- `docs/README.md` is the technical reference (modules, data sources, how telemetry is drawn); read
  it before changing behavior.
- `install.sh` and `nginx/happy-hare-console.conf` install a release on a printer. The Pre-release
  workflow publishes one for every merge that changes the site, and the Promote workflow makes the
  newest of them the stable release; nobody pushes a tag.
- Tests beside the code: `src/**/*.test.mjs` (logic) and `src/**/*.spec.ts` (components). Tests of the
  whole: `tests/install/` (the installer and the release version, in Python) and `tests/browser/`
  (Playwright, against `dist/`).

## Testing

```bash
make setup        # install the Node packages
make dev          # serve from source, reloading as files change
make build        # build dist/
make test         # JavaScript and component tests, the type check, then the installer tests
make test-browser # the browser tests, against the built site
make lint         # ruff and ESLint
make format       # Prettier
make spellcheck   # CSpell, US English; add real project terms to .project-words.txt
```

If you fix a bug, write a test that fails before the fix and passes after. One basic test per fix is
enough.

## Code style

`make lint` must pass: ESLint with the recommended JavaScript, TypeScript and Vue rules
(`eslint.config.js`), with no warnings. Fix what it reports rather than turning a rule off; the few
rules that are off say why in the config. Layout belongs to Prettier (`.prettierrc.json`: single
quotes, no semicolons, two spaces, 120 columns), run with `make format`; `make lint` fails on a file that is not formatted.

Every source file (`.js`, `.mjs`, `.ts`, `.vue`, `.css`, `.py`, `.sh`) opens with the Happy Hare
header, and `make lint` fails on one that does not (`.github/scripts/check-headers.mjs`). Copy it
from a neighboring file and give it the module's own title and goal:

```js
/*
 * Happy Hare Console
 * <Short title of the module>
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: <What the module is for, in a sentence>
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */
```

A `.vue` file carries the same text in an `<!-- -->` comment above `<script setup>`, and a `.py` or
`.sh` file in `#` lines.

## Text

The page's own text lives in `src/locales/en.json`, not in the code: groups by where it appears, names in
PascalCase, `{name}` where a value goes. Code asks for it by key: `t('Panels.Connection.Connect')` from
`src/core/i18n.ts` in `src/core/` and `src/scene/`, and from `src/composables/useI18n.ts` in components, which
are then drawn again when the language changes.

- A sentence is one message with its values as placeholders, never words joined in code: another language
  orders them differently. A message that depends on a count is asked for with `tc` and holds its forms as
  `one | other`.
- Text is never an identifier: logic compares ids and kinds, and a label is looked up only to be shown.
- What the printer says is never translated: G-code, Happy Hare's messages and action names, Klipper's states,
  sensor and parameter names.
- Where a key is worked out as the page runs, name its group in a comment, `// i18n: every message of
  Trace.Kinds`, so that `make lint` knows the group is used.
- `make lint` fails on a key English lacks, a message nothing asks for, and a language whose messages do not
  match English's.
- A new language is a copy of `en.json` under its code, and an entry in `LOCALES` in `src/core/i18n.ts`:
  `de: { name: 'Deutsch', load: () => import('../locales/de.json') }`. It is then offered in Settings, and used
  where it is the browser's language.
- Text a store holds (the connection and mode lines, a message already shown) keeps the language it was written
  in until it is next written.

## TypeScript in `src/core/`

A module is `<name>.ts`, and everything that imports it names it with that extension
(`from './util.ts'`), tests included. Node 22.18 or later runs the tests
with the types stripped, so they stay plain `node --test` with no build; that limits the modules to
syntax that can be erased (no enums, namespaces or parameter properties: `erasableSyntaxOnly`).
Give a module's shapes real types: no `any`, and `unknown` for what arrives from outside.

## Rules that are easy to break

- **Keep `dist/` flat.** The Happy Hare simulator serves only `index.html` and `<name>.js` /
  `<name>.css` directly inside the built folder (`assetsDir: ''` in `vite.config.ts`). An image or
  font file, or a second folder, loads from nginx but 404s under the simulator. Artwork is inline
  SVG paths (`unit-icons.ts`).
- **Relative URLs only.** The page is served from a port's root by nginx and from `/sim/console/` by
  the simulator. `tests/install/test_install.py` fails on a root-absolute `src`, `href`, `import` or `url()`.
- **`src/core/` has no DOM access and no Vue.** It is what the JavaScript tests cover, with plain
  `node --test`. What touches the page is a component, a composable or `src/scene/`.
- **The engine's store is not reactive.** It is written many times a frame. Panels draw from the
  frame the loop publishes (`useFrame`) and from the Pinia stores, and ask the engine to act through
  `engine()` (`src/composables/useEngine.ts`).
- **The scene's components only draw.** What is drawn, and where, is worked out in `src/scene/model/`;
  a part's template renders the drawing it is given. The spools are the exception: `SpoolMount.vue`
  holds a `SpoolRenderer`, which keeps its own nodes between frames.
- **A panel's place belongs to the layout.** `src/core/layout.ts` works out the order, the width
  (full, two thirds, half or a third) and the rows of the main area, and `Panel.vue` applies it. A
  side panel dragged to the main area is the same component, teleported there by `App.vue`, so
  nothing may assume a panel's parent or column: style it by its own id or `data-panel`, not by
  `.left-column`. There its contents are held in `.panel-body` at the side column's width unless
  `layout.ts` lists it as fluid, and the panel itself is no wider than `fixedWidth` gives it, the rest of
  its row sharing what it leaves. A main panel that shares its row has the class `.shared`. A new
  panel is added to `PANELS`, and the Spoolman library, a drawer in the playback window, is not one.
- **The scene grows wider, not taller.** Past `maxScenePx` (`src/scene/model/rack.ts`) the scale
  holds and the viewBox opens out to each side, which shows more of the rack. What is drawn to the
  scene's edges takes them from the frame's `bleed`, never from `SCENE_WIDTH` alone.
- **Happy Hare is a separate repository.** The telemetry stream, the `mmu_machine` object and the
  simulator's `sim.console.*` calls are a contract with it. A change to what the Console expects
  usually needs a matching change there, and nothing here tests that side.
- **Changes that break existing setups will probably be rejected.** That includes the installed
  nginx site name, its port choice, the update manager section name and the release asset's name
  (`happy-hare-console.zip`, which Moonraker takes from the section name).

## Branches

There are two branches. `main` is what is released: every merge to it that changes the site is
published as a pre-release, which printers on the beta channel update to. `development` holds work
that is still being tested, and nothing is published from it: pull requests for such work target
it, and it is merged to `main` by pull request when it is good. A change that needs no such testing
targets `main` as before. Printers install and update from published releases, not from a branch.
The simulator that serves this checkout's `dist/` is on Happy Hare's `development` branch until it
reaches a Happy Hare release.

## Commit and PR titles

Conventional commits: `feat`, `fix`, `chore` or `docs`, then `: ` and a subject, with a scope where
it helps (`feat(scene): ...`, `fix(install): ...`). A CI check enforces the PR title.

## Subsystem knowledge (`.agents/skills/<name>/SKILL.md`)

Agents that support Agent Skills load these when relevant; otherwise read the matching `SKILL.md`
before touching that area.

- **`telemetry-playback`**: what a telemetry record means, how moves become animation steps, and the
  inferences the Console makes because telemetry does not say (NFC scans, empty gates, sensor limits).
- **`scene-and-frame-loop`**: how the engine, the published frame and the scene's model and components divide the work,
  the frame loop and spool rotation conventions.
- **`simulator-verification`**: running the Console against the Happy Hare simulator, capturing a
  recording, and checking an animation frame by frame instead of by eye.
- **`installer-nginx`**: `install.sh`, the release zip, the nginx site, the Moonraker update manager
  entry and how the installer is tested without root.

These do not replace reading the code. They record invariants and decisions that already cost a
debugging session once.
