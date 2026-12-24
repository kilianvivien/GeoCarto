import type { TextNode } from './scene';

/**
 * The only place that measures and wraps text. Backends receive placed lines,
 * so every output breaks them at the same words. The wrapping rules are the
 * ones Konva applied to these texts before, which keeps old maps unchanged.
 */

type Font = TextNode['font'];

/** The CSS `font` value that canvas text needs. */
export function cssFont(font: Font): string {
  // A family saved with spaces needs quotes; lists and quoted names pass through.
  const family = /[",']/.test(font.family) || !font.family.includes(' ') ? font.family : `"${font.family}"`;
  return `${font.bold ? 'bold ' : ''}${font.size}px ${family}`;
}

let context: CanvasRenderingContext2D | null | undefined;
function measurer(font: Font): CanvasRenderingContext2D | null {
  if (context === undefined) context = document.createElement('canvas').getContext('2d');
  if (context) context.font = cssFont(font);
  return context;
}

function widthOf(text: string, font: Font): number {
  // Without a canvas (unit tests), an average letter is a little over half its size wide.
  return measurer(font)?.measureText(text).width ?? text.length * font.size * 0.55;
}

/** From the middle of a line down to its baseline. */
function baselineShift(font: Font): number {
  const metrics = measurer(font)?.measureText('M');
  if (!metrics) return font.size * 0.35;
  return (metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2;
}

function wrapParagraph(paragraph: string, width: number, font: Font): string[] {
  if (widthOf(paragraph, font) <= width) return [paragraph];
  const letters = Array.from(paragraph);
  const isBreak = (letter: string) => letter === ' ' || letter === '-';
  const lines: string[] = [];
  let start = 0;
  while (start < letters.length) {
    // The longest run of letters that fits.
    let low = start;
    let high = letters.length;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (widthOf(letters.slice(start, middle).join(''), font) <= width) low = middle;
      else high = middle - 1;
    }
    if (low === start) break; // Not even one letter fits.
    if (low === letters.length) {
      lines.push(letters.slice(start).join(''));
      break;
    }
    if (!isBreak(letters[low])) {
      let at = low - 1;
      while (at >= start && !isBreak(letters[at])) at -= 1;
      if (at >= start) low = at + 1;
    }
    lines.push(letters.slice(start, low).join('').trimEnd());
    start = low;
    while (start < letters.length && letters[start].trim() === '') start += 1;
  }
  return lines;
}

export interface TextOptions {
  x?: number;
  y?: number;
  /** Wrap to this width, padding included. Left out, the text keeps its own line breaks. */
  width?: number;
  padding?: number;
  opacity?: number;
}

/** A block of text whose top-left corner is at `x`, `y`. */
export function textBlock(text: string, font: Font, fill: string, options: TextOptions = {}): TextNode {
  const { x = 0, y = 0, width, padding = 0, opacity } = options;
  const paragraphs = text.split('\n');
  const lines =
    width === undefined ? paragraphs : paragraphs.flatMap((paragraph) => wrapParagraph(paragraph, width - padding * 2, font));
  const baseline = y + padding + font.size / 2 + baselineShift(font);
  return {
    kind: 'text',
    lines: lines.map((line, index) => ({ x: x + padding, y: baseline + index * font.size, text: line })),
    align: 'left',
    font,
    fill,
    opacity,
    box: {
      x,
      y,
      width: width ?? Math.max(0, ...lines.map((line) => widthOf(line, font))) + padding * 2,
      height: lines.length * font.size + padding * 2,
    },
  };
}

/** Lines centered on `x`, the first one starting at `top`. */
export function centeredText(
  lines: string[],
  font: Font,
  fill: string,
  at: { x: number; top: number; lineHeight: number },
  halo?: TextNode['halo'],
): TextNode {
  const step = font.size * at.lineHeight;
  const shift = baselineShift(font);
  const width = Math.max(0, ...lines.map((line) => widthOf(line, font)));
  return {
    kind: 'text',
    lines: lines.map((text, index) => ({ x: at.x, y: at.top + step * (index + 0.5) + shift, text })),
    align: 'center',
    font,
    fill,
    halo,
    box: { x: at.x - width / 2, y: at.top, width, height: lines.length * step },
  };
}
