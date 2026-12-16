import { readFileSync } from 'node:fs';

/** 生产首页交互源在 src/assets/immersive/immersive.js，构建时内联进 HTML。 */
export const HOME_JS = readFileSync(new URL('../assets/immersive/immersive.js', import.meta.url), 'utf8');
