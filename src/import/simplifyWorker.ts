/// <reference lib="webworker" />
import type { FeatureCollection } from 'geojson';
import { simplifyCollection } from './simplify';

export interface SimplifyWorkerRequest {
  data: FeatureCollection;
  keep: number;
}

self.onmessage = (event: MessageEvent<SimplifyWorkerRequest>) => {
  self.postMessage(simplifyCollection(event.data.data, event.data.keep));
};
