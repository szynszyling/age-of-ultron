# Jarvis / Ultron — Voice-Reactive Neural Holograms

J.A.R.V.I.S. and Ultron desktop assistants who sometimes fight over trivia.

Two golden **Jarvis** half-rings (left) and a sprawling azure **Ultron**
lightning web (right) react in real time to voice, music, and sound. Built as a
dependency-free WebGL2 engine shared by the viewer and both films.

An unofficial fan project; see [CREDITS.txt](CREDITS.txt).

---

## Install on a new machine

Made for Linux with KDE Plasma (Wayland, with XWayland); the `--dgpu` switch is
for an NVIDIA card beside the one driving the screen. On Arch:

```bash
sudo pacman -S --needed git github-cli nodejs electron
gh auth login                                   # the repository is private
gh repo clone szynszyling/age-of-ultron
cd age-of-ultron
./install.sh                                    # adds the `holo` command
holo start --dgpu                               # or plain: holo start
```

Below, `widget/holo` and `holo` are the same command. Nothing starts at login by
itself.

---

## Quick start (live version)

The live version needs nothing but a browser with WebGL2 and Web Audio. Serve
the folder over HTTP (microphone access and audio playback require it):

```bash
node tools/serve.mjs            # http://127.0.0.1:8080/
# optional: node tools/serve.mjs 9000 0.0.0.0
```

Open **http://127.0.0.1:8080/**, press **Play**, and allow audio if prompted.
`tools/serve.mjs` is a tiny zero-dependency static server with HTTP Range
support so the timeline slider can seek inside MP3/WAV files (the Python
standard library server does not support Range requests).

### Desktop widget

One of them in the bottom right corner of the screen, over your windows, with a
transparent background. It uses Electron, through XWayland so that it can place
itself.

```bash
widget/holo start                 # put him in the corner
widget/holo start --dgpu          # the same, drawn on the dedicated NVIDIA card
widget/holo show ultron           # or jarvis
widget/holo think                 # think off ends it
widget/holo appear                # play his appearing again
widget/holo thought               # one beat, for each chunk of reasoning
widget/holo say reply.wav         # play speech; he speaks it, and stops thinking
widget/holo stop | hide | show | status | quit
```

#### Listening

He can move to sound that is playing: pick it under **Listen to** in the tray
menu, or from a terminal.

```bash
holo listen              # what there is to listen to
holo listen firefox      # one app, and nothing else
holo listen everything   # all the computer plays
holo listen mic          # the usual microphone
holo listen off
```

An app with several streams (two browser tabs) offers each one in the menu. The
choice is remembered, and an app is picked up again when it next plays. Sound is
analysed as it arrives, never stored or sent anywhere, and nothing is recorded
while he is hidden. Speech sent with `holo say` comes first. Needs `pactl` and
`parec` (PulseAudio's tools, which work with PipeWire).

Each has his own size, as in the viewer: Ultron is much the larger. The
**Size** menu scales both together; Medium matches the viewer's window.

The tray icon has the same switches, plus size, 30 or 60 fps, a dark backdrop for
light wallpapers, and click-through: it is on, so clicks reach the windows
below; turn it off to drag him elsewhere. Choices are kept in
`~/.config/holo-widget/`, the log in `~/.cache/holo-widget.log`.

An assistant can post to the same commands on `http://127.0.0.1:8765`
(`/show?who=`, `/think?on=`, `/thought`, `/say` with the audio as the body,
`/stop`; `GET /state`). Local programs only: requests from web pages are refused.
For other sound on the computer, see **Listening** above.

### Three audio sources

* **Demo voice** — the built-in dialogue: two synthetic voices trade
  lines in a 36-second dialogue loop. Each line animates its speaker.
* **Audio file** — pick or drag-and-drop an MP3, WAV, M4A, OGG, Opus, FLAC, or
  AAC file anywhere on the page. Files are decoded locally and start playing
  immediately.
* **Microphone** — click **Enable microphone** (or press the round button in
  Mic mode). Input is analyzed locally in real time; nothing is recorded,
  stored, or uploaded, and the mic is never routed back to the speakers.

### Controls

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

---

## How the characters respond

Both characters read the same seven live features — **amplitude, bass, mid,
high, pitch, onset (transient), spectral centroid** — extracted from the audio
stream in `src/audio-live.js` with a 2048-sample FFT at the AudioContext sample
rate. The extractor mirrors the offline analyzer (`tools/analyze_audio.py`):
band RMS with noise gates, autocorrelation f0 blended with spectral centroid,
and a normalised spectral-flux onset detector. The engine (`src/engine.js`)
gates the noise floor and then applies two different personalities:

### Jarvis — gold projection

* Two 180° circuit bands turn on separate axes. Each carries its own traces,
  supports and moving lights. The background stays visible through the gaps.
* While Jarvis speaks, short pieces of either ring slide outward at random,
  cleanly detached from the ring, then settle back. The louder he is, the faster
  they come and go.
* Right-angled circuit runs, small bars and hollow squares swarm around a
  ringed core.
* Around them is a shell of layered circuit plates, slanted girders, sliding
  ladder belts, flat decks and short spurs, each layer turning at its own pace.
  While Jarvis speaks a zone of long spurs rides with the pitch of his voice:
  low at the bottom, high at the top.
* A suspended core follows syllables with a 45 ms rise and 140 ms release.
  Pitch tips the diagonal filaments. Speaking also moves the ends of the bands.

**Names of Jarvis's parts**, roughly from the inside out:

| | Name | What it is |
| --- | --- | --- |
| 1 | Core | the bright centre and the rotating arcs round it |
| 2 | Fan | fine curved signal lines sweeping over the Core |
| 3 | Swarm | small bars and hollow squares orbiting the Core |
| 4 | Circuits | small right-angled branching tracks with moving lights |
| 5 | Plates | the circuit boards of the shell, some with faint glass panes |
| 6 | Girders | long straight slanted beams |
| 7 | Belts | ladder-like bands sliding round the shell |
| 8 | Decks | the flat level plates slung across him |
| 9 | Currents | long soft sweeps of light over the surface |
| 10 | Rings | the two bright half-rings; the parts that come out are "pieces" |
| 11 | Spurs | little spikes off the outer edge, which grow when he speaks |
| H | Haze | the faint soft glow under it all, from the recording |

"Shell" means layers 5 to 9 together.

**Layer board:** in the viewer, press `L` or the Layers button for a switch per
layer of each character, with All and None, and for each thinking effect.
Switches reset on reload.

### Ultron — azure neural construction

* One hue for every part of him; only brightness tells the parts apart. It is
  the `HUE` line near the top of `src/ultron.js`.
* Solid 3D geometry, rebuilt from the film's lab shots, so it is one object
  from every angle. He is a ball, as in the side shots: one radius every way,
  with the core at its exact centre. He turns about it, and a beat leaves it
  every two seconds and runs out through everything.
* Round the core, a smaller ball: a rose of crumpled membrane lobes, bright at
  their edges and most on its outline, two thirds of his width, filled with smooth fine strands.
* Four arms of hair-fine strands, each a twisted trunk that parts towards its
  panel. Quiet, five thin strands stay out; while he speaks up to 24 shoot out to
  random points all over the panel, more of them the louder he is. Half carry
  output outward (long streaks), half input inward (broken bursts). Each new
  thing he says lays the strands out afresh, and while he talks they keep
  re-aiming, faster the louder.
* Each arm carries a large panel of holo bricks on an unseen dome. Some panels
  have a second floor standing off the first, held up by struts, braces, wires
  and nodes. Bricks exist only where an arm is, or has just been. Panels move
  rarely and one at a time, easing in and out, on courses that keep clear of the
  others.
* Now and then, when he is not thinking, a panel standing still is reeled in by
  its strands and fades away before it reaches the rose. The strands draw back,
  shoot out somewhere else and push it out there. From the first time, a few
  seconds in, the panels' moves no longer follow a repeating 36 s round.
* Toward a panel's middle the bricks step out of the flat wall, a little up or
  down at random, and shine a bit more.
* A bit of data reaching its panel sends a small ripple across the bricks.
  Before a panel moves its strands let go one by one and draw back into the core;
  when it has settled they reach out again. A strand's own line never gets
  brighter than at rest; only the data on it lights up. A deep voice lights the
  data on the strands landing near a panel's middle, a sharp one near its edge. A hard loud syllable snaps a few loose; they
  lash about and knit back.
* The rose lights up ahead of the rest of him the louder he speaks. Bright trash (shards, little frames, cracks, specks) hangs round the
  core.
* The cage of broken plates is cloth, and the core is its gravity. Each panel
  holds the part under it up against its first floor. Between two near panels
  it has length to spare and hangs in towards the core; further apart it is
  pulled straight.
* The dust has no home. The panels attract it: a grain falls to the nearest,
  orbits it slowly, trails it when it leaves, and may be taken over by another.
  Each cloud is thickest near its panel; some grains drift free. It is
  simulated on the GPU in equal time steps.
* Outside the rose, broken polygon plates with a deep blue limb,
  fine particles and strings of dots. The lower half is a fainter, turned
  mirror of the upper.
* While he speaks a band of the dust flares outward and rides with the pitch of
  his voice: low at the bottom, high at the top, further the louder.
* While Ultron speaks, the whole model expands, the bricks stand further out
  and the currents quicken.
* The built-in demo routes each line to its speaker. The file and microphone
  modes drive both models from the same input.

**Names of Ultron's parts**, from the inside out:

| | Name | What it is |
| --- | --- | --- |
| 1 | Core | the point at the centre and its small knot of needles |
| 2 | Rose | the crumpled membranes round it, with their fine curling strands |
| 4 | Cage | broken polygon edges, faint flat plates and the deep blue rim |
| 5 | Dust | small blocks, dashes, particle streams and strings of dots |
| 6 | Floor 1 | a panel's main brick wall |
| 7 | Struts | what stands between the two floors |
| 8 | Floor 2 | the smaller upper wall of a two-storey panel |
| A | Arms | from the Core to Floor 1, through layers 2, 4 and 5 (trunk, split, channels, data bits) |
| U | Underweb | the forked lines and broken rings under the Core |

Both characters share one dark procedural bokeh background (soft amber and cyan
defocus discs, fine grain) and one HDR pipeline: additive ribbon/particle
batches into an `RGBA16F` target, six-level bloom, ACES tonemapping, subtle
chromatic aberration, vignette, and frame-seeded grain.

### Thinking

What each does while the assistant reasons. Speaking always wins: thinking
stops at once, and comes back only after 1.2 s of silence.

| Jarvis | |
| --- | --- |
| Gyroscope | The two half-rings spin on their own axes; the core's facets turn |
| Clockwork | Shell layers click round in steps, like the wheels of a lock |
| Intake | Rings of light are drawn in through the shell to the core |
| Orbits | The swarm sorts into three orbits, each with a bright head |

| Ultron | |
| --- | --- |
| Vortex | The dust leaves the panels and circles him in a softly glowing, tilted ring, which panels tug as they pass |
| Recall | Half the strands send bits out to the panels, the other half fetch bits in to the core |
| Strands | More strands shoot out of the core, bow round, and take turns drawing back and firing again |
| Crown | The rose turns and draws in tight |
| Shuffle | Bricks hop in turn while a bar reads down each panel |
| Haste | All four panels keep hopping about the grid, never colliding; afterwards they carry on from where they stop |

From the page that hosts him (`holo` is exposed on `window`):

```js
holo.engine.think('jarvis', true);    // reasoning started; 'ultron', or null for both
holo.engine.thought('jarvis');        // once per chunk of reasoning streamed: one beat
holo.engine.think('jarvis', false);   // done
```

Without `thought()` calls they keep an irregular beat of their own. Nothing here
connects to a model yet: the assistant has to make these calls.

### Appearing

Both materialise when the viewer or widget opens, when the widget shows or
switches character, and on demand: the **Appear** button or `A` in the viewer,
`widget/holo appear` on the desktop. It follows the film.

- **Jarvis** (3.8 s): a streak of light and sparks, the two half-rings sweeping
  round with thin spokes to the middle, then the inside filling from the rim
  inwards, and last the core taking light with a flash.
- **Ultron** (4.6 s): filaments creep round the underside and up the trunk, the
  core flashes, the rose fades up with a flash of its own, the dust jets out in
  four streams to the corners of a pyramid, the cage's edges blink on one by
  one, and his strands push the panels out to their places.

**Leaving** is appearing run backwards, at the same pace, when the widget hides,
quits or changes character (the **Disappear** button or `D` in the viewer).
Ultron's core also swallows the trash round it, spiralling in, before it flashes
and goes out. Jarvis's swarm spirals down into his core, which stays lit while
everything else folds away and goes out last.

Offline renders are unaffected. `engine.appear('jarvis' | 'ultron')` plays it
from code.

### Seamless idle

Idle motion is a function of `c = t mod 12` with integer cycle
frequencies and the turn of both models repeats every 36 s, so frame 2160 is
identical to frame 0 in motion phase, except Ultron's panels and dust: they go
where chance and gravity take them and do not return to where they were. Speech
envelopes decay to zero, and grain is re-seeded per frame. The 36 s film is
built around the same loop. It opens and closes in silence, and the dialogue
is arranged so its envelope terms settle by 36 s.

---

## Rebuilding the films

Offline rendering drives `src/render.html` in Chromium over the DevTools
Protocol with hardware WebGL2, captures each frame as PNG, and pipes the frames
straight into ffmpeg. Because the per-frame audio features are precomputed
(`assets/audio-features-60fps.json`), the render is deterministic and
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
python3 tools/generate_audio.py     # builds assets/demo-audio.wav (+ .mp3), 36.0 s
python3 tools/analyze_audio.py      # writes assets/audio-features-60fps.json + work/audio_features.png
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

---

## Verification

```bash
node tools/check_jarvis.mjs     # Jarvis's geometry
node tools/check_roam.mjs       # Ultron's panels never collide or jump
```

---

## Project layout

```
index.html                         Live interface (UI shell + credit)
src/
  gl-core.js                       WebGL2 helpers, shaders, HDR targets, bloom, compositing, background
  emission.js                      Shared view rotation and Jarvis's band light shader
  detail.js                        Jarvis's circuit shell (static GPU geometry)
  jarvis.js                        Two 3D circuit bands, signal paths and voice pulse
  ultron.js                        Ultron's 3D geometry and shaders
  think.js                         Thinking state and beat for both
widget/                            The desktop widget (Electron) and its `holo` command
  engine.js                        HoloEngine: envelopes, camera, render passes, step()/snapshot()
  audio-live.js                    LiveFeatureExtractor (FFT/autocorrelation/flux) + AudioInput
  app.js                           Source switching, transport, meters, clean mode, shortcuts
  styles.css                       Interface styling
  render.html                      Offline render page (deterministic frame stepping, __grab)
tools/
  serve.mjs                        Range-capable static server for the live version
  generate_audio.py                36 s demo soundtrack synthesis
  analyze_audio.py                 Per-frame feature extraction (60 fps)
  render_video.mjs                 CDP → PNG → ffmpeg offline renderer
  verify.sh                        Deliverable verification (ffprobe, loop seam, frames, loudness)
  check_jarvis.mjs                 Two open bands and 720 rotated geometry samples
  preview_timeline.mjs             Real-timeline snapshot previews
  still.mjs                        Single still-frame renderer for presets
  cdp.mjs                          Minimal Chrome DevTools Protocol client
assets/
  jarvis.webp                      Grayscale emission map from the supplied recording
                                   (its left arm is clipped out in the shader)
  demo-audio.wav / demo-audio.mp3  36 s stereo soundtrack
  audio-features-60fps.json        2160 × [amp,bass,mid,high,pitch,onset,centroid]
install.sh                         Adds the `holo` command
README.md  CREDITS.txt             Documentation
```

---

## Technical notes

* **Engine**: raw WebGL2, no libraries. Geometry is generated into interleaved
  attribute buffers (ribbons are camera-facing triangle strips expanded in the
  vertex shader; points are instanced quads) and drawn additively into an HDR
  `RGBA16F` target. Bloom uses a 6-level downsample/upsample chain with a soft
  knee prefilter; the composite shader applies exposure, ACES, chromatic
  aberration, vignette, and grain.
* **Offline vs live parity**: offline, the engine steps with `dt = 1/60` and the
  precomputed feature row for frame `i`; live, it steps with the wall-clock
  `dt` and the output of `LiveFeatureExtractor` on an `AnalyserNode` buffer.
  Both paths use the demo playback time to route dialogue to the same speaker.
* **Reference motion** comes from a recording of the film (not included).
  The circuit detail at 8.36 s and open bands at 21–24 s informed Jarvis's
  geometry. Jarvis's light map holds 56 samples at 16 Hz. Ultron's shape comes from the lab shots between
  19 s and 54 s. It is modelled by eye from those frames, not captured from
  them.
* **Texture loading** requires a common origin for the page and its assets.
  The command-line render tools start a temporary loopback server while
  Chromium loads the stage.
* **No storage**: microphone and file audio are processed in memory only.
* **Fonts**: interface uses system font stacks; no web fonts are downloaded.

---

## Credits

Unofficial fan project. Jarvis and Ultron designs belong to Marvel / Disney. Details: [CREDITS.txt](CREDITS.txt).
