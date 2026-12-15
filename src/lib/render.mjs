/**
 * 页面渲染入口与事件档案。
 * 首页已拆到 home.mjs；通用转义与时间工具在 render-utils.mjs。
 */

import { SITE_NAME, headMeta } from './site.mjs';
import { escapeHtml, flagEmoji, formatSlot, jsJson } from './render-utils.mjs';
import { renderHtml } from './home.mjs';

export { escapeHtml, flagEmoji, formatSlot, renderHtml };

const BANNED_WORDS = ['沉默', '封锁', '审查'];

// ---------------------------------------------------------------- 事件档案

/**
 * 事件档案页：一页承载全部事件，按 ?e=<eventId> 渲染。
 *
 * 不做「每事件一页」：一次快照一百多个簇，每天两百多个文件，
 * 仓库会被撑爆。做成一页查表更实在。
 */
export function renderEventHtml(snapshot) {
  const events = {};
  for (const country of snapshot.countries) {
    for (const item of country.items) {
      if (!events[item.eventId]) events[item.eventId] = { entries: [], days: 1 };
      const event = events[item.eventId];
      event.entries.push({
        code: country.code,
        name: country.name,
        title: item.titleOriginal,
        lang: item.lang,
        publisher: item.publisher,
        url: item.linkDecoded && /^https?:\/\//.test(item.url || '') ? item.url : null,
        publishedAt: item.publishedAt,
        rank: item.rank,
        summary: item.summary || null,
      });
      event.days = Math.max(event.days, item.consecutiveDays || 1);
    }
  }

  const validCountries = snapshot.countries
    .filter((country) => (country.status?.itemsFetched ?? country.items.length) >= 10)
    .map((country) => ({ code: country.code, name: country.name }));

  const out = {};
  for (const [id, event] of Object.entries(events)) {
    const reporting = [...new Set(event.entries.map((entry) => entry.code))];
    const byCountry = new Map();
    for (const entry of event.entries) {
      const previous = byCountry.get(entry.code);
      if (!previous || entry.rank < previous.rank) byCountry.set(entry.code, entry);
    }
    out[id] = {
      entries: [...byCountry.values()].sort((a, b) => a.rank - b.rank),
      days: event.days,
      missing: validCountries.filter((country) => !reporting.includes(country.code)),
      totalValid: validCountries.length,
    };
  }

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${headMeta({
  title: `事件档案 · ${SITE_NAME}`,
  description: '同一件事在各国被报道时的原始标题与来源，按国家排开；样本里没出现的国家单独列出。',
  themeColor: '#171c3f',
})}
<style>${EVENT_CSS}</style>
</head>
<body>
<div class="app">
  <header class="bar">
    <a class="brand" href="index.html"><span class="brand-symbol" aria-hidden="true"><i></i><i></i><i></i></span><span>世界头条切片</span></a>
    <span class="archive-label">事件档案</span>
    <a class="back" href="index.html">← 返回首页</a>
    <span class="meta">${escapeHtml(formatSlot(snapshot.generatedAt, true))} 北京</span>
    <a class="lnk" href="about.html">方法</a>
    <a class="lnk" href="status.html">状态</a>
  </header>
  <main><div id="root"><p class="loading">需要启用脚本才能查看事件档案。</p></div></main>
</div>
<script>
var EVENTS = ${jsJson(out)};
${EVENT_JS}
</script>
</body>
</html>`;
}

export function findBannedWords(html) {
  return BANNED_WORDS.filter((word) => String(html).includes(word));
}

const EVENT_CSS = `
  :root{--rail:#171c3f;--blue:#293dbb;--paper:#f3f0e7;--ink:#11131a;--acid:#dafa64;--orange:#ff6545;--muted:#565a63;--rule:#aaa79e;--white:#f7f5ec;--sans:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",Arial,sans-serif;--mono:ui-monospace,"SFMono-Regular",Consolas,monospace}
  *{box-sizing:border-box}html{background:var(--rail)}body{margin:0;background:var(--paper);color:var(--ink);line-height:1.6;font-family:var(--sans);-webkit-font-smoothing:antialiased}
  a{color:inherit}button,input{font:inherit}a:focus-visible,input:focus-visible{outline:3px solid var(--orange);outline-offset:3px}
  .app{min-height:100dvh;display:flex;flex-direction:column}.bar{min-height:62px;padding:0 22px;display:flex;align-items:center;gap:22px;background:var(--rail);color:var(--white);border-bottom:1px solid rgba(247,245,236,.25)}
  .brand{display:flex;align-items:center;gap:11px;text-decoration:none;font-size:15px;font-weight:800;white-space:nowrap}.brand-symbol{width:27px;height:22px;display:flex;gap:3px;transform:skewY(-7deg)}.brand-symbol i{width:7px;border:2px solid var(--acid)}.brand-symbol i:nth-child(2){background:var(--acid);transform:translateY(-3px)}
  .archive-label{padding-left:20px;border-left:1px solid rgba(247,245,236,.3);font-size:12px;color:#c3c8e2}.back{margin-left:auto;color:var(--acid);text-decoration:none;font-size:11px;font-weight:700}.meta{font-family:var(--mono);font-size:9px;color:#c3c8e2;white-space:nowrap}.lnk{font-size:11px;color:#c3c8e2;text-decoration:none}.lnk:hover,.back:hover{text-decoration:underline}
  main{flex:1}.wrap{width:min(1080px,100%);margin:0 auto;padding:42px 28px 80px}.loading{padding:40px 28px;color:var(--muted)}
  .kicker{margin:0 0 14px;font-family:var(--mono);font-size:11px;font-weight:750;color:var(--blue);letter-spacing:.06em}
  h1{max-width:920px;margin:0;font-size:clamp(30px,4.2vw,52px);font-weight:820;line-height:1.16;letter-spacing:-.04em}.sub{max-width:760px;margin:18px 0 28px;color:var(--muted);font-size:13px;line-height:1.75}
  .facts{display:grid;grid-template-columns:repeat(3,1fr);margin:28px 0 0;border:2px solid var(--ink)}.fact{padding:16px 18px}.fact+.fact{border-left:1px solid var(--ink)}.fact b{display:block;font-family:var(--mono);font-size:30px;line-height:1;font-weight:850}.fact span{display:block;margin-top:8px;font-size:10px;color:var(--muted)}
  .event-tools{display:flex;align-items:flex-end;gap:16px;margin:30px 0 0;padding-bottom:12px;border-bottom:2px solid var(--ink)}.event-search{display:flex;align-items:center;gap:10px;width:min(420px,100%);font-size:11px;font-weight:750;white-space:nowrap}.event-search input{width:100%;min-width:0;padding:8px 0;border:0;border-bottom:1px solid var(--ink);outline:0;background:transparent;color:var(--ink);font-size:13px}.event-search input:focus{border-bottom:3px solid var(--blue);margin-bottom:-2px}.event-count{margin-left:auto;font-family:var(--mono);font-size:10px;color:var(--muted);white-space:nowrap}
  .section-title{margin:30px 0 8px;font-family:var(--mono);font-size:10px;font-weight:750;color:var(--blue);letter-spacing:.05em}.list{list-style:none;margin:0;padding:0}.entry{position:relative;padding:23px 0 21px;border-bottom:1px solid var(--rule)}
  .e-head{display:flex;align-items:center;gap:10px;font-size:11px;color:var(--muted)}.e-head b{color:var(--ink);font-size:14px;font-weight:800}.entry-code{display:inline-grid;place-items:center;min-width:30px;height:20px;padding:0 4px;background:var(--blue);color:var(--white);font-family:var(--mono);font-size:9px;font-weight:700}
  .e-title{display:block;margin:10px 0 9px;font-size:clamp(18px,2.2vw,25px);font-weight:720;line-height:1.38;letter-spacing:-.015em;text-decoration:none;text-decoration-thickness:1px;text-underline-offset:4px}a.e-title:hover{color:var(--blue);text-decoration:underline}
  .e-sum{max-width:780px;margin:8px 0;color:var(--muted);font-size:13px;line-height:1.7}.e-src{font-family:var(--mono);font-size:9px;color:var(--muted)}.e-src a{color:var(--blue);text-decoration:none;border-bottom:1px solid currentColor}
  .missing{display:flex;flex-wrap:wrap;gap:7px}.missing span{padding:5px 8px;border:1px solid var(--ink);font-family:var(--mono);font-size:10px}.note{margin:18px 0 0;padding-left:12px;border-left:3px solid var(--acid);color:var(--muted);font-size:11px;line-height:1.75}
  .index{margin-top:26px;border-top:2px solid var(--ink)}.index a{display:grid;grid-template-columns:60px minmax(0,1fr) 20px;gap:14px;align-items:start;padding:18px 0;border-bottom:1px solid var(--rule);text-decoration:none}.index a:hover{color:var(--blue)}.index-count{font-family:var(--mono);font-size:11px;color:var(--blue);font-weight:750}.index-title{font-size:17px;font-weight:650;line-height:1.45}.index-arrow{font-size:15px}
  .event-empty{padding:35px 0;color:var(--muted);font-size:13px}
  @media(max-width:700px){.bar{padding:0 15px;gap:13px}.archive-label,.meta{display:none}.brand{font-size:13px}.back{font-size:10px}.wrap{padding:28px 17px 60px}h1{font-size:32px}.sub{font-size:12px}.facts{grid-template-columns:repeat(3,1fr)}.fact{padding:13px 10px}.fact b{font-size:25px}.fact span{font-size:8px}.event-tools{align-items:center;gap:10px}.event-search{display:block;font-size:9px}.event-search input{margin-top:5px}.e-title{font-size:20px}.index a{grid-template-columns:44px minmax(0,1fr) 14px;gap:9px}.index-title{font-size:15px}}
  @media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important;transition:none!important}}
`;

const EVENT_JS = `
(function () {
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
  function when(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d)) return '';
    return new Intl.DateTimeFormat('zh-CN', {
      month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
    }).format(d);
  }
  function bindFilter(inputId, itemSelector, countId) {
    var input = document.getElementById(inputId);
    var count = document.getElementById(countId);
    if (!input) return;
    input.addEventListener('input', function () {
      var query = String(input.value || '').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
      var visible = 0;
      document.querySelectorAll(itemSelector).forEach(function (el) {
        var show = !query || String(el.dataset.search || el.textContent).toLocaleLowerCase().indexOf(query) !== -1;
        el.hidden = !show;
        if (show) visible += 1;
      });
      if (count) count.textContent = visible + ' 个结果';
    });
  }

  var root = document.getElementById('root');
  var id = new URLSearchParams(location.search).get('e');

  if (!id || !EVENTS[id]) {
    var keys = Object.keys(EVENTS).sort(function (a, b) {
      return EVENTS[b].entries.length - EVENTS[a].entries.length;
    });
    var html = '<div class="wrap"><p class="kicker">事件档案</p><h1>同一事件，不同写法。</h1>';
    html += '<p class="sub">共 ' + keys.length + ' 个事件。选择一条，核对它在各国被报道时的原始标题与来源。</p>';
    html += '<div class="event-tools"><label class="event-search">搜索事件<input id="index-filter" type="search" placeholder="输入标题关键词"></label><span class="event-count" id="index-visible">' + Math.min(keys.length, 60) + ' 个结果</span></div>';
    html += '<div class="index">' + keys.slice(0, 60).map(function (key) {
      var ev = EVENTS[key];
      var label = ev.entries[0] ? ev.entries[0].title : key;
      return '<a href="?e=' + encodeURIComponent(key) + '" data-search="' + esc(String(label).toLocaleLowerCase()) + '"><span class="index-count">' + ev.entries.length + ' 国</span><span class="index-title">' + esc(label) + '</span><span class="index-arrow">↗</span></a>';
    }).join('') + '</div></div>';
    root.innerHTML = html;
    bindFilter('index-filter', '.index a', 'index-visible');
    return;
  }

  var ev = EVENTS[id];
  var top = ev.entries[0];
  var html = '<div class="wrap">';
  html += '<p class="kicker">同一件事 · ' + ev.entries.length + ' 国在报</p>';
  html += '<h1>' + esc(top.title) + '</h1>';
  html += '<p class="sub">以下是这件事在各国被报道时的原始标题与来源。标题由各家媒体拟定，不代表本站立场。</p>';
  html += '<div class="facts">';
  html += '<div class="fact"><b>' + ev.entries.length + '</b><span>国家在报</span></div>';
  html += '<div class="fact"><b>' + ev.totalValid + '</b><span>有效样本国</span></div>';
  html += '<div class="fact"><b>' + ev.days + '</b><span>连续天数</span></div>';
  html += '</div>';
  html += '<p class="section-title">各国怎么报</p>';
  html += '<div class="event-tools"><label class="event-search">筛选国家或来源<input id="entry-filter" type="search" placeholder="例如：德国 / Reuters"></label><span class="event-count" id="entry-visible">' + ev.entries.length + ' 个结果</span></div>';
  html += '<ul class="list">';
  ev.entries.forEach(function (entry) {
    var searchText = [entry.code, entry.name, entry.publisher, entry.title].join(' ').toLocaleLowerCase();
    html += '<li class="entry" data-search="' + esc(searchText) + '">';
    html += '<div class="e-head"><span class="entry-code">' + esc(entry.code) + '</span><b>' + esc(entry.name) + '</b><span>本国第 ' + entry.rank + ' 条</span></div>';
    html += entry.url
      ? '<a class="e-title" href="' + esc(entry.url) + '" target="_blank" rel="noopener noreferrer">' + esc(entry.title) + '</a>'
      : '<span class="e-title">' + esc(entry.title) + '</span>';
    if (entry.summary) html += '<p class="e-sum">' + esc(entry.summary) + '</p>';
    html += '<div class="e-src">' + esc(entry.publisher || '') +
      (entry.url ? ' · <a href="' + esc(entry.url) + '" target="_blank" rel="noopener noreferrer">读原文</a>' : ' · 未取到原文链接') +
      (entry.publishedAt ? ' · ' + when(entry.publishedAt) : '') + '</div>';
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
  html += '<p class="note">本站只展示标题、机器摘要与来源链接，不转载正文；摘要由机器生成，可能不准确，原文以链接为准。</p>';
  html += '</div>';
  root.innerHTML = html;
  bindFilter('entry-filter', '.entry', 'entry-visible');
  document.title = top.title.slice(0, 40) + ' · 事件档案';
})();
`;
