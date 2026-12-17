"""Offline shot workbench using only synthetic inputs or numeric reference rows."""
import csv
from datetime import datetime
from pathlib import Path

import numpy as np

from sp_engine import trace
from sp_lab import RADIUS, launch
from sp_lab_eval import curve

ROOT = Path(__file__).resolve().parent
INK = '#142b32'
DIM = '#537076'
PAPER = '#f3f5ef'
CLOTH = '#07564c'
WHITE = '#fffcee'
GOLD = '#ffd58b'
CORAL = '#ff7261'
LABELS = ('力度 q', '左塞 / mm', '高杆 / mm', '方位 / °', '仰角 / °',
          '额外偏角 / °', '白球 X / m', '白球 Y / m', '红球 X / m', '红球 Y / m')
KEYS = ('field_minus_328','left_mm','up_mm','azimuth_deg','elevation_deg',
        None,'cue_x_m','cue_y_m','red1_x_m','red1_y_m')
STOP = {'boundary':'到达库边', 'timeout':'到达时间上限', 'rest':'已静止', 'potted':'母球落袋',
        'airborne_rail':'空中触库，停止计算', 'pocket_zone':'进入袋口区域，停止计算',
        'compound_contact':'同帧复合接触，停止计算',
        'second_contact':'即将二次相撞', 'airborne_contact':'超出近台碰撞范围'}


def presets():
    samples = {'自由试算   ·   右切球':(1.2, 2., -2., 90., 1.5, 0., 0., -.25, .02, .05)}
    references = {}
    for file in ('middle_samples.csv','pocket_samples.csv','rail_samples.csv'):
        rail_file = ROOT/'docs'/file
        if not rail_file.exists():
            continue
        with rail_file.open(encoding='utf-8-sig',newline='') as stream:
            for r in csv.DictReader(stream):
                label = {'middle':'中袋','corner':'角袋','straight':'直库','oblique':'斜碰库',
                         'jaw':'袋角','slow':'慢滚','lining':'袋口内侧'}.get(r.get('family'),'碰库')
                r['series'] = 'lab_v4' if file=='middle_samples.csv' else 'lab_v3'
                label += {'holdout':'验收','diagnostic':'诊断'}.get(r['split'],'实验')
                name = f"{label}   ·   {r['name'].split('.')[0]} / {r['position']}"
                samples[name] = tuple(float(r[k]) if k else 0. for k in KEYS[:8])
                references[name] = r
    file = ROOT/'docs'/'lab_samples.csv'
    if file.exists():
        with file.open(encoding='utf-8-sig',newline='') as stream:
            for r in csv.DictReader(stream):
                label = '验收' if r['split']=='holdout' else '实验'
                name = f"{label}   ·   {r['name'].split('.')[0]} / {r['position']}"
                samples[name] = tuple(float(r[k]) if k else 0. for k in KEYS)
                references[name] = r
    return samples, references


def predict(values):
    drive, left, up, aim, elevation, delta, x0, y0, *red = values
    from sp_engine import recorded_trace
    return recorded_trace((x0,y0),drive,left,up,aim,elevation,red=red or None,
                 deflection_deg=delta,extended_tip=True,duration_ms=3000 if red else 20000,weave=True)


class Lab:
    def __init__(self, root):
        # Keep numerical presets and plotting helpers usable without the desktop toolkit.
        import tkinter as tk
        from tkinter import ttk
        self.root = root
        root.title('DeepSnooker  ·  轨迹试验台')
        root.geometry('1100x710')
        root.minsize(910,640)
        root.configure(bg=PAPER)
        root.option_add('*Font', ('Microsoft YaHei UI',10))
        self.result = None
        self.observed = None
        self.timer = None
        self.samples, self.references = presets()
        panel = tk.Frame(root,bg=PAPER,padx=20,pady=16)
        panel.pack(side='left',fill='y')
        def label(text, size=10, color=INK, weight='normal'):
            return tk.Label(panel,text=text,background=PAPER,fg=color,
                            font=('Microsoft YaHei UI',size,weight),anchor='w')
        label('DEEPSNOOKER    /    LAB  04',9,DIM,'bold').pack(fill='x')
        label('轨迹试验台',18,INK,'bold').pack(fill='x',pady=(2,11))
        self.preset = ttk.Combobox(panel,values=list(self.samples),width=24,state='readonly')
        self.preset.pack(fill='x')
        self.preset.current(next((i for i,n in enumerate(self.samples) if n.endswith('73 / 2')),0))
        self.preset.bind('<<ComboboxSelected>>', self.load)
        form = tk.Frame(panel,bg=PAPER)
        form.pack(fill='x',pady=10)
        self.inputs = []
        for i, name in enumerate(LABELS):
            tk.Label(form,text=name,bg=PAPER,fg=INK).grid(row=i,column=0,sticky='w',pady=3)
            entry = ttk.Entry(form,width=19,justify='right')
            entry.grid(row=i,column=1,sticky='e',padx=(12,0))
            entry.bind('<Return>',self.run)
            self.inputs.append(entry)
        form.columnconfigure(1,weight=1)
        label('左、高取正值，红球两栏留空为单球',9,DIM).pack(fill='x')
        label('台心为原点，方位从 +X 逆时针量',9,DIM).pack(fill='x')
        tk.Button(panel,text='计算轨迹    ↵',command=self.run,bg=CLOTH,fg=WHITE,
                  relief='flat',pady=6).pack(fill='x',pady=(12,5))
        self.export = ttk.Button(panel,text='导出本次轨迹 CSV',command=self.save)
        self.export.pack(fill='x')
        self.note = label('',9,DIM)
        self.note.configure(wraplength=245,justify='left')
        self.note.pack(fill='x',pady=6)
        body = tk.Frame(root,bg=INK,padx=18,pady=16)
        body.pack(side='right',fill='both',expand=True)
        self.metrics = tk.Label(body,bg=INK,fg=GOLD,anchor='w',
                                font=('Microsoft YaHei UI',12,'bold'))
        self.metrics.pack(fill='x',pady=(0,11))
        self.plot = tk.Canvas(body,bg=CLOTH,highlightthickness=0)
        self.plot.pack(fill='both',expand=True)
        self.plot.bind('<Configure>',self.draw)
        self.status = tk.Label(body,bg=INK,fg=WHITE,anchor='w')
        self.status.pack(fill='x',pady=9)
        controls = tk.Frame(body,bg=INK)
        controls.pack(fill='x')
        self.play = ttk.Button(controls,text='慢放',command=self.toggle,width=7)
        self.play.pack(side='left')
        ttk.Button(controls,text='下一事件',command=lambda:self.seek(True),width=8).pack(side='left',padx=7)
        self.clock = tk.Scale(controls,from_=0,to=1800,resolution=1,showvalue=False,
                              orient='horizontal',highlightthickness=0,bg=INK,troughcolor=DIM,
                              activebackground=GOLD,command=self.draw)
        self.clock.pack(side='left',fill='x',expand=True)
        self.load()

    def load(self, *_):
        for entry in self.inputs:
            entry.delete(0,'end')
        self.original = self.samples[self.preset.get()]
        self.displayed = [f'{x:.8f}'.rstrip('0').rstrip('.') for x in self.original]
        for entry, text in zip(self.inputs,self.displayed):
            entry.insert(0,text)
        self.run()

    def run(self, *_):
        self.stop()
        try:
            fields = [entry.get().strip() for entry in self.inputs]
            if fields[-2:]==['','']:
                fields = fields[:-2]
            if not all(fields):
                raise ValueError('请填全参数，单球时红球 X、Y 均留空。')
            # Keep exact preset inputs for untouched fields, even near a slip threshold.
            self.args = tuple(self.original[i] if i < len(self.displayed) and s==self.displayed[i]
                              else float(s) for i,s in enumerate(fields))
            self.result = predict(self.args)
        except ValueError as error:
            self.note.config(text=str(error),fg='#a73028')
            self.result = None
            self.plot.delete('all')
            self.metrics.config(text='请检查输入值')
            self.status.config(text='')
            self.export.config(state='disabled')
            return
        self.export.config(state='normal')
        banks = self.result.banks
        pots = self.result.pots
        self.note.config(text=f'预测碰库 {len(banks)} 次，落袋 {len(pots)} 颗，飞出 {len(self.result.outs)} 颗。\n金线为库面切向，圆环为入袋位置。',fg=DIM)
        self.clock.config(to=len(self.result.path)-1)
        event = self.result.event
        name = self.preset.get()
        same = name in self.references and len(self.args)==len(self.samples[name]) and np.allclose(
            self.args,self.samples[name],rtol=1e-10,atol=1e-12)
        text = '在本次模拟时段内未计算到碰撞'
        if banks:
            text = f"首库   {banks[0]['time_ms']:.2f} ms       碰库   {len(banks)} 次"
            if len(self.args)==8:
                v = launch(*self.args[:5],deflection_deg=self.args[5],extended_tip=True)['velocity']
                start = self.result.path[:banks[0]['tick'],0]
                d = curve(start[:,:2],v).get('swerve_550_mm')
                if d is not None:
                    text += f'       550 mm 处横移   {d:+.2f} mm'
                text += f'       最高   {start[:,2].max()*1000:.2f} mm'
                if same and self.references[name].get('after_500ms_x'):
                    r = self.references[name]
                    i = int(r['tick'])+500
                    if i < len(self.result.path):
                        target = [float(r['after_500ms_'+k]) for k in 'xyz']
                        error = 1000*np.linalg.norm(self.result.path[i,0,:3]-target)
                        self.note.config(text=f"实测横移 {float(r['swerve_550_mm']):+.2f} mm\n首库后 500 ms 位置误差 {error:.3f} mm")
        if event:
            text = (f"首次接触   {event['time_ms']:.2f} ms       切角   {event['cut_deg']:+.2f}°"
                    f"       投掷角   {event['throw_deg']:+.3f}°")
            if same:
                r = self.references[name]
                i = int(r['tick'])+500
                if i < len(self.result.path):
                    target = np.array([[float(r[f'{b}_500ms_{k}']) for k in 'xy'] for b in ('cue','red')])
                    white,red = 1000*np.linalg.norm(self.result.path[i,:,:2]-target,axis=1)
                    self.note.config(text=f'实测碰后 500 ms 的位置误差\n白球 {white:.3f} mm   红球 {red:.3f} mm')
        if pots:
            pot = pots[0]
            ball = '母球' if pot['ball']=='cue' else '红球'
            text = f"{ball}落袋  {pot['pocket']}    {pot['tick']} ms       碰库   {len(banks)} 次"
        self.observed = None
        self.actual_z = None
        if same and 'pot' in self.references[name]:
            r = self.references[name]
            actual = '落袋' if int(r['pot']) else '留台'
            outcome = '飞出' if self.result.outs else '落袋' if pots else ('留台' if self.result.stop=='rest' else '未定')
            self.note.config(text=f"实测  {actual}    碰库 {r['banks']} 次\n预测  {outcome}    碰库 {len(banks)} 次")
            track = ROOT/'runs'/r['series']/'tracks'/(r['motion_id']+'.npz')
            if track.is_file():
                try:
                    with np.load(track) as archive:
                        end = int(r['depth'])+1 if r['depth'] else int(r['frames'])
                        self.observed = archive['pose'][:end,0,:2]
                        self.actual_z = archive['pose'][:end,0,2]
                except (OSError,ValueError,KeyError):
                    self.note.config(text='实测轨迹无法加载，当前仅显示模拟路径。')
        self.metrics.config(text=text)
        self.seek()
        self.draw()

    def draw(self, *_):
        if not self.result:
            return
        p = self.plot
        width, height = p.winfo_width(), p.winfo_height()
        if min(width,height) < 100:
            return
        p.delete('all')
        path = self.result.path
        i = min(self.clock.get(),len(path)-1)
        points = path[:,:,:2]
        lo, hi = points.min(axis=(0,1)), points.max(axis=(0,1))
        if self.observed is not None:
            lo = np.minimum(lo,self.observed.min(axis=0))
            hi = np.maximum(hi,self.observed.max(axis=0))
        scale = min((width-64)/(hi[0]-lo[0]+.15),(height-80)/(hi[1]-lo[1]+.15))
        xy = (points-(lo+hi)/2)*[scale,-scale]+[width/2,height/2]
        radius = max(4,RADIUS*scale)
        if self.observed is not None:
            ref = (self.observed-(lo+hi)/2)*[scale,-scale]+[width/2,height/2]
            p.create_line(*ref[::4].ravel(),*ref[-1],fill='#55bdb8',width=4)
            x,y = ref[min(i,len(ref)-1)]
            p.create_oval(x-radius-3,y-radius-3,x+radius+3,y+radius+3,outline='#84e7e0',width=2)
            p.create_text(width-20,21,text='青色为实测',anchor='e',fill='#84e7e0')
        if path.shape[1]==1 and self.result.banks:
            h = np.radians(self.args[3]+self.args[5])
            direction = np.array([np.cos(h),-np.sin(h)])
            origin = xy[0,0]
            end = xy[self.result.banks[0]['tick'],0]
            line = origin+direction*((end-origin)@direction)
            p.create_line(*origin,*line,fill='#72ab96',dash=(4,6),width=1)
        for bank in self.result.banks:
            x,y = (np.array(bank['point_m'])-(lo+hi)/2)*[scale,-scale]+[width/2,height/2]
            nx,ny = bank['normal']
            ex,ey = x+radius*nx,y-radius*ny
            length = 24 if bank['surface']!='straight' else 35
            dx,dy = length*ny,length*nx
            p.create_line(ex-dx,ey-dy,ex+dx,ey+dy,fill=GOLD,width=4)
        removed = set()
        for event in self.result.outs:
            if i>=event['tick']:
                removed.add(int(event['ball']=='red'))
        for pot in self.result.pots:
            j = int(pot['ball']=='red')
            x,y = xy[pot['tick'],j]
            p.create_oval(x-radius,y-radius,x+radius,y+radius,fill=INK,outline=GOLD,width=2)
            if i>=pot['tick']:
                removed.add(j)
        for j in range(path.shape[1]):
            x,y = xy[0,j]
            p.create_oval(x-radius,y-radius,x+radius,y+radius,outline='#8cb6a9',dash=(3,4))
        for j,color in enumerate((WHITE,CORAL)[:path.shape[1]]):
            route = xy[:,j]
            if i < len(path)-1:
                p.create_line(*route[i::4].ravel(),*route[-1],fill=color,dash=(5,5),width=2)
            if i:
                p.create_line(*route[:i:4].ravel(),*route[i],fill=color,width=2)
            if j in removed:
                continue
            x,y = route[i]
            p.create_oval(x-radius+2,y-radius+3,x+radius+2,y+radius+3,fill='#093d38',outline='')
            p.create_oval(x-radius,y-radius,x+radius,y+radius,fill=color,outline='#162e29')
            p.create_oval(x-.5*radius,y-.6*radius,x-.1*radius,y-.2*radius,fill='white',outline='')
        mm = next((m for m in (10,20,50,100,200,500) if m*scale/1000 >= 45),1000)
        p.create_line(22,height-22,22+mm*scale/1000,height-22,fill=GOLD,width=2)
        p.create_text(22,height-37,text=f'{mm} mm',anchor='w',fill=GOLD)
        p.create_text(20,21,anchor='w',text='俯视局部    /    实线为已走路径    ·    虚线为后续路径',fill=WHITE)
        p.create_text(width-20,height-22,text='飞出台面' if self.result.outs else STOP[self.result.stop],anchor='e',fill=WHITE)
        vc,*vr = np.linalg.norm(path[i,:,3:5],axis=1)
        x,y,z = path[i,0,:3]*1000
        status = f'{i:>4} / {len(path)-1} ms      母球 {vc:.3f} m/s      XYZ ({x:.2f}, {y:.2f}, {z:.3f}) mm'
        if self.observed is not None and i<len(self.observed):
            error = 1000*np.linalg.norm(path[i,0,:2]-self.observed[i])
            status += f'      平面误差 {error:.2f} mm'
        if self.result.pots and self.result.pots[0]['ball']=='cue':
            self.depth_plot(i,width,path[:,0,2])
        self.status.config(text=status+(f'      红球 {vr[0]:.3f} m/s' if vr else ''))

    def depth_plot(self,i,width,z):
        """Compare absolute replay time. Do not align the two depth crossings."""
        p = self.plot
        end = self.result.pots[0]['tick']
        observed = self.actual_z
        if observed is not None and np.any(observed<=-RADIUS):
            end = max(end,len(observed)-1)
        start = max(0,end-320)
        left,right = width-246,width-27
        def at(t):
            return left+(right-left)*(t-start)/max(1,end-start)
        p.create_rectangle(left-12,43,right+10,161,fill=INK,outline='#46726e')
        p.create_text(left,59,anchor='w',fill=WHITE,text='母球下沉   /   0 到 26.19 mm')
        for y in (77,133):
            p.create_line(left,y,right,y,fill=DIM,dash=(3,3))
        for data,color,weight in ((observed,'#55bdb8',4),(z,GOLD,2)):
            if data is None:
                continue
            t = np.arange(start,min(end+1,len(data)))
            if len(t)>1:
                line = np.c_[at(t),77+56*np.clip(-data[t]/RADIUS,0,1)]
                p.create_line(*line.ravel(),fill=color,width=weight)
        if start<=i<=end:
            p.create_line(at(i),72,at(i),137,fill=WHITE)
        p.create_text(left,147,text=f'{start} ms',anchor='w',fill=WHITE)
        p.create_text(right,147,text=f'{end} ms',anchor='e',fill=WHITE)

    def seek(self, advance=False):
        self.stop()
        if self.result:
            events = self.result.banks+self.result.contacts+self.result.pots+self.result.outs
            drop = np.flatnonzero(self.result.path[:,0,2] < -1.e-6)
            if len(drop):
                events.append(dict(tick=int(drop[0])))
            start = self.clock.get() if advance else -1
            self.clock.set(min((e['tick'] for e in events if e['tick']>start),default=0))

    def stop(self):
        if self.timer:
            self.root.after_cancel(self.timer)
        self.timer = None
        self.play.config(text='慢放')

    def toggle(self):
        if not self.result:
            return
        if self.timer:
            self.stop()
        else:
            self.clock.set(0)
            self.play.config(text='暂停')
            self.advance()

    def advance(self):
        i = self.clock.get()
        if i >= len(self.result.path)-1:
            self.stop()
            return
        self.clock.set(i+8)
        self.timer = self.root.after(24,self.advance)

    def save(self):
        self.run()
        if self.result:
            folder = ROOT/'runs'
            folder.mkdir(exist_ok=True)
            path = folder/datetime.now().strftime('lab_%Y%m%d_%H%M%S_%f.csv')
            self.result.save(path)
            self.note.config(text='已导出到 runs 目录\n'+path.name)


if __name__ == '__main__':
    import tkinter as tk
    window = tk.Tk()
    Lab(window)
    window.mainloop()
