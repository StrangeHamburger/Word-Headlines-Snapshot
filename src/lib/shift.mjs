/**
 * 较上次突变（§10.4）。
 *
 * 两个条件同时成立才算突变：该国"在报的事件集合"变化够大，且"主题结构"变化够大。
 * 只看其中一个都会把单日的选题波动误报成突变。
 *
 * 事件集合只用**两国以上在报**的事件：历史里也只存这些（见 run.mjs 的存储取舍），
 * 单国事件的 id 每次运行都会重算，放进来会让 setDistance 恒等于 1，指标就废了。
 */

import { DENOM_MIN, SHIFT_SET, SHIFT_TOPIC } from './constants.mjs';
import { jsd } from './offset.mjs';

/** 取两国以上在报的事件 id 集合。 */
function eventSet(items) {
  const set = new Set();
  for (const item of items || []) {
    if (!item.eventId) continue;
    if ((item.consensusCount ?? 0) >= 2) set.add(item.eventId);
  }
  return set;
}

function setDistance(a, b) {
  if (a.size === 0 && b.size === 0) return 0;
  let shared = 0;
  for (const value of a) if (b.has(value)) shared += 1;
  const union = a.size + b.size - shared;
  return union === 0 ? 0 : 1 - shared / union;
}

/**
 * 从条目的 topic 标签算主题分布（与 §9.2 相同的 Dirichlet 平滑）。
 *
 * 为什么不用软分布：上一份快照里没有存向量，软分类没法复算。
 * 两侧都用标签计数，至少口径一致。
 */
export function distributionFromLabels(topicIds, items, alpha = 0.5) {
  const counts = new Map();
  let labelled = 0;
  for (const item of items || []) {
    if (!item.topic) continue;
    counts.set(item.topic, (counts.get(item.topic) || 0) + 1);
    labelled += 1;
  }
  if (labelled === 0) return null;

  const otherIndex = topicIds.indexOf('other');
  const others = topicIds.map((id, index) => ({ id, index })).filter((entry) => entry.id !== 'other');
  const otherShare = otherIndex >= 0 ? (counts.get('other') || 0) / labelled : 0;
  const othersTotal = labelled - (counts.get('other') || 0);

  const k = others.length;
  const smoothed = others.map(({ id }) => ((counts.get(id) || 0) + alpha) / (othersTotal + alpha * k));
  const sum = smoothed.reduce((acc, value) => acc + value, 0);

  const probs = new Array(topicIds.length).fill(0);
  others.forEach(({ index }, position) => {
    probs[index] = (smoothed[position] / sum) * (1 - otherShare);
  });
  if (otherIndex >= 0) probs[otherIndex] = otherShare;

  return probs;
}

/**
 * @param {object} params
 * @param {Array} params.currentItems        当前该国条目
 * @param {object} params.previousSnapshot   上一份快照（data/previous.json）
 * @param {string} params.code               国家码
 * @param {string[]} params.topicIds
 * @param {string=} params.currentSlot       本次快照的 slot；与上一份相同则不做比较
 * @param {number=} params.denominatorMin
 * @param {number=} params.setMin
 * @param {number=} params.topicMin
 * @returns {object|null}
 */
export function computeSuddenShift(params) {
  const {
    currentItems,
    previousSnapshot,
    code,
    topicIds,
    currentSlot = null,
    denominatorMin = DENOM_MIN,
    setMin = SHIFT_SET,
    topicMin = SHIFT_TOPIC,
  } = params;

  if (!previousSnapshot || !previousSnapshot.stats) return null;
  if ((previousSnapshot.stats.countriesValid ?? 0) < denominatorMin) return null;

  // 同一时间窗内重跑（手动 dispatch）：eventId 会因重新聚类而全变，
  // 拿这份快照与自己比，setDistance 恒为 1，每国都会被判成突变。宁可不判。
  if (currentSlot && previousSnapshot.slot === currentSlot) return null;

  const previousCountry = (previousSnapshot.countries || []).find((entry) => entry.code === code);
  if (!previousCountry || previousCountry.status?.ok === false) return null;

  const currentSet = eventSet(currentItems);
  const previousSet = eventSet(previousCountry.items);
  if (currentSet.size === 0 || previousSet.size === 0) return null;

  const currentProbs = distributionFromLabels(topicIds, currentItems);
  const previousProbs = distributionFromLabels(topicIds, previousCountry.items);
  if (!currentProbs || !previousProbs) return null;

  const setDist = Number(setDistance(currentSet, previousSet).toFixed(3));
  const topicDist = Number((jsd(currentProbs, previousProbs) ?? 0).toFixed(3));

  return {
    isShift: setDist >= setMin && topicDist >= topicMin,
    setDistance: setDist,
    topicDistance: topicDist,
    comparedTo: previousSnapshot.slot || previousSnapshot.generatedAt || null,
  };
}