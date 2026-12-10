import test from 'node:test';
import assert from 'node:assert/strict';

import { createTopicModel, countryTopicDistribution } from '../../src/lib/topics.mjs';
import { jsd, leaveOneOutMean, computeAgendaOffset, PROVISIONAL_MIN_SLOTS } from '../../src/lib/offset.mjs';

// ---------------------------------------------------------------- 主题分类

const CONFIG = {
  temperature: 0.02,
  topics: [
    { id: 'alpha', zh: '阿尔法', anchors: ['alpha one', 'alpha two'] },
    { id: 'beta', zh: '贝塔', anchors: ['beta one'] },
    { id: 'other', zh: '其他', anchors: [] },
  ],
};

const VECTORS = {
  'alpha one': [1, 0],
  'alpha two': [0.9, 0.1],
  'beta one': [0, 1],
};

const fakeEmbed = async (texts) => texts.map((text) => VECTORS[text] || [0.5, 0.5]);

test('主题模型：贴近锚点的标题判给对应主题', async () => {
  const model = await createTopicModel(CONFIG, fakeEmbed);
  assert.equal(model.argmax([1, 0]).topic, 'alpha');
  assert.equal(model.argmax([0, 1]).topic, 'beta');
});

test('主题模型：两个主题都不像时归 other', async () => {
  const model = await createTopicModel(CONFIG, fakeEmbed);
  // 与两个主题都正交 → 最高余弦 0 < floor 0.7
  assert.equal(model.argmax([0.6, 0.8]).topic, 'beta');
  const orthogonal = [-1, 0];
  assert.equal(model.argmax(orthogonal).topic, 'other');
});

test('主题分布：概率归一，other 恒为 0（未触发兜底时）', async () => {
  const model = await createTopicModel(CONFIG, fakeEmbed);
  const distribution = countryTopicDistribution(model, [[1, 0], [0, 1]]);

  const sum = distribution.probs.reduce((acc, value) => acc + value, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9, '必须归一化');

  const otherIndex = model.topicIds.indexOf('other');
  assert.equal(distribution.probs[otherIndex], 0, 'other 不应分走概率');
});

test('主题分布：Dirichlet 平滑避免出现 0 概率', async () => {
  const model = await createTopicModel(CONFIG, fakeEmbed);
  // 三条全是 alpha
  const distribution = countryTopicDistribution(model, [[1, 0], [1, 0], [1, 0]]);
  const betaIndex = model.topicIds.indexOf('beta');
  assert.ok(distribution.probs[betaIndex] > 0, '没出现过的主题也应有权重，否则 JSD 会被 0 主导');
});

// ---------------------------------------------------------------- JSD

test('JSD：相同分布为 0，互斥分布为 1', () => {
  assert.equal(jsd([0.5, 0.5], [0.5, 0.5]), 0);
  assert.ok(Math.abs(jsd([1, 0], [0, 1]) - 1) < 1e-9);
});

test('JSD：对称且有界', () => {
  const p = [0.7, 0.2, 0.1];
  const q = [0.2, 0.5, 0.3];
  assert.equal(jsd(p, q), jsd(q, p));
  assert.ok(jsd(p, q) > 0 && jsd(p, q) < 1);
});

test('JSD：长度不一致返回 null，不抛错', () => {
  assert.equal(jsd([0.5, 0.5], [1]), null);
});

// ---------------------------------------------------------------- 留一法

test('留一法：基线不含自己', () => {
  const dists = [
    { code: 'US', distribution: { topics: ['a', 'b'], probs: [1, 0] } },
    { code: 'DE', distribution: { topics: ['a', 'b'], probs: [0, 1] } },
    { code: 'JP', distribution: { topics: ['a', 'b'], probs: [0, 1] } },
  ];
  const baseline = leaveOneOutMean(dists, 'US');
  assert.deepEqual(baseline.map((value) => Number(value.toFixed(3))), [0, 1], 'US 自己的分布不能计入基线');
});

test('留一法：只有自己一个国家时返回 null', () => {
  const dists = [{ code: 'US', distribution: { topics: ['a'], probs: [1] } }];
  assert.equal(leaveOneOutMean(dists, 'US'), null);
});

// ---------------------------------------------------------------- 议程偏移

function makeDists(selfProbs, othersProbs = [[0.5, 0.5], [0.5, 0.5]]) {
  return [
    { code: 'US', distribution: { topics: ['politics', 'sport'], probs: selfProbs } },
    ...othersProbs.map((probs, index) => ({
      code: `X${index}`,
      distribution: { topics: ['politics', 'sport'], probs },
    })),
  ];
}

const BASE = { topics: ['politics', 'sport'], zhName: { politics: '政治与治理', sport: '体育与文化' } };

test('议程偏移：与基线接近时判 close', () => {
  const offset = computeAgendaOffset({ code: 'US', dists: makeDists([0.52, 0.48]), ...BASE });
  assert.equal(offset.band, 'close');
  assert.ok(offset.value < 0.05);
});

test('议程偏移：偏离大时判 clear', () => {
  const offset = computeAgendaOffset({ code: 'US', dists: makeDists([0.95, 0.05]), ...BASE });
  assert.equal(offset.band, 'clear');
  assert.ok(offset.value > 0.12);
});

test('议程偏移：历史不足时标 provisional，阈值用固定值', () => {
  const offset = computeAgendaOffset({ code: 'US', dists: makeDists([0.6, 0.4]), history: [], ...BASE });
  assert.equal(offset.provisional, true);
  assert.equal(offset.percentile, null, '没有历史就不该给出分位');
});

test('议程偏移：历史足够时改用自己的分位阈值', () => {
  const offset = computeAgendaOffset({
    code: 'US',
    dists: makeDists([0.62, 0.38]),
    history: new Array(PROVISIONAL_MIN_SLOTS).fill(0.3),
    ...BASE,
  });
  assert.equal(offset.provisional, false);
  assert.equal(offset.band, 'close', 'P50=0.3，当前值远低于它，应判接近');
});

test('议程偏移：文案需要足够条目支撑', () => {
  const dists = makeDists([0.95, 0.05]);
  const withEvidence = computeAgendaOffset({
    code: 'US',
    dists,
    topicCounts: { politics: 5, sport: 0 },
    ...BASE,
  });
  assert.ok(withEvidence.note, '5 条支撑，可以造句');

  const withoutEvidence = computeAgendaOffset({
    code: 'US',
    dists,
    topicCounts: { politics: 1, sport: 0 },
    ...BASE,
  });
  assert.equal(withoutEvidence.note, null, '只有一条支撑时，更可能是分类错误，不该下结论');
});

test('议程偏移：other 不参与造句', () => {
  const dists = [
    { code: 'US', distribution: { topics: ['other', 'politics'], probs: [0.9, 0.1] } },
    { code: 'DE', distribution: { topics: ['other', 'politics'], probs: [0.1, 0.9] } },
    { code: 'JP', distribution: { topics: ['other', 'politics'], probs: [0.1, 0.9] } },
  ];
  const offset = computeAgendaOffset({
    code: 'US',
    dists,
    topics: ['other', 'politics'],
    zhName: { other: '其他', politics: '政治与治理' },
    topicCounts: { other: 10, politics: 3 },
  });
  assert.ok(!offset.topRise.some((entry) => entry.topic === 'other'), '不能出现"更关注其他"');
  assert.ok(!(offset.note || '').includes('其他'));
});

test('议程偏移：样本缺失时返回 null 而不是抛错', () => {
  const offset = computeAgendaOffset({ code: 'XX', dists: makeDists([0.5, 0.5]), ...BASE });
  assert.equal(offset, null);
});