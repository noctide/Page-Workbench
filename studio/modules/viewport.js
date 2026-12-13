// 缩放、平移和坐标换算共用同一份视口状态。
export function createViewport({ CFG, frame, iframe, $, updateMinimapRect }) {
  var fit = $('#fit');
  var stage = $('#stage');
  var scale = 1, fitMode = true, contentW = CFG.viewport.desktop || 1440;
  /* ---------- 缩放 ---------- */
  function stageW() { return stage.clientWidth; }
  function stageH() { return stage.clientHeight; }
  function docH() {
    try {
      var root = frame.doc.documentElement, body = frame.doc.body;
      var bottom = body.getBoundingClientRect().bottom + frame.win.scrollY + (parseFloat(frame.win.getComputedStyle(body).marginBottom) || 0);
      return Math.max(1, Math.ceil(bottom), body.scrollHeight, root.scrollHeight > root.clientHeight ? root.scrollHeight : 0);
    } catch (e) { return stageH(); }
  }
  function applyZoom() {
    var sw = stageW();
    if (fitMode) scale = Math.min(1.6, Math.max(0.2, sw / contentW));
    iframe.style.width = contentW + 'px';
    // 以未缩放的稳定视口测量，避免上一页高度或适应宽度撑出底部空白。
    iframe.style.height = Math.max(1, stageH()) + 'px';
    var dh = frame.sameOrigin ? docH() : stageH();
    iframe.style.height = dh + 'px';
    iframe.style.transform = 'scale(' + scale + ')';
    fit.style.width = (contentW * scale) + 'px';
    fit.style.height = (dh * scale) + 'px';
    var label = fitMode ? '适应宽度' : Math.round(scale * 100) + '%';
    var sel = $('#zoom-sel');
    var hit = [].slice.call(sel.options).some(function (o) { return o.value === String(+scale.toFixed(2)); });
    if (!fitMode && !hit) {
      var custom = sel.querySelector('option[data-custom]'); if (custom) custom.remove();
      var o = document.createElement('option'); o.value = String(+scale.toFixed(2)); o.textContent = label; o.setAttribute('data-custom', '1'); sel.appendChild(o);
    }
    sel.value = fitMode ? 'fit' : String(+scale.toFixed(2));
    updateMinimapRect();
  }
  function setZoom(v, anchor) {
    var oldS = scale;
    if (v === 'fit') { fitMode = true; } else { fitMode = false; scale = Math.min(2, Math.max(0.25, +v)); }
    if (fitMode) { applyZoom(); return; }
    var st = stage.getBoundingClientRect();
    var ax = anchor ? anchor.x - st.left : stageW() / 2;
    var ay = anchor ? anchor.y - st.top : stageH() / 2;
    var cx = (stage.scrollLeft + ax - fit.offsetLeft) / oldS;
    var cy = (stage.scrollTop + ay - fit.offsetTop) / oldS;
    applyZoom();
    stage.scrollLeft = Math.max(0, cx * scale + fit.offsetLeft - ax);
    stage.scrollTop = Math.max(0, cy * scale + fit.offsetTop - ay);
    updateMinimapRect();
  }
  function stepZoom(f, anchor) { setZoom((scale * f).toFixed(2), anchor); }
  $('#zoom-sel').addEventListener('change', function (e) { setZoom(e.target.value); });
  $('#zoom-in').addEventListener('click', function () { stepZoom(1.1); });
  $('#zoom-out').addEventListener('click', function () { stepZoom(1 / 1.1); });
  function iframePoint(cx, cy) { var r = iframe.getBoundingClientRect(); return { x: r.left + cx * scale, y: r.top + cy * scale }; }
  var panBase = null;
  function handleMessage(d) {
    if (d.type === 'pbx-scroll') { if (d.shift) stage.scrollLeft += d.dy || d.dx || 0; else { stage.scrollLeft += d.dx || 0; stage.scrollTop += d.dy || 0; } }
    if (d.type === 'pbx-pan-start') panBase = { sl: stage.scrollLeft, st: stage.scrollTop };
    if (d.type === 'pbx-pan' && panBase) { stage.scrollLeft = Math.max(0, panBase.sl - d.dx); stage.scrollTop = Math.max(0, panBase.st - d.dy); }
    if (d.type === 'pbx-pan-end') panBase = null;
    if (d.type === 'pbx-zoom') {
      stepZoom(d.dy < 0 ? 1.1 : 1 / 1.1, iframePoint(d.cx, d.cy));
    }
  }
  function reset(width) {
    panBase = null;
    contentW = width;
    applyZoom();
    stage.scrollTop = stage.scrollLeft = 0;
  }
  return {
    stage, fit, stageW, stageH, docH, applyZoom, reset, iframePoint, handleMessage,
    get scale() { return scale; },
    get contentW() { return contentW; }
  };
}
