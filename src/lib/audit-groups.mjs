/**
 * LLM 分组人工审计工具（§8.7 / §23.14 的审计教训）。
 *
 * 标签集上的 P/R 不能代表真实合并集的质量——bge-m3 就是这么被否决的。
 * 这个模块从一份快照里抽出“多国同事件”的簇，生成一份可离线打开的人工核对表：
 *   - 逐簇列出所有成员原文，重点核对是否同一现实事件；
 *   - 记录“同一事件 / 不同事件 / 拿不准”与备注（localStorage 暂存）；
 *   - 导出 JSON，按已判定条目计算簇级精确率。
 *
 * 只做展示与统计，不改快照、不调模型。
 */

import { escapeHtml, jsJson } from './render-utils.mjs';

/**
 * 从快照中收集多国事件簇。
 *
 * @param {object} snapshot data/latest.json 形状
 * @param {{minCountries?: number, limit?: number, zhMap?: Record<string,string>}} options
 */
export function collectAuditEvents(snapshot, options = {}) {
  const minCountries = Math.max(2, Number(options.minCountries ?? 2) || 2);
  const limit = Math.max(0, Number(options.limit ?? 0) || 0);
  const zhMap = options.zhMap || {};

  const byEvent = new Map();
  for (const country of snapshot.countries || []) {
    for (const item of country.items || []) {
      const eventId = item.eventId;
      if (!eventId) continue;

      let event = byEvent.get(eventId);
      if (!event) {
        event = {
          eventId,
          label: item.titleOriginal || item.titleDisplay || eventId,
          labelZh: null,
          topic: item.topic || null,
          cohesion: null,
          countryMap: new Map(),
          members: [],
        };
        byEvent.set(eventId, event);
      }

      const code = country.code || '';
      if (!event.countryMap.has(code)) event.countryMap.set(code, { code, name: country.name || code });
      const original = item.titleOriginal || '';
      const existingZh = item.translation?.title
        || (item.titleDisplay && item.titleDisplay !== original ? item.titleDisplay : null)
        || zhMap[original]
        || null;
      if (existingZh) event.labelZh = existingZh;
      if (item.matchConfidence != null) {
        event.cohesion = event.cohesion == null ? item.matchConfidence : Math.max(event.cohesion, item.matchConfidence);
      }
      event.members.push({
        country: code,
        countryName: country.name || code,
        titleOriginal: original,
        titleDisplay: existingZh || original,
        publisher: item.publisher || '',
        lang: item.lang || '',
        linkDecoded: Boolean(item.linkDecoded),
        url: item.linkDecoded ? item.url || null : null,
      });
    }
  }

  const events = [...byEvent.values()]
    .map((event) => {
      const countries = [...event.countryMap.values()];
      const { countryMap, ...rest } = event;
      if (!rest.labelZh && zhMap[rest.label]) rest.labelZh = zhMap[rest.label];
      return { ...rest, countries, countryCount: countries.length, memberCount: event.members.length };
    })
    .filter((event) => event.countryCount >= minCountries)
    .sort((a, b) => b.countryCount - a.countryCount
      || b.memberCount - a.memberCount
      || a.eventId.localeCompare(b.eventId));

  return limit > 0 ? events.slice(0, limit) : events;
}

function renderMember(member) {
  const zh = member.titleDisplay && member.titleDisplay !== member.titleOriginal
    ? `<p class="zh">${escapeHtml(member.titleDisplay)}</p>`
    : '';
  const extra = [member.publisher, member.lang, member.linkDecoded ? '链接已还原' : '无原文链接']
    .filter(Boolean)
    .map((part) => escapeHtml(part))
    .join(' · ');
  return `<li class="member">
        <span class="country">${escapeHtml(member.countryName)}<small>${escapeHtml(member.country)}</small></span>
        <div class="titles">
          <p class="original" lang="${escapeHtml(member.lang || 'und')}">${escapeHtml(member.titleOriginal)}</p>
          ${zh}
          <p class="publisher">${extra}</p>
        </div>
      </li>`;
}

function renderEventCard(event, index) {
  const cohesion = event.cohesion == null ? '—' : Number(event.cohesion).toFixed(3);
  const title = event.labelZh || event.label;
  const original = event.labelZh && event.labelZh !== event.label
    ? `<p class="label-original">${escapeHtml(event.label)}</p>`
    : '';
  return `<article class="event" data-event="${escapeHtml(event.eventId)}">
    <header class="event-head">
      <span class="index">${String(index + 1).padStart(2, '0')}</span>
      <div>
        <h2>${escapeHtml(title)}</h2>
        ${original}
        <p class="event-meta">${event.countryCount} 国 · ${event.memberCount} 条 · 凝聚力 ${escapeHtml(cohesion)}${event.topic ? ` · ${escapeHtml(event.topic)}` : ''}</p>
      </div>
    </header>
    <ul class="members">
      ${event.members.map(renderMember).join('\n      ')}
    </ul>
    <div class="verdict">
      <div class="choices" role="group" aria-label="这一簇是否同一事件">
        <button type="button" data-choice="correct">同一事件</button>
        <button type="button" data-choice="wrong">不同事件</button>
        <button type="button" data-choice="unsure">拿不准</button>
      </div>
      <input class="note" type="text" maxlength="200" placeholder="备注（可选，例如哪个成员不对）">
    </div>
  </article>`;
}

const AUDIT_CSS = `
:root{--bg:#0b1118;--card:#121b25;--fg:#eef3f7;--muted:#9fb0c0;--line:rgba(159,176,192,.22);--accent:#e8b34b;--ok:#57b98a;--bad:#e0705c}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);line-height:1.6;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
.wrap{max-width:1040px;margin:0 auto;padding:32px 20px 80px}
h1{font-size:1.4rem;margin:0 0 6px}
.sub{color:var(--muted);font-size:.86rem;margin:0 0 16px}
.warn{padding:12px 16px;border-left:3px solid var(--accent);background:var(--card);margin:14px 0;font-size:.88rem}
.bar{position:sticky;top:0;z-index:3;display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;padding:12px 16px;margin:16px -6px;background:rgba(11,17,24,.92);backdrop-filter:blur(10px);border:1px solid var(--line);border-radius:10px}
.stats{font-size:.86rem;color:var(--muted)}
.stats b{color:var(--fg)}
.actions{display:flex;gap:8px;flex-wrap:wrap}
button{font:inherit;color:var(--fg);background:var(--card);border:1px solid var(--line);border-radius:8px;padding:6px 12px;cursor:pointer}
button:hover{border-color:var(--accent)}
button.active[data-choice="correct"]{background:rgba(87,185,138,.2);border-color:var(--ok)}
button.active[data-choice="wrong"]{background:rgba(224,112,92,.2);border-color:var(--bad)}
button.active[data-choice="unsure"]{background:rgba(232,179,75,.18);border-color:var(--accent)}
.event{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px 18px;margin:14px 0}
.event-head{display:flex;gap:12px;align-items:flex-start;margin-bottom:10px}
.index{font-variant-numeric:tabular-nums;color:var(--accent);font-size:.82rem;padding-top:5px}
h2{font-size:1rem;margin:0;line-height:1.5}
.label-original{color:var(--muted);font-size:.82rem;margin:2px 0 0}
.event-meta{color:var(--muted);font-size:.78rem;margin:4px 0 0}
.members{list-style:none;margin:10px 0 0;padding:0;border-top:1px solid var(--line)}
.member{display:flex;gap:14px;padding:9px 0;border-bottom:1px solid var(--line)}
.country{flex:0 0 76px;font-size:.8rem;color:var(--muted)}
.country small{display:block;font-size:.68rem;opacity:.75}
.titles{min-width:0}
.original{margin:0;font-size:.88rem;overflow-wrap:anywhere}
.zh{margin:2px 0 0;font-size:.82rem;color:var(--muted);overflow-wrap:anywhere}
.publisher{margin:3px 0 0;font-size:.72rem;color:var(--muted)}
.verdict{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:12px}
.choices{display:flex;gap:6px;flex-wrap:wrap}
.note{flex:1 1 220px;min-width:180px;font:inherit;color:var(--fg);background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:6px 10px}
.export{margin-top:18px;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px 16px;display:none}
.export.open{display:block}
.export textarea{width:100%;min-height:180px;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:8px;font:12px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;padding:10px}
`;

const AUDIT_JS = `
(function(){
  var root = document.getElementById('audit-root');
  var cards = Array.prototype.slice.call(document.querySelectorAll('.event'));
  var slot = root.getAttribute('data-slot') || '';
  var model = root.getAttribute('data-model') || '';
  var key = 'whs-llm-audit:' + slot + ':' + model;
  var state = {};
  try { state = JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch (e) { state = {}; }

  function save(){ try { localStorage.setItem(key, JSON.stringify(state)); } catch (e) {} }
  function stats(){
    var judged = 0, correct = 0, wrong = 0, unsure = 0;
    cards.forEach(function(card){
      var entry = state[card.getAttribute('data-event')] || {};
      if (entry.choice === 'correct') { judged++; correct++; }
      else if (entry.choice === 'wrong') { judged++; wrong++; }
      else if (entry.choice === 'unsure') { judged++; unsure++; }
    });
    var decided = correct + wrong;
    var precision = decided > 0 ? (correct / decided) : null;
    document.getElementById('progress').textContent = judged + ' / ' + cards.length;
    document.getElementById('precision').textContent = precision == null ? '—' : (precision * 100).toFixed(1) + '%';
    document.getElementById('counts').textContent = correct + ' 同 / ' + wrong + ' 异 / ' + unsure + ' 拿不准';
  }
  function paint(card){
    var id = card.getAttribute('data-event');
    var entry = state[id] || {};
    Array.prototype.forEach.call(card.querySelectorAll('[data-choice]'), function(btn){
      btn.classList.toggle('active', btn.getAttribute('data-choice') === entry.choice);
    });
    var note = card.querySelector('.note');
    if (document.activeElement !== note) note.value = entry.note || '';
  }
  cards.forEach(function(card){
    var id = card.getAttribute('data-event');
    paint(card);
    Array.prototype.forEach.call(card.querySelectorAll('[data-choice]'), function(btn){
      btn.addEventListener('click', function(){
        var choice = btn.getAttribute('data-choice');
        var entry = state[id] || {};
        entry.choice = entry.choice === choice ? '' : choice;
        state[id] = entry;
        save(); paint(card); stats();
      });
    });
    card.querySelector('.note').addEventListener('input', function(event){
      var entry = state[id] || {};
      entry.note = event.target.value;
      state[id] = entry; save();
    });
  });

  document.getElementById('export-btn').addEventListener('click', function(){
    var out = { slot: slot, model: model, exportedAt: new Date().toISOString(), events: [] };
    var correct = 0, wrong = 0, unsure = 0, unjudged = 0;
    cards.forEach(function(card){
      var id = card.getAttribute('data-event');
      var entry = state[id] || {};
      var choice = entry.choice || '';
      if (choice === 'correct') correct++;
      else if (choice === 'wrong') wrong++;
      else if (choice === 'unsure') unsure++;
      else unjudged++;
      out.events.push({ eventId: id, choice: choice || 'unjudged', note: entry.note || '' });
    });
    var decided = correct + wrong;
    out.summary = { total: cards.length, correct: correct, wrong: wrong, unsure: unsure, unjudged: unjudged,
      precision: decided > 0 ? Number((correct / decided).toFixed(3)) : null };
    var box = document.getElementById('export-box');
    var text = document.getElementById('export-text');
    box.classList.add('open');
    text.value = JSON.stringify(out, null, 2);
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
    try { text.focus({ preventScroll: true }); } catch (e) {}
  });
  document.getElementById('reset-btn').addEventListener('click', function(){
    if (!confirm('清空本页所有判定？')) return;
    state = {}; save();
    cards.forEach(paint); stats();
    document.getElementById('export-box').classList.remove('open');
  });
  document.getElementById('copy-btn').addEventListener('click', function(){
    var text = document.getElementById('export-text');
    if (!text.value) return;
    text.select();
    try { document.execCommand('copy'); } catch (e) {}
  });
  stats();
})();
`;

/**
 * 渲染离线可用的审计页面。
 * @param {object} params
 * @param {object} params.snapshot
 * @param {object[]} params.events collectAuditEvents 的结果
 */
export function renderAuditHtml({ snapshot, events }) {
  const match = snapshot.model?.match || null;
  const used = match?.used || 'unknown';
  const modelLabel = match?.provider || match?.model || 'vector';
  const slot = snapshot.slot || snapshot.generatedAt || '';
  const cards = events.map(renderEventCard).join('\n');

  const warning = used !== 'llm'
    ? `<div class="warn">当前快照的聚类路径是 <b>${escapeHtml(used)}</b>（不是 LLM 分组）。可以照常审计这些簇，但结论对应的是向量聚类；要审计 LLM 分组，请先配 key 跑一轮并确认 <code>model.match.used = "llm"</code>。</div>`
    : '';

  const empty = events.length === 0
    ? '<div class="warn">没有符合条件的事件簇（可调低 --min-countries 或检查快照是否完整）。</div>'
    : '';

  const bootstrap = `<script>
window.__AUDIT__ = ${jsJson({ slot, model: modelLabel })};
${AUDIT_JS}
</script>`;

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>LLM 分组人工审计 · 世界头条切片</title>
<style>${AUDIT_CSS}</style>
</head>
<body>
<div class="wrap" id="audit-root" data-slot="${escapeHtml(slot)}" data-model="${escapeHtml(modelLabel)}">
  <h1>LLM 分组人工审计</h1>
  <p class="sub">快照 ${escapeHtml(slot)} · 聚类路径 ${escapeHtml(used)}（${escapeHtml(modelLabel)}）· 算法 ${escapeHtml(snapshot.algorithmVersion || '—')}</p>
  <p class="sub">逐簇判断成员是否指向同一现实事件：同一事件的直接后续算同一件事，同一主题/人物但事件不同算不同事件。判定只保存在本机浏览器 localStorage，不会上传。</p>
  ${warning}
  ${empty}
  <div class="bar">
    <div class="stats">已判定 <b id="progress">0 / ${events.length}</b> · 簇级精确率 <b id="precision">—</b>（<span id="counts">0 同 / 0 异 / 0 拿不准</span>）</div>
    <div class="actions">
      <button type="button" id="export-btn">生成导出 JSON</button>
      <button type="button" id="reset-btn">清空</button>
    </div>
  </div>
  <div class="export" id="export-box">
    <p class="sub">把下面的 JSON 存进 docs/ 或贴进审计记录：</p>
    <textarea id="export-text" readonly></textarea>
    <div class="actions"><button type="button" id="copy-btn">全选复制</button></div>
  </div>
  <p class="sub">验收参考：已判定簇的精确率 ≥ 0.90，同时人工抽查召回是否明显优于向量路径（拉丁 0.512 / 跨文字 0.722）。拿不准不计入精确率分母。</p>
  ${cards}
</div>
${bootstrap}
</body>
</html>`;
}
