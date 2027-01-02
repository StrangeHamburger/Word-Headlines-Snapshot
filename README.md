# 世界头条切片 · World Headlines Snapshot

**线上地址：** [word-headlines-snapshot.1816414891.workers.dev](https://word-headlines-snapshot.1816414891.workers.dev/)

同一件事，在不同国家的头条里怎么写？世界头条切片每天两次采集 17 个国家的 Google News Top Stories 样本。点开一条多国同报的新闻，可以并排看两国标题、核对原文，也可以回看上一期的选题。

[事件档案](https://word-headlines-snapshot.1816414891.workers.dev/event.html) · [关于本站](https://word-headlines-snapshot.1816414891.workers.dev/about) · [数据状态](https://word-headlines-snapshot.1816414891.workers.dev/status)

## 项目进度

[产品与算法设计](docs/02-detailed-design.md) · [可行性与风险](docs/01-feasibility-review.md)

| 环节 | 状态 |
|---|---|
| 采集 17 国 RSS（含不足重试） | ✅ |
| 解析 / 去重（同国 + 同事件） | ✅ |
| 向量化（e5-base q8，768 维） | ✅ |
| 跨语言聚类（领导者聚类，跨文字单独定阈） | ⚠️ 同文字 P=0.955 / R=0.512；跨文字 P=0.929 / R=0.722 |
| LLM 直接分组（可选，配 key 即用） | ✅ 一次请求；失败自动回退向量；首次人工审计 **14/14 多国簇正确**（2026-12-16，`docs/llm-audit-2026-12-16.json`）；样本仍小，继续累计 |
| 内容筛查（簇级，默认 record） | ✅ `hard` 自动整簇剔除，`soft` 只记录并发布；超出上限在状态页告警 |
| 共识计数 | ✅ |
| 本期未包含（带诚实性守卫） | ✅ 真实数据上撤销过假指控；**日韩不出标记**（跨文字不可判） |
| 议程偏移（主题分布 JSD） | ✅ |
| 时间变化（事件血缘 + 较上次突变） | ✅ 突变徽标已上页；**连续天数待历史积累** |
| 链接解析（batchexecute 逐条） | ✅ 45/45 展示项（100%，目标 ≥95%；12-10 快照曾 42/45） |
| 翻译（DeepL / OpenAI 兼容 / Workers AI） | ✅ 代码就绪；已接入 DeepSeek 兼容接口（缺密钥自动降级） |
| 正文摘要（机器摘要，不落盘正文） | ✅ 代码就绪：`summaryStatus` 分类落盘 + `stats.summaries` 汇总；链接与正文抓取有限重试、JSON-LD/`<article>`/`<main>` 正文抽取兜底、模型输出校验与压缩重试；无正文绝不硬编 |
| 状态页 / 关于页 | ✅ |
| 生产渲染（沉浸式三维地球首页 + 分档纹理） | ✅ 已接入 |
| 事件档案页（同一事件各国怎么报） | ✅ |
| 页面元信息（og / favicon / theme-color） | ✅ |
| 定时任务 + 自动提交 | ✅ 每天 06:00 / 16:00 UTC |
| 联系邮箱 / 版权请求 | ✅ `qqstrangehamburger@gmail.com`（关于页 `mailto:`，抓取 UA 同步） |
| 部署（Cloudflare Workers 静态资源） | ✅ 已启用 `workers.dev` 生产地址，连接 GitHub `main` 分支 |
| 阈值校准 | ⚠️ 拉丁 201 对 + 日韩 78 对完成；召回仍未达 0.70 |

---

## 页面

### 1. 生产页面：`data/index.html`（沉浸式三维地球「轨道观测站」）

GitHub Actions 计划在每天北京时间 00:00 和 14:00 采集数据。任务可能延迟，页面标注的是快照所属的时间段。

- **世界总览**：全屏 WebGL 地球 + 右侧阅读栏，默认显示最多 15 条多国同报与 17 国头条索引；地区顺序为**亚洲 → 美洲 → 欧洲 → 大洋洲 → 非洲**，亚洲内部**中国排第一**；无 `#国家码` 时不再默认选中任何国家
- **国家视图**：点击地球国家、国家标签、底部国家条或总览索引进入，镜头沿球面飞入；`[` / `]` 换国，深链 `#JP` 直接进入对应国家
- **同题对照**：悬停标题预览地球上的同报连线，点击查看各国标题与来源。「两国对照」可以自由换国，使用每国完整样本，包含未进入首页精选的报道。
- **回看**：有两期有效数据时，点击顶部「回看」，在两期同报国家最多的各 5 条事件之间切换。地球光照和连线随所选快照变化。
- **播放本期**：总览中至少 3 国同报的事件各生成一张票根。导览支持暂停、跳章和 `Esc` 退出，完整看过的章节会盖章。播放结束后可以保存带有观看进度和本期连线图的 PNG 纪念票。
- **手机阅读**：点按或上下拖动地球下方的手柄，展开或收起阅读区。
- 每国首页最多展示 8 条标题：**中文译文做主标题，原文做可隐藏的副标题**（顶栏「只看中文」切换）；**点击标题就地弹出摘要卡片**（标题、原文、机器摘要（若有）、来源、同事件国家、查看事件档案 / 读原文）；保留标题链接进站内事件档案，来源单独外链（D25：解不出真实域名就只显示来源名、不给链接）
- 摘要里进入事件档案后，返回按钮为「← 返回摘要」，回到原国家并重新打开该条摘要
- **国家注记前置**：本期未包含 / 议程偏移 / 较上次突变做成国家顶部可展开徽标；摘要平面图选中国家使用国旗配色点阵填充（美国 13 条纹 + 蓝底星区、韩国太极四卦、中国红底黄星等）
- **专注地球/国家选中**：在三维球面用发光轮廓描出选中领土；中国轮廓包含台湾、海南等岛屿（海上疆域待接官方标准地图数据，不用外国开源陆地数据代替）
- **中国源特殊口径**：只展示原标题与直达原文的链接，不机翻、不抓正文、不生成摘要；点击标题直接跳转已还原的真实原文（同样遵守解不出真实域名就不给链接）
- 另生成 `event.html`（见下）、`status.html`（数据健康）与 `about.html`（方法与免责 + 素材署名）

**0 个第三方请求**：样式、页面脚本与结构化数据内联；Three.js、OrbitControls、国界数据与分档纹理是同源静态资源，放在 `data/assets/immersive/`。桌面首屏加载 2K 纹理并在闲时渐进升级 4K；移动端、省流或低并发设备只加载 1K 档，不请求 4K。没有 JavaScript / WebGL 时，三维场景让位，全部 17 国头条回到文档流。

**素材署名**：地球纹理来自 Solar System Scope（CC BY 4.0），国界来自 Natural Earth / world-atlas，Three.js 为 MIT；完整署名与改动说明见 `src/assets/immersive/ATTRIBUTION.md` 及站内 `about.html#credits`。

### 2. 事件档案：`data/event.html`

同一件事在各国被报道时的原始标题与来源，按 `?e=<eventId>` 查表；支持按国家或来源筛选。没报这件事的有效样本国单独列出（"样本里没有出现"不等于"没报道"）。不做「每事件一页」——一次快照一百多个簇，每天两百多个文件，仓库会被撑爆。

### 3. 前端源文件与素材许可

生产首页源文件都在仓库内，不再保留设计阶段 mockup 与单文件预览稿：

- 结构 / 数据装配：`src/lib/home.mjs`
- 样式与交互：`src/assets/immersive/immersive.css`、`cover.css`、`immersive.js`（首页主脚本）；`draft.css`、`draft.js`、`guide.js`（全站「轨道编辑台」覆盖层与动态导览，由设计稿同步）
- 同源运行时资源：`src/assets/immersive/`（Three.js、OrbitControls、国界数据、1K·2K·4K 压缩纹理、设计稿覆盖层）
- 资源版本：`src/lib/draft-assets.mjs` 对覆盖层资源计算内容哈希，自动生成 `draft.css?v=…` / `draft.js?v=…` / `guide.js?v=…` 引用
- 资源发布：`src/lib/home-assets.mjs` 在构建时把上述资源复制到 `data/assets/immersive/`
- 素材来源与许可：`src/assets/immersive/ATTRIBUTION.md` 与站内 `about.html#credits`

改生产页面请直接改上述生产模块，然后重新运行 `node src/run.mjs` 生成 `data/index.html`。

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

当前 `snapshot.yml` 已默认使用 DeepSeek 兼容端点（`https://api.deepseek.com/v1` + `deepseek-chat`）；只需在仓库 Secrets 里添加 `OPENAI_API_KEY`，翻译、摘要与 LLM 分组都会启用。要换供应商或模型，再添加对应的 Variables 覆盖。

---

## 自测

```bash
npm test                                     # 本地单元测试，不需要网络
node --test tests/unit/*.test.mjs            # 同上，某些沙箱里 --test 目录会失败
node src/run.mjs --fixture tests/fixtures/feeds --offline   # 离线跑通整条管线
npm run qa:home                              # 真实浏览器冒烟（需 Chrome / Edge / Chromium）
```

`npm run qa:home` 会自启本地静态服务与无头浏览器，检查桌面总览、同题对照、快照回看、国家切换、票根播放、移动端阅读区拖动与 1K 纹理、无 JS 降级、事件档案、同源请求与控制台错误。可用 `CHROME_BIN=/path/to/chrome` 指定浏览器路径。

配好 LLM 密钥并跑出一份 `model.match.used = "llm"` 的快照后，生成人工审计页：

```bash
npm run audit:groups                         # 读 data/latest.json，写 data/review/llm-audit.html
node src/scripts/audit-groups.mjs --limit 30 # 只看前 30 个多国簇
```

审计页离线可用：逐簇标记“同一事件 / 不同事件 / 拿不准”并写备注，页面实时算已判定簇的精确率，导出 JSON 留档（判定只存在本机 localStorage）。验收线是已判定簇精确率 ≥ 0.90，并人工确认召回明显优于向量路径的 0.512 / 0.722。

---

## 部署（Cloudflare Workers 静态资源）

- **线上地址**：[https://word-headlines-snapshot.1816414891.workers.dev/](https://word-headlines-snapshot.1816414891.workers.dev/)
- **发布目录**：`data/`（配置在根目录 `wrangler.jsonc` 的 `assets.directory`）；构建命令留空，直接发布仓库内产物。
- **Cloudflare 连接 Git**：生产分支为 `main`，部署命令为 `npx wrangler deploy`；每次快照提交后自动重新发布。
- **重写与缓存**：`run.mjs` 每次生成 `data/_redirects`（`/about`、`/status`）与 `data/_headers`（HTML 每次校验；纹理缓存 7 天；同源脚本与国界缓存 1 天；附带 `nosniff` / `Referrer-Policy` / `X-Frame-Options`），由 Workers 静态资源原生读取。
- **当前域名**：使用 Cloudflare 免费的 `workers.dev` 子域名；自定义域名可以后续在 Cloudflare 的 **Domains → Add Domain** 中绑定。

---

## 内容筛查（面向大陆发布）

发布前检查敏感话题，按**事件簇**处理，`hard` 与 `soft` 两条路的待遇不同：

- **`hard` 命中：整簇剔除**，自动执行、不经人工；剔除后从 rank 16 起回补，保持每国样本 15 条
- **`soft` 命中：只记录、不剔除**，页面照常发布，命中数写进 `status.json` 与状态页；超过 `MAX_SOFT_HITS`（5）在状态页提示规则可能过宽

设计 §19.1 原本要求「有 soft 命中就不发布、等人工确认」。2026-12-15 已正式撤销该阻断语义、统一为 `SCREEN_MODE=record`：定时任务无人值守，soft 命中在真实数据里几乎每轮都有，等人工确认会让快照停更；同时修掉了旧 `auto` 分支误把 soft 整簇剔除的 bug。`/about` 与 `/status` 都披露筛查口径与数量。记录见 §23.17。

```bash
node src/scripts/screen-preview.mjs --check   # 先看规则清单，确认没有乱写的 hard 规则
node src/scripts/screen-preview.mjs           # 对最近一次抓取做预检
```

### 三条不能违反的规则

1. **按事件簇剔除，不按条。** 只剔某国那一条，页面就会显示"这件事 12 国在报、该国没报"，而该国其实报了——产品自己造一条错误指控。这是唯一能真正毁掉可信度的错误。
2. **剔除发生在指标计算之前**，并从 rank 16 起回补，保持每国样本 15 条。
3. **`hard` 规则必须少而准。** 它会被自动剔除、不经人工；误杀直接改变共识数字。

规则写 `src/config/sensitive.json`（通用）与 `src/config/sensitive.local.json`（地域性，**已 gitignore**，仓库不放具体词条清单）。`run.mjs` 与 `screen-preview.mjs` 都会在运行时合并本地规则。

GitHub Actions 的快照任务支持从仓库 Secret 读取 `SENSITIVE_LOCAL_JSON`：在 Settings → Secrets and variables → Actions 新建名为 `SENSITIVE_LOCAL_JSON` 的 Secret，内容为 `sensitive.local.json` 的完整 JSON；工作流会在生成快照前写入该文件。未配置时只使用全局规则。本地运行时直接把规则放在 `src/config/sensitive.local.json` 即可。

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

**验证状态**：2026-12-16T00:00Z 快照已走 LLM 分组（`model.match.used = "llm"`，
`deepseek-chat`）。首次人工审计该快照的 **14 个多国簇全部判为同一事件**（14/14，
P=1.000，见 `docs/llm-audit-2026-12-16.json`），但样本量仍小于建议的 20–30 簇，且尚未
量化 LLM 路径相对向量路径的召回；继续在后续快照累计审计，再决定是否长期保留
`--match auto`。没有 key、请求失败或格式不合法时仍自动回退向量聚类。

## 校准（两轮完成，召回未达标）

用 **201 对拉丁语种 + 78 对日韩↔拉丁**人工标注校准。先按 `data/latest.json` 重新聚类，
再看标注对是否真的同簇——线上是领导者聚类，"跟代表像不像"是逐对分数看不到的一关。
报告在 `docs/calibration.md`（含 §2c 跨文字）与 `docs/cjk-calibration.md`。

| 配置 | 同文字 P/R | 跨文字 P/R |
|---|---|---|
| e5-base + 纯余弦 @0.83（拉丁） | 0.955 / 0.512 | — |
| **跨文字单独 @0.80（日韩等）** | — | **0.929 / 0.722** |
| **中俄跨文字 @0.84（2026-12-16，100 对）** | — | **1.000 / 0.571（簇级 1.000 / 0.357）** |
| 合并（279 对） | **0.944 / 0.576** | |

精确率全部 ≥ 0.90，代价是拉丁召回比上一版低 7 点——这是关掉补挂换来的。补挂原本为拉丁
召回加 5–7 点，但跨文字合并会让拉丁单例被顺带拉进簇，精确率掉到 0.865。宁可漏，不可错。

中俄跨文字校准（2026-12-16，100 对人工标注，详见 `docs/cnru-calibration.md`）：逐对余弦 @0.80 精确率仅 0.382（主要把同一 G20 主题的不同事件合并），@0.84 精确率 1.000、召回率 0.571（簇级 1.000 / 0.357）。因此新增 `T_MATCH_ZH_RU = 0.84`，只作用于涉及中文/俄语的跨文字对；日韩等其他跨文字对仍用 0.80。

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
  assets/immersive/        生产首页同源资源（CSS / JS / Three.js / 国界 / 1K·2K·4K 纹理 / 署名）
  config/feeds.json        17 国 + 5 备用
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
  lib/render.mjs           页面入口 + 事件档案渲染与筛选
  lib/home.mjs             沉浸式首页结构、数据装配与同源资源引用
  lib/home-css.mjs         读取并内联生产样式源 src/assets/immersive/immersive.css
  lib/home-js.mjs          读取并内联生产交互源 src/assets/immersive/immersive.js
  lib/home-assets.mjs      把同源脚本、国界数据与分档纹理发布到 data/assets/immersive/
  lib/render-utils.mjs     转义、时间、域名与安全 JSON
  lib/site.mjs             站点名 / 生产地址 / favicon / og 元信息
  lib/status.mjs           状态页数据与渲染
  lib/about.mjs            关于页
  run.mjs                  主流程
  scripts/
    probe-feeds.mjs        探针
    make-pairs.mjs         生成标注候选
    calibrate.mjs          阈值校准
    screen-preview.mjs     筛查预检
    audit-groups.mjs       多国簇人工审计页（LLM 分组验证）
    diag-sim.mjs           逐对打印相似度与门槛判定
tests/unit/                单元测试
data/                      产物（latest/previous/index.html/event.html/status/about/state/history + assets/immersive/）
docs/                      设计文档、可行性评审、校准报告与交接记录
```

---

## 注意

- `tests/fixtures/feeds/*.xml` 是**假数据**，域名全是 `*.example.com`，只用于离线自测。
- `data/latest.json`、`data/previous.json`、`data/index.html`、`data/event.html`、`data/status.json`、`data/state/history.json`、`data/about.html` 是**产品本身**，必须入库。
- `data/state/history.json` 存的是跨时点血缘，**丢了就要重新攒连续天数**，不要当缓存清掉。
- **默认不收录**：页面带 `<meta name="robots" content="noindex, nofollow">`，构建会生成 `data/robots.txt`（`Disallow: /`）与 `_headers` 的 `X-Robots-Tag`，按个人低传播口径避免被搜索引擎索引。若以后要公开运营，再显式移除这些设置。
- `workers.dev` 的可达性因网络而异。页面加载后，标题、译文和标记可以直接阅读；原文链接的可用性取决于发布方网站。面向大陆用户的域名与备案规划见[设计文档 §23.4](docs/02-detailed-design.md)。
