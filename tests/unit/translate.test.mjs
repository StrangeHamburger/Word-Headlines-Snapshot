import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { createTranslator, parseTitleArray, MONTH_CHAR_LIMIT } from '../../src/lib/translate.mjs';

/**
 * 起一个假的 OpenAI 兼容接口。
 * 没有真实密钥也要能把"请求长什么样、返回怎么解析、失败怎么降级"测到。
 */
async function startMock(handler) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      let parsed = null;
      try {
        parsed = JSON.parse(body);
      } catch {
        parsed = null;
      }
      requests.push({ url: req.url, headers: req.headers, body: parsed });
      handler(req, res, parsed, requests.length);
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    endpoint: `http://127.0.0.1:${port}/v1`,
    requests,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function replyWith(res, titles) {
  const content = JSON.stringify(titles);
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ choices: [{ message: { content } }] }));
}

test('OpenAI 兼容：批量发送并原样取回译文', async () => {
  const mock = await startMock((req, res, body) => {
    const titles = JSON.parse(body.messages[1].content);
    replyWith(res, titles.map((title) => `译:${title}`));
  });

  try {
    const translator = createTranslator({
      provider: 'openai',
      apiKey: 'test-key',
      endpoint: mock.endpoint,
      model: 'mock-model',
    });

    const result = await translator.translate([
      { text: 'First headline', lang: 'en' },
      { text: 'Zweite Schlagzeile', lang: 'de' },
    ]);

    assert.deepEqual(result.texts, ['译:First headline', '译:Zweite Schlagzeile']);
    assert.equal(result.provider, 'openai');

    const request = mock.requests[0];
    assert.equal(request.url, '/v1/chat/completions');
    assert.equal(request.headers.authorization, 'Bearer test-key');
    assert.equal(request.body.model, 'mock-model');
    assert.equal(request.body.temperature, 0);
    assert.deepEqual(JSON.parse(request.body.messages[1].content), ['First headline', 'Zweite Schlagzeile']);
  } finally {
    await mock.close();
  }
});

test('OpenAI 兼容：超过一批时自动分批，顺序不乱', async () => {
  const mock = await startMock((req, res, body) => {
    const titles = JSON.parse(body.messages[1].content);
    replyWith(res, titles.map((title) => `译:${title}`));
  });

  try {
    const translator = createTranslator({
      provider: 'openai',
      apiKey: 'k',
      endpoint: mock.endpoint,
      model: 'm',
    });

    const entries = Array.from({ length: 45 }, (_, index) => ({ text: `标题 ${index}`, lang: 'en' }));
    const result = await translator.translate(entries);

    assert.equal(result.texts.length, 45);
    assert.equal(result.texts[0], '译:标题 0');
    assert.equal(result.texts[44], '译:标题 44');
    assert.equal(mock.requests.length, 3, '45 条 / 每批 20 条 = 3 次请求');
  } finally {
    await mock.close();
  }
});

test('OpenAI 兼容：返回条数对不上时整批作废，不冒险错位', async () => {
  const mock = await startMock((req, res) => {
    replyWith(res, ['只有一条']);
  });

  try {
    const translator = createTranslator({
      provider: 'openai',
      apiKey: 'k',
      endpoint: mock.endpoint,
      model: 'm',
      retryDelayMs: 0,
    });

    const result = await translator.translate([{ text: 'a' }, { text: 'b' }]);
    assert.deepEqual(result.texts, [null, null]);
    assert.equal(result.error, 'count_mismatch');
  } finally {
    await mock.close();
  }
});

test('OpenAI 兼容：坏批次不影响已译好的批次（不再整份作废）', async () => {
  const mock = await startMock((req, res, body) => {
    const titles = JSON.parse(body.messages[1].content);
    if (titles.some((title) => title.startsWith('BAD'))) {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end('{}');
      return;
    }
    replyWith(res, titles.map((title) => `译:${title}`));
  });

  try {
    const translator = createTranslator({
      provider: 'openai',
      apiKey: 'k',
      endpoint: mock.endpoint,
      model: 'm',
      retryDelayMs: 0,
    });
    const entries = Array.from({ length: 22 }, (_, index) => ({
      text: `${index >= 20 ? 'BAD' : 'OK'} 标题 ${index}`,
      lang: 'ja',
    }));
    const result = await translator.translate(entries);

    assert.equal(result.texts[0], '译:OK 标题 0');
    assert.equal(result.texts[19], '译:OK 标题 19');
    assert.equal(result.texts[20], null);
    assert.equal(result.texts[21], null);
    assert.match(result.error, /500/);
    assert.ok(result.chars > 0, '成功批次的字符数仍应计入');
  } finally {
    await mock.close();
  }
});

test('OpenAI 兼容：瞬时 503 自动重试后恢复，译文不错位', async () => {
  const mock = await startMock((req, res, body, count) => {
    const titles = JSON.parse(body.messages[1].content);
    if (count === 1) {
      res.writeHead(503, { 'content-type': 'application/json' });
      res.end('{}');
      return;
    }
    replyWith(res, titles.map((title) => `译:${title}`));
  });

  try {
    const translator = createTranslator({
      provider: 'openai',
      apiKey: 'k',
      endpoint: mock.endpoint,
      model: 'm',
      retryDelayMs: 0,
    });
    const result = await translator.translate([
      { text: 'first', lang: 'ja' },
      { text: 'second', lang: 'ko' },
    ]);
    assert.deepEqual(result.texts, ['译:first', '译:second']);
    assert.equal(mock.requests.length, 2);
    assert.equal(result.error, undefined);
  } finally {
    await mock.close();
  }
});

test('OpenAI 兼容：批内个别空值或原样复读外文时逐条重译补救', async () => {
  const mock = await startMock((req, res, body) => {
    const titles = JSON.parse(body.messages[1].content);
    if (titles.length > 1) {
      // 第二条原样返回日文，模拟模型漏翻
      replyWith(res, [`译:${titles[0]}`, titles[1]]);
      return;
    }
    replyWith(res, [`译:${titles[0]}`]);
  });

  try {
    const translator = createTranslator({
      provider: 'openai',
      apiKey: 'k',
      endpoint: mock.endpoint,
      model: 'm',
      retryDelayMs: 0,
    });
    const result = await translator.translate([
      { text: 'First headline', lang: 'en' },
      { text: '米中会談で台湾問題を協議', lang: 'ja' },
    ]);

    assert.deepEqual(result.texts, ['译:First headline', '译:米中会談で台湾問題を協議']);
    assert.equal(mock.requests.length, 2, '首轮批量 1 次 + 对漏翻条目的单条补救 1 次');
    assert.equal(result.error, undefined);
  } finally {
    await mock.close();
  }
});

test('OpenAI 兼容：接口报错时降级为无译文，不抛异常', async () => {
  const mock = await startMock((req, res) => {
    res.writeHead(401, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'invalid api key' } }));
  });

  try {
    const translator = createTranslator({
      provider: 'openai',
      apiKey: 'bad',
      endpoint: mock.endpoint,
      model: 'm',
    });

    const result = await translator.translate([{ text: 'x' }]);
    assert.deepEqual(result.texts, [null]);
    assert.match(result.error, /401/);
  } finally {
    await mock.close();
  }
});

test('没有密钥时自动降级到 stub，不会去调接口', async () => {
  const translator = createTranslator({ provider: 'openai', apiKey: '' });
  assert.equal(translator.name, 'stub');

  const result = await translator.translate([{ text: 'x' }]);
  assert.deepEqual(result.texts, [null]);
  assert.equal(result.skipped, 'no_provider');
});

test('月度字符预算用尽时跳过翻译，不报错', async () => {
  const translator = createTranslator({ provider: 'fake', charsUsed: MONTH_CHAR_LIMIT - 1 });
  const result = await translator.translate([{ text: '要超过预算的长标题'.repeat(10) }]);
  assert.deepEqual(result.texts, [null]);
  assert.equal(result.skipped, 'month_budget');
});

// ---------------------------------------------------------------- 解析

test('解析：容忍 ```json 代码块包裹', () => {
  const content = '```json\n["甲","乙"]\n```';
  assert.deepEqual(parseTitleArray(content, 2), ['甲', '乙']);
});

test('解析：容忍 {"translations": [...]} 形状', () => {
  const content = JSON.stringify({ translations: ['甲', '乙'] });
  assert.deepEqual(parseTitleArray(content, 2), ['甲', '乙']);
});

test('解析：条数不符返回 null', () => {
  assert.equal(parseTitleArray('["甲"]', 2), null);
});

test('解析：非 JSON 输出返回 null 而不是崩溃', () => {
  assert.equal(parseTitleArray('抱歉，我无法完成这个请求。', 1), null);
  assert.equal(parseTitleArray('', 1), null);
});

test('解析：数组里混进非字符串时占位为 null', () => {
  assert.deepEqual(parseTitleArray('["甲", 42]', 2), ['甲', null]);
});