(function () {
  'use strict';
  var DATA = window.DESIGN_DATA;
  if (!DATA) return;
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var body = document.body;

  var GEO = {
    US: [-98, 39], CA: [-106, 56], MX: [-102, 23], BR: [-51, -10],
    GB: [-2, 54], DE: [10, 51], FR: [2, 47], IT: [12, 42], ES: [-4, 40], RU: [100, 61],
    CN: [104, 36], JP: [138, 36], KR: [128, 36], IN: [78, 22], ID: [113, -2],
    AU: [133, -25], ZA: [24, -29]
  };
  var REGION_COLOR = {
    asia: '#ffc35a', americas: '#55a7ff', europe: '#b69cff',
    oceania: '#42d6c5', africa: '#e8a754'
  };
  var REGION_LABEL = {
    asia: '亚洲', americas: '美洲', europe: '欧洲', oceania: '大洋洲', africa: '非洲'
  };

  var panel = $('.d-panel');
  var overview = $('.d-overview');
  var countryViews = $$('.d-country-view');
  var railLinks = $$('.d-rail a');
  var labels = {};
  var activeCode = null;
  var activeEvent = null;
  var drawerTrigger = null;
  var closeDrawerBtn = $('#d-drawer-close');

  function countryByCode(code) {
    for (var i = 0; i < DATA.countries.length; i += 1) {
      if (DATA.countries[i].code === code) return DATA.countries[i];
    }
    return null;
  }

  function itemTitles(item) {
    var original = item.titleOriginal || item.titleDisplay || '';
    var display = item.titleDisplay || '';
    var zh = display && display !== original ? display : '';
    return { original: original, zh: zh, primary: zh || original };
  }

  function clearEventFocus() {
    activeEvent = null;
    $$('.globe-label.is-related').forEach(function (el) { el.classList.remove('is-related'); });
    var cap = $('#globe-caption');
    if (cap) cap.classList.remove('is-open');
    if (window.__globeClearArcs) window.__globeClearArcs();
  }

  function setActiveCountry(code) {
    activeCode = code || null;
    railLinks.forEach(function (a) {
      a.classList.toggle('is-active', a.getAttribute('data-code') === activeCode);
    });
    if (activeCode) {
      if (overview) overview.hidden = true;
      countryViews.forEach(function (view) {
        view.classList.toggle('is-active', view.getAttribute('data-country-view') === activeCode);
      });
      $$('.globe-label').forEach(function (el) {
        el.classList.toggle('is-active', el.getAttribute('data-code') === activeCode);
      });
    } else {
      if (overview) overview.hidden = false;
      countryViews.forEach(function (view) { view.classList.remove('is-active'); });
      $$('.globe-label').forEach(function (el) { el.classList.remove('is-active'); });
    }
  }

  function selectCountry(code, opts) {
    if (!countryByCode(code)) return;
    closeDrawer(true);
    clearEventFocus();
    setActiveCountry(code);
    body.classList.remove('is-globe-mode');
    var link = $('.d-rail a[data-code="' + code + '"]');
    if (link && link.scrollIntoView) {
      try { link.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); } catch (e) {}
    }
    if (window.__globeFocus) {
      var geo = GEO[code];
      if (geo) window.__globeFocus(geo[0], geo[1]);
    }
    if (!opts || opts.hash !== false) {
      try { history.replaceState(null, '', '#' + code); } catch (e) {}
    }
    if (panel) panel.scrollTop = 0;
  }

  function showWorld(opts) {
    closeDrawer(true);
    clearEventFocus();
    setActiveCountry(null);
    if (window.__globeFocus) window.__globeFocus(104, 32, true);
    if (!opts || opts.hash !== false) {
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
    }
    if (panel) panel.scrollTop = 0;
  }

  function selectEvent(eventId) {
    var ev = DATA.eventLinks[eventId];
    if (!ev) return;
    if (activeEvent === eventId) {
      clearEventFocus();
      return;
    }
    activeEvent = eventId;
    $$('.globe-label').forEach(function (el) {
      el.classList.toggle('is-related', (ev.codes || []).indexOf(el.getAttribute('data-code')) !== -1);
    });
    var cap = $('#globe-caption');
    if (cap) {
      var title = ev.translation || ev.label || '';
      var original = ev.translation && ev.label && ev.cnLabel !== ev.zh ? ev.label : (ev.original && ev.original !== title ? ev.original : '');
      var names = (ev.codes || []).map(function (code) {
        var c = countryByCode(code);
        return c ? c.name : code;
      }).join('、');
      cap.innerHTML = '<strong></strong><span></span>';
      cap.firstChild.textContent = title;
      cap.lastChild.textContent = ev.count + ' 国样本同报 · ' + names;
      cap.classList.add('is-open');
    }
    if (window.__globeArcs) window.__globeArcs(ev.codes || []);
  }

  /* ── drawer ─────────────────────────────────────────────── */
  function openDrawer(code, rank, trigger) {
    var country = countryByCode(code);
    if (!country) return;
    var item = null;
    for (var i = 0; i < country.items.length; i += 1) {
      if (Number(country.items[i].rank) === Number(rank)) { item = country.items[i]; break; }
    }
    if (!item) return;
    var titles = itemTitles(item);
    drawerTrigger = trigger || null;
    $('#d-drawer-kicker').textContent = country.name + ' ' + country.code + ' · 新闻摘要';
    $('#d-drawer-title').textContent = titles.primary;
    var origEl = $('#d-drawer-original');
    if (titles.zh) {
      origEl.hidden = false;
      origEl.textContent = titles.original;
    } else {
      origEl.hidden = true;
      origEl.textContent = '';
    }
    var sumBox = $('#d-drawer-summary');
    var emptyEl = $('#d-drawer-empty');
    if (item.summary) {
      sumBox.hidden = false;
      emptyEl.hidden = true;
      $('#d-drawer-summary-text').textContent = item.summary;
    } else {
      sumBox.hidden = true;
      emptyEl.hidden = false;
      emptyEl.textContent = item.linkDecoded ? '这条标题暂无摘要，可查看事件档案或读原文。' : '这条标题暂无摘要，可查看事件档案。';
    }
    var meta = [country.name + ' ' + country.code, '本国第 ' + item.rank + ' 条'];
    if (item.publisher) meta.push(item.publisher);
    if (item.publishedAt) {
      var d = new Date(item.publishedAt);
      if (!isNaN(d)) meta.push(new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(d) + ' 北京');
    }
    if ((item.consensusCount || 0) >= 2) meta.push(item.consensusCount + ' 国样本同报');
    $('#d-drawer-meta').textContent = meta.join(' · ');
    var archive = $('#d-drawer-archive');
    archive.href = 'event.html' + (item.eventId ? '?e=' + encodeURIComponent(item.eventId) : '');
    var source = $('#d-drawer-source');
    var external = item.linkDecoded === true && /^https?:\/\//.test(item.url || '');
    if (external) {
      source.hidden = false;
      source.href = item.url;
    } else {
      source.hidden = true;
      source.removeAttribute('href');
    }
    body.classList.add('is-drawer-open');
    var drawer = $('.d-drawer');
    if (drawer) drawer.setAttribute('aria-hidden', 'false');
    if (closeDrawerBtn) { try { closeDrawerBtn.focus({ preventScroll: true }); } catch (e) {} }
  }

  function closeDrawer(instant) {
    if (!body.classList.contains('is-drawer-open')) return;
    body.classList.remove('is-drawer-open');
    var drawer = $('.d-drawer');
    if (drawer) drawer.setAttribute('aria-hidden', 'true');
    if (!instant && drawerTrigger) { try { drawerTrigger.focus({ preventScroll: true }); } catch (e) {} }
    drawerTrigger = null;
  }

  /* ── bind events ────────────────────────────────────────── */
  $$('.d-event-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      selectEvent(btn.getAttribute('data-event'));
    });
  });

  $$('.d-country-link').forEach(function (link) {
    link.addEventListener('click', function (ev) {
      ev.preventDefault();
      selectCountry(link.getAttribute('data-code'));
    });
  });

  railLinks.forEach(function (link) {
    link.addEventListener('click', function (ev) {
      ev.preventDefault();
      selectCountry(link.getAttribute('data-code'));
    });
  });

  $$('.d-headline-link').forEach(function (link) {
    link.addEventListener('click', function (ev) {
      if (link.getAttribute('data-direct') === 'true') return;
      ev.preventDefault();
      openDrawer(link.getAttribute('data-code'), link.getAttribute('data-rank'), link);
    });
  });

  $$('.d-related').forEach(function (btn) {
    btn.addEventListener('click', function () {
      selectEvent(btn.getAttribute('data-event'));
    });
  });

  $$('.d-badge[data-detail-id]').forEach(function (badge) {
    badge.addEventListener('click', function () {
      var detail = document.getElementById(badge.getAttribute('data-detail-id'));
      if (detail) detail.hidden = !detail.hidden;
    });
  });

  var brand = $('#d-brand');
  if (brand) {
    brand.addEventListener('click', function (ev) {
      ev.preventDefault();
      showWorld();
    });
  }
  var worldBtn = $('#d-world-view');
  if (worldBtn) worldBtn.addEventListener('click', function () { showWorld(); });

  var originalToggle = $('#d-original-toggle');
  if (originalToggle) {
    originalToggle.addEventListener('click', function () {
      body.classList.toggle('hide-original');
      originalToggle.textContent = body.classList.contains('hide-original') ? '显示原文' : '只看中文';
    });
  }

  if (closeDrawerBtn) closeDrawerBtn.addEventListener('click', function () { closeDrawer(false); });
  var dismissBtn = $('#d-drawer-dismiss');
  if (dismissBtn) dismissBtn.addEventListener('click', function () { closeDrawer(false); });
  var mask = $('.d-drawer-mask');
  if (mask) mask.addEventListener('click', function () { closeDrawer(false); });

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') {
      if (body.classList.contains('is-drawer-open')) { ev.preventDefault(); closeDrawer(false); return; }
      if (activeEvent) { clearEventFocus(); return; }
      if (activeCode) { ev.preventDefault(); showWorld(); }
      return;
    }
    if (ev.key === 'Tab' && body.classList.contains('is-drawer-open')) {
      var drawer = $('.d-drawer');
      if (!drawer) return;
      var focusables = $$('button, a[href], input, [tabindex]:not([tabindex="-1"])', drawer).filter(function (el) { return !el.hidden && el.offsetParent !== null; });
      if (!focusables.length) return;
      var first = focusables[0];
      var last = focusables[focusables.length - 1];
      if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
    }
  });

  window.addEventListener('hashchange', function () {
    var code = location.hash.replace('#', '').toUpperCase();
    if (code && countryByCode(code)) selectCountry(code, { hash: false });
    else showWorld({ hash: false });
  });

  /* ── globe ──────────────────────────────────────────────── */
  function initGlobe() {
    if (!window.THREE) return;
    var canvas = $('#globe-canvas');
    var labelLayer = $('#globe-labels');
    if (!canvas || !labelLayer) return;
    var renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
    } catch (e) { return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    camera.position.set(0, 0, 6.1);

    var globe = new THREE.Group();
    globe.rotation.order = 'YXZ';
    globe.rotation.x = 0;
    globe.rotation.y = -3.4;
    scene.add(globe);

    function latLon(lon, lat, r) {
      var latRad = lat * Math.PI / 180;
      // Three.js SphereGeometry 的等距柱状纹理 u=0.5 对应经度 0；补偿纹理经度偏移 90°。
      var lonRad = (lon + 90) * Math.PI / 180;
      return new THREE.Vector3(
        r * Math.cos(latRad) * Math.sin(lonRad),
        r * Math.sin(latRad),
        r * Math.cos(latRad) * Math.cos(lonRad)
      );
    }

    if (DATA.textureDataUrl) {
      var loader = new THREE.TextureLoader();
      loader.load(DATA.textureDataUrl, function (tex) {
        if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
        var mat = new THREE.MeshPhongMaterial({ map: tex, shininess: 12, specular: new THREE.Color(0x2b4b68) });
        var earth = new THREE.Mesh(new THREE.SphereGeometry(1.32, 72, 48), mat);
        globe.add(earth);
      });
    }
    var halo = new THREE.Mesh(
      new THREE.SphereGeometry(1.37, 48, 32),
      new THREE.MeshBasicMaterial({ color: 0x3f8cff, transparent: true, opacity: 0.075, side: THREE.BackSide })
    );
    globe.add(halo);

    scene.add(new THREE.AmbientLight(0xffffff, 0.82));
    var light = new THREE.DirectionalLight(0xcfe4ff, 1.25);
    light.position.set(-2.4, 2.2, 4.2);
    scene.add(light);
    var light2 = new THREE.DirectionalLight(0x3f6d9f, 0.42);
    light2.position.set(2.5, -1.5, -2.5);
    scene.add(light2);

    var markerGeo = new THREE.SphereGeometry(0.024, 12, 12);
    var markers = {};
    var arcsGroup = new THREE.Group();
    globe.add(arcsGroup);

    DATA.countries.forEach(function (country) {
      var geo = GEO[country.code];
      if (!geo) return;
      var color = REGION_COLOR[country.region] || '#8fc7ff';
      var mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color) });
      var mesh = new THREE.Mesh(markerGeo, mat);
      mesh.position.copy(latLon(geo[0], geo[1], 1.355));
      mesh.userData = { code: country.code, baseColor: color };
      globe.add(mesh);
      markers[country.code] = mesh;

      var label = document.createElement('button');
      label.type = 'button';
      label.className = 'globe-label';
      label.setAttribute('data-code', country.code);
      label.setAttribute('data-region', country.region);
      label.innerHTML = '<span class="dot"></span>' + country.name;
      label.addEventListener('click', function () { selectCountry(country.code); });
      labelLayer.appendChild(label);
      labels[country.code] = { el: label, geo: geo, marker: mesh };
    });

    var dragging = false;
    var lastX = 0, lastY = 0, moved = 0;
    var autoRotate = true;
    var targetRot = { x: 0, y: -3.4, active: false };
    var targetZ = 6.1;

    canvas.addEventListener('pointerdown', function (ev) {
      dragging = true; moved = 0; lastX = ev.clientX; lastY = ev.clientY;
      try { canvas.setPointerCapture(ev.pointerId); } catch (e) {}
      targetRot.active = false;
    });
    canvas.addEventListener('pointermove', function (ev) {
      if (!dragging) return;
      var dx = ev.clientX - lastX;
      var dy = ev.clientY - lastY;
      lastX = ev.clientX; lastY = ev.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      globe.rotation.y += dx * 0.0052;
      globe.rotation.x = Math.max(-1.15, Math.min(1.15, globe.rotation.x + dy * 0.0035));
      targetRot.x = globe.rotation.x;
      targetRot.y = globe.rotation.y;
    });
    function endDrag(ev) {
      if (!dragging) return;
      dragging = false;
      try { if (ev && ev.pointerId !== undefined) canvas.releasePointerCapture(ev.pointerId); } catch (e) {}
      if (moved < 6 && ev) {
        var hit = pickMarker(ev);
        if (hit) selectCountry(hit);
      }
    }
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', function () { dragging = false; });
    canvas.addEventListener('wheel', function (ev) {
      ev.preventDefault();
      targetZ = Math.max(3.4, Math.min(8.0, targetZ + ev.deltaY * 0.0016));
    }, { passive: false });
    window.addEventListener('resize', resize);
    resize();

    var raycaster = new THREE.Raycaster();
    var pointer = new THREE.Vector2();
    function pickMarker(ev) {
      var rect = canvas.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      var meshes = Object.keys(markers).map(function (code) { return markers[code]; });
      var hits = raycaster.intersectObjects(meshes, false);
      return hits.length ? hits[0].object.userData.code : null;
    }

    function resize() {
      var w = canvas.clientWidth || window.innerWidth;
      var h = canvas.clientHeight || window.innerHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }

    var world = new THREE.Vector3();
    var projected = new THREE.Vector3();
    function updateLabels() {
      var w = canvas.clientWidth;
      var h = canvas.clientHeight;
      Object.keys(labels).forEach(function (code) {
        var entry = labels[code];
        entry.marker.getWorldPosition(world);
        projected.copy(world).project(camera);
        var visible = world.z > 0.03 && Math.abs(projected.x) <= 1.02 && Math.abs(projected.y) <= 1.02;
        var x = (projected.x * 0.5 + 0.5) * w;
        var y = (-projected.y * 0.5 + 0.5) * h;
        entry.el.style.opacity = visible ? '1' : '0';
        entry.el.style.pointerEvents = visible ? 'auto' : 'none';
        entry.el.style.transform = 'translate(-50%, -100%) translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
      });
    }

    window.__globeFocus = function (lon, lat, worldView) {
      autoRotate = !!worldView;
      targetRot.y = -(lon + 90) * Math.PI / 180;
      targetRot.x = 0;
      targetRot.active = true;
    };
    window.__globeClearArcs = function () {
      while (arcsGroup.children.length) {
        var child = arcsGroup.children.pop();
        if (child.geometry) child.geometry.dispose();
        if (child.material) child.material.dispose();
      }
    };
    window.__globeArcs = function (codes) {
      window.__globeClearArcs();
      var list = (codes || []).filter(function (code) { return GEO[code]; });
      if (list.length < 2) return;
      var anchor = latLon(GEO[list[0]][0], GEO[list[0]][1], 1.34);
      for (var i = 1; i < list.length; i += 1) {
        var geo = GEO[list[i]];
        var end = latLon(geo[0], geo[1], 1.34);
        var mid = anchor.clone().add(end).multiplyScalar(0.5).normalize().multiplyScalar(1.72);
        var curve = new THREE.QuadraticBezierCurve3(anchor, mid, end);
        var pts = curve.getPoints(36);
        var geom = new THREE.BufferGeometry().setFromPoints(pts);
        var mat = new THREE.LineBasicMaterial({ color: 0xe8b34b, transparent: true, opacity: 0.82 });
        arcsGroup.add(new THREE.Line(geom, mat));
      }
      var c0 = GEO[list[0]];
      autoRotate = false;
      targetRot.y = -(c0[0] + 90) * Math.PI / 180;
      targetRot.x = 0;
      targetRot.active = true;
    };

    var last = performance.now();
    function frame(now) {
      var dt = Math.min(50, now - last);
      last = now;
      if (targetRot.active) {
        var ease = 1 - Math.pow(0.002, dt / 1000);
        globe.rotation.y += (targetRot.y - globe.rotation.y) * ease;
        globe.rotation.x += (targetRot.x - globe.rotation.x) * ease;
        if (Math.abs(targetRot.y - globe.rotation.y) < 0.002 && Math.abs(targetRot.x - globe.rotation.x) < 0.002) {
          targetRot.active = false;
        }
      } else if (autoRotate && !dragging) {
        globe.rotation.y += dt * 0.000045;
      }
      camera.position.z += (targetZ - camera.position.z) * 0.08;
      Object.keys(markers).forEach(function (code) {
        var mesh = markers[code];
        var related = activeEvent && DATA.eventLinks[activeEvent] && DATA.eventLinks[activeEvent].codes.indexOf(code) !== -1;
        var isActive = activeCode === code;
        var s = isActive ? 1.75 : (related ? 1.45 : 1);
        mesh.scale.x += (s - mesh.scale.x) * 0.15;
        mesh.scale.y += (s - mesh.scale.y) * 0.15;
        mesh.scale.z += (s - mesh.scale.z) * 0.15;
        mesh.material.color.set(isActive || related ? '#ffe1a1' : mesh.userData.baseColor);
      });
      renderer.render(scene, camera);
      updateLabels();
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  // initial state
  var initial = location.hash.replace('#', '').toUpperCase();
  if (initial && countryByCode(initial)) {
    setActiveCountry(initial);
    var g = GEO[initial];
    // globe not ready yet; focus via callback after init will be set
    setTimeout(function () { if (window.__globeFocus && g) window.__globeFocus(g[0], g[1]); }, 0);
  } else {
    setActiveCountry(null);
  }
  initGlobe();
})();
