# 开发分支与发布版本 · Branches and releases

[项目首页](../README.md) · [English](README_EN.md) · [文档目录](README.md) · [查看所有分支](https://github.com/Luisliuu/DeepSnooker/branches)

**下载游戏**　从 [Releases](https://github.com/Luisliuu/DeepSnooker/releases) 选择已打包的版本，按该版本随附的许可使用。想看当前公共源码，从 [main](https://github.com/Luisliuu/DeepSnooker/tree/main) 开始。在线站点可能独立部署，不能仅凭分支名判断它正在运行哪个版本。

**查看开发进度**　下列两组分支各自从上到下累积功能。每组的最后一个分支包含本组前面的工作。两条开发线相互独立。许可和文档同步不代表功能已合入主分支或已发布。

Each table shows one line of development. Later rows include the work above them in the same table. For playable builds, use [Releases](https://github.com/Luisliuu/DeepSnooker/releases). The website, main branch and packaged builds can differ.

## 击球与球局恢复 · Cueing and recovery

| 分支 | 新增内容 | 验证时关注 |
| --- | --- | --- |
| [`experiment/cue-joint-calibration`](https://github.com/Luisliuu/DeepSnooker/tree/experiment/cue-joint-calibration) | 杆头接触、旋转和偏移的联合标定 | 在实际可用的球杆仰角下比较偏移 |
| [`feature/pivot-sidespin`](https://github.com/Luisliuu/DeepSnooker/tree/feature/pivot-sidespin) | 固定手架或固定后手加塞，增加球面皮头和随杆视角 | 比较投影打点与相对杆轴的接触位置 |
| [`feature/browser-resume`](https://github.com/Luisliuu/DeepSnooker/tree/feature/browser-resume) | 浏览器保存已确认的球局，服务重启后可恢复 | 使用相同站点和浏览器。尚未确认的一杆可能丢失，详见[本分支存档说明](https://github.com/Luisliuu/DeepSnooker/blob/feature/browser-resume/DeepSnookerWeb/README.md) |

## 球房与球具 · Venues and equipment

| 分支 | 新增内容 | 验证时关注 |
| --- | --- | --- |
| [`feature/emerald-baize`](https://github.com/Luisliuu/DeepSnooker/tree/feature/emerald-baize) | 短绒台呢、赛事绿呢和不同颜色与磨损程度的母球 | 切换材质后对照球路，检查近景绒向 |
| [`feature/crucible-venue`](https://github.com/Luisliuu/DeepSnooker/tree/feature/crucible-venue) | 看台与观众、八支预设球杆、袋网与接球滑道 | 切换场馆和机位，慢放查看落袋过程 |
| [`feature/custom-cue-and-cloth`](https://github.com/Luisliuu/DeepSnooker/tree/feature/custom-cue-and-cloth) | 六种前节 × 八种后把 × 两种接合方式，共 96 种组合，另有八款台呢 | 调整杆后视角，后移最多 50 厘米、前移最多 40 厘米。[球杆设置](https://github.com/Luisliuu/DeepSnooker/blob/feature/custom-cue-and-cloth/DeepSnookerWeb/README.md) |

## 如何比较改动

在 GitHub 上查看 [球局恢复相对加塞分支的变化](https://github.com/Luisliuu/DeepSnooker/compare/feature/pivot-sidespin...feature/browser-resume) 或 [自选球杆相对场馆分支的变化](https://github.com/Luisliuu/DeepSnooker/compare/feature/crucible-venue...feature/custom-cue-and-cloth)。本地已有仓库时，以下命令只更新远端跟踪信息并列出差异，不会切换当前工作目录。

```sh
git fetch origin
git diff --stat origin/feature/pivot-sidespin...origin/feature/browser-resume
git diff --stat origin/feature/crucible-venue...origin/feature/custom-cue-and-cloth
```

提交问题时，请注明分支和提交号，或填写下载包的版本号。可用 `git rev-parse --short HEAD` 查看当前提交。参见[贡献流程](CONTRIBUTING.md)和[已知问题](KNOWN_ISSUES.md)。
