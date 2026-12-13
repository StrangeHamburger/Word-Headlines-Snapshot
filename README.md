# 世界头条切片 · World Headlines Snapshot

每 12 小时抓一次 15 个国家的 Google News Top Stories 样本，自动算出**共识、本期未包含、议程偏移、时间变化**四类标记，渲染成一个静态页。

- 产品与算法设计：[`docs/02-detailed-design.md`](docs/02-detailed-design.md)
- 可行性与风险：[`docs/01-feasibility-review.md`](docs/01-feasibility-review.md)

**当前状态：数据管线全线打通、每天自动出两张快照；栏目式 + 可交互地球的新页面已接入生产渲染。**

| 环节 | 状态 |
|---|---|
| 采集 15 国 RSS（含不足重试） | ✅ |
| 解析 / 去重（同国 + 同事件） | ✅ |
| 向量化（e5-base q8，768 维） | ✅ |
| 跨语言聚类（领导者聚类，跨文字单独定阈） | ⚠️ 同文字 P=0.955 / R=0.512；跨文字 P=0.929 / R=0.722 |
| LLM 直接分组（可选，配 key 即用） | ✅ 一次请求；失败自动回退向量 |
| 内容筛查（簇级，默认 review） | ✅ `hard` 整簇剔除，`soft` 只记录 |
| 共识计数 | ✅ |
| 本期未包含（带诚实性守卫） | ✅ 真实数据上撤销过假指控；**日韩不出标记**（跨文字不可判） |
| 议程偏移（主题分布 JSD） | ✅ |
| 时间变化（事件血缘 + 较上次突变） | ✅ 突变徽标已上页；**连续天数待历史积累** |
| 链接解析（batchexecute 逐条） | ✅ 45/45 展示项（100%，目标 ≥95%；12-10 快照曾 42/45） |
| 翻译（DeepL / OpenAI 兼容 / Workers AI） | ✅ 代码就绪，**未配密钥** |
| 状态页 / 关于页 | ✅ |
| 生产渲染（栏目式 + 可交互地球） | ✅ 已接入 |
| 事件档案页（同一事件各国怎么报） | ✅ |
| 页面元信息（og / favicon / theme-color） | ✅ |
| 定时任务 + 自动提交 | ✅ 每天 06:00 / 16:00 UTC |
| 部署（Cloudflare Pages + 自定义域名） | ⬜ 未做 |
| 阈值校准 | ⚠️ 拉丁 201 对 + 日韩 78 对完成；召回仍未达 0.70 |

---

## 页面

### 1. 生产页面：`data/index.html`（栏目式 + 可交互地球）

CI 每 12 小时生成一次，就是现在真正会发布的东西：

- 左半屏一颗**可拖动的地球**：陆地由内联 1° 掩膜点阵绘制，明暗按真实太阳位置算（此刻哪半边是白天就是亮的）
- **悬停某个国家**（地球上的光点，或右侧国家模块）→ 地球把它转到正面；点击光点直接切到该地区并定位到那一国
- 顶部地区标签切换，一屏一地区，**不滚长页**；背景世界地图随地区平移缩放
- 每国 3 条标题：**标题进站内事件档案**，来源单独外链（D25：解不出真实域名就只显示来源名、不给链接）
- 国家块底部：`本期未包含`、`议程偏移`；整块压暗表示这次没取到数
- 共识事件挂在球下方，仅当达标时出现（`reportingCountries ≥ max(6, ceil(0.6×有效国数))` 且凝聚力达标），**不带链接**（D18）
- 另生成 `event.html`（见下）、`status.html`（数据健康）与 `about.html`（方法与免责）

约 60 KB，**0 个外部请求**：样式、脚本、陆地掩膜全部内联。没有脚本时面板回到正常流、五个地区依次排开，内容仍然读得完。

### 2. 事件档案：`data/event.html`

同一件事在各国被报道时的原始标题与来源，按 `?e=<eventId>` 查表；没报这件事的有效样本国单独列出（"样本里没有出现"不等于"没报道"）。不做「每事件一页」——一次快照一百多个簇，每天两百多个文件，仓库会被撑爆。

### 3. 设计稿：`docs/mockup-f.html`

`src/scripts/mockup-f.mjs` 是设计阶段的原型，产出留在 `docs/` 供对照：

```bash
node src/scripts/mockup-f.mjs      # → docs/mockup-f.html
```

**生产版本的移植在 `src/lib/render.mjs`，两边不再自动同步 —— 改页面请改 `render.mjs`。**

历史稿保留在 `docs/mockup-a.html` ~ `docs/mockup-e.html`，可按需对照。

---

## 跑起来

```bash
npm install                      # 只为 @huggingface/transformers（模型首次约 120 MB）
node src/run.mjs --embed e5      # 生产：联网抓取 → 生成 data/
```

常用参数：

```bash
--from-raw <raw.json>   复现任意一次抓取结果，不需要网络
--fixture <dir>         用本地 XML 样例（离线自测）
--offline               不联网、不解析链接
--embed stub|tfidf|e5   向量化方式（stub 只用于管线自检，不能做跨语言）
--translate auto|stub|deepl|openai|workers-ai
--out <dir>             输出目录，默认 data
```

大陆本地跑要注意：Node 的 fetch 默认不读 `HTTP(S)_PROXY`，挂 VPN 仍 `fetch failed` 时让它走 TUN 模式，或 Node ≥ 24 设 `NODE_USE_ENV_PROXY=1`。模型可从镜像下载：`HF_ENDPOINT=https://hf-mirror.com`。

### 翻译

`--translate auto`（默认）按已配置的密钥挑：DeepL > OpenAI 兼容 > 不翻译。没有密钥时静默降级到 stub，**页面照常发布**——翻译失败绝不阻塞发布。

OpenAI 兼容一条路径覆盖 DeepSeek / 通义 / 智谱 / 硅基流动 / OpenAI：

```
OPENAI_API_KEY=sk-xxx
OPENAI_BASE_URL=https://api.deepseek.com/v1     # 或其它兼容端点
TRANSLATE_MODEL=deepseek-chat
```

配在 GitHub 里就是 Settings → Secrets/Variables。不配也能跑，只是标题保留原文。

---

## 自测

```bash
npm test                                     # 152 个单元测试，不需要网络
node --test tests/unit/*.test.mjs            # 同上，某些沙箱里 --test 目录会失败
node src/run.mjs --fixture tests/fixtures/feeds --offline   # 离线跑通整条管线
```

---

## 内容筛查（面向大陆发布）

发布前检查敏感话题，按**事件簇**处理，`hard` 与 `soft` 两条路的待遇不同：

- **`hard` 命中：整簇剔除**，自动执行、不经人工；剔除后从 rank 16 起回补，保持每国样本 15 条
- **`soft` 命中：只记录、不剔除**，页面照常发布，命中数写进 `status.json` 与状态页

设计 §19.1 原本要求「`review` 模式有命中就不发布、等人工确认」——这一条**尚未实现**，当前的 review 是「记录并发布」。改不改要单独决定：真按文档执行，任何一次 soft 命中都会让定时快照停摆。记录见 §23.12。

```bash
node src/scripts/screen-preview.mjs --check   # 先看规则清单，确认没有乱写的 hard 规则
node src/scripts/screen-preview.mjs           # 对最近一次抓取做预检
```

### 三条不能违反的规则

1. **按事件簇剔除，不按条。** 只剔某国那一条，页面就会显示"这件事 12 国在报、该国没报"，而该国其实报了——产品自己造一条错误指控。这是唯一能真正毁掉可信度的错误。
2. **剔除发生在指标计算之前**，并从 rank 16 起回补，保持每国样本 15 条。
3. **`hard` 规则必须少而准。** 它会被自动剔除、不经人工；误杀直接改变共识数字。

规则写 `src/config/sensitive.json`（通用）与 `src/config/sensitive.local.json`（地域性，**已 gitignore**，仓库不放具体词条清单）。

**筛查不解决备案。** 它降低的是内容级与传播侧风险；备案审的是"境外新闻聚合"这个站点性质。别在对外材料里暗示"筛过就等于合规"。

---

## 可选：用 LLM 直接分组（配 key 即用）

向量聚类的短板是“同一政治故事的不同侧面”和“同一事件”分不开。配一个 OpenAI 兼容的
密钥后，整份标题会交给 LLM 分组——**每次快照只发一次请求**，不逐对判定。

```bash
export OPENAI_API_KEY=sk-...
export OPENAI_BASE_URL=https://api.deepseek.com/v1   # 可选，默认 OpenAI
export MATCH_MODEL=deepseek-chat                     # 可选，默认取 TRANSLATE_MODEL
node src/run.mjs --embed e5 --match auto             # auto: 有 key 就用，没 key 用向量
```

规则：

- 只负责“谁和谁同组”；凝聚力、代表性标题仍按向量算。
- 输出必须覆盖每个编号且不重复，不合法重试一次；仍失败就**回退向量聚类**，发布不中断。
- 按“模型 + 提示词版本 + 全部标题”哈希缓存：同一份输入只请求一次，重跑快照结果不变。
- 用了哪条路径写进 `latest.json` 的 `model.match`（`used` / `provider` / `cached`），
  失败时进 `stats.degradedReasons`（`match:llm-failed` / `match:llm-unavailable`）。
- 成本：200 条标题约 6k 输入 token、1k 输出，一天两次约每月几美分到几十美分。

**尚未验证**：这份实现只用 mock 测过接线与回退，还没有用真实 key 跑过人工审计。
配好 key 后先跑一轮，把 LLM 分出来的簇拿 20–30 条人工核对，再决定是否把 `--match auto`
留在生产。默认行为不变（没有 key 就是现在的向量聚类）。

## 校准（两轮完成，召回未达标）

用 **201 对拉丁语种 + 78 对日韩↔拉丁**人工标注校准。先按 `data/latest.json` 重新聚类，
再看标注对是否真的同簇——线上是领导者聚类，"跟代表像不像"是逐对分数看不到的一关。
报告在 `docs/calibration.md`（含 §2c 跨文字）与 `docs/cjk-calibration.md`。

| 配置 | 同文字 P/R | 跨文字 P/R |
|---|---|---|
| e5-base + 纯余弦 @0.83（拉丁） | 0.955 / 0.512 | — |
| **跨文字单独 @0.80（当前）** | — | **0.929 / 0.722** |
| 合并（279 对） | **0.944 / 0.576** | |

精确率全部 ≥ 0.90，代价是拉丁召回比上一版低 7 点——这是关掉补挂换来的。补挂原本为拉丁
召回加 5–7 点，但跨文字合并会让拉丁单例被顺带拉进簇，精确率掉到 0.865。宁可漏，不可错。

三处由标注推翻的旧结论（证据见 `docs/clustering-experiments.md`）：

- **实体/数字加权把排序做反了**。密尔沃基枪击四条跨语言报道余弦 0.91+，却因各自命中
  不同实体（`United States` vs `Milwaukee`）被压到 sim≈0.78 全部漏掉；反过来"同一人物、
  不同事件"因实体全中被抬过阈值。
- **重排不是"更准"**。21 对探针上它几乎完全可分，换成 78 对人工标签后全面弱于余弦：
  重排 ≥0.01 是 P=0.818 / R=0.500，余弦 0.80 是 0.929 / 0.722。探针的负例是模型已经
  排除的样本，必然显得可分。
- **q8 模型对批内组成敏感**。同一标题在不同批里的向量余弦约 0.991，落到一对标题上
  可差 0.02–0.03，足以跨过阈值（KR 密尔沃基枪击：整库 0.8388 / 单独成对 0.8197）。
  校准脚本现在按快照顺序嵌入，与生产一致。

第二轮 44 对审计（2026-12-14）：当前跨文字合并的 28 对里 **26 对是同事件（P=0.929）**；
余弦低于 0.80、重排觉得像的 30 对，人工看下来**没有一对是同事件**——降阈值只会加误合并。

**为什么日韩不出「未包含」**：这个标记等于公开说"某国没报"。守卫要成立，前提是"报了"
能被认出来；但 18 个已确认的同事件对里 4 个低于守卫阈值 0.78，而无关日韩标题也能到
0.74–0.77——区间完全重叠。当前模型给不出证据，就不指控。

**仍未解决**：日韩候选是按"top-3 近邻"抽的，真实分布下还有多少同事件对没进候选未测量；
日韩之间（ja↔ko）没有标注；拉丁召回 0.512 低于 0.70，要靠补标注或换模型。

```
node src/scripts/make-pairs.mjs     # 生成约 300 对跨语言候选
# 人工标注 label 列：1=同一件事，0=不同事件，拿不准留空
node src/scripts/calibrate.mjs      # 同文字 + 跨文字两套阈值曲线
```

**达标标准：精确率 ≥ 0.90、召回率 ≥ 0.70。** 达不到脚本会直接 FAIL 并给出处置顺序——不要自己放宽，错标"某国漏报"的代价远大于漏标。

早先 12 对试跑（T=0.80 时 P=0.6；T=0.92 时 P=1.0 / R=0.33）已由上面的 201 对结论取代：瓶颈在模型与标注口径，不在阈值。

---

## 目录

```
src/
  assets/landmask.json     1° 陆地掩膜（360×180 位，10.5 KB base64，公有领域数据）
  config/feeds.json        15 国 + 5 备用
  config/topics.json       11 主题 × 80 条英文锚点
  config/entities.json     实体别名表（共用专名的强证据）
  config/sensitive.json    筛查规则模板
  lib/rss.mjs              RSS 解析 + 链接分类/解码
  lib/screen.mjs           内容筛查引擎
  lib/embed.mjs            向量化（e5 / tfidf / stub）
  lib/cluster.mjs          领导者聚类 + 打分门槛
  lib/silent.mjs           本期未包含的诚实性守卫
  lib/topics.mjs           主题分类
  lib/offset.mjs           议程偏移（JSD 分档）
  lib/lineage.mjs          跨时点事件血缘（连续天数）
  lib/shift.mjs            较上次突变
  lib/translate.mjs        翻译 provider
  lib/links-new.mjs        Google 链接还原
  lib/render.mjs           生产渲染（栏目式 + 地球 + 事件档案）
  lib/site.mjs             站点名 / favicon / og 元信息
  lib/status.mjs           状态页数据与渲染
  lib/about.mjs            关于页
  run.mjs                  主流程
  scripts/
    probe-feeds.mjs        探针
    make-pairs.mjs         生成标注候选
    calibrate.mjs          阈值校准
    screen-preview.mjs     筛查预检
    diag-sim.mjs           逐对打印相似度与门槛判定
    build-landmask.mjs     由 Natural Earth 边界生成陆地掩膜
    mockup-f.mjs           新前端设计稿生成器
tests/unit/                152 个测试
data/                      产物（latest/previous/index.html/event.html/status/about/state/history）
docs/                      设计文档、可行性评审、设计稿
```

---

## 注意

- `tests/fixtures/feeds/*.xml` 是**假数据**，域名全是 `*.example.com`，只用于离线自测。
- `data/latest.json`、`data/previous.json`、`data/index.html`、`data/event.html`、`data/status.json`、`data/state/history.json`、`data/about.html` 是**产品本身**，必须入库。
- `data/state/history.json` 存的是跨时点血缘，**丢了就要重新攒连续天数**，不要当缓存清掉。
- `docs/mockup-*.html` 是设计稿，不参与发布。
- **VPN 只解决"你能不能跑"，不解决"用户能不能打开"。** 产品按内容自包含设计，不能把"用户自备 VPN"写进前提——能挂 VPN 的人，恰好是最不需要这个产品的人。
- 面向大陆用户的两个前置事实尚未确认：**备案能否通过**、**自定义域名在大陆的实际可达性**。这两项不是代码能解决的，见设计 §23.4。