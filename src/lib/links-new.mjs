/**
 * Google News 新格式链接还原（§6.4.1 第 3 步）。
 *
 * 背景（2026-10-28 实测确认）：
 *   RSS 里的链接形如 https://news.google.com/rss/articles/CBMiVkFVX3lxTE0w...
 *   base64 解开是 protobuf {1: 19, 4: "AU_yqL..."}，**里面没有明文 URL**。
 *   所以离线解码注定 0%——必须拿 token 去问 Google 的 batchexecute 接口。
 *
 * 流程（每条）：
 *   1. GET  https://news.google.com/rss/articles/<原始id>  → HTML 里取 data-n-a-sg / data-n-a-ts
 *   2. POST https://news.google.com/_/DotsSplashUi/data/batchexecute  → 得到真实 URL
 *
 * 关键约束（D25）：还原失败绝不回退到 news.google.com 当链接。
 * 这个模块只负责"能不能拿到"，拿不到就返回 null，由上层决定不渲染链接。
 */

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const BATCHEXECUTE = 'https://news.google.com/_/DotsSplashUi/data/batchexecute';

/** 原始链接 → 文章 id（去掉 query 与 /rss/articles/ 前缀）。 */
export function articleIdOf(link) {
  const match = /\/rss\/articles\/([^/?#]+)/i.exec(String(link || ''));
  return match ? match[1] : null;
}

/** 从文章页 HTML 里取签名与时间戳。 */
export function parseSigTs(html) {
  const sig = /data-n-a-sg="([^"]+)"/.exec(String(html || ''));
  const ts = /data-n-a-ts="([^"]+)"/.exec(String(html || ''));
  if (!sig || !ts) return null;
  return { signature: sig[1], timestamp: ts[1] };
}

/**
 * 构造 batchexecute 的 f.req 表单值。
 * 一次可带多条，Google 会一起返回——所以 45 条只需要 1 个 POST。
 */
export function buildFreq(entries, { locale = 'en-US', gl = 'US', ceid = 'US:en' } = {}) {
  const articles = entries.map((entry) => [
    'Fbv4je',
    JSON.stringify([
      'garturlreq',
      [['X', 'X', ['X', 'X'], null, null, 1, 1, ceid, null, 1, null, null, null, null, null, 0, 1], 'X', 'X', 1, [1, 1, 1], 1, 1, null, 0, 0, null, 0],
      entry.articleId,
      entry.timestamp,
      entry.signature,
    ]),
  ]);
  return new URLSearchParams({ 'f.req': JSON.stringify([articles]) }).toString();
}

/**
 * 从 batchexecute 响应里抠出真实 URL。
 * 响应前面有 `)]}'` 防注入前缀，随后是嵌套 JSON 数组；这里不假设固定层级，
 * 而是递归找"像 http(s) URL 的字符串"，避免 Google 换一层包装就全崩。
 */
export function extractUrl(body) {
  const text = String(body || '').replace(/^\)\]\}'/, '');

  // 快路径：常见形态 ["garturlres","https://..."]
  const direct = /\[\\?"garturlres\\?",\\?"(https?:[^"\\]+)/.exec(text);
  if (direct) {
    const candidate = unescapeUrl(direct[1]);
    // D25：绝不能把 news.google.com 当成落地页
    if (!/news\.google\.com/i.test(candidate)) return candidate;
  }

  // 慢路径：递归遍历 JSON
  try {
    const parsed = JSON.parse(text);
    const found = findHttpString(parsed);
    if (found) return unescapeUrl(found);
  } catch {
    // 响应可能是"多段 JSON 用换行分隔"，退化为正则
    const loose = /(https?:\/\/(?!news\.google\.com)[^"\\\s]+)/.exec(text);
    if (loose) return unescapeUrl(loose[1]);
  }
  return null;
}

function unescapeUrl(value) {
  return value.replace(/\\u0026/g, '&').replace(/\\\//g, '/').replace(/\\"/g, '"');
}

function findHttpString(node, depth = 0) {
  if (depth > 8 || node === null || node === undefined) return null;
  if (typeof node === 'string') {
    if (/^https?:\/\//.test(node) && !/news\.google\.com/.test(node)) return node;
    // 字符串里还嵌着 JSON
    if (node.startsWith('[') || node.startsWith('{')) {
      try {
        return findHttpString(JSON.parse(node), depth + 1);
      } catch {
        return null;
      }
    }
    return null;
  }
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findHttpString(child, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof node === 'object') {
    for (const child of Object.values(node)) {
      const found = findHttpString(child, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

async function fetchText(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      'user-agent': UA,
      'accept-language': 'en-US,en;q=0.9',
      ...(options.headers || {}),
    },
    signal: AbortSignal.timeout(options.timeoutMs ?? 20000),
  });
  return { status: response.status, text: await response.text() };
}

/**
 * 批量还原。
 *
 * @param {Array<{link: string, id?: string}>} items
 * @returns {Promise<Map<string, {url: string|null, strategy: string, error?: string}>>}
 *          键是 item.link，值是还原结果。url 为 null 表示失败。
 */
export async function resolveArticleUrls(items, options = {}) {
  const results = new Map();
  const locale = options.locale || { locale: 'en-US', gl: 'US', ceid: 'US:en' };
  const concurrency = Math.max(1, options.concurrency ?? 6);
  const retries = Math.max(0, options.retries ?? 1);
  const retryDelayMs = options.retryDelayMs ?? 500;
  const sleep = options.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const retryConcurrency = Math.max(1, Math.min(2, concurrency));

  const prepared = [];
  for (const item of items) {
    const articleId = articleIdOf(item.link);
    if (!articleId) {
      results.set(item.link, { url: null, strategy: 'none', error: '无法提取文章 id' });
      continue;
    }
    prepared.push({ link: item.link, articleId });
  }

  const retryableStatus = (status) => status === 429 || status >= 500;

  // 第 1 步：并发取签名与时间戳
  async function processSigTs(list, conc) {
    let cursor = 0;
    await Promise.all(
      Array.from({ length: Math.min(conc, list.length) }, async () => {
        while (cursor < list.length) {
          const entry = list[cursor];
          cursor += 1;
          entry.sigRetryable = false;
          try {
            const { status, text } = await fetchText(
              `https://news.google.com/rss/articles/${entry.articleId}`,
              { timeoutMs: options.timeoutMs },
            );
            if (status !== 200) {
              results.set(entry.link, { url: null, strategy: 'sig-ts', error: `HTTP ${status}` });
              entry.sigRetryable = retryableStatus(status);
              continue;
            }
            const parsed = parseSigTs(text);
            if (!parsed) {
              results.set(entry.link, { url: null, strategy: 'sig-ts', error: '页面里没有 data-n-a-sg/ts' });
              continue;
            }
            entry.signature = parsed.signature;
            entry.timestamp = parsed.timestamp;
          } catch (error) {
            results.set(entry.link, { url: null, strategy: 'sig-ts', error: String(error?.message || error) });
            entry.sigRetryable = true;
          }
        }
      }),
    );
  }

  await processSigTs(prepared, concurrency);
  if (retries > 0) {
    const retryable = prepared.filter((entry) => !entry.signature && entry.sigRetryable);
    if (retryable.length > 0) {
      await sleep(retryDelayMs);
      await processSigTs(retryable, retryConcurrency);
    }
  }

  const ready = prepared.filter((entry) => entry.signature && entry.timestamp);
  if (ready.length === 0) return results;

  // 第 2 步：换 URL。
  //
  // 【2026-10-28 实测结论，务必保留】
  // batchexecute 一次带多条时，**返回顺序与请求顺序不保证一致**：
  // 10 条请求回来 12 个元素，其中 6 条的落地页与标题不符（拿到的是邻近条目的地址）。
  // 逐条 POST 则 8/8 全部对上标题。所以默认一条一个 POST，宁可多花请求也不许错配——
  // 链接指错比没有链接恶劣得多（用户会以为那是原文）。
  const mode = options.mode === 'batch' ? 'batch' : 'single';

  if (mode === 'single') {
    async function processSingle(list, conc) {
      let index = 0;
      await Promise.all(
        Array.from({ length: Math.min(conc, list.length) }, async () => {
          while (index < list.length) {
            const entry = list[index];
            index += 1;
            entry.batchRetryable = false;
            try {
              const { status, text } = await fetchText(BATCHEXECUTE, {
                method: 'POST',
                headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' },
                body: buildFreq([entry], locale),
                timeoutMs: options.timeoutMs ?? 30000,
              });
              if (status !== 200) {
                results.set(entry.link, { url: null, strategy: 'batchexecute', error: `HTTP ${status}` });
                entry.batchRetryable = retryableStatus(status);
                continue;
              }
              const url = parseBatchResponse(text).find(Boolean) || null;
              results.set(
                entry.link,
                url
                  ? { url, strategy: 'batchexecute' }
                  : { url: null, strategy: 'batchexecute', error: '响应里没找到 URL' },
              );
            } catch (error) {
              results.set(entry.link, { url: null, strategy: 'batchexecute', error: String(error?.message || error) });
              entry.batchRetryable = true;
            }
          }
        }),
      );
    }

    await processSingle(ready, concurrency);
    if (retries > 0) {
      const retryable = ready.filter((entry) => entry.batchRetryable);
      if (retryable.length > 0) {
        await sleep(retryDelayMs);
        await processSingle(retryable, retryConcurrency);
      }
    }
    return results;
  }

  // 批量模式：保留但顺序不可信，只在明确知道风险时使用。
  const batchSize = options.batchSize ?? 50;
  for (let start = 0; start < ready.length; start += batchSize) {
    const batch = ready.slice(start, start + batchSize);
    try {
      const body = buildFreq(batch, locale);
      const { status, text } = await fetchText(BATCHEXECUTE, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded;charset=UTF-8',
        },
        body,
        timeoutMs: options.timeoutMs ?? 30000,
      });
      if (status !== 200) {
        for (const entry of batch) {
          results.set(entry.link, { url: null, strategy: 'batchexecute', error: `HTTP ${status}` });
        }
        continue;
      }
      // 响应是一个 JSON 数组，元素与请求顺序一一对应
      const urls = parseBatchResponse(text);
      if (urls.length !== batch.length) {
        for (const entry of batch) {
          results.set(entry.link, {
            url: null,
            strategy: 'batchexecute',
            error: `返回条数不匹配：请求 ${batch.length}，解析出 ${urls.length}`,
          });
        }
      } else {
        batch.forEach((entry, index) => {
          const url = urls[index];
          results.set(
            entry.link,
            url
              ? { url, strategy: 'batchexecute' }
              : { url: null, strategy: 'batchexecute', error: '该条响应里没找到 URL' },
          );
        });
      }
    } catch (error) {
      for (const entry of batch) {
        results.set(entry.link, { url: null, strategy: 'batchexecute', error: String(error?.message || error) });
      }
    }
  }

  return results;
}

/**
 * 解析 batchexecute 的批量响应，返回与请求顺序一致的 URL 数组（失败位为 null）。
 *
 * 响应形如：
 *   )]}'
 *   [["wrb.fr","Fbv4je","[\"garturlres\",\"https://...\",...]",null,null,null,"generic"], ...]
 *
 * 注意：整个响应只有一行，**不能按换行切分**（否则每条都取到第一个 URL）。
 * 另外实测发现：一次请求带多条时，元素顺序与请求顺序**不可靠**，
 * 所以调用方应当一条一个 POST，只在响应里取第一个非空结果。
 */
export function parseBatchResponse(body) {
  const text = String(body || '').replace(/^\)\]\}'/, '').trim();

  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }

  if (Array.isArray(parsed)) {
    return parsed.map((element) => {
      if (Array.isArray(element) && element[0] === 'wrb.fr') return extractUrl(element[2]);
      return extractUrl(element);
    });
  }

  // 兜底：多行 JSON 的情形
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('['))
    .map((line) => {
      try {
        return extractUrl(JSON.parse(line));
      } catch {
        return extractUrl(line);
      }
    });
}