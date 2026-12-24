import { jsPDF } from 'jspdf';
import { svg2pdf } from 'svg2pdf.js';

const MM = 72 / 25.4;
const BLEED = 3 * MM;
const MARKS = 10 * MM;

interface Input {
  /** Base64 TTF, or null for the built-in Helvetica. */
  font: string | null;
  /** Base64 ICC profile. */
  icc: string;
  components: 3 | 4;
  condition: string;
}

/** Box and object hooks jsPDF has but its types leave out. */
interface Internals {
  events: { subscribe(topic: string, callback: () => void): void };
  getCurrentPageInfo(): { pageContext: Record<string, unknown> };
  newObject(): number;
  write(...text: string[]): void;
  getEncryptor?: unknown;
}

const bytesOf = (base64: string) => atob(base64);
const hexOf = (binary: string) => Array.from(binary, (char) => char.charCodeAt(0).toString(16).padStart(2, '0')).join('');

/** One A4 landscape page with bleed, crop marks, embedded font, and output intent. */
async function make({ font, icc, components, condition }: Input): Promise<string> {
  const trim = { width: 297 * MM, height: 210 * MM };
  const width = trim.width + 2 * MARKS;
  const height = trim.height + 2 * MARKS;
  const doc = new jsPDF({ unit: 'pt', format: [width, height], orientation: 'landscape', compress: true, putOnlyUsedFonts: true });
  const internal = doc.internal as unknown as Internals;

  const box = (inset: number) => ({ bottomLeftX: inset, bottomLeftY: inset, topRightX: width - inset, topRightY: height - inset });
  Object.assign(internal.getCurrentPageInfo().pageContext, { trimBox: box(MARKS), bleedBox: box(MARKS - BLEED) });

  let intent = 0;
  internal.events.subscribe('postPutResources', () => {
    // Hex keeps the profile clear of jsPDF's own text encoding.
    const hex = `${hexOf(bytesOf(icc))}>`;
    const profile = internal.newObject();
    internal.write(`<< /N ${components} /Filter /ASCIIHexDecode /Length ${hex.length} >>`);
    internal.write('stream');
    internal.write(hex);
    internal.write('endstream');
    internal.write('endobj');
    intent = internal.newObject();
    internal.write(
      `<< /Type /OutputIntent /S /GTS_PDFX /OutputConditionIdentifier (${condition}) /Info (${condition}) /DestOutputProfile ${profile} 0 R >>`,
    );
    internal.write('endobj');
  });
  internal.events.subscribe('putCatalog', () => internal.write(`/OutputIntents [${intent} 0 R]`));

  if (font) {
    doc.addFileToVFS('spike.ttf', font);
    doc.addFont('spike.ttf', 'Spike', 'normal');
  }

  // Crop marks, outside the bleed.
  doc.setLineWidth(0.25);
  for (const x of [MARKS, width - MARKS]) {
    doc.line(x, 0, x, MARKS - BLEED - 2);
    doc.line(x, height - MARKS + BLEED + 2, x, height);
  }
  for (const y of [MARKS, height - MARKS]) {
    doc.line(0, y, MARKS - BLEED - 2, y);
    doc.line(width - MARKS + BLEED + 2, y, width, y);
  }

  // The same route the app takes: an SVG through svg2pdf.
  const family = font ? 'Spike' : 'Helvetica';
  const host = document.createElement('div');
  host.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 303 216" width="303" height="216">
    <rect width="303" height="216" fill="#dbeafe"/>
    <path d="M60 60h120v80h-120z" fill="#34c759" stroke="#0f172a"/>
    <text x="30" y="40" font-family="${family}" font-size="12">Łódź, Ελλάδα, Москва, Besançon</text>
    <text x="30" y="170" font-family="${family}" font-size="12">שלום العربية 東京</text>
  </svg>`;
  document.body.append(host);
  await svg2pdf(host.querySelector('svg')!, doc, {
    x: MARKS - BLEED,
    y: MARKS - BLEED,
    width: trim.width + 2 * BLEED,
    height: trim.height + 2 * BLEED,
  });
  host.remove();
  return doc.output('datauristring').split(',')[1];
}

Object.assign(window, { make });
