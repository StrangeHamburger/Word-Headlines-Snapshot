/**
 * 可选的 LLM 聚类（§8.6）。
 *
 * 为什么需要它：跨语言同事件判定卡在"同一政治故事的不同侧面"上——向量余弦
 * 分不开 0.77 的真报与 0.77 的无关新闻。LLM 读得懂"这是同一个事件吗"，
 * 而它只需要**一次请求**：把当天 200 条标题作为整体交给模型分组，
 * 不逐对判定，也不引入新的向量模型。
 *
 * 边界（必须遵守）：
 *   1. 没有密钥、请求失败、输出不合法 → 返回 null，调用方回退到向量聚类。
 *      聚类质量可以降级，发布不能中断。
 *   2. 输出必须覆盖每个编号且不重复；不合法重试一次，仍不行就放弃。
 *   3. 结果按"模型 + 提示词版本 + 全部标题"哈希缓存。同一份输入只请求一次，
 *      重跑快照不会变，也不会因为模型采样漂移。
 *   4. 只负责"谁和谁同组"；凝聚力、代表性标题仍由向量算（clustersFromGroups）。
 */

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** 提示词或校验规则变了就加一，避免旧缓存被当成新结果。 */
const PROMPT_VERSION = 'v1';

/** 一次请求能处理的条数上限。17 国 × 15 条 = 255；含筛查回补候选池 17 × 25 = 425，再留余量。 */
const MAX_ITEMS = 500;

const SYSTEM_PROMPT = [
  '你是新闻事件聚类器。用户给你一份 JSON 数组，元素是 {i, c, t}：i 是编号，c 是国家代码，t 是新闻标题（可能是任何语言）。',
  '把指向同一现实事件的标题放进同一组。同一事件的直接后续（判决、回应、伤亡更新、抗议）算同一组；',
  '只是同一主题、同一个人物或同一个国家、但事件不同，必须分开。',
  '硬性要求：每个编号必须且只能出现一次；只输出一个 JSON 对象，形如 {"groups":[[0,3,7],[1],[2,4]]}，不要输出任何解释。',
].join('\n');

const RETRY_PROMPT = [
  '你上一次的输出无法解析为合法分组。',
  '请只输出 JSON 对象 {"groups":[[...],...]}，并且确保 0 到 N-1 每个编号恰好出现一次。',
].join('\n');

function sha1(text) {
  return createHash('sha1').update(text).digest('hex');
}

/** 从模型输出里抠出 {"groups": [...]}。抠不出来返回 null。 */
export function parseGroups(content, expectedCount) {
  if (!content) return null;
  const cleaned = String(content)
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```$/, '')
    .trim();

  let parsed = null;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const groups = Array.isArray(parsed.groups) ? parsed.groups : parsed;
  if (!Array.isArray(groups)) return null;

  const seen = new Set();
  const out = [];
  for (const group of groups) {
    if (!Array.isArray(group) || group.length === 0) return null;
    const clean = [];
    for (const value of group) {
      if (!Number.isInteger(value) || value < 0 || value >= expectedCount) return null;
      if (seen.has(value)) return null;
      seen.add(value);
      clean.push(value);
    }
    out.push(clean);
  }
  if (seen.size !== expectedCount) return null;
  // 组的顺序稳定下来：按组内最小编号排序
  out.sort((a, b) => Math.min(...a) - Math.min(...b));
  return out;
}

/**
 * @param {{apiKey?: string, endpoint?: string, model?: string, cacheDir?: string,
 *          timeoutMs?: number, fetchImpl?: Function}} options
 */
export function createLlmMatcher(options = {}) {
  const apiKey = options.apiKey || '';
  const model = options.model || '';
  const endpoint = String(options.endpoint || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const cacheDir = options.cacheDir || null;
  const timeoutMs = options.timeoutMs || 120000;
  const doFetch = options.fetchImpl || fetch;

  const enabled = Boolean(apiKey && model);

  async function readCache(key) {
    if (!cacheDir) return null;
    try {
      const raw = await readFile(path.join(cacheDir, `${key}.json`), 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed.groups) ? parsed.groups : null;
    } catch {
      return null;
    }
  }

  async function writeCache(key, groups) {
    if (!cacheDir) return;
    try {
      await mkdir(cacheDir, { recursive: true });
      await writeFile(
        path.join(cacheDir, `${key}.json`),
        JSON.stringify({ model, prompt: PROMPT_VERSION, groups }),
        'utf8',
      );
    } catch {
      // 缓存写不进去不影响本次结果
    }
  }

  async function request(rows, messages) {
    const response = await doFetch(`${endpoint}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 4096,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: JSON.stringify(rows) },
          ...messages,
        ],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`match HTTP ${response.status}${detail ? `：${detail.slice(0, 120)}` : ''}`);
    }
    const json = await response.json();
    return json.choices?.[0]?.message?.content ?? '';
  }

  /**
   * @param {Array<{country: string, titleOriginal?: string, title?: string}>} items
   * @returns {Promise<{groups: number[][], cached: boolean}|null>}
   */
  async function group(items) {
    if (!enabled) return null;
    if (items.length === 0 || items.length > MAX_ITEMS) return null;

    const titles = items.map((item) => item.titleOriginal || item.title || '');
    const key = sha1([model, PROMPT_VERSION, ...titles].join('\u0000'));

    const cached = await readCache(key);
    if (cached) return { groups: cached, cached: true };

    const rows = items.map((item, index) => ({
      i: index,
      c: item.country || '',
      t: titles[index],
    }));

    try {
      let content = await request(rows, []);
      let groups = parseGroups(content, items.length);
      if (!groups) {
        content = await request(rows, [{ role: 'user', content: RETRY_PROMPT }]);
        groups = parseGroups(content, items.length);
      }
      if (!groups) return null;
      await writeCache(key, groups);
      return { groups, cached: false };
    } catch (err) {
      return null;
    }
  }

  return {
    name: enabled ? `llm:${model}` : 'llm:off',
    enabled,
    group,
  };
}
