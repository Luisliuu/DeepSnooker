DeepSnooker Studio  ·  macOS 0.8.1

需要 macOS 14 或更新版本。在苹果菜单的“关于本机”中确认芯片。
Apple 芯片请选择 arm64，Intel 处理器请选择 x86_64。无需另装 Python 或下载 AI 权重。

1. 在 Finder 中完整解压。把 DeepSnooker Studio.app 拖入“应用程序”后双击。
2. 程序启动本机球房，并用默认浏览器打开 3D 画面。建议使用支持 WebGL 2 的 Chrome。
   若浏览器没有自动打开，可在控制窗口复制地址，粘贴到浏览器。导出视频还需要 H.264 编码支持。
3. 点击“同局 2D”即可在同一个球局使用二维视图。只从一个页面启动 AI 连打。
   点击「离线游戏」可进入独立的双语练习与比赛球桌，在首页选择 English 切换语言。
4. 按 3 进入杆后视角。左键横拖瞄准，竖拖升降，松开后换方向。Shift 加拖动可以微调。
   空格击球，⌘Z 撤销，⇧⌘Z 重做。按 1 回到全景。
5. 关闭网页不会结束球局。关闭控制窗口或在应用中按 ⌘Q 会停止本机服务，退出前请先保存球形。

这是仅带临时签名的工程测试包，未使用 Developer ID 签名，未经 Apple 公证。
若系统阻止打开，请先核对下载来源和 SHA-256。请遵循系统提示及设备管理要求。
https://support.apple.com/zh-cn/102445

开发者可在应用目录的 Contents/MacOS 下运行 ./DeepSnookerStudio --check 进行离线自检。
本机接口以控制窗口显示的地址为准，支持 /api/state、/api/versions 和 /api/director。
许可与素材声明位于应用内 Contents/Resources 及 licenses，模型条款见 app/weights/MODEL_LICENSE.md。
仅供个人非商业使用，机构使用须事先书面授权，请勿转发程序包或模型权重。
