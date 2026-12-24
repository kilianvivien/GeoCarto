import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { desktopCsp, webCsp } from './csp';

describe('content security policy', () => {
  it('is the same on desktop, apart from the IPC endpoint', () => {
    const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
    expect(config.app.security.csp).toBe(desktopCsp());
    expect(desktopCsp().replace('ipc: http://ipc.localhost ', '')).toBe(webCsp());
  });

  it('never allows inline or evaluated scripts', () => {
    const scripts = webCsp(['sha256-abc']).match(/script-src ([^;]*)/)?.[1];
    expect(scripts).toBe("'self' 'sha256-abc'");
  });

  it('gives the desktop shell no standing access to any folder', () => {
    const { permissions } = JSON.parse(readFileSync('src-tauri/capabilities/default.json', 'utf8'));
    expect(JSON.stringify(permissions)).not.toMatch(/fs:scope|\$HOME/);
  });
});
