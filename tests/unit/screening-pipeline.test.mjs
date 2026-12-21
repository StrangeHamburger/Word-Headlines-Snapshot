import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const ROOT = fileURLToPath(new URL('../..', import.meta.url));

function makeRaw(sharedTitle) {
  const countries = [];
  for (const [code, name, lang] of [
    ['JP', '日本', 'ja'],
    ['US', '美国', 'en'],
  ]) {
    const items = [];
    for (let i = 1; i <= 20; i += 1) {
      let title;
      if (code === 'JP' && i === 1) title = '台湾問題について中国政府が声明を発表';
      else if (code === 'US' && i === 2) title = 'Taiwan Strait tensions rise after naval drill';
      else if (i === 10) title = sharedTitle;
      else title = `${code} unique local story number ${i} about topic ${i * 7} and city ${i * 13}`;
      items.push({
        title,
        source: 'Test Source',
        link: `https://example.com/${code}/${i}`,
        pubDate: '2026-12-16T10:00:00.000Z',
      });
    }
    countries.push({ code, name, lang, items });
  }
  return { countries };
}

test('筛查硬剔除会真正移除条目并从 rank 16 回补；每国展示 8 条；无展示项的多国事件也补翻', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'whs-screen-'));
  const sharedTitle = 'Global summit reaches trade agreement on tariffs';
  try {
    const rawPath = path.join(tmp, 'raw.json');
    const rulesPath = path.join(tmp, 'sensitive.local.json');
    const outDir = path.join(tmp, 'out');
    await writeFile(rawPath, JSON.stringify(makeRaw(sharedTitle)), 'utf8');
    await writeFile(
      rulesPath,
      JSON.stringify({
        version: 1,
        rules: [
          {
            id: 'test-taiwan-hard',
            kind: 'term',
            severity: 'hard',
            langs: ['ja', 'en'],
            terms: ['台湾問題', 'Taiwan Strait tensions'],
          },
        ],
        whitelist: { terms: [] },
      }),
      'utf8',
    );

    await run(
      process.execPath,
      [
        'src/run.mjs',
        '--from-raw',
        rawPath,
        '--offline',
        '--embed',
        'stub',
        '--translate',
        'fake',
        '--out',
        outDir,
        '--quiet',
      ],
      {
        cwd: ROOT,
        env: { ...process.env, SENSITIVE_LOCAL_PATH: rulesPath, OPENAI_API_KEY: '' },
        timeout: 60000,
      },
    );

    const snapshot = JSON.parse(await readFile(path.join(outDir, 'latest.json'), 'utf8'));
    const allTitles = snapshot.countries.flatMap((country) => country.items.map((item) => item.titleOriginal));
    assert.ok(!allTitles.some((title) => title.includes('台湾問題')), 'hard 命中标题必须从输出条目中消失');
    assert.ok(!allTitles.some((title) => title.includes('Taiwan Strait tensions')), 'hard 命中标题必须从输出条目中消失');
    assert.equal(snapshot.stats.screening.hardHits, 2);
    assert.equal(snapshot.stats.screening.excludedClusters, 2);

    for (const country of snapshot.countries) {
      assert.equal(country.displayItems.length, 8, '每国应展示 8 条');
      assert.equal(country.status.itemsFetched, 15, '剔除后应从候选池回补到 15 条');
      assert.ok(country.items.some((item) => item.rank === 16), '回补条目应来自 rank 16');
    }

    // 第 10 条是两国同报但不在前 8 条展示位里：总览要有中文译文
    const shared = snapshot.countries.flatMap((country) =>
      country.items
        .filter((item) => item.titleOriginal === sharedTitle)
        .map((item) => ({ code: country.code, item })),
    );
    assert.equal(shared.length, 2);
    assert.ok(shared.some(({ item }) => item.titleDisplay.startsWith('［中译］')), '多国同报补翻应命中代表项');

    const html = await readFile(path.join(outDir, 'index.html'), 'utf8');
    assert.ok(html.includes(`［中译］${sharedTitle}`), '世界总览事件标题应使用中文译文');
    assert.ok(!html.includes('台湾問題'), '页面不得残留被硬剔除的涉台敏感标题');
    assert.ok(!html.includes('Taiwan Strait tensions'), '页面不得残留被硬剔除的涉台敏感标题');
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
