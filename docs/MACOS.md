# DeepSnooker Studio for macOS

**工程测试版 · macOS 14 及以上**　同一个应用包含 3D Studio、同局 2D 球房、物理引擎、规则裁判和两套 AI 权重。双击启动，不需要另装 Python。测试版通过 [macOS Studio 工作流](https://github.com/Luisliuu/DeepSnooker/actions/workflows/macos.yml) 构建，未发布为正式版。

## 选择安装包

在苹果菜单中打开「关于本机」。在 GitHub Actions 中选择对应提交的成功运行，从 Artifacts 下载适合这台电脑的文件。下载需登录 GitHub，构建产物保留 14 天。

| 关于本机 | 选择的构建产物 |
| --- | --- |
| 芯片为 Apple M 系列 | `DeepSnookerStudio-macOS-arm64` |
| 处理器为 Intel | `DeepSnookerStudio-macOS-x86_64` |

1. 解压 GitHub 的外层归档，里面有应用 ZIP 和同名 SHA-256 文件。若已收到这两个文件，从此步开始即可。在终端进入它们所在的目录，用 `shasum -a 256 -c DeepSnookerStudio-*.sha256` 核对完整性。
2. 用 Finder 完整解压应用 ZIP，将 `DeepSnooker Studio.app` 拖入「应用程序」。软件包采用临时签名，未使用 Developer ID 签名，未经 Apple 公证。系统可能阻止打开，请按 [Apple 的安全说明](https://support.apple.com/zh-cn/102445) 和设备管理要求操作。
3. 双击应用，浏览器会打开 3D 球房。窗口会显示这次启动的实际地址。若浏览器无法显示球桌，点「复制地址」，用支持 WebGL 2 的 Chrome 打开。导出 MP4 还需浏览器支持 H.264 编码。
4. 点「同局 2D」可以在平面视图继续当前球局。只从一个页面启动 AI 连打。关闭浏览器标签页后，控制窗口仍可重新打开球房。退出应用会结束本局，请先保存球形。

## 操作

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
python3.12 DeepSnookerStudio/macos/build.py
```

两种架构分别在 [GitHub macOS 运行器](https://docs.github.com/en/actions/reference/runners/github-hosted-runners) 上构建。工作流从包含空格和中文的路径解压运行，检查应用签名、启动窗口、离线接口和两套模型，并用 Chrome 测试 3D 操作、AI 选杆和 2D 联动。检查成功后保存 ZIP 与 SHA-256，工作流没有发布权限。

应用内 `Contents/Resources` 目录保存项目许可和第三方组件说明。模型许可位于其下的 `app/weights/MODEL_LICENSE.md`。请遵守[非商业使用条款](../LICENSE)，勿转发程序包或模型权重。
