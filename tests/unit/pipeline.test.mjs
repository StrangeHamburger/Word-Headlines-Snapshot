import test from 'node:test';
import assert from 'node:assert/strict';

import { escapeHtml, flagEmoji, formatSlot, renderHtml, renderEventHtml, findBannedWords, findBannedWordsInSnapshotHtml } from '../../src/lib/render.mjs';
import { createEmbedder, cosine, tokenize } from '../../src/lib/embed.mjs';
import { createTranslator } from '../../src/lib/translate.mjs';

function makeSnapshot(overrides = {}) {
  return {
    schemaVersion: '1.0',
    algorithmVersion: '1.0.0-test',
    generatedAt: '2026-10-28T06:03:21.000Z',
    slot: '2026-10-28T06:00:00.000Z',
    stats: { countriesConfigured: 2, countriesValid: 2, countriesFailed: 0 },
    topConsensus: null,
    countries: [
      {
        code: 'DE',
        name: '德国',
        region: 'europe',
        status: { ok: true },
        displayItems: ['evt_1'],
        items: [
          {
            rank: 1,
            eventId: 'evt_1',
            titleOriginal: 'Opposition gewinnt knapp',
            titleDisplay: '反对党以微弱优势获胜',
            lang: 'de',
            publisher: 'Spiegel',
            url: 'https://www.spiegel.de/politik/x',
            linkDecoded: true,
            consensusCount: 12,
            consecutiveDays: 3,
          },
        ],
        silentEvent: {
          eventId: 'evt_2',
          label: 'National election recount',
          labelZh: '全国选举重新计票',
          reportingCountries: 12,
        },
        agendaOffset: null,
      },
      ...(overrides.extraCountries || []),
    ],
    ...overrides.snapshot,
  };
}

// ---------------------------------------------------------------- 基础

test('escapeHtml 挡住标签注入', () => {
  assert.equal(escapeHtml('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;');
  assert.equal(escapeHtml('a & b "c" \'d\''), 'a &amp; b &quot;c&quot; &#39;d&#39;');
});

test('flagEmoji 把国家码转成国旗，非法值有兜底', () => {
  assert.equal(flagEmoji('DE'), '🇩🇪');
  assert.equal(flagEmoji('us'), '🇺🇸');
  assert.equal(flagEmoji(''), '🏳️');
  assert.equal(flagEmoji('XYZ'), '🏳️');
});

test('formatSlot 按北京时间展示', () => {
  // 06:00Z = 14:00 北京
  assert.match(formatSlot('2026-10-28T06:00:00.000Z'), /14:00/);
  assert.equal(formatSlot('bogus'), '');
});

// ---------------------------------------------------------------- 渲染规则

test('linkDecoded=false 的条目不给链接（D25）', () => {
  const snapshot = makeSnapshot();
  snapshot.countries[0].items[0].linkDecoded = false;
  const html = renderHtml(snapshot);

  assert.ok(!html.includes('href="https://www.spiegel.de'), '解不出原文时不得渲染外链');
  assert.ok(html.includes('Opposition gewinnt'), '但标题仍要显示');
});

test('linkDecoded=true 时才渲染外链，且带 noopener', () => {
  const html = renderHtml(makeSnapshot());
  assert.ok(html.includes('href="https://www.spiegel.de/politik/x"'));
  assert.ok(html.includes('rel="noopener noreferrer"'));
  assert.ok(html.includes('target="_blank"'));
});

test('中国源：标题直接跳转真实原文，不走站内事件档案或摘要弹层', () => {
  const snapshot = makeSnapshot({
    extraCountries: [
      {
        code: 'CN',
        name: '中国',
        region: 'asia',
        status: { ok: true },
        displayItems: ['evt_cn'],
        items: [
          {
            rank: 1,
            eventId: 'evt_cn',
            titleOriginal: '中国央行宣布下调存款准备金率',
            titleDisplay: '中国央行宣布下调存款准备金率',
            lang: 'zh',
            publisher: '新华社',
            url: 'https://www.news.example.cn/politics/1',
            linkDecoded: true,
            consensusCount: 5,
            summary: '不应渲染的摘要',
          },
        ],
        silentEvent: null,
        agendaOffset: null,
      },
    ],
  });
  const html = renderHtml(snapshot);
  assert.ok(html.includes('class="headline-link" href="https://www.news.example.cn/politics/1" target="_blank" rel="noopener noreferrer" data-direct-link="true"'), 'CN 标题应直接外链并标记 direct-link');
  assert.ok(!html.includes('href="event.html?e=evt_cn"'), 'CN 标题不再进站内事件档案');
  assert.ok(!html.includes('不应渲染的摘要'), 'CN 不渲染摘要');
  assert.ok(html.includes('中国央行宣布下调存款准备金率'));
});

test('中国源：链接未还原时只显示标题与来源，不给假链接', () => {
  const snapshot = makeSnapshot({
    extraCountries: [
      {
        code: 'CN',
        name: '中国',
        region: 'asia',
        status: { ok: true },
        displayItems: ['evt_cn'],
        items: [
          {
            rank: 1,
            eventId: 'evt_cn',
            titleOriginal: '中国央行宣布下调存款准备金率',
            titleDisplay: '中国央行宣布下调存款准备金率',
            lang: 'zh',
            publisher: '新华社',
            url: 'https://news.google.com/rss/articles/abc',
            linkDecoded: false,
          },
        ],
        silentEvent: null,
        agendaOffset: null,
      },
    ],
  });
  const html = renderHtml(snapshot);
  assert.ok(!html.includes('data-direct-link="true"'), '未还原真实域名时不可点');
  assert.ok(!html.includes('news.google.com'), '不得出现 Google 中转链接');
  assert.ok(html.includes('中国央行宣布下调存款准备金率'));
});

test('中国源页面会渲染对应的 3D 点位与国家索引', () => {
  const snapshot = makeSnapshot({
    extraCountries: [
      { code: 'CN', name: '中国', region: 'asia', status: { ok: true }, displayItems: [], items: [], silentEvent: null, agendaOffset: null },
    ],
  });
  const html = renderHtml(snapshot);
  assert.ok(html.includes('"code":"CN"'));
  assert.ok(html.includes('data-code="CN"'));
});

test('首页摘要纸面结构与同源设计稿资源齐全', () => {
  const html = renderHtml(makeSnapshot());
  for (const cls of ['sheet-masthead', 'sheet-headline', 'sheet-footer', 'translation-note']) {
    assert.ok(html.includes(`class="${cls}"`), `缺少摘要纸面结构：${cls}`);
  }
  assert.ok(html.includes('id="draft-translation-note"'));
  assert.match(html, /<link rel="stylesheet" href="assets\/immersive\/draft\.css\?v=[a-f0-9]+">/);
  assert.match(html, /<script src="assets\/immersive\/draft\.js\?v=[a-f0-9]+"><\/script>/);
  assert.match(html, /<script src="assets\/immersive\/guide\.js\?v=[a-f0-9]+"><\/script>/);
  assert.ok(html.includes('var DIRECT_ONLY_CODES='), '原文直达口径需要随页面数据注入，不能写死在脚本里');
  assert.ok(html.includes('var TOPIC_LABELS='), '主题标签需要随 topics.json 注入，新增主题可自动适配');
});

test('首页不再单独显示本期共识条', () => {
  const snapshot = makeSnapshot();
  snapshot.topConsensus = {
    eventId: 'evt_9',
    label: 'Global summit',
    labelZh: '全球峰会',
    reportingCountries: 13,
    url: 'https://www.example.com/should-not-link',
  };
  const html = renderHtml(snapshot);

  assert.ok(!html.includes('本期共识'), '顶部不再显示本期共识条');
  assert.ok(!html.includes('should-not-link'), '页面不得泄漏共识事件链接');
});

test('topConsensus 为 null 时不留空壳', () => {
  const html = renderHtml(makeSnapshot());
  assert.ok(!html.includes('class="consensus"'), '没有共识事件时整块不渲染');
  assert.ok(!html.includes('本期共识'), '不渲染空共识文案');
});

test('未包含标记按 contract 输出本国未报道的事件', () => {
  const html = renderHtml(makeSnapshot());
  assert.ok(html.includes('本期未包含'));
  assert.ok(html.includes('全国选举重新计票'));
  assert.ok(html.includes('12 国在报'));
});

test('翻译与原文字段同时保留，便于核对', () => {
  const html = renderHtml(makeSnapshot());
  assert.ok(html.includes('反对党以微弱优势获胜'));
  assert.ok(html.includes('Opposition gewinnt knapp'));
});

test('中文译文做主标题，原文作为副标题保留', () => {
  const snapshot = makeSnapshot();
  assert.equal(snapshot.countries[0].items[0].translation, undefined);
  const html = renderHtml(snapshot);
  assert.ok(html.includes('class="headline-title" lang="zh-CN">反对党以微弱优势获胜</span>'), '中文译文做主标题');
  assert.ok(html.includes('class="original" lang="de">Opposition gewinnt knapp</span>'), '原文做副标题保留');
});

test('渲染结果不含指控性词（D27）', () => {
  const html = renderHtml(makeSnapshot());
  assert.deepEqual(findBannedWords(html), []);
});

test('禁用词检查只约束站方文案，不被真实标题里的「审查/封锁/沉默」误杀', () => {
  const snapshot = makeSnapshot();
  snapshot.countries[0].items[0].titleDisplay = '监管部门启动反垄断审查，回应外界封锁传闻';
  const html = renderHtml(snapshot);
  assert.deepEqual(findBannedWordsInSnapshotHtml(html, snapshot), [], '标题里的禁用词不应触发构建失败');
  assert.deepEqual(findBannedWords(html), ['封锁', '审查'], '旧的全页扫描会误报');
  assert.deepEqual(findBannedWordsInSnapshotHtml('<p>站方文案出现审查</p>', snapshot), ['审查'], '模板文案仍受约束');
});

test('取不到数据的国家渲染成失败态而不是空白卡', () => {
  const snapshot = makeSnapshot();
  snapshot.countries.push({
    code: 'ZA',
    name: '南非',
    region: 'africa',
    status: { ok: false },
    displayItems: [],
    items: [],
    silentEvent: null,
    agendaOffset: null,
  });
  const html = renderHtml(snapshot);
  assert.ok(html.includes('class="country is-failed"'));
  assert.ok(html.includes('本期未取到数据'));
});

test('取到数但没条目时不说「未取到数据」', () => {
  const snapshot = makeSnapshot();
  snapshot.countries[0].items = [];
  snapshot.countries[0].displayItems = [];
  snapshot.countries[0].silentEvent = null;
  const html = renderHtml(snapshot);
  assert.ok(!html.includes('class="country is-failed"'));
  assert.ok(html.includes('本期没有可展示的条目'));
});

test('标题里的 HTML 被转义，不能突破属性', () => {
  const snapshot = makeSnapshot();
  snapshot.countries[0].items[0].titleDisplay = '<img src=x onerror=alert(1)>';
  const html = renderHtml(snapshot);
  assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes('&lt;img src=x'));
});

// ---------------------------------------------------------------- 页面结构

test('国家卡片保留地区归属，每国只渲染一次', () => {
  const snapshot = makeSnapshot();
  snapshot.countries.push({
    code: 'JP',
    name: '日本',
    region: 'asia',
    status: { ok: true },
    displayItems: [],
    items: [],
    silentEvent: null,
    agendaOffset: null,
  });

  const html = renderHtml(snapshot);
  assert.ok(html.includes('data-region="asia"'));
  assert.match(html, /<article class="country(?: is-failed)?" data-code="DE" data-country="DE" data-region="europe"/);
  assert.match(html, /<article class="country(?: is-failed)?" data-code="JP" data-country="JP" data-region="asia"/);
  assert.equal((html.match(/<article class="country(?: |")/g) || []).length, 2, '每国只渲染一张卡片');
});

test('地区写错时归到「其他」，不悄悄算进亚洲', () => {
  const snapshot = makeSnapshot();
  snapshot.countries[0].region = 'mars';
  const html = renderHtml(snapshot);

  assert.match(html, /<article class="country(?: is-failed)?" data-code="DE" data-country="DE" data-region="others"/);
  assert.ok(!html.includes('data-code="DE" data-country="DE" data-region="asia"'));
});

test('关于页与状态页的入口留在页面上', () => {
  const html = renderHtml(makeSnapshot());
  assert.ok(html.includes('href="about.html"'));
  assert.ok(html.includes('href="status.html"'));
  assert.ok(html.includes('href="about.html#credits"'), '首页提供素材署名入口');
});

test('首页包含就地摘要弹层，标题仍保留事件档案链接', () => {
  const snapshot = makeSnapshot();
  snapshot.countries[0].items[0].summary = '德国基民盟与社民党席位接近。';
  const html = renderHtml(snapshot);
  assert.ok(html.includes('id="story-dialog"'));
  assert.ok(html.includes('id="story-dialog-summary"'));
  assert.ok(html.includes('id="story-dialog-archive"'));
  assert.ok(html.includes('查看事件档案'));
  assert.ok(html.includes('class="summary">德国基民盟与社民党席位接近。'));
  assert.ok(html.includes('event.html?e=evt_1'));
});

test('生产首页使用 event.html 事件档案，不残留设计稿链接', () => {
  const html = renderHtml(makeSnapshot());
  assert.ok(html.includes('event.html?e=evt_1'));
  assert.ok(!html.includes('mockup-event.html'));
  assert.ok(!html.includes('../data/'));
  assert.ok(html.includes('assets/immersive/textures/') || html.includes('assets/immersive/'));
});

test('页面零第三方请求：脚本与纹理只走同源 assets/immersive/', () => {
  const html = renderHtml(makeSnapshot());
  for (const pattern of [/@import/i, /url\(\s*['"]?https?:/i]) {
    assert.ok(!pattern.test(html), `不应出现外部样式资源：${pattern}`);
  }
  const scripts = html.match(/<script\b[^>]*>/gi) || [];
  for (const tag of scripts) {
    if (!/\bsrc=/i.test(tag)) continue;
    assert.match(tag, /src="assets\/immersive\/[^"]+"/, `脚本必须是同源本地资源：${tag}`);
  }
  assert.ok(scripts.some((tag) => tag.includes('src="assets/immersive/three.min.js"')));
  // favicon 是内联 data: URI；样式只允许同源 assets/immersive/draft.css，不能指向任何外部地址
  for (const tag of html.match(/<link\b[^>]*>/gi) || []) {
    assert.match(tag, /href="(?:data:|assets\/immersive\/draft\.css\?v=)/, `link 只允许内联 data: URI 或同源样式：${tag}`);
  }
});

test('页面元信息：标题带样本国数与时间，og / theme-color / favicon 齐全', () => {
  const html = renderHtml(makeSnapshot());
  assert.match(html, /<title>世界头条切片 · 2 国头条样本 10\/28 14:00<\/title>/);
  assert.ok(html.includes('property="og:title"'));
  assert.ok(html.includes('property="og:description"'));
  assert.ok(html.includes('property="og:site_name"'));
  assert.ok(html.includes('name="theme-color"'));
  assert.ok(html.includes('<meta name="robots" content="noindex, nofollow">'), '低传播口径：默认不收录');
  assert.ok(html.includes('rel="icon" href="data:image/svg+xml,'));
  assert.ok(!html.includes('og:image'), 'design §11.9：v1 不生成分享图');
  assert.ok(!html.includes('rel="canonical"'), '还没有自定义域名，宁缺不假');
});

test('突变国家显示「较上次突变」，没突变的不显示', () => {
  assert.ok(!renderHtml(makeSnapshot()).includes('较上次突变'));

  const shifted = makeSnapshot();
  shifted.countries[0].suddenShift = {
    isShift: true,
    setDistance: 0.9,
    topicDistance: 0.2,
    comparedTo: '2026-10-28T00:00:00.000Z',
  };
  const html = renderHtml(shifted);
  assert.ok(html.includes('较上次突变'));
  assert.ok(html.includes('class="badge is-alert"'), '较上次突变做成国家顶部可展开徽标');
  assert.ok(html.includes('class="country-badges"'));
});

test('同一时间窗里的「突变」不挂到页面上（手动重跑会全变）', () => {
  const snapshot = makeSnapshot();
  snapshot.countries[0].suddenShift = {
    isShift: true,
    setDistance: 1,
    topicDistance: 0.2,
    comparedTo: snapshot.slot,
  };
  assert.ok(!renderHtml(snapshot).includes('较上次突变'));
});

test('无脚本时给出文字说明，不只靠样式', () => {
  const html = renderHtml(makeSnapshot());
  assert.ok(html.includes('<noscript>'));
  assert.ok(html.includes('地理场景需要 JavaScript'));
  assert.equal(html.split('地理场景需要 JavaScript').length - 1, 1);
});

test('事件档案页的 head 也带元信息', () => {
  const html = renderEventHtml(makeSnapshot());
  assert.ok(html.includes('property="og:title"'));
  assert.ok(html.includes('name="theme-color"'));
  assert.ok(html.includes('rel="icon" href="data:image/svg+xml,'));
});

test('没有脚本时也有可读的降级样式', () => {
  const html = renderHtml(makeSnapshot());
  assert.ok(html.includes('html:not(.js) .story-panel'), '阅读面板要在无 JS 时回到正常流');
  assert.ok(html.includes('html:not(.js) #universe'), '没有脚本就别留一块空画布');
  assert.ok(html.includes('html:not(.js) .intro') || html.includes('html:not(.js) #intro'), '无 JS 时不显示加载遮罩');
});

test('标题里的 </script> 作为文本转义，页面脚本标签数量固定', () => {
  const snapshot = makeSnapshot();
  snapshot.countries[0].items[0].titleOriginal = 'x</script><script>alert(1)</script>';
  snapshot.countries[0].items[0].titleDisplay = snapshot.countries[0].items[0].titleOriginal;

  const html = renderHtml(snapshot);
  assert.ok(!html.includes('<script>alert(1)'), '原始字符串不能出现在页面里');
  assert.ok(html.includes('&lt;/script&gt;'), '标题按实体转义');
  assert.equal((html.match(/<script\b/g) || []).length, (html.match(/<\/script>/g) || []).length, 'script 开合标签数量一致');
  assert.equal((html.match(/<\/script>/g) || []).length, 8, '只允许 1 个内联引导 + 4 个同源库脚本 + 1 个主脚本 + 2 个同源交互脚本');
});

// ---------------------------------------------------------------- 事件档案页

function eventSnapshot() {
  return {
    schemaVersion: '1.0',
    generatedAt: '2026-12-10T06:03:21.000Z',
    slot: '2026-12-10T06:00:00.000Z',
    stats: { countriesValid: 2 },
    topConsensus: null,
    countries: [
      {
        code: 'DE',
        name: '德国',
        region: 'europe',
        status: { ok: true, itemsFetched: 15 },
        items: [
          {
            rank: 2,
            eventId: 'evt_shared',
            titleOriginal: 'Opposition gewinnt knapp',
            titleDisplay: '反对党以微弱优势获胜',
            lang: 'de',
            publisher: 'Spiegel',
            url: 'https://www.spiegel.de/politik/x',
            linkDecoded: true,
            summary: '德国基民盟与社民党席位接近。',
            publishedAt: '2026-12-10T05:00:00.000Z',
            consensusCount: 12,
            consecutiveDays: 3,
          },
        ],
      },
      {
        code: 'JP',
        name: '日本',
        region: 'asia',
        status: { ok: true, itemsFetched: 15 },
        items: [
          {
            rank: 1,
            eventId: 'evt_shared',
            titleOriginal: '野党が僅差で勝利',
            titleDisplay: '在野党以微弱优势获胜',
            lang: 'ja',
            publisher: '読売新聞',
            url: 'news.google.com/rss/articles/xxx',
            linkDecoded: false,
            consensusCount: 12,
            consecutiveDays: 3,
          },
          {
            rank: 3,
            eventId: 'evt_jp_only',
            titleOriginal: '日本だけの話',
            titleDisplay: '只有日本在报',
            lang: 'ja',
            publisher: '日経',
            url: 'https://www.nikkei.com/x',
            linkDecoded: true,
          },
        ],
      },
    ],
  };
}

test('事件档案页：同一事件收齐各国标题，解不出地址的不给外链', () => {
  const html = renderEventHtml(eventSnapshot());
  assert.ok(html.includes('事件档案'));
  assert.ok(html.includes('"evt_shared"'));
  assert.ok(html.includes('Opposition gewinnt knapp'));
  assert.ok(html.includes('野党が僅差で勝利'));
  assert.ok(!html.includes('news.google.com'), '解不出真实域名时不得出现中转地址');
});

test('事件档案页：没报这件事的有效样本国列为「没有出现」', () => {
  const html = renderEventHtml(eventSnapshot());
  const data = JSON.parse(html.match(/var EVENTS = (.*);\n/)[1]);
  const shared = data.evt_shared;
  assert.equal(shared.entries.length, 2);
  assert.deepEqual(shared.missing, [], '两国都在报，缺失列表应为空');

  const jpOnly = data.evt_jp_only;
  assert.equal(jpOnly.entries.length, 1);
  assert.deepEqual(jpOnly.missing.map((c) => c.code), ['DE']);
  assert.equal(jpOnly.totalValid, 2);
});

test('事件档案页：标题里的 </script> 不能截断内联数据', () => {
  const snapshot = eventSnapshot();
  snapshot.countries[1].items[1].titleOriginal = 'bad</script><script>alert(1)</script>';
  const html = renderEventHtml(snapshot);
  assert.ok(!html.includes('<script>alert(1)'));
  assert.ok(!html.includes('</script><script>'));
});

// ---------------------------------------------------------------- 向量化

test('tokenize 对 CJK 用 2-gram，对拉丁与西里尔按词切', () => {
  assert.deepEqual(tokenize('EU summit'), ['eu', 'summit']);
  const cjk = tokenize('全球峰会');
  assert.ok(cjk.includes('全球'));
  assert.ok(cjk.includes('球峰'));
  assert.ok(cjk.includes('峰会'));
  const ru = tokenize('Путин прибыл в Пекин');
  assert.deepEqual(ru, ['путин', 'прибыл', 'пекин']);
});

test('stub embedder 确定性且已归一化，共词多则余弦高', async () => {
  const embedder = await createEmbedder({ provider: 'stub' });
  const [a, b, c] = await embedder.embed([
    'trump announces tariff on vehicles',
    'trump announces new tariff package',
    'flooding hits southern california coast',
  ]);

  assert.equal(a.length, 256);
  let norm = 0;
  for (const value of a) norm += value * value;
  assert.ok(Math.abs(norm - 1) < 1e-5, '向量应已 L2 归一化');

  assert.ok(cosine(a, b) > cosine(a, c), '共词多的应更相似');

  // 同一输入两次结果必须一致（否则聚类不可复现）
  const [again] = await embedder.embed(['trump announces tariff on vehicles']);
  assert.ok(Math.abs(cosine(a, again) - 1) < 1e-6);
});

test('tfidf embedder 给稀有词更高权重', async () => {
  const corpus = ['election result', 'election recount', 'election result', 'earthquake strikes'];
  const embedder = await createEmbedder({ provider: 'tfidf', corpus });
  const [rare, common] = await embedder.embed(['earthquake', 'election']);
  assert.ok(rare.some((value) => value !== 0));
  assert.ok(common.some((value) => value !== 0));
});

test('未知 provider 明确报错，不静默降级', async () => {
  await assert.rejects(() => createEmbedder({ provider: 'nope' }), /未知的 embedding provider/);
});

// ---------------------------------------------------------------- 翻译

test('无密钥时自动降级到 stub，返回 null 而不是抛错', async () => {
  const translator = createTranslator({ provider: 'deepl', apiKey: '' });
  assert.equal(translator.name, 'stub');
  const result = await translator.translate([{ text: 'Hallo Welt', lang: 'de' }]);
  assert.deepEqual(result.texts, [null]);
});

test('超预算时整批跳过翻译，不报错', async () => {
  const translator = createTranslator({ provider: 'fake', charsUsed: 399_999 });
  const result = await translator.translate([{ text: 'x'.repeat(100), lang: 'en' }]);
  assert.deepEqual(result.texts, [null]);
  assert.equal(result.skipped, 'month_budget');
});

test('fake provider 产出可识别译文，条数对齐', async () => {
  const translator = createTranslator({ provider: 'fake' });
  const result = await translator.translate([
    { text: 'one', lang: 'en' },
    { text: 'two', lang: 'en' },
  ]);
  assert.equal(result.texts.length, 2);
  assert.ok(result.texts[0].includes('one'));
});
test('事件对照保留展示位以外的标题，来源没有还原时不提供外链', () => {
  const snapshot = makeSnapshot();
  const country = snapshot.countries[0];
  const first = country.items[0];
  country.items = Array.from({length: 10}, (_, i) => ({ ...first, rank: i+1, eventId: `evt_${i+1}`, consensusCount: i === 9 ? 2 : 1, linkDecoded: false }));
  const html = renderHtml(snapshot);
  const links = JSON.parse(html.match(/var EVENT_LINKS=(.+);/)[1]);
  assert.equal(links.evt_10.reports.DE.rank, 10);
  assert.equal(links.evt_10.reports.DE.url, '');
  assert.equal(links.evt_10.reports.DE.titleDisplay, first.titleDisplay);
  assert.equal((html.match(/<li class="headline"/g) || []).length, 8);
  assert.ok(!html.includes('class="headline" data-event="evt_10"'));
});

test('时间切片只接受更早的有效快照，不内嵌旧链接或旧摘要', () => {
  const current = makeSnapshot();
  const previous = makeSnapshot();
  assert.ok(!renderHtml(current, { previousSnapshot: previous }).includes('id="time-toggle"'));
  previous.slot = '2026-10-27T06:00:00Z';
  Object.assign(previous.countries[0].items[0], {
    titleDisplay: '上期标题：审查结果</script>', url: 'https://example.org/old', summary: '只在上期出现的正文摘要',
  });
  const html = renderHtml(current, { previousSnapshot: previous });
  const slices = JSON.parse(html.match(/var TIME_SLICES=(.+);/)[1]);
  assert.equal(slices[0].events[0].label, previous.countries[0].items[0].titleDisplay);
  assert.equal(slices[1].slot, current.slot);
  assert.ok(!html.includes('example.org/old') && !html.includes('只在上期出现的正文摘要'));
  assert.ok(!html.includes('审查结果</script>'));
  assert.deepEqual(findBannedWordsInSnapshotHtml(html, current, previous), []);
  previous.countries = [];
  assert.ok(!renderHtml(current, { previousSnapshot: previous }).includes('id="time-toggle"'));
});
