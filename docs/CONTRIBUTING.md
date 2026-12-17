# 开发与提交

使用 Python 3.12、NumPy 2.3.5 和 Node.js 22 或更高版本。在仓库根目录执行以下命令。Windows 用户也可用 DeepSnooker 下的 start.cmd setup 准备独立环境。

```sh
python -m pip install -r DeepSnooker/requirements.txt
python DeepSnooker/ds_versions.py
```

按以下顺序运行核心、接口与浏览器测试。

```sh
cd DeepSnooker
python -m unittest discover -s tests
node tests/check_room_ui.cjs
cd ../DeepSnookerStudio
python -m studio.check
node tests/rig.mjs
node tests/returns.mjs
npm install --no-save --ignore-scripts playwright-core@1.54.2
STUDIO_PYTHON="$(python -c 'import sys;print(sys.executable)')" node tests/controls.cjs
```

上面的浏览器命令使用 POSIX shell。PowerShell 请先执行 `$env:STUDIO_PYTHON=(Get-Command python).Source`，再运行 `node tests/controls.cjs`。浏览器测试需要 Chrome。开发环境可设置 STUDIO_PYTHON 为 Python 可执行文件的绝对路径，PLAYWRIGHT_CORE 为依赖目录。中袋实测数据未随仓库公开，缺失时跳过一项私有回归。CI 仍检查其余公开用例。

## Git

从最新 main 创建短期分支，例如 feature/side-spin、fix/collision-error、experiment/mcts。每次提交聚焦一项改动，标题使用 Conventional Commits，例如 fix(physics): correct cushion contact time。常用类型有 feat、fix、test、docs、chore、refactor、perf 和 ci。合并时保留独立提交和可回退节点。不要改写已发布历史。

主分支只接收已验证的代码。核心与 Studio 分别使用 core-vX.Y.Z、studio-vX.Y.Z 标签。仅当对应发布物已核实才打标签。根目录版本清单的 api.version 是协议版本，Room.version 是球局的并发控制计数器，两者独立。

## 变更检查

改动行为时给出复现方式，核实受影响的 2D、3D 和后端。涉及 AI 的改动附上固定种子的对照和失败计数。不要提交环境、下载缓存或训练输出。保留[第三方许可](../THIRD_PARTY_LICENSES.md)。

## 贡献与授权

只提交你有权提供的内容，说明第三方来源及适用条款。请阅读[非商业源码公开许可](../LICENSE)和[模型权重许可](../DeepSnooker/weights/MODEL_LICENSE.md)。分享非商业修改版源码时请注明上游和改动，保留许可，移除编译产物与权重。可直接分享提交差异或补丁。GitHub 站内 Fork 依平台条款处理。

提交贡献不转让著作权。若贡献将用于[独立商业授权](../COMMERCIAL.md)，维护者应在纳入商业版本前另行确认所需的商业使用与再授权权限，并保留书面记录。

## 自动验证

- [CI](../.github/workflows/ci.yml) 每次推送和拉取请求都运行公开测试、[36 项跨版本行为检查](ARCHITECTURE.md)、快速配对评测、Studio 接口、落袋和滑道、手架姿态与 Chrome 交互。
- [配对评测](../.github/workflows/benchmark.yml) 每月 1 日 03:17 UTC 运行完整档 24 个种子。修改核心包、基准配置、正式权重、评测脚本或该工作流时先用 1 个种子试跑。手动支持 1、4 或 24 组。[指标定义](../DeepSnooker/docs/BENCHMARKS.md)说明了样本限制和失败处理。仅上传合成测试的选定文件，保留 14 天。
- [源码包验收](../.github/workflows/release.yml) 推送时核对版本、单独导出核心源码包并从解压目录运行测试，核对整个仓库 ZIP。手动触发或推送标签时保存源码构建产物 14 天。工作流无发布权限。
- [Windows 便携包](../DeepSnooker/docs/RELEASE.md)仍使用本机固定的运行时、依赖安装包与编译器构建。发版前另做核心完整离线验收与 Studio 打包自检。
