# DeepSnooker Studio for macOS

**[0.8.1 · Intel Mac](https://github.com/Luisliuu/DeepSnooker/releases/tag/studio-v0.8.1)**　需要 macOS 14 或更新版本。同一个应用包含 3D Studio、同局 2D 球房、物理引擎、规则裁判和两套 AI 权重。无需另装 Python。

## 下载与安装

在苹果菜单中打开「关于本机」，根据芯片或处理器下载一个 ZIP。无需登录 GitHub。

| 关于本机 | 下载 |
| --- | --- |
| 芯片为 Apple M 系列 | [历史版 0.8.0 Beta 1 · arm64](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.8.0-macos-beta.1/DeepSnookerStudio-0.8.0-macOS-arm64.zip) |
| 处理器为 Intel | [Intel 版 · x86_64](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.8.1/DeepSnookerStudio-0.8.1-macOS-x86_64.zip) |

1. 如需校验文件，在终端进入下载目录，运行 `shasum -a 256 DeepSnookerStudio-*-macOS-*.zip`，将结果与 [Intel 0.8.1 校验表](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.8.1/SHA256SUMS.txt) 或 [Apple 芯片历史版校验表](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.8.0-macos-beta.1/SHA256SUMS.txt) 中同名文件的值比较。
2. 用 Finder 完整解压应用 ZIP，将 `DeepSnooker Studio.app` 拖入「应用程序」。软件包采用临时签名，未使用 Developer ID 签名，未经 Apple 公证。系统可能阻止打开，请按 [Apple 的安全说明](https://support.apple.com/zh-cn/102445) 和设备管理要求操作。
3. 双击应用，浏览器会打开 3D 球房。窗口会显示这次启动的实际地址。若浏览器无法显示球桌，点「复制地址」，用支持 WebGL 2 的 Chrome 打开。导出 MP4 还需浏览器支持 H.264 编码。导出音轨还需要 AAC 或 Opus 音频编码器。
4. 点「同局 2D」可以在平面视图继续当前球局。只从一个页面启动 AI 连打。关闭浏览器标签页后，控制窗口仍可重新打开球房。退出应用会结束本局，请先保存球形。

## 操作

在「工具 → 球杆与球房」切换球杆、木饰、台呢和场地。按 8 查看全景，进球后用「接球滑道」机位观察网兜和滑道。
- 单击瞄准，空格出杆。按 3 进入杆后机位，按住触控板或鼠标左键横拖瞄准、竖拖调整高度，松开再换方向。Shift 加拖动可微调。按 1 回到全景。
- 使用 ⌘Z 撤销，⇧⌘Z 重做。在控制窗口按 ⌘Q 退出应用。更多操作见 [Studio 指南](../DeepSnookerStudio/studio/README.md)。
- 接口仅监听本机，优先使用 8790 端口，遇到占用会换到空闲端口。使用窗口中的地址访问 `/api/state`、`/api/versions` 和 `/api/director`。见 [球房接口](../DeepSnooker/docs/ROOM.md)。

## 本机自检和构建

安装到「应用程序」后，以下命令会运行程序包内的服务和击球测试，无需连接互联网。第二条还会创建控制窗口、启动引擎并自动退出。

```sh
"/Applications/DeepSnooker Studio.app/Contents/MacOS/DeepSnookerStudio" --check
"/Applications/DeepSnooker Studio.app/Contents/MacOS/DeepSnookerStudio" --ui-check
```

在与目标芯片相同的 Mac 上，从仓库根目录构建。需要 Xcode 命令行工具、Python 3.12 和 pip。构建脚本会下载并按 SHA-256 校验对应架构的 [CPython 运行时](https://github.com/astral-sh/python-build-standalone) 和 NumPy 轮子。默认输出到 `DeepSnookerStudio/dist/macOS/`，不会覆盖已有 ZIP。可用 `--out` 选择其他目录。

```sh
python3.12 -m pip download --require-hashes --only-binary=:all: --no-deps -r DeepSnookerWeb/requirements.txt -d .cache/web-deps
python3.12 DeepSnookerStudio/macos/build.py
```

[macOS Studio 工作流](https://github.com/Luisliuu/DeepSnooker/actions/workflows/macos.yml) 当前只在 Intel [macOS 运行器](https://docs.github.com/en/actions/reference/runners/github-hosted-runners) 上构建和验证 x86_64 测试包。Apple 芯片版暂停更新，上方链接仍提供已发布的历史包。仓库保留本机 arm64 构建代码。此项调整不影响 Android ARM64 或移动浏览器。

工作流将程序解压到含空格和中文的目录后运行，检查应用签名、启动窗口、离线接口和两套模型，并用 Chrome 测试 3D 操作、AI 选杆和 2D 联动。检查成功后保存 ZIP 与 SHA-256，工作流没有发布权限。

应用内 `Contents/Resources` 目录保存项目许可和第三方组件说明。模型许可位于其下的 `app/weights/MODEL_LICENSE.md`。请遵守[个人非商业使用条款](../LICENSE)，机构使用须事先书面授权，勿转发程序包或模型权重。
