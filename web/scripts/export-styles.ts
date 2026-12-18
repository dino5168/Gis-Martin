// 把前端 6 種地圖樣式（buildStyle 的結果）匯出成 MapLibre style JSON，放在 repo 根目錄 Styles/。
//
//   pnpm styles:export                          # Martin 網址預設 http://localhost:3000
//   pnpm styles:export https://tiles.example.com
//
// 輸出 Styles/<theme>.json（UTF-8、2 空白縮排）。圖層開關全開、2D、公車與路線為空資料，
// 與前端預設畫面相同。各主題的 style-spec 驗證在 src/map/style.test.ts。
// 注意：POI／公車圖示在前端由 setMissingStyleImageResolver() 執行時產生，JSON 內沒有 sprite，
// 在 Maputnik、QGIS 等外部工具開啟時圖示不會顯示（文字標註正常）。

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

/**
 * The part of src/map/style.ts this script uses. Declared here instead of `import type`,
 * because style.ts pulls in browser-only modules (fetch `cache`, DOM) that the
 * Node-only scripts tsconfig cannot type-check.
 */
interface StyleModule {
  THEMES: readonly { id: string; label: string }[];
  buildStyle(source: { kind: 'martin'; url: string }, options: { theme: string }): { layers: readonly unknown[] };
}

const DEFAULT_MARTIN_URL = 'http://localhost:3000';
const WEB_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = resolve(WEB_DIR, '..', 'Styles');

/**
 * Validates the Martin base URL given on the command line.
 *
 * Args:
 *   raw: CLI argument, or undefined for the default.
 *
 * Returns:
 *   Origin plus path without trailing slash.
 *
 * Raises:
 *   Error: If the URL is not http/https or has a query/hash.
 */
function parseMartinUrl(raw: string | undefined): string {
  const url = new URL(raw ?? DEFAULT_MARTIN_URL);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error(`只接受 http/https：${url.href}`);
  // 圖磚路徑直接接在後面，query/hash 會產生錯誤網址
  if (url.search || url.hash) throw new Error(`Martin 網址不可包含 query 或 hash：${url.href}`);
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

/**
 * Exports every theme to Styles/<theme>.json.
 *
 * style.ts uses extensionless imports (bundler resolution), which Node type stripping
 * cannot resolve, so it is loaded through Vite's module runner.
 */
async function main(): Promise<void> {
  const martinUrl = parseMartinUrl(process.argv[2]);
  const { module: style } = await runnerImport<StyleModule>(join(WEB_DIR, 'src/map/style.ts'), {
    root: WEB_DIR,
    configFile: false,
    logLevel: 'warn',
  });

  mkdirSync(OUT_DIR, { recursive: true });
  for (const { id, label } of style.THEMES) {
    const spec = style.buildStyle({ kind: 'martin', url: martinUrl }, { theme: id });
    const file = join(OUT_DIR, `${id}.json`);
    writeFileSync(file, `${JSON.stringify(spec, null, 2)}\n`, 'utf8');
    console.log(`${label.padEnd(10)} → ${file}（${spec.layers.length} 個圖層）`);
  }
  console.log(`Martin：${martinUrl}`);
}

await main();
