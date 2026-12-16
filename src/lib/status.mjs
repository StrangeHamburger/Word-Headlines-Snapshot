/**
 * 状态页数据与渲染（§5.5 / §12.1）。
 *
 * 状态页存在的意义不是好看，是让"数据可不可信"这件事可被外部核对：
 * 哪个国家这次没抓到、连续失败几次、翻译配额还剩多少，全部公开。
 * 绿点只代表本次抓取成功，不代表内容质量——这句话必须写在页面上。
 */

import { MONTH_CHAR_LIMIT } from './translate.mjs';
import { headMeta } from './site.mjs';
import { DRAFT_CSS_TAG, DRAFT_JS_TAG } from './draft-assets.mjs';

/** 两次运行间隔（§3）：06:00 / 16:00 UTC。 */
const RUN_HOURS = [6, 16];

export function nextRunAfter(now) {
  const today = new Date(now);
  for (const hour of RUN_HOURS) {
    const candidate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), hour));
    if (candidate.getTime() > now.getTime()) return candidate;
  }
  const tomorrow = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 1, RUN_HOURS[0]));
  return tomorrow;
}

function sameMonth(a, b) {
  return a.getUTCFullYear() === b.getUTCFullYear() && a.getUTCMonth() === b.getUTCMonth();
}

/**
 * 生成 status.json 的对象（§5.5）。
 *
 * 会读取上一份状态用于累积：连续失败次数、最近成功时间、本月翻译字符数。
 * 不读的话每次都是"连续失败 1 次"，看不出真实故障。
 */
export function buildStatus(params) {
  const { perCountry, translator, embedder, screening, now } = params;
  const previous = params.previous || null;
  const nowDate = new Date(now || Date.now());

  const previousByCode = new Map((previous?.countries || []).map((entry) => [entry.code, entry]));

  const countries = perCountry.map((entry) => {
    const { country, feed, items } = entry;
    const fetched = entry.itemsFetched ?? items.length;
    const ok = fetched >= 10;
    const before = previousByCode.get(country.code);

    const lastSuccessAt = ok ? nowDate.toISOString() : before?.lastSuccessAt || null;
    const consecutiveFailures = ok ? 0 : (before?.consecutiveFailures || 0) + 1;

    return {
      code: country.code,
      name: country.name,
      ok,
      httpStatus: feed?.httpStatus ?? null,
      itemsFetched: fetched,
      latencyMs: feed?.latencyMs ?? null,
      lastSuccessAt,
      consecutiveFailures,
      usedFallback: Boolean(feed?.usedFallback),
      stale: !ok && Boolean(lastSuccessAt),
      note: feed?.error || (fetched < 12 && ok ? `样本偏少（${fetched} 条）` : null),
    };
  });

  const failed = countries.filter((entry) => !entry.ok).length;
  const belowValid = countries.filter((entry) => entry.itemsFetched < 10).length;
  const validCountries = countries.filter((entry) => entry.itemsFetched >= 10).length;

  // §5.5 写的是"有效国家 < 10 即红"，那是按 15 国定的。
  // 配置少于 15 国时（局部测试、备用池调整）这条会误判，所以按 2/3 缩放：
  // 15 国仍是 10，恰好保持文档口径不变。
  const minimumValid = Math.min(10, Math.max(1, Math.ceil(countries.length * (2 / 3))));

  let overall = 'green';
  if (failed >= 3 || validCountries < minimumValid) overall = 'red';
  else if (failed >= 1 || belowValid >= 1 || countries.some((entry) => entry.itemsFetched < 12)) overall = 'yellow';

  // 本月翻译字符数：同月累加，跨月归零（§5.5）
  const previousChars = previous?.resources?.translationCharsThisMonth || 0;
  const previousAt = previous?.updatedAt ? new Date(previous.updatedAt) : null;
  const carryChars = previousAt && sameMonth(previousAt, nowDate) ? previousChars : 0;

  return {
    schemaVersion: '1.0',
    updatedAt: nowDate.toISOString(),
    overall,
    nextRunAt: nextRunAfter(nowDate).toISOString(),
    resources: {
      translationCharsThisMonth: carryChars + (translator?.charsUsed || 0),
      translationCharsLimit: MONTH_CHAR_LIMIT,
      translationProvider: translator?.name || 'stub',
      modelCacheHit: Boolean(embedder?.cacheHit),
    },
    changes: previous?.changes || [],
    screening: screening || null,
    countries,
  };
}

const DOT = { green: '#2f7a4d', yellow: '#b8860b', red: '#b3462f' };
const OVERALL_LABEL = { green: '正常', yellow: '部分异常', red: '明显异常' };

function escapeHtml(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  );
}

function flagEmoji(code) {
  const upper = String(code || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(upper)) return '🏳️';
  return String.fromCodePoint(...[...upper].map((char) => 0x1f1e6 + char.charCodeAt(0) - 65));
}

function bjTime(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

/** 渲染 status.html（§12.1）。 */
export function renderStatusHtml(status) {
  const rows = status.countries
    .map((entry) => {
      const ok = entry.ok;
      return `<tr>
        <td><span class="flag">${flagEmoji(entry.code)}</span>${escapeHtml(entry.name)}<span class="code">${escapeHtml(entry.code)}</span></td>
        <td><span class="dot" style="background:${ok ? DOT.green : DOT.red}"></span>${ok ? '正常' : '异常'}</td>
        <td>${escapeHtml(bjTime(entry.lastSuccessAt))}</td>
        <td>${entry.httpStatus ?? '—'}</td>
        <td>${entry.itemsFetched}</td>
        <td>${entry.latencyMs ?? '—'}</td>
        <td>${entry.consecutiveFailures}</td>
        <td class="note">${escapeHtml(entry.note || '')}</td>
      </tr>`;
    })
    .join('\n');

  const r = status.resources;
  const screening = status.screening || null;
  const screeningModeLabel = screening
    ? ({ record: '记录并发布（soft 不剔除，hard 整簇剔除）', review: '记录并发布（soft 不剔除，hard 整簇剔除）', auto: '记录并发布（soft 不剔除，hard 整簇剔除）' }[screening.mode] || screening.mode)
    : null;
  const screeningHtml = screening
    ? `<section class="screening">
    <h2>内容筛查</h2>
    <div class="top">
      <div>模式<b>${escapeHtml(screeningModeLabel)}</b></div>
      <div>hard 命中<b>${Number(screening.hardHits || 0)}</b></div>
      <div>soft 命中<b>${Number(screening.softHits || 0)}${screening.softLimit ? ` / 告警线 ${Number(screening.softLimit)}` : ''}</b></div>
      <div>剔除簇 / 条目<b>${Number(screening.excludedClusters || 0)} / ${Number(screening.excludedItems || 0)}</b></div>
    </div>
    ${screening.softAlert ? '<p class="alert">soft 命中数超过告警线：规则可能过宽，请复核本地规则，页面仍照常发布。</p>' : ''}
    <p class="res">hard 命中在指标计算前按事件簇整簇剔除并回补样本；soft 只记录、不剔除。筛查只降低内容级风险，不改变站点性质，也不等于备案合规。</p>
  </section>`
    : '';

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${headMeta({
  title: '数据状态 · 世界头条切片',
  description: '国家源的抓取健康度：HTTP 状态、条数、连续失败次数与翻译配额。绿点只代表本次抓取成功，不代表内容质量。',
  themeColor: '#f7f7f5',
  themeColorDark: '#14140f',
})}
<style>
  :root { --bg:#f7f7f5; --fg:#1a1a1a; --muted:#6b6b6b; --line:#e2e2de; --card:#fff; }
  @media (prefers-color-scheme: dark) { :root { --bg:#14140f; --fg:#ecece8; --muted:#9a9a93; --line:#2e2e28; --card:#1c1c17; } }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--fg); line-height:1.6;
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif; }
  .wrap { max-width:980px; margin:0 auto; padding:40px 20px 64px; }
  h1 { font-size:1.5rem; margin:0 0 6px; }
  h2 { font-size:1rem; margin:32px 0 10px; }
  .sub { color:var(--muted); font-size:.85rem; margin:0 0 20px; }
  .top { display:flex; gap:20px; flex-wrap:wrap; padding:16px 20px; background:var(--card);
    border:1px solid var(--line); border-radius:10px; }
  .top div { font-size:.85rem; }
  .top b { display:block; font-size:1.1rem; font-weight:600; }
  table { width:100%; border-collapse:collapse; font-size:.85rem; background:var(--card);
    border:1px solid var(--line); border-radius:10px; overflow:hidden; }
  th,td { text-align:left; padding:8px 10px; border-bottom:1px solid var(--line); }
  th { font-weight:600; color:var(--muted); font-size:.78rem; }
  tr:last-child td { border-bottom:none; }
  .code { color:var(--muted); font-size:.75rem; margin-left:6px; }
  .flag { margin-right:6px; }
  .dot { display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:6px; }
  .note { color:var(--muted); }
  .res { font-size:.85rem; color:var(--muted); }
  .screening { margin-top:28px; }
  .screening .top { margin-top:10px; }
  .alert { margin:12px 0 0; padding:10px 14px; border-left:3px solid #b3462f; background:var(--card); font-size:.85rem; }
  footer { margin-top:40px; padding-top:16px; border-top:1px solid var(--line); font-size:.78rem; color:var(--muted); }
  a { color:inherit; }
  /* 设计稿：统一深色观测站主题 */
  :root { --night:#020811; --serif:'Noto Serif SC','Source Han Serif SC','Songti SC','STSong',Georgia,serif; --sans:-apple-system,BlinkMacSystemFont,'PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif; --bg:#020811; --fg:#f3f6f8; --muted:#aab9c8; --line:rgba(143,199,255,.16); --card:#071522; --paper:#f3f6f8; }
  @media (prefers-color-scheme: dark) { :root { --bg:#020811; --fg:#f3f6f8; --muted:#aab9c8; --line:rgba(143,199,255,.16); --card:#071522; } }
  body { background:radial-gradient(ellipse 80% 55% at 18% 0%,rgba(24,55,96,.46),transparent 62%),var(--night,#020811); color:var(--fg); font-family:var(--sans); }
  .wrap { max-width:1040px; padding:88px 20px 70px; }
  h1 { font-family:var(--serif); font-size:clamp(32px,4.2vw,48px); font-weight:600; letter-spacing:-.035em; line-height:1.08; }
  h2 { font-family:var(--serif); font-size:20px; font-weight:600; margin:34px 0 12px; }
  .sub { color:var(--muted); }
  .top { background:linear-gradient(155deg,rgba(12,32,52,.86),rgba(5,17,30,.7)); border-color:var(--line); }
  .top div { color:var(--muted); }
  .top b { color:var(--paper); font-family:var(--mono); font-size:1.25rem; }
  table { background:var(--card); border-color:var(--line); }
  th { color:var(--muted); letter-spacing:.06em; }
  th,td { border-bottom-color:rgba(255,255,255,.075); }
  .screening .top { background:rgba(7,21,34,.75); }
  .alert { border-left-color:#e8b34b; background:var(--card); }
  footer { border-top-color:var(--line); }
  a { color:var(--signal); text-decoration:none; }
  a:hover { color:var(--paper); text-decoration:underline; text-underline-offset:4px; }
</style>
${DRAFT_CSS_TAG}
</head>
<body>
<div class="wrap">
  <h1>数据状态</h1>
  <p class="sub">最近一次运行 ${escapeHtml(bjTime(status.updatedAt))}（北京时间） · 下次 ${escapeHtml(bjTime(status.nextRunAt))}</p>

  <div class="top">
    <div>总体<b>${escapeHtml(OVERALL_LABEL[status.overall] || status.overall)}</b></div>
    <div>有效国家<b>${status.countries.filter((c) => c.itemsFetched >= 10).length} / ${status.countries.length}</b></div>
    <div>翻译<b>${escapeHtml(r.translationProvider)}</b></div>
    <div>本月翻译字符<b>${r.translationCharsThisMonth.toLocaleString('zh-CN')} / ${r.translationCharsLimit.toLocaleString('zh-CN')}</b></div>
  </div>

  <h2>各国抓取</h2>
  <table>
    <thead><tr><th>国家</th><th>状态</th><th>最近成功</th><th>HTTP</th><th>条数</th><th>耗时(ms)</th><th>连续失败</th><th>备注</th></tr></thead>
    <tbody>
${rows}
    </tbody>
  </table>

  ${screeningHtml}

  <h2>关于这张表</h2>
  <p class="res">绿点只代表本次抓取成功，不代表内容质量。连续失败次数从上一次状态累积；某国失败时页面会显示它的旧数据并标注。</p>
  <p class="res">${status.changes.length === 0 ? '本次运行没有触发国家替换。' : `本次涉及国家替换：${escapeHtml(JSON.stringify(status.changes))}`}</p>

  <footer>
    <p><a href="index.html">← 回到首页</a> · <a href="about.html">关于本站</a></p>
  </footer>
</div>
${DRAFT_JS_TAG}
</body>
</html>`;
}