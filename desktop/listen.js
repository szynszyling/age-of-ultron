/* What the desktop holograms listen to: one app, everything the computer plays,
 * or a microphone. Through PulseAudio or PipeWire (pactl and parec). The sound
 * is analysed as it arrives and never stored or sent anywhere.
 *
 * A choice is null (nothing), { everything: true }, { source: name } for a
 * microphone, { app: name, media: title or null } for one program, or
 * { match: text } for whatever any program plays under a title holding it. */
'use strict';
const { spawn, execFile } = require('node:child_process');

const RATE = 48000, SIZE = 2048;                  // one window of the analyser
const NAME = 'Holo ears';
// Without these, a recording whose app stops is quietly moved to something else,
// such as a microphone. It is to end instead.
const STAY = ['dont-reconnect', 'dont-fallback', 'dont-move'].map(rule => `--property=node.${rule}=true`);
// How far a sound is brought up, and the levels over which that comes in. A
// program's sound is digital and silent when it is silent, and may be turned far
// down; a microphone hisses, and must not be moved by its own noise.
const PROGRAM = { most: 300, from: 0.00003, to: 0.0002 };
const ROOM = { most: 6, from: 0.004, to: 0.015 };

const pactl = (...args) => new Promise((resolve, reject) => {
  execFile('pactl', args, { env: { ...process.env, LC_ALL: 'C.UTF-8' }, maxBuffer: 8e6 },
    (error, out) => (error ? reject(error) : resolve(out)));
});
const list = async what => JSON.parse(await pactl('-f', 'json', 'list', what));

// Programs that are playing, and things to hear the room with.
async function survey(own) {
  const [inputs, sources, sink] = await Promise.all([list('sink-inputs'), list('sources'), pactl('get-default-sink')]);
  const apps = new Map(), ours = new Set(own());
  for (const input of inputs) {
    const p = input.properties || {};
    const named = p['application.name'] || p['application.process.binary'];
    if (!named || ours.has(Number(p['application.process.id']))) continue;   // loopbacks, and himself
    const app = named.replace(/^ALSA plug-in \[(.+)\]$/, '$1');
    if (!apps.has(app)) apps.set(app, []);
    apps.get(app).push({ id: input.index, sink: input.sink, media: p['media.name'] || 'sound' });
  }
  const mics = sources
    .filter(s => !s.name.endsWith('.monitor'))
    .map(s => ({ name: s.name, label: s.description || s.name }));
  return {
    apps: [...apps].map(([app, streams]) => ({ app, streams })).sort((a, b) => a.app.localeCompare(b.app)),
    mics, sink: sink.trim(),
  };
}

// The recordings a choice calls for, each under a key that changes when it must be restarted.
function captures(choice, found) {
  const wanted = new Map();
  if (!choice) return wanted;
  if (choice.everything) wanted.set('all ' + found.sink, ['--device=' + found.sink + '.monitor']);
  else if (choice.source) {
    if (found.mics.some(m => m.name === choice.source)) wanted.set('mic ' + choice.source, ['--device=' + choice.source]);
  } else {
    const streams = choice.match
      ? found.apps.flatMap(a => a.streams).filter(s => s.media.includes(choice.match))
      : (found.apps.find(a => a.app === choice.app)?.streams || []).filter(s => !choice.media || s.media === choice.media);
    for (const stream of streams) wanted.set(`app ${stream.id} ${stream.sink}`, ['--monitor-stream=' + stream.id]);
  }
  return wanted;
}

const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a)/(b - a)));
  return t*t*(3 - 2*t);
};

class Ear {
  /** send(samples): the latest window of sound. changed(): what there is to hear has changed. */
  constructor({ send, changed, own = () => [] }) {
    this.send = send;
    this.changed = changed;
    this.own = own;
    this.choice = null;
    this.found = { apps: [], mics: [], sink: '' };
    this.live = new Map();             // key → one recording
    this.asleep = false;
    this.closed = false;
    this.timer = null;
    this.peak = 0;
    this.mixed = 0;                    // when the last window went out
    this.watcher = null;
    this.due = null;
    this.known = '';
  }

  /** Follow what starts and stops playing. */
  watch() {
    this.watcher = spawn('pactl', ['subscribe'], { env: { ...process.env, LC_ALL: 'C' }, stdio: ['ignore', 'pipe', 'ignore'] });
    this.watcher.on('error', error => console.error('cannot listen: ' + error.message));
    // The sound system restarting takes the watch with it: take it up again.
    this.watcher.on('exit', () => { if (!this.closed) this.due = setTimeout(() => { this.due = null; this.watch(); }, 3000); });
    this.watcher.stdout.on('data', text => {
      if (!/ on (sink-input|source|sink|server) #/.test(text) || this.due) return;
      this.due = setTimeout(() => { this.due = null; this.refresh(); }, 300);
    });
    return this.refresh();
  }

  async refresh() {
    try {
      this.found = await survey(this.own);
    } catch (error) {
      console.error('cannot list sound sources: ' + error.message);
      return;
    }
    this.apply();
    const known = JSON.stringify([this.found.apps.map(a => [a.app, a.streams.map(s => s.media)]), this.found.mics]);
    if (known !== this.known) { this.known = known; this.changed(); }
  }

  choose(choice) {
    this.choice = choice;
    this.peak = 0;
    this.apply();
    return this.refresh();
  }

  /** Hidden: stop recording until he is back. */
  sleep(asleep) {
    this.asleep = asleep;
    this.apply();
  }

  apply() {
    const wanted = this.asleep || this.closed ? new Map() : captures(this.choice, this.found);
    for (const [key, one] of this.live) {
      if (!wanted.has(key)) { one.child.kill(); this.live.delete(key); }
    }
    for (const [key, args] of wanted) if (!this.live.has(key)) this.record(key, args);
    if (this.live.size && !this.timer) this.timer = setInterval(() => this.mix(), 16);
    if (!this.live.size && this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  record(key, args) {
    const child = spawn('parec', ['--raw', '--format=float32le', '--rate=' + RATE, '--channels=1',
      '--latency-msec=16', '--client-name=' + NAME, ...STAY, ...args], { stdio: ['ignore', 'pipe', 'ignore'] });
    const one = { child, ring: new Float32Array(SIZE), at: 0, fresh: false, left: Buffer.alloc(0) };
    this.live.set(key, one);
    child.stdout.on('data', chunk => {
      const bytes = one.left.length ? Buffer.concat([one.left, chunk]) : chunk;
      const count = bytes.length >> 2;
      const n = Math.min(count, SIZE);                 // the newest push the oldest out
      one.ring.copyWithin(0, n);
      for (let i = 0; i < n; i++) one.ring[SIZE - n + i] = bytes.readFloatLE(4*(count - n + i));
      one.left = bytes.subarray(4*count);
      one.at = Date.now();
      one.fresh = true;
    });
    const over = () => { if (this.live.get(key) === one) this.live.delete(key); };
    child.on('error', error => { console.error('cannot record: ' + error.message); over(); });
    child.on('exit', over);
  }

  mix() {
    const now = Date.now();
    let news = false;
    const window = new Float32Array(SIZE);
    for (const one of this.live.values()) {
      if (now - one.at > 150) continue;              // gone quiet: nothing of it is left over
      news ||= one.fresh;
      one.fresh = false;
      for (let i = 0; i < SIZE; i++) window[i] += one.ring[i];
    }
    if (!news) return;
    // Bring the loudest it has been lately to one level, so that a quiet source
    // moves him too. The faintest hiss is left as it is.
    let power = 0;
    for (let i = 0; i < SIZE; i++) power += window[i]*window[i];
    this.peak = Math.max(Math.sqrt(power/SIZE), this.peak*0.5**(Math.min(1000, now - this.mixed)/4000));
    this.mixed = now;
    const { most, from, to } = this.choice?.source ? ROOM : PROGRAM;
    const gain = 1 + (Math.max(0.4, Math.min(most, 0.2/(this.peak || 1))) - 1)*smooth(from, to, this.peak);
    for (let i = 0; i < SIZE; i++) window[i] *= gain;
    this.send(window);
  }

  /** The choice a typed name means, or undefined. */
  async find(text) {
    const want = text.trim().toLowerCase();
    if (['off', 'nothing', 'none'].includes(want)) return null;
    if (['everything', 'all', 'system'].includes(want)) return { everything: true };
    await this.refresh();
    if (['mic', 'microphone'].includes(want)) {
      const usual = (await pactl('get-default-source')).trim();
      return this.found.mics.some(m => m.name === usual) ? { source: usual } : undefined;
    }
    const app = this.found.apps.find(a => a.app.toLowerCase() === want)
      || this.found.apps.find(a => a.app.toLowerCase().includes(want));
    if (app) return { app: app.app, media: null };
    const mic = this.found.mics.find(m => m.name.toLowerCase() === want || m.label.toLowerCase().includes(want));
    return mic ? { source: mic.name } : undefined;
  }

  name(choice = this.choice) {
    if (!choice) return 'nothing';
    if (choice.everything) return 'everything';
    if (choice.source) return this.found.mics.find(m => m.name === choice.source)?.label || choice.source;
    return choice.media ? `${choice.app}: ${choice.media}` : choice.app;
  }

  /** The tray's menu: pick(choice) is called with what was clicked. */
  menu(pick) {
    const { apps, mics } = this.found, now = this.choice;
    // Checkboxes, not radios: Electron ticks one in every radio group by itself.
    const item = (label, choice, checked) => ({ label: label.replace(/&/g, '&&'), type: 'checkbox', checked, click: () => pick(choice) });
    const playing = apps.map(({ app, streams }) => {
      const whole = item(app, { app, media: null }, now?.app === app && !now.media);
      if (streams.length < 2) return whole;
      return { label: app + (now?.app === app ? '  ✓' : ''), submenu: [
        { ...whole, label: 'All of ' + app },
        ...[...new Set(streams.map(s => s.media))].map(media =>
          item(media.slice(0, 60), { app, media }, now?.app === app && now.media === media)),
      ] };
    });
    // The one he was told to hear stays listed while it is silent.
    if (now?.app && !apps.some(a => a.app === now.app)) playing.push(item(now.app + ' (not playing)', now, true));
    return [
      item('Nothing', null, !now),
      item('Everything this computer plays', { everything: true }, !!now?.everything),
      { type: 'separator' },
      ...(playing.length ? playing : [{ label: 'No app is playing', enabled: false }]),
      { type: 'separator' },
      ...mics.map(m => item('Microphone: ' + m.label, { source: m.name }, now?.source === m.name)),
    ];
  }

  close() {
    this.closed = true;
    this.watcher?.kill();
    clearTimeout(this.due);
    this.apply();
  }
}

module.exports = { Ear };
