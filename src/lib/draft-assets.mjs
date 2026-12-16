/**
 * 首页与静态页共用的设计稿资源引用。
 *
 * 资源文件放在 src/assets/immersive/ 下，随 publishHomeAssets 原样发布到
 * data/assets/immersive/。查询参数取内容哈希：下次修改 CSS/JS 后自动换版本，
 * 不依赖手工维护 ?v= 日期，Cloudflare/浏览器缓存不会拿到旧脚本。
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const ASSET_BASE = 'assets/immersive/';

function readAsset(name) {
  return readFileSync(new URL(`../assets/immersive/${name}`, import.meta.url));
}

function buildVersion() {
  try {
    const hash = createHash('sha256');
    for (const name of ['draft.css', 'draft.js', 'guide.js', 'immersive.js']) {
      hash.update(name);
      hash.update(readAsset(name));
    }
    return hash.digest('hex').slice(0, 10);
  } catch {
    return '1';
  }
}

export const DRAFT_ASSET_VERSION = buildVersion();
export const DRAFT_CSS_HREF = `${ASSET_BASE}draft.css?v=${DRAFT_ASSET_VERSION}`;
export const DRAFT_JS_SRC = `${ASSET_BASE}draft.js?v=${DRAFT_ASSET_VERSION}`;
export const GUIDE_JS_SRC = `${ASSET_BASE}guide.js?v=${DRAFT_ASSET_VERSION}`;
export const DRAFT_CSS_TAG = `<link rel="stylesheet" href="${DRAFT_CSS_HREF}">`;
export const DRAFT_JS_TAG = `<script src="${DRAFT_JS_SRC}"></script>`;
export const GUIDE_JS_TAG = `<script src="${GUIDE_JS_SRC}"></script>`;
