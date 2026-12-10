#!/usr/bin/env node
/**
 * E 稿：可交互地球 + 地区新闻区（设计稿）。
 *
 *   node src/scripts/mockup-e.mjs
 *
 * 地球不是经纬网格，是用 1° 陆地掩膜画出来的点阵星球（src/assets/landmask.json）。
 * 明暗按真实太阳位置计算：此刻地球哪半边是白天，它就亮着。
 *
 * 零外部请求：没有 three.js、没有地图瓦片、没有图片。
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

      const body = `<span class="t" lang="${translated ? 'zh-CN' : esc(item.lang || '')}">${esc(head)}</span>
        ${tail ? `<span class="o" lang="${esc(item.lang || '')}">${esc(tail)}</span>` : ''}
        <span class="m">${esc(item.publisher || '')}${marks.length ? ` · ${marks.join(' · ')}` : ''}</span>`;

      return `<li class="item" data-country="${esc(country.code)}">${item.linkDecoded
        ? `<a class="hit" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${body}</a>`
        : `<div class="hit">${body}</div>`}</li>`;
    })
    .join('');

  const offset = country.agendaOffset;
  const silent = country.silentEvent;

  return `<article class="country" data-country="${esc(country.code)}">
    <div class="c-inner">
      <header class="c-head">
        <span class="c-flag">${flag(country.code)}</span>
        <h3>${esc(country.name)}</h3>
        <span class="c-code">${esc(country.code)}</span>
      </header>
      <ol class="items">${rows}</ol>
      ${silent ? `<p class="silent">本期未包含 ${esc(silent.labelZh || silent.label)}<span>${silent.reportingCountries} 国在报</span></p>` : ''}
      ${offset ? `<p class="offset">议程${esc(BAND_LABEL[offset.band] || offset.band)}${offset.note ? ` · ${esc(offset.note)}` : ''}</p>` : ''}
    </div>
  </article>`;
}

function regionSection(region, countries) {
  return `<section class="region" id="region-${region}" data-region="${region}">
    <header class="r-head">
      <span class="r-num">${String(REGION_ORDER.indexOf(region) + 1).padStart(2, '0')}</span>
      <h2>${REGION_LABEL[region] || region}</h2>
      <span class="r-en">${REGION_EN[region] || ''}</span>
      <span class="r-count">${countries.length} 国</span>
    </header>
    <div class="r-body">${countries.map(countryBlock).join('')}</div>
  </section>`;
}

function renderPage(snapshot, landmask) {
  const regions = new Map();
  for (const country of snapshot.countries) {
    const region = REGION_ORDER.includes(country.region) ? country.region : 'asia';
    if (!regions.has(region)) regions.set(region, []);
    regions.get(region).push(country);
  }

  const sections = REGION_ORDER
    .filter((region) => regions.has(region))
    .map((region) => regionSection(region, regions.get(region)))
    .join('');

  const nav = REGION_ORDER
    .filter((region) => regions.has(region))
    .map((region) => `<a href="#region-${region}" data-region="${region}">${REGION_LABEL[region]}</a>`)
    .join('');

  const points = snapshot.countries
    .filter((country) => GEO[country.code])
    .map((country) => ({
      code: country.code,
      name: country.name,
      region: REGION_ORDER.includes(country.region) ? country.region : 'asia',
      lon: GEO[country.code][0],
      lat: GEO[country.code][1],
      top: Math.max(0, ...country.items.map((item) => item.consensusCount || 0)),
    }));

  const consensus = snapshot.topConsensus;

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>世界头条切片</title>
<style>${CSS}</style>
</head>
<body>

<header class="topbar">
  <span class="brand">世界头条切片</span>
  <nav class="rnav" aria-label="按地区跳转">${nav}</nav>
  <span class="clock">${esc(bjTime(snapshot.generatedAt))} 北京</span>
</header>

<canvas id="bgmap" aria-hidden="true"></canvas>

<section class="hero" id="hero">
  <canvas id="globe" aria-label="可拖动的地球，点击国家跳到对应地区"></canvas>
  <div class="hero-copy">
    <p class="eyebrow">同一时刻 · ${snapshot.stats.countriesValid}/${snapshot.countries.length} 国 · 每国前 15 条</p>
    <h1>拖动这颗星球</h1>
    <p class="sub">亮着的半边是此刻的白天。点任意光点，跳到那个地区的头条。</p>
  </div>
  <div class="hero-foot">
    ${consensus ? `<span class="chip">${consensus.reportingCountries} 国同报 · ${esc(consensus.labelZh || consensus.label).slice(0, 40)}</span>` : ''}
    <span class="hint">拖动旋转 · 点击跳转</span>
  </div>
</section>

<main>
${sections}
</main>

<footer>
  <p>标题来自 Google News Top Stories 的公开 RSS。标注由算法产出，可能存在误差。</p>
  <p><a href="about.html">方法与免责声明</a> · <a href="status.html">数据状态</a></p>
</footer>

<script>
var POINTS = ${JSON.stringify(points)};
var LAND = ${JSON.stringify({ width: landmask.width, height: landmask.height, data: landmask.data })};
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
  html{scroll-behavior:smooth}
  body{margin:0;background:var(--bg);color:var(--ink);line-height:1.6;
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans SC","Microsoft YaHei",system-ui,sans-serif;
    -webkit-font-smoothing:antialiased;overflow-x:hidden}

  .topbar{position:fixed;top:0;left:0;right:0;z-index:30;display:flex;align-items:center;gap:22px;
    padding:16px 30px;background:linear-gradient(180deg,rgba(5,6,10,.94),rgba(5,6,10,0))}
  .brand{font-size:12px;letter-spacing:.26em;opacity:.8}
  .rnav{margin-left:auto;display:flex;gap:20px}
  .rnav a{color:var(--muted);text-decoration:none;font-size:12px;letter-spacing:.1em;transition:color .2s}
  .rnav a:hover,.rnav a.is-on{color:var(--accent)}
  .clock{font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}

  .hero{position:relative;height:100vh;min-height:680px;overflow:hidden}
  #globe{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:grab}
  #globe:active{cursor:grabbing}
  .hero-copy{position:absolute;left:0;right:0;top:11vh;z-index:2;text-align:center;
    pointer-events:none}
  .eyebrow{font-size:11px;letter-spacing:.28em;color:var(--amber);margin:0 0 16px;opacity:.85}
  h1{font-size:clamp(28px,4.2vw,50px);line-height:1.1;letter-spacing:-.03em;margin:0;font-weight:600;
    text-shadow:0 2px 50px rgba(0,0,0,.85)}
  .sub{margin:16px auto 0;font-size:13px;color:var(--muted);max-width:30em;
    text-shadow:0 1px 20px rgba(0,0,0,.9)}
  .hero-foot{position:absolute;left:0;right:0;bottom:24px;z-index:2;display:flex;
    align-items:center;justify-content:center;gap:18px;flex-wrap:wrap}
  .chip{font-size:11px;border:1px solid var(--line);border-radius:999px;padding:6px 15px;
    background:rgba(10,12,17,.7);color:var(--ink)}
  .hint{font-size:10px;letter-spacing:.22em;color:var(--muted);opacity:.6}

  /* 背景地图：固定在视口，随所在地区平移缩放 */
  #bgmap{position:fixed;inset:0;width:100%;height:100%;z-index:0;
    opacity:.15;pointer-events:none}
  main{position:relative;z-index:2}
  .region{max-width:1240px;margin:0 auto;padding:96px 30px 24px;scroll-margin-top:70px}
  .r-head{display:flex;align-items:baseline;gap:16px;padding-bottom:16px;
    border-bottom:1px solid var(--line);position:relative}
  .r-head::after{content:"";position:absolute;left:0;bottom:-1px;width:64px;height:2px;
    background:linear-gradient(90deg,var(--accent),transparent)}
  .r-num{font-size:11px;color:var(--accent);letter-spacing:.1em;font-variant-numeric:tabular-nums}
  .r-head h2{font-size:clamp(22px,3vw,34px);margin:0;font-weight:600;letter-spacing:-.02em}
  .r-en{font-size:10px;letter-spacing:.32em;color:var(--muted)}
  .r-count{margin-left:auto;font-size:11px;color:var(--muted);letter-spacing:.1em}

  .r-body{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0 48px}
  @media (max-width:1040px){.r-body{grid-template-columns:repeat(2,minmax(0,1fr))}}
  @media (max-width:680px){.r-body{grid-template-columns:1fr}}

  .country{padding:1px 0;opacity:0;transform:translateY(16px);
    transition:opacity .6s cubic-bezier(.2,.7,.2,1),transform .6s cubic-bezier(.2,.7,.2,1)}
  .country.is-in{opacity:1;transform:none}
  .c-inner{padding:24px 0 22px;border-bottom:1px solid var(--line);position:relative}
  .c-inner::before{content:"";position:absolute;left:-14px;top:26px;bottom:22px;width:1px;
    background:transparent;transition:background .25s}
  .country.is-hot .c-inner::before{background:var(--accent)}
  .country.is-hot .c-head h3{color:var(--accent)}

  .c-head{display:flex;align-items:baseline;gap:8px;margin-bottom:10px}
  .c-head h3{font-size:15px;font-weight:600;margin:0;transition:color .2s}
  .c-code{font-size:10px;color:var(--muted);letter-spacing:.14em}
  .c-flag{font-size:12px}

  .items{list-style:none;margin:0;padding:0}
  .item{padding:8px 0;border-top:1px solid rgba(255,255,255,.045)}
  .item:first-child{border-top:none}
  .hit{display:block;text-decoration:none;color:inherit}
  .t{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;
    font-size:13.5px;line-height:1.5;transition:color .18s}
  .hit:hover .t{color:var(--amber)}
  .o{display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden;
    font-size:10.5px;color:var(--muted);margin-top:2px}
  .m{display:block;font-size:10px;color:var(--muted);margin-top:5px;opacity:.75}
  .m b{color:var(--accent);font-variant-numeric:tabular-nums;font-weight:600}

  .silent{font-size:10.5px;color:var(--muted);margin:12px 0 0;padding-left:11px;
    border-left:1px solid var(--accent);line-height:1.5}
  .silent span{margin-left:8px;opacity:.7}
  .offset{font-size:10px;color:var(--muted);margin:8px 0 0;opacity:.7}

  footer{max-width:1240px;margin:40px auto 0;padding:26px 30px 70px;
    border-top:1px solid var(--line);font-size:11px;color:var(--muted)}
  footer p{margin:0 0 6px}
  footer a{color:var(--muted)}

  @media (prefers-reduced-motion:reduce){
    html{scroll-behavior:auto}
    .country{opacity:1;transform:none;transition:none}
  }
`;

const JS = `
(function () {
  var canvas = document.getElementById('globe');
  var ctx = canvas.getContext('2d');
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var rotY = 0, rotX = 0.1;
  var velY = 0.0016, velX = 0;
  var dragging = false, lastX = 0, lastY = 0, moved = 0;
  var hovered = null, focusCode = null;
  var w = 0, h = 0, cx = 0, cy = 0, R = 0;
  var dpr = Math.min(2, window.devicePixelRatio || 1);

  var LW = LAND.width, LH = LAND.height;
  var bytes = (function () {
    var bin = atob(LAND.data);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  })();

  // 陆地格 → 世界坐标，一次性预计算
  var land = [];
  var landLL = [];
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

  // 太阳方向：由当前 UTC 推算出此刻的直射点
  var now = new Date();
  var utcHours = now.getUTCHours() + now.getUTCMinutes() / 60;
  var sunLon = (180 - utcHours * 15) * Math.PI / 180;
  var dayOfYear = Math.floor((now - new Date(Date.UTC(now.getUTCFullYear(), 0, 0))) / 86400000);
  var decl = (-23.44 * Math.cos((2 * Math.PI / 365) * (dayOfYear + 10))) * Math.PI / 180;
  var sun = {
    x: Math.cos(decl) * Math.sin(sunLon),
    y: Math.sin(decl),
    z: Math.cos(decl) * Math.cos(sunLon)
  };

  function resize() {
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = Math.floor(w * dpr); canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx = w / 2;
    cy = h * 0.60;
    R = Math.min(w * 0.30, h * 0.34);
  }
  window.addEventListener('resize', resize);
  resize();

  // 一开始就让昼面朝向观察者，否则夜里看过去整颗球是暗的
  rotY = -sunLon;
  rotX = -decl * 0.6;

  var cosY = 1, sinY = 0, cosX = 1, sinX = 0;

  function sph(lat, lon) {
    var la = lat * Math.PI / 180, lo = lon * Math.PI / 180;
    return { x: Math.cos(la) * Math.sin(lo), y: Math.sin(la), z: Math.cos(la) * Math.cos(lo) };
  }

  function proj(v) {
    var x1 = v.x * cosY - v.z * sinY;
    var z1 = v.x * sinY + v.z * cosY;
    var y1 = v.y * cosX - z1 * sinX;
    var z2 = v.y * sinX + z1 * cosX;
    return { x: cx + x1 * R, y: cy - y1 * R, z: z2 };
  }

  // 固定星点（种子固定，刷新不会乱跳）
  var STARS = [];
  (function () {
    var seed = 20261210;
    function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
    for (var i = 0; i < 140; i += 1) STARS.push(rnd() * 4000, rnd() * 3000, rnd() < 0.2 ? 2 : 1);
  })();

  function draw() {
    ctx.clearRect(0, 0, w, h);

    // 一层很淡的星点，只提供纵深，不抢戏
    ctx.fillStyle = 'rgba(255,255,255,.22)';
    for (var st = 0; st < STARS.length; st += 3) {
      ctx.fillRect(STARS[st], STARS[st + 1], STARS[st + 2], STARS[st + 2]);
    }

    // 海洋底色：没有它，夜面就是一片黑，看不出这是个球
    var ocean = ctx.createRadialGradient(cx - R * .35, cy - R * .35, R * .1, cx, cy, R);
    ocean.addColorStop(0, 'rgba(26,44,68,.95)');
    ocean.addColorStop(.7, 'rgba(13,24,40,.95)');
    ocean.addColorStop(1, 'rgba(9,16,28,.95)');
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fillStyle = ocean; ctx.fill();

    // 边缘光：让轮廓永远可辨
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(120,170,230,.22)'; ctx.lineWidth = 1; ctx.stroke();

    var atmo = ctx.createRadialGradient(cx, cy, R * 0.9, cx, cy, R * 1.28);
    atmo.addColorStop(0, 'rgba(80,130,190,0)');
    atmo.addColorStop(.5, 'rgba(80,130,190,.10)');
    atmo.addColorStop(1, 'rgba(80,130,190,0)');
    ctx.fillStyle = atmo;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.28, 0, Math.PI * 2); ctx.fill();

    cosY = Math.cos(rotY); sinY = Math.sin(rotY);
    cosX = Math.cos(rotX); sinX = Math.sin(rotX);

    // 极淡的经纬网：只画正面，给球一层体积
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255,255,255,.045)';
    for (var glat = -60; glat <= 60; glat += 30) {
      ctx.beginPath();
      var started = false;
      for (var q = -180; q <= 180; q += 4) {
        var gv = sph(glat, q);
        var gp = proj(gv);
        if (gp.z > 0) { if (!started) { ctx.moveTo(gp.x, gp.y); started = true; } else ctx.lineTo(gp.x, gp.y); }
        else started = false;
      }
      ctx.stroke();
    }
    for (var glon = -180; glon < 180; glon += 30) {
      ctx.beginPath();
      var started2 = false;
      for (var q2 = -90; q2 <= 90; q2 += 4) {
        var gv2 = sph(q2, glon);
        var gp2 = proj(gv2);
        if (gp2.z > 0) { if (!started2) { ctx.moveTo(gp2.x, gp2.y); started2 = true; } else ctx.lineTo(gp2.x, gp2.y); }
        else started2 = false;
      }
      ctx.stroke();
    }

    var buckets = [[], [], [], []];
    var size = 2.6;

    for (var i = 0; i < land.length; i += 3) {
      var x0 = land[i], y0 = land[i + 1], z0 = land[i + 2];

      var x1 = x0 * cosY - z0 * sinY;
      var z1 = x0 * sinY + z0 * cosY;
      var y1 = y0 * cosX - z1 * sinX;
      var z2 = y0 * sinX + z1 * cosX;
      if (z2 <= 0.02) continue;

      var illum = x0 * sun.x + y0 * sun.y + z0 * sun.z;
      var level = illum > 0.12 ? (z2 > 0.55 ? 0 : 1) : (z2 > 0.45 ? 2 : 3);
      buckets[level].push(cx + x1 * R, cy - y1 * R);
    }

    var styles = [
      'rgba(250,214,160,0.98)',
      'rgba(206,160,106,0.80)',
      'rgba(96,126,166,0.85)',
      'rgba(66,90,124,0.80)'
    ];
    for (var b = 0; b < buckets.length; b += 1) {
      var pts = buckets[b];
      if (pts.length === 0) continue;
      ctx.fillStyle = styles[b];
      ctx.beginPath();
      for (var k = 0; k < pts.length; k += 2) {
        ctx.rect(pts[k] - size / 2, pts[k + 1] - size / 2, size, size);
      }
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
      if (zz <= 0.02) continue;

      var px = cx + ax * R, py = cy - ay * R;
      hits.push({ code: pt.code, x: px, y: py, name: pt.name, region: pt.region, top: pt.top });

      var hot = hovered === pt.code || focusCode === pt.code;
      if (hot) {
        var halo = ctx.createRadialGradient(px, py, 0, px, py, 30);
        halo.addColorStop(0, 'rgba(232,86,47,.5)');
        halo.addColorStop(1, 'rgba(232,86,47,0)');
        ctx.fillStyle = halo;
        ctx.beginPath(); ctx.arc(px, py, 30, 0, Math.PI * 2); ctx.fill();
      }

      ctx.beginPath();
      ctx.arc(px, py, hot ? 5 : 3, 0, Math.PI * 2);
      ctx.fillStyle = hot ? '#FF6A3D' : '#E8562F';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255,255,255,' + (hot ? .8 : .35) + ')';
      ctx.stroke();

      if (hot) {
        ctx.fillStyle = '#F5F2EC';
        ctx.font = '600 12px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(pt.name, px, py - 14);
        ctx.fillStyle = 'rgba(245,242,236,.65)';
        ctx.font = '10px ui-monospace,Consolas,monospace';
        ctx.fillText(pt.top >= 2 ? pt.top + ' 国同报' : '本地事件', px, py + 20);
      }
    }

    window.__hits = hits;
  }

  function frame() {
    if (!dragging) {
      rotY += velY;
      rotX += velX;
      velX *= 0.93;
      rotX = Math.max(-0.75, Math.min(0.75, rotX));
      if (Math.abs(velY) < 0.0007 && !reduce) velY += (0.0017 - velY) * 0.02;
    }
    if (focusCode) {
      var target = null;
      for (var i = 0; i < POINTS.length; i += 1) {
        if (POINTS[i].code === focusCode) target = POINTS[i];
      }
      if (target) {
        var want = -target.lon * Math.PI / 180;
        var diff = ((want - rotY + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        rotY += diff * 0.07;
        velY *= 0.9;
      }
    }
    draw();
    requestAnimationFrame(frame);
  }

  function pick(x, y) {
    var best = null, bestD = 26;
    (window.__hits || []).forEach(function (hit) {
      var d = Math.hypot(hit.x - x, hit.y - y);
      if (d < bestD) { bestD = d; best = hit; }
    });
    return best;
  }

  canvas.addEventListener('pointerdown', function (e) {
    dragging = true; moved = 0; lastX = e.clientX; lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', function (e) {
    var rect = canvas.getBoundingClientRect();
    if (dragging) {
      var dx = e.clientX - lastX, dy = e.clientY - lastY;
      moved += Math.abs(dx) + Math.abs(dy);
      rotY += dx * 0.006;
      rotX = Math.max(-0.75, Math.min(0.75, rotX + dy * 0.004));
      velY = dx * 0.0007;
      velX = dy * 0.0002;
      lastX = e.clientX; lastY = e.clientY;
      return;
    }
    var hit = pick(e.clientX - rect.left, e.clientY - rect.top);
    hovered = hit ? hit.code : null;
    canvas.style.cursor = hit ? 'pointer' : 'grab';
  });
  canvas.addEventListener('pointerup', function (e) {
    dragging = false;
    if (moved > 6) return;
    var rect = canvas.getBoundingClientRect();
    var hit = pick(e.clientX - rect.left, e.clientY - rect.top);
    if (!hit) return;
    focusCode = hit.code;
    var section = document.getElementById('region-' + hit.region);
    if (section) section.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    document.querySelectorAll('.country').forEach(function (c) {
      c.classList.toggle('is-hot', c.dataset.country === hit.code);
    });
  });
  canvas.addEventListener('pointerleave', function () {
    dragging = false; hovered = null; focusCode = null;
    document.querySelectorAll('.country').forEach(function (c) { c.classList.remove('is-hot'); });
  });

  var cards = [].slice.call(document.querySelectorAll('.country'));
  if ('IntersectionObserver' in window && !reduce) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var i = cards.indexOf(entry.target);
        setTimeout(function () { entry.target.classList.add('is-in'); }, Math.min(i, 14) * 45);
        io.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -12% 0px' });
    cards.forEach(function (c) { io.observe(c); });
    setTimeout(function () { cards.forEach(function (c) { c.classList.add('is-in'); }); }, 2400);
  } else {
    cards.forEach(function (c) { c.classList.add('is-in'); });
  }

  document.querySelectorAll('.item').forEach(function (item) {
    item.addEventListener('mouseenter', function () { focusCode = item.dataset.country; });
    item.addEventListener('mouseleave', function () { focusCode = null; });
  });

  document.querySelectorAll('.rnav a').forEach(function (link) {
    link.addEventListener('click', function (e) {
      e.preventDefault();
      var region = link.dataset.region;
      var section = document.getElementById('region-' + region);
      if (section) section.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      document.querySelectorAll('.rnav a').forEach(function (a) { a.classList.remove('is-on'); });
      link.classList.add('is-on');
      for (var i = 0; i < POINTS.length; i += 1) {
        if (POINTS[i].region === region) { focusCode = POINTS[i].code; break; }
      }
    });
  });

  // ---------------------------------------------------------------- 背景地区地图
  //
  // 固定在视口后面的一层平面世界地图。滚到哪个地区，就平滑推近到那个地区，
  // 这样"背景"跟内容是对应的，不是一张随机的底纹。
  var bgc = document.getElementById('bgmap');
  var bgx = bgc.getContext('2d');
  var bgW = 0, bgH = 0;

  var REGION_VIEW = {
    hero: { lon: 0, lat: 12, span: 360 },
    americas: { lon: -100, lat: 12, span: 150 },
    europe: { lon: 14, lat: 50, span: 70 },
    asia: { lon: 96, lat: 28, span: 130 },
    oceania: { lon: 146, lat: -25, span: 72 },
    africa: { lon: 18, lat: 2, span: 72 }
  };
  var view = { lon: 0, lat: 12, span: 360 };
  var target = { lon: 0, lat: 12, span: 360 };

  function resizeBg() {
    bgW = bgc.clientWidth; bgH = bgc.clientHeight;
    bgc.width = Math.floor(bgW * dpr); bgc.height = Math.floor(bgH * dpr);
    bgx.setTransform(dpr, 0, 0, dpr, 0, 0);
    target.span = view.span;
    drawBg(true);
  }

  function drawBg(force) {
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

  function updateBg() {
    var dl = target.lon - view.lon;
    var dp = target.lat - view.lat;
    var ds = target.span - view.span;
    if (Math.abs(dl) < 0.03 && Math.abs(dp) < 0.03 && Math.abs(ds) < 0.03) return;
    view.lon += dl * 0.10;
    view.lat += dp * 0.10;
    view.span += ds * 0.10;
    drawBg();
  }

  window.addEventListener('resize', resizeBg);
  resizeBg();

  if ('IntersectionObserver' in window) {
    var bgIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var region = entry.target.dataset.region || 'hero';
        var v = REGION_VIEW[region] || REGION_VIEW.hero;
        target.lon = v.lon; target.lat = v.lat; target.span = v.span;
      });
    }, { rootMargin: '-45% 0px -45% 0px' });
    document.querySelectorAll('.region').forEach(function (section) { bgIO.observe(section); });
    var heroEl = document.getElementById('hero');
    if (heroEl) bgIO.observe(heroEl);
  }

  requestAnimationFrame(frame);
  (function bgFrame() { updateBg(); requestAnimationFrame(bgFrame); })();
})();
`;

async function main() {
  const snapshot = JSON.parse(await readFile(path.join(ROOT, 'data/latest.json'), 'utf8'));
  const landmask = JSON.parse(await readFile(path.join(ROOT, 'src/assets/landmask.json'), 'utf8'));
  const html = renderPage(snapshot, landmask);
  await writeFile(path.join(ROOT, 'docs/mockup-e.html'), html, 'utf8');
  console.log(`已写出 docs/mockup-e.html（${Math.round(html.length / 1024)} KB，陆地 ${landmask.landCells} 格）`);
}

main().catch((error) => {
  console.error('生成失败：', error);
  process.exit(1);
});