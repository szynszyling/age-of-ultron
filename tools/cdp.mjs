import { once } from 'node:events';
import { createServer } from './serve.mjs';

/* Minimal Chrome DevTools Protocol client (uses Node's built-in WebSocket). */
export class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve());
      this.ws.addEventListener('error', (e) => reject(new Error('WebSocket error: ' + (e.message || 'unknown'))));
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        const list = this.listeners.get(msg.method);
        if (list) for (const fn of [...list]) fn(msg.params);
      }
    });
  }
  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  once(method, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timeout waiting for ' + method)), timeoutMs);
      const fn = (params) => {
        clearTimeout(timer);
        const list = this.listeners.get(method) || [];
        const i = list.indexOf(fn);
        if (i >= 0) list.splice(i, 1);
        resolve(params);
      };
      this.on(method, fn);
    });
  }
  async eval(expression, awaitPromise = false) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      throw new Error('Page exception: ' + (d.exception && (d.exception.description || d.exception.value) || d.text) + ' @' + (d.url || ''));
    }
    return r.result ? r.result.value : undefined;
  }
  async navigate(url) {
    const loaded = this.once('Page.loadEventFired', 25000);
    await this.send('Page.navigate', { url });
    await loaded;
  }
  close() {
    try { this.ws.close(); } catch (_) { /* ignore */ }
  }
}

export async function openPage(url, opts = {}) {
  const port = opts.port || 9222;
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  const cdp = new CDP(target.webSocketDebuggerUrl);
  await cdp.ready;
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: opts.width || 1920, height: opts.height || 1080, deviceScaleFactor: 1, mobile: false });
  const errors = [];
  cdp.on('Runtime.exceptionThrown', (p) => {
    const d = p.exceptionDetails || {};
    errors.push((d.exception && (d.exception.description || d.exception.value)) || d.text || 'exception');
  });
  cdp.on('Runtime.consoleAPICalled', (p) => {
    if (p.type === 'error') errors.push('console.error: ' + p.args.map((a) => a.value || a.description || '').join(' '));
  });
  cdp.on('Log.entryAdded', (p) => {
    if (p.entry && p.entry.level === 'error') errors.push('log: ' + p.entry.text);
  });
  cdp.errors = errors;
  // Local file URLs give WebGL images opaque origins. Serve the render
  // stage and its maps together, then release the port once both are on GPU.
  if (url.startsWith('file:') && url.endsWith('/tools/render.html')) {
    const server = createServer();
    server.listen(0, '127.0.0.1');
    try {
      await once(server, 'listening');
      await cdp.navigate('http://127.0.0.1:' + server.address().port + '/tools/render.html');
      if (!await cdp.eval('Boolean(window.engine)')) {
        throw new Error(errors.join('\n') || 'Render stage failed to load');
      }
    } catch (error) {
      cdp.close();
      throw error;
    } finally {
      server.close();
    }
  } else {
    await cdp.navigate(url);
  }
  return cdp;
}
