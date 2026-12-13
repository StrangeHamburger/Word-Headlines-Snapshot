#!/usr/bin/env node
/**
 * 阈值校准：用人工标注的标题对，扫出满足精确率要求的 T_MATCH。
 *
 *   node src/scripts/calibrate.mjs                     # 默认 e5 向量
 *   node src/scripts/calibrate.mjs --provider tfidf     # 无模型依赖的降级模式（仅同语言有效）
 *   node src/scripts/calibrate.mjs --pairs tests/fixtures/labeled-pairs.csv
 *
 * 产出：
 *   docs/calibration.md          阈值曲线 + 分省/分层结果 + 推荐常量
 *   docs/calibration-scores.csv  逐对得分，便于抽查误判
 *
 * 判据（与 docs/02-detailed-design.md §16.2 一致）：
 *   取"精确率 >= 0.90 的最低阈值"。达不到就是 FAIL，不允许放宽——错标比漏标严重得多。
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { buildEntityIndex, clusterItems, numbersOf, scorePair } from '../lib/cluster.mjs';
import { EMBED_MODEL, EMBED_BATCH_SIZE, GATE_COS, STAR_SECOND_PASS } from '../lib/constants.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TARGET_PRECISION = 0.9;
const TARGET_RECALL = 0.7;
const MIN_LABELED = 50;

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'this', 'that', 'after', 'over', 'into',
  'will', 'says', 'said', 'new', 'now', 'how', 'why', 'what', 'who', 'its',
  'his', 'her', 'their', 'been', 'has', 'have', 'was', 'were', 'are', 'not',
  'but', 'you', 'can', 'may', 'more', 'than', 'out', 'up', 'on', 'in', 'to',
  'of', 'at', 'as', 'by', 'is', 'it', 'a', 'an', 'be', 'or',
]);

// ---------------------------------------------------------------- CLI

function parseArgs(argv) {
  const opts = {
    pairs: 'tests/fixtures/labeled-pairs.csv',
    pairsCjk: 'tests/fixtures/labeled-pairs-cjk.csv',
    provider: 'e5',
    model: EMBED_MODEL,
    sim: 'cosine',
    out: 'docs/calibration.md',
    batchSize: EMBED_BATCH_SIZE,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--pairs') opts.pairs = argv[++i] || opts.pairs;
    else if (arg === '--pairs-cjk') opts.pairsCjk = argv[++i] || opts.pairsCjk;
    else if (arg === '--provider') opts.provider = (argv[++i] || 'e5').toLowerCase();
    else if (arg === '--model') opts.model = argv[++i] || opts.model;
    else if (arg === '--sim') opts.sim = (argv[++i] || opts.sim).toLowerCase();
    else if (arg === '--out') opts.out = argv[++i] || opts.out;
    else if (arg === '--batch-size') opts.batchSize = Number(argv[++i]) || opts.batchSize;
    else if (arg === '--help' || arg === '-h') {
      console.log(`
用法: node src/scripts/calibrate.mjs [选项]

  --pairs <file>     同文字标注 CSV，默认 tests/fixtures/labeled-pairs.csv
  --pairs-cjk <file> 跨文字（CJK↔拉丁）标注 CSV，默认 tests/fixtures/labeled-pairs-cjk.csv
  --provider <name>  e5（多语言向量，推荐）| tfidf（无依赖降级，仅同语言有效）
  --model <id>       e5 模型 id，默认取 constants.mjs 的 EMBED_MODEL
  --sim <mode>       cosine（生产公式，默认）| weighted（旧的实体/数字加权，仅用于对照）
  --out <file>       报告输出，默认 docs/calibration.md
  --batch-size <n>   向量化批大小，默认 1（与生产一致；>1 会引入批内串扰，只用于对照）
`);
      process.exit(0);
    } else {
      console.error(`未知参数: ${arg}`);
      process.exit(1);
    }
  }
  if (!['e5', 'tfidf'].includes(opts.provider)) {
    console.error(`--provider 只支持 e5 / tfidf，收到 ${opts.provider}`);
    process.exit(1);
  }
  if (!['weighted', 'cosine'].includes(opts.sim)) {
    console.error(`--sim 只支持 weighted / cosine，收到 ${opts.sim}`);
    process.exit(1);
  }
  return opts;
}

// ---------------------------------------------------------------- CSV

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const source = text.replace(/^\uFEFF/, '');

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (inQuotes) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') inQuotes = true;
    else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (char !== '\r') {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((entry) => entry.some((cell) => cell && cell.trim() !== ''));
}

const LABEL_TRUE = new Set(['1', 'true', 'yes', 'y', 'same', '是']);
const LABEL_FALSE = new Set(['0', 'false', 'no', 'n', 'diff', 'different', '否']);

function parseLabel(raw) {
  const value = String(raw || '').trim().toLowerCase();
  if (!value) return null;
  if (LABEL_TRUE.has(value)) return 1;
  if (LABEL_FALSE.has(value)) return 0;
  return null;
}

// ---------------------------------------------------------------- 相似度信号
//
// 一律复用 src/lib/cluster.mjs 的生产实现。
// 这里曾经有一份自己复制的 scorePair：门槛后来改了（数字需 ≥2 个才放行、
// 实体放行需余弦 floor），那份副本完全不知情——用副本校准出来的阈值，
// 测的不是线上跑的那个函数，结论必然是假的。

let entitiesOf = () => new Set();

/** 载入生产的实体别名表（多语言），CJK 标题也能命中。 */
async function loadEntities() {
  const config = JSON.parse(await readFile(path.join(ROOT, 'src/config/entities.json'), 'utf8'));
  entitiesOf = buildEntityIndex(config);
}
// ---------------------------------------------------------------- provider

function charNgramCosine(textA, textB, n = 3) {
  const build = (text) => {
    const normalized = String(text).toLowerCase().replace(/\s+/g, ' ').trim();
    const map = new Map();
    for (let i = 0; i + n <= normalized.length; i += 1) {
      const gram = normalized.slice(i, i + n);
      map.set(gram, (map.get(gram) || 0) + 1);
    }
    return map;
  };
  const left = build(textA);
  const right = build(textB);
  if (left.size === 0 || right.size === 0) return 0;
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (const value of left.values()) leftNorm += value * value;
  for (const value of right.values()) rightNorm += value * value;
  for (const [gram, value] of left) {
    const other = right.get(gram);
    if (other) dot += value * other;
  }
  const denominator = Math.sqrt(leftNorm) * Math.sqrt(rightNorm);
  return denominator === 0 ? 0 : dot / denominator;
}

async function loadE5(model) {
  let mod;
  try {
    mod = await import('@huggingface/transformers');
  } catch {
    console.error(`
找不到 @huggingface/transformers。

两种选择：
  a) 安装后用真实多语言向量校准（推荐）：
       npm install
       node src/scripts/calibrate.mjs
  b) 先用无依赖降级模式确认流程能跑通（结果仅对同语言有效，不能作为跨语言阈值）：
       node src/scripts/calibrate.mjs --provider tfidf
`);
    process.exit(1);
  }

  const { pipeline, env } = mod;
  env.cacheDir = process.env.MODEL_CACHE_DIR || path.join(ROOT, '.cache');
  env.allowLocalModels = false;
  // 与 src/lib/embed.mjs 保持一致：huggingface.co 不通时可用 HF_ENDPOINT 走镜像。
  if (process.env.HF_ENDPOINT) env.remoteHost = process.env.HF_ENDPOINT;

  console.log(`加载模型 ${model}（缓存目录 ${env.cacheDir}）…`);
  let extractor;
  try {
    extractor = await pipeline('feature-extraction', model, { dtype: 'q8' });
  } catch {
    extractor = await pipeline('feature-extraction', model);
  }

  return async (texts) => {
    const output = await extractor(texts.map((text) => `query: ${text}`), {
      pooling: 'mean',
      normalize: true,
    });
    return output.tolist();
  };
}

function dot(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += a[i] * b[i];
  return sum;
}

// ---------------------------------------------------------------- 评估

function sweep(scored, thresholds) {
  const positives = scored.filter((pair) => pair.label === 1).length;
  const negatives = scored.length - positives;
  const rows = [];
  for (const threshold of thresholds) {
    let tp = 0;
    let fp = 0;
    for (const pair of scored) {
      const predicted = pair.gate && pair.sim >= threshold;
      if (!predicted) continue;
      if (pair.label === 1) tp += 1;
      else fp += 1;
    }
    const fn = positives - tp;
    const precision = tp + fp === 0 ? 0 : tp / (tp + fp);
    const recall = positives === 0 ? 0 : tp / positives;
    const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
    rows.push({ threshold, tp, fp, fn, precision, recall, f1, predicted: tp + fp });
  }
  void negatives;
  return { rows, positives };
}

function fmt(value, digits = 3) {
  return Number.isFinite(value) ? value.toFixed(digits) : '-';
}

// ---------------------------------------------------------------- main

async function main() {
  const opts = parseArgs(process.argv);
  const csvPath = path.resolve(ROOT, opts.pairs);

  let csvText;
  try {
    csvText = await readFile(csvPath, 'utf8');
  } catch {
    console.error(`读不到 ${path.relative(ROOT, csvPath)}。先运行：node src/scripts/make-pairs.mjs`);
    process.exit(1);
  }

  const rows = parseCsv(csvText);
  if (rows.length < 2) {
    console.error('CSV 是空的。');
    process.exit(1);
  }

  const header = rows[0].map((cell) => cell.trim());
  const index = Object.fromEntries(header.map((name, position) => [name, position]));
  for (const required of ['titleA', 'titleB', 'label']) {
    if (index[required] === undefined) {
      console.error(`CSV 缺少必需列：${required}。表头为 ${header.join(', ')}`);
      process.exit(1);
    }
  }

  function readRecords(csvRows) {
    const headerRow = csvRows[0].map((cell) => cell.trim());
    const col = Object.fromEntries(headerRow.map((name, position) => [name, position]));
    const out = [];
    let skipped = 0;
    for (const row of csvRows.slice(1)) {
      const label = parseLabel(row[col.label]);
      if (label === null) { skipped += 1; continue; }
      const titleA = row[col.titleA] || '';
      const titleB = row[col.titleB] || '';
      if (!titleA || !titleB) continue;
      out.push({
        pairId: row[col.pairId] ?? '',
        stratum: row[col.stratum] ?? '',
        countryA: row[col.countryA] ?? '',
        countryB: row[col.countryB] ?? '',
        langA: row[col.langA] ?? '',
        langB: row[col.langB] ?? '',
        titleA,
        titleB,
        label,
      });
    }
    return { out, skipped };
  }

  const { out: records, skipped: unlabeled } = readRecords(rows);

  // 跨文字标注是可选输入：没有这个文件时，报告退回"CJK 未测量"。
  let cjkRecords = [];
  let cjkUnlabeled = 0;
  let hasCjkFixture = false;
  try {
    const cjkCsv = parseCsv(await readFile(path.resolve(ROOT, opts.pairsCjk), 'utf8'));
    const parsed = readRecords(cjkCsv);
    cjkRecords = parsed.out;
    cjkUnlabeled = parsed.skipped;
    hasCjkFixture = true;
  } catch {
    hasCjkFixture = false;
  }

  console.log(`读入 ${rows.length - 1} 行，已标注 ${records.length} 行，未标注 ${unlabeled} 行。`);
  if (records.length === 0) {
    console.error('一行都没标注。至少标 50 行才有意义。');
    process.exit(1);
  }
  if (records.length < MIN_LABELED) {
    console.warn(`警告：只标注了 ${records.length} 行（建议 ≥ ${MIN_LABELED}），结果仅供参考。`);
  }

  const positives = records.filter((record) => record.label === 1).length;
  console.log(`其中正例（同事件）${positives} 条，负例 ${records.length - positives} 条。`);
  if (positives < 10) {
    console.warn('警告：正例少于 10 条，精确率估计极不稳定。建议补标，或先在 make-pairs 里提高正例富集层的比例。');
  }

  // 向量化
  let embedAll;
  let providerLabel;
  if (opts.provider === 'e5') {
    embedAll = await loadE5(opts.model);
    providerLabel = `${opts.model} (q8)`;
  } else {
    providerLabel = 'char-3gram TF-IDF（降级模式，仅同语言有效）';
    console.log('使用降级 provider：结果不能作为跨语言阈值依据。');
  }

  // 生产逐条嵌入（EMBED_BATCH_SIZE=1），所以这里的批大小也必须为 1，
  // 否则 q8 池化会把"批内最长那条"的影响带进余弦（同一标题可差 0.025）。
  // 顺序本身不再影响结果；仍先排快照标题，只是让日志与缓存顺序稳定。
  const snapshotPath = path.join(ROOT, 'data/latest.json');
  let snapshot = null;
  try {
    snapshot = JSON.parse(await readFile(snapshotPath, 'utf8'));
  } catch (err) {
    if (err && err.code !== 'ENOENT') throw err;
  }
  const snapshotTitles = [];
  if (snapshot) {
    for (const country of snapshot.countries) {
      for (const item of country.items) snapshotTitles.push(item.titleOriginal);
    }
  }
  const fixtureTitles = [...records, ...cjkRecords].flatMap((record) => [record.titleA, record.titleB]);
  const uniqueTitles = [...new Set([...snapshotTitles, ...fixtureTitles])];
  const newTitles = uniqueTitles.filter((title) => !snapshotTitles.includes(title));
  if (snapshot && newTitles.length > 0) {
    console.log(`向量化：快照 ${snapshotTitles.length} 条 + fixture 独有 ${newTitles.length} 条（顺序与生产一致）`);
  }
  const vectorByTitle = new Map();

  if (opts.provider === 'e5') {
    const batchSize = opts.batchSize;
    for (let start = 0; start < uniqueTitles.length; start += batchSize) {
      const batch = uniqueTitles.slice(start, start + batchSize);
      const vectors = await embedAll(batch);
      batch.forEach((title, position) => vectorByTitle.set(title, vectors[position]));
      process.stdout.write(`\r向量化 ${Math.min(start + batchSize, uniqueTitles.length)}/${uniqueTitles.length}`);
    }
    process.stdout.write('\n');
  }

  await loadEntities();

  // 逐对打分
  const scoreRecords = (list) => list.map((record) => {
    let cosine;
    if (opts.provider === 'e5') {
      cosine = dot(vectorByTitle.get(record.titleA), vectorByTitle.get(record.titleB));
    } else {
      cosine = charNgramCosine(record.titleA, record.titleB);
    }
    const a = { entities: entitiesOf(record.titleA), numbers: numbersOf(record.titleA) };
    const b = { entities: entitiesOf(record.titleB), numbers: numbersOf(record.titleB) };
    const signals = scorePair(cosine, a, b);
    const sim = opts.sim === 'weighted' ? signals.weightedSim : signals.cosine;
    const { gate: signalGate } = scorePair(cosine, a, b, { gateCos: Infinity });
    return { ...record, ...signals, sim, signalGate };
  });
  const scored = scoreRecords(records);
  const cjkScored = scoreRecords(cjkRecords);

  const thresholds = [];
  for (let value = 0.6; value <= 0.9501; value += 0.01) thresholds.push(Number(value.toFixed(2)));
  const { rows: sweepRows } = sweep(scored, thresholds);

  const feasible = sweepRows.filter((row) => row.precision >= TARGET_PRECISION && row.tp > 0);
  const chosen = feasible.length > 0 ? feasible[0] : null;
  const bestF1 = [...sweepRows].sort((a, b) => b.f1 - a.f1)[0];

  // ---------------------------------------------------------------- 簇级复核
  //
  // 逐对分数只是上界：线上是领导者聚类，只跟簇代表比，同一对达标不代表进同一簇。
  // 把最新快照重新聚一遍，看标注对实际是否落在同一簇——这才是线上的 P/R。
  let clusterSweep = null;
  if (snapshot) {
    const snapshotItems = [];
    for (const country of snapshot.countries) {
      for (const item of country.items) {
        snapshotItems.push({ id: `${country.code}-${snapshotItems.length}`, country: country.code, lang: item.lang, title: item.titleOriginal });
      }
    }
    const titleToItems = new Map();
    for (const item of snapshotItems) {
      if (!titleToItems.has(item.title)) titleToItems.set(item.title, []);
      titleToItems.get(item.title).push(item);
    }
    const evaluated = [];
    for (const pair of scored) {
      const as = titleToItems.get(pair.titleA) || [];
      const bs = titleToItems.get(pair.titleB) || [];
      if (as.length === 0 || bs.length === 0) continue;
      evaluated.push({ pair, as, bs });
    }
    if (evaluated.length >= MIN_LABELED) {
      clusterSweep = [];
      for (const threshold of thresholds) {
        const clustered = clusterItems(
          snapshotItems.map((item) => ({ ...item, vector: vectorByTitle.get(item.title) })),
          { threshold, simMode: opts.sim, entitiesOf, secondPass: STAR_SECOND_PASS },
        );
        const clusterOf = new Map();
        clustered.forEach((cluster, index) => {
          for (const member of cluster.members) clusterOf.set(member.id, index);
        });
        let tp = 0;
        let fp = 0;
        let fn = 0;
        for (const { pair, as, bs } of evaluated) {
          const merged = as.some((x) => bs.some((y) => clusterOf.get(x.id) === clusterOf.get(y.id)));
          if (merged && pair.label === 1) tp += 1;
          else if (merged && pair.label === 0) fp += 1;
          else if (!merged && pair.label === 1) fn += 1;
        }
        const precision = tp + fp === 0 ? 0 : tp / (tp + fp);
        const recall = tp + fn === 0 ? 0 : tp / (tp + fn);
        clusterSweep.push({
          threshold,
          tp,
          fp,
          fn,
          precision,
          recall,
          f1: precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall),
        });
      }
    }
  }

  const clusterFeasible = clusterSweep ? clusterSweep.filter((row) => row.precision >= TARGET_PRECISION && row.tp > 0) : [];
  const clusterChosen = clusterFeasible.length > 0 ? clusterFeasible[0] : null;
  // 生产取簇级结论；没有快照时退回逐对结论。
  const final = clusterChosen || chosen;

  // ---------------------------------------------------------------- 跨文字（CJK ↔ 拉丁）
  //
  // 跨文字对单独标定：e5 对这类对的余弦被系统性压低，0.83 会漏掉三分之二正例。
  // 这里只用跨文字标注打分，阈值与同文字分开选，绝不混在一起扫。
  let cjkPairSweep = null;
  let cjkClusterSweep = null;
  let cjkChosen = null;
  let combined = null;

  if (cjkScored.length > 0) {
    cjkPairSweep = sweep(cjkScored, thresholds).rows;
    const pairFeasible = cjkPairSweep.filter((row) => row.precision >= TARGET_PRECISION && row.tp > 0);
    cjkChosen = pairFeasible.length > 0 ? pairFeasible[0] : null;

    if (snapshot && final) {
      const snapshotItems = [];
      for (const country of snapshot.countries) {
        for (const item of country.items) {
          snapshotItems.push({
            id: `c-${snapshotItems.length}`,
            country: country.code,
            lang: item.lang,
            title: item.titleOriginal,
            vector: vectorByTitle.get(item.titleOriginal),
          });
        }
      }
      const titleToItems = new Map();
      for (const item of snapshotItems) {
        if (!titleToItems.has(item.title)) titleToItems.set(item.title, []);
        titleToItems.get(item.title).push(item);
      }
      const mapPairs = (list) => {
        const out = [];
        for (const pair of list) {
          const as = titleToItems.get(pair.titleA) || [];
          const bs = titleToItems.get(pair.titleB) || [];
          if (as.length === 0 || bs.length === 0) continue;
          out.push({ pair, as, bs });
        }
        return out;
      };
      const cjkEvaluated = mapPairs(cjkScored);
      const latinEvaluated = mapPairs(scored);

      const tally = (evaluated, clusterOf) => {
        let tp = 0;
        let fp = 0;
        let fn = 0;
        for (const { pair, as, bs } of evaluated) {
          const merged = as.some((x) => bs.some((y) => clusterOf.get(x.id) === clusterOf.get(y.id)));
          if (merged && pair.label === 1) tp += 1;
          else if (merged && pair.label === 0) fp += 1;
          else if (!merged && pair.label === 1) fn += 1;
        }
        const precision = tp + fp === 0 ? 0 : tp / (tp + fp);
        const recall = tp + fn === 0 ? 0 : tp / (tp + fn);
        return { tp, fp, fn, precision, recall, f1: precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall), total: evaluated.length };
      };

      const clusterAt = (threshold, thresholdCjk) => {
        const clustered = clusterItems(snapshotItems, {
          threshold,
          thresholdCjk,
          simMode: opts.sim,
          entitiesOf,
          secondPass: STAR_SECOND_PASS,
        });
        const clusterOf = new Map();
        clustered.forEach((cluster, index) => {
          for (const member of cluster.members) clusterOf.set(member.id, index);
        });
        return clusterOf;
      };

      cjkClusterSweep = [];
      for (const thresholdCjk of thresholds) {
        const stats = tally(cjkEvaluated, clusterAt(final.threshold, thresholdCjk));
        cjkClusterSweep.push({ threshold: thresholdCjk, ...stats });
      }
      const feasibleCjk = cjkClusterSweep.filter((row) => row.precision >= TARGET_PRECISION && row.tp > 0);
      if (feasibleCjk.length > 0) cjkChosen = feasibleCjk[0];

      if (cjkChosen) {
        const clusterOf = clusterAt(final.threshold, cjkChosen.threshold);
        combined = {
          latin: tally(latinEvaluated, clusterOf),
          cjk: tally(cjkEvaluated, clusterOf),
          all: tally([...latinEvaluated, ...cjkEvaluated], clusterOf),
        };
      }
    }
  }

  // 分层结果
  const operatingPoint = final ? final.threshold : bestF1.threshold;
  const strataNames = [...new Set(scored.map((pair) => pair.stratum))].filter(Boolean);
  const stratumStats = strataNames.map((name) => {
    const subset = scored.filter((pair) => pair.stratum === name);
    let tp = 0;
    let fp = 0;
    let fn = 0;
    for (const pair of subset) {
      const predicted = pair.gate && pair.sim >= operatingPoint;
      if (predicted && pair.label === 1) tp += 1;
      else if (predicted && pair.label === 0) fp += 1;
      else if (!predicted && pair.label === 1) fn += 1;
    }
    const precision = tp + fp === 0 ? 0 : tp / (tp + fp);
    const recall = tp + fn === 0 ? 0 : tp / (tp + fn);
    return { name, total: subset.length, positives: subset.filter((p) => p.label === 1).length, tp, fp, fn, precision, recall };
  });

  // 门槛灵敏度
  const gateSensitivity = [0.8, 0.86, 0.9].map((gateCos) => {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    for (const pair of scored) {
      const gate = pair.cosine >= gateCos || pair.signalGate;
      const predicted = gate && pair.sim >= operatingPoint;
      if (predicted && pair.label === 1) tp += 1;
      else if (predicted && pair.label === 0) fp += 1;
      else if (!predicted && pair.label === 1) fn += 1;
    }
    const precision = tp + fp === 0 ? 0 : tp / (tp + fp);
    const recall = tp + fn === 0 ? 0 : tp / (tp + fn);
    return { gateCos, tp, fp, fn, precision, recall };
  });

  // 控制台
  console.log('');
  console.log(`provider: ${providerLabel}`);
  console.log(`标注对: ${scored.length}（正例 ${positives}）`);
  console.log('');
  console.log('阈值   精确率   召回率   F1      TP   FP');
  for (const row of sweepRows.filter((entry) => Math.abs((entry.threshold * 100) % 4) < 1e-6)) {
    const marker = chosen && row.threshold === chosen.threshold ? ' ← 选定' : '';
    console.log(
      `${fmt(row.threshold, 2)}   ${fmt(row.precision).padEnd(8)} ${fmt(row.recall).padEnd(8)} ${fmt(row.f1).padEnd(6)} ${String(row.tp).padStart(3)}  ${String(row.fp).padStart(3)}${marker}`,
    );
  }
  console.log('');
  if (clusterSweep) {
    console.log('簇级（重新聚类最新快照后，标注对是否同簇）');
    console.log('阈值   精确率   召回率   F1      TP   FP   FN');
    for (const row of clusterSweep.filter((entry) => Math.abs((entry.threshold * 100) % 4) < 1e-6)) {
      const marker = clusterChosen && row.threshold === clusterChosen.threshold ? ' ← 选定' : '';
      console.log(
        `${fmt(row.threshold, 2)}   ${fmt(row.precision).padEnd(8)} ${fmt(row.recall).padEnd(8)} ${fmt(row.f1).padEnd(6)} ${String(row.tp).padStart(3)}  ${String(row.fp).padStart(3)}  ${String(row.fn).padStart(3)}${marker}`,
      );
    }
    console.log('');
  }

  if (cjkPairSweep) {
    const posCjk = cjkScored.filter((pair) => pair.label === 1).length;
    console.log(`跨文字（CJK ↔ 拉丁）：${cjkScored.length} 对，正例 ${posCjk}，负例 ${cjkScored.length - posCjk}`);
    if (cjkClusterSweep) {
      console.log('阈值（簇级）  精确率   召回率   F1      TP   FP   FN');
      for (const row of cjkClusterSweep.filter((entry) => Math.abs((entry.threshold * 100) % 2) < 1e-6)) {
        const marker = cjkChosen && row.threshold === cjkChosen.threshold ? ' ← 选定' : '';
        console.log(
          `${fmt(row.threshold, 2)}        ${fmt(row.precision).padEnd(8)} ${fmt(row.recall).padEnd(8)} ${fmt(row.f1).padEnd(6)} ${String(row.tp).padStart(3)}  ${String(row.fp).padStart(3)}  ${String(row.fn).padStart(3)}${marker}`,
        );
      }
    } else {
      console.log('阈值（逐对）  精确率   召回率   F1      TP   FP   FN');
      for (const row of cjkPairSweep.filter((entry) => Math.abs((entry.threshold * 100) % 4) < 1e-6)) {
        const marker = cjkChosen && row.threshold === cjkChosen.threshold ? ' ← 选定' : '';
        console.log(
          `${fmt(row.threshold, 2)}        ${fmt(row.precision).padEnd(8)} ${fmt(row.recall).padEnd(8)} ${fmt(row.f1).padEnd(6)} ${String(row.tp).padStart(3)}  ${String(row.fp).padStart(3)}  ${String(row.fn).padStart(3)}${marker}`,
        );
      }
    }
    console.log('');
    if (cjkChosen) {
      console.log(`✓ 选定 T_MATCH_CJK = ${fmt(cjkChosen.threshold, 2)}：精确率 ${fmt(cjkChosen.precision)}，召回率 ${fmt(cjkChosen.recall)}`);
      if (combined) {
        console.log(`  合起来（同文字 @${fmt(final.threshold, 2)} + 跨文字 @${fmt(cjkChosen.threshold, 2)}）：P=${fmt(combined.all.precision)} R=${fmt(combined.all.recall)}（同文字 ${fmt(combined.latin.precision)}/${fmt(combined.latin.recall)}，跨文字 ${fmt(combined.cjk.precision)}/${fmt(combined.cjk.recall)}）`);
      }
    } else {
      console.warn('⚠ 跨文字没有任何阈值达到精确率要求，不要对日韩套用同文字阈值。');
    }
    console.log('');
  }

  if (final) {
    const where = clusterChosen ? '簇级' : '逐对（无快照，退回逐对结论）';
    console.log(`✓ 选定 T_MATCH = ${fmt(final.threshold, 2)}（${where}）：精确率 ${fmt(final.precision)}，召回率 ${fmt(final.recall)}`);
    if (chosen && Math.abs(chosen.threshold - final.threshold) > 1e-9) {
      console.log(`  逐对最优是 ${fmt(chosen.threshold, 2)}（P=${fmt(chosen.precision)} R=${fmt(chosen.recall)}）；以簇级为准。`);
    }
    if (final.recall < TARGET_RECALL) {
      console.warn(`⚠ 召回率 ${fmt(final.recall)} 低于验收线 ${TARGET_RECALL}：阈值只能保证精确率，补不回被漏掉的正例。下一步应换更强模型或补特征，而不是继续降阈值。`);
    }
  } else {
    console.log(`✗ FAIL：没有任何阈值达到精确率 ${TARGET_PRECISION}。`);
    console.log(`  最佳 F1 出现在 T=${fmt(bestF1.threshold, 2)}（P=${fmt(bestF1.precision)} R=${fmt(bestF1.recall)}）。`);
    console.log('  处理顺序：① 先提高阈值到 P 达标（哪怕召回很低）；② 补标注，尤其补"同主题不同事件"的难负例；');
    console.log('  ③ 加强实体约束；④ 仍不行则关掉"未包含"，只保留共识计数。');
  }

  // 报告
  const lines = [];
  lines.push('# 聚类阈值校准报告');
  lines.push('');
  lines.push(`- 生成时间：${new Date().toISOString()}`);
  lines.push(`- 标注文件：\`${path.relative(ROOT, csvPath)}\``);
  lines.push(`- provider：${providerLabel}`);
  lines.push(`- sim 公式：${opts.sim === 'weighted' ? '0.78·cos + 0.14·entity + 0.08·number（旧公式，仅对照）' : '纯余弦（生产公式）'}`);
  lines.push(`- 同文字标注对：${scored.length}（正例 ${positives}，负例 ${scored.length - positives}）`);
  if (cjkScored.length) {
    const p2 = cjkScored.filter((pair) => pair.label === 1).length;
    lines.push(`- 跨文字标注对：${cjkScored.length}（正例 ${p2}，负例 ${cjkScored.length - p2}）`);
  }
  lines.push(`- 目标：精确率 ≥ ${TARGET_PRECISION}，召回率 ≥ ${TARGET_RECALL}（§19.2；宁可漏，不可错）`);
  lines.push('');
  lines.push('## 1. 结论');
  lines.push('');
  if (final) {
    const basis = clusterChosen ? '簇级' : '逐对';
    lines.push(`**选定 \`T_MATCH = ${fmt(final.threshold, 2)}\`（${basis}），此时精确率 ${fmt(final.precision)}、召回率 ${fmt(final.recall)}、F1 ${fmt(final.f1)}。**`);
    lines.push('');
    if (chosen && Math.abs(chosen.threshold - final.threshold) > 1e-9) {
      lines.push(`逐对最优是 ${fmt(chosen.threshold, 2)}（P=${fmt(chosen.precision)} R=${fmt(chosen.recall)}），但线上是领导者聚类，只跟簇代表比较，所以以簇级为准。`);
      lines.push('');
    }
    if (final.recall < TARGET_RECALL) {
      lines.push(`> ⚠ 召回率低于验收线 ${TARGET_RECALL}。精确率已达标，但被阈值挡掉的正例占比 ${fmt(1 - final.recall)}——这不是再降阈值能解决的：降阈值会同时放大量"同主题不同事件"的误合并。缺口应通过更强模型/补实体/标题清洗来补。`);
      lines.push('');
    }
    lines.push('写入 `src/lib/constants.mjs`：');
    lines.push('');
    lines.push('```js');
    lines.push(`export const EMBED_MODEL = '${opts.model}';`);
    lines.push(`export const SIM_MODE = '${opts.sim}';`);
    lines.push(`export const STAR_SECOND_PASS = ${STAR_SECOND_PASS};`);
    lines.push(`export const T_MATCH = ${fmt(final.threshold, 2)};`);
    if (cjkChosen && opts.sim === 'cosine') lines.push(`export const T_MATCH_CJK = ${fmt(cjkChosen.threshold, 2)};`);
    if (opts.sim === 'weighted') {
      lines.push(`export const GATE_COS = ${fmt(GATE_COS, 2)};`);
      lines.push('export const GATE_ENTITY = 0.5;');
      lines.push('export const GATE_NUMBER = 0.5;');
    }
    lines.push('```');
    if (opts.sim === 'cosine') {
      lines.push('');
      lines.push('纯余弦模式下 `GATE_*` 不再参与判定，保留常量只为复现历史结果。');
    }
  } else {
    lines.push(`**未达标**：没有任何阈值能达到精确率 ${TARGET_PRECISION}。最佳 F1 在 T=${fmt(bestF1.threshold, 2)}（P=${fmt(bestF1.precision)}，R=${fmt(bestF1.recall)}）。`);
    lines.push('');
    lines.push('按可行性文档的放行条件，**此时不应对外发布"共识/未包含"标记**。可选处置见 §4。');
  }
  lines.push('');
  lines.push('## 2. 逐对阈值曲线');
  lines.push('');
  lines.push('| T_MATCH | 精确率 | 召回率 | F1 | TP | FP | FN |');
  lines.push('|---|---|---|---|---|---|---|');
  for (const row of sweepRows.filter((entry) => Math.abs((entry.threshold * 100) % 2) < 1e-6)) {
    const marker = chosen && row.threshold === chosen.threshold ? ' **← 逐对最优**' : '';
    lines.push(`| ${fmt(row.threshold, 2)}${marker} | ${fmt(row.precision)} | ${fmt(row.recall)} | ${fmt(row.f1)} | ${row.tp} | ${row.fp} | ${row.fn} |`);
  }
  lines.push('');
  if (clusterSweep) {
    lines.push('## 2b. 簇级阈值曲线（生产口径）');
    lines.push('');
    lines.push('把 `data/latest.json` 按每个阈值重新聚类，再看标注对是否落在同一簇。');
    lines.push(`**这一节才是线上的 P/R**：逐对分数默认两条都比得上，簇级还要过"跟代表像不像"这一关${STAR_SECOND_PASS ? '（含补挂一跳）' : ''}。`);
    lines.push('簇级数字依赖模型、`SIM_MODE` 与 `STAR_SECOND_PASS` 三者，换任一都要重跑本报告。');
    lines.push('');
    lines.push('| T_MATCH | 精确率 | 召回率 | F1 | TP | FP | FN |');
    lines.push('|---|---|---|---|---|---|---|');
    for (const row of clusterSweep.filter((entry) => Math.abs((entry.threshold * 100) % 2) < 1e-6)) {
      const marker = clusterChosen && row.threshold === clusterChosen.threshold ? ' **← 选定**' : '';
      lines.push(`| ${fmt(row.threshold, 2)}${marker} | ${fmt(row.precision)} | ${fmt(row.recall)} | ${fmt(row.f1)} | ${row.tp} | ${row.fp} | ${row.fn} |`);
    }
    lines.push('');
  }
  if (cjkPairSweep && cjkChosen) {
    const posCjk = cjkScored.filter((pair) => pair.label === 1).length;
    lines.push('## 2c. 跨文字（CJK ↔ 拉丁）');
    lines.push('');
    lines.push(`单独标定：${cjkScored.length} 对（正例 ${posCjk}，负例 ${cjkScored.length - posCjk}）。`);
    lines.push('候选集按"每条日韩标题取 top-3 拉丁近邻 + 随机"抽取，正例富集，**不能把这里的精确率外推到真实分布**。');
    lines.push('');
    lines.push(`**选定 \`T_MATCH_CJK = ${fmt(cjkChosen.threshold, 2)}\`**，此时精确率 ${fmt(cjkChosen.precision)}、召回率 ${fmt(cjkChosen.recall)}、F1 ${fmt(cjkChosen.f1)}。`);
    if (opts.sim !== 'cosine') {
      lines.push('');
      lines.push('> 本报告用旧的加权公式，跨文字一节**只作对照**；生产用纯余弦，常量不要照抄。');
    }
    lines.push('');
    lines.push('| T_MATCH_CJK | 精确率 | 召回率 | F1 | TP | FP | FN |');
    lines.push('|---|---|---|---|---|---|---|');
    for (const row of (cjkClusterSweep || cjkPairSweep).filter((entry) => Math.abs((entry.threshold * 100) % 2) < 1e-6)) {
      const marker = row.threshold === cjkChosen.threshold ? ' **←**' : '';
      lines.push(`| ${fmt(row.threshold, 2)}${marker} | ${fmt(row.precision)} | ${fmt(row.recall)} | ${fmt(row.f1)} | ${row.tp} | ${row.fp} | ${row.fn} |`);
    }
    lines.push('');
    if (combined) {
      lines.push(`合起来（同文字 @${fmt(final.threshold, 2)} + 跨文字 @${fmt(cjkChosen.threshold, 2)}）：`);
      lines.push('');
      lines.push('| 子集 | P | R | TP | FP | FN |');
      lines.push('|---|---|---|---|---|---|');
      lines.push(`| 同文字（${combined.latin.total} 对） | ${fmt(combined.latin.precision)} | ${fmt(combined.latin.recall)} | ${combined.latin.tp} | ${combined.latin.fp} | ${combined.latin.fn} |`);
      lines.push(`| 跨文字（${combined.cjk.total} 对） | ${fmt(combined.cjk.precision)} | ${fmt(combined.cjk.recall)} | ${combined.cjk.tp} | ${combined.cjk.fp} | ${combined.cjk.fn} |`);
      lines.push(`| 全部（${combined.all.total} 对） | ${fmt(combined.all.precision)} | ${fmt(combined.all.recall)} | ${combined.all.tp} | ${combined.all.fp} | ${combined.all.fn} |`);
      lines.push('');
    }
    lines.push('> 跨文字阈值不能与同文字混用：同一个 0.83 在拉丁语种上是精确率高点，在日韩↔拉丁上只召回 0.28。');
    lines.push('');
  }

  lines.push('## 3. 分层结果（在选定阈值下）');
  lines.push('');
  lines.push('| 分层 | 对数 | 正例 | P | R | 说明 |');
  lines.push('|---|---|---|---|---|---|');
  const stratumNote = {
    'same-country-same-source': '同国同源，多为近重复，应为高精确率',
    'same-country-diff-source': '同国不同源，同一事件的不同报道',
    'same-lang-cross-country': '同语言跨国，检验语言内一致性',
    'shared-latin-token': '跨语言但共享专名，正例富集',
    'cross-lang-random': '跨语言随机，真实分布，最难',
  };
  for (const entry of stratumStats) {
    // 没有正例的分层算不出召回，写 0 会被误读成"一条都没召回"。
    const p = entry.positives === 0 ? null : fmt(entry.precision);
    const r = entry.positives === 0 ? null : fmt(entry.recall);
    lines.push(`| ${entry.name} | ${entry.total} | ${entry.positives} | ${p ?? '—'} | ${r ?? '—'} | ${stratumNote[entry.name] || '-'} |`);
  }
  lines.push('');
  if (opts.sim === 'weighted') {
    lines.push('## 4. 门槛灵敏度');
    lines.push('');
    lines.push(`固定 T_MATCH = ${fmt(operatingPoint, 2)}，改变余弦门槛：`);
    lines.push('');
    lines.push('| GATE_COS | P | R | TP | FP |');
    lines.push('|---|---|---|---|---|');
    for (const entry of gateSensitivity) {
      lines.push(`| ${fmt(entry.gateCos, 2)} | ${fmt(entry.precision)} | ${fmt(entry.recall)} | ${entry.tp} | ${entry.fp} |`);
    }
    lines.push('');
  } else {
    lines.push('## 4. 门槛灵敏度（不适用）');
    lines.push('');
    lines.push('当前 `SIM_MODE=cosine`，判定只剩 `cos ≥ T_MATCH`，`GATE_COS / GATE_ENTITY / GATE_NUMBER` 不参与。');
    lines.push('要看门槛的影响，用 `--sim weighted` 另出一份报告。');
    lines.push('');
  }
  lines.push('## 5. 已知局限');
  lines.push('');
  if (!hasCjkFixture) {
    lines.push('- **没有跨文字标注**：本报告的阈值只对拉丁字母语种负责，日韩↔拉丁召回**未被测量**，不能外推。补 `tests/fixtures/labeled-pairs-cjk.csv` 后本报告会自动多出一节。');
  } else {
    lines.push('- **跨文字单列一节**：§2c 的阈值与 §1 的 `T_MATCH` 不能互换。跨文字标注是"近邻候选 + 随机"抽样，正例富集，精确率不能外推到真实分布。');
  }
  if (clusterSweep) {
    lines.push('- **§2 是逐对分数，§2b 才是线上口径**：线上用领导者聚类，只和簇代表比较；同一对分数达标不代表一定合进同一簇，反之亦然。以 §2b 为准。');
  } else {
    lines.push('- **这是逐对分数，不是最终簇**：线上用领导者聚类，只和簇代表比较；同一对分数达标不代表一定合进同一簇，反之亦然。找不到 `data/latest.json` 时无法做簇级复核。');
  }
  lines.push('- **正例分布受分层抽样影响**：正例集中在 `shared-latin-token` 层，其余层接近 0。整体精确率因此偏乐观，`cross-lang-random`（真实分布）的召回仍偏薄——下一轮补标注应优先补它。');
  lines.push('- **标注者口径**：什么算"同一事件"没有唯一定义。标的时候以"读者会认为是同一件事"为准，不要以"主题相同"为准。');
  lines.push('- 若 `provider=tfidf`，结果**不能**用于跨语言阈值，只用于验证流程。');
  lines.push('');
  lines.push('## 6. 未达标时的处置顺序');
  lines.push('');
  lines.push('1. 提高 `T_MATCH` 直到精确率达标（召回会掉，先接受）。');
  lines.push('2. 补标注，重点补"同主题不同事件"的难负例——精确率的敌人主要是它们。');
  lines.push('3. 换更强模型或加交叉编码器重排。2026-12-13 的实测：e5-base 比 e5-small 在同等精确率下多 5 点召回。');
  lines.push('   交叉编码器（`bge-reranker-base`）逐对 AUC 0.951，但簇级收益被领导者结构吃掉，且余弦预筛会误杀跨文字正例。');
  lines.push('4. 检查 `src/config/entities.json` 的覆盖率；覆盖率低时实体门槛等于形同虚设（当前仅 24 个实体）。');
  lines.push('5. 仍不达标：关闭"未包含"标记，只保留共识计数（共识错一个数影响小，指控某国漏报影响大）。');
  lines.push('');

  const outPath = path.resolve(ROOT, opts.out);
  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, lines.join('\n'), 'utf8');

  const scoresPath = path.join(
    path.dirname(outPath),
    `${path.basename(outPath, '.md')}-scores.csv`,
  );
  const scoreLines = ['pairId,stratum,countryA,countryB,langA,langB,cosine,entity,number,sim,weightedSim,gate,label,predictedAtT'];
  for (const pair of [...scored].sort((a, b) => b.sim - a.sim)) {
    const predicted = pair.gate && pair.sim >= operatingPoint ? 1 : 0;
    scoreLines.push(
      [
        pair.pairId,
        pair.stratum,
        pair.countryA,
        pair.countryB,
        pair.langA,
        pair.langB,
        fmt(pair.cosine),
        fmt(pair.entityScore),
        fmt(pair.numberScore),
        fmt(pair.sim),
        fmt(pair.weightedSim),
        pair.gate ? 1 : 0,
        pair.label,
        predicted,
      ].join(','),
    );
  }
  await writeFile(scoresPath, scoreLines.join('\n') + '\n', 'utf8');

  console.log(`已写出：${path.relative(ROOT, outPath)}`);
  console.log(`已写出：${path.relative(ROOT, scoresPath)}（按 sim 降序，方便看误判）`);

  if (!final) process.exit(3);
}

main().catch((error) => {
  console.error('校准失败：', error);
  process.exit(1);
});