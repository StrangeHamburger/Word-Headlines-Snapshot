import test from 'node:test';
import assert from 'node:assert/strict';

import { computeSuddenShift, distributionFromLabels } from '../../src/lib/shift.mjs';

const TOPICS = ['politics', 'economy', 'sport', 'other'];

function item(eventId, topic, consensus = 3) {
  return { eventId, topic, consensusCount: consensus };
}

function snapshot(code, items, slots = {}) {
  return {
    slot: slots.slot || '2026-12-09T06:00:00.000Z',
    stats: { countriesValid: slots.countriesValid ?? 15 },
    countries: [{ code, status: { ok: true }, items }],
  };
}

test('突变：完全换了一批事件且主题结构变了 → 判定突变', () => {
  const current = [item('a1', 'politics'), item('a2', 'politics'), item('a3', 'politics')];
  const previous = snapshot('DE', [item('b1', 'sport'), item('b2', 'sport'), item('b3', 'sport')]);

  const shift = computeSuddenShift({ currentItems: current, previousSnapshot: previous, code: 'DE', topicIds: TOPICS });

  assert.equal(shift.isShift, true);
  assert.equal(shift.setDistance, 1);
  assert.ok(shift.topicDistance >= 0.12);
});

test('突变：事件全换了但主题结构没变 → 不算突变（双条件）', () => {
  const current = [item('a1', 'politics'), item('a2', 'politics'), item('a3', 'politics')];
  const previous = snapshot('DE', [item('b1', 'politics'), item('b2', 'politics'), item('b3', 'politics')]);

  const shift = computeSuddenShift({ currentItems: current, previousSnapshot: previous, code: 'DE', topicIds: TOPICS });

  assert.equal(shift.setDistance, 1);
  assert.equal(shift.topicDistance, 0);
  assert.equal(shift.isShift, false, '主题结构没变就不该报突变');
});

test('突变：事件没变 → setDistance 为 0', () => {
  const current = [item('same', 'politics')];
  const previous = snapshot('DE', [item('same', 'politics')]);

  const shift = computeSuddenShift({ currentItems: current, previousSnapshot: previous, code: 'DE', topicIds: TOPICS });
  assert.equal(shift.setDistance, 0);
  assert.equal(shift.isShift, false);
});

test('突变：单国事件不参与集合比对', () => {
  // consensusCount < 2 的条目 id 每次运行都会重算，纳入会导致指标恒为"突变"
  const current = [item('x1', 'politics', 1), item('x2', 'politics', 1)];
  const previous = snapshot('DE', [item('y1', 'politics', 1), item('y2', 'politics', 1)]);

  const shift = computeSuddenShift({ currentItems: current, previousSnapshot: previous, code: 'DE', topicIds: TOPICS });
  assert.equal(shift, null, '没有多国事件时不输出突变');
});

test('突变：缺上一份快照时返回 null', () => {
  const shift = computeSuddenShift({ currentItems: [item('a', 'politics')], previousSnapshot: null, code: 'DE', topicIds: TOPICS });
  assert.equal(shift, null);
});

test('突变：上一份快照有效国家不足时返回 null', () => {
  const previous = snapshot('DE', [item('b', 'sport')], { countriesValid: 3 });
  const shift = computeSuddenShift({ currentItems: [item('a', 'politics')], previousSnapshot: previous, code: 'DE', topicIds: TOPICS });
  assert.equal(shift, null);
});

test('突变：上一份快照与本次是同一个 slot 时不比较（手动重跑）', () => {
  const current = [item('a1', 'sport'), item('a2', 'sport')];
  const previous = snapshot('DE', [item('b1', 'politics'), item('b2', 'politics')]);

  const shift = computeSuddenShift({
    currentItems: current,
    previousSnapshot: previous,
    code: 'DE',
    topicIds: TOPICS,
    currentSlot: previous.slot,
  });

  assert.equal(shift, null, '同一时间窗的两份产物不能互相比出「突变」');
});

test('突变：不同 slot 时照常比较', () => {
  const current = [item('a1', 'sport'), item('a2', 'sport')];
  const previous = snapshot('DE', [item('b1', 'politics'), item('b2', 'politics')]);

  const shift = computeSuddenShift({
    currentItems: current,
    previousSnapshot: previous,
    code: 'DE',
    topicIds: TOPICS,
    currentSlot: '2026-12-10T06:00:00.000Z',
  });

  assert.equal(shift.isShift, true);
});

test('突变：输出保留对比时间点，便于解释"跟谁比"', () => {
  const previous = snapshot('DE', [item('b', 'sport')]);
  const shift = computeSuddenShift({ currentItems: [item('a', 'politics')], previousSnapshot: previous, code: 'DE', topicIds: TOPICS });
  assert.equal(shift.comparedTo, '2026-12-09T06:00:00.000Z');
});

test('主题分布：按标签计数并平滑，other 单独处理', () => {
  const items = [item('a', 'politics'), item('b', 'politics'), item('c', 'other')];
  const probs = distributionFromLabels(TOPICS, items);

  const sum = probs.reduce((acc, value) => acc + value, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9);
  assert.ok(Math.abs(probs[TOPICS.indexOf('other')] - 1 / 3) < 1e-9, 'other 应当是真实占比');
  assert.ok(probs[0] > probs[1], '出现过的主题权重更高');
});

test('主题分布：没有任何标签时返回 null 而不是全 0', () => {
  assert.equal(distributionFromLabels(TOPICS, [{ eventId: 'a' }, { eventId: 'b' }]), null);
});