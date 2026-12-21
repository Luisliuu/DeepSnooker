"""Render the three original instrumental scores. Offline only.
Requires NumPy, SciPy, SoundFile 0.13+ with MP3 encoding.
No input samples, sound fonts, network requests or playback-time synthesis.
"""
from pathlib import Path
import numpy as np
from scipy.signal import sosfilt, butter, oaconvolve
import soundfile as sf

SR = 32000
ROOT = Path(__file__).parent/'studio'/'play'
TAU = 2*np.pi
# Bass and four-note voicings, in MIDI semitones.
CHORDS = dict(
    Dm=(38,53,60,64,69), G=(31,53,59,64,69), C=(36,52,59,62,67),
    A7=(33,55,61,65,70), F=(29,52,57,60,67), Em=(40,55,59,62,66),
    Am=(33,55,60,64,71), Bb=(34,53,57,62,65), Bm=(35,53,57,62,65),
    E7=(40,56,62,65,71), Eb=(39,55,58,62,65), Ab=(32,55,60,63,70),
    Cm=(36,51,58,62,67), Gm=(31,53,58,62,69), Db=(37,53,56,60,63),
    Fm=(29,51,56,60,67), Gb=(30,53,58,61,68), Bbs=(34,53,56,60,63),
    D=(38,54,57,61,64), A=(33,52,56,61,64), B=(35,54,57,62,66),
    G9=(31,54,57,59,62), Es=(40,52,57,59,62), Fs=(30,52,58,61,65),
)
# The top voice answers in two-bar phrases. "-" leaves the phrase breathing.
SCORES = [
    ('afterhours', 84, 4,
     'Dm G C A7 Dm G C C Dm G C Am Bm E7 Am A7 F Em Dm G Em A7 Dm G Dm G C A7 Dm G C C',
     [(76,77,81,79,76), (74,71,69,67), (72,74,76,79,77), (76,74,71),
      (69,72,77,76), (74,71,69,68), (69,72,76,79,83), (79,76,73),
      (81,79,76,72,69), (67,69,71,74), (76,79,81,84), (82,81,76,74),
      (76,77,81,84,83), (79,76,73), (74,77,76,71), (72,67,72)]),
    ('rainlight', 67, 3,
     'D A B G9 D A G9 G9 B A G9 D B A Es A G9 A B D G9 D Es Fs B G9 D A G9 A D D',
     [(69,74,76,73), (71,69,66), (69,74,78,76), (74,71),
      (71,73,78), (76,74,69,66), (69,73,74,76), (71,69),
      (67,71,76,78), (78,74,73,69), (71,74,78), (76,71,70),
      (71,73,74,71), (69,74,76,73), (71,69,64), (66,62)]),
    ('frame-three', 93, 4,
     'Fm Gm Ab Cm Fm Gm Ab Bbs Eb Gm Cm Ab Fm Gm Ab Bbs Db Cm Bbs Ab Db Cm Fm Gm Fm Gm Ab Cm Db Bbs Eb Eb',
     [(72,75,79,77,74), (75,72,70), (68,72,75,79), (82,80,77,75),
      (79,77,75,74), (72,70,68), (72,75,77,79), (80,77,75),
      (77,80,84,82,79), (77,75,72,70), (68,72,75), (77,75,74),
      (72,75,79,77,74), (75,72,70), (68,72,75,77), (75,70,67)]),
]


def filter_audio(y, cutoff, mode='lowpass'):
    return sosfilt(butter(2, cutoff, fs=SR, btype=mode, output='sos'), y)


def compose(style, score):
    title, bpm, meter, progression, lines = score
    bars = progression.split()
    beat = 60/bpm
    n = round((len(bars)*meter*beat+3)*SR)
    mix = np.zeros((n, 2))
    rng = np.random.default_rng(801+style)
    rand = rng.uniform

    def play(at, note, hold, gain, kind, pan=0):
        start = round((.10+at*beat+rand(-.010,.010))*SR)
        sustain = hold*beat
        release = dict(piano=.57, bass=.095, guitar=.24, pad=1., tine=.39).get(kind,.11)
        t = np.arange(round(SR*(sustain+release*4)))/SR
        f = 440*2**((note-69+rand(-.017,.017))/12)
        phase = TAU*f*t
        attack = .0028
        if kind == 'bass':
            phase += .35*(1-np.exp(-t/.013))
            y = sum(np.sin(phase*i)*v*np.exp(-(1.1+.85*i)*t)
                    for i,v in enumerate([1,.74,.34,.39,.15,.08,.042],1))
            y += .095*rng.normal(size=len(t))*np.exp(-105*t)
            y = filter_audio(y, 890)
        elif kind == 'pad':
            attack = .41
            y = sum(np.sin(phase*detune+rand(0,6.28)) for detune in [1.002,.997,2.001,1])*.24
            y *= .88+.12*np.sin(4*t)
        elif kind in ('tine','guitar'):
            pluck = kind=='guitar'
            b = (1.28 if pluck else .71)*np.exp(-t*(8 if pluck else 3.3))
            y = np.sin(phase+b*np.sin(phase*(1.998 if pluck else 1.003)))
            y += .26*np.sin(phase*2.002)*np.exp(-t*3)
            y += .095*np.sin(phase*(3.003 if pluck else 5.963))*np.exp(-t*9)
            y *= np.exp(-t*(2.25 if pluck else 1.27))
            y *= .92+.08*np.sin(32*t)
        elif kind=='piano':
            y = 0.
            for k,a in enumerate([1,.53,.28,.22,.15,.048,.078,.059,.022,.016,.013],1):
                angle = phase*k*(1+.000086*k*k)
                y += a*(np.sin(angle)+.42*np.sin(angle*1.0017))*np.exp(-t*(.52+.36*k)*np.sqrt(f/370))
            y += .38*filter_audio(rng.normal(size=len(t)), 1630)*np.exp(-t*74)
            y = filter_audio(y, 1900+f)
        elif kind=='kick':
            y = np.sin(phase+6.8*(1-np.exp(-t*51)))*np.exp(-t*14)
        else:
            noise = rng.normal(size=len(t))
            attack = .00079
            if kind=='brush':
                attack = .074
                y = filter_audio(noise,[1750,7400],'bandpass')*np.exp(-t*5.5)
            elif kind=='rim':
                y = .47*np.sin(phase)*np.exp(-t*34)+filter_audio(noise,4700)*np.exp(-t*32)
            else:
                y = filter_audio(noise,6480,'highpass')*np.exp(-t*51)
        y *= (1.-np.exp(-t/attack))*np.exp(-np.maximum(t-sustain,0)/release)
        y *= gain*rand(.87,1.09)
        z = mix[start:start+len(t)]
        z += y[:len(z),None]*np.sqrt([(1-pan)/2,(1+pan)/2])

    for bar, name in enumerate(bars):
        base,*voicing = CHORDS[name]
        pos = bar*meter
        last = bar==len(bars)-1
        quiet = bar<4 or bar>=30 or 16<=bar<18
        if style==1:
            play(pos,base,2.76,.49,'piano',-.16)
            for j,k in enumerate([0,2,3,1,2,3]):
                if last and j>2:
                    break
                play(pos+j*.5,voicing[k],2.4,.14 if j%3 else .21,'piano',rand(-.25,.22))
            if 6<=bar<=28:
                for k in (1,3):
                    play(pos,voicing[k]-12,3,.17,'pad',-.44 if k==1 else .44)
        else:
            jazz = style==0
            swing = .60 if jazz else .538
            chord = [(0,2.7)] if quiet else (
                [(0,1.48),(2+swing,.52)] if bar%2==0 else [(swing,.96),(2,.78),(3+swing,.3)])
            for off,length in chord:
                for i,v in enumerate(voicing):
                    play(pos+off+i*.012,v,length,.152 if off<1 else .099,'tine',-.25+.1*i)
            play(pos,base,1.93,.66,'bass',-.06)
            if not last:
                play(pos+2,base+(7 if bar%4!=3 else 12),1.06,.47,'bass',-.06)
                if bar%2:
                    play(pos+3+swing,CHORDS[bars[bar+1]][0]-1,.27,.31,'bass',-.06)
            if not quiet:
                for j in range(4):
                    play(pos+j,0,.22,.087 if j%2 else .058,'hat',.37)
                    if j%2 or not jazz:
                        play(pos+j+swing,0,.12,.048,'hat',.31)
                for j in [1,3]:
                    play(pos+j+.024,57,.29,.092 if jazz else .154,'rim',-.21)
                    play(pos+j-.32,0,.53,.115,'brush',-.32)
                for j in ([0,2] if jazz else [0,1+swing,2+swing]):
                    play(pos+j,33,.4,.21 if jazz else .39,'kick')
        if bar%2==0:
            phrase = lines[bar//2]
            rhythm = ([.5,1.5,2.5,3,4.5] if style==1 else
                      ([.6,1,2.6,4,5.6] if style==0 else [.5,1.5,2.75,4.5,5.5]))
            melody = ['tine','piano','guitar'][style]
            for i,v in enumerate(phrase):
                hold = (rhythm[i+1]-rhythm[i])*.81 if i<len(phrase)-1 else 1.85
                play(pos+rhythm[i],v,hold,.30 if style==1 else .365,melody,.13)

    for side in [0,1]:
        t = np.arange(SR*2)/SR
        ir = filter_audio(rng.normal(size=len(t)),4200)*np.exp(-t*(3.9 if style==1 else 6.2))
        ir[:round(.022*SR)]=0
        ir *= (.31 if style==1 else .18)/np.linalg.norm(ir)
        mix[:,side] += oaconvolve(mix[:,side],ir)[:n]
        mix[:,side] = filter_audio(mix[:,side],36,'highpass')
    mix = np.tanh(mix*.94)
    mix *= min(.91/np.max(abs(mix)),.106/np.std(mix))
    mix[-SR*3:] *= np.linspace(1,0,SR*3)[:,None]
    sf.write(ROOT/(title+'.mp3'),mix, SR, compression_level=.55, bitrate_mode='VARIABLE')
    print(title,round(n/SR,1),round(20*np.log10(np.std(mix)),1))


if __name__ == '__main__':
    for index, song in enumerate(SCORES):
        compose(index, song)
