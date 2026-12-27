# DeepSnooker 文档

[中文首页](../README.md) · [English overview](README_EN.md) · [官方下载与校验文件](https://github.com/Luisliuu/DeepSnooker/releases) · [已知问题](KNOWN_ISSUES.md)

## 体验与教学

[操作与实验指南](GUIDE.md) · [Player and experiment guide](GUIDE_EN.md) · [离线包与校验](GUIDE.md#安装和开发)

| 目标 | 入口 |
| --- | --- |
| 浏览器直接试打 | [人机或双人对战](https://direct.deepsnookerstudio.com/match) · [摆球练习](https://direct.deepsnookerstudio.com/practice) · [操作指南](https://direct.deepsnookerstudio.com/docs) |
| 在电脑上离线使用 | [Studio 下载与启动](../DeepSnookerStudio/README.md) · [Mac 安装与自检](MACOS.md) · [独立 2D 球房](../DeepSnooker/README.md) |
| 看懂球路和判罚 | [球房手册](../DeepSnooker/docs/ROOM.md) · [AI 选杆](../DeepSnooker/docs/PLAYER.md) · [实机球例](../preview/README.md) |
| 拍摄教学视频 | [机位与逐帧回放](../DeepSnookerStudio/studio/README.md) · [分镜示例](../DeepSnookerStudio/studio/LESSONS.md) · [MP4 与音轨](../DeepSnookerStudio/studio/README.md#素材规格与数据含义) |

## 代码与实验

| 目录 | 职责 | 从哪里读起 |
| --- | --- | --- |
| [DeepSnooker](../DeepSnooker/) | 物理、规则、AI、球局状态与 2D 界面 | [核心文档索引](../DeepSnooker/docs/README.md) · [Room 接口](../DeepSnooker/docs/ROOM.md) · [模型与评测](../DeepSnooker/docs/BENCHMARKS.md) |
| [DeepSnookerStudio](../DeepSnookerStudio/) | 3D 球房、相机、音效与视频导出 | [拍摄与脚本控制](../DeepSnookerStudio/studio/README.md) · [录音来源](../DeepSnookerStudio/SOUND.md) |
| [DeepSnookerWeb](../DeepSnookerWeb/) | 网页操作、独立会话与服务部署 | [托管指南](../DeepSnookerWeb/README.md) · [本地开发和测试](../DeepSnookerWeb/DEVELOPMENT.md) |
| [preview](../preview/) | 首页实机图片、视频与可复算球例 | [数据说明](../preview/README.md) · [复核脚本](../preview/check.py) |

从[项目架构](ARCHITECTURE.md)追踪一杆球的计算过程。[设计决策](DECISIONS.md)说明模块划分和接口兼容策略。修改代码前请阅读[开发规范](../AGENTS.md)和[测试与提交指南](CONTRIBUTING.md)。

## 版本与维护

- [开发分支与发布版本](BRANCHES.md)说明两条开发线的功能和对照方式。[反馈问题与建议](https://github.com/Luisliuu/DeepSnooker/issues/new/choose)时，请注明版本或提交号。

- [版本清单](../versions.toml)对应当前源码。[项目更新记录](CHANGELOG.md)与 [Studio 更新记录](../DeepSnookerStudio/CHANGELOG.md)按版本列出变化。
- [项目路线图](ROADMAP.md) · [网页操作改造计划](PLAY.md) · [构建与验收](../DeepSnooker/docs/RELEASE.md)
- [限制性非商业源码公开许可 1.2](../LICENSE) · [模型权重许可](../DeepSnooker/weights/MODEL_LICENSE.md) · [授权范围与申请](../COMMERCIAL.md) · [贡献者许可协议](../CLA.md) · [第三方声明](../THIRD_PARTY_LICENSES.md)
