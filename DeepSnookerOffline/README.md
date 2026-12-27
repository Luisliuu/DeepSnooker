# DeepSnooker 0.8.1 离线游戏

Windows x64 和 Android 共用 [Web 游戏](../DeepSnookerWeb/README.md) 的物理、球桌、练习、单机比赛、音乐和回放。原生外壳只连接应用自身启动的本地服务。好友房间、旁观和远程统计只在[在线版](https://direct.deepsnookerstudio.com/match)提供。

首页提供四节跟练、操作手册和中英文切换。自由练习和五套固定球形都能手动摆球。只有进袋或飞出台面的彩球自动回点。Windows 和 Intel Mac 的 Studio 启动器也能进入独立的离线游戏桌。

随附[许可 1.2](../LICENSE)的版本供个人非商业使用。机构使用或分发安装包须[事先书面授权](../COMMERCIAL.md)。旧版按各自随附条款处理。

## 安装

Windows 和 Android 的独立游戏安装包现通过邮件申请。请发信至 [luis.liu1830@gmail.com](mailto:luis.liu1830@gmail.com?subject=DeepSnooker%200.8.1%20Offline) 并注明平台和系统版本。[Studio](https://github.com/Luisliuu/DeepSnooker/releases/tag/studio-v0.8.1) 仍可公开下载。

- Windows 可直接启动 EXE，或解压 ZIP 后运行 DeepSnooker.exe。需要 WebView2 Runtime。
- Android 8 及以上的 64 位手机优先使用 ARM64（版本代码 6），x86_64 模拟器使用双架构版（版本代码 5）。后者的两项 x86_64 数值库要求 4 KB 页环境。不要用版本代码 5 覆盖版本代码 6。
- 恢复进度需要原来的应用数据和签名环境。切换设备、清空存储或更换物理核心后可能无法读取旧局。离线版不会同步到在线球桌。

## 从源码构建

在 Windows x64 和 Python 3.12 环境下，按 Web 文档准备好构建依赖。以下命令从本目录执行。首次装工具和 Gradle 依赖需要联网。

```powershell
python -IB -X utf8 ../DeepSnookerWeb/pack_web.py --out out/Web
python -IB -X utf8 tools/bootstrap.py
python -IB -X utf8 tools/prepare.py
.\.tools\jdk\bin\java.exe -Djava.awt.headless=true tools/Logo.java
python -IB -X utf8 tools/windows.py
node tools/mobile.cjs
node tools/desktop.cjs
python -IB -X utf8 tools/android.py :app:assembleRelease
python -IB -X utf8 tools/sign.py
python -IB -X utf8 tools/alignment.py
python -IB -X utf8 tools/android.py -PdsArmPhone=true :app:assembleRelease
python -IB -X utf8 tools/sign.py --arm-phone
python -IB -X utf8 tools/alignment.py --arm-phone
```

浏览器测试需要 Chrome 和 playwright-core。Windows 和 Android 双架构产物在 dist，手机包在 out/arm64。构建工具和 Web 成品路径分别可用 DS_OFFLINE_TOOLS 和 prepare.py、windows.py 的第一个参数指定。

首次自行签名会在 .private 生成独立密钥，无法覆盖安装官方包。发布更新要用 DS_OFFLINE_SIGNING 指向原签名目录，核对证书后再分发。密钥、密码、证书目录、构建缓存及本机存档均不进入仓库或源码包。
