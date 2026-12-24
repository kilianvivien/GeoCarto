import { describe, expect, it } from 'vitest';
import { polyline, rectangle } from './geometry';
import type { PathNode, PatternFill, SceneNode, Shadow } from './scene';
import { sceneToSvg } from './svgBackend';

const parse = (nodes: SceneNode[], options?: Parameters<typeof sceneToSvg>[1]) => {
  const svg = sceneToSvg({ width: 100, height: 80, background: null, nodes }, options);
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  expect(doc.querySelector('parsererror')).toBeNull();
  return doc;
};
const box = (extra: Partial<PathNode> = {}): PathNode => ({ kind: 'path', geometry: rectangle(0, 0, 10, 10), fill: '#ff0000', ...extra });
const shadow: Shadow = { color: '#000000', opacity: 0.5, blur: 6, offsetX: 4, offsetY: 0 };

describe('sceneToSvg', () => {
  it('places groups, and hands their opacity and blend mode down to each mark', () => {
    const doc = parse([
      { kind: 'group', id: 'a', x: 10, y: 20, rotation: 15, scale: 2, opacity: 0.5, blendMode: 'multiply', children: [box({ opacity: 0.5 }), box()] },
    ]);
    const group = doc.querySelector('#a')!;
    expect(group.getAttribute('transform')).toBe('translate(10,20) rotate(15) scale(2)');
    expect(group.getAttribute('opacity')).toBeNull();
    const marks = [...group.querySelectorAll('path')];
    expect(marks.map((mark) => mark.getAttribute('opacity'))).toEqual(['0.25', '0.5']);
    expect(marks[0].getAttribute('style')).toBe('mix-blend-mode:multiply');
  });

  it('paints a flattened group as one object once it is transparent', () => {
    const doc = parse([{ kind: 'group', id: 'a', opacity: 0.5, flatten: true, children: [box(), box()] }]);
    expect(doc.querySelector('#a > g')?.getAttribute('opacity')).toBe('0.5');
    expect(doc.querySelector('#a path')?.getAttribute('opacity')).toBeNull();
  });

  it('keeps the light in place when an object turns', () => {
    const doc = parse([{ kind: 'group', rotation: 90, children: [box({ shadow })] }]);
    const drop = doc.querySelector('feDropShadow')!;
    // Four units to the right of the page are four units up for a quarter-turned object.
    expect([drop.getAttribute('dx'), drop.getAttribute('dy'), drop.getAttribute('stdDeviation')]).toEqual(['0', '-4', '3']);
    expect(doc.querySelector('path')?.getAttribute('filter')).toBe(`url(#${doc.querySelector('filter')?.id})`);
  });

  it('lets the shadow of a see-through object show through it', () => {
    const doc = parse([{ kind: 'group', opacity: 0.5, children: [box({ shadow })] }]);
    const mark = doc.querySelector('path')!;
    expect(mark.getAttribute('opacity')).toBe('0.5');
    expect(mark.parentElement?.getAttribute('filter')).toMatch(/^url/);
  });

  it('places shadow pictures beneath the object for readers without filters', () => {
    const turns: number[] = [];
    const picture = (_: unknown, part: string, turn: number) => {
      expect(part).toBe('shadow');
      turns.push(turn);
      return { href: 'data:,', x: 1, y: 2, width: 3, height: 4 };
    };
    const doc = parse([{ kind: 'group', rotation: 30, children: [box({ shadow })] }], { picture });
    expect(turns).toEqual([30]);
    expect(doc.querySelector('filter')).toBeNull();
    expect(doc.querySelector('image')?.nextElementSibling?.tagName).toBe('path');
  });

  it('places see-through objects as pictures only for readers that cannot fade them', () => {
    const outlined = box({ stroke: { color: '#000000', width: 2 }, opacity: 0.5 });
    const parts: string[] = [];
    const picture = (_: unknown, part: string) => {
      parts.push(part);
      return { href: 'data:,', x: 0, y: 0, width: 1, height: 1 };
    };
    expect(parse([outlined]).querySelector('path')?.getAttribute('opacity')).toBe('0.5');
    const doc = parse([outlined, box({ opacity: 0.5 })], { picture });
    expect(parts).toEqual(['object']);
    // Without overlapping parts a shape stays a vector.
    expect([...doc.documentElement.children].map((element) => element.tagName)).toEqual(['image', 'path']);
  });

  it('defines a shared pattern once', () => {
    const fill: PatternFill = { size: 8, children: [box()], origin: { x: 1, y: 2 }, rotation: -10, scale: 1.5 };
    const doc = parse([box({ fill, fillOpacity: 0.4 }), box({ fill })]);
    const patterns = doc.querySelectorAll('pattern');
    expect(patterns).toHaveLength(1);
    expect(patterns[0].getAttribute('patternTransform')).toBe('translate(1,2) rotate(-10) scale(1.5)');
    const users = [...doc.querySelectorAll('svg > path')];
    expect(users.map((user) => user.getAttribute('fill'))).toEqual(Array(2).fill(`url(#${patterns[0].id})`));
    expect(users[0].getAttribute('fill-opacity')).toBe('0.4');
  });

  it('gives every definition its own name, even for similar ids', () => {
    const clip = (id: string): SceneNode => ({ kind: 'group', id, children: [{ kind: 'clip', geometry: rectangle(0, 0, 5, 5), children: [box()] }] });
    const doc = parse([clip('a b'), clip('a-b')]);
    expect(new Set([...doc.querySelectorAll('clipPath')].map((element) => element.id)).size).toBe(2);
  });

  it('writes wrapped text as one element, escaped, with its spaces', () => {
    const text: SceneNode = {
      kind: 'text',
      lines: [{ x: 0, y: 10, text: 'A  &' }, { x: 0, y: 20, text: '<b>' }],
      align: 'left',
      font: { family: 'Inter', size: 10, bold: true },
      fill: '#111111',
      box: { x: 0, y: 0, width: 50, height: 20 },
    };
    const doc = parse([text]);
    expect([...doc.querySelectorAll('tspan')].map((line) => line.textContent)).toEqual(['A  &', '<b>']);
    expect(doc.querySelector('text')?.getAttribute('font-weight')).toBe('700');
    expect(doc.querySelector('text')?.getAttribute('xml:space')).toBe('preserve');
  });

  it('writes nothing for empty outlines and groups', () => {
    expect(parse([{ kind: 'group', id: 'a', children: [box({ geometry: polyline([]) })] }]).querySelector('g')).toBeNull();
  });
});
