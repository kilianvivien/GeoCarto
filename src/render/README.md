# render

One renderer for the editor and every export.

1. **Scene builders** turn the document into a tree of nodes (`scene.ts`: path,
   text, image, group, clip) in editor pixels, with nothing left to decide.
   `annotations/` has one builder per annotation kind; `dataLayers.ts` covers
   projected pages and vector data layers. Text is wrapped and placed in
   `textLayout.ts`.
2. **Backends** paint the tree: `canvasBackend.ts` for the editor's Konva shapes
   and PNG/JPEG, `svgBackend.ts` for SVG and PDF.

To add an annotation kind, add its type and write one builder in
`annotations/`. The editor, its hit areas, and all exports follow from it. Add an
example to `tests/fixtures/parity.cartoproj`, which compares every output with
the editor.

The stage is part of the startup bundle: do not import `dataLayers.ts` or
`svgBackend.ts` from it.
