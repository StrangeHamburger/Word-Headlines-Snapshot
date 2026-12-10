/**
 * 翻译（§7.5）。多种 provider 同一接口，密钥缺失时自动降级到 stub。
 *
 * 铁律：**翻译失败绝不阻塞发布**。拿不到译文就回退原文（titleDisplay = titleOriginal），
 * 页面照样出。宁可显示外文标题，也不能因为翻译接口挂了就没有站点。
 *
 * 预算：DeepL 免费版 50 万字符/月，我们按 40 万设闸；超了直接跳过翻译而不是报错。
 */

export const MONTH_CHAR_LIMIT = 400000;

/** 每次请求带多少条标题。太多容易超出输出上限，太少费 token。 */
const OPENAI_BATCH = 20;

const SYSTEM_PROMPT = [
  '你是新闻标题翻译器。把用户给你的 JSON 数组里的每条标题翻译成简体中文。',
  '要求：保持新闻标题的简洁语气；专有名词用通行译名；不要添加解释、编号或标点改动。',
  '只输出一个 JSON 数组，元素是与输入一一对应的中文字符串，不要输出任何其他内容。',
].join('\n');

async function deeplTranslate(entries, { apiKey, endpoint, target }) {
  const texts = entries.map((entry) => entry.text);
  const response = await fetch(`${endpoint}/v2/translate`, {
    method: 'POST',
    headers: {
      Authorization: `DeepL-Auth-Key ${apiKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ text: texts, target_lang: target === 'zh-CN' ? 'ZH' : target }),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`DeepL HTTP ${response.status}`);
  const json = await response.json();
  return (json.translations || []).map((item) => item.text);
}

async function workersAiTranslate(entries, { accountId, apiKey, target }) {
  // m2m100 必须显式给源语言，所以这条路径只能一条一条来
  const out = [];
  for (const entry of entries) {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/meta/m2m100-1.2b`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          text: entry.text,
          source_lang: (entry.lang || 'en').slice(0, 2),
          target_lang: 'zh',
        }),
        signal: AbortSignal.timeout(30000),
      },
    );
    if (!response.ok) throw new Error(`Workers AI HTTP ${response.status}`);
    const json = await response.json();
    out.push(json.result?.translated_text ?? null);
  }
  return out;
}

/**
 * OpenAI 兼容接口（DeepSeek / 通义 / 智谱 / 硅基流动 / OpenAI 都是这个形状）。
 *
 * 一次请求带一批标题，让模型返回等长的 JSON 数组。
 * 为什么成批：45 条标题逐条请求要 45 次往返，成批只要 3 次，且模型能看到上下文，
 * 译名更一致。代价是任何一条解析失败整批作废——宁可回退原文，也不错位配对。
 */
async function openaiTranslate(entries, { apiKey, endpoint, model, target, batchSize = OPENAI_BATCH }) {
  const base = String(endpoint || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const out = [];

  for (let start = 0; start < entries.length; start += batchSize) {
    const batch = entries.slice(start, start + batchSize);

    const response = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: JSON.stringify(batch.map((entry) => entry.text)) },
        ],
      }),
      signal: AbortSignal.timeout(45000),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`翻译接口 HTTP ${response.status}${detail ? `：${detail.slice(0, 120)}` : ''}`);
    }

    const json = await response.json();
    const content = json.choices?.[0]?.message?.content ?? '';
    const parsed = extractArray(content);
    // 两种失败要分开报：解析不了是"模型没按格式回"，条数不符是"回了但少/多了"，
    // 排障时看的是完全不同的东西。
    if (!parsed) throw new Error('unparseable_response');
    if (parsed.length !== batch.length) throw new Error('count_mismatch');
    out.push(...parsed.map((entry) => (typeof entry === 'string' ? entry.trim() || null : null)));
  }

  return out;
}

/**
 * 从模型输出里抠出数组。
 *
 * 现实情况：不是每个兼容实现都支持 response_format，所以模型可能套 ``` 代码块，
 * 也可能回 {"translations": [...]}。抠不出来返回 null。
 */
function extractArray(content) {
  if (!content) return null;

  const cleaned = String(content)
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```$/, '')
    .trim();

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    // 退一步：抓第一个 [ ... ] 片段
    const match = cleaned.match(/\[[\s\S]*\]/);
    if (!match) return null;
    try {
      parsed = JSON.parse(match[0]);
    } catch {
      return null;
    }
  }

  if (parsed && !Array.isArray(parsed) && Array.isArray(parsed.translations)) parsed = parsed.translations;
  return Array.isArray(parsed) ? parsed : null;
}

/** 供测试与外部调用：解析并校验长度，不符合预期就返回 null。 */
export function parseTitleArray(content, expectedLength) {
  const parsed = extractArray(content);
  if (!parsed || parsed.length !== expectedLength) return null;
  return parsed.map((entry) => (typeof entry === 'string' ? entry.trim() || null : null));
}

/**
 * @param {{provider?: 'stub'|'fake'|'deepl'|'workers-ai'|'openai', apiKey?: string,
 *          accountId?: string, endpoint?: string, model?: string, charsUsed?: number}} options
 */
export function createTranslator(options = {}) {
  let provider = options.provider || 'stub';
  let usedChars = options.charsUsed || 0;

  // 没密钥就降级，不要抛错——发布流程不能因为缺密钥中断
  const needsKey = provider === 'deepl' || provider === 'openai';
  const needsAccount = provider === 'workers-ai' && !options.accountId;
  if ((needsKey && !options.apiKey) || needsAccount) {
    provider = 'stub';
  }

  const name = provider;

  async function translate(entries, { target = 'zh-CN' } = {}) {
    const chars = entries.reduce((sum, entry) => sum + String(entry.text || '').length, 0);

    if (usedChars + chars > MONTH_CHAR_LIMIT) {
      return { texts: entries.map(() => null), provider: name, chars: 0, skipped: 'month_budget' };
    }

    if (provider === 'stub') {
      return { texts: entries.map(() => null), provider: name, chars: 0, skipped: 'no_provider' };
    }

    if (provider === 'fake') {
      return {
        texts: entries.map((entry) => `［中译］${entry.text}`),
        provider: name,
        chars,
      };
    }

    try {
      let texts;
      if (provider === 'deepl') {
        texts = await deeplTranslate(entries, {
          apiKey: options.apiKey,
          endpoint: options.endpoint || 'https://api-free.deepl.com',
          target,
        });
      } else if (provider === 'openai') {
        texts = await openaiTranslate(entries, {
          apiKey: options.apiKey,
          endpoint: options.endpoint,
          model: options.model || 'gpt-4o-mini',
          target,
        });
      } else {
        texts = await workersAiTranslate(entries, {
          accountId: options.accountId,
          apiKey: options.apiKey,
          target,
        });
      }
      // 条数对不上说明接口返回异常，整批作废比错配安全
      if (texts.length !== entries.length) {
        return { texts: entries.map(() => null), provider: name, chars: 0, error: 'count_mismatch' };
      }
      usedChars += chars;
      return { texts, provider: name, chars };
    } catch (error) {
      return { texts: entries.map(() => null), provider: name, chars: 0, error: String(error?.message || error) };
    }
  }

  return {
    name,
    translate,
    // 状态页要展示本月已用字符数（§5.5），跨运行累积由 buildStatus 负责
    get charsUsed() {
      return usedChars;
    },
  };
}