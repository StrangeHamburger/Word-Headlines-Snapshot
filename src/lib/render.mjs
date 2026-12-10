/**
 * 生产渲染：一屏一地区的栏目式页面 + 可交互地球。
 *
 * 零外部请求：地球的陆地是内联的 1° 掩膜（src/assets/landmask.json），
 * 没有地图瓦片、没有 three.js、没有图片、没有 Web Font。
 *
 * 内容默认可见：入场动效只在 JS 可用时接管（html.js），
 * 脚本被拦或浏览器不支持时，页面仍然完整可读。
 */

import { DISPLAY_ITEMS, CONSECUTIVE_TAG } from './constants.mjs';
import { SITE_NAME, headMeta } from './site.mjs';

const BANNED_WORDS = ['沉默', '封锁', '审查'];

const REGION_ORDER = ['americas', 'europe', 'asia', 'oceania', 'africa'];
const REGION_LABEL = {
  americas: '美洲', europe: '欧洲', asia: '亚洲', oceania: '大洋洲', africa: '非洲', others: '其他',
};
const BAND_LABEL = { close: '与多数国家接近', slight: '略有差异', clear: '明显不同' };

/** 国家在球面上的位置。真实经纬度，用于把光点钉到地球上。 */
const GEO = {
  US: [-98, 39], CA: [-106, 56], MX: [-102, 23], BR: [-51, -10],
  ES: [-4, 40], GB: [-2, 54], FR: [2, 47], DE: [10, 51], IT: [12, 42],
  ZA: [24, -29], IN: [78, 22], ID: [113, -2], AU: [133, -25], KR: [128, 36], JP: [138, 36],
};

/** 背景地图的取景：中心经纬度与经度跨度。 */
const REGION_VIEW = {
  americas: { lon: -100, lat: 12, span: 150 },
  europe: { lon: 14, lat: 50, span: 70 },
  asia: { lon: 96, lat: 28, span: 130 },
  oceania: { lon: 146, lat: -25, span: 72 },
  africa: { lon: 18, lat: 2, span: 72 },
};

export function escapeHtml(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  );
}

/** ISO 3166-1 alpha-2 → 国旗 emoji。 */
export function flagEmoji(code) {
  const upper = String(code || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(upper)) return '🏳️';
  return String.fromCodePoint(...[...upper].map((char) => 0x1f1e6 + char.charCodeAt(0) - 65));
}

/** 时间统一按北京时间展示。 */
export function formatSlot(iso, withDate = false) {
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

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/** 先按字符截断再交给 escapeHtml：截在 &amp; 中间会吐出半个实体。 */
function clipText(value, max) {
  const text = String(value ?? '').trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1)}…`;
}

/**
 * 内联进 <script> 的 JSON。
 *
 * 标题里出现 `</script>` 会把整段脚本提前截断，顺手把 < 与行分隔符转义掉。
 */
function jsJson(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function displayItemsOf(country) {
  const byEvent = new Map(country.items.map((item) => [item.eventId, item]));
  const picked = (country.displayItems || []).map((id) => byEvent.get(id)).filter(Boolean);
  const list = picked.length > 0 ? picked : country.items;
  return list.slice(0, DISPLAY_ITEMS);
}

/** 地区缺失或写错时归到「其他」——不要悄悄塞进亚洲，那是在编数据。 */
function regionOf(country) {
  return Object.hasOwn(REGION_LABEL, country.region) ? country.region : 'others';
}

// ---------------------------------------------------------------- 条目

function renderItem(country, item) {
  // 判据只看「展示标题是否与原文不同」。不要依赖 item.translation：
  // 旧快照、--offline 跑出来的快照都没有这个字段，而标题明明已经翻了。
  const translated = Boolean(item.titleDisplay) && item.titleDisplay !== item.titleOriginal;
  const head = translated ? item.titleDisplay : item.titleOriginal;
  const tail = translated ? item.titleOriginal : null;

  const marks = [];
  if (item.consensusCount >= 2) marks.push(`<b>${item.consensusCount}</b> 国`);
  if (item.consecutiveDays >= CONSECUTIVE_TAG) marks.push(`连续 ${item.consecutiveDays} 天`);

  // 标题进事件档案（站内），来源单独保留外链。
  // 解不出真实域名的条目：标题仍是纯文本，来源不给链接（D25）。
  const titleHref = item.eventId ? `event.html?e=${encodeURIComponent(item.eventId)}` : null;
  // data-zh / data-orig 供「中／原」按钮就地切换，不用重新请求
  const swap = translated
    ? ` data-zh="${escapeHtml(item.titleDisplay)}" data-orig="${escapeHtml(item.titleOriginal)}" data-lang="${escapeHtml(item.lang || '')}"`
    : '';
  const titleInner = `<span class="t" lang="${translated ? 'zh-CN' : escapeHtml(item.lang || '')}"${swap}>${escapeHtml(head)}</span>
        ${tail ? `<span class="o" lang="${escapeHtml(item.lang || '')}">${escapeHtml(tail)}</span>` : ''}
        ${item.summary ? `<span class="s">${escapeHtml(item.summary)}</span>` : ''}`;

  const title = titleHref
    ? `<a class="hit" href="${escapeHtml(titleHref)}">${titleInner}</a>`
    : `<div class="hit">${titleInner}</div>`;

  const source = item.linkDecoded && /^https?:\/\//.test(item.url || '')
    ? `<a class="src" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.publisher || hostOf(item.url) || '')}</a>`
    : escapeHtml(item.publisher || '');

  return `<li class="item" data-country="${escapeHtml(country.code)}">${title}
      <span class="m">${source}${marks.length ? ` · ${marks.join(' · ')}` : ''}</span></li>`;
}

function renderCountry(country, slot) {
  const items = displayItemsOf(country);
  const empty = items.length === 0;
  const offset = country.agendaOffset;
  const silent = country.silentEvent;
  // 这一国这次根本没取到数：整块压暗并说清楚，别让人以为「今天没新闻」
  const failed = country.status?.ok === false;
  const emptyText = failed ? '本期未取到数据' : '本期没有可展示的条目';
  // 突变是跨时点的判断，不是国别属性。
  // comparedTo 与本快照的 slot 相同时说明是同一时间窗里的重跑，eventId 会整体重算，
  // 那种"两百分百不同"是聚类的产物，不是新闻变了——不能挂到页面上。
  const shift = country.suddenShift;
  const shifted = shift?.isShift === true && shift.comparedTo !== slot;

  return `<article class="country${failed ? ' is-failed' : ''}" data-country="${escapeHtml(country.code)}">
    <header class="c-head">
      <span class="c-flag">${flagEmoji(country.code)}</span>
      <h3>${escapeHtml(country.name)}</h3>
      <span class="c-code">${escapeHtml(country.code)}</span>${shifted
        ? '<span class="c-shift" title="与上一次快照相比，事件集合与议题分布都明显变化">较上次突变</span>'
        : ''}
    </header>
    ${empty ? `<p class="empty">${emptyText}</p>` : `<ol class="items">${items.map((item) => renderItem(country, item)).join('')}</ol>`}
    ${silent ? `<p class="silent">本期未包含 ${escapeHtml(silent.labelZh || silent.label)}<span>${silent.reportingCountries} 国在报</span></p>` : ''}
    ${offset ? `<p class="offset">议程${escapeHtml(BAND_LABEL[offset.band] || offset.band)}${offset.note ? ` · ${escapeHtml(offset.note)}` : ''}</p>` : ''}
  </article>`;
}

// ---------------------------------------------------------------- 页面

/**
 * @param {object} snapshot  §5.3 契约
 * @param {{landmask: object}} options
 */
export function renderHtml(snapshot, options = {}) {
  const landmask = options.landmask || { width: 0, height: 0, data: '' };
  const countries = snapshot.countries || [];
  const regions = new Map();
  for (const country of countries) {
    const region = regionOf(country);
    if (!regions.has(region)) regions.set(region, []);
    regions.get(region).push(country);
  }

  const activeRegions = [...REGION_ORDER, 'others'].filter((region) => regions.has(region));
  const tabs = activeRegions
    .map((region, index) => `<button class="tab${index === 0 ? ' is-on' : ''}" type="button" data-region="${region}"
      aria-pressed="${index === 0}">${REGION_LABEL[region]}</button>`)
    .join('');

  const panels = activeRegions
    .map((region, index) => `<section class="panel${index === 0 ? ' is-on' : ''}" data-region="${region}">
      <h2 class="sr">${REGION_LABEL[region]}</h2>
      <div class="p-body">${regions.get(region).map((country) => renderCountry(country, snapshot.slot)).join('')}</div>
    </section>`)
    .join('');

  const points = snapshot.countries
    .filter((country) => GEO[country.code])
    .map((country) => ({
      code: country.code,
      name: country.name,
      region: regionOf(country),
      lon: GEO[country.code][0],
      lat: GEO[country.code][1],
      top: Math.max(0, ...country.items.map((item) => item.consensusCount || 0)),
    }));

  const consensus = snapshot.topConsensus;
  const valid = snapshot.stats?.countriesValid ?? snapshot.countries.length;
  const slotLabel = formatSlot(snapshot.slot, true);
  // 标题与 description 同源（design §11.9）：链接预览只有这一行字能说明「这是什么 + 几点的数据」
  const pageTitle = slotLabel
    ? `${SITE_NAME} · ${valid} 国头条样本 ${slotLabel}`
    : `${SITE_NAME} · ${valid} 国头条样本`;
  const description = `${valid} 个国家的头条并排看：哪些事件大家都在报，哪些只有个别地方在报。${
    slotLabel ? `更新于 ${slotLabel}（北京时间）。` : ''
  }`;

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${headMeta({ title: pageTitle, description })}
<!-- 分享图与固定域名暂时都没有：宁缺不假，不写占位值 -->
<script>document.documentElement.classList.add('js')</script>
<style>${CSS}</style>
</head>
<body>
<canvas id="bgmap" aria-hidden="true"></canvas>
<div class="app">
  <header class="bar">
    <a class="brand" href="index.html">${SITE_NAME}</a>
    <nav class="tabs" aria-label="地区">${tabs}</nav>
    <button class="lang" id="lang" type="button" title="切换译文／原文" aria-label="切换译文与原文">中</button>
    <span class="meta"><i class="live" aria-hidden="true"></i><span id="clock">${escapeHtml(formatSlot(snapshot.generatedAt))}</span> 北京 · ${valid}/${snapshot.countries.length} 国</span>
    <a class="lnk" href="about.html">关于</a>
    <a class="lnk" href="status.html">状态</a>
  </header>

  <main class="stage">
    <noscript><p class="nojs">地区切换与地球需要 JavaScript；内容本身不需要——下面按地区依次排开。</p></noscript>
    <section class="globe-pane">
      <canvas id="globe" aria-label="可拖动的地球，点击国家切换到该地区"></canvas>
      <div class="globe-cap">
        ${consensus
          ? `<span class="cap-k">${consensus.reportingCountries} 国同报</span><span class="cap-t">${escapeHtml(clipText(consensus.labelZh || consensus.label, 46))}</span>`
          : '<span class="cap-k">本期没有跨区共识</span>'}
      </div>
      <p class="globe-hint">拖动旋转 · 悬停光点转到正面 · 点击切地区</p>
    </section>

    <section class="panel-pane">${panels}</section>
  </main>
</div>

<script>
var POINTS = ${jsJson(points)};
var LAND = ${jsJson({ width: landmask.width, height: landmask.height, data: landmask.data })};
var REGION_CENTER = ${jsJson(REGION_VIEW)};
${JS}
</script>
</body>
</html>`;
}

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
        url: item.linkDecoded ? item.url : null,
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
})}
<style>${EVENT_CSS}</style>
</head>
<body>
<div class="app">
  <header class="bar">
    <a class="back" href="index.html">← 回到头条</a>
    <span class="brand">事件档案</span>
    <span class="meta">${escapeHtml(formatSlot(snapshot.generatedAt, true))} 北京</span>
    <a class="lnk" href="about.html">关于</a>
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

const CSS = `
  :root{
    --bg:#05060A; --ink:#EDEAE4; --muted:#79808C; --line:rgba(255,255,255,.08);
    --accent:#E8562F; --amber:#F2A03D;
  }
  *{box-sizing:border-box}
  /* 只给屏幕阅读器的地区标题；视觉上的地区名由标签页承担 */
  .sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;
    clip-path:inset(50%);white-space:nowrap;border:0}
  html,body{height:100%;margin:0;overflow:hidden}
  body{background:var(--bg);color:var(--ink);line-height:1.6;
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans SC","Microsoft YaHei",system-ui,sans-serif;
    -webkit-font-smoothing:antialiased}

  #bgmap{position:fixed;inset:0;width:100%;height:100%;z-index:0;opacity:.14;pointer-events:none}
  .app{position:relative;z-index:1;height:100%;display:flex;flex-direction:column}

  .bar{display:flex;align-items:center;gap:24px;padding:16px 26px;
    border-bottom:1px solid var(--line);flex:0 0 auto}
  .brand{font-size:12px;letter-spacing:.26em;opacity:.8;white-space:nowrap;
    color:var(--ink);text-decoration:none}
  .tabs{display:flex;align-items:baseline;gap:0;margin-left:10px;overflow-x:auto;scrollbar-width:none}
  .tabs::-webkit-scrollbar{display:none}
  .tab{background:none;border:0;color:var(--muted);font-size:12px;letter-spacing:.16em;
    padding:2px 16px;cursor:pointer;white-space:nowrap;position:relative;transition:color .2s}
  .tab + .tab::before{content:"";position:absolute;left:0;top:5px;bottom:5px;width:1px;background:var(--line)}
  .tab:hover{color:var(--ink)}
  .tab.is-on{color:var(--amber)}
  .tab.is-on::after{content:"";position:absolute;left:16px;right:16px;bottom:-2px;height:1px;background:var(--amber)}
  .lang{margin-left:auto;background:none;border:1px solid var(--line);color:var(--muted);
    font-size:11px;line-height:1;padding:5px 9px;border-radius:4px;cursor:pointer;letter-spacing:.08em;
    transition:color .18s,border-color .18s}
  .lang:hover{color:var(--ink);border-color:var(--muted)}
  .lang.is-off{opacity:.4;cursor:not-allowed}
  body.orig-mode .o{display:none}
  .lnk{font-size:11px;color:var(--muted);text-decoration:none;white-space:nowrap;
    border-bottom:1px solid transparent;transition:color .18s,border-color .18s}
  .lnk:hover{color:var(--ink);border-bottom-color:var(--line)}
  @media (max-width:760px){.meta{display:none}}
  .meta{font-size:11px;color:var(--muted);white-space:nowrap;font-variant-numeric:tabular-nums}
  .live{width:6px;height:6px;border-radius:50%;background:#3FA06A;display:inline-block;
    margin-right:7px;animation:beat 2.6s ease-out infinite}
  @keyframes beat{0%{box-shadow:0 0 0 0 rgba(63,160,106,.45)}
    70%{box-shadow:0 0 0 7px rgba(63,160,106,0)}100%{box-shadow:0 0 0 0 rgba(63,160,106,0)}}

  .stage{flex:1 1 auto;display:grid;grid-template-columns:minmax(0,.92fr) minmax(0,1.08fr);min-height:0}
  @media (max-width:900px){.stage{grid-template-columns:1fr;grid-template-rows:40vh 1fr}}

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
    opacity:0;transform:translateY(8px);pointer-events:none;transition:opacity .32s ease,transform .32s ease}
  .panel.is-on{opacity:1;transform:none;pointer-events:auto}
  .panel::-webkit-scrollbar{width:8px}
  .panel::-webkit-scrollbar-thumb{background:rgba(255,255,255,.09);border-radius:4px}
  .p-body{max-width:640px}
  @media (max-width:900px){.p-body{max-width:none}}

  .country{padding:22px 0 20px;border-bottom:1px solid rgba(255,255,255,.055);
    padding-left:12px;padding-right:10px;border-radius:6px;
    transition:background .25s ease,color .2s}
  .country:hover{background:linear-gradient(90deg,rgba(232,86,47,.07),transparent 70%)}
  .country:hover .c-head h3{color:var(--accent)}
  .country.is-hot .c-head h3{color:var(--accent)}
  @keyframes flashHit{0%{background:rgba(232,86,47,.22)}100%{background:rgba(232,86,47,0)}}
  .country.is-flash{animation:flashHit 1.4s ease-out both}

  .c-head{display:flex;align-items:baseline;gap:9px;margin-bottom:10px}
  .c-head h3{font-size:17px;font-weight:600;margin:0;letter-spacing:-.01em;transition:color .2s}
  .c-code{font-size:9.5px;color:var(--muted);letter-spacing:.14em}
  .c-shift{font-size:9px;letter-spacing:.1em;color:var(--amber);padding:1px 5px;border-radius:3px;
    border:1px solid rgba(242,160,61,.4);white-space:nowrap}
  .c-flag{font-size:11px}

  .items{list-style:none;margin:0;padding:0}
  .item{padding:8px 0;border-top:1px solid rgba(255,255,255,.045)}
  .item:first-child{border-top:none}
  .hit{display:block;text-decoration:none;color:inherit}
  .t{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;
    font-size:13.5px;line-height:1.5;transition:color .16s}
  .hit:hover .t{color:var(--amber)}
  .o{display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden;
    font-size:10.5px;color:var(--muted);margin-top:2px}
  .s{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;
    font-size:11px;line-height:1.55;color:rgba(237,234,228,.62);margin-top:4px}
  .m{display:block;font-size:9.5px;color:var(--muted);margin-top:4px;opacity:.75}
  .m b{color:var(--accent);font-variant-numeric:tabular-nums;font-weight:600}
  .m .src{color:inherit;text-decoration:none;border-bottom:1px dotted rgba(255,255,255,.18)}
  .m .src:hover{color:var(--amber)}

  .empty{font-size:12px;color:var(--muted);margin:8px 0 0}
  .nojs{margin:0;padding:10px 26px;font-size:12px;color:var(--muted);
    border-bottom:1px solid var(--line)}
  .country.is-failed{opacity:.5}
  .country.is-failed .c-head h3{color:var(--muted)}
  .silent{font-size:10.5px;color:var(--muted);margin:12px 0 0;padding-left:11px;
    border-left:1px solid var(--accent);line-height:1.5}
  .silent span{margin-left:8px;opacity:.7}
  .offset{font-size:10px;color:var(--muted);margin:8px 0 0;opacity:.7}

  @keyframes riseIn{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
  @keyframes appIn{from{opacity:0}to{opacity:1}}
  .js .app{animation:appIn .5s ease both}
  .js .panel.is-on .p-body .country{animation:riseIn .46s cubic-bezier(.2,.7,.2,1) both}
  .js .panel.is-on .p-body .country:nth-child(1){animation-delay:.02s}
  .js .panel.is-on .p-body .country:nth-child(2){animation-delay:.06s}
  .js .panel.is-on .p-body .country:nth-child(3){animation-delay:.10s}
  .js .panel.is-on .p-body .country:nth-child(4){animation-delay:.14s}
  .js .panel.is-on .p-body .country:nth-child(5){animation-delay:.18s}

  /* 没有脚本：面板回到正常流，所有地区依次排开；地球与标签无从交互，让位 */
  html:not(.js) .stage{display:block;overflow-y:auto}
  html:not(.js) .globe-pane{display:none}
  html:not(.js) .tabs,html:not(.js) .lang,html:not(.js) .live{display:none}
  html:not(.js) .panel-pane{overflow:visible}
  html:not(.js) .panel{position:static;opacity:1;transform:none;pointer-events:auto;
    padding:26px 22px 10px}
  html:not(.js) .panel + .panel{border-top:1px solid var(--line)}
  /* 没有脚本时地区标签页也消失，让 .sr 标题直接显示出来，免得读者失去分区线索 */
  html:not(.js) .panel .sr{position:static;width:auto;height:auto;margin:0 0 10px;clip-path:none;
    overflow:visible;white-space:normal;font-size:10px;letter-spacing:.2em;color:var(--muted)}

  @media (prefers-reduced-motion:reduce){
    .panel,.country,.tab{transition:none}
    .js .app,.js .panel.is-on .p-body .country,.country.is-flash,.live{animation:none}
  }
`;

const JS = `
(function () {
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var TWO_PI = Math.PI * 2;

  var canvas = document.getElementById('globe');
  var ctx = canvas.getContext('2d');
  var dpr = Math.min(1.75, window.devicePixelRatio || 1);

  var rotY = 0, rotX = 0.12, targetRotY = 0, targetRotX = 0.12;
  var focusCode = null, dragging = false, moved = 0, lastX = 0, lastY = 0;
  var w = 0, h = 0, cx = 0, cy = 0, R = 0, needsDraw = true;

  // 背景地图的视角：跟地球分开，随地区平移缩放
  var view = { lon: 0, lat: 12, span: 350 };
  var targetView = { lon: 0, lat: 12, span: 350 };

  var LW = LAND.width, LH = LAND.height;
  var bytes = (function () {
    var bin = atob(LAND.data);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  })();

  var land = [], landLL = [];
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

  // 太阳直射点：此刻哪半边是白天，就亮哪半边
  var now = new Date();
  var utcHours = now.getUTCHours() + now.getUTCMinutes() / 60;
  var sunLon = 180 - utcHours * 15;
  var dayOfYear = Math.floor((now - new Date(Date.UTC(now.getUTCFullYear(), 0, 0))) / 86400000);
  var decl = -23.44 * Math.cos((TWO_PI / 365) * (dayOfYear + 10));
  var sun = {
    x: Math.cos(decl * Math.PI / 180) * Math.sin(sunLon * Math.PI / 180),
    y: Math.sin(decl * Math.PI / 180),
    z: Math.cos(decl * Math.PI / 180) * Math.cos(sunLon * Math.PI / 180)
  };

  targetRotY = sunLon * Math.PI / 180;
  targetRotX = decl * Math.PI / 180;
  rotY = targetRotY;
  rotX = targetRotX;

  function nearestTurn(target, current) {
    // 拖动会让 rotY 累加，目标角却只在 (-π, π]。取最近的等价角，避免绕整圈。
    var diff = ((target - current) % TWO_PI + TWO_PI + Math.PI) % TWO_PI - Math.PI;
    return current + diff;
  }

  function resize() {
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = Math.floor(w * dpr); canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx = w / 2; cy = h / 2; R = Math.min(w, h) * 0.40;
    needsDraw = true;
  }
  window.addEventListener('resize', resize);
  resize();

  function draw(t) {
    ctx.clearRect(0, 0, w, h);

    var ocean = ctx.createRadialGradient(cx - R * .35, cy - R * .4, R * .1, cx, cy, R);
    ocean.addColorStop(0, 'rgba(30,50,76,.98)');
    ocean.addColorStop(.65, 'rgba(15,27,44,.98)');
    ocean.addColorStop(1, 'rgba(9,16,28,.98)');
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TWO_PI); ctx.fillStyle = ocean; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TWO_PI);
    ctx.strokeStyle = 'rgba(120,170,230,.25)'; ctx.lineWidth = 1; ctx.stroke();

    var atmo = ctx.createRadialGradient(cx, cy, R * 0.92, cx, cy, R * 1.22);
    atmo.addColorStop(0, 'rgba(90,140,200,0)');
    atmo.addColorStop(.5, 'rgba(90,140,200,.12)');
    atmo.addColorStop(1, 'rgba(90,140,200,0)');
    ctx.fillStyle = atmo;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.22, 0, TWO_PI); ctx.fill();

    var cosY = Math.cos(rotY), sinY = Math.sin(rotY);
    var cosX = Math.cos(rotX), sinX = Math.sin(rotX);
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

      var hot = focusCode === pt.code;
      if (hot) {
        var halo = ctx.createRadialGradient(px, py, 0, px, py, 26);
        halo.addColorStop(0, 'rgba(232,86,47,.55)');
        halo.addColorStop(1, 'rgba(232,86,47,0)');
        ctx.fillStyle = halo;
        ctx.beginPath(); ctx.arc(px, py, 26, 0, TWO_PI); ctx.fill();
      }
      if (pt.top >= 5 && !reduce) {
        var phase = ((t || 0) / 1400 + p * 0.3) % 1;
        ctx.beginPath(); ctx.arc(px, py, 4 + phase * 12, 0, TWO_PI);
        ctx.strokeStyle = 'rgba(232,86,47,' + (0.38 * (1 - phase)) + ')';
        ctx.lineWidth = 1.2; ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(px, py, hot ? 5 : 3, 0, TWO_PI);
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

  var lastDraw = 0, idleSince = performance.now();
  function loop(t) {
    var d = Math.abs(targetRotY - rotY) + Math.abs(targetRotX - rotX);
    if (d > 0.0015) {
      rotY += (targetRotY - rotY) * 0.14;
      rotX += (targetRotX - rotX) * 0.14;
      needsDraw = true; idleSince = t;
    } else if (!dragging && !focusCode && t - idleSince > 2600) {
      rotY -= 0.00055; targetRotY = rotY; needsDraw = true;
    }
    if (needsDraw && t - lastDraw > 33) { draw(t); lastDraw = t; }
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

  var activeRegion = null;
  var regionAverage = {};
  var regionCodes = {};
  POINTS.forEach(function (p) {
    if (!regionCodes[p.region]) regionCodes[p.region] = [];
    regionCodes[p.region].push(p);
  });
  Object.keys(regionCodes).forEach(function (region) {
    var list = regionCodes[region], lon = 0, lat = 0;
    for (var i = 0; i < list.length; i += 1) { lon += list[i].lon; lat += list[i].lat; }
    regionAverage[region] = { lon: lon / list.length, lat: lat / list.length };
  });

  function rotateToCountry(code) {
    for (var i = 0; i < POINTS.length; i += 1) {
      if (POINTS[i].code !== code) continue;
      targetRotY = nearestTurn(POINTS[i].lon * Math.PI / 180, rotY);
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

  function revealCountry(code) {
    var el = document.querySelector('.country[data-country="' + code + '"]');
    if (!el) return;
    requestAnimationFrame(function () {
      var panel = el.closest('.panel');
      if (panel) {
        var top = el.offsetTop - panel.clientHeight / 2 + el.clientHeight / 2;
        panel.scrollTo({ top: Math.max(0, top), behavior: reduce ? 'auto' : 'smooth' });
      }
      el.classList.add('is-flash');
      setTimeout(function () { el.classList.remove('is-flash'); }, 1400);
    });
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
    if (v) { targetView.lon = v.lon; targetView.lat = v.lat; targetView.span = v.span; }

    activeRegion = region;
    focusCode = hotCode || null;
    if (!(hotCode && rotateToCountry(hotCode))) rotateToRegion(region);

    document.querySelectorAll('.country').forEach(function (c) {
      c.classList.toggle('is-hot', Boolean(hotCode) && c.dataset.country === hotCode);
    });

    var activePanel = document.querySelector('.panel[data-region="' + region + '"]');
    if (activePanel) activePanel.scrollTop = 0;
    if (hotCode) revealCountry(hotCode);
  }

  canvas.addEventListener('pointerdown', function (e) {
    dragging = true; moved = 0; lastX = e.clientX; lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', function (e) {
    if (dragging) {
      var dx = e.clientX - lastX, dy = e.clientY - lastY;
      moved += Math.abs(dx) + Math.abs(dy);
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
    dragging = false; needsDraw = true;
    if (moved > 6) return;
    var rect = canvas.getBoundingClientRect();
    var hit = pick(e.clientX - rect.left, e.clientY - rect.top);
    if (hit) setRegion(hit.region, hit.code);
  });
  canvas.addEventListener('pointerleave', function () {
    dragging = false; focusCode = null;
    rotateToRegion(activeRegion);
    document.querySelectorAll('.country').forEach(function (c) { c.classList.remove('is-hot'); });
    needsDraw = true;
  });

  // 背景地图：随地区平移缩放
  var bgc = document.getElementById('bgmap');
  var bgx = bgc.getContext('2d');
  var bgW = 0, bgH = 0;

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
    var dl = targetView.lon - view.lon, dp = targetView.lat - view.lat, ds = targetView.span - view.span;
    if (Math.abs(dl) > 0.02 || Math.abs(dp) > 0.02 || Math.abs(ds) > 0.02) {
      view.lon += dl * 0.14; view.lat += dp * 0.14; view.span += ds * 0.14;
      drawBg();
    }
    requestAnimationFrame(bgLoop);
  }
  window.addEventListener('resize', function () { resize(); resizeBg(); });
  resizeBg();

  document.querySelectorAll('.tab').forEach(function (tab) {
    tab.addEventListener('click', function () { setRegion(tab.dataset.region, null); });
  });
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
      document.querySelectorAll('.country').forEach(function (other) { other.classList.remove('is-hot'); });
    });
  });

  // 「中／原」：有译文就切，没有就置灰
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
    });
  }

  var clock = document.getElementById('clock');
  setInterval(function () {
    if (!clock) return;
    clock.textContent = new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false
    }).format(new Date());
  }, 30000);

  var firstTab = document.querySelector('.tab');
  if (firstTab) setRegion(firstTab.dataset.region, null);

  requestAnimationFrame(loop);
  requestAnimationFrame(bgLoop);
})();
`;

const EVENT_CSS = `
  :root{--bg:#05060A;--ink:#EDEAE4;--muted:#79808C;--line:rgba(255,255,255,.08);--accent:#E8562F;--amber:#F2A03D}
  *{box-sizing:border-box}
  html,body{height:100%;margin:0}
  body{background:var(--bg);color:var(--ink);line-height:1.6;
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans SC","Microsoft YaHei",system-ui,sans-serif}
  .app{height:100%;display:flex;flex-direction:column}
  .bar{display:flex;align-items:center;gap:20px;padding:16px 30px;border-bottom:1px solid var(--line)}
  .back{color:var(--muted);text-decoration:none;font-size:12px;letter-spacing:.08em}
  .back:hover{color:var(--accent)}
  .brand{font-size:12px;letter-spacing:.24em;opacity:.8}
  .meta{margin-left:auto;font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}
  .lnk{font-size:11px;color:var(--muted);text-decoration:none;white-space:nowrap}
  .lnk:hover{color:var(--accent)}
  main{flex:1;overflow-y:auto;padding:40px 30px 80px}
  .wrap{max-width:860px;margin:0 auto}
  .loading{color:var(--muted);font-size:13px}
  .kicker{font-size:11px;letter-spacing:.22em;color:var(--accent);margin:0 0 14px}
  h1{font-size:clamp(22px,3.4vw,34px);line-height:1.28;letter-spacing:-.02em;margin:0 0 6px;font-weight:600}
  .sub{font-size:13px;color:var(--muted);margin:0 0 26px}
  .facts{display:flex;gap:26px;flex-wrap:wrap;padding:16px 0;margin-bottom:8px;
    border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
  .fact b{display:block;font-size:20px;font-weight:600;font-variant-numeric:tabular-nums}
  .fact span{font-size:10.5px;letter-spacing:.14em;color:var(--muted)}
  .section-title{font-size:11px;letter-spacing:.18em;color:var(--muted);margin:32px 0 10px}
  .list{list-style:none;margin:0;padding:0}
  .entry{padding:14px 0;border-bottom:1px solid rgba(255,255,255,.055)}
  .e-head{display:flex;align-items:baseline;gap:8px;font-size:11px;color:var(--muted)}
  .e-head b{color:var(--ink);font-weight:500;font-size:12px}
  .e-title{display:block;font-size:14px;line-height:1.55;margin:4px 0 5px;color:var(--ink);text-decoration:none}
  a.e-title:hover{color:var(--accent)}
  .e-sum{font-size:12.5px;line-height:1.65;color:rgba(237,234,228,.78);margin:2px 0 6px}
  .e-src{font-size:10.5px;color:var(--muted)}
  .e-src a{color:var(--amber);text-decoration:none}
  .e-src a:hover{text-decoration:underline}
  .missing{display:flex;flex-wrap:wrap;gap:8px 18px;font-size:12.5px;color:var(--muted)}
  .missing span{white-space:nowrap}
  .note{font-size:11px;color:var(--muted);margin-top:12px;line-height:1.6}
  .index a{display:block;padding:10px 0;border-top:1px solid var(--line);color:var(--muted);
    text-decoration:none;font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .index a:hover{color:var(--accent)}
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

  var root = document.getElementById('root');
  var id = new URLSearchParams(location.search).get('e');

  if (!id || !EVENTS[id]) {
    var keys = Object.keys(EVENTS).sort(function (a, b) {
      return EVENTS[b].entries.length - EVENTS[a].entries.length;
    });
    var html = '<p class="kicker">事件档案</p><h1>选一条新闻看它在各国怎么被报道</h1>';
    html += '<p class="sub">共 ' + keys.length + ' 个多国事件。回到头条页点击任意标题也能到这里。</p>';
    html += '<div class="index">' + keys.slice(0, 60).map(function (key) {
      var ev = EVENTS[key];
      var label = ev.entries[0] ? ev.entries[0].title : key;
      return '<a href="?e=' + encodeURIComponent(key) + '">' + ev.entries.length + ' 国 · ' + esc(label) + '</a>';
    }).join('') + '</div>';
    root.innerHTML = html;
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
  html += '<p class="section-title">各国怎么报</p><ul class="list">';
  ev.entries.forEach(function (entry) {
    html += '<li class="entry">';
    html += '<div class="e-head">' + flag(entry.code) + ' <b>' + esc(entry.name) + '</b><span>本国第 ' + entry.rank + ' 条</span></div>';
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
  document.title = top.title.slice(0, 40) + ' · 事件档案';
})();
`;
