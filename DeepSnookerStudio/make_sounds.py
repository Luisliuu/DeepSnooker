"""Offline asset preparation. No decoder dependency at game runtime.

Usage: python make_sounds.py <directory of the four CC0 HQ MP3 previews>
Files are named by Freesound ID. See SOUND.md for links and licensing.
Requires numpy, scipy, soundfile. Times below use the 48 kHz HQ previews.
"""
import hashlib
from pathlib import Path
import sys

import numpy as np
from scipy import signal
import soundfile as sf

RATE = 48000
INPUTS = {
    443066: '9b326ed2655986ba7fdf931c2a826ece51955c6f911c04ca6f9080df886a9fc6',
    443067: '106139699e12f482b845d7042b58136eac2e9ded85817caad3d62eeca36b9f1f',
    675330: '9f77fc961704ff2bae93da6f83ac8c54c41322e7395424d00872c8eeb040f104',
    709674: '46b940ecfbf7fd02cfb15974b2bc70e5b2dff38f9c198a2543e051641ca9fe40',
}

# A fixed 250 ms slot per impact. The pocket and the loop each use three slots.
CUTS = [
    (443067, 4.8505, .201), (443066, 3.7626, .110), (675330, 97.182, .160),
    (675330, 104.413, .15), (675330, 113.856, .155),
    (709674, .5087, .179), (443067, 5.0677, .157),
    (675330, 25.7712, .194), (675330, 41.9335, .183),
    (675330, 98.0633, .243), (675330, 82.3924, .215), (675330, 105.119, .198),
    (443066, 4.2774, .691),
]


def build(root):
    sources = {}
    for key, expected in INPUTS.items():
        path = root / f'{key}.mp3'
        if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
            raise ValueError(f'Recheck onset times for updated source {key}')
        x, rate = sf.read(path, always_2d=True)
        if rate != RATE:
            raise ValueError(f'Unexpected sample rate for {key}')
        sources[key] = signal.sosfilt(signal.butter(2, 68, fs=RATE, btype='highpass', output='sos'),
                                      x.mean(axis=1))
    bank = np.zeros(18 * RATE // 4)
    for i, (key, start, duration) in enumerate(CUTS):
        start = round(start * RATE)
        cut = sources[key][start:start + round(duration*RATE)].copy()
        cut[:44] *= np.linspace(0, 1, 44)
        n = round(RATE*min(.08, duration*.42))
        cut[-n:] *= np.cos(np.linspace(0, np.pi/2, n))**2
        at = i*RATE//4
        bank[at:at+len(cut)] = .88*cut/max(abs(cut))

    # Stabilize the quiet cloth rumble between a strike and cushion impact.
    start = round(97.418*RATE)
    n, cross = round(.52*RATE), round(.084*RATE)
    roll = sources[675330][start:start+n+cross]
    roll = signal.sosfilt(signal.butter(2, 1200, fs=RATE, output='sos'), roll)
    env = signal.fftconvolve(roll**2, np.ones(4800)/4800, mode='same')
    roll /= np.sqrt(env+1e-6)
    u = np.linspace(0, np.pi/2, cross)
    roll[:cross] = np.sin(u)*roll[:cross]+np.cos(u)*roll[n:]
    bank[15*RATE//4:15*RATE//4+n] = .86*roll[:n]/max(abs(roll[:n]))
    sf.write(Path(__file__).parent/'studio/play/table.wav', bank, RATE, subtype='PCM_16')


if __name__ == '__main__':
    build(Path(sys.argv[1]))
