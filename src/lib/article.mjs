/**
 * 正文抓取与摘要（新增能力）。
 *
 * 边界先写清楚：
 *   - **不存储、不转载正文**。抓下来的正文只在内存里用于生成摘要，随即丢弃。
 *   - 摘要由机器生成，页面必须标明"机器摘要，仅供参考，原文以链接为准"。
 *   - 抓不到就**什么都不显示**，不能编、也不能退化成摘抄原文。
 *
 * 为什么不用 readability 之类的库：依赖太重，而我们要的只是"哪段像正文"。
 * 这里的做法是去掉导航/脚本/页脚后，取段落文本最长的那一段连续区域。
 */

/** 一次抓取最多取多少字符正文送模型。够概括，也不至于把上下文塞爆。 */
const MAX_INPUT_CHARS = 3000;

/** 这些标签里的内容一律不算正文。 */
const NOISE_TAGS = ['script', 'style', 'noscript', 'svg', 'iframe', 'form', 'nav', 'aside', 'footer', 'header'];

function decodeEntities(text) {
  const map = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return text
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&([a-z]+);/gi, (match, name) => map[name.toLowerCase()] ?? match);
}

/**
 * 从 HTML 里抽正文。
 *
 * @param {string} html
 * @returns {{text: string, paragraphs: number}}
 */
export function extractMainText(html) {
  if (!html) return { text: '', paragraphs: 0 };

  let body = String(html);
  for (const tag of NOISE_TAGS) {
    body = body.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}>`, 'gi'), ' ');
  }
  // 注释与内联样式
  body = body.replace(/<!--[\s\S]*?-->/g, ' ').replace(/\sstyle="[^"]*"/gi, '');

  const paragraphs = [];
  const re = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
  let match;
  while ((match = re.exec(body)) !== null) {
    const text = decodeEntities(match[1].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    // 太短的段落多半是图注、标签、版权行
    if (text.length >= 20) paragraphs.push(text);
  }

  // 页面没有 <p>（不少站点用 div 排版）时退一步：整体去标签后按句切
  if (paragraphs.length === 0) {
    const plain = decodeEntities(body.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (plain.length >= 20) return { text: plain.slice(0, MAX_INPUT_CHARS), paragraphs: 1 };
    return { text: '', paragraphs: 0 };
  }

  const text = paragraphs.join('\n').slice(0, MAX_INPUT_CHARS);
  return { text, paragraphs: paragraphs.length };
}

const SYSTEM_PROMPT = [
  '你是新闻编辑。用简体中文把给定报道概括成二到四句，约 120 到 200 字，不少于 80 字，不超过 240 字。',
  '交代清楚谁、做了什么、结果如何、关键数字或影响，覆盖报道的主要信息。',
  '只陈述报道中的事实，不加评论、不猜测、不补充报道之外的背景。',
  '只输出概括本身，不要标题、不要前缀、不要引号、不要解释。',
].join('\n');

/**
 * 摘要器：走 OpenAI 兼容接口（DeepSeek / 通义 / 智谱 / OpenAI 都行）。
 * 没有密钥时返回 null，调用方据此整体跳过，不做任何降级摘抄。
 */
export function createSummarizer(options = {}) {
  if (!options.apiKey) return null;

  const endpoint = String(options.endpoint || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = options.model || 'gpt-4o-mini';
  let charsUsed = 0;

  async function summarize({ title, text }) {
    const response = await fetch(`${endpoint}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${options.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: `标题：${title}\n\n正文：${text}` },
        ],
      }),
      signal: AbortSignal.timeout(45000),
    });

    if (!response.ok) throw new Error(`摘要接口 HTTP ${response.status}`);
    const json = await response.json();
    const content = (json.choices?.[0]?.message?.content || '').trim();

    // 过长的回答多半是模型没听话，整条作废比截断安全
    if (!content || content.length > 260) return null;

    charsUsed += text.length;
    return content.replace(/^["'「『]|["'」』]$/g, '').trim();
  }

  return {
    name: 'openai',
    model,
    summarize,
    get charsUsed() {
      return charsUsed;
    },
  };
}

async function fetchText(url, timeoutMs) {
  const response = await fetch(url, {
    headers: {
      // 表明身份，方便对方站点识别与联系
      'user-agent': 'WorldHeadlinesSnapshot/1.0 (+https://github.com/StrangeHamburger/Word-Headlines-Snapshot)',
      accept: 'text/html,application/xhtml+xml',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

/**
 * 给展示项抓正文并生成摘要。
 *
 * 只处理**已解析出真实域名**的条目：抓 Google 中转页没有意义。
 * 任何一步失败都只影响该条，绝不抛出——摘要不能阻塞发布。
 *
 * @param {Array} items                展示项（需要 url / titleOriginal）
 * @param {object} options             { summarizer, concurrency, timeoutMs, fetchImpl }
 * @returns {Promise<Map<string, object>>}  url → {summary, provider, error}
 */
export async function enrichArticles(items, options = {}) {
  const results = new Map();
  const summarizer = options.summarizer;
  if (!summarizer) return results;

  const targets = items.filter((item) => item.linkDecoded && /^https?:\/\//.test(item.url || ''));
  if (targets.length === 0) return results;

  const concurrency = Math.max(1, options.concurrency ?? 3);
  const timeoutMs = options.timeoutMs ?? 15000;
  const fetchImpl = options.fetchImpl || fetchText;

  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, targets.length) }, async () => {
      while (cursor < targets.length) {
        const item = targets[cursor];
        cursor += 1;

        try {
          const html = await fetchImpl(item.url, timeoutMs);
          const { text, paragraphs } = extractMainText(html);
          if (!text || paragraphs === 0) {
            results.set(item.url, { summary: null, error: 'no_body' });
            continue;
          }
          const summary = await summarizer.summarize({ title: item.titleOriginal, text });
          results.set(item.url, { summary: summary || null, provider: summarizer.name, error: summary ? null : 'empty' });
        } catch (error) {
          results.set(item.url, { summary: null, error: String(error?.message || error) });
        }
      }
    }),
  );

  return results;
}