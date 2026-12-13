import { spawn } from 'node:child_process';
import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { createPageBridge } from '../host-bridge/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const inject = ['webServer', 'agents', 'sessionController', 'connection'];

export function apply(ctx, { nodeExecutable = process.execPath, fetchLocal = fetch } = {}) {
  const pages = new Map();
  const send = (res, status, value) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(value));
  };
  const readBody = async (req) => {
    let text = '';
    for await (const chunk of req) {
      text += chunk;
      if (Buffer.byteLength(text) > 8e6) throw new Error('反馈过大');
    }
    return JSON.parse(text);
  };
  const admit = (req, res) => {
    const admission = ctx.connection.admit(req);
    if ('rejection' in admission) { send(res, admission.rejection, { error: '客户端认证失败' }); return false; }
    return true;
  };
  const stop = (id) => {
    const page = pages.get(id);
    if (!page) return;
    page.controller.abort(); page.bridge.dispose(); page.child.kill(); pages.delete(id);
  };

  const open = async (sessionId, pageId, documentPath) => {
    const agent = ctx.agents.get(sessionId);
    if (!agent?.session?.header?.cwd) throw new Error('所属会话未加载或没有项目目录，请先打开该对话');
    const projectRoot = resolve(agent.session.header.cwd);
    let sourcePath;
    if (documentPath !== undefined) {
      if (typeof documentPath !== 'string' || !isAbsolute(documentPath) || !/\.html?$/i.test(documentPath)) {
        throw new Error('请选择项目中的 HTML 文件');
      }
      const requested = relative(projectRoot, documentPath);
      const [actualRoot, actualFile] = await Promise.all([realpath(projectRoot), realpath(documentPath)]);
      const outside = path => !path || path === '..' || path.startsWith('..' + sep) || isAbsolute(path);
      if (outside(requested) || outside(relative(actualRoot, actualFile)) || !(await stat(actualFile)).isFile()) {
        throw new Error('只能打开当前会话项目中的 HTML 文件');
      }
      sourcePath = requested.split(sep).map(encodeURIComponent).join('/');
    }
    const controller = new AbortController();
    const bridge = createPageBridge({ owner: { sessionId, pageId, projectRoot },
      saveFeedback: async ({ projectRoot, bundle }) => {
        const config = await readFile(join(projectRoot, 'proto.config.json'), 'utf8').then(JSON.parse).catch(() => ({}));
        const dir = resolve(projectRoot, config.server?.feedbackDir || 'feedback');
        await mkdir(dir, { recursive: true });
        const file = join(dir, 'feedback-' + bundle.feedbackId + '.json');
        const text = JSON.stringify(bundle, null, 2);
        try { await writeFile(file, text, { flag: 'wx' }); }
        catch (error) {
          if (error.code !== 'EEXIST') throw error;
          const saved = JSON.parse(await readFile(file, 'utf8'));
          const content = { ...bundle, routing: { ...bundle.routing } };
          // Page ownership can change on retry; preserve the first saved routing.
          for (const feedback of [saved, content]) if (feedback.routing) {
            delete feedback.routing.bindingId; delete feedback.routing.pageId;
          }
          if (!isDeepStrictEqual(saved, content)) throw new Error('相同反馈 ID 的内容不能变化');
        }
        return file;
      },
      enqueue: async ({ sessionId, feedbackId, text }) => {
        if (controller.signal.aborted || ctx.agents.get(sessionId) !== agent) {
          stop(bridge.binding.bindingId); throw new Error('页面所属会话已失效');
        }
        const result = await ctx.sessionController.prompt({ sessionId, requestId: 'agent-html-collab-' + feedbackId,
          content: [{ type: 'text', text }], mode: 'followup' }, controller.signal);
        if (result?.accepted !== true) throw new Error('客户端未接受反馈通知');
      },
    });
    const id = bridge.binding.bindingId;
    const base = '/agent-html-collab/pages/' + id;
    const child = spawn(nodeExecutable, [join(ROOT, 'studio/serve.mjs'), '--root', projectRoot, '--port', '0', '--stay-alive', '--base-path', base], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', PROTOBRIDGE_WAKE: '0' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    });
    const page = { bridge, child, controller, base, port: null, sessionId, agent };
    pages.set(id, page);
    child.once('exit', () => { controller.abort(); bridge.dispose(); pages.delete(id); });
    try {
      page.port = await new Promise((done, fail) => {
        let log = '';
        const timeout = setTimeout(() => fail(new Error('原型服务启动超时')), 10000);
        child.stdout.on('data', chunk => { log += chunk; const m = log.match(/127\.0\.0\.1:(\d+)/); if (m) { clearTimeout(timeout); done(m[1]); } });
        child.once('error', error => { clearTimeout(timeout); fail(error); });
        child.once('exit', () => { clearTimeout(timeout); fail(new Error('原型服务提前退出')); });
        child.stderr.on('data', chunk => { log += String(chunk).slice(0, 1000); });
      });
      if (controller.signal.aborted || pages.get(id) !== page || ctx.agents.get(sessionId) !== agent)
        throw new Error('页面所属会话已失效');
      return { bindingId: id, url: base + '/studio', runtimeRevision: 'project-storage-v1',
        ...(sourcePath ? { source: base + '/project/' + sourcePath } : {}) };
    } catch (error) { stop(id); throw error; }
  };

  ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: '/agent-html-collab/open', handler: async (req, res) => {
    try {
      if (!admit(req, res)) return;
      if (req.method !== 'POST') return send(res, 405, { error: 'POST required' });
      // connection.admit applies the client's Host/Origin fence and cookie auth.
      // Same-origin desktop requests may legitimately omit Origin.
      const { sessionId, pageId, documentPath } = await readBody(req);
      if (typeof sessionId !== 'string' || typeof pageId !== 'string' || !pageId) throw new Error('页面归属不完整');
      send(res, 200, await open(sessionId, pageId, documentPath));
    } catch (error) { send(res, 400, { error: error.message }); }
  } }), 'agent-html-collab: open bound page');

  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: '/agent-html-collab/pages', handler: async (req, res) => {
    try {
      if (!admit(req, res)) return;
      const url = new URL(req.url, 'http://localhost');
      const id = url.pathname.split('/')[3];
      const page = pages.get(id);
      if (!page) return send(res, 410, { error: '页面绑定已失效' });
      const tail = url.pathname.slice(page.base.length);
      if (req.method === 'POST' && tail === '/close') { stop(id); return send(res, 200, { closed: true }); }
      if (!page.port || ctx.agents.get(page.sessionId) !== page.agent) {
        stop(id); return send(res, 410, { error: '页面绑定已失效' });
      }
      if (req.method === 'POST') {
        if (tail !== '/feedback') return send(res, 404, { error: 'Not found' });
        return send(res, 200, await page.bridge.pageApi.submitFeedback(await readBody(req)));
      }
      if (req.method !== 'GET') return send(res, 405, { error: 'GET required' });
      const upstream = await fetchLocal('http://127.0.0.1:' + page.port + url.pathname + url.search);
      const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
      res.writeHead(upstream.status, { 'content-type': contentType, 'cache-control': 'no-store', 'referrer-policy': 'same-origin' });
      if (tail === '/studio' && upstream.ok) {
        const html = await upstream.text();
        const api = `<script>window.PROTOBRIDGE_HOST={version:1,submitFeedback:function(bundle){return fetch(${JSON.stringify(page.base + '/feedback')},{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(bundle)}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||'提交失败');return j})})}};<\/script>`;
        res.end(html.replace('<head>', '<head>' + api));
      } else res.end(Buffer.from(await upstream.arrayBuffer()));
    } catch (error) { send(res, 400, { error: error.message }); }
  } }), 'agent-html-collab: bound page routes');

  if (typeof ctx.on === 'function') ctx.effect(() => ctx.on('session/disposed', session => {
    for (const [id, page] of pages) if (page.agent.session === session) stop(id);
  }), 'agent-html-collab: session cleanup');

  ctx.effect(() => () => { for (const id of [...pages.keys()]) stop(id); }, 'agent-html-collab: page cleanup');
}
