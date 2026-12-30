// Check the model before projection into WebGL. Run with node tools/check_jarvis.mjs.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const window = {};
for (const name of ['gl-core', 'emission', 'detail', 'jarvis', 'ultron', 'think']) {
  const file = new URL('../web/src/' + name + '.js', import.meta.url);
  runInNewContext(await readFile(file, 'utf8'), { window }, { filename: file.pathname });
}
const engine = {};
engine.mind = { jarvis: new window.HoloMind.Mind('jarvis', 1), ultron: new window.HoloMind.Mind('ultron', 2) };
window.HoloJarvis.build(engine);
window.HoloUltron.build(engine);

const bands = engine.J.bands;
assert.equal(bands.length, 2);
assert.notEqual(bands[0].tilt, bands[1].tilt);
for (const band of bands) {
  const pins = band.traces.flatMap(line => [line.a, line.b]);
  // The cut ends lie on opposite sides of the diameter. No hidden return
  // arc is allowed to close it on the other side of the local X axis.
  assert(pins.some(p => p.x > 0 && Math.abs(p.y) < 1e-8));
  assert(pins.some(p => p.x < 0 && Math.abs(p.y) < 1e-8));
  assert(pins.every(p => p.y >= -1e-8));
}

// Worst case: every Jarvis burst slot is out at once.
const full = Array.from({ length: 6 }, (_, i) => ({ where: i/6, pick: i/6, size: 1, reach: 1,
  strength: 1, env: 1 }));
engine.jarvisBursts = { list: full };
engine.ultronSwell = 1;

let lines, dots, maxLines = 0, maxDots = 0;
const ribbons = { addSeg(...args) { lines++; assert(args.every(Number.isFinite)); } };
const points = { add(...args) { dots++; assert(args.every(Number.isFinite)); } };
for (let frame = 0; frame < 720; frame++) {
  const t = frame / 60;
  const angle = 2 * Math.PI * frame / 720;
  const level = 0.5 + 0.5 * Math.sin(21 * angle);
  for (const name of ['jarvisVoice', 'jarvisOnset', 'slowAmp', 'pitch', 'fastAmp', 'fastHigh', 'surge', 'onset']) {
    engine[name] = level;
  }
  engine.J.view.reset();
  engine.J.view.turn(angle, 0.5 * Math.sin(2 * angle));
  engine.U.view.reset();
  engine.U.view.turn(-angle, 0.7 * Math.sin(4 * angle));
  lines = dots = 0;
  // The second half is spent thinking.
  for (const mind of Object.values(engine.mind)) { mind.on = frame >= 360; mind.update(1/60, false); }
  window.HoloJarvis.draw(engine, t, ribbons, points);
  window.HoloUltron.draw(engine, t, ribbons, points);
  maxLines = Math.max(maxLines, lines); maxDots = Math.max(maxDots, dots);
  assert(lines > 0 && lines < 30000, 'Ribbon capacity at frame ' + frame);
  assert(dots > 0 && dots < 8000, 'Point capacity at frame ' + frame);
}
console.log('Two open Jarvis bands. All 720 rotation samples fit the WebGL batches.', maxLines, maxDots);
