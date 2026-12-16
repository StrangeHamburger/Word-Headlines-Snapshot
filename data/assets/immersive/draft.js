/* 轨道编辑台交互增强（生产版，由设计稿同步）
   1) 共识星座：把「N 国同报」变成可见的国家点阵
   2) 导览按钮文案：说明按钮会发生什么
*/
(function () {
  'use strict';

  var latestIndex = null;
  var REGION_BY_CODE = {
    CN: 'asia', JP: 'asia', KR: 'asia', IN: 'asia', ID: 'asia',
    US: 'americas', CA: 'americas', MX: 'americas', BR: 'americas',
    GB: 'europe', DE: 'europe', FR: 'europe', IT: 'europe', ES: 'europe', RU: 'europe',
    AU: 'oceania', ZA: 'africa'
  };

  function regionOf(code) {
    // 优先读取页面渲染出的地区（新增国家无需改脚本），旧配置作为兜底
    try {
      var el = document.querySelector('.country[data-code="' + code + '"], .country-choice[data-code="' + code + '"]');
      var attr = el && el.getAttribute ? el.getAttribute('data-region') : '';
      if (attr) return attr;
    } catch (_) {}
    return REGION_BY_CODE[code] || 'other';
  }

  /* 1) 共识星座 ---------------------------------------------------------- */
  function buildDots(codes) {
    var wrap = document.createElement('span');
    wrap.className = 'consensus-dots';
    wrap.setAttribute('aria-hidden', 'true');
    var total = codes.length;
    var columns = total <= 3 ? total : (total <= 6 ? 3 : 5);
    var rows = Math.ceil(total / columns);
    var boxW = Math.min(45, Math.max(14, columns * 8 + 5));
    wrap.style.height = (rows * 10 + 5) + 'px';
    wrap.style.flexBasis = boxW + 'px';
    wrap.style.width = boxW + 'px';
    codes.forEach(function (code, i) {
      var dot = document.createElement('i');
      var region = regionOf(code);
      var row = Math.floor(i / columns);
      var col = i % columns;
      var rowCount = row === rows - 1 ? (total - row * columns) : columns;
      var offset = (columns - rowCount) * 3.4;
      var x = offset + col * 8 + (row % 2 ? 2.2 : 0);
      var y = row * 10 + ((i * 5 + row) % 3);
      dot.className = 'consensus-dot r-' + region;
      dot.style.setProperty('--x', x.toFixed(1));
      dot.style.setProperty('--y', y.toFixed(1));
      dot.style.setProperty('--i', i);
      dot.title = code;
      wrap.appendChild(dot);
    });
    return wrap;
  }

  function enhanceConsensusEvents() {
    var links = window.EVENT_LINKS || {};
    Array.prototype.forEach.call(document.querySelectorAll('.overview-event'), function (item) {
      var id = item.getAttribute('data-event');
      var event = links[id];
      var meta = item.querySelector('.overview-event-meta');
      if (!event || !meta || meta.dataset.enhanced === '1') return;
      var codes = Array.isArray(event.codes) ? event.codes.slice() : [];
      if (!codes.length) return;
      var metaText = meta.querySelector('strong');
      var countryText = meta.textContent.replace(metaText ? metaText.textContent : '', '').trim();
      meta.textContent = '';
      meta.appendChild(buildDots(codes));
      var text = document.createElement('span');
      text.className = 'overview-event-meta-text';
      var strong = document.createElement('strong');
      strong.textContent = (event.count || codes.length) + ' 国样本同报';
      var names = document.createElement('span');
      names.className = 'overview-event-countries';
      names.textContent = countryText;
      text.appendChild(strong);
      text.appendChild(names);
      meta.appendChild(text);
      meta.dataset.enhanced = '1';

      item.addEventListener('mouseenter', function () { item.classList.add('is-hot'); });
      item.addEventListener('mouseleave', function () { item.classList.remove('is-hot'); });
      item.addEventListener('focusin', function () { item.classList.add('is-hot'); });
      item.addEventListener('focusout', function () { item.classList.remove('is-hot'); });
    });
  }

  /* 3) 摘要纸面：列出同题样本国 ---------------------------------------- */
  function countryNames() {
    var map = {};
    var points = window.POINTS || [];
    points.forEach(function (p) { if (p && p.code) map[p.code] = p.name; });
    return map;
  }

  function activeEventIdFromDrawer() {
    var drawer = document.getElementById('story-dialog');
    if (drawer && drawer.dataset && drawer.dataset.eventId) return drawer.dataset.eventId;
    var titleEl = document.getElementById('story-dialog-title');
    if (!titleEl) return '';
    // 兜底：极少数情况下没有写入 data-event-id，再按标题反查
    var title = titleEl.textContent.trim();
    if (!title) return '';
    var items = document.querySelectorAll('.headline[data-event]');
    for (var i = 0; i < items.length; i++) {
      var t = items[i].querySelector('.headline-title');
      if (t && t.textContent.trim() === title) return items[i].getAttribute('data-event') || '';
    }
    return '';
  }

  function currentHeadlineCode() {
    var d0 = document.getElementById('story-dialog');
    if (d0 && d0.dataset && d0.dataset.currentCode) return d0.dataset.currentCode;
    var titleEl = document.getElementById('story-dialog-title');
    if (!titleEl) return '';
    var title = titleEl.textContent.trim();
    if (!title) return '';
    var items = document.querySelectorAll('.headline[data-event]');
    for (var i = 0; i < items.length; i++) {
      var t = items[i].querySelector('.headline-title');
      if (t && t.textContent.trim() === title) {
        var c = items[i].closest ? items[i].closest('.country') : null;
        return c ? (c.getAttribute('data-code') || '') : '';
      }
    }
    return '';
  }

  function updateDrawerContext() {
    var drawer = document.getElementById('story-dialog');
    var meta = document.getElementById('story-dialog-meta');
    if (!drawer || !meta) return;
    var existing = drawer.querySelector('.draft-same-event');
    var open = drawer.classList.contains('is-summary-open') || document.body.classList.contains('is-summary-open');
    var eventId = open ? activeEventIdFromDrawer() : '';
    var links = window.EVENT_LINKS || {};
    var event = eventId ? links[eventId] : null;
    var names = countryNames();
    var codes = event && Array.isArray(event.codes) ? event.codes.filter(function (code) { return !!names[code]; }) : [];
    var current = currentHeadlineCode();
    if (current && codes.indexOf(current) === -1) codes.unshift(current);
    var indexForEvent = latestIndex && latestIndex[eventId] ? latestIndex[eventId] : null;
    // 只保留真正可切换的国家（最新快照全部 15 条里有对应报道），不再显示点不动的假按钮
    var entries = [];
    var fallbackSummary = '';
    if (indexForEvent) {
      var idxKeys = Object.keys(indexForEvent);
      for (var fi = 0; fi < idxKeys.length; fi++) {
        var fit = indexForEvent[idxKeys[fi]];
        if (fit && fit.summary) { fallbackSummary = fit.summary; break; }
      }
    }
    codes.forEach(function (code) {
      var isCurrent = code === current;
      var dataItem = indexForEvent ? indexForEvent[code] : null;
      var domTarget = (!isCurrent && !dataItem) ? document.querySelector('.country[data-code="' + code + '"] .headline[data-event="' + eventId + '"] .headline-link') : null;
      if (domTarget && domTarget.dataset.directLink) domTarget = null;
      if (!isCurrent && !dataItem && !domTarget) return;
      entries.push({ code: code, isCurrent: isCurrent, item: dataItem || null, target: domTarget || null });
    });
    var key = event && codes.length >= 2 ? eventId + '|' + (indexForEvent ? 'full' : 'dom') + '|' + entries.map(function (e) { return e.code + (e.isCurrent ? '*' : '') + (e.item ? '+' : ''); }).join(',') : '';
    if (!key) {
      if (existing) existing.remove();
      syncSummaryPaperLayer();
      return;
    }
    // 内容没变就不重建，避免触发自身观察器循环
    if (existing && existing.dataset.key === key) {
      syncSummaryPaperLayer();
      return;
    }
    if (existing) existing.remove();
    var row = document.createElement('div');
    row.className = 'draft-same-event';
    row.dataset.key = key;
    var label = document.createElement('span');
    label.className = 'draft-same-event-label';
    row.appendChild(label);
    entries.forEach(function (entry) {
      var code = entry.code, isCurrent = entry.isCurrent;
      var switchable = !isCurrent && !!(entry.item || entry.target);
      var chip = document.createElement(switchable ? 'button' : 'span');
      if (switchable) chip.type = 'button';
      chip.className = 'draft-same-chip' + (isCurrent ? ' is-current' : '');
      chip.setAttribute('data-code', code);
      chip.title = isCurrent ? names[code] + ' · 当前正在查看' : names[code] + ' · 点击切换到该国对同一事件的报道';
      if (isCurrent) chip.setAttribute('aria-current', 'true');
      var dot = document.createElement('i');
      dot.className = 'r-' + regionOf(code);
      var name = document.createElement('span');
      name.textContent = names[code];
      chip.appendChild(dot);
      chip.appendChild(name);
      if (switchable) {
        chip.addEventListener('click', function () {
          if (drawer.dataset.lensSwitching === '1') return;
          drawer.dataset.lensSwitching = '1';
          var B = window.__WHS_DRAFT__;
          var flat = document.getElementById('flatmap');
          var reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          var doSwitch = function () {
            if (entry.item && B && typeof B.openSummaryFromData === 'function') B.openSummaryFromData(code, entry.item, eventId, fallbackSummary);
            else if (entry.target) entry.target.click();
          };
          drawer.classList.remove('is-switching-out', 'is-switching-in');
          if (reduce) { doSwitch(); drawer.dataset.lensSwitching = '0'; return; }
          void drawer.offsetWidth;
          // 两段式镜头切换：旧版面与点阵向左淡出 → 更新国家/文字/点阵 → 新版面从右滑入
          drawer.classList.add('is-switching-out');
          if (flat) flat.classList.add('is-lens-out');
          setTimeout(function () {
            doSwitch();
            drawer.classList.remove('is-switching-out');
            drawer.classList.add('is-switching-in');
            if (flat) { flat.classList.remove('is-lens-out'); flat.classList.add('is-lens-in'); }
            setTimeout(function () {
              drawer.classList.remove('is-switching-in');
              if (flat) flat.classList.remove('is-lens-in');
              drawer.dataset.lensSwitching = '0';
            }, 560);
          }, 170);
        });
      }
      row.appendChild(chip);
    });
    var switchableCount = row.querySelectorAll('button.draft-same-chip').length;
    label.textContent = switchableCount > 0 ? '同题样本国 · 点击切换镜头' : '同题样本国';
    meta.insertAdjacentElement('afterend', row);
    syncSummaryPaperLayer();
  }

  /* 晨报纸面层：与暗夜摘要同内容双图层，随破晓进度从下往上显影。
     每一帧都只有「亮字暗底」或「深字亮底」两种可读组合，不会出现灰字灰底的中段。 */
  function syncSummaryPaperLayer() {
    var drawer = document.getElementById('story-dialog');
    if (!drawer) return;
    var layer = drawer.querySelector('.summary-paper-layer');
    if (!layer) {
      layer = document.createElement('div');
      layer.className = 'summary-paper-layer';
      layer.setAttribute('aria-hidden', 'true');
      drawer.appendChild(layer);
    }
    var frag = document.createDocumentFragment();
    Array.prototype.forEach.call(drawer.children, function (child) {
      if (child === layer) return;
      var c = child.cloneNode(true);
      if (c.id) {
        if (c.id === 'story-dialog-summary-text') c.classList.add('clone-summary-text');
        c.removeAttribute('id');
      }
      Array.prototype.forEach.call(c.querySelectorAll('[id]'), function (el) {
        if (el.id === 'story-dialog-summary-text') el.classList.add('clone-summary-text');
        el.removeAttribute('id');
      });
      Array.prototype.forEach.call(c.querySelectorAll('button,a,input,select,textarea,[tabindex]'), function (el) {
        el.setAttribute('tabindex', '-1');
        el.setAttribute('aria-hidden', 'true');
      });
      frag.appendChild(c);
    });
    layer.textContent = '';
    layer.appendChild(frag);
  }

  /* 摘要操作区：主操作显示国家对照数，次操作显示来源域名，配图标与动效 */
  function enhanceSummaryActions() {
    var drawer = document.getElementById('story-dialog');
    if (!drawer) return;
    var archive = document.getElementById('story-dialog-archive');
    if (archive) {
      var eventId = activeEventIdFromDrawer();
      var ev = eventId ? (window.EVENT_LINKS || {})[eventId] : null;
      var count = ev ? (ev.count || (ev.codes && ev.codes.length) || 0) : 0;
      var key = 'arch|' + (eventId || '') + '|' + count;
      if (archive.dataset.actKey !== key) {
        archive.textContent = '';
        var main = document.createElement('span');
        main.className = 'act-main';
        main.textContent = '查看事件档案';
        archive.appendChild(main);
        if (count >= 2) {
          var sub = document.createElement('small');
          sub.className = 'act-sub';
          sub.textContent = count + ' 国对照';
          archive.appendChild(sub);
        }
        var arrow = document.createElement('i');
        arrow.className = 'act-arrow';
        arrow.setAttribute('aria-hidden', 'true');
        arrow.textContent = '→';
        archive.appendChild(arrow);
        archive.dataset.actKey = key;
      }
    }
    var source = document.getElementById('story-dialog-source');
    if (source) {
      var href = source.getAttribute('href') || '';
      var domain = '';
      try { domain = new URL(href, location.href).hostname.replace(/^www\./, ''); } catch (e) {}
      var key2 = 'src|' + href;
      if (source.dataset.actKey !== key2) {
        source.textContent = '';
        var main2 = document.createElement('span');
        main2.className = 'act-main';
        main2.textContent = '读原文';
        source.appendChild(main2);
        if (domain) {
          var sub2 = document.createElement('small');
          sub2.className = 'act-sub';
          sub2.textContent = domain;
          source.appendChild(sub2);
        }
        var arrow2 = document.createElement('i');
        arrow2.className = 'act-arrow';
        arrow2.setAttribute('aria-hidden', 'true');
        arrow2.textContent = '↗';
        source.appendChild(arrow2);
        source.dataset.actKey = key2;
      }
    }
  }

  function watchDrawer() {
    var drawer = document.getElementById('story-dialog');
    var meta = document.getElementById('story-dialog-meta');
    var title = document.getElementById('story-dialog-title');
    if (!drawer || !meta || !title) return;
    var pending = false;
    var schedule = function () {
      if (pending) return;
      pending = true;
      setTimeout(function () {
        pending = false;
        updateDrawerContext();
        enhanceSummaryActions();
        syncSummaryPaperLayer();
      }, 0);
    };
    var observer = new MutationObserver(function (mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var t = mutations[i].target;
        var el = t && t.nodeType === 1 ? t : (t && t.parentElement);
        if (el && el.closest && el.closest('.summary-paper-layer')) continue;
        schedule();
        return;
      }
    });
    observer.observe(drawer, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    document.addEventListener('click', schedule, true);
    schedule();
    setTimeout(schedule, 600);
  }

  /* 4) 国家读数：按快照时刻换算当地时间 -------------------------------- */
  var TZ_OFFSET = {
    CN: 8, JP: 9, KR: 9, IN: 5.5, ID: 7,
    US: -5, CA: -5, MX: -6, BR: -3,
    GB: 0, DE: 1, FR: 1, IT: 1, ES: 1, RU: 3,
    AU: 11, ZA: 2
  };

  function periodOf(hour) {
    if (hour >= 5 && hour < 8) return '清晨';
    if (hour >= 8 && hour < 12) return '上午';
    if (hour >= 12 && hour < 14) return '正午';
    if (hour >= 14 && hour < 18) return '下午';
    if (hour >= 18 && hour < 22) return '入夜';
    return '深夜';
  }

  function localTimeText(code) {
    var offset = TZ_OFFSET[code];
    if (typeof offset !== 'number') {
      // 未来新增国家时：用经度估算时区，保证功能不因缺少硬编码而消失
      var points = window.POINTS || [];
      for (var i = 0; i < points.length; i++) {
        if (points[i] && points[i].code === code && typeof points[i].lon === 'number') {
          offset = Math.round(points[i].lon / 15);
          break;
        }
      }
    }
    var base = Date.parse(window.SNAPSHOT_SLOT || '');
    if (typeof offset !== 'number' || isNaN(base)) return '';
    var local = new Date(base + offset * 3600000);
    var h = local.getUTCHours();
    var m = local.getUTCMinutes();
    // 明确标注按快照时刻换算，避免被误认为当前实时本地时间
    return '快照当地 ' + (local.getUTCMonth() + 1) + '/' + local.getUTCDate() + ' ' + String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ' · ' + periodOf(h);
  }

  function updateLocalTime() {
    var readout = document.getElementById('location-readout');
    if (!readout) return;
    var el = document.getElementById('draft-location-local');
    if (!el) {
      el = document.createElement('span');
      el.id = 'draft-location-local';
      el.className = 'location-local';
      var btn = document.getElementById('world-view');
      readout.insertBefore(el, btn || null);
    }
    var current = document.querySelector('.country.is-current');
    var code = current ? current.getAttribute('data-code') : '';
    var text = code ? localTimeText(code) : '';
    if (text) {
      el.textContent = text;
      el.hidden = false;
      el.title = '按本期快照时刻换算，不是当前实时时间';
      el.setAttribute('aria-label', text + '，按本期快照时刻换算，不是当前实时时间');
    } else {
      el.textContent = '';
      el.hidden = true;
    }
  }

  function watchLocalTime() {
    var coords = document.getElementById('location-coordinates');
    if (!coords) return;
    var observer = new MutationObserver(function () { setTimeout(updateLocalTime, 0); });
    observer.observe(coords, { childList: true, characterData: true, subtree: true });
    document.addEventListener('click', function () { setTimeout(updateLocalTime, 0); }, true);
    window.addEventListener('hashchange', function () { setTimeout(updateLocalTime, 0); });
    updateLocalTime();
    setTimeout(updateLocalTime, 700);
  }

  /* 5) 关于 / 状态页：补上全站统一顶栏 ---------------------------------- */
  function enhanceStaticPages() {
    var path = (location.pathname.split('/').pop() || 'index.html').toLowerCase().replace(/\.html$/, '');
    if (path !== 'about' && path !== 'status') return;
    if (document.querySelector('.bar, .topbar')) return;
    var isAbout = path === 'about';
    document.body.classList.add('page-static', isAbout ? 'page-about' : 'page-status');
    var bar = document.createElement('header');
    bar.className = 'bar static-bar';
    var brand = document.createElement('a');
    brand.className = 'brand';
    brand.href = 'index.html';
    brand.textContent = '世界头条切片';
    var label = document.createElement('span');
    label.className = 'archive-label';
    label.textContent = isAbout ? '方法 / 关于本站' : '数据状态';
    var nav = document.createElement('nav');
    nav.className = 'bar-nav';
    nav.setAttribute('aria-label', '站点');
    [['index.html', '首页'], ['event.html', '事件档案'], ['about.html', '方法'], ['status.html', '状态'], ['about.html#credits', '素材']].forEach(function (item) {
      var a = document.createElement('a');
      a.href = item[0];
      a.textContent = item[1];
      a.className = 'lnk' + ((isAbout && item[1] === '方法') || (!isAbout && item[1] === '状态') ? ' is-current' : '');
      nav.appendChild(a);
    });
    bar.appendChild(brand);
    bar.appendChild(label);
    bar.appendChild(nav);
    document.body.insertBefore(bar, document.body.firstChild);
  }

  /* 6) 国家页：议题指纹（本国前 15 条 vs 世界基线） -------------------- */
  var TOPIC_LABEL = {
    politics: '政治', economy: '经济', conflict: '冲突', justice: '司法',
    migration: '移民', climate: '气候', society: '社会', tech: '科技',
    health: '健康', sports: '体育', culture: '文化', disaster: '灾害', other: '其他'
  };
  var TOPIC_DESC = {
    politics: '选举、政府与政策', economy: '市场、贸易与就业', conflict: '战争、安全与军事', justice: '法院、犯罪与调查',
    migration: '边境、难民与移民', climate: '气候、能源与环境', society: '教育、社会与民生', tech: '科技、网络与 AI',
    health: '医疗与公共卫生', sports: '体育赛事', culture: '文化与娱乐', disaster: '灾害与事故', other: '其他主题'
  };
  // 未来 topics.json 增加新主题时：页面注入 TOPIC_LABELS，脚本自动合并标签与顺序
  if (window.TOPIC_LABELS && typeof window.TOPIC_LABELS === 'object') {
    Object.keys(window.TOPIC_LABELS).forEach(function (k) {
      if (!TOPIC_LABEL[k] && window.TOPIC_LABELS[k]) TOPIC_LABEL[k] = window.TOPIC_LABELS[k];
    });
  }
  var TOPIC_ORDER = Object.keys(TOPIC_LABEL).filter(function (k) { return k !== 'other'; });
  TOPIC_ORDER.push('other');

  function topicShares(country) {
    var counts = {};
    var total = 0;
    (country.items || []).forEach(function (item) {
      var topic = item && item.topic;
      if (!topic) return;
      // 新议题不在标签表里时归入「其他」，不把未知条目从占比里丢掉
      var key = TOPIC_LABEL[topic] ? topic : 'other';
      counts[key] = (counts[key] || 0) + 1;
      total += 1;
    });
    var shares = {};
    Object.keys(counts).forEach(function (k) { shares[k] = counts[k] / total; });
    return { shares: shares, total: total };
  }

  function buildFingerprints(data) {
    var countries = data && Array.isArray(data.countries) ? data.countries : [];
    if (!countries.length) return;
    var totals = {};
    var grandTotal = 0;
    var baselineN = 0;
    countries.forEach(function (c) {
      var t = topicShares(c);
      if (!t.total) return;
      baselineN += 1;
      grandTotal += t.total;
      Object.keys(t.shares).forEach(function (k) { totals[k] = (totals[k] || 0) + t.shares[k] * t.total; });
    });
    var baseline = {};
    Object.keys(totals).forEach(function (k) { baseline[k] = totals[k] / grandTotal; });
    var topics = TOPIC_ORDER.filter(function (t) { return totals[t]; });
    topics.sort(function (a, b) { return baseline[b] - baseline[a]; });
    if (topics.length < 2) return;

    countries.forEach(function (c) {
      var article = document.querySelector('.country[data-code="' + c.code + '"]');
      if (!article || article.querySelector('.draft-fingerprint')) return;
      var t = topicShares(c);
      if (!t.total) return;
      var max = 0.01;
      topics.forEach(function (k) { max = Math.max(max, baseline[k] || 0, t.shares[k] || 0); });

      var box = document.createElement('section');
      box.className = 'draft-fingerprint';
      box.setAttribute('aria-label', '议题指纹');

      var head = document.createElement('div');
      head.className = 'fp-head';
      var title = document.createElement('span');
      title.className = 'fp-title';
      title.textContent = '议题指纹';
      var legend = document.createElement('span');
      legend.className = 'fp-legend';
      legend.innerHTML = '<i class="fp-key-bar"></i>本国<i class="fp-key-line"></i>世界基线';

      var offset = c.agendaOffset || {};
      var shift = document.createElement('span');
      shift.className = 'fp-shift';
      if (offset.note) {
        var noteText = document.createElement('span');
        noteText.textContent = offset.note;
        shift.appendChild(noteText);
        if (offset.topRise && offset.topRise[0] && typeof offset.topRise[0].delta === 'number') {
          var b = document.createElement('b');
          b.textContent = '+' + (offset.topRise[0].delta * 100).toFixed(1);
          shift.appendChild(b);
        }
      } else if (typeof offset.value === 'number') {
        shift.classList.add('is-calm');
        shift.textContent = '与多数国家接近';
      } else {
        // 没有偏移数据时不伪造结论
        shift.hidden = true;
      }
      head.appendChild(title);
      head.appendChild(legend);
      head.appendChild(shift);
      box.appendChild(head);

      var chart = document.createElement('div');
      chart.className = 'fp-chart';
      var readout = document.createElement('div');
      readout.className = 'fp-readout';
      readout.setAttribute('aria-live', 'polite');
      var defaultReadout = '按本国前 15 条样本统计 · 点击柱形查看含义';
      var pctText = function (v) { return (Math.round(v * 1000) / 10).toFixed(1) + '%'; };
      var detailText = function (topic, cur, base) {
        var diff = (cur - base) * 100;
        var rel = Math.abs(diff) < 0.05 ? '与基线持平' : (diff > 0 ? '高 ' + diff.toFixed(1) + ' 个百分点' : '低 ' + Math.abs(diff).toFixed(1) + ' 个百分点');
        return (TOPIC_LABEL[topic] || topic) + '（' + (TOPIC_DESC[topic] || '相关报道') + '）：本国 ' + pctText(cur) + ' · 世界基线 ' + pctText(base) + ' · ' + rel;
      };
      readout.textContent = defaultReadout;
      var lockedCol = null;
      var topRiseTopic = offset.topRise && offset.topRise[0] ? offset.topRise[0].topic : '';
      // 只展示本国真正出现的主题（以及偏移最大的主题），不再用零占比主题占位；默认只显示最重要的 5 项
      var shown = topics.filter(function (k) { return (t.shares[k] || 0) > 0 || k === topRiseTopic; });
      if (!shown.length) shown = topics.slice(0, 4);
      var primaryCount = Math.min(5, shown.length);
      shown.forEach(function (k, idx) {
        var cur = t.shares[k] || 0;
        var base = baseline[k] || 0;
        var col = document.createElement('button');
        col.type = 'button';
        col.className = 'fp-col' + (k === topRiseTopic ? ' is-rise' : '') + (idx >= primaryCount ? ' is-extra' : '');
        col.title = detailText(k, cur, base);
        col.setAttribute('aria-label', detailText(k, cur, base) + '。点击锁定');
        var track = document.createElement('span');
        track.className = 'fp-track';
        var bar = document.createElement('i');
        bar.className = 'fp-bar';
        bar.style.height = Math.max(2, Math.round(cur / max * 100)) + '%';
        var line = document.createElement('i');
        line.className = 'fp-base';
        line.style.bottom = Math.round(base / max * 100) + '%';
        track.appendChild(bar);
        track.appendChild(line);
        var label = document.createElement('span');
        label.className = 'fp-label';
        label.textContent = TOPIC_LABEL[k] || k;
        col.appendChild(track);
        col.appendChild(label);
        col.addEventListener('mouseenter', function () { readout.textContent = detailText(k, cur, base); });
        col.addEventListener('focus', function () { readout.textContent = detailText(k, cur, base); });
        col.addEventListener('mouseleave', function () { if (!lockedCol) readout.textContent = defaultReadout; });
        col.addEventListener('blur', function () { if (!lockedCol) readout.textContent = defaultReadout; });
        col.addEventListener('click', function () {
          var was = lockedCol === col;
          if (lockedCol) lockedCol.classList.remove('is-locked');
          lockedCol = was ? null : col;
          if (lockedCol) {
            lockedCol.classList.add('is-locked');
            readout.textContent = detailText(k, cur, base);
          } else {
            readout.textContent = defaultReadout;
          }
        });
        chart.appendChild(col);
      });
      box.appendChild(chart);
      box.appendChild(readout);
      if (shown.length > primaryCount) {
        var more = document.createElement('button');
        more.type = 'button';
        more.className = 'fp-more';
        more.textContent = '展开全部 ' + shown.length + ' 项议题';
        more.addEventListener('click', function () {
          var open = box.classList.toggle('is-expanded');
          more.textContent = open ? '收起议题' : '展开全部 ' + shown.length + ' 项议题';
        });
        box.appendChild(more);
      }
      var header = article.querySelector('.country-header');
      if (header) header.insertAdjacentElement('afterend', box);
    });
  }

  /* 6b) 国家注记：原位平滑展开，下方内容连续移动 */
  function toggleInstrumentInline(d) {
    var body = d.querySelector('.badge-body');
    if (!body) return;
    var reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var isOpen = d.classList.contains('is-open');
    if (isOpen) {
      d.classList.remove('is-open');
      if (reduce) { d.open = false; body.style.height = ''; return; }
      body.style.height = body.scrollHeight + 'px';
      void body.offsetWidth;
      body.style.height = '0px';
      setTimeout(function () { if (!d.classList.contains('is-open')) { d.open = false; body.style.height = ''; } }, 430);
      return;
    }
    // 平滑收起其它已展开的注记（不改变版面列数，下面内容连续移动）
    Array.prototype.forEach.call(document.querySelectorAll('.badge.is-instrument.is-open'), function (o) { if (o !== d) toggleInstrumentInline(o); });
    d.open = true;
    d.classList.add('is-open');
    if (reduce) { body.style.height = ''; return; }
    body.style.height = 'auto';
    var target = body.scrollHeight;
    body.style.height = '0px';
    void body.offsetWidth;
    body.style.height = target + 'px';
    setTimeout(function () { if (d.classList.contains('is-open')) body.style.height = 'auto'; }, 460);
  }

  function enhanceInstrumentsBasic() {
    Array.prototype.forEach.call(document.querySelectorAll('.country-badges'), function (wrap) {
      wrap.classList.add('draft-instruments');
      Array.prototype.forEach.call(wrap.querySelectorAll('.badge'), function (d) {
        if (d.dataset.instrument === '1') return;
        var sum = d.querySelector('summary');
        if (!sum) return;
        d.classList.add('is-instrument');
        var text = sum.textContent.trim();
        sum.textContent = '';
        var label = document.createElement('span');
        label.className = 'inst-label';
        label.textContent = text;
        sum.appendChild(label);
        if (d.classList.contains('is-info')) {
          d.classList.add('instrument-agenda');
          var body = d.querySelector('.badge-body');
          var m = body ? /差异值\s*([\d.]+)/.exec(body.textContent) : null;
          var val = m ? parseFloat(m[1]) : 0.05;
          var gauge = document.createElement('span');
          gauge.className = 'agenda-gauge';
          var mark = document.createElement('i');
          mark.style.setProperty('--v', String(Math.max(0.04, Math.min(1, val / 0.22))));
          gauge.appendChild(mark);
          sum.appendChild(gauge);
          var chev = document.createElement('span');
          chev.className = 'inst-chevron';
          sum.appendChild(chev);
        } else if (d.classList.contains('is-alert')) {
          d.classList.add('instrument-shift');
          var wave = document.createElement('span');
          wave.className = 'shift-wave';
          for (var i = 0; i < 7; i++) wave.appendChild(document.createElement('i'));
          sum.appendChild(wave);
          var chev2 = document.createElement('span');
          chev2.className = 'inst-chevron';
          sum.appendChild(chev2);
        } else {
          d.classList.add('instrument-silent');
        }
        d.dataset.instrument = '1';
        sum.addEventListener('click', function (e) {
          e.preventDefault();
          toggleInstrumentInline(d);
        });
      });
    });
  }

  function enrichInstruments(data) {
    if (!data || !Array.isArray(data.countries)) return;
    var byCode = {};
    data.countries.forEach(function (c) { if (c && c.code) byCode[c.code] = c; });
    Array.prototype.forEach.call(document.querySelectorAll('.instrument-shift'), function (d) {
      if (d.dataset.meters === '1') return;
      var article = d.closest ? d.closest('.country') : null;
      var code = article ? article.getAttribute('data-code') : '';
      var c = byCode[code];
      var sh = c && c.suddenShift;
      if (!sh || sh.isShift !== true) return;
      var body = d.querySelector('.badge-body');
      if (!body || typeof sh.setDistance !== 'number') return;
      var meters = document.createElement('div');
      meters.className = 'shift-meters';
      [['事件集合', sh.setDistance, 1], ['议题结构', sh.topicDistance, 0.5]].forEach(function (row) {
        if (typeof row[1] !== 'number' || isNaN(row[1])) return;
        var meter = document.createElement('span');
        meter.className = 'shift-meter';
        var name = document.createElement('em');
        name.textContent = row[0];
        var bar = document.createElement('i');
        var fill = document.createElement('b');
        fill.style.width = Math.round(Math.max(0, Math.min(1, row[1] / row[2])) * 100) + '%';
        bar.appendChild(fill);
        var out = document.createElement('output');
        out.textContent = row[1].toFixed(2);
        meter.appendChild(name);
        meter.appendChild(bar);
        meter.appendChild(out);
        meters.appendChild(meter);
      });
      if (meters.children.length) {
        body.appendChild(meters);
        d.dataset.meters = '1';
      }
    });
  }

  /* 6c) 返回世界视图：轻量单行 · 升回轨道键（点击先播放 0.36s 轨道回撤动画） */
  function enhanceReturnButton() {
    var btn = document.getElementById('world-view');
    if (!btn || btn.dataset.enhanced === '1') return;
    btn.textContent = '';
    var icon = document.createElement('span');
    icon.className = 'orbit-return-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = '<i></i><b></b>';
    var text = document.createElement('span');
    text.className = 'orbit-return-text';
    text.textContent = '返回世界总览';
    btn.appendChild(icon);
    btn.appendChild(text);
    btn.setAttribute('aria-label', '升回轨道，返回世界总览');
    btn.dataset.enhanced = '1';
    document.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('#world-view') : null;
      if (!b) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (b.dataset.returning === '1') return;
      b.dataset.returning = '1';
      var labelEl = b.querySelector('.orbit-return-text');
      var originalLabel = labelEl ? labelEl.textContent : '';
      var readout = b.closest ? b.closest('.location-readout') : null;
      if (labelEl) labelEl.textContent = '正在升空…';
      b.classList.add('is-returning');
      if (readout) readout.classList.add('is-returning');
      setTimeout(function () {
        b.dataset.returning = '';
        b.classList.remove('is-returning');
        if (readout) readout.classList.remove('is-returning');
        if (labelEl) labelEl.textContent = originalLabel || '返回世界总览';
        if (window.__WHS_DRAFT__ && typeof window.__WHS_DRAFT__.worldView === 'function') window.__WHS_DRAFT__.worldView();
      }, 420);
    }, true);
  }

  function enhanceFingerprint() {
    if (!document.querySelector('.country')) return;
    var run = function () {
      if (typeof window.fetch !== 'function') return;
      fetch('latest.json', { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (data) {
          if (!data) return;
          var idx = {};
          (data.countries || []).forEach(function (c) {
            (c.items || []).forEach(function (it) {
              if (!it || !it.eventId) return;
              (idx[it.eventId] = idx[it.eventId] || {})[c.code] = it;
            });
          });
          latestIndex = idx;
          buildFingerprints(data);
          enrichInstruments(data);
          // 快照数据到达后刷新已打开摘要的同题国家镜头，让所有在 15 条样本内出现的国家都可切换
          updateDrawerContext();
          enhanceSummaryActions();
          syncSummaryPaperLayer();
        })
        .catch(function () {});
    };
    if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 1200 });
    else setTimeout(run, 350);
  }

  /* 7) 摘要背景微视差：鼠标移动时背景点阵轻微跟随 */
  function enhanceLunarParallax() {
    var drawer = document.getElementById('story-dialog');
    if (!drawer) return;
    if (typeof window.matchMedia !== 'function') return;
    if (!window.matchMedia('(hover:hover)').matches || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var reset = function () {
      drawer.style.setProperty('--lunar-x', '0px');
      drawer.style.setProperty('--lunar-y', '0px');
    };
    drawer.addEventListener('pointermove', function (e) {
      if (!document.body.classList.contains('is-summary-open')) return;
      var r = drawer.getBoundingClientRect();
      if (!r.width || !r.height) return;
      var nx = Math.max(-0.5, Math.min(0.5, (e.clientX - r.left) / r.width - 0.5));
      var ny = Math.max(-0.5, Math.min(0.5, (e.clientY - r.top) / r.height - 0.5));
      drawer.style.setProperty('--lunar-x', (nx * 12).toFixed(1) + 'px');
      drawer.style.setProperty('--lunar-y', (ny * 9).toFixed(1) + 'px');
    });
    drawer.addEventListener('pointerleave', reset);
    drawer.addEventListener('pointercancel', reset);
  }

  /* 8) 通用按钮反馈：按下时从指针位置扩散一圈细微涟漪；所有按钮共用 */
  function enhanceRipples() {
    var reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;
    document.addEventListener('pointerdown', function (e) {
      var target = e.target && e.target.closest ? e.target.closest('button, .story-dialog-primary, .story-dialog-secondary, .world-view') : null;
      if (!target || target.disabled) return;
      var r = target.getBoundingClientRect();
      if (!r.width || !r.height) return;
      var size = Math.max(r.width, r.height) * 1.5;
      var span = document.createElement('span');
      span.className = 'ui-ripple';
      span.style.width = size + 'px';
      span.style.height = size + 'px';
      span.style.left = (e.clientX - r.left - size / 2).toFixed(1) + 'px';
      span.style.top = (e.clientY - r.top - size / 2).toFixed(1) + 'px';
      target.classList.add('has-ui-ripple');
      target.appendChild(span);
      setTimeout(function () { if (span.parentNode) span.parentNode.removeChild(span); }, 620);
    }, { passive: true });
  }

  function init() {
    enhanceRipples();
    enhanceStaticPages();
    enhanceLunarParallax();
    enhanceInstrumentsBasic();
    enhanceReturnButton();
    enhanceConsensusEvents();
    watchDrawer();
    watchLocalTime();
    enhanceFingerprint();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
