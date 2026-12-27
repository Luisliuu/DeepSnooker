# DeepSnooker · 0.15.0

[球房操作](docs/ROOM.md) · [物理与 AI 文档索引](docs/README.md) · [配对评测](docs/BENCHMARKS.md) · [构建与验收](docs/RELEASE.md)

本版按 `LICENSE` 中的限制性非商业源码公开许可 1.2 提供。个人可非商业游玩、学习、私下修改及构建。机构使用、传播源码或成品、移植、托管、训练、蒸馏、批量制备数据集及商业用途须事先书面授权。官方 PR 例外见主许可第三条。另见 `COMMERCIAL.md` 和[模型权重许可](weights/MODEL_LICENSE.md)。

[下载 Windows x64 便携版](https://github.com/Luisliuu/DeepSnooker/releases/download/core-v0.15.0/DeepSnooker-0.15.0-win-x64.zip) · [核心源码](https://github.com/Luisliuu/DeepSnooker/releases/download/core-v0.15.0/DeepSnooker-0.15.0-source.zip) · [SHA-256](https://github.com/Luisliuu/DeepSnooker/releases/download/core-v0.15.0/SHA256SUMS.txt) · [发布说明](https://github.com/Luisliuu/DeepSnooker/releases/tag/core-v0.15.0)

DeepSnooker 是一套在本机运行的斯诺克虚拟球房和击球实验环境。可以手动摆球、改变打点和力度、回放轨迹，也可以让 Python 策略控制同一张球桌，或同时创建多个独立球局。

## 0.14.1 球局分析

「对战」「练习」「AI 分析」共用当前球桌。计分对局可试算当前方，查看候选路线的得分次数、犯规和评价，直接瞄准可用的候选。开启预测线后，力度旁显示当前 q 占上限的百分比和由引擎轨迹计算的母球初速。详见[球房操作](docs/ROOM.md)。

## 开发入口

新代码使用 [deepsnooker](deepsnooker/) 包。在此目录执行下面的示例。物理、裁判和 AI 共用一张球桌的状态。旧的 snooker_room、sp_engine、sp_rules 和 sp_player 等导入路径继续可用。

```python
from deepsnooker.environment.room import Room

room = Room("cut", mode="match", seed=42)
turn = room.player_step(level="precise", seed=8021, frames=True)
print(turn["state"]["scores"])
```

变更模块后运行 `python -m unittest discover -s tests`。对比两个可信任的核心源码目录时，在新目录运行 `python tools/compare_behavior.py PATH_TO_OLD_CORE`。旧目录应直接包含 snooker_room.py，工具会在独立进程中执行两套代码。

## 0.14.0 障碍球挡杆

选择「越球架杆」，调整左右塞和高低打点，查看蓝球对杆身的限制。2D 和 Studio 共用 [sp_clearance.py](sp_clearance.py)。通过 POST /api/clearance 查询 ranges_deg，遇到多段可用角度时请检查全部区间。调用示例见[球房操作与 API](docs/ROOM.md)。

## 0.13.0 贴库出杆

选择「贴库练习」，查看不同方向和打点的最低仰角。2D、Studio、AI 和后端共用同一校验。详见[球房操作与 API](docs/ROOM.md)。

三维版现为同级目录 DeepSnookerStudio 中的独立应用，开发环境可继续双击 studio.cmd。原有 2D 入口不变。

## 0.12.0 连续走位历史记录

以下成绩由 0.12.0 产生，更新库边限制后可能出现不同球路。

首次启动，依次选择 **人机对战 · 我先 → 精控连杆 → 红球排阵 → 人机对战 · AI 先**，可观察完整上手。本机新会话按这个顺序打出[单杆 119 分](results/century_119.json)。在 **工具 → AI 决策** 查看最多三杆的目标、袋口、力度和预计母球落点。AI 只执行第一杆，再根据实际球位重新计算。

「连杆」沿用大师的出杆误差，「精控连杆」将标准差从基准的 0.55 倍降至 0.25 倍。二者都采用[走位价值网络](sp_position.py)和[多杆搜索](sp_breaks.py)。参见[训练与复现实验](docs/PLAYER.md)、[评测数据](results/position_v1.json)和[回归测试](tests/test_position.py)。

## 0.11.0 大师球手

在「人机对战」的水平菜单选 **大师**。与高手档使用相同的出杆误差和候选上限。大师用[进球网络](sp_cue_net.py)比较瞄准修正，并评估得分后的走位和防守后的漏球风险。训练好的[权重](weights/pot_v1.npz)已随程序提供。在标准球局的 30 组轮换先手测试中，大师对高手取得 51 胜 9 负，最高单杆 73 分。详见[训练方法和对战记录](docs/PLAYER.md)及[分局评测数据](results/master_v1.json)。

## 0.10.1 球桌显示兼容性

浏览器缺少圆角绘制接口时改用圆弧绘制。浏览器限制画布像素读取时跳过台呢纹理。页面分别提示服务连接故障与绘制失败。若遇到空白球桌，保留控制窗口，复制其中的完整地址到新版 Edge 或 Chrome 打开。

## 人机对战

在球房左上角选择 **人机对战 · 我先** 或 **人机对战 · AI 先** 开始新局。可选入门、标准、高手、大师、连杆和精控连杆六个档位。AI 自动选择进攻、防守、解球、D 区落点、自由球和犯规后的处置。选择 **工具 → AI 决策** 查看候选试打。按 Esc 暂停后续 AI 出杆。

球手使用物理试算和局面评价，已支持两位 AI 自我对弈和导出逐杆训练记录。详见[人机球手、实测结果和后续方案](docs/PLAYER.md)、[策略代码](sp_player.py)及[针对性测试](tests/test_player.py)。

## 双人计分与裁判

左上角选 **标准球局** 开始对战，在高亮的 D 区直接拖动母球。犯规后先复核 Miss 和自由球，再选择自己打、让对方从现位续打或复位重解。复位保留罚分。支持连续漏击警告、指定彩球和末黑平分争黑。

想快速试打一杆，选 **自由球练习** 按空格，选 **B 自己打 → 指定自由球 → 蓝球**，再用 **工具 → 推荐一杆** 击球。蓝球进中袋复位，按红球计 1 分，B 加上罚分共得 5 分。详见[对战规则与训练接口](docs/ROOM.md)和[裁判代码](sp_rules.py)。

## 混合事件调度与 AI 选杆

在 **工具 → 模拟设置** 中选择 **基准波动**，再用 **推荐一杆**。有直接进攻机会时，AI 会用相同的出杆误差比较多种走位和进攻选择。球桌下方显示试杆得分次数。精确出杆、扎杆和跳球教学杆沿用原方案。

无界面试杆默认使用混合事件调度，完整回放保留逐毫秒求解。详见[模型结构、实测速度和选杆对照](docs/HYBRID.md)与[训练接口](docs/ROOM.md)。

## 扎杆与跳球

力度上限从 4 q 提高到 8 q，仰角上限从 30° 提高到 85°。左上角选 **扎杆练习** 或 **跳球练习**，保持预设后按空格。前者会绕开蓝球再弯回碰红球，后者会越过蓝球再落台撞红球。选 0.1× 慢放观察起跳与首次落台。按「重摆」后把跳球力度改为 2.5，观察先碰蓝球的对照杆。

详见[球房操作与后端示例](docs/ROOM.md)和[高仰角计算说明](docs/ENGINE.md)。大力度和高仰角下的参数仍需实测检验。

## 加塞练习

选 **加塞练习** 并打开预测轨迹。保持左塞 6 mm、仰角 10°、力度 1.5。标准台呢下，打点栏显示初始挤压向右 1.13°，沿瞄准线前进 550 mm 后净偏右 3.06 mm。在 **工具 → 模拟设置 → 球杆挤压** 选择关闭，比较同一杆的弧线。详见[挤压公式、参数与试验结果](docs/SQUIRT.md)。

标准和快速台呢默认开启挤压，回放台呢默认关闭。球杆参数为模拟假设。旧动作中数值型 `deflection_deg` 仍按指定偏角执行。想让模型自动计算时，省略这个字段或使用 null。

## 炸球练习

选择 **炸球练习**，按空格。母球会以 90°、力度 2.4 正面击打 15 颗相切的红球。按 Ctrl+Z，再将方向改为 90.1°，比较两侧散球和母球停点。标准球局保留全部 22 颗球，红球间隙缩小到 0.1 mm。已保存的自定义球局保持原有坐标。

本版在毫秒采样之间求解连续接触、同时击球与短跳。批量训练可用 `Room("pack")` 或 `--preset pack`。阅读[多球物理与验证](docs/MULTIBALL.md)了解数值误差和适用边界。

## 先打第一杆

**Windows 便携版**　完整解压 `DeepSnooker-0.15.0-win-x64.zip`，双击 `DeepSnooker.exe`。程序会打开默认浏览器，保留控制窗口即可。已带 Python 和 NumPy，适用于 Windows 10 / 11 x64，无需安装原游戏。参阅[便携版使用说明](tools/portable/README.txt)。

**本机源码**　环境已就绪时，双击 [room.cmd](room.cmd) 或在 [start.cmd](start.cmd) 菜单中选 T，再打开 [本机球桌](http://127.0.0.1:8765/)。新解压的源码副本请先按下文准备环境。

1. 在球形菜单中选 **低杆练习**，按空格。红球进上中袋，母球向回拉。
2. 按 Ctrl+Z 恢复球位，把高低杆从 −13 mm 改成 −6.2 mm，再击球比较。标准台呢、精确出杆下，两杆的模拟回拉分别约为 61 cm 和 2 cm。
3. 选 **自由练习**，点击台面瞄准，拖动球摆位。点 **摆球** 可添加或移除目标球。
4. 打开 **工具**，选 **推荐一杆** 看建议，或选 **自动连打** 让 AI 接管。Esc 停止连打。
5. 退出前用 **工具 → 保存球形** 导出 JSON。比分、撤销历史和逐杆回放只在当前会话内保留。

[球房操作、坐标约定和完整 API](docs/ROOM.md)　·　[中文项目指南](Guide.html)　·　[打包与校验](docs/RELEASE.md)

## 从源码运行

使用 Windows x64 和 Python 3.12。以下命令均在项目根目录的 PowerShell 中运行。首次 setup 会建立项目内的 .venv，优先使用本地安装包，缺少时从 PyPI 获取 [NumPy 2.3.5](requirements.txt)。

~~~powershell
.\start.cmd setup
.\start.cmd doctor
.\room.cmd
~~~

源码服务仅监听 127.0.0.1，按 Ctrl+C 停止。默认端口占用时可以运行 `.\room.cmd --port 8766`。便携版自动寻找空闲端口，连接时以控制窗口显示的地址为准。

## AI 控制与批量实验

在项目环境里执行下列 Python 代码可以直接试算一杆。只调 preview 不会改变球位。step 提交实际出杆，frames=True 会返回轨迹。

~~~python
from snooker_room import Room

env = Room("draw", seed=42)
move = dict(drive=2.7, azimuth_deg=0, up_mm=-13, elevation_deg=1.5)
preview = env.preview(move)
print(preview["first"], preview["pots"])
shot = env.step(move, frames=True)
print(shot["reward"], shot["state"]["balls"]["cue"])
~~~

如需操作正在浏览器显示的球桌，用 `room_train.LiveRoom(port=8765)`。写入前读取当前 version，避免覆盖其他客户端的操作。使用自有策略时，将内置的 suggest 替换为模型给出的出杆参数即可。

~~~powershell
# 源码版，在独立球局中生成两批训练样本
.\.venv\Scripts\python.exe -X utf8 room_train.py --preset line --mode match --episodes 2 --steps 20 --noise 0.5 --seed 42

# 便携版，在包含 DeepSnooker.exe 的目录中执行
.\train.cmd --preset line --mode match --episodes 2 --steps 20 --noise 0.5 --seed 42
~~~

每次采样写入新的 `runs/*_room/`。transitions.jsonl 每行记录出杆前状态、计划、实际动作、奖励和下一状态。summary.json 给出比分和中断原因。内置 AI 使用几何筛选和物理试算，训练脚本负责采集样本与评测，神经网络的训练与权重更新由外部策略实现。

## 项目结构

| 位置 | 用途 |
| --- | --- |
| [room/](room/) | HTML、样式、球桌绘制与浏览器交互 |
| [room_server.py](room_server.py) · [snooker_room.py](snooker_room.py) · [room_train.py](room_train.py) | 本机 HTTP 服务、单局环境、实时客户端和批量采样 |
| [geometry.py](geometry.py) · [sp_engine.py](sp_engine.py) · [sp_multiball.py](sp_multiball.py) · [sp_lab.py](sp_lab.py) | 路线筛选、毫秒级求解、出杆与旋转 |
| [sp_schedule.py](sp_schedule.py) · [sp_policy.py](sp_policy.py) | 预测可跳过的无接触时间，评估出杆误差和走位 |
| [sp_impact.py](sp_impact.py) · [sp_rails.py](sp_rails.py) · [sp_pocket.py](sp_pocket.py) · [sp_middle.py](sp_middle.py) | 球间碰撞、库边、底袋和中袋 |
| [examples/](examples/) · [templates/](templates/) | 示例球形与离线报告模板 |
| [tests/](tests/) · [results/](results/) · [docs/review/results/](docs/review/results/) | 自动化测试和两轮固定基准 |
| [docs/](docs/) · [tools/](tools/) | 实验报告、接口说明和发布工具 |
| [data/](data/README.md) · runs/ · models/ | 个人输入、运行记录和本地模型，需另行备份 |
| .venv*/ · .runtime/ · .wheels/ · .cache/ · external/ | 本机环境、缓存和可选依赖，不进源码包 |

## 测试与其他研究入口

~~~powershell
.\.venv\Scripts\python.exe -X utf8 -m unittest tests.test_room -v
.\start.cmd test
.\start.cmd all
~~~

all 运行单元测试、几何实验、图模型和采样评估，将输出和 8 项历史基准对照。查看 `runs/*_all/tests.log`、`run.json` 和 `compare.json`。干净源码包不含个人回放，依赖本机额外数据的测试会标明跳过。不要直接覆盖 results 里的基准。

- [球手波动与走位分布](docs/SPREAD.md)　运行 `.\start.cmd spread --n 512` 后打开输出目录内的 spread.html。
- [轨迹实验台](docs/LAB.md)　双击 [lab.cmd](lab.cmd)。原始实验参数和验证边界见[直库与偏转](docs/ENGINE.md)、[袋角](docs/POCKETS.md)、[中袋与滚袋](docs/MIDDLE.md)。
- [历史实验和可选依赖](docs/EXPERIMENTS.md)　涵盖 Pooltool、截图标定、八球课程复现和离线回放分析。详见 [Line 挑战记录](docs/LINE.md) 和[路线图](docs/ROADMAP.md)。

## 模型边界

虚拟球房使用独立物理模型。大幅度打点沿用原公式外推，13 mm 边缘和高仰角组合尚未完全标定。复杂的空中袋角接触、极密集的持续挤压、复杂袋口接触或长时间未停稳仍可能导致中断，失败试算不会改写球位。双人计分支持本地单局，D 区遮挡采用多点检查，是否尽力解球需要双方复核。

可选的离线对照工具需通过环境变量 SHOOTERSPOOL_EXE 指定本机程序路径。日常运行球房和训练不依赖该工具。
