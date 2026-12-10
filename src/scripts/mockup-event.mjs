#!/usr/bin/env node
/**
 * 事件档案页（设计稿）。
 *
 *   node src/scripts/mockup-event.mjs   → docs/mockup-event.html
 *
 * 一个静态页面，按 ?e=<eventId> 渲染对应事件：
 * 这件事在哪些国家出现、分别是哪家媒体、什么措辞、什么时候发，谁没报。
 *
 * 为什么不做「每事件一页」：一次快照有 160 多个事件簇，
 * 每个都生成一个 HTML，仓库每天涨几百个文件。做成一页、查表渲染更实在。
 *
 * 正文是没有的——只展示标题与来源，阅读原文请点外链。
 */

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

const TOPIC_ZH = {
  conflict: '冲突与安全', politics: '政治与治理', economy: '经济与市场', tech: '科技与 AI',
  climate: '气候与能源', society: '社会与民生', health: '健康与医疗', migration: '移民与边境',
  justice: '司法与犯罪', sports: '体育与文化', other: '其他',
};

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

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/** 事件 → 各国标题 + 谁没报。 */
function buildEvents(snapshot) {
  const events = new Map();

  for (const country of snapshot.countries) {
    for (const item of country.items) {
      if (!events.has(item.eventId)) {
        events.set(item.eventId, { id: item.eventId, entries: [], days: 1, topics: {} });
      }
      const event = events.get(item.eventId);
      event.entries.push({
        code: country.code,
        name: country.name,
        title: item.titleOriginal,
        lang: item.lang,
        publisher: item.publisher,
        url: item.linkDecoded ? item.url : null,
        publishedAt: item.publishedAt,
        rank: item.rank,
        consensus: item.consensusCount,
        summary: item.summary || null,
      });
      event.days = Math.max(event.days, item.consecutiveDays || 1);
      if (item.topic) event.topics[item.topic] = (event.topics[item.topic] || 0) + 1;
    }
  }

  const validCountries = snapshot.countries
    .filter((country) => (country.status?.itemsFetched ?? country.items.length) >= 10)
    .map((country) => ({ code: country.code, name: country.name }));

  const out = {};
  for (const [id, event] of events) {
    const reporting = [...new Set(event.entries.map((entry) => entry.code))];
    const missing = validCountries.filter((country) => !reporting.includes(country.code));
    const topic = Object.entries(event.topics).sort((a, b) => b[1] - a[1])[0];

    // 各国只保留排名最靠前的一条，避免同一国重复占位
    const byCountry = new Map();
    for (const entry of event.entries) {
      const previous = byCountry.get(entry.code);
      if (!previous || entry.rank < previous.rank) byCountry.set(entry.code, entry);
    }

    out[id] = {
      id,
      days: event.days,
      topic: topic ? topic[0] : null,
      entries: [...byCountry.values()].sort((a, b) => a.rank - b.rank),
      missing,
      totalValid: validCountries.length,
    };
  }
  return out;
}

function renderPage(snapshot, events) {
  const generated = snapshot.generatedAt;

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>事件档案 · 世界头条切片</title>
<style>${CSS}</style>
</head>
<body>
<div class="app">
  <header class="bar">
    <a class="back" href="mockup-f.html">← 回到头条</a>
    <span class="brand">事件档案</span>
    <span class="meta">${esc(generated.slice(0, 16).replace('T', ' '))} UTC 快照</span>
  </header>

  <main id="root">
    <section class="empty" id="empty">
      <h1>选一条新闻看详情</h1>
      <p>这个页面通过 <code>?e=&lt;eventId&gt;</code> 打开某个事件在各国分别怎么被报道。</p>
      <div class="index" id="index"></div>
    </section>
  </main>
</div>

<script>
var EVENTS = ${JSON.stringify(events)};
var TOPIC_ZH = ${JSON.stringify(TOPIC_ZH)};
${JS}
</script>
</body>
</html>`;
}

const CSS = `
  :root{
    --bg:#05060A; --ink:#EDEAE4; --muted:#79808C; --line:rgba(255,255,255,.08);
    --accent:#E8562F; --amber:#F2A03D;
  }
  *{box-sizing:border-box}
  html,body{height:100%;margin:0}
  body{background:var(--bg);color:var(--ink);line-height:1.6;
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans SC","Microsoft YaHei",system-ui,sans-serif;
    -webkit-font-smoothing:antialiased}
  .app{height:100%;display:flex;flex-direction:column}

  .bar{display:flex;align-items:center;gap:20px;padding:16px 30px;
    border-bottom:1px solid var(--line);flex:0 0 auto}
  .back{color:var(--muted);text-decoration:none;font-size:12px;letter-spacing:.08em}
  .back:hover{color:var(--accent)}
  .brand{font-size:12px;letter-spacing:.24em;opacity:.8}
  .meta{margin-left:auto;font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}

  main{flex:1 1 auto;overflow-y:auto;padding:40px 30px 80px}
  .wrap{max-width:860px;margin:0 auto}

  .empty h1{font-size:26px;margin:0 0 10px;font-weight:600}
  .empty p{color:var(--muted);font-size:13px;margin:0 0 24px}
  .empty code{background:rgba(255,255,255,.06);padding:2px 6px;border-radius:4px;font-size:12px}
  .index{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 30px}
  @media (max-width:700px){.index{grid-template-columns:1fr}}
  .index a{display:block;padding:10px 0;border-top:1px solid var(--line);
    color:var(--muted);text-decoration:none;font-size:12.5px;
    overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .index a:hover{color:var(--accent)}

  .kicker{font-size:11px;letter-spacing:.22em;color:var(--accent);margin:0 0 14px}
  h1{font-size:clamp(22px,3.4vw,34px);line-height:1.28;letter-spacing:-.02em;
    margin:0 0 6px;font-weight:600}
  .sub{font-size:13px;color:var(--muted);margin:0 0 26px}

  .facts{display:flex;gap:26px;flex-wrap:wrap;padding:16px 0;margin-bottom:8px;
    border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
  .fact b{display:block;font-size:20px;font-weight:600;font-variant-numeric:tabular-nums}
  .fact span{font-size:10.5px;letter-spacing:.14em;color:var(--muted)}

  .section-title{font-size:11px;letter-spacing:.18em;color:var(--muted);
    margin:32px 0 10px}

  .list{list-style:none;margin:0;padding:0}
  .entry{padding:14px 0;border-bottom:1px solid rgba(255,255,255,.055)}
  .e-head{display:flex;align-items:baseline;gap:8px;font-size:11px;color:var(--muted)}
  .e-head b{color:var(--ink);font-weight:500;font-size:12px}
  .e-title{display:block;font-size:14px;line-height:1.55;margin:4px 0 5px;color:var(--ink)}
  a.e-title:hover{color:var(--accent);text-decoration:none}
  .e-sum{font-size:12.5px;line-height:1.65;color:rgba(237,234,228,.78);margin:2px 0 6px}
  .e-src{font-size:10.5px;color:var(--muted)}
  .e-src a{color:var(--amber);text-decoration:none}
  .e-src a:hover{text-decoration:underline}

  .missing{display:flex;flex-wrap:wrap;gap:8px 18px;font-size:12.5px;color:var(--muted)}
  .missing span{white-space:nowrap}
  .note{font-size:11px;color:var(--muted);margin-top:12px;line-height:1.6}

  @media (prefers-reduced-motion:reduce){*{transition:none !important}}
`;

const JS = `
(function () {
  var id = new URLSearchParams(location.search).get('e');
  var root = document.getElementById('root');

  if (!id || !EVENTS[id]) {
    var index = document.getElementById('index');
    var keys = Object.keys(EVENTS).sort(function (a, b) {
      return EVENTS[b].entries.length - EVENTS[a].entries.length;
    });
    index.innerHTML = keys.slice(0, 40).map(function (key) {
      var ev = EVENTS[key];
      var label = ev.entries[0] ? ev.entries[0].title : key;
      return '<a href="?e=' + encodeURIComponent(key) + '">' +
        ev.entries.length + ' 国 · ' + label.replace(/[<>&"]/g, '') + '</a>';
    }).join('');
    return;
  }

  var ev = EVENTS[id];
  var top = ev.entries[0];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function flag(code) {
    if (!/^[A-Z]{2}$/.test(code)) return '🏳️';
    return String.fromCodePoint.apply(null, code.split('').map(function (c) {
      return 0x1F1E6 + c.charCodeAt(0) - 65;
    }));
  }
  function time(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d)) return '';
    return new Intl.DateTimeFormat('zh-CN', {
      month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
    }).format(d);
  }

  var html = '<div class="wrap">';
  html += '<p class="kicker">同一件事 · ' + ev.entries.length + ' 国在报</p>';
  html += '<h1>' + esc(top.title) + '</h1>';
  html += '<p class="sub">以下是这件事在各国被报道时的原始标题。标题由各家媒体拟定，不代表本站立场。</p>';

  html += '<div class="facts">';
  html += '<div class="fact"><b>' + ev.entries.length + '</b><span>国家在报</span></div>';
  html += '<div class="fact"><b>' + ev.totalValid + '</b><span>有效样本国</span></div>';
  html += '<div class="fact"><b>' + ev.days + '</b><span>连续天数</span></div>';
  if (ev.topic) {
    html += '<div class="fact"><b>' + esc(TOPIC_ZH[ev.topic] || ev.topic) + '</b><span>主题</span></div>';
  }
  html += '</div>';

  html += '<p class="section-title">各国怎么报</p><ul class="list">';
  ev.entries.forEach(function (entry) {
    html += '<li class="entry">';
    html += '<div class="e-head">' + flag(entry.code) + ' <b>' + esc(entry.name) + '</b>' +
      '<span>本国第 ' + entry.rank + ' 条</span></div>';
    if (entry.url) {
      html += '<a class="e-title" href="' + esc(entry.url) + '" target="_blank" rel="noopener noreferrer">' +
        esc(entry.title) + '</a>';
    } else {
      html += '<span class="e-title">' + esc(entry.title) + '</span>';
    }
    if (entry.summary) html += '<p class="e-sum">' + esc(entry.summary) + '</p>';
    html += '<div class="e-src">' + esc(entry.publisher || '') +
      (entry.url ? ' · <a href="' + esc(entry.url) + '" target="_blank" rel="noopener noreferrer">读原文</a>' : '') +
      (entry.publishedAt ? ' · ' + time(entry.publishedAt) : '') + '</div>';
    html += '</li>';
  });
  html += '</ul>';

  if (ev.missing.length) {
    html += '<p class="section-title">没有出现这件事的样本国</p>';
    html += '<div class="missing">' + ev.missing.map(function (c) {
      return '<span>' + flag(c.code) + ' ' + esc(c.name) + '</span>';
    }).join('') + '</div>';
    html += '<p class="note">仅指这些国家的前 15 条样本里没有出现，不代表该国媒体没有报道。</p>';
  }

  html += '<p class="note">本站只展示标题、来源与时间，不转载正文；阅读全文请点各条的「读原文」，版权归原发布方。</p>';
  html += '</div>';

  root.innerHTML = html;
  document.title = top.title.slice(0, 40) + ' · 事件档案';
})();
`;

async function main() {
  const snapshot = JSON.parse(await readFile(path.join(ROOT, 'data/latest.json'), 'utf8'));
  const events = buildEvents(snapshot);
  const html = renderPage(snapshot, events);
  await writeFile(path.join(ROOT, 'docs/mockup-event.html'), html, 'utf8');
  console.log(`已写出 docs/mockup-event.html（${Math.round(html.length / 1024)} KB，${Object.keys(events).length} 个事件）`);
}

main().catch((error) => {
  console.error('生成失败：', error);
  process.exit(1);
});