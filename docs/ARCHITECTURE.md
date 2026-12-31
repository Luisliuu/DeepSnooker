# DeepSnooker 工程结构

`DeepSnooker/` 是 Python 源码根目录。核心包 [deepsnooker](../DeepSnooker/deepsnooker/) 位于这里，两个应用和命令行工具都直接使用它。独立启动的进程各有球局。Studio 和它的 /flat 页面共用同一个 Session。

[Web 服务器预览版](../DeepSnookerWeb/README.md) 使用独立的 Waitress 入口。一个进程保留多张球桌。每个浏览器通过会话 Cookie 和网页标识访问自己的 StudioSession，同一个浏览器下的 3D、/flat 和 /play 共用该会话。桌面启动器仍只绑定本机，并保留原来的训练和镜头接口。[开发与测试](../DeepSnookerWeb/DEVELOPMENT.md)

[好友约战](../DeepSnookerWeb/friends.py) 使用独立席位 Cookie 和同一个房间内的 StudioSession。两位玩家共用一个桌位，双方准备后由服务端分配开球方。/duel 复用玩家视图，/api/friend/ 校验席位、版本和轮次。服务器统一计算球路、裁判结果与限时判罚，浏览器按版本拉取状态、播放上一杆。独立观战码绑定只读席位。球杆位置按序号单独传递，浏览器插值展示，临时姿态不会写进物理状态。默认单进程模式下重启会结束好友房间，个人球局存档互相独立。

[滚动发布模式](../DeepSnookerWeb/ROLLOUT.md) 由固定网关统一分配计算名额，使用独立进程运行两个发布版本。SQLite 保存带版本的服务端局面、席位摘要和随机状态。网关按球局路由，切换默认版本时保持旧局，只有玩家从大厅确认新开局时才迁移个人桌。进程重启后用原程序和原会话恢复。网页端签名存档继续为个人局提供恢复入口。

## 一杆球的路径

1. [Room](../DeepSnooker/deepsnooker/environment/room.py) 接收击球动作或者请求 AI 规划。人工、AI 和训练共用出杆参数、挡杆判定和结算流程。
2. [决策控制器](../DeepSnooker/deepsnooker/ai/planning/player.py) 先处理自由球、重打等选择，再调用进攻、防守或多杆搜索。规划器接收模拟函数，在独立局面上试算。
3. [轨迹求解器](../DeepSnooker/deepsnooker/physics/engine.py) 计算实际杆姿、初速度和旋转。运动推进、库边和袋口处理、多球接触各有独立模块。legacy 和 hybrid 共用同一组物理参数。
4. [裁判](../DeepSnooker/deepsnooker/rules/referee.py) 根据首碰、落袋、犯规与原球局生成下一状态。预览不提交，正式出杆成功后由 Room 一次提交。
5. [球房服务](../DeepSnooker/room_server.py) 和 [Studio 服务](../DeepSnookerStudio/studio/serve.py) 向客户端提供状态与轨迹。三维手架仅用于表现，不参与碰撞求解。接口示例见[球房指南](../DeepSnooker/docs/ROOM.md)。

## 模块和依赖

箭头从调用方指向依赖方。物理和规则层均可脱离 AI、模型文件及前端使用。

```mermaid
flowchart TD
    UI[2D / Studio / 训练工具] --> Room[environment.room]
    Room --> Control[ai.planning.player]
    Room --> Ref[rules.referee]
    Room --> Physics[physics.engine]
    Control --> Search[ai.planning.breaks]
    Control --> Options[attack / defence]
    Search --> Options
    Search --> Value[ai.evaluation]
    Control --> Value
    Value --> Models[ai.models]
    Options --> Candidates[ai.candidates / routes]
    Models --> Routes[ai.routes]
    Ref --> State[rules.state / visibility / placement]
    State --> Support[physics.boundary]
    Physics --> Support
    Physics --> Contacts[physics.contacts]
    Contacts --> Support
    Support --> Flight[physics.flight]
```

| 目录 | 维护范围 |
| --- | --- |
| [common](../DeepSnooker/deepsnooker/common/) | 球路几何、出杆参数 Stroke、执行误差 Player |
| [physics](../DeepSnooker/deepsnooker/physics/) | 球杆限制、击球、运动、碰撞、球台支撑、袋口、事件调度与轨迹输出 |
| [rules](../DeepSnooker/deepsnooker/rules/) | 球局字段、合法目标、计分、D 区摆放、彩球复位、遮挡与判罚 |
| [ai](../DeepSnooker/deepsnooker/ai/) | 档位和误差限制、候选球形、球路生成 |
| [ai/models](../DeepSnooker/deepsnooker/ai/models/) | 进球及走位网络推理。权重仍放在核心目录下的 weights，首次推理时加载 |
| [ai/evaluation](../DeepSnooker/deepsnooker/ai/evaluation/) | 连杆价值、局面评估和同条件击球试算 |
| [ai/planning](../DeepSnooker/deepsnooker/ai/planning/) | 进攻、防守、解球、多杆搜索、练习选杆和决策控制 |
| [environment](../DeepSnooker/deepsnooker/environment/) | 球形、演示杆、状态提交、预览和撤销 |

## 兼容边界

- 应用和训练代码请直接导入包，例如 `from deepsnooker.environment.room import Room`。旧路径如 snooker_room、sp_rules、sp_player 和 sp_position 转发到同一模块实例，保持类身份、权重缓存和走位网络消融开关一致。
- sp_motion、sp_evidence、sp_spread 保留原有实验入口。运行时从物理包或 common 取得基础函数。sp_collision 是离线观测分析工具，实际碰撞计算位于 physics/impact.py、multiball.py 和 contacts.py。
- 模型层不得引用规划或评价层，评价层不得反向引用规划层。物理和裁判不引用 Room。核心包只依赖标准库、NumPy 和包内模块。禁止通过函数内导入绕开这些约束。
- 添加运行时模块时同步更新[源码清单](../DeepSnooker/tools/source-files.txt)。[构建脚本](../DeepSnooker/tools/release.py)中的 core_files 供两套便携程序共用。离线分析和大规模训练代码仍留在包外。

## 回归检查

[架构测试](../DeepSnooker/tests/test_architecture.py)解析静态导入，包含方法和函数内部的导入，检查依赖方向、循环、导入副作用和打包文件。动态拼接模块名不在静态检查范围内。

[行为对比工具](../DeepSnooker/tools/compare_behavior.py)使用同一 Python、NumPy 和单线程设置分进程执行两个源码版本。CI 的参考版本是 [Phase 1 的 813d780](https://github.com/Luisliuu/DeepSnooker/commit/813d780f92325f08bd08ac636dd6db5ed6548bfc)。比较 13 套球形在两种求解器下的完整出杆结果、6 档 AI 实际出杆、3 个战术决策和 1 个带波动的试算，逐项核对规范化 JSON 的 SHA-256。 对照和 README 的历史示例显式使用原始挤压量的 `standard` 球杆。Phase 1 未输出的台面分与追分上限由旧局面独立推导，保留全部原字段。游戏默认 `auto` 的挤压减半由 `test_squirt.py` 另行检验。

现阶段预期 36 项完全一致。后续有意改变物理或策略时，应先说明具体差异，提供新的专项回归和[配对结果](../DeepSnooker/docs/BENCHMARKS.md)，经审阅后更新 CI 参考提交。保留历史报告与标签。
