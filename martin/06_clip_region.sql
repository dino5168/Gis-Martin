-- =============================================================================
-- 06_clip_region.sql
-- 把 osm_taiwan 的複本裁成區域庫（目前：雙北 → osm_taipei）。
--
-- 執行者：osm_import，對「區域庫」執行（絕不可對 osm_taiwan 執行）
-- 前置  ：osm_taiwan 以 pg_dump/pg_restore 還原到區域庫（見 Progress.md）
-- 之後  ：01_post_import.sql → 02_tile_functions.sql → 03_verify.sql
--
-- 範圍 = 臺北市（relation 1293250）∪ 新北市（relation 1527220），外擴 0.005°（約 500 m），
-- 避免邊界外緣出現被硬切的空白。與範圍相交的 feature 保留完整幾何（不做 ST_Intersection），
-- 跨界道路、河川、建物不會被切斷。
-- land* 表不裁切：低 zoom 仍顯示全台海岸線作為底圖脈絡。
-- 綜合表（*_z8、*_z11、boundary_*、transit_lines）由 01 依裁切後的原表重建。
-- =============================================================================
\set ON_ERROR_STOP on

-- 防呆：只允許在非全台庫執行
DO $$
BEGIN
    IF current_database() = 'osm_taiwan' THEN
        RAISE EXCEPTION '06_clip_region.sql must not run on osm_taiwan';
    END IF;
END $$;

BEGIN;

CREATE TEMP TABLE clip_region ON COMMIT DROP AS
SELECT ST_Buffer(ST_Union(geom), 0.005) AS geom   -- EPSG:4326，單位為度
FROM public.boundaries
WHERE relation_id IN (1293250, 1527220) AND admin_level = 4;

DO $$
BEGIN
    IF (SELECT count(*) FROM clip_region WHERE geom IS NOT NULL) <> 1 THEN
        RAISE EXCEPTION 'clip region not found (Taipei / New Taipei relations missing)';
    END IF;
END $$;

CREATE INDEX ON clip_region USING gist (geom);

DELETE FROM public.roads          t USING clip_region r WHERE NOT ST_Intersects(t.geom, r.geom);
DELETE FROM public.waterways      t USING clip_region r WHERE NOT ST_Intersects(t.geom, r.geom);
DELETE FROM public.water          t USING clip_region r WHERE NOT ST_Intersects(t.geom, r.geom);
DELETE FROM public.landuse        t USING clip_region r WHERE NOT ST_Intersects(t.geom, r.geom);
DELETE FROM public.buildings      t USING clip_region r WHERE NOT ST_Intersects(t.geom, r.geom);
DELETE FROM public.pois           t USING clip_region r WHERE NOT ST_Intersects(t.geom, r.geom);
DELETE FROM public.transit_routes t USING clip_region r WHERE NOT ST_Intersects(t.geom, r.geom);
-- 保留相鄰縣市與國界面，01 才能算出雙北對外的邊界線
DELETE FROM public.boundaries     t USING clip_region r WHERE NOT ST_Intersects(t.geom, r.geom);

COMMIT;

VACUUM (ANALYZE) public.roads, public.waterways, public.water, public.landuse,
                 public.buildings, public.pois, public.transit_routes, public.boundaries;
