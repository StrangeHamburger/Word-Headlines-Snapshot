/**
 * 事件血缘（§10.3）。
 *
 * 目的只有一个：让同一件事在跨时点时保持同一个 eventId，于是「连续 N 天」才有意义。
 * eventId 若是纯内容哈希，换个措辞就变新 id，连续天数永远是 1。
 *
 * 为什么不能只比一条代表标题（v1.0 做法）：
 * 同一事件跨天会漂移——第 1 天"反对党获胜"，第 2 天"新总理宣誓就职"，
 * 第 3 天"内阁名单公布"。只比 medoid，第 2 天就断了，标记几乎永不触发。
 * 所以存 3 条代表标题，并叠加两道硬约束：国家集合 Jaccard、实体交集。
 *
 * 为什么历史里存标题而不是向量：向量绑定模型版本，换模型就全废；
 * 标题是稳定的，重算向量只要几毫秒。
 */

import { LINEAGE_SIM, LINEAGE_JACCARD } from './constants.mjs';
import { scorePair, numbersOf } from './cluster.mjs';

/** 每个事件存几条代表标题。3 条是 §10.3 的取值，能扛住两天的措辞漂移。 */
const REPRESENTATIVE_TITLES = 3;

/** 标题落库前截断，避免历史文件膨胀（完整标题在快照里）。 */
const TITLE_MAX_CHARS = 48;

function jaccard(a, b) {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size === 0 && setB.size === 0) return 1;
  let shared = 0;
  for (const value of setA) if (setB.has(value)) shared += 1;
  const union = setA.size + setB.size - shared;
  return union === 0 ? 0 : shared / union;
}

function hasEntityOverlap(a, b) {
  if (a.size === 0 || b.size === 0) return true; // 一方没抽出实体时不作为否决条件
  for (const id of a) if (b.has(id)) return true;
  return false;
}

/** 取贴近质心的前 N 条成员作为代表。 */
function representatives(cluster, cosine) {
  const members = cluster.members.filter((member) => member.vector);
  if (members.length === 0) return [];

  const dim = members[0].vector.length;
  const centroid = new Array(dim).fill(0);
  for (const member of members) {
    for (let i = 0; i < dim; i += 1) centroid[i] += member.vector[i];
  }
  for (let i = 0; i < dim; i += 1) centroid[i] /= members.length;

  return members
    .map((member) => ({ member, score: cosine({ vector: centroid }, member) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, REPRESENTATIVE_TITLES)
    .map((entry) => entry.member);
}

/**
 * 把当前簇与上一份历史的代表标题对齐，分配 eventId 与连续天数。
 *
 * @param {object} params
 * @param {Array} params.clusters          当前簇（含 members / countries）
 * @param {Array} params.previousEvents    上一份历史 [{id, titles, countries, days, lastDate}]
 * @param {Function} params.embed          (texts) => Promise<number[][]>
 * @param {Function} params.cosine
 * @param {Function} params.entitiesOf
 * @param {string} params.today            Asia/Shanghai 自然日 YYYY-MM-DD
 * @param {Function} params.newId          () => string
 * @returns {Promise<{byCluster: Map, events: Array}>}
 */
export async function assignEventLineage(params) {
  const {
    clusters,
    previousEvents = [],
    embed,
    cosine,
    entitiesOf,
    today,
    newId,
    threshold = LINEAGE_SIM,
    jaccardMin = LINEAGE_JACCARD,
  } = params;

  // 上一份历史的标题一次性向量化，避免逐个事件重复调用
  const previousTitles = previousEvents.flatMap((event) => event.titles || []);
  const previousVectors = previousTitles.length > 0 ? await embed(previousTitles) : [];

  let cursor = 0;
  const previous = previousEvents.map((event) => {
    const titles = event.titles || [];
    const vectors = previousVectors.slice(cursor, cursor + titles.length);
    cursor += titles.length;
    return {
      ...event,
      // 标题与向量绑在一起：配对时两边都要能取到标题，
      // 否则测试与诊断里无法知道"是哪个标题对上了哪个"。
      titleItems: titles.map((title, index) => ({ titleOriginal: title, vector: vectors[index] })),
      entities: new Set(titles.flatMap((title) => [...entitiesOf(title)])),
      numbers: new Set(titles.flatMap((title) => [...numbersOf(title)])),
    };
  });

  const current = clusters.map((cluster) => {
    const reps = representatives(cluster, cosine);
    return {
      cluster,
      reps,
      entities: new Set(reps.flatMap((rep) => [...entitiesOf(rep.titleOriginal)])),
      numbers: new Set(reps.flatMap((rep) => [...numbersOf(rep.titleOriginal)])),
      countries: cluster.members.map((member) => member.country),
    };
  });

  // 候选对：只有同时通过国家集合与实体两道约束的才进入贪心
  const candidates = [];
  for (let ci = 0; ci < current.length; ci += 1) {
    const now = current[ci];
    for (let pi = 0; pi < previous.length; pi += 1) {
      const before = previous[pi];

      if (jaccard(now.countries, before.countries || []) < jaccardMin) continue;
      if (!hasEntityOverlap(now.entities, before.entities)) continue;

      let best = 0;
      for (const rep of now.reps) {
        if (!rep.vector) continue;
        for (const previousTitle of before.titleItems) {
          // 统一用 {titleOriginal, vector} 约定，与 cluster.mjs 的 defaultCosine 一致
          const cos = cosine(rep, previousTitle);
          if (Number.isNaN(cos)) continue;
          const signals = scorePair(
            cos,
            { entities: entitiesOf(rep.titleOriginal), numbers: numbersOf(rep.titleOriginal) },
            { entities: before.entities, numbers: before.numbers },
          );
          if (signals.sim > best) best = signals.sim;
        }
      }

      if (best >= threshold) candidates.push({ ci, pi, sim: best });
    }
  }

  // 贪心一对一：相似度高的先配，配过的簇和历史事件都不再参与
  candidates.sort((a, b) => b.sim - a.sim);
  const takenClusters = new Set();
  const takenEvents = new Set();
  const matches = new Map();

  for (const candidate of candidates) {
    if (takenClusters.has(candidate.ci) || takenEvents.has(candidate.pi)) continue;
    takenClusters.add(candidate.ci);
    takenEvents.add(candidate.pi);
    matches.set(candidate.ci, { event: previous[candidate.pi], sim: candidate.sim });
  }

  const byCluster = new Map();
  const events = [];

  for (let ci = 0; ci < current.length; ci += 1) {
    const now = current[ci];
    const match = matches.get(ci);

    let eventId;
    let consecutiveDays;

    if (match) {
      eventId = match.event.id;
      // 同一天的两份快照只计 1 天（§10.3）
      consecutiveDays = today === match.event.lastDate ? match.event.days : match.event.days + 1;
    } else {
      eventId = newId();
      consecutiveDays = 1;
    }

    byCluster.set(ci, { eventId, consecutiveDays, matchSim: match ? Number(match.sim.toFixed(3)) : null });

    events.push({
      id: eventId,
      titles: now.reps.map((rep) => String(rep.titleOriginal).slice(0, TITLE_MAX_CHARS)),
      countries: [...new Set(now.countries)].sort(),
      days: consecutiveDays,
      lastDate: today,
    });
  }

  return { byCluster, events };
}

/** Asia/Shanghai 自然日（YYYY-MM-DD）。跨时点去重与连续天数都按它算。 */
export function shanghaiDate(now) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}