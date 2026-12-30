/* The page inside the widget: one hologram, fed by the commands main.js passes on. */
(async function () {
  'use strict';
  const query = new URLSearchParams(location.search);
  let fps = Number(query.get('fps')) || 30, visible = true;
  document.body.classList.toggle('backdrop', query.get('backdrop') === '1');

  // Drawn as the viewer draws him, a pixel to a unit, and shown smaller by the
  // window: so both look, and stand to each other, as they do there.
  const canvas = document.getElementById('stage');
  canvas.width = canvas.height = HoloEngine.SOLO[query.get('who') || 'jarvis'];
  await document.getElementById('jarvisMap').decode();
  const engine = new HoloEngine(canvas, { solo: query.get('who') || 'jarvis' });
  // He leaves before the window is put away, or before the other one comes.
  let hiding = false, coming = null;
  // Put the other one on: his picture and his window are another size.
  function wear(who) {
    engine.setSolo(who);
    engine.fit();
    desk.fit(who);
  }

  // His voice: clips the assistant sends are played one after another.
  const audio = new HoloAudioLive.AudioInput(), clips = [];
  let playing = false;
  async function next() {
    const clip = clips.shift();
    playing = !!clip;
    desk.speaking(playing);
    if (!clip) return;
    try {
      const el = await audio.prepareFile(new Blob([clip]));
      el.addEventListener('ended', next);
      el.addEventListener('error', () => { console.log('could not play that audio'); next(); });
      await audio.play();
    } catch (error) {
      console.log('could not play that audio: ' + error.message);
      next();
    }
  }

  // What he listens to: the latest window of sound main.js has passed on.
  const hearing = new HoloAudioLive.LiveFeatureExtractor(48000, 2048);
  let heard = null, heardAt = 0;
  const listened = () => heard && performance.now() - heardAt < 200
    ? hearing.process(heard) : HoloAudioLive.zeroFeatures();

  desk.onCommand(command => {
    switch (command.type) {
      case 'heard': heard = command.samples; heardAt = performance.now(); break;
      case 'show':
        hiding = false;
        if (visible && command.who !== engine.solo) { coming = command.who; engine.disappear(); break; }
        coming = null;
        wear(command.who); visible = true; engine.appear();
        break;
      case 'appear': engine.appear(); break;
      case 'think': engine.think(null, command.on); break;
      case 'thought': engine.thought(null); break;
      case 'say': clips.push(command.audio); if (!playing) next(); break;
      case 'stop': clips.length = 0; audio.stopAll(); playing = false; desk.speaking(false); break;
      case 'visible':
        if (!command.on) {
          if (visible) { hiding = true; coming = null; engine.disappear(); }
          else desk.gone();
        } else if (!visible || hiding) { hiding = false; visible = true; engine.appear(); }
        break;
      case 'fps': fps = command.fps; break;
      case 'backdrop': document.body.classList.toggle('backdrop', command.on); break;
    }
  });

  // Dragging, when click-through is off.
  let held = null;
  addEventListener('pointerdown', event => { held = [event.screenX, event.screenY]; document.body.setPointerCapture(event.pointerId); });
  addEventListener('pointermove', event => {
    if (!held) return;
    desk.drag(event.screenX - held[0], event.screenY - held[1]);
    held = [event.screenX, event.screenY];
  });
  addEventListener('pointerup', () => { if (held) desk.dragged(); held = null; });

  engine.appear();
  // At 30 frames a second by default: the graphics card has other work to do.
  let last = performance.now(), drawn = 0, since = last;
  requestAnimationFrame(function frame(now) {
    requestAnimationFrame(frame);
    if (!visible || now - last < 1000/fps - 4) return;
    const dt = Math.min(0.1, (now - last)/1000);
    last = now;
    // His own voice comes before anything he is listening to.
    engine.step(dt, playing ? audio.read() : listened(), undefined, engine.solo);
    drawn++;
    // The empty picture is on the canvas once he has gone: now act on it.
    if (engine.gone(engine.solo)) {
      if (coming) { wear(coming); engine.appear(); coming = null; }
      else if (hiding) { hiding = false; visible = false; desk.gone(); }
    }
    if (now - since > 2000) {          // for `holo status`
      desk.rate(Math.round(drawn*1000/(now - since)));
      drawn = 0;
      since = now;
    }
  });
  const info = engine.gl.getExtension('WEBGL_debug_renderer_info');
  console.log('ready, gl error ' + engine.gl.getError() + ', drawn by ' + (info ? engine.gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown'));
})().catch(error => console.log('failed: ' + (error && error.stack || error)));
