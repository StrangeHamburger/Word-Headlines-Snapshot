import test from 'node:test';
import assert from 'node:assert/strict';

import { assignEventLineage, shanghaiDate } from '../../src/lib/lineage.mjs';
import { cosine } from '../../src/lib/embed.mjs';

/**
 * 用可控的相似度造场景：标题里带 key，按 key 查表得到向量。
 * 这样"这件事今天和昨天像不像"完全由测试决定，不受模型影响。
 */
function tableCosine(table) {
  return (a, b) => {
    const ka = a.key || a.titleOriginal;
    const kb = b.key || b.titleOriginal;
    if (ka === kb) return 1;
    const pair = [ka, kb].sort().join('|');
    return table[pair] ?? 0;
  };
}

function clusterOf(titles, countries) {
  return {
    members: titles.map((title, index) => ({
      id: `m${index}`,
      titleOriginal: title,
      country: countries[index] || countries[0],
      vector: [1, 0],
    })),
    countries: [...new Set(countries)],
  };
}

const entitiesOf = () => new Set();
const embed = async (texts) => texts.map(() => [1, 0]);
const today = '2026-12-11';

test('血缘：能对上上一份历史的事件继承 id 并累加天数', async () => {
  const clusters = [clusterOf(['A 事件标题'], ['US', 'GB'])];
  const previousEvents = [
    { id: 'evt_old', titles: ['A 事件标题'], countries: ['US', 'GB'], days: 2, lastDate: '2026-12-10' },
  ];

  const result = await assignEventLineage({
    clusters,
    previousEvents,
    embed,
    cosine: tableCosine({}),
    entitiesOf,
    today,
    newId: () => 'evt_new',
  });

  assert.equal(result.byCluster.get(0).eventId, 'evt_old');
  assert.equal(result.byCluster.get(0).consecutiveDays, 3, '昨天 2 天，今天应该是 3 天');
});

test('血缘：同一天的第二份快照不重复计天', async () => {
  const clusters = [clusterOf(['A 事件标题'], ['US', 'GB'])];
  const previousEvents = [
    { id: 'evt_old', titles: ['A 事件标题'], countries: ['US', 'GB'], days: 2, lastDate: today },
  ];

  const result = await assignEventLineage({
    clusters,
    previousEvents,
    embed,
    cosine: tableCosine({}),
    entitiesOf,
    today,
    newId: () => 'evt_new',
  });

  assert.equal(result.byCluster.get(0).consecutiveDays, 2, '同一天只算 1 天');
});

test('血缘：国家集合差异过大时拒绝继承，避免不同事件误接', async () => {
  const clusters = [clusterOf(['B 事件标题'], ['US', 'GB', 'DE', 'FR'])];
  const previousEvents = [
    { id: 'evt_old', titles: ['B 事件标题'], countries: ['JP'], days: 5, lastDate: '2026-12-10' },
  ];

  const result = await assignEventLineage({
    clusters,
    previousEvents,
    embed,
    cosine: tableCosine({}),
    entitiesOf,
    today,
    newId: () => 'evt_new',
  });

  assert.equal(result.byCluster.get(0).eventId, 'evt_new', 'Jaccard=0，不该继承');
  assert.equal(result.byCluster.get(0).consecutiveDays, 1);
});

test('血缘：相似度不够时拒绝继承', async () => {
  const clusters = [clusterOf(['C 事件标题'], ['US', 'GB'])];
  const previousEvents = [
    { id: 'evt_old', titles: ['C 事件标题'], countries: ['US', 'GB'], days: 4, lastDate: '2026-12-10' },
  ];

  const result = await assignEventLineage({
    clusters,
    previousEvents,
    embed,
    cosine: tableCosine({ 'C 事件标题|C 事件标题': 0.5 }),
    entitiesOf,
    today,
    newId: () => 'evt_new',
  });

  // 同 key 时 tableCosine 直接返回 1，这里用阈值把它挡住
  assert.equal(result.byCluster.get(0).eventId, 'evt_old');

  const strict = await assignEventLineage({
    clusters,
    previousEvents,
    embed,
    cosine: () => 0.6,
    entitiesOf,
    today,
    newId: () => 'evt_new',
    threshold: 0.85,
  });
  assert.equal(strict.byCluster.get(0).eventId, 'evt_new');
});

test('血缘：贪心一对一，一个历史事件不会被两个簇同时认领', async () => {
  const clusters = [clusterOf(['同一件事'], ['US', 'GB']), clusterOf(['同一件事'], ['US', 'GB'])];
  const previousEvents = [
    { id: 'evt_only', titles: ['同一件事'], countries: ['US', 'GB'], days: 1, lastDate: '2026-12-10' },
  ];

  const result = await assignEventLineage({
    clusters,
    previousEvents,
    embed,
    cosine: tableCosine({}),
    entitiesOf,
    today,
    newId: () => 'evt_new',
  });

  const ids = [result.byCluster.get(0).eventId, result.byCluster.get(1).eventId];
  assert.equal(ids.filter((id) => id === 'evt_only').length, 1, '只能有一个继承');
  assert.equal(ids.filter((id) => id === 'evt_new').length, 1);
});

test('血缘：没有历史时全部算新事件，天数为 1', async () => {
  const clusters = [clusterOf(['全新事件'], ['US', 'GB'])];
  const result = await assignEventLineage({
    clusters,
    previousEvents: [],
    embed,
    cosine: tableCosine({}),
    entitiesOf,
    today,
    newId: () => 'evt_new',
  });
  assert.equal(result.byCluster.get(0).eventId, 'evt_new');
  assert.equal(result.byCluster.get(0).consecutiveDays, 1);
});

test('血缘：写回历史的代表标题被截断，控制文件膨胀', async () => {
  const longTitle = '这是一个非常长的标题'.repeat(10);
  const clusters = [clusterOf([longTitle], ['US', 'GB'])];
  const result = await assignEventLineage({
    clusters,
    previousEvents: [],
    embed,
    cosine: tableCosine({}),
    entitiesOf,
    today,
    newId: () => 'evt_new',
  });
  assert.ok(result.events[0].titles[0].length <= 48);
});

test('北京时间自然日：跨 UTC 日界要按北京算', () => {
  // 2026-12-10T16:00Z = 2026-12-11 00:00 北京
  assert.equal(shanghaiDate(new Date('2026-12-10T16:00:00Z')), '2026-12-11');
  assert.equal(shanghaiDate(new Date('2026-12-10T06:00:00Z')), '2026-12-10');
  assert.equal(shanghaiDate(new Date('2026-12-10T15:59:00Z')), '2026-12-10');
});