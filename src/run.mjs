#!/usr/bin/env node
/**
 * 主流程（§7 → §10）。
 *
 *   node src/run.mjs --fixture tests/fixtures/feeds --offline          # 离线自检，不联网不下载模型
 *   node src/run.mjs --embed e5 --translate deepl                      # 生产
 *
 * 设计取舍：
 *   - 所有外部依赖（模型、翻译、网络）都可注入/可关闭，保证 CI 能在没有密钥的情况下跑通。
 *   - 筛查在**指标之前、按簇**做（§7.6.2）：先剔整簇，再算共识，才不会造出"某国没报"的假象。
 *   - 议程偏移与突变的完整实现留到接上历史快照之后；此处输出 null，契约允许。
 */

import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import {
  ALGORITHM_VERSION,
  EMBED_MODEL,
  LIMIT_PER_COUNTRY,
  CANDIDATE_POOL_EXTRA,
  MIN_ITEMS_VALID,
  DENOM_MIN,
  MIN_ITEMS_FULL,
  MIN_ITEMS_TOPIC,
  RETENTION_SLOTS,
  MIN_CLUSTER_COUNTRIES,
  COHESION_MIN,
  TAU_MIN,
  DISPLAY_ITEMS,
  SCREEN_MODE,
  MAX_SOFT_HITS,
  USER_AGENT,
  DIRECT_ONLY_COUNTRIES,
  tauFor,
} from './lib/constants.mjs';
import { parseRss, tryDecodeOldLink, classifyLink, splitTitleSuffix, LINK_FORM } from './lib/rss.mjs';
import { createScreen, mergeRulesets } from './lib/screen.mjs';
import { buildEntityIndex, clusterItems, clustersFromGroups } from './lib/cluster.mjs';
import { createLlmMatcher } from './lib/match-llm.mjs';
import { createEmbedder, cosine } from './lib/embed.mjs';
import { createTranslator } from './lib/translate.mjs';
import { renderHtml, renderEventHtml, findBannedWords, findBannedWordsInSnapshotHtml } from './lib/render.mjs';
import { publishHomeAssets } from './lib/home-assets.mjs';
import { resolveArticleUrls } from './lib/links-new.mjs';
import { createSummarizer, enrichArticles } from './lib/article.mjs';
import { pickSilentEvent } from './lib/silent.mjs';
import { createTopicModel, countryTopicDistribution } from './lib/topics.mjs';
import { computeAgendaOffset } from './lib/offset.mjs';
import { buildStatus, renderStatusHtml } from './lib/status.mjs';
import { renderAboutHtml } from './lib/about.mjs';
import { assignEventLineage, shanghaiDate } from './lib/lineage.mjs';
import { computeSuddenShift } from './lib/shift.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function parseArgs(argv) {
  const opts = {
    config: 'src/config/feeds.json',
    out: 'data',
    fixture: null,
    fromRaw: null,
    offline: false,
    embed: 'stub',
    embedModel: EMBED_MODEL,
    match: 'auto',
    translate: 'auto',
    limit: LIMIT_PER_COUNTRY,
    linkConcurrency: 4,
    quiet: false,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--fixture') opts.fixture = argv[++i];
    else if (arg === '--from-raw') opts.fromRaw = argv[++i];
    else if (arg === '--offline') opts.offline = true;
    else if (arg === '--embed') opts.embed = argv[++i];
    else if (arg === '--embed-model') opts.embedModel = argv[++i] || opts.embedModel;
    else if (arg === '--match') opts.match = (argv[++i] || opts.match).toLowerCase();
    else if (arg === '--translate') opts.translate = argv[++i];
    else if (arg === '--limit') opts.limit = Number(argv[++i]) || opts.limit;
    else if (arg === '--out') opts.out = argv[++i];
    else if (arg === '--quiet') opts.quiet = true;
    else if (arg === '--help' || arg === '-h') {
      console.log(`
用法: node src/run.mjs [选项]

  --fixture <dir>   用本地 XML 代替网络抓取（离线自检）
  --offline         不联网、不解析链接、不下载模型
  --embed <p>       stub | tfidf | e5（默认 stub）
  --embed-model <id> e5 模型 id（默认见 constants.mjs 的 EMBED_MODEL）
  --match <m>       auto（默认，有 OPENAI_API_KEY 就用 LLM 分组）| llm | vector
  --translate <p>   auto | stub | fake | deepl | openai | workers-ai（默认 auto）
  --limit <n>       每国保留条数（默认 15）
  --out <dir>       输出目录（默认 data）
`);
      process.exit(0);
    }
  }
  if (!['auto', 'llm', 'vector'].includes(opts.match)) {
    console.error(`--match 只支持 auto / llm / vector，收到 ${opts.match}`);
    process.exit(1);
  }
  return opts;
}

/**
 * 决定用哪个翻译 provider。
 *
 * auto：按环境里实际存在的密钥挑，优先级 DeepL > OpenAI 兼容 > 不翻译。
 * 显式指定则原样使用（密钥缺失时 createTranslator 内部会降级到 stub 并说明原因）。
 */
function resolveTranslatorOptions(requested) {
  const env = process.env;
  const openaiLike = env.OPENAI_API_KEY
    ? { provider: 'openai', apiKey: env.OPENAI_API_KEY, endpoint: env.OPENAI_BASE_URL, model: env.TRANSLATE_MODEL }
    : null;

  if (requested && requested !== 'auto') {
    if (requested === 'deepl') return { provider: 'deepl', apiKey: env.DEEPL_API_KEY };
    if (requested === 'openai') return openaiLike || { provider: 'openai' };
    if (requested === 'workers-ai') return { provider: 'workers-ai', apiKey: env.CF_WORKERS_AI_TOKEN, accountId: env.CF_ACCOUNT_ID };
    return { provider: requested };
  }

  if (env.DEEPL_API_KEY) return { provider: 'deepl', apiKey: env.DEEPL_API_KEY };
  if (openaiLike) return openaiLike;
  return { provider: 'stub' };
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const log = (...args) => {
  if (!globalThis.__quiet) console.log(...args);
};

/** 把标题变成稳定的短 id，便于前端与历史 lineage 对齐。 */
function shortHash(input) {
  return createHash('sha1').update(input).digest('hex').slice(0, 10);
}

function normalizeTitle(title) {
  return String(title || '')
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim();
}

function rssUrlOf(country) {
  const { hl, gl, ceid } = country.source || {};
  return `https://news.google.com/rss?hl=${encodeURIComponent(hl)}&gl=${encodeURIComponent(gl)}&ceid=${encodeURIComponent(ceid)}`;
}

async function loadFeed(country, opts) {
  if (opts.fixture) {
    const file = path.join(ROOT, opts.fixture, `${country.code}.xml`);
    try {
      return { xml: await readFile(file, 'utf8'), httpStatus: 200, usedFallback: false };
    } catch {
      return { xml: null, httpStatus: null, usedFallback: false, error: 'fixture_missing' };
    }
  }

  const url = rssUrlOf(country);
  const started = Date.now();
  try {
    const response = await fetch(url, {
      headers: { 'user-agent': USER_AGENT },
      signal: AbortSignal.timeout(15000),
    });
    const xml = response.ok ? await response.text() : null;
    return { xml, httpStatus: response.status, latencyMs: Date.now() - started, usedFallback: false };
  } catch (error) {
    return {
      xml: null,
      httpStatus: null,
      latencyMs: Date.now() - started,
      usedFallback: false,
      error: String(error?.cause?.code || error?.message || error),
    };
  }
}

/** 解析结果 → 去重 → 截断。feed 与 raw 两条来源共用。 */
function buildItems(country, rawItems, opts) {
  const seen = new Set();
  const items = [];

  for (const raw of rawItems) {
    const full = normalizeTitle(raw.title);
    if (!full) continue;
    // 剥掉 Google 拼接的「 - 发布方」后缀；source 已知时更可靠（§6.3）
    const split = splitTitleSuffix(full, raw.source);
    const title = normalizeTitle(split.title) || full;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      id: `${country.code}:${items.length + 1}`,
      country: country.code,
      lang: country.lang,
      rank: items.length + 1,
      titleOriginal: title,
      // clusterItems 内部按 item.title 读（实体匹配、medoid 标签都依赖它）
      title,
      publisher: raw.source || split.suffix || country.name,
      googleUrl: raw.link || null,
      linkForm: raw.link ? classifyLink(raw.link) : null,
      publishedAt: raw.pubDate || null,
    });
  }

  // 多留一批候选：筛查 hard 剔除后从后面回补，保持每国样本条数
  const candidateLimit = opts.limit + (opts.limit > 0 ? CANDIDATE_POOL_EXTRA : 0);
  return items.slice(0, candidateLimit);
}

/** 抓取 → 解析。 */
function prepareItems(country, feed, opts) {
  const parsed = feed.xml ? parseRss(feed.xml) : { items: [] };
  return buildItems(country, parsed.items, opts);
}

/**
 * 只解析要展示的条目（<= 45 条）。全量解析既慢又没必要——
 * 页面上不出现的东西，没人会点。
 *
 * 解不出来就保持不可点（D25）：url 留着 Google 链接，但 linkDecoded=false，
 * 渲染层不会把它变成 <a>。宁可没链接，也不把用户送进 Google 的中转页。
 */
async function resolveDisplayedLinks(perCountry, opts) {
  const displayed = perCountry.flatMap((entry) => entry.displayItems || []);
  if (displayed.length === 0) return;

  for (const item of displayed) {
    item.url = null;
    item.linkDecoded = false;
  }

  if (opts.offline) {
    for (const item of displayed) {
      const decoded =
        item.googleUrl && item.linkForm === LINK_FORM.OLD_BASE64 ? tryDecodeOldLink(item.googleUrl) : null;
      item.url = decoded || item.googleUrl || null;
      item.linkDecoded = Boolean(decoded);
    }
    return;
  }

  let resolved = new Map();
  try {
    resolved = await resolveArticleUrls(
      displayed.filter((item) => item.googleUrl).map((item) => ({ link: item.googleUrl })),
      { mode: 'single', concurrency: opts.linkConcurrency ?? 4 },
    );
  } catch (error) {
    log(`链接解析整体失败（${error.message}）——本节全部不提供跳转`);
  }

  for (const item of displayed) {
    const hit = item.googleUrl ? resolved.get(item.googleUrl) : null;
    if (hit && hit.url) {
      item.url = hit.url;
      item.linkDecoded = true;
    } else {
      item.url = item.googleUrl || null;
      item.linkDecoded = false;
    }
  }

  const ok = displayed.filter((item) => item.linkDecoded).length;
  log(`链接解析：${ok}/${displayed.length} 条拿到原文地址`);
}

async function main() {
  const opts = parseArgs(process.argv);
  globalThis.__quiet = opts.quiet;

  const feeds = JSON.parse(await readFile(path.join(ROOT, opts.config), 'utf8'));
  const countries = (feeds.countries || []).filter((country) => country.enabled !== false);

  const baseRuleset = JSON.parse(await readFile(path.join(ROOT, 'src/config/sensitive.json'), 'utf8'));
  let localRuleset = null;
  const localRulesPath = process.env.SENSITIVE_LOCAL_PATH
    ? path.resolve(ROOT, process.env.SENSITIVE_LOCAL_PATH)
    : path.join(ROOT, 'src/config/sensitive.local.json');
  try {
    localRuleset = JSON.parse(await readFile(localRulesPath, 'utf8'));
  } catch {
    localRuleset = null;
  }
  const ruleset = mergeRulesets(baseRuleset, localRuleset);
  log(`内容筛查：全局 ${baseRuleset.rules?.length || 0} 条 + 本地 ${localRuleset?.rules?.length || 0} 条`);
  const entitiesConfig = JSON.parse(await readFile(path.join(ROOT, 'src/config/entities.json'), 'utf8'));
  const entitiesOf = buildEntityIndex(entitiesConfig);
  const { screen, screenCluster } = createScreen(ruleset);

  // ---------------------------------------------------------------- 抓取
  const perCountry = [];
  let itemsRaw = 0;

  if (opts.fromRaw) {
    // 直接吃探针抓下来的 raw JSON：无需网络，可复现任何一次真实快照
    const raw = JSON.parse(await readFile(path.resolve(ROOT, opts.fromRaw), 'utf8'));
    for (const entry of raw.countries || []) {
      const country =
        countries.find((candidate) => candidate.code === entry.code) || {
          code: entry.code,
          name: entry.name || entry.code,
          lang: entry.lang || 'en',
          region: 'asia',
          order: 99,
        };
      const feed = { httpStatus: 200, usedFallback: false, latencyMs: null, xml: null };
      const items = buildItems(country, entry.items || [], opts);
      itemsRaw += items.length;
      perCountry.push({ country, feed, items });
      log(`${country.code} ${country.name}: ${items.length} 条（来自 raw）`);
    }
  } else {
    for (const country of countries) {
      let feed = await loadFeed(country, opts);
      let items = prepareItems(country, feed, opts);

      // Google News 偶尔只回几条（12-10 实测 FR/JP 各挂过一次）。
      // 一次抖动就会让页面出现"本期未取到数据"，所以短了就重试一次，
      // 取到更多才换。只在明显不足时触发，正常情况不增加延迟。
      if (items.length < MIN_ITEMS_VALID && !opts.fixture) {
        log(`${country.code} 仅 ${items.length} 条，2 秒后重试`);
        await sleep(2000);
        const retryFeed = await loadFeed(country, opts);
        const retryItems = prepareItems(country, retryFeed, opts);
        if (retryItems.length > items.length) {
          feed = retryFeed;
          items = retryItems;
          feed.retried = true;
        }
      }

      itemsRaw += items.length;
      perCountry.push({ country, feed, items });
      log(`${country.code} ${country.name}: ${items.length} 条（HTTP ${feed.httpStatus ?? 'ERR'}${feed.retried ? '，重试后' : ''}）`);
    }
  }

  const candidateItems = perCountry.flatMap((entry) => entry.items);
  log(`\n合计候选 ${candidateItems.length} 条（含筛查回补池，每国最多 ${opts.limit + CANDIDATE_POOL_EXTRA} 条）`);

  // ---------------------------------------------------------------- 向量化
  const embedder = await createEmbedder({
    provider: opts.embed,
    model: opts.embedModel,
    corpus: candidateItems.map((item) => item.titleOriginal),
  });
  const vectors = await embedder.embed(candidateItems.map((item) => item.titleOriginal));
  candidateItems.forEach((item, index) => {
    item.vector = vectors[index];
  });
  log(`向量化完成（${embedder.name}，${embedder.dim} 维）`);

  // ---------------------------------------------------------------- 主题（§9）
  const topicsConfig = JSON.parse(await readFile(path.join(ROOT, 'src/config/topics.json'), 'utf8'));
  const topicModel = await createTopicModel(topicsConfig, (texts) => embedder.embed(texts));
  for (const item of candidateItems) {
    const { topic, topicConfidence } = topicModel.argmax(item.vector);
    item.topic = topic;
    item.topicConfidence = topicConfidence;
  }
  log(`主题分类完成（${topicModel.topicIds.length} 类，${topicModel.anchorCount} 条锚点）`);

  // ---------------------------------------------------------------- 聚类
  //
  // 默认 auto：配了 OPENAI_API_KEY 就整份标题交给 LLM 分组，否则用向量聚类。
  // LLM 只负责"谁和谁同组"，凝聚力与代表性标题仍按向量算。
  // 任何失败（无密钥、超时、输出不合法）都回退向量聚类——发布不能依赖它成功。
  const matchInfo = { used: 'vector', provider: null, model: null, cached: false };
  let matchFailed = false;
  let matchUnavailable = false;
  const matcher = createLlmMatcher({
    apiKey: process.env.OPENAI_API_KEY,
    endpoint: process.env.OPENAI_BASE_URL,
    model:
      process.env.MATCH_MODEL
      || process.env.OPENAI_MODEL
      || process.env.TRANSLATE_MODEL
      || 'gpt-4o-mini',
    cacheDir: path.join(path.resolve(ROOT, opts.out), 'cache', 'match'),
  });
  const wantLlm = opts.match === 'llm' || (opts.match === 'auto' && matcher.enabled);

  let clusters = null;
  let llmGroups = null;
  if (wantLlm) {
    if (!matcher.enabled) {
      matchUnavailable = true;
      log('LLM 分组：缺少密钥，回退向量聚类');
    } else {
      const grouped = await matcher.group(candidateItems);
      if (grouped) {
        llmGroups = grouped;
        clusters = clustersFromGroups(candidateItems, grouped.groups, {
          cosine: (a, b) => cosine(a.vector, b.vector),
          entitiesOf,
        });
        matchInfo.used = 'llm';
        matchInfo.provider = matcher.name;
        matchInfo.model = matcher.name.replace(/^llm:/, '');
        matchInfo.cached = grouped.cached;
        log(`聚类完成：LLM 分组 ${grouped.groups.length} 组 → ${clusters.length} 个簇${grouped.cached ? '（缓存）' : ''}`);
      } else {
        matchFailed = true;
        log('LLM 分组失败（请求或格式不合法），回退向量聚类');
      }
    }
  }

  if (!clusters) {
    clusters = clusterItems(candidateItems, {
      cosine: (a, b) => cosine(a.vector, b.vector),
      entitiesOf,
    });
    log(`聚类完成：${clusters.length} 个簇`);
  }

  // ---------------------------------------------------------------- 簇级筛查（指标之前）
  const droppedClusters = new Set();
  const droppedItemIds = new Set();
  let softHits = 0;
  let hardHits = 0;
  for (const cluster of clusters) {
    const verdict = screenCluster(cluster.members);
    if (!verdict.hit) continue;
    if (verdict.severity === 'hard') {
      droppedClusters.add(cluster);
      for (const member of cluster.members) droppedItemIds.add(member.id);
      hardHits += 1;
      log(`筛查剔除一簇（hard）：${cluster.members[0]?.titleOriginal?.slice(0, 40)}…`);
    } else {
      softHits += 1;
      // soft 只记录，不剔除；是否发布交由运营者在规则稳定前人工调整规则。
    }
  }
  const softAlert = softHits > MAX_SOFT_HITS;
  if (softAlert) {
    log(`筛查告警：soft 命中 ${softHits} 簇，超过上限 ${MAX_SOFT_HITS}，规则可能过宽（仍照常发布，仅记录）`);
  }

  // 命中 hard 的簇必须从国家条目里真正移除，不能只从 keptClusters 里拿掉：
  // 否则被剔条目会在后面变成 consensusCount=1 的“独有新闻”，照样出现在页面上。
  // 移除后从候选池顺序回补，再截回每国样本上限。
  let removedByScreen = 0;
  for (const entry of perCountry) {
    const before = entry.items.length;
    entry.items = entry.items.filter((item) => !droppedItemIds.has(item.id));
    removedByScreen += before - entry.items.length;
    entry.items = entry.items.slice(0, opts.limit);
  }
  log(`筛查后回补：移除 ${removedByScreen} 条（${droppedClusters.size} 簇），每国样本截回 ${opts.limit} 条`);

  const allItems = perCountry.flatMap((entry) => entry.items);

  // 候选池参与筛查是为了让跨国的同一敏感事件按簇一起剔除；
  // 最终样本只保留每国前 N 条，因此共识与血缘必须按最终样本重算，避免“样本外条目”被计入。
  let keptClusters;
  if (matchInfo.used === 'llm' && llmGroups) {
    const finalIndex = new Map(allItems.map((item, index) => [item.id, index]));
    const finalGroups = [];
    for (const group of llmGroups.groups) {
      const mapped = [];
      for (const candidateIndex of group) {
        const item = candidateItems[candidateIndex];
        if (!item) continue;
        const index = finalIndex.get(item.id);
        if (index !== undefined) mapped.push(index);
      }
      if (mapped.length > 0) finalGroups.push(mapped);
    }
    keptClusters = clustersFromGroups(allItems, finalGroups, {
      cosine: (a, b) => cosine(a.vector, b.vector),
      entitiesOf,
    });
  } else {
    keptClusters = clusterItems(allItems, {
      cosine: (a, b) => cosine(a.vector, b.vector),
      entitiesOf,
    });
  }
  log(`最终样本 ${allItems.length} 条 → ${keptClusters.length} 个簇`);

  // ---------------------------------------------------------------- 历史（血缘与分位都用它）
  const historyPath = path.join(path.resolve(ROOT, opts.out), 'state', 'history.json');
  let history = { schemaVersion: 2, slots: [] };
  try {
    history = JSON.parse(await readFile(historyPath, 'utf8'));
    if (!Array.isArray(history.slots)) history = { schemaVersion: 2, slots: [] };
  } catch {
    // 首次运行没有历史：血缘全部当新事件，分位用固定阈值并标 provisional
  }

  // ---------------------------------------------------------------- 事件 id 与共识计数
  const validCountries = perCountry.filter((entry) => entry.items.length >= MIN_ITEMS_VALID);
  const validCodes = new Set(validCountries.map((entry) => entry.country.code));
  const denominator = validCodes.size >= DENOM_MIN ? validCodes.size : 0;

  for (const cluster of keptClusters) {
    const codes = [...new Set(cluster.members.map((member) => member.country))].filter((code) => validCodes.has(code));
    cluster.reportingCodes = codes;
  }

  // 跨时点血缘：对上的继承上一份的 eventId 与连续天数，对不上的算新事件。
  // 不这么做的话 eventId 是内容哈希，换个措辞就是新事件，连续天数永远是 1。
  const previousEvents = (history.slots[history.slots.length - 1]?.events) || [];
  const todayKey = shanghaiDate(new Date());
  const lineage = await assignEventLineage({
    clusters: keptClusters,
    previousEvents,
    embed: (texts) => embedder.embed(texts),
    // 注意：embed 的 cosine 吃数组，血缘模块按 {vector} 调用，必须包一层
    cosine: (a, b) => cosine(a.vector, b.vector),
    entitiesOf,
    today: todayKey,
    newId: () => `evt_${shortHash(`${todayKey}|${Math.random()}|${keptClusters.length}`).slice(0, 10)}`,
  });

  keptClusters.forEach((cluster, index) => {
    const assigned = lineage.byCluster.get(index);
    cluster.eventId = assigned.eventId;
    cluster.consecutiveDays = assigned.consecutiveDays;
    cluster.matchSim = assigned.matchSim;
    cluster.clusterId = `cl_${cluster.eventId.slice(4, 12)}`;
  });

  const matchedCount = keptClusters.filter((cluster) => cluster.matchSim !== null).length;
  log(`血缘：${matchedCount}/${keptClusters.length} 个簇接上上一份快照`);

  // members 是 clusterItems 内部复制出来的对象，不能用 includes 比对引用，按 id 建索引
  const clusterByItemId = new Map();
  for (const cluster of keptClusters) {
    for (const member of cluster.members) clusterByItemId.set(member.id, cluster);
  }

  for (const item of allItems) {
    const cluster = clusterByItemId.get(item.id) || null;
    item.cluster = cluster || null;
    item.eventId = cluster ? cluster.eventId : `evt_${shortHash(item.titleOriginal)}`;
    item.consensusCount = cluster ? cluster.reportingCodes.length : 1;
    item.consensusRatio = denominator ? Number((item.consensusCount / denominator).toFixed(3)) : null;
    item.consecutiveDays = cluster ? cluster.consecutiveDays : 1;
  }

  // 同国同事件只保留排名最靠前的一条：
  // displayItems 里存的是 eventId，若同国存在两条同 eventId 的条目，
  // 渲染层按 eventId 回查只能拿到其中一条，另一条会被当成"没有链接"。
  // 共识计数本来就按国家去重，删掉重复不影响统计。
  for (const entry of perCountry) {
    // 样本是否充足看抓取量，不看去重后剩几条——否则近重复多的国家会被误判为样本不足
    entry.itemsFetched = entry.items.length;
    const seenEvents = new Set();
    entry.items = entry.items.filter((item) => {
      if (seenEvents.has(item.eventId)) return false;
      seenEvents.add(item.eventId);
      return true;
    });
  }

  // 「本期未包含」提前算好：事件标题也要进翻译队列，否则徽标里会露出日文/英文原文。
  const silentResults = new Map();
  let suppressedClaims = 0;
  for (const entry of perCountry) {
    let silentEvent = null;
    if (denominator && (entry.itemsFetched ?? entry.items.length) >= MIN_ITEMS_FULL) {
      const result = pickSilentEvent({
        countryCode: entry.country.code,
        items: entry.items,
        clusters: keptClusters,
        tau: tauFor(denominator),
        entitiesOf,
        cosine,
      });
      silentEvent = result.event;
      suppressedClaims += result.suppressed.length;
    }
    silentResults.set(entry.country.code, silentEvent);
  }

  // ---------------------------------------------------------------- 翻译（≤ 展示项 + 共识标签）
  //
  // provider=auto 时按已有的密钥挑一个：有 DeepL 用 DeepL，有 OpenAI 兼容的就用兼容接口，
  // 都没有就退到 stub（不翻译，页面照出）。这样换供应商不用改工作流。
  const translator = createTranslator(resolveTranslatorOptions(opts.translate));
  log(`翻译：${translator.name}${translator.name === 'stub' ? '（未配置密钥，标题保留原文）' : ''}`);
  const consensusCandidate = keptClusters
    .filter(
      (cluster) =>
        cluster.reportingCodes.length >= Math.max(TAU_MIN, Math.ceil(0.6 * (denominator || 1))) &&
        cluster.cohesion >= COHESION_MIN,
    )
    .sort((a, b) => b.reportingCodes.length - a.reportingCodes.length)[0];

  const translateTargets = [];
  const priorityTranslateTargets = [];
  for (const entry of perCountry) {
    const pool = entry.itemsFetched >= MIN_ITEMS_FULL ? entry.items : [];
    const picked = [];
    const usedEvents = new Set();
    for (const item of pool) {
      // 一个事件最多占一个位置：否则同一事件的不同报道会把 5 条展示位挤满
      const key = item.eventId;
      if (usedEvents.has(key)) continue;
      usedEvents.add(key);
      picked.push(item);
      if (picked.length >= DISPLAY_ITEMS) break;
    }
    entry.displayItems = picked;
    for (const item of entry.displayItems) {
      if (DIRECT_ONLY_COUNTRIES.has(entry.country.code)) {
        // 只展示原标题，不送翻译；点击标题直达原文。
        item.titleDisplay = item.titleOriginal;
      } else {
        translateTargets.push(item);
      }
    }
  }

  // 多国同报的事件若没有任何展示项（例如只出现在各国第 4 条之后），
  // 总览里的事件标题就会退回日文/韩文原文。每簇补翻一条代表标题，
  // 保证首屏「多国同报」全部有中文；已有展示项入列的簇无需重复送翻。
  const translateTargetSet = new Set(translateTargets);
  const consensusEvents = new Map();
  for (const entry of perCountry) {
    if (DIRECT_ONLY_COUNTRIES.has(entry.country.code)) continue;
    for (const item of entry.items || []) {
      if (!item.eventId || (item.consensusCount || 0) < 2) continue;
      if (!consensusEvents.has(item.eventId)) consensusEvents.set(item.eventId, []);
      consensusEvents.get(item.eventId).push(item);
    }
  }
  let extraConsensusTranslations = 0;
  for (const members of consensusEvents.values()) {
    if (members.some((member) => translateTargetSet.has(member))) continue;
    const pick =
      members.find((member) => !/^zh/i.test(String(member.lang || '')) && member.titleOriginal) ||
      members.find((member) => member.titleOriginal);
    if (!pick || translateTargetSet.has(pick)) continue;
    priorityTranslateTargets.push(pick);
    translateTargetSet.add(pick);
    extraConsensusTranslations += 1;
  }
  if (extraConsensusTranslations > 0) {
    log(`多国同报补翻：${extraConsensusTranslations} 个不带展示项的事件簇补送代表标题`);
  }

  // 未包含徽标与本期共识标签也补翻；同一事件只送一次
  const silentTargetByEvent = new Map();
  for (const event of silentResults.values()) {
    if (!event || !event.label || event.labelZh) continue;
    if (silentTargetByEvent.has(event.eventId)) continue;
    const target = { titleOriginal: event.label, lang: event.lang || 'en', silentEvent: event };
    silentTargetByEvent.set(event.eventId, target);
    priorityTranslateTargets.push(target);
  }
  const consensusTarget = consensusCandidate
    ? {
        titleOriginal: consensusCandidate.label,
        lang: consensusCandidate.medoid?.lang || 'en',
      }
    : null;
  if (consensusTarget) priorityTranslateTargets.push(consensusTarget);

  // 总览/共识/未包含的标题排在最前面先翻，避免后面展示项多时被限流或中途失败连累首屏
  const translationTargets = [...priorityTranslateTargets, ...translateTargets];
  const translationResult =
    translationTargets.length > 0
      ? await translator.translate(translationTargets.map((item) => ({ text: item.titleOriginal, lang: item.lang })))
      : { texts: [], provider: translator.name, chars: 0 };

  translationTargets.forEach((item, index) => {
    const translated = translationResult.texts[index] || null;
    item.titleDisplay = translated || item.titleOriginal;
    if (item.silentEvent) item.silentEvent.labelZh = item.titleDisplay || item.titleOriginal;
  });

  if (translationResult.error) {
    const failedCount = translationResult.texts.filter((text) => !text).length;
    log(`翻译有失败：${translationResult.error}${failedCount ? `（${failedCount}/${translationTargets.length} 条保留原文）` : ''}`);
  }
  if (consensusTarget) {
    consensusCandidate.labelZh = consensusTarget.titleDisplay || consensusTarget.titleOriginal;
  }

  // 展示项定下来之后才解析链接：目标只有这几十条
  await resolveDisplayedLinks(perCountry, opts);

  // ---------------------------------------------------------------- 正文摘要（可选）
  //
  // 只对**已解析出真实域名**的展示项抓正文，抓完在内存里概括，正文不留存。
  // 没有密钥就整段跳过——不摘抄原文，也不编造概括。
  const summarizer = createSummarizer({
    apiKey: process.env.OPENAI_API_KEY,
    endpoint: process.env.OPENAI_BASE_URL,
    model: process.env.SUMMARY_MODEL || process.env.TRANSLATE_MODEL,
  });

  // 摘要状态先初始化：直达国与未还原链接的条目不会进入抓取环节，也要有可解释的分类。
  const summaryItems = [];
  for (const entry of perCountry) {
    const directOnly = DIRECT_ONLY_COUNTRIES.has(entry.country.code);
    for (const item of entry.displayItems || []) {
      summaryItems.push({ item, directOnly });
      if (directOnly) item.summaryStatus = 'skipped_direct';
      else if (!item.linkDecoded || !/^https?:\/\//.test(item.url || '')) item.summaryStatus = 'skipped_unresolved';
      else item.summaryStatus = null;
    }
  }

  if (summarizer) {
    // 只做"标题 + 直达链接"的国家不抓正文、不生成摘要。
    const displayed = perCountry
      .filter((entry) => !DIRECT_ONLY_COUNTRIES.has(entry.country.code))
      .flatMap((entry) => entry.displayItems || []);
    const summaries = await enrichArticles(displayed, { summarizer });
    for (const item of displayed) {
      const decoded = item.linkDecoded && /^https?:\/\//.test(item.url || '');
      const hit = decoded ? summaries.get(item.url) : null;
      if (hit?.summary) {
        item.summary = hit.summary;
        item.summaryProvider = hit.provider;
      }
      item.summaryStatus = hit?.status || (decoded ? 'no_result' : 'skipped_unresolved');
    }
  } else {
    log('正文摘要：未配置密钥，跳过（不摘抄原文）');
    for (const { item, directOnly } of summaryItems) {
      if (!directOnly && item.linkDecoded && !item.summaryStatus) item.summaryStatus = 'skipped_no_key';
    }
  }

  const summaryStatusCounts = {};
  let summaryEligible = 0;
  let summaryOk = 0;
  for (const { item, directOnly } of summaryItems) {
    const status = item.summaryStatus || (item.summary ? 'ok' : 'unknown');
    item.summaryStatus = status;
    summaryStatusCounts[status] = (summaryStatusCounts[status] || 0) + 1;
    if (!directOnly) {
      summaryEligible += 1;
      if (item.summary) summaryOk += 1;
    }
  }
  const summaryStats = {
    total: summaryItems.length,
    eligible: summaryEligible,
    ok: summaryOk,
    failed: Math.max(0, summaryEligible - summaryOk),
    byStatus: summaryStatusCounts,
  };
  if (summarizer) {
    const failedBreakdown = Object.entries(summaryStatusCounts)
      .filter(([status]) => status !== 'ok')
      .map(([status, count]) => `${status} ${count}`)
      .join('、');
    log(
      `正文摘要：${summaryStats.ok}/${summaryStats.eligible} 条取到概括` +
        (failedBreakdown ? `（未成功：${failedBreakdown}）` : ''),
    );
  }
  // ---------------------------------------------------------------- 议程偏移（§9.3）
  // 横向指标：某国主题分布 vs 其余国家留一平均。历史序列只用于把固定阈值换成该国自己的分位。
  const historyOf = (code) =>
    history.slots.map((slotEntry) => slotEntry.countries?.[code]?.jsd).filter((value) => Number.isFinite(value));

  const topicDists = perCountry
    .filter((entry) => (entry.itemsFetched ?? entry.items.length) >= MIN_ITEMS_TOPIC)
    .map((entry) => ({
      code: entry.country.code,
      distribution: countryTopicDistribution(
        topicModel,
        entry.items.map((item) => item.vector),
      ),
    }))
    .filter((entry) => entry.distribution);

  const offsets = new Map();
  for (const entry of topicDists) {
    // 该国各主题的条目数：用于判断"更关注 X"是否有足够支撑
    const topicCounts = {};
    for (const item of perCountry.find((candidate) => candidate.country.code === entry.code).items) {
      topicCounts[item.topic] = (topicCounts[item.topic] || 0) + 1;
    }

    const offset = computeAgendaOffset({
      code: entry.code,
      dists: topicDists,
      topics: topicModel.topicIds,
      zhName: topicModel.zhName,
      history: historyOf(entry.code),
      topicCounts,
    });
    if (offset) offsets.set(entry.code, offset);
  }
  log(`议程偏移：${offsets.size}/${topicDists.length} 国有结果（基线 ${topicDists.length} 国）`);

  // ---------------------------------------------------------------- 较上次突变（§10.4）
  //
  // 读的是**当前的 latest.json**，也就是上一次运行的产物。
  // 不能读 previous.json：那一份要等本轮写盘时由 latest 改名生成，
  // 此刻它还是上上次的（或根本不存在），拿它比会永远得 null。
  //
  // 时间点提前算：突变要判断「跟谁比」，同一 6 小时窗口内重跑（手动 dispatch）
  // 拿到的上一份快照 slot 与本次相同，eventId 会因重新聚类而全变，
  // setDistance 恒为 1——那种比较必须挡掉，否则每国都会挂上「突变」。
  const now = new Date();
  const slot = new Date(Math.floor(now.getTime() / (6 * 3600 * 1000)) * 6 * 3600 * 1000);
  const currentSlotKey = slot.toISOString();

  let previousSnapshot = null;
  try {
    previousSnapshot = JSON.parse(await readFile(path.resolve(ROOT, opts.out, 'latest.json'), 'utf8'));
  } catch {
    previousSnapshot = null;
  }

  // ---------------------------------------------------------------- 组装每国结果
  const outputCountries = perCountry.map((entry) => {
    const { country, items, feed } = entry;
    const ok = (entry.itemsFetched ?? items.length) >= MIN_ITEMS_VALID;
    const displayItems = entry.displayItems || [];
    const displayIds = displayItems.map((item) => item.eventId);
    const silentEvent = silentResults.get(country.code) || null;

    const directOnly = DIRECT_ONLY_COUNTRIES.has(country.code);
    return {
      code: country.code,
      name: country.name,
      region: country.region,
      directOnly,
      status: {
        ok,
        usedFallback: Boolean(feed.usedFallback),
        httpStatus: feed.httpStatus ?? null,
        latencyMs: feed.latencyMs ?? null,
        itemsFetched: entry.itemsFetched ?? items.length,
        itemsValid: items.length,
        stale: false,
        fetchedAt: new Date().toISOString(),
        consecutiveFailures: 0,
        error: feed.error || null,
      },
      items: items.map((item) => ({
        rank: item.rank,
        eventId: item.eventId,
        clusterId: item.cluster?.clusterId || null,
        titleOriginal: item.titleOriginal,
        titleDisplay: item.titleDisplay || item.titleOriginal,
        lang: item.lang,
        translation:
          item.titleDisplay && item.titleDisplay !== item.titleOriginal
            ? { provider: translationResult.provider, target: 'zh-CN', title: item.titleDisplay, reviewed: false }
            : null,
        publisher: item.publisher,
        url: item.url,
        googleUrl: item.googleUrl,
        linkDecoded: item.linkDecoded === true,
        publishedAt: item.publishedAt,
        publishedAtSource: item.publishedAt ? 'rss' : null,
        consensusCount: item.consensusCount,
        consensusRatio: item.consensusRatio,
        isUnique: item.consensusCount <= 1,
        consecutiveDays: item.consecutiveDays || 1,
        matchConfidence: item.cluster ? Number(item.cluster.cohesion.toFixed(3)) : null,
        topic: item.topic || null,
        topicConfidence: item.topicConfidence ?? null,
        summary: item.summary || null,
        summaryProvider: item.summary ? item.summaryProvider || null : null,
        summaryStatus: item.summaryStatus || null,
      })),
      displayItems: displayIds,
      silentEvent,
      agendaOffset: offsets.get(country.code) || null,
      suddenShift: computeSuddenShift({
        currentItems: items,
        previousSnapshot,
        code: country.code,
        topicIds: topicModel.topicIds,
        currentSlot: currentSlotKey,
      }),
    };
  });

  // 排序：region 顺序 → country.order
  // 注意：2026-12-16 起样本国从 15 增至 17（新增 CN / RU），分母与共识/未包含门槛随之变化。
  const regionOrder = ['asia', 'americas', 'europe', 'oceania', 'africa'];
  outputCountries.sort((a, b) => {
    const byRegion = regionOrder.indexOf(a.region) - regionOrder.indexOf(b.region);
    if (byRegion !== 0) return byRegion;
    const orderA = countries.find((c) => c.code === a.code)?.order ?? 99;
    const orderB = countries.find((c) => c.code === b.code)?.order ?? 99;
    return orderA - orderB;
  });

  const degradedReasons = [];
  for (const entry of perCountry) {
    // 用抓取量判定：去重后变少是正常的（同一事件多家报道），不代表样本不足
    if ((entry.itemsFetched ?? entry.items.length) < MIN_ITEMS_FULL) {
      degradedReasons.push(`${entry.country.code}:items_below_minimum`);
    }
  }
  if (embedder.name === 'stub' || embedder.name === 'tfidf') degradedReasons.push(`embed:${embedder.name}`);
  if (matchUnavailable) degradedReasons.push('match:llm-unavailable');
  if (matchFailed) degradedReasons.push('match:llm-failed');

  const snapshot = {
    schemaVersion: '1.0',
    algorithmVersion: ALGORITHM_VERSION,
    model: {
      name: embedder.name,
      revision: null,
      quantized: opts.embed === 'e5',
      match: { used: matchInfo.used, provider: matchInfo.provider, model: matchInfo.model, cached: matchInfo.cached },
    },
    generatedAt: now.toISOString(),
    slot: slot.toISOString(),
    timezone: 'Asia/Shanghai',
    stats: {
      countriesConfigured: perCountry.length,
      countriesValid: denominator,
      countriesFailed: perCountry.filter((entry) => entry.items.length === 0).length,
      itemsRaw,
      itemsAfterDedupe: allItems.length,
      clusters: keptClusters.length,
      degraded: degradedReasons.length > 0,
      degradedReasons,
      screening: {
        mode: SCREEN_MODE,
        softHits,
        hardHits,
        excludedClusters: droppedClusters.size,
        excludedItems: [...droppedClusters].reduce((sum, cluster) => sum + cluster.members.length, 0),
        softLimit: MAX_SOFT_HITS,
        softAlert,
      },
      silentSuppressed: suppressedClaims,
      denominator,
      summaries: summaryStats,
    },
    topConsensus: consensusCandidate
      ? {
          eventId: consensusCandidate.eventId,
          label: consensusCandidate.label,
          labelZh: consensusCandidate.labelZh || consensusCandidate.label,
          reportingCountries: consensusCandidate.reportingCodes.length,
          reportingCodes: consensusCandidate.reportingCodes,
          cohesion: Number(consensusCandidate.cohesion.toFixed(3)),
        }
      : null,
    countries: outputCountries,
  };

  // ---------------------------------------------------------------- 落盘
  const outDir = path.resolve(ROOT, opts.out);
  await mkdir(path.join(outDir, 'snapshots'), { recursive: true });

  // 首页三维地球的分档纹理与同源脚本/国界数据；复制到 data/assets/immersive/
  const html = renderHtml(snapshot, { previousSnapshot });
  const eventHtml = renderEventHtml(snapshot);
  // 首页只扫站方静态文案：外媒/中国源的标题、译文、摘要是外部内容，
  // 真实标题里出现"审查/封锁/沉默"不应让构建失败（D27 约束的是站方文案）。
  const banned = findBannedWordsInSnapshotHtml(html, snapshot, previousSnapshot);
  if (banned.length > 0) throw new Error(`渲染结果含禁用词：${banned.join('、')}`);

  const latestPath = path.join(outDir, 'latest.json');
  try {
    await rename(latestPath, path.join(outDir, 'previous.json'));
  } catch {
    // 首次运行没有 previous，正常
  }

  await writeFile(latestPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
  await writeFile(path.join(outDir, 'snapshots', `${slot.toISOString().replace(/[:.]/g, '')}.json`), `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
  await writeFile(path.join(outDir, 'index.html'), html, 'utf8');
  await publishHomeAssets(outDir);
  await writeFile(path.join(outDir, 'event.html'), eventHtml, 'utf8');

  // ---------------------------------------------------------------- 状态页与关于页
  //
  // 上一份状态要读回来：连续失败次数、最近成功时间、本月翻译字符数都是累积量，
  // 每次从零开始会让状态页永远显示"连续失败 1 次"，看不出真实故障。
  let previousStatus = null;
  try {
    previousStatus = JSON.parse(await readFile(path.join(outDir, 'status.json'), 'utf8'));
  } catch {
    previousStatus = null;
  }

  const status = buildStatus({
    perCountry,
    translator,
    embedder,
    screening: snapshot.stats.screening,
    previous: previousStatus,
    now,
  });

  const statusHtml = renderStatusHtml(status);
  const aboutHtml = renderAboutHtml({ snapshot, status, constants: { TAU_MIN } });

  for (const [name, body] of [
    ['status.html', statusHtml],
    ['about.html', aboutHtml],
  ]) {
    const bannedWords = findBannedWords(body);
    if (bannedWords.length > 0) throw new Error(`${name} 含禁用词：${bannedWords.join('、')}`);
  }

  await writeFile(path.join(outDir, 'status.json'), `${JSON.stringify(status, null, 2)}\n`, 'utf8');
  await writeFile(path.join(outDir, 'status.html'), statusHtml, 'utf8');
  await writeFile(path.join(outDir, 'about.html'), aboutHtml, 'utf8');
  // Cloudflare Pages 不会把 about.html 映射到 /about，用 _redirects 补上
  await writeFile(
    path.join(outDir, '_redirects'),
    ['/about /about.html 200', '/status /status.html 200', '/about/ /about.html 200', '/status/ /status.html 200', ''].join('\n'),
    'utf8',
  );
  // 个人低传播口径：不主动被搜索引擎收录，避免被广泛传播。
  await writeFile(path.join(outDir, 'robots.txt'), 'User-agent: *\nDisallow: /\n', 'utf8');
  // 同源静态资源的缓存策略：HTML 每次校验，纹理长缓存，脚本/国界日缓存。
  await writeFile(
    path.join(outDir, '_headers'),
    [
      '/*',
      '  X-Content-Type-Options: nosniff',
      '  Referrer-Policy: strict-origin-when-cross-origin',
      '  X-Frame-Options: SAMEORIGIN',
      '  X-Robots-Tag: noindex, nofollow',
      '',
      '/*.html',
      '  Cache-Control: public, max-age=0, must-revalidate',
      '',
      '/assets/immersive/textures/*',
      '  Cache-Control: public, max-age=604800, stale-while-revalidate=86400',
      '',
      '/assets/immersive/*',
      '  Cache-Control: public, max-age=86400',
      '',
    ].join('\n'),
    'utf8',
  );

  log(`状态：${status.overall}（${status.countries.filter((entry) => entry.ok).length}/${status.countries.length} 正常）`);

  // 历史：只留各国的 JSD 与档位。它唯一的作用是把固定阈值换成该国自己的分位（§9.4），
  // 所以不需要存标题或向量——存了会让仓库每天涨几百 KB，换不来任何东西。
  const slotKey = slot.toISOString();
  const countriesHistory = {};
  for (const [code, offset] of offsets) {
    countriesHistory[code] = { jsd: offset.value, band: offset.band };
  }
  const slots = (history.slots || []).filter((entry) => entry.slot !== slotKey);
  // 只存「两国以上在报」的事件：实测全部 160 个事件 22.7 KB，只留多国事件 4.1 KB，
  // 14 份差一个量级，而单国事件本来也不构成共识。代价是单国事件不累计连续天数。
  const historyEvents = lineage.events.filter((event) => event.countries.length >= 2);
  slots.push({ slot: slotKey, countries: countriesHistory, events: historyEvents });
  slots.sort((a, b) => String(a.slot).localeCompare(String(b.slot)));

  const trimmed = { schemaVersion: 2, updatedAt: new Date().toISOString(), slots: slots.slice(-RETENTION_SLOTS) };
  await mkdir(path.join(outDir, 'state'), { recursive: true });
  await writeFile(historyPath, `${JSON.stringify(trimmed, null, 2)}\n`, 'utf8');

  log('');
  log(`有效国家 ${denominator}/${countries.length}，簇 ${keptClusters.length} 个，剔除 ${droppedClusters.size} 个`);
  log(`议程偏移 ${offsets.size} 国，历史 ${trimmed.slots.length}/${RETENTION_SLOTS} 份`);
  log(`已写出 ${path.relative(ROOT, outDir)}（latest.json / index.html / event.html）`);
  if (!consensusCandidate) log('（本次没有达到门槛的共识事件，区块不渲染）');
}

main().catch((error) => {
  console.error('运行失败：', error);
  process.exit(1);
});