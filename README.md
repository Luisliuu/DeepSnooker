# <img src="preview/mark.svg" width="38" alt=""> DeepSnooker

**和六档 AI 打一局斯诺克，换到俯视角看它为什么这样出杆。** 你可以摆球练走位、逐帧回看碰撞，也能把一杆球剪成带现场击球声的教学视频。

[**在线对战**](https://direct.deepsnookerstudio.com/match)　·　[**自由练习**](https://direct.deepsnookerstudio.com/practice)　·　[下载离线版](#下载离线版)　·　[60 秒实机演示](preview/DeepSnooker-Studio.mp4?raw=1)　·　[文档](docs/README.md)　·　[English](docs/README_EN.md)

[![从球杆后方瞄向蓝球，远处是比赛场的看台和记分屏。点击进入练习桌。](preview/cue-view.jpg)](https://direct.deepsnookerstudio.com/practice)

**第一杆**　在手机或电脑浏览器中横拖台面瞄准，向下回拉金色杆把，松手出杆。免登录，可与 AI 对战或两人在同一台设备上轮流击球。[网页版操作指南](https://direct.deepsnookerstudio.com/docs) · [仿真分析](https://direct.deepsnookerstudio.com/studio)

## 下载离线版

想在同一局里切换 3D 和 2D，选 Studio。Studio 0.7.1 和 2D 球房 0.14.1 共用物理引擎和 AI。下载后请完整解压，保留程序旁的文件夹。

| 系统 | 官方 ZIP | 启动方式 |
| --- | --- | --- |
| Windows 10 / 11 x64 | [**Studio 0.7.1**](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.7.1/DeepSnookerStudio-0.7.1-win-x64.zip) | 双击 `DeepSnookerStudio.exe` |
| Windows x64 · 仅 2D | [DeepSnooker 0.14.1](https://github.com/Luisliuu/DeepSnooker/releases/download/core-v0.14.1/DeepSnooker-0.14.1-win-x64.zip) | 双击 `DeepSnooker.exe` |
| macOS 14+ · Studio 0.7.1 Beta 1 | [Apple 芯片](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.7.1-macos-beta.1/DeepSnookerStudio-0.7.1-macOS-arm64.zip) · [Intel](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.7.1-macos-beta.1/DeepSnookerStudio-0.7.1-macOS-x86_64.zip) | 打开 `DeepSnooker Studio.app`，参阅 [Mac 安装说明](docs/MACOS.md) |

Windows 启动器未签名，Mac 测试版未经 Apple 公证。请按[校验指南](docs/GUIDE.md#安装和开发)比对下载文件的 SHA-256。[所有版本与源码](https://github.com/Luisliuu/DeepSnooker/releases)

**用 Studio 练球**　按 **3** 到杆后瞄准，按住 **Shift** 拖动微调，按 **空格** 击球。按 **2** 看俯视回放，对照预测白圈和母球实际停点。[完整快捷键](docs/GUIDE.md#桌面版快速开始) · [拍摄与导出](DeepSnookerStudio/studio/README.md)

## 台上还剩 13 分，为什么不进攻？

只剩粉球和黑球。把球放在完全相同的位置，只改比分，标准档 AI 就会换一种打法。

| 平分时，进攻粉球 | 落后 16 分时，碰库防守 |
| --- | --- |
| ![粉球走向中袋](preview/attack.jpg) | ![母球碰库后回到远端](preview/safety.jpg) |
| 连进粉球和黑球就能赢。即使落后 12 分，AI 仍选进攻。 | 清台也差 3 分。AI 尝试给对手留下难球，争取罚分。 |

神经网络帮助选择角度和评估走位，物理引擎试打候选线路，裁判计算得分和犯规。部分档位能预演三杆，每打完一杆都会根据实际落点重新选球。[查看决策面板与模拟评测](docs/GUIDE.md#ai-怎样决定下一杆) · [复现这个球形](preview/README.md)

**换一个打点试试。** 在[高低杆对照](docs/GUIDE.md#哪些击球细节更接近实战)中，保持力度和仰角不变，只把打点从球心上方 12 毫米移到下方 12 毫米。出杆后 0.410 秒，两次模拟的母球位置已相差约 **13.7 厘米**。

## 从源码启动

推荐 Python 3.12 和支持 WebGL 2 的浏览器。在仓库根目录、新建的虚拟环境中运行以下命令，打开终端显示的本机地址。

```sh
python -m pip install -r DeepSnooker/requirements.txt
python DeepSnookerStudio/studio/serve.py --no-open
```

| 想做什么 | 从哪里开始 |
| --- | --- |
| 研究击球、判罚和 AI | [核心包](DeepSnooker/README.md) · [Room 接口](DeepSnooker/docs/ROOM.md) · [评测方法](DeepSnooker/docs/BENCHMARKS.md) |
| 修改 3D 画面或网页操作 | [Studio](DeepSnookerStudio/README.md) · [Web](DeepSnookerWeb/README.md) · [本地测试](DeepSnookerWeb/DEVELOPMENT.md) |
| 查找开发中的功能 | [六个开发分支](docs/BRANCHES.md) · [架构](docs/ARCHITECTURE.md) · [更新记录](docs/CHANGELOG.md) |
| 报告问题或贡献代码 | [已知问题](docs/KNOWN_ISSUES.md) · [提交反馈](https://github.com/Luisliuu/DeepSnooker/issues/new/choose) · [测试与贡献](docs/CONTRIBUTING.md) |

[![主分支自动测试](https://github.com/Luisliuu/DeepSnooker/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Luisliuu/DeepSnooker/actions/workflows/ci.yml)　[项目文档](docs/README.md) · [版本清单](versions.toml) · [开发规范](AGENTS.md)

## 使用与授权

当前源码采用 **[DeepSnooker 非商业源码公开许可 1.1](LICENSE)**。个人娱乐、学习和受限环境中的非商业教学与研究可免费使用。[模型权重另有条款](DeepSnooker/weights/MODEL_LICENSE.md)，历史版本按各自随附许可使用。

- 免费分享非商业修改版源码或补丁时，请注明 DeepSnooker、Luisliuu 和[官方仓库](https://github.com/Luisliuu/DeepSnooker)，说明改动，保留署名和许可，显著标明非官方身份。请移除编译产物和权重，官方源码 ZIP 也包含权重。
- 第三方对外开服（包括免费站点）、广告、赞助或打赏、商业使用、商业 AI 训练或蒸馏，以及分发程序包或权重，须事先取得[相应书面授权](COMMERCIAL.md)。自愿支持官方项目不会获得额外权益。

[贡献者权利](docs/CONTRIBUTING.md) · [官方模型](DeepSnooker/weights/) · [第三方组件与素材声明](THIRD_PARTY_LICENSES.md)
