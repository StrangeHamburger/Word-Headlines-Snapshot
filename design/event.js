(function () {
  'use strict';
  var DATA = window.EVENT_DATA || {};
  var INDEX = window.EVENT_INDEX || [];
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var indexEl = $('#event-index');
  var detailEl = $('#event-detail');
  var filterEl = $('#event-filter');
  if (!indexEl || !detailEl) return;
  var currentId = '';

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d)) return '';
    try {
      return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
    } catch (e) { return ''; }
  }

  function renderIndex(query) {
    var q = String(query || '').trim().toLowerCase();
    var list = INDEX.filter(function (item) {
      if (!q) return true;
      if ((item.zhTitle + ' ' + item.originalTitle).toLowerCase().indexOf(q) !== -1) return true;
      var ev = DATA[item.id];
      if (!ev) return false;
      return ev.entries.some(function (e) {
        return [e.name, e.code, e.publisher, e.primary, e.original].join(' ').toLowerCase().indexOf(q) !== -1;
      });
    });
    if (!list.some(function (item) { return item.id === currentId; }) && list.length) currentId = list[0].id;
    indexEl.innerHTML = list.map(function (item) {
      return '<li class="d-index-item' + (item.id === currentId ? ' is-on' : '') + '"><button type="button" data-id="' + esc(item.id) + '"><span class="d-index-count">' + String(item.count).padStart(2, '0') + ' 国</span><span class="d-index-title">' + esc(item.zhTitle) + '</span></button></li>';
    }).join('') || '<li style="padding:16px 0;color:var(--muted);font-size:12px">没有符合筛选的事件</li>';
    Array.prototype.forEach.call(indexEl.querySelectorAll('button[data-id]'), function (btn) {
      btn.addEventListener('click', function () {
        currentId = btn.getAttribute('data-id');
        updateHash(currentId);
        renderAll();
      });
    });
  }

  function renderDetail(id) {
    var ev = DATA[id];
    if (!ev) {
      detailEl.innerHTML = '<p class="d-empty">未找到该事件。</p>';
      return;
    }
    var original = ev.originalTitle && ev.originalTitle !== ev.zhTitle
      ? '<p class="d-event-title-original" lang="und">' + esc(ev.originalTitle) + '</p>'
      : '';
    var facts = '<div class="d-event-facts"><span class="d-fact"><b>' + ev.countryCount + '</b> 国样本</span><span class="d-fact"><b>' + ev.memberCount + '</b> 条报道</span><span class="d-fact">连续 <b>' + ev.days + '</b> 天</span><span class="d-fact">有效样本 <b>' + ev.totalValid + '</b> 国</span></div>';
    var entries = ev.entries.map(function (e) {
      var titles = e.zh
        ? '<span class="d-entry-title">' + esc(e.primary) + '</span><span class="d-entry-original" lang="' + esc(e.lang || 'und') + '">' + esc(e.original) + '</span>'
        : (e.url
          ? '<a class="d-entry-title" href="' + esc(e.url) + '" target="_blank" rel="noopener noreferrer">' + esc(e.primary) + '</a>'
          : '<span class="d-entry-title">' + esc(e.primary) + '</span>');
      var summary = e.summary ? '<p class="d-entry-sum">' + esc(e.summary) + '</p>' : '';
      var meta = [];
      if (e.publisher) meta.push(esc(e.publisher));
      if (e.publishedAt) meta.push(esc(fmtTime(e.publishedAt)) + ' 北京');
      if (e.url) meta.push('<a href="' + esc(e.url) + '" target="_blank" rel="noopener noreferrer">原文 ↗</a>');
      return '<li class="d-entry"><div class="d-entry-country">' + esc(e.name) + '<small>' + esc(e.code) + ' · #' + esc(e.rank) + '</small></div><div><div>' + titles + '</div>' + summary + (meta.length ? '<div class="d-entry-meta">' + meta.join(' · ') + '</div>' : '') + '</div></li>';
    }).join('');
    var missing = ev.missing.length
      ? '<div class="d-missing"><strong>没有出现这件事的样本国：</strong>' + ev.missing.map(function (c) { return esc(c.name) + '（' + esc(c.code) + '）'; }).join('、') + '</div>'
      : '';
    detailEl.innerHTML = '<span class="d-kicker">EVENT / ' + esc(ev.id) + '</span><h2 class="d-event-title">' + esc(ev.zhTitle) + '</h2>' + original + facts + '<ul class="d-entries">' + entries + '</ul>' + missing;
  }

  function renderAll() {
    renderIndex(filterEl ? filterEl.value : '');
    renderDetail(currentId || (INDEX[0] && INDEX[0].id));
    var on = indexEl.querySelector('.d-index-item.is-on');
    if (on && on.scrollIntoView) {
      try { on.scrollIntoView({ block: 'nearest' }); } catch (e) {}
    }
  }

  function updateHash(id) {
    try {
      history.replaceState(null, '', '?e=' + encodeURIComponent(id));
    } catch (e) {
      location.hash = id;
    }
  }

  function idFromUrl() {
    var query = new URLSearchParams(location.search).get('e');
    if (query && DATA[query]) return query;
    var hash = decodeURIComponent(location.hash.replace(/^#/, ''));
    if (hash && DATA[hash]) return hash;
    return INDEX[0] ? INDEX[0].id : '';
  }

  if (filterEl) {
    filterEl.addEventListener('input', function () {
      renderIndex(filterEl.value);
    });
  }
  window.addEventListener('hashchange', function () {
    var id = idFromUrl();
    if (id && id !== currentId) { currentId = id; renderAll(); }
  });
  currentId = idFromUrl();
  renderAll();

  var originalToggle = $('#d-original-toggle');
  if (originalToggle) {
    originalToggle.addEventListener('click', function () {
      document.body.classList.toggle('hide-original');
      originalToggle.textContent = document.body.classList.contains('hide-original') ? '显示原文' : '只看中文';
    });
  }
})();
