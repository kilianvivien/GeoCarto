# canvas

MapLibre instance, deck.gl overlay, Konva annotation stage, HTML overlay, and
geo↔screen coordinate/export-frame math. See PRD §3–4 and §8.

`AnnotationStage.tsx` wires pointer and keyboard input to `stage/`, which has one
file per role: shapes, dragging and guides, selection handles, drawing tools, the
brush, the marquee, text editing, and menus. How an annotation looks is decided
in `src/render`.
