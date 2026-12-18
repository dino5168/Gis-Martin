/** Where the base-map vector tiles come from; both serve the same 9-layer schema. */
export type TileSource =
  | { kind: 'martin'; url: string }
  | { kind: 'pmtiles'; url: string };

export type TileSourceKind = TileSource['kind'];

export const TILE_SOURCES: readonly { id: TileSourceKind; label: string }[] = [
  { id: 'martin', label: 'Martin（即時）' },
  { id: 'pmtiles', label: 'PMTiles（離線檔）' },
];

const STORAGE_KEY = 'gis-martin.tileSource';

/**
 * Type guard for untrusted tile-source ids (localStorage, `<select>` values).
 *
 * Args:
 *   value: Any value.
 *
 * Returns:
 *   True when the value is a known source kind.
 */
export function isTileSourceKind(value: unknown): value is TileSourceKind {
  return value === 'martin' || value === 'pmtiles';
}

/**
 * Resolves the chosen kind into a concrete source.
 *
 * Falls back to Martin when PMTiles is chosen but not configured (e.g. a remembered
 * choice on a build without `VITE_PMTILES_URL`).
 *
 * Args:
 *   kind: Chosen source kind.
 *   martinUrl: Validated Martin base URL.
 *   pmtilesUrl: Validated archive URL or root-relative path; null when not configured.
 *   origin: Page origin used to make a root-relative path absolute.
 *
 * Returns:
 *   The tile source to build the style with.
 */
export function resolveTileSource(
  kind: TileSourceKind,
  martinUrl: string,
  pmtilesUrl: string | null,
  origin: string,
): TileSource {
  if (kind === 'pmtiles' && pmtilesUrl) {
    // pmtiles:// 後面接絕對網址，protocol 與 header 查詢才會對到同一個 PMTiles 實例
    return { kind: 'pmtiles', url: new URL(pmtilesUrl, origin).href };
  }
  return { kind: 'martin', url: martinUrl };
}

/**
 * Reads the remembered source kind.
 *
 * Args:
 *   storage: Storage to read from; null when unavailable.
 *
 * Returns:
 *   The stored kind if valid, otherwise `martin`.
 */
export function loadTileSourceKind(storage: Pick<Storage, 'getItem'> | null): TileSourceKind {
  try {
    const value = storage?.getItem(STORAGE_KEY);
    return isTileSourceKind(value) ? value : 'martin';
  } catch {
    return 'martin';
  }
}

/**
 * Remembers the chosen source kind; failures are ignored on purpose.
 *
 * Args:
 *   storage: Storage to write to; null when unavailable.
 *   kind: Kind to remember.
 */
export function saveTileSourceKind(storage: Pick<Storage, 'setItem'> | null, kind: TileSourceKind): void {
  try {
    storage?.setItem(STORAGE_KEY, kind);
  } catch {
    // 只是使用者偏好，寫入失敗不影響地圖
  }
}
