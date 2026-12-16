# 工程入口与模块边界

| 层 | 入口与依赖 |
| --- | --- |
| 物理 | DeepSnooker/sp_engine.py 协调运动、碰撞、库边和袋口。sp_clearance.py 在出杆前计算可行仰角 |
| 规则与状态 | sp_rules.py 处理裁判判定。snooker_room.Room 管理球位、计分、撤销和动作 |
| 规划 | sp_player.py 生成候选与策略。sp_breaks.py 搜索多杆，sp_cue_net.py 和 sp_position.py 负责推理 |
| 客户端 | room_server.py 提供本机接口和 2D 资源。DeepSnookerStudio/studio/serve.py 复用 Session 并附加导演接口 |
| 三维 | scene.js 渲染，director.js 处理交互，rig.js 求解指骨，hand.js 绑定网格。手架不改变裁判结果 |
| 工具 | manage.py、room_train.py 和 tools 下的训练与评测脚本负责离线实验，构建见 [发布指南](DeepSnooker/docs/RELEASE.md) |

两套源码目录保持同级。运行中的 Studio 与其 /flat 页面共享一个 Session，单独开启的进程拥有不同球局。后端接口见[球房指南](DeepSnooker/docs/ROOM.md)。

sp_player 与 sp_breaks、sp_position 目前存在延迟导入形成的依赖环。先固定行为测试和基准，再依次抽取几何、候选与误差模型。保留旧导入路径直至源码与便携包通过同一组验收。
