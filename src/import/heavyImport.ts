import type { FeatureCollection } from 'geojson';
import { create } from 'zustand';
import type { GeoJsonLayer } from '@/project/cartoproj';
import { SIMPLIFIED_COORDINATES, canSimplify, isHeavy, measureComplexity, type Complexity } from './complexity';
import { ImportCancelledError } from './importJob';

export type HeavyImportChoice = 'simplify' | 'keep' | 'skip';

interface HeavyImportState {
  /** The layer waiting for an answer, shown by `HeavyImportPrompt`. */
  request: { layer: string; complexity: Complexity; canSimplify: boolean } | null;
  answer: (choice: HeavyImportChoice) => void;
}

export const useHeavyImport = create<HeavyImportState>(() => ({ request: null, answer: () => {} }));

function ask(layer: string, complexity: Complexity, signal?: AbortSignal): Promise<HeavyImportChoice> {
  return new Promise((resolve) => {
    const answer = (choice: HeavyImportChoice) => {
      signal?.removeEventListener('abort', onAbort);
      useHeavyImport.setState({ request: null, answer: () => {} });
      resolve(choice);
    };
    const onAbort = () => answer('skip');
    signal?.addEventListener('abort', onAbort);
    useHeavyImport.setState({ request: { layer, complexity, canSimplify: canSimplify(complexity) }, answer });
  });
}

/** Simplify off the main thread; falls back to doing it here if the worker cannot start. */
function simplifyInBackground(data: FeatureCollection, keep: number, signal?: AbortSignal): Promise<FeatureCollection> {
  const inPlace = async () => (await import('./simplify')).simplifyCollection(data, keep);
  if (typeof Worker === 'undefined') return inPlace();
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./simplifyWorker.ts', import.meta.url), { type: 'module' });
    const finish = (settle: () => void) => {
      signal?.removeEventListener('abort', onAbort);
      worker.terminate();
      settle();
    };
    const onAbort = () => finish(() => reject(new ImportCancelledError()));
    signal?.addEventListener('abort', onAbort);
    worker.onmessage = (event: MessageEvent<FeatureCollection>) => finish(() => resolve(event.data));
    worker.onerror = (event) => {
      event.preventDefault();
      finish(() => inPlace().then(resolve, reject));
    };
    worker.postMessage({ data, keep });
  });
}

/**
 * Let the user decide what to do with a layer heavy enough to slow the editor
 * down. Returns the layer to add, or null when they chose to leave it out.
 */
export async function reviewHeavyLayer(layer: GeoJsonLayer, signal?: AbortSignal): Promise<GeoJsonLayer | null> {
  const complexity = measureComplexity(layer.data);
  if (!isHeavy(complexity)) return layer;
  const choice = await ask(layer.name, complexity, signal);
  if (signal?.aborted) throw new ImportCancelledError();
  if (choice === 'skip') return null;
  if (choice === 'keep') return layer;
  const points = complexity.coordinates - complexity.outline;
  const keep = Math.max(0.01, (SIMPLIFIED_COORDINATES - points) / complexity.outline);
  return { ...layer, data: await simplifyInBackground(layer.data, keep, signal) };
}
