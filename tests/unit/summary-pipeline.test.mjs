import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const ROOT = fileURLToPath(new URL('../..', import.meta.url));

test('摘要状态落盘：每条展示项带 summaryStatus，stats.summaries 有分类汇总，CN 标 skipped_direct', async () => {
  const outDir = await mkdtemp(path.join(os.tmpdir(), 'whs-summary-'));
  try {
    await run(
      process.execPath,
      [
        'src/run.mjs',
        '--fixture',
        'tests/fixtures/feeds',
        '--offline',
        '--embed',
        'stub',
        '--translate',
        'fake',
        '--out',
        outDir,
        '--quiet',
      ],
      { cwd: ROOT, env: { ...process.env, OPENAI_API_KEY: '' }, timeout: 60000 },
    );

    const snapshot = JSON.parse(await readFile(path.join(outDir, 'latest.json'), 'utf8'));
    const summaries = snapshot.stats.summaries;
    assert.ok(summaries, 'latest.json 应包含 stats.summaries');
    assert.equal(summaries.total, snapshot.countries.reduce((sum, c) => sum + c.displayItems.length, 0));
    assert.equal(summaries.byStatus.skipped_direct, snapshot.countries.find((c) => c.code === 'CN').displayItems.length);

    const cn = snapshot.countries.find((c) => c.code === 'CN');
    for (const item of cn.items.filter((i) => cn.displayItems.includes(i.eventId))) {
      assert.equal(item.summaryStatus, 'skipped_direct');
      assert.equal(item.summary, null);
    }

    const nonCnDisplayed = snapshot.countries
      .filter((c) => c.code !== 'CN')
      .flatMap((c) => c.items.filter((i) => c.displayItems.includes(i.eventId)));
    assert.equal(nonCnDisplayed.length, summaries.eligible);
    for (const item of nonCnDisplayed) {
      assert.ok(item.summaryStatus, '展示项必须带状态');
      assert.ok(Object.hasOwn(summaries.byStatus, item.summaryStatus), `状态应计入汇总：${item.summaryStatus}`);
    }
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
});
