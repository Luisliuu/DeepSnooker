# DeepSnooker Web 开发与验收

部署 Windows 成品包请看 [README](README.md)。以下命令从仓库根目录运行，默认使用 Python 3.12。后端依赖与桌面版分开管理。

## 源码试运行

```powershell
python -m pip install -r DeepSnooker/requirements.txt
python -m pip install --only-binary=:all: --require-hashes -r DeepSnookerWeb/requirements.txt
python -B DeepSnookerWeb/check_web.py
node DeepSnookerWeb/test_play.mjs
python -B DeepSnookerWeb/web_server.py
```

## 玩家页

访问 /play 使用独立的杆后训练界面。默认主页仍是 Studio，/flat 仍是原版。三个入口共享同一浏览器会话的球局。手势只在玩家页生效。静态资源在启动时读入，改完后需重启进程。

- play.js 管理姿态、回拉、请求与回放。/client.js 共享通信与插值。沿用 state、clearance、step、reset 和 undo。姿态查询合并后按序号校验，只有当前结果可以解锁回拉，step 始终提交用户设定角度。超时时先同步，避免重复出杆。
- stroke.js 负责输入映射与几何引导，tools.js 负责打点和可用仰角。打点半径、最大仰角和力度上限读取当前状态。默认曲线与线性曲线使用同一单位和上限。打点为球杆局部坐标，在竖屏、左手和全台模式下保持一致。
- views.js 负责在轻量俯视和三维视图间切换。spatial.js 按需加载 Studio 的 makeStage，复用球桌、球房、球杆、旋转和接球系统。玩家分支省去手架、录像与景深后处理。缺少 WebGL 2 时回到 view.js 与 /board.js 共享的俯视图。Studio 的原入口继续使用自己的镜头和导演工具。
- camera.js 使用球局返回的时间和轨迹。回拉至首碰期间固定视线，首碰之后按母球与首碰球路径取景。球桌静止时开放下一杆，球袋的后续运动独立播放。碰撞声按事件时间触发。辅助线只表示几何方向。

按 [实施计划](../docs/PLAY.md) 检查电脑和手机横竖屏。中杆首杆用默认 45% 和线性 12% 各打一次，再比较高低杆和左右塞。检查 85° 抬杆、竖拖不改杆法、横移取消、全台选球、撤销、重试、回放和跨页面同步。test_play.mjs 检查曲线、极限打点与镜头数学，check_web.py 通过真实 Web 接口检查杆姿、球路和得分。浏览器模拟视口只验证布局与指针操作，触屏手感和移动 GPU 性能仍须用真机验证。

## 绕台、回放和声音

- review.js 将观察手势与瞄准、回拉分开。观察期间不允许提交。每次新回放使用现有的 last，暂停和拖动只修改本地时钟。原有设置、俯视或杆后、下一杆姿态在退出后恢复。收藏的是相机参数快照，跟随某球由球的标识另行控制。
- camera.js 以 60 毫秒间隔采样球路，用对称加权窗口平滑移动中心、俯角和距离。观察时间相同就得到相同机位，拖回时间轴时不会积累误差。点「下一事件」跳过支撑接触。场景、球杆、台呢和台框沿用 Studio 的模型。
- 角袋和中袋观察点使用 table.pockets 的球台中心坐标。pocketView 转到击球坐标，横向取袋口角平分线，窄屏按袋口直径留边。macro 只随近景切入，离开近景或改点观察中心后取消。景深使用 Studio 的深度缓冲，命中、落袋和停球仍取同一份引擎轨迹。
- 近景检查时先在杆后看对面中袋，再从绕台逐袋检查贴台、斜侧和俯视。启用旋转标点，验证直径极值、关闭开关、刷新记忆以及回放中标点随球转动。切换窄屏后检查四个绕台按钮。另可运行 `node DeepSnookerStudio/tests/pockets.mjs` 检查六处皮革轮廓。
- sound.js 根据碰撞前后的速度变化决定触球强度，按投影计算声像。播放前预取本地 PCM，用户交互后解码。暂停、跳转、切出页面和重播清理上一段声音。详见 [录音来源和剪辑步骤](SOUND.md)。
- 在桌面和小屏分别验证绕台后原线打进中袋、暂停在首碰时切到特写、保存两个机位、跟随红球、进袋前后拖动进度、回放中切换全台并退出。确认没有二次计分，下一杆可继续操作。关闭 WebGL 时保留二维回放和时间轴。

## 浏览器测试

需要本机 Chrome、Node.js 22+ 及 playwright-core。浏览器测试会启动独立的临时服务，自行选择回环端口，运行结束即退出。覆盖独立访客、3D 出杆、同局切换 2D、撤销重做、另一桌 AI 击球、刷新和过期恢复。

```powershell
npm install --no-save --ignore-scripts playwright-core@1.54.2
$env:STUDIO_PYTHON=(Get-Command python).Source
node DeepSnookerWeb/test_browser.cjs
```

## Windows 打包

先准备与 Studio 一致的 Windows CPython 3.12 运行时和校验通过的 NumPy wheel，参见 [核心包构建](../DeepSnooker/docs/RELEASE.md)。再下载单独的 Web 依赖。选择新的输出目录，既有包不会被覆盖。

```powershell
python -m pip download --only-binary=:all: --no-deps --require-hashes -r DeepSnookerWeb/requirements.txt -d .cache/web-deps
python -B DeepSnookerWeb/pack_web.py --out .cache/web-build
$env:WEB_PACKAGE=(Resolve-Path .cache/web-build/DeepSnookerWeb).Path
node DeepSnookerWeb/test_browser.cjs
```

## 运行边界

- 仅把训练页、2D 和 Studio 的静态资源白名单提供给浏览器。单独的 Web 入口复用 StudioSession 处理所有击球和判罚。桌面端的 Host、Origin 和回环监听限制保持原样。
- 访问根页面、/flat 或 /play 可以建立浏览器会话。/play 在玩家明确开始之前只读球局，新练习用带版本的 reset 创建。网页包含当前球桌的随机标识，动态请求同时校验此标识及 HttpOnly Cookie，失效时返回 410 并提示刷新。每次写入还要通过 Origin 和球局版本校验。浏览器拿不到文件系统或桌面导演接口。
- 全局锁只用于分配、回收、限频和引用计数。每张桌独立加锁。空闲轮询不延长寿命，处理中的球局不会被回收。读到过期版本、限流、算力暂满时分别返回 409、429、503。
- 程序没有跨进程会话存储、持久化账户、独立任务沙箱或公网接入层。上公网前应按接入地址配置网关和 HTTPS，压测实际硬件的 AI 峰值延迟、内存及带宽，按结果调整限额。不要把 32 个会话的缺省上限当成并发实测值。
