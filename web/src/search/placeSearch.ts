import { err, ok, type Result } from '../result';
import type { LngLat } from '../routing/osrm';
import {
  bucketOf,
  charLength,
  MIN_QUERY_LENGTH,
  normalizeName,
  parseManifest,
  parseShard,
  rankPlaces,
  type RankedPlace,
  type SearchEntry,
  type SearchManifest,
} from './searchIndex';

/** Results shown in the dropdown; more is noise in a side panel. */
export const MAX_RESULTS = 8;

/** Fetches and parses a JSON document; injectable for tests. */
export type FetchJson = (url: string, signal?: AbortSignal) => Promise<Result<unknown>>;

/** Searches the static place index. */
export interface PlaceSearch {
  /**
   * Finds places by name.
   *
   * Args:
   *   query: User input.
   *   center: Map center [lng, lat] (EPSG:4326) used to prefer nearby matches.
   *   signal: Aborts the download (typing replaces the previous query).
   *
   * Returns:
   *   Ranked places (empty for queries shorter than MIN_QUERY_LENGTH), or a load error.
   */
  search: (query: string, center: LngLat, signal?: AbortSignal) => Promise<Result<RankedPlace[]>>;
}

/**
 * Default JSON fetcher.
 *
 * Args:
 *   url: Document URL.
 *   signal: Aborts the request.
 *
 * Returns:
 *   Parsed body, or an error for network/HTTP/JSON failures.
 */
export async function fetchJson(url: string, signal?: AbortSignal): Promise<Result<unknown>> {
  try {
    const response = await fetch(url, { signal });
    if (!response.ok) return err(`搜尋索引載入失敗（HTTP ${response.status}）`);
    return ok((await response.json()) as unknown);
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return err('已取消');
    return err('搜尋索引載入失敗（網路錯誤或格式不符）');
  }
}

/**
 * Creates a searcher over the index published under `<baseUrl>search/`.
 *
 * The manifest and each shard are downloaded once and cached for the page's lifetime;
 * a failed download is not cached, so the next keystroke retries.
 *
 * Args:
 *   baseUrl: App base URL ending in `/` (`import.meta.env.BASE_URL`).
 *   load: JSON fetcher.
 *
 * Returns:
 *   The searcher.
 */
export function createPlaceSearch(baseUrl: string, load: FetchJson = fetchJson): PlaceSearch {
  const root = `${baseUrl}search/`;
  let manifest: Promise<Result<SearchManifest>> | null = null;
  const shards = new Map<number, Promise<Result<SearchEntry[]>>>();

  // 不傳 signal：manifest／分片由多次查詢共用，單一查詢取消不該中斷共用的下載
  const loadManifest = (): Promise<Result<SearchManifest>> => {
    manifest ??= load(`${root}manifest.json`).then((r) => {
      if (r.error) return err<SearchManifest>(r.error.message);
      const m = parseManifest(r.data);
      return m ? ok(m) : err<SearchManifest>('搜尋索引格式不符');
    });
    const pending = manifest;
    void pending.then((r) => {
      if (r.error && manifest === pending) manifest = null;
    });
    return pending;
  };

  const loadShard = (m: SearchManifest, bucket: number): Promise<Result<SearchEntry[]>> => {
    let pending = shards.get(bucket);
    if (!pending) {
      pending = load(`${root}${m.version}/${bucket}.json`).then((r) => {
        if (r.error) return err<SearchEntry[]>(r.error.message);
        const entries = parseShard(r.data, m);
        return entries ? ok(entries) : err<SearchEntry[]>('搜尋索引格式不符');
      });
      shards.set(bucket, pending);
      const current = pending;
      void current.then((r) => {
        if (r.error && shards.get(bucket) === current) shards.delete(bucket);
      });
    }
    return pending;
  };

  return {
    async search(query, center, signal) {
      const q = normalizeName(query);
      if (charLength(q) < MIN_QUERY_LENGTH) return ok([]);
      const m = await loadManifest();
      if (m.error) return err(m.error.message);
      const shard = await loadShard(m.data, bucketOf(q, m.data.buckets));
      if (signal?.aborted) return err('已取消');
      if (shard.error) return err(shard.error.message);
      return ok(rankPlaces(shard.data, m.data, query, center, MAX_RESULTS));
    },
  };
}
