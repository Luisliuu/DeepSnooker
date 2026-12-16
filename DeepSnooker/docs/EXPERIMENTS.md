# 研究工具和历史实验

返回[项目主页](../README.md)。以下命令以源码根目录为当前目录。虚拟球房可独立运行，相关操作见[球房手册](ROOM.md)。

正式实验与 AI 对照请先看[实验记录与评测](BENCHMARKS.md)。

## Pooltool 选杆、标定和回放

安装 Pooltool 后，双击 start.cmd 选择 P，约十几秒后按回车返回，输入 V 打开最近生成的回放。选择短直球，对比默认杆与推荐杆的落袋事件。每次运行都会在 runs 下新建目录，内有独立的 replay.html，可直接离线打开。

- C 打开 calibrate.html。用同一视角的全台 PNG 依次标出开球端左角、右角、黑球端右角、左角。坐标依据库边内沿延长线的交点。四对点确定平面单应变换，另外两处中袋用于计算留出误差。正俯视图可减少球心高度引起的投影误差。
- 手工标记母球与所有目标球、障碍球。红球自动编号，彩球按颜色各限一颗。选择应击球并保存 JSON。J 导入该文件，V 回放。合成示例可用于练习。中袋残差无法衡量遗漏、错色或球心点选误差。
- P 对内置四组局面选杆。8 在固定杆速下复查三组物理参照，直球母球落袋是已验证的预期现象。5 运行独立核心回归。R 打开历史目录。

~~~powershell
.\start.cmd plan
.\start.cmd plan examples\cut.json
.\start.cmd shot examples\cut.json --azimuth 30 --speed 1.15 --left 0.12 --top -0.15 --elevation 3
~~~

shot 接受球形和指定杆法，输出 shot.json。杆速单位为 m/s，仰角和方位角单位为度，左右及高低偏移按球半径归一化，合成偏移上限为 0.75。省略方位角时使用几何代价最低的路线。plan 输出 plan.json，含初始局面、候选、各档试杆、默认杆与推荐杆轨迹、独立复核明细。单杆检测范围见 docs/ROADMAP.md。

## ShootersPool 离线自由训练实测

本机已用 [sp_controls.py](../sp_controls.py) 在离线训练中长按 Ctrl 调速、长按 E 调节打点，按 F1 重置并用空格出杆。可按相对位移或按目标力度与毫米偏移安排每组至多五杆。默认预览，只有显式加 `--live` 才发送输入。三组实测数据、紧急停止和核验方法见[长按控制与回放核验](CONTROLS.md)。

用 `start.cmd training` 读取游戏导出的单杆回放。已验证的实验为 12 英尺球台上只留母球，以同一方向、同一力度从两个不同起点近乎垂直撞击两端短库。用法和局限见 [自由训练操作与测量](TRAINING.md)。

用 `start.cmd dynamics` 指定上述两份回放，交叉检验整杆平面预测，并核对滑动、滚动和最后的微小往复。可选参数 `--offline-exe` 只读核对程序版本和物理字段。计算过程、公式证据、离线复现和自定义起点见[离线一杆如何计算](PHYSICS.md)。这两项命令只读取显式指定的个人回放。

用 `start.cmd collision` 分析单红球自由训练的首次接触。前 10 杆用于推导，另打 3 杆核对红球偏转和母球短跳。命令支持多杆回放、重叠去重和独立验证分组。可单独调用碰撞公式，见[单红球碰撞实验](COLLISION.md)。

后续补打 10 杆，修正了侧旋参与球间摩擦的方式。见[旋转实验与公式](SPIN.md)。
再用同一左下击点完成 10 杆直撞，检验从初速度与角速度到首次碰撞的预测。见[低杆、左塞与回拉条件](DRAW.md)。
用 `start.cmd curve` 对照 81 组 Pooltool 仿真。也可附加本机直撞回放，分开量出杆偏角、碰前弯曲和红球偏转。见[偏心击球与力度](CURVE.md)。

用 `start.cmd inputs` 加回放文件或目录，从已保存的离线训练回放读取候选击点、初速、三轴角速度和球位，空杆和未命中也保留。Python 可直接把初始状态传给单红球模型。见[本地回放读取接口](INPUTS.md)。

按住 Ctrl 前后移动鼠标可调节出杆速度，空格使用当前设定。仅标记单个回放末尾三杆可加 `--stroke space --last 3`，手动运杆用 `--stroke mouse --last 3`。见[本机键位和采集方法](INPUTS.md#手动出杆与预设力度)和[中杆初速公式](INPUTS.md#中杆初速与首帧速度)。
混合回放中只有部分杆符合单红球条件时，可用 `start.cmd collision` 加单个回放路径和 `--position 1` 分析其中第 1 杆。见[同一左低塞改变瞄准的检验](INPUTS.md#同一左低塞改变瞄准)。
用 `start.cmd spin` 在 Pooltool 环境单独计算三档杆速、九种击点，结果与游戏回放分开保存。

## 本机与新副本

本机使用项目内独立 CPython 3.12.14 x64、pip 25.0.1、NumPy 2.3.5。核心环境可离线运行。独立解释器来自本机已有运行时，NumPy 安装包由本机已安装文件重建，保留已签名的二进制和许可证，仅供本机离线恢复。源码包没有附带任何运行时、外部仓库或个人数据。复制项目到新路径时请从源码包重新建环境，虚拟环境不可直接搬迁。

在新 Windows 电脑使用 Python 3.12 x64，解压后从本目录运行以下命令。没有本地安装包时 setup 需要访问 PyPI。

~~~powershell
.\start.cmd setup
.\start.cmd doctor
.\start.cmd all
.\start.cmd install-pool
.\start.cmd plan
~~~

## 操作和记录

- test 执行 unittest，demo 执行几何和敏感性实验，graph 训练合成样本上的模型并做采样实验。all 顺次执行三项。
- 每次实验在 runs 下生成独立目录，run.json 记录状态、UTC 时间、当前提交和源码摘要。compare.json 对照固定基准（统一换行后比较）。状态 changed 表示检测到差异，需检查平台浮点误差或算法变更。runs/index.html 是自动生成的记录页。
- results 与 docs/review/results 保存两轮原始参照。直接从项目根目录运行 experiment.py 等旧脚本可能覆盖这些文件，日常通过 start.cmd 调用。修改球位时将 examples 中的 JSON 另存到 data 下。
- 查看自定义局面可运行 .\.venv\Scripts\python.exe geometry.py data\my_scene.json --margin-mm 1。坐标为米，x 跨短边 1.778，y 朝黑球端 3.569。on 可为 red、color 或具体彩球颜色。方向从 +x 向 +y 为正，输出为直攻候选，未计算实际进袋和走位。

## 外部环境

斯诺克仿真使用 .venv-pool。首次安装从 Panda3D 官方存档获取开发版 dev4050，再从 PyPI 获取 requirements-pool.txt 锁定的 Pooltool 1.0.1 及依赖。仅使用 wheel。安装完成自动执行三组测试。重跑使用 .\start.cmd pool。物理步进由事件驱动，回放每 20 ms 采样一次，精确事件时间和连续终态保存在 JSON。

交大课程八球复现使用 .venv-sjtu。新机器先用 .\start.cmd fetch 获取两份公开源码并核对提交，再用 .\start.cmd course-env 安装 dev3702、requirements-course.txt 和课程引擎。命令 .\start.cmd course 运行四局轮换，输出 course.log 和 matches.json。一次运行可能耗时数分钟。复现脚本只接受本次核对的两个提交。若上游默认分支已更新，应在 external 下的独立副本中检出 docs/ROADMAP.md 记录的版本再构建。两套引擎的配置分别保存在 .cache/pool 和 .cache/course。

初始化新环境需要联网，日常实验可以离线执行。

## 版本与任务

本地 main 分支，无远端。baseline-phase0 为几何阶段，baseline-review 为两轮合并，v0.2.0 为本地环境管理版，v0.3.0 加入静态标定、物理选杆、回放和八球小样本实验。用 git status --short 查看改动，用 git log --oneline --decorate 查看历史。每次变更先跑测试再提交，避免在主线中直接修改历史实验输出。新的长期实验单独建分支。待办见 docs/ROADMAP.md。

目录说明及采集字段见 data/README.md、docs/annotations.csv、docs/calibration.csv。当前源码包按 [发布清单](../tools/source-files.txt) 生成，见[发布与校验](RELEASE.md)。
