/**
 * 页面渲染入口与事件档案。
 * 首页已拆到 home.mjs；通用转义与时间工具在 render-utils.mjs。
 */

import { SITE_NAME, headMeta } from './site.mjs';
import { escapeHtml, flagEmoji, formatSlot, jsJson } from './render-utils.mjs';
import { renderHtml } from './home.mjs';
import { DRAFT_CSS_TAG, DRAFT_JS_TAG } from './draft-assets.mjs';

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
  const countryOrder = new Map((snapshot.countries || []).map((country, index) => [country.code, index]));
  for (const country of snapshot.countries) {
    for (const item of country.items) {
      if (!events[item.eventId]) events[item.eventId] = { entries: [], days: 1 };
      const event = events[item.eventId];
      const primary = item.titleDisplay && item.titleDisplay !== item.titleOriginal ? item.titleDisplay : (item.lang === 'zh' ? item.titleOriginal : '');
      event.entries.push({
        code: country.code,
        name: country.name,
        title: item.titleOriginal,
        titleDisplay: item.titleDisplay || item.titleOriginal,
        zh: primary || '',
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
      entries: [...byCountry.values()].sort((a, b) => (countryOrder.get(a.code) ?? 99) - (countryOrder.get(b.code) ?? 99) || a.rank - b.rank),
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
  themeColor: '#020811',
})}
<style>${EVENT_CSS}</style>
${DRAFT_CSS_TAG}
</head>
<body>
<div class="app">
  <header class="bar">
    <a class="brand" href="index.html"><span class="brand-symbol" aria-hidden="true"><i></i><i></i><i></i></span><span>世界头条切片</span></a>
    <span class="archive-label">事件档案</span>
    <span class="meta">${escapeHtml(formatSlot(snapshot.generatedAt, true))} 北京</span>
    <nav class="bar-nav" aria-label="站点">
      <button class="lnk e-toggle" id="original-toggle" type="button" aria-pressed="false">只看中文</button>
      <a class="back" id="back-link" href="index.html">← 返回首页</a>
      <a class="lnk" href="about.html">方法</a>
      <a class="lnk" href="status.html">状态</a>
      <a class="lnk" href="about.html#credits">素材</a>
    </nav>
  </header>
  <main><div id="root"><p class="loading">需要启用脚本才能查看事件档案。</p></div></main>
</div>
<script>
var EVENTS = ${jsJson(out)};
${EVENT_JS}
</script>
${DRAFT_JS_TAG}
</body>
</html>`;
}

export function findBannedWords(html) {
  return BANNED_WORDS.filter((word) => String(html).includes(word));
}

/**
 * 首页禁用词只约束站方自写文案，不应扫描外媒/中国源标题、翻译与摘要。
 * 之前直接扫描整页 HTML：真实中文标题里出现"审查/封锁/沉默"就会让快照任务失败。
 * 这里先把快照里的动态文本（原文、译文、摘要、来源、事件标签等）从 HTML 中移除，
 * 再交给 findBannedWords，保留对模板文案的检查。
 */
export function findBannedWordsInSnapshotHtml(html, snapshot, previous = null) {
  const dynamic = new Set();
  const add = (value) => {
    if (typeof value === 'string' && value.length >= 2) dynamic.add(value);
  };
  for (const country of [...(snapshot?.countries || []), ...(previous?.countries || [])]) {
    add(country.name);
    add(country.silentEvent?.label);
    add(country.silentEvent?.labelZh);
    add(country.agendaOffset?.note);
    for (const item of country.items || []) {
      add(item.titleOriginal);
      add(item.titleDisplay);
      add(item.summary);
      add(item.publisher);
    }
  }
  add(snapshot?.topConsensus?.label);
  add(snapshot?.topConsensus?.labelZh);

  let copy = String(html ?? '');
  const pieces = new Set();
  for (const value of dynamic) {
    pieces.add(value);
    // 同一标题可能以 HTML 和安全转义的内联 JSON 两种形式出现。
    pieces.add(jsJson(value).slice(1, -1));
    const escaped = escapeHtml(value);
    if (escaped !== value) pieces.add(escaped);
  }
  for (const value of [...pieces].sort((a, b) => b.length - a.length)) {
    copy = copy.split(value).join('');
  }
  return findBannedWords(copy);
}

const EVENT_CSS = `
  :root{--night:#020811;--paper:#F3F6F8;--muted:#AAB9C8;--faint:rgba(170,185,200,.62);--signal:#8FC7FF;--sun:#E8B34B;--line:rgba(143,199,255,.16);--line-soft:rgba(255,255,255,.08);--sans:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",Arial,sans-serif;--mono:ui-monospace,"SFMono-Regular",Consolas,"Liberation Mono",monospace}
  *{box-sizing:border-box}[hidden]{display:none!important}
  html{background:var(--night)}body{margin:0;min-height:100vh;background:radial-gradient(ellipse 80% 55% at 18% 0%,rgba(24,55,96,.55),transparent 62%),radial-gradient(ellipse 60% 45% at 92% 18%,rgba(232,179,75,.08),transparent 60%),var(--night);color:var(--paper);line-height:1.6;font-family:var(--sans);-webkit-font-smoothing:antialiased}
  a{color:inherit}button,input{font:inherit}
  a:focus-visible,input:focus-visible,button:focus-visible{outline:2px solid var(--signal);outline-offset:4px}
  ::selection{background:rgba(143,199,255,.22);color:var(--paper)}
  .app{min-height:100dvh;display:flex;flex-direction:column}
  .bar{position:sticky;top:0;z-index:5;min-height:66px;padding:0 clamp(18px,3.4vw,44px);display:flex;align-items:center;gap:18px;background:rgba(2,8,17,.88);backdrop-filter:blur(14px);color:var(--paper);border-bottom:1px solid var(--line)}
  .brand{display:flex;align-items:center;gap:11px;text-decoration:none;font-size:15px;font-weight:650;letter-spacing:.01em;white-space:nowrap}.brand:hover{color:var(--signal)}
  .brand-symbol{width:27px;height:22px;display:flex;gap:3px;transform:skewY(-7deg)}.brand-symbol i{width:7px;border:2px solid var(--signal)}.brand-symbol i:nth-child(2){background:var(--sun);border-color:var(--sun);transform:translateY(-3px)}
  .archive-label{padding-left:18px;border-left:1px solid var(--line);font-size:11px;letter-spacing:.14em;color:var(--faint)}
  .meta{margin-left:auto;font-family:var(--mono);font-size:10px;letter-spacing:.03em;color:var(--faint);white-space:nowrap}
  .bar-nav{display:flex;align-items:center;gap:18px;font-size:12px}.back{color:var(--signal);text-decoration:none;font-weight:650}.lnk{color:var(--muted);text-decoration:none}.lnk:hover,.back:hover{color:var(--paper)}
  main{flex:1}
  .wrap{width:min(1120px,100%);margin:0 auto;padding:clamp(42px,6vw,84px) clamp(20px,4vw,48px) 96px}
  .loading{padding:48px 28px;color:var(--muted)}
  .kicker{margin:0 0 18px;font-family:var(--mono);font-size:10px;font-weight:650;color:var(--sun);letter-spacing:.16em}
  h1{max-width:980px;margin:0;font-size:clamp(34px,5.2vw,68px);font-weight:560;line-height:1.1;letter-spacing:-.045em;text-wrap:pretty}
  .sub{max-width:760px;margin:22px 0 36px;color:var(--muted);font-size:14px;line-height:1.8}
  .facts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin:32px 0 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
  .fact{padding:20px 20px 22px}.fact:first-child{padding-left:0}.fact+.fact{border-left:1px solid var(--line-soft);padding-left:24px}.fact b{display:block;font-family:var(--mono);font-size:32px;line-height:1;font-weight:600;color:var(--sun)}.fact span{display:block;margin-top:10px;font-size:10px;letter-spacing:.12em;color:var(--faint)}
  .event-tools{display:flex;align-items:flex-end;gap:16px;margin:36px 0 0;padding-bottom:14px;border-bottom:1px solid var(--line)}
  .event-search{display:flex;flex-direction:column;gap:6px;width:min(460px,100%);font-size:10px;letter-spacing:.1em;color:var(--faint);white-space:nowrap}
  .event-search input{width:100%;min-width:0;padding:8px 0;border:0;border-bottom:1px solid rgba(143,199,255,.28);outline:0;background:transparent;color:var(--paper);font-size:13px;letter-spacing:0}
  .event-search input::placeholder{color:rgba(170,185,200,.42)}.event-search input:focus{border-bottom-color:var(--signal)}
  .event-count{margin-left:auto;font-family:var(--mono);font-size:10px;letter-spacing:.04em;color:var(--faint);white-space:nowrap}
  .section-title{margin:38px 0 12px;font-family:var(--mono);font-size:10px;font-weight:650;color:var(--signal);letter-spacing:.14em}
  .list{list-style:none;margin:0;padding:0}
  .entry{position:relative;padding:26px 0 24px;border-bottom:1px solid var(--line-soft);transition:padding-left .25s ease,border-color .25s ease}.entry:hover{border-color:rgba(143,199,255,.24)}
  .e-head{display:flex;align-items:center;gap:10px;font-size:11px;color:var(--faint)}.e-head b{color:var(--paper);font-size:13px;font-weight:600}
  .entry-code{display:inline-grid;place-items:center;min-width:32px;height:20px;padding:0 5px;border:1px solid rgba(143,199,255,.32);color:var(--signal);font-family:var(--mono);font-size:9px;letter-spacing:.06em}
  .e-title{display:block;margin:12px 0 10px;font-size:clamp(19px,2.2vw,27px);font-weight:520;line-height:1.4;letter-spacing:-.015em;text-decoration:none;text-decoration-thickness:1px;text-underline-offset:5px;text-wrap:pretty}
  a.e-title:hover{color:var(--signal);text-decoration:underline}
  .e-sum{max-width:820px;margin:10px 0;color:var(--muted);font-size:13px;line-height:1.75}
  .e-src{font-family:var(--mono);font-size:9px;letter-spacing:.02em;color:var(--faint)}.e-src a{color:var(--signal);text-decoration:none;border-bottom:1px solid rgba(143,199,255,.4)}.e-src a:hover{color:var(--paper)}
  .missing{display:flex;flex-wrap:wrap;gap:8px}.missing span{padding:6px 10px;border:1px solid var(--line);font-family:var(--mono);font-size:10px;color:var(--paper)}
  .note{margin:22px 0 0;padding-left:14px;border-left:2px solid var(--sun);color:var(--faint);font-size:11px;line-height:1.8}
  .index{margin-top:28px;border-top:1px solid var(--line)}.index a{display:grid;grid-template-columns:68px minmax(0,1fr) 24px;gap:16px;align-items:start;padding:19px 0;border-bottom:1px solid var(--line-soft);text-decoration:none;color:var(--paper);transition:padding-left .25s ease,color .25s ease}.index a:hover{padding-left:6px;color:var(--signal)}
  .index-count{font-family:var(--mono);font-size:10px;color:var(--sun);font-weight:600;letter-spacing:.04em}.index-title{font-size:18px;font-weight:500;line-height:1.45;letter-spacing:-.01em}.index-arrow{font-size:14px;color:var(--faint)}
  .event-empty{padding:40px 0;color:var(--muted);font-size:13px}
  @media(max-width:700px){.bar{padding:0 16px;gap:12px;min-height:60px}.archive-label,.meta{display:none}.brand{font-size:13px}.bar-nav{gap:12px;margin-left:auto}.back{font-size:11px}.lnk{font-size:10px}.wrap{padding:30px 18px 64px}h1{font-size:34px}.sub{font-size:12px;margin:16px 0 26px}.facts{grid-template-columns:repeat(3,minmax(0,1fr))}.fact{padding:14px 8px}.fact:first-child{padding-left:0}.fact+.fact{padding-left:12px}.fact b{font-size:24px}.fact span{font-size:8px;letter-spacing:.05em}.event-tools{align-items:center;gap:10px}.event-tools,.event-search{width:auto}.event-search{flex:1}.event-search input{font-size:12px}.e-title{font-size:20px}.index a{grid-template-columns:48px minmax(0,1fr) 14px;gap:9px;padding:15px 0}.index-title{font-size:15px}}
  @media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important;transition:none!important;animation:none!important}}
  .e-toggle{border:0;background:none;padding:0;cursor:pointer;font:inherit}
  .e-original-title{margin-top:-12px;font-family:var(--serif);color:var(--muted)}
  .e-original{margin:4px 0 0;color:rgba(170,185,200,.64);font-size:12.5px;line-height:1.6;overflow-wrap:anywhere}
  .e-zh{margin:6px 0 0;color:rgba(210,222,236,.82);font-family:var(--serif);font-size:13.5px;line-height:1.65;overflow-wrap:anywhere}
  body.hide-original .e-title{display:none!important}
  body.hide-original .entry.no-zh .e-title,
  body.hide-original .entry.is-zh .e-title{display:block!important}
  body.hide-original .e-zh{color:var(--paper)}
  .e-title{font-family:var(--serif)}
  body.hide-original .e-original,body.hide-original .e-original-title{display:none!important}
  a.e-title:hover{color:var(--signal);text-decoration:underline}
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
  var searchParams = new URLSearchParams(location.search);
  var backLink = document.getElementById('back-link');
  var backCode = searchParams.get('back');
  if (backLink && backCode) {
    var backRank = searchParams.get('rank') || '';
    backLink.textContent = '← 返回摘要';
    backLink.href = 'index.html?summary=' + encodeURIComponent(backCode)
      + (backRank ? '&rank=' + encodeURIComponent(backRank) : '')
      + '#' + encodeURIComponent(backCode);
  }
  var id = searchParams.get('e');

  if (!id || !EVENTS[id]) {
    var keys = Object.keys(EVENTS).sort(function (a, b) {
      return EVENTS[b].entries.length - EVENTS[a].entries.length;
    });
    var html = '<div class="wrap"><p class="kicker">事件档案</p><h1>同一事件，不同写法。</h1>';
    html += '<p class="sub">共 ' + keys.length + ' 个事件。选择一条，核对它在各国被报道时的原始标题与来源。</p>';
    html += '<div class="event-tools"><label class="event-search">搜索事件<input id="index-filter" type="search" placeholder="输入标题关键词"></label><span class="event-count" id="index-visible">' + Math.min(keys.length, 60) + ' 个结果</span></div>';
    html += '<div class="index">' + keys.slice(0, 60).map(function (key) {
      var ev = EVENTS[key];
      var zhEntry = ev.entries.find(function (e) { return e.zh; });
      var label = zhEntry ? zhEntry.zh : (ev.entries[0] ? ev.entries[0].title : key);
      return '<a href="?e=' + encodeURIComponent(key) + '" data-search="' + esc(String(label).toLocaleLowerCase()) + '"><span class="index-count">' + ev.entries.length + ' 国</span><span class="index-title">' + esc(label) + '</span><span class="index-arrow">↗</span></a>';
    }).join('') + '</div></div>';
    root.innerHTML = html;
    bindFilter('index-filter', '.index a', 'index-visible');
    return;
  }

  var ev = EVENTS[id];
  var top = ev.entries[0];
  var zhTop = ev.entries.find(function (e) { return e.zh; });
  var mainTitle = zhTop ? zhTop.zh : top.title;
  var originalMain = zhTop && zhTop.title !== zhTop.zh ? zhTop.title : '';
  var html = '<div class="wrap">';
  html += '<p class="kicker">同一件事 · ' + ev.entries.length + ' 国在报</p>';
  html += '<h1>' + esc(mainTitle) + '</h1>';
  if (originalMain) html += '<p class="sub e-original-title" lang="und">' + esc(originalMain) + '</p>';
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
    var searchText = [entry.code, entry.name, entry.publisher, entry.title, entry.titleDisplay, entry.zh].join(' ').toLocaleLowerCase();
    // 各国原文优先；共同中文译文作为副标题，便于比较“同一件事各国怎么报”
    var entryPrimary = entry.title;
    var entryZh = entry.zh && entry.zh !== entry.title ? entry.zh : '';
    var isZhSource = /^zh/i.test(entry.lang || '');
    var hideOriginalSafe = isZhSource || !entryZh;
    html += '<li class="entry' + (hideOriginalSafe ? ' no-zh' : '') + (isZhSource ? ' is-zh' : '') + '" data-search="' + esc(searchText) + '">';
    html += '<div class="e-head"><span class="entry-code">' + esc(entry.code) + '</span><b>' + esc(entry.name) + '</b><span>本国第 ' + entry.rank + ' 条</span></div>';
    html += entry.url
      ? '<a class="e-title" href="' + esc(entry.url) + '" target="_blank" rel="noopener noreferrer" lang="' + esc(entry.lang || 'und') + '">' + esc(entryPrimary) + '</a>'
      : '<span class="e-title" lang="' + esc(entry.lang || 'und') + '">' + esc(entryPrimary) + '</span>';
    if (entryZh) html += '<p class="e-zh" lang="zh-CN">' + esc(entryZh) + '</p>';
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
  document.title = mainTitle.slice(0, 40) + ' · 事件档案';
  var originalToggle = document.getElementById('original-toggle');
  if (originalToggle) originalToggle.addEventListener('click', function () {
    document.body.classList.toggle('hide-original');
    var on = document.body.classList.contains('hide-original');
    originalToggle.textContent = on ? '显示原文' : '只看中文';
    originalToggle.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
})();
`;
