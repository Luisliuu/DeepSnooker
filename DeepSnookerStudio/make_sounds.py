"""Build the shared PCM effects offline from four CC0 recordings and synthesis.

Run with a directory of the numbered HQ previews (SOUND.md), NumPy and
SoundFile. No samples or code from a broadcast or another game are used.
"""
import argparse
import hashlib
from pathlib import Path

import numpy as np
import soundfile as sf

RATE = 48000
SLOT = RATE // 5
OUTPUT = Path(__file__).resolve().parents[1]/'DeepSnooker/room/play/table.wav'
INPUTS = {
    350918: '0ca4915150197e66dc8771d73743cc2ff2cc418a67882633bd1e590d1b1bd6ef',
    365535: 'f45badfa626dcbfd77c197e0947ede7992040442a3a72eafec8a8083c06bc18e',
    443066: '9b326ed2655986ba7fdf931c2a826ece51955c6f911c04ca6f9080df886a9fc6',
    443067: '106139699e12f482b845d7042b58136eac2e9ded85817caad3d62eeca36b9f1f',
}
# (source, onset, clean length). Stop before any neighbouring contact.
CUE = [(443066, 3.7635, .106), (350918, .21983, .038),
       (350918, 3.93293, .142), (350918, 7.09594, .137),
       (350918, 13.34648, .073), (350918, 9.80634, .145)]
BALL = [(350918, 3.75265, .099), (350918, 7.59942, .117),
        (350918, .41208, .123), (443066, 3.88592, .113),
        (350918, .26196, .121), (443067, 5.06846, .117)]


def build(root):
    rng = np.random.default_rng(42512)
    sources = {}
    for key, expected in INPUTS.items():
        path = root / f'{key}.mp3'
        if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
            raise ValueError(f'Recheck onset times for updated source {key}')
        x, rate = sf.read(path, always_2d=True)
        sources[key] = x.mean(axis=1), rate

    bank = np.zeros(8*RATE)
    t = np.arange(SLOT)/RATE

    def place(slot, data, energy):
        # Match the energy of alternate takes without raising their peaks
        # past the headroom reserved for simultaneous impacts.
        data = data.copy()
        data[:24] *= np.linspace(0, 1, 24)
        data[-960:] *= np.cos(np.linspace(0, np.pi/2, 960))**2
        scale = min(.88/np.max(abs(data)), energy/np.sqrt(data @ data))
        bank[slot*SLOT:slot*SLOT+len(data)] = scale*data

    def take(key, start, duration, low=95, high=14000):
        x, rate = sources[key]
        n = round(duration*RATE)
        pos = (start+t[:n])*rate
        i = pos.astype(int)
        a = x[i]+(x[i+1]-x[i])*(pos-i)
        # Rumble removal without shifting the onset. Zero-pad to prevent
        # energy from the attack wrapping into the end of the sample.
        f = np.fft.rfftfreq(2*n, 1/RATE)
        shape = (1-np.exp(-(f/low)**2))/(1+(f/high)**6)
        a = np.fft.irfft(np.fft.rfft(a, 2*n)*shape)[:n]
        fade = min(n//3, 1200)
        a[-fade:] *= np.cos(np.linspace(0, np.pi/2, fade))**2
        return np.pad(a/np.max(abs(a)), (0, SLOT-n))

    def noise(bands, n=SLOT, floor=100, drive=None):
        # Circular filtering avoids a reset transient in the cloth loops.
        f = np.fft.rfftfreq(n, 1/RATE)
        response = sum(amp*np.exp(-.5*((f-centre)/width)**2)
                       for centre, width, amp in bands)
        response *= 1-np.exp(-(f/floor)**4)
        if drive is None:
            drive = rng.normal(size=n)
        a = np.fft.irfft(np.fft.rfft(drive)*response, n=n)
        return a/np.std(a)

    # Leather compression, shaft and a small, dry chalk edge. Follow the
    # recorded transient rather than triggering a second ball click.
    for i, spec in enumerate(CUE):
        d = i//2
        a = take(*spec, high=6200+2800*d)*(.19+.81*np.exp(-t/.028))
        leather = noise([(560, 230, 1), (1330, 540, .41)])
        chalk = noise([(3100, 1350, 1), (6100, 1800, .23)])
        a += .12*leather*np.exp(-t/.006)+(.05+.04*d)*chalk*np.exp(-t/.0019)
        place(i, a, 4.3)
    for i, spec in enumerate(BALL):
        a = take(*spec, low=380, high=9400+2200*(i//2))
        # Clean off residual room sound, retain the fast phenolic attack.
        edge = noise([(3350, 880, 1), (6800, 1700, .37)])
        a *= .16+.84*np.exp(-t/.017)
        a += (.04+.035*(i//2))*edge*np.exp(-t/.0016)
        place(6+i, a, 2.35)

    def unit(x):
        return x/np.sqrt(x @ x)

    def echoes(x, arrivals):
        y = x.copy()
        for delay, gain in arrivals:
            n = round(delay*RATE)
            y[n:] += gain*x[:-n]
        return y

    # The rubber takes the initial load. The broad, rapidly damped body
    # dominates even a square hit. Keep the open-table clack out of it.
    cushions = [(350918, 7.9096, 340), (350918, 11.5298, 400),
                (443067, 5.2303, 465), (350918, 13.6473, 425)]
    for i, (key, at, cutoff) in enumerate(cushions):
        body = take(key, at, .149, low=108, high=cutoff)
        press = (.0032, .0022, .0014, .0009)[i]
        load = 1-np.exp(-t/press)
        rubber = noise([(174+19*i, 75, 1), (342+18*i, 92, .67)])
        face = noise([(490+95*i, 185, 1), (1140+115*i, 320, .38)])
        thud = unit(load*(body+.34*rubber)*np.exp(-t/(.014+.006*i)))
        slap = unit(load*face*np.exp(-t/(.011-.0015*i)))
        a = thud+(.15, .49, .68, .81)[i]*slap
        return_taps = [(.0137, -.15), (.0263, .12), (.044, .024+.036*i), (.062, .047*i)]
        place(12+i, echoes(a, return_taps), 4.3)

    brush = noise([(1040, 510, 1), (2900, 1200, .41)])
    place(16, brush*(1-np.exp(-t/.001))*np.exp(-t/.012), 4.0)
    slate = take(443066, 5.015, .109, high=1050)
    place(17, slate*np.exp(-t/.014)+.11*noise([(420, 245, 1)])*np.exp(-t/.005), 4.4)
    place(18, take(443066, 6.833, .155, high=1830)*np.exp(-t/.046), 5.0)

    # A direct pot has a short, hollow pressure pulse at the pocket back.
    # Stroke energy controls the mix of these two end points in sound.js.
    # Use broad modes and unequal reflections, not a sustained tuned note.
    for middle, spec in enumerate([(365535, 8.1516, .103), (443066, 4.5349, .108)]):
        pitch = 626+62*middle
        load = np.maximum(0, t-.012)
        net = noise([(670, 240, 1), (1730, 640, .29)], floor=270)
        pulls = sum(np.exp(-abs(load-s*(1-.15*middle))/.006) for s in [.012, .031, .069])
        net *= (1-np.exp(-load/.006))*np.exp(-load/.041)*(.4+pulls)
        leather = take(*spec, low=275, high=1270)*np.exp(-t/.028)
        catch = noise([(pitch, 142, 1), (1130, 345, .26)], floor=285)
        catch *= (1-np.exp(-t/.0017))*np.exp(-t/.022)
        soft = unit(catch)+.48*unit(leather)+.37*unit(net)
        place(19+2*middle, soft, 4.6)

        # Fast compression excites the throat first, then the broader rim
        # and the net. Most energy leaves in the first 25–35 milliseconds.
        body = noise([(pitch, 94, 1), (pitch+205, 102, .59)], floor=380)
        air = noise([(410, 84, 1)], floor=270)
        edge = noise([(1390, 304, 1), (2020, 430, .46), (2980, 550, .11)], floor=1010)
        pulse = np.sin(2*np.pi*(pitch*t+.17*(1-np.exp(-t/.002))))
        direct = (1-np.exp(-t/.00036))*np.exp(-t/.018)
        pop = unit((.68*body+1.08*pulse)*direct)
        pop += (.56-.04*middle)*unit(air*direct)+(.44+.15*middle)*unit(edge*np.exp(-t/.006))
        pop = echoes(pop, [(.0046, -.27), (.0113, .31), (.0217, .34), (.0348, -.25), (.051, .15)])
        release = load*np.exp(-load/.022)*(.64*body+.40*air+.27*edge)
        place(20+2*middle, unit(pop)+.19*unit(net)+.23*unit(release), 8.3)

    # A single 400 ms wire slot includes settling and rolling on the track.
    # Stop / stack are separate events driven by the return simulation.
    tw = np.arange(2*SLOT)/RATE
    wire = np.pad(take(365535, 8.5809, .14, high=2720), (0, SLOT))
    metal = noise([(730, 135, 1), (1440, 145, .40), (2710, 180, .21)], len(tw))
    wire += .11*metal*np.exp(-tw/.028)
    race = noise([(398, 135, .54), (931, 177, .71), (1760, 104, .26)], len(tw))
    run = .027*np.exp(-tw/.17)
    for at, gain in [(.083, .069), (.129, .057), (.193, .041), (.282, .023)]:
        run += gain*np.exp(-abs(tw-at)/.008)
    place(23, wire+race*run, 4.6)
    place(25, take(443066, 4.3907, .043, high=1620)+.13*slate*np.exp(-t/.022), 3.4)
    place(26, take(350918, 7.59942, .105, low=240, high=3840)
          +.12*slate*np.exp(-t/.016), 2.7)

    # No pitched bed resonance. A quiet soft nap, finely varying fibres
    # and a brighter slip layer have independent circular envelopes.
    def cloth(n, bands, floor, density):
        # A small random subset of fibres carries the load at each instant.
        # Sparser impulses in the rolling layer break up steady noise.
        drive = rng.normal(size=n)*(rng.random(n)<density)
        nap = noise(bands, n, floor, drive)
        texture = noise([(12, 7, 1), (49, 32, .22)], n, floor=3)
        nap *= np.clip(1+.18*texture, .44, 1.62)
        return .85*nap/np.max(abs(nap))

    bank[27*SLOT:36*SLOT] = cloth(9*SLOT, [(605, 274, 1), (1080, 460, .42),
                                           (1880, 670, .11)], 343, .16)
    bank[36*SLOT:] = cloth(4*SLOT, [(852, 360, 1), (1600, 720, .46),
                                    (3160, 1230, .13)], 435, .31)
    return bank


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('root', type=Path)
    cli.add_argument('--out', type=Path, default=OUTPUT)
    cli.add_argument('--check', action='store_true', help='verify PCM without writing files')
    args = cli.parse_args()
    samples = build(args.root)
    if args.check:
        current, rate = sf.read(args.out)
        if rate != RATE or samples.shape != current.shape or np.max(abs(samples-current)) > 1/32768:
            raise SystemExit('Unexpected table bank')
        print('Verified', args.out)
    else:
        sf.write(args.out, samples, RATE, subtype='PCM_16')
