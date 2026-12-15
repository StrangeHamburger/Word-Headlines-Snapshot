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
  const html = '<div><div>这是一段没有段落标签的正文，长度足够触发退化分支，用来验证不会返回空。</div></div>';
  const { text, paragraphs } = extractMainText(html);
  assert.equal(paragraphs, 1);
  assert.ok(text.includes('没有段落标签'));
});

test('正文抽取：空页面返回空而不是抛错', () => {
  assert.deepEqual(extractMainText(''), { text: '', paragraphs: 0 });
  assert.deepEqual(extractMainText('<html><body></body></html>'), { text: '', paragraphs: 0 });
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

test('摘要器：调用模型并取回概括', async () => {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      requests.push(JSON.parse(body));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        choices: [{ message: { content: '西班牙两列车相撞，至少三十人死亡，全国哀悼三天。' } }],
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
    assert.equal(summary, '西班牙两列车相撞，至少三十人死亡，全国哀悼三天。');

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
    const summarizer = createSummarizer({ apiKey: 'k', endpoint: `http://127.0.0.1:${port}/v1`, model: 'm' });
    assert.equal(await summarizer.summarize({ title: 't', text: 'x' }), null);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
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
  assert.equal(results.get('https://b.example/2').summary, null);
  assert.match(results.get('https://b.example/2').error, /403/);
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