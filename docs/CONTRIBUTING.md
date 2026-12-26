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

只提交你有权提供的内容，说明第三方来源及适用条款。请阅读[非商业源码公开许可](../LICENSE)和[模型权重许可](../DeepSnooker/weights/MODEL_LICENSE.md)。分享非商业修改版源码时请注明上游和改动，保留许可，移除编译产物与权重。可直接分享提交差异或补丁。GitHub 站内 Fork 依平台条款处理。

### 提交与额外许可

你保留贡献的著作权。除另有书面约定外，提交的内容按目标版本的许可提供。普通提交、合并、署名或勾选来源确认均不授予维护者额外的商业使用权或再授权权。之前的贡献仍按提交时适用的条款和已有约定处理。

如果贡献涉及雇主、委托方、合作者或第三方素材，请先确认有权提交，并在 PR 中列明来源、许可和不能额外授权的部分。不能代表其他权利人作出承诺。

### 可选的书面授权记录

如希望贡献进入官方公开服务、可下载成品或商业版本，请与维护者单独确认。以下范本供双方选择使用。请填写具体范围，删掉不同意的项目。留空、未回复、仅提交 PR 或仅同意非商业发布均不代表同意商业使用。

> 我是〔权利人或获授权代表〕，有权对〔仓库、PR、最终提交编号及具体文件或改动〕中的原创部分作出以下授权。排除〔第三方内容和其他未授权部分〕。
>
> 我保留著作权，向〔维护者或运营主体的明确身份〕授予非独占许可。适用地域为〔地域〕，期限为〔期限〕，费用及支付条件为〔明确写明无偿或具体约定〕，署名方式为〔方式〕。
>
> 我明确同意以下选定用途所需的复制、修改、整合、发行和通过信息网络传播，限于〔逐项列明允许的行为、项目、渠道及限制〕。
>
> 是否允许再授权及其范围为〔不允许，或明确接收方、允许的权利、用途与期限〕。其他条件及终止后的处理为〔约定〕。双方确认人、日期和可核验记录为〔填写〕。

双方可从下列事项中选择，写入上面的授权范围。

| 用途 | 需要明确的内容 |
| --- | --- |
| 官方线上服务 | 免费公开运营、是否可接受自愿赞赏、是否涉及收费或广告 |
| 官方成品发布 | 允许分发的平台、安装包、更新及是否包含模型权重 |
| 商业使用 | 允许集成的商业版本、托管服务、收费方式和客户交付 |
| 再授权 | 是否允许维护者向客户授予使用、修改或分发权，以及具体限制 |

维护者应在相关发布前核对最终提交和授权范围，保存双方确认的书面记录。新增改动超出授权时须重新确认。未取得相应许可的贡献应排除在该项发布之外。请私下交换协议和身份资料，不在公开 PR 或 Issue 中提交签名、联系方式、合同或客户信息。其他人使用项目的申请流程见[对外服务与商业授权](../COMMERCIAL.md)。

## 自动验证

向 `main` 合并请走 PR，禁止强制推送和删除主分支。当前不要求第二人批准。第一项必需检查为 GitHub Actions 的 `public`，包含核心、规则、行为快照与 Web 服务回归。合并前仍应核对最新提交的完整检查结果，区分运行器排队取消与测试失败。

Chrome 矩阵分开运行 Studio、网页、恢复、公告与监控、双人局、观战和计时。每项使用独立运行器。失败时在 Actions 下载 `browser-*` 诊断包，保留 7 天。JSON 只记录合成测试的页面序号、相对时间、已知接口路径、耗时、状态、球局版本和已知繁忙原因等字段。诊断包不保存 URL 参数、请求正文、评论、Cookie、房间号、屏幕截图或原始浏览器跟踪。若进程来不及退出或浏览器尚未启动，请查看任务日志。可运行 `node tools/check-browser-diagnostics.cjs` 检查脱敏与失败采集行为。

- [CI](../.github/workflows/ci.yml) 每次推送和拉取请求都运行公开测试、[36 项跨版本行为检查](ARCHITECTURE.md)、快速配对评测、Studio 接口、落袋和滑道、手架姿态、音轨时序、Web 会话隔离、Chrome 交互、相对链接与首页球例。
- [配对评测](../.github/workflows/benchmark.yml) 每月 1 日 03:17 UTC 运行完整档 24 个种子。修改核心包、基准配置、正式权重、评测脚本或该工作流时先用 1 个种子试跑。手动支持 1、4 或 24 组。[指标定义](../DeepSnooker/docs/BENCHMARKS.md)说明了样本限制和失败处理。仅上传合成测试的选定文件，保留 14 天。
- [源码包验收](../.github/workflows/release.yml) 推送时核对版本、单独导出核心源码包并从解压目录运行测试，核对整个仓库 ZIP。手动触发或推送标签时保存源码构建产物 14 天。工作流无发布权限。
- [Windows 便携包](../DeepSnooker/docs/RELEASE.md)仍使用本机固定的运行时、依赖安装包与编译器构建。发版前另做核心完整离线验收与 Studio 打包自检。
