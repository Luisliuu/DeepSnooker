# 保留球局的网站更新

本页适用于使用 `rollout.py serve` 的服务。原来的 `web_server.py` 和桌面启动器仍能单独运行。**首次接入前，先查旧服务的在用桌、计算任务和暂存局。** 旧进程没有导出接口时，更新脚本读不到其中的球局。可以把新版放在独立目录并登记为下次启动入口，继续运行旧服务。不能把旧服务的强制重启当成无损迁移。

## 如何选择

| 变更 | 操作 | 玩家体验 |
| --- | --- | --- |
| 首页图文、样式、使用说明 | `home` | 新打开的大厅显示新版，已打开的球局不刷新 |
| 兼容的网页、AI、房间逻辑 | `publish` | 旧桌留在原版本，新访客和从大厅确认的新局进入新版 |
| 需要撤回本次变更 | `undo-home` 或 `rollback` | 更改默认版本，另一版本的进行中球局仍能继续 |
| 修改网关本身、升级解释器、变更核心版本或存档格式 | 单独做兼容和迁移测试 | 不在普通滚动发布范围内 |

## 在本机运行

在仓库根目录安装[开发依赖](DEVELOPMENT.md)。以下示例选用新的私有数据目录，位于仓库与网站目录之外。源码方式通过 `git ls-files` 确定清单，读取当前工作区的实际内容。先检查工作区并将新文件加入索引。成品方式的 `--source` 应指向只含程序文件的 `app` 文件夹。

```powershell
$state = Join-Path $env:LOCALAPPDATA 'DeepSnooker\rollout-demo'
function Invoke-SnookerRelease { python -IB -X utf8 DeepSnookerWeb/rollout.py --root $state @args }
Invoke-SnookerRelease stage blue --source .
Invoke-SnookerRelease init blue --port 8791 --tables 32 --jobs 2
Invoke-SnookerRelease serve
```

首次只执行一次 `init`。日后启动只需 `serve`。打开 http://127.0.0.1:8791/match 开一局。另开 PowerShell，重复前两行定义，再按需执行下列命令。每次发布使用新的名称。多个管理员需要串行提交操作。

在 Windows 便携包根目录操作时，函数中的解释器改成 `.\runtime\python.exe`，脚本改成 `app/rollout.py`，程序来源改成 `--source app`，大厅来源改成 `--source app/home`。保留原来的启动器目录，后续发布使用其他独立目录的程序。

```powershell
Invoke-SnookerRelease status
Invoke-SnookerRelease home lobby01 --source DeepSnookerWeb/home
Invoke-SnookerRelease undo-home
Invoke-SnookerRelease publish green --source .
Invoke-SnookerRelease status
Invoke-SnookerRelease rollback
Invoke-SnookerRelease backup
```

- 服务只监听本机回环地址。反向代理部署时，在初始化阶段传入 `--origin https://play.example.com`，保留原域名和 Host，由本机代理覆盖客户端传来的 X-Real-IP。使用 `--usage-dir` 沿用历史统计目录及其 `private/resume.key`，`--report` 指定原有私有监控目录。管理员命令和网关应使用同一服务账户及同一私有目录。
- 更新大厅仅替换固定的首页资源，保持接口兼容。它只作用于当时的默认版本。应用发布使用对应发布包里的大厅。发布后的响应头 `X-DeepSnooker-Build` 可用于核对路由。对战页内的重试、刷新和断线重连继续用原桌。
- 发布前制作带时间的数据库备份，验证文件摘要、入口、版本信息与一次独立试打。检查失败时原默认版本不变。切换时原子替换 `active.json`。运行中检测到默认子进程退出或连续服务错误时，尝试回到上一版，再按仍有球局的版本重建进程。切换未收到回执时先查 `status` 和日志，核对请求文件，避免重复操作。
- 两版共享 32 个活跃桌位和 2 个并发计算名额。各版本的计算进程池独立，交叠期间需要额外内存。暂存桌让出活跃名额，每个版本最多保留 32 桌含暂存。满桌时按原规则优先替换该版最久未用的暂存桌。旧版无活动请求、无存档且过了宽限期（默认 120 秒）才退出。尚有两版在用时拒绝第三版。使用 `status` 查看仍有球局的版本。
- 不要把好友开发包发布到只支持个人玩法的站点。只有完整发布包参与玩法和核心版本检查，单独发布大厅时需使用同一站点对应的资源。

## 故障恢复与数据边界

球局按版本写入私有 `tables.sqlite3`。原浏览器保有对应会话时可继续最近一次已提交的球位、分数、出杆权和待判罚。个人局保留浏览器存档兜底。默认个人局失联 90 秒或无动作 180 秒转入暂存，闲置一小时后释放。好友开发版独立保留双方席位，恢复后重新给予连接时间。回放、撤销历史和计算中的中间状态不持久化。响应丢失时先同步版本和球局，不自动重发击球。

服务器进程退出时可能短时不可用。恢复时用原目录、原域名和相同程序重新执行 `serve`。版本目录、密钥、数据库或来源不匹配时先检查日志，不要直接重新初始化。正常回滚不会把旧备份写回在线库。磁盘故障时，在离线副本上核对数据、签名密钥、配置及各版本文件，再安排恢复，备份之后的进度可能无法找回。

数据目录含数据库、服务密钥、监控、版本文件和备份。限制为服务账户可访问，禁止作为静态目录发布、提交到 Git 或放入下载包。备份和已退出的版本文件保留供回退，需另行安排空间与保留策略。完整灾备还需保存 `config.json`、版本目录和大厅资源。

## 旧桌与页面资源

`/studio`、`/flat` 和 `/game` 的页面及后续装载的脚本、样式、手架和音频需要使用同一组 `/static/<版本摘要>/` 地址。API 继续走原路径。检查旧球局时要用切换前持有个人局的浏览器，再用全新浏览器打开相同入口，核实两者的打点、回放和三维场景都能显示。

从未为 Studio 生成上述地址的旧服务迁移时，旧 HTML 会继续请求 `/main.js`、`/room.js`、`/director.js` 等根路径。保留旧局的网关要对这些脚本及其依赖使用与 HTML 相同的会话分流规则，按 Cookie 区分可变响应，禁止共享缓存跨版本复用。所有旧局与暂存退出后再下线兼容规则。带摘要的不可变静态文件仍按各自摘要分发。

## 回归验收

```powershell
python -IB -X utf8 DeepSnookerWeb/check_rollout.py --load
node DeepSnookerWeb/test_rollout.cjs
```

浏览器测试使用本机 Chrome，`PLAYWRIGHT_CORE` 指向 playwright-core 包目录，`TEST_PYTHON` 可指定 Python 解释器。测试只访问临时回环端口。测试成品时给 Python 命令增加 `--source <app目录>`，给 Node 命令追加同一个目录。并发用例使用模拟球局，不能替代跨地区网络测试或长期容量测试。
