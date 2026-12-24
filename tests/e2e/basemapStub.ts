import type { BrowserContext, Route } from '@playwright/test';

/**
 * Local stand-ins for the third-party hosts the basemap needs, so the suite
 * tests GeoCarto and not the network: a one-tile PMTiles archive (land with a
 * lake), an empty sprite, and empty glyph ranges. Set `E2E_LIVE_BASEMAP=1` to
 * run against the real hosts instead.
 */

function varint(value: number): number[] {
  const bytes: number[] = [];
  let rest = value;
  while (rest > 0x7f) {
    bytes.push((rest & 0x7f) | 0x80);
    rest >>>= 7;
  }
  return [...bytes, rest];
}

const field = (id: number, bytes: number[]) => [...varint((id << 3) | 2), ...varint(bytes.length), ...bytes];
const uint = (id: number, value: number) => [...varint(id << 3), ...varint(value)];
const text = (value: string) => [...Buffer.from(value, 'utf8')];
const zigzag = (value: number) => (value << 1) ^ (value >> 31);

/** A vector-tile layer holding one axis-aligned rectangle. */
function rectangleLayer(name: string, x0: number, y0: number, x1: number, y1: number): number[] {
  const geometry = [
    9, zigzag(x0), zigzag(y0), // MoveTo
    26, zigzag(x1 - x0), 0, 0, zigzag(y1 - y0), zigzag(x0 - x1), 0, // three LineTo
    15, // ClosePath
  ].flatMap(varint);
  const feature = [...uint(3, 3), ...field(4, geometry)];
  return field(3, [...uint(15, 2), ...field(1, text(name)), ...field(2, feature), ...uint(5, 4096)]);
}

function buildArchive(): Buffer {
  const tile = Buffer.from([
    ...rectangleLayer('earth', -64, -64, 4160, 4160),
    ...rectangleLayer('water', 1200, 1200, 1700, 1700),
  ]);
  const metadata = Buffer.from('{"vector_layers":[]}');
  const directory = Buffer.from([1, 0, 1, ...varint(tile.length), 1]);
  const header = Buffer.alloc(127);
  header.write('PMTiles', 0, 'ascii');
  header[7] = 3;
  const u64 = (offset: number, value: number) => header.writeBigUInt64LE(BigInt(value), offset);
  const metadataAt = 127 + directory.length;
  const tilesAt = metadataAt + metadata.length;
  u64(8, 127);
  u64(16, directory.length);
  u64(24, metadataAt);
  u64(32, metadata.length);
  u64(40, tilesAt);
  u64(56, tilesAt);
  u64(64, tile.length);
  for (const at of [72, 80, 88]) u64(at, 1);
  header.set([1, 1, 1, 1, 0, 0], 96); // clustered, uncompressed, vector tiles, zoom 0 only
  for (const [at, degrees] of [[102, -180], [106, -85], [110, 180], [114, 85]]) {
    header.writeInt32LE(degrees * 1e7, at);
  }
  return Buffer.concat([header, directory, metadata, tile]);
}

const ARCHIVE = buildArchive();
const TRANSPARENT_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

async function serveArchive(route: Route): Promise<void> {
  const range = (await route.request().allHeaders()).range?.match(/bytes=(\d+)-(\d+)/);
  if (!range) return route.fulfill({ status: 200, headers: CORS, body: ARCHIVE });
  const start = Number(range[1]);
  const end = Math.min(Number(range[2]), ARCHIVE.length - 1);
  return route.fulfill({
    status: 206,
    headers: { ...CORS, 'content-range': `bytes ${start}-${end}/${ARCHIVE.length}`, etag: '"stub"' },
    body: ARCHIVE.subarray(start, end + 1),
  });
}

export async function stubBasemapHosts(context: BrowserContext): Promise<void> {
  await context.route('**/v4.pmtiles', serveArchive);
  await context.route('https://protomaps.github.io/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('.json')) return route.fulfill({ headers: CORS, json: {} });
    if (path.endsWith('.png')) return route.fulfill({ headers: CORS, contentType: 'image/png', body: TRANSPARENT_PNG });
    return route.fulfill({ headers: CORS, contentType: 'application/x-protobuf', body: '' });
  });
  // Vercel Analytics loads a debug script from its CDN on dev servers.
  await context.route('https://va.vercel-scripts.com/**', (route) =>
    route.fulfill({ headers: CORS, contentType: 'text/javascript', body: '' }),
  );
}
