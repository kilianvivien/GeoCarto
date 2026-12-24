# Handover — version 0.5.0

Written 24 December 2026, after milestone M37. Branch: `claude/tender-rubin-ek64ql`.
There is no pull request yet.

## Where things stand

| Milestone | State |
| --- | --- |
| M36 | Done |
| M37 — One renderer | Done |
| M38 — Project format v2 | **Next**, not started |
| M39–M50 | Not started |

The plan itself is not in the repository (`docs/` is gitignored). Attach it again
when you start the next session.

## What M37 changed

- `src/render` turns the document into a scene, which the editor and every export
  paint. There is one builder per annotation kind. See `src/render/README.md`.
- `renderAnnotations.ts`, the string builders in `svg.ts`, and
  `projectedRender.ts` are gone.
- `AnnotationStage.tsx` went from 2,684 lines to about 290. Its parts are in
  `src/canvas/stage/`, one file per role.
- Hatches on data layers are real patterns in SVG and PDF, and show on projected
  pages too.
- The export dialog says what a vector PDF does not keep.

### What people may notice

- Opacity now fades every part of an annotation in the editor. Text, pins, and
  legend text used to ignore it there, though exports applied it.
- PNG draws annotations in document order. Those pinned to the map used to end up
  beneath all the others.
- Hatches are cut at rounded corners, line halos follow the smoothed line, and a
  subtitle sits below a title that wraps.
- PNG measurement labels include the area. Projected exports scale line widths.

## Known gaps

- **PDF:** blend modes are lost. Shadows and see-through outlined shapes become
  pictures, because svg2pdf has no filters or group opacity.
- **PDF fonts:** Polish, Greek, and Cyrillic text comes out garbled. M39/M40 cover it.
- **Parity:** `tests/e2e/parity-tolerances.json` has the measured distance from the
  editor. What is left is small text differences, blend modes in PDF, and PDF
  readers not smoothing enlarged pictures.
- **Devices:** nothing was tried on a real Mac, iPad, Apple Pencil, or Safari.
- **Branch protection:** requiring the "CI passed" check is a GitHub setting that
  the repository owner has to change.
- **June audit:** the plan mentions it, but it is not in the repository.

## Starting M38

M38 introduces `version: 2` of the project file: shared `sources`, content-hashed
`assets`, a `theme`, `layers`, and `pages` that own their frame, camera, basemap,
projection, and annotations. The file is plain JSON or a zipped package.

- The current format is in `src/project/cartoproj.ts` and `src/project/serialize.ts`.
- Begin with a pure `migrateV1toV2`, and fixtures from every released minor version.
- Old projects must look the same. `tests/fixtures/parity.cartoproj` and
  `parity-effects.cartoproj` are v1 files: migrated, they must still match.
- The scene builders read annotations, layers, and the frame, not the whole
  document. `src/export/pageScene.ts` is where a page would be passed in.
- The agent skill has to keep accepting v1 files, and document v2.

## Pitfalls

- A key listener must not be attached again on every render: the app's own Escape
  shortcut runs first and can render the stage, and the new listener then misses the
  key. See `src/canvas/stage/useDrawing.ts`.
- The stage is in the startup bundle, so never import `dataLayers.ts` or
  `svgBackend.ts` from it.
- Browsers skip an opaque picture drawn wholly outside a canvas, shadow included.
  `nodePicture` in `canvasBackend.ts` works around that.
- On Linux, two e2e tests can fail without a bug. `export-visual-diff` has only a
  macOS baseline and writes a Linux one, which should be deleted, not committed.
  `performance-smoke` can miss its 2-second cold start on a slow machine; the commit
  before M37 missed it as well.
- Do not run the unit tests, a build, and e2e at once: the map can load too slowly.

## Commands worth knowing

- `npx playwright test renderer-parity` compares every output with the editor. With
  `UPDATE_PARITY=1` and `--workers=1` it rewrites the tolerances, which may only go down.
- `npm run bench` times the main actions; `tests/bench/README.md` explains how to
  compare two commits.
