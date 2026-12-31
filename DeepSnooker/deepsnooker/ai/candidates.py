"""Possible lies, pre-shot elections and proposed strokes."""
from dataclasses import dataclass
from deepsnooker.rules.state import CX, VALUES, legal
from deepsnooker.rules.referee import decide
from deepsnooker.common.stroke import Stroke


@dataclass
class Lie:
    state: dict
    decisions: list

    def apply(self,decision,**params):
        command = dict(decision=decision,**params)
        return Lie(decide(self.state,**command),self.decisions+[command])


@dataclass
class Candidate:
    lie: Lie
    stroke: Stroke
    target: str
    via: str
    value: float = 0.
    pocket: str | None = None
    prior: float | None = None


def _positions(lie):
    yield lie
    s = lie.state
    if not s['in_hand'] or s['miss_count']:
        return
    for x,y in ((-.22,.62),(.22,.62),(-.12,.70),(.12,.70),(0.,.49),(-.14,.54),(.14,.54)):
        point = [CX+x,y]
        if s['balls']['cue']!=point:
            try:
                yield lie.apply('place',position=point)
            except ValueError:
                continue


def _lies(lie):
    """A target choice applies before the stroke, also on noisy misses."""
    for pos in _positions(lie):
        s = pos.state
        if s['nomination'] or s.get('play_original'):
            yield pos
            continue
        if s['on']!='color':
            yield pos.apply('nominate',ball='original') if s['free_ball'] else pos
        if s['free_ball'] or s['on']=='color':
            for k in VALUES:
                if k in s['balls'] and (s['on']=='color' or not legal(k,s['on'])):
                    yield pos.apply('nominate',ball=k)


def _targets(s):
    return [k for k in s['balls'] if legal(k,s['nomination'] or s['on'])]


def _round_robin(streams):
    live = [iter(stream) for stream in streams]
    while live:
        for stream in live[:]:
            item = next(stream,None)
            if item is None:
                live.remove(stream)
            else:
                yield item
