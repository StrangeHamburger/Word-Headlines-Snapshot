import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { publishHomeAssets } from '../../src/lib/home-assets.mjs';
import { renderHtml } from '../../src/lib/render.mjs';

const ASSET_ROOT = fileURLToPath(new URL('../../src/assets/immersive/', import.meta.url));

test('生产首页同源资源与三档纹理齐全，单档不膨胀', () => {
  const required = [
    'three.min.js', 'OrbitControls.js', 'country-arcs.js', 'country-shapes.js', 'immersive.css', 'immersive.js', 'draft.css', 'draft.js', 'guide.js', 'ATTRIBUTION.md',
    'textures/earth-day-1k.jpg', 'textures/earth-day-2k.jpg', 'textures/earth-day-4k.jpg',
    'textures/earth-night-1k.jpg', 'textures/earth-night-2k.jpg', 'textures/earth-night-4k.jpg',
    'textures/earth-normal-1k.jpg', 'textures/earth-normal-2k.jpg',
    'textures/earth-specular-1k.jpg', 'textures/earth-specular-2k.jpg',
    'textures/earth-clouds-1k.jpg', 'textures/earth-clouds-2k.jpg',
    'textures/galaxy-1k.jpg', 'textures/galaxy-2k.jpg',
  ];
  for (const rel of required) {
    const file = path.join(ASSET_ROOT, rel);
    assert.ok(existsSync(file), `缺少生产资源：${rel}`);
    assert.ok(statSync(file).size > 0, `资源为空：${rel}`);
  }
  // 移动端 1K 档必须足够轻；桌面 2K 首屏也不应把 8K/4K 原始大图直接塞进来。
  const mobileTextures = required.filter((rel) => rel.includes('-1k.jpg'));
  const mobileBytes = mobileTextures.reduce((sum, rel) => sum + statSync(path.join(ASSET_ROOT, rel)).size, 0);
  assert.ok(mobileBytes < 1024 * 1024, `移动端 1K 纹理合计 ${mobileBytes} bytes，过重`);
});

test('首页引用的同源脚本路径都存在', () => {
  const snapshot = {
    slot: '2026-10-28T06:00:00.000Z',
    stats: { countriesValid: 1 },
    topConsensus: null,
    countries: [{ code: 'DE', name: '德国', region: 'europe', status: { ok: true }, displayItems: [], items: [] }],
  };
  const html = renderHtml(snapshot);
  const srcs = [...html.matchAll(/<script[^>]+src="(assets\/immersive\/[^"]+)"/g)].map((m) => m[1].split('?')[0]);
  assert.ok(srcs.length >= 3, '应加载 three.js、OrbitControls 与国界脚本');
  for (const src of srcs) {
    const rel = src.replace(/^assets\/immersive\//, '');
    assert.ok(existsSync(path.join(ASSET_ROOT, rel)), `脚本不存在：${src}`);
  }
});

test('publishHomeAssets 会把运行时资源复制到输出目录', async () => {
  const outDir = await mkdtemp(path.join(os.tmpdir(), 'whs-home-assets-'));
  try {
    await publishHomeAssets(outDir);
    for (const rel of ['three.min.js', 'country-arcs.js', 'country-shapes.js', 'immersive.js', 'draft.css', 'draft.js', 'guide.js', 'textures/earth-day-1k.jpg', 'textures/earth-day-2k.jpg', 'textures/earth-day-4k.jpg', 'ATTRIBUTION.md']) {
      assert.ok(existsSync(path.join(outDir, 'assets', 'immersive', rel)), `发布后缺少：${rel}`);
    }
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
});
