# DeepSnooker 官网英文界面

[中文首页](https://direct.deepsnookerstudio.com/)和[英文首页](https://direct.deepsnookerstudio.com/en)共用域名。首页、比赛、练习和使用说明提供双向语言切换。邀请链接和观战链接的片段保留在浏览器内。英文球桌可以从设置或工具菜单回到同一张中文球桌。中文球桌保持原样，从大厅或首页打开英文版即可继续。

从 [Tutorial](https://direct.deepsnookerstudio.com/en/tutorial) 选择第一杆、控件讲解、杆法或视角课程。[Player guide](https://direct.deepsnookerstudio.com/en/docs#guide) 提供可搜索的操作手册和力度示范，无需占桌。[Practice](https://direct.deepsnookerstudio.com/en/practice) 提供六种球形，进入练习后点左下角的 Edit layout 可以手动摆球。

## 服务边界

- 这是香港官网独立部署的界面层。它依赖官网的自定义首页、公告服务、双版本路由和已有 Waitress 环境。普通 Web 启动器使用中文界面。0.8.1 离线游戏从本地词表生成双语界面，不依赖官网服务。
- 网关只转发指定的 GET 和 HEAD 页面。原始中文首页的文件与 HTTP 响应保持不变。原有反馈脚本与语言入口一起从单独的静态目录提供，避免改变已排期更新使用的首页摘要。
- 英文界面从对应版本的 HTML、JS 和 CSS 生成。UI 词条仅匹配第一方界面文本。规则、房间 ID、Cookie、存档令牌及写请求沿用原协议。客户端只为显示转换已知的裁判、错误和决策说明。未收录的提示保留原文。新公告需要同步添加相应英文词条。
- 中文练习、比赛和使用说明在语言服务无法连接时回退到原入口。中文球桌、游戏 API、监控、下载和评论提交仍通过各自的原路由。
- 已带版本号的脚本按资源路径缓存，浏览器缓存 5 分钟。旧球局的无版本脚本根据会话选择上游，禁止缓存。切换语言会重新加载页面，请在击球结束后操作。页面内尚未提交的编辑和回放进度不会随页面切换迁移。

## 回归验证

在仓库根目录用项目环境运行以下检查。

```sh
python DeepSnookerWeb/english/test_english.py
python DeepSnookerWeb/check_web.py
python DeepSnookerWeb/check_friends.py
node DeepSnookerWeb/test_play.mjs
```

新增页面文案后，在相应 JSON 词表添加翻译，再检查网页中的英文语序、引号与拼接空格。词条会进入 HTML 及 JavaScript 源码，请使用排印引号。测试会检查页面和脚本的中文残留、资源路径、旧局选择、会话头、跳转和只读边界。独立部署的首页需要另测。

官网的球桌和语言服务独立发布。每次变更球桌界面或公告时，使用实际候选应用和将要发布的独立首页再运行一遍测试。将 `DS_TEST_WEB_APP` 设为包含 `web_server.py` 的应用目录，将 `DS_TEST_WEB_HOME` 设为独立的首页 HTML 文件路径，然后运行 `python DeepSnookerWeb/english/test_english.py`。不设置变量时检查当前工作树。语言包的新增词条必须与游戏更新一起验证，尤其是新引入的脚本和动态拼接的提示。

`tutorial.json` 包含课程、操作手册、提示和公告。已发布的游戏脚本使用游戏版本号，英文脚本额外使用翻译内容摘要，确保只改词表时浏览器也会加载新模块。旧的 `/en/static/` 路径仍可访问。`/en/tutorial` 跳转至 `/en/practice?mode=tutorial`，旧局仍可按原版本继续。

2026-12-23 使用官网当前版本及预定器材更新版本进行了 Chrome 交互测试。覆盖邀请、观战、出杆、回放、跨语言续局及两种球房。正式站验收使用独立会话查看球桌，没有执行正式站击球或提交反馈。

## 运维记录

本次部署使用单独的 systemd 服务 `deepsnooker-english`，仅监听回环地址。发布程序依赖香港站已有的部署模块。它绑定本次上线前的网关、首页和反馈脚本摘要。再次发布前应核对最新版本，不能直接重放历史部署。

候选配置先通过 Caddy 校验和内部页面检查。切换通过原网关热加载，同时检查旧服务进程、官网 TLS、静态文件、监控权限和已排期更新预检。失败时自动恢复变更前的路由。仅当网关仍是本次发布的配置时，可在对应的服务器暂存目录用部署环境执行 `publish.py rollback`。如果网关已有后续修改，请保留后续路由，仅撤回 `gateway.caddy` 中的片段。回滚无需重启球局服务。
