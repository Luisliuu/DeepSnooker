# <img src="preview/mark.svg" width="38" alt=""> DeepSnooker

**在 3D 球桌上练球、对战，逐帧复盘每一次碰撞。** 六档 AI 会根据比分和球形选择进攻或防守，部分档位能规划未来三杆。自研物理引擎模拟击球、滑滚转换、旋转、连续碰库和多球碰撞。

[**中文官网**](https://direct.deepsnookerstudio.com/)　·　[**新手教程**](https://direct.deepsnookerstudio.com/practice?mode=tutorial)　·　[训练模式](https://direct.deepsnookerstudio.com/practice)　·　[在线对战](https://direct.deepsnookerstudio.com/match)　·　[下载与申请](#下载与申请)　·　[文档](docs/README.md)　·　[English site](https://direct.deepsnookerstudio.com/en)　·　[English README](docs/README_EN.md)

[![DeepSnooker Studio 0.7.1 比赛场杆后视角。点击查看 66 秒实机宣传片，含双语字幕和击球声。](preview/studio-banner.jpg)](preview/Studio-0.7.1.mp4?raw=1)

## 在网页上打出第一杆

用手机或电脑打开[新手教程](https://direct.deepsnookerstudio.com/practice?mode=tutorial)，无需注册。可以从「第一杆跟练」开始，也可以直接选「认识球桌」「打点与抬杆」或「视角与绕台」。跟练会使用个人练习桌。想保留当前球局，可以先查阅[操作手册](https://direct.deepsnookerstudio.com/docs#guide)。搜索控件、对比三档力度的模拟球路都不占桌。

1. **瞄准**　左右拖动台面调整方向。点右上角的问号，选择「认识球桌」，再点控件查看用法。
2. **预览或出杆**　点按力度尺只预设力度。选择完整模拟时，可以先看预测球路，再点「击球」或取消。直接向下回拉金色杆把，松手就会出杆。
3. **重复练习**　进入[训练模式](https://direct.deepsnookerstudio.com/practice)，选择自由练习或五套经典球形。每套都可从左下角手动摆球，停球后可撤回上一杆或重新开始。只有落袋或飞出台面的彩球才会自动回点。

[仿真分析](https://direct.deepsnookerstudio.com/studio) · [66 秒实机宣传片](preview/Studio-0.7.1.mp4?raw=1) · [中英文切换说明](DeepSnookerWeb/english/README.md)

## 在线对战

[对战模式](https://direct.deepsnookerstudio.com/match)支持人机对战、同屏双人和[好友约战](https://direct.deepsnookerstudio.com/match#friends)。分享房间号或邀请链接，双方就能看到彼此瞄准、运杆和出杆。房间支持击球倒计时，观众使用独立链接，无法查看双方的文字聊天。

获判自由球并选择自己打时，可以手动指定替代球。留在「自动」时，游戏根据首碰判断是否使用替代球。打进合法替代球按原目标的分值计分。

### 游客和账号

- **游客**可以参加新手跟练、自由练习和固定球形练习，进度仅保存在当前浏览器。好友约战需要双方登录，打开邀请链接登录后会返回原邀请。
- **[邮箱账号](https://direct.deepsnookerstudio.com/account)** 可以在不同设备上恢复最近 12 条个人练习、人机和同屏对局存档。好友房和观战席位保留在原房间。已用邮箱玩过的玩家可用原邮箱首次设密，保留资料和存档。
- 注册、首次设密和找回密码时，页面会在发验证码前列出要求。新密码为 **8–128 个字符**，至少 4 个不同字符，大小写按同一个字符计。支持中文和空格，无需混用数字、字母和符号。平时用密码登录，无需每次收邮件。

### 辅助线与正式击球

支持 WebAssembly 的浏览器会在本地预演球路、检查挡杆。模块不可用或计算超时时，页面会请求服务器试算。**正式击球、挡杆复核、判罚和 AI 应手由服务器计算**。大力击球、连续碰库和密集球堆可能放大停点误差。[预测模型与误差测试](DeepSnookerWeb/lite/RESULTS-V2.md)

服务器优先处理玩家出杆，复用相同局面的 AI 计算结果。一次隔离短测模拟 24 桌标准 AI 和 16 桌练习，每桌约 11 秒一次操作。不同球位组的服务端响应时间 P95 为玩家出杆 **0.79 秒**、AI 应手 **2.37 秒**。测试不含公网往返、浏览器绘制或长局后半程。[测试条件与完整结果](DeepSnookerWeb/lite/AI-CAPACITY.md)

[运营与部署](DeepSnookerWeb/README.md) · [账号与云存档](DeepSnookerWeb/email_preview/gateway/README.md) · [公告管理](DeepSnookerWeb/deploy/noticeboard/publisher/README.md) · [更新记录](docs/CHANGELOG.md)

<a id="下载离线版"></a>

## 下载与申请

**软件申请与商务合作**　独立离线游戏 0.8.1（Windows、Android）已关闭公开下载。官网通过邮件受理 Studio 和独立版申请，请向 [luis.liu1830@gmail.com](mailto:luis.liu1830@gmail.com) 说明所需软件、操作系统及版本和具体用途。商务合作请简述来意、合作方向和需求。下方是 GitHub 保留的已发布版本。

**离线游戏**内置中英文新手教程、操作手册和六种练习球形，无需登录。好友约战与观战请使用在线版。

**Studio** 启动窗口的「离线游戏」使用独立练习桌，保留原有分析球局。Studio 0.8.1 和 2D 球房 0.15.0 共用物理引擎和 AI。请完整解压 ZIP 后再启动。近期的账号、公告和浏览器预测更新见官网和当前源码。

| 系统 | 官方下载 | 启动方式 |
| --- | --- | --- |
| Windows 10 / 11 x64 | [**Studio 0.8.1**](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.8.1/DeepSnookerStudio-0.8.1-win-x64.zip) | 双击 `DeepSnookerStudio.exe` |
| Windows x64 · 仅 2D | [DeepSnooker 0.15.0](https://github.com/Luisliuu/DeepSnooker/releases/download/core-v0.15.0/DeepSnooker-0.15.0-win-x64.zip) | 双击 `DeepSnooker.exe` |
| macOS 14+ · Intel | [**Studio 0.8.1**](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.8.1/DeepSnookerStudio-0.8.1-macOS-x86_64.zip) | 打开 `DeepSnooker Studio.app` · [Mac 安装说明](docs/MACOS.md) |

Windows 程序未签名，Intel Mac 版未经 Apple 公证。[0.8.1 校验表](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.8.1/SHA256SUMS.txt) · [Apple 芯片旧版 0.8.0 Beta 1](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.8.0-macos-beta.1/DeepSnookerStudio-0.8.0-macOS-arm64.zip) · [所有版本与源码](https://github.com/Luisliuu/DeepSnooker/releases)

**用 Studio 练球**　按 **3** 到杆后瞄准，按住 **Shift** 拖动微调，按 **空格** 击球。按 **2** 看俯视回放，对照预测白圈和母球实际停点。[完整快捷键](docs/GUIDE.md#桌面版快速开始) · [拍摄与导出](DeepSnookerStudio/studio/README.md)

## AI 怎样决定下一杆？

神经网络辅助选择击球角度和评估走位，物理引擎逐一试打候选线路，裁判计算得分与犯规。下面两组实机回放分别展示比分和母球停点对选杆的影响。

### 同一杆粉球，落后 12 分和 16 分有什么区别？

台面只剩粉球和黑球，共 13 分。**落后 12 分**时，清台可以反超 1 分，标准档 AI 选择进攻粉球。**落后 16 分**时，即使清台仍差 3 分，AI 改打防守，让母球碰库回到远端，争取对手犯规。

![相同球位下，左侧 AI 将粉球打入中袋，右侧 AI 选择防守，母球碰库后回到远端。](preview/endgame.gif)

### 预演三杆，为什么第三杆换了目标？

「精控连杆」最初规划的是 **红球 15 → 粉球 → 红球 6**。第二杆打进粉球后，母球没有停在预计位置。AI 根据新的球形重新计算，改打 **红球 4**，三杆共得 8 分。

![连续实打三杆，红球 15 入底袋，粉球和红球 4 先后入中袋。](preview/three-shots.gif)

[查看预演线路](preview/planning.jpg) · [决策面板](docs/GUIDE.md#ai-怎样决定下一杆) · [AI 评测](docs/GUIDE.md#ai-评测) · [复现这两组球例](preview/README.md)

## 从杆头打点到红球落袋

| [高低杆对照](docs/GUIDE.md#哪些击球细节更接近实战) | [袋口与回球滑道](docs/GUIDE.md#球桌细节与实录音效) |
| --- | --- |
| ![同一杆直球，上方高杆母球跟进，下方低杆母球回拉。](preview/follow-draw.gif) | ![红球落入底袋，穿过网兜，沿金属滑道滚向挡头。](preview/ball-return.gif) |
| 力度和仰角保持不变，打点分别在球心上、下 12 毫米。出杆后 0.410 秒，两次母球位置相差约 **13.7 厘米**。 | 换到袋外机位，可以继续跟拍红球落入网兜、滚上滑道、碰到挡头的全过程。 |

Studio 提供三种球房和八个机位。可以在首碰时暂停、逐帧查看旋转和碰撞，再导出带击球声的教学视频。[查看全部实机镜头与参数](preview/README.md)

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
