# Jarvis / Ultron — Voice-Reactive Neural Holograms

J.A.R.V.I.S. and Ultron desktop assistants who sometimes fight over trivia.

Two golden **Jarvis** half-rings (left) and a sprawling azure **Ultron**
lightning web (right) react in real time to voice, music, and sound. Built as a
dependency-free WebGL2 engine shared by the viewer and both films.

An unofficial fan project; see [CREDITS.txt](CREDITS.txt).

## Two versions

| Folder | What it is | Start here |
| --- | --- | --- |
| [`web/`](web) | The page, with both holograms, on a computer or a phone. Upload this folder to host it. | [web/README.md](web/README.md) |
| [`desktop/`](desktop) | The widget: one of them in the corner of your screen, moving to the sound you pick. | [desktop/README.md](desktop/README.md) |
| [`tools/`](tools) | Film rendering and checks, for development. | [tools/README.md](tools/README.md) |

There is one copy of the hologram code, in `web/src/`. The widget and the tools
draw with it too, so a change there changes all of them.

## How the characters respond

**The spectrum.** Jarvis's spurs and Ultron's dust are a visualiser. The sound is
split into 32 bands evenly spaced by pitch, 40 Hz to 12 kHz, and each direction
on screen has one: bass at the bottom, treble at the top, the same on both
sides. Toward his outline they jump out in bars as far as their band is loud,
quickly, and fall back a little slower. In silence there is nothing of it.

Both characters also read the same seven live features — **amplitude, bass, mid,
high, pitch, onset (transient), spectral centroid** — extracted from the audio
stream in `web/src/audio-live.js` with a 2048-sample FFT at the AudioContext sample
rate. The extractor mirrors the offline analyzer (`tools/analyze_audio.py`):
band RMS with noise gates, autocorrelation f0 blended with spectral centroid,
and a normalised spectral-flux onset detector. The engine (`web/src/engine.js`)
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
  To sound, the spurs and many more bars, unseen in silence, show the spectrum.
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
| 11 | Spurs | little spikes off the outer edge, which show the spectrum of what is heard |
| H | Haze | the faint soft glow under it all, from the recording |

"Shell" means layers 5 to 9 together.

**Layer board:** in the viewer, press `L` or the Layers button for a switch per
layer of each character, with All and None, and for each thinking effect.
Switches reset on reload.

### Ultron — azure neural construction

* One hue for every part of him; only brightness tells the parts apart. It is
  the `HUE` line near the top of `web/src/ultron.js`.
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
* To sound, the dust shows the spectrum, shooting out in bars round his outline.
* The rose swells on the beat: it follows how the sound rises and falls, the
  bass most of all, not how loud it is. Nothing else changes size with loudness.
  While Ultron speaks the currents quicken.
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
`holo appear` on the desktop. It follows the film.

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

## Credits

Unofficial fan project. Jarvis and Ultron designs belong to Marvel / Disney. Details: [CREDITS.txt](CREDITS.txt).
