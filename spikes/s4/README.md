# S4 — Print features in the PDF

**Question.** Can jsPDF output be post-processed for page boxes, fonts, and an ICC
intent? (M39)

**Answer: yes, and no post-processing library is needed.** jsPDF 4 has the hooks; its
type definitions just leave them out.

A one-page A4 landscape sheet with 3 mm bleed and crop marks, drawn through
`svg2pdf.js` like the app's own export:

| Feature | How | Checked with |
| --- | --- | --- |
| Trim and bleed boxes | `trimBox` / `bleedBox` on the page context | `pdfinfo -box`: trim is 841.89 × 595.27 pt, which is 297 × 210 mm |
| Embedded fonts | `addFileToVFS` + `addFont`, then the SVG's `font-family` picks it | `pdffonts`: embedded, with Unicode mapping. A 742 KB font added about 50 KB |
| ICC output intent | objects written on `postPutResources`, linked on `putCatalog` | present in the catalog; `qpdf --check` and Ghostscript report no errors |

Findings:

- **Today's vector PDF garbles text outside Western European languages.** With the
  built-in fonts, "Łódź, Ελλάδα, Москва" comes out as "Aódz, •»»¬´±, >A:20", on the page
  and when copied. Embedding a font fixes it: the text prints and extracts correctly.
- **Fonts must be TrueType (`.ttf`).** With an OpenType/CFF file (`.otf`) jsPDF fails
  silently: nothing is embedded and the text is garbage. The fonts chosen for M40 need
  `.ttf` files, and user-supplied `.otf` files need converting or refusing.
- A character missing from the font disappears without a warning, so preflight has to
  check coverage. Japanese was lost this way here.
- An intent only describes a printing condition. Colours stay RGB: svg2pdf writes RGB,
  so real CMYK output remains a separate question.
- jsPDF writes PDF 1.3 and sets no font subset prefix. Whether a PDF/X checker accepts
  the file is **untested**; that needs a professional preflight tool.

**Fallback, not needed:** RGB PDF with correct trim and bleed only.

**Reproduce:** `npm run dev`, then
`node spikes/s4/run.mjs font.ttf rgb.icc cmyk.icc out/` (needs `qpdf`, `gs`, and poppler).
