import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '@/project/cartoproj';
import { MAX_EXPORT_SIDE, outputSizeProblem, pdfPageProblem } from './limits';
import { PAGE_PRESETS } from './pagePresets';

describe('export limits', () => {
  it('lets every page preset through at the largest scale the presets are meant for (300 ppi)', () => {
    for (const preset of PAGE_PRESETS.filter(({ key }) => key !== 'custom')) {
      expect(outputSizeProblem(preset.width * 2, preset.height * 2), preset.key).toBeNull();
    }
  });

  it('refuses sides, areas, and sizes a canvas cannot hold', () => {
    expect(outputSizeProblem(MAX_EXPORT_SIDE, 100)).toBeNull();
    expect(outputSizeProblem(MAX_EXPORT_SIDE + 1, 100)).toMatchObject({ code: 'side' });
    expect(outputSizeProblem(16_000, 16_000)).toMatchObject({ code: 'pixels' });
    expect(outputSizeProblem(0, 100)).toEqual({ code: 'invalid' });
    expect(outputSizeProblem(Number.NaN, 100)).toEqual({ code: 'invalid' });
  });

  it('refuses a page larger than the PDF format allows', () => {
    const project = createEmptyProject('Banner');
    expect(pdfPageProblem(project)).toBeNull();
    project.exportFrame = { width: 16_000, height: 1000, preset: 'custom', ppi: 72 };
    expect(pdfPageProblem(project)).toMatchObject({ code: 'pdfPage' });
  });
});
