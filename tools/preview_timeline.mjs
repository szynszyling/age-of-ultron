/* Step through the real audio timeline and save snapshots at chosen times.
   node tools/preview_timeline.mjs <outDir> <t1,t2,...> [jpegQuality] */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openPage } from './cdp.mjs';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const outDir = process.argv[2] || '/tmp/opencode/preview';
const times = (process.argv[3] || '3.2,4.2,8.2,13.2,18.5,23.4,26.9,31.5,33.0,35.5').split(',').map(Number).sort((a,b)=>a-b);
const q = parseFloat(process.argv[4] || '0.9');
fs.mkdirSync(outDir, { recursive: true });
const feat = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/data/audio-features-60fps.json'), 'utf8'));
const cdp = await openPage('file://' + path.join(ROOT, 'tools/render.html'));
try {
  await cdp.eval('window.__feat = ' + JSON.stringify(feat) + '; true');
  let ti = 0;
  let saved = 0;
  const last = Math.ceil(times[times.length - 1] * 60);
  for (let i = 0; i <= last; i++) {
    const t = i / 60;
    const raw = `window.__feat.frames[${i}]`;
    await cdp.eval(`window.__advance(${t.toFixed(6)}, ${raw}, ${(1/60).toFixed(8)})`);
    while (ti < times.length && t >= times[ti] - 1e-6) {
      const dataUrl = await cdp.eval(`window.__grab('image/jpeg', ${q})`);
      const name = `t${times[ti].toFixed(2).padStart(5, '0')}.jpg`;
      fs.writeFileSync(path.join(outDir, name), Buffer.from(dataUrl.split(',')[1], 'base64'));
      console.log('saved', name, 'frame', i);
      ti++; saved++;
    }
  }
  if (cdp.errors.length) console.log('PAGE ERRORS:\n' + cdp.errors.join('\n'));
  console.log('done', saved, 'snapshots ->', outDir);
} catch (e) {
  console.error('FAILED:', e.message);
  if (cdp.errors.length) console.error(cdp.errors.join('\n'));
  process.exitCode = 1;
} finally { cdp.close(); }
