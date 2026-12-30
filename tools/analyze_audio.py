#!/usr/bin/env python3
"""Extract per-frame audio features for deterministic offline rendering.

Output: tools/data/audio-features-60fps.json
  { fps, duration, frames: [ [amp,bass,mid,high,pitch,onset,centroid], ... ] }

The browser demo computes the same signals live from an AnalyserNode / mic.
"""
from __future__ import annotations

import json
import wave
from pathlib import Path
import sys

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
WAV = ROOT / "tools" / "data" / "demo-audio.wav"
OUT = ROOT / "tools" / "data" / "audio-features-60fps.json"
PLOT = ROOT / "work" / "audio_features.png"
SR = 48000
FPS = 60
DUR = 36.0
NF = int(round(DUR * FPS))  # 2160 frames, t = 0 .. 35.9833
WIN = 2048
TWO_PI = 2.0 * np.pi


def smoothstep(a: float, b: float, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def read_wav(path: Path) -> np.ndarray:
    with wave.open(str(path), "rb") as w:
        assert w.getframerate() == SR and w.getnchannels() == 2 and w.getsampwidth() == 2
        raw = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype(np.float64) / 32768.0
    return raw.reshape(-1, 2)


def load_timeline():
    # duplicate of the picture timeline (kept explicit so analysis has no import side effects)
    return [
        ("j1", 2.50, 2.70, "jarvis"), ("j2", 6.80, 2.71, "jarvis"),
        ("u1", 11.80, 2.80, "ultron"), ("j3", 16.80, 3.41, "jarvis"),
        ("u2", 22.20, 2.31, "ultron"), ("j4", 26.40, 1.14, "jarvis"),
        ("u3", 29.60, 3.82, "ultron"),
    ]


def main() -> None:
    audio = read_wav(WAV)
    mono = audio.mean(axis=1)
    padded = np.concatenate([np.zeros(WIN // 2), mono, np.zeros(WIN + 2)])
    window = np.hanning(WIN)
    wsum = np.sum(window**2)
    freqs = np.fft.rfftfreq(WIN, 1.0 / SR)
    band_bass = (freqs >= 35) & (freqs < 220)
    band_mid = (freqs >= 220) & (freqs < 2000)
    band_high = (freqs >= 2000) & (freqs < 8000)
    band_all = freqs >= 35
    band_all &= freqs < 9000
    analysis_bins = (freqs >= 40) & (freqs <= 8000)

    def frame_at(t: float) -> np.ndarray:
        c = int(round(t * SR))
        a = c - WIN // 2
        # padded already includes WIN//2 offset so add it back
        seg = padded[a + WIN // 2 : a + WIN // 2 + WIN]
        if len(seg) < WIN:
            seg = np.pad(seg, (0, WIN - len(seg)))
        return seg

    db_arr = np.zeros(NF)
    bass_db = np.zeros(NF)
    mid_db = np.zeros(NF)
    high_db = np.zeros(NF)
    centroid = np.zeros(NF)
    f0_arr = np.zeros(NF)
    conf_arr = np.zeros(NF)
    norm_mag = np.zeros((NF, int(analysis_bins.sum())))
    spec_floors = np.zeros(NF)
    for i in range(NF):
        t = i / FPS
        seg = frame_at(t)
        xw = seg * window
        rms = np.sqrt(np.sum(xw**2) / wsum + 1e-15)
        db = 20.0 * np.log10(rms + 1e-9)
        X = np.fft.rfft(xw)
        P = (np.abs(X) ** 2)
        mag = np.abs(X)
        Etot = float(np.sum(P[band_all])) + 1e-18
        for arr, mask in ((bass_db, band_bass), (mid_db, band_mid), (high_db, band_high)):
            share = float(np.sum(P[mask])) / Etot
            band_rms = rms * np.sqrt(share)
            arr[i] = 20.0 * np.log10(band_rms + 1e-9)
        db_arr[i] = db
        # spectral centroid
        sel = (freqs >= 50) & (freqs <= 8000)
        centroid[i] = float(np.sum(freqs[sel] * mag[sel]) / (np.sum(mag[sel]) + 1e-12))
        # autocorrelation pitch (on the windowed, DC-removed segment)
        s = (seg - seg.mean()) * window
        nfft = 4096
        F = np.fft.rfft(s, nfft)
        ac = np.fft.irfft(np.abs(F) ** 2, nfft)[: WIN]
        ac /= ac[0] + 1e-12
        lo, hi = int(SR / 300.0), int(SR / 70.0)
        lag = lo + int(np.argmax(ac[lo:hi]))
        peak = float(ac[lag])
        conf_arr[i] = max(0.0, peak)
        f0_arr[i] = SR / lag if peak > 0.34 else 0.0
        # compressed log magnitude for flux
        norm_mag[i] = np.log1p(9.0 * mag[analysis_bins] / (np.sqrt(wsum) * 0.05 + 1e-9))

    # spectral flux
    flux = np.zeros(NF)
    for i in range(1, NF):
        d = norm_mag[i] - norm_mag[i - 1]
        flux[i] = float(np.sum(np.maximum(d, 0.0))) / norm_mag.shape[1]

    # print calibration stats
    def pct(name, a, ps=(1, 10, 50, 90, 95, 99, 100)):
        print(f"{name:>10s}", " ".join(f"p{p}={np.percentile(a, p):.3f}" for p in ps), f"min={a.min():.3f} max={a.max():.3f}")

    pct("db", db_arr)
    pct("bass_db", bass_db)
    pct("mid_db", mid_db)
    pct("high_db", high_db)
    pct("centroid", centroid)
    pct("f0", f0_arr[f0_arr > 0])
    pct("conf", conf_arr)
    pct("flux", flux)
    for name, start, dur, kind in load_timeline():
        sl = slice(int(start * FPS), int((start + dur + 0.1) * FPS))
        print(f"{name} [{kind}] db={np.percentile(db_arr[sl], 90):.1f}/{db_arr[sl].max():.1f} bass={np.percentile(bass_db[sl], 90):.1f} mid={np.percentile(mid_db[sl], 90):.1f} high={np.percentile(high_db[sl], 90):.1f} f0med={np.median(f0_arr[sl][f0_arr[sl]>0]) if np.any(f0_arr[sl]>0) else 0:.0f} cent={np.median(centroid[sl]):.0f} fluxmax={flux[sl].max():.3f}")
    silent = flux < 0.04
    print("silent flux p50/p90/max", np.percentile(flux[(db_arr < -40)], [50, 90, 100]))

    # feature mappings (0..1), calibrated to the printed values
    raw_amp = np.clip((db_arr + 46.0) / 36.0, 0.0, 1.0) * smoothstep(-52.0, -42.0, db_arr)
    raw_bass = np.clip((bass_db + 34.0) / 26.0, 0.0, 1.0) * smoothstep(-54.0, -45.0, bass_db)
    raw_mid = np.clip((mid_db + 46.0) / 34.0, 0.0, 1.0) * smoothstep(-54.0, -45.0, mid_db)
    raw_high = np.clip((high_db + 42.0) / 24.0, 0.0, 1.0) * smoothstep(-60.0, -48.0, high_db)
    centroid_n = np.clip(np.log2(np.maximum(centroid, 120.0) / 250.0) / np.log2(3000.0 / 250.0), 0.0, 1.0)
    f0_n = np.clip(np.log2(np.maximum(f0_arr, 70.0) / 70.0) / np.log2(300.0 / 70.0), 0.0, 1.0)
    voiced = (conf_arr > 0.36) & (f0_arr > 0) & (raw_amp > 0.03)
    raw_pitch = np.where(voiced, 0.50 * f0_n + 0.50 * centroid_n, 0.78 * centroid_n + 0.08 * raw_amp)
    raw_pitch = np.clip(raw_pitch, 0.0, 1.0)
    # flux normalization: robust p99; onset magnitude scales with transient strength
    fscale = float(np.percentile(flux, 99.0)) + 1e-9
    flux_n = flux / fscale
    raw_onset = np.clip((flux_n - 0.28) / 1.25, 0.0, 1.0) * smoothstep(-48.0, -40.0, db_arr)
    # Ignore isolated one-frame micro peaks: keep if flux_n > 0.30; fine.
    print("raw_amp:", " ".join(f"p{p}={np.percentile(raw_amp, p):.3f}" for p in (10, 50, 90, 95, 99, 100)))
    for name, start, dur, kind in load_timeline():
        sl = slice(int(start * FPS), int((start + dur + 0.15) * FPS))
        print(f"{name}: amp_p90={np.percentile(raw_amp[sl], 90):.2f} bass_p90={np.percentile(raw_bass[sl], 90):.2f} mid_p90={np.percentile(raw_mid[sl], 90):.2f} high_p90={np.percentile(raw_high[sl], 90):.2f} pitch_p50={np.percentile(raw_pitch[sl], 50):.2f} onset_max={raw_onset[sl].max():.2f}")

    frames = []
    for i in range(NF):
        frames.append([
            round(float(raw_amp[i]), 4), round(float(raw_bass[i]), 4), round(float(raw_mid[i]), 4),
            round(float(raw_high[i]), 4), round(float(raw_pitch[i]), 4), round(float(raw_onset[i]), 4),
            round(float(centroid_n[i]), 4),
        ])
    OUT.write_text(json.dumps({"fps": FPS, "duration": DUR, "frames": frames}, separators=(",", ":")))
    print("wrote", OUT, OUT.stat().st_size, "bytes")

    # diagnostic plot
    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        t = np.arange(NF) / FPS
        fig, axes = plt.subplots(6, 1, figsize=(14, 10), sharex=True)
        for ax, data, title, color in (
            (axes[0], raw_amp, "amp", "#f59e0b"),
            (axes[1], raw_bass, "bass", "#dc2626"),
            (axes[2], raw_mid, "mid", "#eab308"),
            (axes[3], raw_high, "high", "#38bdf8"),
            (axes[4], raw_pitch, "pitch", "#a78bfa"),
            (axes[5], raw_onset, "onset", "#22c55e"),
        ):
            ax.plot(t, data, color=color, lw=0.9)
            ax.set_ylabel(title)
            ax.set_ylim(0, 1)
            ax.grid(alpha=0.2)
            for name, start, dur, kind in load_timeline():
                ax.axvspan(start, start + dur, color="#f59e0b" if kind == "jarvis" else "#38bdf8", alpha=0.08)
            for b in (11.80, 22.20, 29.60):
                ax.axvline(b, color="white", alpha=0.08, lw=0.6)
        fig.tight_layout()
        fig.savefig(PLOT, dpi=100)
        plt.close(fig)
        print("wrote", PLOT)
    except Exception as e:
        print("plot skipped", e)


if __name__ == "__main__":
    main()
