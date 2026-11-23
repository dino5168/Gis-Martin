import { describe, expect, it, vi } from 'vitest';
import { err, ok, type Result } from '../result';
import { createPlaceSearch, type FetchJson } from './placeSearch';
import { bucketOf, SEARCH_BUCKETS, type SearchManifest } from './searchIndex';

const MANIFEST: SearchManifest = {
  version: 'abcdef123456',
  buckets: SEARCH_BUCKETS,
  types: ['road/residential', 'building/yes'],
  areas: ['臺北市信義區'],
  prefixes: ['臺北市', '臺北'],
};
const CENTER: [number, number] = [121.56, 25.03];
const SHARD_101 = `/search/abcdef123456/${bucketOf('臺北', SEARCH_BUCKETS)}.json`;

/**
 * Fake fetcher serving a fixed set of documents and recording requests.
 *
 * Args:
 *   docs: URL → body; missing URLs fail like an HTTP 404.
 *
 * Returns:
 *   The fetcher (a vitest mock).
 */
function fakeFetch(docs: Record<string, unknown>) {
  return vi.fn<FetchJson>(async (url: string): Promise<Result<unknown>> =>
    url in docs ? ok(docs[url]) : err('搜尋索引載入失敗（HTTP 404）'),
  );
}

describe('createPlaceSearch', () => {
  it('loads the manifest and only the shard of the query, then ranks', async () => {
    const load = fakeFetch({
      '/search/manifest.json': MANIFEST,
      [SHARD_101]: [['台北101', 1, 121.5645, 25.034, 0]],
    });
    const search = createPlaceSearch('/', load);
    const result = await search.search('臺北101', CENTER);
    expect(result.data).toEqual([
      { name: '台北101', type: 'building/yes', area: '臺北市信義區', lng: 121.5645, lat: 25.034 },
    ]);
    expect(load.mock.calls.map((c) => c[0])).toEqual(['/search/manifest.json', SHARD_101]);
  });

  it('caches manifest and shards across queries', async () => {
    const load = fakeFetch({ '/search/manifest.json': MANIFEST, [SHARD_101]: [] });
    const search = createPlaceSearch('/', load);
    await search.search('台北', CENTER);
    await search.search('台北車站', CENTER);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('skips short queries without downloading', async () => {
    const load = fakeFetch({});
    const result = await createPlaceSearch('/', load).search(' 台 ', CENTER);
    expect(result.data).toEqual([]);
    expect(load).not.toHaveBeenCalled();
  });

  it('reports a missing index and retries on the next query', async () => {
    const docs: Record<string, unknown> = {};
    const load = fakeFetch(docs);
    const search = createPlaceSearch('/', load);
    const first = await search.search('台北', CENTER);
    expect(first.error?.message).toContain('404');

    docs['/search/manifest.json'] = MANIFEST;
    docs[SHARD_101] = [];
    const second = await search.search('台北', CENTER);
    expect(second.error).toBeNull();
  });

  it('rejects a malformed manifest', async () => {
    const load = fakeFetch({ '/search/manifest.json': { version: 1 } });
    const result = await createPlaceSearch('/', load).search('台北', CENTER);
    expect(result.error?.message).toBe('搜尋索引格式不符');
  });

  it('reports cancellation when the query was superseded', async () => {
    const load = fakeFetch({ '/search/manifest.json': MANIFEST, [SHARD_101]: [] });
    const controller = new AbortController();
    controller.abort();
    const result = await createPlaceSearch('/', load).search('台北', CENTER, controller.signal);
    expect(result.error?.message).toBe('已取消');
  });
});
