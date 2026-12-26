# DeepSnooker 开发

在仓库根用 `python tools/guide.py <模块或关键词>` 定位。用 `list` 选模块，`play find adopt` 找行，`play show play.js 360` 读片段。核对 `git status -sb`，保留他人改动。按任务读[架构](docs/ARCHITECTURE.md)、[已知问题](docs/KNOWN_ISSUES.md)和相关测试。

- 保持球局、回放和接口兼容。物理独立于 UI，裁判独立于 AI，2D 和 Studio 共用 Room 与实际杆姿。
- 从 DeepSnooker/deepsnooker 导入。保持 common、physics、rules、ai、environment 单向依赖，包内禁回引顶层入口。新增核心运行文件同步 DeepSnooker/tools/source-files.txt，检查架构测试与 tools/compare_behavior.py，不重置参考提交。
- 物理改动补回归并保留精度。AI 对照固定球形、种子、波动与预算，区分完局、截断和异常。推理不隐式训练、下载或覆盖权重。只提交已评测的固定权重及来源、SHA-256。
- 标注合成数据。模拟、第三方观测和离线试验不得冒充真实测量。凭据、录像、私人回放和未筛选实验只留授权存储。保留原运行、失败和中断记录。公共测试仅按预先声明的数据依赖跳过。
- 使用 feature/、fix/ 或 experiment/ 短分支，拆分提交。改版本只改 versions.toml 后运行 `python DeepSnooker/ds_versions.py --write`，保留历史报告、成绩和标签。
- 按[贡献流程](docs/CONTRIBUTING.md)验证和更新文档。变更打包入口时复查源码清单和两个便携程序。说明行为变化、验证、未测项和风险。合并前查目标 SHA 的 CI。公开发布前确认范围和授权。
