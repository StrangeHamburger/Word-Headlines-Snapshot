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
const OPENAI_RETRIES = 1;
const OPENAI_RETRY_DELAY_MS = 300;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 只有网络错误、限流和 5xx 值得重试；401/400 这种配置错误重试也不会好。 */
function isRetryableTranslationError(error) {
  const status = error?.status;
  if (typeof status === 'number') {
    return status === 408 || status === 425 || status === 429 || status >= 500;
  }
  return true;
}

const SYSTEM_PROMPT = [
  '你是新闻标题翻译器。把用户给你的 JSON 数组里的每条标题翻译成简体中文。',
  '要求：保持新闻标题的简洁语气；专有名词用通行译名；不要添加解释、编号或标点改动。',
  '无论原文是日语、韩语、俄语、英语还是其他语言，都必须真正翻译成简体中文，不得原样返回外文。',
  '只输出一个 JSON 数组，元素是与输入一一对应的中文字符串，不要输出任何其他内容。',
].join('\n');

/** 判断模型返回是否明显没翻（空、原样复读、仍主要是日文假名/韩文/西里尔文）。 */
function isSuspiciousTranslation(source, translated, lang) {
  if (!translated) return true;
  const src = String(source || '').trim();
  const out = String(translated || '').trim();
  if (!out) return true;
  if (src && out === src) return true;

  const langBase = String(lang || '').toLowerCase().split(/[-_]/)[0];
  const kana = (out.match(/[\u3040-\u30FF]/g) || []).length;
  const hangul = (out.match(/[\uAC00-\uD7AF\u1100-\u11FF]/g) || []).length;
  const cjk = (out.match(/[\u3400-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/g) || []).length;
  if (langBase === 'ja' && cjk > 0 && kana / cjk > 0.25) return true;
  if (langBase === 'ko' && cjk > 0 && hangul / cjk > 0.25) return true;
  if (langBase === 'ru' && /^[\u0400-\u04FF\s\p{P}]+$/u.test(out)) return true;
  if (langBase && langBase !== 'zh' && !/[\u3400-\u9FFF]/.test(out)) {
    const sourceLetters = (src.match(/\p{L}/gu) || []).length;
    // 一整条外文新闻标题翻完通常应出现汉字；纯品牌短标题除外
    if (sourceLetters > 12) return true;
  }
  return false;
}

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
 * 译名更一致。单批解析失败只作废该批——宁可回退原文，也不错位配对；其它批次照常保留。
 */
async function requestOpenAiBatch(batch, { apiKey, endpoint, model }) {
  const base = String(endpoint || 'https://api.openai.com/v1').replace(/\/+$/, '');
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
    const error = new Error(`翻译接口 HTTP ${response.status}${detail ? `：${detail.slice(0, 120)}` : ''}`);
    error.status = response.status;
    throw error;
  }

  const json = await response.json();
  const content = json.choices?.[0]?.message?.content ?? '';
  const parsed = extractArray(content);
  // 两种失败要分开报：解析不了是"模型没按格式回"，条数不符是"回了但少/多了"，
  // 排障时看的是完全不同的东西。
  if (!parsed) throw new Error('unparseable_response');
  if (parsed.length !== batch.length) throw new Error('count_mismatch');
  return parsed.map((entry) => (typeof entry === 'string' ? entry.trim() || null : null));
}

async function openaiTranslate(
  entries,
  {
    apiKey,
    endpoint,
    model,
    batchSize = OPENAI_BATCH,
    retries = OPENAI_RETRIES,
    retryDelayMs = OPENAI_RETRY_DELAY_MS,
    sleepImpl = sleep,
  },
) {
  // 每批独立记录结果：坏批次只影响自己，之前已经译好的批次绝不跟着作废。
  // 否则总览里一条补翻标题遇到一次 502/格式错误，整份快照都会退回原文。
  const out = new Array(entries.length).fill(null);
  const errors = [];
  const suspicious = [];
  let fatalError = null;

  for (let start = 0; start < entries.length; start += batchSize) {
    if (fatalError) break;
    const batch = entries.slice(start, start + batchSize);
    let translated = null;
    let lastError = null;

    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        translated = await requestOpenAiBatch(batch, { apiKey, endpoint, model });
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        if (!isRetryableTranslationError(error)) {
          fatalError = error;
          break;
        }
        if (attempt < retries) await sleepImpl(retryDelayMs * 2 ** attempt);
      }
    }

    if (translated) {
      for (let index = 0; index < translated.length; index += 1) {
        const entry = batch[index];
        const value = translated[index];
        if (isSuspiciousTranslation(entry.text, value, entry.lang)) {
          // 整批成功但个别位置是空值/原样复读/仍是日文假名：单独重译这一条
          suspicious.push({ index: start + index, entry });
          out[start + index] = null;
        } else {
          out[start + index] = value;
        }
      }
    } else if (lastError) {
      errors.push(String(lastError.message || lastError));
    }
  }

  // 逐条补救：单条请求天然不会错位，失败就保留 null 回退原文
  for (const item of suspicious) {
    let fixed = null;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        const [single] = await requestOpenAiBatch([item.entry], { apiKey, endpoint, model });
        if (single && !isSuspiciousTranslation(item.entry.text, single, item.entry.lang)) {
          fixed = single;
          break;
        }
        if (attempt < retries) await sleepImpl(retryDelayMs * 2 ** attempt);
      } catch (error) {
        if (!isRetryableTranslationError(error)) break;
        if (attempt < retries) await sleepImpl(retryDelayMs * 2 ** attempt);
      }
    }
    if (fixed) {
      out[item.index] = fixed;
    } else if (!errors.includes('item_translate_failed')) {
      errors.push('item_translate_failed');
    }
  }

  return { texts: out, errors };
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
      let errors = [];
      if (provider === 'deepl') {
        texts = await deeplTranslate(entries, {
          apiKey: options.apiKey,
          endpoint: options.endpoint || 'https://api-free.deepl.com',
          target,
        });
      } else if (provider === 'openai') {
        const result = await openaiTranslate(entries, {
          apiKey: options.apiKey,
          endpoint: options.endpoint,
          model: options.model || 'gpt-4o-mini',
          target,
          retries: options.retries,
          retryDelayMs: options.retryDelayMs,
          sleepImpl: options.sleep,
        });
        texts = result.texts;
        errors = result.errors;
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
      const successChars = entries.reduce(
        (sum, entry, index) => sum + (texts[index] ? String(entry.text || '').length : 0),
        0,
      );
      usedChars += successChars;
      if (errors.length > 0) {
        return { texts, provider: name, chars: successChars, error: errors[0], errors };
      }
      return { texts, provider: name, chars: successChars };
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