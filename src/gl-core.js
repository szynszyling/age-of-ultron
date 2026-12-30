/* ============================================================================
   gl-core.js — shared math, GLSL programs, HDR targets and additive batches
   for the Jarvis / Ultron voice-reactive hologram engine.
   ========================================================================== */
(function (global) {
  'use strict';

  const TAU = Math.PI * 2;
  const PI = Math.PI;
  const LOOP_SECONDS = 12.0;

  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const lerp = (a, b, t) => a + (b - a) * t;
  const fract = (x) => x - Math.floor(x);
  function smoothstep(a, b, x) {
    let t = (x - a) / (b - a);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return t * t * (3 - 2 * t);
  }
  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash11(n) {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return s - Math.floor(s);
  }

  // ---------------------------------------------------------------------------
  // GLSL
  // ---------------------------------------------------------------------------
  const FULLSCREEN_VS = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

  const BG_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform vec2 uRes;
uniform float uT;
uniform vec2 uShift;
uniform vec4 uAudio;

#define TAU 6.28318530718
float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;                 // 0..1, bottom-up
  float asp = uRes.x / uRes.y;
  vec2 p = vec2(uv.x * asp, uv.y);
  p -= uShift / uRes.y * 0.22;
  vec2 uvc = (uv - 0.5) * vec2(1.0 + uShift.x / uRes.x * 0.12, 1.0 + uShift.y / uRes.y * 0.12) + 0.5;
  float t = uT;

  // deep blue-black studio void
  vec3 col = vec3(0.00084, 0.00130, 0.00255);
  col += vec3(0.0008, 0.0016, 0.0036) * smoothstep(0.0, 1.0, uv.y);
  col += vec3(0.0005, 0.0011, 0.0027) * smoothstep(0.0, 0.85, uv.x);

  // soft volumetric colour fields behind each entity
  float hj = (uv.x - 0.288) / 0.235;
  float vj = (uv.y - 0.475) / 0.325;
  col += vec3(0.0105, 0.0040, 0.0007) * exp(-(hj * hj + vj * vj) * 1.35);
  float hu = (uv.x - 0.687) / 0.305;
  float vu = (uv.y - 0.455) / 0.350;
  col += vec3(0.0009, 0.0062, 0.0165) * exp(-(hu * hu + vu * vu) * 1.15);
  // faint diagonal light shaft from top-right, out of focus
  float shaft = exp(-pow((uv.y - 0.82 - (uv.x - 0.65) * 0.22) / 0.075, 2.0)) * smoothstep(0.28, 0.72, uv.x);
  col += vec3(0.0030, 0.0050, 0.0085) * shaft * 0.55;

  // out-of-focus overhead lab panels: broad, nearly formless colour bars
  float bar1 = exp(-pow((uv.y - 0.945) / 0.038, 2.0)) * smoothstep(-0.02, 0.17, uv.x) * smoothstep(0.50, 0.22, uv.x);
  col += vec3(0.0040, 0.0088, 0.0150) * bar1 * 0.55;
  float bar2 = exp(-pow((uv.y - 0.905) / 0.050, 2.0)) * smoothstep(0.56, 0.80, uv.x) * smoothstep(1.04, 0.88, uv.x);
  col += vec3(0.0140, 0.0060, 0.0020) * bar2 * 0.34;
  float bar3 = exp(-pow((uv.x - 0.50) / 0.030, 2.0)) * smoothstep(0.74, 0.96, uv.y);
  col += vec3(0.0025, 0.0045, 0.0080) * bar3 * 0.45;

  // far bokeh lights (periodic over 12 s)
  float ph = TAU * t / 12.0;
  for (int i = 0; i < 32; i++) {
    float fi = float(i);
    float hx = hash11(fi * 13.37 + 2.1);
    float hy = hash11(fi * 7.91 + 8.7);
    float hs = hash11(fi * 3.71 + 4.2);
    vec2 bp = vec2(hx * 2.02 - 0.26, hy * 0.98 + 0.01);
    float n1 = 1.0 + mod(fi, 3.0);
    float n2 = 1.0 + mod(fi + 1.0, 2.0);
    bp.x += 0.020 * sin(ph * n1 + fi * 1.7);
    bp.y += 0.012 * cos(ph * n2 + fi * 0.9);
    float rad = mix(0.022, 0.118, pow(hs, 1.85));
    vec2 dq = (p - bp) / vec2(rad * 1.14, rad);
    float d = length(dq);
    float disc = smoothstep(1.0, 0.84, d);
    float rim = 0.52 + 0.48 * smoothstep(0.10, 0.94, d);
    float warm = step(0.80, hash11(fi * 5.3 + 1.0));
    vec3 tint = mix(vec3(0.10, 0.44, 0.86), vec3(1.0, 0.40, 0.09), warm);
    float tw = 0.62 + 0.38 * sin(ph * n2 + fi * 2.3);
    float b = disc * rim;
    // darken the centre slightly so discs feel like defocused rings, not solid dots
    b *= 0.70 + 0.30 * smoothstep(0.0, 0.55, d);
    col += tint * b * 0.0195 * tw * (0.45 + hs);
  }

  // dust motes, heavily defocused
  for (int i = 0; i < 14; i++) {
    float fi = float(i) + 71.0;
    vec2 bp = vec2(hash11(fi * 2.17) * 1.9 - 0.2, hash11(fi * 4.71) * 0.95 + 0.02);
    bp.x += 0.03 * sin(ph + fi);
    bp.y += 0.02 * cos(ph * 2.0 + fi * 1.3);
    float d = length((p - bp) / 0.018);
    col += vec3(0.55, 0.70, 0.95) * exp(-d * d * 1.6) * 0.012;
  }

  // gentle edge fall-off
  float vig = smoothstep(0.42, 1.08, length((uvc - 0.5) * vec2(1.0, 0.92)) * 1.45);
  col *= mix(1.0, 0.58, vig);
  // reactive bloom of the haze behind Ultron, just a whisper
  col += vec3(0.0020, 0.0100, 0.0220) * exp(-(hu * hu + vu * vu) * 1.1) * uAudio.z * 0.55;

  col = clamp(col, 0.0, 0.09);
  fragColor = vec4(col, 1.0);
}`;

  const RIBBON_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aP0;
layout(location = 1) in vec2 aP1;
layout(location = 2) in vec4 aColor;
layout(location = 3) in vec2 aW;
layout(location = 4) in vec2 aCorner;   // x: side (-1/+1), y: end (0/1)
uniform vec2 uRes;
uniform vec4 uCam;                      // xy shift, z zoom
out float vAcross;
out vec4 vColor;
void main() {
  vec2 p = mix(aP0, aP1, aCorner.y);
  vec2 d = aP1 - aP0;
  float len = length(d);
  vec2 dir = len > 0.0001 ? d / len : vec2(1.0, 0.0);
  vec2 n = vec2(-dir.y, dir.x);
  float w = mix(aW.x, aW.y, aCorner.y);
  float extent = max(w, 0.02) * 4.5;
  vec2 pos = p + n * aCorner.x * extent;
  vAcross = aCorner.x * 4.5;
  vColor = aColor;
  pos = (pos - uRes * 0.5) * uCam.z + uRes * 0.5 + uCam.xy;
  vec2 clip = vec2(pos.x / uRes.x * 2.0 - 1.0, 1.0 - pos.y / uRes.y * 2.0);
  gl_Position = vec4(clip, 0.0, 1.0);
}`;

  const RIBBON_FS = `#version 300 es
precision highp float;
in float vAcross;
in vec4 vColor;
out vec4 fragColor;
void main() {
  float d = abs(vAcross);
  float core = exp(-d * d * 2.75);
  float halo = exp(-d * 1.12) * 0.30;
  float a = (core + halo) * smoothstep(4.6, 2.9, d);
  fragColor = vec4(vColor.rgb * vColor.a * a, 1.0);
}`;

  const POINT_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 aColor;
layout(location = 2) in float aSize;
uniform vec2 uRes;
uniform vec4 uCam;
uniform float uPx;           // canvas pixels to one unit of the stage
out vec4 vColor;
void main() {
  vec2 pos = (aPos - uRes * 0.5) * uCam.z + uRes * 0.5 + uCam.xy;
  vec2 clip = vec2(pos.x / uRes.x * 2.0 - 1.0, 1.0 - pos.y / uRes.y * 2.0);
  gl_Position = vec4(clip, 0.0, 1.0);
  gl_PointSize = clamp(aSize * uCam.z * uPx, 1.0, 2040.0);
  vColor = aColor;
}`;

  const POINT_FS = `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 fragColor;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float r2 = dot(q, q) * 4.0;
  if (r2 > 1.0) discard;
  float core = exp(-r2 * 6.5);
  float halo = exp(-r2 * 2.0) * 0.42;
  float a = (core + halo) * smoothstep(1.0, 0.62, r2);
  fragColor = vec4(vColor.rgb * vColor.a * a, 1.0);
}`;

  const PREFILTER_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uThreshold;
uniform float uKnee;
void main() {
  vec3 c = texture(uTex, vUv + uTexel * vec2(-0.5, -0.5)).rgb;
  c += texture(uTex, vUv + uTexel * vec2(0.5, -0.5)).rgb;
  c += texture(uTex, vUv + uTexel * vec2(-0.5, 0.5)).rgb;
  c += texture(uTex, vUv + uTexel * vec2(0.5, 0.5)).rgb;
  c *= 0.25;
  float br = max(c.r, max(c.g, c.b));
  float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  float contrib = max(soft, br - uThreshold) / max(br, 1e-4);
  fragColor = vec4(c * contrib, 1.0);
}`;

  const DOWN_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uTex;
uniform vec2 uTexel;
void main() {
  vec2 t = uTexel;
  vec3 A = texture(uTex, vUv + t * vec2(-2.0, 2.0)).rgb;
  vec3 B = texture(uTex, vUv + t * vec2(0.0, 2.0)).rgb;
  vec3 C = texture(uTex, vUv + t * vec2(2.0, 2.0)).rgb;
  vec3 D = texture(uTex, vUv + t * vec2(-2.0, 0.0)).rgb;
  vec3 E = texture(uTex, vUv).rgb;
  vec3 F = texture(uTex, vUv + t * vec2(2.0, 0.0)).rgb;
  vec3 G = texture(uTex, vUv + t * vec2(-2.0, -2.0)).rgb;
  vec3 H = texture(uTex, vUv + t * vec2(0.0, -2.0)).rgb;
  vec3 I = texture(uTex, vUv + t * vec2(2.0, -2.0)).rgb;
  vec3 J = texture(uTex, vUv + t * vec2(-1.0, 1.0)).rgb;
  vec3 K = texture(uTex, vUv + t * vec2(1.0, 1.0)).rgb;
  vec3 L = texture(uTex, vUv + t * vec2(-1.0, -1.0)).rgb;
  vec3 M = texture(uTex, vUv + t * vec2(1.0, -1.0)).rgb;
  vec3 c = E * 0.125 + (A + C + G + I) * 0.03125 + (B + D + F + H) * 0.0625 + (J + K + L + M) * 0.125;
  fragColor = vec4(max(c, 0.0), 1.0);
}`;

  const UP_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uWeight;
void main() {
  vec2 t = uTexel;
  vec3 c = texture(uTex, vUv).rgb * 4.0;
  c += (texture(uTex, vUv + vec2(t.x, 0.0)).rgb + texture(uTex, vUv - vec2(t.x, 0.0)).rgb +
        texture(uTex, vUv + vec2(0.0, t.y)).rgb + texture(uTex, vUv - vec2(0.0, t.y)).rgb) * 2.0;
  c += texture(uTex, vUv + t).rgb + texture(uTex, vUv - t).rgb +
       texture(uTex, vUv + vec2(t.x, -t.y)).rgb + texture(uTex, vUv + vec2(-t.x, t.y)).rgb;
  fragColor = vec4(c / 16.0 * uWeight, 1.0);
}`;

  const COMPOSITE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform vec2 uRes;
uniform float uExposure;
uniform float uBloomStrength;
uniform float uCA;
uniform float uFlash;
uniform float uGrain;
uniform float uSeed;
uniform float uWarmFlash;
uniform vec3 uFlashColor;
uniform float uClear;        // 1: no backdrop, so the desktop shows through

vec3 aces(vec3 x) {
  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}
float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
void main() {
  vec2 uv = vUv;
  vec2 dir = uv - 0.5;
  float r2 = dot(dir, dir);
  vec2 ca = dir * (uCA * (0.35 + r2 * 2.4));
  vec3 scene = vec3(texture(uScene, uv + ca).r, texture(uScene, uv).g, texture(uScene, uv - ca).b);
  vec3 bloom = vec3(texture(uBloom, uv + ca * 1.4).r, texture(uBloom, uv).g, texture(uBloom, uv - ca * 1.4).b);
  vec3 col = scene + bloom * uBloomStrength;
  col *= uExposure;
  // brief, localised optical flare during Ultron overexposure (not a full-frame white-out)
  vec2 fp = uv - vec2(0.688, 0.452);
  float streak = exp(-fp.y * fp.y / 0.00055) * exp(-fp.x * fp.x / 0.060);
  col += uFlashColor * (uFlash * streak * 0.16 + uFlash * 0.010);
  col += vec3(1.0, 0.55, 0.14) * uWarmFlash * exp(-dot(uv - vec2(0.292, 0.53), uv - vec2(0.292, 0.53)) / 0.045) * 0.10;
  col = aces(col);
  if (uClear > 0.5) {
    // Light laid over whatever is behind: premultiplied, faded out before the edge.
    col = pow(max(col, 0.0), vec3(1.0 / 2.2)) * smoothstep(0.50, 0.43, length(uv - 0.5));
    col = max(col - 0.012, 0.0) / 0.988;      // drop the faintest wash of bloom
    fragColor = vec4(col, max(col.r, max(col.g, col.b)));
    return;
  }
  // cinematic grade: cool the deepest shadows a hair, keep highlights clean
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(lum), col, 1.06);
  col += vec3(0.0008, 0.0014, 0.0028) * (1.0 - smoothstep(0.0, 0.25, lum));
  float vig = smoothstep(1.34, 0.38, length((uv - 0.5) * vec2(1.04, 1.0)) * 1.42);
  col *= mix(0.80, 1.0, vig);
  // linear -> sRGB-ish gamma
  col = pow(max(col, 0.0), vec3(1.0 / 2.2));
  // very fine film grain, animated deterministically
  float g = hash13(vec3(gl_FragCoord.xy, floor(uSeed * 60.0))) - 0.5;
  col += g * uGrain;
  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

  // ---------------------------------------------------------------------------
  // GL helpers
  // ---------------------------------------------------------------------------
  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error('Shader compile failed: ' + log + '\n' + src.split('\n').slice(0, 12).join('\n'));
    }
    return sh;
  }

  function makeProgram(gl, fsSrc, vsSrc, uniformNames) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc || FULLSCREEN_VS);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error('Program link failed: ' + gl.getProgramInfoLog(program));
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    const u = {};
    for (const n of uniformNames || []) u[n] = gl.getUniformLocation(program, n);
    return { program, u };
  }

  function makeTarget(gl, w, h, internalFormat, format, type) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error('Framebuffer incomplete: 0x' + status.toString(16));
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fbo, w, h };
  }

  class RibbonBatch {
    constructor(gl, maxSegments) {
      this.gl = gl;
      this.max = maxSegments;
      this.count = 0;
      this.data = new Float32Array(maxSegments * 48); // 4 vertices * 12 floats
      const idx = new Uint32Array(maxSegments * 6);
      for (let i = 0; i < maxSegments; i++) {
        const o = i * 6;
        const v = i * 4;
        idx[o] = v; idx[o + 1] = v + 1; idx[o + 2] = v + 2;
        idx[o + 3] = v + 2; idx[o + 4] = v + 1; idx[o + 5] = v + 3;
      }
      this.vao = gl.createVertexArray();
      gl.bindVertexArray(this.vao);
      this.vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
      const stride = 48;
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 8);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 16);
      gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, stride, 32);
      gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 2, gl.FLOAT, false, stride, 40);
      this.ebo = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ebo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
    }
    reset() { this.count = 0; }
    addSeg(x0, y0, x1, y1, w0, w1, r, g, b, a) {
      if (this.count >= this.max) return;
      const d = this.data;
      let o = this.count * 48;
      // vertex order: (-1,0), (+1,0), (-1,1), (+1,1)
      for (let v = 0; v < 4; v++) {
        const side = (v === 0 || v === 2) ? -1 : 1;
        const end = v < 2 ? 0 : 1;
        d[o] = x0; d[o + 1] = y0;
        d[o + 2] = x1; d[o + 3] = y1;
        d[o + 4] = r; d[o + 5] = g; d[o + 6] = b; d[o + 7] = a;
        d[o + 8] = w0; d[o + 9] = w1;
        d[o + 10] = side; d[o + 11] = end;
        o += 12;
      }
      this.count++;
    }
    draw() {
      if (!this.count) return;
      const gl = this.gl;
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.count * 48);
      gl.drawElements(gl.TRIANGLES, this.count * 6, gl.UNSIGNED_INT, 0);
      gl.bindVertexArray(null);
    }
  }

  class PointBatch {
    constructor(gl, maxPoints) {
      this.gl = gl;
      this.max = maxPoints;
      this.count = 0;
      this.data = new Float32Array(maxPoints * 7); // x,y, r,g,b,a, size
      this.vao = gl.createVertexArray();
      gl.bindVertexArray(this.vao);
      this.vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 28, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 8);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 28, 24);
      gl.bindVertexArray(null);
    }
    reset() { this.count = 0; }
    add(x, y, size, r, g, b, a) {
      if (this.count >= this.max) return;
      const d = this.data;
      const o = this.count * 7;
      d[o] = x; d[o + 1] = y;
      d[o + 2] = r; d[o + 3] = g; d[o + 4] = b; d[o + 5] = a;
      d[o + 6] = size;
      this.count++;
    }
    draw() {
      if (!this.count) return;
      const gl = this.gl;
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.count * 7);
      gl.drawArrays(gl.POINTS, 0, this.count);
      gl.bindVertexArray(null);
    }
  }

  global.HoloGL = {
    TAU, PI, LOOP_SECONDS,
    clamp, clamp01, lerp, fract, smoothstep, mulberry32, hash11,
    SHADERS: {
      FULLSCREEN_VS, BG_FS, RIBBON_VS, RIBBON_FS, POINT_VS, POINT_FS,
      PREFILTER_FS, DOWN_FS, UP_FS, COMPOSITE_FS,
    },
    compileShader, makeProgram, makeTarget, RibbonBatch, PointBatch,
  };
})(window);
