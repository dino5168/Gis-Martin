import { isTileSourceKind, TILE_SOURCES, type TileSourceKind } from '../map/tileSource';

interface TileSourceSwitcherProps {
  kind: TileSourceKind;
  /** Zoom range of the PMTiles archive, shown as a hint; null until the header is read. */
  pmtilesZoom: { min: number; max: number } | null;
  onChange: (kind: TileSourceKind) => void;
}

/**
 * Drop-down list that switches the base-map tiles between Martin and a PMTiles archive.
 *
 * Args:
 *   props: Current source, archive zoom range and the change handler.
 *
 * Returns:
 *   The tile source panel.
 */
export function TileSourceSwitcher({ kind, pmtilesZoom, onChange }: TileSourceSwitcherProps) {
  return (
    <section className="panel view-mode">
      <label className="style-select">
        <span>圖磚來源</span>
        <select
          value={kind}
          onChange={(e) => {
            // DOM 值是字串；只接受已知來源
            if (isTileSourceKind(e.target.value)) onChange(e.target.value);
          }}
        >
          {TILE_SOURCES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      {kind === 'pmtiles' && pmtilesZoom && (
        <p className="hint">
          範圍限檔案涵蓋區域，z{pmtilesZoom.min} 以上顯示（z{pmtilesZoom.max} 以上放大）
        </p>
      )}
    </section>
  );
}
