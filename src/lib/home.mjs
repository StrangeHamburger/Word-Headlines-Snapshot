/**
 * 生产首页：沉浸式三维地球「轨道观测站」。
 *
 * 预渲染世界总览与全部样本国头条；没有 JavaScript 时全部国家回到文档流。
 * 三维地球、国界与分档纹理是同源静态资源（data/assets/immersive/），
 * 不请求任何第三方字体、脚本、图片或地图瓦片。
 */

import { readFileSync } from 'node:fs';
import { DISPLAY_ITEMS, CONSECUTIVE_TAG, DIRECT_ONLY_COUNTRIES } from './constants.mjs';
import { SITE_NAME, headMeta } from './site.mjs';
import { HOME_CSS, COVER_CSS } from './home-css.mjs';
import { HOME_JS } from './home-js.mjs';
import { DRAFT_CSS_TAG, DRAFT_JS_TAG, GUIDE_JS_TAG } from './draft-assets.mjs';
import { escapeHtml, formatSlot, hostOf, jsJson } from './render-utils.mjs';
import { resolvePlace } from './place.mjs';

const REGION_LABEL = {
  asia: '亚洲', americas: '美洲', europe: '欧洲', oceania: '大洋洲', africa: '非洲', others: '其他',
};
const BAND_LABEL = { close: '与多数国家接近', slight: '略有差异', clear: '明显不同' };

/** 国家在球面上的位置（真实经纬度）。 */
const GEO = {
  US: [-98, 39], CA: [-106, 56], MX: [-102, 23], BR: [-51, -10],
  ES: [-4, 40], GB: [-2, 54], FR: [2, 47], DE: [10, 51], IT: [12, 42],
  RU: [100, 61], ZA: [24, -29], IN: [78, 22], ID: [113, -2], CN: [104, 36],
  AU: [133, -25], KR: [128, 36], JP: [138, 36],
};

const ASSET_BASE = 'assets/immersive/';

function readTopicLabels() {
  try {
    const cfg = JSON.parse(readFileSync(new URL('../config/topics.json', import.meta.url), 'utf8'));
    return Object.fromEntries((cfg.topics || []).filter((t) => t && t.id).map((t) => [t.id, t.zh || t.id]));
  } catch {
    return {};
  }
}
const CLIENT_TOPIC_LABELS = readTopicLabels();
const CLIENT_DIRECT_ONLY_CODES = [...DIRECT_ONLY_COUNTRIES].map((code) => String(code).toUpperCase());

function regionOf(country) {
  return Object.hasOwn(REGION_LABEL, country.region) ? country.region : 'others';
}

function displayItemsOf(country) {
  const items = Array.isArray(country.items) ? country.items : [];
  const byEvent = new Map(items.map((item) => [item.eventId, item]));
  const picked = (country.displayItems || []).map((id) => byEvent.get(id)).filter(Boolean);
  const list = picked.length > 0 ? picked.slice() : items.slice();
  // 兼容旧快照：若旧数据只生成了 5 个展示位，用样本里尚未出现的事件补足到 8 条
  if (list.length < DISPLAY_ITEMS) {
    const used = new Set(list.map((item) => item.eventId));
    for (const item of items) {
      if (list.length >= DISPLAY_ITEMS) break;
      if (!item.eventId || used.has(item.eventId)) continue;
      used.add(item.eventId);
      list.push(item);
    }
  }
  return list.slice(0, DISPLAY_ITEMS);
}

/**
 * 标题的双语呈现：有中文译文时中文做主标题，原文作为可隐藏的副标题 `.original`；
 * 中国源不翻译，直接用原标题。
 */
function itemTitles(item) {
  const original = item.titleOriginal || item.titleDisplay || '';
  const display = item.titleDisplay || '';
  const translation = display && display !== original ? display : '';
  return { original, translation, lang: item.lang || '' };
}

function renderHeadline(country, item, index, eventLinks) {
  const { original, translation, lang } = itemTitles(item);
  const directOnly = DIRECT_ONLY_COUNTRIES.has(String(country.code || '').toUpperCase());
  const eventId = item.eventId || '';
  const eventHref = eventId ? `event.html?e=${encodeURIComponent(eventId)}` : '';
  const url = item.url || '';
  const external = item.linkDecoded === true && /^https?:\/\//.test(url);
  let titleStart;
  let titleEnd;
  if (directOnly) {
    // 中国源只展示原标题；点击标题直接去已还原的原文地址，不走站内摘要弹层。
    titleStart = external
      ? `<a class="headline-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" data-direct-link="true">`
      : '<div class="headline-link">';
    titleEnd = external ? '</a>' : '</div>';
  } else {
    titleStart = eventHref ? `<a class="headline-link" href="${escapeHtml(eventHref)}">` : '<div class="headline-link">';
    titleEnd = eventHref ? '</a>' : '</div>';
  }
  const primary = translation || original;
  const primaryLang = translation ? 'zh-CN' : lang;
  const originalHtml = !directOnly && translation
    ? `<span class="original" lang="${escapeHtml(lang)}">${escapeHtml(original)}</span>`
    : '';
  const directTag = directOnly ? '<span class="direct-tag">↗ 原文直达 · 不翻译 / 不摘要</span>' : '';
  const summaryHtml = !directOnly && item.summary ? `<span class="summary">${escapeHtml(item.summary)}</span>` : '';
  const place = resolvePlace(item, country);
  const publisher = item.publisher || hostOf(url) || '';
  const source = external
    ? `<a class="source" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(publisher)}</a>`
    : `<span class="source">${escapeHtml(publisher)}</span>`;
  const domain = external ? hostOf(url) : '';
  const domainHtml = domain ? `<span class="domain">${escapeHtml(domain)}</span>` : '';
  const published = item.publishedAt ? formatSlot(item.publishedAt) : '';
  const publishedHtml = published ? `<span class="published">${escapeHtml(published)}</span>` : '';
  const translationFallback = !directOnly && translation === '' && original
    ? '<span class="translation-fallback" title="本期未生成中文译文，显示原文">原文</span>'
    : '';
  const relatedHtml =
    !directOnly && (item.consensusCount || 0) >= 2 && eventId && eventLinks[eventId]
      ? `<button class="related" type="button" data-event="${escapeHtml(eventId)}" aria-pressed="false">${item.consensusCount} 国样本同报</button>`
      : '';
  const streakHtml =
    (item.consecutiveDays || 0) >= CONSECUTIVE_TAG
      ? `<span class="streak">连续 ${escapeHtml(item.consecutiveDays)} 天</span>`
      : '';
  const rank = item.rank || index + 1;

  return `
<li class="headline" data-event="${escapeHtml(eventId)}" data-summary-status="${escapeHtml(item.summaryStatus || (item.summary ? 'ok' : 'none'))}" data-rank="${escapeHtml(rank)}" data-place="${escapeHtml(place.label)}" data-lon="${escapeHtml(place.lon)}" data-lat="${escapeHtml(place.lat)}">
  <span class="rank" aria-label="本国第 ${escapeHtml(rank)} 条">${escapeHtml(rank)}</span>
  <div class="story">
    ${titleStart}<span class="headline-title" lang="${escapeHtml(primaryLang)}">${escapeHtml(primary)}</span>${originalHtml}${summaryHtml}${titleEnd}
    ${directTag}
    <div class="source-line">${source}${domainHtml}${publishedHtml}${streakHtml}${translationFallback}</div>
    ${relatedHtml}
  </div>
</li>`;
}

function renderCountry(country, snapshot, eventLinks) {
  const code = escapeHtml(country.code);
  const items = displayItemsOf(country);
  const failed = country.status?.ok === false;
  const rows = items.map((item, index) => renderHeadline(country, item, index, eventLinks)).join('');

  const badges = [];
  const silent = country.silentEvent;
  if (silent) {
    const validN = country.status?.itemsValid ?? (country.items || []).length;
    const partial = silent.partialSample ? '，样本不完整' : '';
    badges.push(
      `<details class="badge is-sun"><summary>本期未包含</summary><div class="badge-body"><strong>${escapeHtml(silent.labelZh || silent.label || '')}</strong><span>${escapeHtml(silent.reportingCountries)} 国在报 · 仅指本国前 ${escapeHtml(validN)} 条样本${escapeHtml(partial)}</span></div></details>`,
    );
  }
  const offset = country.agendaOffset;
  if (offset) {
    badges.push(
      `<details class="badge is-info"><summary>议程${escapeHtml(BAND_LABEL[offset.band] || offset.band || '')}</summary><div class="badge-body">${escapeHtml(offset.note || '')}${offset.value != null ? `<span>差异值 ${escapeHtml(offset.value)} · 基线 ${escapeHtml(offset.baselineCountries)} 国</span>` : ''}<span>这是描述性指标，不代表立场。</span></div></details>`,
    );
  }
  const shift = country.suddenShift;
  if (shift && shift.isShift === true && shift.comparedTo !== snapshot.slot) {
    badges.push('<details class="badge is-alert"><summary>较上次突变</summary><div class="badge-body">事件集合与议题结构均明显变化</div></details>');
  }
  const notesHtml = badges.length
    ? `<div class="country-badges" aria-label="样本注记">${badges.join('')}</div>`
    : '';
  const empty = failed ? '本期未取到数据' : '本期没有可展示的条目';
  const content = rows ? `<ol class="headlines">${rows}</ol>` : `<p class="empty">${empty}</p>`;

  return `
<article class="country${failed ? ' is-failed' : ''}" data-code="${code}" data-country="${code}" data-region="${regionOf(country)}" aria-labelledby="country-${code}">
  <header class="country-header">
    <div class="country-name"><h2 id="country-${code}">${escapeHtml(country.name)}</h2><span class="country-code">${code}</span></div>
    <p class="country-context">本次快照中的 ${items.length} 条头条</p>
  </header>
  ${content}
  ${notesHtml}
</article>`;
}

function buildEventLinks(countries) {
  const eventLinks = {};
  for (const country of countries) {
    for (const item of country.items || []) {
      const eventId = item.eventId;
      if (!eventId || (item.consensusCount || 0) < 2) continue;
      const titles = itemTitles(item);
      const event = eventLinks[eventId] || {
        label: titles.original,
        original: titles.original,
        translation: '',
        count: 0,
        codes: [],
        reports: {},
      };
      eventLinks[eventId] = event;
      if (!event.translation) {
        const zh = titles.translation || (item.lang === 'zh' ? titles.original : '');
        if (zh) {
          event.translation = zh;
          event.label = zh;
          event.original = titles.original;
        }
      }
      event.count = Math.max(event.count, item.consensusCount || 0);
      if (!event.codes.includes(country.code)) event.codes.push(country.code);
      // 对照页使用全部样本；只嵌入阅读字段，避免额外请求和跨期数据混用。
      const previous = event.reports[country.code];
      if (!previous || item.rank < previous.rank) {
        const direct = DIRECT_ONLY_COUNTRIES.has(country.code);
        const decoded = item.linkDecoded === true && /^https?:\/\//.test(item.url || '');
        event.reports[country.code] = {
          titleOriginal: titles.original, titleDisplay: (!direct && titles.translation) || titles.original,
          lang: titles.lang, publisher: item.publisher || '', rank: item.rank,
          summary: direct ? '' : item.summary || '', url: decoded ? item.url : '', linkDecoded: decoded,
        };
      }
    }
  }
  return eventLinks;
}

// 上期只内嵌同报数量最多的五组标题、来源和参与国。档案链接始终指向本期。
function timeSlices(current, previous, currentEvents) {
  if (!(Date.parse(previous?.slot) < Date.parse(current.slot)) || !Array.isArray(previous.countries)) return null;
  const slices = [previous, current].map((snapshot, index) => {
    const events = index ? currentEvents : buildEventLinks(snapshot.countries);
    const groups = Object.values(events).sort((a,b) => b.count - a.count || a.label.localeCompare(b.label));
    return {
      slot: snapshot.slot, date: formatSlot(snapshot.slot, true),
      valid: snapshot.stats?.countriesValid ?? snapshot.countries.length, total: snapshot.countries.length,
      events: groups.slice(0,5).map(event => ({
        label: event.label, codes: event.codes,
        publisher: Object.values(event.reports).find(it => it.titleDisplay === event.label)?.publisher || '',
      })),
    };
  });
  return slices.every(slice => slice.events.length) ? slices : null;
}

export function renderHtml(snapshot, options = {}) {
  const countries = snapshot.countries || [];
  const eventLinks = buildEventLinks(countries);
  const countryNames = Object.fromEntries(countries.map((country) => [country.code, country.name]));
  const countryCounts = Object.fromEntries(countries.map((country) => [country.code, displayItemsOf(country).length]));

  const slices = timeSlices(snapshot, options.previousSnapshot, eventLinks);
  const overviewEvents = Object.entries(eventLinks)
    .sort((a, b) => b[1].count - a[1].count || String(a[1].label).localeCompare(String(b[1].label)))
    .slice(0, 15);

  const overviewEventRows = overviewEvents.map(([eventId, event], index) => {
    const codes = (event.codes || []).filter((code) => countryNames[code]);

    const lead = index === 0 ? ' is-lead' : '';
    const mainTitle = event.translation || event.original || event.label;
    const source = codes.map(code => event.reports[code]).find(report => report.titleDisplay === mainTitle);
    const byline = source?.publisher ? `<span class="cover-source">${escapeHtml(source.publisher)}</span>` : '';
    const meta = `<span class="overview-event-meta"><strong>${event.count} 国样本同报</strong>${index === 0 ? byline : ''}</span>`;
    const originalHtml = event.translation && event.original && event.original !== event.translation
      ? `<span class="overview-event-original" lang="und">${escapeHtml(event.original)}</span>`
      : '';
    return `<li class="overview-event${lead}${event.count >= 8 ? ' is-major' : ''}" data-event="${escapeHtml(eventId)}">
      <button class="overview-event-link" type="button" data-event="${escapeHtml(eventId)}" aria-controls="report-view">
        <span class="overview-rank" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
        <span class="overview-event-body">${index === 0 ? meta : ''}<span class="overview-event-title">${escapeHtml(mainTitle)}</span>${originalHtml}${index === 0 ? '<span class="cover-action">对照各国标题 <span aria-hidden="true">→</span></span>' : meta}</span>
      </button>
    </li>`;
  });

  const overviewCountryGroups = [];
  for (const country of countries) {
    const region = regionOf(country);
    let group = overviewCountryGroups[overviewCountryGroups.length - 1];
    if (!group || group.region !== region) {
      group = { region, items: [] };
      overviewCountryGroups.push(group);
    }
    group.items.push(country);
  }
  const overviewCountryRows = overviewCountryGroups.map((group) => {
    const rows = group.items.map((country) => {
      const code = escapeHtml(country.code);
      const items = displayItemsOf(country);
      let titleHtml;
      if (items.length > 0) {
        const { original, translation, lang } = itemTitles(items[0]);
        const primary = translation || original;
        const primaryLang = translation ? 'zh-CN' : lang;
        const originalHtml = translation
          ? `<span class="overview-country-original" lang="${escapeHtml(lang)}">${escapeHtml(original)}</span>`
          : '';
        titleHtml = `<span class="overview-country-title" lang="${escapeHtml(primaryLang)}">${escapeHtml(primary)}</span>${originalHtml}`;
      } else {
        const emptyText = country.status?.ok === false ? '本期未取到数据' : '本期没有可展示的条目';
        titleHtml = `<span class="overview-country-title empty">${emptyText}</span>`;
      }
      return `<li><a class="overview-country" href="#${code}" data-code="${code}"><span class="overview-country-name">${escapeHtml(country.name)}</span>${titleHtml}</a></li>`;
    }).join('');
    return `<div class="overview-region"><div class="overview-region-title">${escapeHtml(REGION_LABEL[group.region] || '其他')} · ${group.items.length}</div><ul class="overview-countries">${rows}</ul></div>`;
  }).join('');

  const totalHeadlines = Object.values(countryCounts).reduce((sum, count) => sum + count, 0);
  const playHtml = overviewEventRows.length
    ? '<button class="play-snapshot" id="play-snapshot" type="button"><span class="play-icon" aria-hidden="true"></span>播放本期</button>'
    : '';
  const overviewHtml = `<section class="overview-panel" id="overview-panel" aria-labelledby="overview-title">
  <header class="country-header overview-header">
    <div class="country-name"><h2 id="overview-title">世界总览</h2></div>
    <p class="country-context">${countries.length} 国样本 · ${totalHeadlines} 条头条 · ${Object.keys(eventLinks).length} 件多国同报</p>
    ${playHtml}
  </header>
  <section class="overview-section" aria-labelledby="overview-events-title">
    <h3 class="sr-only" id="overview-events-title">多国同报</h3>
    ${overviewEventRows.length ? `<ol class="overview-events cover">${overviewEventRows[0]}</ol>` : ''}
    <div id="guide-slot"></div>
    <ol class="overview-events" start="2">${overviewEventRows.slice(1).join('')}</ol>
    ${Object.keys(eventLinks).length > overviewEvents.length ? '<a href="event.html" class="all-reports">查看全部事件档案 →</a>' : ''}
  </section>
  <section class="overview-section" aria-labelledby="overview-countries-title">
    <h3 class="overview-section-title" id="overview-countries-title">各国头条 · 亚洲优先</h3>
    <div class="overview-regions">${overviewCountryRows}</div>
  </section>
</section>`;


  const REGION_ORDER = ['asia', 'americas', 'europe', 'oceania', 'africa', 'others'];
  const regionBuckets = new Map(REGION_ORDER.map((region) => [region, []]));
  for (const country of countries) {
    const region = regionOf(country);
    if (!regionBuckets.has(region)) regionBuckets.set(region, []);
    regionBuckets.get(region).push(country);
  }
  const railGroups = REGION_ORDER.map((region) => {
    const items = regionBuckets.get(region) || [];
    if (items.length === 0) return '';
    const links = items
      .map((country) => {
        const code = escapeHtml(country.code);
        const geo = GEO[country.code] || [0, 0];
        const lon = `${Math.abs(geo[0]).toFixed(0)}°${geo[0] >= 0 ? 'E' : 'W'}`;
        return `<a class="country-choice" href="#${code}" data-code="${code}" data-region="${region}" aria-current="false" aria-label="${escapeHtml(country.name)}"><i class="choice-dot" aria-hidden="true"></i><span class="choice-name">${escapeHtml(country.name)}</span><span class="choice-lon">${lon}</span></a>`;
      })
      .join('');
    return `<section class="rail-group" data-region="${region}"><span class="rail-region">${escapeHtml(REGION_LABEL[region] || '其他')}</span><div class="rail-items">${links}</div></section>`;
  }).join('');

  const articles = countries.map((country) => renderCountry(country, snapshot, eventLinks)).join('');

  const points = countries
    .filter((country) => GEO[country.code])
    .map((country) => ({ code: country.code, name: country.name, lon: GEO[country.code][0], lat: GEO[country.code][1], available: country.status?.ok !== false }));

  const valid = snapshot.stats?.countriesValid ?? countries.length;
  const total = countries.length;
  const slotLabel = formatSlot(snapshot.slot, true);
  const slotMatch = /^(\d{1,2}\/\d{1,2})\s+(.+)$/.exec(slotLabel);
  const slotDate = slotMatch ? slotMatch[1] : slotLabel;
  const slotTime = slotMatch ? slotMatch[2] : '';
  const pageTitle = slotLabel ? `${SITE_NAME} · ${valid} 国头条样本 ${slotLabel}` : `${SITE_NAME} · ${valid} 国头条样本`;
  const description = `${valid} 个国家的头条并排看：哪些事件大家都在报，哪些只有个别地方在报。${slotLabel ? `更新于 ${slotLabel}（北京时间）。` : ''}`;
  const meta = headMeta({ title: pageTitle, description, themeColor: '#020811' });

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${meta}
<script>document.documentElement.classList.add('js')</script>
<style>${HOME_CSS}</style>
${DRAFT_CSS_TAG}
<style>${COVER_CSS}</style>
</head>
<body>
<div id="universe" role="region" aria-label="本次快照的三维地球"></div>
<div id="globe-labels"></div>
<div id="scrim" aria-hidden="true"></div>
<div id="grain" aria-hidden="true"></div>
<div id="intro" aria-hidden="true">
  <div class="intro-veil"></div>
  <div class="intro-light"></div>
  <svg class="intro-arc" id="intro-arc" focusable="false">
    <defs>
      <clipPath id="intro-arc-clip" clipPathUnits="userSpaceOnUse">
        <path id="intro-arc-clip-shape"></path>
      </clipPath>
    </defs>
    <g id="intro-arc-rotate">
      <path class="intro-arc-glow" id="intro-arc-glow"></path>
      <path class="intro-arc-track" id="intro-arc-track"></path>
      <path class="intro-arc-fill" id="intro-arc-fill" clip-path="url(#intro-arc-clip)"></path>
    </g>
  </svg>
  <p class="intro-status" id="intro-status"></p>
</div>
<button type="button" id="skip-intro">跳过开场</button>
<header class="topbar">
  <div class="topbar-inner">
    <a class="brand" id="brand" href="index.html" title="返回世界视图" aria-label="世界头条切片，返回世界视图">
      <svg class="brand-mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="8.1" fill="none" stroke="currentColor" stroke-width="1.05" opacity=".5"/>
        <path d="M12 3.9a8.1 8.1 0 0 0 0 16.2 10.2 10.2 0 0 1 0-16.2Z" fill="currentColor" opacity=".95"/>
        <circle cx="18.3" cy="6.1" r="1.25" fill="currentColor"/>
      </svg>
      <span class="brand-word"><span class="brand-zh">世界头条切片</span><span class="brand-en">World Headlines</span></span>
    </a>
    <div class="snapshot" aria-label="本次快照 · ${escapeHtml(slotLabel)} · ${valid} / ${total} 国">
      <span class="snapshot-kicker">Snapshot</span>
      <time>${escapeHtml(slotTime)}</time>
      <span class="snapshot-date">${escapeHtml(slotDate)}</span>
      <span class="snapshot-sep" aria-hidden="true"></span>
      <small>${valid} / ${total}</small>
      <i class="snapshot-progress" aria-hidden="true"></i>
      ${slices ? '<button id="time-toggle" type="button" aria-expanded="false" aria-controls="time-view" title="对照上期与本期头条">回看</button>' : ''}
    </div>
    <nav class="header-links" aria-label="站点">
      <span class="header-primary">
        <button class="text-button control" id="original-toggle" type="button" aria-pressed="false" title="隐藏原文，只看中文">
          <span class="control-glyph" aria-hidden="true">文</span><span class="control-label">只看中文</span>
        </button>
        <button class="text-button control" id="globe-toggle" type="button" aria-pressed="false" title="隐藏新闻，只看地球" hidden>
          <span class="control-glyph" aria-hidden="true">◎</span><span class="control-label">专注地球</span>
        </button>
      </span>
      <details class="header-more" id="header-more">
        <summary class="header-more-toggle">
          <span class="control-glyph" aria-hidden="true">⋯</span><span class="control-label">关于</span>
        </summary>
        <div class="header-more-menu">
          <a href="about.html">方法与数据</a>
          <a href="status.html">数据状态</a>
          <a href="about.html#credits">素材与许可</a>
        </div>
      </details>
    </nav>
  </div>
</header>
<noscript><p class="nojs-note">地理场景需要 JavaScript；以下全部国家头条仍可直接阅读。</p></noscript>
<main id="main">
  <button id="sheet-grip" type="button" aria-label="展开阅读区" aria-expanded="false" aria-controls="reading-panel"></button>
  <section class="story-panel" id="reading-panel" aria-label="头条阅读">${overviewHtml}
    ${slices ? `<section id="time-view" hidden aria-labelledby="time-heading">
      <div class="report-tools"><button type="button" id="time-back">← 返回</button><span>北京时间</span></div>
      <h2 id="time-heading">时间切片</h2>
      <div class="time-stops"><button type="button">上期 ${escapeHtml(slices[0].date)}</button><button type="button">本期 ${escapeHtml(slices[1].date)}</button></div>
      <input id="time-range" type="range" min="0" max="1" step="1" value="1" aria-label="选择快照">
      <p id="time-status" aria-live="polite"></p><div id="time-list"></div>
    </section>` : ''}
    <section id="report-view" hidden aria-labelledby="report-title">
      <div class="report-tools"><button id="report-back" type="button">← 世界总览</button><a id="report-archive" href="event.html">事件档案 ↗</a></div>
      <h2 id="report-title"></h2>
      <div class="report-tools"><strong id="report-count"></strong><button id="pair-toggle" type="button" aria-pressed="false">两国对照</button></div>
      <div id="pair-selectors" hidden></div>
      <div id="reports"></div>
    </section>${articles}</section>
  <div class="location-readout" id="location-readout"><span class="location-name" id="location-name"></span><span class="location-coordinates" id="location-coordinates"></span><button class="world-view" id="world-view" type="button">返回世界视图</button></div>
  <p class="event-summary" id="event-summary" aria-live="polite" hidden></p>
  <aside class="summary-drawer" id="story-dialog" aria-labelledby="story-dialog-title" aria-hidden="true">
    <div class="sheet-masthead">
      <div class="story-dialog-top">
        <span class="story-dialog-kicker" id="story-dialog-kicker"></span>
        <span class="sheet-folio" aria-hidden="true">OBSERVATORY · NOTE</span>
        <button class="story-dialog-close" id="story-dialog-close" type="button" aria-label="关闭摘要">×</button>
      </div>
    </div>
    <div class="sheet-headline">
      <h2 class="story-dialog-title" id="story-dialog-title"></h2>
      <p class="story-dialog-original" id="story-dialog-original" hidden></p>
      <p class="translation-note" id="draft-translation-note" hidden></p>
    </div>
    <section class="story-dialog-summary" id="story-dialog-summary" hidden>
      <span class="story-dialog-label">机器摘要</span>
      <p id="story-dialog-summary-text"></p>
    </section>
    <p class="story-dialog-empty" id="story-dialog-empty" hidden>这条标题暂无摘要，可查看事件档案或读原文。</p>
    <div class="sheet-footer">
      <p class="story-dialog-meta" id="story-dialog-meta"></p>
      <div class="story-dialog-actions">
        <a class="story-dialog-primary" id="story-dialog-archive" href="event.html">查看事件档案</a>
        <a class="story-dialog-secondary" id="story-dialog-source" href="#" target="_blank" rel="noopener noreferrer" hidden>读原文</a>
        <button class="story-dialog-dismiss" id="story-dialog-dismiss" type="button">关闭</button>
      </div>
      <p class="story-dialog-note">摘要由机器生成，可能不准确；原文以来源页面为准。</p>
    </div>
  </aside>
  <div class="hover-label" id="hover-label" aria-hidden="true"></div>
  <div id="gesture-hint" class="gesture-hint" aria-hidden="true"><span class="hint-desktop"><span class="dot"></span>拖动旋转<span class="sep">·</span>滚轮缩放<span class="sep">·</span>点击国家</span><span class="hint-mobile"><span class="dot"></span>拖动旋转<span class="sep">·</span>双指缩放<span class="sep">·</span>点按国家</span></div>
  <div class="playback" id="playback" aria-label="本期导览" hidden>
    <div class="playback-main">
      <button class="playback-toggle" id="playback-toggle" type="button" aria-label="暂停导览">暂停</button>
      <div class="playback-status"><span id="playback-kicker">本期导览</span><strong id="playback-title"></strong></div>
      <div class="playback-controls">
        <button id="playback-prev" type="button" aria-label="上一条事件">‹</button>
        <button id="playback-next" type="button" aria-label="下一条事件">›</button>
        <button id="playback-close" type="button" aria-label="退出导览">×</button>
      </div>
    </div>
    <div class="playback-chapters" id="playback-chapters"></div>
  </div>
  <p class="sr-only" id="scene-description" aria-live="polite"></p>
</main>
<nav class="country-index" aria-label="选择国家"><div class="country-rail" role="group" aria-label="世界国家索引"><div class="rail-groups">${railGroups}</div></div><i class="nav-cursor" aria-hidden="true"></i></nav>
<script src="${ASSET_BASE}three.min.js"></script>
<script src="${ASSET_BASE}OrbitControls.js"></script>
<script src="${ASSET_BASE}country-arcs.js"></script>
<script src="${ASSET_BASE}country-shapes.js"></script>
<script>
var POINTS=${jsJson(points)};
var EVENT_LINKS=${jsJson(eventLinks)};
var TIME_SLICES=${jsJson(slices)};
var SNAPSHOT_SLOT=${jsJson(snapshot.slot || '')};
var COUNTRY_COUNTS=${jsJson(countryCounts)};
var VALID_COUNTRIES=${valid};
var IMMERSIVE_ASSET_BASE=${jsJson(ASSET_BASE)};
var DIRECT_ONLY_CODES=${jsJson(CLIENT_DIRECT_ONLY_CODES)};
var TOPIC_LABELS=${jsJson(CLIENT_TOPIC_LABELS)};
${HOME_JS}
</script>
${DRAFT_JS_TAG}
${GUIDE_JS_TAG}
</body>
</html>`.replace(/[ \t]+$/gm, '');
}
