#!/usr/bin/env node
/**
 * D 稿：事件 × 国家 共现表（设计稿）。
 *
 *   node src/scripts/mockup-d.mjs
 *
 * 为什么换掉卡片：这个产品真正的形状不是"15 张卡片"，
 * 而是一张「事件 × 国家」的矩阵——哪些事横贯全表、哪些国家在哪些事上是空的。
 * "未包含"在卡片里是一行小字，在矩阵里是**一个洞**，一眼就看见。
 *
 * 每行一件事，每列一个国家（按经度固定，不随热度变）。
 * 点的大小 = 该国这条在它自己榜上的位置（第 1 条最大）。
 * 相邻的点用细线连起来，线的长度就是这件事跨了多远。
 */

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

const GEO = {
  US: -98, CA: -106, MX: -102, BR: -51, ES: -4, GB: -2, FR: 2, DE: 10,
  IT: 12, ZA: 24, IN: 78, ID: 113, AU: 133, KR: 128, JP: 138,
};

/**
 * 事件的中文短名。
 *
 * 生产环境里这应当来自翻译后的标题；现在没有配翻译，所以这版设计稿
 * 用关键词手工映射出前几件大事的名字，其余回退到原始标题截断。
 * 只为让设计稿看起来接近上线后的样子，不参与任何逻辑。
 */
const LABELS = [
  [/netanyahu|israel.*(election|parliament)|israeli parliament/i, '以色列组阁'],
  [/putin|ukraine|zelens/i, '乌克兰与普京'],
  [/train|espa|tren|zugunglück|ferrovia/i, '西班牙列车相撞'],
  [/bolsonaro|fl[aá]vio/i, '博索纳罗出逃'],
  [/trump.*(venezuela|51)|venezuela.*(estado|state)/i, '特朗普谈委内瑞拉'],
  [/fed|interest rate|rate hike|zins/i, '美联储加息'],
  [/cyber|hack|ransom/i, '网络攻击'],
  [/tariff|zoll|关税/i, '关税'],
  [/midterm|mid-election|zwischenwahl/i, '美国中期选举'],
  [/weather|storm|flood|thunder|drought/i, '极端天气'],
];

function shortLabel(title) {
  for (const [pattern, label] of LABELS) {
    if (pattern.test(title)) return label;
  }
  return String(title).slice(0, 18);
}

function esc(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  );
}

function flag(code) {
  const upper = String(code || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(upper)) return '🏳️';
  return String.fromCodePoint(...[...upper].map((char) => 0x1f1e6 + char.charCodeAt(0) - 65));
}

function bjTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(date);
}

/** 事件 → { countries: Map(code → 排名), label } */
function buildEvents(snapshot) {
  const events = new Map();
  for (const country of snapshot.countries) {
    for (const item of country.items) {
      if (!events.has(item.eventId)) {
        events.set(item.eventId, {
          id: item.eventId,
          label: item.titleOriginal,
          countries: new Map(),
        });
      }
      const entry = events.get(item.eventId);
      // 同一国家多条取排名最靠前的
      const previous = entry.countries.get(country.code);
      if (!previous || item.rank < previous.rank) {
        entry.countries.set(country.code, {
          rank: item.rank,
          title: item.titleOriginal,
          publisher: item.publisher,
          linkDecoded: item.linkDecoded,
          url: item.url,
          lang: item.lang,
        });
      }
    }
  }

  return [...events.values()]
    .filter((event) => event.countries.size >= 2)
    .sort((a, b) => b.countries.size - a.countries.size || a.label.localeCompare(b.label));
}

function renderRow(event, codes, index) {
  const coverage = event.countries.size;
  const cells = codes
    .map((code, column) => {
      const hit = event.countries.get(code);
      if (!hit) return `<span class="cell" data-column="${column}"></span>`;
      // 排名越靠前点越大：第 1 条 9px，第 15 条 4px
      const size = Math.max(4, 9 - Math.floor((hit.rank - 1) / 3));
      const prev = codes.slice(0, column).reverse().find((other) => event.countries.has(other));
      const linked = prev !== undefined;
      return `<span class="cell${linked ? ' linked' : ''}" data-column="${column}">
        <i class="dot" style="--s:${size}px"></i></span>`;
    })
    .join('');

  const detail = codes
    .filter((code) => event.countries.has(code))
    .map((code) => {
      const hit = event.countries.get(code);
      const title = esc(hit.title);
      const body = `<span class="d-flag">${flag(code)}</span>
        <span class="d-title" lang="${esc(hit.lang || '')}">${title}</span>
        <span class="d-src">${esc(hit.publisher || '')}</span>`;
      return `<li>${hit.linkDecoded
        ? `<a href="${esc(hit.url)}" target="_blank" rel="noopener noreferrer">${body}</a>`
        : `<span class="d-static">${body}</span>`}</li>`;
    })
    .join('');

  return `<details class="row" data-coverage="${coverage}">
    <summary>
      <span class="label" title="${esc(event.label)}">${esc(shortLabel(event.label))}</span>
      <span class="track">${cells}</span>
      <span class="count">${coverage}</span>
    </summary>
    <ul class="detail">${detail}</ul>
  </details>`;
}

function renderPage(snapshot) {
  const events = buildEvents(snapshot);
  const codes = snapshot.countries
    .map((country) => country.code)
    .filter((code) => GEO[code] !== undefined)
    .sort((a, b) => GEO[a] - GEO[b]);

  const head = codes
    .map((code) => `<span class="col">${flag(code)}<em>${esc(code)}</em></span>`)
    .join('');

  const rows = events.slice(0, 22).map((event, index) => renderRow(event, codes, index)).join('');

  const valid = snapshot.stats.countriesValid;
  const total = snapshot.countries.length;
  const consensus = snapshot.topConsensus;

  // 谁没报最大的那件事：矩阵里的洞，单独列出来
  const top = events[0];
  const missing = top
    ? snapshot.countries.filter((country) => !top.countries.has(country.code))
    : [];

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>世界头条切片 · D 稿</title>
<style>${CSS}</style>
</head>
<body>
<header class="masthead">
  <h1>今天，<em>${events.length}</em> 件事在跨国流动</h1>
  <p class="meta">${esc(bjTime(snapshot.generatedAt))} 北京时间 · ${valid}/${total} 国有效 · 每国前 15 条</p>
  <p class="lede">${consensus
    ? `最多的一件横贯 <b>${consensus.reportingCountries}</b> 个国家；其余大多只在一两个国家出现。`
    : '这一刻，没有一件事同时在多数国家出现。'}</p>
</header>

<section class="board" aria-label="事件与国家共现">
  <div class="board-head">
    <span class="label">事件</span>
    <span class="track">${head}</span>
    <span class="count">国</span>
  </div>
  ${rows}
</section>

${top && missing.length > 0 ? `<section class="gap">
  <p class="gap-k">最大的那件事，这些地方没有出现</p>
  <p class="gap-list">${missing.map((country) => `<span>${flag(country.code)} ${esc(country.name)}</span>`).join('')}</p>
  <p class="gap-note">仅指这 15 条样本里没有，不代表该国媒体没有报道。</p>
</section>` : ''}

<footer>
  <p>点开任意一行可以看到各国原文。标题来自 Google News Top Stories 的公开 RSS。</p>
  <p><a href="about.html">方法与免责声明</a> · <a href="status.html">数据状态</a></p>
</footer>

<script>${JS}</script>
</body>
</html>`;
}

const CSS = `
  :root{
    --bg:#F4F1EA; --ink:#141414; --muted:#6E6A60; --line:#D8D3C7;
    --accent:#A33A1F; --hi:rgba(163,58,31,.07);
  }
  @media (prefers-color-scheme: dark){
    :root{ --bg:#12120F; --ink:#EFEBE2; --muted:#8E887C; --line:#2C2A24;
           --accent:#D9694A; --hi:rgba(217,105,74,.10); }
  }
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--ink);line-height:1.5;
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans SC","Microsoft YaHei",system-ui,sans-serif;
    -webkit-font-smoothing:antialiased}
  .wrap{max-width:1140px;margin:0 auto;padding:56px 24px 72px}

  .masthead{border-bottom:2px solid var(--ink);padding-bottom:20px}
  h1{font-size:clamp(26px,3.6vw,40px);line-height:1.15;letter-spacing:-.02em;margin:0;font-weight:600}
  h1 em{font-style:normal;color:var(--accent);font-variant-numeric:tabular-nums}
  .meta{margin:10px 0 0;font-size:11px;color:var(--muted);letter-spacing:.04em;
    font-variant-numeric:tabular-nums}
  .lede{margin:14px 0 0;font-size:14px;color:var(--muted);max-width:32em}
  .lede b{color:var(--accent);font-weight:600}

  /* ---- 共现表 ---- */
  .board{margin:28px 0 0}
  .board-head,.row{display:grid;grid-template-columns:190px 1fr 44px;
    align-items:center;gap:14px}
  .board-head{padding-bottom:8px;border-bottom:1px solid var(--line);align-items:end}
  .board-head .label,.board-head .count{font-size:10px;letter-spacing:.16em;color:var(--muted)}
  .board-head .track{display:flex}
  .col{flex:1;display:flex;flex-direction:column;align-items:center;gap:2px;font-size:11px}
  .col em{font-style:normal;font-size:9px;color:var(--muted);letter-spacing:.06em}

  .row{border-bottom:1px solid var(--line);cursor:pointer}
  .row summary{display:grid;grid-template-columns:190px 1fr 44px;align-items:center;
    gap:14px;padding:9px 0;list-style:none;cursor:pointer}
  .row summary::-webkit-details-marker{display:none}
  .row:hover{background:var(--hi)}
  .row[open]{background:var(--hi)}
  .row .label{font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .row .count{font-size:13px;color:var(--muted);text-align:right;
    font-variant-numeric:tabular-nums}
  .row[data-coverage="5"] .count,.row[data-coverage="6"] .count,
  .row[data-coverage="7"] .count,.row[data-coverage="8"] .count,
  .row[data-coverage="9"] .count,.row[data-coverage="10"] .count,
  .row[data-coverage="11"] .count,.row[data-coverage="12"] .count{color:var(--accent)}

  .track{display:flex;align-items:center;height:18px}
  .cell{flex:1;display:flex;align-items:center;justify-content:center;position:relative;height:100%}
  /* 相邻的点用细线连起来：线的长度就是这件事跨了多远 */
  .cell.linked::before{content:"";position:absolute;left:-50%;right:50%;top:50%;height:1px;
    background:var(--line)}
  .dot{width:var(--s);height:var(--s);border-radius:50%;background:var(--ink);position:relative;z-index:1;
    transition:transform .16s ease, background .16s ease}
  .row:hover .dot{background:var(--accent)}
  .row[open] .dot{background:var(--accent)}

  .detail{list-style:none;margin:0;padding:2px 0 16px;display:grid;
    grid-template-columns:repeat(2,minmax(0,1fr));gap:2px 34px}
  @media (max-width:760px){.detail{grid-template-columns:1fr}}
  .detail li{padding:7px 0;border-top:1px solid color-mix(in srgb, var(--line) 60%, transparent)}
  .detail a{display:grid;grid-template-columns:20px 1fr;gap:8px;text-decoration:none;color:inherit}
  .detail a:hover .d-title{color:var(--accent)}
  .d-static{display:grid;grid-template-columns:20px 1fr;gap:8px}
  .d-flag{font-size:11px;line-height:1.6}
  .d-title{font-size:12.5px;line-height:1.45}
  .d-src{grid-column:2;font-size:10px;color:var(--muted);margin-top:2px}

  /* ---- 缺口 ---- */
  .gap{margin:36px 0 0;padding:18px 0 0;border-top:2px solid var(--ink)}
  .gap-k{font-size:11px;letter-spacing:.14em;color:var(--accent);margin:0 0 10px}
  .gap-list{display:flex;flex-wrap:wrap;gap:6px 18px;margin:0;font-size:13px}
  .gap-list span{white-space:nowrap}
  .gap-note{font-size:11px;color:var(--muted);margin:12px 0 0}

  footer{margin-top:44px;padding-top:16px;border-top:1px solid var(--line);
    font-size:11px;color:var(--muted)}
  footer p{margin:0 0 6px}
  footer a{color:var(--muted)}

  @media (max-width:760px){
    .board-head,.row summary{grid-template-columns:110px 1fr 30px;gap:8px}
    .row .label{font-size:12px}
    .col em{display:none}
    .col{font-size:10px}
  }
`;

const JS = `
(function () {
  // 一次只展开一行，避免整页被撑散
  var rows = [].slice.call(document.querySelectorAll('.row'));
  rows.forEach(function (row) {
    row.addEventListener('toggle', function () {
      if (!row.open) return;
      rows.forEach(function (other) { if (other !== row) other.open = false; });
    });
  });
})();
`;

async function main() {
  const snapshot = JSON.parse(await readFile(path.join(ROOT, 'data/latest.json'), 'utf8'));
  const html = renderPage(snapshot);
  const out = path.join(ROOT, 'docs/mockup-d.html');
  await writeFile(out, html, 'utf8');
  console.log(`已写出 docs/mockup-d.html（${Math.round(html.length / 1024)} KB）`);
}

main().catch((error) => {
  console.error('生成失败：', error);
  process.exit(1);
});