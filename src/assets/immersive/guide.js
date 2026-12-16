/* 本期导览（动态导览键，生产版，由设计稿同步）
   章节数、标题、镜头全部来自当前页面数据；不写死 5 章。
   - 2–8 章：桌面外圈刻度，可悬停预览、点击跳章、键盘切换
   - 1 章：单键，不画刻度
   - >8 章：收起刻度，改章节票根条
   - 手机：点击发报键展开章节票根
*/
(function () {
  'use strict';
  var B = window.__WHS_DRAFT__;
  if (!B) return;

  var REGION_BY_CODE = {
    CN: 'asia', JP: 'asia', KR: 'asia', IN: 'asia', ID: 'asia',
    US: 'americas', CA: 'americas', MX: 'americas', BR: 'americas',
    GB: 'europe', DE: 'europe', FR: 'europe', IT: 'europe', ES: 'europe', RU: 'europe',
    AU: 'oceania', ZA: 'africa'
  };

  function regionOf(code) {
    try {
      var el = document.querySelector('.country[data-code="' + code + '"]');
      var attr = el && el.getAttribute ? el.getAttribute('data-region') : '';
      if (attr) return attr;
    } catch (_) {}
    return REGION_BY_CODE[code] || 'other';
  }

  var root = null, dial = null, arcEl = null, ticksEl = null, centerBtn = null, previewEl = null, beadEl = null, moonTipEl = null, lastTipPct = 0;
  var metaEl = null, menuBtn = null, sheetEl = null, slateEl = null;
  var ringProgress = null, playToggle = null, playPanel = null;
  var model = null, signature = '';
  var hoverIndex = -1, hoverPct = -1, sheetOpen = false;
  var extraEventId = '';
  var lastKey = '';
  var slateTimer = 0;
  var dragState = null, pressState = null, suppressTickClick = false;

  function isMobile() { return window.innerWidth <= 760; }
  function links() { return window.EVENT_LINKS || {}; }
  function eventTitle(ev) {
    return (ev && (ev.label || ev.translation || ev.original)) || '未命名事件';
  }
  function eventCount(ev) {
    return (ev && (ev.count || (ev.codes && ev.codes.length))) || 0;
  }
  function esc(s) { return String(s == null ? '' : s); }
  function fmtDuration(sec) {
    if (sec < 60) return sec + ' 秒';
    var m = Math.floor(sec / 60), s = sec % 60;
    return s ? m + ' 分 ' + s + ' 秒' : m + ' 分钟';
  }
  function countryNames() {
    var map = {};
    (window.POINTS || []).forEach(function (p) { if (p && p.code) map[p.code] = p.name; });
    return map;
  }

  function readModel() {
    var L = links();
    var events = [], seen = {};
    Array.prototype.forEach.call(document.querySelectorAll('.overview-event-link'), function (b) {
      var id = b.getAttribute('data-event');
      if (!id || !L[id] || seen[id]) return;
      seen[id] = true;
      events.push(id);
    });
    var stops = [];
    // 一条新闻 = 一章；取消固定镜头/分镜，各章沿连续旋转路径衔接
    events.forEach(function (id, ei) {
      var dur = typeof B.playbackDurationForEvent === 'function' ? B.playbackDurationForEvent(id) : 4800;
      var global = typeof B.isGlobalEvent === 'function' ? B.isGlobalEvent(id) : false;
      stops.push({ id: id, eventIndex: ei + 1, shotIndex: 0, shotCount: 1, duration: dur, global: global });
    });
    var totalMs = stops.reduce(function (sum, s) { return sum + s.duration; }, 0);
    return { events: events, stops: stops, totalSeconds: Math.round(totalMs / 1000), links: L };
  }

  function ensureModel(force) {
    var next = readModel();
    var sig = next.stops.map(function (s) { return s.id + ':' + Math.round(s.duration); }).join('|');
    if (!force && sig === signature && model) return false;
    signature = sig;
    model = next;
    if (root) root.classList.toggle('is-empty', !next.stops.length);
    buildTicks();
    buildSheet();
    return true;
  }

  function stopInfo(index) {
    var stop = model && model.stops[index];
    if (!stop) return null;
    var ev = model.links[stop.id] || {};
    return { stop: stop, ev: ev, title: eventTitle(ev), count: eventCount(ev) };
  }

  function buildTicks() {
    ticksEl.textContent = '';
    var total = model.stops.length;
    if (root) root.style.setProperty('--segs', String(Math.max(1, total)));
    var ringMode = total >= 2 && total <= 8 && !isMobile();
    ticksEl.hidden = !ringMode;
    root.classList.toggle('is-list-mode', !ringMode && total > 1 && !isMobile() || total > 8);
    root.classList.toggle('is-single', total === 1);
    if (!ringMode) return;
    model.stops.forEach(function (stop, i) {
      var info = stopInfo(i);
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'guide-tick';
      btn.dataset.index = i;
      // 一条新闻 = 一段线：每章占 1/total 段，刻度落在该段中心
      var t = (i + 0.5) / total;
      btn.style.setProperty('--t', (t * 100).toFixed(2));
      btn.setAttribute('aria-label', '第 ' + (i + 1) + ' 章，共 ' + total + ' 章：' + info.title + (stop.global ? '，跨半球连续旋转' : ''));
      btn.textContent = '';
      ticksEl.appendChild(btn);
    });
  }

  function buildSheet() {
    if (!sheetEl) return;
    var total = model.stops.length;
    sheetEl.textContent = '';
    var head = document.createElement('div');
    head.className = 'guide-sheet-head';
    var title = document.createElement('span');
    title.textContent = '本期导览 · 共 ' + total + ' 章';
    var close = document.createElement('button');
    close.type = 'button';
    close.className = 'guide-sheet-close';
    close.setAttribute('aria-label', '关闭章节目录');
    close.textContent = '×';
    close.addEventListener('click', hideSheet);
    head.appendChild(title);
    head.appendChild(close);
    sheetEl.appendChild(head);

    if (total > 1) {
      var all = document.createElement('button');
      all.type = 'button';
      all.className = 'guide-sheet-playall';
      all.textContent = '从第 1 章开始播放';
      all.addEventListener('click', function () { startAt(0); });
      sheetEl.appendChild(all);
    }
    var list = document.createElement('div');
    list.className = 'guide-sheet-list';
    model.stops.forEach(function (stop, i) {
      var info = stopInfo(i);
      var item = document.createElement('button');
      item.type = 'button';
      item.className = 'guide-sheet-item';
      item.dataset.index = i;
      var num = document.createElement('span');
      num.className = 'guide-sheet-no';
      num.textContent = String(i + 1).padStart(2, '0');
      var body = document.createElement('span');
      body.className = 'guide-sheet-body';
      var t = document.createElement('strong');
      t.textContent = info.title;
      var sub = document.createElement('small');
      sub.textContent = info.count + ' 国样本同报' + (stop.global ? ' · 跨半球旋转' : '') + ' · 约 ' + Math.round(stop.duration / 1000) + ' 秒';
      body.appendChild(t);
      body.appendChild(sub);
      item.appendChild(num);
      item.appendChild(body);
      item.addEventListener('click', function () { startAt(i); });
      list.appendChild(item);
    });
    sheetEl.appendChild(list);
  }

  function openSheet() {
    if (!sheetEl || !model || !model.stops.length) return;
    ensureModel(false);
    sheetOpen = true;
    sheetEl.hidden = false;
    // 桌面：定位在发报键正下方，并保持在视口内
    if (!isMobile()) {
      var r = root.getBoundingClientRect();
      var w = Math.min(330, window.innerWidth - 24);
      sheetEl.style.width = w + 'px';
      sheetEl.style.left = Math.max(12, Math.min(window.innerWidth - w - 12, r.right - w)) + 'px';
      sheetEl.style.top = Math.min(window.innerHeight - 180, r.bottom + 10) + 'px';
    }
    root.classList.add('is-sheet-open');
    requestAnimationFrame(function () {
      sheetEl.classList.add('is-on');
      var focusTarget = sheetEl.querySelector('.guide-sheet-close');
      if (focusTarget) focusTarget.focus({ preventScroll: true });
    });
  }
  function hideSheet() {
    if (!sheetEl || sheetEl.hidden) return;
    sheetOpen = false;
    sheetEl.classList.remove('is-on');
    root.classList.remove('is-sheet-open');
    setTimeout(function () {
      if (!sheetOpen) { sheetEl.hidden = true; sheetEl.style.left = ''; sheetEl.style.top = ''; sheetEl.style.width = ''; }
    }, 180);
  }

  function startAt(index) {
    if (!model || !model.stops.length) return;
    if (index < 0 || index >= model.stops.length) index = 0;
    hideSheet();
    setPreview(-1, false);
    B.startPlayback(index);
    poll();
  }

  function setPreview(index, highlightGlobe) {
    var prev = hoverIndex;
    hoverIndex = index;
    if (index < 0) hoverPct = -1;
    if (root) {
      var pbNow = B.getState().playback || {};
      root.classList.toggle('is-peeking', index >= 0 && !pbNow.active);
    }
    if (previewEl) {
      if (index >= 0 && model && model.stops[index]) {
        var info = stopInfo(index);
        previewEl.textContent = '';
        var k = document.createElement('span');
        k.className = 'guide-preview-kicker';
        k.textContent = '第 ' + (index + 1) + ' / ' + model.stops.length + ' 章' + (info.stop.global ? ' · 跨半球连续旋转' : '');
        var t = document.createElement('strong');
        t.textContent = info.title;
        var m = document.createElement('small');
        m.textContent = info.count + ' 国样本同报 · 约 ' + Math.round(info.stop.duration / 1000) + ' 秒 · 点击这一章开始';
        previewEl.appendChild(k);
        previewEl.appendChild(t);
        previewEl.appendChild(m);
        previewEl.classList.add('is-on');
      } else {
        previewEl.classList.remove('is-on');
      }
    }
    if (ticksEl) Array.prototype.forEach.call(ticksEl.children, function (b, i) { b.classList.toggle('is-hover', i === index); });
    if (highlightGlobe && model && model.stops[index]) {
      var st = B.getState();
      if (!st.playback.active) B.setEvent(model.stops[index].id, false);
    } else if (prev >= 0 && model && model.stops[prev]) {
      var st2 = B.getState();
      if (!st2.playback.active && !st2.pinnedEvent) B.clearHoverEvent();
    }
    renderMeta(B.getState());
  }

  function updateCenter(pb, total) {
    if (!centerBtn) return;
    var glyph = centerBtn.querySelector('.guide-glyph');
    var active = pb.active, paused = pb.paused, finished = pb.finished && !active;
    var text = active ? (paused ? '▶' : '❚❚') : (finished ? '↻' : '▶');
    if (glyph && glyph.textContent !== text) glyph.textContent = text;
    var label, ctaText;
    if (active) { label = paused ? '继续导览，共 ' + total + ' 章' : '暂停导览，共 ' + total + ' 章'; ctaText = paused ? '继续' : '暂停'; }
    else if (finished) { label = '再看一遍，共 ' + total + ' 章'; ctaText = '再看一遍'; }
    else { label = '播放本期导览，共 ' + total + ' 章'; ctaText = '启程'; }
    if (centerBtn.getAttribute('aria-label') !== label) centerBtn.setAttribute('aria-label', label);
    var cta = centerBtn.querySelector('.guide-cta-label');
    if (cta && cta.textContent !== ctaText) {
      cta.textContent = ctaText;
      cta.classList.remove('is-swapping');
      void cta.offsetWidth;
      cta.classList.add('is-swapping');
    }
  }

  function renderMeta(state) {
    if (!metaEl || !model) return;
    var pb = state.playback || {};
    var total = model.stops.length;
    var text;
    if (pb.active) {
      text = '第 ' + (pb.index + 1) + ' / ' + total + ' 章' + (pb.paused ? ' · 已暂停' : '');
    } else if (pb.finished) {
      text = '已看完 ' + total + ' / ' + total + ' · 点击重看';
    } else if (hoverIndex >= 0 && model.stops[hoverIndex]) {
      text = '第 ' + (hoverIndex + 1) + ' / ' + total + ' 章';
    } else {
      text = '点击进行导览 · ' + total + ' 章';
    }
    if (metaEl.textContent !== text) metaEl.textContent = text;
  }

  function setPlaybackEvent(id) {
    if (!playToggle || !playPanel) return;
    if (id === extraEventId) return;
    extraEventId = id;
    playPanel.hidden = true;
    playPanel.textContent = '';
    playToggle.setAttribute('aria-expanded', 'false');
    if (!id) return;
    var ev = links()[id];
    if (!ev) return;
    var codes = Array.isArray(ev.codes) ? ev.codes : [];
    var names = countryNames();
    var title = document.createElement('div');
    title.className = 'playback-countries-title';
    title.textContent = '同题样本国';
    playPanel.appendChild(title);
    var wrap = document.createElement('div');
    wrap.className = 'playback-countries-chips';
    codes.forEach(function (code) {
      if (!names[code]) return;
      var chip = document.createElement('span');
      chip.className = 'playback-country-chip';
      var dot = document.createElement('i');
      dot.className = 'r-' + regionOf(code);
      var name = document.createElement('span');
      name.textContent = names[code];
      chip.appendChild(dot);
      chip.appendChild(name);
      wrap.appendChild(chip);
    });
    playPanel.appendChild(wrap);
    playToggle.textContent = (ev.count || codes.length) + ' 国样本同报 · 名单';
  }

  function positionMoonTip(pct) {
    if (!moonTipEl || !arcEl) return;
    lastTipPct = pct;
    var w = arcEl.clientWidth || 0;
    var tw = moonTipEl.offsetWidth || 0;
    if (!w || !tw) return;
    var center = Math.max(0, Math.min(1, pct / 100)) * w;
    // 气泡可以在轨道两侧外延到栏边（保留 6px 安全距），保证箭头仍指向月球
    var inset = 0;
    try { inset = parseFloat(getComputedStyle(arcEl).marginLeft) || 0; } catch (_) {}
    var over = Math.max(0, inset - 6);
    var left = Math.max(-over, Math.min(w - tw + over, center - tw / 2));
    moonTipEl.style.left = left.toFixed(1) + 'px';
    moonTipEl.style.setProperty('--tip-arrow-x', (center - left).toFixed(1) + 'px');
  }

  function poll() {
    if (!root) return;
    if (!model) return;
    var state = B.getState();
    var pb = state.playback || {};
    var total = model.stops.length;
    if (pb.active && pb.stops && pb.stops.length && pb.stops.length !== total) {
      // 导览已由外部启动且镜头数变化：同步模型
      ensureModel(true);
      total = model.stops.length;
    }
    var active = !!pb.active, paused = !!pb.paused, finished = !!pb.finished && !active;
    var index = active ? pb.index : (finished ? total - 1 : -1);
    var progress = active ? Math.max(0, Math.min(1, Number(pb.progress) || 0)) : (finished ? 1 : 0);
    var key = [active, paused, finished, index, Math.round(progress * 100), hoverIndex, Math.round(hoverPct * 10), total, model.events.length].join('|');
    root.classList.toggle('is-playing', active && !paused);
    root.classList.toggle('is-paused', active && paused);
    root.classList.toggle('is-finished', finished);
    root.classList.toggle('is-idle', !active && !finished);
    root.classList.toggle('is-peeking', !active && hoverIndex >= 0);
    updateCenter(pb, total);
    if (beadEl) {
      var moonLabel = active ? (paused ? '继续导览' : '暂停导览') : (finished ? '再看一遍导览' : '点击进行导览');
      if (beadEl.getAttribute('aria-label') !== moonLabel) { beadEl.setAttribute('aria-label', moonLabel); beadEl.title = moonLabel + ' · 按住拖动预览'; }
      if (moonTipEl) {
        var tipText = active ? (paused ? '继续' : '暂停') : (finished ? '再看一遍' : '点击进行导览');
        if (moonTipEl.textContent !== tipText) moonTipEl.textContent = tipText;
      }
    }
    if (key !== lastKey) {
      lastKey = key;
      if (ticksEl) {
        Array.prototype.forEach.call(ticksEl.children, function (b, i) {
          b.classList.toggle('is-done', (active || finished) && i < index);
          b.classList.toggle('is-current', active && i === index);
        });
      }
      if (ringProgress) {
        // 每章一段线：播放时进度自然落在 i/total → (i+1)/total；
        // 悬停时月球与填充直接跟随鼠标位置，键盘聚焦预览则落在该章段中心。
        var hoverFallback = total > 0 ? ((hoverIndex + 0.5) / total) * 100 : 50;
        var pct = active ? ((index + progress) / total) * 100 : (finished ? 100 : (hoverIndex >= 0 ? (hoverPct >= 0 ? hoverPct : hoverFallback) : 0));
        pct = Math.max(0, Math.min(100, pct));
        ringProgress.style.setProperty('--guide-pct', pct.toFixed(2) + '%');
        positionMoonTip(pct);
        if (beadEl) {
          beadEl.style.left = pct.toFixed(2) + '%';
          // 月球盈亏（修正）：0=全暗新月，25%=细月牙，50%=上弦半月，75%=盈凸，100%=圆月
          var ph = Math.max(0, Math.min(1, pct / 100));
          beadEl.style.setProperty('--phase', ph.toFixed(3));
          beadEl.style.setProperty('--mx', (Math.pow(ph, 1.35) * 100).toFixed(1));
        }
      }
      renderMeta(state);
    }
    var eventId = active && pb.stops && pb.stops[index] ? pb.stops[index].id : '';
    setPlaybackEvent(eventId);
    if (!active && playPanel) {
      playPanel.hidden = true;
      if (playToggle) playToggle.setAttribute('aria-expanded', 'false');
    }
  }

  /* 章节标题卡：每次进入新章节由地球脚本回调 */
  window.__WHS_ON_CHAPTER__ = function (stop, index, total) {
    if (!slateEl) return;
    var ev = links()[stop.id] || {};
    var title = eventTitle(ev);
    var count = eventCount(ev);
    slateEl.textContent = '';
    var kicker = document.createElement('span');
    kicker.className = 'guide-slate-kicker';
    kicker.textContent = '第 ' + String(index + 1).padStart(2, '0') + ' / ' + String(total).padStart(2, '0') + ' 章' + (count ? ' · ' + count + ' 国样本同报' : '');
    var strong = document.createElement('strong');
    strong.className = 'guide-slate-title';
    strong.textContent = title;
    slateEl.appendChild(kicker);
    slateEl.appendChild(strong);
    if (stop.global) {
      var sub = document.createElement('span');
      sub.className = 'guide-slate-sub';
      sub.textContent = '跨半球事件 · 镜头连续旋转经过';
      slateEl.appendChild(sub);
    }
    slateEl.classList.remove('is-on');
    void slateEl.offsetWidth;
    slateEl.classList.add('is-on');
    clearTimeout(slateTimer);
    slateTimer = setTimeout(function () { slateEl.classList.remove('is-on'); }, 1700);
  };

  /* 月相弧尺：横向浅弧，左端第 1 章刻度 → 右端第 N 章刻度；进度与月相珠从左向右走 */
  var ARC_P0 = [4, 35], ARC_P1 = [48, 7], ARC_P2 = [92, 35];
  function arcPoint(t) {
    t = Math.max(0, Math.min(1, t));
    var a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t;
    return { x: a * ARC_P0[0] + b * ARC_P1[0] + c * ARC_P2[0], y: a * ARC_P0[1] + b * ARC_P1[1] + c * ARC_P2[1] };
  }

  function build() {
    var old = document.getElementById('play-snapshot');
    if (!old || !old.parentNode) return false;
    root = document.createElement('div');
    root.className = 'guide-key guide-rail';
    root.id = 'guide-key';
    root.dataset.mode = 'dial';

    var caption = document.createElement('div');
    caption.className = 'guide-caption';
    var kicker = document.createElement('span');
    kicker.className = 'guide-kicker';
    kicker.textContent = '本期导览';
    metaEl = document.createElement('span');
    metaEl.className = 'guide-meta';
    metaEl.id = 'guide-meta';
    menuBtn = document.createElement('button');
    menuBtn.type = 'button';
    menuBtn.className = 'guide-menu-btn';
    menuBtn.textContent = '章节目录';
    menuBtn.addEventListener('click', function (e) { e.stopPropagation(); if (sheetOpen) hideSheet(); else openSheet(); });
    caption.appendChild(kicker);
    caption.appendChild(metaEl);
    caption.appendChild(menuBtn);

    var consoleEl = document.createElement('div');
    consoleEl.className = 'guide-console';

    arcEl = document.createElement('div');
    arcEl.className = 'guide-arc guide-rail-track';
    arcEl.setAttribute('role', 'group');
    arcEl.setAttribute('aria-label', '本期导览章节');
    dial = arcEl;
    var railLine = document.createElement('div');
    railLine.className = 'guide-rail-line';
    ringProgress = document.createElement('i');
    ringProgress.className = 'guide-rail-fill';
    beadEl = document.createElement('button');
    beadEl.type = 'button';
    beadEl.className = 'guide-rail-bead';
    beadEl.id = 'guide-moon-key';
    beadEl.setAttribute('aria-label', '点击进行导览');
    beadEl.title = '点击进行导览 · 按住拖动预览';
    var moonLit = document.createElement('i');
    moonLit.setAttribute('aria-hidden', 'true');
    beadEl.appendChild(moonLit);
    railLine.appendChild(ringProgress);
    railLine.appendChild(beadEl);
    arcEl.appendChild(railLine);
    moonTipEl = document.createElement('span');
    moonTipEl.className = 'guide-moon-tip';
    moonTipEl.id = 'guide-moon-tip';
    moonTipEl.setAttribute('aria-hidden', 'true');
    moonTipEl.textContent = '点击进行导览';
    arcEl.appendChild(moonTipEl);

    ticksEl = document.createElement('div');
    ticksEl.className = 'guide-ticks';
    arcEl.appendChild(ticksEl);

    centerBtn = document.createElement('button');
    centerBtn.type = 'button';
    centerBtn.className = 'guide-key-center';
    centerBtn.id = 'guide-key-center';
    centerBtn.setAttribute('aria-label', '开始导览');
    var lamp = document.createElement('span');
    lamp.className = 'guide-lamp';
    lamp.setAttribute('aria-hidden', 'true');
    var glyph = document.createElement('span');
    glyph.className = 'guide-glyph';
    glyph.setAttribute('aria-hidden', 'true');
    glyph.textContent = '▶';
    var ctaLabel = document.createElement('span');
    ctaLabel.className = 'guide-cta-label';
    ctaLabel.setAttribute('aria-hidden', 'true');
    ctaLabel.textContent = '启程';
    centerBtn.appendChild(lamp);
    centerBtn.appendChild(glyph);
    centerBtn.appendChild(ctaLabel);

    consoleEl.appendChild(arcEl);
    consoleEl.appendChild(centerBtn);

    previewEl = document.createElement('div');
    previewEl.className = 'guide-preview';
    previewEl.id = 'guide-preview';
    previewEl.setAttribute('aria-live', 'polite');

    root.appendChild(caption);
    root.appendChild(consoleEl);
    var oldParent = old.parentNode;
    oldParent.removeChild(old);
    var panel = document.querySelector('.overview-panel');
    var header = panel ? panel.querySelector('.overview-header') : null;
    if (header && header.parentNode) header.parentNode.insertBefore(root, header.nextSibling);
    else oldParent.appendChild(root);
    root.appendChild(previewEl);
    document.body.appendChild(previewEl);

    sheetEl = document.createElement('div');
    sheetEl.className = 'guide-sheet';
    sheetEl.id = 'guide-sheet';
    sheetEl.hidden = true;
    document.body.appendChild(sheetEl);

    slateEl = document.createElement('div');
    slateEl.className = 'guide-slate';
    slateEl.id = 'guide-slate';
    slateEl.setAttribute('aria-live', 'polite');
    document.body.appendChild(slateEl);

    // 播放台增强：同题样本国按钮 + 名单
    var playbackBar = document.getElementById('playback');
    var status = document.querySelector('.playback-status');
    if (playbackBar && status) {
      playToggle = document.createElement('button');
      playToggle.type = 'button';
      playToggle.className = 'playback-countries-toggle';
      playToggle.id = 'playback-countries-toggle';
      playToggle.setAttribute('aria-expanded', 'false');
      status.appendChild(playToggle);
      playPanel = document.createElement('div');
      playPanel.className = 'playback-countries-panel';
      playPanel.hidden = true;
      playbackBar.appendChild(playPanel);
      playToggle.addEventListener('click', function (e) {
        e.stopPropagation();
        if (playPanel.hidden) { playPanel.hidden = false; playToggle.setAttribute('aria-expanded', 'true'); }
        else { playPanel.hidden = true; playToggle.setAttribute('aria-expanded', 'false'); }
      });
    }

    // 发报键：点击中心键
    centerBtn.addEventListener('click', function () {
      if (!model || !model.stops.length) return;
      var pb = B.getState().playback;
      if (pb.active) {
        if (pb.paused) B.resumePlayback(); else B.pausePlayback(false);
        poll();
        return;
      }
      if (isMobile()) {
        if (sheetOpen) hideSheet(); else openSheet();
        return;
      }
      if (model.stops.length > 8) {
        startAt(0);
        return;
      }
      startAt(0);
    });

    // 月亮键：点击启程/暂停/继续/再看一遍；按住拖动 = 拖动进度预览
    var beadDrag = null;
    beadEl.addEventListener('click', function (e) {
      e.stopPropagation();
      if (beadEl._justDragged) return;
      if (!model || !model.stops.length) return;
      var pb = B.getState().playback;
      if (pb.active) {
        if (pb.paused) B.resumePlayback(); else B.pausePlayback(false);
        poll();
        return;
      }
      if (pb.finished) { startAt(0); return; }
      startAt(hoverIndex >= 0 ? hoverIndex : 0);
    });
    beadEl.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (!model || !model.stops.length) return;
      beadDrag = { id: e.pointerId, startX: e.clientX, moved: false };
      beadEl._justDragged = false;
      try { beadEl.setPointerCapture(e.pointerId); } catch (_) {}
    });
    beadEl.addEventListener('pointermove', function (e) {
      if (!beadDrag || e.pointerId !== beadDrag.id) return;
      if (!beadDrag.moved && Math.abs(e.clientX - beadDrag.startX) > 5) {
        beadDrag.moved = true;
        e.preventDefault();
      }
      if (beadDrag.moved) {
        var idx = indexFromPointer(e);
        if (idx >= 0 && idx < model.stops.length) scrubTo(idx);
      }
    });
    beadEl.addEventListener('pointerup', function (e) {
      if (!beadDrag || e.pointerId !== beadDrag.id) return;
      var moved = beadDrag.moved;
      beadDrag = null;
      if (moved) {
        beadEl._justDragged = true;
        setTimeout(function () { beadEl._justDragged = false; }, 160);
        root.classList.remove('is-scrubbing');
        dial.classList.remove('is-dragging');
        setPreview(-1, false);
        if (B.getState().playback.active) B.resumePlayback();
        poll();
      }
    });
    beadEl.addEventListener('pointercancel', function () {
      beadDrag = null;
      root.classList.remove('is-scrubbing');
      dial.classList.remove('is-dragging');
    });

    // 刻度交互：点击跳章 / 悬停预览 / 聚焦预览 / 按住拖动预览
    ticksEl.addEventListener('click', function (e) {
      if (suppressTickClick) { e.stopPropagation(); return; }
      var btn = e.target.closest ? e.target.closest('.guide-tick') : null;
      if (!btn || !model) return;
      e.stopPropagation();
      startAt(Number(btn.dataset.index));
    });
    // 轨道整体的指针预览：按鼠标在轨道上的位置稳定映射到最近章节。
    // 不再用 tick 级 mouseover/mouseout：月球被预览吸附到鼠标下方时会抢走 hover，
    // 导致预览在“命中/取消”之间来回跳，地球连线与国家名跟着闪烁。
    dial.addEventListener('pointermove', function (e) {
      if (dragState || pressState) return;
      if (e.pointerType === 'touch') return;
      if (!model || B.getState().playback.active) return;
      var r = dial.getBoundingClientRect();
      var t = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
      var idx = Math.min(model.stops.length - 1, Math.floor(t * model.stops.length));
      if (idx < 0) return;
      hoverPct = t * 100;
      if (idx !== hoverIndex) setPreview(idx, true);
      poll();
    });
    dial.addEventListener('pointerleave', function () {
      if (dragState || pressState) return;
      if (!model || B.getState().playback.active) return;
      if (hoverIndex >= 0) { setPreview(-1, true); poll(); }
    });
    ticksEl.addEventListener('focusin', function (e) {
      var btn = e.target.closest ? e.target.closest('.guide-tick') : null;
      if (!btn || !model || B.getState().playback.active) return;
      setPreview(Number(btn.dataset.index), true);
    });
    ticksEl.addEventListener('focusout', function (e) {
      var btn = e.target.closest ? e.target.closest('.guide-tick') : null;
      if (!btn || !model) return;
      if (ticksEl.contains(e.relatedTarget)) return;
      if (B.getState().playback.active) return;
      setPreview(-1, true);
    });
    // 按住外圈拖动：像调收音机刻度一样在章节镜头间滑动预览，松手继续播放
    function tickCount() { return ticksEl ? ticksEl.children.length : 0; }
    function indexFromPointer(e) {
      var n = model && model.stops ? model.stops.length : tickCount();
      if (!n) return -1;
      var r = dial.getBoundingClientRect();
      // 每章一段等宽线：鼠标落入哪一段就是哪一章（0 → N-1），边界归后一段
      var t = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
      return Math.min(n - 1, Math.floor(t * n));
    }
    function scrubTo(index) {
      if (!model || index < 0 || index >= model.stops.length) return;
      if (dragState) dragState.index = index;
      root.classList.add('is-scrubbing');
      dial.classList.add('is-dragging');
      B.previewPlaybackAt(index);
      setPreview(index, false);
      poll();
    }
    // 区分「点击」与「拖动」：
    // - 点击任意一段（或刻度）→ 从该章开头开始播放，不再从 42% 到达点起步；
    // - 移动超过 6px 才进入按住拖动预览，松手后从预览位置继续播放。
    function beginPress(e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (!model || !model.stops.length) return;
      if (e.target.closest && (e.target.closest('.guide-key-center') || e.target.closest('.guide-rail-bead'))) return;
      var tick = e.target.closest ? e.target.closest('.guide-tick') : null;
      var index = tick ? Number(tick.dataset.index) : indexFromPointer(e);
      if (isNaN(index) || index < 0 || index >= model.stops.length) index = 0;
      pressState = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, index: index, moved: false };
      try { dial.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault();
    }
    function movePress(e) {
      if (!pressState || e.pointerId !== pressState.pointerId) return;
      if (!pressState.moved) {
        var dx = e.clientX - pressState.startX, dy = e.clientY - pressState.startY;
        if (dx * dx + dy * dy < 36) return;
        pressState.moved = true;
        var startIdx = indexFromPointer(e);
        if (startIdx < 0 || startIdx >= model.stops.length) startIdx = pressState.index;
        pressState.index = startIdx;
        dragState = { pointerId: e.pointerId, index: startIdx };
        root.classList.add('is-scrubbing');
        dial.classList.add('is-dragging');
        scrubTo(startIdx);
        return;
      }
      var idx = indexFromPointer(e);
      if (idx < 0 || idx >= model.stops.length) return;
      if (idx !== pressState.index) {
        pressState.index = idx;
        scrubTo(idx);
      }
    }
    function endPress(e) {
      if (!pressState || e.pointerId !== pressState.pointerId) return;
      var moved = pressState.moved, idx = pressState.index, pid = pressState.pointerId;
      pressState = null;
      dragState = null;
      root.classList.remove('is-scrubbing');
      dial.classList.remove('is-dragging');
      try { dial.releasePointerCapture(pid); } catch (_) {}
      suppressTickClick = true;
      setTimeout(function () { suppressTickClick = false; }, 80);
      hoverPct = -1;
      setPreview(-1, false);
      if (moved) {
        if (B.getState().playback.active) B.resumePlayback();
        poll();
      } else {
        startAt(idx);
      }
    }
    function cancelPress(e) {
      if (!pressState || (e && e.pointerId !== pressState.pointerId)) return;
      pressState = null;
      dragState = null;
      root.classList.remove('is-scrubbing');
      dial.classList.remove('is-dragging');
      hoverPct = -1;
      setPreview(-1, false);
      poll();
    }
    dial.addEventListener('pointerdown', beginPress);
    dial.addEventListener('pointermove', movePress);
    dial.addEventListener('pointerup', endPress);
    dial.addEventListener('pointercancel', cancelPress);
    dial.addEventListener('keydown', function (e) {
      if (!model) return;
      var total = model.stops.length, ticks = Array.prototype.slice.call(ticksEl.children);
      if (!ticks.length) {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { if (total > 1) { e.preventDefault(); openSheet(); } }
        return;
      }
      var at = ticks.indexOf(document.activeElement);
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        ticks[(at + 1 + ticks.length) % ticks.length].focus();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        ticks[(at - 1 + ticks.length) % ticks.length].focus();
      } else if (e.key === 'Home') {
        e.preventDefault(); ticks[0].focus();
      } else if (e.key === 'End') {
        e.preventDefault(); ticks[ticks.length - 1].focus();
      }
    });

    // 键盘 Esc：优先收起章节目录
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && sheetOpen) {
        e.preventDefault();
        e.stopImmediatePropagation();
        hideSheet();
        centerBtn.focus({ preventScroll: true });
      }
    }, true);
    document.addEventListener('pointerdown', function (e) {
      if (!sheetOpen) return;
      if (sheetEl && sheetEl.contains(e.target)) return;
      if (root && root.contains(e.target)) return;
      hideSheet();
    }, true);
    window.addEventListener('resize', function () {
      clearTimeout(window.__guideResizeTimer);
      window.__guideResizeTimer = setTimeout(function () {
        if (!model) return;
        var wasSheet = sheetOpen;
        // 视口跨断点时重新生成刻度/票根（桌面刻度 ↔ 手机票根）
        ensureModel(true);
        if (wasSheet) { hideSheet(); }
        poll();
        positionMoonTip(lastTipPct);
      }, 150);
    });
    return true;
  }

  function init() {
    if (!build()) return;
    ensureModel(true);
    poll();
    setInterval(poll, 140);
    // 悬停发报键时重新读取当前 DOM 事件（页面数据动态变化时也能刷新）
    root.addEventListener('mouseenter', function () { if (B.getState().playback.active) return; if (ensureModel(false)) poll(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
