import { describe, expect, it } from 'vitest';
import { isTileSourceKind, loadTileSourceKind, resolveTileSource, saveTileSourceKind } from './tileSource';

const ORIGIN = 'http://localhost:5173';

describe('resolveTileSource', () => {
  it('uses Martin by default', () => {
    expect(resolveTileSource('martin', 'http://localhost:3000', '/p/a.pmtiles', ORIGIN)).toEqual({
      kind: 'martin',
      url: 'http://localhost:3000',
    });
  });

  it('makes a root-relative archive path absolute', () => {
    expect(resolveTileSource('pmtiles', 'http://localhost:3000', '/p/a.pmtiles', ORIGIN)).toEqual({
      kind: 'pmtiles',
      url: 'http://localhost:5173/p/a.pmtiles',
    });
  });

  it('keeps an absolute archive URL', () => {
    const src = resolveTileSource('pmtiles', 'http://localhost:3000', 'https://r.example.com/a.pmtiles', ORIGIN);
    expect(src.url).toBe('https://r.example.com/a.pmtiles');
  });

  it('falls back to Martin when PMTiles is not configured', () => {
    expect(resolveTileSource('pmtiles', 'http://localhost:3000', null, ORIGIN).kind).toBe('martin');
  });
});

describe('tile source storage', () => {
  const memory = (): Storage => {
    const data = new Map<string, string>();
    return {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    } as Storage;
  };

  it('round-trips the chosen kind', () => {
    const s = memory();
    saveTileSourceKind(s, 'pmtiles');
    expect(loadTileSourceKind(s)).toBe('pmtiles');
  });

  it('ignores invalid or unavailable storage', () => {
    const s = memory();
    s.setItem('gis-martin.tileSource', 'mapbox');
    expect(loadTileSourceKind(s)).toBe('martin');
    expect(loadTileSourceKind(null)).toBe('martin');
    const throwing = { getItem: () => { throw new Error('denied'); } };
    expect(loadTileSourceKind(throwing)).toBe('martin');
  });

  it('validates untrusted ids', () => {
    expect(isTileSourceKind('pmtiles')).toBe(true);
    expect(isTileSourceKind('PMTiles')).toBe(false);
    expect(isTileSourceKind(undefined)).toBe(false);
  });
});
