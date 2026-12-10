#!/usr/bin/env node
/**
 * C 稿：世界时间轴 + 数据驱动交互（设计稿，不参与生产渲染）。
 *
 *   node src/scripts/mockup-c.mjs
 *
 * 视觉母题来自产品本身的一句话：「同一时刻，15 个国家在报什么」。
 * 所以主视觉不是装饰，是一条按经度排布的世界时间轴：
 * 每个国家一个节点，标出当地此刻的时间、以及此刻是白天还是夜里。
 *
 * 动效只做三件承担信息的事：
 *   1. 标题条悬停 → 时间轴上「还有哪些国家在报这条」亮起来；
 *   2. 时间轴节点悬停 → 该国的卡片浮起来；
 *   3. 共识事件的弧线在入场时画出，表示"同一件事连成一条"。
 * 不做极光、玻璃拟态、3D 倾斜、打字机——那是模板感来源。
 */

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

const REGION_LABEL = { americas: '美洲', europe: '欧洲', asia: '亚洲', oceania: '大洋洲', africa: '非洲' };
const BAND_LABEL = { close: '与多数国家接近', slight: '略有差异', clear: '明显不同' };

/** 经度用于排布时间轴；时区用 IANA 名，交给 Intl 算真实当地时间。 */
const GEO = {
  US: { lon: -98, tz: 'America/New_York' },
  BR: { lon: -51, tz: 'America/Sao_Paulo' },
  CA: { lon: -106, tz: 'America/Toronto' },
  MX: { lon: -102, tz: 'America/Mexico_City' },
  GB: { lon: -2, tz: 'Europe/London' },
  DE: { lon: 10, tz: 'Europe/Berlin' },
  FR: { lon: 2, tz: 'Europe/Paris' },
  IT: { lon: 12, tz: 'Europe/Rome' },
  ES: { lon: -4, tz: 'Europe/Madrid' },
  JP: { lon: 138, tz: 'Asia/Tokyo' },
  KR: { lon: 128, tz: 'Asia/Seoul' },
  IN: { lon: 78, tz: 'Asia/Kolkata' },
  ID: { lon: 113, tz: 'Asia/Jakarta' },
  AU: { lon: 133, tz: 'Australia/Sydney' },
  ZA: { lon: 24, tz: 'Africa/Johannesburg' },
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

function localTime(iso, tz) {
  const date = iso ? new Date(iso) : new Date();
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return '--:--';
  }
}

function isNight(iso, tz) {
  const hour = Number(localTime(iso, tz).slice(0, 2));
  return hour < 6 || hour >= 18;
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/** 事件 → 有哪些国家在报。悬停标题时用来点亮时间轴。 */
function eventCountries(snapshot) {
  const map = new Map();
  for (const country of snapshot.countries) {
    for (const item of country.items) {
      if (!map.has(item.eventId)) map.set(item.eventId, new Set());
      map.get(item.eventId).add(country.code);
    }
  }
  return map;
}

function displayedItems(country) {
  const byEvent = new Map(country.items.map((item) => [item.eventId, item]));
  const picked = (country.displayItems || []).map((id) => byEvent.get(id)).filter(Boolean);
  return (picked.length > 0 ? picked : country.items).slice(0, 3);
}

// ---------------------------------------------------------------- 世界时间轴

/**
 * 按经度定位，再做单调避让。
 *
 * 直接按经度摆会挤爆：15 国里有 6 个在欧洲，经度跨度不到 4%，
 * 1180px 下只有 47px，标签必然重叠。所以从西往东扫一遍，
 * 保证相邻至少 MIN_GAP，整体顺序与相对位置不变。
 */
function layoutNodes(codes) {
  const MIN_GAP = 4.2;
  const raw = codes.map((code) => ((GEO[code].lon + 180) / 360) * 100);
  const xs = [];
  for (let i = 0; i < raw.length; i += 1) {
    xs.push(i === 0 ? raw[i] : Math.max(raw[i], xs[i - 1] + MIN_GAP));
  }
  // 越过右边界时整体左移，避免最后一个节点贴边
  const overflow = xs[xs.length - 1] - 97;
  if (overflow > 0) for (let i = 0; i < xs.length; i += 1) xs[i] -= overflow;
  return xs;
}

function renderWorld(snapshot) {
  const codes = snapshot.countries
    .map((country) => country.code)
    .filter((code) => GEO[code])
    .sort((a, b) => GEO[a].lon - GEO[b].lon);

  const xs = layoutNodes(codes);
  const posOf = new Map(codes.map((code, index) => [code, xs[index]]));

  const nodes = codes
    .map((code, index) => {
      const country = snapshot.countries.find((entry) => entry.code === code);
      const { tz } = GEO[code];
      const x = xs[index];
      const time = localTime(snapshot.generatedAt, tz);
      const night = isNight(snapshot.generatedAt, tz);
      // 相邻节点太近时标签上下交替，避免欧洲几个国家叠在一起
      const side = index % 2 === 0 ? 'up' : 'down';
      return `<div class="node ${night ? 'is-night' : ''}" data-code="${esc(code)}" data-side="${side}"
          style="left:${x.toFixed(2)}%">
        <span class="pin"></span>
        <span class="label"><b>${esc(country?.name || code)}</b><em>${time}</em></span>
      </div>`;
    })
    .join('');

  // 共识弧线：把在报同一件事的国家按经度连起来
  const consensus = snapshot.topConsensus;
  let arcs = '';
  if (consensus?.reportingCodes?.length > 1) {
    // 弧线端点必须用避让后的位置，否则会和节点错开
    const arcXs = consensus.reportingCodes
      .filter((code) => posOf.has(code))
      .map((code) => posOf.get(code) * 10)
      .sort((a, b) => a - b);

    for (let i = 0; i < arcXs.length - 1; i += 1) {
      const x1 = arcXs[i];
      const x2 = arcXs[i + 1];
      const mid = (x1 + x2) / 2;
      const lift = 90 - Math.min(60, (x2 - x1) * 0.55);
      arcs += `<path d="M ${x1.toFixed(1)} 130 Q ${mid.toFixed(1)} ${lift.toFixed(1)} ${x2.toFixed(1)} 130"
        style="--i:${i}" />`;
    }
  }

  return `<div class="world" id="world">
    <svg class="arcs" viewBox="0 0 1000 220" preserveAspectRatio="none" aria-hidden="true">${arcs}</svg>
    <div class="axis" aria-hidden="true"></div>
    <div class="nodes">${nodes}</div>
  </div>
  <p class="world-note">按经度排列，欧洲密集处已做避让 · 时间为当地时间${consensus ? ' · 弧线连起在报同一件事的国家' : ''}</p>`;
}

// ---------------------------------------------------------------- 卡片

function renderCard(country, eventMap) {
  const rows = displayedItems(country)
    .map((item) => {
      const translated = item.translation && item.titleDisplay !== item.titleOriginal;
      const head = translated ? item.titleDisplay : item.titleOriginal;
      const tail = translated ? item.titleOriginal : null;
      const countries = [...(eventMap.get(item.eventId) || [])];
      const host = hostOf(item.url);
      const meta = [item.publisher, host].filter(Boolean).join(' · ');

      const marks = [];
      if (item.consensusCount >= 2) {
        marks.push(`<span class="count"><b>${item.consensusCount}</b> 国</span>`);
      }
      if (item.consecutiveDays >= 3) marks.push(`<span class="days">连续 ${item.consecutiveDays} 天</span>`);

      const body = `<span class="title" lang="${translated ? 'zh-CN' : esc(item.lang || '')}">${esc(head)}</span>
        ${tail ? `<span class="orig" lang="${esc(item.lang || '')}">${esc(tail)}</span>` : ''}
        <span class="rowfoot"><span class="src">${esc(meta)}</span><span class="marks">${marks.join('')}</span></span>`;

      const inner = item.linkDecoded
        ? `<a class="hit" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${body}</a>`
        : `<div class="hit is-static">${body}</div>`;

      return `<li class="row" data-countries="${esc(countries.join(','))}">${inner}</li>`;
    })
    .join('');

  const offset = country.agendaOffset;
  const silent = country.silentEvent;
  const shift = country.suddenShift?.isShift;

  return `<article class="card" data-country="${esc(country.code)}" data-region="${esc(country.region || '')}">
    <header class="card-head">
      <span class="flag" aria-hidden="true">${flag(country.code)}</span>
      <h2>${esc(country.name)}</h2>
      <span class="code">${esc(country.code)}</span>
      ${shift ? '<span class="shift" title="事件集合与主题结构同时变化">较上次突变</span>' : ''}
    </header>

    <ol class="rows">${rows}</ol>

    ${silent ? `<p class="silent"><span class="silent-k">本期未包含</span>${esc(silent.labelZh || silent.label)}<span class="silent-n">${silent.reportingCountries} 国在报</span></p>` : ''}

    ${offset ? `<div class="meter" title="与其余国家平均主题结构的差异">
      <span class="bar"><i style="--v:${Math.min(1, offset.value / 0.25).toFixed(2)}"></i></span>
      <span class="meter-t">${esc(BAND_LABEL[offset.band] || offset.band)}${offset.note ? `，${esc(offset.note)}` : ''}</span>
    </div>` : ''}
  </article>`;
}

// ---------------------------------------------------------------- 页面

function renderPage(snapshot) {
  const eventMap = eventCountries(snapshot);
  const consensus = snapshot.topConsensus;
  const valid = snapshot.stats.countriesValid;
  const total = snapshot.countries.length;

  const order = ['americas', 'europe', 'asia', 'oceania', 'africa'];
  const regions = [...new Set(snapshot.countries.map((country) => country.region || 'asia'))]
    .sort((a, b) => order.indexOf(a) - order.indexOf(b));

  const chips = ['all', ...regions]
    .map(
      (region, index) =>
        `<button class="chip${index === 0 ? ' is-on' : ''}" data-filter="${esc(region)}" aria-pressed="${index === 0}">
          ${region === 'all' ? '全部' : REGION_LABEL[region] || region}
        </button>`,
    )
    .join('');

  const cards = snapshot.countries.map((country) => renderCard(country, eventMap)).join('');
  const consensusCountries = (consensus?.reportingCodes || []).map((code) => flag(code)).join(' ');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>世界头条切片 · C 稿</title>
<script>document.documentElement.classList.add('js')</script>
<style>${CSS}</style>
</head>
<body>
<div class="progress" id="progress" aria-hidden="true"></div>

<header class="topbar">
  <span class="brand">世界头条切片</span>
  <span class="live"><i class="dot"></i>${valid}/${total} 国有效</span>
  <button class="theme" id="theme" aria-label="切换深浅色">◐</button>
</header>

<section class="hero">
  <p class="eyebrow">同一时刻 · ${total} 个国家 · 各自的前三条</p>
  <h1>此刻，<br>世界在报什么</h1>
  <p class="lede">${consensus
    ? `有 <b>${consensus.reportingCountries}</b> 个国家同时把同一件事放在最前面。`
    : '这一刻，各国头条没有撞在一起。'}</p>

  ${renderWorld(snapshot)}

  ${consensus ? `<div class="consensus">
    <span class="c-k">本期共识</span>
    <p class="c-t">${esc(consensus.labelZh || consensus.label)}</p>
    <p class="c-m">${consensus.reportingCountries}/${valid} 国在报 · ${consensusCountries}</p>
  </div>` : ''}
</section>

<nav class="chips" aria-label="按地区筛选">${chips}</nav>

<main class="grid">${cards}</main>

<footer>
  <p>标题来自 Google News Top Stories 的公开 RSS。标注由算法产出，可能存在误差。</p>
  <p><a href="about.html">方法与免责声明</a> · <a href="status.html">数据状态</a></p>
</footer>

<script>${JS}</script>
</body>
</html>`;
}

const CSS = `
  :root{
    --bg:#0A0B0D; --ink:#EDEAE4; --muted:#7C838C; --line:#23262B;
    --accent:#E2603F; --accent-soft:rgba(226,96,63,.14);
    --card:#101216;
  }
  html[data-theme="light"]{
    --bg:#FBFAF7; --ink:#17181A; --muted:#6B6F76; --line:#E6E3DC;
    --accent:#C2410C; --accent-soft:rgba(194,65,12,.10);
    --card:#FFFFFF;
  }
  *{box-sizing:border-box}
  html{scroll-behavior:smooth}
  body{margin:0;background:var(--bg);color:var(--ink);
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans SC","Microsoft YaHei",system-ui,sans-serif;
    -webkit-font-smoothing:antialiased;line-height:1.6;
    background-image:radial-gradient(circle at 50% -10%, var(--accent-soft), transparent 55%);
    background-repeat:no-repeat}

  .progress{position:fixed;top:0;left:0;height:2px;width:0;background:var(--accent);z-index:50;
    transition:width .1s linear}

  .topbar{position:sticky;top:0;z-index:40;display:flex;align-items:center;gap:14px;
    padding:14px 26px;background:color-mix(in srgb, var(--bg) 86%, transparent);
    backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
  .brand{font-size:12px;letter-spacing:.18em;color:var(--muted)}
  .live{margin-left:auto;font-size:11px;color:var(--muted);display:flex;align-items:center;gap:6px;
    font-variant-numeric:tabular-nums}
  .dot{width:6px;height:6px;border-radius:50%;background:#3FA06A;box-shadow:0 0 0 0 rgba(63,160,106,.5);
    animation:beat 2.4s ease-out infinite}
  @keyframes beat{0%{box-shadow:0 0 0 0 rgba(63,160,106,.45)}70%{box-shadow:0 0 0 7px rgba(63,160,106,0)}100%{box-shadow:0 0 0 0 rgba(63,160,106,0)}}
  .theme{background:none;border:1px solid var(--line);color:var(--muted);border-radius:6px;
    width:28px;height:24px;cursor:pointer;font-size:12px;line-height:1}
  .theme:hover{color:var(--ink);border-color:var(--muted)}

  .wrap{max-width:1180px;margin:0 auto;padding:0 26px}

  .hero{max-width:1180px;margin:0 auto;padding:52px 26px 0}
  .eyebrow{font-size:11px;letter-spacing:.2em;color:var(--muted);margin:0 0 16px}
  h1{font-size:clamp(38px,6vw,68px);line-height:1.02;letter-spacing:-.035em;margin:0;font-weight:600}
  .lede{margin:18px 0 0;color:var(--muted);font-size:15px;max-width:34em}
  .lede b{color:var(--accent);font-variant-numeric:tabular-nums;font-weight:600}

  /* ---- 世界时间轴 ---- */
  .world{position:relative;height:220px;margin:38px 0 0;
    border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
  .axis{position:absolute;left:0;right:0;top:130px;height:1px;
    background:linear-gradient(90deg,transparent,var(--line) 8%,var(--line) 92%,transparent)}
  .arcs{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
  .arcs path{fill:none;stroke:var(--accent);stroke-width:1.1;opacity:.55;
    stroke-dasharray:600;stroke-dashoffset:600;
    animation:draw 1.1s cubic-bezier(.2,.7,.2,1) forwards;animation-delay:calc(.35s + var(--i)*.07s)}
  @keyframes draw{to{stroke-dashoffset:0}}

  /* 节点做成零尺寸锚点，pin 与标签各自绝对定位：
     否则 translate(-50%) 会按"标签宽度"去居中，位置会随文字长短漂移。 */
  .node{position:absolute;top:130px;width:0;height:0}
  .pin{position:absolute;left:-3.5px;top:-3.5px;width:7px;height:7px;border-radius:50%;
    background:var(--muted);
    transition:background .18s ease, box-shadow .18s ease, transform .18s ease}
  .node.is-night .pin{background:color-mix(in srgb, var(--muted) 55%, transparent)}
  .label{position:absolute;left:0;transform:translateX(-50%);text-align:center;
    white-space:nowrap;transition:opacity .2s ease}
  .node[data-side="up"] .label{bottom:12px}
  .node[data-side="down"] .label{top:12px}
  .label b{display:block;font-size:11px;font-weight:500;color:var(--ink);letter-spacing:.02em}
  .label em{display:block;font-size:10px;font-style:normal;color:var(--muted);
    font-variant-numeric:tabular-nums;letter-spacing:.04em}

  body.has-focus .node:not(.is-lit) .label,
  body.has-focus .node:not(.is-lit) .pin{opacity:.22}
  .node.is-lit .pin{background:var(--accent);box-shadow:0 0 0 5px var(--accent-soft);transform:scale(1.5)}
  .node.is-lit .label b{color:var(--accent)}

  .world-note{font-size:10.5px;color:var(--muted);margin:8px 0 0;letter-spacing:.02em}

  .consensus{max-width:1180px;margin:0 auto;padding:26px 26px 0}
  .c-k{font-size:10px;letter-spacing:.2em;color:var(--accent)}
  .c-t{font-size:clamp(20px,2.6vw,30px);line-height:1.3;letter-spacing:-.02em;margin:8px 0 0;font-weight:600;max-width:24em}
  .c-m{margin:10px 0 0;font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums}

  .chips{max-width:1180px;margin:34px auto 0;padding:0 26px;display:flex;gap:8px;flex-wrap:wrap}
  .chip{background:none;border:1px solid var(--line);color:var(--muted);border-radius:999px;
    padding:5px 14px;font-size:12px;cursor:pointer;transition:color .16s,border-color .16s,background .16s}
  .chip:hover{color:var(--ink)}
  .chip.is-on{color:var(--bg);background:var(--ink);border-color:var(--ink)}

  .grid{max-width:1180px;margin:22px auto 0;padding:0 26px 40px;
    display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0 40px}
  @media (max-width:980px){.grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
  @media (max-width:640px){.grid{grid-template-columns:1fr}}

  /* 默认可见：入场动效只在 JS 可用时接管（html.js）。
     否则脚本被拦或观察器没触发，整页会是空白——这是最不能接受的降级。 */
  .card{padding:22px 0;border-bottom:1px solid var(--line);
    transition:opacity .32s ease,transform .32s ease}
  html.js .card{opacity:0;transform:translateY(6px)}
  html.js .card.is-in{opacity:1;transform:none}
  .card.is-hidden{display:none}
  .card.is-dim{opacity:.28 !important}
  .card.is-hot{transform:translateY(-2px)}
  .card.is-hot .card-head h2{color:var(--accent)}

  .card-head{display:flex;align-items:baseline;gap:7px;margin-bottom:6px}
  .card-head h2{font-size:14px;font-weight:600;margin:0;transition:color .18s ease}
  .code{font-size:10px;color:var(--muted);letter-spacing:.08em}
  .flag{font-size:12px}
  .shift{margin-left:auto;font-size:10px;color:var(--accent);letter-spacing:.04em}

  .rows{list-style:none;margin:0;padding:0}
  .row{padding:9px 0;border-top:1px solid color-mix(in srgb, var(--line) 55%, transparent)}
  .row:first-child{border-top:none}
  .hit{display:block;text-decoration:none;color:inherit}
  .hit.is-static{cursor:default}
  .title{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;
    font-size:13.5px;line-height:1.5}
  .hit:hover .title{color:var(--accent)}
  .orig{display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden;
    font-size:10.5px;color:var(--muted);margin-top:2px}
  .rowfoot{display:flex;align-items:baseline;gap:8px;margin-top:5px}
  .src{font-size:10px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .marks{margin-left:auto;display:flex;gap:8px;white-space:nowrap}
  .count{font-size:10px;color:var(--accent);font-variant-numeric:tabular-nums}
  .count b{font-weight:600}
  .days{font-size:10px;color:var(--muted)}

  .silent{font-size:10.5px;color:var(--muted);margin:10px 0 0;padding-left:9px;
    border-left:1px solid var(--line);line-height:1.5}
  .silent-k{color:var(--accent);margin-right:6px}
  .silent-n{margin-left:6px;opacity:.7}

  .meter{display:flex;align-items:center;gap:8px;margin:10px 0 0}
  .bar{flex:0 0 42px;height:2px;background:color-mix(in srgb, var(--line) 70%, transparent);position:relative}
  .bar i{position:absolute;inset:0;width:calc(var(--v)*100%);background:var(--accent);opacity:.85;
    transform-origin:left;transition:transform .7s cubic-bezier(.2,.7,.2,1) .15s}
  html.js .bar i{transform:scaleX(0)}
  html.js .card.is-in .bar i{transform:scaleX(1)}
  .meter-t{font-size:10px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

  footer{max-width:1180px;margin:0 auto;padding:26px 26px 60px;border-top:1px solid var(--line);
    font-size:11px;color:var(--muted)}
  footer p{margin:0 0 6px}
  footer a{color:var(--muted)}

  @media (max-width:700px){
    .world{height:190px}
    .label b{font-size:10px}
  }
  @media (prefers-reduced-motion:reduce){
    *{animation:none !important;transition:none !important}
    .card{opacity:1;transform:none}
    .arcs path{stroke-dashoffset:0}
    .card .bar i{transform:scaleX(1)}
  }
`;

const JS = `
(function () {
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // 深浅色：默认跟随系统，点一次就固定住
  var root = document.documentElement;
  var saved = null;
  try { saved = localStorage.getItem('theme'); } catch (e) {}
  if (saved) root.setAttribute('data-theme', saved);
  document.getElementById('theme').addEventListener('click', function () {
    var now = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    root.setAttribute('data-theme', now);
    try { localStorage.setItem('theme', now); } catch (e) {}
  });

  // 卡片入场：交错出现，幅度很小
  var cards = [].slice.call(document.querySelectorAll('.card'));
  if (!reduce && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var index = cards.indexOf(entry.target);
        setTimeout(function () { entry.target.classList.add('is-in'); }, Math.min(index, 12) * 35);
        io.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -8% 0px' });
    cards.forEach(function (card) { io.observe(card); });
  } else {
    cards.forEach(function (card) { card.classList.add('is-in'); });
  }
  // 兜底：观察器没触发（打印、快照工具、老浏览器）时也要能看见内容
  setTimeout(function () {
    cards.forEach(function (card) { card.classList.add('is-in'); });
  }, 1800);

  var nodes = {};
  [].forEach.call(document.querySelectorAll('.node'), function (node) {
    nodes[node.dataset.code] = node;
  });

  function clearFocus() {
    document.body.classList.remove('has-focus');
    Object.keys(nodes).forEach(function (code) { nodes[code].classList.remove('is-lit'); });
    cards.forEach(function (card) { card.classList.remove('is-dim', 'is-hot'); });
  }

  // 悬停一条标题 → 时间轴上「还有哪些国家在报这条」亮起来
  [].forEach.call(document.querySelectorAll('.row'), function (row) {
    row.addEventListener('mouseenter', function () {
      var codes = (row.dataset.countries || '').split(',').filter(Boolean);
      // 只有一条国家时没什么可比的，不做高亮
      if (codes.length < 2) return;
      document.body.classList.add('has-focus');
      codes.forEach(function (code) {
        if (nodes[code]) nodes[code].classList.add('is-lit');
      });
      cards.forEach(function (card) {
        if (codes.indexOf(card.dataset.country) === -1) card.classList.add('is-dim');
      });
    });
    row.addEventListener('mouseleave', clearFocus);
  });

  // 悬停时间轴节点 → 把该国卡片托起来
  Object.keys(nodes).forEach(function (code) {
    nodes[code].addEventListener('mouseenter', function () {
      cards.forEach(function (card) {
        if (card.dataset.country === code) card.classList.add('is-hot');
        else card.classList.add('is-dim');
      });
      nodes[code].classList.add('is-lit');
    });
    nodes[code].addEventListener('mouseleave', clearFocus);
  });

  // 地区筛选
  var chips = [].slice.call(document.querySelectorAll('.chip'));
  chips.forEach(function (chip) {
    chip.addEventListener('click', function () {
      chips.forEach(function (other) {
        other.classList.remove('is-on');
        other.setAttribute('aria-pressed', 'false');
      });
      chip.classList.add('is-on');
      chip.setAttribute('aria-pressed', 'true');

      var filter = chip.dataset.filter;
      cards.forEach(function (card) {
        var show = filter === 'all' || card.dataset.region === filter;
        card.classList.toggle('is-hidden', !show);
      });
    });
  });

  // 滚动进度
  var bar = document.getElementById('progress');
  function onScroll() {
    var max = document.body.scrollHeight - window.innerHeight;
    bar.style.width = (max > 0 ? (window.scrollY / max) * 100 : 0) + '%';
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // 当地时钟每 30 秒走一次，主题是"同一时刻"，时间得是真的
  var zones = ${JSON.stringify(Object.fromEntries(Object.entries(GEO).map(([code, geo]) => [code, geo.tz])))};
  function tick() {
    var now = new Date();
    Object.keys(nodes).forEach(function (code) {
      var tz = zones[code];
      if (!tz) return;
      var el = nodes[code].querySelector('.label em');
      if (!el) return;
      el.textContent = new Intl.DateTimeFormat('en-GB', {
        timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false
      }).format(now);
    });
  }
  setInterval(tick, 30000);
})();
`;

async function main() {
  const snapshot = JSON.parse(await readFile(path.join(ROOT, 'data/latest.json'), 'utf8'));
  const html = renderPage(snapshot);
  const out = path.join(ROOT, 'docs/mockup-c.html');
  await writeFile(out, html, 'utf8');
  console.log(`已写出 docs/mockup-c.html（${Math.round(html.length / 1024)} KB）`);
}

main().catch((error) => {
  console.error('生成失败：', error);
  process.exit(1);
});