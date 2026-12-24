/// <reference types="vite/client" />

import type { useMapInstance } from '@/canvas/mapInstance';
import type { useDocumentStore } from '@/state/documentStore';

declare global {
  interface Window {
    __documentStore: typeof useDocumentStore;
    __mapInstance: typeof useMapInstance;
  }

  /** App version, injected from package.json at build time (see vite.config.ts). */
  const __APP_VERSION__: string;
}
