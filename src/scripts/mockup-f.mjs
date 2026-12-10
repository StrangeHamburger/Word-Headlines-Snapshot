#!/usr/bin/env node
/**
 * F 稿：栏目式（一次只看一个地区）。
 *
 *   node src/scripts/mockup-f.mjs
 *
 * 解决三件事：
 *   1. 不再是一张长滚动页——顶部标签切地区，一屏装完，页面本身不滚动。
 *   2. 地图定位精确——背景地图直接对准当前地区，不做猜测式的"滚到哪算哪"。
 *   3. 流畅——球体只在需要时重画（拖动、转向、悬停），静止时不占帧。
 */

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

const REGION_ORDER = ['americas', 'europe', 'asia', 'oceania', 'africa'];
const REGION_LABEL = { americas: '美洲', europe: '欧洲', asia: '亚洲', oceania: '大洋洲', africa: '非洲' };
const REGION_EN = { americas: 'AMERICAS', europe: 'EUROPE', asia: 'ASIA', oceania: 'OCEANIA', africa: 'AFRICA' };

const GEO = {
  US: [-98, 39], CA: [-106, 56], MX: [-102, 23], BR: [-51, -10],
  ES: [-4, 40], GB: [-2, 54], FR: [2, 47], DE: [10, 51], IT: [12, 42],
  ZA: [24, -29], IN: [78, 22], ID: [113, -2], AU: [133, -25], KR: [128, 36], JP: [138, 36],
};

/** 背景地图的取景：中心经纬度与跨度（度）。 */
const REGION_VIEW = {
  world: { lon: 0, lat: 12, span: 350 },
  americas: { lon: -100, lat: 12, span: 150 },
  europe: { lon: 14, lat: 50, span: 70 },
  asia: { lon: 96, lat: 28, span: 130 },
  oceania: { lon: 146, lat: -25, span: 72 },
  africa: { lon: 18, lat: 2, span: 72 },
};

const BAND_LABEL = { close: '接近', slight: '略有差异', clear: '明显不同' };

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
    timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(date);
}

function displayedItems(country) {
  const byEvent = new Map(country.items.map((item) => [item.eventId, item]));
  const picked = (country.displayItems || []).map((id) => byEvent.get(id)).filter(Boolean);
  return (picked.length > 0 ? picked : country.items).slice(0, 3);
}

function countryBlock(country) {
  const rows = displayedItems(country)
    .map((item) => {
      const translated = item.translation && item.titleDisplay !== item.titleOriginal;
      const head = translated ? item.titleDisplay : item.titleOriginal;
      const tail = translated ? item.titleOriginal : null;
      const marks = [];
      if (item.consensusCount >= 2) marks.push(`<b>${item.consensusCount}</b> 国`);
      if (item.consecutiveDays >= 3) marks.push(`连续 ${item.consecutiveDays} 天`);

      // 标题点进事件档案（站内，看这件事各国怎么写）；
      // 来源单独保留外链，想直接读原文就点来源。
      const eventHref = `mockup-event.html?e=${encodeURIComponent(item.eventId)}`;
      // data-zh / data-orig 同时带着，右上角的「中/原」按钮切的是同一段文字
      const swap = translated
        ? ` data-zh="${esc(item.titleDisplay)}" data-orig="${esc(item.titleOriginal)}" data-lang="${esc(item.lang || '')}"`
        : '';
      const body = `<span class="t" lang="${translated ? 'zh-CN' : esc(item.lang || '')}"${swap}>${esc(head)}</span>
        ${tail ? `<span class="o" lang="${esc(item.lang || '')}">${esc(tail)}</span>` : ''}
        ${item.summary ? `<span class="s">${esc(item.summary)}</span>` : ''}
        <span class="m">${item.linkDecoded
          ? `<a class="src" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${esc(item.publisher || '')}</a>`
          : esc(item.publisher || '')}${marks.length ? ` · ${marks.join(' · ')}` : ''}</span>`;

      return `<li class="item" data-country="${esc(country.code)}"><a class="hit" href="${esc(eventHref)}">${body}</a></li>`;
    })
    .join('');

  const silent = country.silentEvent;
  const offset = country.agendaOffset;

  return `<article class="country" data-country="${esc(country.code)}">
    <header class="c-head">
      <span class="c-flag">${flag(country.code)}</span>
      <h3>${esc(country.name)}</h3>
      <span class="c-code">${esc(country.code)}</span>
    </header>
    <ol class="items">${rows}</ol>
    ${silent ? `<p class="silent">本期未包含 ${esc(silent.labelZh || silent.label)}<span>${silent.reportingCountries} 国在报</span></p>` : ''}
    ${offset ? `<p class="offset">议程${esc(BAND_LABEL[offset.band] || offset.band)}${offset.note ? ` · ${esc(offset.note)}` : ''}</p>` : ''}
  </article>`;
}

function renderPage(snapshot, landmask) {
  const regions = new Map();
  for (const country of snapshot.countries) {
    const region = REGION_ORDER.includes(country.region) ? country.region : 'asia';
    if (!regions.has(region)) regions.set(region, []);
    regions.get(region).push(country);
  }

  const activeRegions = REGION_ORDER.filter((region) => regions.has(region));
  const first = activeRegions[0];

  const tabs = activeRegions
    .map((region, index) => `<button class="tab${index === 0 ? ' is-on' : ''}" data-region="${region}"
      aria-pressed="${index === 0}">${REGION_LABEL[region]}</button>`)
    .join('');

  const panels = activeRegions
    .map((region, index) => `<section class="panel${index === 0 ? ' is-on' : ''}" data-region="${region}">
      <div class="p-body">${regions.get(region).map(countryBlock).join('')}</div>
    </section>`)
    .join('');

  const points = snapshot.countries
    .filter((country) => GEO[country.code])
    .map((country) => ({
      code: country.code,
      name: country.name,
      region: activeRegions.includes(country.region) ? country.region : 'asia',
      lon: GEO[country.code][0],
      lat: GEO[country.code][1],
      top: Math.max(0, ...country.items.map((item) => item.consensusCount || 0)),
    }));

  const consensus = snapshot.topConsensus;
  const valid = snapshot.stats.countriesValid;

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>世界头条切片</title>
<style>${CSS}</style>
</head>
<body>
<canvas id="bgmap" aria-hidden="true"></canvas>
<div class="app">
  <header class="bar">
    <span class="brand">世界头条切片</span>
    <nav class="tabs" aria-label="地区">${tabs}</nav>
    <button class="lang" id="lang" type="button" title="切换译文／原文">中</button>
    <span class="meta"><i class="live" aria-hidden="true"></i><span id="clock">${esc(bjTime(snapshot.generatedAt))}</span> 北京 · ${valid}/${snapshot.countries.length} 国</span>
  </header>

  <main class="stage">
    <section class="globe-pane">
      <canvas id="globe" aria-label="可拖动的地球，点击国家切换到该地区"></canvas>
      <div class="globe-cap">
        ${consensus
          ? `<span class="cap-k">${consensus.reportingCountries} 国同报</span><span class="cap-t">${esc(consensus.labelZh || consensus.label).slice(0, 46)}</span>`
          : '<span class="cap-k">本期没有跨区共识</span>'}
      </div>
      <p class="globe-hint">拖动旋转 · 悬停光点转到正面 · 点击切地区</p>
    </section>

    <section class="panel-pane">
      ${panels}
    </section>
  </main>
</div>

<script>
var POINTS = ${JSON.stringify(points)};
var LAND = ${JSON.stringify({ width: landmask.width, height: landmask.height, data: landmask.data })};
var REGION_CENTER = ${JSON.stringify(Object.fromEntries(activeRegions.map((region) => [region, REGION_VIEW[region]])))};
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
  html,body{height:100%;margin:0;overflow:hidden}
  body{background:var(--bg);color:var(--ink);line-height:1.6;
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans SC","Microsoft YaHei",system-ui,sans-serif;
    -webkit-font-smoothing:antialiased}

  #bgmap{position:fixed;inset:0;width:100%;height:100%;z-index:0;opacity:.14;pointer-events:none}

  .app{position:relative;z-index:1;height:100%;display:flex;flex-direction:column}

  .bar{display:flex;align-items:center;gap:24px;padding:16px 26px;
    border-bottom:1px solid var(--line);flex:0 0 auto}
  .brand{font-size:12px;letter-spacing:.26em;opacity:.8;white-space:nowrap}
  /* 标签不做胶囊、不做底色：它就是一行字，选中的那条下面有一根短线 */
  .tabs{display:flex;align-items:baseline;gap:0;margin-left:10px;overflow-x:auto;
    scrollbar-width:none}
  .tabs::-webkit-scrollbar{display:none}
  .tab{background:none;border:0;color:var(--muted);font-size:12px;letter-spacing:.16em;
    padding:2px 16px;cursor:pointer;white-space:nowrap;position:relative;
    transition:color .2s}
  .tab + .tab::before{content:"";position:absolute;left:0;top:5px;bottom:5px;width:1px;
    background:var(--line)}
  .tab:hover{color:var(--ink)}
  .tab.is-on{color:var(--amber)}
  .tab.is-on::after{content:"";position:absolute;left:16px;right:16px;bottom:-2px;height:1px;
    background:var(--amber)}
  .lang{margin-left:auto;background:none;border:1px solid var(--line);color:var(--muted);
    font-size:11px;line-height:1;padding:5px 9px;border-radius:4px;cursor:pointer;
    letter-spacing:.08em;transition:color .18s,border-color .18s}
  .lang:hover{color:var(--ink);border-color:var(--muted)}
  .lang.is-off{opacity:.4;cursor:not-allowed}
  body.orig-mode .o{display:none}
  .meta{font-size:11px;color:var(--muted);white-space:nowrap;
    font-variant-numeric:tabular-nums}

  .stage{flex:1 1 auto;display:grid;grid-template-columns:minmax(0,.9fr) minmax(0,1.1fr);
    min-height:0}
  @media (max-width:900px){
    .stage{grid-template-columns:1fr;grid-template-rows:38vh 1fr}
  }

  .globe-pane{position:relative;min-height:0;border-right:1px solid var(--line)}
  @media (max-width:900px){.globe-pane{border-right:none;border-bottom:1px solid var(--line)}}
  #globe{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:grab}
  #globe:active{cursor:grabbing}
  .globe-cap{position:absolute;left:26px;right:26px;bottom:52px;font-size:12px;
    display:flex;flex-direction:column;gap:2px;pointer-events:none}
  .cap-k{font-size:10px;letter-spacing:.2em;color:var(--accent)}
  .cap-t{color:var(--ink);opacity:.9;line-height:1.4}
  .globe-hint{position:absolute;left:26px;bottom:22px;margin:0;font-size:10px;
    letter-spacing:.16em;color:var(--muted);opacity:.55}

  .panel-pane{position:relative;min-height:0;overflow:hidden}
  .panel{position:absolute;inset:0;overflow-y:auto;padding:34px 40px 48px;
    opacity:0;transform:translateY(8px);pointer-events:none;
    transition:opacity .32s ease,transform .32s ease}
  .panel.is-on{opacity:1;transform:none;pointer-events:auto}
  .panel::-webkit-scrollbar{width:8px}
  .panel::-webkit-scrollbar-thumb{background:rgba(255,255,255,.09);border-radius:4px}

  .p-body{max-width:640px}
  @media (max-width:900px){.p-body{max-width:none}}

  .country{padding:22px 0 20px;border-bottom:1px solid rgba(255,255,255,.055);
    position:relative;cursor:default}
  .c-head{display:flex;align-items:baseline;gap:9px;margin-bottom:10px}
  .c-head h3{font-size:17px;font-weight:600;margin:0;letter-spacing:-.01em;
    transition:color .2s}
  .c-code{font-size:9.5px;color:var(--muted);letter-spacing:.14em}
  .c-flag{font-size:11px}
  .country.is-hot .c-head h3{color:var(--accent)}

  .items{list-style:none;margin:0;padding:0}
  .item{padding:7px 0;border-top:1px solid rgba(255,255,255,.04)}
  .item:first-child{border-top:none}
  .hit{display:block;text-decoration:none;color:inherit}
  .t{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;
    font-size:13px;line-height:1.5;transition:color .16s}
  .hit:hover .t{color:var(--amber)}
  .o{display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden;
    font-size:10px;color:var(--muted);margin-top:2px}
  .s{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;
    font-size:11px;line-height:1.55;color:rgba(237,234,228,.62);margin-top:4px}
  .m{display:block;font-size:9.5px;color:var(--muted);margin-top:4px;opacity:.75}
  .m b{color:var(--accent);font-variant-numeric:tabular-nums;font-weight:600}
  .m .src{color:inherit;text-decoration:none;border-bottom:1px dotted rgba(255,255,255,.18)}
  .m .src:hover{color:var(--amber)}

  .silent{font-size:10px;color:var(--muted);margin:10px 0 0;padding-left:9px;
    border-left:1px solid var(--accent);line-height:1.45}
  .silent span{margin-left:6px;opacity:.7}
  .offset{font-size:9.5px;color:var(--muted);margin:6px 0 0;opacity:.65}

  /* 入场与切换：面板里的国家依次浮起，不整块闪现 */
  @keyframes riseIn{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
  @keyframes appIn{from{opacity:0}to{opacity:1}}
  .app{animation:appIn .5s ease both}
  .panel.is-on .p-body .country{animation:riseIn .46s cubic-bezier(.2,.7,.2,1) both}
  .panel.is-on .p-body .country:nth-child(1){animation-delay:.02s}
  .panel.is-on .p-body .country:nth-child(2){animation-delay:.06s}
  .panel.is-on .p-body .country:nth-child(3){animation-delay:.10s}
  .panel.is-on .p-body .country:nth-child(4){animation-delay:.14s}
  .panel.is-on .p-body .country:nth-child(5){animation-delay:.18s}

  .country{padding-left:12px;padding-right:10px;border-radius:6px;
    transition:background .25s ease,color .2s}
  /* 从地球点过来的那一国：闪一下，让人知道落在哪 */
  @keyframes flashHit{0%{background:rgba(232,86,47,.22)}
    100%{background:rgba(232,86,47,0)}}
  .country.is-flash{animation:flashHit 1.4s ease-out both}
  .country:hover{background:linear-gradient(90deg,rgba(232,86,47,.07),transparent 70%)}
  .country:hover .c-head h3{color:var(--accent)}


  .live{width:6px;height:6px;border-radius:50%;background:#3FA06A;display:inline-block;
    margin-right:7px;box-shadow:0 0 0 0 rgba(63,160,106,.5);animation:beat 2.6s ease-out infinite}
  @keyframes beat{0%{box-shadow:0 0 0 0 rgba(63,160,106,.45)}
    70%{box-shadow:0 0 0 7px rgba(63,160,106,0)}100%{box-shadow:0 0 0 0 rgba(63,160,106,0)}}

  .brand{background:linear-gradient(92deg,var(--ink),rgba(237,234,228,.55));
    -webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent}

  @media (prefers-reduced-motion:reduce){
    .panel,.country,.tab{transition:none}
    .app,.panel.is-on .p-body .country,.country.is-flash{animation:none}
    .live{animation:none}
  }
`;

const JS = `
(function () {
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var canvas = document.getElementById('globe');
  var ctx = canvas.getContext('2d');
  var dpr = Math.min(1.75, window.devicePixelRatio || 1);

  var rotY = 0, rotX = 0.12;
  var dragRotY = 0, dragRotX = 0.12;
  var hovered = null, focusCode = null;
  var dragging = false, lastX = 0, lastY = 0, moved = 0;
  var w = 0, h = 0, cx = 0, cy = 0, R = 0;
  var needsDraw = true;

  // ---- 陆地 ----
  var LW = LAND.width, LH = LAND.height;
  var bytes = (function () {
    var bin = atob(LAND.data);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  })();

  var land = [];        // 球面用：世界坐标
  var landLL = [];      // 平面地图用：经纬度
  for (var gy = 0; gy < LH; gy += 1) {
    var la = (90 - (gy + 0.5)) * Math.PI / 180;
    var cla = Math.cos(la), sla = Math.sin(la);
    for (var gx = 0; gx < LW; gx += 1) {
      var idx = gy * LW + gx;
      if (!(bytes[idx >> 3] & (1 << (7 - (idx & 7))))) continue;
      var lo = (-180 + (gx + 0.5)) * Math.PI / 180;
      land.push(cla * Math.sin(lo), sla, cla * Math.cos(lo));
      landLL.push(-180 + (gx + 0.5), 90 - (gy + 0.5));
    }
  }

  // ---- 太阳 ----
  var now = new Date();
  var utcHours = now.getUTCHours() + now.getUTCMinutes() / 60;
  var sunLon = (180 - utcHours * 15);
  var dayOfYear = Math.floor((now - new Date(Date.UTC(now.getUTCFullYear(), 0, 0))) / 86400000);
  var decl = -23.44 * Math.cos((2 * Math.PI / 365) * (dayOfYear + 10));
  var sun = {
    x: Math.cos(decl * Math.PI / 180) * Math.sin(sunLon * Math.PI / 180),
    y: Math.sin(decl * Math.PI / 180),
    z: Math.cos(decl * Math.PI / 180) * Math.cos(sunLon * Math.PI / 180)
  };

  // 球面点 x1 = cos(lat)·sin(lon − rotY)，要让经度 L 转到正中，必须 rotY = L。
  // 写成 −L 会把美洲、亚洲直接转到背面去。
  var targetRotY = sunLon * Math.PI / 180;
  var targetRotX = decl * Math.PI / 180;
  rotY = targetRotY; rotX = targetRotX;

  function resize() {
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = Math.floor(w * dpr); canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx = w / 2; cy = h / 2;
    R = Math.min(w, h) * 0.40;
    needsDraw = true;
  }
  window.addEventListener('resize', resize);
  resize();

  function draw(now) {
    ctx.clearRect(0, 0, w, h);

    var ocean = ctx.createRadialGradient(cx - R * .35, cy - R * .4, R * .1, cx, cy, R);
    ocean.addColorStop(0, 'rgba(30,50,76,.98)');
    ocean.addColorStop(.65, 'rgba(15,27,44,.98)');
    ocean.addColorStop(1, 'rgba(9,16,28,.98)');
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fillStyle = ocean; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(120,170,230,.25)'; ctx.lineWidth = 1; ctx.stroke();

    var atmo = ctx.createRadialGradient(cx, cy, R * 0.92, cx, cy, R * 1.22);
    atmo.addColorStop(0, 'rgba(90,140,200,0)');
    atmo.addColorStop(.5, 'rgba(90,140,200,.12)');
    atmo.addColorStop(1, 'rgba(90,140,200,0)');
    ctx.fillStyle = atmo;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.22, 0, Math.PI * 2); ctx.fill();

    var cosY = Math.cos(rotY), sinY = Math.sin(rotY);
    var cosX = Math.cos(rotX), sinX = Math.sin(rotX);

    // 拖动时降采样，保证跟手；静止时全量
    var stride = dragging ? 6 : 3;
    var buckets = [[], [], [], []];

    for (var i = 0; i < land.length; i += stride) {
      var x0 = land[i], y0 = land[i + 1], z0 = land[i + 2];
      var x1 = x0 * cosY - z0 * sinY;
      var z1 = x0 * sinY + z0 * cosY;
      var y1 = y0 * cosX - z1 * sinX;
      var z2 = y0 * sinX + z1 * cosX;
      if (z2 <= 0.03) continue;

      var illum = x0 * sun.x + y0 * sun.y + z0 * sun.z;
      var level = illum > 0.12 ? (z2 > 0.55 ? 0 : 1) : (z2 > 0.45 ? 2 : 3);
      buckets[level].push(cx + x1 * R, cy - y1 * R);
    }

    var styles = ['rgba(250,214,160,.98)', 'rgba(206,160,106,.80)', 'rgba(96,126,166,.85)', 'rgba(66,90,124,.80)'];
    for (var b = 0; b < 4; b += 1) {
      var pts = buckets[b];
      if (!pts.length) continue;
      ctx.fillStyle = styles[b];
      ctx.beginPath();
      for (var k = 0; k < pts.length; k += 2) ctx.rect(pts[k] - 1.3, pts[k + 1] - 1.3, 2.6, 2.6);
      ctx.fill();
    }

    var hits = [];
    for (var p = 0; p < POINTS.length; p += 1) {
      var pt = POINTS[p];
      var plat = pt.lat * Math.PI / 180, plon = pt.lon * Math.PI / 180;
      var vx = Math.cos(plat) * Math.sin(plon), vy = Math.sin(plat), vz = Math.cos(plat) * Math.cos(plon);
      var ax = vx * cosY - vz * sinY;
      var az = vx * sinY + vz * cosY;
      var ay = vy * cosX - az * sinX;
      var zz = vy * sinX + az * cosX;
      if (zz <= 0.03) continue;
      var px = cx + ax * R, py = cy - ay * R;
      hits.push({ code: pt.code, x: px, y: py, name: pt.name, region: pt.region });

      var hot = hovered === pt.code || focusCode === pt.code;
      if (hot) {
        var halo = ctx.createRadialGradient(px, py, 0, px, py, 26);
        halo.addColorStop(0, 'rgba(232,86,47,.55)');
        halo.addColorStop(1, 'rgba(232,86,47,0)');
        ctx.fillStyle = halo;
        ctx.beginPath(); ctx.arc(px, py, 26, 0, Math.PI * 2); ctx.fill();
      }
      // 多国同报的光点带一圈呼吸环：正在扩散的那件事，值得一直在动
      if (pt.top >= 5 && !reduce) {
        var phase = ((now || 0) / 1400 + p * 0.3) % 1;
        ctx.beginPath();
        ctx.arc(px, py, 4 + phase * 12, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(232,86,47,' + (0.38 * (1 - phase)) + ')';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      ctx.beginPath(); ctx.arc(px, py, hot ? 5 : 3, 0, Math.PI * 2);
      ctx.fillStyle = hot ? '#FF6A3D' : '#E8562F'; ctx.fill();
      ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,255,255,' + (hot ? .85 : .4) + ')'; ctx.stroke();

      if (hot) {
        ctx.fillStyle = '#F5F2EC';
        ctx.font = '600 12px -apple-system,"PingFang SC",sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(pt.name, px, py - 13);
      }
    }
    window.__hits = hits;
    needsDraw = false;
  }

  var lastDraw = 0;
  var idleSince = performance.now();

  function loop(now) {
    var d = Math.abs(targetRotY - rotY) + Math.abs(targetRotX - rotX);
    if (d > 0.0015) {
      rotY += (targetRotY - rotY) * 0.14;
      rotX += (targetRotX - rotX) * 0.14;
      needsDraw = true;
      idleSince = now;
    } else if (!dragging && !hovered && !focusCode && now - idleSince > 2600) {
      // 闲下来慢慢转，别让画面死着；转速很低，不抢注意力
      rotY -= 0.00055;
      targetRotY = rotY;
      needsDraw = true;
    }

    if (needsDraw && now - lastDraw > 33) {
      draw(now);
      lastDraw = now;
    }
    requestAnimationFrame(loop);
  }

  function pick(x, y) {
    var best = null, bestD = 24;
    (window.__hits || []).forEach(function (hit) {
      var dd = Math.hypot(hit.x - x, hit.y - y);
      if (dd < bestD) { bestD = dd; best = hit; }
    });
    return best;
  }

  canvas.addEventListener('pointerdown', function (e) {
    dragging = true; moved = 0; lastX = e.clientX; lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', function (e) {
    if (dragging) {
      var dx = e.clientX - lastX, dy = e.clientY - lastY;
      moved += Math.abs(dx) + Math.abs(dy);
      // 向右拖，球面应向右走。x1 = x·cosY − z·sinY，对 rotY 求导为负，
      // 所以这里必须减，加号会让拖动方向整个反过来。
      rotY -= dx * 0.006;
      rotX = Math.max(-0.75, Math.min(0.75, rotX + dy * 0.004));
      targetRotY = rotY; targetRotX = rotX;
      lastX = e.clientX; lastY = e.clientY;
      needsDraw = true;
      return;
    }
    var rect = canvas.getBoundingClientRect();
    var hit = pick(e.clientX - rect.left, e.clientY - rect.top);

    if (hit) {
      // 悬停光点：直接把这个国家转到正面。
      // 转过去之后光标必然离开光点，所以不能因为"此刻没命中"就清焦点，
      // 否则会转到一半又转回去、来回抖。焦点只在移到另一个光点或离开画布时改。
      canvas.style.cursor = 'pointer';
      if (hit.code !== focusCode) {
        focusCode = hit.code;
        rotateToCountry(hit.code);
        document.querySelectorAll('.country').forEach(function (c) {
          c.classList.toggle('is-hot', c.dataset.country === hit.code);
        });
      }
    } else {
      canvas.style.cursor = 'grab';
    }
  });
  canvas.addEventListener('pointerup', function (e) {
    dragging = false;
    needsDraw = true;
    if (moved > 6) return;
    var rect = canvas.getBoundingClientRect();
    var hit = pick(e.clientX - rect.left, e.clientY - rect.top);
    if (hit) setRegion(hit.region, hit.code);
  });
  canvas.addEventListener('pointerleave', function () {
    dragging = false; hovered = null;
    focusCode = null;
    rotateToRegion(activeRegion);
    document.querySelectorAll('.country').forEach(function (c) { c.classList.remove('is-hot'); });
    needsDraw = true;
  });

  // ---------------------------------------------------------------- 背景地图
  var bgc = document.getElementById('bgmap');
  var bgx = bgc.getContext('2d');
  var bgW = 0, bgH = 0;
  var view = { lon: 0, lat: 12, span: 350 };
  var targetView = { lon: 0, lat: 12, span: 350 };

  function resizeBg() {
    bgW = bgc.clientWidth; bgH = bgc.clientHeight;
    bgc.width = Math.floor(bgW * dpr); bgc.height = Math.floor(bgH * dpr);
    bgx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawBg();
  }

  function drawBg() {
    bgx.clearRect(0, 0, bgW, bgH);
    var k = bgW / view.span;
    var ox = bgW / 2 - view.lon * k;
    var oy = bgH / 2 + view.lat * k;
    bgx.fillStyle = 'rgba(186,212,255,.85)';
    bgx.beginPath();
    for (var i = 0; i < landLL.length; i += 2) {
      var px = ox + landLL[i] * k;
      var py = oy - landLL[i + 1] * k;
      if (px < -3 || px > bgW + 3 || py < -3 || py > bgH + 3) continue;
      bgx.rect(px, py, 1.6, 1.6);
    }
    bgx.fill();
  }

  function bgLoop() {
    var dl = targetView.lon - view.lon;
    var dp = targetView.lat - view.lat;
    var ds = targetView.span - view.span;
    if (Math.abs(dl) > 0.02 || Math.abs(dp) > 0.02 || Math.abs(ds) > 0.02) {
      view.lon += dl * 0.14; view.lat += dp * 0.14; view.span += ds * 0.14;
      drawBg();
    }
    requestAnimationFrame(bgLoop);
  }

  window.addEventListener('resize', function () { resize(); resizeBg(); });
  resizeBg();

  // ---------------------------------------------------------------- 切换地区
  var activeRegion = null;
  var regionAverage = {};

  var regionCodes = {};
  POINTS.forEach(function (p) {
    if (!regionCodes[p.region]) regionCodes[p.region] = [];
    regionCodes[p.region].push(p);
  });
  Object.keys(regionCodes).forEach(function (region) {
    var list = regionCodes[region];
    var lon = 0, lat = 0;
    for (var i = 0; i < list.length; i += 1) { lon += list[i].lon; lat += list[i].lat; }
    regionAverage[region] = { lon: lon / list.length, lat: lat / list.length };
  });

  /**
   * 取与当前角度最近的等价目标角。
   *
   * 拖动时 rotY 会一直累加（转三圈就是 +6π），而目标角只在 (-π, π]。
   * 直接插值就会从 6π 慢慢转回 0.5，看起来像"突然转了一整圈"。
   * 所以先把目标角搬回当前角附近，永远走最短的那条路。
   */
  function nearestTurn(target, current) {
    var twoPi = Math.PI * 2;
    var diff = ((target - current) % twoPi + twoPi + Math.PI) % twoPi - Math.PI;
    return current + diff;
  }

  function rotateToCountry(code) {
    for (var i = 0; i < POINTS.length; i += 1) {
      if (POINTS[i].code !== code) continue;
      targetRotY = nearestTurn(POINTS[i].lon * Math.PI / 180, rotY);
      // 纬度按真实值转，才真正"正对"；只在高纬限幅，避免翻过头
      targetRotX = Math.max(-1.1, Math.min(1.1, POINTS[i].lat * Math.PI / 180));
      needsDraw = true;
      return true;
    }
    return false;
  }

  function rotateToRegion(region) {
    var avg = regionAverage[region];
    if (!avg) return;
    targetRotY = nearestTurn(avg.lon * Math.PI / 180, rotY);
    targetRotX = Math.max(-1.1, Math.min(1.1, avg.lat * Math.PI / 180));
    needsDraw = true;
  }

  function setRegion(region, hotCode) {
    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i += 1) {
      var on = tabs[i].dataset.region === region;
      tabs[i].classList.toggle('is-on', on);
      tabs[i].setAttribute('aria-pressed', String(on));
    }
    var panels = document.querySelectorAll('.panel');
    for (var j = 0; j < panels.length; j += 1) {
      panels[j].classList.toggle('is-on', panels[j].dataset.region === region);
    }

    var v = REGION_CENTER[region];
    if (v) {
      targetView.lon = v.lon; targetView.lat = v.lat; targetView.span = v.span;
    }

    activeRegion = region;
    focusCode = hotCode || null;

    // 有具体国家就对谁；没有就回到该地区的平均位置
    if (hotCode && rotateToCountry(hotCode)) {
      // 已对准
    } else {
      rotateToRegion(region);
    }

    document.querySelectorAll('.country').forEach(function (c) {
      c.classList.toggle('is-hot', hotCode && c.dataset.country === hotCode);
    });

    // 切到哪个地区，面板回到顶部；指名到某个国家时，再把它滚进视野并闪一下
    var activePanel = document.querySelector('.panel[data-region="' + region + '"]');
    if (activePanel) activePanel.scrollTop = 0;
    if (hotCode) revealCountry(hotCode);
  }

  /**
   * 把某个国家滚进视野并闪一下。
   * 面板刚切成 is-on，要等一帧再做平滑滚动，否则浏览器算的还是旧的布局。
   */
  function revealCountry(code) {
    var el = document.querySelector('.country[data-country="' + code + '"]');
    if (!el) return;
    requestAnimationFrame(function () {
      var panel = el.closest('.panel');
      if (panel) {
        var top = el.offsetTop - panel.clientHeight / 2 + el.clientHeight / 2;
        panel.scrollTo({ top: Math.max(0, top), behavior: reduce ? 'auto' : 'smooth' });
      } else {
        el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
      }
      el.classList.add('is-flash');
      setTimeout(function () { el.classList.remove('is-flash'); }, 1400);
    });
  }

  document.querySelectorAll('.tab').forEach(function (tab) {
    tab.addEventListener('click', function () { setRegion(tab.dataset.region, null); });
  });

  // 鼠标落在**国家模块**上就定位地球，不再要求精确移到某条标题上
  document.querySelectorAll('.country').forEach(function (block) {
    block.addEventListener('mouseenter', function () {
      focusCode = block.dataset.country;
      rotateToCountry(block.dataset.country);
      document.querySelectorAll('.country').forEach(function (other) {
        other.classList.toggle('is-hot', other === block);
      });
    });
    block.addEventListener('mouseleave', function () {
      focusCode = null;
      rotateToRegion(activeRegion);
      document.querySelectorAll('.country').forEach(function (other) {
        other.classList.remove('is-hot');
      });
    });
  });

  // 初始定位到第一个地区
  var firstTab = document.querySelector('.tab');
  if (firstTab) setRegion(firstTab.dataset.region, null);

  // 「中/原」：有译文就切，没有就置灰
  var langBtn = document.getElementById('lang');
  var swapEls = [].slice.call(document.querySelectorAll('.t[data-zh]'));
  var showingZh = true;

  if (!swapEls.length) {
    langBtn.disabled = true;
    langBtn.classList.add('is-off');
    langBtn.textContent = '原';
    langBtn.title = '未配置翻译，标题即原文';
  } else {
    langBtn.addEventListener('click', function () {
      showingZh = !showingZh;
      document.body.classList.toggle('orig-mode', !showingZh);
      swapEls.forEach(function (el) {
        el.textContent = showingZh ? el.dataset.zh : el.dataset.orig;
        el.setAttribute('lang', showingZh ? 'zh-CN' : (el.dataset.lang || ''));
      });
      langBtn.textContent = showingZh ? '中' : '原';
      langBtn.title = showingZh ? '当前显示译文，点一下看原文' : '当前显示原文，点一下看译文';
    });
  }

  // 顶栏时钟每秒走一次：这是"此刻"，不该停
  var clock = document.getElementById('clock');
  setInterval(function () {
    if (!clock) return;
    clock.textContent = new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false
    }).format(new Date());
  }, 30000);

  requestAnimationFrame(loop);
  requestAnimationFrame(bgLoop);
})();
`;

async function main() {
  const argv = process.argv;
  const dataIndex = argv.indexOf('--data');
  const dataPath = dataIndex === -1 ? 'data/latest.json' : argv[dataIndex + 1];
  const outIndex = argv.indexOf('--out');
  const outPath = outIndex === -1 ? 'docs/mockup-f.html' : argv[outIndex + 1];

  // 支持绝对路径：path.join 遇到绝对路径不会重置，必须 resolve
  const snapshot = JSON.parse(await readFile(path.resolve(ROOT, dataPath), 'utf8'));
  const landmask = JSON.parse(await readFile(path.join(ROOT, 'src/assets/landmask.json'), 'utf8'));
  const html = renderPage(snapshot, landmask);
  await writeFile(path.resolve(ROOT, outPath), html, 'utf8');
  console.log(`已写出 ${outPath}（${Math.round(html.length / 1024)} KB）`);
}

main().catch((error) => {
  console.error('生成失败：', error);
  process.exit(1);
});