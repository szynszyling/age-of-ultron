/* Preview a still frame:
   node tools/still.mjs <preset|idle|jarvis|u1|u2|u3|surge|mix> <t> <out.jpg> [warm]
*/
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openPage } from './cdp.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PRESETS = {
  idle: { amp: 0, bass: 0, mid: 0, high: 0, pitch: 0, onset: 0, centroid: 0 },
  jarvis: { amp: 0.66, bass: 0.25, mid: 0.65, high: 0.24, pitch: 0.49, onset: 0.0, centroid: 0.6 },
  jarvisOnset: { amp: 0.66, bass: 0.25, mid: 0.65, high: 0.24, pitch: 0.49, onset: 0.70, centroid: 0.6 },
  u1: { amp: 0.84, bass: 0.53, mid: 0.85, high: 0.70, pitch: 0.61, onset: 0.35, centroid: 0.75 },
  u2: { amp: 0.91, bass: 0.61, mid: 0.93, high: 0.84, pitch: 0.65, onset: 0.45, centroid: 0.8 },
  u3: { amp: 0.99, bass: 0.72, mid: 1.0, high: 0.94, pitch: 0.64, onset: 0.55, centroid: 0.85 },
  surge: { amp: 1.0, bass: 0.8, mid: 1.0, high: 1.0, pitch: 0.65, onset: 0.95, centroid: 0.9 },
  mix: { amp: 0.7, bass: 0.35, mid: 0.7, high: 0.35, pitch: 0.52, onset: 0.25, centroid: 0.65 },
};
const preset = process.argv[2] || 'idle';
const t = parseFloat(process.argv[3] || '4.2');
const out = process.argv[4] || '/tmp/opencode/still.jpg';
const warm = process.argv[5] !== undefined ? parseFloat(process.argv[5]) : 1.0;
const raw = PRESETS[preset] || JSON.parse(preset);

const cdp = await openPage('file://' + path.join(ROOT, 'tools/render.html'));
try {
  const info = await cdp.eval(`JSON.stringify(window.preview(${t}, ${JSON.stringify(raw)}, ${warm}))`);
  const dataUrl = await cdp.eval(`window.stageCanvas.toDataURL('image/jpeg', 0.93)`);
  fs.writeFileSync(out, Buffer.from(dataUrl.split(',')[1], 'base64'));
  console.log('info', info, 'wrote', out, fs.statSync(out).size, 'bytes');
  if (cdp.errors.length) console.log('ERRORS:\n' + cdp.errors.join('\n'));
} catch (e) {
  console.error('FAILED:', e.message);
  if (cdp.errors.length) console.error('PAGE ERRORS:\n' + cdp.errors.join('\n'));
  process.exitCode = 1;
} finally {
  cdp.close();
}
