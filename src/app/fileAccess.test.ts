import { beforeEach, describe, expect, it, vi } from 'vitest';

const stat = vi.fn();
const readTextFile = vi.fn();
const readFile = vi.fn();
const open = vi.fn();
vi.mock('@tauri-apps/plugin-fs', () => ({ stat, readTextFile, readFile }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open }));

const { FileTooLargeError, readTextWithin, requestFileAccess } = await import('./fileAccess');
const { nativePathsToFiles } = await import('@/import/importLayers');
const { useNotices } = await import('@/ui/notices');

const FORBIDDEN = 'forbidden path: /maps/base.pmtiles, maybe it is not allowed on the scope for `allow-stat`';
const filter = { name: 'PMTiles', extensions: ['pmtiles'] };

beforeEach(() => {
  vi.resetAllMocks();
  useNotices.setState({ notices: [] });
});

describe('desktop file access', () => {
  it('checks the size of a file before reading it', async () => {
    stat.mockResolvedValue({ size: 2000 });
    await expect(readTextWithin('/maps/big.cartoproj', 1000)).rejects.toThrow(FileTooLargeError);
    expect(readTextFile).not.toHaveBeenCalled();
    readTextFile.mockResolvedValue('{}');
    await expect(readTextWithin('/maps/small.cartoproj', 5000)).resolves.toBe('{}');
  });

  it('leaves oversized imports out without loading them', async () => {
    stat.mockImplementation(async (path: string) => ({ size: path.includes('huge') ? 900 * 1024 * 1024 : 10 }));
    readFile.mockResolvedValue(new Uint8Array([123, 125]));
    const files = await nativePathsToFiles(['/data/huge.geojson', '/data/ok.geojson']);
    expect(files.map((file) => file.name)).toEqual(['ok.geojson']);
    expect(readFile).toHaveBeenCalledTimes(1);
    expect(useNotices.getState().notices[0].message).toContain('huge.geojson');
  });

  it('asks the user before touching a path the app was not given', async () => {
    stat.mockResolvedValueOnce({ size: 1 });
    await expect(requestFileAccess('/maps/base.pmtiles', filter)).resolves.toBe('/maps/base.pmtiles');
    expect(open).not.toHaveBeenCalled();

    stat.mockRejectedValueOnce(FORBIDDEN);
    open.mockResolvedValueOnce('/moved/base.pmtiles');
    await expect(requestFileAccess('/maps/base.pmtiles', filter)).resolves.toBe('/moved/base.pmtiles');
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: '/maps/base.pmtiles' }));

    stat.mockRejectedValueOnce(FORBIDDEN);
    open.mockResolvedValueOnce(null);
    await expect(requestFileAccess('/maps/base.pmtiles', filter)).resolves.toBeNull();

    stat.mockRejectedValueOnce('failed to get metadata of path: No such file or directory');
    await expect(requestFileAccess('/maps/gone.pmtiles', filter)).resolves.toBeNull();
    expect(open).toHaveBeenCalledTimes(2);
  });
});
