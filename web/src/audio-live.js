/* ============================================================================
   audio-live.js — real-time audio feature extraction for the live demo.

   Mirrors tools/analyze_audio.py:
     amp     broadband RMS level, soft noise gate
     bass    / mid / high   band RMS levels (35-220 / 220-2000 / 2000-8000 Hz)
     pitch   autocorrelation f0 blended with spectral centroid
     onset   spectral flux transient detector
     centroid normalised spectral centroid

   All DSP is local (no network, no recording).  The extractor accepts raw
   time-domain windows so the same code can also be tested offline against the
   precomputed feature track.
   ========================================================================== */
(function (global) {
  'use strict';

  const TWO_PI = Math.PI * 2;
  // The spectrum as a visualiser shows it: bands spaced evenly by pitch.
  const BANDS = 32, LOWEST = 40, HIGHEST = 12000;

  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function smoothstep(a, b, x) {
    let t = (x - a) / (b - a);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return t * t * (3 - 2 * t);
  }
  function zeroFeatures() {
    return { amp: 0, bass: 0, mid: 0, high: 0, pitch: 0, onset: 0, centroid: 0 };
  }

  class LiveFeatureExtractor {
    constructor(sampleRate, fftSize) {
      this.sr = sampleRate || 48000;
      this.N = fftSize || 2048;
      const N = this.N;
      const sr = this.sr;
      this.half = N >>> 1;
      this.binHz = sr / N;

      // Hanning window (same as numpy.hanning)
      this.window = new Float32Array(N);
      let wsum = 0;
      for (let i = 0; i < N; i++) {
        const w = 0.5 - 0.5 * Math.cos((TWO_PI * i) / (N - 1));
        this.window[i] = w;
        wsum += w * w;
      }
      this.wsum = wsum;

      // FFT scratch + bit reversal
      this.re = new Float32Array(N);
      this.im = new Float32Array(N);
      this.rev = new Uint16Array(N);
      let bits = 0;
      while ((1 << bits) < N) bits++;
      for (let i = 0; i < N; i++) {
        let r = 0;
        for (let b = 0; b < bits; b++) r = (r << 1) | ((i >> b) & 1);
        this.rev[i] = r;
      }
      // twiddle tables per stage
      this.twRe = [];
      this.twIm = [];
      for (let len = 2; len <= N; len <<= 1) {
        const h = len >>> 1;
        const wr = new Float32Array(h), wi = new Float32Array(h);
        for (let j = 0; j < h; j++) {
          const ang = (-TWO_PI * j) / len;
          wr[j] = Math.cos(ang);
          wi[j] = Math.sin(ang);
        }
        this.twRe.push(wr);
        this.twIm.push(wi);
      }

      // frequency bin ranges (inclusive indices into rfft output 0..N/2)
      const bin = (f) => clamp(Math.round(f / this.binHz), 0, this.half);
      this.rBass = [bin(35), bin(220) - 1];
      this.rMid = [bin(220), bin(2000) - 1];
      this.rHigh = [bin(2000), bin(8000) - 1];
      this.rAll = [bin(35), bin(9000)];
      this.rCent = [bin(50), bin(8000)];
      this.rFlux = [bin(40), bin(8000)];

      const nFlux = this.rFlux[1] - this.rFlux[0] + 1;
      this.prevLog = new Float32Array(nFlux);
      this.hasPrev = false;
      this.LAG_LO = Math.max(2, Math.floor(sr / 300));
      this.LAG_HI = Math.min(N - 2, Math.ceil(sr / 70));
      this.acScale = 1 / (Math.sqrt(wsum) * 0.05 + 1e-9);

      // adaptive flux normaliser (approximates the p99 scaling used offline)
      this.fluxScale = 0.735;
      this.fixedFluxScale = 0; // if > 0, disable adaptation (used for parity tests)
      this.timeCopy = new Float32Array(N);
      // where each band begins and ends, in (fractional) FFT bins
      this.edges = Float64Array.from({ length: BANDS + 1 }, (_, i) =>
        Math.min(this.half - 1, LOWEST * Math.pow(HIGHEST / LOWEST, i / BANDS) / this.binHz));
      this.loudest = -30;                  // the strongest band lately, dB
    }

    /** 0..1 for each band, from the spectrum just transformed. */
    _bands(rms, total) {
      const re = this.re, im = this.im;
      const P = (k) => re[k] * re[k] + im[k] * im[k];
      const out = new Float32Array(BANDS);
      let top = this.loudest - 0.12;       // falls away slowly after a loud moment
      for (let i = 0; i < BANDS; i++) {
        const lo = this.edges[i], hi = this.edges[i + 1], mid = 0.5 * (lo + hi);
        let sum = 0;
        if (hi - lo < 1) {                 // narrower than a bin: read between two
          const k = Math.floor(mid);
          sum = (P(k) + (P(k + 1) - P(k)) * (mid - k)) * (hi - lo);
        } else {
          for (let k = Math.floor(lo); k < hi; k++) sum += P(k) * (Math.min(hi, k + 1) - Math.max(lo, k));
        }
        // a little lift towards the treble, where music carries less
        out[i] = 20 * Math.log10(rms * Math.sqrt(sum / total) + 1e-9) + 2 * Math.log2(mid * this.binHz / 500);
        top = Math.max(top, out[i]);
      }
      this.loudest = Math.max(-30, top);
      for (let i = 0; i < BANDS; i++) {
        const level = clamp01((out[i] - this.loudest + 30) / 30) * smoothstep(-66, -56, out[i]);
        out[i] = Math.pow(level, 1.5);
      }
      return out;
    }

    _fft() {
      const N = this.N, re = this.re, im = this.im, rev = this.rev;
      for (let i = 0; i < N; i++) {
        const j = rev[i];
        if (j > i) {
          const tr = re[i]; re[i] = re[j]; re[j] = tr;
          const ti = im[i]; im[i] = im[j]; im[j] = ti;
        }
      }
      let stage = 0;
      for (let len = 2; len <= N; len <<= 1) {
        const half = len >>> 1;
        const wr = this.twRe[stage], wi = this.twIm[stage];
        for (let base = 0; base < N; base += len) {
          for (let j = 0; j < half; j++) {
            const a = base + j, b = a + half;
            const xr = re[b] * wr[j] - im[b] * wi[j];
            const xi = re[b] * wi[j] + im[b] * wr[j];
            re[b] = re[a] - xr;
            im[b] = im[a] - xi;
            re[a] += xr;
            im[a] += xi;
          }
        }
        stage++;
      }
    }

    /** Analyze one window of N raw samples (Float32Array, oldest → newest). */
    process(timeDomain) {
      const N = this.N, half = this.half, win = this.window;
      const seg = this.timeCopy;
      for (let i = 0; i < N; i++) seg[i] = timeDomain[i] || 0;

      // windowed spectrum
      let mean = 0;
      for (let i = 0; i < N; i++) mean += seg[i];
      mean /= N;
      let e0 = 0;
      const re = this.re, im = this.im;
      for (let i = 0; i < N; i++) {
        const xw = seg[i] * win[i];
        re[i] = xw;
        im[i] = 0;
      }
      // rms of the windowed frame (computed before FFT mutates re)
      let rmsNum = 0;
      for (let i = 0; i < N; i++) { const xw = seg[i] * win[i]; rmsNum += xw * xw; }
      const rms = Math.sqrt(rmsNum / this.wsum + 1e-15);
      const db = 20 * Math.log10(rms + 1e-9);

      this._fft();
      const P = (k) => re[k] * re[k] + im[k] * im[k];

      let etot = 0;
      for (let k = this.rAll[0]; k <= this.rAll[1]; k++) etot += P(k);
      etot += 1e-18;
      const bandDb = (r) => {
        let e = 0;
        for (let k = r[0]; k <= r[1]; k++) e += P(k);
        const share = e / etot;
        return 20 * Math.log10(rms * Math.sqrt(share) + 1e-9);
      };
      const bassDb = bandDb(this.rBass);
      const midDb = bandDb(this.rMid);
      const highDb = bandDb(this.rHigh);

      // spectral centroid
      let cNum = 0, cDen = 0;
      for (let k = this.rCent[0]; k <= this.rCent[1]; k++) {
        const mag = Math.sqrt(P(k));
        cNum += k * this.binHz * mag;
        cDen += mag;
      }
      const centroid = cNum / (cDen + 1e-12);

      // spectral flux on compressed log magnitudes
      const f0 = this.rFlux[0], f1 = this.rFlux[1];
      const nF = f1 - f0 + 1;
      let flux = 0;
      if (this.hasPrev) {
        for (let k = f0; k <= f1; k++) {
          const lm = Math.log1p(9 * Math.sqrt(P(k)) * this.acScale);
          const d = lm - this.prevLog[k - f0];
          if (d > 0) flux += d;
        }
        flux /= nF;
      }
      for (let k = f0; k <= f1; k++) {
        this.prevLog[k - f0] = Math.log1p(9 * Math.sqrt(P(k)) * this.acScale);
      }
      this.hasPrev = true;

      // autocorrelation pitch via direct correlation of the windowed frame
      let s0 = 0;
      const s = this.timeCopy; // reuse buffer for (seg - mean) * window
      for (let i = 0; i < N; i++) { s[i] = (seg[i] - mean) * win[i]; s0 += s[i] * s[i]; }
      let bestLag = this.LAG_LO, bestPeak = 0;
      for (let lag = this.LAG_LO; lag <= this.LAG_HI; lag++) {
        let sum = 0;
        const lim = N - lag;
        for (let i = 0; i < lim; i++) sum += s[i] * s[i + lag];
        const ac = sum / (s0 + 1e-12);
        if (ac > bestPeak) { bestPeak = ac; bestLag = lag; }
      }
      const f0Hz = bestPeak > 0.34 ? this.sr / bestLag : 0;
      const conf = Math.max(0, bestPeak);

      // ---- mappings (must match tools/analyze_audio.py) ----------------------
      const rawAmp = clamp01((db + 46.0) / 36.0) * smoothstep(-52.0, -42.0, db);
      const rawBass = clamp01((bassDb + 34.0) / 26.0) * smoothstep(-54.0, -45.0, bassDb);
      const rawMid = clamp01((midDb + 46.0) / 34.0) * smoothstep(-54.0, -45.0, midDb);
      const rawHigh = clamp01((highDb + 42.0) / 24.0) * smoothstep(-60.0, -48.0, highDb);
      const centroidN = clamp01(Math.log2(Math.max(centroid, 120.0) / 250.0) / Math.log2(3000.0 / 250.0));
      const f0N = clamp01(Math.log2(Math.max(f0Hz, 70.0) / 70.0) / Math.log2(300.0 / 70.0));
      const voiced = conf > 0.36 && f0Hz > 0 && rawAmp > 0.03;
      const rawPitch = clamp01(voiced ? 0.50 * f0N + 0.50 * centroidN : 0.78 * centroidN + 0.08 * rawAmp);

      let fscale;
      if (this.fixedFluxScale > 0) {
        fscale = this.fixedFluxScale;
      } else {
        if (flux > this.fluxScale * 0.78) this.fluxScale = Math.max(0.70, Math.min(0.80, flux * 0.78));
        else this.fluxScale = Math.max(0.66, this.fluxScale * 0.996);
        fscale = this.fluxScale;
      }
      const fluxN = flux / (fscale + 1e-9);
      const rawOnset = clamp01((fluxN - 0.28) / 1.25) * smoothstep(-48.0, -40.0, db);

      return {
        amp: rawAmp, bass: rawBass, mid: rawMid, high: rawHigh,
        pitch: rawPitch, onset: rawOnset, centroid: centroidN,
        bands: this._bands(rms, etot),
        _dbg: { db, bassDb, midDb, highDb, centroid, f0Hz, conf, flux, fscale, fluxN },
      };
    }
  }

  /** Owns microphone / audio-element plumbing and feeds the extractor. */
  class AudioInput {
    constructor() {
      this.ctx = null;
      this.analyser = null;
      this.extractor = null;
      this.mode = 'idle';
      this.active = false;
      this.audioEl = null;
      this.mediaSource = null;
      this.micStream = null;
      this.micSource = null;
      this.timeBuf = null;
      this.lastFeatures = zeroFeatures();
      this._micRequestId = 0;
      this._keepNode = null;
    }

    async _ensureContext() {
      if (!this.ctx) {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) throw new Error('Web Audio is not supported in this browser.');
        this.ctx = new AC({ latencyHint: 'interactive' });
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 2048;
        this.analyser.smoothingTimeConstant = 0.0;
        this.analyser.minDecibels = -100;
        this.analyser.maxDecibels = -10;
        this.extractor = new LiveFeatureExtractor(this.ctx.sampleRate, 2048);
        this.timeBuf = new Float32Array(this.analyser.fftSize);
        // Silent sink used only in microphone mode so Chrome keeps pulling the
        // analyser graph, without ever routing the mic to the speakers.
        this.silentSink = this.ctx.createGain();
        this.silentSink.gain.value = 0;
        this.silentSink.connect(this.ctx.destination);
      }
      return this.ctx;
    }

    /** Resume the context without ever hanging if the browser withholds activation. */
    async _resumeContext(waitMs) {
      if (!this.ctx || this.ctx.state !== 'suspended') return;
      try {
        await Promise.race([
          this.ctx.resume(),
          new Promise((resolve) => setTimeout(resolve, waitMs || 250)),
        ]);
      } catch (_) { /* ignore */ }
    }

    _teardownSources() {
      this._micRequestId++;
      try { if (this.audioEl) { this.audioEl.pause(); } } catch (_) { /* ignore */ }
      try { if (this.mediaSource) this.mediaSource.disconnect(); } catch (_) { /* ignore */ }
      try { if (this.micSource) this.micSource.disconnect(); } catch (_) { /* ignore */ }
      try { if (this.micStream) this.micStream.getTracks().forEach((t) => t.stop()); } catch (_) { /* ignore */ }
      this.audioEl = null;
      this.mediaSource = null;
      this.micSource = null;
      this.micStream = null;
      this.active = false;
      this.lastFeatures = zeroFeatures();
    }

    stopAll() {
      this._teardownSources();
      this.mode = 'idle';
    }

    /** Prepare the built-in demo track.  Returns the HTMLAudioElement. */
    async prepareDemo(srcUrl) {
      const ctx = await this._ensureContext();
      this._teardownSources();
      const el = new Audio();
      el.src = srcUrl;
      el.preload = 'auto';
      el.loop = true;
      el.crossOrigin = 'anonymous';
      this.audioEl = el;
      this.mode = 'demo';
      // MediaElementSource needs the context; create it up-front.
      this.mediaSource = ctx.createMediaElementSource(el);
      this.mediaSource.connect(this.analyser);
      this.mediaSource.connect(ctx.destination);
      this.active = false;
      return el;
    }

    async prepareFile(file) {
      const ctx = await this._ensureContext();
      this._teardownSources();
      if (this._objectUrl) { try { URL.revokeObjectURL(this._objectUrl); } catch (_) { /* ignore */ } }
      const url = URL.createObjectURL(file);
      this._objectUrl = url;
      const el = new Audio();
      el.src = url;
      el.preload = 'auto';
      el.loop = false;
      this._objectUrl = url;
      this.audioEl = el;
      this.mode = 'file';
      this.mediaSource = ctx.createMediaElementSource(el);
      this.mediaSource.connect(this.analyser);
      this.mediaSource.connect(ctx.destination);
      this.active = false;
      return el;
    }

    async play() {
      if (!this.audioEl) return;
      await this._ensureContext();
      await this._resumeContext(300);
      try {
        await this.audioEl.play();
        this.active = true;
        await this._resumeContext(400);
      } catch (e) {
        this.active = false;
        throw e;
      }
    }

    pause() {
      if (this.audioEl) this.audioEl.pause();
      this.active = false;
    }

    async startMic() {
      const ctx = await this._ensureContext();
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Microphone access is not available in this browser context.');
      }
      this._teardownSources();
      const requestId = ++this._micRequestId;
      let timer = 0;
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
          const e = new Error('Microphone request timed out');
          e.name = 'TimeoutError';
          reject(e);
        }, 12000);
      });
      let stream;
      try {
        stream = await Promise.race([
          navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true, noiseSuppression: true, autoGainControl: false,
              channelCount: 1,
            },
            video: false,
          }),
          timeout,
        ]);
      } finally {
        clearTimeout(timer);
      }
      if (requestId !== this._micRequestId) {
        // Another source was selected while the permission prompt was open.
        try { stream.getTracks().forEach((t) => t.stop()); } catch (_) { /* ignore */ }
        throw Object.assign(new Error('Microphone request superseded'), { name: 'AbortError' });
      }
      this.micStream = stream;
      this.micSource = ctx.createMediaStreamSource(stream);
      this.micSource.connect(this.analyser);
      // Analyser → zero-gain sink only: keeps the graph alive, never feeds back.
      this.analyser.connect(this.silentSink);
      this.mode = 'mic';
      this.active = true;
      await this._resumeContext(300);
    }

    /** Returns the latest raw feature vector; zeros when paused/idle. */
    read() {
      if (!this.active || !this.analyser) return zeroFeatures();
      // stop if a file finished on its own
      if (this.audioEl && this.audioEl.ended) {
        this.active = false;
        return zeroFeatures();
      }
      this.analyser.getFloatTimeDomainData(this.timeBuf);
      const f = this.extractor.process(this.timeBuf);
      this.lastFeatures = f;
      return f;
    }
  }

  global.HoloAudioLive = { LiveFeatureExtractor, AudioInput, zeroFeatures, smoothstep, clamp, clamp01 };
})(typeof window !== 'undefined' ? window : globalThis);
