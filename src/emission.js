/* Shared view transforms and GPU light passes for the two holograms. */
(function (global) {
  'use strict';
  // Shared by the CPU particle projection and the GPU's inverse camera rays.
  // Coordinates are right, down, toward the viewer, in atlas pixels.
  class ModelView {
    constructor(pivotY = 0) {
      this.pivotY = pivotY;
      this.matrix = new Float32Array(9);
      this.reset();
    }

    reset() {
      this.basis = [1,0,0, 0,1,0, 0,0,1];
      this.matrix.set(this.basis);
      this.active = false;
    }

    // Apply each gesture about the screen axes, even after crossing a pole.
    // Accumulate in double precision and upload only the final basis as floats.
    turn(yaw, pitch) {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const a = Math.cos(pitch), b = Math.sin(pitch);
      const m = this.basis;
      for (let i = 0; i < 9; i += 3) {
        const x = m[i], y = m[i+1], z = m[i+2];
        const depth = c*z - s*x;
        m[i] = c*x + s*z;
        m[i+1] = a*y + b*depth;
        m[i+2] = a*depth - b*y;
      }
      if (m[0] + m[4] + m[8] > 3 - 1e-10) return this.reset();
      this.matrix.set(m);
      this.active = true;
    }

    // A turntable under whatever has been turned by hand: the model spins about
    // its own upright axis, and drags still work on top.
    spin(angle) {
      const c = Math.cos(angle), s = Math.sin(angle), b = this.basis, m = this.matrix;
      for (let row = 0; row < 3; row++) {
        m[row] = c*b[row] - s*b[6 + row];
        m[3 + row] = b[3 + row];
        m[6 + row] = s*b[row] + c*b[6 + row];
      }
    }

    // Reuse scratch coordinates in the per-particle loops.
    project(x, y, z, scale, focal) {
      const m = this.matrix;
      y -= this.pivotY;
      this.z = m[2]*x + m[5]*y + m[8]*z;
      this.scale = scale * focal / (focal - this.z);
      this.x = (m[0]*x + m[3]*y + m[6]*z) * this.scale;
      this.y = (m[1]*x + m[4]*y + m[7]*z) * this.scale + this.pivotY * scale;
    }
  }

  // Short random protrusions, fired while a character speaks. The state
  // advances with the audio envelopes, so offline sections replay it exactly.
  const smooth = t => t * t * (3 - 2 * t);
  class Bursts {
    constructor(seed, timing) {
      this.random = global.HoloGL.mulberry32(seed);
      this.timing = timing;
      this.list = [];
      this.wait = 0;
    }

    update(dt, level) {
      const { attack, release } = this.timing;
      // Unhurried when the voice is soft, in quick succession when it is loud.
      const pace = level < 0.14 ? 1 : 0.35 + 1.05*smooth(Math.max(0, Math.min(1, (level - 0.3)/0.6)));
      for (const b of this.list) {
        b.age += dt*pace;
        const fall = (b.age - attack - b.hold) / release;
        b.env = b.age < attack ? smooth(b.age / attack)
          : fall <= 0 ? 1 : fall < 1 ? 1 - smooth(fall) : 0;
      }
      this.list = this.list.filter(b => b.age < attack + b.hold + release);
      if (level < 0.14) { this.wait = 0; return; }
      // A soft voice calls out new pieces more sparingly still: one a second.
      this.wait -= dt*pace*(0.55 + 0.45*smooth(Math.max(0, Math.min(1, (level - 0.3)/0.25))));
      if (this.wait > 0 || this.list.length >= 6) return;
      const r = this.random;
      // Keep new pieces away from the ones already out.
      let where;
      for (let i = 0; i < 6; i++) {
        where = r();
        if (this.list.every(b => Math.abs(b.where - where) > 0.09)) break;
      }
      this.list.push({ where, pick: r(), size: r(), reach: r(),
        hold: this.timing.hold * (0.4 + 1.2 * r()), strength: Math.min(1, 0.55 + level),
        age: 0, env: 0 });
      this.wait = this.timing.gap * (0.5 + r()) / (0.6 + level);
    }
  }

  const jarvisVertex = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uMap;
uniform vec2 uRes;
uniform vec3 uCam;
uniform vec3 uModel;
uniform mat3 uRotation;
uniform vec4 uVoice; // position in the atlas, vowel, accent, pitch
uniform vec4 uTop, uBottom; // normal slope xy and radial direction of midpoint
uniform vec2 uRadii;
uniform vec4 uBurst[6]; // model direction, cosine of half width
uniform float uReach[6];
uniform float uNoRings;
uniform float uShow;      // appearing: the captured light comes last
out vec3 vEnergy;

float signalAt(int f, ivec2 px) {
  return texelFetch(uMap, ivec2(f%7,f/7)*ivec2(576,496) + px, 0).r;
}

void main() {
  ivec2 px = ivec2(gl_VertexID%576,gl_VertexID/576);
  int f = int(uVoice.x);
  float l = mix(signalAt(f,px), signalAt(min(55,f+1),px), fract(uVoice.x));
  if (l < 0.095) {
    gl_Position = vec4(2,2,0,1);
    gl_PointSize = 1.0;
    vEnergy = vec3(0);
    return;
  }
  vec2 p = vec2(px) - vec2(319.5,247.5);
  float r = length(p);
  float core = 1.0-smoothstep(35.0,170.0,r);
  float voice = uVoice.y;
  float attack = uVoice.z;
  // Each band lies in z = dot(slope, xy). Intersect the reference ray
  // and correct for the perspective already in the source image.
  vec2 depths = vec2(dot(p,uTop.xy),dot(p,uBottom.xy));
  depths /= 1.0+depths/1720.0;
  vec2 radius = r*(1.0-depths/1720.0);
  vec2 distanceToBand = abs(sqrt(radius*radius + depths*depths)-uRadii);
  vec2 extent = vec2(dot(p,uTop.zw),dot(p,uBottom.zw));
  distanceToBand += max(-extent,vec2(0));
  bool upper = distanceToBand.x < distanceToBand.y;
  float band = 1.0-smoothstep(12.0,43.0,min(distanceToBand.x,distanceToBand.y));
  // The recording has a thin arm reaching out to the left. Leave it out.
  float arm = smoothstep(188.0,206.0,r) * (1.0-smoothstep(-175.0,-150.0,p.x))
    * (1.0-smoothstep(36.0,54.0,abs(p.y-12.0)));
  float bandZ = (upper ? depths.x : depths.y);
  vec2 local = mat2(0.8,0.6,-0.6,0.8)*p;
  // Keep adjacent points on the same curved tracks. The bright diagonal
  // passes in front of the central emitter and the outer wiring turns back.
  float reach = sqrt(max(1.0,198.0*198.0-r*r));
  float bend = 0.43*sin(local.y*0.012) + 0.18*sin(local.x*0.019);
  float arch = 1.0-smoothstep(8.0,76.0,abs(local.y+19.0-0.0014*local.x*local.x));
  float z = reach*(bend+0.29*arch)*smoothstep(8.0,95.0,r);
  z = mix(z,bandZ,band);
  float turn = core*(0.095*uVoice.w+0.05*voice);
  p = mat2(cos(turn),sin(turn),-sin(turn),cos(turn))*p;
  p *= 1.0 - core*(0.035*voice + 0.02*attack);
  vec3 at = vec3(p*(1.0-z/1720.0),z);
  float len = length(at);
  float pushed = 0.0;
  if (len > 188.0) {
    for (int i = 0; i < 6; ++i) {
      if (uReach[i] > 0.0) pushed = max(pushed, uReach[i] *
        step(uBurst[i].w, dot(at/len,uBurst[i].xyz)));
    }
    at *= 1.0 + pushed/len;
  }
  vec3 q = uRotation * at;
  float zoom = uModel.z*1720.0/(1720.0-q.z);
  vec2 pos = uModel.xy + q.xy*zoom;
  pos = (pos-0.5*uRes)*uCam.z + 0.5*uRes + uCam.xy;
  gl_Position = vec4(pos/uRes*vec2(2,-2)+vec2(-1,1),0,1);
  gl_PointSize = 2.85*zoom*uCam.z;
  float rim = smoothstep(166.0,213.0,r);
  float signal = max(0.0,l-0.148+0.053*rim) * (1.0-arm);
  signal *= 1.0 + 0.19*rim*smoothstep(-30.0,135.0,p.y);
  float gain = 1.04 + 0.23*voice + core*(0.57*voice+0.50*attack) + pushed/110.0;
  // The captured light is flat. It only supports the rings, at the same
  // strength from every angle, so no view turns into a solid disc.
  float transmission = 0.028+0.27*band*(1.0-uNoRings);
  vec3 tint = mix(vec3(1,0.404,0.074),vec3(1,0.68,0.29),smoothstep(0.40,0.93,l));
  vEnergy = tint*signal*signal*gain*transmission*uShow;
}`;

  const jarvisFragment = `#version 300 es
precision highp float;
in vec3 vEnergy;
out vec4 fragColor;
void main() {
  vec2 p = gl_PointCoord-0.5;
  fragColor = vec4(vEnergy*exp(-13.0*dot(p,p)),1);
}`;

  function loadMap(gl, name) {
    const image = document.getElementById(name+'Map');
    if (!image.naturalWidth) throw new Error('Missing texture for '+name);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, image);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return tex;
  }

  class EmissionPass {
    constructor(gl) {
      this.gl = gl;
      this.jarvisMap = loadMap(gl, 'jarvis');
      this.jarvis = global.HoloGL.makeProgram(gl, jarvisFragment, jarvisVertex,
        ['uMap','uRes','uCam','uModel','uRotation','uVoice','uTop','uBottom','uRadii','uBurst','uReach','uNoRings', 'uShow']);
    }

    drawJarvis(engine, camera) {
      const gl = this.gl;
      const { program, u } = this.jarvis;
      const j = engine.J;
      gl.useProgram(program);
      gl.bindTexture(gl.TEXTURE_2D, this.jarvisMap);
      gl.uniform1i(u.uMap, 0);
      gl.uniform2f(u.uRes, engine.W, engine.H);
      gl.uniform3f(u.uCam, camera[0], camera[1], camera[2]);
      gl.uniform3f(u.uModel, j.x, j.y, j.scale);
      gl.uniformMatrix3fv(u.uRotation, false, j.view.matrix);
      gl.uniform4f(u.uVoice, j.frame, j.voice, j.accent, engine.pitch);
      gl.uniform4fv(u.uTop, j.bands[0].plane);
      gl.uniform4fv(u.uBottom, j.bands[1].plane);
      gl.uniform2f(u.uRadii, j.bands[0].radius, j.bands[1].radius);
      gl.uniform4fv(u.uBurst, j.burst);
      gl.uniform1fv(u.uReach, j.reach);
      // The captured ring highlights cannot follow rings that are spinning.
      gl.uniform1f(u.uNoRings, Math.max(j.off >> global.HoloDetail.PART.rings & 1, engine.mind.jarvis.w.gyro));
      const born = engine.arrival?.jarvis ?? null;
      gl.uniform1f(u.uShow, born === null ? 1 : Math.max(0, Math.min(1, (born - 1.8)/1.6)));
      gl.drawArrays(gl.POINTS, 0, 576*496);
    }

    draw(engine, phase, camera) {
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindVertexArray(engine.fsVao);
      // The haze is the captured light (bit 0 of the switched-off layers).
      if (!(engine.J.off & 1)) this.drawJarvis(engine, camera);
    }
  }

  global.EmissionPass = EmissionPass;
  global.ModelView = ModelView;
  global.Bursts = Bursts;
})(window);
