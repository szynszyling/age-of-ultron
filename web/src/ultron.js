/* Ultron — a solid 3D construction rebuilt from the lab shots: a low nexus,
   a rose of crumpled membrane lobes, curved veils, a faceted dome with data
   walls lying on it, a vein network on the floor. Everything is real geometry,
   so every angle shows the same object. */
(function (global) {
  'use strict';
  const { TAU, LOOP_SECONDS, mulberry32 } = global.HoloGL;

  // Model units: x right, y down, z toward the viewer.
  const FLOOR = 100;                  // where the floor network is first drawn
  const DOME = 360;                   // radius of the cloud: he is a ball
  const NEXUS = [0, 0, 0];             // the core: the centre of everything
  const SWELL = 1.26;                 // size of the rose
  const TILT = 0.36;                  // the film camera looks down on him

  const add = (a, b, k = 1) => [a[0] + b[0]*k, a[1] + b[1]*k, a[2] + b[2]*k];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
  const cross = (a, b) => [a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0]];
  const unit = a => { const k = 1/(Math.hypot(a[0], a[1], a[2]) || 1); return [a[0]*k, a[1]*k, a[2]*k]; };

  // Smooth value noise for the folds of the membranes.
  function makeNoise(random) {
    const table = Float32Array.from({ length: 32*32*32 }, random);
    const at = (x, y, z) => table[((x & 31) + 32*(y & 31) + 1024*(z & 31))];
    return (x, y, z) => {
      const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
      let u = x - i, v = y - j, w = z - k;
      u = u*u*(3 - 2*u); v = v*v*(3 - 2*v); w = w*w*(3 - 2*w);
      const plane = d => (at(i, j, k + d)*(1 - u) + at(i + 1, j, k + d)*u)*(1 - v)
        + (at(i, j + 1, k + d)*(1 - u) + at(i + 1, j + 1, k + d)*u)*v;
      return plane(0)*(1 - w) + plane(1)*w;
    };
  }

  // The shell bulges and sags; it is no perfect bowl.
  const lump = (theta, elevation) => 1 + (0.032*Math.sin(3*theta + 1.3)
    + 0.022*Math.sin(5*theta - 0.4 + 3*elevation) + 0.020*Math.sin(2*theta + 4.1*elevation))*Math.cos(elevation);

  // A point of the dome: azimuth (0 faces the viewer), elevation, radius.
  function domePoint(theta, elevation, r = 1) {
    const c = Math.cos(elevation);
    r *= lump(theta, elevation);
    return [r*DOME*c*Math.sin(theta), -r*DOME*Math.sin(elevation), r*DOME*c*Math.cos(theta)];
  }

  // His one colour, the azure of the lab shots. Whatever is drawn keeps only its
  // brightness from the colours below, so this line alone sets the hue.
  const HUE = [0.012, 0.36, 1.0];
  const LUMA = [0.2126, 0.7152, 0.0722];
  const inHue = c => {
    const k = (c[0]*LUMA[0] + c[1]*LUMA[1] + c[2]*LUMA[2])/(HUE[0]*LUMA[0] + HUE[1]*LUMA[1] + HUE[2]*LUMA[2]);
    return HUE.map(v => v*k);
  };

  // Kinds, shared with the shaders.
  const PETAL = 0, VEIL = 1, FACET = 2, WALL = 3, HALO = 4, FLOORWEB = 5, SLAT = 6;

  // ---------------------------------------------------------------- membranes
  const MESH_FLOATS = 14; // position3 normal3 uv2 look4(kind seed gain deep) move2
  function meshBuilder() {
    const data = [], index = [];
    // `at(u, v)` gives a point of the sheet, u and v running 0..1.
    function sheet(nu, nv, at, uvw, uvh, look, move = 0) {
      const base = data.length/MESH_FLOATS;
      for (let j = 0; j <= nv; j++) {
        for (let i = 0; i <= nu; i++) {
          const u = i/nu, v = j/nv, e = 0.004;
          const p = at(u, v);
          const du = sub(at(Math.min(1, u + e), v), at(Math.max(0, u - e), v));
          const dv = sub(at(u, Math.min(1, v + e)), at(u, Math.max(0, v - e)));
          let n = cross(du, dv);
          if (Math.hypot(...n) < 1e-6) n = sub(p, NEXUS);
          n = unit(n);
          data.push(p[0], p[1], p[2], n[0], n[1], n[2], u*uvw, v*uvh, ...look, move, 0);
        }
      }
      for (let j = 0; j < nv; j++) {
        for (let i = 0; i < nu; i++) {
          const a = base + j*(nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
          index.push(a, b, c, c, b, d);
        }
      }
    }
    function triangle(a, b, c, look) {
      const base = data.length/MESH_FLOATS;
      const n = unit(cross(sub(b, a), sub(c, a)));
      // The first corner is the middle of a facet, so uv.x runs to 1 at its rim.
      [a, b, c].forEach((p, i) => data.push(p[0], p[1], p[2], n[0], n[1], n[2],
        i ? 1 : 0, i === 2 ? 1 : 0, ...look, 0, 0));
      index.push(base, base + 1, base + 2);
    }
    return { data, index, sheet, triangle };
  }

  // ------------------------------------------------------------------- lines
  const LINE_FLOATS = 16; // a3 b3 size4(widthA widthB alongA alongB) color4 look2(seed kind)
  const VEIN = 0, SPOKE = 1, EDGE = 2, ROOT = 3, DASH = 4, ROSE = 5;   // ROSE: a vein of the rose
  const CORE = 6, MOTE = 7;                 // trash round the core; a dash of dust
  const LIP = 8;                            // the edge of a petal of the rose
  function lineBuilder() {
    const data = [];
    function line(a, b, wa, wb, s0, s1, color, alpha, seed, kind) {
      data.push(a[0], a[1], a[2], b[0], b[1], b[2], wa, wb, s0, s1,
        color[0], color[1], color[2], alpha, seed, kind);
    }
    function path(points, wa, wb, color, alpha, seed, kind) {
      for (let i = 1; i < points.length; i++) {
        const t0 = (i - 1)/(points.length - 1), t1 = i/(points.length - 1);
        line(points[i - 1], points[i], wa + (wb - wa)*t0, wa + (wb - wa)*t1,
          t0, t1, color, alpha, seed, kind);
      }
    }
    return { data, line, path };
  }

  // ------------------------------------------------------------------ points
  const DOT_FLOATS = 10; // position3 size1 color4 look2(seed square)
  function dotBuilder() {
    const data = [];
    function addDot(p, size, color, alpha, seed, square) {
      data.push(p[0], p[1], p[2], size, color[0], color[1], color[2], alpha, seed, square);
    }
    return { data, add: addDot };
  }

  const CYAN = [0.03, 0.72, 0.90], TEAL = [0.04, 0.86, 0.80], PALE = [0.34, 0.98, 1.0],
    BLUE = [0.012, 0.20, 0.95], SKY = [0.02, 0.42, 1.0], WHITE = [0.64, 1.0, 1.0];

  // ----------------------------------------------------------------- scaffold
  // What holds a second floor up: struts, wires, nodes and short uprights, laid
  // all round the grid and shown only under a panel that has one.
  const DECOR_FLOATS = 13;  // end3 end3 grid3(angle arc ring) look4(liftA liftB seed kind)
  function layScaffold(random) {
    const data = [], span = (a, b) => a + (b - a)*random();
    const piece = (angle, arc, a, b, liftA, liftB, kind) => data.push(...a, ...b,
      angle, arc, RING*Math.cos(elevationAt(arc)), liftA, liftB, random(), kind);
    for (let arc = -500; arc <= 500; arc += 21) {
      const ring = RING*Math.cos(elevationAt(arc)), count = Math.round(TAU*ring/27);
      for (let i = 0; i < count; i++) {
        const angle = (i + span(-0.4, 0.4))*TAU/count, at = arc + span(-9, 9);
        const here = shellPoint(angle, elevationAt(at));
        if (random() < 0.34) piece(angle, at, here, here, 1.062, span(1.11, 1.165), 0);    // strut
        if (random() < 0.34) {                                                           // wire
          const level = [1.085, 1.115, 1.14][Math.floor(3*random())], reach = span(18, 56);
          const there = random() < 0.6 ? shellPoint(angle + reach/ring, elevationAt(at))
            : shellPoint(angle + span(-12, 12)/ring, elevationAt(at + reach));
          if (random() < 0.35) piece(angle, at, here, there, 1.066, span(1.115, 1.165), 1);   // brace
          else piece(angle, at, here, there, level, level, 1);
        }
        for (let n = 0; n < 2; n++) {                                                    // node
          if (random() < 0.45) continue;
          const level = span(1.07, 1.165), off = shellPoint(angle + span(-13, 13)/ring, elevationAt(at + span(-10, 10)));
          piece(angle, at, off, off, level, level + 0.006, 2);
        }
        if (random() < 0.4) {                                                            // upright
          const level = span(1.07, 1.14), off = shellPoint(angle + span(-13, 13)/ring, elevationAt(at));
          piece(angle, at, off, off, level, level + span(0.014, 0.036), 3);
        }
      }
    }
    return data;
  }

  // ------------------------------------------------------------------ anatomy
  // The rose round the core, eight lobes spread evenly over a ball:
  // [direction, distance, radius, opening, seed, gain, deep]
  const toward = (azimuth, elevation) => {
    const a = azimuth*Math.PI/180, e = elevation*Math.PI/180;
    return [Math.cos(e)*Math.sin(a), -Math.sin(e), Math.cos(e)*Math.cos(a)];
  };
  const LOBES = [
    [toward( -62, -30), 84, 88, 1.95,  1.3, 1.00, 0.05],
    [toward(  66,  30), 86, 88, 1.90,  2.9, 1.00, 0.00],
    [toward(  20, -36), 82, 86, 1.80,  4.1, 0.95, 0.10],
    [toward( 156,  36), 90, 90, 1.95,  5.7, 0.80, 0.90],
    [toward( -24,  38), 86, 80, 1.90,  7.2, 0.95, 0.25],
    [toward(-108,  28), 88, 86, 1.90,  8.8, 0.76, 0.45],
    [toward( 112, -34), 88, 86, 1.90,  9.9, 0.80, 0.30],
    [toward(-156, -34), 86, 84, 1.85, 11.4, 0.76, 0.30],
  ];
  // The travelling panels, and how strongly each one shines.
  const PANEL_GAINS = [1.00, 0.95, 0.95, 0.90];
  const PANELS = PANEL_GAINS.length;
  const DOUBLED = [0, 2];             // these start the round with a second floor
  const PANEL_SECONDS = 36;           // their own round: one turn of the model
  const APART = 1.18;                 // radians between panel middles, never less
  const SPOKEN = 24;                  // fine strands to each panel while he speaks
  const STRANDS = SPOKEN + 12;        // and with the ones that only come out while he thinks
  const IDLE = 5;                     // and how many of them stay out when he is quiet
  const DUST = 0.90;                  // how far out the dust rides, of where it first did
  const CAGE = 0.91;                  // and the cage
  // The named layers, inside out; the viewer can switch each off (one bit each).
  const RING_AXIS = [0.344, 0.899, 0.270];   // the dust's ring while he thinks leans this way
  const RING_SHINE = 1/3;             // and how much that ring glows
  const PART = { core: 1, rose: 2, cage: 4, dust: 5, floor1: 6, struts: 7, floor2: 8, arms: 9, under: 10 };
  const LAYERS = [['1', 'Core', PART.core], ['2', 'Rose', PART.rose], ['4', 'Cage', PART.cage], ['5', 'Dust', PART.dust], ['6', 'Floor 1', PART.floor1], ['7', 'Struts', PART.struts],
    ['8', 'Floor 2', PART.floor2], ['A', 'Arms', PART.arms], ['U', 'Underweb', PART.under]];
  const RIPPLERS = 6, RIPPLE = 0.7;   // strands per panel whose data ripples it, and for how long
  // Pale stacked slats standing on the upper lobes.
  const SLATS = [[-60, 62, 40, 22, 0.78, -0.42, 0.66], [72, 46, 28, 18, 0.74, 0.34, 0.55]];

  // --------------------------------------------------------------- brick shell
  // One wall of holo bricks closes right round him, top and bottom. The panels
  // are windows that travel over it, along its courses and across them.
  const BLOCK_FLOATS = 18;  // centre3 across3 up3 out3 grid3(angle arc ring) key1 open2
  const ROW = 7.8;                    // height of one course
  const SHELL = 1.07, RING = SHELL*DOME*0.99, POLE = 1.40;

  function shellPoint(theta, elevation) {
    const c = Math.cos(elevation);
    return [SHELL*DOME*c*Math.sin(theta), -SHELL*DOME*Math.sin(elevation), SHELL*DOME*c*Math.cos(theta)];
  }
  // Courses are spaced by distance along the meridian, up and down from the equator.
  function meridian(height) {
    const table = [0], step = POLE/200;
    for (let i = 1; i <= 200; i++) {
      const e = (i - 0.5)*step;
      table.push(table[i - 1] + step*Math.hypot(RING*Math.sin(e), SHELL*height*Math.cos(e)));
    }
    return table;
  }
  const UPPER = meridian(DOME), LOWER = UPPER;
  function elevationAt(arc) {
    const table = arc >= 0 ? UPPER : LOWER, length = Math.min(Math.abs(arc), table[200]);
    let i = 1;
    while (i < 200 && table[i] < length) i++;
    return Math.sign(arc)*(i - 1 + (length - table[i - 1])/(table[i] - table[i - 1]))*POLE/200;
  }

  // Courses of long bricks, clusters of slivers and the odd L-shaped one.
  function layShell(random) {
    const data = [];
    const gap = 0.24*ROW, tall = 0.76*ROW;
    function brick(angle, arc, w, h, ring, key, openBottom, notch) {
      const e = elevationAt(arc), half = w/2/ring;
      const centre = shellPoint(angle, e);
      const across = sub(shellPoint(angle + half, e), shellPoint(angle - half, e)).map(v => v/2);
      const up = sub(shellPoint(angle, elevationAt(arc + h/2)), shellPoint(angle, elevationAt(arc - h/2)))
        .map(v => v/2);
      let out = unit(cross(across, up));
      if (dot(out, centre) < 0) out = out.map(v => -v);
      data.push(...centre, ...across, ...up, ...out, angle, arc, ring, key, openBottom, notch);
    }
    const low = -Math.floor(LOWER[200]/ROW), high = Math.floor(UPPER[200]/ROW);
    let taken = [];                   // stretches filled by the L-shapes below
    for (let j = low; j <= high; j++) {
      const arc = j*ROW, ring = RING*Math.cos(elevationAt(arc)), around = TAU*ring, next = [];
      const begin = random()*ROW*3, finish = begin + around;
      // Stretches already filled, as distances round this course.
      const full = taken.map(([angle, width]) => {
        const from = ((angle*ring - begin) % around + around) % around + begin;
        return [from, from + width*ring];
      }).sort((a, b) => a[0] - b[0]);
      let x = begin;
      while (x < finish - ROW*0.2) {
        const inside = full.find(([from, to]) => x >= from - gap && x < to + gap*0.5);
        if (inside) { x = inside[1] + gap; continue; }
        const ahead = full.find(([from]) => from > x);
        const room = Math.min(ahead ? ahead[0] - gap - x : Infinity, finish - gap - x);
        if (room < ROW*0.12) { x = ahead ? ahead[1] + gap : finish; continue; }
        const pick = random();
        if (pick < 0.17) {            // slivers
          const many = 1 + Math.floor(3*random());
          let used = 0;
          for (let k = 0; k < many; k++) {
            const w = ROW*(0.16 + 0.14*random());
            if (used + w > room) break;
            brick((x + used + w/2)/ring, arc, w, tall, ring, random(), 0, 0);
            used += w + gap;
          }
          x += used || room + gap;
          continue;
        }
        const w = Math.min(room, ROW*(0.85 + 2.15*random()));
        if (pick > 0.975 && w > ROW*2 && j < high) {
          const step = w*(0.4 + 0.15*random()), key = random();
          brick((x + w/2)/ring, arc, w, tall, ring, key, 0, step);
          brick((x + step/2)/ring, arc + (tall + ROW)/2, step, ROW, ring, key, 1, 0);
          next.push([x/ring, step/ring]);
        } else {
          brick((x + w/2)/ring, arc, w, tall, ring, random(), 0, 0);
        }
        x += w + gap;
      }
      taken = next;
    }
    return data;
  }

  // The four panels sit, and now and then one of them walks the grid to another
  // place: along a course, then across courses (or the other way about). Only
  // one ever moves at a time, on a way that keeps clear of the other three. After
  // a round each stands where, and as, another one began, so it still closes.
  const SHAPE = ['halfW', 'halfH', 'square', 'two', 'three', 'five'];
  const facing = ([angle, arc]) => {
    const e = elevationAt(arc), c = Math.cos(e);
    return [c*Math.sin(angle), -Math.sin(e), c*Math.cos(angle)];
  };
  const clearOf = (path, others) => path.slice(1).every(([b, v], k) => {
    const [a, u] = path[k];
    for (let i = 0; i <= 48; i++) {
      const here = facing([a + (b - a)*i/48, u + (v - u)*i/48]);
      if (others.some(o => Math.acos(Math.max(-1, Math.min(1, dot(here, facing(o))))) < APART)) return false;
    }
    return true;
  });
  // Four places spread like the corners of a tetrahedron, and one spare: each
  // panel in turn steps into the place the last one left.
  function planRoutes(random) {
    const snap = arc => Math.round(arc/ROW)*ROW;
    const up = elevation => snap(elevation*SHELL*DOME*0.995);
    const short = (from, to) => ((to - from) % TAU + 3*Math.PI) % TAU - Math.PI;
    for (let attempt = 0; attempt < 20000; attempt++) {
      const turn = random()*TAU;
      const homes = [[0, 1], [Math.PI, 1], [Math.PI/2, -1], [1.5*Math.PI, -1]]
        .map(([angle, side]) => [turn + angle, up(side*0.6155)]);
      const spare = [random()*TAU, up((random() - 0.5)*1.8)];
      const at = homes.slice(), moves = [];
      for (const [who, goal] of [[0, spare], [1, homes[0]], [2, homes[1]], [3, homes[2]], [0, homes[3]]]) {
        const [a, u] = at[who], b = a + short(a, goal[0]), v = goal[1];
        const ways = [[[a, u], [b, u], [b, v]], [[a, u], [a, v], [b, v]]];
        if (random() < 0.5) ways.reverse();
        const way = ways.find(path => clearOf(path, at.filter((_, i) => i !== who)));
        if (!way) break;
        moves.push({ who, way });
        at[who] = [b, v];
      }
      if (moves.length === 5) return { homes, moves };
    }
    throw new Error('no clear way for the panels');
  }
  function planWalks(random) {
    const form = () => ({            // never small
      halfW: 110 + 32*random(), halfH: 88 + 26*random(),
      square: 2.2 + 3.6*random(),
      two: 0.24*(random() - 0.5), three: 0.18*(random() - 0.5), five: 0.10*(random() - 0.5),
    });
    const { homes, moves } = planRoutes(random);
    const slots = PANEL_GAINS.map((gain, i) => ({ gain, form: form(), double: DOUBLED.includes(i) ? 1 : 0 }));
    const next = [3, 0, 1, 2];
    // When each move happens: long still spells between them, one move at a time.
    const lasts = moves.map(({ way }) => way.slice(1).map(([b, v], k) => {
      const [a, u] = way[k];
      const length = Math.abs(b - a)*RING*Math.cos(elevationAt(u)) + Math.abs(v - u);
      return length < 1 ? 0 : 0.7 + length/560;
    }));
    const moving = lasts.flat().reduce((total, v) => total + v, 0);
    const gaps = moves.map(() => 0.7 + 0.6*random());
    const stretch = (PANEL_SECONDS - moving)/gaps.reduce((total, v) => total + v, 0);
    const tracks = homes.map(home => ({ points: [home], times: [0] }));
    const stay = (track, when) => {
      if (when - track.times[track.times.length - 1] > 1e-6) {
        track.points.push(track.points[track.points.length - 1]);
        track.times.push(when);
      }
    };
    let clock = 0;
    moves.forEach(({ who, way }, n) => {
      clock += gaps[n]*stretch;
      stay(tracks[who], clock);
      way.slice(1).forEach((point, k) => {
        if (!lasts[n][k]) return;
        clock += lasts[n][k];
        tracks[who].points.push(point);
        tracks[who].times.push(clock);
      });
    });
    const walks = tracks.map((track, i) => {
      stay(track, PANEL_SECONDS);
      const from = slots[i], to = slots[next[i]];
      // A slow change of size and shape every few seconds.
      const forms = [{ at: 0, ...from.form }];
      for (let k = 1; k < 8; k++) forms.push({ at: (k + 0.4*(random() - 0.5))/8, ...form() });
      forms.push({ at: 1, ...to.form });
      return { points: track.points, times: track.times.map(v => v/PANEL_SECONDS), forms, from, to, next: next[i] };
    });
    walks.forEach((walk, i) => { walks[walk.next].prev = i; });
    return walks;
  }
  const ease = f => f*f*(3 - 2*f);
  // Damped at both ends: gathers way gently and settles gently.
  const damped = f => f*f*f*(f*(6*f - 15) + 10);
  // Where a panel is, how big, and what shape, at this point of its round.
  function walkAt(walk, loop) {
    const t = ((loop % 1) + 1) % 1;
    let i = 1;
    while (i < walk.times.length - 1 && walk.times[i] < t) i++;
    const f = damped((t - walk.times[i - 1])/(walk.times[i] - walk.times[i - 1]));
    const [a, u] = walk.points[i - 1], [b, v] = walk.points[i];
    let k = 1;
    while (k < walk.forms.length - 1 && walk.forms[k].at < t) k++;
    const before = walk.forms[k - 1], after = walk.forms[k];
    const g = ease((t - before.at)/(after.at - before.at));
    const at = { angle: a + (b - a)*f, arc: u + (v - u)*f, gain: walk.from.gain + (walk.to.gain - walk.from.gain)*t };
    for (const key of SHAPE) at[key] = before[key] + (after[key] - before[key])*g;
    // A second floor comes or goes half way round, brick by brick.
    at.double = walk.from.double + (walk.to.double - walk.from.double)*ease(Math.max(0, Math.min(1, (t - 0.45)*10)));
    return at;
  }
  // A little way back along the same path, so bricks linger where an arm has been.
  const LAGS = [0, 0.24/PANEL_SECONDS, 0.50/PANEL_SECONDS];
  function trailAt(walks, i, loop, lag) {
    let t = ((loop % 1) + 1) % 1 - lag, walk = walks[i];
    if (t < 0) { t += 1; walk = walks[walk.prev]; }
    return walkAt(walk, t);
  }
  const chance = (a, b, c) => {
    let h = Math.imul(a + 1, 0x27d4eb2d) ^ Math.imul(b + 1, 0x165667b1) ^ Math.imul(c + 1, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0)/4294967296;
  };
  // When each walk is on the move, in seconds of its round.
  function movesOf(walk) {
    if (!walk.moves) {
      walk.moves = [];
      for (let k = 1; k < walk.points.length; k++) {
        const [a, u] = walk.points[k - 1], [b, v] = walk.points[k];
        if (a === b && u === v) continue;
        const from = walk.times[k - 1]*PANEL_SECONDS, to = walk.times[k]*PANEL_SECONDS;
        const last = walk.moves[walk.moves.length - 1];
        if (last && from - last[1] < 1e-3) last[1] = to; else walk.moves.push([from, to]);
      }
    }
    return walk.moves;
  }
  // Before its panel sets off a strand lets go and draws back into the core, one
  // after another; once the panel has settled they reach out from the core and
  // plug back in. Returns how far out it is, plus a spark just after it seats.
  const LET_GO = 0.35, REACH_OUT = 1.2;
  function plugged(moves, j, second) {
    const lead = j < IDLE ? j*0.15 : 0.1 + (j - IDLE)*0.03;
    for (const [from, to] of moves) {
      const off = from - 1.0 + lead, on = to + 0.05 + lead*1.3;
      if (second <= off || second >= on + REACH_OUT + 0.6) continue;
      if (second < on) return 1 - ease(Math.min(1, (second - off)/LET_GO));
      const since = second - on - REACH_OUT;
      return since < 0 ? ease((second - on)/REACH_OUT) : 1 + Math.exp(-since/0.1);
    }
    return 1;
  }
  const smooth = (a, b, v) => ease(Math.max(0, Math.min(1, (v - a)/(b - a))));
  // A random point of the panel for each strand, a new one at each step of the
  // weaving clock, gliding between them.
  function landings(walks, i, engine, ends, spots, tones) {
    const roam = engine.ultron.roam, at = roam.pose(i, engine, 0);
    const weave = engine.weave || { clock: 0, out: 0 };
    const key = roam.key(i, engine);
    const ring = RING*Math.cos(elevationAt(at.arc));
    // Where the voice sits, from deep (the middle of the panel) to sharp (its edge).
    const sharp = Math.max(0, Math.min(1, ((engine.ultronPitch ?? 0.6) - 0.46)/0.34));
    for (let j = 0; j < STRANDS; j++) {
      const step = weave.clock + (j*0.618) % 1, n = Math.floor(step);
      const glide = ease(Math.max(0, Math.min(1, (step - n - 0.20)/0.80)));
      const spot = m => {
        const radius = 0.94*Math.sqrt(chance(key, j, 2*m)), turn = TAU*chance(key, j, 2*m + 1);
        return [radius*Math.cos(turn), radius*Math.sin(turn)];
      };
      const [u, v] = spot(n), [p, q] = spot(n + 1);
      const du = u + (p - u)*glide, dv = v + (q - v)*glide;
      const angle = at.angle + du*at.halfW/ring, arc = at.arc + dv*at.halfH;
      const k = i*STRANDS + j;
      ends.set([...shellPoint(angle, elevationAt(arc)), roam.strand(i, j, engine)], k*4);
      spots.set([angle, arc], k*2);
      const zone = Math.exp(-((((du*du + dv*dv)/0.8836 - sharp)/0.26)**2));
      tones[j*4 + i] = 1 + weave.out*(0.40 + 1.9*zone - 1);
    }
  }
  // The data's own clockwork, as the shader draws it: when the last bit of an
  // outward strand reached its panel, and how strong it was.
  function arrival(j, phase, offset, talk) {
    const pace = j % 6 < 2 ? 0 : (j % 6 < 4 ? 1 : 2);
    const slots = 2.2 + 0.3*pace, turns = 9 + 2*pace;
    const q = slots - phase*turns/TAU + offset + j*0.37;
    const since = ((0.74 - q) % 1 + 1) % 1;
    const slot = ((Math.round(q + since - 0.74) % turns) + turns) % turns;
    const luck = (Math.fround((slot*37 + j*61 + 11)*0.6180339887)) % 1;
    const level = 0.36 + 0.56*smooth(0.04, 0.55, talk);
    return { age: since/turns*LOOP_SECONDS,
      strength: smooth(luck - 0.12, luck + 0.04, level)*(0.55 + 0.45*((luck*13) % 1)) };
  }
  function ripples(i, engine, phase, sweepX, ends, spots, out) {
    const talk = engine.ultronSwell || 0, shown = engine.weave ? engine.weave.out : 0;
    for (let n = 0; n < RIPPLERS; n++) {
      const j = 4*n, k = i*STRANDS + j;
      const { age, strength } = arrival(j, phase, sweepX*0.013, talk);
      const order = j < IDLE ? -1 : ((j - IDLE)*0.618) % 1;
      const out_ = order < 0 ? 1 : smooth(0.86, 1.0, Math.max(0, Math.min(1, shown*1.7 - order*0.7))*1.14);
      const fade = Math.max(0, 1 - age/RIPPLE);
      const home = ends[k*4 + 3] >= 1 ? 1 : 0;
      out.set([spots[k*2], spots[k*2 + 1], age, strength*fade*fade*out_*home*(0.55 + 0.45*smooth(0.04, 0.55, talk))],
        (i*RIPPLERS + n)*4);
    }
  }
  // The dust has no home. Each panel is a gravitational attractor: a grain
  // falls towards the nearest, goes into orbit at its own distance (which keeps
  // a cloud from collapsing to a dot), trails a panel that leaves and is taken
  // over by another that passes. Position and velocity live on the GPU; time
  // goes forward in equal steps, so the same moment always looks the same.
  const FALL = 0.28, INERTIA = 1.1, DUST_STEP = 1/60, DUST_WARM = 30, UNDER_PANEL = 392;
  const STRAYS = 0.14, REACH = 0.40;     // share that drifts free; spread of a cloud
  const pullVS = () => `#version 300 es
precision highp float;
layout(location=0) in vec4 aAt;     // direction from the core, distance
layout(location=1) in vec4 aVel;    // velocity round the ball, how deep in a pull
layout(location=2) in vec4 aTrait;  // distance it started at, fall speed, orbit, turning
uniform vec3 uPull[${PANELS}];      // where the panels are
uniform float uHold[${PANELS}];     // how much of each is there to pull
uniform float uVortex;              // thinking: how far the dust has taken to a ring
uniform float uBurst;               // appearing: seconds since he began; below 0, he is there
uniform float uLeaving;             // 1: that clock is running backwards
out vec4 vAt;
out vec4 vVel;
void main() {
  const float h = ${glsl(DUST_STEP)};
  vec3 d = aAt.xyz, v = aVel.xyz;
  vec3 toward[${PANELS}];
  float gap[${PANELS}];
  float nearest = 4.0;
  for (int i = 0; i < ${PANELS}; i++) {
    vec3 c = uPull[i];
    float cd = dot(c, d);
    vec3 to = c - d*cd;
    toward[i] = to/(length(to) + 1e-5);
    gap[i] = mix(2.0, sqrt(max(2.0 - 2.0*cd, 0.0)), uHold[i]);
    nearest = min(nearest, gap[i]);
  }
  // The nearest holds it; hand-over is gradual where two are about as near.
  vec3 want = vec3(0.0);
  float total = 0.0;
  for (int i = 0; i < ${PANELS}; i++) {
    float hold = exp(-(gap[i] - nearest)/0.09);
    want += hold*(toward[i]*aTrait.y*tanh((gap[i] - aTrait.z)/0.35)
      + cross(toward[i], d)*aTrait.w*min(gap[i], aTrait.z));
    total += hold;
  }
  want /= total;
  if (aTrait.y < 0.0) {              // a stray: barely pulled, wandering its own way
    float n = float(gl_VertexID) + 1.0;
    vec3 axis = normalize(sin(n*vec3(12.9898, 78.233, 37.719)));
    want = cross(axis, d)*(-aTrait.y) + want*0.08;
  }
  if (uVortex > 0.0) {
    float n = float(gl_VertexID);
    vec3 axis = vec3(${RING_AXIS.join(', ')});
    float lane = (fract(n*0.6180339887) - 0.5)*(fract(n*0.7548776662) - 0.5)*0.9;
    vec3 ring = cross(axis, d)*(0.55 + 0.45*fract(n*0.5698402910)) - (axis - d*dot(d, axis))*(dot(d, axis) - lane)*3.0;
    want = mix(want, ring, uVortex);
  }
  // Appearing: grain after grain is shot from the core, and only when it has
  // flown does the pull of the panels come over it, gently.
  float age = 0.0;
  if (uBurst >= 0.0) {
    age = uBurst - (1.45 + 1.1*fract(float(gl_VertexID)*0.6180339887));
    want *= clamp((age - 1.0)/0.9, 0.0, 1.0);
  }
  v += (want - v)*mix(${glsl(INERTIA)}, 3.5, uVortex)*h;
  v -= d*dot(v, d);
  d = normalize(d + v*h);
  float near = exp(-nearest*nearest/0.49);
  float far = aAt.w + (mix(aTrait.x, ${glsl(UNDER_PANEL)}, near*0.8) - aAt.w)*2.5*h;
  if (uBurst >= 0.0 && age < 1.9 && (age < 0.7 || uLeaving > 0.5)) {
    // Four streams, towards the corners of a pyramid: one up (-y), three below.
    int stream = gl_VertexID % 4;
    float turn = 0.5236 + 2.0944*float(stream - 1);
    vec3 axis = stream == 0 ? vec3(0.0, -1.0, 0.0)
      : vec3(0.94281*cos(turn), 0.33333, 0.94281*sin(turn));
    float n = float(gl_VertexID) + 1.0;
    vec3 scatter = fract(sin(n*vec3(12.9898, 78.233, 37.719))*43758.5453) - 0.5;
    if (age < 0.7) {
      float x = clamp(age/0.7, 0.0, 1.0), gone = x*(2.0 - x);     // of the way to its layer
      far = mix(4.0, aTrait.x, gone);
      // Tight as it leaves the core, opening out ever more as it nears its layer,
      // and still drifting apart as it gets there.
      d = normalize(axis + (0.07 + 1.25*gone*gone*gone)*scatter);
      v = (d*dot(d, axis) - axis)*0.55*gone*gone;
    } else {
      // Leaving: it gathers from wherever it has got to, and is at the outer end
      // of its stream just as its turn to be drawn back comes.
      float pull = clamp(2.0*h/(age - 0.7 + h), 0.0, 1.0)*clamp((1.9 - age)/0.3, 0.0, 1.0);
      d = normalize(mix(d, normalize(axis + 1.32*scatter), pull));
      far = mix(far, aTrait.x, pull);
      v *= 1.0 - pull;
    }
  }
  vAt = vec4(d, far);
  vVel = vec4(v, near);
}`;
  const PULL_FS = `#version 300 es
precision highp float;
out vec4 fragColor;
void main() { fragColor = vec4(0.0); }`;

  class DustCloud {
    constructor(gl, dust) {
      this.gl = gl;
      this.dots = dust.dots.length/DOT_FLOATS;
      this.dashes = dust.dashes.length/LINE_FLOATS;
      this.count = this.dots + this.dashes;
      const random = mulberry32(0x44555354), home = new Float32Array(8*this.count);
      const trait = new Float32Array(4*this.count);
      for (let n = 0; n < this.count; n++) {
        let at;
        if (n < this.dots) at = Array.from(dust.dots.subarray(n*DOT_FLOATS, n*DOT_FLOATS + 3));
        else {
          const row = dust.dashes.subarray((n - this.dots)*LINE_FLOATS);
          at = [(row[0] + row[3])/2, (row[1] + row[4])/2, (row[2] + row[5])/2];
        }
        const far = Math.hypot(...at), way = unit(at);
        home.set([way[0], way[1], way[2], far], n*8);
        // Orbits spread like a bell curve: a cloud thickest near its panel that
        // thins away, with no hard edge. A negative fall speed marks a stray.
        const orbit = Math.min(1.25, REACH*Math.sqrt(-2*Math.log(1 - 0.999*random())));
        const stray = random() < STRAYS;
        trait.set([far, stray ? -(0.04 + 0.07*random()) : FALL*(0.6 + 0.8*random()), orbit,
          0.10 + 0.26*random()], n*4);
      }
      this.home = home;

      const compile = (type, source) => {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
        return shader;
      };
      this.program = gl.createProgram();
      gl.attachShader(this.program, compile(gl.VERTEX_SHADER, pullVS()));
      gl.attachShader(this.program, compile(gl.FRAGMENT_SHADER, PULL_FS));
      gl.transformFeedbackVaryings(this.program, ['vAt', 'vVel'], gl.INTERLEAVED_ATTRIBS);
      gl.linkProgram(this.program);
      if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(this.program));
      this.pull = gl.getUniformLocation(this.program, 'uPull');
      this.vortex = gl.getUniformLocation(this.program, 'uVortex');
      this.hold = gl.getUniformLocation(this.program, 'uHold');
      this.burst = gl.getUniformLocation(this.program, 'uBurst');
      this.leave = gl.getUniformLocation(this.program, 'uLeaving');

      const buffer = (data, usage) => {
        const b = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.bufferData(gl.ARRAY_BUFFER, data, usage);
        return b;
      };
      const attribute = (slot, size, floats, offset, divisor) => {
        gl.enableVertexAttribArray(slot);
        gl.vertexAttribPointer(slot, size, gl.FLOAT, false, floats*4, offset*4);
        gl.vertexAttribDivisor(slot, divisor);
      };
      this.state = [buffer(home, gl.DYNAMIC_COPY), buffer(home, gl.DYNAMIC_COPY)];
      const traits = buffer(trait, gl.STATIC_DRAW);
      const stillDots = buffer(dust.dots, gl.STATIC_DRAW), stillDashes = buffer(dust.dashes, gl.STATIC_DRAW);
      const vao = set => {
        const v = gl.createVertexArray();
        gl.bindVertexArray(v);
        set();
        return v;
      };
      // One of each for whichever of the two state buffers is the newer.
      this.stepVao = this.state.map(state => vao(() => {
        gl.bindBuffer(gl.ARRAY_BUFFER, state);
        attribute(0, 4, 8, 0, 0);
        attribute(1, 4, 8, 4, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, traits);
        attribute(2, 4, 4, 0, 0);
      }));
      this.dotVao = this.state.map(state => vao(() => {
        gl.bindBuffer(gl.ARRAY_BUFFER, stillDots);
        [[0, 4, 0], [1, 4, 4], [2, 2, 8]].forEach(([slot, size, at]) => attribute(slot, size, DOT_FLOATS, at, 1));
        gl.bindBuffer(gl.ARRAY_BUFFER, state);
        attribute(4, 4, 8, 0, 1);
        attribute(5, 4, 8, 4, 1);
      }));
      this.dashVao = this.state.map(state => vao(() => {
        gl.bindBuffer(gl.ARRAY_BUFFER, stillDashes);
        [[0, 3, 0], [1, 3, 3], [2, 4, 6], [3, 4, 10], [4, 2, 14]].forEach(([slot, size, at]) =>
          attribute(slot, size, LINE_FLOATS, at, 1));
        gl.bindBuffer(gl.ARRAY_BUFFER, state);
        attribute(6, 4, 8, this.dots*8, 1);
        attribute(7, 4, 8, this.dots*8 + 4, 1);
      }));
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      this.now = 0;
      this.time = null;
    }

    // Bring the dust up to this moment. `panels(t)` gives where they were then.
    advance(t, panels, vortex = 0, hold = [1, 1, 1, 1], born = null, leaving = false) {
      const gl = this.gl;
      if (this.time === null || t < this.time - DUST_STEP || t > this.time + 90) {
        for (const state of this.state) {
          gl.bindBuffer(gl.ARRAY_BUFFER, state);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.home);
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
        this.time = t - DUST_WARM;
      }
      let steps = Math.floor((t - this.time)/DUST_STEP + 1e-6);
      if (steps > 0) {
        gl.useProgram(this.program);
        gl.uniform1f(this.vortex, vortex);
        gl.uniform1fv(this.hold, hold);
        gl.uniform1f(this.burst, born ?? -1);
        gl.uniform1f(this.leave, leaving ? 1 : 0);
        gl.enable(gl.RASTERIZER_DISCARD);
        while (steps-- > 0) {
          this.time += DUST_STEP;
          gl.uniform3fv(this.pull, panels(this.time));
          gl.bindVertexArray(this.stepVao[this.now]);
          gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, this.state[1 - this.now]);
          gl.beginTransformFeedback(gl.POINTS);
          gl.drawArrays(gl.POINTS, 0, this.count);
          gl.endTransformFeedback();
          gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
          this.now = 1 - this.now;
        }
        gl.disable(gl.RASTERIZER_DISCARD);
        gl.bindVertexArray(null);
      }
      this.lead = t - this.time;       // the odd fraction of a step, for drawing
    }
  }
  const roundAt = seconds => ((seconds % PANEL_SECONDS) + PANEL_SECONDS) % PANEL_SECONDS/PANEL_SECONDS;
  const roundOf = engine => roundAt(engine.tAbs || 0);

  // Thinking, his panels never sit still: all four hop about the grid at once. A
  // hop only starts if, all along it and after, it stays clear of wherever every
  // other panel is going. Afterwards they carry on from where they are, as they
  // did in their round: one at a time, now and then, letting their strands go
  // first. (Going back to the round's own places can be impossible: three panels
  // at home can shut the fourth out.) Until he first thinks, the round rules.
  const HOP = 0.24, PACE = 2.6, BREATH = 0.07;   // seconds; radians a second; longest pause
  const HIGH = 0.9;                              // highest and lowest a panel goes, in elevation
  const SIT = 5.4;                               // the usual still spell afterwards
  const shortWay = (from, to) => ((to - from) % TAU + 3*Math.PI) % TAU - Math.PI;
  const spread = (p, q) => Math.acos(Math.max(-1, Math.min(1, dot(facing(p), facing(q)))));
  const someArc = random => Math.round((random()*2 - 1)*HIGH*SHELL*DOME/ROW)*ROW;
  // Where a way through some places has got to: each leg damped at both ends.
  function along(way, time) {
    let k = 1;
    while (k < way.length - 1 && way[k].at < time) k++;
    const from = way[k - 1], to = way[k];
    const f = to.at > from.at ? damped(Math.max(0, Math.min(1, (time - from.at)/(to.at - from.at)))) : 1;
    return [from.p[0] + (to.p[0] - from.p[0])*f, from.p[1] + (to.p[1] - from.p[1])*f];
  }
  const done = way => way[way.length - 1].at;
  const rests = (p, time) => [{ at: time, p }, { at: time, p }];
  // Now and then, when he is not thinking, a panel that is standing still is
  // reeled in by its strands, fading away before it gets to the rose; they carry
  // on into the core, reach out somewhere else and push it out there. One way is
  // a single motion of the strands' end from the shell to the core: it gathers
  // speed, keeps it as the panel vanishes, and loses it only at the end. The way
  // out is the way in, run backwards.
  const GRIP = 0.9;                       // the strands take hold, over this long
  const SET_OFF = 0.2, GAIN = 1.4, CRUISE = 0.9, LOSE = 0.5;    // seconds
  const PACE_IN = 1/(GAIN/2 + CRUISE + LOSE/2);                 // shell radii a second
  const HALF = SET_OFF + GAIN + CRUISE + LOSE, SPAN = 2*HALF + 0.1;
  const DEEP = 0.72;                 // where the panel is gone (the rose reaches 0.64)
  // How far in from the shell the end has come, t seconds after setting off.
  function gone(t) {
    if (t <= 0) return 0;
    if (t < GAIN) { const x = t/GAIN; return PACE_IN*GAIN*(x*x*x - x*x*x*x/2); }
    if (t < GAIN + CRUISE) return PACE_IN*(GAIN/2 + t - GAIN);
    if (t >= GAIN + CRUISE + LOSE) return 1;
    const x = (t - GAIN - CRUISE)/LOSE;
    return PACE_IN*(GAIN/2 + CRUISE + LOSE*(x - x*x*x + x*x*x*x/2));
  }
  function diveAt(t) {
    const way = Math.min(HALF, t < SPAN/2 ? t : SPAN - t), travel = gone(way - SET_OFF), end = 1 - travel;
    // The panel goes with the end as far as DEEP; from there the strands draw in alone.
    const reach = Math.max(DEEP, end), home = end >= DEEP ? 1 : 0.93*end/DEEP;
    return { reach, home, travel, taut: damped(Math.min(1, way/GRIP)), fade: smooth(DEEP, 0.90, reach) };
  }

  // Appearing, as in the film: filaments creep in from all round below and up
  // into the centre, where the core takes light; the rose fades up with a flash,
  // the dust jets out, the cage's edges blink on, and his strands push the
  // panels out to their places.
  const ARRIVES = 4.6;                 // seconds
  const over01 = (t, from, to) => Math.max(0, Math.min(1, (t - from)/(to - from)));
  const panelWay = (born, i) => Math.max(0, HALF - 1.3*Math.max(0, born - 1.7 - 0.18*i));
  // Size and light of each layer, born seconds after he began. (Slot 0 is the
  // underweb's surfaces. The cage's edges blink on by themselves, in the shader.)
  function bornLayers(born, out) {
    out.fill(1);
    if (born === null) return out;
    const set = (part, light) => { out[2*part + 1] = light; };
    const fade = (from, to) => ease(over01(born, from, to));
    set(0, fade(0.2, 1.8));
    set(PART.under, over01(born, 0, 0.3)*(2.2 - 1.2*over01(born, 1.8, 3.2)));
    set(PART.core, over01(born, 1.1, 1.4));
    set(PART.rose, fade(1.3, 2.5) + 0.9*Math.exp(-(((born - 2.5)/0.22)**2)));
    set(PART.cage, fade(2.0, 3.6));
    set(PART.dust, over01(born, 1.35, 1.45));
    set(PART.arms, over01(born, 1.3, 1.9));
    return out;
  }

  // Leaving, the core swallows the trash round it, and is done as it flashes.
  const sucked = engine => engine.leaving?.ultron && engine.arrival.ultron !== null
    ? over01(3.5 - engine.arrival.ultron, 0, 2.0) : 0;

  // How far the underweb's lines still have to go to the core: round the
  // underside from the rim to the bottom of the ball, then up the trunk. The
  // table gives the path left when each 64th of its length has shown, so that
  // it grows at an even rate. (The line shader measures the same way.)
  const TRUNK = 320;
  function creepTable(lines, tags) {
    const pieces = [];
    for (let i = 0; i < tags.length; i++) {
      if (tags[i] !== PART.under) continue;
      const o = i*LINE_FLOATS;
      const mid = [0, 1, 2].map(c => (lines[o + c] + lines[o + 3 + c])/2), r = Math.hypot(...mid);
      pieces.push([r < TRUNK ? r : 346*(1 + Math.acos(Math.max(-1, Math.min(1, mid[1]/r)))),
        Math.hypot(...[0, 1, 2].map(c => lines[o + 3 + c] - lines[o + c]))]);
    }
    pieces.sort((a, b) => b[0] - a[0]);
    const total = pieces.reduce((sum, piece) => sum + piece[1], 0), table = [pieces[0][0]];
    let shown = 0;
    for (const [path, length] of pieces) {
      shown += length;
      while (table.length < 65 && shown >= total*table.length/64 - 1e-6) table.push(path);
    }
    while (table.length < 65) table.push(0);
    return table;
  }

  class Roam {
    constructor(walks) {
      this.walks = walks;
      this.time = null;
      this.reset();
    }

    reset() {
      this.random = mulberry32(0x524f414d);
      this.mode = 'round';            // 'calm' once it has left that, 'restless' while he thinks
      this.dive = null;               // the panel that is plunging, if one is
      this.due = null;                // when the first one is to
      this.born = null;               // seconds since he began to appear, if he is
      this.blend = 0;                 // how far the strands are held to their panels
      this.history = [];
    }

    // Whether the panels are ours to place, and no longer the round's.
    get live() { return this.mode !== 'round'; }

    // Where the round has each panel.
    scheduled(engine) {
      const round = roundOf(engine);
      return this.walks.map(walk => {
        const at = walkAt(walk, round);
        return [at.angle, at.arc];
      });
    }

    // A moment to leave the round: nothing on the move, and not just turned over
    // (which renumbers the panels, and would leave a trail right across him).
    still(engine) {
      const second = roundOf(engine)*PANEL_SECONDS;
      return second > 0.6 && this.walks.every(walk =>
        movesOf(walk).every(([from, to]) => second < from - 0.05 || second > to + 0.05));
    }

    // The walk whose sizes and shapes panel i now wears. Away from the round, a
    // panel stays itself when the round turns over.
    worn(i, engine) {
      if (!this.live) return i;
      let walk = i;
      const turns = Math.floor((engine.tAbs || 0)/PANEL_SECONDS) - this.left;
      for (let n = ((turns % PANELS) + PANELS) % PANELS; n > 0; n--) walk = this.walks[walk].next;
      return walk;
    }

    // Is this hop clear of every other panel, from its start until all have stopped?
    clear(i, way) {
      const from = way[0].at, end = Math.max(done(way), ...this.ways.map(done));
      for (let k = 1; k <= 48; k++) {
        const time = from + (end - from)*k/48, here = along(way, time);
        if (this.ways.some((other, j) => j !== i && spread(here, along(other, time)) < APART)) return false;
      }
      return true;
    }

    // Thinking: somewhere else at once, along a course or across them.
    hop(i, now) {
      const [angle, arc] = this.ways[i][this.ways[i].length - 1].p;
      for (let tries = 0; tries < 24; tries++) {
        const across = this.random() < 0.8 ? !this.across[i] : this.across[i];
        const goal = across ? [angle, someArc(this.random)]
          : [angle + (this.random() < 0.5 ? -1 : 1)*(0.45 + 0.85*this.random())/Math.cos(elevationAt(arc)), arc];
        const far = spread([angle, arc], goal);
        const way = [{ at: now, p: [angle, arc] }, { at: now + HOP + far/PACE, p: goal }];
        if (far > 0.3 && this.clear(i, way)) {
          this.ways[i] = way;
          this.across[i] = across;
          this.rest[i] = BREATH*this.random();
          return;
        }
      }
    }

    // Afterwards: after a still spell, one panel walks somewhere else.
    stroll(now) {
      const at = this.ways.map(way => way[way.length - 1].p), leaves = now + SIT*(0.7 + 0.6*this.random());
      for (let tries = 0; tries < 60; tries++) {
        const who = Math.floor(PANELS*this.random());
        if (who === this.last && tries < 40) continue;
        const [a, u] = at[who], b = a + shortWay(a, TAU*this.random()), v = someArc(this.random);
        if (spread([a, u], [b, v]) < 0.5) continue;
        const ways = [[[a, u], [b, u], [b, v]], [[a, u], [a, v], [b, v]]];
        if (this.random() < 0.5) ways.reverse();
        const found = ways.find(path => clearOf(path, at.filter((_, i) => i !== who)));
        if (!found) continue;
        const way = [{ at: leaves, p: found[0] }];
        found.slice(1).forEach(([angle, arc], k) => {
          const [x, y] = found[k];
          const length = Math.abs(angle - x)*RING*Math.cos(elevationAt(y)) + Math.abs(arc - y);
          if (length >= 1) way.push({ at: done(way) + 0.7 + length/560, p: [angle, arc] });
        });
        this.ways[who] = way;
        this.moves[who] = [...this.moves[who].slice(-1), [leaves, done(way)]];
        this.last = who;
        this.next = done(way);
        return;
      }
      this.next = leaves;                  // nowhere to go just now
    }

    // A panel standing still goes in, and comes up somewhere else. With the four
    // spread evenly there is little free room, so look hard for it, and as far
    // from where it was as can be had.
    plunge(now, wait) {
      const at = this.ways.map(way => way[way.length - 1].p);
      const found = at.map((from, who) => {
        const spots = [];
        for (let n = 0; n < 500; n++) {
          const goal = [from[0] + shortWay(from[0], TAU*this.random()), someArc(this.random)];
          const far = spread(from, goal);
          if (far > 0.7 && !at.some((p, i) => i !== who && spread(p, goal) < APART)) spots.push({ goal, far });
        }
        return spots;
      });
      // Somewhere well away, if any panel can get there; else the furthest going.
      const furthest = found.map(spots => spots.reduce((most, spot) => Math.max(most, spot.far), 0));
      const enough = Math.min(1.5, 0.92*Math.max(...furthest));
      if (!enough) return false;
      let able = found.map((spots, who) => who).filter(who => furthest[who] >= enough);
      if (able.length > 1) able = able.filter(who => who !== this.last);
      const who = able[Math.floor(able.length*this.random())];
      const away = found[who].filter(spot => spot.far >= enough);
      const { goal } = away[Math.floor(away.length*this.random())];
      this.dive = { who, t: -wait, goal, moved: false, rate: 1 };
      this.last = who;
      this.next = now + wait + SPAN;
      return true;
    }

    // In the calm: a walk or a plunge, after a still spell.
    event(now, thinking) {
      if (!thinking && this.random() < 0.55 && this.plunge(now, SIT*(0.5 + 0.6*this.random()))) return;
      this.stroll(now);
    }

    // Leave the round: from here the panels are ours to place.
    takeover(engine, now) {
      this.left = Math.floor(now/PANEL_SECONDS);
      this.keys = this.walks.map((_, i) => this.key(i, engine));
      this.ways = this.scheduled(engine).map(p => rests(p, now));
      this.moves = this.walks.map(() => []);
      this.last = -1;
    }

    // How panel i stands in its plunge, or null if it is not in one.
    diving(i) {
      const own = this.dive && this.dive.who === i && this.dive.t >= 0 ? this.dive.t : null;
      if (this.born === null) return own === null ? null : diveAt(own);
      // Appearing or leaving, each panel makes a plunge's way out or in. One
      // caught in a plunge of its own is as far in as the further of the two.
      const way = own === null ? 0 : Math.max(0, Math.min(HALF, own < SPAN/2 ? own : SPAN - own));
      return diveAt(SPAN - Math.max(way, panelWay(this.born, i)));
    }

    // Once a frame.
    step(engine, dt, wanted, thinking = wanted) {
      const now = engine.tAbs || 0;
      if (this.time !== null && (now < this.time - 1e-9 || now - this.time > 1)) this.reset();
      this.time = now;
      this.born = engine.arrival?.ultron ?? null;
      if (this.born !== null) { wanted = false; thinking = true; }   // no moves yet
      if (this.dive) {
        const dive = this.dive;
        if (thinking && dive.t < 0) {       // not begun: forget it
          this.dive = null;
          this.next = now;
        } else {
          // Begun: if he starts to think, hurry it along, but no jolt.
          dive.rate += ((thinking ? 3 : 1) - dive.rate)*(1 - Math.exp(-dt/0.4));
          dive.t += dt*dive.rate;
          if (!dive.moved && dive.t >= SPAN/2) {           // unseen, to its new place
            this.ways[dive.who] = rests(dive.goal, now);
            dive.moved = true;
          }
          if (dive.t >= SPAN) this.dive = null;
        }
      }
      if (wanted && this.mode !== 'restless' && !this.dive) {
        const free = this.mode === 'round' ? this.still(engine)
          : this.moves.every(list => list.every(([from, to]) => now < from || now > to));
        if (free) {
          if (this.mode === 'round') this.takeover(engine, now);
          else {
            // A walk not yet begun is forgotten.
            this.moves = this.moves.map(list => list.filter(([from]) => from <= now));
            this.ways = this.ways.map(way => rests(along(way, now), now));
          }
          this.mode = 'restless';
          this.rest = [0, 0, 0, 0];
          this.across = [true, true, true, true];
        }
      }
      if (this.mode === 'restless') {
        if (wanted) {
          for (let i = 0; i < PANELS; i++) if (now >= done(this.ways[i]) + this.rest[i]) this.hop(i, now);
        } else if (this.ways.every(way => now >= done(way))) {
          this.mode = 'calm';
          this.last = -1;
          if (this.born === null) this.event(now, thinking);
          else this.next = now;
        }
      } else if (this.mode === 'calm') {
        if (now >= this.next && !this.dive && this.born === null) this.event(now, thinking);
      } else if (!thinking) {                // still in the round
        if (this.due === null) this.due = now + 2 + 4*this.random();
        if (now >= this.due && this.still(engine)) {
          this.takeover(engine, now);
          this.mode = 'calm';
          if (!this.plunge(now, 0)) this.stroll(now);
        }
      }
      const places = this.live ? this.ways.map(way => along(way, now)) : this.scheduled(engine);
      this.blend += ((this.mode === 'restless' ? 1 : 0) - this.blend)*(1 - Math.exp(-dt/0.25));
      if (this.blend < 0.002 && this.mode !== 'restless') this.blend = 0;
      this.history.push({ time: now, places });
      while (this.history.length > 2 && this.history[1].time < now - 1) this.history.shift();
    }

    // Which panel's strands panel i has: the one that takes this one's place in
    // the next round takes its strands too.
    key(i, engine) {
      if (this.live) return this.keys[i];
      let key = i;
      const rounds = ((Math.floor((engine.tAbs || 0)/PANEL_SECONDS) % PANELS) + PANELS) % PANELS;
      for (let r = 0; r < rounds; r++) key = this.walks[key].prev;
      return key;
    }

    // How far out strand j of panel i is.
    strand(i, j, engine) {
      const dive = this.diving(i);
      if (dive && this.born === null) return dive.home;
      const second = this.live ? engine.tAbs || 0 : roundOf(engine)*PANEL_SECONDS;
      // A move that ended the last round may still have strands on their way.
      const moves = this.live ? this.moves[i] : [
        ...movesOf(this.walks[this.walks[i].prev]).map(([a, b]) => [a - PANEL_SECONDS, b - PANEL_SECONDS]),
        ...movesOf(this.walks[i])];
      const home = plugged(moves, j, second);
      // (A restless panel takes them with it.)
      return (home + (1 - home)*this.blend)*(dive ? dive.home : 1);
    }

    // Radians between two places on the ball (for tools/check_roam.mjs).
    between(p, q) { return spread(p, q); }

    // Where panel i was at a moment of the last second.
    place(i, time) {
      const past = this.history;
      if (!past.length || time < past[0].time - 0.02) return null;
      let k = past.length - 1;
      while (k > 0 && past[k - 1].time >= time) k--;
      const after = past[k], before = past[Math.max(0, k - 1)];
      const f = after.time > before.time ? Math.max(0, Math.min(1, (time - before.time)/(after.time - before.time))) : 1;
      const [a, u] = before.places[i], [b, v] = after.places[i];
      // Angles near where it is now, so nothing sweeps the long way round.
      const near = past[past.length - 1].places[i][0], angle = a + shortWay(a, b)*f;
      return [near + shortWay(near, angle), u + (v - u)*f];
    }

    // A panel `ago` seconds back: its size and shape, and where it was.
    pose(i, engine, ago) {
      const at = trailAt(this.walks, this.worn(i, engine), roundOf(engine), ago/PANEL_SECONDS);
      // (A plunging panel leaves no trail behind.)
      const lag = this.born === null && this.diving(i) ? 0 : ago*(this.mode === 'restless' ? 0.6 : 1);
      const here = this.live && this.place(i, (engine.tAbs || 0) - lag);
      if (here) [at.angle, at.arc] = here;
      return at;
    }
  }

  // The dust ring is elastic while he thinks: a panel on the move through it tugs
  // it after itself, and it springs back. The bend is kept in a frame that goes
  // round with the grains, so a tug is carried on round the core as it dies away.
  const BINS = 48, ORBIT = 0.78;              // parts of the ring; radians a second
  const RING_E = unit(cross(RING_AXIS, [0, 0, 1])), RING_F = cross(RING_AXIS, RING_E);
  const SPRING = 34, DAMP = 4.6;              // stiffness and drag of the ring
  const DRAG = 4.3, DRAW = 1.0;               // tug along the panel's way; towards the panel
  class RingTug {
    constructor() {
      this.bend = new Float32Array(2*BINS);   // off the ring's plane, and outward
      this.speed = new Float32Array(2*BINS);
      this.turn = 0;
      this.time = null;
    }

    // One step. `now` and `before` are the panels' directions a step apart.
    step(time, h, now, before, vortex) {
      if (this.time === null || Math.abs(time - this.time - h) > h) {
        this.bend.fill(0); this.speed.fill(0); this.turn = 0;
      }
      this.time = time;
      this.turn = (this.turn + ORBIT*h) % TAU;
      const pulls = [];
      for (let i = 0; i < PANELS && vortex > 0; i++) {
        const p = now.subarray(3*i, 3*i + 3), q = before.subarray(3*i, 3*i + 3);
        const v = [(p[0] - q[0])/h, (p[1] - q[1])/h, (p[2] - q[2])/h];
        const fast = Math.hypot(...v), through = Math.exp(-((dot(p, RING_AXIS)/0.42)**2));
        // (At the turn of the round the panels change numbers: not a move.)
        if (fast > 12 || fast*through < 0.02) continue;
        pulls.push([Math.atan2(dot(p, RING_F), dot(p, RING_E)) - this.turn,
          through*vortex*DRAG*Math.max(-3, Math.min(3, dot(v, RING_AXIS))),
          through*vortex*DRAW*Math.min(3, fast)]);
      }
      for (let k = 0; k < BINS; k++) {
        const a = k*TAU/BINS;
        let up = 0, out = 0;
        for (const [at, lift, draw] of pulls) {
          const near = Math.exp(-(((1 - Math.cos(a - at))*2)/0.16));
          up += lift*near; out += draw*near;
        }
        for (const [c, force] of [[2*k, up], [2*k + 1, out]]) {
          this.speed[c] += (force - SPRING*this.bend[c] - DAMP*this.speed[c])*h;
          this.bend[c] += this.speed[c]*h;
        }
      }
    }

    // The bend at an angle round the ring.
    at(angle) {
      const q = ((((angle - this.turn)/TAU) % 1) + 1) % 1*BINS, i = Math.floor(q) % BINS, f = q - Math.floor(q);
      const j = (i + 1) % BINS, b = this.bend;
      return [b[2*i] + (b[2*j] - b[2*i])*f, b[2*i + 1] + (b[2*j + 1] - b[2*i + 1])*f];
    }
  }

  function lobeSurface(noise, lobe) {
    const [direction, distance, radius, opening, seed] = lobe;
    const axis = unit(direction);
    const side = unit(cross(axis, Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const up = cross(axis, side);
    const centre = add(NEXUS, axis, distance*SWELL);
    return (u, v) => {
      const around = v*TAU;
      const rim = opening*(0.80 + 0.42*noise(2.3*Math.cos(around) + seed, 2.3*Math.sin(around), seed));
      const a = 0.02 + u*rim;
      const d = add(add(add([0, 0, 0], axis, Math.cos(a)), side, Math.sin(a)*Math.cos(around)),
        up, Math.sin(a)*Math.sin(around));
      // Broad folds, then crumples, then the lip turns outward.
      const fold = noise(d[0]*2.1 + seed, d[1]*2.1, d[2]*2.1) - 0.5;
      const crumple = noise(d[0]*5.3 + seed, d[1]*5.3 + 7, d[2]*5.3) - 0.5;
      const lip = Math.max(0, u - 0.82)*0.9;
      const r = SWELL*radius*(1 + 0.46*fold + 0.17*crumple + lip*(0.4 + fold));
      const p = add(centre, d, r);
      return p;
    };
  }

  function wallSurface(wall) {
    const [azimuth, elevation, width, height, radius, roll] = wall;
    const rad = Math.PI/180, c = Math.cos(roll), s = Math.sin(roll);
    return (u, v) => {
      const a = (u - 0.5)*width, b = (0.5 - v)*height;
      const theta = (azimuth + (c*a - s*b)/Math.max(0.45, Math.cos(elevation*rad)))*rad;
      return domePoint(theta, Math.max(0, elevation + s*a + c*b)*rad, radius);
    };
  }

  // Irregular pentagons and hexagons: the dual of a jittered icosphere.
  function domeCells(random) {
    const t = (1 + Math.sqrt(5))/2;
    let verts = [[-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],[0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],
      [t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]].map(unit);
    let faces = [[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],
      [7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]];
    for (let level = 0; level < 2; level++) {
      const middles = new Map();
      const middle = (a, b) => {
        const key = a < b ? a + ':' + b : b + ':' + a;
        if (!middles.has(key)) middles.set(key, verts.push(unit(add(verts[a], verts[b]))) - 1);
        return middles.get(key);
      };
      faces = faces.flatMap(([a, b, c]) => {
        const ab = middle(a, b), bc = middle(b, c), ca = middle(c, a);
        return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]];
      });
    }
    verts = verts.map(v => unit([v[0] + 0.15*(random() - 0.5), v[1] + 0.15*(random() - 0.5),
      v[2] + 0.15*(random() - 0.5)]));
    const corners = faces.map(f => unit(add(add(verts[f[0]], verts[f[1]]), verts[f[2]])));
    const heights = corners.map(() => 0.89 + 0.21*random());
    // Sphere direction (y up) to a place on the dome.
    const onDome = i => {
      const d = corners[i];
      return domePoint(Math.atan2(d[0], d[2]), Math.asin(Math.max(0, d[1])), CAGE*heights[i]);
    };
    const edges = new Map(), cells = verts.map(() => []);
    faces.forEach((face, i) => {
      face.forEach((a, k) => {
        cells[a].push(i);
        const b = face[(k + 1) % 3], key = a < b ? a + ':' + b : b + ':' + a;
        if (!edges.has(key)) edges.set(key, []);
        edges.get(key).push(i);
      });
    });
    const outEdges = [...edges.values()].filter(([a, b]) => corners[a][1] + corners[b][1] > -0.05)
      .map(([a, b]) => [onDome(a), onDome(b)]);
    const outCells = [];
    verts.forEach((v, k) => {
      if (v[1] < 0.02) return;
      const side = unit(cross(v, Math.abs(v[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), up = cross(v, side);
      const turn = i => Math.atan2(dot(corners[i], up), dot(corners[i], side));
      outCells.push(cells[k].slice().sort((a, b) => turn(a) - turn(b)).map(onDome));
    });
    return { edges: outEdges, cells: outCells };
  }

  function buildAnatomy(random) {
    const noise = makeNoise(random);
    const mesh = meshBuilder(), lines = lineBuilder(), dots = dotBuilder();
    const lobes = LOBES.map(lobe => lobeSurface(noise, lobe));
    const span = (a, b) => a + (b - a)*random();

    // Which layer each mesh corner, line and dot belongs to: `done` claims
    // whatever has been added since it was last called.
    const tags = [[], [], []], floats = [MESH_FLOATS, LINE_FLOATS, DOT_FLOATS];
    const done = part => [mesh, lines, dots].forEach((kind, i) => {
      while (tags[i].length < kind.data.length/floats[i]) tags[i].push(part);
    });

    // Sections noted here are copied below the equator at the end.
    const copies = [];
    const mark = () => [mesh.data.length, mesh.index.length, lines.data.length, dots.data.length];
    let opened;
    const open = () => { opened = mark(); };
    const close = turn => copies.push([opened, mark(), turn]);

    LOBES.forEach((lobe, i) => {
      mesh.sheet(34, 60, lobes[i], 1, 1, [PETAL, (i*0.618) % 1, lobe[5], lobe[6]]);
      // Creases: bright wrinkles crawling over the membrane, and its torn lip.
      for (let k = 0; k < 7; k++) {
        let u = span(0.12, 0.95), v = random(), heading = random()*TAU;
        const path = [];
        for (let j = 0; j < 16; j++) {
          path.push(add(lobes[i](u, v), unit(sub(lobes[i](u, v), NEXUS)), 1.2));
          heading += 1.5*(random() - 0.5);
          u = Math.min(1, Math.max(0.05, u + 0.042*Math.cos(heading)));
          v = Math.min(1, Math.max(0, v + 0.022*Math.sin(heading)));
        }
        lines.path(path, 0.9, 0.4, k % 3 ? CYAN : PALE, (k % 3 ? 0.10 : 0.22)*lobe[5]*(1 - 0.6*lobe[6]),
          random(), ROSE);
      }
      const lip = [];
      for (let j = 0; j <= 90; j++) lip.push(lobes[i](1, j/90));
      lines.path(lip, 1.7, 1.7, lobe[6] > 0.5 ? SKY : PALE, 0.62*lobe[5], random(), LIP);
      // Veins climb from the nexus over the outside of every lobe.
      for (let k = 0; k < 2; k++) {
        const path = [];
        let v = random();
        for (let j = 0; j <= 14; j++) {
          v += 0.035*(random() - 0.5);
          const u = 0.98 - 0.86*j/14;
          path.push(add(lobes[i](u, v), unit(sub(lobes[i](u, v), NEXUS)), 2.5));
        }
        lines.path(path, 1.3, 0.4, CYAN, 0.17*(1 - 0.55*lobe[6]), random(), ROSE);
      }
    });

    done(PART.rose);
    // (Spent draws: the walls that stood here; what follows keeps its shape.)
    for (let n = 0; n < 6*3117; n++) random();
    // The dome: broken polygon edges, a few faint facets.
    open();
    const dome = domeCells(random);
    dome.edges.forEach(([a, b]) => {
      const middle = add(add([0, 0, 0], a, 0.5), b, 0.5);
      const high = -middle[1]/DOME, back = -middle[2]/DOME;
      const deep = Math.max(0, Math.min(1, 1.5*high + back - 0.55));
      const chance = random();
      if (chance < 0.46) return;
      const alpha = (chance > 0.88 ? 0.62 : 0.08 + 0.22*random())*(0.85 + 0.5*deep);
      const color = deep > 0.5 ? SKY : chance > 0.88 ? PALE : CYAN;
      // Edges stop short of their corners, so the shell reads as broken plates.
      const trim = random() < 0.35 ? 0.2 + 0.4*random() : 0;
      const seed = random(), run = sub(b, a);
      for (let k = 0; k < 7; k++) {       // in short pieces, so that it can bend
        const f = (1 - trim)*k/7, g = (1 - trim)*(k + 1)/7;
        lines.line(add(a, run, f), add(a, run, g), 1.25, 1.25, f, g, color, alpha, seed, EDGE);
      }
    });
    dome.cells.forEach(ring => {
      const centre = ring.reduce((sum, p) => add(sum, p, 1/ring.length), [0, 0, 0]);
      // The deep blue envelope of light, seen mostly where a plate turns away.
      ring.forEach((p, i) => mesh.triangle(centre, p, ring[(i + 1) % ring.length], [HALO, 0, 1, 1]));
      if (random() > 0.34) return;
      const deep = Math.max(0, Math.min(1, -1.6*centre[1]/DOME - centre[2]/DOME - 0.4));
      const seed = random(), strength = 0.6 + 0.8*random();
      ring.forEach((p, i) => mesh.triangle(centre, p, ring[(i + 1) % ring.length],
        [FACET, seed, strength, deep]));
    });

    done(PART.cage);
    close(2.4);

    // Arms from the core to each panel. No one thick strand: a dozen fine ones
    // lie together as a slowly twisted trunk and part smoothly towards the
    // panel, where each lands on its own. Even strands carry outward, odd ones
    // inward. All but invisible until he speaks, when the data runs in them.
    // Stored per segment: which strand, how tight in the trunk and how wide at
    // the panel, and where along the arm; the shader draws the curves.
    const wire = mulberry32(0x41524d53);
    const any = (a, b) => a + (b - a)*wire();
    const heading = () => unit([any(-1, 1), any(-1, 1), any(-1, 1)]);
    for (let n = 0; n < 14*1; n++) {   // (spent draws: the cloud keeps its sequence)
      for (let k = 0; k < 21; k++) if (random() >= 0.22) random();
      for (let k = 0; k < 123; k++) random();
    }
    for (let n = 0; n < 56; n++) wire();   // (and so do the sweeps and curls)
    const loom = mulberry32(0x4c4f4f4d), pick = (a, b) => a + (b - a)*loom();
    const strands = [];
    for (let j = 0; j < STRANDS; j++) {
      // The first few are always out; the next come as he speaks, in this order;
      // the last (marked by 2 and up) only while he thinks.
      const order = j < IDLE ? -1 : j < SPOKEN ? ((j - IDLE)*0.618) % 1 : 2 + ((j - SPOKEN)*0.618) % 1;
      strands.push({
        shape: [j, pick(1.5, 8), order],                            // trunk, turn to come out
        path: [(j % 2 ? 1 : -1)*pick(0.25, 0.9), pick(0.24, 0.58),  // twist, where it parts
          j*2.399963 + pick(-0.3, 0.3)],
        from: 0, to: 1, steps: 56, wide: 0.55, thin: pick(0.55, 0.65),
        color: PALE, alpha: pick(0.60, 0.95),
      });
    }
    const bends = [];
    for (let i = 0; i < PANELS; i++) {
      bends.push([any(-90, 90), any(-80, 45), any(-90, 90)]);
      for (const { shape, path, from, to, steps, wide, thin, color, alpha } of strands) {
        for (let j = 1; j <= steps; j++) {
          const s0 = from + (to - from)*(j - 1)/steps, s1 = from + (to - from)*j/steps;
          lines.line(shape, path, wide + (thin - wide)*(j - 1)/steps, wide + (thin - wide)*j/steps,
            s0, s1, color, alpha, i + 0.25, ROOT);
        }
      }
    }
    done(PART.arms);
    // Smooth fine strands of the same family fill the inside of the rose.
    const curl = (from, to, width, alpha) => {
      const run = sub(to, from), length = Math.hypot(...run), one = heading(), two = heading();
      const at = f => add(add(add(from, run, f), one, 0.14*length*Math.sin(Math.PI*f)),
        two, 0.06*length*Math.sin(TAU*f));
      const path = [];
      for (let j = 0; j <= 18; j++) path.push(at(j/18));
      lines.path(path, width, width*0.3, PALE, alpha, wire(), ROSE);
      for (const start of [0.30, 0.55]) {
        if (wire() < 0.4) continue;
        const off = heading(), branch = [];    // peels away, bending steadily
        for (let j = 0; j <= 12; j++) {
          const k = j/12;
          branch.push(add(at(start + 0.36*k), off, length*0.22*k*k));
        }
        lines.path(branch, width*0.6, width*0.2, CYAN, alpha*0.8, wire(), ROSE);
      }
    };
    for (let i = 0; i < 26; i++) {
      const y = 1 - (i + 0.5)/13, a = i*2.399963, r = Math.sqrt(1 - y*y);
      curl(NEXUS, add(NEXUS, [Math.cos(a)*r, y, Math.sin(a)*r], any(180, 255)*SWELL/1.34), 1.0, 0.20);
    }
    done(PART.rose);
    for (let n = 0; n < 180; n++) wire();   // (spent: the sweeping arcs)
    // The knot they all start from.
    for (let i = 0; i < 90; i++) {
      lines.line(NEXUS, add(NEXUS, heading(), any(8, 44)), 1.8, 0.3, 0, 1, i % 3 ? PALE : WHITE,
        any(0.25, 0.70), wire(), CORE);
    }
    const bin = mulberry32(0x54524153), some = (a, b) => a + (b - a)*bin();
    const aim = () => unit([some(-1, 1), some(-1, 1), some(-1, 1)]);
    const near = reach => add(NEXUS, aim(), 3 + 0.40*reach*bin()**1.4);
    for (let i = 0; i < 260; i++) {     // shards
      const from = near(95);
      lines.line(from, add(from, aim(), some(3, 11)), some(1.1, 2.2), 0.4, 0, 1,
        bin() < 0.6 ? WHITE : PALE, some(0.50, 1.60), bin(), CORE);
    }
    for (let i = 0; i < 26; i++) {      // flakes: little open frames
      const at = near(80), a = aim(), b = unit(cross(a, aim())), w = some(2, 6), h = some(1.5, 4);
      const corner = (u, v) => add(add(at, a, u*w), b, v*h);
      const ring = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1), corner(-1, -1)];
      lines.path(ring, 1.2, 1.2, WHITE, some(0.55, 1.40), bin(), CORE);
    }
    for (let i = 0; i < 18; i++) {      // cracks running out of the middle
      const way = aim(), path = [add(NEXUS, way, 4)], reach = some(24, 68);
      for (let j = 1; j <= 6; j++) path.push(add(add(NEXUS, way, reach*j/6), aim(), some(2, 6)));
      lines.path(path, 2.0, 0.4, i % 2 ? PALE : WHITE, some(0.70, 1.50), bin(), CORE);
    }
    for (let i = 0; i < 560; i++) {     // specks
      dots.add(near(100), some(1.7, 4.2), bin() < 0.6 ? WHITE : PALE, some(0.50, 1.80), bin(), -2);
    }
    done(PART.core);
    open();
    for (let n = 0; n < 105*5; n++) random();   // (spent: the needle spokes)
    // Short bright dashes drifting on the shell, pointing away from the nexus.
    for (let i = 0; i < 1100; i++) {
      const p = domePoint(random()*TAU, Math.asin(Math.pow(random(), 1.7)*0.96), DUST*span(0.86, 1.05));
      const d = unit(sub(p, NEXUS));
      lines.line(p, add(p, d, span(4, 19)), 0.55, 1.15, 0, 1, random() < 0.12 ? PALE : TEAL,
        span(0.10, 0.52), random(), MOTE);
    }

    done(PART.dust);
    close(2.4);
    open();
    for (let n = 0; n < 60*21; n++) random();   // (spent: loose threads that lay on the cage)
    for (let i = 0; i < 3200; i++) {      // fine sparkle, thickest near the floor
      const p = domePoint(random()*TAU, Math.asin(Math.pow(random(), 2.6)*0.85), DUST*span(0.86, 1.09));
      dots.add(p, span(0.9, 2.4), random() < 0.2 ? PALE : TEAL, span(0.12, 0.52), random(), 2);
    }

    done(PART.dust);
    close(4.1);

    // The network under him: forked roots and broken rings.
    open();
    mesh.sheet(64, 10, (u, v) => [410*v*Math.sin(u*TAU), FLOOR + 1, 410*v*Math.cos(u*TAU)], 1, 1,
      [FLOORWEB, 0.3, 1, 0]);
    const creep = (from, heading, reach, width, alpha, depth) => {
      const path = [from];
      let p = from, h = heading;
      const steps = Math.ceil(reach/22);
      for (let i = 0; i < steps; i++) {
        h += 0.85*(random() - 0.5) + 0.3*Math.sin(heading - h);
        p = [p[0] + 22*Math.sin(h), FLOOR - 1 - 5*random(), p[2] + 22*Math.cos(h)];
        if (Math.hypot(p[0], p[2]) > 425) break;
        path.push(p);
        if (depth < 2 && random() < 0.22) {
          creep(p, h + (random() < 0.5 ? -1 : 1)*span(0.5, 1.1), reach*(1 - i/steps)*0.7, width*0.65,
            alpha*0.75, depth + 1);
        }
      }
      if (path.length > 1) lines.path(path, width, width*0.35, depth ? CYAN : PALE, alpha, random(), VEIN);
    };
    for (let i = 0; i < 13; i++) {
      creep([0, FLOOR - 2, 0], i*TAU/13 + span(-0.2, 0.2), span(220, 430), 1.8, 0.27, 0);
    }
    for (let i = 0; i < 5; i++) {       // the trunk that holds the nexus up
      const a = random()*TAU;
      const path = [NEXUS];
      for (let j = 1; j <= 8; j++) {
        const t = j/8;
        path.push([Math.sin(a)*170*t*t + 16*(random() - 0.5), NEXUS[1] + (FLOOR - NEXUS[1])*t,
          Math.cos(a)*170*t*t + 16*(random() - 0.5)]);
      }
      lines.path(path, 1.9, 0.9, PALE, 0.28, random(), VEIN);
    }
    for (const radius of [118, 205, 292, 362, 402]) {
      for (let i = 0; i < 120; i++) {
        if (random() < 0.45) continue;
        const a = i*TAU/120, b = a + TAU/120*span(0.4, 1);
        const r = radius + span(-6, 6);
        lines.line([r*Math.sin(a), FLOOR, r*Math.cos(a)], [r*Math.sin(b), FLOOR, r*Math.cos(b)],
          1.1, 1.1, 0, 1, radius > 300 ? CYAN : TEAL, span(0.12, 0.40), random(), DASH);
      }
    }

    done(PART.under);
    const underneath = [opened, mark()];
    // Clusters of tiny blocks banding the shell.
    open();
    for (let c = 0; c < 125; c++) {
      const theta = random()*TAU, elevation = Math.asin(Math.pow(random(), 1.6)*0.93);
      const radius = DUST*span(0.90, 1.06), seed = random(), many = 14 + Math.floor(30*random());
      for (let i = 0; i < many; i++) {
        const p = domePoint(theta + 0.19*(random() - 0.5) + 0.0016*i, elevation + 0.085*(random() - 0.5),
          radius + 0.02*(random() - 0.5));
        const deep = elevation > 0.8 || (Math.cos(theta) < -0.5 && elevation > 0.4);
        dots.add(p, span(1.3, 3.8), deep ? SKY : random() < 0.14 ? PALE : TEAL, span(0.14, 0.60),
          seed + 0.01*i, 3);            // 2 and 3: dust, round and square
      }
    }
    // Streams of fine particles sweeping round the shell, side by side.
    for (let c = 0; c < 130; c++) {
      const theta = random()*TAU, level = Math.asin(Math.pow(random(), 1.25)*0.95);
      const sweep = span(0.22, 0.75), rise = span(-0.22, 0.22), radius = DUST*span(0.95, 1.08);
      const seed = random(), rows = 1 + Math.floor(3*random());
      const deep = level > 0.85 || (Math.cos(theta) < -0.4 && level > 0.35);
      for (let row = 0; row < rows; row++) {
        for (let i = 0; i < 44; i++) {
          const f = i/43;
          const p = domePoint(theta + sweep*f + 0.008*(random() - 0.5),
            Math.max(0, level + rise*f + 0.07*Math.sin(f*3.1 + seed*9) + 0.026*row + 0.010*(random() - 0.5)),
            radius + 0.010*(random() - 0.5));
          dots.add(p, span(1.0, 2.9), deep ? SKY : random() < 0.12 ? PALE : TEAL,
            (0.14 + 0.50*random())*Math.sin(Math.PI*(0.05 + 0.90*f)), seed + 0.004*i, random() < 0.5 ? 3 : 2);
        }
      }
    }

    close(1.9);
    // Strings of deep blue dots standing just outside the shell.
    open();
    for (const [from, to, level, radius] of [[-150, -40, 0.55, 1.14], [-124, -62, 0.20, 1.17],
      [40, 150, 0.62, 1.12], [70, 128, 0.16, 1.16], [-205, -150, 0.34, 1.13], [-60, 30, 1.02, 1.10]]) {
      for (let i = 0; i < 90; i++) {
        const t = i/89;
        const theta = (from + (to - from)*t)*Math.PI/180;
        const elevation = level + 0.16*Math.sin(t*7 + level*9) + 0.02*(random() - 0.5);
        dots.add(domePoint(theta, elevation, DUST*(radius + 0.015*Math.sin(t*23))), span(2.0, 5.2), BLUE,
          (0.45 + 0.55*random())*Math.sin(Math.PI*(0.04 + 0.92*t)), random(), random() < 0.5 ? 3 : 2);
      }
    }
    close(3.3);
    done(PART.dust);
    // Sparks inside the rose.
    for (let i = 0; i < 1500; i++) {
      const lobe = lobes[Math.floor(random()*lobes.length)];
      dots.add(add(lobe(random(), random()), [random() - 0.5, random() - 0.5, random() - 0.5], 9),
        span(1.2, 3.2), random() < 0.3 ? WHITE : CYAN, span(0.08, 0.36), random(), -1);   // -1: of the rose
    }

    done(PART.rose);
    // The floor network is drawn flat, then folded round the underside of the
    // core: its middle is the core itself and its rim reaches the equator.
    const fold = (data, at, grow) => {
      const x = data[at], z = data[at + 2];
      const s = Math.min(1, Math.hypot(x, z)/432), round = Math.atan2(x, z), low = (1 - s)*Math.PI/2;
      const t = Math.min(1, s/0.4), reach = 0.96*(grow ? t*t*(3 - 2*t) : 1);
      data[at] = reach*DOME*Math.cos(low)*Math.sin(round);
      data[at + 1] = reach*DOME*Math.sin(low);
      data[at + 2] = reach*DOME*Math.cos(low)*Math.cos(round);
    };
    const [from, to] = underneath;
    for (let i = from[0]; i < to[0]; i += MESH_FLOATS) fold(mesh.data, i, false);
    for (let i = from[2]; i < to[2]; i += LINE_FLOATS) {
      const out = Math.min(1, Math.hypot(lines.data[i] + lines.data[i + 3], lines.data[i + 2] + lines.data[i + 5])/864);
      const f = Math.max(0, Math.min(1, (out - 0.12)/0.5));
      lines.data[i + 13] *= 0.10 + 0.90*f*f*(3 - 2*f);
      fold(lines.data, i, true); fold(lines.data, i + 3, true);
    }

    // The lower half of the cloud: the upper one mirrored through the core and
    // swung round, a little fainter so the two do not pile up into a glare.
    const under = 0.55;
    for (const [start, end, turn] of copies) {
      const c = Math.cos(turn), s = Math.sin(turn);
      const swing = (x, z) => {
        return [c*x + s*z, c*z - s*x];
      };
      const flip = (data, at) => {
        const [x, z] = swing(data[at], data[at + 2]);
        data[at] = x; data[at + 1] = -data[at + 1]; data[at + 2] = z;
      };
      const shift = (mesh.data.length - start[0])/MESH_FLOATS;
      for (let i = start[0]; i < end[0]; i += MESH_FLOATS) {
        const vertex = mesh.data.slice(i, i + MESH_FLOATS);
        flip(vertex, 0);
        const [nx, nz] = [c*vertex[3] + s*vertex[5], c*vertex[5] - s*vertex[3]];
        vertex[3] = nx; vertex[4] = -vertex[4]; vertex[5] = nz;
        vertex[10] *= under;
        mesh.data.push(...vertex);
      }
      for (let i = start[1]; i < end[1]; i++) mesh.index.push(mesh.index[i] + shift);
      [0, 2, 3].forEach((at, i) => {
        for (let n = start[at]/floats[i]; n < end[at]/floats[i]; n++) tags[i].push(tags[i][n]);
      });
      for (let i = start[2]; i < end[2]; i += LINE_FLOATS) {
        const line = lines.data.slice(i, i + LINE_FLOATS);
        flip(line, 0); flip(line, 3);
        line[13] *= under;
        lines.data.push(...line);
      }
      for (let i = start[3]; i < end[3]; i += DOT_FLOATS) {
        const speck = dots.data.slice(i, i + DOT_FLOATS);
        flip(speck, 0);
        speck[7] *= under;
        dots.data.push(...speck);
      }
    }

    // The dust moves by simulation, so it is kept apart from all that stays put.
    const dust = { dots: [], dashes: [] };
    const apart = (kind, i, isDust, into) => {
      const n = floats[i], rest = [], theirs = [];
      for (let at = 0; at < kind.data.length; at += n) {
        const row = kind.data.slice(at, at + n);
        if (isDust(row)) into.push(...row);
        else { rest.push(...row); theirs.push(tags[i][at/n]); }
      }
      kind.data = rest;
      tags[i] = theirs;
    };
    apart(lines, 1, row => row[15] === MOTE, dust.dashes);
    apart(dots, 2, row => row[9] > 1.5, dust.dots);

    const mason = mulberry32(0x424c4f43);
    const blocks = layShell(mason);
    const walks = planWalks(mason);
    const decor = layScaffold(mulberry32(0x44454352));

    return {
      walks, bends, tags,
      dust: { dots: Float32Array.from(dust.dots), dashes: Float32Array.from(dust.dashes) },
      mesh: Float32Array.from(mesh.data), index: Uint32Array.from(mesh.index),
      lines: Float32Array.from(lines.data), dots: Float32Array.from(dots.data),
      blocks: Float32Array.from(blocks), decor: Float32Array.from(decor),
    };
  }

  // ------------------------------------------------------------------ shaders
  const glsl = n => (Number.isInteger(n) ? n + '.0' : String(n));
  const TINT = `
vec3 inHue(vec3 c) {
  const vec3 hue = vec3(${HUE.map(glsl).join(', ')}), luma = vec3(${LUMA.map(glsl).join(', ')});
  return hue*(0.58*dot(c, luma)/dot(hue, luma));   // the body sits back...
}
`;
  const COMMON = `
uniform vec2 uRes;
uniform vec3 uCam;
uniform vec4 uModel;     // x, y, scale, focal
uniform mat3 uRotation;  // turned by hand
uniform vec2 uTilt;      // cos, sin of the camera pitch
uniform float uPhase;    // one turn per idle loop
uniform float uTalk;
uniform float uGain;
uniform vec2 uBorn[11];  // by layer: size and light while he appears; 1, 1 once he is there
uniform float uRose;     // how far the rose has swelled
uniform float uRoots;    // and how much path to the core the roots still have to creep
uniform float uBornAt;   // seconds since he began to appear; below 0, he is there
uniform float uSuck;     // leaving: how far the core has got with swallowing its trash
// How far in a bit of trash has been drawn: each at its own time, the outer
// parts of it last, slowly at first and then all at once.
float swallowed(float seed, float r) {
  float s = clamp(uSuck*1.75 - 0.5*fract(seed*13.7) - 0.25*min(r/45.0, 1.0), 0.0, 1.0);
  return s*s;
}
vec3 inward(vec3 p, float gone) {      // spiralling as it goes
  float c = cos(3.5*gone), s = sin(3.5*gone);
  vec3 core = vec3(${NEXUS.map(glsl).join(', ')}), q = p - core;
  return core + vec3(c*q.x + s*q.z, q.y, c*q.z - s*q.x)*(1.0 - gone);
}
uniform float uTip;
uniform vec4 uWin[${3*PANELS}];   // panels now and just before: angle, arc, half width, half height
uniform vec4 uWinAt[${PANELS}]; // their middles on the shell, and their strength
uniform vec4 uShape[${3*PANELS}]; // and their shapes
uniform float uDouble[${3*PANELS}]; // how much of a second skin each wears
uniform vec4 uDive[${PANELS}];  // plunging: how far out, how visible, strands taut, way travelled
uniform vec3 uBend[${PANELS}];  // sweep of each arm

const vec3 NEXUS = vec3(${NEXUS.map(glsl).join(', ')});
const float FLOOR = ${glsl(FLOOR)};

// Gentle undulation shared by every part, so nothing tears away from another.
vec3 breathe(vec3 p) {
  float w = sin(uPhase*3.0 + dot(p, vec3(0.019, 0.023, 0.017)))
    + sin(uPhase*5.0 - dot(p, vec3(0.031, -0.014, 0.027)));
  return p + (p - NEXUS)*(0.009*w);
}
vec3 view(vec3 p) {
  float yaw = 0.09*sin(uPhase + 0.7);
  p.xz = mat2(cos(yaw), -sin(yaw), sin(yaw), cos(yaw))*p.xz;
  vec3 q = uRotation*p;
  return vec3(q.x, q.y*uTilt.x + q.z*uTilt.y, q.z*uTilt.x - q.y*uTilt.y);
}
float depthScale(vec3 q) { return uModel.z*uModel.w/(uModel.w - q.z*uModel.z); }
vec2 screen(vec3 q) {
  vec2 pos = uModel.xy + q.xy*depthScale(q);
  return (pos - 0.5*uRes)*uCam.z + 0.5*uRes + uCam.xy;
}
vec4 clip(vec2 pos) { return vec4(pos/uRes*vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0); }
// A beat leaves the core every two seconds and runs out through everything.
float surge(vec3 p) {
  float wave = fract(uPhase*6.0/6.2831853)*540.0;
  float band = exp(-pow((length(p) - wave)/34.0, 2.0));
  return 1.0 + band*(0.34 + 0.5*uTalk)*smoothstep(0.0, 60.0, wave)*(1.0 - smoothstep(320.0, 520.0, wave));
}
// The rose lights up with his voice, ahead of everything else.
float roseGlow() { return 1.0 + 1.05*smoothstep(0.08, 0.90, uTalk); }
// The cage is cloth, and the core is what gravity pulls it to. Each panel holds
// the part under it up against its first floor. Between two that are near each
// other it has length to spare and hangs in towards the core; further apart it
// is pulled straight. Either way it does not keep the curve of the ball.
vec3 drawnUp(vec3 p, out float held) {
  float r = length(p);
  vec3 d = p/r, gather = vec3(0.0);
  held = 0.0;
  for (int i = 0; i < ${PANELS}; i++) {
    vec3 middle = normalize(uWinAt[i].xyz);
    float pull = smoothstep(0.96, 0.10, acos(clamp(dot(d, middle), -1.0, 1.0)))*uDive[i].y;
    gather += (middle - d)*pull*0.62;
    held += pull;
  }
  held = min(held, 1.0);
  float far = r + max(0.0, 399.0 - r)*smoothstep(0.0, 0.70, held);
  float total = 0.0, hung = 0.0;
  for (int i = 0; i < ${PANELS}; i++) {
    for (int j = i + 1; j < ${PANELS}; j++) {
      vec3 a = normalize(uWinAt[i].xyz), b = normalize(uWinAt[j].xyz);
      float span = acos(clamp(dot(a, b), -1.0, 1.0));
      float together = smoothstep(2.10, 1.45, span)*uDive[i].y*uDive[j].y;
      if (together <= 0.0) continue;
      vec3 n = normalize(cross(a, b)), e = cross(n, a);
      float aside = asin(clamp(dot(d, n), -1.0, 1.0));      // off the line between them
      float along = atan(dot(d, e), dot(d, a));
      const float GRIP = 0.24;                             // how much each panel has hold of
      float s = (along - GRIP)/(span - 2.0*GRIP);
      if (s <= 0.0 || s >= 1.0) continue;
      float weight = together*smoothstep(0.85, 0.30, abs(aside))
        *smoothstep(0.0, 0.14, s)*smoothstep(1.0, 0.86, s);
      float half_ = 0.5*span - GRIP;
      float chord = 2.0*399.0*sin(half_), slack = max(399.0*1.20 - chord, 0.0);
      float straight = 399.0*cos(half_)/cos(along - 0.5*span);
      // A parabola of that length, stiffened so that it only dips gently.
      float sag = min(0.45*sqrt(0.375*chord*slack), max(399.0*cos(half_) - 300.0, 0.0));
      total += weight;
      hung += weight*(straight - sag*4.0*s*(1.0 - s) + (r - 328.0)*0.25);   // still ragged
    }
  }
  if (total > 0.0) far = mix(far, hung/total, min(total, 1.0));
  return normalize(d + gather)*far;
}
// Nearer parts read a little brighter.
// The visualiser. Each direction on screen has its own frequency, bass at the
// bottom and treble at the top, the same either side; this is how loud it is,
// in bars, and only toward the outline, where a bar can be seen to stand out.
uniform vec4 uBands[8];      // the spectrum, lowest first
float bandAt(vec3 way) {
  vec3 v = view(way);
  float turn = clamp(atan(abs(v.x), v.y)/3.14159265*32.0, 0.0, 31.999);
  int i = int(turn);
  float across = fract(turn);
  float bar = smoothstep(0.0, 0.2, across)*smoothstep(1.0, 0.8, across);
  return uBands[i/4][i%4]*(0.08 + 0.92*bar)*smoothstep(0.3, 0.95, length(v.xy));
}
float nearness(vec3 q) { return mix(0.62, 1.16, smoothstep(-330.0, 330.0, q.z)); }
// 0 over the middle of the rose, 1 out on its outline.
float rimward(vec3 q) { return smoothstep(89.0, 202.0, length(q.xy)); }
uniform float uRing;         // thinking: how far the dust has taken to its ring
uniform vec2 uTug[${BINS}];      // and how the panels have bent it
uniform float uTurn;
float ringGlow(vec3 way) {
  float off = dot(way, vec3(${RING_AXIS.join(', ')}))/0.17;
  return ${glsl(RING_SHINE)}*uRing*exp(-off*off);
}
// Carries a grain of the ring along with the ring's bend.
vec3 tugged(vec3 way, inout float far) {
  const vec3 AXIS = vec3(${RING_AXIS.join(', ')});
  const vec3 E = vec3(${RING_E.map(glsl).join(', ')}), F = vec3(${RING_F.map(glsl).join(', ')});
  float off = dot(way, AXIS)/0.30;
  float held = min(uRing, 1.0)*exp(-off*off);
  if (held < 0.001) return way;
  float q = fract((atan(dot(way, F), dot(way, E)) - uTurn)/6.2831853)*${glsl(BINS)};
  int i = int(q) % ${BINS};
  vec2 bend = mix(uTug[i], uTug[(i + 1) % ${BINS}], fract(q))*held;
  far *= 1.0 + bend.y;
  return normalize(way + AXIS*bend.x);
}
uniform float uCrown;        // thinking: how far the rose has turned
uniform float uClench;       // and how far it has drawn in
vec3 turned(vec3 v, float part) {
  if (int(part + 0.5) != ${PART.rose}) return v;
  vec3 k = vec3(0.219, 0.937, 0.271);
  return v*cos(uCrown) + cross(k, v)*sin(uCrown) + k*dot(k, v)*(1.0 - cos(uCrown));
}
vec3 crowned(vec3 p, float part) {
  // The rose swells on the beat.
  return int(part + 0.5) != ${PART.rose} ? p : turned(p, part)*(1.0 - uClench)*(1.0 + 0.2*uRose);
}
`;

  const MESH_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec2 aUv;
layout(location=3) in vec4 aLook;
layout(location=4) in vec2 aMove;
layout(location=5) in float aPart;
uniform int uOff;
${COMMON}
out vec3 vObject;
out vec3 vNormal;
out vec3 vToEye;
out vec2 vUv;
out vec4 vLook;
out float vNear;
out float vRim;
void main() {
  vec3 p = aPos;
  int kind = int(aLook.x + 0.5);
  float held = 0.0;
  if (kind == 2 || kind == 4) p = drawnUp(p, held);      // the cage
  p = crowned(p, aPart);
  if (aMove.x < 0.5) p = breathe(p);     // panels are solid: they never ripple
  int part = int(aPart + 0.5);
  vec2 born = uBorn[part == ${PART.under} ? 0 : part];
  vec3 q = view(p*born.x);
  vObject = aPos;
  vNormal = view(turned(aNormal, aPart));
  vToEye = vec3(-q.xy, uModel.w/uModel.z - q.z);
  vUv = aUv;
  vLook = aLook;
  vRim = rimward(q);
  vNear = nearness(q)*surge(aPos)*(kind == 0 ? roseGlow() : 1.0 + 0.8*held)*born.y;
  gl_Position = clip(screen(q));
  if (((uOff >> int(aPart + 0.5)) & 1) != 0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);   // switched off
}`;

  const MESH_FS = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec3 vObject;
in vec3 vNormal;
in vec3 vToEye;
in vec2 vUv;
in vec4 vLook;
in float vNear;
in float vRim;
uniform sampler3D uNoise;
uniform float uPhase;
uniform float uTalk;
uniform float uGain;
out vec4 fragColor;

float noise(vec3 p) { return texture(uNoise, p/32.0).r; }
float hash(vec2 p) {
  p = fract(p*vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y)*p.x);
}
// Thin filaments along the level lines of the noise, kept smooth when tiny.
float filament(vec3 p, float thickness) {
  float n = noise(p) - 0.5;
  float w = fwidth(n) + 1e-5;
  return clamp((thickness + w - abs(n))/(2.0*w), 0.0, 1.0)*min(1.0, 2.0*thickness/(2.0*thickness + w));
}
// Rows of short bars, their lengths uneven: the walls of data.
float rows(vec2 uv, float seed, float along) {
  vec2 cell = vec2(uv.x + seed*7.0, uv.y*3.0);
  float row = floor(cell.y);
  float x = cell.x*1.7 + hash(vec2(row, seed*31.0))*5.0 + along;
  float id = mod(floor(x), 12.0);   // repeats, so scrolling closes the loop
  float on = step(0.36, hash(vec2(id, row + seed*13.0)));
  float fx = fract(x), fy = fract(cell.y);
  vec2 w = fwidth(vec2(uv.x*1.7, cell.y)) + 1e-4;
  float bar = smoothstep(0.0, w.x, fx - 0.06)*smoothstep(0.0, w.x, 0.93 - fx)
    *smoothstep(0.0, w.y, fy - 0.16)*smoothstep(0.0, w.y, 0.80 - fy);
  return mix(bar, 0.4, clamp(max(w.x, w.y)*1.5 - 0.5, 0.0, 1.0))*on*(0.55 + 0.75*hash(vec2(row, id)));
}

${TINT}void main() {
  int kind = int(vLook.x + 0.5);
  float seed = vLook.y, deep = vLook.w;
  vec3 n = normalize(vNormal);
  float facing = abs(dot(n, normalize(vToEye)));
  float rim = pow(1.0 - facing, 2.6);
  vec3 teal = vec3(0.012, 0.44, 0.58), cyan = vec3(0.03, 0.70, 0.86), pale = vec3(0.46, 0.94, 1.0),
    blue = vec3(0.004, 0.10, 0.62);
  vec3 p = vObject;
  vec3 flow = vec3(0.0, 0.0, 1.6*sin(uPhase + seed*6.0));
  vec3 light = vec3(0.0);

  if (kind == 0) {          // membrane lobe
    float wide = noise(p*0.030 + seed*19.0);
    float web = filament(p*0.052 + flow*0.3 + seed*11.0, 0.020);
    float fine = filament(p*0.145 - flow*0.5, 0.016);
    float patchy = smoothstep(0.55, 0.68, noise(p*0.017 + seed*7.0 + 40.0));
    float print = rows(vec2(p.x + p.z*0.6, p.y - p.z*0.4)/13.0, seed, 0.0)*patchy;
    float edge = smoothstep(0.90, 1.0, vUv.x);
    float body = 0.011 + 0.042*smoothstep(0.35, 0.75, wide);
    light = blue*1.5*body + mix(teal, blue*1.2, deep)*0.34*rim
      + mix(cyan, blue*2.0, deep)*(0.11*web*(0.4 + rim + wide) + 0.045*fine + 0.12*print*(1.0 - deep))
      + mix(pale, blue*2.6, deep)*(0.40*pow(rim, 2.5) + 0.12*edge)
      // The edges: the outline where a petal turns away, and its torn lip.
      + mix(pale, blue*2.6, deep)*(1.5*pow(1.0 - facing, 4.0)*vRim + (0.15 + 0.55*vRim)*smoothstep(0.945, 1.0, vUv.x))*(1.0 - 0.35*uTalk);
  } else if (kind == 2) {   // dome facet
    float flash = pow(0.5 + 0.5*sin(uPhase*(1.0 + floor(seed*3.0)) + seed*40.0), 14.0);
    light = mix(teal, blue*1.3, deep)*(0.022 + 0.10*flash + 0.11*smoothstep(0.82, 1.0, vUv.x));
  } else if (kind == 4) {   // the deep blue envelope, lit only at its limb
    float grain = 0.55 + 0.9*noise(p*0.035 + flow);
    light = blue*(0.002 + 0.13*pow(1.0 - facing, 2.6)*grain + 0.014*smoothstep(0.84, 1.0, vUv.x));
    light *= smoothstep(0.0, 90.0, abs(p.y))*0.7 + 0.3;
  } else if (kind == 5) {   // floor
    float r = vUv.y;
    float web = filament(p*0.038 + 3.0, 0.018);
    float fine = filament(p*0.11 + flow*0.4, 0.014);
    float wave = pow(0.5 + 0.5*cos(r*26.0 - uPhase*5.0), 10.0);
    light = teal*(0.016 + 0.21*web*(0.5 + wave) + 0.07*fine + 0.02*wave)*(1.0 - smoothstep(0.55, 1.0, r));
  } else {                  // pale stacked slats
    float x = vUv.x*0.45 + seed*4.0 + 0.19*sin(vUv.x*2.1);
    float layer = vUv.y*0.95 + 0.37*floor(x);
    float fy = fract(layer), fx = fract(x);
    float w = fwidth(vUv.y*0.95) + 1e-4;
    float ridge = 0.62 + 0.38*step(0.5, fract(layer*4.0));
    float slab = ridge*smoothstep(0.0, w, fy - 0.14)*smoothstep(0.0, w, 0.86 - fy)
      *smoothstep(0.0, fwidth(x) + 1e-4, fx - 0.08)*step(0.22, hash(vec2(floor(x), floor(layer) + seed)));
    light = pale*slab*(0.30 + 0.34*hash(vec2(floor(layer), floor(x)))) + cyan*0.03;
  }
  if (kind == 0) light *= 0.80;   // the membranes sit behind the arms
  fragColor = vec4(inHue(light)*vLook.z*vNear*uGain, 1.0);
}`;

  const LINE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aA;
layout(location=1) in vec3 aB;
layout(location=2) in vec4 aSize;
layout(location=3) in vec4 aColor;
layout(location=4) in vec2 aLook;
layout(location=5) in float aPart;
layout(location=6) in vec4 aAt;     // a dash of dust only: where the simulation has it
layout(location=7) in vec4 aVel;
uniform float uLead;
uniform int uOff;
uniform float uRecall, uThinkClock;
${COMMON}
out float vSide;
out float vCore;
out vec3 vEnergy;
out vec4 vData;      // along the arm, channel and strand, offset, packet width
out vec3 vStream;    // the light of the data running in it
// In a block of its own: phones may allow a shader only 256 loose uniforms.
layout(std140) uniform Ends {
  vec4 uEnds[${STRANDS*PANELS}];   // where each strand lands; w: plugged in, plus a spark
};
uniform vec4 uTone[${STRANDS}];           // how the voice's pitch lights it, per panel
uniform vec2 uSnap[2];                    // strands snapped loose: age (or -1), which lot
uniform float uOut;                      // how far the speaking strands are out
uniform float uSprout;                   // and the thinking ones
// An arm: long smooth curves from the core to its panel. Everything that waves
// is cut from the sweep, so it passes on whole when one arm takes another's place.
float bump(float x) { return exp(-x*x); }
// Soft swellings that travel out along the arm.
float humps(float s, vec3 sweep) {
  return bump((s - fract(uPhase/6.2831853 + sweep.y*0.006))/0.055)
    + 0.7*bump((s - fract(uPhase*2.0/6.2831853 + sweep.x*0.006))/0.040);
}
float gTaut = 0.0;           // how hard the strand in hand is hauling
// shape: strand, trunk radius, turn to come out; path: twist, where it parts, angle.
vec3 armAt(float s, vec3 end, vec3 landing, vec3 sweep, vec3 shape, vec3 path, vec3 jolt, float grow) {
  vec3 axis = normalize(end);
  vec3 e1 = normalize(cross(axis, vec3(0.0, 1.0, 0.0))), e2 = cross(axis, e1);
  float along = clamp(s, 0.0, 1.0), free = sin(3.14159265*along);   // still at core and panel
  free *= 1.0 - 0.8*gTaut;       // a hauling strand draws straight
  vec3 p = mix(NEXUS, end, s) + sweep*free*1.2;
  p += e1*(17.0*sin(along*7.5 - uPhase*2.0 + sweep.x*0.05) + 4.0*sin(along*14.0 - uPhase*3.0 + sweep.z*0.04))*free;
  p += e2*(14.0*sin(along*5.5 + uPhase + sweep.z*0.05) + 22.0*humps(along, sweep))*free;
  // Together as a trunk, then each one away to its own point of the panel.
  float angle = path.z + path.x*along*6.2831853 + sweep.x*0.03 + sweep.z*0.02;
  float part = smoothstep(path.y, 1.0, along);
  float off = shape.y*(0.75 + 0.25*sin(along*9.0 + shape.x*1.9 - uPhase*2.0))*(1.0 - part)
    *smoothstep(0.02, 0.18, along);
  p += (e1*cos(angle) + e2*sin(angle))*off + (landing - end)*part;
  if (shape.z > 1.5) {           // a thinking strand bows out on its own, and slowly round
    float turn = path.z + uThinkClock*0.7*sign(path.x);
    p += (e1*cos(turn) + e2*sin(turn))*free*(78.0 + 13.0*shape.y);
    // It whips as it shoots out, and straightens as it arrives.
    p += (e1*sin(along*19.0 - uThinkClock*11.0 + shape.x) + e2*cos(along*16.0 - uThinkClock*9.0 + shape.x))
      *34.0*(1.0 - grow)*free;
  }
  if (jolt.x > 0.0) {            // torn off the panel, lashing about, then knitting back
    float loose = smoothstep(0.35, 1.0, along), age = jolt.y, turn = jolt.z;
    p += (e1*sin(along*13.0 - age*34.0 + turn) + e2*cos(along*10.0 - age*27.0 + turn*2.0))*40.0*jolt.x*loose
      + ((e1*cos(turn) + e2*sin(turn))*55.0 - axis*48.0)*jolt.x*loose*loose;
  }
  return p;
}
void main() {
  float end = float(gl_VertexID & 1);
  float side = float(gl_VertexID >> 1)*2.0 - 1.0;
  int kind = int(aLook.y + 0.5);
  float seed = aLook.x;
  float along = mix(aSize.z, aSize.w, end);
  vec3 a = aA, b = aB;
  bool lip = kind == 8;
  if (lip) kind = 5;
  float circling = 0.0, loud = 0.0;
  if (kind == 7) {           // a dash of dust, still pointing away from the core
    vec3 way = normalize(aAt.xyz + aVel.xyz*uLead);
    circling = ringGlow(way);
    float far = aAt.w;
    way = tugged(way, far);
    float reach = 0.5*(length(b) - length(a));
    a = way*(far - reach);
    b = way*(far + reach);
    loud = bandAt(way);
    float out_ = loud*(8.0 + 140.0*fract(seed*13.7));
    a += way*out_;
    b += way*(out_ + loud*40.0);
  } else if (kind == 6) {    // trash round the core, bobbing
    vec3 bob = normalize(0.5*(a + b) - NEXUS)*4.0*sin(uPhase*(1.0 + floor(seed*3.0)) + seed*40.0);
    a += bob; b += bob;
  }
  float eaten = 0.0;
  if (kind == 6 && uSuck > 0.0) {
    float one = swallowed(seed, length(a - NEXUS)), two = swallowed(seed, length(b - NEXUS));
    a = inward(a, one);
    b = inward(b, two);
    eaten = mix(one, two, end);
  }
  if (kind == 4 || kind == 7) {   // shell dashes drift outward and fade
    float f = fract(uPhase*(1.0 + floor(seed*3.0))/6.2831853 + seed*7.0);
    vec3 way = normalize(a - NEXUS)*26.0*(f - 0.5);
    a += way; b += way;
  }
  vec3 ra, rb, jolt = vec3(0.0);
  float home = 1.0, tone = 1.0, held = 0.0;
  if (int(aPart + 0.5) == ${PART.cage}) {                // the cage's edges and threads
    a = drawnUp(a, held);
    float other;
    b = drawnUp(b, other);
  }
  vec3 sweep = vec3(0.0);
  vec2 arm = vec2(0.0);       // screen direction of the curve at this very point
  float grow = 1.0;           // a thinking strand: how much of it is out
  if (kind == 3) {           // an arm ripples with the cloud but meets its solid panel
    int panel = int(seed);
    vec3 centre = uWinAt[panel].xyz;
    sweep = uBend[panel];
    float s = along;
    int strand = int(aA.x + 0.5);
    vec4 land = uEnds[panel*${STRANDS} + strand];
    // Out to where the bricks stand.
    vec3 landing = land.xyz*(1.0 + 23.0/length(land.xyz));
    home = min(land.w, 1.0);
    tone = uTone[strand][panel];
    for (int i = 0; i < 2; i++) {
      float age = uSnap[i].x;
      if (age < 0.0) continue;
      float luck = fract(sin(dot(vec3(float(strand), float(panel), uSnap[i].y), vec3(12.9898, 78.233, 37.719)))*43758.5453);
      if (luck > 0.15) continue;
      float force = smoothstep(0.0, 0.07, age)*(1.0 - smoothstep(0.35, 0.9, age));
      if (force > jolt.x) jolt = vec3(force, age, luck*41.0);
    }
    if (aA.z > 1.5) {
      // They come out one after another, then take turns drawing back and firing again.
      grow = clamp(uSprout*2.0 - (aA.z - 2.0), 0.0, 1.0);
      float beat = fract(uThinkClock*0.22 + aA.x*0.618 + seed*0.25);
      grow *= beat < 0.12 ? 1.0 - beat/0.12 : smoothstep(0.12, 0.34, beat);
    }
    vec4 dive = uDive[panel];
    gTaut = dive.z;
    vec3 p = armAt(s, centre, landing, sweep, aA, aB, jolt, grow)*dive.x;
    ra = rb = mix(breathe(p), p, s*s);
    // Neighbouring pieces share this direction, so the ribbon has no joints.
    vec3 before = armAt(s - 0.006, centre, landing, sweep, aA, aB, jolt, grow)*dive.x;
    vec3 after = armAt(s + 0.006, centre, landing, sweep, aA, aB, jolt, grow)*dive.x;
    arm = screen(view(after)) - screen(view(before));
    a = b = p;
  } else {
    ra = breathe(crowned(a, aPart));
    rb = breathe(crowned(b, aPart));
  }
  int part = kind == 7 ? ${PART.dust} : int(aPart + 0.5);
  vec2 born = uBorn[part];
  ra *= born.x; rb *= born.x;
  vec3 qa = view(ra), qb = view(rb);
  vec2 sa = screen(qa), sb = screen(qb);
  vec2 way = sb - sa;
  float len = length(way);
  way = len > 0.001 ? way/len : vec2(1.0, 0.0);
  if (kind == 3) way = length(arm) > 0.001 ? normalize(arm) : vec2(1.0, 0.0);
  vec3 q = mix(qa, qb, end);
  float width = mix(aSize.x, aSize.y, end)*depthScale(q)*uCam.z;
  float outline = lip ? rimward(q) : 0.0;
  width *= (1.0 + 0.6*outline)*(1.0 + 0.8*circling);
  // A strand carries one way only; a quiet one is out as far as its turn allows.
  float channel = 0.0, packet = 0.0, reveal = 1.0, fetched = 0.0, reel = 0.0, haul = 0.0;
  float body = -1.0;          // a strand's own line, apart from the data on it
  float parted = 1.0, share = 1.0;   // out of the trunk; how strongly its data shows
  if (kind == 3) {
    channel = mod(floor(aA.x + 0.5), 2.0) < 0.5 ? 1.0 : -1.0;
    if (aA.z >= 0.0 && aA.z < 1.5) {   // shoots out from the core, draws back after
      float shown = clamp(uOut*1.7 - aA.z*0.7, 0.0, 1.0)*1.14;
      reveal = 1.0 - smoothstep(shown - 0.14, shown, along);
    }
    // Three dozen strands lie together in the trunk, and their data piled up there
    // would light it like one thick vein: past the resting few, it shows faintly
    // until it has parted from the rest.
    parted = aA.z > 1.5 ? smoothstep(0.05, 0.40, along) : smoothstep(aB.y, aB.y + 0.35, along);
    if (aA.z >= 0.0) share = mix(0.08, 1.0, parted);
    if (aA.z > 1.5) {
      float length_ = 1.14*grow;
      reveal = 1.0 - smoothstep(length_ - 0.14, length_, along);
    }
    // More of the strands take hold to haul a panel.
    haul = uDive[int(seed)].z;
    if (aA.z < 1.5) reveal = max(reveal, haul);
    if (home < 1.0) {                  // drawn into the core, or reaching out again
      float length_ = 1.14*home;
      reveal *= 1.0 - smoothstep(length_ - 0.14, length_, along);
    }
    if (uRecall > 0.0) {             // thinking: half the strands send bits out, half fetch them in
      float run = along*2.5 - channel*uThinkClock*1.5 + aA.x*0.618 + seed*0.37;
      // Going out, a comet trailing its tail; coming in, a short round bit.
      float bit = channel > 0.0 ? pow(fract(run), 5.0) : pow(max(0.0, cos(6.2831853*run)), 10.0);
      fetched = uRecall*bit*reveal*share*(1.0 - smoothstep(0.91, 1.0, along));
      width *= 1.0 + 3.4*fetched;
    }
    if (haul > 0.0) {                  // bits run the way the panel is going
      // They move as the panel does, as fast and as slow.
      float wave = cos(6.2831853*(along*3.0 + uDive[int(seed)].w*4.5 + aA.x*0.618));
      reel = haul*pow(max(0.0, wave), 8.0)*reveal*share*(1.0 - smoothstep(0.91, 1.0, along));
      width *= 1.0 + 2.4*reel;
    }
    packet = (1.7 + 0.1*uOut)*depthScale(q)*uCam.z;
  }
  float halfWide = max(max(width, packet), 0.55) + 0.8;
  vec2 pos = (kind == 3 ? sa : mix(sa, sb, end)) + vec2(-way.y, way.x)*side*halfWide
    + way*(end*2.0 - 1.0)*min(halfWide, 1.2)*(kind == 3 ? 0.0 : 0.35);

  float pulse = 0.0;
  float level = aColor.a;
  if (kind == 0 || kind == 5) {   // veins carry fronts outward; the rose's answer his voice
    pulse = pow(0.5 + 0.5*cos(along*9.0 - uPhase*(4.0 + floor(seed*4.0)) + seed*40.0), 10.0);
    level *= 0.62 + 1.0*pulse + 0.18*uTalk;
    if (kind == 5) level *= roseGlow();
    if (lip) level *= (1.35 + 2.1*outline)/(0.4 + 0.6*roseGlow());   // eased when loud: stays a line
  } else if (kind == 2) {
    level *= (0.75 + 0.25*sin(uPhase*(1.0 + floor(seed*4.0)) + seed*30.0 + along*5.0) + 0.15*uTalk)*(1.0 + 1.4*held);
  } else if (kind == 3) {    // an arm: hair-fine, dark at the core
    // The line is never brighter than at rest; only the data on it lights up.
    // The strands that rest does not have are faint, and stay unlit until they
    // leave the trunk, so that a full bundle glows no more than a resting one.
    body = level*(0.02 + 1.05*pow(along, 1.3))*reveal*(1.0 - smoothstep(0.91, 1.0, along))
      *(aA.z < 0.0 ? 1.25 : 0.42*parted);
    level = aColor.a*(fetched*(1.6 + 3.2*along) + reel*(1.2 + 2.2*along));
  } else if (kind == 6) {    // glinting
    level *= (0.65 + 0.35*sin(uPhase*(3.0 + floor(seed*5.0)) + seed*90.0))*(1.0 + 0.55*uTalk);
  } else {
    float f = fract(uPhase*(1.0 + floor(seed*3.0))/6.2831853 + seed*7.0);
    level *= 0.35 + 0.9*sin(3.14159*f);
  }
  level *= 1.0 + 1.6*circling;
  // Every other strand that leaves the core is dim there too.
  if (kind != 3 && kind != 6) level *= 0.06 + 0.94*smoothstep(15.0, 270.0, length(mix(a, b, end)));
  vSide = side*halfWide;
  vCore = max(width, 0.55);
  // Lines thinner than a pixel dim instead of flickering.
  float light = nearness(q)*surge(mix(a, b, end))*uGain;
  vEnergy = aColor.rgb*level*min(1.0, width/0.55)*light;
  if (body >= 0.0) {          // the resting light: no swelling with his voice
    float resting = 1.0 + (surge(mix(a, b, end)) - 1.0)*0.34/(0.34 + 0.5*uTalk);
    vEnergy += aColor.rgb*body*min(1.0, width/0.55)*nearness(q)*resting*0.93;
  }
  vData = vec4(0.0);
  vStream = vec3(0.0);
  if (packet > 0.0) {
    float strength = (aA.z < 0.0 ? 2.6 - 0.6*uOut : 2.0)*(0.05 + pow(along, 1.15))*reveal*tone*(1.0 - smoothstep(0.91, 1.0, along));
    vData = vec4(along, channel*(1.0 + aA.x), sweep.x*0.013, packet);
    vStream = mix(aColor.rgb, vec3(0.34, 0.98, 1.0), 0.5)*strength*share*light*(1.0 - 0.85*uRecall);
  }
  float shown = born.y*(1.0 + 2.0*eaten)*(1.0 - smoothstep(0.90, 1.0, eaten));
  if (part == ${PART.under}) {          // creeping in, with a bright growing tip
    // How far it still is to the core: round the underside from the rim to the
    // bottom of the ball, then up the trunk.
    vec3 at_ = mix(a, b, end) - NEXUS;
    float r = length(at_);
    float path = r < ${glsl(TRUNK)} ? r : 346.0*(1.0 + acos(clamp(at_.y/r, -1.0, 1.0)));
    float tip = (path - uRoots - 40.0)/34.0;
    shown *= smoothstep(uRoots, uRoots + 60.0, path)*(1.0 + uTip*exp(-tip*tip));
  }
  if (uBornAt >= 0.0) {
    if (part == ${PART.cage}) {          // each edge blinks on at its own moment
      float due = 1.5 + 1.6*fract(seed*7.31 + step(0.0, aA.y + aB.y)*0.5), u = uBornAt - due;
      shown = u < 0.0 ? 0.0 : u < 0.07 ? 2.6 : u < 0.14 ? 0.0 : u < 0.19 ? 2.0 : u < 0.25 ? 0.15
        : 1.0 + 1.4*exp(-(u - 0.25)/0.16);
    } else if (kind == 7) shown *= smoothstep(8.0, 40.0, aAt.w);    // dust not yet shot
  }
  vEnergy *= shown*(1.0 + 2.5*loud);
  vStream *= shown;
  gl_Position = clip(pos);
  if (((uOff >> int(aPart + 0.5)) & 1) != 0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);   // switched off
}`;

  const LINE_FS = `#version 300 es
precision highp float;
uniform float uPhase;
uniform float uTalk;
in float vSide;
in float vCore;
in vec3 vEnergy;
in vec4 vData;
in vec3 vStream;
out vec4 fragColor;
${TINT}// A ribbon of this half width, with its soft edge.
float ribbon(float d, float wide) {
  return 0.72*clamp(wide + 0.5 - d, 0.0, 1.0) + 0.28*exp(-d*d/(2.0*wide*wide + 0.6));
}
// Data running along a channel: long comets going out, broken bursts coming in.
// Slots pass at a whole number per idle loop, so it repeats without a seam.
float data(out float head) {
  float way = sign(vData.y), strand = floor(abs(vData.y) - 0.5);
  float pace = mod(strand, 6.0) < 2.0 ? 0.0 : (mod(strand, 6.0) < 4.0 ? 1.0 : 2.0);
  float slots = way > 0.0 ? 2.2 + 0.3*pace : 3.2 + 0.4*pace;
  float turns = way > 0.0 ? 9.0 + 2.0*pace : 12.0 + 2.0*pace;
  float q = vData.x*slots - way*uPhase*turns/6.2831853 + vData.z + strand*0.37;
  float slot = floor(q), f = q - slot;
  // (The CPU reckons the same, to know when a bit reaches its panel.)
  float luck = fract((mod(slot, turns)*37.0 + strand*61.0 + 11.0)*0.6180339887);
  head = 0.0;
  // The louder he speaks, the more of the slots are filled.
  float filled = smoothstep(luck - 0.12, luck + 0.04, 0.36 + 0.56*smoothstep(0.04, 0.55, uTalk));
  if (filled <= 0.0) return 0.0;
  float behind = way > 0.0 ? 0.74 - f : f - 0.26;
  float tail = (way > 0.0 ? 0.24 : 0.30) + 0.34*fract(luck*7.0);
  float body = behind < 0.0 ? exp(-behind*behind/0.00025) : pow(max(0.0, 1.0 - behind/tail), 1.8);
  if (way < 0.0 && behind > 0.04) body *= 1.5*smoothstep(0.30, 0.52, fract(behind*11.0 + luck*3.0))
    *smoothstep(0.02, 0.20, 1.0 - fract(behind*11.0 + luck*3.0));
  head = filled*exp(-behind*behind/0.0006);
  return filled*body*(0.55 + 0.45*fract(luck*13.0));
}
void main() {
  float d = abs(vSide);
  vec3 light = vEnergy*ribbon(d, vCore);
  if (vData.y != 0.0) {
    float head, body = data(head);
    float wide = mix(vCore, vData.w, max(head, body*body));
    light += vStream*(body + 0.2*head)*clamp(wide + 0.5 - d, 0.0, 1.0);
  }
  fragColor = vec4(inHue(light), 1.0);
}`;

  const DOT_VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 aPos;    // xyz, size
layout(location=1) in vec4 aColor;
layout(location=2) in vec2 aLook;   // seed, square
layout(location=3) in float aPart;
layout(location=4) in vec4 aAt;     // dust only: where the simulation has it
layout(location=5) in vec4 aVel;
uniform float uLead;
uniform int uOff;
${COMMON}
out vec2 vAt;
out vec3 vEnergy;
out float vSquare;
void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1))*2.0 - 1.0;
  float seed = aLook.x;
  vec3 at = aPos.xyz;
  float mark = aLook.y;
  vec3 home = aPos.xyz;
  float ring = 0.0, loud = 0.0;
  vec2 born = uBorn[mark > 1.5 ? ${PART.dust} : int(aPart + 0.5)];
  if (mark > 1.5) {                  // dust
    vec3 way = normalize(aAt.xyz + aVel.xyz*uLead);
    loud = bandAt(way);
    float out_ = loud*(8.0 + 160.0*fract(seed*13.7));      // filling the bar to its tip
    ring = ringGlow(way);
    float far = aAt.w;
    if (uBornAt >= 0.0) born.y *= smoothstep(8.0, 40.0, far);    // dust not yet shot
    way = tugged(way, far);
    at = home = way*(far + out_);
    mark -= 2.0;
  } else if (mark < -1.5) {          // specks round the core
    at += normalize(at)*4.0*sin(uPhase*(1.0 + floor(fract(seed*3.1)*3.0)) + seed*50.0);
    if (uSuck > 0.0) {
      float eaten = swallowed(seed, length(at - NEXUS));
      at = inward(at, eaten);
      born.y *= (1.0 + 2.0*eaten)*(1.0 - smoothstep(0.90, 1.0, eaten));
    }
  }
  vec3 q = view(breathe(crowned(at, aPart))*born.x);
  float size = aPos.w*depthScale(q)*uCam.z*(1.0 + 0.55*ring + 0.9*loud);
  float blink = 0.66 + 0.34*sin(uPhase*(2.0 + floor(fract(seed*7.0)*7.0)) + seed*90.0);
  vAt = corner;
  vSquare = max(mark, 0.0);          // the marks below zero are round specks
  vec2 shape = mark > 0.5 ? vec2(1.25, 0.8) : vec2(1.0);
  vEnergy = aColor.rgb*aColor.a*blink*nearness(q)*surge(home)*uGain*min(1.0, size*size/2.2)*(1.0 + 0.2*uTalk)
    *(aLook.y < -0.5 ? roseGlow() : 1.0)*(1.0 + 1.8*ring)*(1.0 + 3.0*loud)*born.y;
  gl_Position = clip(screen(q) + corner*shape*max(size, 1.5)*0.75);
  if (((uOff >> int(aPart + 0.5)) & 1) != 0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);   // switched off
}`;

  const DOT_FS = `#version 300 es
precision highp float;
in vec2 vAt;
in vec3 vEnergy;
in float vSquare;
out vec4 fragColor;
${TINT}void main() {
  float soft = exp(-3.2*dot(vAt, vAt));
  float square = clamp((0.82 - max(abs(vAt.x), abs(vAt.y)))*3.0, 0.0, 1.0);
  fragColor = vec4(inHue(vEnergy)*mix(soft, square, vSquare), 1.0);
}`;

  // The outline of a panel: from diamond through round to square, with lobes.
  const OUTLINE = `
float outline(vec2 p, vec4 f) {
  float a = atan(p.y, p.x + 0.00001);
  return 1.0 + f.y*sin(2.0*a + uPhase) + f.z*sin(3.0*a - 2.0*uPhase + 1.7) + f.w*sin(5.0*a + 3.0*uPhase + 4.1);
}
float reach(vec2 p, float n) { return pow(pow(abs(p.x), n) + pow(abs(p.y), n), 1.0/n); }
`;

  // Which panel is over a point of the grid, now or a moment ago: the wall
  // itself (layer 0), or the second floor standing off it (layer 1).
  const PANEL_AT = `
float freshness(int i) { return i < ${PANELS} ? 1.0 : (i < ${2*PANELS} ? 0.72 : 0.44); }
float panelAt(vec3 grid, float layer, out vec4 shape, out vec2 place, out vec2 size, out float gain,
    out int who) {
  float presence = 0.0;
  who = 0;
  gain = 1.0; place = vec2(2.0); size = vec2(1.0); shape = vec4(2.0, 0.0, 0.0, 0.0);
  // Three moments of each panel, then the two stretches between them, so a quick
  // move sweeps the wall and leaves no gap behind it.
  for (int i = 0; i < ${5*PANELS}; i++) {
    int one = i < ${3*PANELS} ? i : i - ${3*PANELS};
    int two = i < ${3*PANELS} ? one : one + ${PANELS};
    vec4 w = uWin[one], b = uWin[two];
    // The second floor is smaller, and set a little to one side and up.
    if (layer > 0.5) {
      w.xy += vec2(0.34*w.z/grid.z, 0.30*w.w);
      w.zw *= 0.72;
      b.xy += vec2(0.34*b.z/grid.z, 0.30*b.w);
      b.zw *= 0.72;
    }
    float s = 0.0;       // the nearest point of the stretch
    if (two != one) {
      float turn = mod(b.x - w.x + 3.14159265, 6.2831853) - 3.14159265;
      vec2 here = vec2((mod(grid.x - w.x + 3.14159265, 6.2831853) - 3.14159265)*grid.z, grid.y - w.y);
      vec2 back = vec2(turn*grid.z, b.y - w.y);
      s = clamp(dot(here, back)/max(dot(back, back), 1.0), 0.0, 1.0);
      w += vec4(turn, b.y - w.y, b.zw - w.zw)*s;
    }
    float skin = layer > 0.5 ? mix(uDouble[one], uDouble[two], s) : 1.0;
    if (skin <= 0.0) continue;
    float du = (mod(grid.x - w.x + 3.14159265, 6.2831853) - 3.14159265)*grid.z;
    float dv = grid.y - w.y;
    if (abs(du) > w.z*1.6 || abs(dv) > w.w*1.6) continue;
    vec4 form = mix(uShape[one], uShape[two], s);
    vec2 p = vec2(du/w.z, dv/w.w);
    float fresh = mix(freshness(one), freshness(two), s);
    float here = skin*fresh*smoothstep(0.12, -0.22, reach(p, form.x) - outline(p, form));
    if (here > presence) {
      presence = here; shape = form; place = p; size = w.zw; gain = uWinAt[one % ${PANELS}].w;
      who = one % ${PANELS};
    }
  }
  return presence;
}
`;

  const DECOR_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aA;
layout(location=1) in vec3 aB;
layout(location=2) in vec3 aGrid;
layout(location=3) in vec4 aLook;    // lift of each end, seed, kind
${COMMON}
${OUTLINE}
${PANEL_AT}
out float vSide;
out float vCore;
out vec3 vEnergy;
out vec4 vData;
out vec3 vStream;
void main() {
  float end = float(gl_VertexID & 1), side = float(gl_VertexID >> 1)*2.0 - 1.0;
  vec4 shape; vec2 place, size; float gain; int who;
  float presence = panelAt(aGrid, 1.0, shape, place, size, gain, who);
  float seed = aLook.z, rise = smoothstep(0.0, 1.0, clamp(presence*1.8 - seed*0.6, 0.0, 1.0));
  int kind = int(aLook.w + 0.5);
  // Struts grow up to the floor above as it arrives.
  vec3 a = aA*aLook.x*uDive[who].x, b = aB*mix(aLook.x, aLook.y, rise)*uDive[who].x;
  vec3 qa = view(a), qb = view(b);
  vec2 sa = screen(qa), sb = screen(qb), way = sb - sa;
  way = length(way) > 0.001 ? normalize(way) : vec2(1.0, 0.0);
  vec3 q = mix(qa, qb, end);
  float thick = kind == 0 ? 1.3 : (kind == 1 ? 1.0 : (kind == 2 ? 2.8 : 1.8));
  float width = thick*depthScale(q)*uCam.z;
  float halfWide = max(width, 0.55) + 0.8;
  vec2 pos = mix(sa, sb, end) + vec2(-way.y, way.x)*side*halfWide + way*(end*2.0 - 1.0)*0.4;
  float twinkle = 0.7 + 0.3*sin(uPhase*(1.0 + floor(seed*4.0)) + seed*60.0);
  float level = kind == 0 ? 0.85*(0.45 + 0.55*end) : (kind == 1 ? 0.70 : (kind == 2 ? 1.45 : 1.15));
  vSide = side*halfWide;
  vCore = max(width, 0.55);
  vData = vec4(0.0);
  vStream = vec3(0.0);
  vEnergy = vec3(0.04, 0.80, 1.0)*level*twinkle*(1.0 + 0.2*uTalk)*nearness(q)*surge(aA)*rise*gain*uGain*uDive[who].y;
  gl_Position = rise > 0.002 ? clip(pos) : vec4(2.0, 2.0, 2.0, 1.0);
}`;

  const BLOCK_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aCentre;
layout(location=1) in vec3 aAcross;
layout(location=2) in vec3 aUp;
layout(location=3) in vec3 aOut;
layout(location=4) in vec3 aGrid;    // angle round, arc up from the equator, ring radius
layout(location=5) in float aKey;
layout(location=6) in vec2 aOpen;    // no lower edge; width of the upper notch
${COMMON}
${OUTLINE}
${PANEL_AT}
out vec2 vUv;
out vec2 vPanel;
flat out vec2 vSize;
flat out vec2 vOpen;
flat out vec4 vLook;    // key, unused, gain, deep
flat out vec4 vShape;
flat out int vFace;
flat out float vPresence;
flat out float vFacing;
flat out float vNearSide;
out float vNear;
uniform float uLayer;    // 0 the wall itself, 1 the second skin standing off it
uniform vec4 uRipple[${RIPPLERS*PANELS}];   // where data landed: angle, arc, age, strength
uniform float uShuffle, uStep;
void main() {
  // Is an arm's panel over this brick, or was it a moment ago?
  vec4 shape; vec2 place, size; float gain; int who;
  float presence = panelAt(aGrid, uLayer, shape, place, size, gain, who);
  // Brick by brick, in no fixed order, they rise into place and sink again.
  float rise = smoothstep(0.0, 1.0, clamp(presence*1.8 - aKey*0.75, 0.0, 1.0));
  // Six faces of a box: front, back, right, left, top, bottom.
  int face = (gl_VertexID/6 + 1) % 6;    // the mat behind first, the face last
  int k = gl_VertexID % 6;
  int corner = k < 3 ? k : (k == 3 ? 2 : (k == 4 ? 1 : 3));
  vec2 c = vec2(float(corner & 1), float(corner >> 1));
  float halfW = length(aAcross), halfH = length(aUp);
  float deep = ${glsl(ROW)}*(0.32 + 0.8*aKey*aKey)*rise;
  vec3 across = aAcross/halfW, up = aUp/halfH;
  vec3 s;                 // -1..1 across and up, 0..1 outward
  vec3 normal;
  if (face < 2) {
    s = vec3(c*2.0 - 1.0, face == 0 ? 1.0 : 0.0);
    normal = face == 0 ? aOut : -aOut;
    vUv = c*vec2(halfW, halfH)*2.0;
    vSize = vec2(halfW, halfH)*2.0;
  } else if (face < 4) {
    s = vec3(face == 2 ? 1.0 : -1.0, c.y*2.0 - 1.0, c.x);
    normal = face == 2 ? across : -across;
    vUv = c*vec2(deep, halfH*2.0);
    vSize = vec2(deep, halfH*2.0);
  } else {
    s = vec3(c.x*2.0 - 1.0, face == 4 ? 1.0 : -1.0, c.y);
    normal = face == 4 ? up : -up;
    vUv = c*vec2(halfW*2.0, deep);
    vSize = vec2(halfW*2.0, deep);
  }
  // A bit of data arriving sends a small ring out across the first floor.
  float ring = 0.0;
  if (uLayer < 0.5) {
    for (int i = 0; i < ${RIPPLERS*PANELS}; i++) {
      vec4 drop = uRipple[i];
      if (drop.w <= 0.0) continue;
      float du = (mod(aGrid.x - drop.x + 3.14159265, 6.2831853) - 3.14159265)*aGrid.z, dv = aGrid.y - drop.y;
      float off = (length(vec2(du, dv)) - 6.0 - 150.0*drop.z)/10.0;
      if (abs(off) < 2.5) ring += drop.w*exp(-off*off);
    }
    ring = min(ring, 1.2);
  }
  // Toward the middle of a panel the bricks step out of the flat wall, each a
  // little up (away from the core) or down at random, and shine a bit more.
  float middle = (1.0 - smoothstep(0.0, 0.95, length(place)))*rise;
  float lift = (fract(aKey*43.758) < 0.5 ? -1.0 : 1.0)*(0.4 + 0.6*fract(aKey*91.337))*9.0*middle;
  if (uShuffle > 0.0) {      // thinking: bricks hop in turn, and a bar reads each panel
    float tick = uStep + aKey*3.0, n = floor(tick);
    float was = fract(sin(dot(vec2(aKey, mod(n - 1.0, 64.0)), vec2(127.1, 311.7)))*43758.5453);
    float now_ = fract(sin(dot(vec2(aKey, mod(n, 64.0)), vec2(127.1, 311.7)))*43758.5453);
    float up_ = mix(step(0.76, was), step(0.76, now_), smoothstep(0.0, 0.30, fract(tick)));
    float bar = fract(uStep*0.25)*2.6 - 1.3, read = (place.y - bar)/0.09;
    lift += uShuffle*rise*up_*13.0;
    ring += uShuffle*(up_*0.7 + 1.3*exp(-read*read));
  }
  // Bricks keep their places on the grid and push up out of it.
  vec3 p = aCentre*(1.0 + 0.12*uLayer) + aAcross*s.x + aUp*s.y + aOut*(deep*s.z + mix(-20.0, 17.0, rise) + 6.5*ring*rise + lift);
  // The back face spreads over the gaps: a dark mat that makes the panel solid.
  if (face == 1) p += (across*s.x + up*s.y)*${glsl(0.12 * 7.8)};
  p *= uDive[who].x;       // a plunging panel draws in towards the core
  vec3 q = view(p);
  vec3 outward = view(aOut);
  vNearSide = smoothstep(-0.05, 0.35, dot(outward, normalize(vec3(-q.xy, uModel.w/uModel.z - q.z))));
  vFacing = dot(view(normal), vec3(-q.xy, uModel.w/uModel.z - q.z)) > 0.0 ? 1.0 : 0.0;
  vPanel = place + s.xy*vec2(halfW, halfH)/size;
  vOpen = aOpen;
  float blue = clamp(-1.5*aCentre.y/${glsl(DOME)} - aCentre.z/${glsl(DOME)} - 0.75, 0.0, 1.0);
  vLook = vec4(aKey, ring, gain, blue);
  vShape = shape;
  vFace = face;
  vPresence = rise*uDive[who].y;
  vNear = nearness(q)*surge(aCentre)*(1.0 + 0.3*middle);
  // No arm, no brick.
  bool shown = rise > 0.002 && !(face == 5 && aOpen.x > 0.5);
  gl_Position = shown ? clip(screen(q)) : vec4(2.0, 2.0, 2.0, 1.0);
}`;

  const BLOCK_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec2 vPanel;
flat in vec2 vSize;
flat in vec2 vOpen;
flat in vec4 vLook;
flat in vec4 vShape;
flat in int vFace;
flat in float vPresence;
flat in float vFacing;
flat in float vNearSide;
in float vNear;
uniform float uPhase;
uniform float uTalk;
uniform float uGain;
out vec4 fragColor;
${OUTLINE}
${TINT}void main() {
  float seed = vLook.x, deep = vLook.w;
  float du = min(vUv.x, vSize.x - vUv.x), dv = min(vUv.y, vSize.y - vUv.y);
  if (vFace < 2) {          // the two halves of an L share no edge
    if (vOpen.x > 0.5) dv = vSize.y - vUv.y;
    if (vOpen.y > 0.0 && vUv.x < vOpen.y) dv = vUv.y;
  }
  float border = clamp(1.25 - min(du/(fwidth(vUv.x) + 0.0001), dv/(fwidth(vUv.y) + 0.0001)), 0.0, 1.0);
  vec3 fill = mix(vec3(0.0, 0.62, 0.76), vec3(0.004, 0.11, 0.70), deep);
  vec3 rim = mix(vec3(0.20, 0.92, 1.0), vec3(0.02, 0.36, 1.0), deep);
  vec3 light;
  if (vFace == 0) light = fill*(0.62 + 0.14*vUv.y/vSize.y) + rim*0.40*border;
  else if (vFace == 1) light = vec3(0.0);
  else light = fill*0.11 + rim*0.24*border;
  light *= mix(0.30, 1.0, vFacing);
  // A few blocks at a time light up as data passes through them.
  float busy = pow(0.5 + 0.5*sin(uPhase*(1.0 + floor(seed*3.0)) + seed*91.0), 22.0);
  light *= 0.70 + 0.55*fract(seed*7.3) + 1.1*busy + 0.20*uTalk + 1.0*vLook.y;
  // Faded, uneven edges.
  float r = reach(vPanel, vShape.x)/outline(vPanel, vShape);
  float soft = smoothstep(1.10, 0.42, r);
  light *= mix(0.07, 1.0, soft)*vPresence*vLook.z;
  // How much of what lies behind each surface hides (only on the near side).
  float cover = (vFace == 0 ? 0.42 : vFace == 1 ? 0.46 : 0.0)*soft*vPresence*vNearSide;
  fragColor = vec4(inHue(light)*vNear*uGain, cover);
}`;

  // The grid of bricks covers the whole ball, but only those near a panel can
  // show. They are picked out here, keeping their order, so that the card never
  // runs the rest of them.
  const wrapped = angle => angle - TAU*Math.floor((angle + Math.PI)/TAU);
  // Round each panel, now and just before: the stretch of the grid it can reach.
  function panelBounds(windows, dives) {
    const bounds = [];
    for (let i = 0; i < PANELS; i++) {
      if (dives[4*i + 1] <= 0) continue;               // gone from sight
      let turn = 0, at = windows[4*i], low = 0, high = 0, up = Infinity, down = -Infinity, wide = 0, tall = 0;
      for (let step = 0; step < 3; step++) {
        const o = 4*(step*PANELS + i);
        turn += wrapped(windows[o] - at);
        at = windows[o];
        low = Math.min(low, turn); high = Math.max(high, turn);
        up = Math.min(up, windows[o + 1]); down = Math.max(down, windows[o + 1]);
        wide = Math.max(wide, windows[o + 2]); tall = Math.max(tall, windows[o + 3]);
      }
      // The shaders look no further than 1.6 half sizes; the 2 is for rounding.
      bounds.push({ angle: windows[4*i] + (low + high)/2, span: (high - low)/2, wide: 1.6*wide + 2,
        arc: (up + down)/2, rise: (down - up)/2 + 1.6*tall + 2 });
    }
    return bounds;
  }
  // Instance data of which only the pieces within those bounds are drawn.
  class Sifted {
    constructor(data, floats, grid) {
      this.all = data; this.floats = floats; this.grid = grid;   // grid: angle, arc, ring
      this.some = new Float32Array(data.length);
      this.count = 0;
    }

    pick(gl, buffer, bounds) {
      const { all, some, floats, grid } = this;
      let n = 0;
      for (let o = 0; o < all.length; o += floats) {
        const angle = all[o + grid], arc = all[o + grid + 1], ring = all[o + grid + 2];
        for (const b of bounds) {
          if (Math.abs(arc - b.arc) > b.rise
            || Math.abs(wrapped(angle - b.angle)) > b.span + b.wide/ring) continue;
          for (let k = 0; k < floats; k++) some[n + k] = all[o + k];
          n += floats;
          break;
        }
      }
      this.count = n/floats;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      if (n) gl.bufferSubData(gl.ARRAY_BUFFER, 0, some, 0, n);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
    }
  }

  class Pass {
    constructor(gl, model) {
      this.gl = gl;
      const uniforms = ['uRes', 'uCam', 'uModel', 'uRotation', 'uTilt', 'uPhase', 'uTalk', 'uGain', 'uNoise',
        'uWin', 'uWinAt', 'uShape', 'uDouble', 'uLayer', 'uBend', 'uOut', 'uTone', 'uSnap', 'uRipple', 'uLead', 'uBands', 'uOff',
        'uCrown', 'uClench', 'uRecall', 'uThinkClock', 'uShuffle', 'uStep', 'uRing', 'uTug', 'uTurn', 'uSprout', 'uDive', 'uBorn', 'uRoots', 'uTip', 'uBornAt', 'uSuck', 'uRose'];
      this.windows = new Float32Array(12*PANELS);
      this.shapes = new Float32Array(12*PANELS);
      this.doubles = new Float32Array(3*PANELS);
      this.middles = new Float32Array(4*PANELS);
      this.bends = new Float32Array(3*PANELS);
      this.ends = new Float32Array(4*STRANDS*PANELS);
      this.spots = new Float32Array(2*STRANDS*PANELS);
      this.tones = new Float32Array(4*STRANDS);
      this.snaps = new Float32Array(4);
      this.drops = new Float32Array(4*RIPPLERS*PANELS);
      this.pulls = new Float32Array(3*PANELS);
      this.earlier = new Float32Array(3*PANELS);
      this.tug = new RingTug();
      this.roam = new Roam(model.geometry.walks);
      this.dives = new Float32Array(4*PANELS);
      this.holds = new Float32Array(PANELS);
      this.born = new Float32Array(22);
      this.creep = creepTable(model.geometry.lines, model.geometry.tags[1]);
      const program = (fs, vs) => global.HoloGL.makeProgram(gl, fs, vs, uniforms);
      this.mesh = program(MESH_FS, MESH_VS);
      this.line = program(LINE_FS, LINE_VS);
      gl.uniformBlockBinding(this.line.program, gl.getUniformBlockIndex(this.line.program, 'Ends'), 0);
      this.endsBuffer = gl.createBuffer();
      gl.bindBuffer(gl.UNIFORM_BUFFER, this.endsBuffer);
      gl.bufferData(gl.UNIFORM_BUFFER, this.ends.byteLength, gl.DYNAMIC_DRAW);
      this.dot = program(DOT_FS, DOT_VS);
      this.block = program(BLOCK_FS, BLOCK_VS);
      this.scaffold = program(LINE_FS, DECOR_VS);

      const array = (data, floats, sizes, divisor) => {
        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        let offset = 0;
        sizes.forEach((size, i) => {
          gl.enableVertexAttribArray(i);
          gl.vertexAttribPointer(i, size, gl.FLOAT, false, floats*4, offset*4);
          gl.vertexAttribDivisor(i, divisor);
          offset += size;
        });
        return vao;
      };
      const g = model.geometry;
      this.dust = new DustCloud(gl, g.dust);
      this.meshVao = array(g.mesh, MESH_FLOATS, [3, 3, 2, 4, 2], 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, g.index, gl.STATIC_DRAW);
      this.meshCount = g.index.length;
      this.lineVao = array(g.lines, LINE_FLOATS, [3, 3, 4, 4, 2], 1);
      this.lineCount = g.lines.length/LINE_FLOATS;
      this.dotVao = array(g.dots, DOT_FLOATS, [4, 4, 2], 1);
      this.dotCount = g.dots.length/DOT_FLOATS;
      this.blockVao = array(g.blocks, BLOCK_FLOATS, [3, 3, 3, 3, 3, 1, 2], 1);
      this.blockBuffer = gl.getParameter(gl.ARRAY_BUFFER_BINDING);
      gl.bufferData(gl.ARRAY_BUFFER, g.blocks, gl.DYNAMIC_DRAW);       // rewritten each frame
      this.blocks = new Sifted(g.blocks, BLOCK_FLOATS, 12);
      // A box is six faces of two triangles; naming its shared corners once
      // lets the card work each out once.
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, Uint8Array.from({ length: 36 },
        (_, i) => 6*Math.floor(i/6) + [0, 1, 2, 2, 1, 5][i % 6]), gl.STATIC_DRAW);
      this.decorVao = array(g.decor, DECOR_FLOATS, [3, 3, 3, 4], 1);
      this.decorBuffer = gl.getParameter(gl.ARRAY_BUFFER_BINDING);
      gl.bufferData(gl.ARRAY_BUFFER, g.decor, gl.DYNAMIC_DRAW);
      this.decor = new Sifted(g.decor, DECOR_FLOATS, 6);
      // The layer of each corner, line and dot, in a buffer of its own.
      [[this.meshVao, 5, 0], [this.lineVao, 5, 1], [this.dotVao, 3, 1]].forEach(([vao, slot, divisor], i) => {
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, Uint8Array.from(g.tags[i]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(slot);
        gl.vertexAttribPointer(slot, 1, gl.UNSIGNED_BYTE, false, 0, 0);
        gl.vertexAttribDivisor(slot, divisor);
      });
      gl.bindVertexArray(null);

      // Repeating noise for the webbing of the membranes.
      const random = mulberry32(0x4e4f4953);
      const texels = Uint8Array.from({ length: 32*32*32 }, () => Math.floor(random()*256));
      this.noise = gl.createTexture();
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_3D, this.noise);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, 32, 32, 32, 0, gl.RED, gl.UNSIGNED_BYTE, texels);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) {
        gl.texParameteri(gl.TEXTURE_3D, axis, gl.REPEAT);
      }
      gl.activeTexture(gl.TEXTURE0);
    }

    draw(engine, phase, camera) {
      const gl = this.gl, model = engine.U;
      const { walks, bends } = model.geometry, round = roundOf(engine);
      walks.forEach((walk, i) => {
        LAGS.forEach((lag, step) => {
          const at = this.roam.pose(i, engine, lag*PANEL_SECONDS), slot = (step*PANELS + i)*4;
          this.doubles[step*PANELS + i] = at.double;
          this.windows.set([at.angle, at.arc, at.halfW, at.halfH], slot);
          this.shapes.set([at.square, at.two, at.three, at.five], slot);
          if (!step) this.middles.set([...shellPoint(at.angle, elevationAt(at.arc)), at.gain], i*4);
        });
        // The arm's sweep passes on with the place, so the loop has no seam.
        const worn = this.roam.worn(i, engine);
        const from = bends[worn], to = bends[walks[worn].next], f = round;
        this.bends.set(from.map((v, c) => v + (to[c] - v)*f), i*3);
        const dive = this.roam.diving(i);
        this.dives.set(dive ? [dive.reach, dive.fade, dive.taut, dive.travel] : [1, 1, 0, 0], 4*i);
        this.holds[i] = dive ? dive.fade : 1;
        landings(walks, i, engine, this.ends, this.spots, this.tones);
        ripples(i, engine, phase, this.bends[i*3], this.ends, this.spots, this.drops);
      });
      const vortex = engine.mind.ultron.w.vortex;
      const born = engine.arrival?.ultron ?? null;
      bornLayers(born, this.born);
      const crept = born === null ? 1 : over01(born, 0, 1.7), step = Math.min(63, Math.floor(crept*64));
      const roots = born === null ? -100
        : this.creep[step] + (this.creep[step + 1] - this.creep[step])*(crept*64 - step) - 60*crept;
      const tip = born === null ? 0 : 2*(1 - over01(born, 1.4, 2.0));
      const suck = sucked(engine);
      const places = (then, out) => {
        const at = roundAt(then);
        walks.forEach((walk, i) => {
          let here = this.roam.live && this.roam.place(i, then);
          if (!here) {
            const panel = trailAt(walks, this.roam.worn(i, engine), at, 0);
            here = [panel.angle, panel.arc];
          }
          out.set(unit(shellPoint(here[0], elevationAt(here[1]))), 3*i);
        });
        return out;
      };
      this.dust.advance(engine.tAbs || 0, then => {
        this.tug.step(then, DUST_STEP, places(then, this.pulls), places(then - DUST_STEP, this.earlier), vortex);
        return this.pulls;
      }, vortex, this.holds, born, engine.leaving?.ultron);
      this.snaps.set([-1, 0, -1, 0]);
      (engine.weave ? engine.weave.snaps.slice(-2) : []).forEach((snap, i) => this.snaps.set([snap.age, snap.seed], i*2));
      gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.endsBuffer);
      gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.ends);
      const use = shader => {
        const u = shader.u;
        gl.useProgram(shader.program);
        gl.uniform2f(u.uRes, engine.W, engine.H);
        gl.uniform3f(u.uCam, camera[0], camera[1], camera[2]);
        gl.uniform4f(u.uModel, model.x, model.y, model.scale, model.focal);
        gl.uniformMatrix3fv(u.uRotation, false, model.view.matrix);
        gl.uniform2f(u.uTilt, Math.cos(TILT), Math.sin(TILT));
        gl.uniform1f(u.uPhase, phase);
        gl.uniform1f(u.uTalk, engine.ultronSwell);
        gl.uniform1f(u.uGain, model.gain);
        gl.uniform4fv(u.uWin, this.windows);
        gl.uniform4fv(u.uWinAt, this.middles);
        gl.uniform4fv(u.uShape, this.shapes);
        gl.uniform1fv(u.uDouble, this.doubles);
        gl.uniform4fv(u.uDive, this.dives);
        gl.uniform2fv(u.uBorn, this.born);
        gl.uniform1f(u.uRoots, roots);
        gl.uniform1f(u.uTip, tip);
        gl.uniform1f(u.uBornAt, born ?? -1);
        gl.uniform1f(u.uSuck, suck);
        gl.uniform1f(u.uRose, engine.rose);
        gl.uniform3fv(u.uBend, this.bends);
        gl.uniform4fv(u.uTone, this.tones);
        gl.uniform2fv(u.uSnap, this.snaps);
        gl.uniform4fv(u.uRipple, this.drops);
        gl.uniform1f(u.uLead, this.dust.lead);
        const mind = engine.mind.ultron, think = mind.w;
        gl.uniform1f(u.uRing, think.vortex*(1 + 0.5*mind.pulse()));
        gl.uniform2fv(u.uTug, this.tug.bend);
        gl.uniform1f(u.uTurn, this.tug.turn);
        gl.uniform1f(u.uCrown, mind.crown.angle);
        gl.uniform1f(u.uClench, think.crown*(0.17 + 0.07*mind.pulse()));
        gl.uniform1f(u.uRecall, think.recall);
        gl.uniform1f(u.uSprout, mind.sprout);
        gl.uniform1f(u.uThinkClock, mind.clock);
        gl.uniform1f(u.uShuffle, think.shuffle);
        gl.uniform1f(u.uStep, mind.clock*2.4);
        gl.uniform4fv(u.uBands, engine.spectrum.ultron);
        gl.uniform1i(u.uOff, model.off);
        // Thinking brings more strands out to fetch with.
        gl.uniform1f(u.uOut, Math.max(engine.weave ? engine.weave.out : 0, 0.65*engine.mind.ultron.w.recall));
        return u;
      };
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_3D, this.noise);
      const u = use(this.mesh);
      gl.uniform1i(u.uNoise, 2);
      gl.bindVertexArray(this.meshVao);
      gl.drawElements(gl.TRIANGLES, this.meshCount, gl.UNSIGNED_INT, 0);
      use(this.line);
      gl.bindVertexArray(this.lineVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.lineCount);
      const dusty = !(model.off >> PART.dust & 1), cloud = this.dust;
      if (dusty) {
        gl.bindVertexArray(cloud.dashVao[cloud.now]);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, cloud.dashes);
      }
      use(this.dot);
      gl.bindVertexArray(this.dotVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.dotCount);
      if (dusty) {
        gl.bindVertexArray(cloud.dotVao[cloud.now]);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, cloud.dots);
      }
      // Bricks are light that also hides: premultiplied over, then back to additive.
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const bounds = panelBounds(this.windows, this.dives);
      this.blocks.pick(gl, this.blockBuffer, bounds);
      this.decor.pick(gl, this.decorBuffer, bounds);
      // Floor, then the scaffold on it, then the floor the scaffold holds up.
      for (const skin of [0, 1]) {
        if (skin && !(model.off >> PART.struts & 1)) {
          gl.blendFunc(gl.ONE, gl.ONE);
          use(this.scaffold);
          gl.bindVertexArray(this.decorVao);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.decor.count);
          gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        }
        if (model.off >> (skin ? PART.floor2 : PART.floor1) & 1) continue;
        const layer = use(this.block).uLayer;
        gl.uniform1f(layer, skin);
        gl.bindVertexArray(this.blockVao);
        gl.drawElementsInstanced(gl.TRIANGLES, 36, gl.UNSIGNED_BYTE, 0, this.blocks.count);
      }
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindVertexArray(null);
      gl.activeTexture(gl.TEXTURE0);
    }
  }

  function build(engine) {
    engine.U = { off: 0, x: 1342, y: 545, scale: 1, gain: 1, focal: 1500,
      view: new global.ModelView(0), geometry: buildAnatomy(mulberry32(0x554c5452)) };
  }

  // Where a model point lands on screen, matching the vertex shaders.
  function project(model, phase, p) {
    const yaw = 0.09*Math.sin(phase + 0.7), c = Math.cos(yaw), s = Math.sin(yaw);
    const x = c*p[0] + s*p[2], z = c*p[2] - s*p[0], y = p[1], m = model.view.matrix;
    const q = [m[0]*x + m[3]*y + m[6]*z, m[1]*x + m[4]*y + m[7]*z, m[2]*x + m[5]*y + m[8]*z];
    const tc = Math.cos(TILT), ts = Math.sin(TILT);
    const ty = q[1]*tc + q[2]*ts, tz = q[2]*tc - q[1]*ts;
    const k = model.scale*model.focal/(model.focal - tz*model.scale);
    return [model.x + q[0]*k, model.y + ty*k, k];
  }

  function draw(engine, time, ribbons, points) {
    const model = engine.U;
    const phase = TAU * time / LOOP_SECONDS;
    const voice = engine.fastAmp, accent = engine.onset;
    // Only the rose changes size with sound (see the shaders).
    model.scale = 0.91 + 0.011*Math.sin(phase*3 + 0.6);
    model.gain = (0.93 + 0.04*Math.sin(phase*2 + 1.1) + 0.07*engine.ultronSwell + 0.03*voice)
      *(1 + 0.05*engine.surge);

    const born = engine.arrival?.ultron ?? null;
    let shown = born === null ? 1 : ease(over01(born, 1.1, 2.4));
    const glow = (px, py, size, r, g, b, alpha) =>
      points.add(px, py, size, ...inHue([r, g, b]), alpha*shown);
    const [x, y, k] = project(model, phase, NEXUS);
    // The beat that runs out through him starts here.
    const since = ((phase*6/TAU) % 1 + 1) % 1;
    const beat = Math.min(1, since/0.12)*Math.exp(-9*Math.max(0, since - 0.12));
    const vortex = engine.mind.ultron.w.vortex;
    if (vortex > 0 && !(model.off >> PART.dust & 1)) {
      const e = RING_E, f = RING_F;
      const head = engine.mind.ultron.clock*1.4, shine = RING_SHINE*vortex*(1 + 0.6*engine.mind.ultron.pulse());
      for (let i = 0; i < 240; i++) {
        const a = i*TAU/240, c = Math.cos(a), s = Math.sin(a);
        const [up, outward] = engine.ultron?.tug.at(a) || [0, 0];
        const way = unit([0, 1, 2].map(n => e[n]*c + f[n]*s + RING_AXIS[n]*up));
        const [px, py, size] = project(model, phase, way.map(v => v*352*(1 + outward)));
        const run = 0.65 + 1.1*Math.max(0, Math.cos(a - head))**8;
        glow(px, py, 62*size, 0.02, 0.50, 1, 0.030*run*shine);
        glow(px, py, 17*size, 0.20, 0.82, 1, 0.052*run*shine);
      }
    }
    if (model.off >> PART.core & 1) return;
    if (born !== null) {
      // The core takes light with a flash.
      shown = 1;
      const flash = Math.exp(-(((born - 1.35)/0.22)**2));
      glow(x, y, 460*k, 0.05, 0.60, 1, 0.34*flash);
      glow(x, y, 100*k, 0.95, 0.96, 0.95, 1.4*flash);
      shown = over01(born, 1.1, 1.4);
      const fed = sucked(engine);        // swelling with what it swallows
      if (fed > 0) {
        glow(x, y, (60 + 90*fed)*k, 0.34, 0.90, 1, 0.55*fed);
        glow(x, y, (14 + 22*fed)*k, 1, 0.97, 0.92, 1.6*fed);
      }
    }
    const thought = engine.mind.ultron.pulse();
    if (thought > 0) {
      glow(x, y, (150 + 190*(1 - thought))*k, 0.20, 0.80, 1, 0.13*thought);
      glow(x, y, (52 + 20*thought)*k, 0.95, 0.96, 0.95, 0.55*thought);
    }
    glow(x, y, 880*k, 0.006, 0.20, 0.80, 0.060*model.gain);
    glow(x, y, (110 + 50*beat)*k, 0.20, 0.80, 1, 0.05*beat);
    glow(x, y, 300*k, 0.02, 0.56, 0.90, 0.02 + 0.02*voice);
    glow(x, y, 80*k, 0.34, 0.90, 1, 0.14 + 0.12*voice);
    glow(x, y, 38*k, 0.95, 0.96, 0.95, 0.55 + 0.30*accent);
    glow(x, y, 17*k, 1, 0.95, 0.90, 1.5 + 0.6*accent);
    glow(x, y, 7*k, 1, 1, 1, 2.6);
  }

  global.HoloUltron = { build, draw, Pass, Roam, LAYERS, ARRIVES };
})(window);
