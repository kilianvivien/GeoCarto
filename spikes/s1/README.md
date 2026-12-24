# S1 — One scene, two canvases

**Question.** Can Canvas2D and Konva draw one scene within visual tolerance? (M37)

**Answer: yes, with route B.**

One scene of 25 pins with wrapped text (rotation, opacity, shadow, halo) was drawn
by a small Canvas2D backend and by Konva, two ways. "Off" is the share of inked
pixels differing by more than 8/255 in any channel.

| | Off at 1× | Off at 2× | Redraw, 200 objects at 2× |
| --- | --- | --- | --- |
| **A.** Translate nodes to `Konva.Path` / `Konva.Text` | 10.6% | 10.7% | 137 ms |
| **B.** One `Konva.Shape` per object whose `sceneFunc` calls the Canvas2D backend | 0% | 0% | 31 ms |

Timings are from a container without a GPU. Compare the two rows, not the absolute values.

- Route A is close by eye but never exact: Konva places text baselines, composites
  opacity, and draws shadows by its own rules. Each kind would need its own tolerance.
- Route B is the same code painting, so it is identical by construction. Konva keeps
  what it is good at: position, rotation, hit testing (checked), selection handles.

**For M37**

- Build the Canvas2D backend first, then host it in Konva. No separate Konva backend.
- Lay text out once, in the scene builder, and hand backends positioned lines. This is
  also what lets SVG and PDF wrap text, which they do not today.
- Each kind has to provide a hit area, since Konva no longer sees its shapes.
- Canvas shadows ignore the transform, so the backend needs the pixel ratio.
- `sceneFunc` reaches the native context through Konva's `_context`. It is not in the
  type definitions: keep that access in one place and cover it with a test.

**Fallback, not needed:** Konva displays a finished Canvas2D image with handles on top.

**Not covered:** patterns, clips, blend modes, images, and Safari.

**Reproduce:** `npm run dev`, then `node spikes/s1/run.mjs out.png`.
