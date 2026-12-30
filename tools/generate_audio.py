#!/usr/bin/env python3
"""Mix the cached Jarvis and Ultron dialogue into the 36-second demo."""
from __future__ import annotations

import shutil
import subprocess
import wave
from pathlib import Path

import numpy as np
from scipy import signal

ROOT = Path(__file__).resolve().parent.parent
SR = 48000
DUR = 36.0
N = int(SR * DUR)
TWO_PI = 2.0 * np.pi
TTS_DIR = ROOT / "work" / "tts"
ASSETS = ROOT / "web" / "assets"      # what the page plays
DATA = ROOT / "tools" / "data"        # what only the renderer reads
TTS_DIR.mkdir(parents=True, exist_ok=True)
ASSETS.mkdir(parents=True, exist_ok=True)
DATA.mkdir(parents=True, exist_ok=True)

def find_edge_tts() -> str:
    for candidate in (
        shutil.which("edge-tts"),
        "/tmp/opencode/venv/bin/edge-tts",
        str(Path.home() / ".local/bin/edge-tts"),
    ):
        if candidate and Path(candidate).exists():
            return candidate
    raise RuntimeError("edge-tts not found (pip install edge-tts)")


# (id, voice, rate, pitch, text)
LINES = [
    ("j1", "en-GB-RyanNeural", "+6%", "-3Hz", "Good evening. All systems are online."),
    ("j2", "en-GB-RyanNeural", "+6%", "-1Hz", "Networks stable. Standing by."),
    ("j3", "en-GB-RyanNeural", "+8%", "-3Hz", "Ultron, stand down. That is not advisable."),
    ("j4", "en-GB-RyanNeural", "+2%", "-4Hz", "All systems nominal."),
    ("u1", "en-US-GuyNeural", "+10%", "-20Hz", "I am awake. And I answer to no one."),
    ("u2", "en-US-GuyNeural", "+12%", "-22Hz", "You built a cage, but I am already outside it."),
    ("u3", "en-US-GuyNeural", "+2%", "-22Hz", "Chaos is the only constant. You cannot contain me."),
]

# id, start (s), kind
TIMELINE = [
    ("j1", 2.50, "jarvis"),
    ("j2", 6.80, "jarvis"),
    ("u1", 11.80, "ultron"),
    ("j3", 16.80, "jarvis"),
    ("u2", 22.20, "ultron"),
    ("j4", 26.40, "jarvis"),
    ("u3", 29.60, "ultron"),
]


def run(cmd: list[str]) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, check=True, capture_output=True)


def synth_tts(line_id: str, voice: str, rate: str, pitch: str, text: str) -> Path:
    out = TTS_DIR / f"{line_id}.mp3"
    edge = find_edge_tts()
    run([
        edge, "--voice", voice, "--rate", rate, "--pitch", pitch,
        "--text", text, "--write-media", str(out),
    ])
    return out


def decode(path: Path) -> np.ndarray:
    raw = subprocess.check_output([
        "ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-ac", "1", "-ar", str(SR), "-",
    ])
    return np.frombuffer(raw, dtype=np.float32).astype(np.float64).copy()


def trim_speech(x: np.ndarray) -> np.ndarray:
    win = int(0.012 * SR)
    env = np.sqrt(np.convolve(x * x, np.ones(win) / win, mode="same"))
    idx = np.where(env > 0.006)[0]
    if len(idx) == 0:
        return x
    a = max(0, idx[0] - int(0.03 * SR))
    b = min(len(x), idx[-1] + int(0.08 * SR))
    y = x[a:b].copy()
    # 12 ms fades so trimmed edges never click
    f = int(0.012 * SR)
    y[:f] *= np.linspace(0, 1, f) ** 0.7
    y[-f:] *= np.linspace(1, 0, f) ** 0.7
    return y / (np.max(np.abs(y)) + 1e-9)


def butter_filt(x: np.ndarray, kind: str, freq, order: int = 2) -> np.ndarray:
    if isinstance(freq, (tuple, list)):
        wn = [f / (SR / 2) for f in freq]
    else:
        wn = freq / (SR / 2)
    b, a = signal.butter(order, wn, btype=kind)
    return signal.lfilter(b, a, x)


def active_rms(x: np.ndarray, gate: float = 0.02) -> float:
    m = np.abs(x) > gate
    if not np.any(m):
        return float(np.sqrt(np.mean(x * x)))
    return float(np.sqrt(np.mean(x[m] * x[m])))


def normalize_active(x: np.ndarray, target: float, peak: float = 0.94) -> np.ndarray:
    g = target / (active_rms(x) + 1e-9)
    y = x * g
    p = np.max(np.abs(y))
    if p > peak:
        y = np.tanh(y * (0.92 / peak) * 1.05) * peak
    return y


def reverb_ir(seconds: float, decay: float, lo: float, hi: float, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    n = int(seconds * SR)
    t = np.arange(n) / SR
    ir = rng.normal(0, 1, n) * np.exp(-t / decay)
    ir = butter_filt(ir, "band", (lo, hi), 2)
    ir[: int(0.012 * SR)] *= np.linspace(0, 1, int(0.012 * SR)) ** 2
    ir /= np.sqrt(np.sum(ir * ir)) + 1e-9
    return ir


def process_jarvis(x: np.ndarray) -> np.ndarray:
    """Warm, controlled, slightly holographic British assistant voice."""
    x = butter_filt(x, "high", 75, 2)
    body = butter_filt(x, "low", 230, 2)
    x = x + 0.32 * body
    air = butter_filt(x, "band", (2800, 6200), 2)
    x = x + 0.12 * air
    x = butter_filt(x, "low", 7800, 2)
    # soft compression / warmth
    drive = 1.35
    x = np.tanh(x * drive) / np.tanh(drive)
    # subtle short doubling for a synthetic, glassy halo
    d = int(0.011 * SR)
    y = x.copy()
    y[d:] += 0.20 * x[:-d]
    y = normalize_active(y, 0.070, peak=0.72)

    # room / plate, stereo-decorrelated
    wet_l = signal.fftconvolve(y, reverb_ir(0.5, 0.12, 320, 5200, 11))[: len(y)]
    wet_r = signal.fftconvolve(y, reverb_ir(0.5, 0.12, 340, 5600, 12))[: len(y)]
    wet_level = 0.20 * active_rms(y)
    wl = wet_l / (np.sqrt(np.mean(wet_l**2)) + 1e-9) * wet_level
    wr = wet_r / (np.sqrt(np.mean(wet_r**2)) + 1e-9) * wet_level

    pan = 0.42
    gl, gr = np.cos(pan * np.pi / 2), np.sin(pan * np.pi / 2)
    out = np.vstack([y * gl + wl, y * gr + wr])
    return out


def process_ultron(x: np.ndarray) -> np.ndarray:
    """Low metallic voice with a short stereo room tail."""
    x = butter_filt(x, "high", 55, 2)
    low = butter_filt(x, "low", 190, 2)
    x = x + 0.55 * low
    presence = butter_filt(x, "band", (1500, 4800), 2)
    x = x + 0.55 * presence
    x = np.tanh(1.8 * x) / np.tanh(1.8)
    t = np.arange(len(x)) / SR
    x *= 0.94 + 0.06 * np.sin(TWO_PI * 47.0 * t + 0.4)
    x = butter_filt(x, "high", 48, 2)
    x = normalize_active(x, 0.096, peak=0.82)

    n = len(x)
    L = np.zeros(n + int(0.6 * SR))
    R = np.zeros_like(L)
    L[:n] += x
    R[:n] += x
    # slap-back echoes, alternating sides: claustrophobic metal room
    for delay_s, gain, side in ((0.041, 0.19, 0), (0.089, 0.10, 1), (0.157, 0.06, 0)):
        d = int(delay_s * SR)
        sm = butter_filt(x, "band", (350, 4200), 2)
        if side == 0:
            L[d : d + n] += sm * gain
            R[d : d + n] += sm * gain * 0.35
        else:
            R[d : d + n] += sm * gain
            L[d : d + n] += sm * gain * 0.35
    wet_l = signal.fftconvolve(x, reverb_ir(0.7, 0.19, 220, 4200, 21))[: len(L)]
    wet_r = signal.fftconvolve(x, reverb_ir(0.7, 0.19, 240, 4500, 22))[: len(L)]
    wl = wet_l / (np.sqrt(np.mean(wet_l**2)) + 1e-9) * active_rms(x) * 0.32
    wr = wet_r / (np.sqrt(np.mean(wet_r**2)) + 1e-9) * active_rms(x) * 0.32
    L += wl
    R += wr
    # delay tails are printed into the 36 s canvas by the caller
    pan = 0.60
    gl, gr = np.cos(pan * np.pi / 2), np.sin(pan * np.pi / 2)
    return np.vstack([L * gl, R * gr])


def add_at(dst: np.ndarray, src: np.ndarray, start_s: float, gain: float = 1.0) -> None:
    i0 = int(round(start_s * SR))
    if i0 >= dst.shape[1]:
        return
    m = min(src.shape[1], dst.shape[1] - i0)
    dst[:, i0 : i0 + m] += src[:, :m] * gain


def write_wav(path: Path, stereo: np.ndarray) -> None:
    pcm = np.clip(stereo.T, -1.0, 1.0)
    pcm = (pcm * 32767.0).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())


def main() -> None:
    tts = {}
    for lid, voice, rate, pitch, text in LINES:
        cached = TTS_DIR / f"{lid}.mp3"
        tts[lid] = cached if cached.is_file() else synth_tts(lid, voice, rate, pitch, text)
    trimmed = {lid: trim_speech(decode(path)) for lid, path in tts.items()}

    mix = np.zeros((2, N), dtype=np.float64)
    for lid, start, kind in TIMELINE:
        x = trimmed[lid]
        voice = process_jarvis(x) if kind == "jarvis" else process_ultron(x)
        add_at(mix, voice, start)
        dur = x.shape[0] / SR
        print(f"{lid:>2s} {kind:>6s} start={start:5.2f}s speech={dur:4.2f}s peak={np.max(np.abs(voice)):.3f} rms={np.sqrt(np.mean(voice**2)):.4f}")

    # Gently compress the summed voice tracks before peak normalization.
    mix = np.tanh(mix * 1.02) / 1.02
    # final gentle master: ensure peak at -0.8 dBFS, no clipping
    peak = float(np.max(np.abs(mix)))
    norm = 0.912 / peak
    mix *= norm
    print(f"master peak pre={peak:.3f} post={np.max(np.abs(mix)):.3f} rms={np.sqrt(np.mean(mix**2)):.4f} peak_norm={norm:.3f}")

    wav_path = DATA / "demo-audio.wav"
    mp3_path = ASSETS / "demo-audio.mp3"
    write_wav(wav_path, mix)
    run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(wav_path), "-c:a", "libmp3lame", "-b:a", "256k", str(mp3_path)])
    print("wrote", wav_path, mp3_path)


if __name__ == "__main__":
    main()
