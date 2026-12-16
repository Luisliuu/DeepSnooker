# 实验记录与 AI 评测

在 DeepSnooker 核心目录用安装了 requirements.txt 的 Python 3.12 运行。使用 Windows 自带启动脚本建好环境后，可用 .venv\Scripts\python.exe 代替 python。

```sh
python tools/benchmark.py --profile smoke
python tools/benchmark.py --profile full --count 1
python tools/benchmark.py --profile full --categories Break Position
python tools/benchmark.py --profile full
```

## 比较什么

[固定配置](../benchmarks/suite.json)使用合成球形，执行种子从 31901 开始递增。完整档默认 24 个种子。快速档只跑 1 个，排阵限 4 杆，对局用简化球形验证流程。完整档排阵限 40 杆，对局从满台开球，最多 240 次行动。两种档位的分数不能直接横比。用 --count 缩短试跑时，使用同一个序列的前几个种子。

同一组中，precise 先按正式配置运行，再把走位网络的两个返回值置零。两边保留同一进球网络、几何评价、搜索预算和出杆波动。对手 master 不依赖走位网络。单项规划种子为执行种子加 1000000，对局加 5000000。每项重新建桌。仅在独立进程运行该评测，测试期间会临时替换进程内的评价函数。

| 项目 | 每个种子的数值 |
| --- | --- |
| Potting | 切球首杆合法得分记 1 |
| Position | 排阵首两杆连续得分记 1 |
| Break | 排阵首个连续得分回合的单杆分数 |
| Safety | 满台开球合法防守，换手后对方首杆未得分记 1 |
| Escape | 蓝球遮挡时合法首碰红球记 1 |
| Endgame | 粉黑残局平分进攻、落后 16 分防守，返回与这两条预设策略相符的比例 |
| Match | 每个版本各换先后手两局，取 precise 获胜比例 |

前六项只覆盖特定情形。残局匹配度衡量策略回归，不能证明选择最优。每个种子的 Match 包含四局，完整档为 96 局。评测样本少时查看逐组差值，勿用个别高分推断稳定能力。

## 读结果

每次运行先打印 runs 下的新目录。打开 report.md 查看状态与各文件。metrics.json 中 on 和 off 是完整配对的均值，delta 为逐组开启减关闭的平均差值。better、equal、worse 是开启后改善、相同、下降的组数。分数为 0 时正常计入。截断、求解中断、缺失任一方均剔除整组，单列 excluded，空集为 null。若有不完整组，命令返回失败。evaluation.json 保存种子、逐杆动作或局分。Match 的完整行动序列在 on 和 off 子目录中。

## 复现实验

1. 在未修改的 Git 提交上运行。确认 metadata.json 的 git_commit 和 git_dirty。若有本地改动，记录中只有路径和已跟踪差异的摘要，无法从摘要还原改动。便携包或缺少 Git 时提交号可能为 null。
2. 复用 config.json 中的参数和 metadata.json 中的 Python、依赖、引擎与模型版本。对照 input_sha256 和 model_sha256 核实文件。配置使用标准库可直接读取的 JSON。默认模型摘要表示该环境可用的正式权重，实际启用方式以配置为准。
3. manage.py、room_train.py、tools/arena.py、tools/break_test.py、tools/train_player.py 与 tools/train_position.py 皆记录元数据和指标。原有输出参数和文件保留。训练的 generate、fit、check 按阶段单独记录，fit 额外保留 training.csv 和 checkpoints 下的候选权重。训练不改动正式权重。
4. 对照状态、数据来源、实际样本数和错误记录。失败或键盘中断写入 logs/error.log，进程被强制杀死可能停留在 running。记录包含本机路径和实验细节，只在本地保留。公开前单独筛选。

更多背景见[球手和训练](PLAYER.md)、[研究工具](EXPERIMENTS.md)和[发布验收](RELEASE.md)。
