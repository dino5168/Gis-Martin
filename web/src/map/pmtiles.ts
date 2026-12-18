import { addProtocol, type AddProtocolAction } from 'maplibre-gl';
import { PMTiles, Protocol } from 'pmtiles';
import { err, ok, type Result } from '../result';

/** Area and zoom range stored in a PMTiles header (EPSG:4326 degrees). */
export interface PmtilesExtent {
  bounds: [[number, number], [number, number]];
  minZoom: number;
  maxZoom: number;
}

// 單一 Protocol：style 的 pmtiles:// 與 header 查詢共用同一個 PMTiles 實例（同一份 directory 快取）
const protocol = new Protocol({ metadata: true });

/**
 * Registers the `pmtiles://` protocol with MapLibre. Must run before the first Map is created.
 */
export function registerPmtilesProtocol(): void {
  const load: AddProtocolAction = async (params, abortController) => {
    const res = await protocol.tilev4(params, abortController);
    // pmtiles 的型別把 TileJSON 回應標成 unknown；實際是 TileJSON 物件（metadata 請求）或 Uint8Array（圖磚）
    return res as Awaited<ReturnType<AddProtocolAction>>;
  };
  addProtocol('pmtiles', load);
}

/**
 * Returns the shared PMTiles instance for an archive URL.
 *
 * Args:
 *   url: Absolute archive URL (as used after `pmtiles://` in the style).
 *
 * Returns:
 *   The instance registered with the protocol.
 */
function archive(url: string): PMTiles {
  const existing = protocol.get(url);
  if (existing) return existing;
  const created = new PMTiles(url);
  protocol.add(created);
  return created;
}

/**
 * Reads the bounds and zoom range of a PMTiles archive (one small Range request).
 *
 * Args:
 *   url: Absolute archive URL.
 *
 * Returns:
 *   The extent, or an error when the file cannot be read.
 */
export async function pmtilesExtent(url: string): Promise<Result<PmtilesExtent>> {
  try {
    const h = await archive(url).getHeader();
    return ok({
      bounds: [[h.minLon, h.minLat], [h.maxLon, h.maxLat]],
      minZoom: h.minZoom,
      maxZoom: h.maxZoom,
    });
  } catch (e) {
    return err(`PMTiles 讀取失敗：${e instanceof Error ? e.message : String(e)}`);
  }
}
