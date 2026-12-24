import { describe, expect, it, vi } from 'vitest';
import { centeredText, cssFont, textBlock } from './textLayout';

// Fonts differ between machines. Without a canvas, a letter counts as 0.55 of the font size, so 5.5 at size 10.
vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
const font = { family: 'Inter', size: 10, bold: false };
const lines = (text: string, width?: number, padding?: number) =>
  textBlock(text, font, '#000000', { width, padding }).lines.map((line) => line.text);

describe('textBlock', () => {
  it('wraps at spaces and dashes, and drops the space a line breaks on', () => {
    expect(lines('one two three', 40)).toEqual(['one two', 'three']);
    expect(lines('north-south', 40)).toEqual(['north-', 'south']);
  });

  it('breaks inside a word only when it cannot fit on a line', () => {
    expect(lines('a Lithuanian', 40)).toEqual(['a', 'Lithuan', 'ian']);
  });

  it('keeps line breaks, blank lines, and text without a width', () => {
    expect(lines('one\n\ntwo', 40)).toEqual(['one', '', 'two']);
    expect(lines('one two three four')).toEqual(['one two three four']);
  });

  it('counts padding in the width and the box', () => {
    const block = textBlock('one two', font, '#000000', { x: 5, width: 40, padding: 8 });
    expect(block.lines.map((line) => line.text)).toEqual(['one', 'two']);
    expect(block.lines[0].x).toBe(13);
    expect(block.lines[1].y - block.lines[0].y).toBe(10);
    expect(block.box).toEqual({ x: 5, y: 0, width: 40, height: 36 });
  });

  it('gives up on a box too narrow for a letter', () => {
    expect(lines('one', 2)).toEqual([]);
  });
});

it('centers lines around a point', () => {
  const text = centeredText(['ab', 'abcd'], font, '#000000', { x: 100, top: 50, lineHeight: 1.2 });
  expect(text.lines.map((line) => line.x)).toEqual([100, 100]);
  expect(text.lines[1].y - text.lines[0].y).toBe(12);
  expect(text.box).toMatchObject({ x: 89, y: 50, height: 24 });
});

it('quotes a font name with spaces, but not a list', () => {
  expect(cssFont({ family: 'Avenir Next', size: 12, bold: true })).toBe('bold 12px "Avenir Next"');
  expect(cssFont({ family: 'Inter, sans-serif', size: 12, bold: false })).toBe('12px Inter, sans-serif');
});
