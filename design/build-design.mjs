#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'design');
const snapshot = JSON.parse(await readFile(path.join(ROOT, 'data/latest.json'), 'utf8'));
const status = JSON.parse(await readFile(path.join(ROOT, 'data/status.json'), 'utf8'));
const DAY = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const TIME = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false });

const REGION_ORDER = ['asia', 'americas', 'europe', 'oceania', 'africa'];
const REGION_LABEL = { asia: '亚洲', americas: '美洲', europe: '欧洲', oceania: '大洋洲', africa: '非洲' };
const ASIA_ORDER = { CN: 0, JP: 1, KR: 2, IN: 3, ID: 4 };
const BAND_LABEL = { close: '与多数国家接近', slight: '略有差异', clear: '明显不同' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const formatSlot = (iso) => (iso ? DAY.format(new Date(iso)) : '—');
const formatTime = (iso) => (iso ? TIME.format(new Date(iso)) : '—');
const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const flagEmoji = (code) => String.fromCodePoint(...[...String(code || '').toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));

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

function titlesOf(item) {
  const original = item.titleOriginal || item.titleDisplay || '';
  const display = item.titleDisplay || '';
  const zh = display && display !== original ? display : '';
  return { original, zh, primary: zh || original };
}

function displayItemsOf(country) {
  const byId = new Map((country.items || []).map((item) => [item.eventId, item]));
  const picked = (country.displayItems || []).map((id) => byId.get(id)).filter(Boolean);
  return (picked.length ? picked : country.items || []).slice(0, 3);
}

const countries = orderCountries(snapshot.countries || []);
const countryIndex = new Map(countries.map((c, i) => [c.code, i]));
const countryNames = Object.fromEntries(countries.map((c) => [c.code, c.name]));
const displayByCountry = Object.fromEntries(countries.map((c) => [c.code, displayItemsOf(c)]));
const totalHeadlines = Object.values(displayByCountry).reduce((n, list) => n + list.length, 0);

function buildEventMap() {
  const events = {};
  for (const country of countries) {
    for (const item of country.items || []) {
      const id = item.eventId;
      if (!id) continue;
      const t = titlesOf(item);
      const ev = events[id] || (events[id] = { id, entries: [], zhTitle: '', originalTitle: '', count: 0, codes: new Set(), days: 1 });
      ev.entries.push({
        code: country.code,
        name: country.name,
        rank: item.rank,
        lang: item.lang || '',
        titleOriginal: item.titleOriginal || '',
        titleDisplay: item.titleDisplay || item.titleOriginal || '',
        primary: t.primary,
        original: t.original,
        zh: t.zh,
        publisher: item.publisher || '',
        url: item.linkDecoded && /^https?:\/\//.test(item.url || '') ? item.url : null,
        publishedAt: item.publishedAt || null,
        summary: item.summary || null,
      });
      ev.days = Math.max(ev.days, item.consecutiveDays || 1);
      if ((item.consensusCount || 0) >= 2) {
        ev.count = Math.max(ev.count, item.consensusCount || 0);
        ev.codes.add(country.code);
      }
    }
  }
  for (const ev of Object.values(events)) {
    ev.entries.sort((a, b) => {
      const ca = countryIndex.get(a.code) ?? 99;
      const cb = countryIndex.get(b.code) ?? 99;
      return ca - cb || (a.rank || 99) - (b.rank || 99);
    });
    const zhEntry = ev.entries.find((e) => e.zh || e.lang === 'zh') || ev.entries[0];
    ev.zhTitle = zhEntry ? zhEntry.primary : ev.id;
    ev.originalTitle = ev.entries[0] ? ev.entries[0].titleOriginal : '';
    ev.codes = [...ev.codes].sort((a, b) => (countryIndex.get(a) ?? 99) - (countryIndex.get(b) ?? 99));
    ev.countryCount = new Set(ev.entries.map((e) => e.code)).size;
    ev.memberCount = ev.entries.length;
  }
  return events;
}
const allEvents = buildEventMap();
const eventLinks = {};
for (const ev of Object.values(allEvents)) {
  if (ev.count < 2) continue;
  eventLinks[ev.id] = {
    label: ev.zhTitle,
    original: ev.originalTitle,
    translation: ev.zhTitle !== ev.originalTitle ? ev.zhTitle : '',
    zh: ev.zhTitle,
    count: ev.count,
    codes: ev.codes,
  };
}
const overviewEvents = Object.entries(eventLinks)
  .sort((a, b) => b[1].count - a[1].count || String(a[1].label).localeCompare(String(b[1].label), 'zh'))
  .slice(0, 5);

const meta = (title, description) => `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="theme-color" content="#020811">`;

function topbar(active) {
  return `<header class="d-topbar">
  <a class="d-brand" id="d-brand" href="index.html"><span class="d-brand-zh">世界头条切片</span><span class="d-brand-en">World Headlines</span></a>
  <div class="d-snapshot"><span>设计稿</span><time>${esc(formatSlot(snapshot.slot))}</time><small>${snapshot.stats.countriesValid} / ${snapshot.stats.countriesConfigured} 国样本</small></div>
  <nav class="d-nav" aria-label="站点">
    ${active === 'home' || active === 'event' ? '<button id="d-original-toggle" type="button">只看中文</button>' : ''}
    <a href="event.html"${active === 'event' ? ' class="is-active"' : ''}>事件档案</a>
    <a href="status.html"${active === 'status' ? ' class="is-active"' : ''}>状态</a>
    <a href="about.html"${active === 'about' ? ' class="is-active"' : ''}>方法</a>
  </nav>
</header>`;
}

function statusClass(country) {
  if (country.status?.ok === false) return 'is-bad';
  if ((country.status?.itemsFetched ?? 0) < 12) return 'is-warn';
  return '';
}

function regionGroupsHtml(renderCountry) {
  return REGION_ORDER.map((region) => {
    const list = countries.filter((c) => c.region === region);
    if (!list.length) return '';
    return `<div><div class="d-region-label" data-region="${region}">${REGION_LABEL[region]} · ${list.length}</div><div class="d-country-grid">${list.map(renderCountry).join('')}</div></div>`;
  }).join('');
}

function overviewEventHtml([id, ev], idx) {
  const names = ev.codes.map((code) => countryNames[code] || code).join('、');
  const original = ev.translation && ev.original && ev.original !== ev.translation ? `<span class="d-event-original" lang="und">${esc(ev.original)}</span>` : '';
  return `<li class="d-event-row${idx === 0 ? ' is-lead' : ''}"><button class="d-event-btn" type="button" data-event="${esc(id)}"><span class="d-event-rank">${String(ev.count).padStart(2, '0')}</span><span class="d-event-body"><span class="d-event-zh">${esc(ev.label)}</span>${original}<span class="d-event-meta"><strong>${ev.count} 国样本同报</strong>${esc(names)}</span></span></button></li>`;
}

const overviewEventRows = overviewEvents.map(overviewEventHtml).join('');

const overviewCountryRows = regionGroupsHtml((country) => {
  const first = displayByCountry[country.code][0];
  const code = esc(country.code);
  let headline = '<span class="d-country-headline">本期没有可展示的条目</span>';
  if (first) {
    const t = titlesOf(first);
    headline = `<span class="d-country-headline"><span class="zh">${esc(t.primary)}</span>${t.zh ? `<span class="orig">${esc(t.original)}</span>` : ''}</span>`;
  } else if (country.status?.ok === false) {
    headline = '<span class="d-country-headline">本期未取到数据</span>';
  }
  return `<a class="d-country-link" href="#${code}" data-code="${code}"><span class="d-country-name">${esc(country.name)}</span>${headline}<span class="d-country-status ${statusClass(country)}" aria-hidden="true"></span></a>`;
});

const railGroups = REGION_ORDER.map((region) => {
  const list = countries.filter((c) => c.region === region);
  if (!list.length) return '';
  const links = list.map((c) => `<a href="#${esc(c.code)}" data-code="${esc(c.code)}" class="${c.code === 'CN' ? 'is-cn' : ''}">${esc(c.name)}</a>`).join('');
  return `<div class="d-rail-group"><span class="d-rail-region">${REGION_LABEL[region]}</span>${links}</div>`;
}).join('<span class="d-rail-divider" aria-hidden="true"></span>');

function badgeAndDetails(country, code) {
  const badges = [];
  const details = [];
  const silent = country.silentEvent;
  if (silent) {
    const id = `detail-${code}-silent`;
    badges.push(`<button class="d-badge is-sun" type="button" data-detail-id="${id}"><span class="dot"></span><b>本期未包含</b>${esc(silent.labelZh || silent.label || '')} · ${silent.reportingCountries} 国在报</button>`);
    details.push(`<div class="d-badge-detail" id="${id}" hidden><strong>本期未包含</strong>　仅指本国前 ${esc(country.status?.itemsValid ?? country.items.length)} 条样本中没有出现，不代表该国媒体没有报道。${silent.partialSample ? '样本不完整。' : ''}</div>`);
  }
  const offset = country.agendaOffset;
  if (offset) {
    const id = `detail-${code}-offset`;
    const band = BAND_LABEL[offset.band] || offset.band || '';
    badges.push(`<button class="d-badge is-info" type="button" data-detail-id="${id}"><span class="dot"></span><b>议程${esc(band)}</b>${esc(offset.note || '')}</button>`);
    details.push(`<div class="d-badge-detail" id="${id}" hidden><strong>议程${esc(band)}</strong>　主题分布与其他国家的平均差异值 ${esc(offset.value)}（基线 ${esc(offset.baselineCountries)} 国）。这是描述性指标，不代表立场。</div>`);
  }
  const shift = country.suddenShift;
  if (shift && shift.isShift === true && shift.comparedTo !== snapshot.slot) {
    const id = `detail-${code}-shift`;
    badges.push(`<button class="d-badge is-alert" type="button" data-detail-id="${id}"><span class="dot"></span><b>较上次突变</b>事件与议题结构明显变化</button>`);
    details.push(`<div class="d-badge-detail" id="${id}" hidden><strong>较上次突变</strong>　与上一份快照相比，事件集合和议题结构均明显变化。</div>`);
  }
  return {
    badges: badges.length ? `<div class="d-badges">${badges.join('')}</div>` : '',
    details: details.length ? `<div class="d-badge-details">${details.join('')}</div>` : '',
  };
}

function headlineHtml(country, item, index) {
  const { code, name } = country;
  const t = titlesOf(item);
  const directOnly = code === 'CN';
  const external = item.linkDecoded === true && /^https?:\/\//.test(item.url || '');
  const eventId = item.eventId || '';
  const href = eventId ? `event.html?e=${encodeURIComponent(eventId)}` : 'event.html';
  const titleLinkStart = directOnly
    ? (external
      ? `<a class="d-headline-link" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer" data-direct="true">`
      : '<div class="d-headline-link">')
    : `<a class="d-headline-link" href="${esc(href)}" data-code="${esc(code)}" data-rank="${esc(item.rank || index + 1)}" data-event="${esc(eventId)}">`;
  const titleLinkEnd = directOnly ? (external ? '</a>' : '</div>') : '</a>';
  const originalHtml = t.zh ? `<span class="d-headline-original" lang="${esc(item.lang || 'und')}">${esc(t.original)}</span>` : '';
  const directTag = directOnly ? '<span class="d-direct-tag">原文直达 · 不翻译 / 不摘要</span>' : '';
  const publisher = item.publisher || hostOf(item.url) || '';
  const source = external
    ? `<a class="source" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${esc(publisher)}</a>`
    : `<span class="source">${esc(publisher)}</span>`;
  const domain = external ? `<span class="domain">${esc(hostOf(item.url))}</span>` : '';
  const time = item.publishedAt ? `<span class="published">${esc(formatTime(item.publishedAt))}</span>` : '';
  const streak = (item.consecutiveDays || 0) >= 3 ? `<span class="streak">连续 ${esc(item.consecutiveDays)} 天</span>` : '';
  const related = !directOnly && (item.consensusCount || 0) >= 2 && eventLinks[eventId]
    ? `<button class="d-related" type="button" data-event="${esc(eventId)}">${esc(item.consensusCount)} 国样本同报</button>`
    : '';
  return `<li class="d-headline" data-event="${esc(eventId)}" data-rank="${esc(item.rank || index + 1)}">
    <span class="d-rank" aria-label="本国第 ${esc(item.rank || index + 1)} 条">${esc(item.rank || index + 1)}</span>
    <div class="d-story">
      ${titleLinkStart}<span class="d-headline-zh" lang="${esc(t.zh ? 'zh-CN' : (item.lang || 'und'))}">${esc(t.primary)}</span>${originalHtml}${titleLinkEnd}
      ${directTag}
      <div class="d-source-line">${source}${domain}${time}${streak}</div>
      ${related}
    </div>
  </li>`;
}

function countryViewHtml(country) {
  const code = esc(country.code);
  const items = displayByCountry[country.code] || [];
  const failed = country.status?.ok === false;
  const badges = badgeAndDetails(country, country.code);
  const statusNote = failed ? '本期未取到数据' : `${items.length} 条展示头条`;
  const rows = items.map((item, i) => headlineHtml(country, item, i)).join('');
  return `<article class="d-country-view" data-country-view="${code}" aria-labelledby="d-country-${code}">
    <header class="d-panel-header"><h2 id="d-country-${code}">${esc(country.name)}</h2><span class="d-code">${code}</span></header>
    <p class="d-panel-sub">${REGION_LABEL[country.region] || '其他'} · 本次快照中的 ${esc(statusNote)}</p>
    ${badges.badges}
    ${badges.details}
    ${rows ? `<ol class="d-headlines">${rows}</ol>` : `<p class="d-empty">${failed ? '本期未取到数据' : '本期没有可展示的条目'}</p>`}
  </article>`;
}

const countryViews = countries.map(countryViewHtml).join('\n');
const consensus = snapshot.topConsensus;
const consensusLine = consensus
  ? `<p class="d-consensus-line"><strong>本期共识</strong>${esc(consensus.labelZh || consensus.label)}<span>${esc(consensus.reportingCountries)} 国样本在报</span></p>`
  : '<p class="d-consensus-line"><strong>本期共识</strong>暂无达到门槛的共识事件<span>需 ≥ max(6, 60% 有效国) 且簇凝聚力达标</span></p>';

const homeData = {
  slot: snapshot.slot,
  slotLabel: formatSlot(snapshot.slot),
  stats: snapshot.stats,
  topConsensus: snapshot.topConsensus,
  countries: countries.map((c) => ({
    code: c.code,
    name: c.name,
    region: c.region,
    directOnly: c.code === 'CN',
    items: displayByCountry[c.code].map((it) => ({
      rank: it.rank,
      eventId: it.eventId,
      titleOriginal: it.titleOriginal,
      titleDisplay: it.titleDisplay || it.titleOriginal,
      lang: it.lang || '',
      publisher: it.publisher || '',
      url: it.url || null,
      linkDecoded: it.linkDecoded === true,
      publishedAt: it.publishedAt || null,
      consensusCount: it.consensusCount || 1,
      summary: it.summary || null,
    })),
  })),
  eventLinks,
};
let textureDataUrl = '';
try {
  const img = await readFile(path.join(ROOT, 'data/assets/immersive/textures/earth-day-1k.jpg'));
  textureDataUrl = `data:image/jpeg;base64,${img.toString('base64')}`;
} catch {}
homeData.textureDataUrl = textureDataUrl;

const indexHtml = `<!doctype html>
<html lang="zh-CN">
<head>
${meta(`世界头条切片 · 设计稿 · ${snapshot.stats.countriesValid} 国头条样本 ${formatSlot(snapshot.slot)}`, '设计稿：轨道观测站 · 中文编辑台。17 国头条样本的共识与差异。')}
<link rel="stylesheet" href="design.css">
</head>
<body class="d-home">
<div id="globe-stage" aria-hidden="true"><canvas id="globe-canvas"></canvas><div id="globe-glow"></div><div id="globe-labels"></div></div>
${topbar('home')}
<main>
  <section class="d-panel">
    <div class="d-overview">
      <header class="d-panel-header"><h1>世界总览</h1><span class="d-code">WORLD</span></header>
      <p class="d-panel-sub">${countries.length} 国样本 · ${totalHeadlines} 条头条 · ${Object.keys(eventLinks).length} 件多国同报</p>
      <div class="d-toolbar"><button id="d-world-view" type="button">⌂ 世界总览</button><button type="button" id="d-original-toggle-2" hidden></button></div>
      ${consensusLine}
      <section class="d-section" aria-labelledby="d-events-title">
        <h3 class="d-section-title" id="d-events-title">多国同报 / TOP 5</h3>
        <ol class="d-event-list">${overviewEventRows}</ol>
      </section>
      <section class="d-section" aria-labelledby="d-countries-title">
        <h3 class="d-section-title" id="d-countries-title">各国头条 · 亚洲优先</h3>
        <div class="d-country-groups">${overviewCountryRows}</div>
      </section>
    </div>
    ${countryViews}
  </section>
  <div id="globe-caption" class="d-globe-caption" aria-live="polite"></div>
  <p class="d-globe-note">拖动旋转 · 滚轮缩放 · 点击国家高亮</p>
</main>
<nav class="d-rail" aria-label="选择国家">${railGroups}</nav>
<div class="d-drawer-mask" aria-hidden="true"></div>
<aside class="d-drawer" id="d-drawer" aria-hidden="true" aria-labelledby="d-drawer-title">
  <div class="d-drawer-top"><span class="d-drawer-kicker" id="d-drawer-kicker"></span><button class="d-drawer-close" id="d-drawer-close" type="button" aria-label="关闭摘要">×</button></div>
  <h2 class="d-drawer-title" id="d-drawer-title"></h2>
  <p class="d-drawer-original" id="d-drawer-original" hidden></p>
  <section class="d-drawer-summary" id="d-drawer-summary" hidden><span class="d-drawer-label">机器摘要</span><p id="d-drawer-summary-text"></p></section>
  <p class="d-drawer-empty" id="d-drawer-empty" hidden></p>
  <p class="d-drawer-meta" id="d-drawer-meta"></p>
  <div class="d-drawer-actions">
    <a class="d-btn is-primary" id="d-drawer-archive" href="event.html">查看事件档案</a>
    <a class="d-btn" id="d-drawer-source" href="#" target="_blank" rel="noopener noreferrer" hidden>读原文</a>
    <button class="d-btn" id="d-drawer-dismiss" type="button">关闭</button>
  </div>
  <p class="d-drawer-note">摘要由机器生成，可能不准确；原文以来源页面为准。</p>
</aside>
<script>window.DESIGN_DATA = ${JSON.stringify(homeData).replace(/</g, '\\u003c')};</script>
<script src="../data/assets/immersive/three.min.js"></script>
<script src="home.js"></script>
</body>
</html>`;

/* ── event archive ─────────────────────────────────────────── */
const validCountries = countries
  .filter((c) => (c.status?.itemsFetched ?? c.items.length) >= 10)
  .map((c) => ({ code: c.code, name: c.name }));
const eventData = {};
const indexItems = [];
for (const ev of Object.values(allEvents)) {
  const codes = new Set(ev.entries.map((e) => e.code));
  const missing = validCountries.filter((c) => !codes.has(c.code));
  const out = {
    id: ev.id,
    zhTitle: ev.zhTitle,
    originalTitle: ev.originalTitle,
    days: ev.days,
    countryCount: ev.countryCount,
    memberCount: ev.memberCount,
    entries: ev.entries.map((e) => ({
      code: e.code, name: e.name, primary: e.primary, original: e.original, zh: e.zh,
      titleOriginal: e.titleOriginal, titleDisplay: e.titleDisplay, lang: e.lang,
      publisher: e.publisher, url: e.url, publishedAt: e.publishedAt, summary: e.summary, rank: e.rank,
    })),
    missing,
    totalValid: validCountries.length,
  };
  eventData[ev.id] = out;
  indexItems.push({ id: ev.id, zhTitle: ev.zhTitle, originalTitle: ev.originalTitle, count: ev.countryCount, memberCount: ev.memberCount });
}
indexItems.sort((a, b) => b.count - a.count || b.memberCount - a.memberCount || a.zhTitle.localeCompare(b.zhTitle, 'zh'));

const eventHtml = `<!doctype html>
<html lang="zh-CN">
<head>
${meta(`事件档案 · 世界头条切片 · 设计稿`, '同一件事在各国被报道时的标题与来源，按国家排开。')}
<link rel="stylesheet" href="design.css">
</head>
<body class="d-event-page">
${topbar('event')}
<main class="d-page">
  <div class="d-page-inner">
    <header class="d-page-head">
      <div><span class="d-kicker">EVENT ARCHIVE / 事件档案</span><h1>同一件事，各国怎么报</h1><p>${indexItems.length} 个事件 · 按国家排开原始标题、中文译文与来源；样本里没有出现的国家单独列出。</p></div>
      <div class="d-page-tools"><input class="d-input" id="event-filter" type="search" placeholder="筛选国家 / 来源 / 标题…" aria-label="筛选事件"></div>
    </header>
    <div class="d-event-layout">
      <aside class="d-event-index" aria-label="事件索引"><div class="d-section-title" style="margin-bottom:0">全部事件</div><ol class="d-index-list" id="event-index"></ol></aside>
      <section class="d-event-detail" id="event-detail" aria-live="polite"></section>
    </div>
  </div>
</main>
<script>window.EVENT_DATA = ${JSON.stringify(eventData).replace(/</g, '\\u003c')}; window.EVENT_INDEX = ${JSON.stringify(indexItems).replace(/</g, '\\u003c')};</script>
<script src="event.js"></script>
</body>
</html>`;

/* ── status ────────────────────────────────────────────────── */
const statusCountries = orderCountries(status.countries.map((c) => ({
  ...c,
  region: (countries.find((x) => x.code === c.code) || {}).region || 'others',
})));
const statusRows = statusCountries.map((c) => `<tr>
  <td><span class="d-flag">${flagEmoji(c.code)}</span>${esc(c.name)} <span style="color:var(--faint);font-family:var(--mono);font-size:10px">${esc(c.code)}</span></td>
  <td><span class="d-status-dot${c.ok ? '' : ' is-bad'}"></span>${c.ok ? '正常' : '异常'}</td>
  <td>${esc(c.itemsFetched ?? '—')}</td>
  <td>${esc(c.httpStatus ?? '—')}</td>
  <td>${esc(c.latencyMs ?? '—')} ms</td>
  <td>${esc(c.consecutiveFailures ?? 0)}</td>
  <td class="note">${esc(c.note || (c.usedFallback ? '使用备用源' : ''))}</td>
</tr>`).join('');
const screening = status.screening || {};
const charsUsed = status.resources?.translationCharsThisMonth || 0;
const charsLimit = status.resources?.translationCharsLimit || 1;
const charPct = Math.min(100, Math.round(charsUsed / charsLimit * 100));
const statusHtml = `<!doctype html>
<html lang="zh-CN">
<head>
${meta(`数据状态 · 世界头条切片 · 设计稿`, '快照数据健康、翻译资源与内容筛查状态。')}
<link rel="stylesheet" href="design.css">
</head>
<body class="d-status-page">
${topbar('status')}
<main class="d-page">
  <div class="d-page-inner">
    <header class="d-page-head">
      <div><span class="d-kicker">DATA HEALTH / 数据状态</span><h1>这一期数据可信吗</h1><p>抓取、翻译与内容筛查的实时口径。绿点只代表抓取成功，不代表内容质量。</p></div>
      <div class="d-page-tools"><span class="d-fact">状态 <b>${status.overall === 'green' ? '正常' : status.overall}</b></span><span class="d-fact">下次更新 <b>${esc(formatSlot(status.nextRunAt))}</b></span></div>
    </header>
    <div class="d-stat-grid">
      <div class="d-stat is-ok"><b>${snapshot.stats.countriesValid} / ${snapshot.stats.countriesConfigured}</b><span>有效国家</span></div>
      <div class="d-stat"><b>${snapshot.stats.itemsAfterDedupe}</b><span>条目样本</span></div>
      <div class="d-stat is-sun"><b>${charsUsed.toLocaleString('zh-CN')}</b><span>本月翻译字符 / ${charsLimit.toLocaleString('zh-CN')}</span></div>
      <div class="d-stat"><b>${esc(formatSlot(status.nextRunAt))}</b><span>下次快照（北京时间）</span></div>
    </div>
    <section class="d-panel-card">
      <div class="d-panel-card-head"><h2>国家健康</h2><span>${statusCountries.length} 国 · 更新于 ${esc(formatSlot(status.updatedAt))}</span></div>
      <div class="d-table-wrap"><table class="d-table">
        <thead><tr><th>国家</th><th>状态</th><th>条目</th><th>HTTP</th><th>延迟</th><th>连续失败</th><th>备注</th></tr></thead>
        <tbody>${statusRows}</tbody>
      </table></div>
    </section>
    <section class="d-panel-card">
      <div class="d-panel-card-head"><h2>内容筛查</h2><span>模式 ${esc(screening.mode || 'record')} · 记录并发布，hard 整簇剔除</span></div>
      <div class="d-screening-grid">
        <div><span>hard 命中</span><b>${screening.hardHits ?? 0}</b></div>
        <div><span>soft 命中</span><b>${screening.softHits ?? 0} / 告警线 ${screening.softLimit ?? 5}</b></div>
        <div><span>剔除簇 / 条目</span><b>${screening.excludedClusters ?? 0} / ${screening.excludedItems ?? 0}</b></div>
        <div><span>翻译资源</span><b>${status.resources?.translationProvider || 'stub'} · ${charPct}%</b><div class="d-progress"><i style="width:${charPct}%"></i></div></div>
      </div>
      <p style="margin:0;padding:0 18px 16px;color:var(--faint);font-size:11px;line-height:1.7">hard 命中在指标计算前按事件簇整簇剔除并回补样本；soft 只记录、不剔除。筛查只降低内容级风险，不改变站点性质，也不等于备案合规。</p>
    </section>
    <footer class="d-footer"><span>世界头条切片 · 设计稿</span><span><a href="index.html">← 回到首页</a> · <a href="about.html">方法说明</a></span></footer>
  </div>
</main>
</body>
</html>`;

const aboutHtml = `<!doctype html>
<html lang="zh-CN">
<head>
${meta(`关于本站 · 世界头条切片 · 设计稿`, '世界头条切片的方法与免责：样本口径、四类标记与内容筛查。')}
<link rel="stylesheet" href="design.css">
</head>
<body class="d-about-page">
${topbar('about')}
<main class="d-page">
  <div class="d-doc">
    <span class="d-kicker">METHOD & NOTES / 方法说明</span>
    <h1 style="margin:0;font-family:var(--serif);font-size:clamp(40px,5vw,58px);font-weight:600;line-height:1.06;letter-spacing:-.04em">关于本站</h1>
    <p style="color:var(--muted);font-size:15px;line-height:1.9;margin-top:14px">同一时刻，把 ${snapshot.stats.countriesConfigured} 个国家的头条并排放，看哪些事件大家都在报、哪些只有个别地方在报。</p>
    <div class="d-panel-card" style="padding:14px 16px;margin-top:20px">
      <p style="margin:4px 0;font-size:12px;color:var(--muted)"><b style="color:var(--paper)">它不是新闻阅读器。</b>没有图片、不转载正文全文，也不做推荐。只做一件事：让同一时间点上不同地方的选题差异可见。</p>
      <p style="margin:4px 0;font-size:12px;color:var(--muted)">本期：<b style="color:var(--paper)">${snapshot.stats.countriesValid} 个国家</b> · ${snapshot.stats.itemsAfterDedupe} 条标题 · ${snapshot.stats.clusters} 个事件簇</p>
    </div>
    <h2>数据来源</h2>
    <p>全部来自 Google News Top Stories 的公开 RSS。每个国家取一个聚合源（按语言与地区参数区分），每 12 小时抓一次，每国前 15 条。我们看到的是算法排序结果，不是任何一家报纸的头版。</p>
    <h2>四类标记</h2>
    <table><thead><tr><th>标记</th><th>含义与口径</th></tr></thead><tbody>
      <tr><td>共识计数</td><td>同一事件在多少个国家的样本里出现。跨语言比较依靠语义向量与 LLM 分组，不是比对字面；同一国家多条只计 1 次。</td></tr>
      <tr><td>本期未包含</td><td>这件事有足够多国家在报，但这个国家的样本里没有出现。仅指样本中没有出现，不代表该国媒体没有报道。跨文字无法判断时不出标记。</td></tr>
      <tr><td>议程偏移</td><td>该国头条主题结构与其他国家平均结构的差异档位（留一法 JSD）。这是描述性指标，不代表立场。</td></tr>
      <tr><td>较上次突变</td><td>事件集合与议题结构都与上一份快照明显不同。</td></tr>
    </tbody></table>
    <h2>中国源口径</h2>
    <p><b>中国源仅展示原标题与直达原文的链接</b>，不做机器翻译、不抓取正文、不生成摘要；点击标题直接跳转发布方真实域名。</p>
    <h2>内容筛查</h2>
    <p>发布前会对事件簇做内容筛查：命中 <b>hard</b> 规则的整簇在所有国家一起剔除并回补样本；命中 <b>soft</b> 规则的只记录、不剔除，页面照常发布。当前模式与命中数量在 <a href="status.html">数据状态</a> 页公开。</p>
    <h2>必须说清楚的局限</h2>
    <ul>
      <li><b>样本是算法排序结果</b>，不是报纸头版，也不代表编辑判断。</li>
      <li><b>“本期未包含”不等于“未报道”</b>。每国样本只有 15 条，漏掉是常态。</li>
      <li><b>单一聚合源不能代表一国的媒体生态</b>。</li>
      <li><b>跨语言匹配会出错</b>，同一主题的不同事件可能被合并，也可能被拆开。</li>
    </ul>
    <h2>版权与转载</h2>
    <p>本站只展示标题、机器翻译、机器摘要与指向原站的链接，不转载图片、不提供正文全文。标题与摘要所指事实的版权均归原发布方所有。如你是权利人并希望移除某条内容，请通过 <a href="mailto:qqstrangehamburger@gmail.com">qqstrangehamburger@gmail.com</a> 联系。</p>
    <h2>访问说明</h2>
    <div class="mark">本站面向中国大陆读者。页面上的全部内容——标题、译文、四类标记、来源名、时间——无需任何境外网络即可完整阅读。部分来源网站本身可能需要境外网络，这是对方站点的可达性问题；本站不提供、也不引导任何绕过手段。</div>
    <h2 id="credits">素材与许可</h2>
    <ul>
      <li><b>地球纹理</b>：Solar System Scope — Solar Textures，CC BY 4.0。</li>
      <li><b>国界数据</b>：Natural Earth（公有领域），经 world-atlas 转换与简化。</li>
      <li><b>三维渲染</b>：Three.js r128 与 OrbitControls，MIT 许可。</li>
    </ul>
    <footer class="d-footer"><span>世界头条切片 · 个人非商业项目 · 默认不收录</span><span><a href="index.html">← 回到首页</a> · <a href="status.html">数据状态</a></span></footer>
  </div>
</main>
</body>
</html>`;

await writeFile(path.join(OUT, 'index.html'), indexHtml, 'utf8');
await writeFile(path.join(OUT, 'event.html'), eventHtml, 'utf8');
await writeFile(path.join(OUT, 'status.html'), statusHtml, 'utf8');
await writeFile(path.join(OUT, 'about.html'), aboutHtml, 'utf8');
console.log('已生成 design/index.html, event.html, status.html, about.html');
console.log(`国家顺序：${countries.map((c) => c.code).join(' → ')}`);
console.log(`多国事件：${Object.keys(eventLinks).length} 个，全部事件：${Object.keys(eventData).length} 个`);
