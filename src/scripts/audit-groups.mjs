#!/usr/bin/env node
/**
 * 从一份快照生成 LLM 分组人工审计页（离线 HTML）。
 *
 *   node src/scripts/audit-groups.mjs                         # 读 data/latest.json
 *   node src/scripts/audit-groups.mjs --in data/snapshots/xxx.json
 *   node src/scripts/audit-groups.mjs --limit 30 --min-countries 2
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { collectAuditEvents, renderAuditHtml } from '../lib/audit-groups.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

function parseArgs(argv) {
  const opts = {
    input: 'data/latest.json',
    out: 'data/review/llm-audit.html',
    minCountries: 2,
    limit: 0,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--in') opts.input = argv[++i] || opts.input;
    else if (arg === '--out') opts.out = argv[++i] || opts.out;
    else if (arg === '--min-countries') opts.minCountries = Math.max(2, Number(argv[++i]) || 2);
    else if (arg === '--limit') opts.limit = Math.max(0, Number(argv[++i]) || 0);
    else if (arg === '--help' || arg === '-h') {
      console.log(`
用法: node src/scripts/audit-groups.mjs [选项]

  --in <file>           快照 JSON，默认 data/latest.json
  --out <file>          审计页输出，默认 data/review/llm-audit.html
  --min-countries <n>   至少多少国同簇才进入审计，默认 2
  --limit <n>           只取前 n 个簇（按国家数降序），默认全部
`);
      process.exit(0);
    } else {
      console.error(`未知参数: ${arg}`);
      process.exit(1);
    }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv);
  const inputPath = path.resolve(ROOT, opts.input);
  const snapshot = JSON.parse(await readFile(inputPath, 'utf8'));
  const events = collectAuditEvents(snapshot, {
    minCountries: opts.minCountries,
    limit: opts.limit,
  });
  const html = renderAuditHtml({ snapshot, events });
  const outPath = path.resolve(ROOT, opts.out);
  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, html, 'utf8');

  const match = snapshot.model?.match || {};
  console.log(`聚类路径：${match.used || 'unknown'}${match.provider ? `（${match.provider}）` : ''}`);
  if (match.used !== 'llm') {
    console.log('提示：当前快照不是 LLM 分组结果；要审计 LLM 分组，先确认 model.match.used = "llm"。');
  }
  console.log(`多国簇 ${events.length} 个（至少 ${opts.minCountries} 国）`);
  for (const [index, event] of events.slice(0, 10).entries()) {
    console.log(`  ${String(index + 1).padStart(2, '0')}. ${event.countryCount} 国 ${event.memberCount} 条 :: ${event.labelZh || event.label}`);
  }
  if (events.length > 10) console.log(`  …其余 ${events.length - 10} 个见审计页`);
  console.log(`已写出 ${path.relative(ROOT, outPath)}`);
  console.log('在浏览器打开该 HTML 逐簇判定，导出 JSON 即为审计记录。');
}

main().catch((error) => {
  console.error('生成审计页失败：', error.message);
  process.exit(1);
});
