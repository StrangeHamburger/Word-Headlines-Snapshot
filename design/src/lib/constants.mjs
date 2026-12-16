/**
 * 全局阈值常量表 —— 唯一出处。
 *
 * 设计文档 §5.8 与 §8.3 规定：这些值禁止在别处就地写字面量。
 * 改任一值都必须升 ALGORITHM_VERSION，否则历史快照的偏移分位与连续天数会静默失真。
 *
 * 当前状态：2026-12-14 用 279 对人工标注校准（e5-base + 纯余弦）。
 * 同文字 T_MATCH=0.83 → P=0.955/R=0.512；跨文字 T_MATCH_CJK=0.80 → P=0.929/R=0.722。
 * 补挂关闭，跨文字「未包含」关闭。精确率优先（宁可漏，不可错）。
 * bge-m3 在标签集上召回更高，但真实合并集审计下来精确率约 0.5，已否决（见 docs/clustering-experiments.md §3.4）。
 */
 
export const ALGORITHM_VERSION = '1.0.0-dev.6';

// ---------------------------------------------------------------- 样本与分母

/** 进入共识分母的最低条数。低于此值该国半失效。 */
export const MIN_ITEMS_VALID = 10;

/** 有效国家数下限。低于此值关闭"未包含"标记。 */
export const DENOM_MIN = 10;

/** 计算主题分布的最低条数（议程偏移）。 */
export const MIN_ITEMS_TOPIC = 12;

/** 输出"未包含"的最低条数。 */
export const MIN_ITEMS_FULL = 12;

/** 每国抓取的目标条数。 */
export const LIMIT_PER_COUNTRY = 15;

/** 抓取时每国多留的候选条数，供簇级筛查剔除后回补（§7.6.2）。 */
export const CANDIDATE_POOL_EXTRA = 10;

/** 每国展示条数。 */
export const DISPLAY_ITEMS = 3;

/**
 * 只做"原标题 + 直达原文链接"的国家：不机翻、不抓正文、不生成摘要，
 * 首页点击标题直接跳转已还原的真实原文地址（仍遵守 linkDecoded 守卫）。
 * 中国源按低传播、低风险口径处理。
 */
export const DIRECT_ONLY_COUNTRIES = new Set(['CN']);

// ---------------------------------------------------------------- 聚类

/**
 * 生产向量模型。换模型必须同时重跑校准并升 ALGORITHM_VERSION：
 * 不同模型的余弦分布不可比，阈值必须重新标定。
 *
 * 2026-12-14 试过 bge-m3：在 279 对标签上召回 0.780（e5 是 0.512），但把它实际合并的
 * 57 对跨文字拿去人工审计，25 对新增里只有 6 对同事件，精确率约 0.5。标签集没有覆盖
 * 新模型的合并集，只看标签会高估精确率。**不换**，详见 docs/clustering-experiments.md §3.4。
 */
export const EMBED_MODEL = 'Xenova/multilingual-e5-base';

/** 已知模型的向量维度，仅用于日志与自检。 */
export const EMBED_DIM = {
  'Xenova/multilingual-e5-small': 384,
  'Xenova/multilingual-e5-base': 768,
  'Xenova/multilingual-e5-large': 1024,
  'Xenova/bge-m3': 1024,
};

/**
 * 文本前缀。e5 训练时要求 `query: `；bge-m3 不需要前缀（加了反而掉点）。
 * 换模型时必须一起确认，否则向量分布会悄悄变。
 */
export function embedPrefixFor(model) {
  return /e5/i.test(model) ? 'query: ' : '';
}

/**
 * 向量化的批大小。
 *
 * 必须是 1。q8 模型的均值池化没有正确屏蔽 padding，同一标题的向量会随批内
 * **最长那条**变化：实测同一句在与长标题同批时余弦 0.9925，足以让贴线的对子翻转。
 * 批大小 1 时每条标题独立计算，结果与"这一批里还有谁"无关——
 * 否则增删一条无关新闻会悄悄改变其他条目的聚类归属。
 * 代价很小：250 条标题逐条推理约 3 秒，与批量 16 相差不到 1 秒。
 */
export const EMBED_BATCH_SIZE = 1;

/**
 * 配对分数的取法。
 *
 *   cosine   直接用余弦（当前生产值）
 *   weighted 0.78·cos + 0.14·entity + 0.08·number
 *
 * 2026-12-13 的 201 对人工标注证明加权版排序是反的：密尔沃基枪击的四条跨语言报道
 * 余弦 0.91+，但因各自命中不同实体被压到 sim≈0.78 而漏掉；反过来"同一人物、不同事件"
 * 的对子因为实体全中而被抬到 0.86。加权版保留只为复现历史结果。
 */
export const SIM_MODE = 'cosine';

/**
 * 领导者聚类后是否补挂一遍单例。
 *
 * 第一遍只跟簇代表比；跨国报道常各写过场人物，导致两条彼此很像却都不像代表。
 * 补挂让未入簇的单例再与簇内任一成员比一次——只放开一跳，防止单链那种巨簇。
 *
 * 2026-12-14 关闭。加入跨文字标注后实测：跨文字合进来的日韩条目会把只有两条的
 * 拉丁簇变成补挂目标，拉丁单例被顺带拉进去，拉丁精确率 0.926 → 0.865。
 * 补挂本来是为拉丁召回加的（+7 点），现在与跨文字判定耦合，代价大于收益。
 * 实现保留，便于对照与回滚。
 */
export const STAR_SECOND_PASS = false;

/**
 * 事件合并阈值。
 * 2026-12-14 用 279 对人工标注校准（e5-base + 纯余弦）：
 * 簇级精确率 0.955、召回率 0.512。规则是"精确率 ≥0.90 的前提下取 F1 最高"。
 * 校准命令：node src/scripts/calibrate.mjs
 */
export const T_MATCH = 0.83;

/**
 * 跨文字（CJK ↔ 拉丁/西里尔等）的事件合并阈值。
 *
 * e5 对跨文字对的余弦被系统性压低：78 对人工标注里 18 个正例落在 0.756–0.861，
 * 而拉丁语种正例普遍在 0.85 以上。用 0.83 去卡会漏掉 13/18（召回 0.278）。
 * 0.80 是实测最优点：精确率 0.929、召回 0.722；再降到 0.78 精确率掉到 0.560。
 *
 * 校准数据：docs/cjk-calibration.md。判定标准与 T_MATCH 相同（精确率优先）。
 */
export const T_MATCH_CJK = 0.8;

/**
 * 跨文字且一方为中文（zh）或俄语（ru）的事件合并阈值。
 *
 * 2026-12-16 用 100 对中俄↔其他语言人工标注（14 正 / 86 负）单独标定：
 * 逐对余弦 @0.80 精确率只有 0.382（13 TP / 21 FP），主要为同一 G20 主题的不同事件；
 * @0.84 精确率 1.000、召回率 0.571（簇级 1.000 / 0.357）。
 * 因此对涉及 zh/ru 的跨文字对单独提高门槛，不改动已验证的日韩↔拉丁 0.80。
 * 样本量仍小，后续有更多标注再重跑校准。
 */
export const T_MATCH_ZH_RU = 0.84;

/**
 * 「未包含」守卫阈值（§10.5）。
 *
 * 故意低于 T_MATCH：守卫误判"本国已报道"只是少一个标记，
 * 误判"本国没报道"是对一个国家的公开指控——两边的代价不对称。
 * 因此守卫不能直接复用合并阈值。当前 SIM_MODE=cosine，此值即余弦下限。
 */
export const GUARD_T_MATCH = 0.78;

/**
 * 跨文字比较是否允许输出「未包含」。
 *
 * 2026-12-14 关闭。守卫要能说"本国没报"，前提是"报了"能被认出来；
 * 但跨文字余弦做不到：18 个人工确认的同事件对里 4 个低于守卫阈值 0.78，
 * 而无关的日韩标题与拉丁事件余弦也能到 0.74–0.77——区间完全重叠。
 * 打开就意味着有一定概率公开指控某国漏报一件它其实报了的新闻。
 * 代价是日韩国家基本不再出现「未包含」标记；这是当前模型下唯一诚实的处理。
 */
export const SILENT_ALLOW_CROSS_SCRIPT = false;


// 以下三个门槛只在 SIM_MODE='weighted' 时参与判定。生产已改用纯余弦，
// 它们保留是为了能用 --sim weighted 复现历史报告。

/** 高余弦直接放行。 */
export const GATE_COS = 0.86;

/** 共享实体比例达到此值直接放行。 */
export const GATE_ENTITY = 0.5;

/** 共享（非年份）数字比例达到此值直接放行。 */
export const GATE_NUMBER = 0.5;

/** 预筛门槛：余弦低于此值且实体也不重合时直接跳过该对，省算力。 */
export const PREFILTER_COS = 0.55;

/**
 * 实体放行所需的最低余弦。
 * 光"都出现 Trump"不能作为匹配依据——2026-10-28 实测：两条无关的特朗普新闻
 * 余弦可达 0.83，仅靠共享实体就会合并。
 */
export const GATE_ENTITY_COS = 0.8;

/**
 * 数字放行所需的最少共享"有效数字"个数。
 * 单个数字必然是噪声："30 死"与"判刑 30 年"曾因共享一个 30 被合并。
 * 两个以上不重复的数字同时吻合才具备区分度。
 */
export const GATE_NUMBER_MIN_SHARED = 2;

/** 簇凝聚力下限。低于此值的簇不输出"未包含"，共识计数标低置信。 */
export const COHESION_MIN = 0.72;

/** 簇内至少这么多个国家才参与共识展示。 */
export const MIN_CLUSTER_COUNTRIES = 2;

// ---------------------------------------------------------------- 未包含

/** tau = max(TAU_MIN, ceil(TAU_RATIO × denominator)) */
export const TAU_RATIO = 0.4;
export const TAU_MIN = 6;

// ---------------------------------------------------------------- 跨快照

/** 与历史簇继承所需的相似度。 */
export const LINEAGE_SIM = 0.85;

/** 与历史簇继承所需的国家集合 Jaccard 下限。 */
export const LINEAGE_JACCARD = 0.5;

/** "较上次突变"的事件集合差异门槛。 */
export const SHIFT_SET = 0.7;

/** "较上次突变"的主题分布差异门槛。 */
export const SHIFT_TOPIC = 0.12;

/** 偏移分档地板。 */
export const OFFSET_T1 = 0.05;
export const OFFSET_T2 = 0.12;

/** 显示"连续 N 天"所需天数。 */
export const CONSECUTIVE_TAG = 3;

/** state/history.json 保留的 slot 数（7 天 × 2 次/天）。 */
export const RETENTION_SLOTS = 14;

// ---------------------------------------------------------------- 内容筛查

/** 单次运行 soft 命中数上限，超出告警"规则可能过宽"。 */
export const MAX_SOFT_HITS = 5;

/**
 * 内容筛查模式：`record` = soft 只记录并照常发布，hard 自动整簇剔除。
 *
 * 2026-12-15 撤销了原设计里的 `review` 阻断语义：定时任务无人值守，soft 命中
 * 在真实数据里几乎每轮都有，等人工确认会让快照停更。历史上 `review` / `auto`
 * 两个环境变量值仍然被接受，但都归一为 `record`；尤其 `auto` 以前会误把 soft
 * 命中的整簇剔除（与文档相反），已删除该分支。
 */
export const SCREEN_MODE = 'record';

/** 计算 tau：未包含所需的最小在报国家数。 */
export function tauFor(denominator) {
  return Math.max(TAU_MIN, Math.ceil(TAU_RATIO * denominator));
}
/** 对外联系邮箱（关于页、版权请求、抓取 UA 用）。 */
export const CONTACT_EMAIL = 'qqstrangehamburger@gmail.com';

/** 对外联系地址（mailto 链接）。 */
export const CONTACT_URL = `mailto:${CONTACT_EMAIL}`;

/** 抓取与正文摘要请求使用的 User-Agent，带真实联系方式。 */
export const USER_AGENT = `WorldHeadlinesSnapshot/1.0 (+https://github.com/StrangeHamburger/Word-Headlines-Snapshot; ${CONTACT_EMAIL})`;