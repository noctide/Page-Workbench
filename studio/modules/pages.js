// 页面清单、导航和可分享的编辑地址。加载生命周期由 Studio 管理。
export function createPages({ CFG, qs, frame, iframe, projectBase, baseURL = location.href, showCopyActions = true, $, esc, toast, openPop, closePop, cancelOperation, beforeLoad }) {
  var PC = CFG.pages, CONTAINER = PC.container, ACTIVE = PC.activeClass, IDATTR = PC.idAttr, ROOTID = PC.rootId;
  var SINGLE = !!PC.single, PERFILE = !!PC.singlePerFile, DEFAULTID = PC.defaultId || '';
  var WHOLE = SINGLE || PERFILE;
  var PAGESEL = (!WHOLE && ACTIVE) ? (CONTAINER + '.' + ACTIVE) : CONTAINER;
  var SRC = CFG.source.entry || '';
  function currentFilePath() {
    var path = SRC;
    try { path = decodeURIComponent(path); } catch (e) {}
    var projectPrefix = '/project/';
    var marker = path.indexOf(projectPrefix);
    if (marker >= 0 && CFG._meta && CFG._meta.projectRoot) {
      var root = CFG._meta.projectRoot;
      var relative = path.slice(marker + projectPrefix.length).split('?')[0];
      return root.replace(/[\\/]+$/, '') + (root.indexOf('\\') >= 0 ? '\\' + relative.replace(/\//g, '\\') : '/' + relative);
    }
    return path;
  }
  function updateCurrentPath() { $('#proj-entry').title = 'Page Workbench · 页面信息\n' + currentFilePath(); }
  updateCurrentPath();
  /* ---------- 项目入口:下拉展示源文件路径 ---------- */
  $('#proj-entry').addEventListener('click', function () {
    var p = openPop($('#proj-entry'),
      '<div class="ph"><span>' + esc(CFG.title) + '</span></div>' +
      '<div class="pmeta"><span class="k">源文件</span><code class="path">' + esc(currentFilePath() || '(未指定)') + '</code></div>' +
      (showCopyActions ? '<div class="foot"><button data-x="copy">复制路径</button><button data-x="link">复制编辑链接</button></div>' : ''));
    if (!showCopyActions) return;
    p.querySelector('.foot').addEventListener('click', async function (e) {
      var action = e.target.dataset.x;
      if (!action) return;
      if (frame.pageLoading) { toast('页面加载中，请稍后再试'); return; }
      var link = action === 'link';
      var text = link ? editorLink() : currentFilePath();
      try {
        await navigator.clipboard.writeText(text);
        toast(link ? '已复制编辑链接' : '已复制路径:' + text);
      } catch (err) { window.prompt('请手动复制' + (link ? '编辑链接' : '路径'), text); }
    });
  });

  var initialPage = qs.get('editPage');
  function editorLink() {
    var url = new URL(baseURL);
    var src = SRC;
    if (frame.sameOrigin && frame.win) {
      var urlInFrame = new URL(frame.win.location.href);
      urlInFrame.searchParams.delete('_pbTime');
      src = urlInFrame.pathname + urlInFrame.search + urlInFrame.hash;
    }
    url.searchParams.set('src', src);
    url.searchParams.delete('editPage');
    if (!WHOLE && currentPage()) url.searchParams.set('editPage', currentPage());
    return url.href;
  }
  function frameSrc(url) {
    var urlInFrame = new URL(url, baseURL);
    if (urlInFrame.origin === new URL(baseURL).origin) urlInFrame.searchParams.set('_pbTime', Date.now());
    return urlInFrame.href;
  }
  /* ---------- 页面根/页面清单 ---------- */
  function rootEl(id) { if (WHOLE) { try { return frame.doc.querySelector(CONTAINER); } catch (e) { return null; } } try { return frame.doc.querySelector('[' + IDATTR + '="' + String(id).replace(/"/g, '\\"') + '"]') || frame.doc.getElementById(ROOTID.replace('{id}', id)); } catch (e) { return null; } }
  function activeRoot() { try { return frame.doc.querySelector(PAGESEL); } catch (e) { return null; } }
  function currentPage() {
    if (PERFILE) {
      var path = SRC; try { path = decodeURIComponent(SRC); } catch (e0) {}
      var e = pageList().filter(function (p) { return p.file && path.indexOf(p.file) >= 0; })[0];
      return e ? e.id : (DEFAULTID || '');
    }
    var a = activeRoot(); return a ? (a.getAttribute(IDATTR) || (SINGLE ? DEFAULTID : '')) : '';
  }
  function pageList() {
    var list = [];
    if (PC.overview) list.push(PC.overview);
    if (PC.list && PC.list.length) list = list.concat(PC.list);
    else { try { list = list.concat((frame.win && frame.win.PROTO_PAGES) || []); } catch (e) {} }
    if (!list.length && SINGLE) list = [{ id: DEFAULTID || 'page', title: CFG.title }];
    return list;
  }
  function syncPages() {
    var sel = $('#page-sel');
    var pages = pageList();
    $('#page-search').hidden = pages.length < 2;
    sel.innerHTML = pages.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.title || p.id) + '</option>'; }).join('');
  }
  function syncSelect() { var v = currentPage(); if (v) $('#page-sel').value = v; }
  function contentWidthOf(id) {
    var root = rootEl(id);
    if (root) { var nar = CFG.viewport.narrow || []; for (var i = 0; i < nar.length; i++) { try { if (root.matches(nar[i].match)) return nar[i].width; } catch (e) {} } }
    return CFG.viewport.desktop || 1440;
  }

  /* ---------- 切页 ---------- */
  function gotoPage(id) {
    cancelOperation(); closePop();
    if (SINGLE && !PERFILE) return;
    var entry = pageList().filter(function (p) { return p.id === id; })[0];
    if (CFG.source.mode === 'pages' && entry && entry.file) {
      SRC = projectBase + entry.file;
    } else if (CFG.source.mode === 'urls') {
      var i = pageList().map(function (p) { return p.id; }).indexOf(id);
      SRC = (CFG.source.urls || [])[i] || SRC;
    } else {
      if (!frame.win) return;
      if (PC.switch === 'hook') frame.win.location.hash = '#' + id;     /* 方案稿自带路由 */
      else frame.win.postMessage({ type: 'pbx-go-page', page: id }, '*');/* 内核默认切换器 */
      return;
    }
    beforeLoad();
    iframe.src = frameSrc(SRC);
  }
  $('#page-sel').addEventListener('change', function (e) { gotoPage(e.target.value); });
  $('#page-search').addEventListener('click', function () {
    var pages = pageList(), active = currentPage();
    var panel = openPop(this, '<input type="search" aria-label="搜索页面" placeholder="按页面名称、文件名或页面编号搜索"><div class="results"></div>', null, 'page-finder');
    panel.setAttribute('role', 'dialog');
    var input = panel.querySelector('input'), results = panel.querySelector('.results');
    function render() {
      var query = input.value.trim().toLowerCase();
      results.innerHTML = pages.map(function (p, index) {
        if (![p.title, p.file, p.id].join(' ').toLowerCase().includes(query)) return '';
        return '<button class="mi" data-index="' + index + '"' + (p.id === active ? ' aria-current="page"' : '') + '>' +
          esc(p.title || p.id) + (p.file && p.file !== p.title ? '<small>' + esc(p.file) + '</small>' : '') + '</button>';
      }).join('') || '<span role="status">未找到匹配的页面</span>';
    }
    input.oninput = render;
    input.onkeydown = function (e) {
      var first = results.querySelector('button');
      if (e.isComposing || !first) return;
      if (e.key === 'Enter') { e.preventDefault(); first.click(); }
      if (e.key === 'ArrowDown') { e.preventDefault(); first.focus(); }
    };
    results.onclick = function (e) {
      var button = e.target.closest('button');
      if (!button) return;
      var id = pages[button.dataset.index].id;
      if (id === active) closePop(); else gotoPage(id);
      $('#page-search').focus();
    };
    render(); input.focus();
  });

  function syncSource() {
    try { if (frame.win.location && frame.win.location.pathname) SRC = frame.win.location.pathname; } catch (e) {}   /* 页面内跳转后同步当前页 */
    updateCurrentPath();
  }
  function restorePage() {
    if (!initialPage || WHOLE) return;
    const target = initialPage;
    initialPage = null;
    if (target !== currentPage() && pageList().some(function (p) { return p.id === target; })) gotoPage(target);
  }
  return {
    start() { iframe.src = frameSrc(SRC); },
    get source() { return SRC; },
    selector: PAGESEL, syncSource, restorePage, activeRoot, currentPage, pageList,
    syncPages, syncSelect, contentWidthOf, gotoPage
  };
}
