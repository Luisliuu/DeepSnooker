"""Render the local run history without reading private data or using the network."""
from html import escape
import json
from pathlib import Path
from urllib.parse import quote

LABELS={'all':'完整离线实验','test':'自动测试','graph':'图模型与采样','demo':'几何实验',
        'dynamics':'实测物理与整杆互测',
        'collision':'单红球碰撞实验',
        'spin':'单红球旋转试算',
        'curve':'出杆偏移与弯曲',
        'inputs':'回放击点与初速',
        'spread':'出杆与走位分布',
        'shot':'自定义出杆','plan':'直攻选杆','course':'八球小样本对战','training':'实测母球轨迹',
        'install-pool':'物理环境安装','pool':'物理测试','fetch':'获取交大源码','course-env':'交大仿真依赖'}
STATES={'passed':'完成','changed':'结果有差异','failed':'未通过','running':'进行中或中断'}

def render(root):
    rows=[]
    for f in sorted(root.glob('*/run.json'),reverse=True):
        try:
            m=json.loads(f.read_text(encoding='utf-8'))
            action=m['action']
            state=m['status']
            label=LABELS.get(action,action)
            text=STATES[state]
        except (OSError, ValueError, KeyError):
            continue
        item=f.parent
        links=[]
        for filename,name in [('replay.html','球桌回放'),('plan.json','选杆数据'),('shot.json','出杆数据'),
            ('training.html','轨迹对照'),('measurements.json','物理测量'),
            ('dynamics.html','整杆互测'),('dynamics.json','公式检验'),
            ('collision.html','单红球逐杆对照'),('collision.csv','碰撞测量'),('collision.json','碰撞数据'),
            ('spin.html','旋转试算'),('spin.csv','试算表'),('spin.json','试算参数'),
            ('curve.html','击球曲线对照'),('curve.csv','偏移量'),('curve.json','轨迹数据'),
            ('inputs.csv','击点表'),('inputs.json','出杆数据'),
            ('spread.html','走位分布'),('spread.json','抽样球位'),
            ('matches.json','八球对战'),('inventory.json','来源核对'),('import-origin.txt','引擎路径'),
            ('run.json','记录'),('tests.log','测试'),('compare.json','对照'),
            ('results/cut.svg','球形'),('results/sensitivity.csv','误差'),('results/benchmark.json','模型'),
            ('results/sampling.json','采样'),('straight-pool.json','直球'),('error.log','错误'),
            ('panda.log','安装'),('AI3603-Billiards.log','代理'),('SJTU-pooltool.log','分支')]:
            if (item/filename).is_file():
                links.append('<a href="'+quote(item.name+'/'+filename)+'">'+name+'</a>')
        version=(m.get('commit') or '无版本')[:9]
        rows.append('<tr><td>'+escape(m['start'][:19].replace('T',' '))+'</td><td>'+escape(label)+
                    '</td><td class="'+state+'">'+text+'</td><td>'+escape(version)+'</td><td>'+
                    '　'.join(links)+'</td></tr>')
    page="""<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>DeepSnooker · 运行记录</title>
<style>body{font:15px/1.7 "Microsoft YaHei",sans-serif;max-width:1120px;margin:5% auto;padding:0 24px;background:#f1f5f3;color:#17413c}
table{width:100%;background:white;border-collapse:collapse}th,td{text-align:left;padding:13px;border-bottom:1px solid #dfe8e5}th{background:#11463c;color:white}
.failed{color:#b03b22}.changed{color:#875f00}.passed,a{color:#067653}</style>
<a href="../Guide.html">返回项目指南</a><h1>本地实验记录</h1>
<p>时间统一为 UTC，北京时间加 8 小时。完整离线实验不包含 Pooltool 或交大代理。每次实验结束后刷新此页查看结果。</p>
<table><thead><tr><th>开始时间 · UTC</th><th>任务</th><th>状态</th><th>Git 版本</th><th>结果文件</th></tr></thead><tbody>"""
    (root/'index.html').write_text(page+''.join(rows)+'</tbody></table></html>',encoding='utf8')
