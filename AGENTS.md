# DeepSnooker 开发指南

目标是可验证的斯诺克模拟、教学和决策研究。优先保持现有球局、回放和外部接口兼容。

## 开始任务

1. 从仓库根目录读 [架构](docs/ARCHITECTURE.md)、[已知问题](docs/KNOWN_ISSUES.md) 和相关模块的测试。查看 git status 与当前分支，保留其他人的修改。
2. 选择一个可独立验证的问题。使用 feature/、fix/ 或 experiment/ 短期分支，按功能拆分提交。合并前核实目标 SHA 的 CI 结果。
3. 版本以 versions.toml 为准。修改后运行 python DeepSnooker/ds_versions.py --write，历史报告、历史得分和既有标签保持不变。

## 边界

- 物理计算保持与界面无关，规则裁判不依赖 AI。2D 与 Studio 共用 Room 和受约束的实际杆姿。
- 推理不能隐式启动训练、下载模型或覆盖正式权重。只提交经过评测的固定权重，保留来源与 SHA-256。
- 修改物理要补回归，保留精度阈值。修改 AI 要用相同球形、种子、波动和预算做配对对照。分开报告截断、异常与正常完局。
- 合成数据明确标注。不得把模拟、第三方游戏观测或离线试验当作真实比赛测量。录像、私人回放、凭据和未筛选的实验文件只留在授权存储。
- 保留失败与中断记录。勿用成功样本覆盖原运行目录。公共测试仅可按事先声明的数据依赖跳过。

## 核心包

新代码从 DeepSnooker/deepsnooker 导入。包内禁止回引顶层兼容入口。保持 common、physics、rules、ai、environment 的单向依赖。新增运行时文件要更新 DeepSnooker/tools/source-files.txt。检查 tests/test_architecture.py 和 tools/compare_behavior.py，详见[架构](docs/ARCHITECTURE.md)。不要为通过比较而重置参考提交。

## 完成任务

按 [贡献流程](docs/CONTRIBUTING.md) 运行受影响测试，更新对应文档。变更打包入口时复查源码清单和两个便携程序。说明行为变化、验证结果、未验证部分及风险。发布新的公开版本前确认发布范围与授权。
