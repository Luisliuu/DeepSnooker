# <img src="preview/mark.svg" width="38" alt=""> DeepSnooker

**在三维球桌上和 AI 打一局，看它为什么选这杆、母球准备停在哪儿。** 两个神经网络分别参与瞄准和走位评价。物理引擎试打候选路线，裁判处理计分、犯规和换手。

[**下载 Windows 3D 完整版**](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.5.1/DeepSnookerStudio-0.5.1-win-x64.zip)　·　[2D 独立版](https://github.com/Luisliuu/DeepSnooker/releases/download/core-v0.14.1/DeepSnooker-0.14.1-win-x64.zip)　·　[**60 秒实机演示**](preview/DeepSnooker-Studio.mp4?raw=1)　·　[操作指南](DeepSnookerStudio/studio/README.md)　·　[English](docs/README_EN.md)

[![标准 22 球开球，AI 选择薄碰红球再将母球送回开球区。白色虚线是预测球路，圆环为预计停点。](preview/overview.jpg)](preview/DeepSnooker-Studio.mp4?raw=1)

*精控连杆的开球方案。白线是母球路线，金线是目标球路线，白圈标记母球预计停点。*

**正式版**　首次体验推荐 3D 完整版，已包含同局 2D 球房。Studio 0.5.1 和 2D 球房 0.14.1 都支持实时 AI 分析与候选瞄准。Studio 会在远景自动隐藏手架。按 **3** 进入杆后视角，左键横拖瞄准，竖拖升降镜头。松开后即可换方向。

## 先打一局

1. 完整解压 3D 包，双击 `DeepSnookerStudio.exe`，保留启动窗口。2D 独立版启动 `DeepSnooker.exe`。便携包自带运行时和模型。
2. 左上角选「人机对战 · 我先」或「人机对战 · AI 先」。从自由练习进入会开标准球局。六档水平从「入门」到「精控连杆」。
3. 单击球桌瞄准，按空格击球。按 **3** 进入杆后视角，左拖瞄准，Shift 加左拖微调。AI 连续得分时可暂停后续出杆，点「跳至落点」看结果。

| 想做什么 | 试一试 |
| --- | --- |
| 对战 | 双人计分或与 AI 对局，处理手中球、自由球、让杆和复位 |
| 练习 | 选择预设、拖球摆位、调整打点，查看力度百分比和母球初速 |
| AI 分析 | 对比试打次数、犯规和评价。点可用候选的「瞄准」预览线路，球位和比分保持不变 |
| 制作 | 3D 中切换八个机位，首碰暂停，逐帧查看或导出 PNG、无声 MP4 |

## AI 怎样决定下一杆

![AI 出杆时的真实决策面板，包含目标袋、试打得分、综合评价、走位和候选比较](preview/decision.jpg)

这一杆攻 **红球 8，右上袋**。11 次扰动试打里有 10 次得分，综合评价为 23.20。前者是次数，后者用于同一局面内的排序。实打另抽一次误差，两项都不能当作胜率。

### 同一球形，比分能改变选择

台面只剩粉球和黑球，共 13 分。标准档平分和落后 12 分时都进攻粉球。落后 16 分时，即使清台仍差 3 分，AI 选择防守，争取对手罚分。

| 平分 · 进攻粉球 | 落后 16 分 · 碰库防守 |
| --- | --- |
| ![平分时粉球走向下中袋](preview/attack.jpg) | ![落后 16 分时母球碰库回到远端](preview/safety.jpg) |

### 预演三杆，每次只执行第一杆

选择「红球排阵」和「精控连杆」，让 AI 先打。下图预演的是红球 15 → 粉球 → 红球 6。视频第 33 至 42 秒里，第二杆实际停点发生变化，第三杆改打红球 4。这三杆共得 **8 分**。

![同一次搜索的三杆理想路线及各自的母球停点](preview/planning.jpg)

[球手、搜索与训练](DeepSnooker/docs/PLAYER.md) · [复现比分选择与三杆走位](preview/README.md)

## AI 评测

![两组双球局面选角对照及 20 局换先后手的模拟比赛](preview/performance.svg)

| 同一条球路、同一次出杆误差 | 几何瞄准 | 网络选角 | 差值 |
| --- | ---: | ---: | ---: |
| 10,000 对 · 种子 92821 | 37.36% | **48.99%** | +11.63 个百分点 |
| 10,000 对 · 种子 92822 | 36.78% | **48.14%** | +11.36 个百分点 |

| 标准球局 · 20 局 | 高手 Expert | 大师 Master |
| --- | ---: | ---: |
| 胜局 | 2 | **18** |
| 场均得分，含对方罚分 | 38.60 | **77.35** |
| 最高单杆 | 31 | **66** |

测试使用 [Core 0.14.0 · 813d780](https://github.com/Luisliuu/DeepSnooker/commit/813d780f92325f08bd08ac636dd6db5ed6548bfc)，Windows x64、Python 3.12.14、NumPy 2.3.5，均为合成球形。双球测试两组各 10,000 对，无失败。标准球局使用种子 64013 至 64022，每组交换开球方，20 局均打完。整局同时比较选角、筛选和后续机会评价。样本较小，结果只适用于这些模拟条件。

[逐局比分与模型摘要](preview/evaluation.json) · [实验命令和计分口径](preview/README.md) · [七类固定评测](DeepSnooker/docs/BENCHMARKS.md)

## 从打点到走位

| 同样力度，不同打点 | 蓝球挡住球杆时 |
| --- | --- |
| ![相同球位、力度和仰角，高杆和低杆在 0.410 秒时的差别](preview/pair.jpg) | ![抬高球杆越过蓝球的手架特写](preview/bridge-close.jpg) |
| 同为 2.7 q，在 0.410 秒比较高、低各 12 mm 的母球位置。视频第 12 秒开始同步慢放。 | 选「越球架杆」按 **7**。从低 4 mm、回中到高 7 mm，最低仰角依次为 18.3°、16.2°、12.7°。 |

<details>
<summary>展开完整 Studio 界面与拍摄快捷键</summary>

![Studio 的机位、预测线、力度、母球打点和回放时间轴](preview/studio.jpg)

**1** 全景，**2** 俯视，**3** 杆后，**4** 特写，**5** 侧视，**6** 跟随，**7** 手架，**8** 球房。**H** 净屏，**F** 全屏。其他视角下拖动环绕，双击聚焦。点「摆球」后拖动球。使用「制作」保存机位和导出。

[拍摄手册与导演接口](DeepSnookerStudio/studio/README.md) · [教学分镜](DeepSnookerStudio/studio/LESSONS.md) · [贴库](preview/rail.jpg) · [跳球](preview/jump.jpg) · [扎杆](preview/masse.jpg)
</details>

## 安装和开发

Windows 10 / 11 x64 可直接使用便携包。三维画面需要支持 WebGL 2 的 Chrome 或 Edge，视频导出还需 H.264 编码支持。

| 发布说明 | Windows x64 | 源码 | SHA-256 |
| --- | --- | --- | --- |
| [Studio 0.5.1](https://github.com/Luisliuu/DeepSnooker/releases/tag/studio-v0.5.1) | [3D 与同局 2D](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.5.1/DeepSnookerStudio-0.5.1-win-x64.zip) | [完整仓库](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.5.1/DeepSnookerStudio-0.5.1-source.zip) | [Studio 校验表](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.5.1/SHA256SUMS.txt) |
| [DeepSnooker 0.14.1](https://github.com/Luisliuu/DeepSnooker/releases/tag/core-v0.14.1) | [独立 2D](https://github.com/Luisliuu/DeepSnooker/releases/download/core-v0.14.1/DeepSnooker-0.14.1-win-x64.zip) | [核心与 2D](https://github.com/Luisliuu/DeepSnooker/releases/download/core-v0.14.1/DeepSnooker-0.14.1-source.zip) | [核心校验表](https://github.com/Luisliuu/DeepSnooker/releases/download/core-v0.14.1/SHA256SUMS.txt) |

在下载目录运行 `Get-FileHash -Algorithm SHA256 .\DeepSnookerStudio-0.5.1-win-x64.zip`，将输出与对应校验表里的同名条目比对。其他 ZIP 请替换文件名。启动器未作数字签名。[查看所有版本](https://github.com/Luisliuu/DeepSnooker/releases)

从完整源码运行时推荐 Python 3.12，保留两个源码目录的相对位置。在仓库根目录运行以下命令。

```powershell
.\DeepSnooker\start.cmd setup
.\DeepSnookerStudio\studio.cmd
```

独立 2D 球房用 `.\DeepSnooker\room.cmd` 启动。在其他平台安装依赖后可以直接启动本机服务。

```sh
python -m pip install -r DeepSnooker/requirements.txt
python DeepSnookerStudio/studio/serve.py --no-open
```

打开终端显示的地址。默认 [3D 球房](http://127.0.0.1:8790/) 和 [同局 2D](http://127.0.0.1:8790/flat) 共享球局。独立启动的服务各自管理球桌。仅让一个页面触发 AI 连打。

### 项目结构和验证

[![自动测试](https://github.com/Luisliuu/DeepSnooker/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Luisliuu/DeepSnooker/actions/workflows/ci.yml)

- [核心](DeepSnooker/README.md)负责物理求解、规则与选杆。[Room 接口](DeepSnooker/docs/ROOM.md)支持 Python 和 HTTP，训练与对弈可脱离浏览器运行。
- [Studio](DeepSnookerStudio/README.md)负责 Three.js 场景、相机、手架和视频导出。两套界面共用同一个引擎。
- [项目文档](docs/README.md) · [开发规范](AGENTS.md) · [测试与贡献](docs/CONTRIBUTING.md) · [版本清单](versions.toml) · [发布验收](DeepSnooker/docs/RELEASE.md)

```powershell
.\DeepSnookerStudio\check.cmd
node DeepSnookerStudio/tests/rig.mjs
node DeepSnookerStudio/tests/controls.cjs
.\DeepSnooker\.venv\Scripts\python.exe preview/check.py
.\DeepSnooker\.venv\Scripts\python.exe DeepSnooker/tools/benchmark.py --profile smoke
cd DeepSnooker
.\.venv\Scripts\python.exe -B -X utf8 -m unittest discover -s tests
node tests/check_room_ui.cjs
```

浏览器测试需要 Chrome、Node.js 22+ 和 `playwright-core`。快速评测只验证流程。公开源码缺少私有中袋数据，相关一项回归会跳过。服务通过 `GET /api/versions` 提供版本信息。

在 [DeepSnooker 核心目录](DeepSnooker/README.md)通过 `from deepsnooker.environment.room import Room` 创建球局。[核心包](DeepSnooker/deepsnooker/)将物理、规则、AI 和球房环境分开，原有的 snooker_room 等导入路径继续有效。查看[依赖关系和行为回归](docs/ARCHITECTURE.md)。

### 路线与限制

后续会继续检验多杆走位和攻防选择。详见[路线图](docs/ROADMAP.md)、[更新记录](docs/CHANGELOG.md)、[设计决策](docs/DECISIONS.md)和[已知问题](docs/KNOWN_ISSUES.md)。

球桌参数和手架接触均为模拟近似，未按特定实体球桌或球员标定。手部姿态不参与击球冲量计算。仓库不含第三方游戏、比赛录像、私人回放和原始采集目录，尚未授予统一的项目级开源许可。手部网格及贴图来自 [Mint Open Palm Hand](https://mint.gg/free-3d-models/open-palm-hand)，见 [CC0](DeepSnookerStudio/studio/vendor/open-palm.LICENSE.txt)、[Three.js](DeepSnookerStudio/studio/vendor/three.LICENSE.txt) 和 [mp4-muxer](DeepSnookerStudio/studio/vendor/mp4.LICENSE.txt) 的许可声明。
