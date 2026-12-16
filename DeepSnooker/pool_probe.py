"""Time a single repeatable stroke, then sample its continuous trajectory."""
import argparse, json, math, statistics, time
from pathlib import Path
from geometry import candidates, R, validate
from physics import Simulator, final_state, trace_data, outcome

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('scene',nargs='?',default='examples/straight.json')
    ap.add_argument('--speed',type=float,default=1.3,help='cue stick m/s')
    ap.add_argument('--azimuth',type=float,default=None,help='deg, +x toward +y')
    ap.add_argument('--elevation',type=float,default=0)
    ap.add_argument('--left',type=float,default=0)
    ap.add_argument('--top',type=float,default=0)
    ap.add_argument('--repeat',type=int,default=30)
    ap.add_argument('--out',default='results/probe.json')
    args=ap.parse_args()
    if not (0<args.speed<=10 and 0<=args.elevation<=80 and
            args.left**2+args.top**2<=.75**2 and 1<=args.repeat<=10000):
        ap.error('out of demo range')
    s=json.loads(Path(args.scene).read_text(encoding='utf-8-sig'))
    validate(s)
    az=args.azimuth
    route=None
    if az is None:
        shots=candidates(s)
        if not shots: ap.error('No direct candidate. Give --azimuth explicitly.')
        route=shots[0]
        az=route['azimuth_deg']
    if not math.isfinite(az): ap.error('invalid direction')
    simulator=Simulator(s)
    def run(trace=False):
        return simulator.simulate(az,args.speed,elevation=args.elevation,
                                  left=args.left,top=args.top,trace=trace)
    start=time.perf_counter()
    first=run()
    cold=time.perf_counter()-start
    reference=final_state(first)
    times=[]
    for _ in range(args.repeat):
        start=time.perf_counter()
        shot=run()
        times.append((time.perf_counter()-start)*1000)
        if reference!=final_state(shot): raise RuntimeError('Non-repeatable end state')
    trace=trace_data(run(True))
    if trace['final']!=reference: raise RuntimeError('Trace changed the final state')
    result=dict(version=simulator.version,preset_R=simulator.preset_radius,configured_R=R,
            scene=s,arguments=vars(args),route=route,
            azimuth_deg=az%360,cold_seconds_excluding_import=cold,
            warm_ms_median=statistics.median(times),
            warm_ms_p95=sorted(times)[math.ceil(len(times)*.95)-1],
            outcome=outcome(trace['events'],reference,route),**trace)
    dest=Path(args.out)
    dest.parent.mkdir(exist_ok=True,parents=True)
    dest.write_text(json.dumps(result,indent=2,allow_nan=False),encoding='utf8')
    print(dest, result['warm_ms_median'],result['warm_ms_p95'])
if __name__=='__main__': main()
