# 开发与提交

## 开发环境

从仓库根目录运行以下命令。推荐 Python 3.12 和 Node.js 24。Windows 也可以用 `DeepSnooker\start.cmd setup` 准备核心环境。请在同一 Python 环境中安装依赖并执行测试。

```sh
python -m pip install -r DeepSnooker/requirements.txt
python DeepSnooker/ds_versions.py
python docs/check_links.py
python preview/check.py
```

链接检查按 Git 索引核对相对文件路径和大小写。新文档请先加入暂存区。检查不访问外网，也不验证页内锚点。首页球例由 `preview/check.py` 复算。

## 按模块验证

### 核心与 Studio

```sh
cd DeepSnooker
python -m unittest discover -s tests
cd ..
node DeepSnooker/tests/check_room_ui.cjs
python DeepSnooker/tools/benchmark.py --profile smoke
cd DeepSnookerStudio
python -m studio.check
node tests/rig.mjs
node tests/returns.mjs
node tests/soundtrack.mjs
cd ..
```

快速评测用于检查流程。缺失私有中袋数据时，仅跳过依赖该输入的回归。物理与选杆变动另按[架构说明](ARCHITECTURE.md)复核 36 项行为快照。

### Web 服务与操作

```sh
python -m pip install --only-binary=:all: --require-hashes -r DeepSnookerWeb/requirements.txt
python DeepSnookerWeb/check_web.py
node DeepSnookerWeb/test_play.mjs
```

### Chrome 集成与 MP4 验收

在仓库根目录运行 `npm install --no-save --ignore-scripts playwright-core@1.54.2`，或设置 `PLAYWRIGHT_CORE` 指向现有依赖目录。使用已安装的 Chrome。PowerShell 先执行 `$env:STUDIO_PYTHON=(Get-Command python).Source`，POSIX shell 执行 `export STUDIO_PYTHON="$(python -c 'import sys; print(sys.executable)')"`。

```sh
node DeepSnookerStudio/tests/controls.cjs
node DeepSnookerWeb/test_browser.cjs
node DeepSnookerStudio/tests/export.cjs
```

最后一项为本机完整导出验收，覆盖首碰切镜、静音、裁剪和双画面对照。需要浏览器提供 H.264 和 AAC 或 Opus 编码器。软件渲染可能耗时数分钟。其余 Web 验收与部署步骤见[开发指南](../DeepSnookerWeb/DEVELOPMENT.md)。

## Git

从最新 main 创建短期分支，例如 feature/side-spin、fix/collision-error、experiment/mcts。每次提交聚焦一项改动，标题使用 Conventional Commits，例如 fix(physics): correct cushion contact time。常用类型有 feat、fix、test、docs、chore、refactor、perf 和 ci。合并时保留独立提交和可回退节点。不要改写已发布历史。

主分支只接收已验证的代码。核心与 Studio 分别使用 core-vX.Y.Z、studio-vX.Y.Z 标签。仅当对应发布物已核实才打标签。根目录版本清单的 api.version 是协议版本，Room.version 是球局的并发控制计数器，两者独立。

## 变更检查

改动行为时给出复现方式，核实受影响的 2D、3D 和后端。涉及 AI 的改动附上固定种子的对照和失败计数。不要提交环境、下载缓存或训练输出。保留[第三方许可](../THIRD_PARTY_LICENSES.md)。

## 贡献与授权

只提交你有权提供的内容，说明第三方来源及适用条款。请阅读[非商业源码公开许可](../LICENSE)和[模型权重许可](../DeepSnooker/weights/MODEL_LICENSE.md)。分享非商业修改版源码时请注明上游和改动，保留许可，移除编译产物与权重。可直接分享提交差异或补丁。GitHub 站内 Fork 依平台条款处理。

提交贡献不转让著作权。若贡献将用于[独立商业授权](../COMMERCIAL.md)，维护者应在纳入商业版本前另行确认所需的商业使用与再授权权限，并保留书面记录。

## 自动验证

- [CI](../.github/workflows/ci.yml) 每次推送和拉取请求都运行公开测试、[36 项跨版本行为检查](ARCHITECTURE.md)、快速配对评测、Studio 接口、落袋和滑道、手架姿态、音轨时序、Web 会话隔离、Chrome 交互、相对链接与首页球例。
- [配对评测](../.github/workflows/benchmark.yml) 每月 1 日 03:17 UTC 运行完整档 24 个种子。修改核心包、基准配置、正式权重、评测脚本或该工作流时先用 1 个种子试跑。手动支持 1、4 或 24 组。[指标定义](../DeepSnooker/docs/BENCHMARKS.md)说明了样本限制和失败处理。仅上传合成测试的选定文件，保留 14 天。
- [源码包验收](../.github/workflows/release.yml) 推送时核对版本、单独导出核心源码包并从解压目录运行测试，核对整个仓库 ZIP。手动触发或推送标签时保存源码构建产物 14 天。工作流无发布权限。
- [Windows 便携包](../DeepSnooker/docs/RELEASE.md)仍使用本机固定的运行时、依赖安装包与编译器构建。发版前另做核心完整离线验收与 Studio 打包自检。
