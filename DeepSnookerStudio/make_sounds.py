"""Build the table bank offline from two CC0 recordings and modelled surfaces.

Run with a directory of the numbered HQ previews (SOUND.md), NumPy and
SoundFile. No samples or code from a broadcast or another game are used.
"""
import hashlib
from pathlib import Path
import sys

import numpy as np
import soundfile as sf

RATE = 48000
INPUTS = {
    350918: '0ca4915150197e66dc8771d73743cc2ff2cc418a67882633bd1e590d1b1bd6ef',
    365535: 'f45badfa626dcbfd77c197e0947ede7992040442a3a72eafec8a8083c06bc18e',
}
# Soft, medium, firm cue strikes. Four isolated contacts. Two cushion
# decays. Trim well before any second hit or audible footstep.
CUE = [(3.93293, .142), (7.09594, .137), (.21983, .038), (13.34648, .073), (9.80634, .145)]
BALL = [(3.75265, .099), (7.59942, .117), (.41208, .123), (.26196, .121)]


def build(root):
    rng = np.random.default_rng(42512)
    sources = {}
    for key, expected in INPUTS.items():
        path = root / f'{key}.mp3'
        if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
            raise ValueError(f'Recheck onset times for updated source {key}')
        x, rate = sf.read(path, always_2d=True)
        sources[key] = x.mean(axis=1), rate
    bank = np.zeros(round(4.5 * RATE))

    def place(at, data, loop=False):
        n = len(data)
        if not loop:
            data[:29] *= np.linspace(0, 1, 29)
            fade = round(.37*n)
            data[-fade:] *= np.cos(np.linspace(0, np.pi/2, fade))**2
        pos = round(at*RATE)
        bank[pos:pos+n] = .88*data/max(abs(data))

    def take(start, duration, key=350918, low=90, high=14000):
        x, rate = sources[key]
        t = np.arange(round(duration*RATE))/RATE
        a = np.interp((start+t)*rate, np.arange(len(x)), x)
        # Zero-phase rumble removal, preserving the first millisecond.
        f = np.fft.rfftfreq(len(a)*2, 1/RATE)
        shape = (1 - np.exp(-(f/low)**2)) / (1+(f/high)**6)
        a = np.fft.irfft(np.fft.rfft(a, len(a)*2)*shape)[:len(a)]
        return a/max(abs(a))

    def surface(n, bands):
        # Sums of broad, damped resonances excited by the moving contact.
        # Circular filtering gives seamless loops with no reset pulse.
        f = np.fft.rfftfreq(n, 1/RATE)
        response = sum(amp*np.exp(-.5*((f-centre)/width)**2)
                       for centre, width, amp in bands)
        response *= 1-np.exp(-(f/66)**4)
        a = np.fft.irfft(np.fft.rfft(rng.normal(size=n))*response, n=n)
        return a/np.std(a)

    for i, (start, duration) in enumerate(CUE+BALL):
        a = take(start, duration, low=105 if i<5 else 380)
        t = np.arange(len(a))/RATE
        if i < 5:
            # Very short leather compression over the wooden shaft.
            a += .106*np.exp(-t/.009)*surface(len(a), [(326, 97, 1), (1150, 280, .18)])
        else:
            # Keep distant room sound out of subsequent contacts.
            a *= .28+.72*np.exp(-t/.020)
        place(i*.25, a)

    for i, (start, freq) in enumerate([(11.5297, 182), (7.9084, 218), (11.5297, 249)]):
        a = take(start, .171, low=75, high=1750)
        t = np.arange(len(a))/RATE
        # Rubber nose over a wooden body. The body is excited for longer
        # than the skin, especially for a firm, square hit.
        pressure = (1-np.exp(-t/.0011))
        body = surface(len(a), [(freq, 44, 1), (freq*1.73, 57, .4), (665, 137, .11)])
        attack = surface(len(a), [(440, 121, 1), (1260, 420, .22)])
        place(2.25+.25*i, .56*a+pressure*(.41*body*np.exp(-t/.026)+
                                        (.25+.16*i)*attack*np.exp(-t/.006)))

    # Separate pocket throat, wire and stop. These times are sprite offsets,
    # not delays in the game. Each transient receives its own simulation time.
    t = np.arange(round(.106*RATE))/RATE
    bag = surface(len(t), [(336, 123, 1), (1070, 522, .31), (3300, 1100, .071)])
    bag *= np.exp(-t/.037)*(1-np.exp(-t/.0017))*(1+.19*np.sin(259*t))
    place(3, .31*bag+.85*take(8.1524, .106, 365535, high=1850))
    t = np.arange(round(.146*RATE))/RATE
    wire = take(8.58093, .146, 365535, high=3850)
    wire += .14*np.exp(-t/.033)*surface(len(t), [(810, 73, 1), (1460, 95, .54), (2830, 51, .24)])
    # A light settling bounce, followed by a granular run on parallel
    # steel wires. A separate tail is available for the mixer to fade.
    echo = np.zeros_like(wire)
    echo[2573:] = wire[:-2573]*.18
    place(3.106, wire+echo)
    place(3.253, take(8.7706, .123, 365535, high=2200))
    # A separate sliding band can disappear while a ball continues rolling.
    place(3.49, surface(12000, [(470, 218, 1), (1290, 510, .55), (3020, 1250, .17)]), True)
    roll = surface(24960, [(124, 37, 1), (269, 98, .68), (488, 152, .21), (910, 321, .086)])
    roll *= 1+.09*np.sin(np.arange(len(roll))*2*np.pi*4/len(roll))
    place(3.75, roll, True)
    t = np.arange(round(.225*RATE))/RATE
    race = surface(len(t), [(335, 105, .46), (718, 119, .7), (1210, 85, .4), (1850, 60, .19)])
    envelope = (.06+.22*np.exp(-t/.06))
    for at, gain in [(.012, .61), (.041, .36), (.083, .31), (.134, .18)]:
        envelope += gain*np.exp(-abs(t-at)/.005)
    place(4.27, race*envelope)
    sf.write(Path(__file__).parent/'studio/play/table.wav', bank, RATE, subtype='PCM_16')


if __name__ == '__main__':
    build(Path(sys.argv[1]))
