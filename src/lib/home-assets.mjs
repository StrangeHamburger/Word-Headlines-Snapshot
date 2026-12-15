import { cp, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE_DIR = fileURLToPath(new URL('../assets/immersive/', import.meta.url));

/**
 * 把生产首页运行时用到的同源静态资源复制到输出目录：
 * three.js / OrbitControls / 国界数据 / 分档压缩纹理。
 * 资源与 index.html 同源，不产生任何第三方请求。
 */
export async function publishHomeAssets(outDir) {
  const target = path.join(path.resolve(outDir), 'assets', 'immersive');
  await mkdir(target, { recursive: true });
  await cp(SOURCE_DIR, target, { recursive: true });
  return target;
}
