/* ============================================================================
   render_video.mjs — deterministic offline renderer.

   Drives tools/render.html in headless Chromium over CDP (hardware WebGL2),
   grabs each frame as PNG and pipes it straight into ffmpeg.

   Usage:
     node tools/render_video.mjs demo  output/jarvis-ultron-reactive-1080p60.mp4
     node tools/render_video.mjs idle  output/jarvis-ultron-idle-loop-1080p60.mp4
     node tools/render_video.mjs demo  /tmp/opencode/test.mp4 --frames=90

   Env:
     CHROME_PORT   remote debugging port (default 9222)
     FFMPEG        ffmpeg binary (default "ffmpeg")
     CRF           x264 CRF (default 15)
     PRESET        x264 preset (default "slow")
   ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openPage } from './cdp.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const mode = args[0] || 'demo';
const outPath = path.resolve(args[1] || path.join(ROOT, 'output', 'out.mp4'));
const flags = {};
for (const a of args.slice(2)) {
  const m = /^--([^=]+)=(.*)$/.exec(a);
  if (m) flags[m[1]] = m[2];
}
const FPS = parseInt(flags.fps || '60', 10);
const CRF = flags.crf || process.env.CRF || '15';
const X264_PRESET = flags.preset || process.env.PRESET || 'slow';
const AUDIO = mode === 'idle' ? null : path.join(ROOT, 'tools', 'data', 'demo-audio.wav');
const FEATURES_PATH = path.join(ROOT, 'tools', 'data', 'audio-features-60fps.json');
const CREDIT = 'Unofficial fan project. Jarvis and Ultron designs belong to Marvel / Disney.';

let frames;
let duration;
if (mode === 'idle') {
  duration = 36.0;          // one full turn of the models
  frames = Math.round(duration * FPS);
} else {
  const feat = JSON.parse(fs.readFileSync(FEATURES_PATH, 'utf8'));
  duration = feat.duration;
  frames = Math.round(duration * FPS);
  if (FPS !== feat.fps) throw new Error(`features are ${feat.fps} fps, requested ${FPS}`);
  if (flags.features) console.log('note: using precomputed features', FEATURES_PATH);
}
if (flags.frames) frames = Math.min(frames, parseInt(flags.frames, 10));

fs.mkdirSync(path.dirname(outPath), { recursive: true });
const logPath = outPath.replace(/\.mp4$/i, '') + '.ffmpeg.log';
const ffLog = fs.openSync(logPath, 'w');

// ---- ffmpeg encoder ---------------------------------------------------------
const ffArgs = [
  '-y', '-hide_banner', '-loglevel', 'warning',
  '-f', 'image2pipe', '-vcodec', 'png', '-framerate', String(FPS), '-i', '-',
];
if (AUDIO) ffArgs.push('-i', AUDIO);
ffArgs.push(
  '-map', '0:v:0',
);
if (AUDIO) ffArgs.push('-map', '1:a:0');
ffArgs.push(
  '-c:v', 'libx264', '-preset', X264_PRESET, '-crf', String(CRF),
  '-tune', 'film', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-level', '4.2',
  '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv',
  '-x264-params', 'keyint=120:min-keyint=30:bframes=3:ref=4',
  '-movflags', '+faststart',
);
if (AUDIO) ffArgs.push('-c:a', 'aac', '-b:a', '320k', '-ar', '48000', '-ac', '2');
else ffArgs.push('-an');
ffArgs.push(
  '-metadata', `title=${mode === 'idle' ? 'Jarvis & Ultron — Idle Loop' : 'Jarvis & Ultron — Voice-Reactive Neural Networks'}`,
  '-metadata', `artist=Jarvis / Ultron hologram study`,
  '-metadata', `comment=${CREDIT}`,
  '-metadata', `copyright=${CREDIT}`,
  '-metadata', `description=Voice-reactive holographic neural networks. ${CREDIT}`,
  '-frames:v', String(frames),
  '-shortest',
  outPath,
);
const ff = spawn(process.env.FFMPEG || 'ffmpeg', ffArgs, { stdio: ['pipe', 'ignore', ffLog] });
let ffErr = '';
ff.on('error', (e) => { ffErr = String(e); });
const ffDone = new Promise((resolve) => ff.on('close', (code) => resolve(code)));

function writeFrame(buf) {
  return new Promise((resolve, reject) => {
    const onErr = (e) => { ff.stdin.off('error', onErr); reject(e); };
    ff.stdin.once('error', onErr);
    const ok = ff.stdin.write(buf, () => { ff.stdin.off('error', onErr); resolve(); });
    if (!ok) { /* drain handled by callback ordering in Node streams */ }
  });
}

// ---- headless page ----------------------------------------------------------
const cdp = await openPage('file://' + path.join(ROOT, 'tools/render.html'), {
  port: parseInt(process.env.CHROME_PORT || '9222', 10),
});
const startedAt = Date.now();
let lastLog = 0;
try {
  if (mode !== 'idle') {
    // Feed the precomputed per-frame features straight into the page.
    await cdp.eval('window.__feat = ' + fs.readFileSync(FEATURES_PATH, 'utf8') + '; true');
  }
  const info = JSON.parse(await cdp.eval('JSON.stringify(window.info())'));
  console.log(`mode=${mode} frames=${frames} fps=${FPS} hdr=${info.hdr} target=${outPath}`);
  for (let i = 0; i < frames; i++) {
    const t = i / FPS;
    const featExpr = mode === 'idle'
      ? '{"amp":0,"bass":0,"mid":0,"high":0,"pitch":0,"onset":0,"centroid":0}'
      : `window.__feat.frames[${i}]`;
    const dataUrl = await cdp.eval(
      `window.__step(${t.toFixed(6)}, ${featExpr}, ${(1 / FPS).toFixed(8)}, ${mode === 'demo'})`
    );
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,')) {
      throw new Error('Frame ' + i + ' did not return PNG data: ' + String(dataUrl).slice(0, 120));
    }
    const buf = Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64');
    const ok = ff.stdin.write(buf);
    if (!ok) await new Promise((r) => ff.stdin.once('drain', r));
    if (i === 0 || i === frames - 1 || Date.now() - lastLog > 5000) {
      const el = (Date.now() - startedAt) / 1000;
      const fps = (i + 1) / el;
      const eta = (frames - i - 1) / Math.max(fps, 0.01);
      console.log(`frame ${i + 1}/${frames}  t=${t.toFixed(2)}s  ${fps.toFixed(1)} fps  elapsed ${el.toFixed(0)}s  eta ${eta.toFixed(0)}s`);
      lastLog = Date.now();
    }
  }
  ff.stdin.end();
  const code = await ffDone;
  try { fs.closeSync(ffLog); } catch (_) { /* ignore */ }
  if (code !== 0) {
    throw new Error('ffmpeg exited with code ' + code + '\n' + fs.readFileSync(logPath, 'utf8').slice(-2000));
  }
  console.log(`done: ${outPath} (${(fs.statSync(outPath).size / 1e6).toFixed(1)} MB) in ${((Date.now() - startedAt) / 1000).toFixed(0)}s`);
  if (cdp.errors.length) console.log('page errors:\n' + cdp.errors.join('\n'));
} catch (e) {
  console.error('RENDER FAILED:', e.message);
  if (cdp.errors.length) console.error('PAGE ERRORS:\n' + cdp.errors.join('\n'));
  try { ff.stdin.destroy(); } catch (_) { /* ignore */ }
  try { await ffDone; } catch (_) { /* ignore */ }
  try { console.error(fs.readFileSync(logPath, 'utf8').slice(-3000)); } catch (_) { /* ignore */ }
  process.exitCode = 1;
} finally {
  cdp.close();
}
