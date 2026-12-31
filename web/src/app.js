/* ============================================================================
   app.js — live interface glue for the Jarvis / Ultron hologram.

   Sources: built-in 36 s demo, user audio file (picker or drag-and-drop), or
   microphone.  Everything is analyzed locally with src/audio-live.js and fed
   into the same WebGL2 engine that renders the offline films.
   ========================================================================== */
window.addEventListener('load', function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const body = document.body;
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

  const canvas = $('stage');
  const stageWrap = $('stageWrap');
  const btnPlay = $('btnPlay');
  const btnClean = $('btnClean');
  const btnFull = $('btnFull');
  const btnMic = $('btnMic');
  const micMsg = $('micMsg');
  const seek = $('seek');
  const tCur = $('tCur');
  const tDur = $('tDur');
  const sens = $('sens');
  const sensOut = $('sensOut');
  const statusDot = $('statusDot');
  const statusText = $('statusText');
  const fileNameEl = $('fileName');
  const fileInput = $('fileInput');
  const dock = $('dock');
  const foot = document.querySelector('.foot');
  const cleanHint = $('cleanHint');
  const tabs = Array.from(document.querySelectorAll('.tab'));
  const panels = Array.from(document.querySelectorAll('.panel'));
  const meterEls = {};
  document.querySelectorAll('.meter').forEach((m) => { meterEls[m.dataset.key] = m.querySelector('i'); });

  const ICON = {
    play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.6v14.8a1 1 0 0 0 1.52.85l12-7.4a1 1 0 0 0 0-1.7l-12-7.4A1 1 0 0 0 7 4.6z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4.5" width="4.2" height="15" rx="1.1"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.1"/></svg>',
    mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M8.5 21h7"/></svg>',
    stop: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6.5" y="6.5" width="11" height="11" rx="2.2"/></svg>',
  };
  const DEFAULT_FILE_HINT = window.matchMedia('(pointer: coarse)').matches
    ? 'MP3, WAV, M4A, OGG or FLAC' : 'MP3, WAV, M4A, OGG or FLAC — or drop a file anywhere on this page';
  const DEFAULT_MIC_MSG = 'Analyzed locally in real time. Nothing is recorded, stored or uploaded.';

  // ---- engine ---------------------------------------------------------------
  let engine;
  try {
    engine = new HoloEngine(canvas);
  } catch (err) {
    const fatal = $('fatal');
    const msg = $('fatalMsg');
    if (msg) msg.textContent = (err && err.message ? err.message + ' ' : '') +
      'This live hologram needs WebGL2 with hardware acceleration enabled. Try a current version of Chrome, Edge, Firefox or Safari.';
    if (fatal) fatal.classList.add('show');
    console.error(err);
    return;
  }

  const audio = new window.HoloAudioLive.AudioInput();
  const state = {
    mode: 'demo',
    micActive: false,
    playing: false,
    sensitivity: 1,
    clean: false,
    busy: false,
    seekDragging: false,
    hintTimer: 0,
    micReqId: 0,
    file: null,
  };

  // ---- canvas aspect-fit & UI layout ----------------------------------------
  // Phones: held upright the buttons take two rows above the picture; on their
  // side the controls lie over it, which then has the whole screen.
  const narrow = window.matchMedia('(max-width: 600px)');
  const shallow = window.matchMedia('(max-height: 500px) and (orientation: landscape)');
  const touch = window.matchMedia('(pointer: coarse)').matches;
  const hud = document.querySelector('.hud');
  function fitCanvas() {
    const w = stageWrap.clientWidth || window.innerWidth;
    const h = stageWrap.clientHeight || window.innerHeight;
    engine.arrange(w, h, shallow.matches);
    const s = Math.min(w / engine.W, h / engine.H);
    canvas.style.width = Math.max(1, Math.floor(engine.W * s)) + 'px';
    canvas.style.height = Math.max(1, Math.floor(engine.H * s)) + 'px';
  }
  function layoutUI() {
    const upright = narrow.matches && !shallow.matches;
    const dockH = dock ? dock.offsetHeight : 170;
    const footH = foot ? foot.offsetHeight : 28;
    const gap = upright ? Math.round(window.innerHeight - dock.getBoundingClientRect().top + 4)
      : Math.min(dockH + 38 + footH + 6, Math.round(window.innerHeight * 0.5));
    document.documentElement.style.setProperty('--ui-top', (upright ? hud.offsetHeight : 0) + 'px');
    document.documentElement.style.setProperty('--ui-gap', gap + 'px');
    fitCanvas();
  }
  window.addEventListener('resize', layoutUI);
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(() => { layoutUI(); });
    ro.observe(stageWrap);
    if (dock) ro.observe(dock);
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(layoutUI).catch(() => {});
  requestAnimationFrame(layoutUI);
  setTimeout(layoutUI, 60);
  setTimeout(layoutUI, 300);

  // ---- small UI helpers -----------------------------------------------------
  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return m + ':' + String(s).padStart(2, '0');
  }
  function setRangeFill(el, fraction) {
    el.style.setProperty('--p', (clamp01(fraction) * 100).toFixed(2) + '%');
  }
  function setStatus(text, kind) {
    statusText.textContent = text;
    statusDot.dataset.kind = kind || 'idle';
  }
  function setPlayIcon() {
    const micMode = state.mode === 'mic';
    btnPlay.classList.toggle('is-playing', !micMode && state.playing);
    btnPlay.classList.toggle('is-mic', micMode);
    if (micMode) {
      btnPlay.innerHTML = state.micActive ? ICON.stop : ICON.mic;
      btnPlay.setAttribute('aria-label', state.micActive ? 'Disable microphone' : 'Enable microphone');
      btnPlay.title = state.micActive ? 'Stop microphone (Space)' : 'Enable microphone (Space)';
    } else if (state.playing) {
      btnPlay.innerHTML = ICON.pause;
      btnPlay.setAttribute('aria-label', 'Pause');
      btnPlay.title = 'Pause (Space)';
    } else {
      btnPlay.innerHTML = ICON.play;
      btnPlay.setAttribute('aria-label', 'Play');
      btnPlay.title = 'Play (Space)';
    }
  }
  function updateFileLabel() {
    if (state.file) {
      fileNameEl.textContent = state.file.name;
      fileNameEl.classList.remove('file-hint');
    } else {
      fileNameEl.textContent = DEFAULT_FILE_HINT;
      fileNameEl.classList.add('file-hint');
    }
  }
  function updateTransportLabels() {
    if (state.mode === 'mic') {
      seek.disabled = true;
      tCur.textContent = state.micActive ? '--:--' : '0:00';
      tDur.textContent = state.micActive ? 'LIVE' : 'STANDBY';
      tDur.classList.toggle('live', state.micActive);
      setRangeFill(seek, 0);
      return;
    }
    tDur.classList.remove('live');
    const hasEl = audio.audioEl && audio.mode === state.mode;
    seek.disabled = !hasEl;
    if (!hasEl) {
      tCur.textContent = '0:00';
      tDur.textContent = state.mode === 'demo' ? '0:36' : '0:00';
      setRangeFill(seek, 0);
      return;
    }
    const el = audio.audioEl;
    const d = isFinite(el.duration) && el.duration > 0 ? el.duration : (state.mode === 'demo' ? 36 : 0);
    tDur.textContent = fmtTime(d);
    if (!state.seekDragging) {
      tCur.textContent = fmtTime(el.currentTime);
      const frac = d > 0 ? clamp01(el.currentTime / d) : 0;
      seek.value = String(Math.round(frac * 1000));
      setRangeFill(seek, frac);
    }
  }

  // ---- audio element events -------------------------------------------------
  function bindAudioEl(el, kind) {
    el.addEventListener('loadedmetadata', () => {
      if (audio.audioEl !== el) return;
      updateTransportLabels();
    });
    el.addEventListener('durationchange', () => {
      if (audio.audioEl !== el) return;
      updateTransportLabels();
    });
    el.addEventListener('play', () => {
      if (audio.audioEl !== el) return;
      state.playing = true;
      setPlayIcon();
      if (kind === 'demo') setStatus('Demo playing · Jarvis & Ultron are listening', 'warm');
      else setStatus('Playing ' + (state.file ? state.file.name : 'audio file'), 'live');
    });
    el.addEventListener('pause', () => {
      if (audio.audioEl !== el) return;
      state.playing = false;
      setPlayIcon();
      setStatus('Paused · drifting in idle', 'idle');
    });
    el.addEventListener('ended', () => {
      if (audio.audioEl !== el) return;
      state.playing = false;
      audio.active = false;
      setPlayIcon();
      setStatus('Finished · press play to replay', 'idle');
    });
    el.addEventListener('error', () => {
      if (audio.audioEl !== el) return;
      state.playing = false;
      audio.active = false;
      setPlayIcon();
      setStatus('This audio could not be decoded', 'error');
    });
  }

  async function ensureDemoAudio() {
    if (audio.mode === 'demo' && audio.audioEl) return audio.audioEl;
    const el = await audio.prepareDemo('assets/demo-audio.mp3');
    bindAudioEl(el, 'demo');
    updateTransportLabels();
    return el;
  }
  async function prepareFileAudio(file) {
    const el = await audio.prepareFile(file);
    bindAudioEl(el, 'file');
    updateTransportLabels();
    return el;
  }

  // ---- mode switching -------------------------------------------------------
  function clearMicState() {
    state.micReqId++;
    state.busy = false;
    state.micActive = false;
    btnMic.disabled = false;
    btnMic.textContent = 'Enable microphone';
    micMsg.textContent = DEFAULT_MIC_MSG;
  }
  function stopEverything() {
    audio.stopAll();
    state.playing = false;
    clearMicState();
    updateTransportLabels();
    setPlayIcon();
  }
  function setMode(mode) {
    if (!['demo', 'file', 'mic'].includes(mode)) return;
    stopEverything();
    state.mode = mode;
    tabs.forEach((t) => {
      const on = t.dataset.mode === mode;
      t.classList.toggle('active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    panels.forEach((p) => p.classList.toggle('active', p.dataset.panel === mode));
    if (mode === 'demo') {
      setStatus('Idle · press play to wake the network', 'idle');
    } else if (mode === 'file') {
      updateFileLabel();
      setStatus(state.file ? 'Audio file ready · press play' : 'Choose an audio file', 'idle');
    } else {
      setStatus('Microphone off · enable to listen', 'idle');
    }
    requestAnimationFrame(layoutUI);
    setTimeout(layoutUI, 50);
  }

  // ---- playback -------------------------------------------------------------
  function playError(err) {
    console.error(err);
    state.playing = false;
    setPlayIcon();
    if (err && err.name === 'NotAllowedError') {
      setStatus('Playback was blocked by the browser · click play once more', 'error');
    } else {
      setStatus('Could not start audio playback', 'error');
    }
  }

  async function handlePlay() {
    if (state.busy) return;
    if (state.mode === 'mic') {
      if (state.micActive) stopMic(); else await enableMic();
      return;
    }
    state.busy = true;
    try {
      if (state.mode === 'demo') {
        if (audio.mode !== 'demo' || !audio.audioEl) {
          if (audio.mode !== 'idle') audio.stopAll();
          await ensureDemoAudio();
        }
        const el = audio.audioEl;
        if (!el.paused) { audio.pause(); return; }
        if (el.ended) el.currentTime = 0;
        setStatus('Starting demo…', 'busy');
        await audio.play();
        setPlayIcon();
      } else if (state.mode === 'file') {
        if (!state.file && (audio.mode !== 'file' || !audio.audioEl)) {
          fileInput.click();
          return;
        }
        if (audio.mode !== 'file' || !audio.audioEl) {
          audio.stopAll();
          updateFileLabel();
          setStatus('Loading ' + state.file.name + '…', 'busy');
          await prepareFileAudio(state.file);
        }
        const el = audio.audioEl;
        if (!el.paused) { audio.pause(); return; }
        if (el.ended) el.currentTime = 0;
        setStatus('Starting ' + (state.file ? state.file.name : 'audio') + '…', 'busy');
        await audio.play();
        setPlayIcon();
      }
    } catch (err) {
      playError(err);
    } finally {
      state.busy = false;
    }
  }

  // ---- microphone -----------------------------------------------------------
  async function enableMic() {
    if (state.busy) return;
    const reqId = ++state.micReqId;
    state.busy = true;
    btnMic.disabled = true;
    setStatus('Requesting microphone access…', 'busy');
    try {
      await audio.startMic();
      if (reqId !== state.micReqId || state.mode !== 'mic') {
        audio.stopAll();
        return;
      }
      state.micActive = true;
      state.playing = false;
      btnMic.disabled = false;
      btnMic.textContent = 'Disable microphone';
      micMsg.textContent = 'Live input · speak, hum or play something nearby.';
      setStatus('Listening to microphone · live', 'live');
      updateTransportLabels();
      setPlayIcon();
    } catch (err) {
      if (reqId !== state.micReqId || state.mode !== 'mic' || (err && err.name === 'AbortError')) return;
      console.warn('Microphone error', err);
      state.micActive = false;
      btnMic.disabled = false;
      btnMic.textContent = 'Enable microphone';
      const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
      const timedOut = err && err.name === 'TimeoutError';
      micMsg.textContent = denied
        ? 'Microphone permission was denied. Allow access in the address bar, then try again.'
        : timedOut
          ? 'No answer from the microphone. Check the browser permission prompt, then try again.'
          : 'Microphone unavailable. Check that an input device is connected and try again.';
      setStatus(denied ? 'Microphone permission denied' : timedOut ? 'Microphone request timed out' : 'Microphone unavailable', 'error');
      setPlayIcon();
    } finally {
      if (reqId === state.micReqId) state.busy = false;
    }
  }
  function stopMic() {
    audio.stopAll();
    clearMicState();
    state.playing = false;
    setStatus('Microphone off', 'idle');
    updateTransportLabels();
    setPlayIcon();
  }

  // ---- audio files ----------------------------------------------------------
  function isAudioFile(file) {
    if (!file) return false;
    if (file.type && file.type.indexOf('audio/') === 0) return true;
    return /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|webm|aiff?|mp4)$/i.test(file.name || '');
  }
  async function handleFile(file) {
    if (!file) return;
    if (!isAudioFile(file)) {
      setStatus('That file does not look like audio', 'error');
      return;
    }
    if (state.mode !== 'file') setMode('file');
    else stopEverything();
    state.file = file;
    updateFileLabel();
    layoutUI();
    if (state.busy) return;
    state.busy = true;
    try {
      setStatus('Loading ' + file.name + '…', 'busy');
      await prepareFileAudio(file);
      setStatus('Starting ' + file.name + '…', 'busy');
      await audio.play();
      setPlayIcon();
      layoutUI();
    } catch (err) {
      playError(err);
    } finally {
      state.busy = false;
    }
  }

  // ---- seek -----------------------------------------------------------------
  seek.addEventListener('pointerdown', () => { state.seekDragging = true; });
  window.addEventListener('pointerup', () => { state.seekDragging = false; });
  window.addEventListener('pointercancel', () => { state.seekDragging = false; });
  seek.addEventListener('input', () => {
    const frac = clamp01(parseFloat(seek.value) / 1000);
    setRangeFill(seek, frac);
    const el = audio.audioEl;
    if (!el || audio.mode !== state.mode) return;
    const d = isFinite(el.duration) && el.duration > 0 ? el.duration : (state.mode === 'demo' ? 36 : 0);
    if (d > 0) {
      el.currentTime = frac * d;
      tCur.textContent = fmtTime(el.currentTime);
    }
  });

  // ---- sensitivity ----------------------------------------------------------
  sens.addEventListener('input', () => {
    state.sensitivity = clamp(parseFloat(sens.value) || 1, 0.55, 1.8);
    sensOut.textContent = state.sensitivity.toFixed(2) + '×';
    setRangeFill(sens, (state.sensitivity - 0.55) / (1.8 - 0.55));
  });
  setRangeFill(sens, (1 - 0.55) / (1.8 - 0.55));

  // ---- model inspection -----------------------------------------------------
  let selectedView = engine.J.view;
  let drag = null;
  let lastDragEnd = -Infinity;
  let tap = null, fingers = false;       // for a double tap, which phones need
  function finishTurn(e) {
    if (!drag || drag.id !== e.pointerId) return;
    if (drag.moved) lastDragEnd = performance.now();
    else if (e.type === 'pointerup' && e.pointerType === 'touch') {
      const now = performance.now();
      if (tap && now - tap.at < 350 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 30) {
        tap = null;
        toggleClean();
      } else tap = { at: now, x: e.clientX, y: e.clientY };
    }
    drag = null;
    canvas.classList.remove('rotating');
  }
  function resetViews() {
    if (drag) {
      canvas.releasePointerCapture(drag.id);
      finishTurn({ pointerId: drag.id });
    }
    engine.J.view.reset();
    engine.U.view.reset();
    canvas.focus({ preventScroll: true });
  }
  $('btnReset').addEventListener('click', resetViews);
  canvas.addEventListener('pointerdown', (e) => {
    if (drag || !e.isPrimary || e.button !== 0) return;
    fingers = e.pointerType === 'touch';
    const box = canvas.getBoundingClientRect();
    const x = (e.clientX - box.left) * canvas.width / box.width;
    const y = (e.clientY - box.top) * canvas.height / box.height;
    const far = (model) => Math.hypot(x - model.x, y - model.y);
    selectedView = far(engine.J) < far(engine.U) ? engine.J.view : engine.U.view;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false,
      radians: Math.PI / Math.max(box.width * 0.30, 220), view: selectedView };
    canvas.setPointerCapture(e.pointerId);
    canvas.focus({ preventScroll: true });
    canvas.classList.add('rotating');
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    drag.moved = true;
    drag.view.turn(dx * drag.radians, dy * drag.radians);
    drag.x = e.clientX;
    drag.y = e.clientY;
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(event, finishTurn);
  }

  // ---- layer boards ----------------------------------------------------------
  // A board of switches for each character, one per named layer.
  const boards = $('boards'), btnLayers = $('btnLayers');
  function make(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }
  // ---- thinking --------------------------------------------------------------
  const btnThink = $('btnThink'), thinkSwitches = {};
  function showThinking() {
    const any = Object.values(engine.mind).some((mind) => mind.on);
    btnThink.setAttribute('aria-pressed', String(any));
    btnThink.textContent = any ? 'Stop thinking' : 'Think';
    for (const [who, input] of Object.entries(thinkSwitches)) input.checked = engine.mind[who].on;
  }
  function toggleThinking() {
    engine.think(null, !Object.values(engine.mind).some((mind) => mind.on));
    showThinking();
  }
  btnThink.addEventListener('click', toggleThinking);
  $('btnAppear').addEventListener('click', () => engine.appear());
  $('btnDisappear').addEventListener('click', () => engine.disappear());
  function switchRow(tag, label, checked, change) {
    const row = make('label', 'layer'), input = make('input');
    input.type = 'checkbox';
    input.checked = checked;
    input.setAttribute('role', 'switch');
    input.addEventListener('change', () => change(input.checked));
    row.append(make('span', 'layer-tag', tag), make('span', 'layer-name', label), input);
    return [row, input];
  }

  for (const [name, side, model, layers] of [['Jarvis', 'j', engine.J, window.HoloDetail.LAYERS],
    ['Ultron', 'u', engine.U, window.HoloUltron.LAYERS]]) {
    const board = make('section', 'board ' + side);
    board.setAttribute('aria-label', name + ' layers');
    const head = make('div', 'board-head');
    head.appendChild(make('h2', '', name));
    const layerHead = make('div', 'board-sub');
    layerHead.appendChild(make('h3', '', 'Layers'));
    const switches = [];
    const flip = (input, bit) => { model.off = input.checked ? model.off & ~(1 << bit) : model.off | (1 << bit); };
    for (const [text, all] of [['All', true], ['None', false]]) {
      const button = make('button', 'board-all', text);
      button.type = 'button';
      button.setAttribute('aria-label', (all ? 'Show all ' : 'Hide all ') + name + ' layers');
      button.addEventListener('click', () => switches.forEach(([input, bit]) => { input.checked = all; flip(input, bit); }));
      layerHead.appendChild(button);
    }
    board.appendChild(head);
    const who = name.toLowerCase(), mind = engine.mind[who];
    const [now, nowInput] = switchRow('', 'Thinking now', false, (on) => { engine.think(who, on); showThinking(); });
    thinkSwitches[who] = nowInput;
    board.appendChild(now);
    for (const [key, label] of mind.effects) {
      const [row] = switchRow('·', label, true, (on) => (on ? mind.disabled.delete(key) : mind.disabled.add(key)));
      board.appendChild(row);
    }
    board.appendChild(layerHead);
    for (const [tag, label, bit] of layers) {
      const row = make('label', 'layer');
      const input = make('input');
      input.type = 'checkbox';
      input.checked = true;
      input.setAttribute('role', 'switch');
      input.addEventListener('change', () => flip(input, bit));
      row.append(make('span', 'layer-tag', tag), make('span', 'layer-name', label), input);
      board.appendChild(row);
      switches.push([input, bit]);
    }
    boards.appendChild(board);
  }
  function toggleBoards() {
    boards.hidden = !boards.hidden;
    btnLayers.setAttribute('aria-expanded', String(!boards.hidden));
  }
  btnLayers.addEventListener('click', toggleBoards);

  // ---- clean mode, fullscreen ------------------------------------------------
  function toggleClean(force) {
    state.clean = force === undefined ? !state.clean : !!force;
    body.classList.toggle('clean', state.clean);
    btnClean.textContent = state.clean ? 'Show controls' : 'Clean mode';
    clearTimeout(state.hintTimer);
    if (state.clean) {
      cleanHint.classList.add('show');
      state.hintTimer = setTimeout(() => cleanHint.classList.remove('show'), 2600);
    } else {
      cleanHint.classList.remove('show');
    }
    requestAnimationFrame(layoutUI);
    setTimeout(layoutUI, 480);
  }
  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch (err) {
      setStatus('Fullscreen is not available here', 'error');
    }
  }
  btnClean.addEventListener('click', () => toggleClean());
  btnFull.addEventListener('click', toggleFullscreen);
  btnFull.hidden = !document.documentElement.requestFullscreen;     // iPhones
  if (touch) cleanHint.textContent = 'Clean mode · double-tap to show controls';
  canvas.addEventListener('dblclick', () => {
    if (!fingers && performance.now() - lastDragEnd > 350) toggleClean();
  });

  // ---- tabs, play, mic, file inputs, drag/drop --------------------------------
  tabs.forEach((t) => t.addEventListener('click', () => setMode(t.dataset.mode)));
  btnPlay.addEventListener('click', handlePlay);
  btnMic.addEventListener('click', () => { if (state.mode === 'mic') { if (state.micActive) stopMic(); else enableMic(); } });
  fileInput.addEventListener('change', () => {
    const f = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (f) handleFile(f);
  });

  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
    e.preventDefault();
    dragDepth++;
    body.classList.add('dragging');
  });
  window.addEventListener('dragover', (e) => {
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  window.addEventListener('dragleave', (e) => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) body.classList.remove('dragging');
  });
  window.addEventListener('drop', (e) => {
    dragDepth = 0;
    body.classList.remove('dragging');
    if (!e.dataTransfer) return;
    const f = e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) {
      e.preventDefault();
      handleFile(f);
    }
  });

  // ---- keyboard shortcuts ----------------------------------------------------
  window.addEventListener('keydown', (e) => {
    const t = e.target;
    const interactive = t && t.closest && t.closest('a, input, button, select, textarea, [contenteditable="true"]');
    const key = e.key;
    if (!interactive && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (key === 'r' || key === 'R') { resetViews(); return; }
      if (key === 'j' || key === 'J') { selectedView = engine.J.view; return; }
      if (key === 'u' || key === 'U') { selectedView = engine.U.view; return; }
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) {
        e.preventDefault();
        const step = Math.PI / 36;
        selectedView.turn((Number(key === 'ArrowRight') - Number(key === 'ArrowLeft')) * step,
          (Number(key === 'ArrowDown') - Number(key === 'ArrowUp')) * step);
        return;
      }
    }
    // L also works while a switch holds the focus.
    if ((key === 'l' || key === 'L') && !e.ctrlKey && !e.metaKey && !e.altKey) { toggleBoards(); return; }
    if ((key === 't' || key === 'T') && !e.ctrlKey && !e.metaKey && !e.altKey) { toggleThinking(); return; }
    if ((key === 'a' || key === 'A') && !e.ctrlKey && !e.metaKey && !e.altKey) { engine.appear(); return; }
    if ((key === 'd' || key === 'D') && !e.ctrlKey && !e.metaKey && !e.altKey) { engine.disappear(); return; }
    if (key === 'h' || key === 'H') { if (!interactive) { e.preventDefault(); toggleClean(); } return; }
    if (key === 'f' || key === 'F') { if (!interactive) { e.preventDefault(); toggleFullscreen(); } return; }
    if (key === 'Escape') {
      if (state.clean) { e.preventDefault(); toggleClean(false); }
      return;
    }
    if (key === ' ' || e.code === 'Space') {
      if (interactive) return;
      e.preventDefault();
      handlePlay();
      return;
    }
    if (!interactive) {
      if (key === '1') setMode('demo');
      else if (key === '2') setMode('file');
      else if (key === '3') setMode('mic');
    }
  });

  // ---- main loop -------------------------------------------------------------
  const zero = { amp: 0, bass: 0, mid: 0, high: 0, pitch: 0, onset: 0, centroid: 0 };
  function meterUpdate(raw) {
    for (const k in meterEls) {
      const v = k in raw ? raw[k] : 0;
      meterEls[k].style.transform = 'scaleY(' + (0.06 + 0.94 * clamp01(v)).toFixed(3) + ')';
    }
  }
  let last = performance.now();
  let lastTransport = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - last) / 1000;
    last = now;
    if (!(dt > 0)) dt = 1 / 60;
    if (dt > 0.05) dt = 0.05;
    const f = audio.read();
    const s = state.sensitivity;
    const raw = {
      amp: clamp01(f.amp * s),
      bass: clamp01(f.bass * s),
      mid: clamp01(f.mid * s),
      high: clamp01(f.high * s),
      pitch: clamp01(f.pitch),
      onset: clamp01(f.onset * s),
      centroid: clamp01(f.centroid),
      bands: f.bands && f.bands.map(v => clamp01(v * s)),
    };
    const speaker = state.mode === 'demo'
      ? HoloEngine.demoSpeakerAt(state.playing ? audio.audioEl?.currentTime : undefined)
      : undefined;
    engine.step(dt, raw, undefined, speaker);
    meterUpdate(raw);
    if (now - lastTransport > 70) {
      lastTransport = now;
      showThinking();          // the assistant may have switched it from code
      if (state.playing || state.mode === 'mic') updateTransportLabels();
      else if (audio.audioEl && audio.mode === state.mode) updateTransportLabels();
    }
  }

  // ---- boot ------------------------------------------------------------------
  updateFileLabel();
  setMode('demo');
  updateTransportLabels();
  setPlayIcon();
  meterUpdate(zero);
  engine.appear();
  requestAnimationFrame(frame);
  // expose a tiny debugging handle for tests / power users
  window.holo = { engine, audio, state, setMode };
});
