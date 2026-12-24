# GeoCarto

A visual-first cartography app — an open-canvas map editor for editorial and casual map makers. Browser-based (Phase 1), native macOS later (Tauri). Open a basemap, annotate it on an open canvas, export print-ready images.

## Stack

- Vite 7 + React 19 + TypeScript (strict)
- Tailwind v4 + shadcn/ui (new-york, neutral) + lucide-react
- Vitest (unit) + Playwright (e2e)
- Planned per milestone: MapLibre GL + PMTiles (basemap), Konva (annotations),
  deck.gl (data layers), terra-draw (drawing), Zustand + Immer (state)

## Commands

- `npm run dev` — dev server (http://localhost:5173)
- `npm run build` — typecheck + production build
- `npm run typecheck` — `tsc --noEmit`
- `npm run lint` — ESLint
- `npm run format` — Prettier
- `npm test` — Vitest unit tests
- `npm run test:e2e` — Playwright e2e tests
- `npm run test:prod` — smoke tests of the production build (run `npm run build` first)
- `npm run bundle-budget` — size limits for startup, lazy features, and the HTML runtime
- `npm run bench` — benchmarks; see `tests/bench/README.md`

## Layout

Source folders under `src/` mirror the app domains — `app`, `canvas`, `layers`,
`tools`, `style`, `render`, `import`, `export`, `project`, `state`, `ui`, `basemap`.
Empty domain folders carry a README describing their future role.

The `@/` alias maps to `src/`.

## Conventions

- The project document (`.cartoproj`) is the source of truth. MapLibre, Konva, and
  export code render from this model — they do not own independent state.
- `src/render` is the only place that decides how annotations look: one builder per
  kind makes a scene, and the editor and every export paint that scene. Never draw an
  annotation anywhere else.
- French lives in `src/i18n/fr.ts` and loads on demand; add every string to it and to
  `locales.ts`.
- `tests/e2e/parity-tolerances.json` records how far each export strays from the editor,
  per annotation kind. Lower the numbers, never raise them to get a change through.
- Web Mercator only for now. Non-GeoJSON import stays behind its milestone gate.
- The app ships as both a web build and a Tauri 2 desktop app (`src-tauri/`). The
  web build must keep full feature parity — every desktop-specific path is additive
  and guarded by `isTauri()` (`src/app/platform.ts`). See `src-tauri/README.md` for
  the platform differences (file dialogs, basemap fetch via the HTTP plugin).
- The web build is an installable PWA used on iPads with touch + Apple Pencil.
  Canvas input goes through the unified pointer-event pipeline in
  `src/canvas/AnnotationStage.tsx` and `src/canvas/stage/` (mouse acts on press; touch/pen act on tap,
  with long-press context menus and palm rejection); two-finger workspace
  navigation lives in `src/canvas/touchGestures.ts` + `MapCanvas.tsx`; brush
  geometry (presets + Pencil pressure outlines) is shared by the editor and all
  exporters via `src/style/brushStroke.ts`. New canvas interactions must handle
  `pointerType` touch/pen, not just mouse, and new interactive chrome should
  size hit targets with Tailwind `pointer-coarse:` variants.
