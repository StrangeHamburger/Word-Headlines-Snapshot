#!/usr/bin/env node
/**
 * 把世界陆地边界压成一张位图掩膜，供地球渲染使用。
 *
 *   node src/scripts/build-landmask.mjs --src <ne_110m_land.geojson>
 *
 * 为什么要压：页面上不能有外部请求，也不能内嵌 135 KB 的 GeoJSON。
 * 1° 网格的陆地掩膜是 360×180 位 = 8.1 KB（base64），足够认出国界形状。
 *
 * 数据来源（只取一次，产物入库）：
 *   https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_land.geojson
 * Natural Earth 为公有领域（public domain）。
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** 每格多少度。1 度在 300px 球面上约 5px，大陆轮廓清晰可辨。 */
const RES = 1;

function ringBBox(ring) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, maxX, minY, maxY };
}

/** 射线法：点是否在环内。 */
function inRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersect = (yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

async function main() {
  const argv = process.argv;
  const srcIndex = argv.indexOf('--src');
  if (srcIndex === -1) {
    console.error('用法: node src/scripts/build-landmask.mjs --src <ne_110m_land.geojson>');
    process.exit(1);
  }

  const geo = JSON.parse(await readFile(path.resolve(argv[srcIndex + 1]), 'utf8'));

  // 把所有多边形拆成「环数组」，每个多边形是 [外环, 洞...]
  const polygons = [];
  for (const feature of geo.features) {
    const geometry = feature.geometry;
    if (!geometry) continue;
    const list = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    for (const rings of list) {
      const prepared = rings.map((ring) => ({ ring, bbox: ringBBox(ring) }));
      const outer = prepared[0]?.bbox;
      if (!outer) continue;
      polygons.push({ rings: prepared, bbox: outer });
    }
  }

  const width = Math.round(360 / RES);
  const height = Math.round(180 / RES);
  const bytes = new Uint8Array(Math.ceil((width * height) / 8));
  let land = 0;

  for (let y = 0; y < height; y += 1) {
    const lat = 90 - (y + 0.5) * RES;
    for (let x = 0; x < width; x += 1) {
      const lon = -180 + (x + 0.5) * RES;

      let hit = false;
      for (const polygon of polygons) {
        const b = polygon.bbox;
        if (lon < b.minX || lon > b.maxX || lat < b.minY || lat > b.maxY) continue;
        // 外环与洞都参与奇偶判定
        let inside = false;
        for (const { ring, bbox } of polygon.rings) {
          if (lon < bbox.minX || lon > bbox.maxX || lat < bbox.minY || lat > bbox.maxY) continue;
          if (inRing(lon, lat, ring)) inside = !inside;
        }
        if (inside) { hit = true; break; }
      }

      if (hit) {
        const index = y * width + x;
        bytes[index >> 3] |= 1 << (7 - (index & 7));
        land += 1;
      }
    }
  }

  const base64 = Buffer.from(bytes).toString('base64');
  const out = {
    _readme: '陆地掩膜，由 src/scripts/build-landmask.mjs 生成。1=陆地，逐行，北到南。',
    source: 'Natural Earth 110m land (public domain)',
    res: RES,
    width,
    height,
    landCells: land,
    data: base64,
  };

  await mkdir(path.join(ROOT, 'src/assets'), { recursive: true });
  await writeFile(path.join(ROOT, 'src/assets/landmask.json'), `${JSON.stringify(out)}\n`, 'utf8');

  console.log(`网格 ${width}×${height}，陆地格 ${land}（${((land / (width * height)) * 100).toFixed(1)}%）`);
  console.log(`掩膜 ${Math.round(base64.length / 1024 * 10) / 10} KB（base64）`);
  console.log('已写出 src/assets/landmask.json');

  // 控制台预览：确认大陆形状对得上
  const rows = [];
  for (let y = 0; y < height; y += 4) {
    let line = '';
    for (let x = 0; x < width; x += 2) {
      const index = y * width + x;
      line += bytes[index >> 3] & (1 << (7 - (index & 7))) ? '#' : '.';
    }
    rows.push(line);
  }
  console.log('\n' + rows.join('\n'));
}

main().catch((error) => {
  console.error('生成失败：', error);
  process.exit(1);
});