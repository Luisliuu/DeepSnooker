# DeepSnooker Web 开发与验收

部署 Windows 成品包请看 [README](README.md)。以下命令从仓库根目录运行，默认使用 Python 3.12。后端依赖与桌面版分开管理。

## 源码试运行

```powershell
python -m pip install -r DeepSnooker/requirements.txt
python -m pip install --only-binary=:all: --require-hashes -r DeepSnookerWeb/requirements.txt
python -B DeepSnookerWeb/check_web.py
python -B DeepSnookerWeb/web_server.py
```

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

- 仅把 2D 和 Studio 的静态资源白名单提供给浏览器。单独的 Web 入口复用 StudioSession 处理所有击球和判罚。桌面端的 Host、Origin 和回环监听限制保持原样。
- 只有访问根页面或 /flat 可以建桌。网页包含当前球桌的随机标识，动态请求同时校验此标识及 HttpOnly Cookie，失效时返回 410 并提示刷新。每次写入还要通过 Origin 和球局版本校验。浏览器拿不到文件系统或桌面导演接口。
- 全局锁只用于分配、回收、限频和引用计数。每张桌独立加锁。空闲轮询不延长寿命，处理中的球局不会被回收。读到过期版本、限流、算力暂满时分别返回 409、429、503。
- 程序没有跨进程会话存储、持久化账户、独立任务沙箱或公网接入层。上公网前应按接入地址配置网关和 HTTPS，压测实际硬件的 AI 峰值延迟、内存及带宽，按结果调整限额。不要把 32 个会话的缺省上限当成并发实测值。
