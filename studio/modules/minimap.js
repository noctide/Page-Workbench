// 快照只在内容变化后重建。内部滚动与视口移动独立同步。
export function createMinimap({ CFG, frame, iframe, $, activeRoot, viewport }) {
  const { stage, fit, stageW, stageH, docH } = viewport;
  /* ---------- 小地图 ---------- */
  var mmapScale = 0.1, mmapLeft = 0, mmapW = 0, mmapH = 0;
  var scrollTargets = new Set(), scrollFrame = 0, mapTimer = 0, lastBuild = -Infinity;
  var excluded = (CFG.ui.whitelist || []).concat(['script','[data-pbx-runtime]','#pb-badge-layer','#pbx-chip-layer','base','meta[http-equiv="refresh"]']).join(',');
  function trackInnerScroll(e) {
    if (e.target.nodeType !== 1) return;
    scrollTargets.add(e.target);
    if (!scrollFrame && !$('#mmap').classList.contains('fold')) scrollFrame = requestAnimationFrame(syncInnerScroll);
  }
  // 缩略图不含脚本与编辑工具层，按剩余兄弟节点的顺序定位滚动容器。
  function syncInnerScroll() {
    scrollFrame = 0;
    var preview = $('#mmap-thumb iframe[data-ready]');
    if (!preview || !preview.contentDocument || !frame.doc) return;
    scrollTargets.forEach(function (el) {
      if (!el.isConnected || el.ownerDocument !== frame.doc) { scrollTargets.delete(el); return; }
      var target = preview.contentDocument.getElementById(el.id);
      if (!target && frame.doc.body.contains(el)) {
        var path = [];
        for (var node = el; node !== frame.doc.body; node = node.parentElement) {
          var index = 0;
          for (var prev = node.previousElementSibling; prev; prev = prev.previousElementSibling) {
            if (!prev.matches(excluded)) index++;
          }
          path.push(index);
        }
        target = preview.contentDocument.body;
        while (target && path.length) target = target.children[path.pop()];
      }
      if (target) { target.scrollTop = el.scrollTop; target.scrollLeft = el.scrollLeft; }
      if (!el.scrollTop && !el.scrollLeft) scrollTargets.delete(el);
    });
  }
  function clearMinimap() {
    clearTimeout(mapTimer); mapTimer = 0; lastBuild = -Infinity;
    cancelAnimationFrame(scrollFrame); scrollFrame = 0;
    $('#mmap-thumb').replaceChildren();
    $('#mmap-body').style.height = '0px';
    mmapW = mmapH = 0; updateMinimapRect();
  }
  function buildMinimap() {
    if ($('#mmap').classList.contains('fold') || mapTimer) return;
    // 合并加载、切页和连续 DOM 更新。滚动只移动视口框或同步内部容器。
    mapTimer = setTimeout(function () {
      mapTimer = 0;
      lastBuild = performance.now();
      renderMinimap();
    }, Math.max(0, 300 - (performance.now() - lastBuild)));
  }
  function renderMinimap() {
    var thumb = $('#mmap-thumb'), body = $('#mmap-body');
    if (frame.pageLoading || !frame.sameOrigin || !frame.doc || !activeRoot()) { clearMinimap(); return; }
    var contentW = viewport.contentW, pageH = docH(), viewportH = iframe.clientHeight || pageH;
    var mapWidth = body.clientWidth || 178;
    mmapScale = Math.min(mapWidth / contentW, Math.max(48, window.innerHeight * 0.3) / pageH);
    mmapW = contentW * mmapScale; mmapH = pageH * mmapScale; mmapLeft = (mapWidth - mmapW) / 2;
    body.style.height = mmapH + 'px';
    thumb.style.left = mmapLeft + 'px';
    thumb.style.width = contentW + 'px'; thumb.style.height = pageH + 'px';
    thumb.style.transform = 'scale(' + mmapScale + ')';

    var snapshot = frame.doc.documentElement.cloneNode(true);
    var styles = snapshot.querySelectorAll('style');
    frame.doc.querySelectorAll('style').forEach(function (style, i) {
      try { styles[i].textContent = Array.prototype.map.call(style.sheet.cssRules, function (rule) { return rule.cssText; }).join('\n'); } catch (e) {}
    });
    var controls = snapshot.querySelectorAll('input,textarea,option');
    frame.doc.querySelectorAll('input,textarea,option').forEach(function (control, i) {
      var clone = controls[i];
      if (control.tagName === 'TEXTAREA') clone.textContent = control.value;
      else if (control.tagName === 'OPTION') clone.toggleAttribute('selected', control.selected);
      else {
        if (control.type !== 'file') clone.setAttribute('value', control.value);
        clone.toggleAttribute('checked', control.checked);
      }
    });
    var canvases = snapshot.querySelectorAll('canvas');
    frame.doc.querySelectorAll('canvas').forEach(function (canvas, i) {
      try {
        var img = frame.doc.createElement('img'); img.src = canvas.toDataURL();
        Array.prototype.forEach.call(canvas.attributes, function (attr) { if (attr.name !== 'width' && attr.name !== 'height') img.setAttribute(attr.name, attr.value); });
        var css = frame.win.getComputedStyle(canvas);
        for (var ci = 0; ci < css.length; ci++) img.style.setProperty(css[ci], css.getPropertyValue(css[ci]));
        canvases[i].replaceWith(img);
      } catch (e) {}
    });
    snapshot.querySelectorAll(excluded).forEach(function (n) { n.remove(); });
    snapshot.querySelectorAll('*').forEach(function (n) {
      ['pbx-anno', 'pbx-move', 'pbx-pick', 'pbx-context-selected', 'pbx-moving', 'pbx-move-selected', 'pbx-panning', 'pbx-hover', 'pbx-editing', 'pbx-edited', 'pb-anno-on'].forEach(function (name) { n.classList.remove(name); });
      n.removeAttribute('autofocus');
      Array.prototype.slice.call(n.attributes).forEach(function (attr) { if (/^on/i.test(attr.name)) n.removeAttribute(attr.name); });
    });
    snapshot.classList.remove('pb-anno-on');
    var base = frame.doc.createElement('base'); base.href = frame.doc.baseURI;
    var head = snapshot.querySelector('head'); head.insertBefore(base, head.firstChild);
    if (frame.doc.adoptedStyleSheets) frame.doc.adoptedStyleSheets.forEach(function (sheet) {
      try { var style = frame.doc.createElement('style'); style.textContent = Array.prototype.map.call(sheet.cssRules, function (rule) { return rule.cssText; }).join('\n'); head.appendChild(style); } catch (e) {}
    });
    var preview = thumb.querySelector('iframe[data-minimap]');
    if (!preview) {
      preview = document.createElement('iframe'); preview.setAttribute('data-minimap', '');
      preview.setAttribute('sandbox', 'allow-same-origin'); preview.setAttribute('aria-hidden', 'true'); preview.tabIndex = -1;
      preview.title = '方案缩略图'; preview.style.cssText = 'display:block;border:0;pointer-events:none;';
      preview.addEventListener('load', function () {
        var loadedDoc = preview.contentDocument;
        Promise.resolve(loadedDoc && loadedDoc.fonts ? loadedDoc.fonts.ready : null).then(function () {
          if (!preview.isConnected || preview.contentDocument !== loadedDoc || frame.pageLoading) return;
          preview.style.visibility = 'visible'; preview.setAttribute('data-ready', '');
          syncInnerScroll();
        });
      });
      thumb.appendChild(preview);
    }
    preview.style.width = contentW + 'px'; preview.style.height = viewportH + 'px';
    var html = '<!doctype html>' + snapshot.outerHTML;
    if (preview.srcdoc !== html) { preview.style.visibility = 'hidden'; preview.removeAttribute('data-ready'); preview.srcdoc = html; }
    updateMinimapRect();
  }
  function updateMinimapRect() {
    if (!frame.win) return;
    var scale = viewport.scale, vp = $('#mmap-vp');
    var width = Math.min(mmapW, Math.max(8, stageW() / scale * mmapScale));
    var height = Math.min(mmapH, Math.max(6, stageH() / scale * mmapScale));
    vp.style.left = mmapLeft + Math.max(0, Math.min(mmapW - width, (stage.scrollLeft - fit.offsetLeft) / scale * mmapScale)) + 'px';
    vp.style.top = Math.max(0, Math.min(mmapH - height, stage.scrollTop / scale * mmapScale)) + 'px';
    vp.style.width = width + 'px'; vp.style.height = height + 'px';
  }
  (function () {
    var body = $('#mmap-body'), dragging = false;
    var grabX = 0, grabY = 0;
    function jump(e) {
      if (!mmapW || !mmapH) return;
      var scale = viewport.scale, r = body.getBoundingClientRect();
      var x = Math.max(0, Math.min(mmapW, e.clientX - r.left - mmapLeft - grabX)) / mmapScale;
      var y = Math.max(0, Math.min(mmapH, e.clientY - r.top - grabY)) / mmapScale;
      stage.scrollLeft = Math.max(0, x * scale + fit.offsetLeft - stageW() / 2);
      stage.scrollTop = Math.max(0, y * scale + fit.offsetTop - stageH() / 2);
    }
    body.addEventListener('pointerdown', function (e) {
      if (!e.isPrimary || e.button !== 0) return;
      dragging = true; body.setPointerCapture(e.pointerId);
      var vp = $('#mmap-vp'), rect = vp.getBoundingClientRect();
      grabX = e.target === vp ? e.clientX - rect.left - rect.width / 2 : 0;
      grabY = e.target === vp ? e.clientY - rect.top - rect.height / 2 : 0;
      if (e.target !== vp) jump(e);
      e.preventDefault();
    });
    body.addEventListener('pointermove', function (e) { if (dragging && body.hasPointerCapture(e.pointerId)) jump(e); });
    body.addEventListener('lostpointercapture', function () { dragging = false; });
  })();
  stage.addEventListener('scroll', updateMinimapRect, { passive: true });
  function foldMap(folded) {
    $('#mmap').classList.toggle('fold', folded);
    var button = $('#mmap-fold');
    button.textContent = folded ? '▸' : '▾';
    button.setAttribute('aria-expanded', String(!folded));
    button.setAttribute('aria-label', folded ? '展开小地图' : '收起小地图');
    if (folded) clearMinimap(); else if (frame.doc) buildMinimap();
  }
  var narrowScreen = matchMedia('(max-width: 720px)');
  foldMap(narrowScreen.matches);
  narrowScreen.addEventListener('change', function (e) { foldMap(e.matches); });
  $('#mmap-fold').addEventListener('click', function () { foldMap(!$('#mmap').classList.contains('fold')); });

  function observeScroll(sourceDoc) {
    sourceDoc.addEventListener('scroll', trackInnerScroll, true);
    return function () {
      sourceDoc.removeEventListener('scroll', trackInnerScroll, true);
      scrollTargets.clear();
    };
  }
  return { buildMinimap, clearMinimap, updateMinimapRect, observeScroll };
}
