# 生产首页素材与许可

`src/assets/immersive/` 是生产首页（`data/index.html`）使用的同源运行时资源；`npm run` 的主流程会把它复制到 `data/assets/immersive/`。页面不请求任何第三方 URL。

## 地球纹理

- 来源：[Solar System Scope — Solar Textures](https://www.solarsystemscope.com/textures/)
- 许可：[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- 生产构建改动：由原始 8K/4K 纹理缩放并重压缩为 1K（移动端 / 省流）、2K（桌面首屏）与 4K（桌面闲时渐进升级）三档，位于 `textures/`。站内“关于”页已保留署名、来源链接与许可链接。
- 使用的文件：`earth-day-*.jpg`、`earth-night-*.jpg`、`earth-normal-*.jpg`、`earth-specular-*.jpg`、`earth-clouds-*.jpg`。

## 星空背景

- 文件：`textures/galaxy-*.jpg`
- 来源：[turban/webgl-earth — galaxy_starfield.png](https://github.com/turban/webgl-earth/blob/master/images/galaxy_starfield.png)
- 生产构建改动：缩放并压缩为 1K / 2K JPEG。

## 国界数据

- 文件：`country-arcs.js`
- 来源：[world-atlas@2.0.2 countries-50m.json](https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json)，底层为 [Natural Earth](https://www.naturalearthdata.com/) 公有领域数据。
- 由 world-atlas `countries-50m.json` 解码并简化，包装为同源脚本 `window.COUNTRY_ARCS=...`。
- 文件：`country-shapes.js`（摘要侧栏平面图用：15 国简化多边形，供选中国家高亮描边与淡填充；与国界数据同源、同一许可）。

## Three.js

- 文件：`three.min.js`、`OrbitControls.js`
- 来源：https://github.com/mrdoob/three.js r128
- 许可：MIT，见 `THREE-LICENSE.txt`。
