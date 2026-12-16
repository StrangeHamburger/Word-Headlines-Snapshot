/**
 * 主题分类（§9.2）。
 *
 * 不做关键词匹配，改用锚点向量的软分类。
 * 为什么：要覆盖 15 种语言就得维护 15 套词表，而 embedding 本身已经是多语言的——
 * 英文锚点直接能对齐德语、日语、阿拉伯语的标题。
 * 代价是"锚点写得准不准"直接决定质量，所以锚点必须具体到事件类型。
 *
 * 【2026-12-10 实测结论，务必保留】
 * 最初按 §9.2 原样实现——对全部 ~80 条锚点做一次 softmax 再按主题求和。
 * 结果是分布被摊平：主题间领先幅度只有 0.006~0.056，摊到 80 条锚点上就没了，
 * 40.7% 的标题落进 other，各国主题分布几乎相同（JSD 全在 0.01~0.03），
 * 议程偏移这个指标等于废掉。
 * 所以改成两级：先取每个主题内的最大余弦得到 10 个主题分，再在主题层做 softmax。
 * 实测同一条标题在主题层的分辨度才有意义。
 *
 * 另一个实测数字：完全无关的标题（"如何烤蛋糕"之类）top 余弦 0.779~0.795，
 * 真实新闻 0.80~0.88。所以用 0.80 作为"什么都不像"的下限，低于它归 other。
 */

/** 主题层 softmax 温度。越小越尖锐；0.02 是实测下来既能分开、又不过度自信的值。 */
const DEFAULT_TEMPERATURE = 0.02;

/**
 * 最高主题余弦低于此值时认作 other。
 *
 * 【实测，别调高】无关句子的 top 余弦 0.779~0.795，真实新闻 0.80~0.88——两者重叠。
 * 用 0.80 当门槛会把近半数真实头条打进 other（实测 47.6%），
 * 而 other 占比在各国之间差异极大（0.08~0.73），JSD 于是被它主导，
 * 议程偏移退化成"谁的其他多谁就偏"。所以这里只留一个很低的兜底值，
 * 实际运行中几乎不触发；other 也不参与文案生成。
 */
const TOPIC_FLOOR = 0.7;

function dot(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += a[i] * b[i];
  return sum;
}

/**
 * 载入主题表并预先算好锚点向量。
 *
 * @param {object} config   topics.json
 * @param {Function} embed  (texts: string[]) => Promise<number[][]>
 */
export async function createTopicModel(config, embed) {
  const topics = (config.topics || []).filter((topic) => topic.id !== 'other');
  const otherId = 'other';
  const topicIds = [...topics.map((topic) => topic.id), otherId];
  const temperature = config.temperature ?? DEFAULT_TEMPERATURE;
  const floor = config.floor ?? TOPIC_FLOOR;

  const items = [];
  for (const topic of topics) {
    for (const anchor of topic.anchors || []) items.push({ topic: topic.id, text: anchor });
  }

  const vectors = await embed(items.map((item) => item.text));

  // 按主题分组，分类时每组只取最大余弦——一个主题有 8 条锚点，
  // 只要有一条贴合就足以说明这条标题属于该主题。
  const byTopic = new Map();
  items.forEach((item, index) => {
    if (!byTopic.has(item.topic)) byTopic.set(item.topic, []);
    byTopic.get(item.topic).push(vectors[index]);
  });
  const topicVectors = topics.map((topic) => ({ id: topic.id, vectors: byTopic.get(topic.id) || [] }));

  const zhName = Object.fromEntries((config.topics || []).map((topic) => [topic.id, topic.zh || topic.id]));

  /** 单条标题 → 主题分（每个主题的最大余弦）。 */
  function scores(vector) {
    return topicVectors.map((entry) => {
      let best = -Infinity;
      for (const anchorVector of entry.vectors) {
        const score = dot(vector, anchorVector);
        if (score > best) best = score;
      }
      return Number.isFinite(best) ? best : 0;
    });
  }

  /**
   * 单条标题 → 主题分布，顺序与 topicIds 一致。
   * 什么都没有贴合时返回 one-hot 的 other。
   */
  function classify(vector) {
    const topicScores = scores(vector);
    const top = Math.max(...topicScores);

    if (top < floor) {
      return topicIds.map((id) => (id === otherId ? 1 : 0));
    }

    const exps = topicScores.map((score) => Math.exp((score - top) / temperature));
    const total = exps.reduce((sum, value) => sum + value, 0);

    return topicIds.map((id, index) => (id === otherId ? 0 : exps[index] / total));
  }

  /** 取最高主题与置信度（§9.2 的 topic / topicConfidence）。 */
  function argmax(vector) {
    const distribution = classify(vector);
    let bestIndex = 0;
    for (let i = 1; i < distribution.length; i += 1) {
      if (distribution[i] > distribution[bestIndex]) bestIndex = i;
    }
    return {
      topic: topicIds[bestIndex],
      topicConfidence: Number(distribution[bestIndex].toFixed(3)),
    };
  }

  return {
    topicIds,
    otherId,
    zhName,
    classify,
    argmax,
    scores,
    dim: vectors[0] ? vectors[0].length : 0,
    anchorCount: items.length,
    temperature,
    floor,
  };
}

/**
 * 一个国家当日的主题分布（§9.2）。
 *
 * 先按条求和再归一化，最后做 Dirichlet(α=0.5) 平滑：
 * 样本少时不会出现一堆 0 和 1，JSD 才不会被极端值主导。
 */
export function countryTopicDistribution(model, vectors, alpha = 0.5) {
  const counts = new Array(model.topicIds.length).fill(0);
  for (const vector of vectors) {
    const distribution = model.classify(vector);
    for (let i = 0; i < distribution.length; i += 1) counts[i] += distribution[i];
  }

  const total = counts.reduce((sum, value) => sum + value, 0);
  if (total === 0) return null;

  // 'other' 不平滑：它表示"没匹配上任何主题"的真实比例。
  // 如果一起平滑，other 会永远至少占 α/(N+αK)，各国 baseline 就被这个常数拉平，
  // 而且 §9.5 里"other 占比 > 0.4"的判断会失真。
  const otherIndex = model.topicIds.indexOf('other');
  const realIndexes = model.topicIds.map((id, index) => ({ id, index }))
    .filter((entry) => entry.id !== 'other')
    .map((entry) => entry.index);

  const otherShare = otherIndex >= 0 ? counts[otherIndex] / total : 0;
  const realCounts = realIndexes.map((index) => counts[index]);
  const realTotal = realCounts.reduce((sum, value) => sum + value, 0);

  const k = realIndexes.length;
  const smoothed = realCounts.map((count) => (count + alpha) / (realTotal + alpha * k));
  const sum = smoothed.reduce((acc, value) => acc + value, 0);

  const probs = new Array(model.topicIds.length).fill(0);
  realIndexes.forEach((index, position) => {
    probs[index] = (smoothed[position] / sum) * (1 - otherShare);
  });
  if (otherIndex >= 0) probs[otherIndex] = otherShare;

  return { topics: model.topicIds, probs };
}