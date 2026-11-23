// 由 martin/07_search_export.sql 的 ndjson 產生地點搜尋靜態索引（web/public/search/）。
//
//   pnpm search:build C:\gis\osm\search\places.ndjson
//
// 輸出：
//   public/search/manifest.json        版本、分片數、類型與區域對照表（不快取）
//   public/search/<version>/<n>.json   分片；version 取自內容雜湊 → 可永久快取，資料沒變時重跑結果相同
// 舊版本目錄會被刪除。

import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import {
  adminPrefixes,
  bucketOf,
  SEARCH_BUCKETS,
  searchKeys,
  type SearchEntry,
  type SearchManifest,
} from '../src/search/searchIndex.ts';

type Row = [name: string, type: string, lng: number, lat: number, area: string | null];

/**
 * Validates one ndjson line from the export.
 *
 * Args:
 *   line: Raw line.
 *
 * Returns:
 *   The row, or null for blank/malformed lines.
 */
function parseRow(line: string): Row | null {
  if (!line.trim()) return null;
  let json: unknown;
  try {
    json = JSON.parse(line);
  } catch {
    return null;
  }
  if (!Array.isArray(json) || json.length !== 5) return null;
  const [name, type, lng, lat, area] = json as unknown[];
  if (typeof name !== 'string' || typeof type !== 'string') return null;
  if (typeof lng !== 'number' || typeof lat !== 'number') return null;
  if (area !== null && typeof area !== 'string') return null;
  return [name, type, lng, lat, area];
}

/**
 * Reads the export, builds shards and writes them.
 *
 * Args:
 *   input: Path to places.ndjson.
 *   outDir: public/search directory.
 */
async function build(input: string, outDir: string): Promise<void> {
  const rows: Row[] = [];
  let skipped = 0;
  const hash = createHash('sha256');
  const lines = createInterface({ input: createReadStream(input, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of lines) {
    const row = parseRow(line);
    if (!row) {
      if (line.trim()) skipped += 1;
      continue;
    }
    hash.update(line);
    rows.push(row);
  }
  if (rows.length === 0) throw new Error(`沒有可用的資料列：${input}`);

  const counties = rows.filter((r) => r[1] === 'admin/4').map((r) => r[0]);
  const towns = rows.filter((r) => r[1] === 'admin/7' || r[1] === 'admin/8').map((r) => r[0]);
  const prefixes = adminPrefixes(counties, towns);

  const types: string[] = [];
  const typeIndex = new Map<string, number>();
  const areas: string[] = [];
  const areaIndex = new Map<string, number>();
  const intern = (list: string[], index: Map<string, number>, value: string): number => {
    let i = index.get(value);
    if (i === undefined) {
      i = list.length;
      list.push(value);
      index.set(value, i);
    }
    return i;
  };

  const shards: SearchEntry[][] = Array.from({ length: SEARCH_BUCKETS }, () => []);
  let placements = 0;
  for (const [name, type, lng, lat, area] of rows) {
    const entry: SearchEntry = [
      name,
      intern(types, typeIndex, type),
      lng,
      lat,
      area === null ? -1 : intern(areas, areaIndex, area),
    ];
    // 同一筆的兩個 key 可能落在同一分片，只放一次
    const buckets = new Set(searchKeys(name, prefixes).map((k) => bucketOf(k, SEARCH_BUCKETS)));
    for (const b of buckets) {
      shards[b]?.push(entry);
      placements += 1;
    }
  }

  const manifest: SearchManifest = {
    version: hash.digest('hex').slice(0, 12),
    buckets: SEARCH_BUCKETS,
    types,
    areas,
    prefixes,
  };

  mkdirSync(outDir, { recursive: true });
  // 只刪舊版本目錄（名稱為雜湊），不碰其他檔案
  for (const name of readdirSync(outDir)) {
    if (/^[0-9a-f]{12}$/u.test(name) && name !== manifest.version) rmSync(join(outDir, name), { recursive: true });
  }
  const shardDir = join(outDir, manifest.version);
  mkdirSync(shardDir, { recursive: true });
  let bytes = 0;
  let largest = 0;
  shards.forEach((entries, i) => {
    const body = JSON.stringify(entries);
    bytes += Buffer.byteLength(body);
    largest = Math.max(largest, Buffer.byteLength(body));
    writeFileSync(join(shardDir, `${i}.json`), body);
  });
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest));

  const mb = (n: number): string => (n / 1024 / 1024).toFixed(1);
  console.log(`places: ${rows.length}（略過 ${skipped} 行）、分片放置 ${placements} 筆`);
  console.log(`types: ${types.length}、areas: ${areas.length}、prefixes: ${prefixes.length}`);
  console.log(`version ${manifest.version}：${SEARCH_BUCKETS} 個分片共 ${mb(bytes)} MB，最大 ${(largest / 1024).toFixed(0)} KB`);
}

const input = process.argv[2];
if (!input || !existsSync(input)) {
  console.error('用法：pnpm search:build <places.ndjson>（由 martin/07_search_export.sql 產生）');
  process.exit(1);
}
const outDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'search');
await build(resolve(input), outDir);
