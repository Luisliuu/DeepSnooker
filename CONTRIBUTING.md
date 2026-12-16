# 开发与提交

使用 Python 3.12、NumPy 2.3.5 和 Node.js 22 或更高版本。在根目录执行以下命令。Windows 用户也可用 DeepSnooker 下的 start.cmd setup 准备独立环境。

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
npm install --no-save --ignore-scripts playwright-core@1.54.2
node tests/controls.cjs
```

浏览器测试需要 Chrome。开发环境可设置 STUDIO_PYTHON 为 Python 可执行文件的绝对路径，PLAYWRIGHT_CORE 为依赖目录。中袋实测数据未随仓库公开，缺失时跳过一项私有回归。CI 仍检查其余公开用例。

## Git

从最新 main 创建短期分支，例如 feature/side-spin、fix/collision-error、experiment/mcts。每次提交聚焦一项改动，标题使用 Conventional Commits，例如 fix(physics): correct cushion contact time。常用类型有 feat、fix、test、docs、chore、refactor、perf 和 ci。合并时保留独立提交和可回退节点。不要改写已发布历史。

主分支只接收已验证的代码。核心与 Studio 分别使用 core-vX.Y.Z、studio-vX.Y.Z 标签。仅当对应发布物已核实才打标签。根目录版本清单的 api.version 是协议版本，Room.version 是球局的并发控制计数器，两者独立。

## 变更检查

改动行为时给出复现方式，核实受影响的 2D、3D 和后端。涉及 AI 的改动附上固定种子的对照和失败计数。不要提交环境、下载缓存或训练输出。保留第三方许可。项目目前未选择统一的开源许可证。
