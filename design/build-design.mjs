#!/usr/bin/env node
/**
 * 设计稿生成脚本：使用 design/src（从原 src 复制后修改的副本）渲染四个页面。
 * 不会改动原 src/ 和 data/ 下任何文件。
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { renderHtml, renderEventHtml } from './src/lib/render.mjs';
import { renderStatusHtml } from './src/lib/status.mjs';
import { renderAboutHtml } from './src/lib/about.mjs';
import { publishHomeAssets } from './src/lib/home-assets.mjs';
import { TAU_MIN } from './src/lib/constants.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'design');
const snapshot = JSON.parse(await readFile(path.join(ROOT, 'data/latest.json'), 'utf8'));
const status = JSON.parse(await readFile(path.join(ROOT, 'data/status.json'), 'utf8'));

const REGION_ORDER = ['asia', 'americas', 'europe', 'oceania', 'africa'];
const ASIA_ORDER = { CN: 0, JP: 1, KR: 2, IN: 3, ID: 4 };
const regionByCode = Object.fromEntries((snapshot.countries || []).map((c) => [c.code, c.region]));

function orderCountries(list) {
  return [...list].sort((a, b) => {
    const ra = REGION_ORDER.indexOf(a.region);
    const rb = REGION_ORDER.indexOf(b.region);
    if (ra !== rb) return (ra < 0 ? 99 : ra) - (rb < 0 ? 99 : rb);
    if (a.region === 'asia') {
      const oa = ASIA_ORDER[a.code] ?? 99;
      const ob = ASIA_ORDER[b.code] ?? 99;
      if (oa !== ob) return oa - ob;
    }
    return 0;
  });
}

// 设计稿预览：用已有审计翻译缓存补齐部分事件标题的中文，方便看中文优先效果。
let zhCache = {};
try {
  zhCache = JSON.parse(await readFile(path.join(ROOT, 'data/cache/audit-translations.json'), 'utf8'));
} catch {
  zhCache = {};
}
for (const country of snapshot.countries || []) {
  for (const item of country.items || []) {
    if (item.lang === 'zh' || !item.titleOriginal) continue;
    if (item.titleDisplay && item.titleDisplay !== item.titleOriginal) continue;
    const zh = zhCache[item.titleOriginal];
    if (zh) item.titleDisplay = zh;
  }
}

snapshot.countries = orderCountries(snapshot.countries || []);
status.countries = orderCountries((status.countries || []).map((c) => ({
  ...c,
  region: c.region || regionByCode[c.code] || 'others',
})));

await writeFile(path.join(OUT, 'index.html'), renderHtml(snapshot), 'utf8');
await writeFile(path.join(OUT, 'event.html'), renderEventHtml(snapshot), 'utf8');
await writeFile(path.join(OUT, 'status.html'), renderStatusHtml(status), 'utf8');
await writeFile(path.join(OUT, 'about.html'), renderAboutHtml({
  snapshot,
  status,
  constants: { TAU_MIN },
}), 'utf8');
await publishHomeAssets(OUT);

console.log('已生成 design/index.html, event.html, status.html, about.html');
console.log(`国家顺序：${snapshot.countries.map((c) => c.code).join(' → ')}`);
console.log('已发布设计稿资源到 design/assets/immersive/（复用原 src/lib 渲染逻辑的副本）');
