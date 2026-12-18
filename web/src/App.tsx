import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { busBounds, ROUTE_1 } from './bus/busData';
import { loadBusRouteId, saveBusRouteId } from './bus/busRoutes';
import { useBusPositions, useBusRoutes } from './bus/useBusPositions';
import { BusStatus } from './components/BusStatus';
import { FeatureInfo } from './components/FeatureInfo';
import { LayerPanel } from './components/LayerPanel';
import { RoutePanel } from './components/RoutePanel';
import { StyleSwitcher } from './components/StyleSwitcher';
import { TileSourceSwitcher } from './components/TileSourceSwitcher';
import { ViewModeToggle } from './components/ViewModeToggle';
import type { AppConfig } from './config';
import { MapView, type MapFocus, type SelectedFeature, type ViewState } from './map/MapView';
import { buildStyle, paletteOf, type LayerGroupId, type ThemeId } from './map/style';
import { pmtilesExtent, type PmtilesExtent } from './map/pmtiles';
import { browserStorage, loadTheme, saveTheme } from './map/themeStorage';
import { loadTileSourceKind, resolveTileSource, saveTileSourceKind, type TileSourceKind } from './map/tileSource';
import { routeBounds, routeToGeoJSON, type LngLat } from './routing/osrm';
import { useRoutePlanner } from './routing/useRoutePlanner';
import { createPlaceSearch } from './search/placeSearch';
import type { RankedPlace } from './search/searchIndex';

interface AppProps {
  config: AppConfig;
}

/**
 * Root layout: side panel (layers + feature info) and the map.
 *
 * Args:
 *   props: Validated runtime configuration.
 *
 * Returns:
 *   The application shell.
 */
export function App({ config }: AppProps) {
  const [theme, setTheme] = useState<ThemeId>(() => loadTheme(browserStorage()));
  const [hiddenGroups, setHiddenGroups] = useState<ReadonlySet<LayerGroupId>>(() => new Set());
  const [selected, setSelected] = useState<SelectedFeature | null>(null);
  const [view, setView] = useState<ViewState | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [threeD, setThreeD] = useState(false);
  const [tileKind, setTileKind] = useState<TileSourceKind>(() => loadTileSourceKind(browserStorage()));
  const tileSource = useMemo(
    () => resolveTileSource(tileKind, config.martinUrl, config.pmtilesUrl, window.location.origin),
    [tileKind, config.martinUrl, config.pmtilesUrl],
  );
  const [pmtiles, setPmtiles] = useState<PmtilesExtent | null>(null);
  // 圖層關閉時停止輪詢（每次都要下載全市約 50 KB）
  const busesOn = !hiddenGroups.has('buses');
  const busRoutes = useBusRoutes(busesOn);
  const [busRouteId, setBusRouteId] = useState(() => loadBusRouteId(browserStorage()));
  // 記住的路線若已停駛（不在清單中），退回 1 號
  const busRoute = useMemo(
    () => busRoutes.routes?.find((r) => r.id === busRouteId) ?? ROUTE_1,
    [busRoutes.routes, busRouteId],
  );
  const bus = useBusPositions(busRoute, busesOn);

  // 使用者選了路線 → 等該路線的車輛資料出現後縮放過去（路線常在目前畫面外）
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const focusPending = useRef(false);
  useEffect(() => {
    if (!focusPending.current) return;
    const bounds = busBounds(bus.buses);
    if (!bounds) return;
    focusPending.current = false;
    setFocus({ bounds });
  }, [bus.buses]);

  const selectBusRoute = useCallback((id: string) => {
    setBusRouteId(id);
    saveBusRouteId(browserStorage(), id);
    focusPending.current = true;
  }, []);

  const planner = useRoutePlanner(config.osrmUrl);
  const routeData = useMemo(
    () => routeToGeoJSON(planner.waypoints, planner.route),
    [planner.waypoints, planner.route],
  );
  // 地點搜尋：索引與 build 一起部署在同源 /search/，不需後端
  const placeSearch = useMemo(() => createPlaceSearch(import.meta.env.BASE_URL), []);
  // 地圖中心放 ref：拖曳地圖時不必重建 search 函式（否則每次移動都重 render 面板）
  const centerRef = useRef<LngLat>([121.5, 25.05]);
  if (view) centerRef.current = [view.lng, view.lat];
  const viewRef = useRef<ViewState | null>(null);
  viewRef.current = view;

  // 切到 PMTiles：讀 header 取得範圍；目前畫面不在檔案範圍內（或 zoom 太小只剩背景）就移過去
  useEffect(() => {
    if (tileSource.kind !== 'pmtiles') return;
    let cancelled = false;
    void pmtilesExtent(tileSource.url).then((r) => {
      if (cancelled) return;
      if (r.error) {
        setMapError(r.error.message);
        return;
      }
      setPmtiles(r.data);
      const v = viewRef.current;
      const [[w, s], [e, n]] = r.data.bounds;
      const inside = v !== null && v.lng >= w && v.lng <= e && v.lat >= s && v.lat <= n;
      if (!inside || (v !== null && v.zoom < r.data.minZoom)) setFocus({ bounds: r.data.bounds });
    });
    return () => {
      cancelled = true;
    };
  }, [tileSource]);
  const searchPlaces = useCallback(
    (query: string, signal: AbortSignal) => placeSearch.search(query, centerRef.current, signal),
    [placeSearch],
  );
  const { place: placeStop } = planner;
  const placeFromSearch = useCallback(
    (index: number, p: RankedPlace) => {
      placeStop(index, [p.lng, p.lat], p.name);
      // 只有一個地點時不會有路線縮放 → 先移到該地點；有路線後由下方的 route effect 縮放到整條路線
      setFocus({ bounds: [[p.lng, p.lat], [p.lng, p.lat]] });
    },
    [placeStop],
  );

  // 新路線算出來時縮放到整條路線（起訖可能一個在畫面外）
  useEffect(() => {
    if (planner.route) setFocus({ bounds: routeBounds(planner.route) });
  }, [planner.route]);

  const style = useMemo(
    () => buildStyle(tileSource, { theme, hiddenGroups, threeD, buses: bus.buses, route: routeData }),
    [tileSource, theme, hiddenGroups, threeD, bus.buses, routeData],
  );

  const changeTheme = useCallback((next: ThemeId) => {
    setTheme(next);
    saveTheme(browserStorage(), next);
  }, []);

  const changeTileKind = useCallback((next: TileSourceKind) => {
    setTileKind(next);
    saveTileSourceKind(browserStorage(), next);
  }, []);

  const toggleGroup = useCallback((group: LayerGroupId) => {
    setHiddenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });
  }, []);

  return (
    <div className="app">
      <aside className="sidebar">
        <header className="brand">
          <h1>台灣向量地圖</h1>
          <p>OSM → PostGIS → Martin → MapLibre</p>
        </header>
        <StyleSwitcher theme={theme} onChange={changeTheme} />
        {config.pmtilesUrl && (
          <TileSourceSwitcher
            kind={tileSource.kind}
            pmtilesZoom={pmtiles && { min: pmtiles.minZoom, max: pmtiles.maxZoom }}
            onChange={changeTileKind}
          />
        )}
        <ViewModeToggle threeD={threeD} buildingsHidden={hiddenGroups.has('buildings')} onChange={setThreeD} />
        {config.osrmUrl && <RoutePanel planner={planner} search={searchPlaces} onPlace={placeFromSearch} />}
        <LayerPanel hiddenGroups={hiddenGroups} palette={paletteOf(theme)} onToggle={toggleGroup} />
        {busesOn && (
          <BusStatus
            route={busRoute}
            routes={busRoutes}
            state={bus}
            palette={paletteOf(theme)}
            onSelectRoute={selectBusRoute}
          />
        )}
        <FeatureInfo feature={selected} onClose={() => setSelected(null)} />
      </aside>

      <main className="map-area">
        <MapView
          style={style}
          threeD={threeD}
          focus={focus}
          onSelect={setSelected}
          onPick={planner.picking ? planner.pick : null}
          onViewChange={setView}
          onError={setMapError}
        />
        {mapError && (
          <div className="toast" role="alert">
            <span>圖磚載入失敗：{mapError}</span>
            <button type="button" onClick={() => setMapError(null)} aria-label="關閉錯誤訊息">
              ×
            </button>
          </div>
        )}
        {view && (
          <div className="statusbar" aria-live="polite">
            z{view.zoom.toFixed(1)} · {view.lng.toFixed(5)}, {view.lat.toFixed(5)}（EPSG:4326）
            {tileSource.kind === 'pmtiles' && ' · PMTiles'}
            {tileSource.kind === 'pmtiles' && pmtiles && view.zoom < pmtiles.minZoom && `（放大到 z${pmtiles.minZoom} 以上才有底圖）`}
          </div>
        )}
      </main>
    </div>
  );
}
