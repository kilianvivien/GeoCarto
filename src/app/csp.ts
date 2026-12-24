// The Content Security Policy of the app, written once for both hosts: Vite
// puts it in index.html for the web build, tauri.conf.json carries the desktop
// variant (src/app/csp.test.ts keeps the two in step).
//
// Maps, styles, and PMTiles archives come from any URL the user types in, so
// data may be loaded from anywhere over HTTPS; what the policy pins down is
// code: only scripts shipped with the app ever run.

const LOCAL_SERVERS = 'http://localhost:* http://127.0.0.1:*';

const DIRECTIVES: Record<string, string> = {
  'default-src': "'self'",
  'script-src': "'self'",
  'worker-src': "'self' blob:",
  // Inline `style` attributes and MapLibre/Konva/svg2pdf style nodes.
  'style-src': "'self' 'unsafe-inline'",
  'img-src': `'self' data: blob: https: ${LOCAL_SERVERS}`,
  'font-src': "'self' data:",
  'connect-src': `'self' data: blob: https: ${LOCAL_SERVERS}`,
  'object-src': "'none'",
  'base-uri': "'self'",
  'form-action': "'none'",
};

const serialize = (directives: Record<string, string>) =>
  Object.entries(directives)
    .map(([name, value]) => `${name} ${value}`)
    .join('; ');

/** Web policy; `inlineScripts` are the hashes of the scripts inlined in index.html. */
export function webCsp(inlineScripts: string[] = []): string {
  const hashes = inlineScripts.map((hash) => ` '${hash}'`).join('');
  return serialize({ ...DIRECTIVES, 'script-src': DIRECTIVES['script-src'] + hashes });
}

/** Desktop policy: adds Tauri's IPC endpoint. Tauri hashes the inline scripts itself. */
export function desktopCsp(): string {
  return serialize({ ...DIRECTIVES, 'connect-src': `ipc: http://ipc.localhost ${DIRECTIVES['connect-src']}` });
}
