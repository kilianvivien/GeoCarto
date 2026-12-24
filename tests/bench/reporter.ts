import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { FullResult, Reporter, TestCase } from '@playwright/test/reporter';

export interface Measurement {
  name: string;
  /** Median, in `unit`. Lower is better. */
  value: number;
  unit: 'ms';
  samples: number;
}

/** Slower than the earlier run by this factor, and by more than timer noise, counts as a regression. */
const REGRESSION_FACTOR = 1.25;
const NOISE_MS = 4;

/**
 * Prints the measurements and saves them to `bench-results/latest.json`. With
 * `BENCH_BASELINE=<file>` (a saved result from the same machine), compares the
 * two and fails the run on a regression.
 */
export default class BenchReporter implements Reporter {
  private measurements: Measurement[] = [];

  onTestEnd(test: TestCase): void {
    for (const annotation of test.results.at(-1)?.annotations ?? []) {
      if (annotation.type === 'measurement' && annotation.description) {
        this.measurements.push(JSON.parse(annotation.description) as Measurement);
      }
    }
  }

  async onEnd(result: FullResult): Promise<{ status?: FullResult['status'] }> {
    if (this.measurements.length === 0) return {};
    mkdirSync('bench-results', { recursive: true });
    const baselinePath = process.env.BENCH_BASELINE;
    const baseline = baselinePath ? (JSON.parse(readFileSync(baselinePath, 'utf8')) as Measurement[]) : [];
    writeFileSync('bench-results/latest.json', `${JSON.stringify(this.measurements, null, 2)}\n`);

    let regressed = false;
    console.log('');
    for (const { name, value, unit, samples } of this.measurements) {
      const before = baseline.find((entry) => entry.name === name)?.value;
      const slower = before !== undefined && value > before * REGRESSION_FACTOR && value - before > NOISE_MS;
      regressed ||= slower;
      const change = before === undefined ? '' : `  was ${before.toFixed(1)}${slower ? '  SLOWER' : ''}`;
      console.log(`${name.padEnd(46)} ${value.toFixed(1).padStart(8)} ${unit}  (median of ${samples})${change}`);
    }
    return regressed ? { status: 'failed' } : { status: result.status };
  }
}
