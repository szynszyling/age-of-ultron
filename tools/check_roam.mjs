// Run Ultron's roaming panels through many spells of thought, without a browser:
// they must never come close, never jump, keep moving while he thinks and go
// back to moving now and then afterwards.
// node tools/check_roam.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const window = {};
for (const name of ['gl-core', 'emission', 'detail', 'jarvis', 'ultron']) {
  const file = new URL('../web/src/' + name + '.js', import.meta.url);
  runInNewContext(await readFile(file, 'utf8'), { window }, { filename: file.pathname });
}
const engine = { tAbs: 0 };
window.HoloUltron.build(engine);
const roam = new window.HoloUltron.Roam(engine.U.geometry.walks);

let seed = 12345, frame = 0, previous = null;
const chance = () => (seed = (seed*48271) % 2147483647)/2147483647;
let tries = 0, failed = 0;
const plunge = roam.plunge;
const travel = [];
roam.plunge = function (...args) {
  tries++;
  const done = plunge.apply(this, args);
  if (!done) failed++;
  else travel.push(this.between(this.ways[this.dive.who].at(-1).p, this.dive.goal));
  return done;
};
const seen = { gap: 9, step: 0, restless: [0, 0], calm: [0, 0], start: [], stop: [], plunges: 0, frames: 0 };
let dive = null;
function step(wanted) {
  engine.tAbs = frame++/60;
  const before = roam.dive;
  roam.step(engine, 1/60, wanted);
  if (roam.dive && roam.dive !== dive && roam.dive.t >= 0) {
    dive = roam.dive; seen.plunges++;
    assert(!wanted, 'a panel plunged while he was thinking');
  }
  const places = roam.history[roam.history.length - 1].places;
  if (roam.live) {
    for (let i = 0; i < 4; i++) {
      for (let j = i + 1; j < 4; j++) seen.gap = Math.min(seen.gap, roam.between(places[i], places[j]));
      const moved = roam.between(places[i], previous[i]);
      // The one jump allowed: a plunged panel changing places, unseen.
      const hidden = roam.diving(i);
      if (moved > 0.2 && hidden) assert(hidden.fade === 0 && hidden.home === 0, 'seen to jump');
      else seen.step = Math.max(seen.step, moved);
      const share = roam.mode === 'calm' && !wanted ? seen.calm : roam.mode === 'restless' && wanted ? seen.restless : null;
      if (share) { share[1]++; if (moved > 1e-5 && !hidden) share[0]++; }
      if (share === seen.calm && i === 0) seen.frames++;
    }
  }
  previous = places;
}
// Many separate runs of the model, each with many spells of thought.
for (let run = 0; run < 20; run++) {
  roam.reset();
  frame = Math.floor(chance()*36*60);
  roam.time = null;
  for (let spell = 0; spell < 50; spell++) {
    for (let k = Math.floor(chance()*900); k > 0; k--) step(false);
    let waited = 0;
    for (let k = Math.floor(240 + chance()*900); k > 0; k--) { step(true); if (roam.mode !== 'restless') waited++; }
    assert(roam.mode === 'restless', 'run ' + run + ', spell ' + spell + ': the panels never set off');
    seen.start.push(waited/60);
    let frames = 0;
    while (roam.mode === 'restless' && frames < 600) { step(false); frames++; }
    assert(roam.mode === 'calm', 'the panels did not settle');
    seen.stop.push(frames/60);
  }
}
const summary = list => 'mean ' + (list.reduce((a, b) => a + b, 0)/list.length).toFixed(2)
  + ' s, longest ' + Math.max(...list).toFixed(2) + ' s';
console.log('closest two panel middles came:', seen.gap.toFixed(2), 'rad');
console.log('largest move in one frame:', seen.step.toFixed(3), 'rad');
const share = ([moving, all]) => (moving/all).toFixed(2);
console.log('share of time a panel is on the move, thinking:', share(seen.restless), '- afterwards:', share(seen.calm));
console.log('plunges:', seen.plunges, '- one each', (seen.frames/60/seen.plunges).toFixed(1), 's of calm');
console.log('plunges that found nowhere to go:', failed, 'of', tries);
travel.sort((a, b) => a - b);
console.log('a plunge carries a panel (rad): least', travel[0].toFixed(2), 'median', travel[travel.length >> 1].toFixed(2), 'most', travel.at(-1).toFixed(2));
console.log('to set off:', summary(seen.start));
console.log('to settle:', summary(seen.stop));
assert(seen.gap > 1.17, 'panels came too close');
assert(seen.restless[0]/seen.restless[1] > 0.8, 'panels sit about while he thinks');
assert(seen.calm[0]/seen.calm[1] < 0.15, 'panels move too much afterwards');
assert(seen.step < 0.2, 'a panel jumped');
