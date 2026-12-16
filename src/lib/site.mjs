/**
 * 全站共用的元信息（design §11.9）。
 *
 * 首页、事件档案页、状态页、关于页各写一遍 `<head>` 就会慢慢漂移：
 * 一处有 og、一处没有，favicon 一处是 data: 一处是文件。
 * 这里只放「所有页面必须一致」的那几项，页面自己的样式与结构仍留在各自模块里。
 */

export const SITE_NAME = '世界头条切片';

/**
 * 内联 favicon：深色方块 + 一道斜杠。
 * 用 data: URI 而不是 <link> 到文件——少一个请求，也少一个可能 404 的资源。
 */
export const FAVICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="#05060A"/><path d="M11.2 3 4.8 13" stroke="#E8562F" stroke-width="2.2"/></svg>',
)}`;

function esc(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  );
}

/**
 * 生成 `<title>` 与整组元信息标签。
 *
 * - `title` 与 `og:title` 同源，`description` 与 `og:description` 同源，避免预览与实际说法不一
 * - 传了 `themeColorDark` 就输出两条带 media 的 theme-color，跟随系统深浅色
 * - 不做 og:image（v1 不生成分享图），也不写 canonical（还没有自定义域名）
 */
export function headMeta({ title, description, themeColor = '#05060A', themeColorDark = null }) {
  const tags = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}">`,
  ];

  if (themeColorDark) {
    tags.push(`<meta name="theme-color" content="${esc(themeColor)}" media="(prefers-color-scheme: light)">`);
    tags.push(`<meta name="theme-color" content="${esc(themeColorDark)}" media="(prefers-color-scheme: dark)">`);
  } else {
    tags.push(`<meta name="theme-color" content="${esc(themeColor)}">`);
  }

  tags.push(
    '<meta name="robots" content="noindex, nofollow">',
    '<meta property="og:type" content="website">',
    `<meta property="og:site_name" content="${esc(SITE_NAME)}">`,
    '<meta property="og:locale" content="zh_CN">',
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    `<link rel="icon" href="${FAVICON}">`,
  );

  return tags.join('\n');
}