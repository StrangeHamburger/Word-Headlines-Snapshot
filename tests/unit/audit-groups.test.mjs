import test from 'node:test';
import assert from 'node:assert/strict';

import { collectAuditEvents, renderAuditHtml } from '../../src/lib/audit-groups.mjs';

function sampleSnapshot() {
  return {
    slot: '2026-12-15T06:00:00.000Z',
    algorithmVersion: '1.0.0-test',
    model: { match: { used: 'llm', provider: 'llm:deepseek-chat', model: 'deepseek-chat' } },
    countries: [
      {
        code: 'US',
        name: '美国',
        items: [
          {
            eventId: 'evt_a',
            titleOriginal: 'Flood hits Tokyo',
            titleDisplay: '洪水袭击东京',
            lang: 'en',
            publisher: 'AP',
            linkDecoded: true,
            url: 'https://ap.example.com/a',
            topic: 'climate',
            matchConfidence: 0.91,
          },
          { eventId: 'evt_single', titleOriginal: 'Local only', titleDisplay: 'Local only', lang: 'en' },
        ],
      },
      {
        code: 'JP',
        name: '日本',
        items: [
          {
            eventId: 'evt_a',
            titleOriginal: '東京で洪水',
            titleDisplay: '東京で洪水',
            lang: 'ja',
            publisher: 'NHK',
            linkDecoded: false,
            matchConfidence: 0.88,
          },
        ],
      },
      {
        code: 'GB',
        name: '英国',
        items: [
          {
            eventId: 'evt_b',
            titleOriginal: 'Budget passes',
            titleDisplay: '预算通过',
            lang: 'en',
            publisher: 'BBC',
            linkDecoded: true,
            url: 'https://bbc.example.com/b',
          },
          {
            eventId: 'evt_b',
            titleOriginal: 'Budget reaction',
            titleDisplay: '预算反应',
            lang: 'en',
            publisher: 'Sky',
            linkDecoded: true,
          },
        ],
      },
      {
        code: 'DE',
        name: '德国',
        items: [{ eventId: 'evt_b', titleOriginal: 'Haushalt verabschiedet', lang: 'de' }],
      },
    ],
  };
}

test('审计收集：只保留多国簇，按国家数排序，同国多条不重复计国家', () => {
  const events = collectAuditEvents(sampleSnapshot());
  assert.deepEqual(events.map((event) => event.eventId), ['evt_b', 'evt_a']);
  const b = events[0];
  assert.equal(b.countryCount, 2);
  assert.equal(b.memberCount, 3);
  const a = events[1];
  assert.equal(a.countryCount, 2);
  assert.equal(a.memberCount, 2);
  assert.equal(a.labelZh, '洪水袭击东京');
  assert.equal(a.members.find((member) => member.country === 'JP').url, null, '未还原链接不给 url');
});

test('审计收集：minCountries 与 limit 生效', () => {
  const events = collectAuditEvents(sampleSnapshot(), { limit: 1 });
  assert.equal(events.length, 1);
  assert.equal(events[0].eventId, 'evt_b');
  assert.deepEqual(collectAuditEvents(sampleSnapshot(), { minCountries: 3 }), []);
});

test('审计页：快照未保存译文的成员可用外部中文映射补齐', () => {
  const snapshot = sampleSnapshot();
  const events = collectAuditEvents(snapshot, { zhMap: { 'Haushalt verabschiedet': '预算获得通过' } });
  const de = events.find((event) => event.eventId === 'evt_b').members.find((member) => member.country === 'DE');
  assert.equal(de.titleDisplay, '预算获得通过');
  const html = renderAuditHtml({ snapshot, events });
  assert.ok(html.includes('<p class="zh">预算获得通过</p>'));
});

test('审计页包含成员原文、转义、非 LLM 警告与统计脚本', () => {
  const snapshot = sampleSnapshot();
  snapshot.countries[0].items[0].titleOriginal = '<img src=x onerror=alert(1)>';
  const events = collectAuditEvents(snapshot);
  const html = renderAuditHtml({ snapshot, events });
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes('同一事件'));
  assert.ok(html.includes('不同事件'));
  assert.ok(html.includes('id="progress"'));
  assert.ok(html.includes('scrollIntoView'), '导出后应滚动到导出框，避免用户以为没反应');
  assert.ok(html.includes('localStorage'));
  assert.ok(html.includes('data-event="evt_a"'));
  assert.ok(!html.includes('（不是 LLM 分组）'));

  const vectorHtml = renderAuditHtml({
    snapshot: { ...snapshot, model: { match: { used: 'vector' } } },
    events,
  });
  assert.ok(vectorHtml.includes('不是 LLM 分组'));
});
