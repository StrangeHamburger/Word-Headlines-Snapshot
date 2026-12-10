/**
 * 议程偏移（§9.3 / §9.4）。
 *
 * 含义要说得非常准确：这是**横向**指标——某国的主题分布与其他国家（留一法）平均分布的差异。
 * 它描述"此刻这个国家的头条结构和别人不一样"，不描述"这个国家变了"，也不含任何价值判断。
 * 关于页必须写明这一点（§9.5）。
 */

import { OFFSET_T1, OFFSET_T2 } from './constants.mjs';

/** 历史不足这么多份时，分档阈值用固定值并标 provisional（§9.4）。 */
export const PROVISIONAL_MIN_SLOTS = 6;

/**
 * 造句要求该国在被点名主题上至少有这么多条。
 * 主题分类实测约七成准确，只有一条支撑时，更可能是分类错误而不是议程偏移。
 */
export const MIN_TOPIC_EVIDENCE = 2;

const EPS = 1e-12;

/** Jensen-Shannon 散度，以 2 为底，值域 [0,1]。对称、有界。 */
export function jsd(p, q) {
  if (!p || !q || p.length !== q.length) return null;

  let klP = 0;
  let klQ = 0;
  for (let i = 0; i < p.length; i += 1) {
    const a = Math.max(p[i], EPS);
    const b = Math.max(q[i], EPS);
    const m = (a + b) / 2;
    klP += a * Math.log2(a / m);
    klQ += b * Math.log2(b / m);
  }

  const value = Math.sqrt(Math.max(0, 0.5 * klP + 0.5 * klQ));
  return Number.isFinite(value) ? value : null;
}

/** 留一法：其余有效国家的平均分布。避免该国自己把基线拉偏（§9.3）。 */
export function leaveOneOutMean(dists, excludeCode) {
  const others = dists.filter((entry) => entry.code !== excludeCode && entry.distribution);
  if (others.length === 0) return null;

  const length = others[0].distribution.probs.length;
  const mean = new Array(length).fill(0);
  for (const entry of others) {
    for (let i = 0; i < length; i += 1) mean[i] += entry.distribution.probs[i];
  }
  const sum = mean.reduce((acc, value) => acc + value, 0);
  return sum > 0 ? mean.map((value) => value / sum) : null;
}

function percentileOf(value, samples) {
  if (!samples || samples.length === 0) return null;
  const below = samples.filter((sample) => sample <= value).length;
  return Number((below / samples.length).toFixed(2));
}

function quantile(sorted, ratio) {
  if (sorted.length === 0) return null;
  const position = (sorted.length - 1) * ratio;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

/**
 * 计算一个国家的议程偏移。
 *
 * @param {object} params
 * @param {string} params.code             国家码
 * @param {{code:string, distribution:{topics:string[], probs:number[]}}[]} params.dists
 * @param {string[]} params.topics         主题 id 顺序
 * @param {Record<string,string>} params.zhName
 * @param {number[]=} params.history       该国历史 JSD 序列（最近在前或后皆可）
 * @returns {object|null}
 */
export function computeAgendaOffset(params) {
  const { code, dists, topics, zhName, history } = params;

  const self = dists.find((entry) => entry.code === code && entry.distribution);
  if (!self) return null;

  const baseline = leaveOneOutMean(dists, code);
  if (!baseline) return null;

  const value = jsd(self.distribution.probs, baseline);
  if (value === null) return null;

  const samples = (history || []).filter((sample) => Number.isFinite(sample)).slice();
  const provisional = samples.length < PROVISIONAL_MIN_SLOTS;

  let t1 = OFFSET_T1;
  let t2 = OFFSET_T2;
  if (!provisional) {
    const sorted = [...samples].sort((a, b) => a - b);
    t1 = Math.max(OFFSET_T1, quantile(sorted, 0.5));
    t2 = Math.max(OFFSET_T2, quantile(sorted, 0.8));
  }

  const band = value < t1 ? 'close' : value < t2 ? 'slight' : 'clear';

  // 主题层面的增减：取最大正差与最大负差。
  // 'other' 不参与——"更关注其他"是废话，宁可不造句。
  const otherIndex = topics.indexOf('other');
  const delta = self.distribution.probs.map((prob, index) => prob - baseline[index]);
  let riseIndex = -1;
  let fallIndex = -1;
  for (let i = 0; i < delta.length; i += 1) {
    if (i === otherIndex) continue;
    if (riseIndex === -1 || delta[i] > delta[riseIndex]) riseIndex = i;
    if (fallIndex === -1 || delta[i] < delta[fallIndex]) fallIndex = i;
  }

  // "更关注 X" 这句必须站得住：光看分布差不够，
  // 实测主题分类约七成准确（卫生↔司法、移民↔灾害会混淆），
  // 如果该国只有一条新闻落在 X 上，那很可能就是那三成误判。
  // 所以要求被点名的主题在本国至少有 MIN_TOPIC_EVIDENCE 条支撑。
  const evidence = params.topicCounts || {};
  const enoughEvidence = (topicId) => (evidence[topicId] || 0) >= MIN_TOPIC_EVIDENCE;

  const topRise = riseIndex >= 0 && delta[riseIndex] >= 0.05 && enoughEvidence(topics[riseIndex])
    ? [{ topic: topics[riseIndex], delta: Number(delta[riseIndex].toFixed(3)) }]
    : [];
  const topFall = fallIndex >= 0 && delta[fallIndex] <= -0.05 && enoughEvidence(topics[fallIndex])
    ? [{ topic: topics[fallIndex], delta: Number(delta[fallIndex].toFixed(3)) }]
    : [];

  // 'other' 占比过高时不造句（§9.5）
  const otherShare = otherIndex >= 0 ? self.distribution.probs[otherIndex] : 0;
  const otherTooHigh = otherShare > 0.4;

  const riseName = topRise.length > 0 ? zhName[topRise[0].topic] : null;
  const fallName = topFall.length > 0 ? zhName[topFall[0].topic] : null;

  let note = null;
  if (!otherTooHigh && riseName && fallName) note = `更关注${riseName}，较少关注${fallName}`;
  else if (!otherTooHigh && riseName) note = `更关注${riseName}`;
  else if (!otherTooHigh && fallName) note = `较少关注${fallName}`;

  return {
    value: Number(value.toFixed(3)),
    band,
    percentile: percentileOf(value, samples),
    note,
    topRise,
    topFall,
    provisional,
    baselineCountries: dists.filter((entry) => entry.code !== code && entry.distribution).length,
    otherShare: Number(otherShare.toFixed(3)),
  };
}