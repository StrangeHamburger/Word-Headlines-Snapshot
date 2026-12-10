# 世界头条切片 · World Headlines Snapshot

每 12 小时抓一次 15 个国家的 Google News Top Stories 样本，自动算出**共识、本期未包含、议程偏移、时间变化**四类标记，渲染成一个静态页。

- 产品与算法设计：[`docs/02-detailed-design.md`](docs/02-detailed-design.md)
- 可行性与风险：[`docs/01-feasibility-review.md`](docs/01-feasibility-review.md)

**当前状态：数据管线全线打通、每天自动出两张快照；新前端（可交互地球）设计已定稿，尚未接入生产渲染。**

| 环节 | 状态 |
|---|---|
| 采集 15 国 RSS（含不足重试） | ✅ |
| 解析 / 去重（同国 + 同事件） | ✅ |
| 向量化（e5-small q8，384 维） | ✅ |
| 跨语言聚类（领导者聚类） | ⚠️ 能用，**阈值未标定** |
| 内容筛查（簇级，默认 review） | ✅ 只记录不真删 |
| 共识计数 | ✅ |
| 本期未包含（带诚实性守卫） | ✅ 真实数据上撤销过假指控 |
| 议程偏移（主题分布 JSD） | ✅ |
| 时间变化（事件血缘 + 较上次突变） | ✅ 数据层完成，**前端尚未展示** |
| 链接解析（batchexecute 逐条） | ✅ 45/45 |
| 翻译（DeepL / OpenAI 兼容 / Workers AI） | ✅ 代码就绪，**未配密钥** |
| 状态页 / 关于页 | ✅ |
| 生产渲染（当前线上页面） | ⚠️ 旧的静态排版 |
| 新前端（栏目式 + 地球） | ⚠️ 设计稿完成，**未接入** |
| 定时任务 + 自动提交 | ✅ 每天 06:00 / 16:00 UTC |
| 部署（Cloudflare Pages + 自定义域名） | ⬜ 未做 |
| 阈值校准 | ⬜ 等标注 |

---

## 两个页面，别搞混

### 1. 生产页面：`data/index.html`

CI 每 12 小时生成一次，就是现在真正会发布的东西。旧的静态排版：

- 页首 `今天 15 国都在报什么` + 更新时间 + 有效国数
- 共识条：仅当达标时出现（`reportingCountries ≥ max(6, ceil(0.6×有效国数))` 且凝聚力达标），**不带链接**
- 15 张国家卡片，每张 3 条标题；可点则跳原文，解不出原始地址就**不给链接**
- 卡片底部：`本期未包含`、`议程偏移`
- 另生成 `status.html`（数据健康）与 `about.html`（方法与免责）

约 30 KB，**0 个 `<script>`、0 个外部请求**、样式全内联。

### 2. 新前端设计稿：`docs/mockup-f.html`

**还不是产品**，是已定稿的交互设计，等你确认后再落到 `src/lib/render.mjs`。

- 进入即一颗**可拖动的地球**：陆地由 1° 掩膜点阵绘制，明暗按真实太阳位置算（此刻哪半边是白天就是亮的）
- **悬停某个国家**（地球上的光点，或右侧国家模块）→ 地球把它转到正面
- 顶部地区标签切换，一屏一地区，**不滚长页**
- 背景是随地区平移缩放的世界地图

重新生成：

```bash
node src/scripts/mockup-f.mjs      # → docs/mockup-f.html
```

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
npm test                                     # 124 个单元测试，不需要网络
node --test tests/unit/*.test.mjs            # 同上，某些沙箱里 --test 目录会失败
node src/run.mjs --fixture tests/fixtures/feeds --offline   # 离线跑通整条管线
```

---

## 内容筛查（面向大陆发布）

发布前检查敏感话题。**默认 `review` 模式：有命中就不自动发布，等人确认。**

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

## 校准（尚未完成）

聚类阈值 `T_MATCH` 目前是未标定的 0.80，实测过于宽松：

```
node src/scripts/make-pairs.mjs     # 生成约 300 对跨语言候选
# 人工标注 label 列：1=同一件事，0=不同事件，拿不准留空
node src/scripts/calibrate.mjs      # 输出阈值曲线，推荐写入 constants.mjs 的值
```

**达标标准：精确率 ≥ 0.90。** 达不到脚本会直接 FAIL 并给出处置顺序——不要自己放宽，错标"某国漏报"的代价远大于漏标。

12 对手工标注的试跑结果：T=0.80 时精确率 0.6；T=0.92 时精确率 1.0 但召回率只有 0.33。真对与假对的分数区间重叠，说明瓶颈在模型而非阈值。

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
  lib/render.mjs           生产渲染（当前旧版）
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
tests/unit/                124 个测试
data/                      产物（latest/previous/index.html/status/about/state/history）
docs/                      设计文档、可行性评审、设计稿
```

---

## 注意

- `tests/fixtures/feeds/*.xml` 是**假数据**，域名全是 `*.example.com`，只用于离线自测。
- `data/latest.json`、`data/previous.json`、`data/index.html`、`data/status.json`、`data/state/history.json`、`data/about.html` 是**产品本身**，必须入库。
- `data/state/history.json` 存的是跨时点血缘，**丢了就要重新攒连续天数**，不要当缓存清掉。
- `docs/mockup-*.html` 是设计稿，不参与发布。
- **VPN 只解决"你能不能跑"，不解决"用户能不能打开"。** 产品按内容自包含设计，不能把"用户自备 VPN"写进前提——能挂 VPN 的人，恰好是最不需要这个产品的人。
- 面向大陆用户的两个前置事实尚未确认：**备案能否通过**、**自定义域名在大陆的实际可达性**。这两项不是代码能解决的，见设计 §23.4。
