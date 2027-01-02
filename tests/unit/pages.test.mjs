import test from 'node:test';
import assert from 'node:assert/strict';

import { buildStatus, renderStatusHtml, nextRunAfter } from '../../src/lib/status.mjs';
import { renderAboutHtml } from '../../src/lib/about.mjs';
import { findBannedWords, renderEventHtml } from '../../src/lib/render.mjs';

function country(code, name, fetched, extra = {}) {
  return {
    country: { code, name },
    feed: { httpStatus: extra.httpStatus ?? 200, latencyMs: 120, error: extra.error ?? null },
    items: new Array(fetched).fill({}),
    itemsFetched: fetched,
  };
}

const NOW = new Date('2026-12-10T06:05:00.000Z');

/** 按真实配置规模（17 国）构造，否则 §5.5 的阈值规则没有意义。 */
const NAMES = {
  US: '美国', BR: '巴西', CA: '加拿大', MX: '墨西哥', GB: '英国', DE: '德国', FR: '法国',
  IT: '意大利', ES: '西班牙', RU: '俄罗斯', JP: '日本', KR: '韩国', IN: '印度', ID: '印尼',
  CN: '中国', AU: '澳大利亚', ZA: '南非',
};

function roster(overrides = {}) {
  return Object.entries(NAMES).map(([code, name]) =>
    country(code, name, overrides[code]?.fetched ?? 15, overrides[code] || {}),
  );
}

// ---------------------------------------------------------------- 总体状态

test('状态：全部正常时是绿', () => {
  const status = buildStatus({
    perCountry: roster(),
    translator: { name: 'stub', charsUsed: 0 },
    embedder: { cacheHit: true },
    now: NOW,
  });
  assert.equal(status.overall, 'green');
});

test('状态：单国失败是黄，不是红', () => {
  const status = buildStatus({
    perCountry: roster({ DE: { fetched: 0, httpStatus: 503, error: 'timeout' } }),
    translator: { name: 'stub', charsUsed: 0 },
    embedder: {},
    now: NOW,
  });
  assert.equal(status.overall, 'yellow');
  const de = status.countries.find((entry) => entry.code === 'DE');
  assert.equal(de.ok, false);
  assert.equal(de.note, 'timeout');
});

test('状态：三个国家失败就转红', () => {
  const status = buildStatus({
    perCountry: roster({ DE: { fetched: 0 }, FR: { fetched: 0 }, JP: { fetched: 0 } }),
    translator: { name: 'stub', charsUsed: 0 },
    embedder: {},
    now: NOW,
  });
  assert.equal(status.overall, 'red');
});

test('状态：样本少于 12 条但不算失败时也是黄', () => {
  const status = buildStatus({
    perCountry: roster({ DE: { fetched: 11 } }),
    translator: { name: 'stub', charsUsed: 0 },
    embedder: {},
    now: NOW,
  });
  assert.equal(status.overall, 'yellow');
  const de = status.countries.find((entry) => entry.code === 'DE');
  assert.equal(de.ok, true, '11 条仍算成功，只是样本偏少');
  assert.match(de.note, /样本偏少/);
});

// ---------------------------------------------------------------- 累积量

test('状态：连续失败次数跨运行累积', () => {
  const previous = {
    updatedAt: '2026-12-10T00:00:00.000Z',
    countries: [{ code: 'DE', ok: false, lastSuccessAt: '2026-12-09T06:00:00.000Z', consecutiveFailures: 2 }],
  };

  const status = buildStatus({
    perCountry: roster({ DE: { fetched: 0 } }),
    translator: { name: 'stub', charsUsed: 0 },
    embedder: {},
    previous,
    now: NOW,
  });

  const de = status.countries.find((entry) => entry.code === 'DE');
  assert.equal(de.consecutiveFailures, 3, '上一次是 2，这次应该变 3');
  assert.equal(de.lastSuccessAt, '2026-12-09T06:00:00.000Z', '失败时保留上次成功时间');
  assert.equal(de.stale, true);
});

test('状态：恢复成功后连续失败清零', () => {
  const previous = {
    updatedAt: '2026-12-10T00:00:00.000Z',
    countries: [{ code: 'DE', ok: false, lastSuccessAt: '2026-12-09T06:00:00.000Z', consecutiveFailures: 5 }],
  };
  const status = buildStatus({
    perCountry: [country('DE', '德国', 15)],
    translator: { name: 'stub', charsUsed: 0 },
    embedder: {},
    previous,
    now: NOW,
  });
  assert.equal(status.countries[0].consecutiveFailures, 0);
  assert.equal(status.countries[0].stale, false);
});

test('状态：同月内翻译字符数累加，跨月归零', () => {
  const sameMonth = buildStatus({
    perCountry: [country('US', '美国', 15)],
    translator: { name: 'deepl', charsUsed: 1200 },
    embedder: {},
    previous: { updatedAt: '2026-12-01T06:00:00.000Z', resources: { translationCharsThisMonth: 3000 } },
    now: NOW,
  });
  assert.equal(sameMonth.resources.translationCharsThisMonth, 4200);

  const nextMonth = buildStatus({
    perCountry: [country('US', '美国', 15)],
    translator: { name: 'deepl', charsUsed: 1200 },
    embedder: {},
    previous: { updatedAt: '2026-11-28T06:00:00.000Z', resources: { translationCharsThisMonth: 300000 } },
    now: NOW,
  });
  assert.equal(nextMonth.resources.translationCharsThisMonth, 1200, '换月要从零开始');
});

test('状态：下次运行时间按 06:00 / 16:00 UTC 推算', () => {
  assert.equal(nextRunAfter(new Date('2026-12-10T05:00:00Z')).toISOString(), '2026-12-10T06:00:00.000Z');
  assert.equal(nextRunAfter(new Date('2026-12-10T06:00:00Z')).toISOString(), '2026-12-10T16:00:00.000Z');
  assert.equal(nextRunAfter(new Date('2026-12-10T17:00:00Z')).toISOString(), '2026-12-11T06:00:00.000Z');
});

// ---------------------------------------------------------------- 渲染

function sampleStatus() {
  return buildStatus({
    perCountry: roster({ DE: { fetched: 0, httpStatus: 503, error: 'timeout' } }),
    translator: { name: 'deepl', charsUsed: 100 },
    embedder: { cacheHit: true },
    now: NOW,
  });
}

test('状态页：渲染出每个国家与资源用量', () => {
  const html = renderStatusHtml(sampleStatus());
  assert.ok(html.includes('美国'));
  assert.ok(html.includes('德国'));
  assert.ok(html.includes('timeout'));
  assert.ok(html.includes('deepl'));
  assert.ok(html.includes('部分异常'), '总体状态要用文字，不能只靠颜色');
});

test('状态页：说明绿点不代表内容质量', () => {
  const html = renderStatusHtml(sampleStatus());
  assert.ok(html.includes('不代表内容质量'));
});

test('状态页：展示内容筛查模式、命中与告警', () => {
  const status = {
    ...sampleStatus(),
    screening: {
      mode: 'record',
      softHits: 7,
      hardHits: 1,
      excludedClusters: 1,
      excludedItems: 3,
      softLimit: 5,
      softAlert: true,
    },
  };
  const html = renderStatusHtml(status);
  assert.ok(html.includes('内容筛查'));
  assert.ok(html.includes('记录并发布'));
  assert.ok(html.includes('7 / 告警线 5'));
  assert.ok(html.includes('1 / 3'));
  assert.ok(html.includes('规则可能过宽'));
  assert.deepEqual(findBannedWords(html), []);
});

test('内容筛查默认只记录 soft，不会自动剔除', async () => {
  const { SCREEN_MODE, MAX_SOFT_HITS } = await import('../../src/lib/constants.mjs');
  assert.equal(SCREEN_MODE, 'record');
  assert.ok(MAX_SOFT_HITS > 0);
});

test('关于页：包含设计要求的每一条声明', () => {
  const html = renderAboutHtml({ snapshot: { slot: NOW.toISOString(), stats: {} }, status: sampleStatus() });
  const required = [
    '不代表该国媒体没有报道',   // §12.2-4 未包含≠未报道
    '不代表立场',               // §9.5 偏移不代表立场
    '不引导任何绕过手段',       // D11/D26
    '原文以链接指向的页面为准', // 翻译声明
    '直达发布方真实域名',       // D25
    '站内的事件档案',           // 标题进站内档案，来源才出站
    '中国源仅展示原标题与直达原文的链接', // 中国源：不翻译、不摘要、直接外链
    '算法排序结果',             // 样本不是头版
    '不是新闻阅读器',
    '内容筛查',                 // §7.6.6 披露筛查
    'hard',                     // hard 整簇剔除
    'soft',                     // soft 只记录
  ];
  for (const phrase of required) {
    assert.ok(html.includes(phrase), `关于页缺少必需表述：${phrase}`);
  }
});

test('关于页：公开当前线上地址', () => {
  const html = renderAboutHtml({ snapshot: { stats: {} }, status: sampleStatus() });
  assert.ok(html.includes('本站地址'));
  assert.ok(html.includes('https://word-headlines-snapshot.1816414891.workers.dev/'));
  assert.ok(html.includes('Cloudflare Workers'));
});

test('关于页：联系邮箱是真实可达地址，版权与反馈入口都能点', () => {
  const html = renderAboutHtml({ snapshot: { stats: {} }, status: sampleStatus() });
  assert.ok(html.includes('qqstrangehamburger@gmail.com'));
  assert.ok(html.includes('href="mailto:qqstrangehamburger@gmail.com"'));
  assert.ok(!html.includes('example.com'));
  assert.ok(!html.includes('CONTACT_URL') && !html.includes('${CONTACT_EMAIL}'));
});

test('关于页保留三维地球素材署名与许可（CC BY 4.0）', () => {
  const html = renderAboutHtml({ snapshot: { stats: {} }, status: sampleStatus() });
  assert.ok(html.includes('id="credits"'));
  assert.ok(html.includes('Solar System Scope'));
  assert.ok(html.includes('CC BY 4.0'));
  assert.ok(html.includes('Natural Earth'));
  assert.ok(html.includes('Three.js'));
});

test('事件档案页返回新首页', () => {
  const html = renderEventHtml({ generatedAt: NOW.toISOString(), slot: NOW.toISOString(), countries: [] });
  assert.ok(html.includes('返回首页'));
  assert.ok(!html.includes('返回换片机'));
});

test('关于页与状态页都不含指控性词', () => {
  const status = sampleStatus();
  assert.deepEqual(findBannedWords(renderStatusHtml(status)), []);
  assert.deepEqual(findBannedWords(renderAboutHtml({ snapshot: { stats: {} }, status })), []);
});

test('关于页：没有状态数据时也能渲染，不抛错', () => {
  const html = renderAboutHtml({ snapshot: { stats: { itemsAfterDedupe: 200, clusters: 150 } } });
  assert.ok(html.includes('关于本站'));
  assert.ok(html.includes('200'));
});

test('状态页与关于页也带页面元信息（design §11.9）', () => {
  const status = sampleStatus();
  const pages = [
    renderStatusHtml(status),
    renderAboutHtml({ snapshot: { slot: NOW.toISOString(), stats: {} }, status }),
  ];

  for (const html of pages) {
    assert.ok(html.includes('property="og:title"'));
    assert.ok(html.includes('property="og:description"'));
    assert.ok(html.includes('name="theme-color"'));
    assert.ok(html.includes('rel="icon" href="data:image/svg+xml,'));
    assert.ok(html.includes('name="description"'));
    assert.ok(html.includes('<meta name="robots" content="noindex, nofollow">'), '低传播口径：默认禁止搜索引擎收录');
    assert.equal((html.match(/<title>/g) || []).length, 1, '标题只能出现一次');
  }
});