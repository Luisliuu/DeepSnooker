# DeepSnooker Studio　0.8.0

[非商业源码公开许可](../LICENSE) · [模型权重许可](../DeepSnooker/weights/MODEL_LICENSE.md) · [商业授权申请](../COMMERCIAL.md)

[下载 Windows x64 完整版 0.8.0](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.8.0/DeepSnookerStudio-0.8.0-win-x64.zip) · [完整源码](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.8.0/DeepSnookerStudio-0.8.0-source.zip) · [SHA-256](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.8.0/SHA256SUMS.txt) · [发布说明](https://github.com/Luisliuu/DeepSnooker/releases/tag/studio-v0.8.0)

**Mac 0.8.0 Beta 1 预发布版 · macOS 14+**　[**Apple 芯片下载**](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.8.0-macos-beta.1/DeepSnookerStudio-0.8.0-macOS-arm64.zip)　·　[**Intel 下载**](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.8.0-macos-beta.1/DeepSnookerStudio-0.8.0-macOS-x86_64.zip)　·　[安装与自检](../docs/MACOS.md)　·　[预发布说明](https://github.com/Luisliuu/DeepSnooker/releases/tag/studio-v0.8.0-macos-beta.1)

三维斯诺克对战、训练、AI 分析和教学视频制作。Windows 源码版双击 [studio.cmd](studio.cmd) 启动。使用方式和导演接口见[拍摄指南](studio/README.md)，另有[分镜和旁白](studio/LESSONS.md)及[更新记录](CHANGELOG.md)。

从「对战」开始一局人机比赛，右侧「AI 分析」可查看试打得分、犯规与候选评价。练习时可摆球、拖动打点，制作时可组合机位、图层和导出。切换面板保留当前球局。

## 0.7.1 · 教学视频音效

导出 MP4 时默认勾选「保留击球音效」。取消勾选可生成没有音轨的视频。慢放保留撞击声原有的音高，首碰定格只响一次。先保存一个机位，再切换到另一个机位，可在首碰时直接切镜，也可平滑过渡。高低杆对照可单独选上画面或下画面作为声源。

### 球桌和击球音效

杆后视角能看到水平库顶、弧形袋角和台呢包边。中袋与底袋的袋口铁件、网兜和阴影随新库边调整。进入回放，切换机位听同一杆的碰球、碰库和落袋声。Studio 与网页版共用[现场录音和混音逻辑](SOUND.md)。

## 球房实机画面（0.6.0）

| 克鲁斯堡风格 · 球员入口 | 公共球房 · 吧台方向 |
| --- | --- |
| ![实时比分与球位吊屏](../preview/theatre.jpg) | ![公共球房与邻桌](../preview/hall.jpg) |

从「工具 → 球杆与球房」选择场地，按 **8** 看全景。重新打开面板选择专用机位，拖动微调，保存机位后可用同一构图重拍。台呢与木饰可以独立选择，不改变台面物理参数。

切换台呢后可以在面板内查看近景。点「整杆预览」能同时看到 1450 mm 整杆和局部特写。沿杆滑动或按左右方向键移动观察点，选择 3×、6× 或 9×，拖动特写旋转球杆。按 Home 和 End 可直接查看皮头和尾标。在「球桌镜头」里选「后把实景」或「整杆侧视」，还能检查球杆在当前场地下的效果。

**拍摄落袋**　进球后选「接球滑道」，将时间轴拖到绿色进袋标记，以 **0.1×** 播放。默认导出包含球在滑道上停下的过程。[查看慢放短片](../preview/Pocket-Return.mp4?raw=1)

## 试拍一杆

选择「越球架杆」并按 7。把高低打点从 −4 mm 移至 +7 mm，观察蓝球上方的杆身间隙和右侧可用仰角。按 8 从较低的球房机位检查背景与桌身。再试「贴库练习」「跳球练习」和「扎杆练习」。在杆后、特写、侧视或手架机位勾选「球杆」和「近景手架」查看支撑姿态。按 3 切换到杆后，左键横拖瞄准、竖拖升降，Shift 加左拖微调瞄准。松开左键后可切换拖动方向。其他机位单击台面瞄准，按住左键拖动环绕，Shift 拖动平移。先切到「摆球」再移动球。

加塞时，勾选画面右下角的 **视角随杆** 可让杆后镜头随杆轴平移和转向。默认关闭，便于从原瞄准线观察杆头偏移。切换只改变取景，同一杆的预览与出杆参数保持不变。

## 结构和依赖

- studio/scene.js、materials.js、interior.js 负责机位、球体和房间。桌面尺寸、库鼻位置、球杆避让包络及袋口控制点由引擎的 /api/table 提供。
- studio/cues.js 生成 1450 mm 球杆与离屏选杆预览，和 rig.js 共用 9.5 mm 杆头与锥度。手架默认关闭。在「工具 → 球杆与球房」中可旋转查看八支预设、按场景配杆，或将六种前节、八种后把与有无接牙自由搭配。按 3 观察瞄准面。网页与 Studio 共用 studio/catalogue.js 中的配杆表。
- studio/venues.js 按需生成阶梯看台与多桌球房，按 8 查看。导演接口可独立发送 `cueModel`，或用 `cueShaft`、`cueButt`、`cueJoint` 单独更换部件。用 `venue` 选择球房（club、theatre、hall）。切换外观不会修改球局或物理参数。
- studio/cloth.js 绘制台呢、包库和接触阴影，studio/pockets.js 生成带皮革包边的底袋和中袋、交织绳网及接球轨，studio/finishes.js 生成木纹、漆层和表面配色。可独立切换三种木饰、八款台呢和母球颜色与成色。studio/resin.js 提供母球色板，磨痕固定在球面上，随母球旋转。纹理由程序离线生成，项目没有打包网页照片。
- studio/returns.js 根据落袋事件以 2 毫秒步长演算袋内下落、网绳阻尼形变、双轨滚动与排队停靠。渲染、拖动时间轴和导出视频共用同一条记录。Studio 在独立的球局历史中保留进球顺序，不改变台面求解和判分。
- 六段直库的绿呢平顶距台面 38 毫米，横向宽 38.5 毫米。朝球一侧过渡到高 32 毫米的库鼻，袋肩沿控制点平滑弯入袋内。尺寸是本模型的设计值。外形参考 [L77 胶边截面](https://discountpooltables.ca/shop/snooker-table-l77-cushion-rubber-set-6/) 和 [星牌球台的袋口近照](https://store.snookerpot.com/products/star-xing-pai-xw105-12s-professional-snooker-table-usa)。
- 中袋和底袋的皮革接缝与木框共用高度基准。台呢只沿台板切面翻下，袋网的后排系在皮革内侧。木框上表面距台面 42.5 毫米，中袋、底袋的皮革中央分别高出木框 0.45 和 0.65 毫米。运行 `node tests/pockets.mjs` 可核对平顶、接缝高度、开口和网绳位置。`node tests/returns.mjs` 检查落袋后的接球和回放。
- studio/rig.js 根据实际杆轴、库边、袋口和各球位置选择手架距离与腕姿，求解各指的屈伸和张角。studio/hand.js 把左手绑定到掌骨根节点和 15 段指骨，更新蒙皮、指甲、袖口和接触阴影。
- 手部使用 [Mint Open Palm Hand](https://mint.gg/free-3d-models/open-palm-hand) 的 CC0 模型，含 19,184 个三角面和三组贴图。[来源、校验及改动](studio/vendor/open-palm.LICENSE.txt)随包提供。原作者未注明真人扫描来源。浏览器直接读取本地 GLB 文件。
- studio/director.js、capture.js 和 soundtrack.js 处理教学图层、交互、运镜与音视频编码。studio/serve.py 只绑定本机。studio/demo.py 可直接驱动当前球桌。
- studio/Launcher.cs、host.py 和 pack.py 属于 Studio。打包时从根目录 versions.toml 读取版本。程序包包含一份匹配的物理引擎与 2D 球房，运行时不要求安装开发环境。
- 开发时使用同级目录 DeepSnooker 的引擎、共享控件和权重。可通过 DEEPSNOOKER_ROOT 指定其他兼容源码目录。当前对应核心版本 0.15.0。物理改动集中在核心目录，Studio 只显示已校验的杆姿。独立发布前重新验证两者。
- 保留旧 DeepSnooker/studio.cmd 和 Python 模块导入入口，旧发布包不受影响。

## 球房场景

在「工具 → 球杆与球房」选择场地，按 8 看全景，重新打开该面板可选场地专用机位。切换时保留球位、台呢、木饰和物理参数。

- `studio/venues.js` 管理场景缓存、批量绘制、地面阴影和灯光。两个扩展场景均在首次选择时构建。
- `studio/theatre.js` 沿主桌长轴布置比赛入口、阶梯看台、解说窗、摄像机和灯架。吊屏显示当前球局比分和渲染帧的球位。侧屏用俯视图标出球位，省去第二次三维场景渲染。
- `studio/hall.js` 构建八张陈设用邻桌、临窗卡座、球杆架、奖杯柜和吧台。邻桌配置由固定种子生成，不参与碰撞或计分。

## 开发与发布

在项目根目录执行。便携构建依赖核心项目预置的 CPython、NumPy wheel 和 Windows .NET Framework 编译器。输出目录须为新版本目录。

    .\check.cmd
    node tests\rig.mjs
    node tests\returns.mjs
    node tests\controls.cjs
    .\build.cmd

check.cmd 在临时端口验证接口、试杆和摄像机指令。骨骼和滑道测试建议使用 Node.js 22 或以上版本。浏览器测试另需Chrome 与 playwright-core，可用 PLAYWRIGHT_CORE 指定模块路径。测试自动创建并关闭独立的本地球局。build.cmd 运行启动器自检、打包环境测试和 ZIP 完整性检查。可指定 --out 另存测试版本。

共享引擎测试在 DeepSnooker 目录运行 .\.venv\Scripts\python.exe -B -X utf8 -m unittest discover -s tests 。物理限制会改变旧版的走位和 AI 选择。旧记录请保留当时的版本信息。

## 限制

视觉采用实时渲染。球房反射来自台面中央的静态采样，近球反射为近似计算。贴库校验继续采用原有的锥形球杆与库边、袋口避让包络。木框和库顶的显示高度有所降低，贴库时系统可能比画面所需多抬一点杆。碰球后轨迹由引擎生成。后方障碍球使用有限长度的锥形杆扫掠检测。手架采用固定骨长、关节限位和离散候选搜索。掌部与指腹接触为视觉近似。极端球形可能需要辅助支撑，仍保留左手并在机位 7 提示。关节限位未按个人活动度标定，手部不参与冲量计算。后端击球可行性由球杆与球桌、其他球的几何关系决定。

## 造型参考

[世界斯诺克巡回赛的手部特写](https://www.wst.tv/news/2024/october/29/guess-the-hands/)和 [Sporza 的俯视手架照片](https://sporza.be/nl/2023/04/18/wat-doe-je-met-de-nachtmerrie-van-elke-snookerspeler-een-kapot-laken~1681820534042/)用于对照虎口、指根与手腕的相对位置。[GCL 的袋口维修图](https://gclbilliards.com/enlarge-to-template-size-snooker-table-pockets-on-riley-aristocrat-in-derby/)和[球桌侧面照片](https://www.ricardo.ch/de/a/8ft-riley-aristocrat-snooker-table-1284817878/)用于对照木库、皮革、网套和球道的层次。从台面检查袋口时，参照[伦敦大师赛角袋俯拍](https://www.sportphotogallery.com/snooker/snooker-table-corner-pocket-view-masters-final-london-2023-42922/)判断木框与绿呢的位置，参照[GCL 中袋维修照](https://gclbilliards.com/wp-content/uploads/2013/08/Derby-AC-middle-pocket-610x457.jpg)和[全尺寸球台中袋](https://www.abcsnooker.co.uk/images/virtuemart/product/bw5.jpg)调整两侧库嘴、皮革和网结的可见比例。球房几何、衣料和木纹均在代码中构造，未做单台实物的尺寸反求。

### 球杆与场地参考

[Peradon Royal](https://www.peradon.com/royal) 和 [Parris Supreme](https://www.parriscues.com/supreme-cue.html) 用于对照通杆、插花、接牙和黄铜箍的结构。[实拍木纹](https://sailycue.com/en/guides/snooker-cue-grain-guide/)用于对照前节，纹理由代码生成。[克鲁斯堡单桌座位图](https://static.seetickets.com/content/SeeTickets/WebAdminUploads/WST_2425_WC_WEBSITE_TABLE%20PLAN_1%20TABLE_A4%20DOCUMENT_CAZOO_v3_NnGjWhjEkU.pdf#page=1) 用于参考看台围合方式。球房内使用原创标识。桌外陈设为静态模型，场地尺寸没有按实地测绘标定。

### 场地参考照片

[Chris Downer 拍摄的克鲁斯堡单桌布置](https://www.geograph.org.uk/photo/3966652)及[决赛现场的吊屏与转播设备](https://www.geograph.org.uk/photo/3966725)用于对照场地关系。[Northern Snooker Centre 的球桌和观赛座席](https://www.northernsnookercentre.co.uk/snooker)和[场馆相册](https://www.northernsnookercentre.co.uk/gallery)用于参考公共球房的灯光、座椅和墙面设施。场景、标牌、海报、织物、窗景和灯光均由代码生成，未分发参考照片。座席数量和空间尺寸按虚拟拍摄需要调整。
