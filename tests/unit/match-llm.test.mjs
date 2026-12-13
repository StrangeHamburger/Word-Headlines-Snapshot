import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { parseGroups, createLlmMatcher } from '../../src/lib/match-llm.mjs';

// ---------------------------------------------------------------- 解析

test('LLM 分组：合法 JSON 直接通过', () => {
  const groups = parseGroups('{"groups":[[0,3],[1,2],[4]]}', 5);
  assert.deepEqual(groups, [[0, 3], [1, 2], [4]]);
});

test('LLM 分组：去掉代码块围栏也能解析', () => {
  const groups = parseGroups('```json\n{"groups":[[0],[1]]}\n```', 2);
  assert.deepEqual(groups, [[0], [1]]);
});

test('LLM 分组：组顺序按最小编号归一化', () => {
  assert.deepEqual(parseGroups('{"groups":[[3],[0,1],[2]]}', 4), [[0, 1], [2], [3]]);
});

test('LLM 分组：缺编号、重复、越界一律拒绝', () => {
  assert.equal(parseGroups('{"groups":[[0,1]]}', 3), null, '缺编号');
  assert.equal(parseGroups('{"groups":[[0,0],[1]]}', 2), null, '重复');
  assert.equal(parseGroups('{"groups":[[0],[2]]}', 2), null, '越界');
  assert.equal(parseGroups('{"groups":[]}', 1), null, '空分组');
  assert.equal(parseGroups('不是 JSON', 2), null);
});

// ---------------------------------------------------------------- 调用

function fakeResponse(content) {
  return {
    ok: true,
    json: async () => ({ choices: [{ message: { content } }] }),
  };
}

const items = [
  { id: 'a', country: 'US', titleOriginal: 'Alpha' },
  { id: 'b', country: 'DE', titleOriginal: 'Alpha DE' },
  { id: 'c', country: 'JP', titleOriginal: 'Beta JP' },
];

test('LLM 分组：没有密钥或模型时不启用', async () => {
  const matcher = createLlmMatcher({});
  assert.equal(matcher.enabled, false);
  assert.equal(await matcher.group(items), null);
});

test('LLM 分组：成功时返回分组并写缓存', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'whs-match-'));
  try {
    let calls = 0;
    const matcher = createLlmMatcher({
      apiKey: 'k',
      model: 'm',
      cacheDir: dir,
      fetchImpl: async () => {
        calls += 1;
        return fakeResponse('{"groups":[[0,1],[2]]}');
      },
    });
    const first = await matcher.group(items);
    assert.deepEqual(first.groups, [[0, 1], [2]]);
    assert.equal(first.cached, false);
    assert.equal(calls, 1);

    const second = await matcher.group(items);
    assert.deepEqual(second.groups, [[0, 1], [2]]);
    assert.equal(second.cached, true);
    assert.equal(calls, 1, '第二次应命中缓存');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('LLM 分组：格式不合法重试一次', async () => {
  let calls = 0;
  const matcher = createLlmMatcher({
    apiKey: 'k',
    model: 'm',
    fetchImpl: async () => {
      calls += 1;
      return calls === 1 ? fakeResponse('抱歉，我无法分组') : fakeResponse('{"groups":[[0],[1],[2]]}');
    },
  });
  const result = await matcher.group(items);
  assert.deepEqual(result.groups, [[0], [1], [2]]);
  assert.equal(calls, 2);
});

test('LLM 分组：两次都不合法就放弃，交给向量回退', async () => {
  let calls = 0;
  const matcher = createLlmMatcher({
    apiKey: 'k',
    model: 'm',
    fetchImpl: async () => {
      calls += 1;
      return fakeResponse('{"groups":[[0]]}');
    },
  });
  assert.equal(await matcher.group(items), null);
  assert.equal(calls, 2);
});

test('LLM 分组：网络错误不发出去，返回 null', async () => {
  const matcher = createLlmMatcher({
    apiKey: 'k',
    model: 'm',
    fetchImpl: async () => {
      throw new Error('timeout');
    },
  });
  assert.equal(await matcher.group(items), null);
});
