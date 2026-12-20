# DeepSnooker 核心文档

[返回核心首页](../README.md) · [打开 2D 球房](ROOM.md) · [运行实验](EXPERIMENTS.md) · [打包与验收](RELEASE.md)

## 从一杆球开始

| 要解决的问题 | 阅读顺序 |
| --- | --- |
| 如何设置球形、出杆并读取判罚？ | [球房操作、Python 和 HTTP 接口](ROOM.md) → [双球试验台](LAB.md) |
| 怎样复算母球轨迹？ | [离线计算](PHYSICS.md) → [轨迹后端](ENGINE.md) → [多球碰撞](MULTIBALL.md) → [混合事件调度](HYBRID.md) |
| 加塞后为什么偏离瞄准线？ | [侧旋与高低杆](SPIN.md) · [挤压与弧线](SQUIRT.md) · [偏心与力度](CURVE.md) · [同一击点的十杆对照](DRAW.md) |
| 怎样检查碰撞与入袋？ | [单红球碰撞](COLLISION.md) · [袋角与连续碰库](POCKETS.md) · [中袋与慢速滚袋](MIDDLE.md) |
| AI 怎样选杆，如何比较两个版本？ | [人机球手](PLAYER.md) → [出杆与走位分布](SPREAD.md) → [固定种子配对评测](BENCHMARKS.md) |

## 实验记录与数据来源

- [历史实验入口](EXPERIMENTS.md)汇总命令与输出位置。[Line 阵型](LINE.md)记录一次具体练习，比较 AI 时请使用配对评测。
- [离线训练记录](TRAINING.md)、[长按控制](CONTROLS.md)和[出杆参数读取](INPUTS.md)描述第三方游戏观测，不能作为真实球桌的标定结果。
- [风格训练方案](STYLE.md)、[录像线索](STYLE_SOURCES.md)和[数据来源审查](review/README.md)记录数据准备工作。原始录像和私人回放由持有人保管。
- [早期任务记录](ROADMAP.md)及带版本号的实验报告保留当时的参数、结论和局限。复算前请核对版本与输入文件。
