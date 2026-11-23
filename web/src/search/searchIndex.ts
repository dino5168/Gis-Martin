// 地點搜尋靜態索引的共用邏輯：前端查詢與 scripts/build-search-index.ts 產生索引都用這一份，
// 兩邊的正規化與分片規則才不會不一致。本檔不可 import 其他模組（Node 直接以 type stripping 執行）。

/** Number of shard files; a query only downloads the one its first two characters hash to. */
export const SEARCH_BUCKETS = 512;

/** Shortest query (in characters) that is searched; one CJK character matches far too much. */
export const MIN_QUERY_LENGTH = 2;

/** One place in a shard: [name, type index, lng, lat, area index (-1 = none)]; EPSG:4326. */
export type SearchEntry = [name: string, type: number, lng: number, lat: number, area: number];

/** Index metadata; types and areas are interned so shards only carry small integers. */
export interface SearchManifest {
  /** Shard directory name; changes whenever the content changes, so shards can be cached forever. */
  version: string;
  buckets: number;
  /** e.g. `poi/amenity/restaurant`, `road/primary`, `admin/4`. */
  types: string[];
  /** County + township, e.g. `臺北市大安區`. */
  areas: string[];
  /** Normalized administrative prefixes (adminPrefixes), longest first; ranking needs the same keys as indexing. */
  prefixes: string[];
}

/** A matched place, ready for display. */
export interface RankedPlace {
  name: string;
  type: string;
  area: string | null;
  lng: number;
  lat: number;
}

// 「台」「臺」在 OSM 名稱中混用（台北101／臺北車站），比對時一律視為「臺」
const CHAR_FOLDS: Readonly<Record<string, string>> = { 台: '臺' };
// 空白與常見標點不影響比對：「台北 101」「台北101」、「7-ELEVEN」「7ELEVEN」視為相同
const IGNORED = /[\s\-‐–—_.,·・‧、，。()（）[\]【】「」『』'"`’‘“”/／]/gu;

/**
 * Normalizes a name or query for matching.
 *
 * NFKC turns full-width letters and digits into ASCII, so `１０１` matches `101`.
 *
 * Args:
 *   text: Place name or user input.
 *
 * Returns:
 *   Lower-case text without spaces/punctuation, with 台 folded to 臺.
 */
export function normalizeName(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(IGNORED, '')
    .replace(/./gu, (ch) => CHAR_FOLDS[ch] ?? ch);
}

/**
 * Number of characters (code points, so CJK extension characters count once).
 *
 * Args:
 *   text: Any string.
 *
 * Returns:
 *   Code point count.
 */
export function charLength(text: string): number {
  return Array.from(text).length;
}

/**
 * Shard that holds every key starting with the same two characters.
 *
 * Args:
 *   key: Normalized key or query, at least MIN_QUERY_LENGTH characters.
 *   buckets: Shard count from the manifest.
 *
 * Returns:
 *   Shard number in [0, buckets).
 */
export function bucketOf(key: string, buckets: number): number {
  const head = Array.from(key).slice(0, MIN_QUERY_LENGTH).join('');
  // FNV-1a 32-bit：簡單、兩端（Node／瀏覽器）結果一致；Math.imul 保持 32 位元乘法
  let hash = 0x811c9dc5;
  for (let i = 0; i < head.length; i += 1) {
    hash ^= head.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % buckets;
}

/**
 * Keys a place is indexed under: its full name, plus the name without a leading
 * county/township name, so `臺北101` is also found by typing `101`.
 *
 * Args:
 *   name: Place name.
 *   prefixes: Normalized administrative names, longest first.
 *
 * Returns:
 *   Distinct normalized keys with at least MIN_QUERY_LENGTH characters.
 */
export function searchKeys(name: string, prefixes: readonly string[]): string[] {
  const full = normalizeName(name);
  const keys = new Set<string>();
  if (charLength(full) >= MIN_QUERY_LENGTH) keys.add(full);
  const prefix = prefixes.find((p) => full.startsWith(p) && full.length > p.length);
  if (prefix) {
    const rest = full.slice(prefix.length);
    if (charLength(rest) >= MIN_QUERY_LENGTH) keys.add(rest);
  }
  return [...keys];
}

/**
 * Builds the prefix list stripped by searchKeys from county and township names.
 *
 * Args:
 *   counties: County names (`臺北市`); also stripped without the suffix (`臺北`).
 *   towns: Township names (`大安區`), stripped as-is: without the suffix (`大安`) too many
 *     ordinary names would lose their first word (`大安森林公園`).
 *
 * Returns:
 *   Normalized prefixes, longest first so `新北市` wins over `新北`.
 */
export function adminPrefixes(counties: readonly string[], towns: readonly string[]): string[] {
  const set = new Set<string>();
  for (const c of counties) {
    const n = normalizeName(c);
    set.add(n);
    if (/[市縣]$/u.test(n) && charLength(n) > 2) set.add(n.slice(0, -1));
  }
  for (const t of towns) set.add(normalizeName(t));
  set.delete('');
  return [...set].sort((a, b) => charLength(b) - charLength(a));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}

/**
 * Validates a downloaded manifest.
 *
 * Args:
 *   json: Parsed body (untrusted: a stale or broken deploy must not crash the panel).
 *
 * Returns:
 *   The manifest, or null when malformed.
 */
export function parseManifest(json: unknown): SearchManifest | null {
  if (!isRecord(json)) return null;
  const { version, buckets, types, areas, prefixes } = json;
  if (typeof version !== 'string' || !/^[0-9a-f]{6,64}$/u.test(version)) return null;
  if (typeof buckets !== 'number' || !Number.isInteger(buckets) || buckets <= 0) return null;
  if (!isStringArray(types) || !isStringArray(areas) || !isStringArray(prefixes)) return null;
  return { version, buckets, types, areas, prefixes };
}

/**
 * Validates a downloaded shard; malformed entries are dropped instead of failing the whole shard.
 *
 * Args:
 *   json: Parsed body (untrusted).
 *   manifest: Manifest the shard belongs to (bounds for the interned indexes).
 *
 * Returns:
 *   Valid entries, or null when the body is not an array.
 */
export function parseShard(json: unknown, manifest: SearchManifest): SearchEntry[] | null {
  if (!Array.isArray(json)) return null;
  const entries: SearchEntry[] = [];
  for (const row of json) {
    if (!Array.isArray(row) || row.length !== 5) continue;
    const [name, type, lng, lat, area] = row as unknown[];
    if (typeof name !== 'string' || !Number.isInteger(type) || !Number.isInteger(area)) continue;
    if (typeof lng !== 'number' || typeof lat !== 'number' || !Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    const t = type as number;
    const a = area as number;
    if (t < 0 || t >= manifest.types.length || a < -1 || a >= manifest.areas.length) continue;
    entries.push([name, t, lng, lat, a]);
  }
  return entries;
}

/**
 * Ranking penalty by place type: administrative areas and stations are what people
 * usually look for; bus stops share names with roads and would otherwise flood results.
 *
 * Args:
 *   type: Type string from the manifest.
 *
 * Returns:
 *   Penalty (lower ranks higher).
 */
export function typePenalty(type: string): number {
  if (type === 'admin/4') return 0;
  if (type === 'admin/7' || type === 'admin/8') return 1;
  if (type === 'admin/9') return 4;
  if (/^poi\/(railway\/(station|halt|subway_entrance)|public_transport\/station)$/u.test(type)) return 1;
  if (type === 'poi/public_transport/platform') return 5;
  if (/^(road|water|waterway)\//u.test(type)) return 2;
  return 3;
}

/**
 * Approximate distance in km (equirectangular; ample precision for ranking within Taiwan).
 *
 * Args:
 *   a: [lng, lat] in EPSG:4326.
 *   b: [lng, lat] in EPSG:4326.
 *
 * Returns:
 *   Distance in kilometres.
 */
export function distanceKm(a: readonly [number, number], b: readonly [number, number]): number {
  const rad = Math.PI / 180;
  const x = (b[0] - a[0]) * rad * Math.cos(((a[1] + b[1]) / 2) * rad);
  const y = (b[1] - a[1]) * rad;
  return Math.sqrt(x * x + y * y) * 6371;
}

/**
 * Filters a shard by the query and orders the matches.
 *
 * Score = match tier (exact < prefix < contains) + type penalty + log distance from the map
 * center, so the nearest `中正路` comes first while `臺北市` still beats a far-away shop.
 * Tiers use the index keys, so `101` is an exact match for `臺北101`.
 *
 * Args:
 *   entries: Shard entries.
 *   manifest: For type/area lookup.
 *   query: Raw user input.
 *   center: Current map center [lng, lat] (EPSG:4326).
 *   limit: Maximum results.
 *
 * Returns:
 *   Best matches, best first.
 */
export function rankPlaces(
  entries: readonly SearchEntry[],
  manifest: SearchManifest,
  query: string,
  center: readonly [number, number],
  limit: number,
): RankedPlace[] {
  const q = normalizeName(query);
  if (charLength(q) < MIN_QUERY_LENGTH) return [];

  const scored: { score: number; place: RankedPlace }[] = [];
  for (const [name, t, lng, lat, a] of entries) {
    if (!normalizeName(name).includes(q)) continue;
    const keys = searchKeys(name, manifest.prefixes);
    const tier = keys.includes(q) ? 0 : keys.some((k) => k.startsWith(q)) ? 1 : 2;
    const type = manifest.types[t] ?? '';
    const score = tier * 6 + typePenalty(type) * 2 + Math.log2(1 + distanceKm(center, [lng, lat]));
    scored.push({ score, place: { name, type, area: a >= 0 ? (manifest.areas[a] ?? null) : null, lng, lat } });
  }
  scored.sort((x, y) => x.score - y.score);
  return scored.slice(0, limit).map((s) => s.place);
}
