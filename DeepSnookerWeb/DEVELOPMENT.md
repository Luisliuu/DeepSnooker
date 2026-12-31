# DeepSnooker Web 开发与验收

部署 Windows 成品包请看 [README](README.md)。以下命令从仓库根目录运行，默认使用 Python 3.12。后端依赖与桌面版分开管理。

## 改动入口

| 任务 | 先看 | 快速验证 |
| --- | --- | --- |
| 球桌装配、击球与轮询 | [play.js](play/play.js) | `node DeepSnookerWeb/test_play.mjs` |
| 球杆、台呢与设备偏好 | [options.js](play/options.js) | [浏览器测试](test_browser.cjs)与[教程测试](test_tutorial.cjs) |
| 玩家杆后视角 | [机位几何](play/camera.js) 与 [输入及回放](play/views.js) | `node DeepSnookerWeb/test_play.mjs` |
| 比分、回合与观战时钟 | [scoreboard.js](play/scoreboard.js) 调用 [live.js](play/live.js) | `node DeepSnookerWeb/test_friends.cjs`，再分别加 `--live` 与 `--clock` |
| 页面、脚本与离线包 | [web_assets.py](web_assets.py) | `python DeepSnookerWeb/check_assets.py` 和 `python DeepSnookerWeb/english/test_english.py` |

Web 自有文件通过 `routes()` 显式公开。增加对战脚本或样式时更新 `PLAY`，首页资源更新 `HOME`。服务、[打包器](pack_web.py) 和[滚动发布器](rollout.py)共享清单。升级独立发布器时带上同版 `web_assets.py`，工作进程仍读取自己的版本。私有 Python 模块只登记在打包器。Studio 与 2D 各自管理资源，离线裁剪在 [payload.py](../DeepSnookerOffline/tools/payload.py)。新增中文界面文案还要更新 [英文词典](english/README.md)。

### 本机比赛记录与生涯

默认启动器仅在绑定到 127.0.0.1 的本地 HTTP 模式启用比赛记录。进入 `/replays` 打开「个人生涯与专项练习」。列表由当前浏览器的 HttpOnly Cookie 标识，换浏览器或清理站点数据后无法取回原记录。共享电脑上的同一浏览器配置会共用记录。此入口不接入官网账号。

- 回放记录保留 30 天，清理时一并删除统计摘要。分享链接含访问凭证，7 天内持有链接的人可查看分享时已有的杆次，可提前撤销。请勿把数据库、分享链接或日志提交到仓库。
- 人机和联机分别统计。只计算有完整开局记录、已决胜负且本人有出杆的比赛。同屏、练习、未完赛和续局片段不计入战绩。辅助线切换和缺少设置的旧局分别标记为混合和未记录。
- 走位和直接进攻机会是从仿真轨迹估算的，防守、组合球和幸运球会影响判断。专项练习只保留关键球。打开档案不会申请新桌，进入练习会占用个人桌。
- 数据链路为 [记录](records.py) → [生涯聚合](career.py) → [走位与练习球形](coach.py)。既有中八统计格式可用于回放分析，本次公开分支的球桌仍采用原仓库的斯诺克引擎。

在仓库根目录运行下列回归。浏览器用例依赖本机 Chrome 和 playwright-core，触控由浏览器模拟。

```powershell
python DeepSnookerWeb/check_records.py
python DeepSnookerWeb/check_full_replay.py
python DeepSnookerWeb/check_career.py
python DeepSnookerWeb/check_queue.py
node DeepSnookerWeb/test_archive.cjs --flat
node DeepSnookerWeb/test_controls.cjs --flat
node DeepSnookerWeb/test_meter_styles.cjs
node DeepSnookerWeb/test_queue.cjs
```


### 杆后视角

练习、对战与杆后回放共用同一机位。用鼠标滚轮或在台面上竖拖调整高低，向下拖可压低眼位。按住 Shift 滚动或双指张合调节远近。低位范围按视线所在竖直平面内眼睛至瞄准轴的垂直距离计算。中杆时默认 85 毫米，最低 50 毫米，均为取景参数。普通姿势下，镜头前移 40 厘米或后移 50 厘米时保持选定的离杆高度。启用随杆视角后，瞄准轴随打点偏移。球杆仰角超过 36° 后平滑过渡到高杆位观察，55° 起沿用原陡杆避让。Studio 独立导演机位及导出设定保持原样。

开启「击球后跟随球路」时，击球后前 360 毫秒保持杆后视线，再用 1.74 秒平滑起身、后退并扩大视野。镜头站稳后距台面约 90 厘米，随母球、首碰球和移动较快的球小幅跟随。球提前停下时相应缩短镜头行程。跟随回放使用同一条时间曲线，拖动进度条可复查同一时刻的构图。

## 源码试运行

涉及版本切换、持久化或排队的变更，还要运行[滚动发布验收](ROLLOUT.md)。它会模拟故障并检查切换前后的球局和计算名额。

```powershell
python -m pip install -r DeepSnooker/requirements.txt
python -m pip install --only-binary=:all: --require-hashes -r DeepSnookerWeb/requirements.txt
python -B DeepSnookerWeb/check_web.py
python -B DeepSnookerWeb/check_friends.py
node DeepSnookerWeb/test_play.mjs
python -B DeepSnookerWeb/web_server.py
```

## 香港直连站邮箱登录

香港正式站的账号服务独立运行。入口为 [邮箱登录](https://direct.deepsnookerstudio.com/account)，配置和回归测试见 [gateway](email_preview/gateway/README.md)。正式网关在请求分配球桌之前检查会话，以下两种本机预览保留原来的游客开发流程。

## 邮箱验证码登录本机预览

完成上面的依赖安装后，Windows 可双击 [Start-Email-Preview.cmd](Start-Email-Preview.cmd)，也可以从仓库根目录运行以下命令。

```powershell
python -B DeepSnookerWeb/email_preview/server.py
```

打开 [本机测试站](http://127.0.0.1:8797/)，点右上角「邮箱登录」→「使用示例邮箱」→「获取验证码」→「模拟收件箱」→「填入验证码」→「登录」。首次验证会创建本机账号。「个人中心」可以改昵称或退出。无需登录即可直接训练、对战或进入好友大厅。测试昵称只在个人中心使用，账号不接管球局、存档和好友席位。

只使用虚构地址。模拟收件箱不发信，也无法证明真实邮箱归属。同一台机器上的其他用户可以用相同的虚构地址进入同一个测试账号。不要转发端口，也不要迁移测试账号到正式环境。测试入口仅监听 `127.0.0.1`，与常规 Web 启动及发布包分离。可用 `--port` 换端口，按 Ctrl+C 停止。

- 每个浏览器只保留最新一封模拟邮件。验证码 5 分钟有效，验证成功、连续输错 5 次、更换收件地址或重启服务后失效。同一封邮件需等 60 秒才能重发，本机每 10 分钟最多发 30 次。
- 登录状态默认使用会话 Cookie，服务端最多保留 12 小时。勾选记住登录后有效期为 30 天，退出会注销当前会话。验证码只在内存中，测试邮箱、昵称、注册时间和会话摘要保存在 `DeepSnookerWeb/runs/private/email-preview/accounts.sqlite3`，可用 `--data-dir` 隔离多次测试。
- 运行 `python -B DeepSnookerWeb/email_preview/check_accounts.py` 验证账户和边界条件。安装 Chrome、playwright-core 后用 `node DeepSnookerWeb/email_preview/test_login.cjs` 运行浏览器回归。两项测试均使用临时目录。可用 `STUDIO_PYTHON` 和 `PLAYWRIGHT_CORE` 指定解释器和包路径。

### Brevo 真实发信测试

真实邮件测试只允许一个收件地址，使用单独的 `verified.sqlite3` 和不同的 Cookie。先在 Brevo 验证发信子域名 `auth.deepsnookerstudio.com`、发件人 `noreply@auth.deepsnookerstudio.com` 以及事务邮件发送权限。只按 Brevo 实际提供的内容设置 DNS，保留游戏站点原有解析。

双击 [Start-Brevo-Local.cmd](Start-Brevo-Local.cmd) 或在源码根目录运行以下命令。按提示输入获准测试的邮箱和 API 密钥，密钥输入时不回显。也支持当前进程环境中的 `DS_BREVO_RECIPIENT` 和 `DS_BREVO_API_KEY`。请勿在命令行参数、前端、仓库或聊天中写入密钥。

```powershell
python -B DeepSnookerWeb/email_preview/server.py --brevo
```

Windows 下如需再次启动时免输入，可先运行 `python -B DeepSnookerWeb/email_preview/server.py --save-brevo`。该命令仅用当前 Windows 用户的 DPAPI 加密保存密钥和唯一收件地址，校验后退出，不发邮件。默认文件为 `DeepSnookerWeb/runs/private/email-preview/brevo.dpapi`，不应提交或随安装包分发。在同一 Windows 账户下运行的程序也可解密此文件。

未设置上述两个环境变量时，`--brevo` 启动和双击脚本会自动读取现有配置。密钥过期后，先停止本机服务，将原文件移到仓库外的安全位置，然后用新密钥重新执行 `--save-brevo` 并启动。保存命令不会覆盖已有文件，配置损坏时服务会停止启动。

1. 打开 [真实邮件本机测试站](http://127.0.0.1:8798/)，点击「邮箱登录」。确认窗口显示「真实邮件」且没有模拟收件箱。启动服务本身不会发信。
2. 输入指定邮箱并点击「获取验证码」。只有实际提交才会调用 Brevo。接口受理并不代表成功送达，应核对收件时间、发件人、垃圾邮件文件夹和正文，检查是否包含不希望公开的机构资料。验证码 5 分钟内单次有效，输错 5 次失效。应用不记录明文验证码，服务商的邮件预览保留策略需单独核对。
3. 真实测试模式每 60 秒限 1 次，滚动 24 小时最多 10 次，失败的尝试同样计数。密钥失效或网络超时时不会切换到模拟模式或自动重发。重启服务会使未使用的验证码失效，保留此模式的账号、限额及尚有效的登录凭据。
4. 上述两组回归测试使用模拟的 Brevo 响应，无需联网或密钥。实际投递和邮箱登录需另外验证。两个预览入口均只监听本机，不能作为公网服务发布。

## 新手教程

标准入口是 `/tutorial`。香港站的旧网关把 `/practice` 指向最新大厅，旧球局也能从 `/practice?mode=tutorial` 进入新版教程。双语代理可能只转发路径，浏览器会在初始化前读取地址栏中的 `mode` 参数。普通训练页也要提供课程选择器及教程样式。发布检查需要同时核对源站教程页面、双语代理返回的课程结构和浏览器实际打开的模式。仅看 HTTP 返回码无法判断教程是否正常。

运行 `node DeepSnookerWeb/test_tutorial.cjs`，在独立的临时端口和两个无头 Chrome 上下文中检查首页、目录、实际操作、提交次数、回放、点读和旧局保护。支持与浏览器回归相同的 `PLAYWRIGHT_CORE`、`STUDIO_PYTHON` 和 `STUDIO_BROWSER`。设置 `FLAT=1` 可单测 WebGL 不可用时的 2D 回退，`SHOTS` 可指定已有截图目录。

页面上的三杆力度示范来自固定长台直线球形的本地仿真。运行 `python DeepSnookerWeb/make_lesson.py --check` 核对轨迹。更新模型后须先核对三杆结果，再用不带参数的命令重新生成 `play/lesson-data.js`。演示不请求正式击球接口。实际跟练仍由玩家控制出杆，教学层只观察当前操作和服务器确认的球局。

## 好友房间

进入「对战模式」的「联机大厅」。默认创建私密房间。仅在主动勾选「公开招募对手」时，创建请求附带布尔值 `listed=true`。房主可以先准备。其他已登录玩家看到房主在线、尚缺一人的公开桌，点击「入座」后双方照常准备。满桌只禁止创建，仍允许入座、凭码加入和受邀观战。

`GET /api/friend/lobby` 在公开部署时和普通约战共用登录网关，旧游客兼容路径不可访问。它返回容量、空桌数和公开席位，每项只有临时标识、辅助线、限时与准备状态。不会返回登录信息、邀请码、观战码或席位凭据。独立运行的本机开发版不含账号网关，不能用作公网入口。列表只包含当前版本可入座的房间，容量按所有在用版本合计。房主离线 12 秒后暂停展示，浏览列表不会延长房间占用。

带 `listing` 的加入和带 `code` 的邀请互斥，服务端在同一把锁内重查在场和席位。刷新页面沿用当前席位。恢复工作进程后，重新生成公开标识，并等待房主首次心跳。旧存档缺省为私密。用 `node DeepSnookerWeb/test_friends.cjs --lobby` 验证双端公开约战、隐私与抢座，用 `python DeepSnookerWeb/check_friends.py` 验证并发冲突。

公开桌只提供五条固定短语和三个表情。凭房间号加入公开桌也遵守同一限制。对局双方通过 `POST /api/friend/reaction` 提交本局 `frame` 和白名单中的 `signal`，每人每四秒至多一次。对方通过现有状态轮询接收最近五秒内的一条回应。观众不能发送或接收，信号不写进球局存档、回放或聊天记录。私密好友桌仍使用原文字聊天。公开桌的 `/duel` 标记为 `data-friend="public"`，`status` 使用 `role`，不签发文字聊天所需的布尔 `host`。用 `email_preview/gateway/check_cloud.py` 联测账号、双席及原文字接口。

在 /match#friends 创建房间。/match#room=123456 仅预填号码，用户确认后提交加入请求。房间共用一张受容量和空闲策略约束的桌子，邀请中只带房间号。独立的 HttpOnly Cookie 与页面标识绑定席位，个人球局的自动保存与恢复不参与。

双方准备后进入 /duel。使用 /api/friend/ 下的接口按版本提交操作，服务器在同一张桌的锁内检查轮次、判罚和版本。状态按版本及在场标记轮询，未变化返回 204。击球和判罚写请求不重试。服务器保留最新一杆的轨迹，重连获取当前局面，不追播离线期间的多杆历史。房间保存在单个 Web 主进程中。可开启计算进程，不能把同一房间的请求分散给多个 Web 主进程。

配置 Chrome 和 playwright-core 后运行 `node DeepSnookerWeb/test_friends.cjs`。脚本启用本机临时端口和两个独立浏览器环境，测试链接和手输房号、手机横竖屏、双方出杆、断网、判罚、再战与离桌。`WEB_PACKAGE` 指向解压后的 Windows 程序目录时改测成品。

同桌操作碰上短时占用时，每桌最多允许 3 个请求按到达顺序等待，等待上限 200 毫秒。等待期间释放房间注册表锁。轮到请求后重新检查席位、球局版本与超时判罚。增量轮询和实时运杆遇忙立即返回，避免拖延击球。队列已满或超时返回 503，已经退出队列的请求不会稍后执行。若写请求的结果不明，应先同步服务端状态，切勿自动重发击球。

用 `python DeepSnookerWeb/check_friends.py` 验证同桌排队、跨桌隔离、重复写入、离桌与计时交界。真实浏览器的 `--clock` 测试先关闭前一局的上下文，再等待三端各自收到一次周期性校时响应，继续按 1 秒上限比较两个时刻的读数。

### 实时动作、观战和计时

- 球杆样本由 /api/friend/aim 接收，按版本、序号和当前出杆权校验，包含方向、左右偏移、高低偏移、实际仰角及回拉毫米数。变化时最多约每 65 毫秒发送一次。慢连接合并为最新样本。观众和对手按游标拉取，静止时降低频率，按最短方向插值。step 使用完整的最终击球参数独立计算。
- 观战码和房间号分开生成。/match#watch=123456 预填观战码，POST /api/friend/watch 绑定只读席位。每桌最多 8 席，45 秒失联回收。观众只可查询状态或退出，不更新选手心跳和桌位活跃时间。
- 服务端单调时钟记录截止时间，接收请求时在桌锁内先执行过期结算。每杆可选 0、30、60、90 秒。网页默认 60 秒，兼容旧创建请求时默认关闭计时。计时包含独立的判罚选择阶段。下一杆限时从服务器确认的轨迹时长和过渡时间之后计算。
- 用 `node DeepSnookerWeb/test_friends.cjs --live` 检查两名玩家和一名观众之间的真实绘制参数、取消回拉、击球和观战重入。用 `node DeepSnookerWeb/test_friends.cjs --clock` 验证真实的 30 秒倒计时与超时判罚。
- 选择全台视角也会加载 3D 场景。`test_browser.cjs` 验证两种 3D 镜头、点选和刷新后的视角。`test_resume.cjs` 在关闭 WebGL 的浏览器中验证存档恢复。`--clock` 使用 2D 后备绘制，另开 90 秒房间核对两名选手和观众的倒计时。`--live` 使用两名 2D 选手和一名 3D 观众，在不限时房间完整测试运杆，以免软件渲染挤占出杆时间。
- 点选时长按按下和抬起两个指针事件的时间戳计算，避免渲染卡顿被计入按住时间。杆后和全台的上限分别为 320 毫秒和 480 毫秒。`test_play.mjs` 同时检查边界、拖动和长按观察。

## 可选的计算进程和统计

合并监控可以在 `combined.py` 同目录读取私有的 `history-estimates.json`。文件仅放在对应服务器。按 `primary` 和 `friend` 分组，下一级键为北京时间日编号字符串，每个日期包含 `until`（当日基准采样的 Unix 秒）、`base` 及 `estimate`（分别为该采样的原始、估算三元组，顺序为玩家数、有效秒数、击球数）。只对登录后的历史接口追加估算字段。原始日汇总保留，超出基准的增量照常累加。日期、基准或采样时刻不匹配时使用原始记录。卡片、每日表和趋势图支持切回原始数据。

日期下可选的 `online` 数组仅列出受影响的完整 15 分钟时段。各行依次为当天时段索引（0 至 95）、样本数、原始在线人数之和、原始峰值、估算在线人数之和、估算峰值。该日任一修正行与实际采样不匹配时，整日在线指标回退到原始数据。平均在线按样本数加权，峰值取时段最大值。估算峰值的时间只显示时段，正常采样保留具体时间。联机在赛、观战及局数使用独立原始记录。

单机默认继续使用原有线程模式，关闭历史统计。独立主机可用 `python DeepSnookerWeb/web_server.py --parallel --jobs 2 --tables 32` 启动两个常驻计算进程。主进程管理会话、同桌写锁和撤销栈。正式出杆优先于等待中的试算和 AI 任务，已经开始的任务会正常完成。相同球局版本、动作、严格校验设置下可复用无扰动预演。等待队列最多 30 项，超时仍可能返回 503。服务不会自动重放写请求。

使用 `--origin` 的 HTTPS 服务可增加 `--usage-dir`，指定 Web 静态文件目录之外的私有目录。开启后，操作指南会显示统计说明。按北京时间每日更换浏览器标记，至少成功手动出杆一次才计作玩家。有效时长累加连续操作之间不超过 90 秒的间隔。次日清理去重记录，汇总保留 90 天。每 5 秒更新 `runs/usage-端口.json` 的汇总，SQLite 文件只供统计进程使用。

使用同一统计库的游戏进程应全部更新采集代码，好友桌的独立统计库也需更新。新旧采集器混用时，旧进程仍可能覆盖汇总。每天零点立即切换在线人数的统计日期，上一日的去重记录另保留 15 秒供迟到的一批操作结算。清理后收到上一日的击球时只补杆数，无法可靠去重的人数和时长不补算。各批在事务内按增量累计。用 `python -B DeepSnookerWeb/check_usage.py` 验证双进程跨日、过期清理和迟到事件。当天的浏览器数和账号后台按账号汇总的游玩数据口径不同。

源码中的 [只读监控服务](monitor/monitor.py) 单独运行，游戏进程不提供管理路由。只在同机反向代理后使用，代理需覆盖 Host 和 X-Real-IP，并且仅把 `/monitor` 及其子路径交给监控服务。启动前准备独立的随机口令，使用 24 个大写字母或数字（不含 I、O、0、1），将其 ASCII 字节的 SHA-256 十六进制摘要保存到私有文件中。不要使用文档或测试里的示例值。以下主机名与私有目录均为示例。

```sh
python DeepSnookerWeb/web_server.py --origin https://play.example.org --parallel --jobs 2 --port 8791 --usage-dir /srv/private/usage
python DeepSnookerWeb/monitor/monitor.py --host play.example.org --feed DeepSnookerWeb/runs/tables-8791.js --verifier /srv/private/login.sha --port 8795
```

两个进程各自监听回环地址。历史面板读取同端口的汇总文件，未启用统计时仍可查询实时桌况。本机 `Monitor.html` 保持原有用途，不应由站点分发。验证命令为 `python DeepSnookerWeb/check_compute.py`、`python DeepSnookerWeb/check_usage.py` 和 `python DeepSnookerWeb/monitor/test_monitor.py`，测试均使用隔离会话和合成数据。

### 个人桌与联机桌共用监控页

联机服务单独运行时，给它单独的 `--usage-dir`，并在原监控所在主机运行 [合并监控](monitor/combined.py)。以下例子沿用上面的个人桌与登录服务，联机快照来自同机 8797 端口。

```sh
python DeepSnookerWeb/monitor/combined.py --host play.example.org --upstream 8795 --port 8798 --feed DeepSnookerWeb/runs/tables-8797.js
```

- 将 `/monitor`、`/monitor/`、`/monitor/ui.js`、`/monitor/ui.css`、`/monitor/data` 和 `/monitor/history` 代理到 8798。登录和退出仍由原监控处理。反向代理覆盖 Host 与 X-Real-IP。若原监控自定义了会话 Cookie 名，用 `--cookie` 指定相同的名称。
- 合并监控仅监听回环地址。它先向原服务验证请求，再读取联机实时快照与汇总文件。保留个人桌响应结构，新增 `friend`。联机快照过期或无效时返回 `null`，保留个人桌数据。无需读取口令文件或统计数据库。
- P 表示个人桌，人数按模式显示，同桌双人为两人，练习和人机为一人。个人桌显示从首次入桌起的时长。L 表示联机房间，编号只对应可重复使用的桌位。监控不展示邀请或观战码。已入座包含暂时掉线的选手，在线选手需在最近 12 秒内有请求。观众离开即移除，失联 45 秒失效。
- 双方准备后计为开局。每次再战独立计时，正常结束、认输、判负时停表。未结束就回收的房间计为中止。开局和结束分别归入事件发生的北京时间日期，跨日完成的局按完整时长计入结束日。
- 当日玩家在两种模式下分别去重，各自至少实际击球一次。不要把两项相加当作全站独立玩家。对局时长与按操作估算的游玩时长分开统计。每 5 秒采样比赛桌数、在赛选手与观战人数，按 15 分钟汇总，小时均值按样本数加权。两个样本之间的短时峰值可能未被记录。
- 实时桌况每 5 秒刷新，历史面板每 30 秒刷新。联机接入前的时段没有样本，不能补作零。保留最近 90 天的汇总。迁移内存房间服务时先等待旧服务完全空闲，暂停新建房间并复核有无新增桌，保留正在使用的原服务。

运行 `python DeepSnookerWeb/monitor/test_combined.py` 验证计时、认证、跨日汇总和快照失效。安装 Chrome、playwright-core 后运行 `node DeepSnookerWeb/monitor/test_dashboard.cjs` 检查桌面和手机界面的合成样本、指标切换和退出登录。

### 监控后台分析

- 网关在监控脚本末尾追加 `email_preview/gateway/monitor_link.js`。新版通过 `playerAnalytics.enable()` 启用「玩家分析」和「用户管理」，原有的活跃球友与分析共用一次 `/monitor/players/data`。旧网关仍在运行时，可以在组合监控的发布包 `ui.js` 末尾加一行 `playerAnalytics.enable();`。新版导航使用 `monitorTabs`，旧网关找不到旧导航，不会启动第二轮查询。独立监控不启用账号功能。
- 所有分析都在管理员浏览器内存中完成。实时数据成功刷新时才检查账号快照，间隔至少 15 秒。按北京时间统计现存账号的每日新增和累计数量。邮箱后缀统一小写，概览只显示至少 5 人的前 6 个，其余合并。展开明细可查看每个后缀的账号数及占全部账号的比例，默认少数优先，切换排序不请求服务器。无效后缀单列为“未识别”。有效打球时间按 5 分钟、30 分钟、2、10、30、100 小时分级，恰好到达门槛即晋级，零时长单列。排行榜不含观战，时长相同时按账号编号升序。隐藏页面、退出或失去访问权限时清除展示数据。
- 「历史统计」复用原有的历史响应。热力图按北京时间星期和小时汇总，以实际采样数加权，随 7、30、90 天范围、个人和联机池及原始和估算视图联动。数据检查始终读取原始日汇总与时段，核对人数、杆数、时长、峰值及整段缺失。以当前座位数提示历史高峰，只作排查参考，不做数据回写或后台告警。当日尚未结束的时段与首日采集前的时段不计缺失。
- 运行 `node DeepSnookerWeb/monitor/test_insights.cjs`。使用合成数据、模拟时钟和拦截的 HTTP 请求核验界面、时区、口径、清屏和请求次数。

## 玩家页

Web 首页为 /，项目文档为 /docs。/match 与 /practice 共享轻量的选择页，/play 跳转至 /practice。仅进入 /game、/studio 或 /flat 后才加载球桌。桌面 Studio 的根入口保持不变。静态资源在启动时读入，修改后重启。

首页、模式选择和玩家页使用 `/static/<内容摘要>/` 下的静态资源。脚本、样式和媒体任一文件变化都会生成新前缀，相对导入沿用同一前缀。只有清单内带当前前缀的静态文件使用长期缓存。旧路径继续协商缓存，HTML、Cookie 和 API 响应保持私有且禁止存储。更新后需要重新加载旧页面才能使用新地址。

宽度不超过 1920 CSS 像素的浏览器优先使用 1920 × 1080 WebP，其他浏览器可以使用原始 4K JPEG。首页不预取球桌。选择页提示浏览器并行下载训练模块。玩家页自带公开的球台尺寸，同时读取当前球局、建立视图。杆后和全台共用一套场景依赖，进入球桌时预载一次。修改场景导入时同步检查 `views.js` 的预载清单。每一杆仍需服务器确认杆姿。

- home/site.js 先读 /api/session，仅显示同浏览器未结束的比赛或练习。/api/layouts 只返回环境的 TRAINING 列表，由 /board.js 绘制自由练习和五种经典球形的预览。这些请求都不建桌。Studio 和旧存档仍可使用 PRESETS 中的其他场景。
- 每种练习桌左下角的「手动摆球」支持拖动和点按。应用后，/api/reset 将自定义初始球形存入 setup。练习中只有进袋或飞出台面的彩球在结算时摆回，/api/undo 同步回退球位、得分和袋中记录。重新开始只使用初始 setup 或预设名称。
- 滚动发布时，solver_pool.py 在计算子进程接收首个任务前校验实际裁判模块路径。check_rollout.py 在第二份临时发布包的裁判里加入测试标识，核对预演和提交均由该版本计算。check_web.py 和 check_compute.py 覆盖四套含彩球的固定球形，长台直线开局只有一红一白。
- 点击开始后，/api/enter 建立或复用球桌，返回当前版本和网页凭据。已有进度需用户确认，再通过原有 /api/reset 提交同一版本。收到 409 时重新核对，不自动重试。刷新、后退和继续比赛不会主动 reset。
- game.js 处理应击球、球员、初始瞄准和训练信息。ruling.js 处理 D 区位置、指定球、罚分与争黑选择。使用原有 decision 与 cpu，回合和比分由服务器返回。隐藏页面不发起 AI 杆。editor.js 独立保存摆球草稿，应用时带原始版本提交，服务器复核球位。
- play.js 管理姿态、回拉、请求与回放。/client.js 共享通信与插值。沿用 state、clearance、step、reset 和 undo。姿态查询合并后按序号校验，只有当前结果可以解锁回拉，step 始终提交用户设定角度。超时时先同步，避免重复出杆。
- 首次加载时若并行的球局读取遇到网络错误、超时或网关 502、504，视图建好后仅重试一次 GET /api/state。失败后保留已建立的视图，允许手动同步。过期、限流和服务器繁忙不自动重试。Chrome 测试会中断首次读取，并检查开局、重置与出杆均只发一次。
- input.js 锁定单次拖动的主轴。瞄准增量只作用于最新的位移区间。仅从静止杆把开始的回拉可以松手提交。预设后的调整、中断、绕台和回放均不提交击球。
- stroke.js 负责输入映射与几何引导，tools.js 负责打点和可用仰角。打点半径、最大仰角和力度上限读取当前状态。默认线性。轻推曲线将行程 u 映射到 0.55u + 0.45u²，再映射到相同的有效力度区间。切换时反算行程，保持待击力度。打点为球杆局部坐标，在竖屏、左手和全台模式下保持一致。
- views.js 在同一套 Studio 场景中切换杆后透视相机和全台正交相机。spatial.js 从球台正上方取景，点选时用当前相机反投影。横屏时引擎坐标 +x 向下、+y 向右，竖屏时 +x 向右、+y 向上。沿着击球方向看，左右关系始终相同。训练预览、摆球、放大镜、试算小图和 WebGL 不可用时的 2D 全台也遵循这个方向。独立 /flat 与 Studio 的镜头保持原样。
- 打点盘下的加塞方式与桌面端共享 /pivot.js。平移、固定手架和固定后手只在交互修改打点时更新杆向。避障、预览、击球统一用实打方位角。回放和撤销直接读取已解析的方向，支点设置只在当前页面有效。
- 杆后镜头默认保持原瞄准方向。启用 followCue 后，CuePivot.sight 用实打杆向和仰角把杆轴偏移转成桌面三维坐标，镜头和焦点一起平移。只改画面，跟随球路仍由 follow 控制。加塞面板和球桌设置共用 ds.play.followCue。
- 选用弧面皮头后，同一份 action 带上 tip_crown_mm 和原杆轴偏移。青色圈是原瞄准线视角下的球面投影。后端使用沿杆击点计算冲量，详见[球房读数](../DeepSnooker/docs/ROOM.md#读懂击球点)。
- camera.js 使用球局返回的时间和轨迹。回拉至首碰期间固定视线，首碰之后按母球与首碰球路径取景。球桌静止时开放下一杆，球袋的后续运动独立播放。碰撞声按事件时间触发。
- guides.js 的简易模式用首碰的法向和切向画扩散区域。完整模式在输入停稳 230 毫秒后调用 /api/preview，最多一个请求在途。版本或输入改变立即作废旧结果，失效或关闭时不展示过期轨迹。零辅助禁用球心吸附、自动选向和放大镜。
- /game 的杆后视角覆盖视口，全台为操作区留边。杆后视角在台面长按 320 毫秒后临时隐去操作，松手恢复，长按不触发点选。切换全屏不提交动作。两种视角按画面实际尺寸重算投影，真机浏览器不支持全屏 API 时使用页面内沉浸模式。

按 [实施计划](../docs/PLAY.md) 检查电脑和手机横竖屏。用自由摆球试打，比较两种回拉曲线、高低杆和左右塞。检查双人漏击、保留判罚、复位重解与 AI 先手。检查 85° 抬杆、竖拖不改杆法、横移取消、全台选球、撤销、重试、回放和跨页面同步。test_play.mjs 检查曲线、极限打点与镜头数学，check_web.py 通过真实 Web 接口检查杆姿、球路和得分。浏览器模拟视口只验证布局与指针操作，触屏手感和移动 GPU 性能仍须用真机验证。

## 绕台、回放和声音

- review.js 将观察手势与瞄准、回拉分开。观察期间不允许提交。每次新回放使用现有的 last，暂停和拖动只修改本地时钟。原有设置、俯视或杆后、下一杆姿态在退出后恢复。收藏的是相机参数快照，跟随某球由球的标识另行控制。
- camera.js 以 60 毫秒间隔采样球路，用对称加权窗口平滑移动中心、俯角和距离。观察时间相同就得到相同机位，拖回时间轴时不会积累误差。点「下一事件」跳过支撑接触。场景、球杆、台呢和台框沿用 Studio 的模型。
- 角袋和中袋观察点使用 table.pockets 的球台中心坐标。pocketView 转到击球坐标，横向取袋口角平分线，窄屏按袋口直径留边。macro 只随近景切入，离开近景或改点观察中心后取消。景深使用 Studio 的深度缓冲，命中、落袋和停球仍取同一份引擎轨迹。
- 近景检查时先在杆后看对面中袋，再从绕台逐袋检查贴台、斜侧和俯视。启用旋转标点，验证直径极值、关闭开关、刷新记忆以及回放中标点随球转动。切换窄屏后检查四个绕台按钮。另可运行 `node DeepSnookerStudio/tests/pockets.mjs` 检查六处皮革轮廓。
- sound.js 根据碰撞前后的速度变化决定触球强度，按投影计算声像。播放前预取本地 PCM，用户交互后解码。暂停、跳转、切出页面和重播清理上一段声音。详见 [录音来源和剪辑步骤](../DeepSnookerStudio/SOUND.md)。
- 在桌面和小屏分别验证绕台后原线打进中袋、暂停在首碰时切到特写、保存两个机位、跟随红球、进袋前后拖动进度、回放中切换全台并退出。确认没有二次计分，下一杆可继续操作。关闭 WebGL 时保留二维回放和时间轴。

## 浏览器存档与恢复

Web 球桌请求用 `X-DeepSnooker-Save: 1` 选择存档。服务只在已提交的版本与非空状态读中附上 `checkpoint`，不修改旧接口的 `state` 或上一杆。未变化的轮询仍返回 204。浏览器在 `ds.web.save.v1` 保留最后一局，按桌标识和版本忽略晚到的响应，完局移除存档内容。不要记录存档正文、Cookie 或桌面标识。

选择页先查 `/api/session`，仍有原局就直接继续。原桌不在时，点击恢复才通过 `/api/enter` 取新凭据，向 `/api/restore` 提交 `version=1` 与签名存档。服务持有球桌锁，只允许写入空桌。校验失败、满桌或网络中断不会自动重发击球。存档包含当前裁判状态、袋内球、随机状态以及自定义球形，不含连续动画帧、撤销或重做历史。

默认密钥在 `runs/private/resume.key`，也可以用 `--save-key` 指定独立的持久文件。签名按站点和核心版本隔离。整个发布过程须保留同一密钥，不要打包运行目录或把密钥放进网站静态路径。浏览器存档用于单机和同桌续局，不提供玩家身份、排行榜或防止旧局重复恢复的保证。

## 浏览器测试

需要本机 Chrome、Node.js 22+ 及 playwright-core。浏览器测试会启动独立的临时服务，自行选择回环端口，运行结束即退出。覆盖独立访客、3D 出杆、同局切换 2D、撤销重做、另一桌 AI 击球、刷新和过期恢复。

```powershell
npm install --no-save --ignore-scripts playwright-core@1.54.2
$env:STUDIO_PYTHON=(Get-Command python).Source
node DeepSnookerWeb/test_browser.cjs
node DeepSnookerWeb/test_resume.cjs
```

## Windows 打包

先准备与 Studio 一致的 Windows CPython 3.12 运行时和校验通过的 NumPy wheel，参见 [核心包构建](../DeepSnooker/docs/RELEASE.md)。再下载单独的 Web 依赖。选择新的输出目录，既有包不会被覆盖。

```powershell
python -m pip download --only-binary=:all: --no-deps --require-hashes -r DeepSnookerWeb/requirements.txt -d .cache/web-deps
python -B DeepSnookerWeb/pack_web.py --out .cache/web-build
$env:WEB_PACKAGE=(Resolve-Path .cache/web-build/DeepSnookerWeb).Path
node DeepSnookerWeb/test_browser.cjs
```

## 通过同机 Cloudflare Tunnel 提供 HTTPS

在已安装上述依赖的主机上启动单个 Web 进程。将示例域名替换成自己配置的站点。

```powershell
python -B DeepSnookerWeb/web_server.py --port 8791 --origin https://play.example.com --cloudflare
```

1. 在同一台受信任的主机上运行 `cloudflared`。将公开主机名 `play.example.com` 的服务指向 `http://127.0.0.1:8791`，保留原始 Host。应用只监听回环地址，无需向公网转发 8791。
2. 保留访客协议和客户端地址头。此模式只使用 `CF-Connecting-IP` 统计请求来源。HTTP 的 GET 和 HEAD 会跳转至配置的 HTTPS 域名，明文写请求会被拒绝。仅使用 `--origin` 时仍由本机反向代理覆盖 `X-Real-IP`。
3. 禁止缓存 HTML、`/api/` 和带 `Set-Cookie` 的响应。通过公开域名访问 `/healthz`，再用普通窗口和隐私窗口分别进入训练，确认两桌的球位相互独立。直接访问本机端口缺少网关请求头时会返回 403。

隧道和域名由站点维护者单独配置。请将令牌、证书、主机配置及运行日志放在仓库和分发目录之外。运行 `python -B DeepSnookerWeb/check_web.py` 可在离线环境验证域名、转发头、重定向和会话隔离。

## 面向独立主机的 Windows 部署包

先阅读[部署指南](deploy/START.md)。直连包适用于单域名和单公网 IPv4。它基于已验证的 Web ZIP 和 [Caddy 2.11.9 的 Windows amd64 ZIP](https://github.com/caddyserver/caddy/releases/tag/v2.11.9) 构建。将原版 Caddy ZIP 保存在 .cache 目录，先与官方校验文件核对。部署构建器再次校验两份输入。不要使用已运行过的服务器目录作为输入。

```powershell
python -I -B -X utf8 DeepSnookerWeb/deploy/test_host.py
$web = Get-ChildItem .cache/web-build/DeepSnookerWeb-*-win-x64.zip
$hash = ((Get-Content .cache/web-build/SHA256SUMS.txt -First 1) -split ' ')[0]
python -I -B -X utf8 DeepSnookerWeb/deploy/pack_server.py --web $web.FullName --sha256 $hash --caddy .cache/caddy_2.11.9_windows_amd64.zip --host play.example.com --bind 192.168.1.23 --out .cache/web-direct
```

构建过程中验证 Caddy 配置并检查首页、球桌隔离和击球。验证使用同一组代理路由，向 127.0.0.1 的临时端口发送带目标域名的请求，临时签发机构只被自检客户端信任。构建成功不能证明公网 443 可达。LAN 与公网入口分别启动，公网入口还需管理员在本地确认 WAN 地址与公开托管条件。将部署目录、证书和用户自己的具体配置保留在代码仓库外。

## Windows 防火墙只读检查

在受检电脑上运行 `deploy/firewall_audit.py`，使用系统自带的 Windows PowerShell 5.1。程序读取同目录的 `audit.json`。本机配置示例为 `{"target":"192.168.1.23"}`，请换成服务器的局域网地址。请勿提交具体配置、检查结果或带有临时回传信息的包。常规 Web 包不包含诊断入口。

```powershell
python -I -B -X utf8 DeepSnookerWeb/deploy/test_firewall.py
python -I -B -X utf8 DeepSnookerWeb/deploy/firewall_audit.py
```

检查范围为当前网卡、Windows 防火墙的活动策略、TCP 8798、18443、443 的程序和监听方式。按端口、程序路径、当前网络类型、远端范围和其他条件区分候选规则。对已停止的临时接收器，按安装目录推断的规则单列，不能据此认定实际生效。当前没有监听时，规则统计仍可供排查。

程序不启动接收器，不变更日志配置。若现有权限允许，会统计最近两小时到目标地址 TCP 18443 的 Windows 筛选平台 5152 / 5157 事件（至多 200 条）和默认防火墙日志目录中当前日志末尾 5000 行内的 DROP。空白或未开启的日志无法证明流量已被允许。Windows 下权限不足时可查看部分结果，或在本机以管理员身份再次检查。请参阅 [Windows 防火墙规则优先级](https://learn.microsoft.com/en-us/windows/security/operating-system-security/network-security/windows-firewall/rules) 和 [防火墙日志](https://learn.microsoft.com/en-us/windows/security/operating-system-security/network-security/windows-firewall/configure-logging)。

默认只保存脱敏 TXT。仅附带临时回传配置的专用诊断包会提供可选的发送提示，需先确认报告，再输入 Y 才会向所示的内网接收器传送状态和计数。此方式使用明文 HTTP，仅限可信局域网。请保护临时下载包，使用完毕后停止接收器。

## 球桌使用情况

生产启动器用 `with TableWatch(app.rooms, site.port)` 包裹单实例的 `server.run()`。后台每 5 秒清理并原子替换本机 `runs/tables-端口.js`，读取失败或超过 16 秒的快照标为过期。进入球房时也执行清理，不需要等下一轮。写入失败只影响显示。关闭面板不影响回收。

球桌页单独加载 `table-use.js`。同源 `POST /api/activity` 只接受空 JSON 对象、有效会话 Cookie 和该桌的请求标识，使用服务器单调时钟。浏览器只在前台接收真实按下、拖动或滚轮输入时发送，每个标签页每 10 秒最多一次，不传具体操作。此机制用于释放闲置会话，不能证明操作者身份。打开网页、有效的主动操作及成功执行的游戏指令更新活动时间。读取状态、自动试算和杆位检查只证明仍有请求，不会重新占桌。无效命令不延长保留时间。

`Rooms` 把无桌号的暂存局和在用局一起计入内存上限。分配、释放、恢复与替换操作由同一把锁保护。重新分配前先验证限流，旧页面的请求标识不能控制复用桌号的新球局。自动化验收覆盖虚拟时钟、无访问回收、真实浏览器输入、同桌多标签、重用后的会话隔离和本机 HTML 面板。

## 运行边界

- 网站只开放项目导航、玩家、2D 和 Studio 的静态文件白名单。单独的 Web 入口复用 StudioSession 处理所有击球和判罚。桌面端的 Host、Origin 和回环监听限制保持原样。
- /studio、/flat 或同源 POST /api/enter 建立浏览器会话。/game 需要已有会话，过期后跳转至训练选择。读取和修改完整球局需同时校验随机标识及 HttpOnly Cookie。修改另需通过 Origin 和版本检查。网页不开放桌面导演接口和本机文件。
- 全局锁只用于分配、回收、限频和引用计数。每张桌独立加锁。空闲轮询不延长寿命，处理中的球局不会被回收。读到过期版本、限流、算力暂满时分别返回 409、429、503。
- 默认 Web 包没有跨进程会话存储、持久化账户或独立任务沙箱。可选的直连包另带 HTTPS 网关。上公网前应按接入地址配置网关和 HTTPS，压测实际硬件的 AI 峰值延迟、内存及带宽，按结果调整限额。不要把 32 个会话的缺省上限当成并发实测值。
