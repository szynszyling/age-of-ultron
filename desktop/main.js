/* The desktop widget: one hologram in the bottom right corner, over everything,
 * driven from a tray icon or by the assistant over http://127.0.0.1:8765.
 * Start it with `holo start`. */
'use strict';
const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, screen } = require('electron');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { Ear } = require('./listen');

const PORT = Number(process.env.HOLO_PORT) || 8765;
// Screen pixels to a unit of the stage, the same for both, so that each has his
// own size. Medium is the viewer in the user's browser window.
const SCALES = { Small: 0.46, Medium: 0.642, Large: 0.82 };
const UNITS = { jarvis: 800, ultron: 1110 };     // HoloEngine.SOLO
const WHO = { jarvis: 'Jarvis', ultron: 'Ultron' };
const MARGIN = 6;
// The assistant in Open WebUI. A browser names the sound of a tab after its page.
const VOICE = process.env.HOLO_VOICE || 'Open WebUI';
const PAUSE = 2500;        // ms of silence that ends his turn: longer than between sentences
const PATIENCE = 60000;    // ms of thinking without news before he gives it up

app.setName('holo-widget');
// The assistant's voice plays without anyone having clicked the window.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (!app.requestSingleInstanceLock()) app.quit();

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = { who: 'jarvis', size: 'Medium', clickThrough: true, backdrop: false, fps: 30, at: null, listen: null, assistant: true };
let win = null, tray = null, thinking = false, speaking = false, hidden = false, rate = 0;
let away = null, quitting = false;     // away: waiting for him to finish leaving
let shown = null;                      // who the window is sized for
let assisting = false, patience = null;    // thinking because Open WebUI says so
let voicing = false, voiceAt = 0;          // the assistant is speaking

const sizeOf = who => Math.round(UNITS[who]*SCALES[settings.size]);

function save() {
  try { fs.writeFileSync(settingsFile(), JSON.stringify(settings)); } catch (error) { console.error(error.message); }
}

function corner(size) {
  const area = screen.getPrimaryDisplay().workArea;
  return { x: area.x + area.width - size - MARGIN, y: area.y + area.height - size - MARGIN };
}

function place() {
  const size = sizeOf(shown);
  const at = settings.at || corner(size);
  win.setBounds({ x: at.x, y: at.y, width: size, height: size });
}

// The other one has come: his window keeps the same bottom right corner.
function fit(who) {
  const old = win.getBounds(), size = sizeOf(who);
  shown = who;
  if (settings.at) {
    settings.at = { x: old.x + old.width - size, y: old.y + old.height - size };
    save();
  }
  place();
}

const send = command => { if (win && !win.isDestroyed()) win.webContents.send('command', command); };

function open() {
  shown = settings.who;
  const size = sizeOf(shown), at = settings.at || corner(size);
  win = new BrowserWindow({
    x: at.x, y: at.y, width: size, height: size,
    title: 'Holo', frame: false, transparent: true, hasShadow: false, resizable: false,
    skipTaskbar: true, fullscreenable: false, show: false,
    // On X11 an unfocusable window stays above the rest, on every desktop.
    focusable: false, alwaysOnTop: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(settings.clickThrough);
  win.loadFile(path.join(__dirname, 'widget.html'), { query: {
    who: settings.who, fps: String(settings.fps), backdrop: settings.backdrop ? '1' : '0' } });
  win.once('ready-to-show', () => { place(); if (!hidden) win.showInactive(); });
  win.webContents.on('console-message', event => console.log('[page]', event.message));
  win.webContents.on('render-process-gone', (_, details) => console.error('page gone:', details.reason));
}

const own = () => app.getAppMetrics().map(metric => metric.pid);

// What he hears, and so moves to. It waits while the assistant has his turn:
// music would pass for his voice, and end his thinking.
const ear = new Ear({
  send: samples => { if (!voicing && !assisting) send({ type: 'heard', samples }); },
  changed: () => refresh(),
  own,
});

// The assistant's voice, whenever Open WebUI plays it.
const voice = new Ear({
  send: samples => {
    let power = 0;
    for (let i = 0; i < samples.length; i++) power += samples[i]*samples[i];
    if (power/samples.length > 1e-4) {
      voiceAt = Date.now();
      if (!voicing) { voicing = true; attend(); refresh(); }
    }
    if (voicing) send({ type: 'heard', samples });
  },
  changed: () => {},
  own,
});
setInterval(() => { if (voicing && Date.now() - voiceAt > PAUSE) { voicing = false; refresh(); } }, 250);
const follow = () => voice.choose(settings.assistant ? { match: VOICE } : null);
const deafen = on => { ear.sleep(on); voice.sleep(on); };

// It is Jarvis who is asked, so it is Jarvis who answers. Put away, he stays so.
function attend() {
  if (!hidden && settings.who !== 'jarvis') choose('jarvis');
}

// Open WebUI tells of his thinking, again with each piece of it. Should the word
// to stop never come, as when a reply is cut off, he gives it up by himself.
function assist(on) {
  if (!on) { if (assisting) setThinking(false); return; }
  if (!settings.assistant || hidden) return;
  clearTimeout(patience);
  patience = setTimeout(() => assist(false), PATIENCE);
  if (assisting) return send({ type: 'thought' });
  assisting = true;
  attend();
  setThinking(true);
}

function listen(choice) {
  settings.listen = choice; save();
  ear.choose(choice).then(refresh);
  refresh();
}

function choose(who) {
  settings.who = who; hidden = false; save();
  stay();
  deafen(false);
  send({ type: 'show', who });
  win.showInactive();
  refresh();
}

function setThinking(on) {
  thinking = !!on;
  if (!thinking) { assisting = false; clearTimeout(patience); }
  send({ type: 'think', on: thinking });
  refresh();
}

// The window goes once the page says he has; if it never does, anyway.
function left() {
  if (!away) return;
  clearTimeout(away);
  away = null;
  if (quitting) app.quit(); else if (hidden) { win.hide(); deafen(true); }
}

function stay() {
  clearTimeout(away);
  away = null;
}

function setHidden(value) {
  if (quitting) return;
  const was = hidden;
  hidden = value;
  if (!hidden) { stay(); deafen(false); win.showInactive(); }
  else if (!was) away = setTimeout(left, 7000);
  send({ type: 'visible', on: !hidden });
  refresh();
}

function quit() {
  if (quitting) return;
  if (hidden && !away) return void app.quit();
  quitting = true;
  stay();
  away = setTimeout(left, 7000);
  send({ type: 'visible', on: false });
}

// A new size or backdrop: simplest to build the window again.
function rebuild() {
  save();
  const old = win;
  open();
  old.destroy();
  if (thinking) win.webContents.once('did-finish-load', () => send({ type: 'think', on: true }));
  refresh();
}

function refresh() {
  if (!tray) return;
  const icon = nativeImage.createFromPath(path.join(__dirname, 'tray-' + settings.who + '.png'));
  tray.setImage(icon);
  tray.setContextMenu(Menu.buildFromTemplate([
    ...Object.entries(WHO).map(([who, label]) => (
      { label, type: 'radio', checked: settings.who === who, click: () => choose(who) })),
    { type: 'separator' },
    { label: 'Thinking', type: 'checkbox', checked: thinking, click: item => setThinking(item.checked) },
    { label: 'Listen to', submenu: ear.menu(listen) },
    { label: 'Follow J.A.R.V.I.S. in Open WebUI', type: 'checkbox', checked: settings.assistant,
      click: item => { settings.assistant = item.checked; save(); if (!item.checked) assist(false); follow(); } },
    { type: 'separator' },
    { label: 'Size', submenu: Object.keys(SCALES).map(name => (
      { label: name === 'Medium' ? 'Medium (as in the browser)' : name, type: 'radio',
        checked: settings.size === name,
        click: () => { settings.size = name; settings.at = null; rebuild(); } })) },
    { label: 'Smooth (60 fps)', type: 'checkbox', checked: settings.fps === 60,
      click: item => { settings.fps = item.checked ? 60 : 30; save(); send({ type: 'fps', fps: settings.fps }); } },
    { label: 'Dark backdrop', type: 'checkbox', checked: settings.backdrop,
      click: item => { settings.backdrop = item.checked; save(); send({ type: 'backdrop', on: item.checked }); } },
    { label: 'Click-through (off to drag it)', type: 'checkbox', checked: settings.clickThrough,
      click: item => { settings.clickThrough = item.checked; win.setIgnoreMouseEvents(item.checked); save(); } },
    { label: 'Back to the corner', click: () => { settings.at = null; save(); place(); } },
    { label: hidden ? 'Show' : 'Hide', click: () => setHidden(!hidden) },
    { type: 'separator' },
    { label: 'Quit', click: quit },
  ]));
}

ipcMain.on('drag', (_, dx, dy) => {
  if (settings.clickThrough) return;
  const [x, y] = win.getPosition();
  settings.at = { x: x + Math.round(dx), y: y + Math.round(dy) };
  place();
});
ipcMain.on('dragged', save);
ipcMain.on('speaking', (_, on) => { speaking = on; });
ipcMain.on('rate', (_, fps) => { rate = fps; });
ipcMain.on('gone', left);
ipcMain.on('fit', (_, who) => { if (WHO[who]) fit(who); });

// ---- the assistant's way in --------------------------------------------------
// Local only. A web page open in a browser must not be able to drive it, so a
// request that carries an Origin, or that was addressed to another name, is refused.
function serve() {
  const hosts = ['127.0.0.1:' + PORT, 'localhost:' + PORT];
  const server = http.createServer((request, response) => {
    const reply = (status, body) => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(body) + '\n');
    };
    if (request.headers.origin || !hosts.includes(request.headers.host)) return reply(403, { error: 'refused' });
    const url = new URL(request.url, 'http://127.0.0.1');
    const state = () => ({ who: settings.who, thinking, speaking: speaking || voicing, hidden, listening: ear.name(), fps: hidden ? 0 : rate, dgpu: !!process.env.HOLO_DGPU, bounds: win.getBounds() });
    if (request.method === 'GET' && url.pathname === '/state') return reply(200, state());
    if (request.method === 'GET' && url.pathname === '/sources') {
      return void ear.refresh().then(() => reply(200, { listening: ear.name(),
        apps: ear.found.apps.map(a => ({ app: a.app, playing: a.streams.map(s => s.media) })),
        microphones: ear.found.mics.map(m => m.label) }));
    }
    if (request.method !== 'POST') return reply(405, { error: 'use POST' });
    const chunks = [];
    let size = 0;
    request.on('data', chunk => {
      size += chunk.length;
      if (size > 32e6) request.destroy(); else chunks.push(chunk);
    });
    request.on('end', () => {
      const q = url.searchParams;
      switch (url.pathname) {
        case '/show':
          if (q.has('who')) {
            if (!WHO[q.get('who')]) return reply(400, { error: 'who is jarvis or ultron' });
            choose(q.get('who'));
          } else setHidden(false);
          break;
        case '/hide': setHidden(true); break;
        case '/think': setThinking(q.get('on') !== '0'); break;
        case '/thought': send({ type: 'thought' }); break;
        case '/assistant':
          if (!['thinking', 'done'].includes(q.get('doing'))) return reply(400, { error: 'doing is thinking or done' });
          assist(q.get('doing') === 'thinking');
          break;
        case '/appear': send({ type: 'appear' }); break;
        case '/say':
          if (!size) return reply(400, { error: 'send the audio as the body' });
          if (thinking) setThinking(false);      // he has his answer
          send({ type: 'say', audio: Buffer.concat(chunks) });
          break;
        case '/stop': send({ type: 'stop' }); setThinking(false); break;
        case '/listen':
          ear.find(q.get('to') || '').then(choice => {
            if (choice === undefined) return reply(400, { error: 'nothing by that name is playing (holo listen shows what is)' });
            listen(choice);
            reply(200, state());
          }, error => reply(500, { error: error.message }));
          return;
        case '/quit': reply(200, { ok: true }); quit(); return;
        default: return reply(404, { error: 'unknown' });
      }
      reply(200, state());
    });
  });
  server.on('error', error => console.error('control port ' + PORT + ': ' + error.message));
  server.listen(PORT, '127.0.0.1');
}

app.whenReady().then(() => {
  try { Object.assign(settings, JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))); } catch (_) { /* first run */ }
  open();
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'tray-' + settings.who + '.png')));
  tray.setToolTip('Jarvis / Ultron');
  refresh();
  serve();
  ear.watch().then(() => ear.choose(settings.listen));
  voice.watch().then(follow);
});
app.on('will-quit', () => { ear.close(); voice.close(); });
app.on('window-all-closed', () => app.quit());
