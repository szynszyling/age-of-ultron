# Jarvis / Ultron Voice-Reactive Neural Holograms — Technical & Visual Handoff

> The repository has since been split: `index.html`, `src/` and `assets/` are in
> `web/`, `widget/` is `desktop/`, and `render.html` and the renderer's audio data
> are in `tools/`. Paths below are the old ones.

> This handoff records the original render and tuning. The current dialogue animation and artwork are described in [README.md](README.md).

## 1. What this project is

A dependency-free WebGL2 real-time holographic visualization of two characters, plus a deterministic offline renderer and interactive live app.

| Deliverable | Path | Spec |
| --- | --- | --- |
| Reactive film | `output/jarvis-ultron-reactive-1080p60.mp4` | 36.0 s, 2160 frames @ 60 fps, 1920×1080, H.264 High/yuv420p + AAC stereo 48 kHz |
| Idle loop | `output/jarvis-ultron-idle-loop-1080p60.mp4` | 12.0 s, 720 frames @ 60 fps, 1920×1080, H.264, silent, seamless loop |
| Live interface | `index.html` + `src/` | WebGL2 canvas at 1920×1080 internal resolution, driven by built-in demo audio, any audio file, or microphone |

Unofficial fan project. Jarvis and Ultron designs belong to Marvel / Disney.

## 2. Visual target

- Overall frame: 16:9, dark blue-black studio void, soft out-of-focus bokeh discs (amber/cyan), faint top-light haze, fine film grain. No text, logos, UI, props, or extra characters in any rendered frame.
- Jarvis (left): compact spherical orb centered at (560, 572), radius R = 255 px. Golden-orange/amber layered filaments swirling inward into a bright pulsing pale-gold core; broken armillary rings at varying radii; thousands of tiny ember sparks and a few 4-point star glints; warm volumetric halo. Character = calm, warm, contained, smooth.
- Ultron (right): larger sprawling web centered at (1318, 592), base radius Ru = 285 px, normalized extents roughly ±1.4 × ±1.0, hard-clamped in local coords to x ∈ [-1.82, 1.82], y ∈ [-1.36, 1.36] (keeps tendrils from reaching into Jarvis). Cyan-blue jagged lightning tendrils/branches, bright flickering nodes, 11 hero arcs with forks, 7 folded silk veils, 21 drifting plasma wisps, 1600 sparks. Character = aggressive, erratic, chaotic, larger than Jarvis.

Preset stills that define the intended look: `work/verify_frames/` (film-sampled) and `tools/still.mjs` presets `idle`, `jarvis`, `jarvisOnset`, `u1`, `u2`, `u3`, `surge`, `mix`.

## 3. Source layout

| Path | Role |
| --- | --- |
| `index.html` | Live UI shell; exact credit in footer + meta |
| `src/styles.css` | UI styling, responsive layout, clean mode |
| `src/gl-core.js` | Shaders, GL helpers, RibbonBatch, PointBatch, HDR targets, background, bloom, composite |
| `src/jarvis.js` | Jarvis `build()/draw(engine, c, ribbons, points)` |
| `src/ultron.js` | Ultron `build()/draw(engine, c, ribbons, points)` |
| `src/engine.js` | HoloEngine: envelopes, camera, render passes, `step()`, `snapshot()` |
| `src/audio-live.js` | LiveFeatureExtractor + AudioInput (demo/file/mic) |
| `src/app.js` | Live UI glue |
| `src/render.html` | Offline render page + hooks |
| `tools/serve.mjs` | Range-capable zero-dependency static server (needed for seeking) |
| `tools/render_video.mjs` | Deterministic offline render: CDP + PNG pipe → ffmpeg |
| `tools/preview_timeline.mjs` | Fast stepped timeline previews (no encoding during stepping) |
| `tools/still.mjs` | Single preset still renderer |
| `tools/analyze_audio.py` | Per-frame feature extraction → `assets/audio-features-60fps.json` |
| `tools/generate_audio.py` | 36 s soundtrack synthesis → `assets/demo-audio.wav` and `.mp3` |
| `tools/verify.sh` | ffprobe + seam + frame + loudness verification → `work/verification.txt` |
| `tools/cdp.mjs` | Minimal CDP client (cache disabled) |
| `assets/demo-audio.wav` and `.mp3` | 36 s stereo 48 kHz soundtrack |
| `assets/audio-features-60fps.json` | 2160 rows of `[amp,bass,mid,high,pitch,onset,centroid]` |
| `work/tts/` | Cached neural TTS source lines |
| `work/audio_features.png` | Feature plot vs timeline |
| `work/verification.txt` | Generated verification report |
| `work/verify_frames/` | Extracted frames for inspection |

No external JS runtime libraries. Offline tooling requires Node 22+, Chromium with hardware WebGL2, ffmpeg (libx264, AAC), Python 3 + numpy/scipy/Pillow for audio/features.

## 4. Engine pipeline (`gl-core.js` + `engine.js`)

1. Scene pass into HDR RGBA16F FBO (1920×1080): background full-screen shader, then additive ribbons (`gl.ONE, gl.ONE`), then additive points.
2. Background shader: procedural studio void + colour fields behind each character + bokeh discs/dust driven only by `uT = c` (loop time 0..12), `uShift` (camera drift), `uAudio` (slowAmp, fastHigh, surge, overexp). Bokeh frequencies are integer multiples of TAU/12.
3. Ribbons: RibbonBatch stores segments (48 floats/seg, 8 verts + 6 indices per segment), expanded to camera-facing quads in vertex shader. `uCam = (shiftX, shiftY, zoom, unused)`. Max counts sized in engine constructor.
4. Points: PointBatch (7 floats/point), soft additive discs for cores, nodes, sparks, stars.
5. Bloom: prefilter (threshold 0.95, knee 0.50) to half-res, 5 downsamples (6-level chain total), progressive upsample with blend ONE,ONE and `uWeight = 0.60`.
6. Composite to canvas: exposure, ACES tonemap, chromatic aberration, vignette, flash (`uFlash`, `uWarmFlash`), grain (`uGrain=0.021`, per-frame hash seeded by `floor(uSeed*60)` where `uSeed=tAbs`).

Typical frame stats: ~11.5k ribbon segments, ~2.9k points. Offline render speed on GTX 1060 + x264 slow: ~2.5 fps; runtime ~11 min (demo), ~5.5 min (idle).

### Camera (per frame)

```text
c = ((tAbs % 12) + 12) % 12
zoom     = 1 + 0.005*sin(2*twist) + 0.008*onsetSmooth + 0.016*overexp + 0.006*slowAmp
shake    = 5.2*onset*(0.55+0.45*min(1,overexp)) + 1.3*max(0, surge-0.65)
shakeX/Y = shake * sums of sin/cos(tAbs * 83..137)   // zero in idle
driftX   = 3.0*sin(twist + 0.4);  driftY = 2.2*cos(2*twist + 0.8)
ca       = 0.00034 + 0.00062*overexp + 0.00046*onset + 0.00022*slowAmp
exposure = 0.98 + 0.05*slowAmp + 0.07*overexp
bloom    = 0.76 + 0.12*slowAmp + 0.22*overexp
flash    = overexp * (0.55 + 0.45*min(1,onset))
warmFlash= slowAmp * (0.45 + 0.25*onsetSmooth)
```

## 5. Audio reactivity model

### Raw features (both offline and live)

Seven values 0..1: amp, bass, mid, high, pitch, onset, centroid.

Offline extraction (`tools/analyze_audio.py`): mono mix, 48 kHz, Hann window 2048 samples, FFT; band RMS for bass 35–220 Hz, mid 220–2000 Hz, high 2–8 kHz; centroid log-normalized 250–3000 Hz; f0 via autocorrelation 70–300 Hz (threshold/confidence); spectral flux over log magnitudes normalized by p99; amplitude gate. Details mirrored in `src/audio-live.js`.

Live extraction: AnalyserNode `fftSize=2048` (`smoothingTimeConstant=0`, `getFloatTimeDomainData`) → `LiveFeatureExtractor.process()` with its own FFT, Hanning window, autocorrelation, flux, same mappings. Adaptive flux normaliser: starts 0.735, rises toward `max(0.70, min(0.80, flux*0.78))` when flux exceeds scale*0.78, else decays *0.996 (floor 0.66). With `fixedFluxScale=0.735`, parity vs precomputed features: amp exact, bass MAE .0041, mid .0024, high .0011, pitch .0191, centroid .0259, onset exact; adaptive onset MAE ≈ .005.

### Engine gating and envelopes (`engine.js::_updateAudio`)

```text
rAmp   = smoothstep(0.16, 0.92, amp)
rBass  = smoothstep(0.10, 0.90, bass)
rMid   = smoothstep(0.10, 0.90, mid)
rHigh  = smoothstep(0.08, 0.90, high)
voiceGate = smoothstep(0.03, 0.32, rAmp)
rPitch = pitch * (0.08 + 0.92*voiceGate)

// Jarvis: slow
slowAmp tau 0.38 | slowBass tau 0.52 | slowMid tau 0.30 | slowHigh tau 0.28
pitch tau 0.22 | centroid tau 0.24

// Ultron: fast/twitchy
fastAmp tau 0.045 | fastBass 0.09 | fastMid 0.055 | fastHigh 0.060

// Onset impulse
onset *= exp(-dt/0.22); if (rOnset > 0.02) onset = max(onset, rOnset)
onsetSmooth tau = 0.045 attack / 0.32 release

// Ultron surge and overexposure
sTarget   = clamp(1.22*fastAmp^2.2 + 0.92*fastHigh*fastAmp + 0.24*onset + 0.12*fastBass, 0, 2.0)
surge     tau 0.035 attack / 0.16 release
oTarget   = smoothstep(1.02, 2.02, surge) * (0.50 + 0.50*min(1, onset*1.3))
overexp   tau 0.025 attack / 0.13 release
energy    = clamp(0.10 + 0.46*fastAmp + 0.18*fastHigh + 0.46*onset + 0.20*surge, 0, 2.2)

_approach(cur, target, dt, tau) = cur + (target-cur)*(1 - exp(-dt/tau))
```

In the demo, live-measured peaks: Jarvis lines give surge ≈ 0.3–0.8 with overexp = 0; Ultron bursts drive surge to ≈ 1.6–2.0, overexp ≈ 0.5–0.95 (verified live: surge 1.95, over 0.69 at U1; transient spike to surge 1.71/over 0.56 at t≈12.0).

### Jarvis draw behaviour (`jarvis.js`)

- `twist = TAU*c/12; br = sin(4*twist)` (3 s breathing); `breath = .5+.5*br`.
- `tight = clamp(0.08 + 0.60*pitch^1.15*(0.35+0.65*amp) + 0.20*amp + 0.10*onset, 0, 1.05)` → tightens spiral turns, pulls strands inward (pull), shifts colour warmer/paler.
- `audioTwist = 0.52*amp + 0.38*pitch + 0.32*onset + 0.12*bass` → audio-only differential rotation (decays to 0 in idle).
- `pulse = 1 + 0.022*br + 0.028*amp - 0.018*tight`; `glowF = 0.55 + 0.24*amp + 0.14*bass + 0.16*onset + 0.07*breath`.
- Filaments: 72 outer (N=58 pts) + 8 thick hero strands (N=86) + 36 inner wisps (N=34); seeded `mulberry32(0x4a415256)`. 10 broken armillary rings with arcs/spin/dash; 1000 sparks (660 inward-flowing embers, rest floating), 10+ stars.
- Tone trim wrapper: colours × `trim = 1 - 0.42*clamp01(amp*1.5) - 0.16*clamp01(onset)` (prevents white-out; equals 1 in idle).
- Idle-periodic swirl term: `swirl = 0.56*(0.42+0.58*u)*sin(twist*spinN + latPhase + 2.6*u + dir)`; spark swirl `0.42*(0.40+0.60*u)*sin(twist*dir + phase0*TAU + 4*u)`.

### Ultron draw behaviour (`ultron.js`)

- Seeds: `mulberry32(0x554c5452)`. Nodes: 1 core + 15 hub + 48 body + 25 rim = 89. Edges from k-nearest neighbours (2–3) + 34 extra. 27 core branches + 38 outer branches, 11 hero arcs (14 segs, 1–2 forks, 2 energy pulses each), 7 veils (11 strands, N=26), 21 wisps (N=34), 1600 sparks.
- Global factors:

```text
uScale = 1 + 0.017*breath + 0.030*ampN + 0.044*onset + 0.020*min(1,high)
jag = clamp(0.14 + 0.52*high + 0.42*amp + 0.32*min(1.6,surge) + 0.10*onset, 0, 1.65)
flickMix = clamp01(0.10 + 0.90*min(1, high*0.95 + surge*0.72))
gain = 0.80 + 0.14*ampS + 0.08*highS + 0.20*over + 0.08*onsetS
whiteGlobal = clamp01(0.12 + 0.32*high + 0.46*over + 0.20*amp + 0.18*onset)
waveScale = 1 + 0.62*ampN + 0.42*high + 0.14*onset
```

- Tone trim: `trim = 1 - 0.27*ampN - 0.27*min(1, over)`.
- Surge extension: branches `frac = clamp(baseFrac + 0.22*min(1,energy/1.15) + 0.16*min(1.2,surge) + 0.10*over, 0, 1)`; `ext = 1 + 0.020*ampN + 0.075*onset + 0.038*min(1.2,surge)`; wiggle amplitude adds high, surge, onset. Hero arcs extend similarly (`+0.30*max(0,energy-0.08) + 0.26*min(1.5,surge) + 0.16*onset`), flash tip star when `over > 0.05 || surge*0.55+0.35*onset > 0.45`.
- Nodes flicker by `step = floor(c*24) % 288` hash mixed with slow sine by flickMix; star glints appear when `fl > 0.55` and intensity high; over sparks/stars during surges.
- Edges/wisps/veils are gated by energy (hidden in calm sections, revealed during surges).
- Idle loop periodicity requires all time terms be functions of loop time with integer multipliers only. Completed fixes: `twist*f.spinN` rigid + periodic swirl; sparks same; Ultron wisps rigid `twist*w.rotN` + periodic wobble; prepPts/edge jitter use `wph` and `2*wph` (not 1.71/0.93/1.7/0.9/1.3/1.37).

## 6. Loop invariants (critical)

- `LOOP_SECONDS = 12.0`; `c = ((t % 12) + 12) % 12`. Idle motion only uses `c` (and `twist = TAU*c/12`) with integer multipliers. Any u- or s-dependent rotation must be written as a periodic `sin(integer*twist + ...)` or rigid integer rotation. Never use `twist * k * (a + b*u)` with non-integer net turns (this was the original seam bug).
- Audio terms are non-periodic in idle but must decay to zero when audio is silent (all envelope states → ~0). Reactive film's loop consistency relies on envelopes decaying during 33.4–36.0 s and the music bed being loop-aligned.
- Grain is per-frame random. Adjacent-frame mean abs diff has a floor ≈ 1.7–2.0 (on 0..255 scale). Seam diff should be of the same order as adjacent diffs (current idle: 3.76 vs adjacent avg 2.87; mean brightness 719 vs 0 differs by 0.03).
- Never rely on `tAbs` for anything that should loop except grain seed and transient shake (shake = 0 at idle).

## 7. Offline rendering

```text
tools/render_video.mjs <demo|idle> <out.mp4> [--frames=N --fps=60 --preset=slow --crf=15]
```

1. Loads `src/render.html` via CDP (`tools/cdp.mjs`, cache disabled, 1920×1080 emulation). Browser must be running with hardware WebGL2 and remote debugging on port 9222 (`CHROME_PORT` overrides).
2. For demo: reads `assets/audio-features-60fps.json`, loops frames i = 0..2159, calls `engine.step(1/60, frames[i], i/60)` in page, then `canvas.toDataURL('image/png')`, writes PNG to ffmpeg stdin.
3. For idle: 720 frames at `t = i/60`, raw zeros, duration 12 s.
4. ffmpeg encodes libx264 yuv420p, `-r 60`, CRF 15, preset slow; for demo, muxes `assets/demo-audio.wav` as AAC 192k (stereo 48 kHz, `-shortest`), sets metadata title/comment/copyright/description including exact credit. Idle has no audio stream.
5. Log to `<out>.ffmpeg.log`.

Headless Chromium launch used:

```bash
Xvfb :99 &
chromium --no-sandbox --remote-debugging-port=9222 --remote-allow-origins='*' \
  --ignore-gpu-blocklist --enable-gpu --disable-dev-shm-usage --hide-scrollbars \
  --window-size=1920,1080 --user-data-dir=/tmp/opencode/chrome-profile \
  --no-first-run --disable-infobars --use-gl=angle --use-angle=gl about:blank
```

Kill with `pkill -x chromium` (never `pkill -f` patterns matching the calling shell).

## 8. Demo soundtrack & timeline

- 36.0 s stereo 48 kHz, integrated loudness −15.0 LUFS, true peak −0.8 dBFS, LRA 14.6 LU, no clipped samples, first/last 50 ms RMS ≈ 0.004 matched (loop-aligned bed).
- Bed: slow ambient pad/swells; Jarvis voice panned L (0.42), Ultron voice panned R (0.60), swells center (0.50). TTS cached in `work/tts/`.
- Timeline (seconds): idle 0–2.5; J1 2.5–5.2; J2 6.8–9.5; U1 11.8–14.6; J3 16.8–20.2; U2 22.2–24.5; J4 26.4–27.5; U3 29.6–33.4; decay to 36.0.
- Regenerate: `python3 tools/generate_audio.py` → wav + mp3; `python3 tools/analyze_audio.py` → features JSON + `work/audio_features.png`.

## 9. Live app (`index.html`, `src/app.js`, `src/audio-live.js`, `src/styles.css`)

- Run: `node tools/serve.mjs` (default http://127.0.0.1:8080/). Must support Range for seeking MP3 (Python http.server does not; seek resets to 0 there).
- Modes: Demo voice (`assets/demo-audio.mp3`, loops, 36 s), Audio file (picker or drag/drop anywhere; MP3/WAV/M4A/OGG/FLAC/AAC/Opus; auto-plays when activated by a user gesture), Microphone (getUserMedia; echoCancellation/noiseSuppression on, AGC off, mono; never routed to speakers — analyser feeds zero-gain sink).
- Playback plumbing: AudioContext → media element source/stream source → AnalyserNode → FFT 2048; media source also connected to destination for audible playback. Context resume is raced with a short timeout so a missing user activation never hangs the UI. `prepareFile` never blocks on `resume()`.
- Mic robustness: 12 s timeout on getUserMedia; request-id guard cancels stale permission results when the user switches source while prompt is open; error messages for denied / timeout / unavailable.
- UI: top-left brand (JARVIS / ULTRON with dual sigil), top-right 6 vertical meters (amp, bass, mid, high, onset, pitch) + fullscreen + Clean mode; bottom glass dock with source tabs, status line with pulsing dot, round play/stop button, gradient timeline + times, sensitivity slider (0.55–1.80×, scales amp/bass/mid/high/onset; pitch/centroid unchanged), contextual panel (demo description / file chooser + filename / mic enable + privacy text); footer with shortcuts and exact credit (not part of canvas).
- Keys: Space play/pause (or mic enable/stop in mic mode), H clean mode, Esc exit clean, F fullscreen, 1/2/3 source; double-click canvas toggles clean. Clean mode hides all chrome (`body.clean`), canvas fits full viewport at 16:9, cursor hidden, brief hint pill then fades.
- Layout: CSS var `--ui-gap` (dock + footer + margin, capped at 50% viewport height) reserves bottom space; canvas aspect-fits inside `#stageWrap`; ResizeObserver + timeouts re-layout. Responsive at 1280×720, 1024×768, 820×700 verified; no horizontal overflow.
- State/debug handle: `window.holo = { engine, audio, state, setMode }`.
- AudioContext timing: live engine uses wall-clock dt clamped to 50 ms; at very low frame rates features still advance correctly.
- Sensitivity: multiplies raw features in app before `engine.step`.

## 10. Verification (`tools/verify.sh` → `work/verification.txt`)

Checks performed:

- Existence/size; ffprobe streams (resolution 1920×1080, 60/1 fps, 2160 / 720 frames, H.264 video, AAC stereo 48 kHz audio only in demo).
- Exact credit in MP4 metadata (comment and copyright; description contains it).
- Idle seam: extract frames 0,1,2,717,718,719; compare mean abs diff; PASS if seam < 1.6× avg adjacent and mean brightness delta < 0.25.
- Demo seam: frames 0,1,2,2157,2158,2159; PASS if end→start diff < 1.8× adjacent avg and mean brightness delta < 0.8.
- Extracts representative frames into `work/verify_frames/`; ebur128 loudness summary.
- Visual inspection: no on-screen text, correct composition, distinct characters, visible Ultron surges at U1/U2/U3, smooth Jarvis brightness response.

## 11. Known pitfalls / rules for future edits

1. Loop periodicity: only integer multiples of twist / (c/12) in idle-visible expressions. Test: `preview(11.999)` vs `preview(12)` mean abs diff must be ~grain-only (~1.8), and `preview(0)` vs `preview(24)` identical modulo grain. Use the single-page preview helper to check after any character edit.
2. Overexposure tuning is sensitive: bloom prefilter threshold 0.95/knee 0.50, upsample weight 0.60, composite flash weights, and per-character trim were tuned together to avoid full white-out. Measure clipped fractions before changing glow levels.
3. Feature gating: raw ambient bed amp ≈ 0.25 is gated to near zero by `rAmp = smoothstep(0.16, 0.92, amp)`. Do not expect ambient music to visibly drive the characters. Removing gating makes both react constantly and destroys character distinction.
4. Seek in live app requires HTTP Range; use `tools/serve.mjs`.
5. Test cache: Chromium may serve stale JS across tabs; `tools/cdp.mjs` now disables cache via `Network.setCacheDisabled`.
6. Autoplay policy: audio starts only after genuine user activation (real click/key). Synthetic `.click()` from Runtime.evaluate does not count; use Input.dispatchMouseEvent/dispatchKeyEvent.
7. Re-render both films after any change to `src/engine.js`, `src/gl-core.js`, `src/jarvis.js`, `src/ultron.js`, `src/render.html`, audio, or features. Live page picks changes up directly (same engine files).
8. Grain applies in composite only; character/bokeh differences of ~1.8 mean abs diff are expected between any two frames and are not bugs.
9. Background glow `clampcol = clamp(col, 0.0, 0.09)` keeps the void dark; do not remove.

## 12. Rebuild / test commands

```bash
# Live
node tools/serve.mjs # http://127.0.0.1:8080/

# Renders (Chromium on :9222 required)
node tools/render_video.mjs demo output/jarvis-ultron-reactive-1080p60.mp4
node tools/render_video.mjs idle output/jarvis-ultron-idle-loop-1080p60.mp4

# Quick previews
node tools/still.mjs surge 4.2 /tmp/opencode/still_surge.jpg
node tools/preview_timeline.mjs /tmp/opencode/preview "4.2,12.0,13.5,23.4,32.9,35.9" 0.9

# Verification
bash tools/verify.sh

# Audio/features (optional)
python3 tools/generate_audio.py
python3 tools/analyze_audio.py
```

## 13. Current status

- Both final MP4s were re-rendered after the loop-seam fix (idle completed: 64.0 MB; demo re-render was in progress at last check, ~2.1 fps).
- Idle seam verified on the new file: seam 3.763 vs adjacent avg 2.87, brightness delta 0.03 → PASS.
- Live version tested end-to-end: demo playback, file picker, drag-drop, Range seek, fake-device microphone, clean mode, responsive layouts, no console errors; favicon 404 eliminated.
- Remaining after demo render completes: run `bash tools/verify.sh`, inspect `work/verify_frames/` and save contact sheet, confirm demo metadata/audio, update `work/verification.txt` numbers in docs if needed, and deliver.
