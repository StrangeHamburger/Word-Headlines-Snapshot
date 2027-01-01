import { readFileSync } from 'node:fs';

/** 生产首页样式源在 src/assets/immersive/immersive.css，构建时内联进 HTML。 */
export const HOME_CSS = readFileSync(new URL('../assets/immersive/immersive.css', import.meta.url), 'utf8');

export const COVER_CSS = readFileSync(new URL('../assets/immersive/cover.css', import.meta.url), 'utf8');
