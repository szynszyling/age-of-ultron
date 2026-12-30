/* Fine static geometry, posed on the GPU: Jarvis's layered circuit shell.
 * The builder only makes arrays, so it also runs without WebGL. */
(function (global) {
  'use strict';
  const { TAU, mulberry32 } = global.HoloGL;

  const WIRE_FLOATS = 14; // a3, b3, width, gain, group, seed, s0, s1, speed, amp
  const SHEET_FLOATS = 13; // pos3, normal3, uv2, s, t, seed, gain, group

  const add = (a, b, k = 1) => [a[0] + b[0]*k, a[1] + b[1]*k, a[2] + b[2]*k];
  const cross = (a, b) => [a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0]];
  const unit = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0]/l, a[1]/l, a[2]/l]; };

  // ---------------------------------------------------------------------------
  // Jarvis
  // ---------------------------------------------------------------------------
  // His named layers, inside out; the viewer can switch each off (one bit each).
  const PART = { haze: 0, core: 1, fan: 2, swarm: 3, circuits: 4, plates: 5, girders: 6, belts: 7,
    decks: 8, currents: 9, rings: 10, spurs: 11 };
  const LAYERS = [['1', 'Core'], ['2', 'Fan'], ['3', 'Swarm'], ['4', 'Circuits'], ['5', 'Plates'], ['6', 'Girders'],
    ['7', 'Belts'], ['8', 'Decks'], ['9', 'Currents'], ['10', 'Rings'], ['11', 'Spurs']]
    .map(([tag, name]) => [tag, name, Number(tag)]).concat([['H', 'Haze', PART.haze]]);

  function buildJarvis() {
    const random = mulberry32(0x43495243);
    const wires = [], fills = [], fillIndex = [], sparks = [], puffs = [];
    // `done` claims the wires, sparks and puffs added since it was last called.
    const tags = [];
    const done = part => {
      while (tags.length < wires.length/WIRE_FLOATS) tags.push(part);
      for (const item of sparks.concat(puffs)) item.part ??= part;
    };
    const between = (a, b) => a + (b - a)*random();

    function wire(a, b, width, gain, group, flow) {
      const f = flow || [0, 0, 0, 0];
      wires.push(a[0], a[1], a[2], b[0], b[1], b[2], width, gain, group, random(), f[0], f[1], f[2], f[3]);
    }

    // A flat drawing wrapped onto a sphere of radius R around direction n.
    function surface(n, R, roll) {
      let T = unit(cross([0, 1, 0.001], n)), B = cross(n, T);
      const c = Math.cos(roll), s = Math.sin(roll);
      [T, B] = [add([T[0]*c, T[1]*c, T[2]*c], B, s), add([B[0]*c, B[1]*c, B[2]*c], T, -s)];
      return (u, v, lift = 0) => {
        const d = unit(add(add([n[0]*R, n[1]*R, n[2]*R], T, u), B, v));
        return [d[0]*(R + lift), d[1]*(R + lift), d[2]*(R + lift)];
      };
    }

    function plate(map, w, h, group, level) {
      const flowSpeed = (random() < 0.5 ? -1 : 1) * (1 + Math.floor(3*random()));
      const flowSeed = random()*TAU;
      const flow = (u0, u1) => random() < 0.45 ? [flowSeed + u0*0.09, flowSeed + u1*0.09, flowSpeed, 2.4] : null;
      function line(u0, v0, u1, v1, width, gain, lift = 0) {
        const n = Math.max(1, Math.ceil(Math.hypot(u1 - u0, v1 - v0)/13));
        const f = flow(u0, u1);
        for (let i = 0; i < n; i++) {
          const a = i/n, b = (i + 1)/n;
          wire(map(u0 + (u1-u0)*a, v0 + (v1-v0)*a, lift), map(u0 + (u1-u0)*b, v0 + (v1-v0)*b, lift),
            width, gain*level, group, f && [f[0] + (f[1]-f[0])*a, f[0] + (f[1]-f[0])*b, f[2], f[3]]);
        }
      }
      function pad(u, v, size, gain) {
        wire(map(u - size*0.5, v), map(u + size*0.5, v), size*0.34, gain*level, group);
      }
      const kind = Math.floor(random()*4);
      const x0 = -w/2, x1 = w/2, y0 = -h/2, y1 = h/2;
      if (kind === 0) {
        // Parallel bus with a 45 degree jog.
        const rows = 3 + Math.floor(random()*4), gap = between(3.2, 5.2);
        const jog = between(-h*0.5, h*0.5), knee = between(x0*0.5, x1*0.5);
        for (let r = 0; r < rows; r++) {
          const v = (r - (rows-1)/2)*gap;
          const start = x0 + random()*w*0.22, end = x1 - random()*w*0.22;
          const k = knee + r*gap*0.5*Math.sign(jog || 1);
          const gain = between(0.34, 0.72);
          line(start, v, k, v, 0.72, gain);
          line(k, v, k + Math.abs(jog), v + jog, 0.72, gain);
          line(k + Math.abs(jog), v + jog, Math.max(end, k + Math.abs(jog) + 4), v + jog, 0.72, gain);
          if (random() < 0.55) pad(start, v, between(2.4, 4.6), 0.75);
        }
      } else if (kind === 1) {
        // Double outlined bar with a chamfered corner and inner ticks.
        const c = Math.min(h*0.45, w*0.16);
        const outline = [[x0, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0]];
        const gain = between(0.42, 0.80);
        for (let i = 1; i < outline.length; i++) {
          line(outline[i-1][0], outline[i-1][1], outline[i][0], outline[i][1], 0.95, gain);
        }
        line(x0 + 4, y0 + 3.4, x1 - c - 2, y0 + 3.4, 0.55, gain*0.7);
        line(x0 + c + 2, y1 - 3.4, x1 - 4, y1 - 3.4, 0.55, gain*0.7);
        for (let u = x0 + 7; u < x1 - 7; u += between(3.4, 7)) {
          if (random() < 0.6) line(u, y0 + 6, u, y0 + 6 + random()*(h - 12), 0.6, gain*0.62);
        }
      } else if (kind === 2) {
        // Ladder.
        const half = Math.min(h*0.36, 8);
        line(x0, -half, x1, -half, 1.05, 0.62);
        line(x0, half, x1, half, 1.05, 0.62);
        const step = between(4.5, 8.5);
        for (let u = x0; u <= x1; u += step) {
          line(u, -half, u, half, 0.6, between(0.2, 0.55));
          if (random() < 0.2) pad(u + step*0.5, 0, step*0.62, 0.85);
        }
        line(x0, half + 5, x0 + w*between(0.3, 0.8), half + 5, 0.55, 0.34);
      } else {
        // Connector comb and a stair of right-angled traces.
        line(x0, y0, x1, y0, 1.15, 0.66);
        for (let u = x0 + 2; u < x1; u += between(3, 5.5)) {
          line(u, y0, u, y0 + between(3, h*0.55), 0.55, between(0.25, 0.65));
        }
        let u = x0, v = y1;
        while (u < x1) {
          const nu = u + between(7, 18), nv = y1 - random()*h*0.45;
          line(u, v, nu, v, 0.68, 0.46);
          line(nu, v, nu, nv, 0.68, 0.46);
          if (random() < 0.3) pad(nu, nv, between(2.4, 4), 0.7);
          u = nu; v = nv;
        }
      }
      // Hot contact somewhere on the plate.
      if (random() < 0.30) {
        sparks.push({ p: map(between(x0, x1), between(y0, y1)), group, size: between(3, 7.5),
          phase: random()*TAU, rate: 3 + Math.floor(random()*7), gain: level });
      }
    }

    // A few plates carry a faint pane of glass under their traces.
    function pane(map, w, h, group, gain) {
      const cols = 6, rows = 2, seed = random();
      // Each cell keeps its own corners, so it can leave the pane whole.
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const base = fills.length / SHEET_FLOATS;
          const middle = map(((i + 0.5)/cols - 0.5)*w, ((j + 0.5)/rows - 0.5)*h);
          for (const [x, y] of [[i, j], [i+1, j], [i, j+1], [i+1, j+1]]) {
            const u = (x/cols - 0.5)*w, v = (y/rows - 0.5)*h, p = map(u, v);
            fills.push(p[0], p[1], p[2], ...middle, u, v, 2*x/cols - 1, 2*y/rows - 1, seed, gain, group);
          }
          fillIndex.push(base, base+1, base+2, base+2, base+1, base+3);
        }
      }
    }

    // Clusters of plates, leaving gaps so the interior and core stay visible.
    const golden = Math.PI*(3 - Math.sqrt(5));
    for (let i = 0; i < 46; i++) {
      const y = 1 - 2*(i + 0.5)/46, ring = Math.sqrt(1 - y*y), a = i*golden;
      const centre = unit([Math.cos(a)*ring + between(-0.18, 0.18), y + between(-0.14, 0.14),
        Math.sin(a)*ring + between(-0.18, 0.18)]);
      const layer = [0, 0, 0, 1, 1, 5][i % 6];
      const R = layer === 0 ? between(194, 209) : layer === 1 ? between(166, 184) : between(128, 150);
      const roll = (Math.floor(random()*2))*Math.PI/2 + between(-0.22, 0.22);
      // Uneven light: a few clusters run hot and others stay faint.
      const level = (layer === 0 ? 1 : layer === 1 ? 0.78 : 0.60)*(i % 7 === 2 ? 1.55 : between(0.55, 1.05));
      const home = surface(centre, R, roll);
      const count = 4 + Math.floor(random()*4);
      for (let k = 0; k < count; k++) {
        const ou = between(-44, 44), ov = between(-34, 34), lift = between(-9, 9);
        const map = (u, v, extra = 0) => home(u + ou, v + ov, lift + extra);
        const w = between(20, 66), h = between(9, 26);
        plate(map, w, h, layer, level);
        if (random() < 0.16) pane(map, w*0.92, h*0.86, layer, level*between(0.5, 1));
      }
      if (layer === 0 && random() < 0.55) puffs.push({ p: home(0, 0), group: layer, size: between(46, 88) });
    }

    done(PART.plates);

    // Long straight girders set at a slant across the shell.
    for (let i = 0; i < 26; i++) {
      const d = unit([between(-1, 1), between(-1, 1), between(-1, 1)]);
      const t = unit(cross(d, unit([between(-1, 1), between(-0.4, 0.4), between(-1, 1)])));
      const o = cross(d, t), R = between(150, 206), half = between(28, 74), thick = between(2.6, 5.5);
      const group = i % 3 === 0 ? 1 : 0, light = between(0.45, 1.0);
      const at = (u, v) => add(add([d[0]*R, d[1]*R, d[2]*R], t, u), o, v);
      wire(at(-half, -thick), at(half - thick, -thick), 1.3, light, group);
      wire(at(half - thick, -thick), at(half + thick, thick), 1.3, light, group);
      wire(at(half + thick, thick), at(-half + thick, thick), 1.3, light, group);
      wire(at(-half + thick, thick), at(-half - thick, -thick), 1.3, light, group);
      wire(at(-half, 0), at(half, 0), 0.7, light*0.6, group, [0, half*0.09, 2, 3]);
      for (let u = -half + 8; u < half - 6; u += between(7, 16)) {
        wire(at(u, -thick), at(u + thick, thick), 0.6, light*0.5, group);
      }
      wire(at(half*between(-0.6, 0.2), thick), at(half*between(-0.2, 0.7), thick + between(6, 15)), 0.7, light*0.55, group);
      if (i % 4 === 0) sparks.push({ p: at(half, 0), group, size: 7, phase: random()*TAU, rate: 4, gain: 1 });
    }

    done(PART.girders);

    // Ladder belts sliding around the shell on their own axes.
    const BELTS = [
      [2, [0.32, -0.86, 0.40], 207, 0.2, 2.5], [3, [-0.71, -0.34, 0.62], 214, 2.9, 2.1],
      [4, [0.55, 0.62, 0.56], 176, 4.4, 2.8], [2, [0.32, -0.86, 0.40], 152, 3.4, 1.7],
    ];
    for (const [group, axis, R, from, sweep] of BELTS) {
      const n = unit(axis), e = unit(cross(n, [0, 0, 1])), f = cross(n, e);
      const at = (angle, off, r = R) => {
        const d = unit(add(add([e[0]*Math.cos(angle), e[1]*Math.cos(angle), e[2]*Math.cos(angle)],
          f, Math.sin(angle)), n, off/r));
        return [d[0]*r, d[1]*r, d[2]*r];
      };
      const step = 0.052, count = Math.round(sweep/step);
      for (let i = 0; i < count; i++) {
        const a = from + i*step, b = a + step;
        const flow = [a*3, b*3, 2, 1.8];
        for (const [off, width, gain] of [[-11, 1.25, 0.66], [-7.5, 0.6, 0.38], [7.5, 0.6, 0.38], [11, 1.25, 0.66]]) {
          wire(at(a, off), at(b, off), width, gain, group, flow);
        }
        wire(at(a, -11), at(a, 11), 0.7, between(0.25, 0.6), group);
        if (i % 3 === 0) wire(at(a + step*0.2, 0), at(a + step*0.85, 0), between(1.4, 2.6), between(0.35, 0.8), group);
        if (i % 7 === 3) {
          const k = random() < 0.5 ? -1 : 1, out = between(16, 30);
          wire(at(a, 11*k), at(a + step, out*k), 0.7, 0.45, group);
          wire(at(a + step, out*k), at(a + step*3, out*k), 0.7, 0.45, group);
          sparks.push({ p: at(a + step*3, out*k), group, size: 4.5, phase: random()*TAU, rate: 5, gain: 1 });
        }
      }
    }

    done(PART.belts);

    // Flat decks slung across the sphere: the film's horizontal plates.
    for (const [height, reach, from, sweep] of
      [[-104, 0.97, 3.5, 3.1], [-24, 1.02, 0.3, 2.2], [58, 1.0, 1.9, 3.6], [126, 0.96, 5.1, 2.7]]) {
      const outer = Math.sqrt(212*212 - height*height)*reach;
      const at = (angle, r, y = 0) => [r*Math.cos(angle), height + y, r*Math.sin(angle)];
      for (const [fraction, width, gain] of [[1, 1.2, 0.52], [0.955, 0.6, 0.34], [0.82, 0.8, 0.30], [0.66, 0.55, 0.22]]) {
        const count = Math.ceil(sweep/0.075);
        for (let i = 0; i < count; i++) {
          if (fraction < 1 && random() < 0.22) continue;
          const a = from + sweep*i/count, b = from + sweep*(i+1)/count;
          wire(at(a, outer*fraction), at(b, outer*fraction), width, gain, 6, [a*4, b*4, -3, 2.2]);
        }
      }
      for (let i = 0; i < sweep*22; i++) {
        const a = from + sweep*random(), r = outer*between(0.62, 0.99);
        const kind = random();
        if (kind < 0.5) wire(at(a, r), at(a, r - between(8, 34)), 0.6, between(0.2, 0.5), 6);
        else if (kind < 0.8) wire(at(a, r), at(a + between(0.03, 0.11), r), between(1.3, 2.4), between(0.3, 0.7), 6);
        else wire(at(a, r), at(a, r, between(-14, 14)), 0.6, 0.45, 6);
      }
    }

    done(PART.decks);

    // Ragged edge: little spurs standing off the shell. They grow with speech.
    for (let i = 0; i < 300; i++) {
      const y = between(-1, 1), ring = Math.sqrt(1 - y*y), a = random()*TAU;
      const d = [ring*Math.cos(a), y, ring*Math.sin(a)];
      const from = between(188, 212), length = between(4, 9) + 26*random()**4;
      const root = [d[0]*from, d[1]*from, d[2]*from];
      const tip = [d[0]*(from + length), d[1]*(from + length), d[2]*(from + length)];
      wire(root, tip, between(0.6, 1.3), between(0.22, 0.6), i % 2, [0, 0, 0, -1]);
      // (flow w: -1 a spur, -2 something riding on the tip of one)
      const t = unit(cross(d, [0.2, 1, 0.1]));
      if (random() < 0.5) wire(tip, add(tip, t, between(-11, 11)), 0.7, 0.42, i % 2, [length, 0, 0, -2]);
      if (random() < 0.16) sparks.push({ p: tip, group: i % 2, size: between(2.6, 5), phase: random()*TAU, rate: 4, gain: 1, spur: length });
    }

    // The visualiser's bars: nothing at all until there is sound to stand up.
    // They draw on a generator of their own, so that the rest stays as it was.
    const bar = mulberry32(0x42415253);
    for (let i = 0; i < 900; i++) {
      const y = 1 - (i + 0.5)/450, ring = Math.sqrt(1 - y*y), a = i*2.399963;
      const from = 192 + 18*bar(), root = [ring*Math.cos(a)*from, y*from, ring*Math.sin(a)*from];
      wires.push(...root, ...root, 1.7, 0.55, i % 2, bar(), 0, 0, 0, -3);
    }

    done(PART.spurs);

    // Long glowing currents that sweep over the surface.
    for (let i = 0; i < 46; i++) {
      const n = unit([between(-1, 1), between(-1, 1), between(-1, 1)]);
      const e = unit(cross(n, [0.3, 1, 0.2])), f = cross(n, e);
      const R = between(112, 214), from = random()*TAU, sweep = between(0.6, 1.9), wave = between(2, 14);
      const speed = (random() < 0.5 ? -1 : 1) * (1 + Math.floor(3*random())), offset = random()*TAU;
      const at = t => {
        const a = from + sweep*t, r = R + wave*Math.sin(t*9 + offset);
        return [(e[0]*Math.cos(a) + f[0]*Math.sin(a))*r, (e[1]*Math.cos(a) + f[1]*Math.sin(a))*r,
          (e[2]*Math.cos(a) + f[2]*Math.sin(a))*r];
      };
      for (let k = 0; k < 18; k++) {
        const t = k/18, u = (k + 1)/18, fade = Math.sin(Math.PI*(k + 0.5)/18);
        wire(at(t), at(u), 0.9 + 0.9*fade, 0.12*fade, 7, [offset + t*5, offset + u*5, speed, 4.5]);
      }
    }

    done(PART.currents);

    return { tags: Uint8Array.from(tags), wires: new Float32Array(wires), fills: new Float32Array(fills),
      fillIndex: new Uint32Array(fillIndex), sparks, puffs };
  }

  // Poses of the layers, all periodic over one loop.
  const AXES = [
    [0, 1, 0], [1, 0.15, 0], [0.32, -0.86, 0.40], [-0.71, -0.34, 0.62],
    [0.55, 0.62, 0.56], [0.30, 0.90, -0.32], [0.04, 1, 0.02], [0.5, 0.7, -0.5],
  ].map(unit);
  function layerAngles(phase, pitch) {
    return [
      0.13*Math.sin(phase + 1.1), 0.11*Math.sin(2*phase) + 0.10*pitch, phase, -phase,
      phase + 0.6, phase + 0.2*pitch, -phase, 0.3*Math.sin(phase),
    ];
  }
  function axisMatrix(out, offset, [x, y, z], angle) {
    const c = Math.cos(angle), s = Math.sin(angle), k = 1 - c;
    // column-major
    out.set([
      c + x*x*k, y*x*k + z*s, z*x*k - y*s,
      x*y*k - z*s, c + y*y*k, z*y*k + x*s,
      x*z*k + y*s, y*z*k - x*s, c + z*z*k,
    ], offset);
  }

  // ---------------------------------------------------------------------------
  // GPU
  // ---------------------------------------------------------------------------
  const COMMON = `
uniform vec2 uRes;
uniform vec3 uCam;
uniform vec4 uModel;        // centre x, y, scale, focal
uniform mat3 uRotation;
uniform mat3 uGroup[8];
uniform vec4 uBurst[6];
uniform float uReach[6];
uniform float uPhase;
uniform float uPivot;
// A part goes out as one piece: how far is decided at its middle, and every
// corner of it moves by that, so nothing is stretched between ring and piece.
vec3 pushed(vec3 p, vec3 middle) {
  float len = length(middle), out_ = 0.0;
  if (len > 188.0) {
    for (int i = 0; i < 6; i++) {
      if (uReach[i] > 0.0 && dot(middle, uBurst[i].xyz) > uBurst[i].w*len) out_ = max(out_, uReach[i]);
    }
  }
  return p*(1.0 + out_/max(length(p), 1.0));
}
// xy: screen pixels, z: model depth, w: perspective scale
vec4 project(vec3 p) {
  p.y -= uPivot;
  vec3 q = uRotation*p;
  float s = uModel.z*uModel.w/(uModel.w - q.z);
  return vec4(uModel.xy + vec2(q.x*s, q.y*s + uPivot*uModel.z), q.z, s);
}
vec4 clip(vec2 pos) {
  pos = (pos - uRes*0.5)*uCam.z + uRes*0.5 + uCam.xy;
  return vec4(pos.x/uRes.x*2.0 - 1.0, 1.0 - pos.y/uRes.y*2.0, 0.0, 1.0);
}`;

  const WIRE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aA;
layout(location = 1) in vec3 aB;
layout(location = 2) in vec4 aStyle;  // width, gain, layer, seed
layout(location = 3) in vec4 aFlow;   // s0, s1, speed, amp (< 0: spur)
layout(location = 4) in float aPart;
uniform int uOff;
uniform float uGain;
uniform float uVoice;
uniform vec4 uBands[8];      // the spectrum, lowest first
uniform float uBorn;         // appearing: seconds since he began; below 0, he is there
uniform float uIntake;       // thinking: rings of light drawn in to the core
uniform vec4 uWave, uWaveGain;
${COMMON}
// The visualiser. Each direction on screen has its own frequency, bass at the
// bottom and treble at the top, the same either side; this is how loud it is,
// in bars, and only toward the outline, where a bar can be seen to stand out.
float bandAt(vec3 way) {
  vec3 v = uRotation*way;
  float turn = clamp(atan(abs(v.x), v.y)/3.14159265*32.0, 0.0, 31.999);
  int i = int(turn);
  float across = fract(turn);
  float bar = smoothstep(0.0, 0.2, across)*smoothstep(1.0, 0.8, across);
  return uBands[i/4][i%4]*(0.2 + 0.8*bar)*smoothstep(0.45, 0.95, length(v.xy));
}
out float vAcross;
out float vAlong;
out float vLight;
flat out vec2 vFlow;
void main() {
  float side = (gl_VertexID & 1) == 1 ? 1.0 : -1.0;
  float end = float(gl_VertexID >> 1);
  mat3 layer = uGroup[int(aStyle.z + 0.5)];
  vec3 a = aA, b = aB;
  float loud = 0.0, shownBar = 1.0;
  if (aFlow.w < -0.5) loud = bandAt(normalize(layer*aA));
  if (aFlow.w < -2.5) {             // a bar of the visualiser
    b += normalize(aA)*loud*105.0;
    shownBar = smoothstep(0.02, 0.3, loud);
  } else if (aFlow.w < -1.5) {      // rides out on the tip of its spur
    vec3 step_ = normalize(aA)*loud*(aFlow.x*1.5 + 70.0);
    a += step_; b += step_;
  } else if (aFlow.w < -0.5) {
    b += normalize(aA)*loud*(length(aB - aA)*1.5 + 70.0);
  }
  vec3 middle = layer*(0.5*(a + b));
  float coming = 1.0;              // appearing: from the outside inwards, each line drawn out
  if (uBorn >= 0.0) {
    float due = 1.1 + 1.25*clamp(1.0 - length(middle)/215.0, 0.0, 1.0) + 0.45*fract(aStyle.w*7.31);
    float drawn = clamp((uBorn - due)/0.25, 0.0, 1.0);
    b = mix(a, b, drawn);
    coming = drawn > 0.0 ? 1.0 + 2.6*(1.0 - clamp((uBorn - due - 0.25)/0.4, 0.0, 1.0)) : 0.0;
  }
  vec4 p0 = project(pushed(layer*a, middle));
  vec4 p1 = project(pushed(layer*b, middle));
  vec4 p = end < 0.5 ? p0 : p1;
  vec2 d = p1.xy - p0.xy;
  float len = length(d);
  vec2 dir = len > 0.0001 ? d/len : vec2(1.0, 0.0);
  float w = max(aStyle.x*p.w*(1.0 + 0.8*loud), 0.02);
  // Run a line past its ends by about half a width so joints stay closed.
  vec2 pos = p.xy + dir*(end*2.0 - 1.0)*min(w*0.6, len*0.5) + vec2(-dir.y, dir.x)*side*w*4.5;
  vAcross = side*4.5;
  // Far side dimmer; the near side clears a window over the core.
  float depth = clamp(p.z/215.0, -1.0, 1.0);
  float rho = length(p.xy - uModel.xy)/p.w;
  float window_ = mix(1.0, mix(0.30, 1.0, smoothstep(45.0, 150.0, rho)), smoothstep(-20.0, 90.0, p.z));
  float flicker = 0.80 + 0.20*cos(uPhase*floor(3.0 + aStyle.w*9.0) + aStyle.w*43.0);
  vLight = aStyle.y*uGain*(0.78 + 0.30*depth)*window_*flicker;
  if (uIntake > 0.0) {
    vec4 off = (vec4(length(middle)) - uWave)/13.0;
    vLight *= mix(1.0, 0.62 + 4.2*dot(exp(-off*off), uWaveGain), uIntake);
  }
  vLight *= coming*(1.0 + 2.0*loud)*shownBar;
  vAlong = end < 0.5 ? aFlow.x : aFlow.y;
  vFlow = vec2(aFlow.z*uPhase, max(aFlow.w, 0.0));
  gl_Position = clip(pos);
  if (((uOff >> int(aPart + 0.5)) & 1) != 0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);   // switched off
}`;

  const WIRE_FS = `#version 300 es
precision highp float;
in float vAcross;
in float vAlong;
in float vLight;
flat in vec2 vFlow;
out vec4 fragColor;
void main() {
  float d = abs(vAcross);
  float a = (exp(-d*d*2.75) + exp(-d*1.12)*0.24)*smoothstep(4.6, 2.9, d);
  float pulse = pow(0.5 + 0.5*cos(vAlong - vFlow.x), 12.0)*vFlow.y;
  vec3 color = mix(vec3(1.0, 0.43, 0.075), vec3(1.0, 0.74, 0.30), clamp(pulse*0.4 + vLight - 0.55, 0.0, 1.0));
  fragColor = vec4(color*vLight*(1.0 + pulse)*a, 1.0);
}`;

  const SHEET_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aMiddle;  // of this cell of the pane
layout(location = 2) in vec2 aUV;
layout(location = 3) in vec4 aEdge;   // s, t, seed, gain
layout(location = 4) in float aLayer;
${COMMON}
out vec2 vUV;
out vec4 vEdge;
void main() {
  mat3 layer = uGroup[int(aLayer + 0.5)];
  vec4 q = project(pushed(layer*aPos, layer*aMiddle));
  vUV = aUV;
  vEdge = aEdge;
  gl_Position = clip(q.xy);
}`;

  // Glass pane under a Jarvis plate.
  const SHEET_FS = `#version 300 es
precision highp float;
in vec2 vUV;
in vec4 vEdge;
uniform float uGain;
out vec4 fragColor;
void main() {
  float s = vEdge.x, t = vEdge.y, seed = vEdge.z;
  float edge = smoothstep(1.0, 0.55, abs(s))*smoothstep(1.0, 0.35, abs(t));
  float rows = 0.55 + 0.45*sin(vUV.y*1.35 + seed*20.0);
  fragColor = vec4(vec3(1.0, 0.45, 0.08)*edge*rows*vEdge.w*uGain*0.055, 1.0);
}`;

  class DetailPass {
    constructor(gl, jarvis) {
      this.gl = gl;
      const uniforms = ['uRes', 'uCam', 'uModel', 'uRotation', 'uGroup', 'uBurst', 'uReach', 'uPhase',
        'uPivot', 'uGain', 'uVoice', 'uBands', 'uOff', 'uIntake', 'uWave', 'uWaveGain', 'uBorn'];
      this.wire = global.HoloGL.makeProgram(gl, WIRE_FS, WIRE_VS, uniforms);
      this.sheet = global.HoloGL.makeProgram(gl, SHEET_FS, SHEET_VS, uniforms);
      this.identity = new Float32Array(72);
      for (let i = 0; i < 8; i++) this.identity.set([1,0,0, 0,1,0, 0,0,1], 9*i);
      this.still = new Float32Array(24);

      this.wireCount = jarvis.wires.length / WIRE_FLOATS;
      this.wireVao = gl.createVertexArray();
      gl.bindVertexArray(this.wireVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, jarvis.wires, gl.STATIC_DRAW);
      [[3, 0], [3, 12], [4, 24], [4, 40]].forEach(([size, offset], i) => {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, size, gl.FLOAT, false, WIRE_FLOATS*4, offset);
        gl.vertexAttribDivisor(i, 1);
      });

      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, jarvis.tags, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4, 1, gl.UNSIGNED_BYTE, false, 0, 0);
      gl.vertexAttribDivisor(4, 1);

      const mesh = (data, index, floats, layout) => {
        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        layout.forEach(([size, offset], i) => {
          gl.enableVertexAttribArray(i);
          gl.vertexAttribPointer(i, size, gl.FLOAT, false, floats*4, offset);
        });
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
        return { vao, count: index.length };
      };
      this.panes = mesh(jarvis.fills, jarvis.fillIndex, SHEET_FLOATS, [[3, 0], [3, 12], [2, 24], [4, 32], [1, 48]]);
      gl.bindVertexArray(null);
    }

    _pose(program, engine, camera, model, focal, pivot, groups, burst, reach, phase) {
      const gl = this.gl, u = program.u;
      gl.useProgram(program.program);
      gl.uniform2f(u.uRes, engine.W, engine.H);
      gl.uniform3f(u.uCam, camera[0], camera[1], camera[2]);
      gl.uniform4f(u.uModel, model.x, model.y, model.scale, focal);
      gl.uniformMatrix3fv(u.uRotation, false, model.view.matrix);
      gl.uniformMatrix3fv(u.uGroup, false, groups);
      gl.uniform4fv(u.uBurst, burst);
      gl.uniform1fv(u.uReach, reach);
      gl.uniform1f(u.uPhase, phase);
      gl.uniform1f(u.uPivot, pivot);
      return u;
    }

    draw(engine, phase, camera) {
      const gl = this.gl, J = engine.J;
      const voice = J.voice, gain = 1 + 0.34*voice + 0.20*J.accent;

      let u = this._pose(this.wire, engine, camera, J, 1720, 0, J.groups, J.burst, J.reach, phase);
      gl.uniform1f(u.uGain, 0.62*gain);
      gl.uniform1f(u.uVoice, voice);
      gl.uniform4fv(u.uBands, engine.spectrum.jarvis);
      const mind = engine.mind.jarvis, radii = [-99, -99, -99, -99], gains = [0, 0, 0, 0];
      mind.kicks.slice(-4).forEach((kick, i) => {
        radii[i] = 225 - 250*kick.age;
        gains[i] = kick.age < 0.9 ? kick.strength*Math.min(1, kick.age/0.08) : 0;
      });
      gl.uniform1f(u.uIntake, mind.w.intake);
      gl.uniform4fv(u.uWave, radii);
      gl.uniform4fv(u.uWaveGain, gains);
      gl.uniform1i(u.uOff, J.off);
      const born = engine.arrival?.jarvis ?? null;
      gl.uniform1f(u.uBorn, born ?? -1);
      gl.bindVertexArray(this.wireVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.wireCount);

      u = this._pose(this.sheet, engine, camera, J, 1720, 0, J.groups, J.burst, J.reach, phase);
      const glass = born === null ? 1 : Math.max(0, Math.min(1, (born - 2.0)/1.2));
      gl.uniform1f(u.uGain, gain*glass);
      gl.bindVertexArray(this.panes.vao);
      if (!(J.off >> PART.plates & 1)) gl.drawElements(gl.TRIANGLES, this.panes.count, gl.UNSIGNED_INT, 0);

      gl.bindVertexArray(null);
    }
  }

  global.HoloDetail = { buildJarvis, layerAngles, axisMatrix, AXES, DetailPass, LAYERS, PART };
})(window);
