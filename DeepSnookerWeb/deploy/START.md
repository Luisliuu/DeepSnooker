# DeepSnooker Web · 服务器部署

按本版许可，个人非商业自用时请限制为仅本人可访问。机构使用或允许他人连接前须取得书面授权，即使免费或仅限局域网。详见[授权指南](https://github.com/Luisliuu/DeepSnooker/blob/main/COMMERCIAL.md)。

目标域名 https://play.example.com/　服务器 192.168.1.23　Windows 10 / 11 x64

## 先在家里试打

1. 完整解压到服务器上新的、仅自己使用的固定文件夹。保留旧版服务。
2. 双击 Start-Server.cmd，保留窗口。同一家庭网络中的电脑或手机访问 http://192.168.1.23:8798/ 。若 Windows 询问入站权限，仅为可信家庭专用网络的本地子网放行这个 TCP 端口。不要关闭防火墙。不要将 8798 转发到互联网。
3. 双击 Check-HTTPS.cmd 可独立自检。这会在本机临时端口，用测试证书验证目标域名、首页、实际出杆与独立球桌。测试结束即清理，不会把根证书装进系统，也不会申请公网证书。PASS 仅表示本机的测试通过。

## 公网直连前

- 本包使用单个公网 IPv4 和 HTTPS 根域名。目标地址写在 deploy/site.json。请确认本机保留了这个局域网地址，有运营商允许的公网入口，并核实接入、备案及对公众运营的条件。
- 路由器 WAN 地址属于 10.0.0.0/8、172.16.0.0/12、192.168.0.0/16 或 100.64.0.0/10 时，先确认上级光猫路由或运营商 NAT。此时单独转发家中路由器通常不够。不要把这些地址或代理出口填入公网 DNS。
- 直连成立后，根域名的 @ A 记录指向实际宽带的公网 IPv4。本包没有 IPv6 入口，不为它添加 AAAA。宽带地址变化后需更新解析。
- 只需将公网 TCP 443 转发至 192.168.1.23 的 TCP 443。Windows 防火墙按需仅为本包的 Caddy 限定 443 入站。保留路由器远程管理关闭，勿用 DMZ，勿映射 8791、8792、8798 或文件共享端口。
- 如果条件尚未确认，保持在第一步的局域网模式。程序不会代改路由器、DNS、防火墙或开机启动。

## 启动网站

1. 条件具备后双击 Start-HTTPS.cmd。按窗口提示核对 WAN IPv4 并确认公开网站和证书协议。域名和 WAN 地址不匹配时会停止。Caddy 通过 TLS-ALPN-01 在 TCP 443 申请和续签证书。访问时使用完整的 https://play.example.com/ ，本包不提供 HTTP 跳转及 www 别名。
2. 网关连接同机 127.0.0.1:8792 的单个游戏进程。局域网试打和公网是独立的服务，会话互不共享。每个服务默认 32 桌、2 个并行计算任务，空闲 60 分钟清桌。这些是保护上限，实际并发性能仍需按机器测试。
3. 保持服务器唤醒、窗口和登录状态。用关闭 Wi-Fi 的手机检查 https://play.example.com/healthz 、首页、对战与训练出杆。仅看到本机启动提示不能确认公网可达。
4. 停止时在对应窗口按 Ctrl+C，内存中的球局会清空。停止公网托管时同步撤销专用端口转发、入站许可和 DNS 记录。旧版 8791 服务不受影响。

deploy/private 仅在正式验证或托管时生成，可能含证书私钥和 ACME 账户。保护此目录，勿分享运行后的目录，勿上传到代码仓库。升级时在本地安全保留证书数据，分发只用最初的 ZIP。

## 组件与文档

游戏操作见 README.txt。脚本均使用内置 Python。Caddy 2.11.9 原版许可见 licenses/Caddy.txt。
https://github.com/caddyserver/caddy/releases/tag/v2.11.9
https://caddyserver.com/docs/caddyfile/directives/tls
https://letsencrypt.org/docs/challenge-types/
https://letsencrypt.org/repository/
https://help.aliyun.com/zh/dns/add-a-dns-record
https://www.iana.org/assignments/iana-ipv4-special-registry/iana-ipv4-special-registry.xhtml
