# 实机演示与复现 · Demo and reproduction

[中文首页](../README.md) · [English overview](../docs/README_EN.md) · [60 s MP4](DeepSnooker-Studio.mp4?raw=1) · [评测数据 / data](evaluation.json) · [核对脚本 / checks](check.py)

## Studio 0.6.0 场景与落袋

[比赛场](theatre.jpg) · [公共球房](hall.jpg) · [杆后](cue-view.jpg) 来自 Windows 0.6.0 便携包的 1920 × 1080 实机画面。使用同一练习球形、橄榄木球杆与经典绿呢，在两种场地选机位 8，杆后选机位 3。

[底袋与滑道](Pocket-Return.mp4?raw=1) 为本轮开发预览中的合成练习，1280 × 720、24 fps、7.5 秒、无声。前 1.5 秒从上方看袋口，随后在袋外跟拍网兜与滑道。片段使用变速慢放。[落袋截图](return.jpg) 取自第 2.1 秒。

## 60 秒演示镜头索引

视频由 Studio 0.5.0 预览版的 Three.js 渲染器、核心提供的球位与轨迹、Chrome 的 H.264 编码器和项目内置的 MP4 封装库在本机生成。1920 × 1080，24 fps，60 秒，无声。除操作面板截图、字幕和分屏排版外，所有镜头均按物理时间采样。为展示动作使用了加速、慢放和定格。球形均为合成练习或模拟对局。

| 时间 | 画面 | 来源与解读 |
| --- | --- | --- |
| 00–05 | [全台 · Overview](overview.jpg) | 标准 22 球，精控连杆开球的理想路线。相机全景，未加入出杆波动 |
| 05–12 | Break-off / pack | 标准开球实打与独立的炸球练习。两段球形不同 |
| 12–20 | [物理 · Follow / draw](pair.jpg) | 低杆练习，2.7 q、4.1°、上下各 12 mm，截取 410 ms。随后左塞 9 mm 碰库 |
| 20–30 | [决策 · Shot selection](decision.jpg) | practice 球形，计分模式、精控连杆。进攻红球 8，候选试打 10 / 11，展示计划和执行 |
| 30–42 | [预演 · Position play](planning.jpg) | line，第一轮搜索的三个理想落点。随后连续三次 player_step，每次重新计算 |
| 42–50 | [进攻 · Attack](attack.jpg) / [防守 · Safety](safety.jpg) | 同一粉黑残局改变比分。另用蓝球遮挡红球的局面演示借库解球 |
| 50–56 | [手架 · Bridge](bridge-close.jpg) | 越球架杆后切到扎杆练习。两段均按各自预设出杆 |
| 56–60 | [Studio](studio.jpg) | 版本与下载入口。界面全图见左侧链接 |

## 快速核对 · Quick checks

安装根目录说明中的依赖后运行。脚本从 [evaluation.json](evaluation.json) 重算表格、核对模型 SHA-256，并实际调用求解器复现粉黑选择和三杆走位。可选参数指定另一个版本的核心源码目录。脚本不会重跑完整的 20,000 对试验和 20 局比赛。

```sh
python preview/check.py
```

The check recalculates the summary from stored counts and frame scores, verifies the model digest, and simulates the endgame decisions and three-shot run. To run against the reference engine, pass the path to its DeepSnooker core folder. The commands below rerun the larger experiments.

## 评测条件 · Benchmark protocol

基线为 [813d780](https://github.com/Luisliuu/DeepSnooker/commit/813d780f92325f08bd08ac636dd6db5ed6548bfc)，Core 0.14.0，固定权重 pot_v1，标准台呢，Windows x64 / Python 3.12.14 / NumPy 2.3.5。两组进球对照和对战在干净的基线提交上执行。数据仅保留核对所需的汇总、逐局统计和两个球例，省略本机路径、运行耗时和逐杆训练日志。

- **选角 / aim**　随机摆一颗红球和母球，直接进攻。每组固定路线、目标袋、力度、打点与 0.55 倍出杆波动，比较几何瞄准与网络选角。合法打入指定袋才计成功。模型从 13 种瞄准修正里选一种。两组分别单独统计。
- **对局 / match**　master 与 expert 各 0.55 倍误差，每个入围杆法 9 次试打，常规进攻候选上限 26。规划种子等于执行种子加 5,000,000。每个种子双方各开一局，上限 240 次行动。胜负和均分按正常完局统计，本次截断和中断均为零。对局比较包含候选筛选和后续机会估计，不可把全部差异归因于选角。
- **比分 / endgame**　标准档，规划种子 8021，母球 [0.36, 1.7845]，粉球 [1.03, 1.7845]，黑球 [0.70, 1.33]，单位米。比分分别为 0 比 0、0 比 12、0 比 16。防守方案 6 次试打中 2 次形成遮挡。选择防守并不保证对手会犯规。
- **走位 / position**　精控连杆、执行种子 42、规划种子 8021、frames=studio，保留两组固定权重。只演示一次连续得分片段。第三杆换目标来自第二杆后重新选杆。

In a clean checkout of the reference commit, run these commands from the repository root with Python 3.12. Each new run should use fresh output directories. The aim checks copy the published weights into the run folders and do not train a replacement model.

```powershell
cd DeepSnooker
New-Item -ItemType Directory -Path runs/aim-a,runs/aim-b
Copy-Item weights/pot_v1.npz runs/aim-a
Copy-Item weights/pot_v1.npz runs/aim-b
python tools/train_player.py check runs/aim-a --rows 10000 --seed 92821 --workers 6
python tools/train_player.py check runs/aim-b --rows 10000 --seed 92822 --workers 6
python tools/arena.py runs/arena-show --players master expert --seed 64013 --pairs 10 --workers 5 --limit 240
```

结果文件为 `runs/aim-a/paired_92821.json`、`runs/aim-b/paired_92822.json` 和 `runs/arena-show/summary.json`。正式对照请同时查看 [实验追溯说明](../DeepSnooker/docs/BENCHMARKS.md)。
