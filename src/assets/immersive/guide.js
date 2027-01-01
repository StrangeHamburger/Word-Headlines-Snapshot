/* 本期入场券（票根导览 · 设计稿版）
   章节数、标题、同报国家、时长全部来自当前页面渲染的 .overview-event-link 与 window.EVENT_LINKS，
   每次快照重建页面后自动跟着变，不写死任何本期新闻。
   - 0 张：整块隐藏
   - 1 张：单张票根，点击检票
   - 2–5 张：等分铺满阅读栏
   - >5 张：横向滚动，每张定宽
   - 点击票根 = 从该章播放；看完盖“已检”邮戳；可“重新检票”
   - 悬停 / 聚焦票根 = 地球画出该事件弧线预览，不移动镜头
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
  function links() { return window.EVENT_LINKS || {}; }
  function eventTitle(ev) { return (ev && (ev.translation || ev.label || ev.original)) || '未命名事件'; }
  function eventCount(ev) { return (ev && (ev.count || (ev.codes && ev.codes.length))) || 0; }
  function fmtDuration(sec) {
    if (sec < 60) return sec + ' 秒';
    var m = Math.floor(sec / 60), s = sec % 60;
    return s ? m + ' 分 ' + s + ' 秒' : m + ' 分钟';
  }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function countryNames() {
    var map = {};
    (window.POINTS || []).forEach(function (p) { if (p && p.code) map[p.code] = p.name; });
    return map;
  }

  var REGION_RGB = {
    asia: [255, 195, 90],
    americas: [85, 167, 255],
    europe: [182, 156, 255],
    oceania: [66, 214, 197],
    africa: [232, 167, 84],
    other: [216, 181, 116]
  };
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b);
    var h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
      var d = max - min;
      s = l > .5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return [h, s, l];
  }
  function hslToRgb(h, s, l) {
    if (s === 0) { var v = Math.round(l * 255); return [v, v, v]; }
    function hue(p, q, t) {
      if (t < 0) t += 1; if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    }
    var q = l < .5 ? l * (1 + s) : l + s - l * s;
    var p = 2 * l - q;
    return [Math.round(hue(p, q, h + 1 / 3) * 255), Math.round(hue(p, q, h) * 255), Math.round(hue(p, q, h - 1 / 3) * 255)];
  }
  function mixEventColor(codes) {
    var list = (codes || []).map(function (code) { return REGION_RGB[regionOf(code)] || REGION_RGB.other; });
    if (!list.length) list = [REGION_RGB.other];
    var r = 0, g = 0, b = 0;
    list.forEach(function (c) { r += c[0]; g += c[1]; b += c[2]; });
    r /= list.length; g /= list.length; b /= list.length;
    var hsl = rgbToHsl(r, g, b);
    // 混合后略提饱和，避免多国事件混成脏灰色
    hsl[1] = Math.max(.34, Math.min(.64, hsl[1]));
    hsl[2] = Math.max(.46, Math.min(.62, hsl[2]));
    return hslToRgb(hsl[0], hsl[1], hsl[2]);
  }
  function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function lighten(c, amount) {
    return [Math.round(c[0] + (255 - c[0]) * amount), Math.round(c[1] + (255 - c[1]) * amount), Math.round(c[2] + (255 - c[2]) * amount)];
  }

  var launch, expand, souvenir, root = null, stripEl = null, metaEl = null, slateEl = null;
  var playToggle = null, playPanel = null, extraEventId = '';
  var model = null, signature = '';
  var tickets = [];
  var hoverIndex = -1, lastKey = '', slateTimer = 0;

  function readModel() {
    var L = links();
    var events = [], seen = {};
    Array.prototype.forEach.call(document.querySelectorAll('.overview-event-link'), function (b) {
      var id = b.getAttribute('data-event');
      if (!id || !L[id] || seen[id]) return;
      var count = L[id].count || (L[id].codes && L[id].codes.length) || 0;
      if (count < 3) return;
      seen[id] = true;
      events.push(id);
    });
    var stops = events.map(function (id) {
      var dur = typeof B.playbackDurationForEvent === 'function' ? B.playbackDurationForEvent(id) : 4800;
      var global = typeof B.isGlobalEvent === 'function' ? B.isGlobalEvent(id) : false;
      return { id: id, duration: dur, global: global };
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
    if (root) {
      root.classList.toggle('is-empty', !next.stops.length);
      root.classList.toggle('is-single', next.stops.length === 1);
      root.classList.toggle('is-scroll', next.stops.length > 5);
    }
    buildTickets();
    // 导览票上的每组孔位对应一章，长度取自该章样本数量。
    var old = launch.querySelector('svg');
    if (old) old.remove();
    var ns = 'http://www.w3.org/2000/svg';
    var chart = document.createElementNS(ns,'svg');
    chart.setAttribute('viewBox','0 0 108 32');
    chart.setAttribute('aria-hidden','true');
    next.events.forEach(function(id,i){
      var x = 54 + (i - (next.events.length-1)/2) * Math.min(11,100/next.events.length);
      var n = eventCount(next.links[id]);
      for (var j=0;j<n;j++) {
        var dot = document.createElementNS(ns,'circle');
        dot.setAttribute('cx',x);dot.setAttribute('cy',16+(j-(n-1)/2)*Math.min(3.5,28/n));
        dot.setAttribute('r',.86);dot.setAttribute('fill',tickets[i].el.style.getPropertyValue('--ticket-mix-ink'));
        chart.appendChild(dot);
      }
    });
    launch.appendChild(chart);
    poll();
    return true;
  }

  function stampSvg(index) {
    var id = 'ticketStampArc' + index;
    return '<svg viewBox="0 0 64 64" aria-hidden="true">' +
      '<defs><path id="' + id + '" d="M32,32 m-23.5,0 a23.5,23.5 0 1,1 47,0 a23.5,23.5 0 1,1 -47,0"/></defs>' +
      '<circle cx="32" cy="32" r="29.5" fill="rgba(5,10,17,.62)" stroke="currentColor" stroke-width="1.5"/>' +
      '<circle cx="32" cy="32" r="19.5" fill="none" stroke="currentColor" stroke-width=".8" stroke-dasharray="1.6 2.1"/>' +
      '<text font-size="5" letter-spacing="1" fill="currentColor" font-family="Avenir Next, Helvetica Neue, sans-serif">' +
      '<textPath href="#' + id + '" startOffset="0">WORLD HEADLINES · 本期已检 ·</textPath></text>' +
      '<text x="32" y="35.6" text-anchor="middle" font-size="11.5" font-weight="700" letter-spacing="1.5" fill="currentColor" font-family="Songti SC, Noto Serif CJK SC, serif">已检</text>' +
      '</svg>';
  }

  function buildTickets() {
    if (!stripEl) return;
    stripEl.textContent = '';
    tickets = [];
    hoverIndex = -1;
    lastKey = '';
    if (!model || !model.stops.length) return;
    var total = model.stops.length;
    model.stops.forEach(function (stop, i) {
      var ev = model.links[stop.id] || {};
      var title = eventTitle(ev);
      var codes = Array.isArray(ev.codes) ? ev.codes.filter(Boolean) : [];
      var count = eventCount(ev);
      var secs = Math.max(1, Math.round(stop.duration / 1000));

      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ticket';
      btn.dataset.index = String(i);
      btn.dataset.event = stop.id;
      btn.title = title;
      btn.setAttribute('aria-label', '第 ' + (i + 1) + ' 张，共 ' + total + ' 张：' + title + '，' + count + ' 国样本同报，约 ' + secs + ' 秒');
      var mix = mixEventColor(codes);
      var mixInk = lighten(mix, .55);
      btn.style.setProperty('--ticket-mix-soft', rgba(mix, .22));
      btn.style.setProperty('--ticket-mix-soft-active', rgba(mix, .34));
      btn.style.setProperty('--ticket-mix-soft-done', rgba(mix, .1));
      btn.style.setProperty('--ticket-mix-edge', rgba(mix, .8));
      btn.style.setProperty('--ticket-mix-edge-done', rgba(mix, .38));
      btn.style.setProperty('--ticket-mix-ink', 'rgb(' + mixInk[0] + ',' + mixInk[1] + ',' + mixInk[2] + ')');
      btn.style.setProperty('--ticket-mix-ink-done', rgba(mixInk, .6));

      var top = document.createElement('span');
      top.className = 'ticket-top';
      var serial = document.createElement('span');
      serial.className = 'ticket-serial';
      serial.textContent = 'No.' + pad2(i + 1);
      var dur = document.createElement('span');
      dur.className = 'ticket-dur';
      dur.textContent = secs + ' 秒';
      var live = document.createElement('span');
      live.className = 'ticket-live';
      var liveDot = document.createElement('i');
      var liveText = document.createElement('b');
      liveText.textContent = '检票中';
      live.appendChild(liveDot);
      live.appendChild(liveText);
      top.appendChild(serial);
      top.appendChild(dur);
      top.appendChild(live);

      var titleEl = document.createElement('span');
      titleEl.className = 'ticket-title';
      titleEl.textContent = title;

      var foot = document.createElement('span');
      foot.className = 'ticket-foot';
      var dots = B.perforations(codes);
      var cnt = document.createElement('span');
      cnt.className = 'ticket-count';
      cnt.textContent = count + ' 国';
      foot.appendChild(dots);
      foot.appendChild(cnt);

      var prog = document.createElement('span');
      prog.className = 'ticket-progress';
      prog.setAttribute('aria-hidden', 'true');
      var bar = document.createElement('i');
      prog.appendChild(bar);

      var stamp = document.createElement('span');
      stamp.className = 'ticket-stamp';
      stamp.setAttribute('aria-hidden', 'true');
      stamp.innerHTML = stampSvg(i);

      var stub = document.createElement('span');
      stub.className = 'ticket-stub';
      stub.appendChild(top);
      stub.appendChild(prog);

      var body = document.createElement('span');
      body.className = 'ticket-body';
      body.appendChild(titleEl);
      body.appendChild(foot);
      body.appendChild(stamp);

      btn.appendChild(stub);
      btn.appendChild(body);

      btn.addEventListener('click', function () { startAt(i); });
      btn.addEventListener('pointerenter', function (e) { if (e.pointerType === 'touch') return; setPreview(i); });
      btn.addEventListener('pointerleave', function () { if (hoverIndex === i) clearPreview(); });
      btn.addEventListener('focus', function () { setPreview(i); });
      btn.addEventListener('blur', function () { if (hoverIndex === i) clearPreview(); });

      stripEl.appendChild(btn);
      tickets.push({ el: btn, id: stop.id, bar: bar, liveText: liveText });
    });
  }

  function setPreview(index) {
    if (!model || !model.stops[index]) return;
    var pb = B.getState().playback || {};
    hoverIndex = index;
    if (pb.active) return;
    tickets.forEach(function (t, i) { t.el.classList.toggle('is-hover', i === index); });
    B.setEvent(model.stops[index].id, false);
    poll();
  }

  function clearPreview() {
    var prev = hoverIndex;
    hoverIndex = -1;
    tickets.forEach(function (t) { t.el.classList.remove('is-hover'); });
    var st = B.getState();
    if (!st.playback.active && !st.pinnedEvent && prev >= 0) B.clearHoverEvent();
    poll();
  }

  function startAt(index) {
    if (!model || !model.stops.length) return;
    if (index < 0 || index >= model.stops.length) index = 0;
    hoverIndex = -1;
    tickets.forEach(function (t) { t.el.classList.remove('is-hover'); });
    var pb = B.getState().playback || {};
    // 当前章节再点一次：播放 / 暂停切换
    if (pb.active && pb.index === index) {
      if (pb.paused) B.resumePlayback(); else B.pausePlayback(true);
      poll();
      return;
    }
    B.startPlayback(index);
    poll();
  }

  // 以各国经度为方位、纬度为半径，将每一章的参与国连接成一笔。
  function saveTicket() {
    var canvas = document.createElement('canvas');
    canvas.width = 1200; canvas.height = 1580;
    var ctx = canvas.getContext('2d');
    var bg = ctx.createLinearGradient(0,0,0,1580);
    bg.addColorStop(0,'#172d45');bg.addColorStop(1,'#050c15');
    ctx.fillStyle=bg;ctx.fillRect(0,0,1200,1580);
    ctx.strokeStyle='#c5aa79';ctx.lineWidth=2;ctx.strokeRect(44,44,1112,1492);
    function text(value,x,y,size,color,font) {
      ctx.font=size+'px '+(font||'"PingFang SC", sans-serif');ctx.fillStyle=color;ctx.fillText(value,x,y);
    }
    function circle(x,y,r,fill){
      ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);
      if(fill){ctx.fillStyle=fill;ctx.fill()}else ctx.stroke();
    }
    var date = new Date(Date.parse(window.SNAPSHOT_SLOT)+8*3600000);
    var slot = isNaN(date)?'':date.toISOString().slice(0,16).replace('T',' ');
    var gold='#eccb91', white='#f7f3ec', mist='#aabdcf';
    text('世界头条切片',105,175,70,white,'"Songti SC", serif');
    text('轨道观测纪念票',842,166,34,gold);
    text(slot+'   北京时间',108,240,32,mist);
    ctx.strokeStyle='#99b2c038';ctx.lineWidth=1.4;
    [100,190,280,370,406].forEach(function(r){circle(600,710,r)});
    for(var tick=0;tick<120;tick++){
      var angle=tick*Math.PI/60;
      var inner=tick%10?397:382;
      ctx.beginPath();ctx.moveTo(600+inner*Math.cos(angle),710+inner*Math.sin(angle));
      ctx.lineTo(600+406*Math.cos(angle),710+406*Math.sin(angle));ctx.stroke();
    }
    var points = window.POINTS.map(function(p){
      var t=p.lon*Math.PI/180-Math.PI/2,r=90+(90-p.lat)*1.75;
      return {code:p.code,x:600+r*Math.cos(t),y:710+r*Math.sin(t),angle:t};
    }).sort(function(a,b){return a.angle-b.angle});
    var seen=B.getState().playback.seen;
    model.events.forEach(function(id,index){
      var vertices=points.filter(function(p){return model.links[id].codes.indexOf(p.code)>=0});
      if(!vertices.length)return;
      ctx.beginPath();ctx.moveTo(vertices[0].x,vertices[0].y);
      vertices.slice(1).forEach(function(p){ctx.lineTo(p.x,p.y)});ctx.closePath();
      ctx.strokeStyle=tickets[index].el.style.getPropertyValue('--ticket-mix-ink');
      ctx.globalAlpha=seen.includes(id)?.86:.2;ctx.lineWidth=2;ctx.stroke();ctx.globalAlpha=1;
    });
    points.forEach(function(p){
      var color=REGION_RGB[regionOf(p.code)]||REGION_RGB.other;
      circle(p.x,p.y,10,'#0e1925');circle(p.x,p.y,6,'rgb('+color.join(',')+')');
    });
    ctx.textAlign='center';text('每条折线连接同一章的样本国',600,1180,29,mist);ctx.textAlign='left';
    ctx.setLineDash([8,10]);ctx.beginPath();ctx.moveTo(44,1240);ctx.lineTo(1156,1240);ctx.strokeStyle='#c5aa79';ctx.stroke();ctx.setLineDash([]);
    text(window.VALID_COUNTRIES+' 国样本',108,1345,48,white);
    text('已看 '+seen.length+' / '+model.events.length+' 章',108,1435,40,gold);
    ctx.save();ctx.translate(956,1387);ctx.rotate(-.18);ctx.strokeStyle=gold;ctx.lineWidth=4;
    circle(0,0,100);circle(0,0,88);text('已检',-52,18,52,gold,'"Songti SC", serif');ctx.restore();
    var link=document.createElement('a');link.download='世界头条切片-'+slot.replace(/:/g,'')+'.png';
    link.href=canvas.toDataURL('image/png');link.click();
  }

  function renderMeta(state) {
    if (!metaEl || !model) return;
    var pb = state.playback || {};
    var total = model.stops.length;
    var text;
    if (pb.active) {
      text = (pb.paused ? '已暂停' : '检票中') + ' · 第 ' + (pb.index + 1) + ' / ' + total + ' 张';
    } else if (pb.finished) {
      text = '已看 ' + pb.seen.length + ' / ' + total + ' 章';
    } else if (hoverIndex >= 0 && model.stops[hoverIndex]) {
      var hs = model.stops[hoverIndex];
      text = '第 ' + (hoverIndex + 1) + ' / ' + total + ' 张 · 约 ' + Math.max(1, Math.round(hs.duration / 1000)) + ' 秒';
    } else {
      text = total + ' 章 · 约 ' + fmtDuration(model.totalSeconds);
    }
    launch.querySelector('b').textContent = pb.active ? (pb.paused ? '继续导览' : '暂停导览') : pb.finished ? '重新播放' : '播放本期';
    launch.classList.toggle('is-running', !!pb.active && !pb.paused);
    souvenir.hidden = !pb.finished;
    if (metaEl.textContent !== text) metaEl.textContent = text;
  }

  function poll() {
    if (!root || !model) return;
    var state = B.getState();
    var pb = state.playback || {};
    var total = model.stops.length;
    if (pb.active && pb.stops && pb.stops.length && pb.stops.length !== total) {
      ensureModel(true);
      return;
    }
    var active = !!pb.active, paused = !!pb.paused, finished = !!pb.finished && !active;
    var index = active ? Math.max(0, Math.min(total - 1, pb.index)) : (finished ? total - 1 : -1);
    var progress = active ? Math.max(0, Math.min(1, Number(pb.progress) || 0)) : (finished ? 1 : 0);
    var key = [active, paused, finished, index, hoverIndex, total].join('|');
    root.classList.toggle('is-playing', active && !paused);
    root.classList.toggle('is-paused', active && paused);
    root.classList.toggle('is-finished', finished);
    root.classList.toggle('is-idle', !active && !finished);
    root.classList.toggle('is-peeking', !active && hoverIndex >= 0);

    // 当前张进度条：每轮都更新（140ms 一次 + CSS 线性过渡，足够顺滑）
    if (tickets.length) {
      if (key !== lastKey) {
        lastKey = key;
        tickets.forEach(function (t, i) {
          var current = active && i === index;
          var done = pb.seen.indexOf(t.id) >= 0;
          t.el.classList.toggle('is-current', current);
          t.el.classList.toggle('is-done', done && !current);
          if (t.liveText) t.liveText.textContent = paused ? '已暂停' : '检票中';
          if (!current) t.bar.style.transform = 'scaleX(' + (done ? 1 : 0) + ')';
        });
        if (active && root.classList.contains('is-expanded') && tickets[index]) {
          var ticket = tickets[index].el;
          stripEl.scrollTo({left: ticket.offsetLeft - (stripEl.clientWidth - ticket.offsetWidth) / 2, behavior: state.reduce ? 'auto' : 'smooth'});
        }
        renderMeta(state);
      }
      if (active) {
        var cur = tickets[index];
        if (cur && cur.bar) cur.bar.style.transform = 'scaleX(' + progress.toFixed(3) + ')';
      }
    }
    var eventId = active && pb.stops && pb.stops[index] ? pb.stops[index].id : '';
    setPlaybackEvent(eventId);
    if (!active && playPanel) {
      playPanel.hidden = true;
      if (playToggle) playToggle.setAttribute('aria-expanded', 'false');
    }
  }

  /* 播放台：同题样本国名单（沿用原有增强） */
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

  /* 章节标题卡：每次进入新章节由地球脚本回调 */
  window.__WHS_ON_CHAPTER__ = function (stop, index, total) {
    if (!slateEl) return;
    var ev = links()[stop.id] || {};
    var title = eventTitle(ev);
    var count = eventCount(ev);
    slateEl.textContent = '';
    var kicker = document.createElement('span');
    kicker.className = 'guide-slate-kicker';
    kicker.textContent = '第 ' + pad2(index + 1) + ' / ' + pad2(total) + ' 章' + (count ? ' · ' + count + ' 国样本同报' : '');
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

  function build() {
    var old = document.getElementById('play-snapshot');
    if (!old || !old.parentNode) return false;
    root = document.createElement('section');
    root.className = 'guide-tickets is-idle';
    root.id = 'guide-key';
    root.setAttribute('aria-label', '本期导览：票根');

    var head = document.createElement('div');
    head.className = 'ticket-head';
    launch = document.createElement('button');
    launch.className = 'guide-launch';
    launch.type = 'button';
    launch.innerHTML = '<i aria-hidden="true"></i><b>播放本期</b>';
    launch.onclick = function () {
      var pb = B.getState().playback;
      startAt(pb.active ? pb.index : 0);
    };
    metaEl = document.createElement('span');
    metaEl.className = 'ticket-meta';
    metaEl.id = 'guide-meta';
    launch.appendChild(metaEl);
    expand = document.createElement('button');
    expand.className = 'guide-expand';
    expand.type = 'button';
    expand.setAttribute('aria-expanded', 'false');
    expand.setAttribute('aria-controls', 'guide-strip');
    expand.textContent = '展开票根';
    expand.onclick = function () {
      var open = root.classList.toggle('is-expanded');
      expand.setAttribute('aria-expanded', String(open));
      expand.textContent = open ? '收起票根' : '展开票根';
      stripEl.hidden = !open;
      if (!open) clearPreview();
      else if (window.innerWidth <= 760) stripEl.scrollIntoView({block:'nearest',behavior:B.getState().reduce?'auto':'smooth'});
    };
    head.append(launch,expand);
    souvenir = document.createElement('button');
    souvenir.type = 'button';
    souvenir.className = 'guide-souvenir';
    souvenir.textContent = '保存本期纪念票 ↓';
    souvenir.hidden = true;
    souvenir.onclick = saveTicket;

    stripEl = document.createElement('div');
    stripEl.className = 'ticket-strip';
    stripEl.id = 'guide-strip';
    stripEl.hidden = true;
    stripEl.setAttribute('role', 'group');
    stripEl.setAttribute('aria-label', '本期导览章节票根');
    stripEl.addEventListener('keydown', function (e) {
      if (!tickets.length) return;
      var at = -1;
      for (var i = 0; i < tickets.length; i++) if (tickets[i].el === document.activeElement) at = i;
      if (at < 0) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); tickets[(at + 1) % tickets.length].el.focus(); }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); tickets[(at - 1 + tickets.length) % tickets.length].el.focus(); }
      else if (e.key === 'Home') { e.preventDefault(); tickets[0].el.focus(); }
      else if (e.key === 'End') { e.preventDefault(); tickets[tickets.length - 1].el.focus(); }
      else if (e.key === 'Escape' && !B.getState().playback.active) { clearPreview(); }
    });

    root.appendChild(head);
    root.appendChild(souvenir);
    root.appendChild(stripEl);

    var oldParent = old.parentNode;
    oldParent.removeChild(old);
    if (document.getElementById('guide-slot')) document.getElementById('guide-slot').appendChild(root);
    else oldParent.appendChild(root);

    slateEl = document.createElement('div');
    slateEl.className = 'guide-slate';
    slateEl.id = 'guide-slate';
    slateEl.setAttribute('aria-live', 'polite');
    document.body.appendChild(slateEl);

    // 播放台增强：同题样本国名单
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
    return true;
  }

  function init() {
    if (!build()) return;
    ensureModel(true);
    poll();
    document.addEventListener('whs:playback', poll);
    setInterval(function () { if (!document.hidden && root.classList.contains('is-playing')) poll(); }, 140);
    root.addEventListener('mouseenter', function () { if (!B.getState().playback.active) ensureModel(false); });
    window.addEventListener('resize', function () {
      clearTimeout(window.__ticketResizeTimer);
      window.__ticketResizeTimer = setTimeout(function () {
        if (!model) return;
        poll();
      }, 150);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
