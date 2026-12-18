# Progress — 台灣 OSM 向量圖磚（Gis-Martin）

> 最後更新：2026-11-27　｜　專案說明與注意事項見 [CLAUDE.md](CLAUDE.md)
> 參考設計圖：`images/Margin.png`（OSM PBF → osm2pgsql → PostGIS → Martin → MapLibre GL JS → React GIS）

## 目前狀態（一句話）

整條管線已在本機運作：PostGIS 有完整台灣資料，Martin 以 Windows 服務開機自動提供 MVT（9 層）。**前端已上線** https://gis-martin.pages.dev（Cloudflare Pages，GitHub `main` push 自動部署），功能：6 種地圖樣式、2D／3D（LOD1）、Maki POI 圖示、台北市公車即時動態（416 條路線）、**路徑規劃（自架 OSRM，開車／步行，地點可輸入名稱搜尋）**。**後端（Martin、OSRM）靠兩條 quick tunnel 暫時對外，2026-12-15 15:38 重啟，約 12-18 15:38 到期（Pages 變數需同步更新）**；長期需網域＋named tunnel。

### 2026-11-23 收工狀態（下次接續）

- **`main` 本機比 `origin/main` 多 1 個 commit：`f61291b` 地點搜尋（#27），使用者決定先不 push**
  - push 會觸發 Pages 部署：搜尋可直接用（索引隨前端部署），但 tunnel 已停 → 底圖空白、算路線失敗（Pages `VITE_OSRM_URL` 仍指向已停的網址，面板會出現）
  - 建議 push 時一併重啟兩條 tunnel、更新 Pages 兩個變數（流程見下方）
- 已 push 到 `origin/main`：`1c79d2c`（雙北區域庫併回＋進度）；`taipei-region-db` 分支已刪除（本機；遠端從未建立）
- 2026-11-23 Pages 改變數後抓到的 bundle（`index-Cioiozkw.js`）仍是舊 tunnel 網址 → 部署未生效原因未查明（可能未完成、存到 Preview、或 Retry 了非 Production 部署），隨後 tunnel 已停，未再驗證
- **雙北區域庫（`Tasks/7`，已完成表 #26）2026-11-23 已併回 `main` 並 push**
  - `osm_taipei`（227 MB）＋服務 `MartinTilesTaipei`（127.0.0.1:3002，開機自動）＋前端 `pnpm dev:taipei`（localhost:5174）；2026-11-23 瀏覽器確認：前端接 :3002，三峽 z16、雙北全景 z9.6 正常，桃園／基隆只剩跨區線段與縣市標註
  - 全台 PBF 更新後雙北庫要重做（dump／restore → 06 → 01 → 02，見 CLAUDE.md）；基隆不在範圍內（空白）
- 正式站多點路線（`e25e1e2`）、地點搜尋（`f61291b`）**皆尚未在正式站實地驗證**
- 前一版 `86b1d64`（OSRM Caddy 代理＋quick tunnel）已在正式站驗證：底圖正常、路徑規劃可算路線
- Vite 開發伺服器不是服務：全台版 `pnpm dev`（:5173）、雙北版 `pnpm dev:taipei`（:5174）每次需手動啟動
- **兩條 quick tunnel 皆為排程工作**（使用者登入時執行、72 小時自動停止、**登出／重開機就會停**；未設失敗自動重啟，因為重啟會換網址）

| 排程工作 | 轉到 | 目前網址（Pages 變數） | 日誌 | 約略到期 |
|---|---|---|---|---|
| `GisMartin-QuickTunnel` | Martin `127.0.0.1:3000` | `https://mitsubishi-features-findings-donation.trycloudflare.com`（`VITE_MARTIN_URL`） | `C:\gis\osm\logs\quicktunnel.log` | 2026-12-18 15:38 |
| `GisMartin-OsrmTunnel` | Caddy `127.0.0.1:5080` | `https://revised-touched-assumed-side.trycloudflare.com`（`VITE_OSRM_URL`） | `C:\gis\osm\logs\osrmtunnel.log` | 2026-12-18 15:38 |

- 重啟步驟（每條各自）：`Start-ScheduledTask <名稱>` → `Select-String <日誌> 'trycloudflare.com' | Select -Last 1` 取新網址 → Pages Production 改對應變數（**兩個變數都要存在，別互相覆蓋**；結尾不加 `/`）→ Deployments「Retry deployment」
  - 2026-11-20 曾把 OSRM 網址誤填進 `VITE_MARTIN_URL` → 底圖空白、路徑規劃面板消失；驗證方式：抓正式站 `index-*.js` 確認兩個網址都在
- 2026-11-27 重啟兩條 tunnel、push `main`（含地點搜尋）→ 正式站驗證 bundle `index-CJV_CGvF.js` 兩個網址正確、經 tunnel 抓圖磚 200。踩坑：Pages 變數手打少一個字母（`stick-unctional`）→ 底圖空白；**改變數後務必在 Deployments 的 Production 區塊 Retry，再抓 bundle 驗證**
- 2026-11-23 兩條 tunnel 曾停止（使用者要求，先專心開發；正式站目前無後端），`cloudflared` 程序也已全部結束。下次重啟網址會變，表中網址已失效
- **`Stop-ScheduledTask` 不會結束 `cloudflared` 子程序**（2026-11-23 發現 11/20 的舊程序仍在跑）→ 停止後再 `Get-Process cloudflared | Stop-Process -Force`
- 停止／移除：`Stop-ScheduledTask <名稱>`；`Unregister-ScheduledTask <名稱> -Confirm:$false`。Martin 那條停掉 → 底圖空白；OSRM 那條停掉 → 算路線失敗（其餘功能正常）；公車動態直接連 Data.Taipei，不受影響
- OSRM 容器（Docker Desktop **必須在執行**；皆 `--restart unless-stopped`，同在 docker network `osrm`）：
  - `osrm-car` `127.0.0.1:5000`、`osrm-foot` `127.0.0.1:5001`（osrm-backend v6.0.0，MLD，資料 `C:\gis\osm\osrm\{car,foot}\`）
  - `osrm-proxy` `127.0.0.1:5080`（Caddy 2.8.4；設定原始檔 `osrm/Caddyfile` → 副本 `C:\gis\osm\osrm\Caddyfile`）
- Claude in Chrome：連著兩個瀏覽器，**本機是「Browser 2」**（Browser 1 不在這台電腦，開不了 localhost、看不到 Cloudflare 登入）
- 地點搜尋索引在 `web/public/search/`（20 MB，已 commit）；**重匯 OSM 後要重跑 `07_search_export.sql` → `pnpm search:build`**（見 CLAUDE.md）
- 起始畫面：三峽 121.37621, 24.93873, z16（`MapView.tsx` 的 `INITIAL_CENTER`）

## 下次進來先做

```powershell
Get-Service postgresql-x64-17, MartinTiles, MartinTilesTaipei   # 皆應為 Running（開機自動啟動）
Invoke-WebRequest http://127.0.0.1:3000/health -UseBasicParsing | Select-Object StatusCode   # 雙北版 :3002
docker ps --format '{{.Names}} {{.Status}}'          # osrm-car / osrm-foot / osrm-proxy（需先開 Docker Desktop）
Get-ScheduledTask GisMartin-QuickTunnel, GisMartin-OsrmTunnel | Select-Object TaskName, State   # Running 才有對外；Ready = 已停
Set-Location "D:\1-研發\3-Gis-Martin\web"; pnpm dev  # Vite 開發伺服器不是服務，需手動啟動（雙北版：pnpm dev:taipei → :5174）
# 瀏覽 http://localhost:5173（必須用 localhost）；路徑規劃經 Vite proxy /osrm/* 打本機 OSRM
```

---

## 已完成

| # | 項目 | 結果 | 文件 |
|---|---|---|---|
| 1 | 環境安裝 | PostGIS 3.6.2、osm2pgsql 2.3.1、Martin 1.16.1、psql/osm2pgsql/martin 加入使用者 PATH | Vector-OSM-Setup.md §1–2 |
| 2 | DB 與角色 | `osm_taiwan`、`osm_import`（owner）、`martin_reader`（唯讀）、postgis + btree_gist；`.env` 自動產生強密碼、ACL 限本人；postgres 密碼已由使用者更換 | Vector-OSM-Setup.md §3–4 |
| 3 | 匯入台灣 PBF | `taiwan-261112.osm.pbf`，flex style（7 表，EPSG:4326），2 分 4 秒；roads 83.9 萬、buildings 60.3 萬、pois 25.7 萬 | Vector-OSM-Setup.md §5–9 |
| 4 | Martin tile functions | 7（後為 9）支 function source、`minzoom` generated column、`GiST (geom, minzoom)`；`03_verify.sql` 全數通過 | Martin-Setup.md §1–6 |
| 5 | 圖磚大小調校 | 低 zoom 綜合表 `*_z8`/`*_z11`（道路合併線段、landuse 簡化切塊、行政界簡化）；z10 合併圖磚 827 → 315 KB，全 zoom < 500 KB | Martin-Setup.md「圖磚大小調校」 |
| 6 | 前端 | Vite + React 19 + TS 7 strict + maplibre-gl 6；台灣樣式、圖層開關、要素資訊（中文化）、狀態列、RWD；vitest 33 項通過 | web/README.md |
| 7 | 海陸分色 | osmdata land-polygons（EPSG:4326）裁切台灣範圍 → `land`／`land_z8`／`land_z11`（6,339 塊，#13 擴大範圍後 12,730 塊）；背景為海色 | Martin-Setup.md「陸地多邊形」 |
| 8 | Martin Windows 服務 | WinSW 2.12.0，服務 `MartinTiles`（LocalService、自動啟動、相依 PostgreSQL、失敗自動重啟、日誌輪替） | Martin-Setup.md §8 |
| 9 | POI 密度 | POI 分級 z11–z16、街道設施不出圖；前端改 symbol 圖層（碰撞偵測）；台北 z15 可見 POI 3,376 → 489 | Martin-Setup.md「Zoom 規則摘要」、web/README.md |
| 10 | LOD1 3D 建物（`Plans/2-LOD1建物圖.md`） | 匯入 `height`／`min_height`／`building:min_level`／`building:part`（重匯 1 分 56 秒）；高度：標註 1.7%、樓層推估 11.1%、預設 2 層 87.2%；分段 18,002、有分段外框 4,093；台北 101 分段疊出 0→508 m；前端 fill-extrusion（z15+）＋ 2D／3D 切換、要素資訊標示高度來源；前端測試 40 項通過 | Martin-Setup.md「Zoom 規則摘要」、web/README.md |
| 11 | 捷運／高鐵路線色（`Plans/5-捷運與鐵路顏色.md`） | 新 source `transit`（第 9 層）：Lua 匯入 route／route_master 關聯 → `transit_lines` 434 條（去回程合併、剔除月台）；高鐵 z7、捷運／單軌 z10、輕軌 z11、路面電車 z12；板南線藍 `#007ec7`、淡水信義線紅等取自 OSM，高鐵固定橘 `#CA4F0F`；`03_verify` 通過、前端測試 43 項通過。**2026-11-13 補重啟 MartinTiles 才生效**（之前合併 URL 因缺 transit 整串 404） | Martin-Setup.md「Zoom 規則摘要」、web/README.md |
| 12 | 多島縣市標註重複（澎湖、連江等） | 新表 `boundary_labels`（`01`）：縣市／鄉鎮市區各一點，取最大島的最大內切圓圓心；`tile_boundaries` 在同一 `boundaries` 層輸出 Point，前端 `label-counties`／`label-towns` 以 `geometry-type == Point` 篩選。瀏覽器驗證澎湖、連江、全台各縣市標註皆只出現 1 次；`03_verify` 通過、前端測試 45 項通過 | `Plans/1-問題修改.md` |
| 13 | 低 zoom 陸地被切成方框 | 陸地原只裁 116–123°E，但前端 maxBounds 可看到 114.5–124.5°E → 縮小到底時福建沿海呈直線方框。`05_land.sql` 裁切範圍改 113.5–125.5°E／18.5–28.5°N（maxBounds 外擴 1°），`config.yaml` 的 land bounds 同步；`land` 12,730 塊（13 MB），重載 land 後 `03_verify` 通過 | Martin-Setup.md「陸地多邊形」 |
| 14 | 低 zoom 隱藏海上國界虛線 | 國界 admin_level 2 面積 89,702 km²、陸地僅 36,462 km²（其餘為領海）→ 前端拆出 `boundaries-country`（minzoom 10，`COUNTRY_BOUNDARY_MINZOOM`），`boundaries-county` 只畫 level 4；前端測試 46 項通過 | web/src/map/style.ts |
| 15 | 縣市界只畫陸上共用邊界 | 新表 `county_lines`（`01`，相依 `land`；#16 起改名併入 `boundary_lines`）：相鄰縣市共用邊 ∩ 陸地 → 金門、連江、澎湖不再畫海上／沿岸虛線，本島外海與離島外框一併移除（19 縣市有線）；`tile_boundaries` 的 level 4 改出此線（低 zoom 即時 `ST_Simplify`）；`03_verify` 新增檢查並通過 | Martin-Setup.md「Zoom 規則摘要」 |
| 16 | 鄉鎮市區界也只畫陸上共用邊界 | `county_lines` 改為 `boundary_lines`（level 4 與 7/8；7、8 視為同級配對），建表 19 秒；鄉鎮 354 個有線，無線者 15 個皆為獨立島嶼（七美、馬祖各鄉、綠島、蘭嶼、旗津…）；台北 boundaries 圖磚大小幾乎不變；`03_verify` 通過 | Martin-Setup.md「Zoom 規則摘要」 |
| 17 | 村里界也只畫陸上共用邊界 | `boundary_lines` 加入 level 9（自成一級配對）：村里 7,764 個有線、14 個無線（獨立島嶼）；建表時間 19 → 65 秒；台北 z12–z14 boundaries 圖磚 +80～170 bytes；`03_verify` 新增村里數檢查並通過 | Martin-Setup.md「Zoom 規則摘要」 |
| 18 | 正式機部署文件（PostgreSQL + Martin） | `SetUp/setup.md`：開發機 `pg_dump -Fc`（排除 extension、不含擁有者／權限）→ 正式機建角色與 `ALTER DEFAULT PRIVILEGES` → `pg_restore --single-transaction` → WinSW 服務；資料更新流程與回滾。已在開發機以測試 DB 演練：匯出 28 秒／314 MB、還原 29 秒、`03_verify` 通過、`martin_reader` 可出圖（測試 DB 已刪除）。**部署包已完成**：`C:\gis\osm\deploy\`（dump 314 MB、martin.exe 1.16.1、config／SQL／服務腳本、WinSW、`SHA256SUMS.txt` 已驗證）；修正 §1 校驗碼指令（管線寫檔會把 SHA256SUMS.txt 自己列入） | `SetUp/setup.md` |

| 19 | 專案上 GitHub + 前端上 Cloudflare Pages（`Plans/6-前後端分離-實作.md`） | private repo `dino5168/Gis-Martin`；Pages `gis-martin`（root `web`、`pnpm install --frozen-lockfile && pnpm build`）；`_headers` 快取規則；正式 build 禁止 http 的 `VITE_MARTIN_URL`；Martin CORS 加 `https://gis-martin.pages.dev`。Git 自動部署曾失效，根因為 Cloudflare 端 GitHub App 安裝失效 → GitHub 完整 Uninstall 後從 Cloudflare 重裝才恢復 | `Plans/6-前後端分離-實作.md` |
| 20 | 地圖樣式（`Tasks/1`、`Tasks/2`） | 下拉選單 6 種：預設／OSM Bright／柔和／暗色／黑白／黑白淡色（只換色盤、圖層共用，`setStyle` diff 套用；選擇存 localStorage）。OpenMapTiles 系 style JSON 與本專案 schema 不相容，只取配色；Satellite／Terrain／Watercolor 需 raster 來源，未做 | web/README.md |
| 21 | 興趣點類別整理（`Tasks/3`） | 8 大類、693 子類別統計表（筆數、有名稱、出圖 zoom）；**公車站牌（`public_transport=platform`+`highway=bus_stop`）改為 z16 出圖**（49,039 筆，z14 合併圖磚 450 → 456 KB） | `Tasks/3-興趣點資料整理.md` |
| 22 | POI 改用 Maki 圖示（`Tasks/4`） | `@mapbox/maki` 8.2.0（CC0，可商用）；204 個 `class/subclass` → 104 個圖示、9 分組配色＋大類預設圖示；**修正 MapLibre 6 `styleimagemissing` 無法補當次請求圖片的問題 → 改用 `setMissingStyleImageResolver()`**（原本首批圖磚會缺圖示與道路名稱） | web/README.md |
| 23 | 台北市公車動態（`Tasks/Router/1-串接API.md`） | 前端直接輪詢 Data.Taipei `GetBusData.gz`（CORS `*`、免金鑰、30 秒、`DecompressionStream` 解壓、WGS84）；去／返程配色＋依方位角旋轉的方向箭頭；路線下拉選單 416 條（`GetRoute.gz`，**`RouteID`＝`pathAttributeId`**），選路線自動縮放；圖層關閉或背景分頁停止輪詢 | web/README.md |
| 24 | 路徑規劃（`Question/1-最短路徑.md`） | 評估 pgRouting（現有 `roads` 未在路口切段、無 node id／通行 tags）後改採**自架 OSRM 6.0（Docker，MLD）**：car／foot 建置共約 4 分鐘、執行時約 1.7 GB；開車結果與 OSRM 官方 demo 一致，查詢 4–12 ms。前端側欄「路徑規劃」：地圖點選起訖、開車／步行、對調、清除，路線疊在 GeoJSON source；`VITE_OSRM_URL` 選用（dev 經 Vite proxy）；vitest 156 項通過、瀏覽器驗證。正式站經 Caddy＋quick tunnel 開放（長期仍需 named tunnel） |
| 25 | 多點路線（`Tasks/6`，參考 Google 地圖） | A／B／C… 地點清單（最多 10）、拖曳圓點或 Alt+↑↓ 排序、⊕ 新增目的地、反轉順序、每列 ×；欄位顯示 OSRM `/nearest` 道路名稱（無名顯示座標）；地圖標記字母與清單一致；新增 `routing/waypoints.ts` 純函式；vitest 174 項、typecheck、build 通過，本機瀏覽器驗證。差異：欄位不能輸入地址搜尋（#27 已改為可輸入地點名稱） | web/README.md、`Tasks/6-參考Google最短路徑.md` | web/README.md、`Question/1-最短路徑.md` |
| 26 | 雙北區域庫 `osm_taipei`（`Tasks/7`） | 由 `osm_taiwan` `pg_dump -Fc`→`pg_restore` 複製，`06_clip_region.sql` 刪除與「臺北市 1293250 ∪ 新北市 1527220 外擴 0.005°」不相交的 feature（保留完整幾何；`land*` 不裁），再跑 01→02。DB 227 MB（全台 887 MB）。`03_verify` 除全台縣市／鄉鎮／村里數量門檻外皆通過。第二個 Martin 服務 `MartinTilesTaipei`（127.0.0.1:3002，`config.taipei.yaml`；安裝腳本加 `-ServiceId/-Database/-Port`）。前端 `pnpm dev:taipei` → localhost:5174（`.env.taipei.local`）。基隆被新北包圍但不在範圍內，顯示為空白 | `martin/06_clip_region.sql` |
| 27 | 地點搜尋（`Tasks/6` 待辦：欄位輸入地點） | 採**靜態索引**（不需後端，正式站由 Pages 提供）：`martin/07_search_export.sql` 匯出 44.9 萬筆（道路含巷弄 17.3 萬、POI 17.5 萬、建物 5.7 萬、土地使用 2.7 萬、行政區 8,169、河川／水域 7,363），20 秒 → `pnpm search:build` 依前兩字分 512 片（共 20.3 MB，單片最大 258 KB）。路徑規劃欄位改為 combobox：台／臺、全形半形互通，`101` 可找到臺北101，依相符程度＋類型＋距地圖中心排序，選取後地圖移到該點。**無門牌地址**（OSM 稀疏、未匯入）。vitest 213 項、typecheck 通過，本機瀏覽器驗證（台北101 → 台北車站路線） | web/README.md |
| 28 | PMTiles 底圖（`Tasks/8`，分支 `pmtiles-basemap`） | 側欄「圖磚來源」Martin／PMTiles 二選一（`VITE_PMTILES_URL` 選用）；`pmtiles` 4.5.0 protocol，style 只換 source。檔案由 mvt-studio 以 9 支 `tile_*` function 匯出（z13–14），北投／士林 10 張與 Martin **逐位元組相同**。vitest 232 項、typecheck、build 通過；瀏覽器驗證：自動移到檔案範圍、9 層渲染、3D、公車保留、切回 Martin。**正式站（R2）未部署** | web/README.md、`Tasks/8-底圖使用PMTiles-實作計畫.md` |

### 2026-11-27 工作紀錄

- 啟動本機系統（Docker Desktop 原本未開 → 啟動後 OSRM 三個容器自動起來）；重啟兩條 quick tunnel、push `main`（`1c79d2c..9c3b820`，地點搜尋上線）、Pages 變數修正後正式站恢復（見上方）
- **知識庫網站**（`知識庫/site-src/`，需求見 `知識庫/Matin/1-Martin-Postgis-Postgresql的架構與演算法.md`）：Vite + TS + GSAP 靜態站，19 章（架構 5 章＋14 個演算法：B+Tree、MVCC、Clock-sweep、WAL、Join、GiST、R-Tree、KNN、射線法／DE-9IM、Douglas–Peucker、Polylabel、裁切、Web Mercator、MVT），每個演算法附虛擬碼＋逐步動畫；演算法為純函式，vitest 31 項
  - 本機 `pnpm build` → `知識庫/WebSite/`（已 gitignore）
  - 公開版：https://dino5168.github.io/Martin-Postgis-Postgresql/（repo `dino5168/Martin-Postgis-Postgresql`，Actions 測試＋部署 Pages）；已去除本機路徑／服務名稱等細節
  - 更新公開版：`git -c core.quotepath=false subtree push --prefix="知識庫/site-src" kb main`（中文路徑不加 quotepath 設定會失敗）
- commits：`5101e79`（知識庫網站）＋本次 Progress；**皆未 push 到 `origin`**

### 2026-11-23 工作紀錄

- Martin quick tunnel 08:39 到期停止（正式站底圖空白）→ 兩條 tunnel 重啟取得新網址、使用者改 Pages 變數 → 驗證正式站 bundle 仍為舊網址（未生效）→ 使用者決定兩條 tunnel 全部停止，先開發
  - 發現 `Stop-ScheduledTask` 不會結束 `cloudflared`，手動結束 4 個程序（含 11/20 的舊程序）
- 雙北區域庫：瀏覽器確認（:5174）、typecheck＋vitest 174 項 → fast-forward 併回 `main`、push、刪分支
- 地點搜尋（#27）：評估後端方案（靜態索引／FastAPI＋pg_trgm／Photon）→ 使用者選**靜態索引**；`07_search_export.sql`＋`scripts/build-search-index.ts`＋`PlaceInput` combobox；瀏覽器修正兩個問題（點欄位後打字接在舊值後、`101` 找不到臺北101 排前面）
- commits：`61bf9a1`、`596f37c`、`1c79d2c`（已 push）、`f61291b`（**未 push**）；vitest 213 項、typecheck、build 通過

### 2026-11-20 工作紀錄

- quick tunnel 已在登出／重開機時停掉（排程工作 Ready）→ 重啟、Pages 改 `VITE_MARTIN_URL` 重新部署，正式站恢復
- `Tasks/5` 臺北市官方公車站牌 Shapefile：評估後**不匯入**（OSM 已涵蓋 82%、官方名稱 16% 被截斷），只註記；`Data/` 加入 `.gitignore`
- `Question/1` 最短路徑：pgRouting（現有 roads 不可直接用）vs OSRM 評估 → 自架 OSRM PoC → 前端路徑規劃（#24）→ Caddy 代理＋第二條 quick tunnel，正式站開放
- `Tasks/6` 多點路線（#25）
- commits：`ea849f9`、`338ea55`、`86b1d64`、`c03a7a6`、`0d3333a`；前端 vitest 174 項、typecheck、build 通過

### 2026-11-17 工作紀錄（下午）

- #19–#23；前端 vitest 112 項、`tsc --noEmit`、`pnpm build` 通過，各功能皆以瀏覽器驗證
- DB：`01` 的 pois `minzoom` 區段單獨重跑（公車站牌 z16）、`03_verify` 通過、`04_benchmark` 前後比對、MartinTiles 已重啟

### 2026-11-17 工作紀錄（上午）

- 處理項目：#12–#17（行政區標註、陸地範圍、國界與各級行政界的海上虛線）
- 已套用到 DB：`01` 中 `boundary_labels`、`boundary_lines` 兩段單獨執行（未整份重跑 01）；`05_land.sql` 以重新載入的全球 land-polygons 重跑；`02` 已重建；`03_verify` 全數通過；MartinTiles 已重啟
- 前端：vitest 46 項、`tsc --noEmit` 通過；瀏覽器驗證澎湖、連江、金門、高雄沿海、全台低 zoom 畫面
- 下次重匯 OSM 時照常 01 → 02（`01` 已含上述兩段，`boundary_lines` 約 65 秒）

### 關鍵數據

- DB 大小 819 MB；z14 台北合併圖磚約 395 KB（gzip 約 206 KB）
- 合併圖磚最大值：z9 487 KB、z13 495 KB（皆接近 500 KB 上限）；z14 449 KB（含 LOD1 高度欄位後，原 394 KB）
- 加入 transit 後（2026-11-13 `04_benchmark` 台北 101）：z9 492 KB、z10 334 KB、z13 496 KB、z14 450 KB；transit 層本身最多 18 KB（z10），全 zoom 仍 < 500 KB

---

## 待辦

### 0. 圖磚服務上正式機（`SetUp/setup.md`，進行中）

- [x] §1 開發機打包部署檔（2026-11-17，`C:\gis\osm\deploy\`）
- [ ] 把 `C:\gis\osm\deploy\` 複製到正式機同路徑，比對 `SHA256SUMS.txt`
- [ ] §2–§6 正式機安裝 PostgreSQL 17 + PostGIS 3.6、新 `.env`、建角色／DB、`pg_restore`、調校
- [ ] §7.1 決定前端放置方式：同機反向代理（Martin 維持 127.0.0.1）或前端在別台（0.0.0.0 + CORS + 防火牆）→ 修改正式機 `config.yaml`
- [ ] §7.2–§8 安裝 MartinTiles 服務並驗證
- [ ] 部署包若在搬移前開發機資料有變動，需重跑 §1 重新打包

### 1. 把前端 build 部署成正式網站（優先）

> **2026-11-17 改採 Cloudflare 前後端分離**（計畫：`Plans/6-前後端分離-實作.md`），下方原「同機反向代理」方案暫緩。
>
> - [x] 前端：Cloudflare Pages 專案 `gis-martin` → https://gis-martin.pages.dev（GitHub `main` push 自動部署；root `web`、`pnpm install --frozen-lockfile && pnpm build`、輸出 `dist`、`NODE_VERSION=22.18.0`、`PNPM_VERSION=10.32.1`）。`_headers` 已生效（assets immutable、index.html no-cache），worker `.mjs` 正常提供
> - [x] **暫時以 quick tunnel 測試成功**（2026-11-17）：`cloudflared tunnel --url http://127.0.0.1:3000`（Claude Code 背景程序，關閉即斷）→ Pages `VITE_MARTIN_URL` 設為該 `*.trycloudflare.com` 網址並重新部署，地圖正常顯示。Martin CORS 已加 `https://gis-martin.pages.dev`
>   - 2026-11-17 Pages 專案 Git 連線失效（GitHub App 授權調整後，dashboard 重新連結選單選不到 repo）→ 刪除後以相同名稱、設定、環境變數重建；重建後仍斷線，根因是 Cloudflare 記錄的 GitHub App 安裝失效 → 在 GitHub 完整 Uninstall 後從 Cloudflare 重新安裝（Only select repositories）才恢復
>   - quick tunnel 每次重啟網址會變 → 需同步改 Pages 的 `VITE_MARTIN_URL` 並重新部署；無 edge 快取、無路徑白名單，僅供測試
> - [ ] 後端：Cloudflare 帳號尚無網域 → 需先決定網域，才能建 named tunnel（計畫 §4）

目前前端只在 `pnpm dev` 下運作，且 Vite 開發伺服器跑在 Claude Code 的背景程序，關閉即停止。

建議方向（實作前再確認需求，例如：只在內網？要不要 HTTPS／網域？）：

- [ ] `pnpm build` 產出 `web/dist`（已可成功 build；worker 會輸出為獨立資產）
- [ ] 選一個靜態網站伺服器並註冊為 Windows 服務（候選：Caddy／nginx／IIS），開機自動啟動
- [ ] **同源反向代理 Martin**（例如 `/tiles/*` → `http://127.0.0.1:3000/*`）：
  - 前端 `VITE_MARTIN_URL` 改為同源路徑，免除 CORS 設定
  - Martin 維持只綁 `127.0.0.1`，不直接對外
  - 注意 Martin TileJSON 內的 `tiles` URL 由請求 Host 推得，經代理時需確認產生的網址正確（必要時設定代理的 Host / X-Forwarded 標頭）
- [ ] 快取標頭：`dist/assets/*`（檔名含 hash）長快取；`index.html` 不快取；圖磚設定合理 `Cache-Control`
- [ ] 視需求啟用 HTTPS（內網可用自簽或 Caddy 內建 CA）
- [ ] glyphs 目前取自外部 `demotiles.maplibre.org`：正式環境建議自行託管字型 PBF（或確認可接受外部相依）
- [ ] 部署腳本與文件（建議新增 `Deploy.md`），並在 CLAUDE.md 補上部署路徑與重啟方式
- [ ] 部署後驗證：首頁、圖磚、點選要素、圖層開關、手機寬度

### 2. 使用者回報問題（`Plans/1-問題修改.md`）— 2026-11-17 已全部處理

截圖 `images/外框.png`（連江縣／馬祖一帶）可見：
- [x] 「連江縣」「澎湖縣」標註重複：已改為每區一個代表點（見已完成 #12，2026-11-17）
- [x] 島嶼只見虛線外框：縣市界改為陸上共用邊界後已無海上外框（#15，2026-11-17）；陸地填色正常
- [x] 延伸處理：低 zoom 陸地方框（#13）、海上國界虛線 z10 以下隱藏（#14）、縣市／鄉鎮／村里界只畫陸上共用邊界（#15–#17）
- [ ] 若 `Plans/1-問題修改.md` 之後補充新需求再處理

### 3. 其他改善（非急迫）

- [ ] 評估文件 `Plans/3-評估.md`（前端改 Rust + Leptos 優缺點）、`Plans/4-評估02.md`（使用者如何修改地圖樣式）只有需求、結論未寫入文件（若已在對話中回覆過，建議補記）
- [ ] z13 合併圖磚 496 KB（建物 279 KB）、z9 492 KB、z14 450 KB（建物 191 KB）接近上限：可延後建物到 z14、過濾極小建物，或 z13 只出面積較大的建物
- [ ] LOD1 高度 87% 是預設 2 層推估：評估接內政部國土測繪中心三維建物模型（LOD1，實測高度），需先確認授權、格式（CityGML／3D Tiles／Shapefile）與年份；若能取得「外框＋高度」，可匯入 PostGIS 取代 `render_height` 來源，前端不需改
- [ ] 3D 模式下點選建物：POI 圖層在上層，點到 POI 時會優先顯示 POI（目前行為，是否要改為優先建物待確認）
- [ ] z9 landuse 首次產生約 500 ms（有快取後無影響）
- [x] 專案納入 git：GitHub private repo `dino5168/Gis-Martin`（2026-11-17）；`taiwan.lua` 原始碼移入 `osm2pgsql/`
- [ ] 資料更新流程自動化（定期下載 Geofabrik 台灣 PBF → 重匯 → 01/02 → 重啟服務）
- [ ] 淡水外海曾看到一塊方形水域，未查明是否為 OSM 原始資料
- [ ] 前端元件（MapView、App）目前無自動化測試，僅以瀏覽器手動驗證
- [ ] `tourism/information` 1.6 萬筆（其中 1.1 萬無名稱，多為步道導覽牌）在 z14 全數出圖，山區（陽明山）很擠 → 建議無名稱者延後到 z16（改 `01` 一行）
- [ ] Maki 圖示 18 px 比原圓點大，碰撞偵測會藏掉較多 POI；若太稀疏，可把 z16 才出現的圖示縮為 15 px

### 6. PMTiles 底圖

- [ ] 正式站：R2 bucket＋CORS＋上傳（檔名含日期）→ Pages 設 `VITE_PMTILES_URL` → Retry → 抓 bundle 驗證
- [ ] z13 部分圖磚過大：Martin `13/6861/3507` 解壓 1.02 MB（gzip 519 KB），`04_benchmark` 只量台北 101 沒抓到 → 調整 z13 建物／道路綜合化

### 5. 路徑規劃（OSRM）

- [ ] 正式機執行方式：Docker Desktop（需登入）／WSL2 + docker-ce／Linux 主機
- [ ] 對外：named tunnel 依路徑分流 `/osrm/driving`、`/osrm/foot`，Pages 設 `VITE_OSRM_URL`；Cloudflare rate limit
- [ ] 資料更新流程納入 OSRM 重建（extract → partition → customize，重啟容器）
- [ ] 機車 profile（預設 car.lua 會走國道）
- [x] 多點路線（`Tasks/6`，2026-11-20）：參考 Google 地圖清單，A／B／C… 地點、拖曳／Alt+↑↓ 排序、新增目的地（最多 10）、OSRM `/nearest` 道路名稱
- [ ] 地址／地名搜尋（欄位可輸入文字）：需地理編碼服務（Nominatim／Photon 自架，或用 PostGIS 既有 POI＋道路名稱自建）
- [ ] 分段時間距離（OSRM `legs`）、逐步轉向指示（`steps=true`）

### 4. 公車動態（`Tasks/Router/`）

- [ ] 車輛位置 30～60 秒才更新，畫面上會跳動 → 前端補間動畫（平滑移動）
- [ ] 站牌與到站時間：`GetStopLocation.gz`（站位）＋`GetEstimateTime.gz`（預估到站秒數）＋`GetPathDetail.gz`（站序）
- [ ] 路線軌跡（Data.Taipei「臺北市公車路線軌跡」資料集）畫出整條路線
- [ ] 多人使用時改由後端統一抓取、只轉發所需路線（目前每個使用者每 30 秒下載全市約 50 KB）
- [ ] `DutyStatus`／`BusStatus` 代碼意義需對照北市公運處說明文件後再決定是否用於顯示（如排除非營運車輛）
- [ ] 新北市公車：同站台 `ntpcbus/GetBusData.gz`（未驗證）
- [x] 臺北市官方公車站牌 Shapefile（`Data/busstop/`，3,407 點，2020 年）評估後**不匯入**（2026-11-20）：OSM 已有臺北市站牌 3,556 點、82% 在官方站牌 30 m 內；官方名稱欄位 22 bytes 有 16% 被截斷。資料保留作參考來源，評估紀錄見 `Tasks/5-匯入公車站牌點.md`

---

## 版本紀錄

| 元件 | 版本 |
|---|---|
| PostgreSQL / PostGIS | 17.5 / 3.6.2 |
| osm2pgsql | 2.3.1 |
| Martin | 1.16.1（2.0 仍為 beta） |
| WinSW | 2.12.0（WinSW.NET461.exe） |
| Node / pnpm | 22.18.0 / 10.32.1 |
| React / TypeScript / Vite / vitest | 19.3 / 7.0.2 / 8.3.8 / 5.1.0 |
| maplibre-gl / style-spec | 6.18.0 / 26.6.0 |
| @mapbox/maki | 8.2.0（CC0 1.0） |
| cloudflared | 2026.10.0（quick tunnel；named tunnel 待網域） |
| 資料 | `taiwan-261112.osm.pbf`、osmdata land-polygons（2026-11-13） |
