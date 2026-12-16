# DeepSnooker

[![自动测试](https://github.com/Luisliuu/DeepSnooker/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Luisliuu/DeepSnooker/actions/workflows/ci.yml)

在本机运行的斯诺克物理模拟器、教学球房和 AI 训练环境。Studio 0.4.0 和 2D 球房 0.14.0 共用击球、碰撞、挡杆和规则引擎。

![Studio 越球架杆实机渲染](preview/bridge.jpg)

## 先试一杆

在 Studio 选择「越球架杆」，按 **7**。把打点从低 4 mm 拖回中心，再移到高 7 mm。蓝球挡在母球后方，最低仰角应从 18.3° 降至 16.2°，再降至 12.7°。保留「球杆」和「手架」图层，观察左手支点的变化。

| 目标 | 操作 |
| --- | --- |
| 环绕观察 | 除杆后外，按住左键或右键拖动。单击瞄准，双击聚焦，Shift 加拖动平移 |
| 杆后瞄准 | 按 3，左拖调方向，Shift 加左拖微调，右拖升降，滚轮推拉 |
| 摆球和录制 | 点「摆球」移动球。按 7 看手架、8 看球房。使用「导出」生成图片或视频 |
| 贴库和高架 | 尝试「贴库练习」「跳球练习」「扎杆练习」。空间紧张时，手架机位会提示辅助支撑 |
| AI 对战与训练 | 在工具中进入 2D 球房或运行独立球房，选择「人机对战」，也可以用 Python 驱动 |

[贴库](preview/rail.jpg) · [跳球](preview/jump.jpg) · [扎杆](preview/masse.jpg) · [球房](preview/club.jpg)

## Windows 便携版

[查看发布版本](https://github.com/Luisliuu/DeepSnooker/releases)。使用便携包时请完整解压，双击 DeepSnookerStudio.exe 或 DeepSnooker.exe。程序自带运行时、模型和权重，保留启动窗口即可使用。

## 本地启动

Windows x64 推荐使用 Python 3.12 和支持 WebGL 2 的 Chrome 或 Edge。首次安装需要 NumPy 2.3.5。保留两个源码目录的相对位置，在仓库根目录运行以下 PowerShell 命令。

```powershell
.\DeepSnooker\start.cmd setup
.\DeepSnookerStudio\studio.cmd
```

独立 2D 版通过 `.\DeepSnooker\room.cmd` 启动。要在其他平台运行开发版，可以安装依赖后在仓库根目录执行以下命令。

```sh
python -m pip install -r DeepSnooker/requirements.txt
python DeepSnookerStudio/studio/serve.py --no-open
```

服务只监听本机。浏览器打开终端给出的地址，默认 [3D 教学球房](http://127.0.0.1:8790/) 和 [同局 2D 球房](http://127.0.0.1:8790/flat) 共用球局。单独启动的 2D 服务拥有自己的球局。

## 开发与测试

| 目录 | 内容 |
| --- | --- |
| [DeepSnookerStudio](DeepSnookerStudio/README.md) | 三维场景、相机、骨骼手架、视频导出和 [导演接口](DeepSnookerStudio/studio/README.md) |
| [DeepSnooker](DeepSnooker/README.md) | 物理引擎、规则、[球房接口](DeepSnooker/docs/ROOM.md)、[AI 训练](DeepSnooker/docs/PLAYER.md)与权重 |
| [教学分镜](DeepSnookerStudio/studio/LESSONS.md) | 走位、打点、抬杆和近景拍摄示例 |

```powershell
.\DeepSnookerStudio\check.cmd
node DeepSnookerStudio/tests/rig.mjs
node DeepSnookerStudio/tests/controls.cjs
cd DeepSnooker
.\.venv\Scripts\python.exe -B -X utf8 -m unittest discover -s tests
```

公开源码不含本机采集的中袋数据，缺少数据时会自动跳过一项实测回归。骨骼测试建议使用 Node.js 22 或更新版本。浏览器测试另需 Chrome 和 playwright-core，可以在仓库根目录运行 `npm install --no-save playwright-core`。Windows 便携构建还需要预置运行时、NumPy 安装包和 .NET Framework 编译器。

## 开发入口

在 [DeepSnooker 核心目录](DeepSnooker/README.md)通过 `from deepsnooker.environment.room import Room` 创建球局。[核心包](DeepSnooker/deepsnooker/)将物理、规则、AI 和球房环境分开，原有的 snooker_room 等导入路径继续有效。查看[依赖关系和行为回归](ARCHITECTURE.md)。

## 复现一次 AI 对照

完成 Windows 安装后，在仓库根目录执行以下命令。它在相同球形、执行种子和搜索预算下比较走位网络开启与关闭时的表现。输出目录里有逐杆决策、配对差值、Git 提交号和模型摘要。

```powershell
.\DeepSnooker\.venv\Scripts\python.exe DeepSnooker/tools/benchmark.py --profile smoke
```

快速档只检查流程。正式比较请查看[七类评测与结果解读](DeepSnooker/docs/BENCHMARKS.md)。开始改动前先读[架构](ARCHITECTURE.md)、[开发规范](AGENTS.md)和[贡献流程](CONTRIBUTING.md)。版本统一记录在 [versions.toml](versions.toml)，本机服务提供 `GET /api/versions`。

[更新记录](CHANGELOG.md) · [路线图](ROADMAP.md) · [设计决策](DECISIONS.md) · [已知问题](KNOWN_ISSUES.md)

## 模型与范围

手部使用 [Mint Open Palm Hand](https://mint.gg/free-3d-models/open-palm-hand) 的写实网格和贴图，采用 [CC0](DeepSnookerStudio/studio/vendor/open-palm.LICENSE.txt) 许可。运行时求解掌部和五指共 16 个骨骼节点。指尖与库面接触是教学近似，未标定具体球手的关节活动范围。手部姿态不参与击球冲量计算。物理结果不代表特定实体球桌的测量值。

第三方代码的声明见 [Three.js](DeepSnookerStudio/studio/vendor/three.LICENSE.txt) 和 [mp4-muxer](DeepSnookerStudio/studio/vendor/mp4.LICENSE.txt)。本仓库包含当前应用源码、测试、文档、模型和精选评测结果，不包含第三方游戏、比赛视频、私有回放、本机环境或原始采集目录。
