#!/usr/bin/env node
/**
 * 前端设计稿生成器（只用于给设计稿，不参与生产渲染）。
 *
 *   node src/scripts/mockup.mjs --variant a --out docs/mockup-a.html
 *   node src/scripts/mockup.mjs --variant b --out docs/mockup-b.html
 *
 * A = 严格按 docs/02-detailed-design.md §11.4 的视觉规范
 * B = 同一套数据，克制成一张"并读表"：去边框、去序号、去强度条
 *
 * 数据取自 data/latest.json，所以看到的行数、标记密度都是真实的。
 */

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

const REGION_LABEL = {
  americas: '美洲',
  europe: '欧洲',
  asia: '亚洲',
  oceania: '大洋洲',
  africa: '非洲',
};

const BAND_LABEL = { close: '与多数国家接近', slight: '略有差异', clear: '明显不同' };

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

function bjTime(iso, withDate = false) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    ...(withDate ? { month: 'numeric', day: 'numeric' } : {}),
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

/** 取该国要展示的条目：按 displayItems 的 eventId 顺序，最多 3 条。 */
function displayedItems(country) {
  const byEvent = new Map(country.items.map((item) => [item.eventId, item]));
  const picked = (country.displayItems || []).map((id) => byEvent.get(id)).filter(Boolean);
  return (picked.length > 0 ? picked : country.items).slice(0, 3);
}

function itemsByRegion(snapshot) {
  const groups = new Map();
  for (const country of snapshot.countries) {
    const region = country.region || 'asia';
    if (!groups.has(region)) groups.set(region, []);
    groups.get(region).push(country);
  }
  const order = ['americas', 'europe', 'asia', 'oceania', 'africa'];
  return [...groups.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
}

// ---------------------------------------------------------------- 共用片段

function marks(item) {
  const out = [];
  if (item.consensusCount >= 2) out.push(`<span class="mark mark-count">${item.consensusCount} 国</span>`);
  if (item.consecutiveDays >= 3) out.push(`<span class="mark">连续 ${item.consecutiveDays} 天</span>`);
  return out.join('');
}

function badgeFor(country) {
  return country.suddenShift?.isShift ? '<span class="badge">较上次突变</span>' : '';
}

function silentLine(country) {
  const silent = country.silentEvent;
  if (!silent) return '';
  return `<p class="silent">本期未包含：${esc(silent.labelZh || silent.label)}<span class="silent-n">（${silent.reportingCountries} 国在报）</span></p>`;
}

function titlePair(item) {
  const translated = item.translation && item.titleDisplay !== item.titleOriginal;
  const head = translated ? item.titleDisplay : item.titleOriginal;
  const tail = translated ? item.titleOriginal : null;
  return { head, tail, lang: translated ? 'zh-CN' : item.lang || '' };
}

// ---------------------------------------------------------------- A：照规范

function renderCardA(country) {
  const items = displayedItems(country)
    .map((item, index) => {
      const { head, tail, lang } = titlePair(item);
      const host = hostOf(item.url);
      const meta = [item.publisher, host].filter(Boolean).map(esc).join(' · ');
      const body = `<span class="rank" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
          <span class="title" lang="${esc(lang)}">${esc(head)}</span>
          ${tail ? `<span class="orig" lang="${esc(item.lang || '')}">${esc(tail)}</span>` : ''}
          ${marks(item)}`;
      const inner = item.linkDecoded
        ? `<a class="item-link" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${body}</a>`
        : `<div class="item-link item-static">${body}</div>`;
      return `<li class="item">
        ${inner}
        <span class="meta">${meta}</span>
      </li>`;
    })
    .join('');

  const offset = country.agendaOffset;
  const intensity = offset ? Math.min(1, offset.value / 0.25) : 0;

  return `<article class="card">
      <header class="card-head">
        <span class="flag" aria-hidden="true">${flag(country.code)}</span>
        <h3>${esc(country.name)}<span class="code">${esc(country.code)}</span></h3>
        ${badgeFor(country)}
      </header>
      <ol class="items">${items}</ol>
      ${silentLine(country)}
      ${offset ? `<div class="offset"><div class="offset-bar" style="--intensity:${intensity.toFixed(2)}"></div>
        <span class="offset-label">议程偏移：${esc(BAND_LABEL[offset.band] || offset.band)}${offset.note ? `，${esc(offset.note)}` : ''}</span></div>` : ''}
    </article>`;
}

function renderA(snapshot) {
  const groups = itemsByRegion(snapshot)
    .map(
      ([region, countries]) => `<h2 class="region">${REGION_LABEL[region] || region}</h2>
      <div class="grid">${countries.map(renderCardA).join('')}</div>`,
    )
    .join('\n');

  const c = snapshot.topConsensus;
  const valid = snapshot.stats.countriesValid;

  return shell({
    title: '世界头条切片 · A（照规范）',
    css: CSS_A,
    body: `
  <a class="skip" href="#main">跳到内容</a>
  <header class="masthead">
    <h1>世界头条切片</h1>
    <nav aria-label="站点"><a href="#" aria-current="page">头条</a><a href="#">状态</a><a href="#">关于</a></nav>
  </header>

  <div class="statusline">
    <span class="dot" aria-hidden="true"></span>
    <p>数据抓取于 <time>${esc(bjTime(snapshot.generatedAt))}</time>，${valid}/${snapshot.countries.length} 国有效</p>
    <span class="sep" aria-hidden="true">·</span>
    <p>下次更新 00:00</p>
  </div>

  ${c ? `<section class="consensus" aria-label="本期共识">
    <span class="tc-label">本期共识</span>
    <span class="tc-event">${esc(c.labelZh || c.label)}</span>
    <span class="tc-count">${c.reportingCountries}/${valid} 国样本在报</span>
  </section>` : ''}

  <main id="main">${groups}</main>

  <footer>
    <p>标题来自 Google News Top Stories 的公开 RSS；本站只做样本展示与算法标注。</p>
    <p>标注为辅助信息，可能存在误差。<a href="#">方法与免责声明</a></p>
  </footer>`,
  });
}

const CSS_A = `
  :root{
    --bg:#FBFAF7; --surface:#FFFFFF; --ink:#17181A; --muted:#6B6F76;
    --hairline:#E6E3DC; --consensus:#8A8F98; --unique:#C2410C; --ok:#15803D;
  }
  @media (prefers-color-scheme: dark){
    :root{ --bg:#141412; --surface:#1C1C19; --ink:#EDEBE5; --muted:#A3A099;
           --hairline:#302F2B; --consensus:#8E8A82; }
  }
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--ink);
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans SC","Hiragino Sans GB","Microsoft YaHei",system-ui,sans-serif;
    line-height:1.5;-webkit-font-smoothing:antialiased}
  .skip{position:absolute;left:-999px}
  .skip:focus{left:8px;top:8px;background:var(--surface);padding:8px}
  .wrap{max-width:1200px;margin:0 auto;padding:28px 20px 56px}
  .masthead{display:flex;align-items:baseline;justify-content:space-between;gap:16px;
    border-bottom:1px solid var(--hairline);padding-bottom:14px}
  .masthead h1{font-size:22px;font-weight:600;margin:0;letter-spacing:-.01em}
  .masthead nav a{color:var(--muted);text-decoration:none;font-size:12px;margin-left:14px}
  .masthead nav a[aria-current]{color:var(--ink)}
  .statusline{display:flex;align-items:center;gap:8px;flex-wrap:wrap;
    font-size:11px;color:var(--muted);padding:10px 0 18px}
  .statusline p{margin:0}
  .dot{width:6px;height:6px;border-radius:50%;background:var(--ok);display:inline-block}
  .sep{color:var(--hairline)}

  .consensus{padding:12px 0 20px;display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}
  .tc-label{font-size:11px;font-weight:500;color:var(--muted);letter-spacing:.08em}
  .tc-event{font-size:14px;font-weight:600}
  .tc-count{font-size:11px;color:var(--consensus);font-variant-numeric:tabular-nums}

  .region{font-size:11px;font-weight:500;color:var(--muted);letter-spacing:.1em;
    margin:26px 0 10px;font-weight:500}
  .grid{display:grid;gap:16px;grid-template-columns:repeat(3,minmax(0,1fr))}
  @media (max-width:1199px){ .grid{grid-template-columns:repeat(2,minmax(0,1fr))} }
  @media (max-width:767px){ .grid{grid-template-columns:1fr} }

  .card{background:var(--surface);border:1px solid var(--hairline);border-radius:8px;
    padding:16px;min-height:210px;display:flex;flex-direction:column}
  .card-head{display:flex;align-items:baseline;gap:8px;margin-bottom:12px}
  .card-head h3{font-size:16px;font-weight:600;margin:0;line-height:1.3}
  .code{font-size:11px;color:var(--muted);margin-left:6px;font-weight:400}
  .flag{font-size:14px}
  .badge{margin-left:auto;font-size:10px;color:var(--unique);border:1px solid var(--unique);
    border-radius:3px;padding:1px 5px;white-space:nowrap}

  .items{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:12px}
  .item-link{display:block;text-decoration:none;color:inherit}
  .item-static{cursor:default}
  .rank{font-size:10px;color:var(--consensus);font-variant-numeric:tabular-nums;margin-right:6px}
  .title{display:block;font-size:14px;line-height:1.45;display:-webkit-box;
    -webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
  .item-link:hover .title{text-decoration:underline;text-decoration-color:var(--hairline)}
  .orig{display:block;font-size:11px;line-height:1.3;color:var(--muted);margin-top:2px;
    display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden}
  .mark{font-size:10px;color:var(--consensus);margin-left:6px;white-space:nowrap}
  .mark-count{font-variant-numeric:tabular-nums}
  .meta{display:block;font-size:10px;color:var(--muted);margin-top:4px}

  .silent{margin:14px 0 0;padding-top:10px;border-top:1px dashed var(--hairline);
    font-size:11px;color:var(--muted)}
  .silent-n{color:var(--consensus)}

  .offset{margin-top:auto;padding-top:12px}
  .offset-bar{height:2px;background:linear-gradient(90deg,
    var(--unique) 0%, var(--unique) calc(var(--intensity) * 100%),
    var(--hairline) calc(var(--intensity) * 100%));
    opacity:calc(.35 + var(--intensity) * .65)}
  .offset-label{display:block;font-size:10px;color:var(--muted);margin-top:6px}

  footer{margin-top:44px;padding-top:16px;border-top:1px solid var(--hairline);
    font-size:11px;color:var(--muted)}
  footer p{margin:0 0 6px}
  footer a{color:var(--muted)}
`;

// ---------------------------------------------------------------- B：克制版

function renderCardB(country) {
  const items = displayedItems(country)
    .map((item) => {
      const { head, tail, lang } = titlePair(item);
      const host = hostOf(item.url);
      const meta = [item.publisher, host].filter(Boolean).map(esc).join(' · ');
      const body = `<span class="title" lang="${esc(lang)}">${esc(head)}</span>${marks(item)}
        ${tail ? `<span class="orig" lang="${esc(item.lang || '')}">${esc(tail)}</span>` : ''}
        <span class="meta">${meta}</span>`;
      return `<li class="item">${item.linkDecoded
        ? `<a class="item-link" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${body}</a>`
        : `<div class="item-link item-static">${body}</div>`}</li>`;
    })
    .join('');

  const offset = country.agendaOffset;
  const silent = country.silentEvent;

  return `<article class="card">
      <header class="card-head">
        <span class="flag" aria-hidden="true">${flag(country.code)}</span>
        <h3>${esc(country.name)}</h3>
        <span class="code">${esc(country.code)}</span>
        ${badgeFor(country)}
      </header>
      <ol class="items">${items}</ol>
      ${silent ? `<p class="silent">本期未包含：${esc(silent.labelZh || silent.label)}<span class="silent-n">${silent.reportingCountries} 国在报</span></p>` : ''}
      ${offset ? `<p class="offset">${esc(BAND_LABEL[offset.band] || offset.band)}${offset.note ? `，${esc(offset.note)}` : ''}</p>` : ''}
    </article>`;
}

function renderB(snapshot) {
  const groups = itemsByRegion(snapshot)
    .map(
      ([region, countries]) => `<h2 class="region"><span>${REGION_LABEL[region] || region}</span></h2>
      <div class="grid">${countries.map(renderCardB).join('')}</div>`,
    )
    .join('\n');

  const c = snapshot.topConsensus;
  const valid = snapshot.stats.countriesValid;

  return shell({
    title: '世界头条切片 · B（克制版）',
    css: CSS_B,
    body: `
  <header class="masthead">
    <h1>世界头条切片</h1>
    <p class="sub">${esc(bjTime(snapshot.generatedAt, true))} · ${valid}/${snapshot.countries.length} 国有效</p>
  </header>

  ${c ? `<section class="consensus">
    <p class="tc-label">本期共识</p>
    <p class="tc-event">${esc(c.labelZh || c.label)}</p>
    <p class="tc-count">${c.reportingCountries}/${valid} 国在报</p>
  </section>` : ''}

  <main>${groups}</main>

  <footer>
    <p>标题来自 Google News Top Stories 的公开 RSS。标注为算法产出，可能存在误差。</p>
    <p><a href="#">方法与免责声明</a> · <a href="#">数据状态</a></p>
  </footer>`,
  });
}

const CSS_B = `
  :root{
    --bg:#FBFAF7; --ink:#17181A; --muted:#6B6F76; --hairline:#E6E3DC;
    --consensus:#8A8F98; --accent:#8C3A20;
  }
  @media (prefers-color-scheme: dark){
    :root{ --bg:#141412; --ink:#EDEBE5; --muted:#A3A099; --hairline:#302F2B;
           --consensus:#8E8A82; --accent:#E0765C; }
  }
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--ink);
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans SC","Hiragino Sans GB","Microsoft YaHei",system-ui,sans-serif;
    line-height:1.6;-webkit-font-smoothing:antialiased}
  .wrap{max-width:1080px;margin:0 auto;padding:44px 22px 64px}

  .masthead{border-bottom:2px solid var(--ink);padding-bottom:12px;margin-bottom:6px}
  .masthead h1{font-size:26px;font-weight:600;margin:0;letter-spacing:-.02em}
  .sub{font-size:11px;color:var(--muted);margin:6px 0 0;font-variant-numeric:tabular-nums}

  .consensus{margin:26px 0 8px;padding-bottom:18px;border-bottom:1px solid var(--hairline)}
  .tc-label{font-size:10px;letter-spacing:.14em;color:var(--accent);margin:0 0 6px}
  .tc-event{font-size:19px;font-weight:600;margin:0;line-height:1.35;letter-spacing:-.01em}
  .tc-count{font-size:11px;color:var(--consensus);margin:6px 0 0;font-variant-numeric:tabular-nums}

  .region{margin:34px 0 4px;display:flex;align-items:center;gap:12px}
  .region span{font-size:10px;letter-spacing:.16em;color:var(--muted)}
  .region::after{content:"";flex:1;height:1px;background:var(--hairline)}

  .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 44px}
  @media (max-width:820px){ .grid{grid-template-columns:1fr} }

  .card{padding:18px 0;border-bottom:1px solid var(--hairline);break-inside:avoid}
  .card-head{display:flex;align-items:baseline;gap:7px;margin-bottom:8px}
  .card-head h3{font-size:14px;font-weight:600;margin:0;letter-spacing:.02em}
  .code{font-size:10px;color:var(--muted);letter-spacing:.08em}
  .flag{font-size:12px}
  .badge{margin-left:auto;font-size:10px;color:var(--accent);letter-spacing:.04em}

  .items{list-style:none;margin:0;padding:0}
  .item{padding:7px 0}
  .item + .item{border-top:1px solid color-mix(in srgb, var(--hairline) 60%, transparent)}
  .item-link{display:block;text-decoration:none;color:inherit}
  .title{font-size:14px;line-height:1.5;display:-webkit-box;-webkit-line-clamp:2;
    -webkit-box-orient:vertical;overflow:hidden}
  .item-link:hover .title{color:var(--accent)}
  .orig{display:block;font-size:11px;color:var(--muted);margin-top:2px;
    display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden}
  .mark{font-size:10px;color:var(--consensus);margin-left:6px;white-space:nowrap}
  .meta{display:block;font-size:10px;color:var(--consensus);margin-top:3px}

  .silent{font-size:11px;color:var(--muted);margin:10px 0 0;padding-left:9px;
    border-left:2px solid var(--hairline)}
  .silent-n{margin-left:6px;color:var(--consensus)}
  .offset{font-size:10px;color:var(--consensus);margin:8px 0 0;letter-spacing:.02em}

  footer{margin-top:48px;padding-top:16px;border-top:1px solid var(--hairline);
    font-size:11px;color:var(--muted)}
  footer p{margin:0 0 6px}
  footer a{color:var(--muted)}
`;

// ---------------------------------------------------------------- 外壳

function shell({ title, css, body }) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${css}</style>
</head>
<body>
<div class="wrap">
${body}
</div>
</body>
</html>`;
}

async function main() {
  const argv = process.argv;
  const variant = (argv[argv.indexOf('--variant') + 1] || 'a').toLowerCase();
  const out = argv[argv.indexOf('--out') + 1] || `docs/mockup-${variant}.html`;

  const snapshot = JSON.parse(await readFile(path.join(ROOT, 'data/latest.json'), 'utf8'));
  const html = variant === 'b' ? renderB(snapshot) : renderA(snapshot);

  await writeFile(path.join(ROOT, out), html, 'utf8');
  console.log(`已写出 ${out}（${Math.round(html.length / 1024)} KB）`);
}

main().catch((error) => {
  console.error('生成失败：', error);
  process.exit(1);
});