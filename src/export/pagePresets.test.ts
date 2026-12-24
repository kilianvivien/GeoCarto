import { describe, expect, it } from 'vitest';
import { PAGE_PRESETS, PAGE_PRESET_BY_KEY, detectPreset, framePageSizeMm, framePpi, inferFramePpi } from './pagePresets';

describe('page presets', () => {
  it('lists each preset key uniquely', () => {
    const keys = PAGE_PRESETS.map((preset) => preset.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('A4 landscape swaps the portrait dimensions', () => {
    const portrait = PAGE_PRESET_BY_KEY['a4-portrait'];
    const landscape = PAGE_PRESET_BY_KEY['a4-landscape'];
    expect(landscape.width).toBe(portrait.height);
    expect(landscape.height).toBe(portrait.width);
  });

  it('detects a known preset by dimensions', () => {
    const a3 = PAGE_PRESET_BY_KEY['a3-portrait'];
    expect(detectPreset(a3.width, a3.height)).toBe('a3-portrait');
  });

  it('returns "custom" for unknown dimensions', () => {
    expect(detectPreset(1234, 567)).toBe('custom');
  });

  it('infers the resolution of frames saved before it was recorded', () => {
    expect(inferFramePpi({ width: 1754, height: 1240, preset: 'a4-landscape' })).toBe(150);
    // "Swap orientation" on Tabloid leaves a custom frame that is still a paper size.
    expect(inferFramePpi({ width: 1650, height: 2550, preset: 'custom' })).toBe(150);
    expect(inferFramePpi({ width: 1920, height: 1080 })).toBe(96);
    expect(inferFramePpi({ width: 1234, height: 567 })).toBe(96);
    // A stale preset hint does not override the actual size.
    expect(inferFramePpi({ width: 1234, height: 567, preset: 'a4-landscape' })).toBe(96);
  });

  it('prefers the resolution the frame states', () => {
    expect(framePpi({ width: 1754, height: 1240, preset: 'custom', ppi: 300 })).toBe(300);
    expect(framePageSizeMm({ width: 1754, height: 1240, preset: 'a4-landscape', ppi: 150 })).toEqual({ width: 297, height: 210 });
  });
});
