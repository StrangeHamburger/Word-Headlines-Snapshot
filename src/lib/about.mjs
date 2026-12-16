/**
 * 关于页（§12.2）。
 *
 * 这一页不是装饰。设计里把它列成发布前置（D22），因为本产品会说出
 * "这件事 12 国在报、某国没报"这样的话——如果没有一处地方把口径、局限、
 * 免责讲清楚，那些标记就变成了没有出处的断言。
 *
 * 语气要求：描述，不指控。不使用指控性推断词（见 render.mjs 的 BANNED_WORDS）。
 */

import { CONTACT_EMAIL, CONTACT_URL } from './constants.mjs';
import { headMeta } from './site.mjs';
import { DRAFT_CSS_TAG, DRAFT_JS_TAG } from './draft-assets.mjs';

function escapeHtml(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  );
}

const REPO = 'https://github.com/StrangeHamburger/Word-Headlines-Snapshot';

/**
 * @param {object} params
 * @param {object} params.snapshot  最新快照（用于填入本期真实数字）
 * @param {object=} params.status   状态对象（用于展示有效国家数与降级原因）
 * @param {object=} params.constants 阈值（展示口径时用）
 */
export function renderAboutHtml(params = {}) {
  const snapshot = params.snapshot || {};
  const status = params.status || null;
  const stats = snapshot.stats || {};
  const limits = params.constants || {};

  const validCountries = status
    ? status.countries.filter((entry) => entry.itemsFetched >= 10).length
    : stats.countriesValid;
  const configuredCountries = status
    ? status.countries.length
    : stats.countriesConfigured ?? validCountries;
  const countryCountLabel = configuredCountries ? `${configuredCountries} 个国家` : '多个国家';

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${headMeta({
  title: '关于本站 · 世界头条切片',
  description: '世界头条切片的方法与免责：样本怎么取、共识与「本期未包含」怎么算、议程偏移为什么不是立场判断。',
  themeColor: '#f7f7f5',
  themeColorDark: '#14140f',
})}
<style>
  :root { --bg:#f7f7f5; --fg:#1a1a1a; --muted:#6b6b6b; --line:#e2e2de; --card:#fff; --accent:#b3462f; }
  @media (prefers-color-scheme: dark) { :root { --bg:#14140f; --fg:#ecece8; --muted:#9a9a93; --line:#2e2e28; --card:#1c1c17; --accent:#e0765c; } }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--fg); line-height:1.75;
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif; }
  .wrap { max-width:720px; margin:0 auto; padding:48px 20px 72px; }
  h1 { font-size:1.6rem; margin:0 0 8px; }
  h2 { font-size:1.05rem; margin:36px 0 10px; padding-top:18px; border-top:1px solid var(--line); }
  p, li { font-size:.94rem; }
  .lede { color:var(--muted); font-size:.95rem; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:14px 18px; margin:14px 0; }
  .card p { margin:6px 0; font-size:.88rem; color:var(--muted); }
  .card b { color:var(--fg); }
  table { width:100%; border-collapse:collapse; font-size:.88rem; margin:12px 0; }
  th,td { text-align:left; padding:6px 8px; border-bottom:1px solid var(--line); vertical-align:top; }
  th { color:var(--muted); font-weight:600; font-size:.8rem; }
  ul { padding-left:20px; }
  li { margin:6px 0; }
  a { color:var(--accent); }
  footer { margin-top:44px; padding-top:18px; border-top:1px solid var(--line); font-size:.8rem; color:var(--muted); }
  .mark { background:var(--card); border-left:3px solid var(--accent); padding:10px 16px; margin:16px 0; font-size:.9rem; }
  /* 设计稿：统一深色观测站主题 */
  :root { --night:#020811; --serif:'Noto Serif SC','Source Han Serif SC','Songti SC','STSong',Georgia,serif; --sans:-apple-system,BlinkMacSystemFont,'PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif; --bg:#020811; --fg:#f3f6f8; --muted:#aab9c8; --line:rgba(143,199,255,.16); --card:#071522; --accent:#8fc7ff; --paper:#f3f6f8; }
  @media (prefers-color-scheme: dark) { :root { --bg:#020811; --fg:#f3f6f8; --muted:#aab9c8; --line:rgba(143,199,255,.16); --card:#071522; --accent:#8fc7ff; } }
  body { background:radial-gradient(ellipse 80% 55% at 18% 0%,rgba(24,55,96,.42),transparent 62%),var(--night); color:var(--fg); font-family:var(--sans); }
  .wrap { max-width:840px; padding:88px 20px 72px; }
  h1 { font-family:var(--serif); font-size:clamp(34px,4.5vw,50px); font-weight:600; letter-spacing:-.035em; line-height:1.08; }
  h2 { font-family:var(--serif); font-size:21px; font-weight:600; margin:38px 0 12px; padding-top:20px; border-top-color:var(--line); }
  p,li { color:rgba(226,233,242,.84); }
  .lede { color:var(--muted); }
  .card { background:linear-gradient(155deg,rgba(12,32,52,.86),rgba(5,17,30,.7)); border-color:var(--line); }
  .card p { color:var(--muted); }
  th,td { border-bottom-color:rgba(255,255,255,.075); }
  th { color:var(--muted); letter-spacing:.05em; }
  a { color:var(--signal); text-underline-offset:3px; }
  a:hover { color:var(--paper); }
  footer { border-top-color:var(--line); color:var(--muted); }
  .mark { background:rgba(232,179,75,.06); border-left-color:var(--sun,#e8b34b); }
</style>
${DRAFT_CSS_TAG}
</head>
<body>
<div class="wrap">
  <h1>关于本站</h1>
  <p class="lede">同一时刻，把 ${countryCountLabel} 的头条并排放，看哪些事件大家都在报、哪些只有个别地方在报。</p>

  <div class="card">
    <p><b>它不是新闻阅读器。</b>没有图片、不转载正文全文，也不做推荐。只做一件事：让同一时间点上不同地方的选题差异可见。</p>
    <p>本期：<b>${validCountries ?? '—'} 个国家</b> · ${stats.itemsAfterDedupe ?? '—'} 条标题 · ${stats.clusters ?? '—'} 个事件簇</p>
  </div>

  <h2>数据来源</h2>
  <p>全部来自 <b>Google News Top Stories 的公开 RSS</b>。每个国家取一个聚合源（按语言与地区参数区分），每 12 小时抓一次每国前 15 条。</p>
  <p>这意味着：<b>我们看到的是算法排序结果，不是任何一家报纸的头版</b>。同一个国家换一个源，头条会不一样。</p>

  <h2>四类标记怎么算</h2>
  <table>
    <thead><tr><th>标记</th><th>含义与口径</th></tr></thead>
    <tbody>
      <tr><td>共识计数</td><td>同一条标题在多少个国家的样本里出现过。跨语言比较，靠语义向量判断"是不是同一件事"，不是比对字面。同一国家多条只计 1 次。</td></tr>
      <tr><td>本期未包含</td><td>这件事有足够多国家在报，但这个国家的样本里没有出现。<b>仅指样本中没有出现</b>，不代表该国媒体没有报道。</td></tr>
      <tr><td>议程偏移</td><td>该国当日头条的主题结构，与其他国家平均结构的差异档位（留一法，用 JS 散度衡量）。<b>这是描述性指标，不代表立场，也不代表内容质量。</b></td></tr>
      <tr><td>共识条</td><td>当期最广泛共同报道的事件。只在达到门槛时出现：报道国数 ≥ max(${limits.TAU_MIN ?? 6}, 有效国数的 60%)，且簇内凝聚度达标。</td></tr>
    </tbody>
  </table>
  <p>所有标记都是<b>自动生成</b>，可能存在误差。它们是对样本的描述，不构成任何事实断言。</p>

  <h2>内容筛查</h2>
  <p>发布前会对事件簇做内容筛查：命中 <b>hard</b> 规则的整簇在所有国家一起剔除，并从候选池回补样本，被剔除的条目不计入任何标记；命中 <b>soft</b> 规则的只记录、不剔除，页面照常发布。当前筛查模式与命中数量在 <a href="status.html">数据状态</a> 页公开。</p>

  <h2>必须说清楚的局限</h2>
  <ul>
    <li><b>样本是算法排序结果</b>，不是报纸头版，也不代表编辑判断。</li>
    <li><b>"本期未包含"不等于"未报道"</b>。每国样本只有 15 条，漏掉是常态。</li>
    <li><b>单一聚合源不能代表一国的媒体生态</b>。它只反映这家聚合服务在该地区的排序。</li>
    <li><b>跨语言匹配会出错</b>。同一主题的不同事件有可能被判为同一件事，也可能把同一件事拆成两件。阈值仍在标定中。</li>
    <li><b>主题分类是粗略的</b>，相邻类别之间存在混淆，因此"议程偏移"只作参考。</li>
  </ul>

  <h2>版权与转载</h2>
  <p>本站<b>只展示标题、机器翻译、机器摘要与指向原站的链接</b>，不转载图片、不提供正文全文。标题、摘要所指的事实与措辞，版权均归原发布方所有，点击链接即前往原站阅读。</p>
  <p><b>中国源仅展示原标题与直达原文的链接</b>，不做机器翻译、不抓取正文、不生成摘要。</p>
  <p>额外说明摘要：<b>摘要是程序抓取原站正文后生成的简短概括，仅供快速了解，可能不准确</b>。它不是原文，也不替代原文。正文只在生成摘要时于内存中短暂使用，<b>不会被存储或展示</b>。</p>
  <p>如你是权利人并希望移除某条内容，请通过 <a href="${CONTACT_URL}" rel="noopener">${CONTACT_EMAIL}</a> 联系，我们会尽快处理。</p>

  <h2>翻译</h2>
  <p>译文由机器生成（当前提供商见状态页），<b>可能出错</b>。每条标题下方保留原文，<b>原文以链接指向的页面为准</b>。若译文与原文冲突，以原文为准。</p>

  <h2>访问说明</h2>
  <div class="mark">
    本站面向中国大陆读者。页面上的全部内容——标题、译文、四类标记、来源名、时间——<b>无需任何境外网络即可完整阅读</b>。
  </div>
  <p>但需要说明：<b>部分来源网站本身可能需要可访问境外网络才能打开</b>。这是对方站点的可达性问题，不是本站能解决的。本站不提供、也不引导任何绕过手段。如果你只想核对本站给出的结论，只看页面内容即可完成，不需要点开任何外链。</p>

  <h2>链接怎么处理</h2>
  <p>除中国源外，每条标题点进去是<b>站内的事件档案</b>：同一件事在各国被报道时的原始标题与来源，按国家排开。要去原站，点旁边的来源名——<b>直达发布方真实域名，不经过任何中转页</b>。<b>中国源标题直接跳转原文</b>，不经过站内弹层。如果某条链接无法还原出真实域名，该条就不显示为可点链接，只保留标题与来源名——宁可不给出口，也不把你送进一个看不出终点的地方。</p>

  <h2>更新节奏与故障处理</h2>
  <p>每天两次：北京时间 14:00 与次日 00:00。抓取失败的国家会在状态页标注，连续失败次数公开；样本不足的国家不参与共识分母，也不参与"未包含"与"议程偏移"的判断。</p>
  <p>实时状况见 <a href="status.html">数据状态</a>。</p>

  <h2 id="credits">素材与许可</h2>
  <p>首页的三维地球使用以下开放素材；站内不加载任何第三方运行时请求，纹理与脚本均随站点同源提供。</p>
  <ul>
    <li><b>地球昼夜、夜景、法线、高光与云层纹理</b>：<a href="https://www.solarsystemscope.com/textures/" rel="noopener">Solar System Scope — Solar Textures</a>，按 <a href="https://creativecommons.org/licenses/by/4.0/" rel="noopener">CC BY 4.0</a> 使用；本站在其基础上做了缩放与有损压缩以适配分档加载。</li>
    <li><b>国界数据</b>：<a href="https://www.naturalearthdata.com/" rel="noopener">Natural Earth</a>（公有领域），经 <a href="https://github.com/topojson/world-atlas" rel="noopener">world-atlas</a> 转换与简化。</li>
    <li><b>三维渲染</b>：<a href="https://threejs.org/" rel="noopener">Three.js</a> r128 与 OrbitControls，MIT 许可。</li>
    <li><b>星空背景</b>：源自 <a href="https://github.com/turban/webgl-earth" rel="noopener">turban/webgl-earth</a> 的 galaxy starfield 素材。</li>
  </ul>

  <h2>联系与更新日志</h2>
  <p>问题、纠错、版权请求：<a href="${CONTACT_URL}" rel="noopener">${CONTACT_EMAIL}</a></p>
  <p>更新日志：<a href="${REPO}/commits/main" rel="noopener">提交记录</a></p>

  <footer>
    <p><a href="index.html">← 回到首页</a> · <a href="status.html">数据状态</a></p>
    <p>本站自动生成，人工不介入当日内容选择。</p>
  </footer>
</div>
${DRAFT_JS_TAG}
</body>
</html>`;
}