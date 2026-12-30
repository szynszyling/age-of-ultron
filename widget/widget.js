/* The page inside the widget: one hologram, fed by the commands main.js passes on. */
(async function () {
  'use strict';
  const query = new URLSearchParams(location.search);
  const size = Number(query.get('size')) || 440;
  let fps = Number(query.get('fps')) || 30, visible = true;
  document.body.classList.toggle('backdrop', query.get('backdrop') === '1');

  // Drawn at about twice the window's size, so the finest lines survive.
  const canvas = document.getElementById('stage');
  canvas.width = canvas.height = Math.min(1100, Math.round(size*Math.max(2, devicePixelRatio)));
  await document.getElementById('jarvisMap').decode();
  const engine = new HoloEngine(canvas, { solo: query.get('who') || 'jarvis' });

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

  desk.onCommand(command => {
    switch (command.type) {
      case 'show': engine.setSolo(command.who); visible = true; engine.appear(); break;
      case 'appear': engine.appear(); break;
      case 'think': engine.think(null, command.on); break;
      case 'thought': engine.thought(null); break;
      case 'say': clips.push(command.audio); if (!playing) next(); break;
      case 'stop': clips.length = 0; audio.stopAll(); playing = false; desk.speaking(false); break;
      case 'visible':
        if (!command.on && visible) {      // leave an empty picture behind for next time
          engine.appear();
          engine.step(0, audio.read(), undefined, engine.solo);
        } else if (command.on && !visible) engine.appear();
        visible = command.on;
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
    engine.step(dt, audio.read(), undefined, engine.solo);
    drawn++;
    if (now - since > 2000) {          // for `holo status`
      desk.rate(Math.round(drawn*1000/(now - since)));
      drawn = 0;
      since = now;
    }
  });
  const info = engine.gl.getExtension('WEBGL_debug_renderer_info');
  console.log('ready, gl error ' + engine.gl.getError() + ', drawn by ' + (info ? engine.gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown'));
})().catch(error => console.log('failed: ' + (error && error.stack || error)));
