/**
 * Replaces the optional modules jsPDF loads for `doc.html()` and
 * `doc.addSvgAsImage()` (html2canvas, canvg, dompurify; see the aliases in
 * vite.config.ts). GeoCarto uses neither, so ~380 KB stays out of the build.
 */
export default function unavailable(): never {
  throw new Error('This jsPDF feature is not included in GeoCarto.');
}
