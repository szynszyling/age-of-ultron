# Web version

The page on its own. **To host it, upload the contents of this folder** to any
static web server, keeping the layout: `index.html`, `src/` and `assets/`.
Nothing is installed or run on the server. Use HTTPS, as browsers allow the
microphone only on secure pages.

It needs WebGL2. From a clone of the repository you can try it locally with:

```bash
node tools/serve.mjs            # http://127.0.0.1:8080/
```

## Phones

The page rearranges itself. Held upright, one hologram stands above the other;
on its side, the picture takes the whole screen with the controls over it. Swipe
a hologram to turn it, and double-tap for clean mode.

## Three audio sources

* **Demo voice** — the built-in dialogue: two synthetic voices trade
  lines in a 36-second dialogue loop. Each line animates its speaker.
* **Audio file** — pick or drag-and-drop an MP3, WAV, M4A, OGG, Opus, FLAC, or
  AAC file anywhere on the page. Files are decoded locally and start playing
  immediately.
* **Microphone** — click **Enable microphone** (or press the round button in
  Mic mode). Input is analyzed locally in real time; nothing is recorded,
  stored, or uploaded, and the mic is never routed back to the speakers.

## Controls

| Action | How |
| --- | --- |
| Play / pause | Round transport button or `Space` |
| Seek | Timeline slider (audio sources) |
| Sensitivity | Slider, 0.55×–1.80× (scales amplitude, bands, onset) |
| Switch source | Tabs, or `1` / `2` / `3` |
| Rotate one hologram | Drag it horizontally or vertically with a mouse, pen or finger. Keyboard users can press `J` or `U` and use the arrow keys in 5° steps. |
| Turntable | Both holograms turn slowly on their own, once every 36 s; dragging still works on top. |
| Start or stop thinking | **Think** button or `T`; per character on the layer boards |
| Play them appearing again | **Appear** button or `A` |
| Have them disappear | **Disappear** button or `D` |
| Return both to the front | Circular arrow button or `R` |
| Clean mode (hologram only, no UI) | **Clean mode** button, double-click the stage, or `H`; exit with `H`, `Esc`, or double-click |
| Fullscreen | Button or `F` |

Each hologram holds its own orientation during playback and in clean mode.
Both are drawn as 3D geometry. Jarvis takes a little light from the supplied
recording on its two bands. The recording shows only some angles, so the
remaining views are reconstructions.

The clean mode is the full 16:9 picture at 16:9 fit with all interface chrome
hidden — useful for screen capture, OBS, or a second monitor. The art itself
never contains text, logos, watermarks, props, or extra characters.

Tested in current Chrome/Chromium and Edge. Requires WebGL2 (`RGBA16F` render
targets, `EXT_color_buffer_float`); the page shows a clear message if WebGL2 is
unavailable. On integrated GPUs the 1080p canvas is rendered at the full
1920×1080 internal resolution while the UI scales it to fit the window.
