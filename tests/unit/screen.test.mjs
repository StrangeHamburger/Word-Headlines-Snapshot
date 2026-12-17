import test from 'node:test';
import assert from 'node:assert/strict';

import { createScreen, mergeRulesets, validateRuleset } from '../../src/lib/screen.mjs';

const ruleset = {
  rules: [
    { id: 'cjk', kind: 'term', severity: 'soft', terms: ['坠机现场'], note: '中文子串' },
    { id: 'latin', kind: 'term', severity: 'soft', terms: ['beheading'] },
    { id: 'en-only', kind: 'term', severity: 'soft', langs: ['en'], terms: ['shooting'] },
    { id: 're', kind: 'regex', severity: 'soft', pattern: '(minor|underage)\\s+(victim|abuse)', flags: 'iu' },
    { id: 'hard-rule', kind: 'term', severity: 'hard', terms: ['forbidden-token'] },
  ],
  whitelist: { terms: ['whitelisted phrase'] },
};

test('CJK 用子串匹配', () => {
  const engine = createScreen(ruleset);
  assert.equal(engine.screen('某地坠机现场画面曝光', 'zh').hit, true);
  assert.equal(engine.screen('某地坠机', 'zh').hit, false);
});

test('拉丁文字用词边界，不会被更长单词误命中', () => {
  const engine = createScreen({ rules: [{ id: 'war', severity: 'soft', terms: ['war'] }] });
  assert.equal(engine.screen('War in Europe', 'en').hit, true);
  // software 里含 war，但不应命中
  assert.equal(engine.screen('New software release', 'en').hit, false);
  // 标点分隔应命中
  assert.equal(engine.screen('war, again', 'en').hit, true);
});

test('西里尔文字按 Unicode 词边界匹配', () => {
  const engine = createScreen({ rules: [{ id: 'ru', severity: 'soft', terms: ['Путин'] }] });
  assert.equal(engine.screen('Путин прибыл в Пекин', 'ru').hit, true);
  assert.equal(engine.screen('Путинский мост открыт', 'ru').hit, false, '不应命中更长单词');
  assert.equal(engine.screen('Встреча с Путиным прошла', 'ru').hit, false, '词形变化需显式列别名');
});

test('langs 限定规则的生效语言', () => {
  const engine = createScreen(ruleset);
  assert.equal(engine.screen('shooting downtown', 'en').hit, true);
  assert.equal(engine.screen('shooting downtown', 'de').hit, false);
  // 不传 lang 时只匹配通配规则
  assert.equal(engine.screen('shooting downtown').hit, false);
});

test('regex 规则可用，且坏正则不会让编译崩溃', () => {
  const engine = createScreen(ruleset);
  assert.equal(engine.screen('underage victim identified', 'en').hit, true);
  assert.equal(engine.screen('underage suspect', 'en').hit, false);

  const broken = createScreen({ rules: [{ id: 'bad', severity: 'soft', kind: 'regex', pattern: '([' }] });
  assert.equal(broken.screen('anything', 'en').hit, false);
  assert.equal(broken.ruleCount, 0);
});

test('大小写与空白归一化', () => {
  const engine = createScreen(ruleset);
  assert.equal(engine.screen('  BEHEADING   video  ', 'en').hit, true);
  // NFKC：全角字母归一化后仍能命中
  assert.equal(engine.screen('ｂｅｈｅａｄｉｎｇ', 'en').hit, true);
});

test('弯引号、长破折号与带地区语言码不会让规则漏判', () => {
  const engine = createScreen({
    rules: [
      { id: 'en-tw', kind: 'term', severity: 'hard', langs: ['en'], terms: ["Taiwan's president", 'US-Taiwan'] },
      { id: 'zh-tw', kind: 'term', severity: 'hard', langs: ['zh'], terms: ['涉台'] },
    ],
  });
  assert.equal(engine.screen('Taiwan’s president visits Pacific allies', 'en-US').severity, 'hard');
  assert.equal(engine.screen('US–Taiwan talks resume', 'en').severity, 'hard');
  assert.equal(engine.screen('外交部回应涉台问题', 'zh-CN').severity, 'hard');
});

test('白名单只压 soft，压不住 hard', () => {
  const engine = createScreen(ruleset);
  const suppressed = engine.screen('beheading whitelisted phrase', 'en');
  assert.equal(suppressed.hit, false);
  assert.equal(suppressed.whitelisted, true);

  const hard = engine.screen('forbidden-token whitelisted phrase', 'en');
  assert.equal(hard.hit, true);
  assert.equal(hard.severity, 'hard');
});

test('簇级筛查：任一成员命中则整簇命中', () => {
  const engine = createScreen(ruleset);
  const cluster = [
    { title: 'Ordinary story', lang: 'en' },
    { title: '另一条普通标题', lang: 'zh' },
    { title: '坠机现场最新消息', lang: 'zh' },
  ];
  const verdict = engine.screenCluster(cluster);
  assert.equal(verdict.hit, true);
  assert.equal(verdict.matched.length, 1);

  const clean = engine.screenCluster([{ title: 'Ordinary story', lang: 'en' }]);
  assert.equal(clean.hit, false);
});

test('簇级筛查按标题文字补语言线索，不受 RSS 语言标签误导', () => {
  const engine = createScreen({
    rules: [
      { id: 'ja-tw', kind: 'term', severity: 'hard', langs: ['ja'], terms: ['台湾問題'] },
    ],
  });
  assert.equal(engine.screenCluster([{ title: '米中会談で台湾問題を協議', lang: 'en' }]).severity, 'hard');
  assert.equal(engine.screenCluster([{ title: '台湾問題', lang: 'en' }]).severity, 'hard');
});

test('validateRuleset 找出结构性错误', () => {
  assert.deepEqual(validateRuleset({ rules: [] }), []);
  assert.deepEqual(
    validateRuleset({ rules: [{ id: 'a', severity: 'soft', terms: ['x'] }] }),
    [],
  );

  const problems = validateRuleset({
    rules: [
      { id: 'a', severity: 'nope', terms: ['x'] },
      { id: 'a', severity: 'soft', terms: ['y'] },
      { severity: 'soft', terms: ['z'] },
      { id: 'r', severity: 'soft', kind: 'regex', pattern: '([' },
      { id: 'e', severity: 'soft', terms: [] },
    ],
  });
  const joined = problems.join('\n');
  assert.match(joined, /severity 必须是 hard 或 soft/);
  assert.match(joined, /id 重复/);
  assert.match(joined, /缺少 id/);
  assert.match(joined, /无法编译/);
  assert.match(joined, /非空的 terms/);
});

test('仓库自带的规则文件合法，且默认不含 hard 规则', async () => {
  const { readFile } = await import('node:fs/promises');
  const raw = await readFile(new URL('../../src/config/sensitive.json', import.meta.url), 'utf8');
  const parsed = JSON.parse(raw);
  assert.deepEqual(validateRuleset(parsed), []);
  const hard = (parsed.rules || []).filter((rule) => rule.severity === 'hard');
  assert.equal(hard.length, 0, '默认规则集不应自动剔除任何内容');
});

test('mergeRulesets 合并全局与本地规则，运行时与预检口径一致', () => {
  const base = { version: 1, rules: [{ id: 'a', severity: 'soft', terms: ['x'] }], whitelist: { terms: ['ok'] } };
  const local = { rules: [{ id: 'b', severity: 'hard', terms: ['y'] }], whitelist: { terms: ['ok2'] } };
  const merged = mergeRulesets(base, local);
  assert.deepEqual(merged.rules.map((r) => r.id), ['a', 'b']);
  assert.deepEqual(merged.whitelist.terms, ['ok', 'ok2']);
  assert.deepEqual(mergeRulesets(base, null).rules.map((r) => r.id), ['a']);
});