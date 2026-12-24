# export

Renders the project document to downloadable artwork. Every exporter is
lazy-loaded from the Export dialog so its heavy deps stay out of the initial
bundle.

Annotations, projected pages, and vector data layers are drawn from the scene in
`src/render`, the same one the editor shows; `pageScene.ts` puts it together for
a page.

- `raster.ts` — PNG / JPEG: an offscreen MapLibre render with the scene painted
  over it. Exposes `renderBasemapCanvas` for reuse.
- `svg.ts` — SVG. The basemap is a raster `<image>`; everything else, halos,
  shadows, and blend modes included, stays an editable vector object.
- `pdf.ts` — a raster page, or the SVG converted by svg2pdf.js. That converter
  knows no filters or group opacity, so shadows and see-through outlined shapes
  become pictures. Blend modes are lost.
