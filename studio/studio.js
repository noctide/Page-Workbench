import { createPages } from './modules/pages.js';
import { createViewport } from './modules/viewport.js';
import { createMinimap } from './modules/minimap.js';

(function () {
  'use strict';
  var studioURL = new URL(document.baseURI);
  var qs = studioURL.searchParams;

  /* ---------- 配置合并(内核默认值 → 注入配置 → URL 覆盖) ---------- */
  var DEFAULTS = {
    title: 'Page Workbench',
    source: { mode: 'single', file: 'proto.html', dir: 'pages/', urls: [], entry: '', index: '' },
    pages: { container: '.pg-sec', activeClass: 'act', idAttr: 'data-page', switch: 'auto', rootId: 'pg-{id}', list: [], overview: null, single: false, singlePerFile: false, defaultId: '' },
    viewport: { desktop: 1440, narrow: [{ match: '.is-mobile', width: 390 }] },
    ui: { whitelist: ['.pb-badge', '.pb-pop', '.pb-anno-fab', '.pbx-echip', '.pbx-edit-chip'] },
    tools: { anno: false },
    storage: { edits: 'proto.edits', comments: 'proto.anno.comments', ecount: 'proto.anno.ecount', mode: 'proto.studio.mode', annoMode: 'proto.anno.mode', page: 'proto.page', notify: 'proto.notify' },
  };
  function merge(a, b) {
    if (!b) return a;
    Object.keys(b).forEach(function (k) {
      var v = b[k];
      if (v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k])) merge(a[k], v);
      else a[k] = v;
    });
    return a;
  }
  var CFG = merge(merge({}, DEFAULTS), window.PROTO_CONFIG || {});
  if (!CFG.storage.moves) CFG.storage.moves = CFG.storage.edits + '.moves';
  if (qs.get('title')) CFG.title = qs.get('title');
  if (qs.get('src')) CFG.source.entry = qs.get('src');
  var ST = CFG.storage;
  var iframe = document.getElementById('proto');
  var win = null, doc = null, sameOrigin = true;
  var stopPageObservers = null, pageLoading = false;
  var mode = 'browse';
  var resCache = {};
  /* ---------- 顶栏品牌 ---------- */
  document.title = 'Page Workbench · ' + CFG.title;

  /* ---------- 小工具 ---------- */
  function $(s) { return document.querySelector(s); }
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function elementDetails(path, source) {
    if (!path && !source) return '';
    return '<details class="elinfo"><summary>查看定位信息</summary>' +
      (path ? '<div>元素路径 <code>' + esc(path) + '</code></div>' : '') +
      (source ? '<div>源码位置 <code>' + esc(source) + '</code></div>' : '') + '</details>';
  }
  var toastEl = $('#toast'), toastTimer = null;
  function toast(msg) { toastEl.textContent = msg; toastEl.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2800); }
  function fetchRes(path) { if (!resCache[path]) resCache[path] = fetch(path).then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); }); return resCache[path]; }

  // iframe 切页后文档会更换，模块通过只读访问器取得当前上下文。
  const frame = {
    get win() { return win; },
    get doc() { return doc; },
    get sameOrigin() { return sameOrigin; },
    get pageLoading() { return pageLoading; }
  };
  const pages = createPages({
    CFG, qs, frame, iframe, $, esc, toast, openPop, closePop, cancelOperation,
    baseURL: studioURL.href,
    showCopyActions: !(location.href === 'about:srcdoc' && window.PROTOBRIDGE_HOST),
    projectBase: new URL('../project/', import.meta.url).pathname,
    beforeLoad() {
      if (stopPageObservers) stopPageObservers();
      pageLoading = true;
      clearMinimap();
    }
  });
  const { currentPage, pageList, syncPages, syncSelect, gotoPage } = pages;
  const viewport = createViewport({ CFG, frame, iframe, $, updateMinimapRect: () => minimap.updateMinimapRect() });
  const { applyZoom, docH, iframePoint } = viewport;
  const minimap = createMinimap({ CFG, frame, iframe, $, activeRoot: pages.activeRoot, viewport });
  const { clearMinimap, buildMinimap } = minimap;

  /* ---------- 注入(配置驱动 + 可选 anno) ---------- */
  function injectNode(tag, text) { var n = doc.createElement(tag); n.setAttribute('data-pbx-runtime', ''); n.textContent = text; doc.body.appendChild(n); return n; }
  function injectAll() {
    if (stopPageObservers) stopPageObservers();
    pageLoading = false;
    try { win = iframe.contentWindow; doc = iframe.contentDocument; sameOrigin = !!doc; } catch (e) { sameOrigin = false; win = null; doc = null; toast('无法访问方案页面(跨源?):只读浏览'); }
    if (!sameOrigin || !doc || !win) { clearMinimap(); applyZoom(); return; }
    pages.syncSource();
    if (win.__PB_INJECTED) return;
    win.__PB_INJECTED = true;
    try { win.PROTOBRIDGE_CFG = CFG; } catch (e) {}
    injectNode('style', $('#bridge-css').textContent);
    injectNode('style', 'body.pbx-anno ' + pages.selector + ' { cursor: crosshair; }');
    var sourceDoc = doc, sourceWin = win, jobs = [];
    if (CFG.tools && CFG.tools.anno) {
      jobs = Promise.all([
        fetchRes(new URL('./annotation-map.js', import.meta.url).href).catch(function () { return 'window.PROTO_ANNO_MAP={pages:{}};'; }),
        fetchRes(new URL('./anno.js', import.meta.url).href),
        fetchRes(new URL('./anno.css', import.meta.url).href),
      ]).then(function (r) {
        if (doc !== sourceDoc || pageLoading) return;
        try { injectNode('script', r[0]); injectNode('script', r[1]); injectNode('style', r[2]); }
        catch (e) { toast('标注组件注入失败:' + e.message); }
      }).catch(function () { toast('标注组件资源加载失败(需要本地服务)'); });
    }
    injectNode('script', $('#bridge-src').textContent);
    Promise.resolve(jobs).then(function () {
      if (doc !== sourceDoc || pageLoading) return;
      sourceWin.postMessage({ type: 'pb-anno-set', on: false }, '*');
      syncPages(); syncSelect(); refreshCount(); applyZoom(); buildMinimap();
      pages.restorePage();
      var timer = null, lastH = docH(), resizeObserver, mutationObserver;
      function refresh() {
        if (doc !== sourceDoc || pageLoading || timer) return;
        timer = setTimeout(function () {
          timer = null;
          if (doc !== sourceDoc || pageLoading) return;
          if (docH() !== lastH) { applyZoom(); lastH = docH(); }
          buildMinimap();
        }, 100);
      }
      if (sourceWin.ResizeObserver) {
        resizeObserver = new sourceWin.ResizeObserver(function () { if (Math.abs(docH() - lastH) >= 2) refresh(); });
        resizeObserver.observe(sourceDoc.body);
      }
      if (sourceWin.MutationObserver) {
        mutationObserver = new sourceWin.MutationObserver(refresh);
        mutationObserver.observe(sourceDoc.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
      }
      ['input', 'change', 'load'].forEach(function (name) { sourceDoc.addEventListener(name, refresh, true); });
      const stopScroll = minimap.observeScroll(sourceDoc);
      if (sourceDoc.fonts) sourceDoc.fonts.ready.then(refresh);
      stopPageObservers = function () {
        clearTimeout(timer);
        stopScroll();
        if (resizeObserver) resizeObserver.disconnect();
        if (mutationObserver) mutationObserver.disconnect();
        ['input', 'change', 'load'].forEach(function (name) { sourceDoc.removeEventListener(name, refresh, true); });
        stopPageObservers = null;
      };
    });
  }
  iframe.addEventListener('load', injectAll);

  window.addEventListener('resize', function () { applyZoom(); buildMinimap(); if (win && win.__PB) paintMoveSelection(win.__PB.getMoveSelection()); });

  /* ---------- 模式 ---------- */
  function paintMode() { $('#edit-pick').setAttribute('aria-pressed', String(mode === 'pick' || mode === 'move')); }
  function setMode(m, skipRegion) {
    mode = m; paintMode();
    if (m !== 'move') $('#move-panel').hidden = true;

    if (win) {
      if (win.__PB) win.__PB.setMode(m); else win.postMessage({ type: 'pbx-mode', mode: m }, '*');
      if (!skipRegion) { try { win.postMessage({ type: 'pb-anno-set', on: m === 'anno' }, '*'); } catch (e) {} }
    }
    refreshCount();
  }
  function cancelOperation() {
    if (win && win.__PB) win.__PB.finishMove(false, true);
    setMode('browse');
  }
  $('#edit-pick').addEventListener('click', function () {
    var picking = mode === 'pick' || mode === 'move'; cancelOperation(); closePop();
    if (!picking) { setMode('pick'); toast('先选中元素，再点击框内改字；拖动右上角手柄移动，Esc 返回浏览'); }
  });
  document.addEventListener('keydown', function (e) {
    if (e.target.closest && e.target.closest('input,textarea,select')) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (mode === 'move' && win && win.__PB && win.__PB.nudgeMove(e.key, e.shiftKey)) { e.preventDefault(); return; }
    if (mode !== 'browse' || pop || !win) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      var list = pageList().map(function (p) { return p.id; }), i = Math.max(0, list.indexOf(currentPage()));
      if (list.length) gotoPage(list[(i + (e.key === 'ArrowRight' ? 1 : list.length - 1)) % list.length]);
    }
  });

  /* ---------- iframe → 工具层 ---------- */
  window.addEventListener('message', function (e) {
    if (win && e.source !== win) return;
    var d = e.data || {};
    if (pageLoading) return;
    if (d.type === 'pbx-ready' || d.type === 'pbx-page-sync' || d.type === 'pbx-page') {
      syncSelect();
      if (win) win.postMessage({ type: 'pbx-mode', mode: mode }, '*');
      viewport.reset(pages.contentWidthOf(currentPage()));
      refreshCount(); buildMinimap();
    }
    viewport.handleMessage(d);
    if (d.type === 'pbx-edit-started') paintMoveSelection(win && win.__PB && win.__PB.getMoveSelection());
    if (d.type === 'pbx-select') startLocalElement(d);
    if (d.type === 'pbx-operation-ended') { setMode('browse'); feedbackUpdated(); if (d.saved) toast('已保留文字改动，点击「发送」交给 Agent'); }
    if (d.type === 'pbx-edit-error') toast('文字未保存：本地草稿存储不可用，请重试');
    if (d.type === 'pbx-edit-unavailable') toast('该元素没有可修改的文字，仍可拖动右上角手柄移动');
    if (d.type === 'pbx-move-selected') paintMoveSelection(d.selection);
    if (d.type === 'pbx-move-saved') { feedbackUpdated(); }
    if (d.type === 'pbx-move-error') toast('移动未保存：本地草稿存储不可用');
    if (d.type === 'pbx-move-review') startLocalElement(d);
    if (d.type === 'pbx-anno-updated') { refreshCount(); if (win) win.postMessage({ type: 'pbx-anno-updated' }, '*'); }
    if (d.type === 'pbx-pick') openElForm(d, null);
    if (d.type === 'pbx-pick-edit') openElForm(d, d.id);
    if (d.type === 'pbx-edit-review') openEditReview(d);
    if (d.type === 'pbx-context') openContext(d);
    if (d.type === 'pbx-dismiss') closePop();
    if (d.type === 'pbx-undo') undoLast();
    if (d.type === 'proto-nav') gotoPage(d.page);
  });


  function placePanel(panel, rect) {
    var top = $('#bar').getBoundingClientRect().bottom + 8;
    panel.style.maxHeight = Math.max(80, innerHeight - top - 12) + 'px';
    var at = iframePoint(rect.x, rect.y), width = panel.offsetWidth;
    var right = at.x + rect.w * viewport.scale + 12, left = at.x - width - 12;
    var beside = right + width <= innerWidth - 8 || left >= 8;
    var y = beside ? at.y : at.y + rect.h * viewport.scale + 10;
    if (!beside && y + panel.offsetHeight > innerHeight - 12 && at.y - panel.offsetHeight - 10 >= top) y = at.y - panel.offsetHeight - 10;
    panel.style.left = Math.max(8, Math.min(right + width <= innerWidth - 8 ? right : left >= 8 ? left : at.x, innerWidth - width - 8)) + 'px';
    panel.style.top = Math.max(top, Math.min(y, innerHeight - panel.offsetHeight - 12)) + 'px';
  }
  function startLocalElement(d) {
    cancelOperation(); closePop(); setMode('move');
    if (win && win.__PB) win.__PB.selectMove(d.page, d.path);
  }
  function paintMoveSelection(s) {
    var panel = $('#move-panel'); panel.hidden = !s || mode !== 'move';
    if (!s) { panel.dataset.target = ''; return; }
    var target = s.page + ':' + s.path;
    if (panel.dataset.target !== target) { panel.dataset.target = target; placePanel(panel, s.rect); }
    $('#move-target').textContent = s.label;
    if (document.activeElement !== $('#move-x')) $('#move-x').value = s.x;
    if (document.activeElement !== $('#move-y')) $('#move-y').value = s.y;
    $('#move-parent').disabled = !s.parent; $('#move-reset').disabled = !s.x && !s.y;
  }
  function commitMove() {
    var s = win && win.__PB && win.__PB.getMoveSelection();
    if (!s) return false;
    var x = $('#move-x'), y = $('#move-y');
    if (!x.value.trim() || !y.value.trim() || !x.validity.valid || !y.validity.valid) {
      toast('请输入有效的 X、Y 偏移量');
      (!x.value.trim() || !x.validity.valid ? x : y).focus();
      return false;
    }
    if (!win.__PB.setMove(s.page, s.path, x.valueAsNumber, y.valueAsNumber)) {
      toast('移动未保存：请检查偏移量后重试');
      return false;
    }
    return win.__PB.finishMove(true);
  }
  $('#move-form').addEventListener('submit', function (e) { e.preventDefault(); commitMove(); });
  $('#move-apply').addEventListener('click', commitMove);
  ['#move-x', '#move-y'].forEach(function (selector) {
    $(selector).addEventListener('input', function () { var s = win && win.__PB && win.__PB.getMoveSelection(); if (s) win.__PB.setMove(s.page, s.path, $('#move-x').valueAsNumber, $('#move-y').valueAsNumber); });
  });
  $('#move-parent').addEventListener('click', function () { if (win && win.__PB) win.__PB.moveParent(); });
  document.querySelectorAll('[data-move-key]').forEach(function (button) { button.addEventListener('click', function (e) { if (win && win.__PB) win.__PB.nudgeMove(button.dataset.moveKey, e.shiftKey); }); });
  $('#move-reset').addEventListener('click', function () { var s = win && win.__PB && win.__PB.getMoveSelection(); if (s) win.__PB.setMove(s.page, s.path, 0, 0); });
  $('#move-close').addEventListener('click', cancelOperation);
  $('#move-cancel').addEventListener('click', cancelOperation);
  window.addEventListener('resize', function () {
    var s = win && win.__PB && win.__PB.getMoveSelection(); if (s && !$('#move-panel').hidden) placePanel($('#move-panel'), s.rect);
  });

  /* ---------- 弹层 ---------- */
  var pop = null;
  function closePop() { if (win && win.__PB) win.__PB.highlightTarget(); if (pop) { var review = pop.classList.contains('feedback-manager'); pop.remove(); pop = null; if (review) { $('#count').setAttribute('aria-expanded', 'false'); $('#count').focus(); } } document.removeEventListener('mousedown', onDocMDown, true); }
  function onDocMDown(e) { if (pop && !pop.contains(e.target) && !(pop.classList.contains('feedback-manager') && $('#count').contains(e.target))) closePop(); }
  function openPop(anchor, html, px, className) {
    closePop();
    pop = document.createElement('div'); pop.className = 'pop' + (className ? ' ' + className : ''); pop.innerHTML = html; document.body.appendChild(pop);
    var r;
    if (px) r = { left: px.x, right: px.x, bottom: px.y };
    else { var b = (anchor || $('#more')).getBoundingClientRect(); r = { left: b.left, right: b.right, bottom: b.bottom }; }
    pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 12)) + 'px';
    pop.style.top = Math.max(10, Math.min(r.bottom + 8, window.innerHeight - pop.offsetHeight - 10)) + 'px';
    setTimeout(function () { document.addEventListener('mousedown', onDocMDown, true); }, 0);
    return pop;
  }

  /* ---------- 操作菜单 ---------- */
  function openContext(d) {
    cancelOperation();
    var pt = iframePoint(d.cx, d.cy);
    var hasEdit = elementHasEdit(d.page, d.path), hasMove = (lsGet(ST.moves, {})[d.page] || []).some(function (r) { return r.path === d.path; });
    var changed = hasEdit || hasMove;
    var p = openPop(null,
      '<div class="ph"><span>' + esc(d.label) + '</span><button class="x" data-x="close" title="关闭">✕</button></div>' +
      elementDetails(d.path) +
      '<button class="mi" data-act="edit">编辑元素</button>' +
      '<button class="mi" data-act="anno">添加标注</button>' +
      '<hr class="menu-sep">' +
      '<button class="mi' + (changed ? '' : ' dis') + '" data-act="revert">还原此元素' + (changed ? '' : '(未改动)') + '</button>', pt, 'element-menu');
    p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', '元素操作');
    if (win && win.__PB) win.__PB.highlightTarget(d.page, d.path);
    p.querySelector('[data-x=close]').addEventListener('click', closePop);
    p.querySelector('[data-act=edit]').focus();
    p.addEventListener('click', function (e2) {
      var a = e2.target.getAttribute && e2.target.getAttribute('data-act');
      if (!a || (a === 'revert' && !changed)) return;
      closePop();
      if (a === 'edit') startLocalElement(d);
      if (a === 'anno') openElForm(d, d.regionId || null);
      if (a === 'revert') { try { var ok = win.__PB.resetElement(d.page, d.path); ok = win.__PB.resetMove(d.page, d.path) || ok; toast(ok ? '已还原该元素' : '还原失败:未找到匹配改动'); feedbackUpdated(); } catch (e) { toast('还原失败'); } }
    });
  }
  function elementHasEdit(pageId, path) { var recs = lsGet(ST.edits, {})[pageId] || []; return recs.some(function (r) { return r.path === path; }); }

  function feedbackUpdated() {
    refreshCount();
    if (win) win.postMessage({ type: 'pbx-anno-updated' }, '*');
    buildMinimap();
  }
  function undoLast() {
    cancelOperation();
    if (!win || !win.__PB) { toast('方案页未就绪'); return; }
    var r = win.__PB.undoLast(); toast(r ? '已撤销上一次改动' : '没有可撤销的改动'); feedbackUpdated();
  }

  /* ---------- 点击原位置的改动徽章 ---------- */
  function openEditReview(d) {
    var recs = (lsGet(ST.edits, {})[d.page] || []).filter(function (r) { return r.path === d.path; });
    if (!recs.length) { toast('这处改动已还原'); return; }
    var rec = Object.assign({}, recs[recs.length - 1], { from: recs[0].from });
    var pt = iframePoint(d.rect.x + 20, d.rect.y + 10);
    var p = openPop(null,
      '<div class="ph"><span>文字改动</span><button class="x" data-x="close" title="关闭">✕</button></div>' +
      '<div class="elinfo">' + esc(d.label || '选中的文字') + '</div>' +
      elementDetails(d.path) +
      '<div class="review-diff"><span>原文</span><del>' + esc(rec.from) + '</del><span>改后</span><ins>' + esc(rec.to) + '</ins></div>' +
      '<div class="foot"><button data-act="edit">继续编辑</button><button class="danger" data-act="restore-edit">还原这处改动</button></div>', pt, 'feedback-detail');
    p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', '文字改动');
    p.querySelector('[data-x=close]').addEventListener('click', closePop);
    p.querySelector('[data-act=edit]').addEventListener('click', function () { startLocalElement(d); });
    p.querySelector('[data-act=restore-edit]').addEventListener('click', function () {
      if (!win || !win.__PB) { toast('方案页未就绪'); return; }
      win.__PB.resetElement(d.page, d.path); closePop(); feedbackUpdated(); toast('已还原这处文字改动');
    });
    p.querySelector('[data-x=close]').focus();
  }

  /* ---------- 元素意见表单 ---------- */
  function newElId(pageId) { var n = lsGet(ST.ecount, {}); var i = (n[pageId] || 0) + 1; n[pageId] = i; lsSet(ST.ecount, n); return pageId.toUpperCase() + '-E' + i; }
  function openElForm(d, existingId) {
    cancelOperation();
    var comments = lsGet(ST.comments, {});
    var id = existingId, c = existingId ? comments[existingId] || {} : {};
    var pt = iframePoint(d.cx != null ? d.cx : (d.rect.x + 20), d.cy != null ? d.cy : (d.rect.y + 10));
    var p = openPop(null,
      '<div class="ph"><span><b style="color:#27685f">' + esc(id || '自动编号') + '</b> · ' + (id && !c.path ? '区域意见' : '元素意见') + '</span><button class="x" data-x="close" title="关闭">✕</button></div>' +
      '<div class="elinfo">' + esc(d.label || '选中的位置') + '</div>' +
      elementDetails(d.path, c.source) +
      '<div class="row2"><div><label>类型</label><select data-f="type">' +
      ['修改', '新增', '删除', '疑问'].map(function (t) { return '<option' + (c.type === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') +
      '</select></div><div><label>优先级</label><select data-f="priority">' +
      ['高', '中', '低'].map(function (t) { return '<option' + ((c.priority || '中') === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') +
      '</select></div></div>' +
      '<label>意见</label><textarea data-f="comment" placeholder="对这个元素希望怎么改…">' + esc(c.comment || '') + '</textarea>' +
      '<label>提出人</label><input data-f="author" value="' + esc(c.author || '') + '" placeholder="姓名/角色">' +
      '<div class="foot">' + (id ? '<button class="danger" data-x="del">删除</button>' : '') + '<button data-x="cancel">取消</button><button class="ok" data-x="save">保存</button></div>', pt, 'feedback-detail');
    p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', '添加标注');
    p.querySelector('[data-x=cancel]').addEventListener('click', closePop);
    p.querySelector('[data-x=close]').addEventListener('click', closePop);
    p.querySelector('[data-x=save]').addEventListener('click', function () {
      var g = function (f) { var n = p.querySelector('[data-f="' + f + '"]'); return n ? n.value.trim() : ''; };
      if (!g('comment')) { toast('请先填写意见内容'); return; }
      var cs = lsGet(ST.comments, {});
      var rid = id || newElId(d.page || 'p00');
      while (!id && cs[rid]) rid = newElId(d.page || 'p00');
      cs[rid] = Object.assign({}, cs[rid] || {}, { type: g('type'), priority: g('priority'), comment: g('comment'), author: g('author'), region: d.label || '', page: d.page || 'p00', updatedAt: new Date().toISOString() });
      if (!id || c.path) { cs[rid].path = d.path || ''; cs[rid].origText = (d.text || '').slice(0, 60); }
      lsSet(ST.comments, cs); closePop(); feedbackUpdated();
      toast('已记录 ' + rid + '(点「发送」交回 Agent)');
    });
    if (id) p.querySelector('[data-x=del]').addEventListener('click', function () {
      var cs = lsGet(ST.comments, {}); delete cs[id]; lsSet(ST.comments, cs); closePop(); feedbackUpdated(); toast('已删除意见 ' + id);
    });
    if (win && win.__PB && d.path) win.__PB.highlightTarget(d.page, d.path);
    p.querySelector('[data-f=comment]').focus();
  }

  /* ---------- 按页面找回意见与改动 ---------- */
  function feedbackPages() {
    var comments = lsGet(ST.comments, {}), edits = lsGet(ST.edits, {}), moves = lsGet(ST.moves, {}), list = pageList();
    var ids = list.map(function (p) { return p.id; });
    Object.keys(comments).forEach(function (id) { var pg = comments[id].page; if (pg && ids.indexOf(pg) < 0) ids.push(pg); });
    Object.keys(edits).concat(Object.keys(moves)).forEach(function (pg) { if (ids.indexOf(pg) < 0) ids.push(pg); });
    return ids.map(function (id) {
      var entry = list.filter(function (p) { return p.id === id; })[0];
      var cs = Object.keys(comments).map(function (key) { return comments[key]; }).filter(function (c) { return c.page === id; });
      var ed = edits[id] || [], mv = moves[id] || [];
      return { id: id, title: entry ? entry.title || id : id, available: !!entry, c: cs.length, t: ed.length, m: mv.length,
        excerpt: cs.length ? cs[0].comment : (ed.length ? ed[0].to : (mv.length ? mv[0].label || '已移动的元素' : '')) };
    }).filter(function (p) { return p.c || p.t || p.m; });
  }
  function renderFeedbackPages() {
    var rows = feedbackPages(), current = currentPage();
    return '<div class="feedback-pages">' +
      '<div class="sum">' + (rows.length ? '选择页面，在原位置查看反馈。' : '还没有标注或改动。右键页面元素可添加意见。') + '</div>' +
      '<div class="page-list">' + rows.map(function (r) {
        return '<button class="mi page-entry" data-page="' + esc(r.id) + '"' + (r.available ? '' : ' disabled') + '>' +
          '<span class="page-heading"><span class="page-name">' + esc(r.title) + '</span>' + (r.id === current ? '<span class="page-current">当前页</span>' : '') + '</span>' +
          '<span class="page-count">意见 ' + r.c + ' 条 · 文字修改 ' + r.t + ' 处 · 元素移动 ' + r.m + ' 处' + (r.available ? '' : ' · 页面已不在目录中') + '</span>' +
          '<span class="page-excerpt">' + esc(r.excerpt) + '</span></button>';
      }).join('') + '</div></div>';
  }

  /* ---------- 快速还原 ---------- */
  function feedbackCount(pageId) {
    var comments = lsGet(ST.comments, {}), edits = lsGet(ST.edits, {}), moves = lsGet(ST.moves, {}), n = 0, m = 0;
    Object.keys(edits).forEach(function (k) { if (pageId == null || k === pageId) n += (edits[k] || []).length; });
    Object.keys(moves).forEach(function (k) { if (pageId == null || k === pageId) m += (moves[k] || []).length; });
    return { c: Object.keys(comments).filter(function (id) { return pageId == null || comments[id].page === pageId; }).length, e: n + m, t: n, m: m };
  }
  function refreshCount() {
    var n = feedbackCount();
    $('#count').innerHTML = '意见 <b class="' + (n.c ? 'c-more' : '') + '">' + n.c + '</b> / 改动 <b class="' + (n.e ? 'e-more' : '') + '">' + n.e + '</b>';
    $('#count').setAttribute('aria-label', '管理意见 ' + n.c + ' 条、改动 ' + n.e + ' 处');
    $('#undo').disabled = !n.e;
    $('#send').disabled = submitting || mode !== 'browse' || (!pendingBundle && !n.c && !n.e);
  }
  setInterval(refreshCount, 1200);
  window.addEventListener('storage', function (e) { if (e.key === ST.comments || e.key === ST.edits || e.key === ST.moves || e.key === null) refreshCount(); });

  /* ---------- 本页 / 全部清理，详情直接从原位置徽章打开 ---------- */
  function individualChanges(pageId) {
    return [ST.edits, ST.moves].flatMap(function (key) {
      var saved = lsGet(key, {});
      return Object.keys(saved).filter(function (id) { return pageId == null || id === pageId; }).flatMap(function (id) {
        return (saved[id] || []).map(function (record) { return { key: key, page: id, record: record }; });
      });
    });
  }
  function restoreIndividualChange(change) {
    var key = change.key, page = change.page, record = change.record;
    var saved = lsGet(key, {}), records = saved[page] || [];
    if (!records.some(function (entry) { return entry.path === record.path && entry.ts === record.ts; })) return false;
    if (win?.__PB && (currentPage() === page || !CFG.pages.singlePerFile)) {
      return key === ST.edits ? win.__PB.resetElement(page, record.path) : win.__PB.resetMove(page, record.path);
    }
    saved[page] = records.filter(function (entry) { return entry.path !== record.path; });
    if (!saved[page].length) delete saved[page];
    return lsSet(key, saved);
  }
  function openFeedback(scope, manage) {
    scope = scope || 'all';
    var pageId = scope === 'page' ? currentPage() : null;
    var n = feedbackCount(pageId);
    var changes = manage ? individualChanges(pageId) : [];
    var titles = new Map(pageList().map(function (page) { return [page.id, page.title || page.id]; }));
    var p = openPop($('#count'),
      '<div class="ph"><span id="feedback-title">' + (manage ? '反馈管理' : '页面反馈') + '</span>' +
      '<div class="feedback-actions"><button class="mi" data-x="manage">' + (manage ? '返回页面列表' : '管理') + '</button>' +
      '<button class="x" data-x="close" title="关闭" aria-label="关闭">✕</button></div></div>' +
      (manage ?
        '<label>操作范围<select data-f="review-scope"><option value="all"' + (scope === 'all' ? ' selected' : '') + '>全部页面</option><option value="page"' + (scope === 'page' ? ' selected' : '') + '>当前页面</option></select></label>' +
        '<div class="sum">意见 <b>' + n.c + '</b> 条 · 文字修改 <b>' + n.t + '</b> 处 · 元素移动 <b>' + n.m + '</b> 处<br><span>操作仅影响本地草稿，已发送的反馈包会保留。</span></div>' +
        (changes.length ? '<ul class="individual-changes" aria-label="改动明细">' + changes.map(function (change, index) {
          var record = change.record, isText = change.key === ST.edits;
          var detail = isText ? (record.to || '文字已清空') : (record.label || '已移动的元素') + '（横向 ' + record.to.x + '，纵向 ' + record.to.y + '）';
          return '<li><div><strong>' + (isText ? '文字修改' : '元素移动') + ' · ' + esc(titles.get(change.page) || change.page) +
            '</strong><span>' + esc(detail) + '</span></div><button type="button" class="danger" data-restore-one="' + index + '">还原此条</button></li>';
        }).join('') + '</ul>' : '') +
        '<div class="foot"><button class="danger" data-act="clear-comments"' + (n.c ? '' : ' disabled') + '>删除意见</button><button class="danger" data-act="restore-edits"' + (n.e ? '' : ' disabled') + '>批量还原改动</button></div>' :
        renderFeedbackPages()), null, 'feedback-manager');
    p.setAttribute('role', 'dialog'); p.setAttribute('aria-labelledby', 'feedback-title');
    p.querySelector('[data-x=close]').addEventListener('click', closePop);
    p.querySelector('[data-x=manage]').addEventListener('click', function () { openFeedback(scope, !manage); });
    $('#count').setAttribute('aria-expanded', 'true');
    p.querySelectorAll('[data-page]').forEach(function (button) { button.addEventListener('click', function () {
      if (button.dataset.page === currentPage()) closePop(); else gotoPage(button.dataset.page);
    }); });
    if (manage) {
      var scopeSelect = p.querySelector('[data-f=review-scope]');
      scopeSelect.addEventListener('change', function (e) { openFeedback(e.target.value, true); });
      p.querySelector('[data-act=clear-comments]').addEventListener('click', function () { confirmFeedbackClear('comments', scope); });
      p.querySelector('[data-act=restore-edits]').addEventListener('click', function () { confirmFeedbackClear('edits', scope); });
      p.querySelectorAll('[data-restore-one]').forEach(function (button) { button.addEventListener('click', function () {
        var restored = restoreIndividualChange(changes[Number(button.dataset.restoreOne)]);
        if (restored) feedbackUpdated();
        openFeedback(scope, true);
        toast(restored ? '已还原此条改动' : '未能还原，列表已刷新');
      }); });
      scopeSelect.focus();
    } else {
      (p.querySelector('[data-page]:not(:disabled)') || p.querySelector('[data-x=manage]')).focus();
    }
  }
  function confirmFeedbackClear(kind, scope) {
    var pageId = scope === 'page' ? currentPage() : null, n = feedbackCount(pageId);
    var label = kind === 'comments' ? '删除意见' : '还原改动';
    var p = openPop($('#count'),
      '<div class="ph">确认' + label + '</div><div class="sum">将' + (kind === 'comments' ? '删除' : '还原') + (scope === 'page' ? '当前页面' : '全部页面') + '的 <b>' + (kind === 'comments' ? n.c : n.e) + '</b> ' + (kind === 'comments' ? '条意见' : '处文字或移动改动') + '。</div>' +
      '<div class="foot"><button data-act="cancel-clear">取消</button><button class="danger" data-act="confirm-clear">确认' + label + '</button></div>', null, 'feedback-manager');
    p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', '确认' + label);
    $('#count').setAttribute('aria-expanded', 'true');
    p.querySelector('[data-act=cancel-clear]').addEventListener('click', function () { openFeedback(scope, true); });
    p.querySelector('[data-act=confirm-clear]').addEventListener('click', function () {
      if (kind === 'comments') {
        var cs = lsGet(ST.comments, {});
        Object.keys(cs).forEach(function (id) { if (pageId == null || cs[id].page === pageId) delete cs[id]; });
        lsSet(ST.comments, cs);
      } else if (win && win.__PB) {
        if (pageId == null) win.__PB.resetAll(); else win.__PB.resetPage();
      } else {
        var ed = lsGet(ST.edits, {}); if (pageId == null) ed = {}; else delete ed[pageId]; lsSet(ST.edits, ed);
        var mv = lsGet(ST.moves, {}); if (pageId == null) mv = {}; else delete mv[pageId]; lsSet(ST.moves, mv);
      }
      feedbackUpdated(); openFeedback(scope, true); toast('已' + label);
    });
    p.querySelector('[data-act=cancel-clear]').focus();
  }
  $('#undo').addEventListener('click', undoLast);
  $('#count').addEventListener('click', function () {
    if (pop && pop.classList.contains('feedback-manager')) closePop();
    else { cancelOperation(); openFeedback(); }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { cancelOperation(); closePop(); return; }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z') && !(e.target.closest && e.target.closest('input,textarea,[contenteditable="true"]'))) {
      e.preventDefault();
      undoLast();
    }
  });

  /* ---------- 通知开关 ---------- */
  function isNotifyOn() { return lsGet(ST.notify, '1') !== '0'; }
  function paintNotify() { var b = $('#send-notify'); if (b) b.checked = isNotifyOn(); }
  function toggleNotify() {
    var on = !isNotifyOn(); lsSet(ST.notify, on ? '1' : '0'); paintNotify();
    toast(on ? '通知已开:反馈落盘后自动唤醒绑定的会话' : '通知已关:反馈只落盘,需手动让 agent「处理反馈」');
  }
  paintNotify();

  /* ---------- 发送反馈 ---------- */
  function collectBundle() {
    var comments = lsGet(ST.comments, {}), edits = lsGet(ST.edits, {}), moves = lsGet(ST.moves, {});
    var cs = Object.keys(comments).sort().map(function (id) { return Object.assign({ id: id }, comments[id]); });
    var ed = [];
    Object.keys(edits).forEach(function (pg) { (edits[pg] || []).forEach(function (r) { ed.push(Object.assign({ page: pg }, r)); }); });
    var mv = [];
    Object.keys(moves).forEach(function (pg) { (moves[pg] || []).forEach(function (r) { mv.push(Object.assign({ page: pg }, r)); }); });
    return { v: 2, app: CFG.title, source: pages.source, notify: isNotifyOn(), build: (win && win.PROTO_BUILD) || '', generatedAt: new Date().toISOString(), summary: { comments: cs.length, edits: ed.length, moves: mv.length }, comments: cs, edits: ed, moves: mv };
  }
  function downloadText(name, text, mime) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 3000);
  }
  var pendingBundle = null, submitting = false;
  $('#send').addEventListener('click', function () {
    var btn = $('#send'); var n = feedbackCount();
    if (!pendingBundle && !n.c && !n.e) { toast('还没有任何意见或改动:右键元素即可添加标注或修改'); return; }
    var p = openPop(btn,
      '<div class="ph">发送给 Agent</div>' +
      '<div class="sum">意见 <b>' + n.c + '</b> 条 · 文字改动 <b>' + n.t + '</b> 处 · 元素移动 <b>' + n.m + '</b> 处<br>' +
      '<span>' + (pendingBundle ? '重试上次反馈通知，不重复保存；当前新改动可在成功后另行发送' : (isNotifyOn() && window.AgentHtmlCollabTransport.isBound() ? '保存后通知本页面所属对话' : '保存反馈，需手动让 agent「处理反馈」')) + '</span></div>' +
      '<label class="send-preference"><input id="send-notify" type="checkbox"' + (isNotifyOn() ? ' checked' : '') + '>发送后通知所属会话</label>' +
      '<div class="foot"><button data-x="c">取消</button><button class="ok" data-x="ok">发送</button></div>');
    $('#send-notify').addEventListener('change', toggleNotify);
    p.querySelector('[data-x=c]').addEventListener('click', closePop);
    p.querySelector('[data-x=ok]').addEventListener('click', function () {
      closePop(); submitting = true; btn.disabled = true; btn.textContent = '发送中…';
      if (!pendingBundle) {
        pendingBundle = collectBundle();
        pendingBundle.feedbackId = window.crypto.randomUUID();
      }
      window.AgentHtmlCollabTransport.submitFeedback(pendingBundle)
        .then(function (result) {
          if (!result || result.saved !== true) throw new Error('Host 未确认反馈保存成功');
          if (result.delivery === 'failed') {
            btn.textContent = '重试通知';
            throw new Error('反馈已保存，通知失败：' + (result.error || '请重试'));
          }
          pendingBundle = null;
          btn.textContent = '已保存 ✓';
          toast(result.delivery === 'queued' ? '反馈已保存，已通知本页面所属对话' : '反馈已保存，请让 agent「处理反馈」');
        })
        .catch(async function (err) {
          var bundle = pendingBundle || collectBundle();
          var text = JSON.stringify(bundle, null, 2);
          var why = (err && err.message) || '网络不可达(本地服务未启动?)';
          var copied = false;
          try {
            var ta = document.createElement('textarea');
            ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
            document.body.appendChild(ta); ta.focus(); ta.select();
            copied = document.execCommand('copy');
            document.body.removeChild(ta);
          } catch (e) { copied = false; }
          if (!copied && navigator.clipboard) { try { await navigator.clipboard.writeText(text); copied = true; } catch (e) { copied = false; } }
          btn.textContent = '发送失败';
          var q = openPop(null,
            '<div class="ph"><span>发送失败,请手动交给 Agent</span><button class="x" data-x="close">✕</button></div>' +
            '<div class="sum">原因:<b>' + esc(why) + '</b><br>' +
            (copied ? '反馈包已 <b>复制到剪贴板</b>:请到对话里直接粘贴发送。' : '未能自动复制:请手动复制下方内容,粘贴给 Agent。') + '</div>' +
            '<label>反馈包(可全选复制)</label><textarea data-f="bundle" style="min-height:120px">' + esc(text) + '</textarea>' +
            '<div class="foot"><button data-x="copy">复制</button><button data-x="dl">下载为文件</button><button class="ok" data-x="close2">知道了</button></div>');
          q.querySelector('[data-x=close]').addEventListener('click', closePop);
          q.querySelector('[data-x=close2]').addEventListener('click', closePop);
          q.querySelector('[data-x=copy]').addEventListener('click', function () {
            var t = q.querySelector('[data-f=bundle]'); t.focus(); t.select();
            try { document.execCommand('copy'); toast('已复制,粘贴给 Agent 即可'); } catch (e) { toast('请手动选择复制'); }
          });
          q.querySelector('[data-x=dl]').addEventListener('click', function () {
            downloadText('proto-feedback-' + new Date().toISOString().slice(0, 10) + '.json', text, 'application/json');
          });
        })
        .finally(function () { setTimeout(function () { submitting = false; btn.textContent = pendingBundle ? '重试发送' : '发送'; refreshCount(); }, 3000); });
    });
  });

  /* ---------- 操作菜单(还原 / 反馈 / 缩放 / 通知) ---------- */
  function restoreMenu(n) {
    var dis = n.e ? '' : ' dis';
    return '<div class="mtitle">还原</div>' +
      '<button class="mi' + dis + '" data-act="undo-last">撤销上一次改动(Ctrl+Z)</button>' +
      '<button class="mi' + dis + '" data-act="undo-page">还原本页全部改动</button>' +
      '<button class="mi' + dis + '" data-act="undo-all">还原全部页面改动</button>';
  }
  $('#more').addEventListener('click', function () {
    cancelOperation();
    var n = feedbackCount();
    var p = openPop($('#more'),
      '<div class="ph">操作</div>' +
      restoreMenu(n) +
      '<div class="mtitle">反馈</div>' +
      '<button class="mi" data-act="export-json">导出反馈包(JSON)</button>' +
      '<button class="mi" data-act="import">导入反馈包</button>' +
      (CFG.tools && CFG.tools.anno ? '<button class="mi" data-act="anno-export">修改清单(MD/JSON/CSV)</button><button class="mi" data-act="anno-clear">清空本页区域意见</button>' : ''));
    p.addEventListener('click', function (e2) {
      if (e2.target.classList && e2.target.classList.contains('dis')) return;
      var a = e2.target.getAttribute && e2.target.getAttribute('data-act');
      if (!a) return;
      closePop();
      if (a === 'export-json') { downloadText('proto-feedback-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(collectBundle(), null, 2), 'application/json'); toast('反馈包已下载'); }
      if (a === 'import') fileInput.click();
      if (a === 'anno-export' || a === 'anno-clear') {
        try { var b = doc.querySelector('.pb-anno-fab [data-x=' + (a === 'anno-export' ? 'export' : 'clear') + ']'); if (b) b.click(); else toast('标注组件未就绪'); } catch (e) { toast('需要本地服务(标注组件未注入)'); }
      }
      if (a.indexOf('undo-') === 0) {
        if (a === 'undo-last') { undoLast(); return; }
        if (!win || !win.__PB) { toast('方案页未就绪'); return; }
        try {
          if (a === 'undo-page') { var n2 = win.__PB.resetPage(); toast(n2 ? '已还原本页 ' + n2 + ' 处改动' : '本页没有改动'); }
          if (a === 'undo-all') { var n3 = win.__PB.resetAll(); toast(n3 ? '已还原全部 ' + n3 + ' 处改动' : '没有改动'); }
          feedbackUpdated();
        } catch (e) { toast('还原失败'); }
      }
    });
  });
  var fileInput = document.createElement('input');
  fileInput.type = 'file'; fileInput.accept = '.json'; fileInput.style.display = 'none';
  fileInput.addEventListener('change', function () {
    var f = fileInput.files[0]; fileInput.value = ''; if (!f) return;
    var fr = new FileReader();
    fr.onload = function () {
      try {
        var j = JSON.parse(fr.result), nc = 0, ne = 0, nm = 0;
        if (j.moves != null && (!Array.isArray(j.moves) || j.moves.some(function (r) {
          return !r || typeof r.page !== 'string' || !r.page || typeof r.path !== 'string' || !/^[\w-]+(?::nth-of-type\(\d+\))?(>[\w-]+(?::nth-of-type\(\d+\))?)*$/.test(r.path) || !r.from || r.from.x !== 0 || r.from.y !== 0 || !r.to || !Number.isFinite(r.to.x) || !Number.isFinite(r.to.y);
        }))) throw new Error('Invalid moves');
        if (j.comments) { var cs = lsGet(ST.comments, {}); j.comments.forEach(function (c) { if (c.id && !cs[c.id]) { cs[c.id] = c; nc++; } }); lsSet(ST.comments, cs); }
        if (j.edits) {
          var ed = lsGet(ST.edits, {});
          j.edits.forEach(function (r) {
            if (!r.page) return;
            var recs = ed[r.page] || [], hit = recs.filter(function (old) { return old.path === r.path; })[0];
            if (hit) { hit.to = r.to; hit.ts = r.ts; } else { recs.push(r); ne++; }
            ed[r.page] = recs.filter(function (old) { return old.from !== old.to && (old.path !== r.path || old === (hit || r)); });
            if (!ed[r.page].length) delete ed[r.page];
          });
          lsSet(ST.edits, ed);
        }
        if (j.moves) {
          var mv = lsGet(ST.moves, {});
          j.moves.forEach(function (r) {
            var recs = mv[r.page] || [];
            recs = recs.filter(function (old) { return old.path !== r.path; });
            if (r.to.x || r.to.y) { recs.push(r); if (!hit) nm++; }
            if (recs.length) mv[r.page] = recs; else delete mv[r.page];
          });
          lsSet(ST.moves, mv);
        }
        if (win) win.__PB && win.__PB.applyEdits(currentPage());
        if (win && win.__PB) paintMoveSelection(win.__PB.getMoveSelection());
        feedbackUpdated(); toast('导入完成:意见 +' + nc + ' 改动 +' + ne + ' 移动 +' + nm);
      } catch (e) { toast('导入失败:文件不是有效反馈包'); }
    };
    fr.readAsText(f);
  });

  /* ---------- 启动 ---------- */
  mode = 'browse';
  syncPages(); syncSelect();
  paintMode();
  if (CFG._meta?.noHtmlFiles) {
    $('#empty-project').hidden = false;
    $('#empty-project-path').textContent = CFG._meta.projectRoot;
    $('#fit').hidden = true;
    $('#mmap').hidden = true;
    $('#page-sel').replaceChildren(new Option('无可预览页面'));
    $('#page-sel').disabled = true;
    $('#edit-pick').disabled = true;
  } else {
    applyZoom();
    pages.start();
  }
})();
