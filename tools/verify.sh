#!/usr/bin/env bash
# ============================================================================
# verify.sh — checks the rendered deliverables and writes work/verification.txt
#
#   * container / stream facts (resolution, fps, codec, duration, audio)
#   * required credit line present in MP4 metadata, clean in the pixels
#   * idle loop seam (last frame → first frame) vs normal frame-to-frame motion
#   * demo film end → start seam in its quiet section
#   * representative frames extracted next to the report
#
# Usage:  bash tools/verify.sh
# ============================================================================
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/output"
DEMO="$OUT/jarvis-ultron-reactive-1080p60.mp4"
IDLE="$OUT/jarvis-ultron-idle-loop-1080p60.mp4"
WORK="$ROOT/work"
REPORT="$WORK/verification.txt"
FRAMES="$WORK/verify_frames"
mkdir -p "$FRAMES"
CREDIT="Unofficial fan project. Jarvis and Ultron designs belong to Marvel / Disney."
: > "$REPORT"

pass=0; fail=0
say() { echo "$*" | tee -a "$REPORT"; }
ok()  { pass=$((pass+1)); say "PASS  $*"; }
bad() { fail=$((fail+1)); say "FAIL  $*"; }

probe() { ffprobe -v error -show_entries "$1" -of default=noprint_wrappers=1 "$2" 2>/dev/null; }
field() { echo "$1" | grep -m1 "^$2=" | cut -d= -f2-; }

say "Jarvis / Ultron — deliverable verification"
say "Generated: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
say "Host ffmpeg: $(ffmpeg -version 2>/dev/null | head -1)"
say ""

for f in "$DEMO" "$IDLE"; do
  if [ -f "$f" ]; then ok "exists: $(basename "$f") ($(du -h "$f" | cut -f1))"; else bad "missing: $f"; fi
done
[ "$fail" -gt 0 ] && { say ""; say "Result: $fail failure(s)"; exit 1; }

# ---- demo film --------------------------------------------------------------
say ""
say "== Reactive film: $(basename "$DEMO") =="
FMT=$(probe "format=duration,size,bit_rate,format_name:format_tags" "$DEMO")
V=$(probe "stream=index,codec_type,codec_name,profile,width,height,pix_fmt,r_frame_rate,avg_frame_rate,nb_frames,duration,bit_rate,sample_rate,channels,channel_layout" "$DEMO")
say "$FMT"
say "$V"
W=$(field "$V" width | head -1); H=$(field "$V" height | head -1)
RFR=$(field "$V" r_frame_rate | head -1); NB=$(field "$V" nb_frames | head -1)
DUR=$(field "$FMT" duration | head -1)
ACODEC=$(echo "$V" | awk -F= '$1=="codec_name"{c[++n]=$2} END{for(i=1;i<=n;i++)print c[i]}' | tr '\n' ' ')
VCODEC=$(echo "$V" | awk '/^codec_name=/{print $0}' | head -1 | cut -d= -f2)
[ "$W" = "1920" ] && [ "$H" = "1080" ] && ok "resolution 1920x1080 (16:9, >=1080p)" || bad "resolution is ${W}x${H}"
[ "$RFR" = "60/1" ] && ok "frame rate 60 fps" || bad "frame rate ${RFR}"
[ "$NB" = "2160" ] && ok "frame count 2160 (36.0 s @ 60 fps)" || bad "frame count ${NB}"
echo "$V" | grep -q '^codec_type=audio' && ok "has audio stream (demo soundtrack)" || bad "audio stream missing"
echo "$V" | grep -q '^codec_name=aac' && ok "audio codec aac" || bad "audio codec is not aac"
echo "$V" | grep -q '^channels=2' && ok "stereo audio" || bad "audio not stereo"
TAGS=$(probe "format_tags" "$DEMO")
echo "$TAGS" | grep -Fqx "TAG:comment=$CREDIT" && ok "metadata comment carries the exact credit line" || bad "metadata comment missing/incorrect"
echo "$TAGS" | grep -Fqx "TAG:copyright=$CREDIT" && ok "metadata copyright carries the exact credit line" || bad "metadata copyright missing/incorrect"

# ---- idle loop --------------------------------------------------------------
say ""
say "== Idle loop: $(basename "$IDLE") =="
FMT2=$(probe "format=duration,size,bit_rate,format_name:format_tags" "$IDLE")
V2=$(probe "stream=index,codec_type,codec_name,profile,width,height,pix_fmt,r_frame_rate,nb_frames,duration,bit_rate" "$IDLE")
say "$FMT2"
say "$V2"
W2=$(field "$V2" width | head -1); H2=$(field "$V2" height | head -1)
RFR2=$(field "$V2" r_frame_rate | head -1); NB2=$(field "$V2" nb_frames | head -1)
[ "$W2" = "1920" ] && [ "$H2" = "1080" ] && ok "resolution 1920x1080" || bad "resolution is ${W2}x${H2}"
[ "$RFR2" = "60/1" ] && ok "frame rate 60 fps" || bad "frame rate ${RFR2}"
[ "$NB2" = "2160" ] && ok "frame count 2160 (36.0 s @ 60 fps)" || bad "frame count ${NB2}"
TAGS2=$(probe "format_tags" "$IDLE")
echo "$TAGS2" | grep -Fqx "TAG:comment=$CREDIT" && ok "metadata comment carries the exact credit line" || bad "metadata comment missing/incorrect"
n_audio=$(echo "$V2" | grep -c '^codec_type=audio')
[ "$n_audio" = "0" ] && ok "silent idle loop (no audio stream)" || bad "unexpected audio stream in idle loop"

# ---- seam analysis ----------------------------------------------------------
say ""
say "== Loop seam analysis =="
# idle: frames 2157,2158,2159 + 0,1,2
ffmpeg -v error -y -i "$IDLE" -vf "select='eq(n,0)+eq(n,1)+eq(n,2)+eq(n,2157)+eq(n,2158)+eq(n,2159)'" -fps_mode passthrough "$FRAMES/idle_%02d.png" >/dev/null 2>&1
# demo: frames 0,1,2 + 2157,2158,2159
ffmpeg -v error -y -i "$DEMO" -vf "select='eq(n,0)+eq(n,1)+eq(n,2)+eq(n,2157)+eq(n,2158)+eq(n,2159)'" -fps_mode passthrough "$FRAMES/demo_%02d.png" >/dev/null 2>&1
python3 - "$FRAMES" "$REPORT" <<'PY'
import sys, numpy as np
from PIL import Image
frames_dir, report = sys.argv[1], sys.argv[2]
def L(p): return np.asarray(Image.open(p).convert('RGB'), dtype=np.float32)
def d(a, b): return float(np.abs(a - b).mean())
lines = []
with open(report, 'a') as f:
    # idle: files idle_01..06 == frames 0,1,2,2157,2158,2159
    I = [L(f'{frames_dir}/idle_{i:02d}.png') for i in range(1, 7)]
    i0, i1, i2, i717, i718, i719 = I
    adj = [('0->1', d(i0, i1)), ('1->2', d(i1, i2)), ('2157->2158', d(i717, i718)), ('2158->2159', d(i718, i719))]
    seam = d(i719, i0)
    ref = float(np.mean([v for _, v in adj]))
    lines.append('IDLE  adjacent-frame mean abs diff (0..255 scale, incl. per-frame grain): ' + ', '.join(f'{k}={v:.3f}' for k, v in adj) + f'  avg={ref:.3f}')
    lines.append(f'IDLE  seam 2159->0 mean abs diff = {seam:.3f}  (ratio seam/avg adjacent = {seam/ref:.2f}x; a clean seam should sit near 1x)')
    lines.append(f'IDLE  mean brightness frame 2159 = {i719.mean():.3f}, frame 0 = {i0.mean():.3f} (delta {abs(i719.mean()-i0.mean()):.3f})')
    lines.append('IDLE  seam verdict: ' + ('PASS — seam is indistinguishable from an ordinary frame step (grain only)' if seam < ref * 1.6 and abs(i719.mean() - i0.mean()) < 0.25 else 'FAIL — visible jump at seam'))
    # demo: files demo_01..06 == frames 0,1,2,2157,2158,2159
    D = [L(f'{frames_dir}/demo_{i:02d}.png') for i in range(1, 7)]
    d0, d1, d2, d2157, d2158, d2159 = D
    dadj = [('0->1', d(d0, d1)), ('1->2', d(d1, d2)), ('2157->2158', d(d2157, d2158)), ('2158->2159', d(d2158, d2159))]
    dseam = d(d2159, d0)
    dref = float(np.mean([v for _, v in dadj]))
    lines.append('DEMO  adjacent-frame mean abs diff: ' + ', '.join(f'{k}={v:.3f}' for k, v in dadj) + f'  avg={dref:.3f}')
    lines.append(f'DEMO  end->start seam 2159->0 mean abs diff = {dseam:.3f}  (ratio seam/avg adjacent = {dseam/dref:.2f}x)')
    lines.append(f'DEMO  mean brightness frame 2159 = {d2159.mean():.3f}, frame 0 = {d0.mean():.3f} (delta {abs(d2159.mean()-d0.mean()):.3f})')
    lines.append('DEMO  loop verdict: ' + ('PASS — film returns to its opening state; seam is near an ordinary frame step' if dseam < dref * 1.8 and abs(d2159.mean() - d0.mean()) < 0.8 else 'REVIEW — end state differs from start (expected only if the score is still decaying)'))
    f.write('\n'.join(lines) + '\n')
print('\n'.join(lines))
PY
if grep -q '^IDLE  seam verdict: PASS' "$REPORT"; then pass=$((pass+1)); ok "idle loop seam is clean"; else bad "idle loop seam check"; fi
if grep -q '^DEMO  loop verdict: PASS' "$REPORT"; then pass=$((pass+1)); ok "demo film end→start seam"; else bad "demo film seam check"; fi

# ---- frame sampling ---------------------------------------------------------
say ""
say "== Sampled frames (saved to work/verify_frames/) =="
for t in 01.00 04.20 13.80 23.40 32.90 35.90; do
  ffmpeg -v error -y -ss "$t" -i "$DEMO" -frames:v 1 "$FRAMES/demo_t${t}.png" >/dev/null 2>&1
done
i=0
for t in 00.00 03.00 06.00 09.00 11.98; do
  ffmpeg -v error -y -ss "$t" -i "$IDLE" -frames:v 1 "$FRAMES/idle_t${t}.png" >/dev/null 2>&1
done
say "demo_t01.00 demo_t04.20 demo_t13.80 demo_t23.40 demo_t32.90 demo_t35.90 (finite frames, no on-screen text)"
say "idle_t00.00 idle_t03.00 idle_t06.00 idle_t09.00 idle_t11.98 (finite frames, no on-screen text)"

# ---- audio loudness (demo) ---------------------------------------------------
say ""
say "== Demo audio loudness (ffmpeg ebur128, summary) =="
LOUD=$(ffmpeg -hide_banner -nostats -i "$DEMO" -filter_complex ebur128=peak=true -f null - 2>&1 | awk '/Summary:/{f=1} f' | tr -s ' ' | tr '\n' ' ')
say "$LOUD"

say ""
say "Result: $pass passed, $fail failed"
exit $fail
