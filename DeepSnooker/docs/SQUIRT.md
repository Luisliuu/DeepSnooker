# 加塞、挤压与弧线 · 0.6.0

## 先试同一杆

打开「加塞练习」，开启「预测轨迹」。初始方向 90°，力度 1.5，左塞 6 mm，高低杆 0 mm，仰角 10°。标准台呢下，「打点」旁显示出杆瞬间向右偏 1.13°，球桌上方显示前进 550 mm 后净偏右 3.06 mm。在「模拟设置」里关闭球杆挤压，保持球位和出杆参数不变，净偏移改为左 8.52 mm。

| 球杆设置 | 有效端质量与母球质量之比 | 初始偏角 | 前进 550 mm 后净偏移 |
| --- | ---: | ---: | ---: |
| 关闭 off | 0 | 0° | 左 8.52 mm |
| 低挤压 low | 2.5% | 右 0.74° | 左 0.94 mm |
| 标准挤压 standard | 4% | 右 1.13° | 右 3.06 mm |
| 高挤压 high | 6% | 右 1.60° | 右 7.88 mm |

自动模式 auto 在标准和快速台呢用 standard，在回放台呢用 off。可显式选择任意一档，独立比较球杆和台呢。档位是用于模拟不同球杆的假设参数，未用特定斯诺克球杆实测标定。

将左右塞改为 −6 mm，母球横移方向会反转。用标准挤压，固定左塞与仰角，力度改为 1.0、1.5、2.5，550 mm 处依次约为左 0.05、右 3.06、右 8.48 mm。初始偏角相同，后续滑动与短跳的持续时间改变了净偏移。这些数字只适用于这组条件。

## 计算方法

初始挤压使用 [Alciatore TP A.31 式 13](https://drdavepoolinfo.com/technical_proofs/new/TP_A-31.pdf#page=3) 的有效端质量模型。侧旋力臂参考 [TP B.7](https://drdavepoolinfo.com/technical_proofs/new/TP_B-7.pdf)。模型假定击球期间皮头能抓住母球。有效端质量是杆头附近参与横向运动的等效质量，与整支球杆重量有区别。

记 x 为左塞，y 为高杆，R = 26.19375 mm，三者都以毫米计。η 为有效端质量除以母球质量，β 是既有出杆模型计算出的初速度俯仰角。左偏为正，右偏为负。

~~~text
c = sqrt(1 − (x² + y²) / R²)
t = −2.5 η (x/R) c / [1 + η (1 + 2.5 c²)]
δ = atan2(t, cos β)
x_eff = (x + R c t) / sqrt(1 + t²)
~~~

水平纯侧塞时，t 是带符号的侧向冲量与前向冲量之比。混合打点使用实际接触深度 Rc 近似，按初速俯仰角投影到水平面。平动初速的水平朝向增加 δ，速度大小和竖向速度沿用原有力度、仰角与高低杆标定。侧塞引起的角速度分量以 x_eff 代替 x，保留高低杆分量。这样在纯高低杆时不改变原来的跟进与回拉。混合打点和大仰角是工程近似，模型没有独立求解杆身弹性波、皮头形变或滑杆。

球房按三段区分可观测量。

1. 挤压角在杆头撞击后、台呢作用前计算。
2. 台呢冲量、飞行、滑动和滚动决定球路。沿原瞄准方向前进 L 时，净横移减去 L tan δ 得到相对初速度直线的弯回量。550 mm 前已触球、碰库或未达到距离时，不推测这一读数。
3. 碰球投掷由接触时的速度和自旋决定，继续使用多体求解器。

## 后端复现

在源码环境或便携版的 Python 环境运行。球房接口详见[球房说明](ROOM.md)。

~~~python
from snooker_room import Room

env = Room("spin", cue_profile="standard")
move = dict(azimuth_deg=90, drive=1.5, left_mm=6, elevation_deg=10)
for profile in ("off", "low", "standard", "high"):
    env.set_cloth("standard", cue_profile=profile)
    p = env.preview(move, frames=True)
    print(profile, p["strike"]["deflection_deg"], p["left_at_550_mm"])
~~~

每次调用 preview 不改变球位。step 使用加入出杆误差后的实际打点计算挤压。重播既有动作时，省略 deflection_deg 或传 null 表示自动计算。传入数字会覆盖偏角并保留旧版角速度，0 可兼容旧版无挤压记录。为复现实验，请同时保留 cue_profile、cloth 和实际 action。

sp_engine.trace 和 cue_response 可传 cue_profile。默认不传 cloth 时使用回放分支。标准台呢须传 cloth=Cloth()。sp_lab.launch 是旧标定入口，默认关闭挤压，可直接传 endmass_fraction=0.04 或其他自定比例。输入已经包含偏角的三维速度时应使用 propagate，避免重复处理。批量训练支持 --cue-profile，sp_spread.spread 也支持 cue_profile 参数。

## 验证范围

在源码目录运行以下命令可复核偏角、镜像、无侧塞对照、手动覆盖、噪声、状态回退和求解结果。

~~~powershell
.\.venv\Scripts\python.exe -B -X utf8 -m unittest tests.test_squirt -v
.\.venv\Scripts\python.exe -B -X utf8 tools\squirt_benchmark.py
~~~

基准由四档球杆、三档力度、五档设定仰角、三档高低杆和七档左右塞交叉组成。原 0.6.0 记录为 1,252 杆停台、8 杆落袋。加入避库后，脚本用实际仰角计算出杆响应，shots.csv 同时保留设定值 elevation_deg 和实际值 effective_deg。复测的 1,260 杆中有 504 杆抬杆，全部在首碰库前通过 550 mm，最终 1,250 杆停台、10 杆落袋。

脚本把每杆的初始角度、首毫秒方向、100 / 300 / 550 mm 横移和终止原因写入 runs 下的 shots.csv。左右镜像和公式对照用于检查实现，实台精度还需比较同一球杆、真实打点和初速度方向的测量数据。
