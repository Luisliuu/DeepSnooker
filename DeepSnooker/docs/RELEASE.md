# 构建与验收 DeepSnooker 0.15.0

## 两种交付物

| 文件 | 使用方式 |
| --- | --- |
| DeepSnooker-0.15.0-win-x64.zip | 在 Windows 10 / 11 x64 上完整解压，双击 DeepSnooker.exe |
| DeepSnooker-0.15.0-source.zip | 解压后按 [README](../README.md) 准备 Python 3.12 环境，修改或复现实验 |
| SHA256SUMS.txt | 两个 ZIP 的 SHA-256。校验的是文件内容，启动器没有数字签名 |

新构建的源码和便携包根目录包含 `LICENSE`、`COMMERCIAL.md` 和 `THIRD_PARTY_LICENSES.md`。模型许可与权重同目录，源码包在 `weights/`，便携包在 `app/weights/`。便携包另保留 `licenses/` 中各依赖的原始声明。发布说明须标明非商业使用范围和独立商业授权入口。

本版源码包包含权重。请分享[官方仓库](https://github.com/Luisliuu/DeepSnooker)和[发布页](https://github.com/Luisliuu/DeepSnooker/releases)链接。除主许可列明的例外，分发源码、修改版、成品或权重均须事先取得相应书面授权。官方发布前请核对第三方条款及外部贡献的[签署记录要求](https://github.com/Luisliuu/DeepSnooker/blob/main/CLA.md)。

便携版使用本机的 .NET Framework 和默认浏览器。控制窗口持有一个独立 Python 子进程，只在 127.0.0.1 上监听。优先尝试 8765 至 8774，均不可用时由系统分配空闲端口。关闭窗口将结束对应服务。可用「工具 → 保存球形」导出当前球位。

[便携版说明](../tools/portable/README.txt) 包括操作、静默自检和批量运行示例。所有资源按相对路径读取。请保留 app、runtime 和 licenses。训练样本默认写在程序目录下的 runs，支持用 --output-dir 指定其他可写目录。

## 本机重新生成

以下命令在源码根目录执行。构建、验收均无需联网。

~~~powershell
.\start.cmd all
.\.venv\Scripts\python.exe -B -X utf8 tools\release.py --out dist\0.15.0
.\.venv\Scripts\python.exe -B -X utf8 tools\verify_release.py dist\0.15.0 --full
~~~

- 构建输入为项目内的 .runtime（CPython 3.12.14 x64）、.wheels 下已核对摘要的 NumPy 2.3.5 本地 wheel，以及 Windows 的 Framework64/v4.0.30319/csc.exe。构建脚本用标准库压缩 Python 模块，排除本机 site-packages，再从 wheel 注入指定版本的 NumPy。
- 源码 ZIP 不带上述本机构建输入。新机器要修改程序，先运行 setup 即可。若要重建便携包，应先准备经过检查的等效运行时和 wheel，再核对 [release.py](../tools/release.py) 的版本与摘要。发布前检查随附 notices 和目标分发范围。
- [源码清单](../tools/source-files.txt) 枚举每个允许进入源码 ZIP 的文件，覆盖尚未提交的球房和测试文件。新增模块时同步维护清单和便携版的 APP、WEB 列表。仅收录球房所需的固定权重 weights/pot_v1.npz 和 weights/position_v1.npz 及汇总评测。不要把个人回放、环境目录、其他模型、逐杆训练记录或临时缓存加入清单。
- --out 必须指向新目录。构建会保留一个可直接运行的解压目录。复测同一版本时换一个目录，避免覆盖已有包或训练样本。
- [验收脚本](../tools/verify_release.py) 将两个 ZIP 解到一个含中文和空格的临时目录，核对校验值、文件清单及 README 链接，使用 exe 启动独立服务，检查页面、预览、强低杆、撤销、贴球炸球、挤压开关对照、跳球越障、扎杆回弯、调度方式切换、带误差选杆、大师档、连杆档与精控连杆档的权重和实际进球、人机对战、自主判罚选择、自由球计分、D 区选位、复位重解和两个独立球局的采样。--full 还会为解压后的源码建立新环境，并复查 8 个基准产物。
- [启动器](../tools/portable/Launcher.cs) 的 --check 只做本机自检后退出，不打开界面。--no-open 会显示控制窗口，保留手动打开网页的选项。

安装 Node.js 的构建机还会运行 `node tests/check_room_ui.cjs`，使用模拟画布检查缺少圆角接口、禁止读取纹理、服务中断、接口拒绝和恢复显示。

## 文件管理约定

- 日常只修改源码目录。便携版内的 app 是发布副本。
- docs 与 results 中的历史资料和固定参照随源码保存。实验输出写入 runs，个人数据按 [数据目录说明](../data/README.md) 存放。
- 提升版本号时先修改仓库根目录的 versions.toml，核实 Studio 兼容性后，在核心目录执行 python ds_versions.py --write。构建前会检查静态标签，启动器由模板生成。独立源码包和便携版带有构建时的版本清单副本。保留上一版 ZIP 及校验值，升级前另存个人球形和需要保留的训练记录。

## 回放验收基线

0.12.0 的 119 分样本保留原始文件与摘要。新版本会自动抬高贴库杆姿，按旧动作从第一杆就存在差异。0.14.0 的回归改用 [固定排阵样本](../results/line_014_seed46.json)。在原始提交 d0b1c28 上以 precise 档、执行种子 46、规划种子 8021、frames=True 逐次调用 Room.player_step，直至首次未得分或结束。该样本从种子 42 至 49 中选取，只验证特定运动和判罚，不能推断平均能力。验收逐杆检查得分、首碰、犯规和落袋，最终单杆 120。低杆分别核对 2.7、2.8 两档的实际停点，使用新引擎的 4.1° 几何下限。
