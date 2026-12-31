#!/usr/bin/env python3
"""Monta a trilha de áudio da retrospectiva: narração (6 WAVs) + SFX sintetizados."""
import math, random, struct, wave

SR = 48000
TOTAL = 61.08
N = int(TOTAL * SR)

L = [0.0] * N
R = [0.0] * N

def add(buf, start, samples, gain=1.0, pan=0.0):
    i0 = int(start * SR)
    gl = gain * (1 - max(0, pan))
    gr = gain * (1 + min(0, pan))
    for k, v in enumerate(samples):
        j = i0 + k
        if 0 <= j < N:
            buf[0][j] += v * gl
            buf[1][j] += v * gr

def read_wav(path):
    w = wave.open(path, 'rb')
    ch, sw, fr, n = w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()
    raw = w.readframes(n); w.close()
    assert sw == 2, sw
    data = struct.unpack('<' + 'h' * (n * ch), raw)
    mono = []
    for i in range(n):
        if ch == 1:
            mono.append(data[i] / 32768.0)
        else:
            mono.append((data[i*ch] + data[i*ch+1]) / 65536.0)
    if fr != SR:
        # reamostragem linear simples
        ratio = SR / fr
        out = []
        for i in range(int(len(mono) * ratio)):
            x = i / ratio
            a = int(x); b = min(a + 1, len(mono) - 1)
            out.append(mono[a] + (mono[b] - mono[a]) * (x - a))
        mono = out
    return mono

# --- narração ---
clips = [
    ("speech-20261230-135121-cae19456.wav", 0.70),
    ("speech-20261230-135123-82a3c8ad.wav", 8.62),
    ("speech-20261230-135126-32ca9ae2.wav", 17.83),
    ("speech-20261230-135128-ceef7850.wav", 31.08),
    ("speech-20261230-135130-d203f36c.wav", 40.57),
    ("speech-20261230-135132-5a6589fa.wav", 50.38),
]
for path, start in clips:
    samples = read_wav(path)
    add((L, R), start, samples, gain=1.0)

# --- SFX ---
def whoosh(dur=0.55, f0=200, f1=2600, seed=1):
    rnd = random.Random(seed)
    n = int(dur * SR)
    out = [0.0] * n
    prev = 0.0
    for i in range(n):
        t = i / n
        env = math.sin(math.pi * t) ** 1.6
        # ruído passa-banda simples (média móvel variável)
        cutoff = f0 + (f1 - f0) * t
        alpha = min(0.9, cutoff / (SR / 2))
        x = rnd.uniform(-1, 1)
        prev = prev + alpha * (x - prev)
        out[i] = prev * env * 0.55
    return out

def pop(freq=880, dur=0.14, decay=26):
    n = int(dur * SR)
    out = []
    for i in range(n):
        t = i / SR
        env = math.exp(-decay * t)
        v = math.sin(2 * math.pi * freq * t) * env * 0.5
        v += math.sin(2 * math.pi * freq * 2.02 * t) * env * 0.18
        out.append(v)
    return out

def riser(dur=2.2):
    n = int(dur * SR)
    out = []
    for i in range(n):
        t = i / n
        f = 90 + 500 * t * t
        env = t ** 2 * 0.5
        out.append(math.sin(2 * math.pi * f * (i / SR)) * env)
    return out

scene_starts = [0.0, 8.17, 17.38, 20.84, 30.63, 40.12, 49.93]

# riser de abertura + whoosh nas trocas
add((L, R), 0.05, riser(2.4), gain=0.5)
for k, st in enumerate(scene_starts[1:], start=1):
    add((L, R), st - 0.22, whoosh(seed=k), gain=0.5, pan=0.15 * (1 if k % 2 else -1))

# pops
for st in [8.62 + 0.15, 17.83 + 0.10, 20.84 + 0.30, 30.63 + 0.15, 31.43 + 0.15, 32.03 + 0.15, 49.93 + 1.05]:
    add((L, R), st, pop(), gain=0.35)
for k in range(4):
    add((L, R), 40.12 + 0.25 + k * 0.42, pop(freq=660 + 80 * k), gain=0.32)

# chuva de fundo bem baixa
rnd = random.Random(7)
n = N
prev = 0.0
for i in range(n):
    x = rnd.uniform(-1, 1)
    prev = prev + 0.06 * (x - prev)
    v = prev * 0.06
    L[i] += v * (1 - 0.1)
    R[i] += v * (1 + 0.1)

# normaliza pico
peak = max(max(abs(v) for v in L), max(abs(v) for v in R))
scale = 0.89 / peak if peak > 0 else 1.0
frames = bytearray()
for i in range(N):
    l = max(-1.0, min(1.0, L[i] * scale))
    r = max(-1.0, min(1.0, R[i] * scale))
    frames += struct.pack('<hh', int(l * 32767), int(r * 32767))

w = wave.open('/tmp/retro/audio.wav', 'wb')
w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
w.writeframes(bytes(frames)); w.close()
print("audio.wav ok", TOTAL, "s, peak", round(peak, 3))
