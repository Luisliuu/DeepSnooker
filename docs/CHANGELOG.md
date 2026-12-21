# 更新记录

## 2026-12-22 · 香港直连站

- 从[正式入口](https://direct.deepsnookerstudio.com/)进入对战或训练。四边控件、全屏、打点盘、力度曲线、三种辅助方式和比分提示适配触屏与鼠标。
- 杆后视角可前后移动各 20 厘米。球桌设置中可实时预览、锁定和复位。
- 更新台呢、光照和球底阴影。球声随滑动、转动和接触强度变化。增加三首原创器乐曲和本机音乐播放功能。
- 静态资源按版本缓存。首个球局读取中断时可自动重试一次。服务端回收闲置桌位，在容量允许时暂存离桌进度。

## 2026-12-21 · Studio 0.7.1

- 教学视频可选立体声音轨。首碰切镜、定格、慢放、裁剪和高低杆对照共用成片时间轴。详见 [Studio 导出指南](../DeepSnookerStudio/studio/README.md#素材规格与数据含义)。
- [Windows x64 正式版与源码](https://github.com/Luisliuu/DeepSnooker/releases/tag/studio-v0.7.1)及 [macOS Beta 1](https://github.com/Luisliuu/DeepSnooker/releases/tag/studio-v0.7.1-macos-beta.1) 均使用核心 0.14.1。Mac 提供 Apple 芯片和 Intel 两种版本。

## 2026-12-20 · Studio 0.7.0

- Windows 和 Mac 同步网页版的台呢、水平库顶、中袋与底袋建模。出杆、碰撞、滚动和落袋采用随包的现场录音。
- 核心保持 0.14.1。详见 [Studio 更新记录](../DeepSnookerStudio/CHANGELOG.md) 和 [Mac 安装说明](MACOS.md)。

## DeepSnooker Web · 在线预览

- [网页版](https://deepsnookerstudio.com/)提供对战、训练和仿真分析。手机和电脑可用同一套回拉操作，支持自由摆球、调节打点与抬杆、绕台观察和多机位回放。
- 更新台呢和水平库顶，调整中袋、底袋与库边的衔接。碰球、碰库和落袋音效随击球过程播放。[录音来源](../DeepSnookerStudio/SOUND.md)
- 不同浏览器各有独立球桌。可在本机或局域网运行，也可通过同机网关提供 HTTPS 访问。[部署与验收](../DeepSnookerWeb/DEVELOPMENT.md)

## 2026-12-18 · Studio 0.6.0

- 可选择三款球杆、台呢和木饰，近景手架默认关闭。新增克鲁斯堡风格比赛场和公共球房的专用取景，按 8 查看全景。
- 落袋后可回看网兜形变、沿滑道滚动及停球，录制视频时保留这段动作。
- Windows x64 正式版和 macOS 14+ 双架构 Beta 1 共用核心 0.14.1。详见 [Studio 更新记录](../DeepSnookerStudio/CHANGELOG.md)。

## 2026-12-16 · Studio 0.5.1

- 杆后使用左键横拖瞄准、竖拖升降，松开后可换方向。其他机位使用左键环绕，避免与浏览器右键手势冲突。
- 摆球时保留右键单击删除目标球，右键拖动不会删球。核心继续使用 0.14.1。

## 2026-12-16 · Studio 0.5.0 与 Core 0.14.1

- 3D、2D 共用工作模式和 AI 分析面板。支持计分对局只读试算、候选瞄准和本杆跟踪。新增轨迹首帧速度字段，保留原有出杆、裁判与选杆算法。
- 远景自动收起手架，标记预测停点。新增[中英文实机展示、视频和评测](../preview/README.md)。

### Engineering Phase 2

- 将核心拆为 common、physics、rules、ai 和 environment。两个应用共用相同的运行时清单和 Room。
- 提取出杆参数、候选、球路、进攻和防守、局面评价及多杆搜索。解除球手控制器、走位推理和多杆搜索之间的循环依赖。
- 保留旧版导入和命令行入口。增加依赖方向、打包边界、模型按需加载及跨版本行为检查。
- 物理参数、裁判规则、策略预算和正式权重不变。

### Engineering Phase 1

- 修复嵌套仓库的 Git 追溯。集中配置核心、Studio、模型和协议版本，增加静态文档与权重校验。
- 引入分支协作规范、自动化测试、统一实验元数据和固定 AI 评测。
- 保留 0.14.0 和 0.4.0 的物理、规则与推理行为。

## 2026-12-16 · Core 0.14.0 与 Studio 0.4.0

首次公开快照 d0b1c28。包含障碍球挡杆、骨骼手架、连续镜头与教学视频导出。详见 [Studio 更新记录](../DeepSnookerStudio/CHANGELOG.md)。
