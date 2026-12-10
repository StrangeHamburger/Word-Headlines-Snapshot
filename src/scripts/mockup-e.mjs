#!/usr/bin/env node
/**
 * E 稿：可交互地球 + 地区新闻区（设计稿）。
 *
 *   node src/scripts/mockup-e.mjs
 *
 * 进入页面先看到一颗可拖动的地球：15 个国家按真实经纬度落在球面上，
 * 点到任意一个国家，地球会转向它，并跳到下方对应地区的新闻区。
 *
 * 全程无外部请求：星球是 Canvas 手绘的经纬网 + 投影点，
 * 没有任何图片、地图瓦片或第三方库。
 */

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

const REGION_ORDER = ['americas', 'europe', 'asia', 'oceania', 'africa'];
const REGION_LABEL = { americas: '美洲', europe: '欧洲', asia: '亚洲', oceania: '大洋洲', africa: '非洲' };
const REGION_EN = { americas: 'AMERICAS', europe: 'EUROPE', asia: 'ASIA', oceania: 'OCEANIA', africa: 'AFRICA' };

/** 真实经纬度，用来把国家钉到球面上。 */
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

function renderPage(snapshot) {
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
      consensus: Math.max(0, ...country.items.map((item) => item.consensusCount || 0)),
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

<section class="hero" id="hero">
  <canvas id="globe" aria-label="可拖动的地球，点击国家跳到对应地区"></canvas>
  <div class="hero-copy">
    <p class="eyebrow">同一时刻 · ${snapshot.stats.countriesValid}/${snapshot.countries.length} 国</p>
    <h1>拖动地球，<br>看各地此刻在报什么</h1>
    <p class="hint">点击任意光点，跳到该地区的头条</p>
  </div>
  <div class="hero-foot">
    ${consensus ? `<span class="chip-consensus">${consensus.reportingCountries} 国同报 · ${esc(consensus.labelZh || consensus.label).slice(0, 42)}</span>` : ''}
    <span class="scroll-hint">向下滚动</span>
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
${JS}
</script>
</body>
</html>`;
}

const CSS = `
  :root{
    --bg:#06070A; --ink:#EDEAE4; --muted:#79808C; --line:rgba(255,255,255,.08);
    --accent:#E8562F; --accent-2:#F2A03D; --panel:#0B0D12;
  }
  *{box-sizing:border-box}
  html{scroll-behavior:smooth}
  body{margin:0;background:var(--bg);color:var(--ink);line-height:1.6;
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans SC","Microsoft YaHei",system-ui,sans-serif;
    -webkit-font-smoothing:antialiased;overflow-x:hidden}

  /* ---- 顶部 ---- */
  .topbar{position:fixed;top:0;left:0;right:0;z-index:30;display:flex;align-items:center;gap:22px;
    padding:16px 28px;background:linear-gradient(180deg,rgba(6,7,10,.92),rgba(6,7,10,0));
    backdrop-filter:blur(6px)}
  .brand{font-size:12px;letter-spacing:.24em;color:var(--ink);opacity:.85}
  .rnav{margin-left:auto;display:flex;gap:18px}
  .rnav a{color:var(--muted);text-decoration:none;font-size:12px;letter-spacing:.08em;
    transition:color .2s}
  .rnav a:hover,.rnav a.is-on{color:var(--accent)}
  .clock{font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums;letter-spacing:.04em}

  /* ---- 地球 ---- */
  .hero{position:relative;height:100vh;min-height:640px;display:flex;
    align-items:center;justify-content:center;overflow:hidden}
  #globe{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:grab}
  #globe:active{cursor:grabbing}
  .hero-copy{position:relative;z-index:2;text-align:center;pointer-events:none;
    transform:translateY(-6vh)}
  .eyebrow{font-size:11px;letter-spacing:.26em;color:var(--accent);margin:0 0 18px}
  h1{font-size:clamp(30px,4.6vw,54px);line-height:1.12;letter-spacing:-.03em;margin:0;font-weight:600;
    text-shadow:0 2px 40px rgba(0,0,0,.65)}
  .hint{margin:20px 0 0;font-size:12px;color:var(--muted);letter-spacing:.06em}
  .hero-foot{position:absolute;left:0;right:0;bottom:26px;z-index:2;display:flex;
    align-items:center;justify-content:center;gap:16px;flex-wrap:wrap}
  .chip-consensus{font-size:11px;color:var(--ink);border:1px solid var(--line);
    border-radius:999px;padding:6px 14px;background:rgba(11,13,18,.6)}
  .scroll-hint{font-size:10px;letter-spacing:.2em;color:var(--muted);opacity:.7}

  /* ---- 地区区 ---- */
  main{position:relative;z-index:2;background:linear-gradient(180deg,transparent,var(--bg) 12%)}
  .region{max-width:1220px;margin:0 auto;padding:90px 28px 30px;scroll-margin-top:64px}
  .r-head{display:flex;align-items:baseline;gap:16px;border-bottom:1px solid var(--line);
    padding-bottom:14px}
  .r-num{font-size:11px;color:var(--accent);font-variant-numeric:tabular-nums;letter-spacing:.1em}
  .r-head h2{font-size:clamp(22px,3vw,34px);margin:0;font-weight:600;letter-spacing:-.02em}
  .r-en{font-size:10px;letter-spacing:.3em;color:var(--muted)}
  .r-count{margin-left:auto;font-size:11px;color:var(--muted);letter-spacing:.1em}

  .r-body{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0 46px}
  @media (max-width:1000px){.r-body{grid-template-columns:repeat(2,minmax(0,1fr))}}
  @media (max-width:660px){.r-body{grid-template-columns:1fr}}

  .country{padding:26px 0;border-bottom:1px solid var(--line);
    opacity:0;transform:translateY(14px);
    transition:opacity .55s cubic-bezier(.2,.7,.2,1),transform .55s cubic-bezier(.2,.7,.2,1)}
  .country.is-in{opacity:1;transform:none}
  .country.is-hot .c-head h3{color:var(--accent)}

  .c-head{display:flex;align-items:baseline;gap:8px;margin-bottom:10px}
  .c-head h3{font-size:15px;font-weight:600;margin:0;transition:color .2s}
  .c-code{font-size:10px;color:var(--muted);letter-spacing:.12em}
  .c-flag{font-size:12px}

  .items{list-style:none;margin:0;padding:0}
  .item{padding:8px 0;border-top:1px solid rgba(255,255,255,.04)}
  .item:first-child{border-top:none}
  .hit{display:block;text-decoration:none;color:inherit}
  .t{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;
    font-size:13.5px;line-height:1.5;transition:color .18s}
  .hit:hover .t{color:var(--accent)}
  .o{display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden;
    font-size:10.5px;color:var(--muted);margin-top:2px}
  .m{display:block;font-size:10px;color:var(--muted);margin-top:5px;opacity:.8}
  .m b{color:var(--accent);font-variant-numeric:tabular-nums;font-weight:600}

  .silent{font-size:10.5px;color:var(--muted);margin:12px 0 0;padding-left:10px;
    border-left:1px solid var(--accent);line-height:1.5}
  .silent span{margin-left:8px;opacity:.7}
  .offset{font-size:10px;color:var(--muted);margin:8px 0 0;opacity:.75}

  footer{max-width:1220px;margin:40px auto 0;padding:26px 28px 70px;border-top:1px solid var(--line);
    font-size:11px;color:var(--muted)}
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

  var rotY = -0.6, rotX = 0.28;
  var velY = 0.0016, velX = 0;
  var dragging = false, lastX = 0, lastY = 0, moved = 0;
  var hovered = null;
  var focusCode = null;
  var w = 0, h = 0, cx = 0, cy = 0, R = 0, dpr = Math.min(2, window.devicePixelRatio || 1);

  function resize() {
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = Math.floor(w * dpr); canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx = w / 2; cy = h / 2;
    R = Math.min(w, h) * 0.34;
  }
  window.addEventListener('resize', resize);
  resize();

  function project(lat, lon) {
    var la = lat * Math.PI / 180, lo = lon * Math.PI / 180;
    var x = Math.cos(la) * Math.sin(lo);
    var y = Math.sin(la);
    var z = Math.cos(la) * Math.cos(lo);

    var cy1 = Math.cos(rotY), sy1 = Math.sin(rotY);
    var x1 = x * cy1 - z * sy1;
    var z1 = x * sy1 + z * cy1;

    var cx1 = Math.cos(rotX), sx1 = Math.sin(rotX);
    var y1 = y * cx1 - z1 * sx1;
    var z2 = y * sx1 + z1 * cx1;

    return { x: cx + x1 * R, y: cy - y1 * R, z: z2 };
  }

  function ring(latFixed, isMeridian, value) {
    ctx.beginPath();
    var started = false;
    for (var a = -180; a <= 180; a += 3) {
      var p = isMeridian ? project(a, value) : project(value, a);
      if (p.z > 0) {
        if (!started) { ctx.moveTo(p.x, p.y); started = true; }
        else ctx.lineTo(p.x, p.y);
      } else {
        started = false;
      }
    }
    ctx.stroke();
  }

  function draw() {
    ctx.clearRect(0, 0, w, h);

    // 球体：中心一点极淡的暖光，像被照到的一面
    var g = ctx.createRadialGradient(cx - R * .3, cy - R * .35, R * .1, cx, cy, R * 1.15);
    g.addColorStop(0, 'rgba(242,160,61,.10)');
    g.addColorStop(.55, 'rgba(20,24,34,.55)');
    g.addColorStop(1, 'rgba(6,7,10,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.12, 0, Math.PI * 2); ctx.fill();

    // 经纬网
    ctx.lineWidth = 1;
    for (var lat = -60; lat <= 60; lat += 30) {
      ctx.strokeStyle = 'rgba(255,255,255,' + (lat === 0 ? '.14' : '.055') + ')';
      ring(lat, false);
    }
    for (var lon = -180; lon < 180; lon += 30) {
      ctx.strokeStyle = 'rgba(255,255,255,.045)';
      ring(lon, true);
    }

    // 国家光点
    var hitList = [];
    POINTS.forEach(function (p) {
      var s = project(p.lat, p.lon);
      if (s.z <= 0.02) return;
      hitList.push({ code: p.code, x: s.x, y: s.y, name: p.name, region: p.region, z: s.z });

      var depth = Math.max(0, Math.min(1, s.z));
      var isHot = hovered === p.code || focusCode === p.code;
      var radius = isHot ? 5.5 : 3.2;

      if (isHot) {
        var halo = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, 26);
        halo.addColorStop(0, 'rgba(232,86,47,.45)');
        halo.addColorStop(1, 'rgba(232,86,47,0)');
        ctx.fillStyle = halo;
        ctx.beginPath(); ctx.arc(s.x, s.y, 26, 0, Math.PI * 2); ctx.fill();
      }

      ctx.beginPath();
      ctx.arc(s.x, s.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = isHot ? '#E8562F' : 'rgba(242,160,61,' + (0.35 + depth * 0.5) + ')';
      ctx.fill();

      if (isHot) {
        ctx.fillStyle = '#EDEAE4';
        ctx.font = '600 12px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(p.name, s.x, s.y - 12);
      }
    });

    window.__hits = hitList;
    return hitList;
  }

  function frame() {
    if (!dragging) {
      rotY += velY;
      rotX += velX;
      velX *= 0.94;
      rotX = Math.max(-0.7, Math.min(0.7, rotX));
      if (Math.abs(velY) < 0.0006 && !reduce) velY += (0.0016 - velY) * 0.02;
    }
    // 有目标国家时，缓慢转向它的经度
    if (focusCode) {
      var target = POINTS.filter(function (p) { return p.code === focusCode; })[0];
      if (target) {
        var want = -target.lon * Math.PI / 180;
        var diff = ((want - rotY + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        rotY += diff * 0.06;
        velY *= 0.9;
      }
    }
    draw();
    requestAnimationFrame(frame);
  }

  function pick(x, y) {
    var best = null, bestD = 30;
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
    var mx = e.clientX - rect.left, my = e.clientY - rect.top;

    if (dragging) {
      var dx = e.clientX - lastX, dy = e.clientY - lastY;
      moved += Math.abs(dx) + Math.abs(dy);
      rotY += dx * 0.006;
      rotX = Math.max(-0.7, Math.min(0.7, rotX + dy * 0.004));
      velY = dx * 0.0006;
      velX = dy * 0.0002;
      lastX = e.clientX; lastY = e.clientY;
      return;
    }
    var hit = pick(mx, my);
    hovered = hit ? hit.code : null;
    canvas.style.cursor = hit ? 'pointer' : 'grab';
  });
  canvas.addEventListener('pointerup', function (e) {
    dragging = false;
    if (moved > 6) return; // 是拖动，不是点击
    var rect = canvas.getBoundingClientRect();
    var hit = pick(e.clientX - rect.left, e.clientY - rect.top);
    if (hit) {
      focusCode = hit.code;
      var target = document.getElementById('region-' + hit.region);
      if (target) target.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
      highlightCountry(hit.code);
    }
  });
  canvas.addEventListener('pointerleave', function () {
    dragging = false; hovered = null; focusCode = null;
    document.querySelectorAll('.country').forEach(function (c) { c.classList.remove('is-hot'); });
  });

  function reduced() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function highlightCountry(code) {
    document.querySelectorAll('.country').forEach(function (c) {
      c.classList.toggle('is-hot', c.dataset.country === code);
    });
  }

  // 卡片入场
  var cards = [].slice.call(document.querySelectorAll('.country'));
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var i = cards.indexOf(entry.target);
        setTimeout(function () { entry.target.classList.add('is-in'); }, Math.min(i, 14) * 40);
        io.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -12% 0px' });
    cards.forEach(function (c) { io.observe(c); });
    setTimeout(function () { cards.forEach(function (c) { c.classList.add('is-in'); }); }, 2200);
  } else {
    cards.forEach(function (c) { c.classList.add('is-in'); });
  }

  // 悬停标题 → 地球转向这个国家
  document.querySelectorAll('.item').forEach(function (item) {
    item.addEventListener('mouseenter', function () { focusCode = item.dataset.country; });
    item.addEventListener('mouseleave', function () { focusCode = null; });
  });

  // 顶部地区导航：滚到对应区，并高亮
  document.querySelectorAll('.rnav a').forEach(function (link) {
    link.addEventListener('click', function (e) {
      e.preventDefault();
      var region = link.dataset.region;
      var target = document.getElementById('region-' + region);
      if (target) target.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
      document.querySelectorAll('.rnav a').forEach(function (a) { a.classList.remove('is-on'); });
      link.classList.add('is-on');
      focusCode = (POINTS.filter(function (p) { return p.region === region; })[0] || {}).code || null;
    });
  });

  requestAnimationFrame(frame);
})();
`;

async function main() {
  const snapshot = JSON.parse(await readFile(path.join(ROOT, 'data/latest.json'), 'utf8'));
  const html = renderPage(snapshot);
  const out = path.join(ROOT, 'docs/mockup-e.html');
  await writeFile(out, html, 'utf8');
  console.log(`已写出 docs/mockup-e.html（${Math.round(html.length / 1024)} KB）`);
}

main().catch((error) => {
  console.error('生成失败：', error);
  process.exit(1);
});