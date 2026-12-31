/* ============================================================================
   engine.js — HoloEngine: WebGL2 scene, HDR bloom, camera, audio envelopes.
   Requires gl-core.js, emission.js, detail.js, jarvis.js, ultron.js.
   ========================================================================== */
(function (global) {
  'use strict';
  const G = global.HoloGL;
  const {
    TAU, LOOP_SECONDS, clamp, clamp01, lerp, smoothstep,
    SHADERS, makeProgram, makeTarget, RibbonBatch, PointBatch,
  } = G;

  // Speaker changes fall in the gaps between the lines in generate_audio.py.
  const DEMO_TURNS = [
    [2.4, 10.1, 'jarvis'],
    [11.7, 15.4, 'ultron'],
    [16.7, 20.7, 'jarvis'],
    [22.1, 25.3, 'ultron'],
    [26.3, 28.1, 'jarvis'],
    [29.5, 34.0, 'ultron'],
  ];

  const TURN_SECONDS = 36;
  // One of them alone, for the desktop: the side of the square of stage it takes.
  const SOLO = { jarvis: 800, ultron: 1110 };
  class HoloEngine {
    constructor(canvas, opts) {
      opts = opts || {};
      this.canvas = canvas;
      const gl = canvas.getContext('webgl2', {
        alpha: !!opts.solo, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
        // Stills are read back from the full picture; the widget spares the copy.
        preserveDrawingBuffer: !opts.solo, powerPreference: 'high-performance',
      });
      if (!gl) throw new Error('WebGL2 is required for the hologram renderer.');
      this.gl = gl;
      // The canvas in pixels, and the stage in the units the models are drawn in.
      this.pw = this.W = canvas.width;
      this.ph = this.H = canvas.height;

      const floatExt = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
      this.hdr = !!floatExt;
      const internalFormat = this.hdr ? gl.RGBA16F : gl.RGBA8;
      const type = this.hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;

      // --- fullscreen triangle ------------------------------------------------
      this.fsVao = gl.createVertexArray();

      // --- programs -----------------------------------------------------------
      this.pBg = makeProgram(gl, SHADERS.BG_FS, null, ['uRes', 'uT', 'uShift', 'uAudio']);
      this.pRibbon = makeProgram(gl, SHADERS.RIBBON_FS, SHADERS.RIBBON_VS, ['uRes', 'uCam']);
      this.pPoint = makeProgram(gl, SHADERS.POINT_FS, SHADERS.POINT_VS, ['uRes', 'uCam', 'uPx']);
      this.pPrefilter = makeProgram(gl, SHADERS.PREFILTER_FS, null, ['uTex', 'uTexel', 'uThreshold', 'uKnee']);
      this.pDown = makeProgram(gl, SHADERS.DOWN_FS, null, ['uTex', 'uTexel']);
      this.pUp = makeProgram(gl, SHADERS.UP_FS, null, ['uTex', 'uTexel', 'uWeight']);
      this.pComposite = makeProgram(gl, SHADERS.COMPOSITE_FS, null, [
        'uScene', 'uBloom', 'uRes', 'uExposure', 'uBloomStrength', 'uCA', 'uFlash',
        'uGrain', 'uSeed', 'uWarmFlash', 'uFlashColor', 'uClear',
      ]);

      // --- render targets -----------------------------------------------------
      this.format = [internalFormat, gl.RGBA, type];
      this._targets();

      // --- geometry batches ---------------------------------------------------
      this.ribbons = new RibbonBatch(gl, opts.maxSegments || 30000);
      this.points = new PointBatch(gl, opts.maxPoints || 8000);

      this.emission = new global.EmissionPass(gl);

      this.jarvisBursts = new global.Bursts(0x52494e47, { attack: 0.09, hold: 0.22, release: 0.28, gap: 0.17 });
      this.ultronSwell = 0;
      // Ultron's strands: how far they are out, and a clock that runs while he
      // speaks, faster the louder, each step of which sends them somewhere new.
      this.weave = { out: 0, clock: 0, pending: 0, quiet: 9, snaps: [], rest: 0, snapped: 0 };
      this.ultronPitch = 0.6;          // of his voice; kept while he draws breath

      // How deep in thought each of them is.
      this.mind = { jarvis: new global.HoloMind.Mind('jarvis', 0x4d494e44), ultron: new global.HoloMind.Mind('ultron', 0x55544e4b) };

      // --- procedural character seeds ----------------------------------------
      global.HoloJarvis.build(this);
      global.HoloUltron.build(this);
      this.detail = new global.HoloDetail.DetailPass(gl, this.J.detail);
      this.ultron = new global.HoloUltron.Pass(gl, this.U);

      // --- audio envelope state ----------------------------------------------
      this.slowAmp = 0; this.slowBass = 0; this.slowMid = 0; this.slowHigh = 0;
      this.fastAmp = 0; this.fastBass = 0; this.fastMid = 0; this.fastHigh = 0;
      this.pitch = 0; this.centroid = 0;
      this.jarvisVoice = 0; this.jarvisOnset = 0; this.onset = 0; this.onsetSmooth = 0;
      this.surge = 0; this.overexp = 0; this.energy = 0.10;

      // Seconds since each began to appear; null once he is simply there.
      // what each is showing of the spectrum, lowest band first
      this.spectrum = { jarvis: new Float32Array(32), ultron: new Float32Array(32) };
      this.rose = 0;                    // how far Ultron's rose has swelled, 0..1
      this.roseRange = [1, 0];          // the quietest and loudest the sound has been lately
      this.arrival = { jarvis: null, ultron: null };
      this.leaving = { jarvis: false, ultron: false };     // then it runs backwards, to 0

      this.tAbs = 0;
      this.dt = 1 / 60;
      this.stats = { ribbons: 0, points: 0 };
      this.solo = null;
      if (opts.solo) this.setSolo(opts.solo);

      // neutral camera setup before the first frame
      this.gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.gl.viewport(0, 0, this.pw, this.ph);
    }

    _targets() {
      const gl = this.gl;
      for (const old of this.scene ? [this.scene, ...this.bloom] : []) {
        gl.deleteFramebuffer(old.fbo);
        gl.deleteTexture(old.tex);
      }
      this.scene = makeTarget(gl, this.pw, this.ph, ...this.format);
      this.bloom = [];
      let bw = Math.floor(this.pw / 2), bh = Math.floor(this.ph / 2);
      for (let i = 0; i < 6; i++) {
        this.bloom.push(makeTarget(gl, bw, bh, ...this.format));
        bw = Math.max(2, Math.floor(bw / 2));
        bh = Math.max(2, Math.floor(bh / 2));
      }
    }

    /** Alone: one pixel to each unit of the stage, as the viewer draws him. */
    fit() {
      if (this.pw === this.W && this.ph === this.H) return;
      this.canvas.width = this.pw = this.W;
      this.canvas.height = this.ph = this.H;
      this._targets();
    }

    /** The whole stage, cut to a screen w by h: side by side where it is wide,
     *  cornerwise where it is nearly square, one above the other where it is
     *  tall, and trimmed close where it is small and wide.  Always one pixel to
     *  each unit, so they look the same in every shape.  The wide stage is the
     *  films'; the others reach to the edges of the screen. */
    arrange(w, h, tight) {
      if (this.solo || !(w > 0 && h > 0)) return;
      const shape = w/h < 0.8 ? 'tall' : w/h < 1.1 ? 'square' : tight ? 'tight' : 'wide';
      let [W, H] = { tall: [960, 1500], square: [1260, 1260], tight: [1600, 900], wide: [1920, 1080] }[shape];
      if (shape !== 'wide') {
        // Grow whichever side the screen has to spare, in steps.
        if (w/h > W/H) W = Math.round(H*w/h/20)*20;
        else H = Math.round(Math.min(shape === 'tall' ? 2200 : 1.3*H, W*h/w)/20)*20;
      }
      const at = (x, y) => [W/2 + x, H/2 + y];
      [this.J.x, this.J.y] = { tall: at(0, -460), square: at(-310, -300), tight: at(-420, -20), wide: [532, 545] }[shape];
      [this.U.x, this.U.y] = { tall: at(0, 280), square: at(190, 190), tight: at(310, -20), wide: [1342, 545] }[shape];
      if (W === this.W && H === this.H) return;
      this.canvas.width = this.pw = this.W = W;
      this.canvas.height = this.ph = this.H = H;
      this._targets();
    }

    /** Draw only 'jarvis' or 'ultron', filling a square canvas. */
    setSolo(who) {
      this.solo = who;
      this.W = this.H = SOLO[who];
      const model = who === 'jarvis' ? this.J : this.U;
      model.x = model.y = SOLO[who]/2;
    }

    _approach(cur, target, dt, tau) {
      return cur + (target - cur) * (1 - Math.exp(-dt / tau));
    }

    /** Smooth raw audio features into the two characters' distinct responses. */
    static demoSpeakerAt(seconds) {
      return DEMO_TURNS.find(([from, to]) => seconds >= from && seconds < to)?.[2] ?? null;
    }

    _updateAudio(dt, raw, speaker) {
      raw = raw || {};
      if (Array.isArray(raw)) {
        raw = { amp: raw[0], bass: raw[1], mid: raw[2], high: raw[3], pitch: raw[4], onset: raw[5], centroid: raw[6] };
      }
      const a0 = clamp01(+raw.amp || 0);
      const b0 = clamp01(+raw.bass || 0);
      const m0 = clamp01(+raw.mid || 0);
      const h0 = clamp01(+raw.high || 0);
      const p0 = clamp01(+raw.pitch || 0);
      const rCent = clamp01(+raw.centroid || 0);
      const rOnset = clamp01(+raw.onset || 0);
      // Soft noise floor: the ambient music bed sits around amp 0.25 and must
      // not read as "voice".  Real speech (amp >= 0.6) passes through nearly intact.
      const rAmp = smoothstep(0.16, 0.92, a0);
      const rBass = smoothstep(0.10, 0.90, b0);
      const rMid = smoothstep(0.10, 0.90, m0);
      const rHigh = smoothstep(0.08, 0.90, h0);
      const voiceGate = smoothstep(0.03, 0.32, rAmp);
      const rPitch = clamp01(p0 * (0.08 + 0.92 * voiceGate));

      const jarvis = Number(speaker === undefined || speaker === 'jarvis');
      const ultron = Number(speaker === undefined || speaker === 'ultron');

      // Jarvis: slow, smooth, organic
      // Independent, syllable-rate pulse inside the slower rotating shell.
      const level = jarvis * (0.76 * rAmp + 0.24 * rMid);
      this.jarvisVoice = this._approach(this.jarvisVoice, level, dt, level > this.jarvisVoice ? 0.045 : 0.14);
      this.slowAmp = this._approach(this.slowAmp, rAmp * jarvis, dt, 0.38);
      this.slowBass = this._approach(this.slowBass, rBass * jarvis, dt, 0.52);
      this.slowMid = this._approach(this.slowMid, rMid * jarvis, dt, 0.30);
      this.slowHigh = this._approach(this.slowHigh, rHigh * jarvis, dt, 0.28);
      this.pitch = this._approach(this.pitch, rPitch * jarvis, dt, 0.22);
      // The visualiser: each band leaps to what is heard and falls back quickly.
      // Features without a spectrum (precomputed films) give it three broad bands.
      for (const [name, speaks] of [['jarvis', jarvis], ['ultron', ultron]]) {
        const shown = this.spectrum[name];
        for (let i = 0; i < shown.length; i++) {
          const heard = speaks*clamp01(raw.bands ? raw.bands[i] : i < 10 ? b0 : i < 23 ? m0 : h0);
          shown[i] = this._approach(shown[i], heard, dt, heard > shown[i] ? 0.015 : 0.13);
        }
      }
      this.centroid = this._approach(this.centroid, rCent * ultron, dt, 0.24);

      // Ultron: fast attack, twitchy release
      this.fastAmp = this._approach(this.fastAmp, rAmp * ultron, dt, 0.045);
      this.fastBass = this._approach(this.fastBass, rBass * ultron, dt, 0.09);
      this.fastMid = this._approach(this.fastMid, rMid * ultron, dt, 0.055);
      this.fastHigh = this._approach(this.fastHigh, rHigh * ultron, dt, 0.060);

      // onset impulse (speech / sound events)
      this.jarvisOnset = this._approach(
        this.jarvisOnset, rOnset * jarvis, dt, rOnset * jarvis > this.jarvisOnset ? 0.055 : 0.28
      );
      this.onset = Math.max(this.onset * Math.exp(-dt / 0.12), rOnset * ultron * voiceGate);
      const oTau = this.onset > this.onsetSmooth ? 0.045 : 0.32;
      this.onsetSmooth = this._approach(this.onsetSmooth, this.onset, dt, oTau);

      const sTarget = clamp(
        0.65 * this.fastAmp + 0.26 * this.fastHigh * this.fastAmp +
        0.12 * this.onset + 0.07 * this.fastBass, 0, 1.0
      );
      this.surge = this._approach(this.surge, sTarget, dt, sTarget > this.surge ? 0.035 : 0.16);
      const oTarget = 0.28 * smoothstep(0.35, 1, this.surge);
      this.overexp = this._approach(this.overexp, oTarget, dt, oTarget > this.overexp ? 0.025 : 0.13);

      this.jarvisBursts.update(dt, this.jarvisVoice);
      const swell = rAmp * ultron;
      this.ultronSwell = this._approach(this.ultronSwell, swell, dt, swell > this.ultronSwell ? 0.09 : 0.32);

      // The rose pumps with the rise and fall of the sound, the bass most of all,
      // whatever its loudness: it is measured against how it has lately been, so
      // that music, loud from end to end, does not hold it open.
      const beat = 0.4*a0 + 0.6*b0, there = ultron*smoothstep(0.05, 0.3, a0), range = this.roseRange;
      if (there > 0) {
        range[0] = Math.min(beat, range[0] + 0.15*dt);
        range[1] = Math.max(beat, range[1] - 0.15*dt);
      }
      const span = Math.max(range[1] - range[0], 0.25);
      const open = there*Math.pow(clamp01((beat - (range[1] - span))/span), 1.5);
      this.rose = this._approach(this.rose, open, dt, open > this.rose ? 0.035 : 0.16);

      const weave = this.weave;
      const out = smoothstep(0.02, 0.50, swell);
      weave.out = this._approach(weave.out, out, dt, out > weave.out ? 0.11 : 0.75);
      // A new thing said (after a real silence) lays them all out afresh.
      if (swell > 0.12) {
        if (weave.quiet > 0.45) weave.pending += 1;
        weave.quiet = 0;
      } else weave.quiet += dt;
      const fresh = weave.pending*(1 - Math.exp(-dt/0.18));
      weave.pending -= fresh;
      weave.clock += fresh + dt*3.2*Math.pow(this.ultronSwell, 1.6);
      if (ultron && rAmp > 0.25) this.ultronPitch = this._approach(this.ultronPitch, clamp01(p0), dt, 0.09);
      // Temper: a hard loud syllable snaps a few strands loose.
      for (const snap of weave.snaps) snap.age += dt;
      weave.snaps = weave.snaps.filter(snap => snap.age < 0.9);
      weave.rest -= dt;
      if (ultron && rOnset > 0.35 && rAmp > 0.6 && weave.rest <= 0) {
        weave.snaps.push({ age: 0, seed: ++weave.snapped });
        weave.rest = 0.55;
      }

      this.mind.jarvis.update(dt, this.jarvisVoice > 0.10);
      this.mind.ultron.update(dt, this.ultronSwell > 0.10);
      const lasts = { jarvis: global.HoloJarvis.ARRIVES, ultron: global.HoloUltron.ARRIVES };
      for (const name of Object.keys(lasts)) {
        if (this.arrival[name] === null) continue;
        if (this.leaving[name]) this.arrival[name] = Math.max(0, this.arrival[name] - dt);
        else if ((this.arrival[name] += dt) >= lasts[name]) this.arrival[name] = null;
      }
      // His panels: now and then one plunges and comes up elsewhere; thinking, all roam.
      if (this.ultron) {
        const mind = this.mind.ultron;
        this.ultron.roam.step(this, dt, mind.w.haste > 0.5, mind.on || mind.level > 0.01);
      }

      this.energy = clamp(
        0.10 + 0.43 * this.fastAmp + 0.17 * this.fastHigh + 0.25 * this.onset + 0.27 * this.surge, 0, 1.22
      );
    }

    /** Have 'jarvis', 'ultron' or (neither) both appear from nothing. */
    appear(who) {
      for (const name of who ? [who] : ['jarvis', 'ultron']) {
        // Caught on his way out, he turns round where he is.
        if (!(this.leaving[name] && this.arrival[name] > 0)) {
          this.arrival[name] = 0;
          if (name === 'ultron' && this.ultron) this.ultron.roam.reset();
        }
        this.leaving[name] = false;
      }
    }

    /** The same backwards: he goes, and stays gone until he is told to appear. */
    disappear(who) {
      const lasts = { jarvis: global.HoloJarvis.ARRIVES, ultron: global.HoloUltron.ARRIVES };
      for (const name of who ? [who] : ['jarvis', 'ultron']) {
        this.arrival[name] ??= lasts[name];
        this.leaving[name] = true;
      }
    }

    gone(who) { return this.leaving[who] && this.arrival[who] === 0; }

    /** For the assistant: 'jarvis', 'ultron' or neither for both. */
    think(who, on = true) {
      for (const name of who ? [who] : ['jarvis', 'ultron']) this.mind[name].on = !!on;
    }

    /** A chunk of reasoning arrived; each one makes a beat in the animation. */
    thought(who, strength) {
      for (const name of who ? [who] : ['jarvis', 'ultron']) this.mind[name].thought(strength);
    }

    /**
     * Advance one frame.
     * @param {number} dt seconds since previous frame (fixed 1/fps for offline render)
     * @param {object} raw raw audio features 0..1 {amp,bass,mid,high,pitch,onset,centroid}
     * @param {number} [absTime] absolute time in seconds (offline); omit for live clock
     * @param {'jarvis'|'ultron'|null} [speaker] Known demo speaker, or null during a gap.
     *        Omit when the source has no speaker cues.
     */
    step(dt, raw, absTime, speaker) {
      dt = clamp(+dt || 1 / 60, 0, 0.1);
      this.dt = dt;
      if (absTime !== undefined) this.tAbs = absTime;
      else this.tAbs += dt;
      this._updateAudio(dt, raw, speaker);
      this.render();
    }

    _drawFS() {
      const gl = this.gl;
      gl.bindVertexArray(this.fsVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    _runBloom() {
      const gl = this.gl;
      // bright pass + downsample to half-res
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloom[0].fbo);
      gl.viewport(0, 0, this.bloom[0].w, this.bloom[0].h);
      gl.useProgram(this.pPrefilter.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.scene.tex);
      gl.uniform1i(this.pPrefilter.u.uTex, 0);
      gl.uniform2f(this.pPrefilter.u.uTexel, 1 / this.pw, 1 / this.ph);
      gl.uniform1f(this.pPrefilter.u.uThreshold, 0.95);
      gl.uniform1f(this.pPrefilter.u.uKnee, 0.50);
      this._drawFS();

      // downsample chain
      gl.useProgram(this.pDown.program);
      gl.uniform1i(this.pDown.u.uTex, 0);
      for (let i = 1; i < this.bloom.length; i++) {
        const src = this.bloom[i - 1], dst = this.bloom[i];
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
        gl.viewport(0, 0, dst.w, dst.h);
        gl.bindTexture(gl.TEXTURE_2D, src.tex);
        gl.uniform2f(this.pDown.u.uTexel, 1 / src.w, 1 / src.h);
        this._drawFS();
      }

      // progressive upsample + additive combine
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(this.pUp.program);
      gl.uniform1i(this.pUp.u.uTex, 0);
      gl.uniform1f(this.pUp.u.uWeight, 0.60);
      for (let i = this.bloom.length - 2; i >= 0; i--) {
        const src = this.bloom[i + 1], dst = this.bloom[i];
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
        gl.viewport(0, 0, dst.w, dst.h);
        gl.bindTexture(gl.TEXTURE_2D, src.tex);
        gl.uniform2f(this.pUp.u.uTexel, 1 / src.w, 1 / src.h);
        this._drawFS();
      }
      gl.disable(gl.BLEND);
    }

    _composite(cam) {
      const gl = this.gl;
      const p = this.pComposite;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.pw, this.ph);
      gl.disable(gl.BLEND);
      gl.useProgram(p.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.scene.tex);
      gl.uniform1i(p.u.uScene, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.bloom[0].tex);
      gl.uniform1i(p.u.uBloom, 1);
      gl.uniform2f(p.u.uRes, this.W, this.H);
      gl.uniform1f(p.u.uExposure, cam.exposure);
      gl.uniform1f(p.u.uBloomStrength, cam.bloom);
      gl.uniform1f(p.u.uCA, this.solo ? 0 : cam.ca);
      gl.uniform1f(p.u.uClear, this.solo ? 1 : 0);
      gl.uniform1f(p.u.uFlash, cam.flash);
      gl.uniform1f(p.u.uWarmFlash, cam.warmFlash);
      gl.uniform1f(p.u.uGrain, 0.021);
      gl.uniform1f(p.u.uSeed, this.tAbs);
      gl.uniform3f(p.u.uFlashColor, 0.22, 0.65, 1.0);
      this._drawFS();
      gl.activeTexture(gl.TEXTURE0);
    }

    render() {
      const gl = this.gl;
      const W = this.W, H = this.H;
      const tAbs = this.tAbs;
      const c = ((tAbs % LOOP_SECONDS) + LOOP_SECONDS) % LOOP_SECONDS;

      // Studio camera drifts with the idle loop. Dialogue animates the models.
      const twist = TAU * c / LOOP_SECONDS;
      const zoom = 1 + 0.005 * Math.sin(twist * 2);
      const driftX = 3.0 * Math.sin(twist + 0.4);
      const driftY = 2.2 * Math.cos(twist * 2 + 0.8);
      const cam = {
        ca: 0.00034,
        exposure: 0.98,
        bloom: 0.76 + 0.06 * this.slowAmp + 0.10 * this.overexp,
        flash: 0,
        warmFlash: 0,
      };
      this.cam = cam;

      // --- scene pass ----------------------------------------------------------
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.fbo);
      gl.viewport(0, 0, this.pw, this.ph);
      gl.disable(gl.BLEND);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);

      if (!this.solo) {
      gl.useProgram(this.pBg.program);
      gl.uniform2f(this.pBg.u.uRes, W, H);
      gl.uniform1f(this.pBg.u.uT, c);
      gl.uniform2f(this.pBg.u.uShift, driftX, driftY);
      gl.uniform4f(this.pBg.u.uAudio, this.slowAmp, this.fastHigh, this.surge, this.overexp);
      this._drawFS();
      }

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      this.ribbons.reset();
      this.points.reset();
      // Both turn slowly, one full turn in the length of the film.
      const turntable = TAU * (tAbs % TURN_SECONDS) / TURN_SECONDS;
      this.J.view.spin(turntable);
      this.U.view.spin(turntable);
      const jarvis = this.solo !== 'ultron', ultron = this.solo !== 'jarvis';
      if (jarvis) global.HoloJarvis.draw(this, c, this.ribbons, this.points);
      if (ultron) global.HoloUltron.draw(this, c, this.ribbons, this.points);

      // Alone, he holds still in the middle of his window.
      const camVec = this.solo ? [0, 0, 1, 0] : [driftX, driftY, zoom, 0];
      if (jarvis) {
        this.emission.draw(this, twist, camVec);
        this.detail.draw(this, twist, camVec);
      }
      if (ultron) this.ultron.draw(this, twist, camVec);
      gl.useProgram(this.pRibbon.program);
      gl.uniform2f(this.pRibbon.u.uRes, W, H);
      gl.uniform4f(this.pRibbon.u.uCam, camVec[0], camVec[1], camVec[2], camVec[3]);
      this.ribbons.draw();

      gl.useProgram(this.pPoint.program);
      gl.uniform2f(this.pPoint.u.uRes, W, H);
      gl.uniform1f(this.pPoint.u.uPx, this.pw / W);
      gl.uniform4f(this.pPoint.u.uCam, camVec[0], camVec[1], camVec[2], camVec[3]);
      this.points.draw();
      gl.disable(gl.BLEND);
      this.stats.ribbons = this.ribbons.count;
      this.stats.points = this.points.count;

      // --- post -----------------------------------------------------------------
      this._runBloom();
      this._composite(cam);
    }

    /** Snapshot the current canvas as PNG/JPEG data URL (used by the offline renderer). */
    snapshot(type, quality) {
      return this.canvas.toDataURL(type || 'image/png', quality);
    }
  }

  HoloEngine.SOLO = SOLO;
  global.HoloEngine = HoloEngine;
})(window);
