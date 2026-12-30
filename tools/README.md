# Development tools

Run these from the top folder of the repository. Neither the web page nor the
widget needs anything in here.

## Rebuilding the films

Offline rendering drives `tools/render.html` in Chromium over the DevTools
Protocol with hardware WebGL2, captures each frame as PNG, and pipes the frames
straight into ffmpeg. Because the per-frame audio features are precomputed
(`tools/data/audio-features-60fps.json`), the render is deterministic and
frame-accurate.

### Prerequisites

* Node.js 22+ (uses the built-in `WebSocket` and `fetch`)
* Chromium/Chrome, launched with remote debugging and hardware GL
* `ffmpeg` / `ffprobe` with libx264 and AAC
* Python 3 with `numpy`, `scipy`, `Pillow` (only if regenerating audio/features)

Headless launch used for the included renders (Xvfb `:99`):

```bash
chromium --no-sandbox --remote-debugging-port=9222 \
  --remote-allow-origins='*' --ignore-gpu-blocklist --enable-gpu \
  --disable-dev-shm-usage --hide-scrollbars --window-size=1920,1080 \
  --user-data-dir=/tmp/opencode/chrome-profile --no-first-run \
  --disable-infobars --use-gl=angle --use-angle=gl about:blank
```

### Render

```bash
# 36 s reactive film (2160 frames + AAC) — ~11 min at ~2.5 fps on the test GPU
node tools/render_video.mjs demo output/jarvis-ultron-reactive-1080p60.mp4

# 36 s seamless idle loop (2160 frames, silent)
node tools/render_video.mjs idle output/jarvis-ultron-idle-loop-1080p60.mp4

# fast smoke test
node tools/render_video.mjs demo /tmp/opencode/test.mp4 --frames=60 --preset=veryfast

# single still or timeline previews
node tools/still.mjs surge 4.2 /tmp/opencode/still_surge.jpg
node tools/preview_timeline.mjs /tmp/opencode/preview "4.2,13.2,23.4,33.0" 0.9
```

`render_video.mjs` flags: `--frames=N`, `--fps=60`, `--preset=slow|medium|veryfast`,
`--crf=15`. The encoder log is written next to the output as
`<name>.ffmpeg.log`. Container metadata carries the credit line.

### Regenerating audio and features (optional)

```bash
python3 tools/generate_audio.py     # builds tools/data/demo-audio.wav (+ .mp3), 36.0 s
python3 tools/analyze_audio.py      # writes tools/data/audio-features-60fps.json + work/audio_features.png
```

The demo uses seven neural voice lines, cached in `work/tts/` (not included). The audio
builder processes and pans the dialogue, with Jarvis slightly left and Ultron
slightly right. The 36-second file starts and ends in silence.

| Time | Event |
| --- | --- |
| 0.0 – 2.5 | Idle breath |
| 2.5 – 5.2 | Jarvis line 1 |
| 6.8 – 9.5 | Jarvis line 2 |
| 11.8 – 14.6 | Ultron line 1 |
| 16.8 – 20.2 | Jarvis line 3 |
| 22.2 – 24.5 | Ultron line 2 |
| 26.4 – 27.5 | Jarvis line 4 |
| 29.6 – 33.4 | Ultron line 3 |
| 33.4 – 36.0 | Dialogue tail and idle breath |

## Verification

```bash
node tools/check_jarvis.mjs     # Jarvis's geometry
node tools/check_roam.mjs       # Ultron's panels never collide or jump
```
