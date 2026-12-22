# <img src="preview/mark.svg" width="38" alt=""> DeepSnooker

**DeepSnooker 是一款支持人机对战、走位训练和教学回放的斯诺克模拟器。** 六档 AI 可根据比分选择进攻或防守，部分档位会提前规划三杆走位。3D 球房、2D 球桌和 AI 试杆共用同一套物理引擎。

[**在线体验 · 香港直连**](https://direct.deepsnookerstudio.com/) · [60 秒实机演示](preview/DeepSnooker-Studio.mp4?raw=1) · [项目文档](docs/README.md) · [非商业源码公开许可](LICENSE) · [商业授权](COMMERCIAL.md) · [English](docs/README_EN.md)

| 使用方式 | 入口 | 说明 |
| --- | --- | --- |
| 浏览器 | [对战](https://direct.deepsnookerstudio.com/match) · [训练](https://direct.deepsnookerstudio.com/practice) · [仿真分析](https://direct.deepsnookerstudio.com/studio) | 手机和电脑免登录，[查看操作指南](https://direct.deepsnookerstudio.com/docs) |
| Windows x64 | [**Studio 0.7.1 完整版**](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.7.1/DeepSnookerStudio-0.7.1-win-x64.zip) · [独立 2D 版](https://github.com/Luisliuu/DeepSnooker/releases/download/core-v0.14.1/DeepSnooker-0.14.1-win-x64.zip) | 完整版含同局 3D 和 2D，解压后可离线使用 |
| macOS 14+ | [Apple 芯片](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.7.1-macos-beta.1/DeepSnookerStudio-0.7.1-macOS-arm64.zip) · [Intel](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.7.1-macos-beta.1/DeepSnookerStudio-0.7.1-macOS-x86_64.zip) | 0.7.1 Beta 1 预发布版，[安装与自检](docs/MACOS.md) |

**第一次试打**　网页版横拖台面瞄准，向下回拉金色杆把，松手出杆。可与 AI 对战，也可两人在同一设备上轮流出杆。闲置桌位会自动释放，原球局最多暂存 60 分钟，容量不足时可能提前清除。服务重启后球局清空。

[桌面版快速开始](#桌面版快速开始) · [击球物理](#哪些击球细节更接近实战) · [AI 选杆](#ai-怎样决定下一杆) · [评测结果](#ai-评测) · [源码与校验](#安装和开发) · [模型权重许可](DeepSnooker/weights/MODEL_LICENSE.md)

## 网页版 · 杆后视角与球房声音

从香港直连站进入[自由练习](https://direct.deepsnookerstudio.com/practice)或[对战](https://direct.deepsnookerstudio.com/match)。按 **F** 全屏，开局时可选完整模拟、简易扩散或零辅助。

- **杆后视角**　右上角「球桌设置」可前后各移动 20 厘米。拖动滑杆、按住 Shift 滚动滚轮或双指张合都能调节。关闭开关锁定距离，重新打开后可复位。
- **球桌与音效**　观察不同光线下的台呢绒向和球底接触阴影。轻推和大力出杆时，滑擦、滚动、碰球、碰库及入袋的声音随球速和接触变化。[声音设计与素材](DeepSnookerStudio/SOUND.md)
- **背景音乐**　点右上角音符，窄屏手机可从「球桌设置 → 背景音乐」进入。可选三首原创器乐曲，也能播放本机音乐。个人音乐留在设备上，教学视频只导出击球音效。

以上操作适用于新版网页球桌。[操作说明](DeepSnookerWeb/README.md)列出了触屏和键鼠手势。桌面下载仍对应下方已发布的版本。

## Studio 0.7.1 · 带球声的教学视频

[Windows 发布说明与源码](https://github.com/Luisliuu/DeepSnooker/releases/tag/studio-v0.7.1) · [macOS Beta 1 发布说明](https://github.com/Luisliuu/DeepSnooker/releases/tag/studio-v0.7.1-macos-beta.1)

打开 **导出**，勾选 **保留击球音效**，即可把现场录音随画面写入 MP4。需要另配旁白时可取消勾选。慢放会拉开两次碰撞的间隔，保持录音原有音高。先保存杆后机位，再切到俯视，在运镜中选择「首碰时从已存机位切到当前」，可在撞球瞬间切镜并定格一秒。[导出设置](DeepSnookerStudio/studio/README.md#素材规格与数据含义)

### 球桌细节与实录音效

按 **3** 从杆后看水平库顶、台呢包边和袋角弧线。打进一颗红球，再从不同机位回看这一杆。碰球声随撞击强弱变化，滚动声跟着球速减弱，能听到球从哪一侧落袋。3D 和同局 2D 都能离线播放[现场录音](DeepSnookerStudio/SOUND.md)。

### 球房与机位

| 克鲁斯堡风格赛场 | 公共球房 |
| --- | --- |
| [![比赛场的阶梯看台、解说席和实时计分吊屏](preview/theatre.jpg)](preview/theatre.jpg) | [![暖光吊灯下的主桌、邻桌和吧台](preview/hall.jpg)](preview/hall.jpg) |
| 从「球员入口」或「看台全景」取景。侧屏的球位会随回放更新，吊屏保留当前比分。 | 从「吧台方向」或「临窗卡座」取景。周围八张球桌仅作布景。 |

在 **工具 → 球杆与球房** 选择英式会所、克鲁斯堡风格或公共球房，按 **8** 看全景。重新打开面板可选专用机位。换场地会保留当前球位、比分和击球参数。Studio 0.7.1 和 2D 球房 0.14.1 共用物理引擎与 AI 分析，3D 完整版可切换到同一局的 2D 视图。

| **杆后看打点** | **落袋后跟拍** |
| --- | --- |
| ![从橄榄木球杆后方瞄准母球](preview/cue-view.jpg) | [![红球落入网兜，点击查看落袋慢放](preview/return.jpg)](preview/Pocket-Return.mp4?raw=1) |
| 在黑檀通杆、橄榄木和红花梨之间切换。按 **3** 看杆身木纹，按 **4** 近看 9.5 mm 皮头与黄铜箍。近景手架默认关闭。 | [看 7.5 秒慢放](preview/Pocket-Return.mp4?raw=1)。进球后选「接球滑道」，把时间轴拖到绿色进袋标记，调到 **0.1×** 看网兜回弹和球沿双轨滚动停靠。 |

三款台呢「经典绿呢」「拉绒绿呢」「蓝绿台呢」可以搭配任意木饰。它们只改变画面，台面摩擦参数保持不变。[查看更新记录](DeepSnookerStudio/CHANGELOG.md) · [拍摄与回放指南](DeepSnookerStudio/studio/README.md)

## 桌面版快速开始

1. 完整解压 ZIP。Mac 打开 `DeepSnooker Studio.app`。Windows 双击 `DeepSnookerStudio.exe`，独立 2D 版双击 `DeepSnooker.exe`。保留启动窗口，程序包自带运行时和模型。
2. 左上角选「人机对战 · 我先」或「人机对战 · AI 先」。从自由练习进入会开标准球局。六档水平从「入门」到「精控连杆」。
3. 单击球桌瞄准，按空格击球。按 **3** 进入杆后视角，左键横拖瞄准，竖拖升降镜头，松开换方向，Shift 加左拖微调。AI 连续得分时可暂停后续出杆，点「跳至落点」看结果。

| 想做什么 | 试一试 |
| --- | --- |
| 对战 | 双人计分或与 AI 对局，处理手中球、自由球、让杆和复位 |
| 练习 | 选择预设、拖球摆位、调整打点，查看力度百分比和母球初速 |
| AI 分析 | 对比试打次数、犯规和评价。点可用候选的「瞄准」预览线路，球位和比分保持不变 |
| 制作 | 3D 中切换八个机位，首碰暂停，逐帧查看，导出 PNG 或 MP4。视频可保留击球音效 |

<details>
<summary>展开完整 Studio 界面与拍摄快捷键</summary>

[![标准 22 球开球，AI 选择薄碰红球再将母球送回开球区。白色虚线是预测球路，圆环为预计停点。](preview/overview.jpg)](preview/DeepSnooker-Studio.mp4?raw=1)

*精控连杆的开球方案。白线是母球路线，金线是目标球路线，白圈标记母球预计停点。*

![Studio 的机位、预测线、力度、母球打点和回放时间轴](preview/studio.jpg)

**1** 全景，**2** 俯视，**3** 杆后，**4** 特写，**5** 侧视，**6** 跟随，**7** 手架，**8** 球房。**H** 净屏，**F** 全屏。其他视角下拖动环绕，双击聚焦。点「摆球」后拖动球。使用「制作」保存机位和导出。

[拍摄手册与导演接口](DeepSnookerStudio/studio/README.md) · [贴库](preview/rail.jpg) · [跳球](preview/jump.jpg) · [扎杆](preview/masse.jpg)
</details>

## 哪些击球细节更接近实战？

相比把加塞简化为固定偏角、把吃库简化为镜面反射的台球游戏，DeepSnooker 会沿着整条球路计算母球的速度和旋转。贴库或隔球架杆时，打点越低，往往越需要抬高杆尾。想让母球拉得远，还得考虑它撞上目标球时能保留多少后旋。

**低杆撞上红球，母球还会往前走吗？** [演示视频](preview/DeepSnooker-Studio.mp4?raw=1)第 12 秒把两杆直球放在一起慢放。两球球心相距 450 mm，力度固定为 2.7 q，仰角为 4.1°。只把打点从球心上方 12 mm 移到下方 12 mm，出杆 0.410 秒后，两次母球的位置就相差 **约 13.7 厘米**。

| 高杆跟进，低杆回拉 | 蓝球挡杆时，打点也会限制仰角 |
| --- | --- |
| ![同一时刻，上图的高杆母球已经跟进，下图的低杆母球正在回拉](preview/pair.jpg) | ![球杆从蓝球上方穿过，手架和杆尾随之抬高](preview/bridge-close.jpg) |
| 以首碰时的母球位置为准，高杆向前约 **87.5 mm**，低杆向后约 **49.2 mm**。 | 选「越球架杆」，开启「近景手架」后按 **7**。打点从低 4 mm 移到球心，再到高 7 mm，最低仰角依次为 **18.3°、16.2°、12.7°**。 |

看分屏下半部。出杆约 **143 毫秒**后，母球撞上红球，又向前滑了约 **1 毫米**。母球仍带着后旋，台呢摩擦使它减速，直到出杆约 **175 毫秒**后才开始回拉。把红球摆远一些再打，看看首碰时还剩多少后旋。

- **加塞与弧线**　选「加塞练习」，设为左塞 6 mm、仰角 10°。母球离杆时向右偏约 1.13°，随后向左弯。向前走 550 mm 后，1.0 q 的轻杆几乎回到瞄准线，1.5 q 仍偏右 **3.1 mm**，2.5 q 则偏右 **8.5 mm**。[查看挤压与弧线模型](DeepSnooker/docs/SQUIRT.md)
- **薄切与炸球**　两球接触处的摩擦会让目标球偏离球心连线，侧旋可以抵消或加强这种投掷效应。打散红球堆时，引擎在一毫秒内区分先后碰撞，把同时接触、彼此关联的球放在一起求解。[多球碰撞与验证](DeepSnooker/docs/MULTIBALL.md)
- **侧旋与吃库**　让母球以 1 m/s 垂直滚向直库。无侧旋时，母球沿原路弹回。触库时若还带有每秒两转的侧旋，反弹方向就会偏约 **6.7°**。把侧旋反过来，母球就偏向另一侧。[直库反弹模型](DeepSnooker/deepsnooker/physics/rails.py)
- **袋角与滚袋**　慢球擦过中袋时，引擎会跟踪球心下沉、袋沿支撑和袋角碰撞，算出球会落袋还是弹回台面。[中袋模型](DeepSnooker/deepsnooker/physics/middle.py)
- **跳球与扎杆**　在「跳球练习」中固定 50° 仰角，3.4 q 的母球在空中擦到蓝球，4.0 q 则越过蓝球，先落台再碰红球。换到「扎杆练习」，看母球沿弧线绕过蓝球。对战模式会判罚跳越障碍球的犯规。[三维轨迹测试](DeepSnooker/tests/test_elevated.py)

<details>
<summary>用 Python 复现三种力度下的左塞，查看初始偏角和横向位移</summary>

安装依赖后，在 `DeepSnooker` 目录运行。正值表示向左，负值表示向右。第一列为力度设定，第二列为离杆偏角（度），第三列为前进 550 mm 后相对瞄准线的偏移（毫米）。

```python
from deepsnooker.environment.room import Room

table = Room("spin")
for power in (1.0, 1.5, 2.5):
    shot = dict(azimuth_deg=90, drive=power, left_mm=6, elevation_deg=10)
    result = table.preview(shot, frames=True)
    angle = result["strike"]["deflection_deg"]
    offset = result["left_at_550_mm"]
    print(f"{power:.1f} q  {angle:+.2f}°  {offset:+.2f} mm")
```

</details>

**参数来源**　部分碰撞和袋口参数依据 **ShootersPool** 离线自由训练的回放轨迹拟合。上述球例采用 DeepSnooker 的标准台呢设置。模型尚未针对特定实体球桌标定。[碰撞实验](DeepSnooker/docs/COLLISION.md) · [袋口实验](DeepSnooker/docs/POCKETS.md) · [物理引擎源码](DeepSnooker/deepsnooker/physics/) · [教学分镜](DeepSnookerStudio/studio/LESSONS.md)

## AI 怎样决定下一杆

两个神经网络分别帮助 AI 选择瞄准角度、评估下一杆的走位。物理引擎试打候选路线，裁判处理计分、犯规和换手。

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

## 安装和开发

**[Mac 预发布版 0.7.1 Beta 1](https://github.com/Luisliuu/DeepSnooker/releases/tag/studio-v0.7.1-macos-beta.1)**　从苹果菜单打开「关于本机」，根据芯片或处理器选择上方的下载链接。应用含 3D、同局 2D 和 AI，采用临时签名，未经 Apple 公证。[SHA-256 校验表](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.7.1-macos-beta.1/SHA256SUMS.txt) · [安装说明](docs/MACOS.md)

Windows 10 / 11 x64 可直接使用便携包。三维画面需要支持 WebGL 2 的 Chrome 或 Edge，视频导出还需 H.264 编码支持。导出带声音的 MP4 时优先使用 AAC，其次使用 Opus。

| 发布说明 | Windows x64 | 源码 | SHA-256 |
| --- | --- | --- | --- |
| [Studio 0.7.1](https://github.com/Luisliuu/DeepSnooker/releases/tag/studio-v0.7.1) | [3D 与同局 2D](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.7.1/DeepSnookerStudio-0.7.1-win-x64.zip) | [完整仓库](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.7.1/DeepSnookerStudio-0.7.1-source.zip) | [Studio 校验表](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.7.1/SHA256SUMS.txt) |
| [DeepSnooker 0.14.1](https://github.com/Luisliuu/DeepSnooker/releases/tag/core-v0.14.1) | [独立 2D](https://github.com/Luisliuu/DeepSnooker/releases/download/core-v0.14.1/DeepSnooker-0.14.1-win-x64.zip) | [核心与 2D](https://github.com/Luisliuu/DeepSnooker/releases/download/core-v0.14.1/DeepSnooker-0.14.1-source.zip) | [核心校验表](https://github.com/Luisliuu/DeepSnooker/releases/download/core-v0.14.1/SHA256SUMS.txt) |

在下载目录运行 `Get-FileHash -Algorithm SHA256 .\DeepSnookerStudio-0.7.1-win-x64.zip`，将输出与对应校验表里的同名条目比对。其他 ZIP 请替换文件名。启动器未作数字签名。[查看所有版本](https://github.com/Luisliuu/DeepSnooker/releases)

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
- [DeepSnooker Web](DeepSnookerWeb/README.md)提供触屏和鼠标操作，为每位访客分配独立球桌。[源码启动、浏览器测试与 Cloudflare Tunnel 部署](DeepSnookerWeb/DEVELOPMENT.md)
- [项目文档](docs/README.md) · [开发规范](AGENTS.md) · [测试与贡献](docs/CONTRIBUTING.md) · [版本清单](versions.toml) · [发布验收](DeepSnooker/docs/RELEASE.md)

[按模块运行测试](docs/CONTRIBUTING.md)或复算[首页球例](preview/README.md)。快速评测只验证流程。公开源码缺少私有中袋数据，相关一项回归会跳过。服务通过 `GET /api/versions` 提供版本信息。

在 [DeepSnooker 核心目录](DeepSnooker/README.md)通过 `from deepsnooker.environment.room import Room` 创建球局。[核心包](DeepSnooker/deepsnooker/)将物理、规则、AI 和球房环境分开，原有的 snooker_room 等导入路径继续有效。查看[依赖关系和行为回归](docs/ARCHITECTURE.md)。

### 路线与限制

后续会继续检验多杆走位和攻防选择。详见[路线图](docs/ROADMAP.md)、[更新记录](docs/CHANGELOG.md)、[设计决策](docs/DECISIONS.md)和[已知问题](docs/KNOWN_ISSUES.md)。

手架接触为近似模拟，手部姿态不参与击球冲量计算。仓库不含第三方游戏、比赛录像、私人回放和原始采集目录。

## 使用与授权

本版本采用[非商业源码公开许可 1.1](LICENSE)。个人娱乐、学习、受限的非商业教学和研究可免费使用。免费分享非商业修改版源码或补丁时，请注明来源和改动，保留许可及署名，并显著标明非官方身份。

第三方对外开服（包括免费站点）、借项目投放广告或收取赞助和打赏、商业使用及商业 AI 训练或蒸馏，均须事先取得[相应书面授权](COMMERCIAL.md)。玩家自愿支持官方项目不获得额外权益。请勿冒充官方或暗示获得背书。[贡献者](docs/CONTRIBUTING.md)保留著作权，商业使用和再授权需另行明确同意。

**分享前请移除编译产物和权重。** 官方源码 ZIP 也含有模型权重。请引导用户到[官方发布页](https://github.com/Luisliuu/DeepSnooker/releases)下载便携包，到[官方权重目录](https://github.com/Luisliuu/DeepSnooker/tree/main/DeepSnooker/weights)获取模型。历史版本的授权范围不因本次变更而改变。

手部网格及贴图来自 [Mint Open Palm Hand](https://mint.gg/free-3d-models/open-palm-hand)，见 [CC0](DeepSnookerStudio/studio/vendor/open-palm.LICENSE.txt)、[Three.js](DeepSnookerStudio/studio/vendor/three.LICENSE.txt)、[mp4-muxer](DeepSnookerStudio/studio/vendor/mp4.LICENSE.txt) 及[第三方声明](THIRD_PARTY_LICENSES.md)。
