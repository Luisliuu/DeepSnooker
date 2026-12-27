# 开发与提交

## 按任务定位

从仓库根运行 [模块导航](../tools/guide.py)，只需 Python 3.11 以上版本的标准库。它只读取声明的路径，不安装依赖、不运行测试、不访问网络。参数可用模块名或中文关键词。

```sh
python tools/guide.py play
python tools/guide.py play find "function adopt"
python tools/guide.py play outline play.js
python tools/guide.py play show play.js 360
python tools/guide.py changed
```

`list` 按领域列出模块，`list web` 展开 Web 任务，`play files` 列出文件。标题下方为模块目录和入口，Tests 与 Read 路径相对仓库根。查找按字面量匹配，最多 10 行。大纲按常见声明格式提取，最多 40 行。正文从指定行起最多显示 28 行，长行只显示片段。修改前再核对目标函数全貌。

模块表按领域拆在 [tools/modules](../tools/modules/)。`base` 相对仓库根，`entry` 和非递归 `scope` 相对 base，`test` 与 `doc` 相对仓库根。调整路径后用 `python tools/guide.py check` 检查有效性。`audit` 提示 Git 已跟踪但未覆盖的源码和配置，忽略供应商目录和包初始化文件。它不改变提交状态。`changed` 给出命中模块和未覆盖数量，跨模块影响仍需按调用链核实。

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

先阅读[主许可 1.2](../LICENSE)、[模型权重许可](../DeepSnooker/weights/MODEL_LICENSE.md)及[贡献者许可协议（CLA）1.0](../CLA.md)。可以向官方仓库提交必要的改动和测试材料。勿附权重、安装包或私有数据。站内 Fork 按 GitHub 条款处理。另行发布含项目内容的源码、补丁或衍生版本须[事先书面授权](../COMMERCIAL.md)。

### 外部贡献合并前的人工核验

1. 贡献者在 PR 中列明原创范围、第三方来源、许可及排除项。涉及雇主、委托人或共同作者时，先取得必要授权。无权许可的内容应移除或按兼容的独立许可另行核验。
2. 待改动稳定后，通过 PR 联系维护者 Luisliuu 确认私下签署渠道。双方按 CLA 附表填写主体、基准与最终提交、具体差异、署名及例外，保存完整签署文本。不得在 GitHub 公开身份资料、联系方式、合同、签名或私密证明。
3. 维护者逐人核对签署权限、文本版本、提交范围和第三方条款，在 PR 只记录核验结果和对应 SHA。项目权利人直接提交自有内容时注明自有来源，无须与自己签约。独立第三方材料仍按其许可处理。
4. 签署后提交变化时，暂停合并并复核差异，更新签署记录覆盖最终提交。未签署、身份存疑或授权不足的外部贡献暂不合并。CI 通过和勾选模板均不能替代签署。

既有贡献不自动适用 CLA。进行商业发行、公开运营或再授权前，逐项核对原授权，必要时补签或排除相关内容。

## 自动验证

向 `main` 合并请走 PR，禁止强制推送和删除主分支。当前不要求第二人批准。第一项必需检查为 GitHub Actions 的 `public`，包含核心、规则、行为快照与 Web 服务回归。合并前仍应核对最新提交的完整检查结果，区分运行器排队取消与测试失败。

Chrome 矩阵分开运行 Studio、网页、恢复、公告与监控、双人局、观战和计时。每项使用独立运行器。失败时在 Actions 下载 `browser-*` 诊断包，保留 7 天。JSON 只记录合成测试的页面序号、相对时间、已知接口路径、耗时、状态、球局版本和已知繁忙原因等字段。诊断包不保存 URL 参数、请求正文、评论、Cookie、房间号、屏幕截图或原始浏览器跟踪。若进程来不及退出或浏览器尚未启动，请查看任务日志。可运行 `node tools/check-browser-diagnostics.cjs` 检查脱敏与失败采集行为。

- [CI](../.github/workflows/ci.yml) 每次推送和拉取请求都运行公开测试、[36 项跨版本行为检查](ARCHITECTURE.md)、快速配对评测、Studio 接口、落袋和滑道、手架姿态、音轨时序、Web 会话隔离、Chrome 交互、相对链接与首页球例。
- [配对评测](../.github/workflows/benchmark.yml) 每月 1 日 03:17 UTC 运行完整档 24 个种子。修改核心包、基准配置、正式权重、评测脚本或该工作流时先用 1 个种子试跑。手动支持 1、4 或 24 组。[指标定义](../DeepSnooker/docs/BENCHMARKS.md)说明了样本限制和失败处理。仅上传合成测试的选定文件，保留 14 天。
- [源码包验收](../.github/workflows/release.yml) 推送时核对版本、单独导出核心源码包并从解压目录运行测试，核对整个仓库 ZIP。手动触发或推送标签时保存源码构建产物 14 天。工作流无发布权限。
- [Windows 便携包](../DeepSnooker/docs/RELEASE.md)仍使用本机固定的运行时、依赖安装包与编译器构建。发版前另做核心完整离线验收与 Studio 打包自检。
