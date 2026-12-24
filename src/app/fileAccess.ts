import { translate } from '@/i18n/useLocale';
import { basename } from './platform';

/**
 * Desktop file access. The shell may only touch files the user picked in a
 * native dialog or dropped on the window (and remembers those between runs),
 * plus its own app data. A path that arrives any other way (a basemap named
 * inside somebody else's project) has to be confirmed by the user first.
 * Desktop only: callers guard with `isTauri()`.
 */

/** Largest project file worth trying to read: V8 cannot hold a longer string. */
export const MAX_PROJECT_BYTES = 512 * 1024 * 1024;

export class FileTooLargeError extends Error {
  constructor(name: string, limitBytes: number) {
    super(translate('file.tooLarge', { name, limit: Math.round(limitBytes / 1024 / 1024) }));
    this.name = 'FileTooLargeError';
  }
}

export type FileStatus = { state: 'ok'; size: number } | { state: 'missing' } | { state: 'forbidden' };

/** Look at a file without reading it. */
export async function fileStatus(path: string): Promise<FileStatus> {
  const { stat } = await import('@tauri-apps/plugin-fs');
  try {
    return { state: 'ok', size: (await stat(path)).size };
  } catch (error) {
    // plugin-fs rejects with a plain string: "forbidden path: …, maybe it is not allowed on the scope".
    return { state: /forbidden path/i.test(String(error)) ? 'forbidden' : 'missing' };
  }
}

/** Read a text file the app has access to, refusing an oversized one before loading it. */
export async function readTextWithin(path: string, limitBytes: number): Promise<string> {
  const status = await fileStatus(path);
  if (status.state === 'ok' && status.size > limitBytes) throw new FileTooLargeError(basename(path), limitBytes);
  const { readTextFile } = await import('@tauri-apps/plugin-fs');
  return readTextFile(path);
}

/**
 * Make sure a file can be read. One outside the app's reach is offered in a
 * native open dialog, pre-pointed at it: choosing it grants access. Returns the
 * path to use, or null when the file is gone or the user declined.
 */
export async function requestFileAccess(
  path: string,
  filter: { name: string; extensions: string[] },
): Promise<string | null> {
  const status = await fileStatus(path);
  if (status.state === 'ok') return path;
  if (status.state === 'missing') return null;
  const { open } = await import('@tauri-apps/plugin-dialog');
  const picked = await open({
    multiple: false,
    directory: false,
    title: translate('file.grantAccess', { name: basename(path) }),
    defaultPath: path,
    filters: [filter],
  });
  return typeof picked === 'string' ? picked : null;
}
