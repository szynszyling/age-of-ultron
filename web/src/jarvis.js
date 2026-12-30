/* Jarvis — two open circuit bands on independent axes and a suspended core. */
(function (global) {
  'use strict';
  const { TAU, LOOP_SECONDS, mulberry32 } = global.HoloGL;
  // Sample 23 is the paired view at 21.87 s in the recording.
  const START_PHASE = Math.acos(1 - 2*23/55);

  // Each band occupies exactly half a turn. Tracks, steps and struts share
  // its coordinate frame and stop at its two ends, including in the rear view.
  function makeBand(random, side, radius, tilt, inclination) {
    const traces = [], contacts = [];
    function pin(t, r, depth) {
      const a = Math.PI * t;
      return { x: r * Math.cos(a), y: r * Math.sin(a), z: depth, t };
    }
    function wire(a, b, width, gain) {
      traces.push({ a, b, width, gain });
    }
    for (let lane = -2; lane <= 2; lane++) {
      let last = pin(0, radius, lane * 6);
      for (let i = 1; i <= 144; i++) {
        const next = pin(i/144, radius, lane * 6);
        if (lane === 0 || random() > 0.075) {
          wire(last, next, lane === 0 ? 2.2 : 1.05, 0.28 + 0.38*random());
        }
        last = next;
      }
    }
    // Short, right-angled traces on the edge of the band.
    for (let i = 0; i < 245; i++) {
      const t = random() * 0.972;
      const r = radius - 8 + random()*12;
      const z = 4 * (Math.floor(random()*9) - 4);
      const a = pin(t, r, z);
      const b = pin(t + 0.028*random(), r, z);
      const c = pin(b.t, r - 6*random(), z + (random() < 0.5 ? -4 : 4));
      wire(a, b, 0.75 + 0.65*random(), 0.17 + random()*0.55);
      wire(b, c, 0.84, 0.32);
      if (random() < 0.55) contacts.push(Object.assign(c, { from: b }));
    }
    for (let i = 0; i <= 27; i++) {
      const t = (i === 0 || i === 27) ? i/27 : (i + random()*0.8 - 0.4)/27;
      const depth = 22*random() - 11;
      const length = i % 3 === 0 ? 42 + 14*random() : 7 + 19*random();
      const a = pin(t, radius, depth);
      const b = pin(t, radius-length, depth);
      wire(a,b,1.15,0.42);
      wire(a,pin(t,radius,-depth),0.94,0.55);
      if (i % 3 === 0) {
        const k = i === 27 ? -0.006 : 0.006;
        const c = pin(t+k, radius-length, depth);
        wire(c,pin(t+k,radius,depth),0.83,0.25);
        wire(b,c,1.05,0.65);
        contacts.push(Object.assign(b, { from: a }));
        for (let j = 0; j < 5; j++) {
          const u = t + k*(0.15 + random());
          const z = depth + 12*random() - 6;
          const tail = pin(u,radius-length*random(),z);
          tail.from = pin(u,radius,z);
          wire(tail.from,tail,0.68,0.28);
          contacts.push(tail);
        }
      }
    }
    return { side, radius, tilt, inclination, plane: new Float32Array(4), traces, contacts };
  }

  // The planes of the three orbits the swarm takes up while he thinks.
  const ORBITS = [
    [[1, 0, 0], [0, 0.34, 0.94]],
    [[0.50, 0.80, 0.33], [-0.86, 0.47, 0.17]],
    [[0.62, -0.74, 0.26], [0.02, 0.34, 0.94]],
  ];

  function build(engine) {
    const random = mulberry32(0x4a415256);
    const bands = [
      makeBand(random, -1, 221, 0.49, 0.55),
      makeBand(random,  1, 220,-0.94,-0.39),
    ];
    // Clusters of short branching tracks, leaving space between the core
    // and the ends of the supports. No full-size luminous sphere behind them.
    const paths = [];
    for (let i = 0; i < 225; i++) {
      const nodes = [];
      let azimuth = random()*TAU;
      let latitude = (random()-0.5)*2.1;
      const radius = 84 + 104*random();
      const dir = random() < 0.5 ? -1 : 1;
      for (let j = 0; j < 20; j++) {
        azimuth += dir * (0.009 + 0.041*random());
        latitude += (random()-0.5)*0.058;
        const r = radius + 9*random();
        const d = r*Math.cos(latitude);
        nodes.push({ x: d*Math.cos(azimuth), y: r*Math.sin(latitude), z: d*Math.sin(azimuth),
          size: 2.3 + 7.5*random()**3, light: random()**2 });
      }
      const snap = v => 11*Math.round(v/11);
      const corners = nodes.filter((_, j) => j % 4 === 0 || j === 19)
        .map(p => ({ ...p, x: snap(p.x), y: snap(p.y), z: snap(p.z) }));
      paths.push({ nodes: corners, phase: random()*TAU, speed: dir, gain: 0.205+0.86*random()**2 });
    }
    // Chips swarming the core on tilted orbits: solid bars and hollow squares.
    const chips = Array.from({ length: 300 }, (_, i) => ({
      radius: 70 + 90*random()**1.15,
      angle: random()*TAU,
      lift: (random() - 0.5)*1.9,
      turns: (random() < 0.5 ? -1 : 1) * (1 + Math.floor(2*random())),
      length: 6 + 9*random(),
      width: 1.8 + 1.8*random(),
      hollow: i % 6 === 0,
      light: 0.36 + 0.66*random()**2,
      flicker: random()*TAU,
    }));
    engine.J = { off: 0, x: 532, y: 545, bands, paths, chips, view: new global.ModelView(),
      burst: new Float32Array(24), reach: new Float32Array(6),
      // Layered circuit shell, drawn on the GPU in the pose of these layers.
      detail: global.HoloDetail.buildJarvis(), groups: new Float32Array(72) };
  }

  // Appearing, as in the film: a streak of light and sparks, the two bands
  // sweeping round with spokes to the middle, then the inside filling in.
  const ARRIVES = 3.8;                 // seconds
  const SIZE = 0.90;                   // how big he is, against his first size
  const over = (t, from, to) => {
    const f = Math.max(0, Math.min(1, (t - from)/(to - from)));
    return f*f*(3 - 2*f);
  };
  const part = k => k*0.61803398875 % 1;      // a fixed scatter of 0..1

  function draw(engine, time, ribbons, points) {
    const model = engine.J;
    const born = engine.arrival?.jarvis ?? null;          // null: he is there
    // Leaving runs it backwards, except that the core swallows the swarm, stays
    // lit while everything else folds away, and goes out last.
    const leaving = born !== null && !!engine.leaving?.jarvis;
    const cue = (from, to) => born === null ? 1 : over(born, from, to);
    const phase = TAU * time / LOOP_SECONDS;
    const { x, y, view } = model;
    const voice = model.voice = engine.jarvisVoice;
    const accent = model.accent = engine.jarvisOnset;
    const scale = model.scale = 1.15*SIZE * (1 + 0.008*Math.sin(4*phase) + 0.012*engine.slowAmp);
    // 56 samples at 16 Hz. Reverse smoothly at the two ends of the clip.
    const progress = 0.5 - 0.5*Math.cos(phase + START_PHASE);
    model.frame = 55*progress;
    const gain = 1 + 0.31*voice + 0.17*accent;
    const mind = engine.mind.jarvis, think = mind.w, beat = mind.pulse();
    // Where each band stands on its own axis; thinking sends them round like a gyroscope.
    function pose(band) {
      const { side, tilt, inclination } = band;
      return {
        side, tilt,
        spin: (side < 0 ? 0.59 - 0.72*progress : 0.36 - 0.19*progress) + mind.bands[side < 0 ? 0 : 1].angle,
        inclination: inclination + 0.45*think.gyro*Math.sin(1.6*mind.clock + side),
      };
    }
    const PART = global.HoloDetail.PART;
    const on = part => !(model.off >> part & 1);      // layers the viewer left on
    const project = (a,b,c) => view.project(a,b,c,scale,1720);
    const gold = (ax,ay,bx,by,width,light) =>
      ribbons.addSeg(x+ax,y+ay,x+bx,y+by,width,width,1,0.435,0.083,light);
    const spark = (size,light) =>
      points.add(x+view.x,y+view.y,size*view.scale,1,0.60,0.16,light);

    // Point each burst at a piece of one ring in its current pose. The same
    // cones move the drawn circuitry here and the captured light on the GPU.
    const { burst, reach } = model;
    const bursts = engine.jarvisBursts.list;
    reach.fill(0);
    function orient(band) {
      const { side, tilt, spin, inclination } = pose(band);
      const a = Math.cos(spin), b = Math.sin(spin);
      const c = Math.cos(tilt), s = Math.sin(tilt);
      const m = Math.cos(inclination), n = Math.sin(inclination);
      return p => {
        const u = a*p.x - b*p.y;
        const v = b*p.x + a*p.y;
        const w = side*(m*v - n*p.z);
        return [c*u - s*w, s*u + c*w, n*v + m*p.z];
      };
    }
    bursts.forEach((b, i) => {
      const half = 0.035 + 0.045*b.size;
      const angle = Math.PI*(0.08 + 0.84*b.where);
      const q = orient(model.bands[b.pick < 0.5 ? 0 : 1])({ x: Math.cos(angle), y: Math.sin(angle), z: 0 });
      burst.set([q[0], q[1], q[2], Math.cos(Math.PI*half)], 4*i);
      reach[i] = (26 + 36*b.reach) * b.strength * b.env;
    });

    const { groups, detail } = model;
    const angles = global.HoloDetail.layerAngles(phase, engine.pitch);
    global.HoloDetail.AXES.forEach((axis, i) => global.HoloDetail.axisMatrix(groups, 9*i, axis, angles[i] + mind.wheels[i].angle));
    // Contacts and glow on the shell layers, posed like their wires.
    function onLayer(item) {
      const [px, py, pz] = item.p, o = 9*item.group;
      let qx = groups[o]*px + groups[o+3]*py + groups[o+6]*pz;
      let qy = groups[o+1]*px + groups[o+4]*py + groups[o+7]*pz;
      let qz = groups[o+2]*px + groups[o+5]*py + groups[o+8]*pz;
      if (item.spur) {       // as the shader moves the tip of its spur
        const m = view.matrix, d = Math.hypot(qx, qy, qz);
        const sx = (m[0]*qx + m[3]*qy + m[6]*qz)/d, sy = (m[1]*qx + m[4]*qy + m[7]*qz)/d;
        const turn = Math.min(31.999, Math.atan2(Math.abs(sx), sy)/Math.PI*32), across = turn % 1;
        const rim = over(Math.hypot(sx, sy), 0.45, 0.95);
        const loud = (engine.spectrum?.jarvis[turn | 0] ?? 0)*(0.2 + 0.8*over(across, 0, 0.2)*(1 - over(across, 0.8, 1)))*rim;
        const k = 1 + loud*(item.spur*1.5 + 70)/d;
        qx *= k; qy *= k; qz *= k;
      }
      const len = Math.hypot(qx, qy, qz);
      let push = 0;
      if (len > 188) {
        for (let i = 0; i < bursts.length; i++) {
          if (qx*burst[4*i] + qy*burst[4*i+1] + qz*burst[4*i+2] > burst[4*i+3]*len) push = Math.max(push, reach[i]);
        }
      }
      const k = 1 + push/(len || 1);
      project(qx*k, qy*k, qz*k);
    }
    const settled = cue(1.6, 2.9);
    for (const contact of detail.sparks) {
      if (!on(contact.part)) continue;
      onLayer(contact);
      const flash = (0.5 + 0.5*Math.cos(phase*contact.rate + contact.phase))**6;
      points.add(x+view.x, y+view.y, contact.size*view.scale*(0.8 + 0.7*flash), 1, 0.66, 0.22,
        (0.10 + 0.75*flash)*contact.gain*gain*settled);
    }
    for (const puff of detail.puffs) {
      if (!on(puff.part)) continue;
      onLayer(puff);
      points.add(x+view.x, y+view.y, puff.size*view.scale, 1, 0.42, 0.06, 0.028*gain*settled);
    }

    for (const band of model.bands) {
      const { side, tilt, spin, inclination } = pose(band);
      const a = Math.cos(spin), b = Math.sin(spin);
      const c = Math.cos(tilt), s = Math.sin(tilt);
      const m = Math.cos(inclination), n = Math.sin(inclination);
      // Transform the half-plane test back to reference pixels. Both the
      // circuit geometry and the captured highlights follow this same pose.
      const slope = side*n/m;
      band.plane.set([-s*slope,c*slope,-c*b-s*side*a/m,-s*b+c*side*a/m]);
      if (!on(PART.rings)) continue;
      const railGain = 0.84*gain;
      const toModel = orient(band);
      // Appearing, a band is drawn round from one of its ends, its head bright.
      const later = side < 0 ? 0 : 0.35;
      const sweep = born === null ? 2 : born <= 0.08 + later ? -1 : 1.05*over(born, 0.08 + later, 1.2 + later);
      const round = t => side < 0 ? t : 1 - t;
      const head = t => born === null ? 1
        : 1 + 3.5*Math.max(0, 1 - (sweep - round(t))/0.16)*(1 - over(born, 1.5, 2.0));
      if (born !== null && born < 3.0 && sweep > 0) {       // spokes, only while he comes
        const fade = 1 - over(born, 1.8, 3.0);
        for (let k = 0; k <= 34; k++) {
          const t = k/34;
          if (round(t) > sweep) continue;
          const angle = Math.PI*t, far = band.radius;
          const spot = r => {
            project(...toModel({ x: r*Math.cos(angle), y: r*Math.sin(angle), z: 0 }));
            return [view.x, view.y];
          };
          const inner = spot(24), middle = spot(far*(0.45 + 0.25*part(k))), outer = spot(far);
          const light = fade*(0.10 + 0.22*part(k*7 + 3))*head(t);
          gold(...inner, ...middle, 0.8*view.scale, light*0.45);
          gold(...middle, ...outer, 1.2*view.scale, light);
        }
      }
      // A rail goes out as one piece: its middle decides for both its ends.
      function place(p, other = p) {
        let [qx, qy, qz] = toModel(p);
        const [mx, my, mz] = toModel({ x: (p.x + other.x)/2, y: (p.y + other.y)/2, z: (p.z + other.z)/2 });
        const len = Math.hypot(mx, my, mz);
        let push = 0;
        if (len > 188) {
          for (let i = 0; i < bursts.length; i++) {
            if (mx*burst[4*i] + my*burst[4*i+1] + mz*burst[4*i+2] > burst[4*i+3]*len) {
              push = Math.max(push, reach[i]);
            }
          }
        }
        const k = 1 + push/(Math.hypot(qx, qy, qz) || 1);
        project(qx*k, qy*k, qz*k);
      }
      for (const line of band.traces) {
        if (round(line.a.t) > sweep) continue;
        place(line.a, line.b);
        const ax = view.x, ay = view.y;
        place(line.b, line.a);
        const pulse = (0.5 + 0.5*Math.cos(line.a.t*17 - side*phase*4))**12;
        gold(ax,ay,view.x,view.y,line.width*view.scale,
          line.gain*(0.78 + 0.62*pulse + view.z/820)*railGain*head(line.a.t));
      }
      for (const pin of band.contacts) {
        if (round(pin.t) > sweep) continue;
        place(pin, pin.from);        // a contact stays on the end of its rail
        const flash = (0.5 + 0.5*Math.cos(pin.t*29 + side*phase*5))**8;
        spark(3.2 + 5.2*flash, (0.19 + flash)*railGain*head(pin.t));
      }
    }
    if (born !== null && born < 1.9 && on(PART.rings)) {    // sparks thrown off
      const light = over(born, 0, 0.12)*(1 - over(born, 0.7, 1.9));
      for (let i = 0; i < 130; i++) {
        const angle = TAU*part(i + 1), lift = 2*part(i*3 + 5) - 1;
        const r = 120 + 110*part(i*5 + 2) + 75*born*part(i*11 + 7);
        const flat = Math.sqrt(1 - lift*lift);
        project(r*flat*Math.cos(angle), r*lift, r*flat*Math.sin(angle));
        spark(2.0 + 4.0*part(i*13), light*(0.2 + 0.9*part(i*17))*(0.6 + 0.4*Math.sin(31*born + i)));
      }
    }

    // Small groups of moving signals wind around the tilted interior.
    if (on(PART.circuits)) for (const path of model.paths) {
      const angle = path.speed*phase + 0.24*engine.pitch;
      const c = Math.cos(angle), s = Math.sin(angle);
      const lit = 1.5 + 0.8*path.phase/TAU;
      const light = (0.23 + 0.77*(0.5 + 0.5*Math.cos(phase*3 + path.phase))) * path.gain*gain*0.87
        *cue(lit, lit + 0.4);
      if (!light) continue;
      const axis = -0.64 + 0.45*Math.sin(path.phase*3);
      const ux = Math.cos(axis), uy = Math.sin(axis);
      let ax, ay, i = 0;
      for (const p of path.nodes) {
        const along = c*p.x + s*p.z;
        project(ux*along - uy*p.y, ux*p.y + uy*along, c*p.z - s*p.x);
        const k = light*(0.88 + view.z/600);
        // Step along the screen axes of the model so the traces turn square.
        if (i > 0) {
          const cx = view.x, cy = view.y;
          const last = path.nodes[i-1];
          const along0 = c*last.x + s*last.z;
          const lx = ux*along0 - uy*last.y, ly = ux*last.y + uy*along0, lz = c*last.z - s*last.x;
          project(ux*along - uy*p.y, ly, (lz + c*p.z - s*p.x)/2);
          const mx = view.x, my = view.y;
          gold(ax,ay,mx,my,0.9+p.light, k*(0.26 + p.light));
          gold(mx,my,cx,cy,0.9+p.light, k*(0.26 + p.light));
          view.x = cx; view.y = cy;
        }
        i++;
        if (p.light > 0.18) {
          const h = p.size*0.36*view.scale;
          gold(view.x-h, view.y, view.x+h, view.y, h*0.62, k*p.light*1.5);
        }
        ax = view.x;
        ay = view.y;
      }
    }

    // Fine fan of signal paths over the core. Each follows part of a bent
    // diagonal then ends at a bright contact on the surrounding circuitry.
    const tilt = -0.63 + 0.08*Math.sin(phase*2) + 0.17*engine.pitch;
    const c = Math.cos(tilt), s = Math.sin(tilt);
    if (on(PART.fan)) for (let strand = 0; strand < 78; strand++) {
      let ax, ay;
      const offset = strand * 2.4;
      const angle = offset + phase;
      const reach = 95 + 60*Math.cos(3.2*offset + phase);
      const depth = 98*Math.sin(angle);
      const spread = 0.15 + 0.85*(strand/77)**2;
      const grown = cue(1.7, 2.7);
      if (!grown) continue;
      for (let i = 0; i <= 28; i++) {
        const t = i/28;
        if (t > grown) break;
        const u = (2*t-1)*reach;
        const v = 12*Math.sin(angle*2.0) - 25*Math.sin(t*Math.PI) +
          spread*(u*Math.sin(angle)*0.84 + 24*Math.sin(t*7 + angle));
        const w = depth + 58*Math.sin(Math.PI*t)*Math.cos(offset);
        project(c*u - s*v,s*u + c*v,w);
        const pulse = (0.5 + 0.5*Math.cos(t*10 + offset - phase*5))**12;
        const light = (0.023 + pulse*0.41) * (1.0 - 0.73*spread) *
          (0.85 + voice + 0.55*accent)*0.60 * Math.sin(Math.PI*t)
          * Math.min(1, 0.25 + Math.hypot(view.x, view.y)/70);
        if (i) gold(ax,ay,view.x,view.y,1.15,light);
        if (pulse > 0.88) spark(6,light);
        ax = view.x;
        ay = view.y;
      }
    }
    const spread = 1 + 0.09*voice + 0.04*accent;
    if (on(PART.swarm)) for (const [index, chip] of model.chips.entries()) {
      let a = chip.angle + chip.turns*phase;
      const due = 1.3 + 0.9*part(index);
      const here = cue(due, due + 0.8);
      if (!here) continue;
      // Flying in from outside; leaving, spiralling down into the core.
      const r = chip.radius*spread*(leaving ? here : 1 + 1.4*(1 - here));
      if (leaving) a += 3*(1 - here);
      const flat = Math.cos(chip.lift), up = Math.sin(chip.lift);
      let cx = r*flat*Math.cos(a), cy = r*up + 0.34*r*Math.sin(a), cz = r*flat*Math.sin(a);
      let order = 1;
      if (think.orbit > 0) {      // the swarm falls into three tilted orbits
        const lane = index % 3, [e, f] = ORBITS[lane], radius = 100 + 34*lane;
        const at = Math.floor(index/3)*TAU/100 + mind.clock*(2.2 - 0.55*lane)*(lane === 1 ? -1 : 1);
        const u = radius*Math.cos(at), v = radius*Math.sin(at), k = think.orbit;
        cx += (e[0]*u + f[0]*v - cx)*k; cy += (e[1]*u + f[1]*v - cy)*k; cz += (e[2]*u + f[2]*v - cz)*k;
        // A bright stretch runs along each orbit.
        order = 1 + k*(0.25 + 1.6*Math.max(0, Math.cos(at - mind.clock*4.5*(lane === 1 ? -1 : 1)))**8);
      }
      // Edges stay square to the model's axes.
      const wide = Math.abs(Math.cos(a)) > 0.62;
      const l = chip.length, lit = chip.light*gain*(0.55 + 0.45*Math.cos(phase*9 + chip.flicker))*order
        *here*(1 + 6*here*(1 - here));
      const edge = (x0,y0,x1,y1,w,k) => {
        project(cx+x0, cy+y0, cz);
        const px = view.x, py = view.y;
        project(cx+x1, cy+y1, cz);
        gold(px,py,view.x,view.y,w*view.scale,k);
      };
      if (chip.hollow) {
        const h = l*0.55, k = 0.62*lit;
        edge(-h,-h,h,-h,1.0,k); edge(h,-h,h,h,1.0,k);
        edge(h,h,-h,h,1.0,k); edge(-h,h,-h,-h,1.0,k);
      } else if (wide) {
        edge(-l/2,0,l/2,0,chip.width,0.55*lit);
      } else {
        edge(0,-l/2,0,l/2,chip.width,0.55*lit);
      }
    }

    // The orbits themselves, each with a bright head running round it.
    if (think.orbit > 0 && on(PART.swarm)) ORBITS.forEach(([e, f], lane) => {
      const radius = 100 + 34*lane, way = lane === 1 ? -1 : 1, head = mind.clock*4.5*way;
      let ax, ay;
      for (let i = 0; i <= 96; i++) {
        const at = i*TAU/96, u = radius*Math.cos(at), v = radius*Math.sin(at);
        project(e[0]*u + f[0]*v, e[1]*u + f[1]*v, e[2]*u + f[2]*v);
        // Behind the head its trail fades out.
        const behind = (((head - at)*way % TAU) + TAU) % TAU;
        const light = think.orbit*(0.16 + 1.9*Math.exp(-behind/0.55))*cue(2.2, 3.2);
        if (i) gold(ax, ay, view.x, view.y, (1.6 + 2.6*Math.exp(-behind/0.55))*view.scale, light);
        ax = view.x; ay = view.y;
      }
      project(...[0, 1, 2].map(c => radius*(e[c]*Math.cos(head) + f[c]*Math.sin(head))));
      spark(13, 1.1*think.orbit*cue(2.2, 3.2));
    });

    // A compact, hollow emitter with oblique rotating facets.
    if (!on(PART.core)) return;
    const ignite = leaving ? cue(0.12, 0.5) : cue(2.1, 2.5);
    if (born !== null) {
      const flash = Math.exp(-(((born - (leaving ? 0.36 : 2.4))/(leaving ? 0.13 : 0.2))**2));
      points.add(x,y,330*SIZE,1,0.55,0.14,0.22*flash);
      points.add(x,y,110*SIZE,1,0.90,0.66,1.3*flash);
    }
    if (!ignite) return;
    for (let j = 0; j < 42; j++) {
      const t = j*2.4 + phase*2 + mind.core.angle;
      const r = (38 + 9*Math.sin(5.1*j)) * (1 + 0.19*voice);
      const z = r*Math.sin(t);
      let ax, ay;
      for (let i = 0; i <= 9; i++) {
        const a = i*0.085 + j*1.72 + phase;
        const u = Math.cos(a)*r*Math.cos(t);
        const v = Math.sin(a)*r*Math.cos(t);
        project(c*u-s*v,s*u+c*v,z);
        if (i) gold(ax,ay,view.x,view.y,3.0, (0.60 + 0.28*Math.sin(j)) * (1 + voice) * ignite);
        if (i === 0) spark(4.2,0.18*gain*ignite);
        ax = view.x;
        ay = view.y;
      }
    }
    points.add(x,y,(246+45*voice+60*beat)*SIZE,1,0.44,0.08,(0.036+0.16*voice+0.07*beat)*ignite);
    points.add(x,y,(92+32*voice+30*beat)*SIZE,1,0.62,0.23,(0.20+0.40*voice+0.42*accent+0.30*beat)*ignite);
    points.add(x,y,(27+18*voice+12*beat)*SIZE,1,0.86,0.55,(0.75+accent+0.6*beat)*ignite);
  }
  global.HoloJarvis = { build, draw, ARRIVES };
})(window);
