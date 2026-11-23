-- 07_search_export.sql — 匯出地點搜尋用的名稱清單（ndjson，一行一筆）
--
-- 用途：前端地點搜尋用靜態索引（web/public/search/），不需要查詢 API。
-- 輸出每行一個 JSON 陣列：[名稱, 類型, 經度, 緯度, 所在區域]
--   類型：admin/4｜admin/7｜admin/8｜admin/9｜poi/<class>/<subclass>｜building/<building>｜
--         road/<class>｜landuse/<class>/<type>｜water/<class>｜waterway/<class>
--   座標：EPSG:4326（與儲存一致，不轉換），小數 5 位（約 1 m）
--   所在區域：縣市＋鄉鎮市區（例「臺北市大安區」）；縣市本身為 null，鄉鎮市區為縣市名
--
-- 執行（psql 參數 -At 才不會輸出欄名與框線；-o 寫檔避免 PowerShell 管線轉碼）：
--   $env:PGCLIENTENCODING = 'UTF8'
--   psql -U $env:OSM_IMPORT_USER -d $env:OSM_DB -At -f C:\gis\osm\martin\07_search_export.sql -o C:\gis\osm\search\places.ndjson
-- 再由 web/ 執行：pnpm search:build C:\gis\osm\search\places.ndjson
--
-- 只讀取資料，建立的都是 temp table；約 1–2 分鐘。

\set ON_ERROR_STOP on
-- 不輸出 CREATE／INSERT 等命令狀態：-o 會把它們一起寫進資料檔
\set QUIET on
\pset footer off
SET client_min_messages = warning;

-- 鄉鎮市區（level 7/8）＋所屬縣市；切小塊加速點在面內判斷
CREATE TEMP TABLE s_town AS
SELECT t.name AS town, c.name AS county, ST_Subdivide(t.geom, 256) AS geom
FROM boundaries t
JOIN LATERAL (
  SELECT c.name FROM boundaries c
  WHERE c.admin_level = 4 AND ST_Intersects(c.geom, ST_PointOnSurface(t.geom))
  LIMIT 1
) c ON true
WHERE t.admin_level IN (7, 8) AND t.name IS NOT NULL;
CREATE INDEX ON s_town USING gist (geom);
ANALYZE s_town;

-- 候選點：名稱、類型、代表點（EPSG:4326）
CREATE TEMP TABLE s_place (name text, type text, geom geometry(Point, 4326));

-- POI：鐵路類只留車站相關（轉轍器、平交道等不是搜尋目標）；
-- 公車站牌的 platform 與 stop_position 是同一站的兩個物件 → 視為同類，後面合併
INSERT INTO s_place
SELECT name,
       'poi/' || class || '/' || CASE WHEN class = 'public_transport' AND subclass = 'stop_position'
                                      THEN 'platform' ELSE subclass END,
       geom
FROM pois
WHERE name IS NOT NULL
  AND NOT (class = 'railway' AND subclass NOT IN ('station', 'halt', 'tram_stop', 'subway_entrance'))
  AND NOT (class = 'public_transport' AND subclass = 'abandoned');

-- 有名稱的建物（台北101 等地標只標在建物上）；building:part 是外框的分段，不重複列
INSERT INTO s_place
SELECT name, 'building/' || building, ST_PointOnSurface(geom)
FROM buildings
WHERE name IS NOT NULL AND NOT is_part;

INSERT INTO s_place
SELECT name, 'landuse/' || class || '/' || coalesce(type, ''), ST_PointOnSurface(geom)
FROM landuse
WHERE name IS NOT NULL;

INSERT INTO s_place
SELECT name, 'water/' || coalesce(class, ''), ST_PointOnSurface(geom)
FROM water
WHERE name IS NOT NULL;

-- 道路：同名道路在每個鄉鎮市區各取一點（取最接近該段集合重心的點，保證落在路上）
INSERT INTO s_place
SELECT r.name, 'road/' || min(r.class),
       ST_ClosestPoint(ST_Collect(r.geom), ST_Centroid(ST_Collect(r.geom)))
FROM roads r
JOIN LATERAL (
  SELECT t.county || t.town AS area FROM s_town t
  WHERE ST_Intersects(t.geom, ST_PointOnSurface(r.geom)) LIMIT 1
) t ON true
WHERE r.name IS NOT NULL
  AND r.class IN ('motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential',
                  'living_street', 'service', 'pedestrian', 'track', 'road', 'busway',
                  'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link',
                  'footway', 'path', 'cycleway', 'steps')
GROUP BY r.name, t.area;

-- 河川：同名水道在每個縣市各取一點（大河跨好幾個鄉鎮，每鄉鎮一筆太多）
INSERT INTO s_place
SELECT w.name, 'waterway/' || min(w.class),
       ST_ClosestPoint(ST_Collect(w.geom), ST_Centroid(ST_Collect(w.geom)))
FROM waterways w
JOIN LATERAL (
  SELECT t.county FROM s_town t
  WHERE ST_Intersects(t.geom, ST_PointOnSurface(w.geom)) LIMIT 1
) t ON true
WHERE w.name IS NOT NULL
GROUP BY w.name, t.county;

CREATE INDEX ON s_place USING gist (geom);
ANALYZE s_place;

-- 一般地點：附上所在鄉鎮市區；海上（離島外）落不進任何鄉鎮的點仍保留，區域為 null。
-- 同名、同類、同鄉鎮且距離約 300 m 內（0.003° 網格）的點合併：同站雙向站牌、連鎖店重複標註等
CREATE TEMP TABLE s_out AS
SELECT DISTINCT ON (p.name, p.type, t.area, ST_SnapToGrid(p.geom, 0.003))
       p.name, p.type, p.geom, t.area
FROM s_place p
LEFT JOIN LATERAL (
  SELECT t.county || t.town AS area FROM s_town t
  WHERE ST_Intersects(t.geom, p.geom) LIMIT 1
) t ON true;

-- 行政區：縣市、鄉鎮市區用 boundary_labels 的代表點（最大島的內切圓圓心）；村里無代表點，取面上一點
INSERT INTO s_out
SELECT l.name, 'admin/' || l.admin_level, l.geom,
       CASE WHEN l.admin_level = 4 THEN NULL ELSE t.county END
FROM boundary_labels l
LEFT JOIN LATERAL (
  SELECT t.county FROM s_town t WHERE ST_Intersects(t.geom, l.geom) LIMIT 1
) t ON true
WHERE l.name IS NOT NULL;

INSERT INTO s_out
SELECT v.name, 'admin/9', ST_PointOnSurface(v.geom), t.county || t.town
FROM boundaries v
LEFT JOIN LATERAL (
  SELECT t.county, t.town FROM s_town t WHERE ST_Intersects(t.geom, ST_PointOnSurface(v.geom)) LIMIT 1
) t ON true
WHERE v.admin_level = 9 AND v.name IS NOT NULL;

-- 名稱含換行或前後空白會破壞 ndjson／比對 → 正規化空白
SELECT json_build_array(
         btrim(regexp_replace(name, '\s+', ' ', 'g')),
         type,
         round(ST_X(geom)::numeric, 5),
         round(ST_Y(geom)::numeric, 5),
         area
       )::text
FROM s_out
WHERE btrim(name) <> ''
ORDER BY name;
