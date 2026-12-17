/**
 * 正文抓取与摘要（新增能力）。
 *
 * 边界先写清楚：
 *   - **不存储、不转载正文**。抓下来的正文只在内存里用于生成摘要，随即丢弃。
 *   - 摘要由机器生成，页面必须标明"机器摘要，仅供参考，原文以链接为准"。
 *   - 抓不到就**什么都不显示**，不能编、也不能退化成摘抄原文。
 *
 * 为什么不用 readability 之类的库：依赖太重，而我们要的只是"哪段像正文"。
 * 这里的做法是优先读 JSON-LD 的 articleBody，其次取 <article>/<main> 里的段落，
 * 再退回全页段落，最后才做整体去标签兜底；正文不足最小长度直接放弃，不硬编。
 */

import { USER_AGENT } from './constants.mjs';

/** 一次抓取最多取多少字符正文送模型。够概括，也不至于把上下文塞爆。 */
const MAX_INPUT_CHARS = 3000;

/** 正文少于这个长度不值得概括：多半是 cookie 提示、版权行或占位文案。 */
const MIN_BODY_CHARS = 80;

/** 摘要本身的长度边界（字符数，按中文场景设定）。 */
const MIN_SUMMARY_CHARS = 40;
const MAX_SUMMARY_CHARS = 260;
const RETRY_INPUT_CHARS = 1500;
/** 内容不合规（空/太短/太长）最多给两次模型机会；瞬时接口错误可多试一次。 */
const CONTENT_ATTEMPTS = 2;
const SUMMARY_ATTEMPTS = 3;
const SUMMARY_TIMEOUT_MS = 45000;

/** 这些标签里的内容一律不算正文。 */
const NOISE_TAGS = ['script', 'style', 'noscript', 'svg', 'iframe', 'form', 'nav', 'aside', 'footer', 'header'];

/** 明显是站点模板/提示的段落，避免把 cookie 提示、版权行送去概括。 */
const BOILERPLATE_RE =
  /^(?:copyright\b|©|all rights reserved|版权所有|转载请注明|未经(?:许可|授权)|严禁转载|订阅|关注我们|点击订阅|share this|advertisement|相关阅读|related\s*:)/i;
const COOKIE_RE = /\b(?:accept (?:all )?cookies|we use cookies|this (?:web)?site uses cookies|manage (?:your )?cookie)/i;

function decodeEntities(text) {
  const map = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return text
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&([a-z]+);/gi, (match, name) => map[name.toLowerCase()] ?? match);
}

function stripTags(text) {
  return decodeEntities(String(text || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function isBoilerplate(text) {
  return BOILERPLATE_RE.test(text) || COOKIE_RE.test(text);
}

function paragraphsOf(fragment, { minParagraph = 20 } = {}) {
  const out = [];
  const re = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
  let match;
  while ((match = re.exec(String(fragment || ''))) !== null) {
    const text = decodeEntities(match[1].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    // 太短的段落多半是图注、标签、版权行
    if (text.length >= minParagraph && !isBoilerplate(text)) out.push(text);
  }
  return out;
}

function totalLength(paragraphs) {
  return paragraphs.reduce((sum, text) => sum + text.length, 0);
}

/** 收集 JSON-LD 里的 articleBody（可能是对象、数组或 @graph）。 */
function collectArticleBodies(node, out, depth = 0) {
  if (depth > 8 || node === null || node === undefined) return;
  if (Array.isArray(node)) {
    for (const child of node) collectArticleBodies(child, out, depth + 1);
    return;
  }
  if (typeof node !== 'object') return;
  if (typeof node.articleBody === 'string' && node.articleBody.trim()) {
    out.push(node.articleBody);
  } else if (Array.isArray(node.articleBody)) {
    const parts = node.articleBody.filter((part) => typeof part === 'string' && part.trim());
    if (parts.length > 0) out.push(parts.join('\n'));
  }
  for (const value of Object.values(node)) {
    if (value && typeof value === 'object') collectArticleBodies(value, out, depth + 1);
  }
}

function extractJsonLdBodies(html) {
  const bodies = [];
  const re = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = re.exec(String(html || ''))) !== null) {
    let raw = match[1].trim();
    // 有的站点会包一层 HTML 注释
    raw = raw.replace(/^<!--/, '').replace(/-->$/, '').trim();
    if (!raw) continue;
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }
    collectArticleBodies(parsed, bodies);
  }
  return bodies.map(stripTags).filter((text) => text.length >= MIN_BODY_CHARS);
}

function scopedFragments(body, tag) {
  const out = [];
  const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  let match;
  while ((match = re.exec(body)) !== null) out.push(match[1]);
  return out;
}

/**
 * 从 HTML 里抽正文。
 *
 * @param {string} html
 * @returns {{text: string, paragraphs: number}}
 */
export function extractMainText(html) {
  if (!html) return { text: '', paragraphs: 0 };
  const source = String(html);

  // 1. 优先 JSON-LD articleBody（在去 script 之前读取）
  const ldText = extractJsonLdBodies(source).join('\n');
  if (ldText.length >= MIN_BODY_CHARS) {
    return { text: ldText.slice(0, MAX_INPUT_CHARS), paragraphs: 1 };
  }

  let body = source;
  for (const tag of NOISE_TAGS) {
    body = body.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}>`, 'gi'), ' ');
  }
  // 注释与内联样式
  body = body.replace(/<!--[\s\S]*?-->/g, ' ').replace(/\sstyle="[^"]*"/gi, '');

  // 2. 优先 <article>，其次 <main> 范围内的段落
  for (const tag of ['article', 'main']) {
    const scoped = scopedFragments(body, tag).flatMap((fragment) => paragraphsOf(fragment));
    if (totalLength(scoped) >= MIN_BODY_CHARS) {
      return { text: scoped.join('\n').slice(0, MAX_INPUT_CHARS), paragraphs: scoped.length };
    }
  }

  // 3. 全页所有 <p>
  const paragraphs = paragraphsOf(body);
  if (totalLength(paragraphs) >= MIN_BODY_CHARS) {
    const text = paragraphs.join('\n').slice(0, MAX_INPUT_CHARS);
    return { text, paragraphs: paragraphs.length };
  }

  // 4. 页面没有像样的 <p>（不少站点用 div 排版）时退一步：整体去标签后按句切。
  //    同样优先从 <article>/<main> 里取，避免把整页导航/提示混进来。
  const plainScopes = ['article', 'main'].flatMap((tag) =>
    scopedFragments(body, tag).map((fragment) => stripTags(fragment)),
  );
  const candidates = [...plainScopes, stripTags(body)];
  for (const plain of candidates) {
    const cleaned = plain
      .split(/(?<=[。！？!?])|(?<=\.)\s+/)
      .map((sentence) => sentence.trim())
      .filter((sentence) => sentence && !isBoilerplate(sentence))
      .join(' ');
    if (cleaned.length >= MIN_BODY_CHARS) return { text: cleaned.slice(0, MAX_INPUT_CHARS), paragraphs: 1 };
  }
  return { text: '', paragraphs: 0 };
}

const SYSTEM_PROMPT = [
  '你是新闻编辑。用简体中文把给定报道概括成二到四句，约 120 到 200 字，不少于 80 字，不超过 240 字。',
  '交代清楚谁、做了什么、结果如何、关键数字或影响，覆盖报道的主要信息。',
  '只陈述报道中的事实，不加评论、不猜测、不补充报道之外的背景。',
  '只输出概括本身，不要标题、不要前缀、不要引号、不要解释。',
].join('\n');

const RETRY_HINT = '这次请把篇幅严格控制在 100 到 200 字，只保留报道里的核心事实，不要铺垫和重复。';
const SHORT_RETRY_HINT = '这次请补充报道中的关键事实和结果，写成 120 到 200 字、不少于 80 字的中文概括，不要只写一句话。';

function isRetryableError(error) {
  if (typeof error?.status === 'number') return error.status === 429 || error.status >= 500;
  const match = /^HTTP (\d{3})/.exec(String(error?.message || ''));
  if (match) {
    const status = Number(match[1]);
    return status === 429 || status >= 500;
  }
  // 网络错误、超时等默认按瞬时失败处理
  return true;
}

function cleanSummary(content) {
  let text = String(content || '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  text = text.replace(/^(?:机器摘要|内容摘要|摘要|概括|总结)\s*[:：]\s*/, '');
  text = text.replace(/^[-*•]\s+/, '');
  text = text.replace(/^["'“”「」『』]+/, '').replace(/["'“”「」『』]+$/, '').trim();
  return text;
}

function isDegenerateSummary(text) {
  const compact = String(text || '').replace(/\s+/g, '');
  if (compact.length === 0) return true;
  // 模型复读同一个字（如 300 个“啊”）不算有效概括，宁可作废
  return new Set(compact).size / compact.length < 0.18;
}

/**
 * 校验摘要长度。略超上限但句子完整的真实概括，按句末截到上限内收下，
 * 避免只因为多写半句就整条丢弃；复读/无句读的长文本仍判 model_too_long。
 */
function fitSummaryLength(content) {
  if (content.length < MIN_SUMMARY_CHARS) return null;
  if (content.length <= MAX_SUMMARY_CHARS) return content;
  if (isDegenerateSummary(content)) return null;

  const window = content.slice(0, MAX_SUMMARY_CHARS);
  const boundaryRe = /[。！？!?；;]|\.(?=\s|$)/g;
  let cut = -1;
  let match;
  while ((match = boundaryRe.exec(window)) !== null) cut = match.index + match[0].length;
  if (cut >= MIN_SUMMARY_CHARS) return window.slice(0, cut).trim();

  const space = window.lastIndexOf(' ');
  if (space >= MIN_SUMMARY_CHARS) return window.slice(0, space).trim();
  return null;
}

/**
 * 摘要器：走 OpenAI 兼容接口（DeepSeek / 通义 / 智谱 / OpenAI 都行）。
 * 没有密钥时返回 null，调用方据此整体跳过，不做任何降级摘抄。
 */
export function createSummarizer(options = {}) {
  if (!options.apiKey) return null;

  const endpoint = String(options.endpoint || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = options.model || 'gpt-4o-mini';
  const timeoutMs = options.timeoutMs ?? SUMMARY_TIMEOUT_MS;
  const retryDelayMs = options.retryDelayMs ?? 600;
  const sleep = options.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  let charsUsed = 0;

  async function request({ title, text, retryHint }) {
    const hint = retryHint === 'short' ? SHORT_RETRY_HINT : retryHint === 'long' ? RETRY_HINT : '';
    const response = await fetch(`${endpoint}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${options.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 512,
        messages: [
          { role: 'system', content: hint ? `${SYSTEM_PROMPT}\n${hint}` : SYSTEM_PROMPT },
          { role: 'user', content: `标题：${title}\n\n正文：${text}` },
        ],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      const error = new Error(`摘要接口 HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    const json = await response.json();
    return json.choices?.[0]?.message?.content || '';
  }

  async function summarizeDetailed({ title, text }) {
    const originalInput = String(text || '');
    let input = originalInput;
    let retryHint = '';
    let lastStatus = 'model_failed';
    let lastError = null;
    let contentAttempts = 0;

    for (let attempt = 0; attempt < SUMMARY_ATTEMPTS; attempt += 1) {
      try {
        const raw = await request({ title, text: input, retryHint });
        const content = cleanSummary(raw);

        if (!content) {
          lastStatus = 'model_empty';
          lastError = 'model_empty';
        } else {
          const fitted = fitSummaryLength(content);
          if (!fitted) {
            lastStatus = content.length < MIN_SUMMARY_CHARS ? 'model_too_short' : 'model_too_long';
            lastError = lastStatus;
          } else {
            charsUsed += input.length;
            return { summary: fitted, status: 'ok', error: null };
          }
        }
      } catch (error) {
        lastStatus = 'model_failed';
        lastError = String(error?.message || error);
        if (!isRetryableError(error)) break;
      }

      if (attempt < SUMMARY_ATTEMPTS - 1) {
        if (lastStatus === 'model_failed') {
          await sleep(retryDelayMs * 2 ** attempt);
        } else {
          // 内容不合规：最多再给一次机会，并按失败类型改提示词
          contentAttempts += 1;
          if (contentAttempts >= CONTENT_ATTEMPTS) break;
          if (lastStatus === 'model_too_short' || lastStatus === 'model_empty') {
            retryHint = 'short';
            input = originalInput;
          } else {
            retryHint = 'long';
            input = input.slice(0, RETRY_INPUT_CHARS);
          }
        }
      }
    }

    return { summary: null, status: lastStatus, error: lastError };
  }

  async function summarize({ title, text }) {
    const result = await summarizeDetailed({ title, text });
    return result.summary;
  }

  return {
    name: 'openai',
    model,
    summarize,
    summarizeDetailed,
    get charsUsed() {
      return charsUsed;
    },
  };
}

function charsetFromContentType(contentType) {
  const match = /charset\s*=\s*["']?([^\s;"']+)/i.exec(String(contentType || ''));
  return match ? match[1].trim().toLowerCase() : null;
}

function sniffMetaCharset(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const sample = Buffer.from(bytes.subarray(0, 4096)).toString('latin1');
  const direct = /<meta[^>]+charset\s*=\s*["']?\s*([a-z0-9._-]+)/i.exec(sample);
  if (direct) return direct[1].toLowerCase();
  const httpEquiv = /<meta[^>]+content\s*=\s*["'][^"']*charset\s*=\s*([a-z0-9._-]+)/i.exec(sample);
  return httpEquiv ? httpEquiv[1].toLowerCase() : null;
}

function decodeHtmlBuffer(buffer, contentType) {
  const charset = charsetFromContentType(contentType) || sniffMetaCharset(buffer) || 'utf-8';
  try {
    return new TextDecoder(charset, { fatal: false }).decode(buffer);
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(buffer);
  }
}

async function fetchText(url, timeoutMs) {
  const response = await fetch(url, {
    headers: {
      // 表明身份，方便对方站点识别与联系
      'user-agent': USER_AGENT,
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'accept-language': 'en-US,en;q=0.9,zh-CN;q=0.8,*;q=0.6',
      'cache-control': 'no-cache',
      pragma: 'no-cache',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  if (typeof response.arrayBuffer === 'function') {
    const buffer = await response.arrayBuffer();
    return decodeHtmlBuffer(buffer, response.headers?.get?.('content-type') || '');
  }
  return response.text();
}

/**
 * 给展示项抓正文并生成摘要。
 *
 * 只处理**已解析出真实域名**的条目：抓 Google 中转页没有意义。
 * 任何一步失败都只影响该条，绝不抛出——摘要不能阻塞发布。
 *
 * @param {Array} items                展示项（需要 url / titleOriginal）
 * @param {object} options             { summarizer, concurrency, timeoutMs, fetchImpl, retries, retryDelayMs, sleep }
 * @returns {Promise<Map<string, object>>}  url → {summary, provider, status, error}
 */
export async function enrichArticles(items, options = {}) {
  const results = new Map();
  const summarizer = options.summarizer;
  if (!summarizer) return results;

  const candidates = items.filter((item) => item.linkDecoded && /^https?:\/\//.test(item.url || ''));
  if (candidates.length === 0) return results;

  // 同一条 URL 只抓一次：同源转载/同事件共用链接时不重复消耗时间与请求配额
  const targets = [];
  const seenUrls = new Set();
  for (const item of candidates) {
    if (seenUrls.has(item.url)) continue;
    seenUrls.add(item.url);
    targets.push(item);
  }

  const concurrency = Math.max(1, options.concurrency ?? 4);
  const timeoutMs = options.timeoutMs ?? 20000;
  const fetchImpl = options.fetchImpl || fetchText;
  const retries = Math.max(0, options.retries ?? 2);
  const retryDelayMs = options.retryDelayMs ?? 500;
  const sleep = options.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));

  async function fetchWithRetry(url) {
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        return await fetchImpl(url, timeoutMs);
      } catch (error) {
        lastError = error;
        if (attempt >= retries || !isRetryableError(error)) throw error;
        await sleep(retryDelayMs * 2 ** attempt);
      }
    }
    throw lastError;
  }

  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, targets.length) }, async () => {
      while (cursor < targets.length) {
        const item = targets[cursor];
        cursor += 1;

        let html;
        try {
          html = await fetchWithRetry(item.url);
        } catch (error) {
          results.set(item.url, {
            summary: null,
            provider: summarizer.name,
            status: 'fetch_failed',
            error: String(error?.message || error),
          });
          continue;
        }

        const { text, paragraphs } = extractMainText(html);
        if (!text || paragraphs === 0) {
          results.set(item.url, { summary: null, provider: summarizer.name, status: 'no_body', error: 'no_body' });
          continue;
        }

        try {
          let detailed;
          if (typeof summarizer.summarizeDetailed === 'function') {
            detailed = await summarizer.summarizeDetailed({ title: item.titleOriginal, text });
          } else {
            const summary = await summarizer.summarize({ title: item.titleOriginal, text });
            detailed = { summary, status: summary ? 'ok' : 'model_empty', error: summary ? null : 'empty' };
          }
          const summary = detailed.summary || null;
          results.set(item.url, {
            summary,
            provider: summarizer.name,
            status: summary ? 'ok' : detailed.status || 'model_empty',
            error: summary ? null : detailed.error || detailed.status || 'model_empty',
          });
        } catch (error) {
          results.set(item.url, {
            summary: null,
            provider: summarizer.name,
            status: 'model_failed',
            error: String(error?.message || error),
          });
        }
      }
    }),
  );

  return results;
}
