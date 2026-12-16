# 前端改版设计稿（复制原代码后修改）

本目录是**基于原站点代码复制的设计稿副本**，不修改仓库原来的 `src/` 与 `data/`：

- `design/src/`：从原 `src/` 复制而来的代码副本（仅在此副本里改设计）
- `design/index.html`、`event.html`、`status.html`、`about.html`：由 `design/src` 渲染出的设计稿页面
- `design/assets/immersive/`：设计稿副本的运行时资源（从 `design/src/assets/immersive` 发布）
- `design/build-design.mjs`：读取当前 `data/latest.json` / `data/status.json`，调用 `design/src` 的渲染函数生成四个页面

## 查看

因为地球纹理在 `file://` 下可能被浏览器拦截，请在仓库根目录启动本地静态服务：

```bash
python3 -m http.server 8765
```

然后打开：

```
http://127.0.0.1:8765/design/index.html
```

## 相对原代码的修改点（都在 design/src 内）

1. **地区顺序**：`design/src/run.mjs` 的 `regionOrder` 改为 亚洲 → 美洲 → 欧洲 → 大洋洲 → 非洲；`design/src/config/feeds.json` 亚洲顺序改为 中国 → 日本 → 韩国 → 印度 → 印尼
2. **中文优先**：`design/src/lib/home.mjs` 标题改为中文主标题 + 原文副标题；`design/src/assets/immersive/immersive.js` 摘要抽屉按新结构取标题/原文
3. **标记前置**：`home.mjs` 把 本期未包含 / 议程偏移 / 较上次突变 从折叠的“样本注记”改成国家顶部可展开徽标；`immersive.css` 增加徽标样式
4. **总览按地区分组**：`home.mjs` 的各国头条按地区分组；底部国家条加入地区标记；`immersive.css` 配套样式；`immersive.js` 支持顶栏「只看中文」切换
5. **中国源**：`home.mjs` 中国源标题保留原标题并加「原文直达 · 不翻译 / 不摘要」标签；点击直接跳转真实原文（沿用 direct-link 逻辑）
6. **事件档案**：`design/src/lib/render.mjs` 事件档案页改为中文标题优先、原文副标题，加入「只看中文」切换
7. **状态页 / 关于页**：`design/src/lib/status.mjs`、`design/src/lib/about.mjs` 在保留原文案与数据的基础上覆盖为统一深色观测站主题
8. **修复平面图跨经线连线**：`design/src/assets/immersive/immersive.js` 在绘制选中高亮国家多边形时，遇到经度跳变 >120°（俄罗斯跨 180° 经线的 4 处）断开路径，不再画出横穿平面图的 4 条线

需要重新生成设计稿时：

```bash
node design/build-design.mjs
```
