import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { extractMainText, createSummarizer, enrichArticles } from '../../src/lib/article.mjs';

const ARTICLE_HTML = `<!doctype html>
<html><head>
  <title>测试文章</title>
  <style>body{color:#000}</style>
  <script>var tracking = 1;</script>
</head>
<body>
  <nav><p>首页 新闻 体育 关于我们 联系方式 广告投放 隐私政策 使用条款</p></nav>
  <header><p>某某日报 2026 年 12 月 10 日 星期三 今日共 32 版 国内统一刊号 CN11-0001</p></header>
  <article>
    <h1>西班牙两列火车相撞 至少三十人死亡</h1>
    <p>西班牙托莱多省周三发生高速列车相撞事故，据当地政府通报，已造成至少三十人死亡，数十人重伤，救援工作仍在进行中。</p>
    <p>事故发生在马德里至塞维利亚线路的一处弯道，两列车在夜间行驶时发生碰撞，现场救援人员表示伤亡人数可能进一步上升。</p>
    <p>西班牙首相已抵达现场，宣布全国哀悼三天。</p>
  </article>
  <aside><p>相关阅读：欧洲铁路安全标准之争再起，多国呼吁统一信号系统与列车调度规范。</p></aside>
  <footer><p>版权所有 转载请注明出处 本站内容仅代表作者观点 与本站立场无关 联系邮箱 editor@example.com</p></footer>
</body></html>`;

test('正文抽取：去掉导航页脚，只留正文段落', () => {
  const { text, paragraphs } = extractMainText(ARTICLE_HTML);

  assert.ok(paragraphs >= 3, `应抽到至少 3 段，实际 ${paragraphs}`);
  assert.ok(text.includes('托莱多省'));
  assert.ok(!text.includes('版权所有'), '页脚不该混进来');
  assert.ok(!text.includes('首页 新闻 体育'), '导航不该混进来');
  assert.ok(!text.includes('tracking'), '脚本不该混进来');
  assert.ok(!text.includes('相关阅读'), '侧栏不该混进来');
});

test('正文抽取：没有 <p> 的页面退化为整体去标签', () => {
  const content = '这是一段没有段落标签的正文，用来验证整体去标签退化的分支不会返回空内容。'.repeat(3);
  const html = `<div><div>${content}</div></div>`;
  const { text, paragraphs } = extractMainText(html);
  assert.equal(paragraphs, 1);
  assert.ok(text.includes('没有段落标签'));
});

test('正文抽取：空页面返回空而不是抛错', () => {
  assert.deepEqual(extractMainText(''), { text: '', paragraphs: 0 });
  assert.deepEqual(extractMainText('<html><body></body></html>'), { text: '', paragraphs: 0 });
});

test('正文抽取：优先读 JSON-LD articleBody，忽略页面噪声', () => {
  const body =
    '市政府周二公布新一年度交通改造计划，将新增三条快速公交线路，覆盖城郊十二个社区，预计惠及约三十万通勤者。' +
    '工程分两期实施，首期明年春季开工，资金来自中央财政专项拨款与地方配套预算。';
  const html = `<html><head><script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    articleBody: body,
  })}</script></head><body>
    <div><p>本站使用 cookies 改善浏览体验，继续浏览即表示同意我们的隐私政策与使用条款相关内容。</p></div>
    <div><p>这是一段页面上的门面推荐文字，不属于报道正文，但与 articleBody 不同，不应该被优先采用。</p></div>
  </body></html>`;
  const { text, paragraphs } = extractMainText(html);
  assert.equal(paragraphs, 1);
  assert.ok(text.includes('交通改造计划'));
  assert.ok(!text.includes('门面推荐'));
});

test('正文抽取：优先取 <article>/<main> 范围内的段落，不混入页外推荐', () => {
  const html = `<html><body>
    <div><p>${'页外推荐阅读内容，与报道本身无关。'.repeat(4)}</p></div>
    <article>
      <p>${'托莱多省周三发生高速列车相撞事故，当地政府通报已造成至少三十人死亡，救援仍在进行中。'.repeat(2)}</p>
    </article>
  </body></html>`;
  const { text } = extractMainText(html);
  assert.ok(text.includes('托莱多省'));
  assert.ok(!text.includes('页外推荐'));
});

test('正文抽取：正文不足最小长度或只有 cookie 提示时返回空，不硬凑', () => {
  assert.deepEqual(extractMainText('<html><body><p>一句话快讯。</p></body></html>'), { text: '', paragraphs: 0 });
  const cookies = `<html><body>${'We use cookies to improve your browsing experience and analyze traffic on this website. '.repeat(3)}</body></html>`;
  assert.deepEqual(extractMainText(cookies), { text: '', paragraphs: 0 });
});

test('正文抽取：损坏的 JSON-LD 不会抛错，退回普通段落', () => {
  const html = `<html><head><script type="application/ld+json">{bad json</script></head><body>
    <article><p>${'普通正文仍然可以正常抽取，不会因为结构化数据损坏而整体失败。'.repeat(3)}</p></article>
  </body></html>`;
  const { text } = extractMainText(html);
  assert.ok(text.includes('普通正文'));
});

test('正文抽取：过长的正文被截断，不会把上下文塞爆', () => {
  const long = Array.from({ length: 60 }, (_, i) => `<p>${'很长的段落内容'.repeat(12)}第${i}段</p>`).join('');
  const { text } = extractMainText(long);
  assert.ok(text.length <= 3000, `实际长度 ${text.length}`);
});

// ---------------------------------------------------------------- 摘要器

test('摘要器：没有密钥时返回 null，不做任何降级摘抄', () => {
  assert.equal(createSummarizer({ apiKey: '' }), null);
  assert.equal(createSummarizer({}), null);
});

const GOOD_SUMMARY = '西班牙两列高速列车周三在托莱多省相撞，已造成至少三十人死亡、数十人重伤，首相宣布全国哀悼三天。';

test('摘要器：调用模型并取回概括', async () => {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      requests.push(JSON.parse(body));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        choices: [{ message: { content: GOOD_SUMMARY } }],
      }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const summarizer = createSummarizer({
      apiKey: 'test',
      endpoint: `http://127.0.0.1:${port}/v1`,
      model: 'mock-model',
    });

    const summary = await summarizer.summarize({ title: '西班牙火车相撞', text: '正文若干' });
    assert.equal(summary, GOOD_SUMMARY);

    const request = requests[0];
    assert.equal(request.model, 'mock-model');
    assert.ok(request.messages[0].content.includes('简体中文'));
    assert.ok(request.messages[0].content.includes('200 字'));
    assert.ok(request.messages[1].content.includes('西班牙火车相撞'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('摘要器：模型答非所问（超长）时整条作废', async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: '啊'.repeat(300) } }] }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const summarizer = createSummarizer({
      apiKey: 'k',
      endpoint: `http://127.0.0.1:${port}/v1`,
      model: 'm',
      retryDelayMs: 0,
      sleep: async () => {},
    });
    const detailed = await summarizer.summarizeDetailed({ title: 't', text: 'x' });
    assert.equal(detailed.summary, null);
    assert.equal(detailed.status, 'model_too_long');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

function withSummaryServer(handler, fn) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      requests.push(JSON.parse(body));
      handler(requests.length, req, res);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', async () => {
    const { port } = server.address();
    try {
      await fn(`http://127.0.0.1:${port}/v1`, requests);
    } finally {
      await new Promise((done) => server.close(done));
    }
    resolve();
  }));
}

test('摘要器：首次超长时用压缩正文重试一次，成功则收下', async () => {
  await withSummaryServer((count, req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    if (count === 1) {
      res.end(JSON.stringify({ choices: [{ message: { content: '啊'.repeat(300) } }] }));
    } else {
      res.end(JSON.stringify({ choices: [{ message: { content: `「${GOOD_SUMMARY}」` } }] }));
    }
  }, async (endpoint, requests) => {
    const summarizer = createSummarizer({ apiKey: 'k', endpoint, model: 'm', retryDelayMs: 0, sleep: async () => {} });
    const detailed = await summarizer.summarizeDetailed({ title: 't', text: '长正文'.repeat(1000) });
    assert.equal(detailed.status, 'ok');
    assert.equal(detailed.summary, GOOD_SUMMARY, '应去掉模型多包的一层引号');
    assert.equal(requests.length, 2);
    assert.ok(requests[1].messages[0].content.includes('严格控制在 100 到 200 字'));
    assert.ok(requests[1].messages[1].content.length < requests[0].messages[1].content.length, '重试应压缩输入');
  });
});

test('摘要器：空回复 / 过短都标对应状态并作废，不硬发', async () => {
  await withSummaryServer((count, req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: count === 1 ? '   ' : '太短的概括。' } }] }));
  }, async (endpoint, requests) => {
    const summarizer = createSummarizer({ apiKey: 'k', endpoint, model: 'm', retryDelayMs: 0, sleep: async () => {} });
    const detailed = await summarizer.summarizeDetailed({ title: 't', text: '正文' });
    assert.equal(detailed.summary, null);
    assert.equal(detailed.status, 'model_too_short');
    assert.equal(requests.length, 2);
  });
});

test('摘要器：略超上限但句子完整的真实概括按句末截断收下', async () => {
  const longGood =
    '西班牙两列高速列车周三在托莱多省相撞，已造成至少三十人死亡、数十人重伤，首相宣布全国哀悼三天。' +
    '救援人员表示伤亡人数可能进一步上升，事故原因仍在调查之中。'.repeat(4);
  await withSummaryServer((count, req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: longGood } }] }));
  }, async (endpoint) => {
    const summarizer = createSummarizer({ apiKey: 'k', endpoint, model: 'm', retryDelayMs: 0, sleep: async () => {} });
    const detailed = await summarizer.summarizeDetailed({ title: 't', text: '正文' });
    assert.equal(detailed.status, 'ok');
    assert.ok(detailed.summary.length >= 40 && detailed.summary.length <= 260);
    assert.ok(detailed.summary.endsWith('。'));
  });
});

test('摘要器：接口瞬时 5xx 重试一次，非瞬时 4xx 不重试', async () => {
  await withSummaryServer((count, req, res) => {
    if (count === 1) {
      res.writeHead(503, { 'content-type': 'application/json' });
      res.end('{}');
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: GOOD_SUMMARY } }] }));
  }, async (endpoint, requests) => {
    const summarizer = createSummarizer({ apiKey: 'k', endpoint, model: 'm', retryDelayMs: 0, sleep: async () => {} });
    const detailed = await summarizer.summarizeDetailed({ title: 't', text: '正文' });
    assert.equal(detailed.status, 'ok');
    assert.equal(requests.length, 2);
  });

  await withSummaryServer((count, req, res) => {
    res.writeHead(400, { 'content-type': 'application/json' });
    res.end('{}');
  }, async (endpoint, requests) => {
    const summarizer = createSummarizer({ apiKey: 'k', endpoint, model: 'm', retryDelayMs: 0, sleep: async () => {} });
    const detailed = await summarizer.summarizeDetailed({ title: 't', text: '正文' });
    assert.equal(detailed.status, 'model_failed');
    assert.equal(requests.length, 1, '400 不应重试');
  });
});

// ---------------------------------------------------------------- 批量

test('批量：抓不到正文的条目不写摘要，也不抛错', async () => {
  const summarizer = { name: 'fake', summarize: async () => '概括' };
  const items = [
    { url: 'https://a.example/1', titleOriginal: 'A', linkDecoded: true },
    { url: 'https://b.example/2', titleOriginal: 'B', linkDecoded: true },
  ];

  const results = await enrichArticles(items, {
    summarizer,
    concurrency: 2,
    fetchImpl: async (url) => {
      if (url.includes('b.example')) throw new Error('HTTP 403');
      return ARTICLE_HTML;
    },
  });

  assert.equal(results.get('https://a.example/1').summary, '概括');
  assert.equal(results.get('https://a.example/1').status, 'ok');
  assert.equal(results.get('https://b.example/2').summary, null);
  assert.equal(results.get('https://b.example/2').status, 'fetch_failed');
  assert.match(results.get('https://b.example/2').error, /403/);
});

test('批量：非 UTF-8 页面按 meta  charset 解码后再抽取正文', async () => {
  const latinHtml =
    '<html><head><meta charset="iso-8859-1"></head><body><article>' +
    `<p>${'La société française a annoncé mardi un nouveau plan économique pour soutenir les ménages et les entreprises. '.repeat(2)}</p>` +
    '</article></body></html>';
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(Buffer.from(latinHtml, 'latin1'));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}/article`;

  try {
    const seen = [];
    const results = await enrichArticles(
      [{ url, titleOriginal: 'FR', linkDecoded: true }],
      {
        summarizer: {
          name: 'fake',
          summarize: async ({ text }) => {
            seen.push(text);
            return '概括';
          },
        },
        concurrency: 1,
        retries: 0,
      },
    );
    assert.equal(results.get(url).status, 'ok');
    assert.ok(seen[0].includes('société française'));
    assert.ok(seen[0].includes('ménages'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('批量：同一条 URL 只抓取一次，结果供重复条目共用', async () => {
  let calls = 0;
  const results = await enrichArticles(
    [
      { url: 'https://same.example/story', titleOriginal: 'A', linkDecoded: true },
      { url: 'https://same.example/story', titleOriginal: 'A2', linkDecoded: true },
    ],
    {
      summarizer: { name: 'fake', summarize: async () => '概括' },
      fetchImpl: async () => {
        calls += 1;
        return ARTICLE_HTML;
      },
    },
  );
  assert.equal(calls, 1);
  assert.equal(results.get('https://same.example/story').status, 'ok');
});

test('批量：未解析出真实域名的条目直接跳过，不去抓 Google 中转页', async () => {
  let called = 0;
  const results = await enrichArticles(
    [{ url: 'https://news.google.com/rss/articles/xxx', titleOriginal: 'X', linkDecoded: false }],
    { summarizer: { name: 'fake', summarize: async () => 'x' }, fetchImpl: async () => { called += 1; return ''; } },
  );

  assert.equal(called, 0, '不该去抓未解码的链接');
  assert.equal(results.size, 0);
});

test('批量：抓取瞬时失败重试，403 不重试，无正文不调模型', async () => {
  const calls = { retry: 0, forbidden: 0, noBody: 0 };
  let modelCalls = 0;
  const items = [
    { url: 'https://retry.example/1', titleOriginal: 'R', linkDecoded: true },
    { url: 'https://forbidden.example/2', titleOriginal: 'F', linkDecoded: true },
    { url: 'https://nobody.example/3', titleOriginal: 'N', linkDecoded: true },
  ];
  const results = await enrichArticles(items, {
    summarizer: {
      name: 'fake',
      summarize: async () => {
        modelCalls += 1;
        return '概括';
      },
    },
    concurrency: 1,
    retries: 1,
    retryDelayMs: 0,
    sleep: async () => {},
    fetchImpl: async (url) => {
      if (url.includes('retry.example')) {
        calls.retry += 1;
        if (calls.retry === 1) throw new Error('HTTP 503');
        return ARTICLE_HTML;
      }
      if (url.includes('forbidden.example')) {
        calls.forbidden += 1;
        throw new Error('HTTP 403');
      }
      calls.noBody += 1;
      return '<html><body><p>太短。</p></body></html>';
    },
  });

  assert.equal(calls.retry, 2);
  assert.equal(results.get('https://retry.example/1').status, 'ok');
  assert.equal(calls.forbidden, 1, '403 不应重试');
  assert.equal(results.get('https://forbidden.example/2').status, 'fetch_failed');
  assert.equal(results.get('https://nobody.example/3').status, 'no_body');
  assert.equal(modelCalls, 1, '只有拿到正文的那条才调模型，不给无正文条目硬编摘要');
});

test('批量：模型状态透传为 model_too_long / model_failed，不抛错', async () => {
  const summarizer = {
    name: 'fake',
    summarize: async () => null,
    summarizeDetailed: async ({ title }) => {
      if (title === 'LONG') return { summary: null, status: 'model_too_long', error: 'model_too_long' };
      throw new Error('摘要接口 HTTP 500');
    },
  };
  const results = await enrichArticles(
    [
      { url: 'https://a.example/long', titleOriginal: 'LONG', linkDecoded: true },
      { url: 'https://a.example/err', titleOriginal: 'ERR', linkDecoded: true },
    ],
    { summarizer, fetchImpl: async () => ARTICLE_HTML, concurrency: 2 },
  );
  assert.equal(results.get('https://a.example/long').status, 'model_too_long');
  assert.equal(results.get('https://a.example/err').status, 'model_failed');
});