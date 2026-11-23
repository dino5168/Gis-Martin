import { describe, expect, it } from 'vitest';
import {
  adminPrefixes,
  bucketOf,
  distanceKm,
  normalizeName,
  parseManifest,
  parseShard,
  rankPlaces,
  SEARCH_BUCKETS,
  searchKeys,
  typePenalty,
  type SearchEntry,
  type SearchManifest,
} from './searchIndex';

const MANIFEST: SearchManifest = {
  version: 'abcdef123456',
  buckets: SEARCH_BUCKETS,
  types: ['admin/4', 'road/residential', 'poi/public_transport/platform', 'building/yes', 'poi/shop/convenience'],
  areas: ['臺北市信義區', '新北市三峽區', '高雄市美濃區'],
  prefixes: adminPrefixes(['臺北市', '新北市', '高雄市'], ['信義區', '三峽區', '美濃區']),
};
const SANXIA: [number, number] = [121.37621, 24.93873];
const TAIPEI_101: [number, number] = [121.5645, 25.034];

describe('normalizeName', () => {
  it('folds 台 to 臺 and full-width to ASCII', () => {
    expect(normalizeName('台北１０１')).toBe('臺北101');
  });

  it('drops spaces and punctuation, lower-cases', () => {
    expect(normalizeName(' 7-ELEVEN 三峽(北大)門市 ')).toBe('7eleven三峽北大門市');
  });
});

describe('bucketOf', () => {
  it('depends only on the first two characters', () => {
    expect(bucketOf('中正路', SEARCH_BUCKETS)).toBe(bucketOf('中正紀念堂', SEARCH_BUCKETS));
  });

  it('stays within the bucket range', () => {
    for (const key of ['臺北', '101', 'ab', '𠀋𠀌']) {
      const b = bucketOf(key, SEARCH_BUCKETS);
      expect(b).toBeGreaterThanOrEqual(0);
      expect(b).toBeLessThan(SEARCH_BUCKETS);
    }
  });

  it('counts a supplementary-plane character as one character', () => {
    expect(bucketOf('𠀋𠀌甲', SEARCH_BUCKETS)).toBe(bucketOf('𠀋𠀌乙', SEARCH_BUCKETS));
  });
});

describe('searchKeys', () => {
  const prefixes = adminPrefixes(['臺北市', '新北市'], ['大安區', '三峽區']);

  it('strips the longest leading county name', () => {
    expect(prefixes.indexOf('臺北市')).toBeLessThan(prefixes.indexOf('臺北'));
    expect(searchKeys('台北101', prefixes)).toEqual(['臺北101', '101']);
    expect(searchKeys('新北市立圖書館', prefixes)).toEqual(['新北市立圖書館', '立圖書館']);
  });

  it('does not strip township names without their suffix', () => {
    expect(searchKeys('大安森林公園', prefixes)).toEqual(['大安森林公園']);
  });

  it('skips keys shorter than two characters', () => {
    expect(searchKeys('臺北市', prefixes)).toEqual(['臺北市']);
    expect(searchKeys('三峽區甲', prefixes)).toEqual(['三峽區甲']);
    expect(searchKeys('站', prefixes)).toEqual([]);
  });
});

describe('parseManifest / parseShard', () => {
  it('accepts a valid manifest and rejects malformed ones', () => {
    expect(parseManifest(MANIFEST)).toEqual(MANIFEST);
    expect(parseManifest({ ...MANIFEST, version: '../x' })).toBeNull();
    expect(parseManifest({ ...MANIFEST, buckets: 0 })).toBeNull();
    expect(parseManifest({ ...MANIFEST, types: [1] })).toBeNull();
    expect(parseManifest({ ...MANIFEST, prefixes: undefined })).toBeNull();
    expect(parseManifest(null)).toBeNull();
  });

  it('drops malformed or out-of-range entries', () => {
    const shard = parseShard(
      [
        ['台北101', 3, 121.5645, 25.034, 0],
        ['bad type', 99, 121, 25, 0],
        ['bad area', 0, 121, 25, 7],
        ['nan', 0, 'x', 25, -1],
        ['short'],
        ['臺北市', 0, 121.56, 25.04, -1],
      ],
      MANIFEST,
    );
    expect(shard?.map((e) => e[0])).toEqual(['台北101', '臺北市']);
    expect(parseShard({}, MANIFEST)).toBeNull();
  });
});

describe('rankPlaces', () => {
  const entries: SearchEntry[] = [
    ['中正路', 1, 120.54117, 22.90176, 2],
    ['中正路', 1, 121.3735, 24.9384, 1],
    ['中正路', 2, 121.374, 24.938, 1],
    ['中正路一段', 1, 121.37, 24.94, 1],
    ['台北101', 3, ...TAIPEI_101, 0],
    ['101小吃店', 4, 121.38, 24.94, 1],
  ];

  it('puts the nearby exact road first and far-away matches after every nearby one', () => {
    const ranked = rankPlaces(entries, MANIFEST, '中正路', SANXIA, 10);
    expect(ranked).toHaveLength(4);
    expect([ranked[0]?.type, ranked[0]?.area]).toEqual(['road/residential', '新北市三峽區']);
    expect(ranked[3]?.area).toBe('高雄市美濃區');
  });

  it('ranks a nearby road above a same-name bus stop', () => {
    const ranked = rankPlaces(entries.slice(1, 3), MANIFEST, '中正路', SANXIA, 10);
    expect(ranked.map((p) => p.type)).toEqual(['road/residential', 'poi/public_transport/platform']);
  });

  it('matches 台/臺 interchangeably and inside names', () => {
    expect(rankPlaces(entries, MANIFEST, '臺北 101', SANXIA, 10).map((p) => p.name)).toEqual(['台北101']);
    // 去掉縣市名後的「101」與查詢完全相符 → 排在只是開頭相符的店家前面
    expect(rankPlaces(entries, MANIFEST, '101', SANXIA, 10).map((p) => p.name)).toEqual(['台北101', '101小吃店']);
  });

  it('returns nothing for one-character queries and honours the limit', () => {
    expect(rankPlaces(entries, MANIFEST, '中', SANXIA, 10)).toEqual([]);
    expect(rankPlaces(entries, MANIFEST, '中正', SANXIA, 2)).toHaveLength(2);
  });
});

describe('typePenalty / distanceKm', () => {
  it('ranks counties above stations above roads above bus stops', () => {
    const order = ['admin/4', 'poi/railway/station', 'road/primary', 'building/yes', 'admin/9', 'poi/public_transport/platform'];
    const penalties = order.map(typePenalty);
    expect([...penalties].sort((a, b) => a - b)).toEqual(penalties);
  });

  it('approximates Taipei 101 to Sanxia (~20 km)', () => {
    expect(distanceKm(TAIPEI_101, SANXIA)).toBeGreaterThan(19);
    expect(distanceKm(TAIPEI_101, SANXIA)).toBeLessThan(22);
  });
});
