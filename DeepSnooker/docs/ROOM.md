# DeepSnooker 虚拟球房

在 DeepSnooker 目录双击 [room.cmd](../room.cmd)，或在 start.cmd 选择 T。保留启动窗口，打开 [本机球台](http://127.0.0.1:8765/)。用 Ctrl+C 停止服务。若端口已被其他程序占用，可以运行 `.\room.cmd --port 8766` 并访问启动窗口打印的地址。前端资源和物理模型全部在本机，不需要打开其他游戏。

## 对战入口

左上角选择 **人机对战 · 我先** 或 **人机对战 · AI 先**。人机对战只自动执行 AI 的回合，选择 **工具 → AI 决策** 可看选杆依据。双人计分则由两位本地玩家手动处理。详见[人机球手、等级和自我对弈](PLAYER.md)。

## 分析一杆

右侧「对战」「练习」「AI 分析」仅切换控件，3D 版另有「制作」。切换左上角的计分方式或选择预设会重开球局。对战中打开「AI 分析」，可跟随 AI 的每次决定。面板区分当前试算、本杆决策和上次 AI 决策。按「收起」返回原面板。

双人计分或人机对战时，点「分析当前局面」调用只读的 `/api/tactics`。可以比较得分次数、犯规与排序分。点候选旁的「瞄准」会更新瞄准参数并打开预测线，按空格才出杆。需要选位、指定或处理判罚的方案只供查看。计划中的下一杆取决于理想停点，实际出杆后会重新规划。自由练习使用原有的「推荐一杆」。

力度百分比按 `drive / max_drive` 四舍五入。网页接口的轨迹增加 `initial_speed_m_s`，为求解器首帧的三维速度大小。Python 使用 `frames=True` 的记录格式保持不变。预测时显示无随机误差的初速，回放时显示执行初速。关闭预测线时仍显示力度百分比。

## 在球桌上练习

所有练习球形中，进袋红球留在袋内。只有进袋或飞出台面的彩球在每杆结束后按分值从高到低摆回，优先放回本球点，其次放在最高分空点。只被撞动的彩球停在实际落点。所有点位都被占用时，按比赛的摆球规则在本球点附近寻找空位。红球清完后仍可重复练彩球。正式比赛清彩阶段维持原有规则。

1. 在左上方选择自由练习、红球排阵、标准球局、自由球练习、炸球练习、中袋练习、低杆练习、加塞练习、扎杆练习、跳球练习或只留母球。选择 **低杆练习** 后按空格即可打出一杆强低杆。
2. 在自由击球中拖动任意球即可调整位置。点 **摆球**，从球台上方选球后点空位添加，右键或拖出台面移除目标球。编辑球形会重新计分。需要重置到当前布置时用 **重摆**。Ctrl+Z 撤销，Ctrl+Y 重做，最多保留 100 步。
3. 切回 **瞄准**，单击台面或在空白处拖动。左右键每次转 0.1°，按住 Shift 每次转 0.01°。上下键每次改变力度 0.05，按住 Shift 每次改变 0.01。也可直接输入数字，按回车确认。
4. 调节力度和仰角。在打点盘上拖动红点，双击回中。外圈对应 13 mm，向下为低杆。拖到圈外时保持方向并限制半径。直接输入数值时优先保留最后编辑的一轴，必要时缩小另一轴。白色虚线表示母球路线，金色虚线表示首碰目标球路线，空心圆标记预测停点。
5. 按空格击球。回放时可暂停、拖动进度条、调速或跳至落点。击球记录保留本页面最近 100 杆，包含已撤销的试杆。刷新页面后只恢复服务中还可回放的最后一杆。
6. 在 **工具** 里选 **推荐一杆**，AI 会填入候选杆法，仍可手动修改。**自动连打** 会接管双方，按 Esc 或点停止连打，在本杆后交还控制。**模拟设置** 可切换台呢和出杆波动。
7. 在 **工具** 里选 **保存球形**，导出当前球位、应击球、台呢和模式。选 **导入球形** 可加载 JSON。分数和撤销历史仅保存在运行中的服务里。关闭服务前请保存想保留的球形。

### 扎杆与跳球

选择下列球形后，球房会填入打点和角度。保持标准台呢、自动球杆、精确出杆，按空格即可试打。每次比较前按「重摆」恢复预设。

| 练习 | 力度 q | 仰角 | 打点 | 可观察到的结果 |
| --- | ---: | ---: | --- | --- |
| 扎杆练习 | 5 | 80° | 左 6 mm，低 11 mm | 母球向右约 30 cm 后回弯，绕开蓝球，首碰红球 |
| 跳球练习 | 4 | 50° | 居中 | 母球最高离台约 89 mm，越过蓝球，约 269 ms 落台后碰红球 |
| 跳球对照 | 2.5 | 50° | 居中 | 在相同球位上先碰蓝球 |

开启预测轨迹，首段腾空高度达到 8 mm 时，金色实线和空心小圈分别标注飞行段与首次落台点。小图横轴为时间，纵向按球的实际直径与腾空高度同比例绘制，障碍球标在母球从它上方经过的时刻。主视图用阴影和轻微的视觉抬高表示离台。回放速度可降到 0.1×。发生碰撞或飞出时，图示在该处结束。

自由击球允许跳球。双人计分会对首段飞行中直接越过整颗障碍球的情况判犯规。这里只处理明显的越球，未覆盖多次起跳、贴球和复杂接触等全部裁判情形。参见 [WPBSA 规则第 2 节第 20 条](https://wpbsa.com/wp-content/uploads/2198_WPBSA-Rulebook-2024-25.pdf#page=19)。飞出台面和落袋单独记录，母球会复位。高仰角的打点响应和飞出台面的边界按近似模型计算，尚未实测标定。

后端可以直接比较两种力度，不会改变当前球位。

```python
from snooker_room import Room

room = Room("jump")  # 传 "masse" 可切换到扎杆
move = room.observe()["practice_shot"]
for q in (2.5, 4.0):
    trial = room.preview(dict(move, drive=q), frames=True)
    print(q, trial["first"], trial["flight"], trial["off_table"])
```

### 平移、固定手架和固定后手

先用中杆瞄准，再用打点盘或手位滑条加塞。默认平移保持杆向。两种旋转方式会立即更新方向栏、避障和预测轨迹。滑条从击球者的视角操作，俯视图的金色圆环标出杆身范围内的固定支点。

| 加塞方式 | 打左塞时的操作 | 支点到母球中心的水平距离 | 左塞 6 mm 时的杆向变化 |
| --- | --- | --- | --- |
| 平移 | 整杆左移 | 无 | 0° |
| 固定手架 | 后手右移 | 初始 220 mm，可调 80–320 mm | 左转 1.56° |
| 固定后手 | 手架左移 | 初始 1200 mm，可调 600–1400 mm | 左转 0.29° |

右塞方向相反。两处距离分别设置，取台面投影，初始值是操作预设。设杆轴横向偏移为 x，支点距离为 D，转角为 asin(x / D)。改变支点或打点只叠加新旧转角之差，回中消去当前转角。手动输入的方向始终是实打杆向。旧回放、预设和 AI 给出的绝对角度直接使用。转角与母球离杆时的挤压角分开计算。

### 读懂击球点

实心点表示打点盘设定的杆轴偏移。青色圈标出球杆碰到母球的位置，按实际仰角从转杆前的瞄准方向看。自动抬杆时读数跟着更新。发生旋转后面板会列出两组坐标。

- **原线投影** 用于对照瞄准时看到的位置。原线与实打方向采用相同的实际仰角。
- **沿杆击点** 是从转动后的球杆方向看到的初触点。引擎用这组横向和竖向分量计算出球速度、侧旋和挤压。鼠标悬停在原线读数上还可查看相对球心的垂直高度。

默认沿用原有点接触模型。勾选「弧面皮头」后，按 Studio 皮头球冠的 9.6 mm 曲率半径计算首次相切位置。三种加塞方式均可独立开关，比较时应保持同一设置。以仰角 1.5°、左塞 6 mm、高低 0、手架距离 220 mm 为例，固定手架后左转 1.56°。默认沿杆击点在左侧 6 mm，原线投影在左侧约 5.30 mm。勾选后分别为 4.39 mm 和 3.69 mm。以上是模型计算值，实际皮头会变形，仍须实台验证。

### 比较加塞后的偏角与弯曲

选「加塞练习」，保持预测轨迹开启。左塞 6 mm、仰角 10°、力度 1.5 时，标准台呢和自动球杆会显示初始向右挤压 1.13°，前进 550 mm 后净偏右 3.06 mm。从「工具 → 模拟设置 → 球杆挤压」选择关闭，台呢仍使母球向左弯。可切换到低、标准或高挤压对比。详见[加塞模型及试验](SQUIRT.md)。

### 炸球与贴球

选「炸球练习」可直接击打 15 颗相切红球，母球在三角形对称轴上。默认中杆 90°、力度 2.4。按空格打一杆，撤销后把角度改为 90.1° 或改变打点再试。这个练习移去了彩球，标准球局仍有 22 颗球，红球表面间隙为 0.1 mm。预设只在新开或重摆时生效。

### 贴库出杆

0.13.0 起，物理引擎按杆头、杆身锥度、球杆长度和回杆行程检查后方的胶边、库头、木库与袋口皮革。选「贴库练习」，母球球心距库边 40 mm。方向 0°、打点低 5 mm 时实际仰角至少 29.9°，回中后为 23.4°。向侧面调整方向后重新计算。关闭预测线仍会检查。

### 障碍球与仰角区间

「越球架杆」中，蓝球在母球正后方 116 mm。低 4 mm 打点需要 18.3°，回中后需要 16.2°。暖色滑条表示受阻，角度旁显示限制来源和可用区间。开启预测线还会圈出挡杆球。改变左右塞会横移球杆，某些球形可以从球侧低位穿过，中间角度受阻，继续抬高才能越球。

调用 POST /api/clearance 时发送当前 version 和 action，至少包含 azimuth_deg。返回 ranges_deg（以度为单位的闭区间数组）、requested_deg、effective_deg、min_deg、max_deg、raised 和 allowed。默认保留区间内的请求值，遇到障碍则抬至下一段下限。无更高可用角度时拒绝。POST /api/preview 和 /api/step 支持顶层 strict_clearance 为 true，此时请求落在任何受阻区间都会拒绝，球局不变。返回 action 是实打参数，clearance 保存原请求与调整值。

rail_min_deg、rail、part 和 at_mm 描述库边限制与后向水平距离。ball 标记决定抬杆的球，blockers 给出每颗相关球的球号、受阻角度、后向和横向距离（毫米）。GET /api/table 返回库头和袋口尺寸、shaft 杆身半径分段及 ball_margin（米）。

计算时令 t 为障碍球球心相对母球沿反向的水平距离，b 为减去左右塞后的横距，u 为高低打点，c 为皮头接触点沿轴的偏移量。仰角 e 时，障碍球在杆轴上的投影为 t cos(e) − c，到杆轴距离为 √(b² + (u + t sin(e))²)。对每段有限锥台按球半径加 0.25 mm 余量进行膨胀，含端面和 124 mm 回杆扫掠。以区间细分定位相交的角度带，与库边限制合并，安全区间端点向内取到 0.1°。

可在 DeepSnooker 目录直接运行下方示例。坐标原点是桌心，单位米。返回 [[0.0, 1.8], [6.8, 85.0]]，请求 4° 时有效值为 6.8°。

    from sp_clearance import clearance
    result = clearance((0, 0), 90, up_mm=-12, elevation_deg=4,
                       obstacles={'blue': (-0.032, -0.16)})
    print(result['ranges_deg'], result['effective_deg'])

球房、AI 实际出杆、试杆分布和 sp_engine.trace 使用同一约束。sp_engine.recorded_trace 仅用于还原已记录的初始冲量。手架可视化只在 Studio，未把手部、关节和杆身挠曲纳入物理约束。

## 双人计分与裁判

选 **标准球局** 进入双人计分，A 先开球。自定义球形和训练摆位按局中球位处理。在瞄准状态下，拖动目标球不会移动它。只有进入 **摆球** 编辑才会重新计分。自由击球仍允许任意目标球得分，彩球落袋后留在袋中。

**D 区手中球**　在标准开球、母球落袋或飞出台面、平分争黑时，球台左侧的 D 区高亮。直接拖母球选位，球心可以在线上，不能碰到其他球。可向任意方向出杆，选位不会扣分或增加杆数。母球落袋后先处理犯规，选现位续打时由实际出杆方摆母球。详见 [WPBSA 2.9](https://wpbsa.com/wp-content/uploads/2198_WPBSA-Rulebook-2024-25.pdf#page=16) 和 [3.5](https://wpbsa.com/wp-content/uploads/2198_WPBSA-Rulebook-2024-25.pdf#page=25)。

**处理犯规**　对手获得 4 至 7 分。自动连打暂停，双方在台面上方复核判罚。红球犯规落袋通常留在袋内，彩球按分值从高到低复位。自己的点被占时先找最高分的空点，再沿纵向寻找最近可放位置。详见 [3.7](https://wpbsa.com/wp-content/uploads/2198_WPBSA-Rulebook-2024-25.pdf#page=25) 和 [3.11 至 3.14](https://wpbsa.com/wp-content/uploads/2198_WPBSA-Rulebook-2024-25.pdf#page=30)。

| 操作 | 谁出杆 | 球位与计分 |
| --- | --- | --- |
| 自己打 | 非犯规方 | 接受现位，若判自由球可指定代打球 |
| 让杆 · 现位续打 | 犯规方 | 接受现位，取消自由球资格 |
| 复位重解 | 犯规方 | 仅判 Miss 后提供。恢复全部原球位、原应击球及原手中球状态，取消自由球资格。红球后的彩球可重新指定 |

三种选择均保留罚分和实际杆数，犯规前的单杆已经结束。选定后不能在裁判栏改选。**撤销** 是训练工具，会回退整个操作，包括比分。**重摆** 从预设或导入的球形重新开局。

**自由球**　只在犯规后形成斯诺克时判给对手。按 [2.17](https://wpbsa.com/wp-content/uploads/2198_WPBSA-Rulebook-2024-25.pdf#page=18) 检查是否有至少一颗应击球两侧都能直接薄碰，忽略其他应击球和库边的遮挡。母球在手时检查整个 D 区的候选点。

选择自己打后，游戏默认按实际首碰自动认定。先碰原应击球照常处理，先碰一颗合法替代彩球时，该球成为这一杆的自由球。后续碰球、进球都不会更改认定。也可以手动指定，此时必须先碰指定球，允许与原应击球同时首碰。自由球入袋按原应击球分值计分后复位。两球同进时红球阶段各计 1 分，清彩阶段只计实际应击球一次。只打进代打彩球时原顺序彩球仍待打。无得分时用指定球直接做成斯诺克会受罚，末两彩的规则例外另计。自动认定是游戏提供的便利操作，正式比赛的指定与计分规则见 [3.12](https://wpbsa.com/wp-content/uploads/2198_WPBSA-Rulebook-2024-25.pdf#page=32)。

**Miss 与连续解球**　系统按 [WPBSA 第 3 节第 14 条](https://wpbsa.com/wp-content/uploads/2198_WPBSA-Rulebook-2024-25.pdf#page=33) 自动作出判罚。双方只选择下一杆如何继续。超时或合法首碰后母球落袋等犯规不判 Miss。

- **比较分差与可追分。** 分别检查出杆前和本杆罚分、落袋、回点处理后的球局。任一时点落后方已需要对方犯规才能追平，普通漏击只罚分，不可复位。例如剩 20 分，落后 16 分再罚 4 分仍能追平，落后 17 分再罚 4 分就超分了。若领先方获得自由球，这杆额外的得分机会不计入落后方可追分。同理，红球后的额外彩球机会只归当前击球方。
- **直线与绕库。** 在无需靠罚分追平时，只要有直线可先碰应击球，漏击就判 Miss，薄边也算。有障碍时仍需尝试解球。日常解球失败默认判 Miss，系统能确认球路封死时另查本杆方向和力度。
- **原位连续漏击。** 原位可以正面击中整颗应击球，首次判 Miss 并复位后，第二次原位漏击即使超分也判 Miss。再次选择复位会发出警告，警告后第三次原位漏击判负。接受现位、要求现位续打或移动手中球会中断这条连续判罚。只能薄碰或完全被挡的球位不累计三次判负。

**指定彩球和争黑**　打进红球后可指定彩球，未指定时默认按首碰彩球推断。若需打离相贴的彩球，先明确指定。只剩黑球且领先超过 7 分，领先的击球方可确认获胜，非击球方领先超过 7 分则直接获胜。末黑首次进球或犯规后若平分，黑球复位，由程序抽签选出有权决定开球方的人，再从 D 区开球。争黑首次进球或犯规结束本局。详见 [2.1](https://wpbsa.com/wp-content/uploads/2198_WPBSA-Rulebook-2024-25.pdf#page=14) 和 [3.4](https://wpbsa.com/wp-content/uploads/2198_WPBSA-Rulebook-2024-25.pdf#page=24)。

### 两个可复现的球例

1. 选 **自由球练习**，用默认 0.1 q 轻打，B 得 4 分。选择 **B 自己打 → 指定自由球 → 蓝球**，再点 **工具 → 推荐一杆** 并按空格。标准台呢、精确出杆时，蓝球进上中袋并复位，比分为 0 比 5，B 单杆 1 分，接下来可指定彩球。
2. 选 **标准球局**，把力度设为 0.1 q，保持默认球位和角度。连续两次击球后分别选 **复位重解**，确认比分为 0 比 8 且出现警告。原位再漏击，B 获胜。

**判定边界**　程序不能判断主观故意，超分时按非故意处理。模拟器只在母球被围死或所有应击球的接触位置被完全封住时，移除障碍球，用相同的实际仰角、打点、方向和力度另算一杆。能碰到目标球就视为已尽力，保留实际犯规罚分，不准复位。试算不改变原球局。复杂袋角、远处障碍形成的封锁等仍可能漏判。只提供首碰和终态的简化接口与旧存档缺乏完整击球数据，不能追溯这项试算。D 区按弧线、直径和内部网格采样，极窄空隙可能漏检。自由球仍可单独复核。

### 用 Python 控制判罚

~~~python
from snooker_room import Room

room = Room("freeball", mode="match")
first = room.step(dict(drive=.1, azimuth_deg=0))
assert first["state"]["free_ball"]
room.decide("accept")
room.decide("nominate", ball="blue")
shot = room.ai_step()
assert shot["points"] == 1 and shot["state"]["scores"] == [0, 5]
~~~

- 先看 `state.pending`、`in_hand`、`free_ball`、`nomination`、`miss_count` 和 `tie_choice`。前端要求先完成判罚选择。无界面训练直接提交下一杆默认接受现位，未指定时按首碰自动认定自由球，争黑默认由抽签选中的一方开球。
- 有待处理犯规时调用 `room.decide("accept")` 或 `room.decide("play_again")`。仅当 `pending.miss` 为真才可调用 `room.decide("replace")`。`pending.miss_reason` 说明漏击判罚，超分时 `pending.score_check` 给出当时的分差和可追分。手动改判 Miss 的请求会被拒绝。允许复核自由球时仍可用 `room.decide("free", value=False)`。
- 手中球用 `room.decide("place", position=[.8, .56])`。指定自由球或彩球用 `room.decide("nominate", ball="blue")`，传入 `None` 取消指定。争黑选手用 `room.decide("choose_break", value=1)` 选择 B 开球。仅余黑球且满足条件时用 `room.decide("claim")` 确认胜局。
- `state.winner` 是胜方编号，A 为 0，B 为 1。发生判负时以此为准。球形 JSON 只用于重新摆球，不保存裁判决定和比分。

## 直接操作浏览器里的球台

在 DeepSnooker 目录用项目的 Python 运行。以下示例会在公共球台上实际打一杆。将 ai 改为 suggest 可只取建议。

~~~python
from room_train import LiveRoom

table = LiveRoom()  # 自定义端口时用 LiveRoom(8766)
s = table.observe()
result = table.command("ai", s["version"], noise=0)
print(result["first"], result["pots"], result["state"]["scores"])
~~~

下例按自定义策略瞄准，先试算再提交。试算不会改变球位或版本。

~~~python
s = table.observe()
move = dict(drive=1.15, azimuth_deg=68.88, left_mm=1.2, up_mm=-0.5, elevation_deg=2)
preview = table.command("preview", s["version"], action=move)
if not preview["foul"]:
    result = table.command("step", s["version"], action=move)
~~~

本地 HTTP 服务只监听 127.0.0.1。一个端口共享一张球桌。所有 POST 使用 JSON 对象，传入最近读取的整数 `version`。过期返回 HTTP 409，需重新读局面并规划。参数无效或模拟失败返回 HTTP 400，球局保持原样。浏览器空闲时轮询，若后台连续提交多杆，页面会跳至最新状态。需要每杆动画时可使用页面的 AI 连打。

| 请求 | 除 version 之外的输入 | 返回 |
| --- | --- | --- |
| GET /api/state | 无需 version。可用 ?since=版本号 | state 和 last，版本未变时返回 204 |
| POST /api/reset | preset 或 balls，可加 mode、cloth、on、cpu 和 level | 重置后的 state |
| POST /api/tactics | 无 | 试算当前方的战术及裁判选择，不提交 |
| POST /api/cpu | 无 | 仅 AI 回合执行，含 plan 和 state，决定交权时 action 为空 |
| POST /api/level | level 为 club、standard、expert、master、century 或 precise | 修改 AI 水平，保留当前比分 |
| POST /api/preview | action | 含回放的试算结果 |
| POST /api/suggest | 可选 noise 和 samples（0 至 16） | action、target、pocket 和可选的试杆统计 |
| POST /api/step | action、可选 noise | 含回放的击球结果 |
| POST /api/ai | 可选 noise 和 samples（0 至 16） | 自动选杆和击球结果，含 plan |
| POST /api/decision | decision 和所需的 ball、position 或 value | 返回新 state，版本递增，杆数不变 |
| POST /api/cloth | cloth、可选 cue_profile | 新 state，保留分数 |
| POST /api/undo 或 /api/redo | 无 | 恢复后的 state |

## 独立训练和测试

[snooker_room.py](../snooker_room.py) 中每个 Room 都独立保存球位、计分、撤销栈和随机数状态。可以创建多个实例，无需启动浏览器或 HTTP 服务。将下面的 suggest 换成自己的策略即可。observe 返回副本，preview 只试算，step 成功后才提交。无界面模式默认只计算终点和事件。

~~~python
from snooker_room import Room, UnsupportedStroke

env = Room("line", mode="match", seed=42)
for _ in range(20):
    state = env.observe()
    if state["done"] or len(state["balls"]) == 1:
        break
    try:
        move = env.suggest(noise=0.5)["action"]
        result = env.step(move, noise=0.5)
    except UnsupportedStroke as exc:
        print("模拟中断", str(exc), exc.actual)
        break
    except ValueError as exc:
        print("未能选杆", str(exc))
        break
    print(result["reward"], result["state"]["balls"]["cue"])

# 单红球直线入上中袋，输出事件和母球的末帧
env.reset(balls={"cue": [0.36, 1.7845], "red1": [1.03, 1.7845]}, on="red")
r = env.step({"drive": 0.971, "azimuth_deg": 0}, frames=True)
print(r["pots"], r["events"], r["paths"]["cue"][-1])
~~~

已有批量运行脚本 [room_train.py](../room_train.py)。在项目目录执行以下命令，收集两局各最多 20 杆的记录，每局用 seed 加局序号初始化。

~~~powershell
.\.venv\Scripts\python.exe -X utf8 room_train.py --preset line --mode match --steps 20 --episodes 2 --noise 0.5 --seed 42
~~~

每次运行创建独立的 `runs/*_room/` 目录。transitions.jsonl 每行含成功一步的 before、plan、实际 action、事件、reward、done 和下一状态 state。summary.json 保存配置、分数、最高单杆和终止原因。cleared 表示台上只剩母球，step_limit 表示达到上限，no_plan 表示找不到候选，simulation_interrupted 表示模型无法完成这杆。后两种会保存 interruption.before 和原因。模拟中断还会保存 intended 和实际 action，恢复球位后用 noise=0 重放实际 action 即可复查。中断不会产生虚构得分或有效训练样本。脚本负责采样和评测，网络训练及权重更新由外部策略实现。

### 比较多种出杆和母球走位

在「工具 → 模拟设置」中选「基准波动」后点「推荐一杆」。有直接进攻机会时，AI 最多比较六种杆法，每种默认试打八次。球桌下方显示已完成试杆中的得分次数，悬停查看母球停点的 80% 半径。这个小样本只用来辅助选杆。实际出杆使用独立的误差抽样。精确出杆、教学杆和常规解球保留原选杆行为。

用 evaluate 可在同一球位对任意候选进行成对比较。调用过程中球位、得分、版本和实际出杆的随机数状态保持不变。

~~~python
from snooker_room import Room

env = Room("line", mode="match", seed=42, solver="hybrid")
plan = env.suggest(noise=1, samples=8)
move = plan["action"]
moves = [move, dict(move, drive=move["drive"] * 0.9)]
reports = env.evaluate(moves, noise=1, samples=64, seed=9301,
                       zone=[0.89, 2.40, 0.20])
for r in reports:
    print(r["p_score"], r["p_foul"], r["p_score_and_zone"], r["cue_r80_mm"])
~~~

- zone 为可选的 [x, y, 半径]，单位米。p_score_and_zone 表示本杆得分且母球停在目标区的联合频率。p_score_and_next 表示得分且有下一杆直线机会的频率。mean_reward 是本杆平均净得分，value 额外计入下一杆的几何机会。统计使用 completed 次有效试杆作为分母，failures 列出中断和越界。没有有效样本时频率为 null。
- cue_median_m 为母球停点的分坐标中位数，cue_r80_mm 是覆盖至少 80% 有效停点的半径。cue_stops 不包含自落和飞出后的复位。noise=0 时只需计算一次。
- 选杆报告 plan.evaluation 给出选中杆法的统计，baseline 为原建议，candidates 为候选数，planning_seed 为本杆试算种子。只有启用多次采样且找到直接进攻时才有这些字段。
- Room、sp_engine.trace 和 propagate 接受 solver。hybrid 在均匀台呢上解析推进安全的自由运动区间，legacy 保留原终点调度。策略对照可用 samples=0，只关闭选杆时的重复试算，保留实际出杆的波动。批量命令支持 --solver、--samples、--planning-seed、--seed，后两个分别控制选杆和执行。

## 输入和输出约定

- 预设名依次为 practice、line、rack、freeball、pack、cut、draw、spin、masse、jump、solo。模式可选 practice 或 match，台呢可选 standard、fast 或 replay。标准和快速台呢的滚动减速度分别为 0.125 和 0.10 m/s²，回放台呢启用既有的台面横移标定。
- balls 是球号到 [x, y] 坐标的映射，单位为米。球台左下角为原点，x 朝屏幕上方，范围 0 到 1.778，y 朝右，范围 0 到 3.569。球心需要留出半径，球与球可相切，禁止重叠。球号为 cue、red1 至 red15、yellow、green、brown、blue、pink、black。计分模式可用 on 指定 red、color 或具体彩球。
- 左上、上中、右上袋对应 RB、RM、RT。左下、下中、右下袋对应 LB、LM、LT。
- action 必填 drive 和 azimuth_deg。drive 是模型的力度参数 q，取值大于 0 且不超过 8，界面下限 0.05。方位角以度计，向上 0°、向右 90°。elevation_deg 为 0 至 85°，默认 1.5°。left_mm 左正右负，up_mm 高正低负，默认居中。两轴合成偏移不能超过 state.tip_radius_mm（13 mm）。deflection_deg 默认为 null，按球杆计算。传入 ±10° 以内的数值会直接指定出杆偏角，0 可复现旧版表现。
- Room、reset、POST /api/reset、POST /api/cloth 和 set_cloth 支持 cue_profile，可选 auto、off、low、standard、high。auto 在标准和快速台呢使用 standard 的一半初始挤压偏角，保持侧旋，回放台呢选择 off。保存的球形含球杆配置。训练时可指定 --cue-profile。
- state 中的 max_drive 与 max_elevation_deg 给出上限。扎杆和跳球球形尚未击球时，practice_shot 提供可直接使用的动作。自由击球时，推荐一杆会先验证这组参数能否首碰红球。
- flight 给出母球首段腾空的 peak_mm、peak_ms、end_ms、end_height_mm、landing_ms，以及 over 列表中的球号、经过时间和当时高度。没有腾空时为 null，首次落台前有碰撞或飞出时 landing_ms 为 null。off_table 列出飞出球号，对应事件 kind 为 out，不计入 pots。母球落袋或飞出时 scratch 为 true。
- action 可选 tip_crown_mm，省略或 0 沿用点接触，9.6 使用弧面皮头。启用时 left_mm 和 up_mm 仍是杆轴偏移，strike.contact_left_mm 和 strike.contact_up_mm 给出沿实打杆向看的初触点。回放直接用 action，避免再次换算接触坐标。前端手位和支点只影响提交前的方位角与画面，不随 action 保存。
- strike.vertical_transfer 是高仰角下的竖直传递系数。strike 给出出杆瞬间的 mode、有效质量比 endmass_fraction、偏角 deflection_deg、等效侧向力臂 effective_left_mm、初始水平方位 heading_deg 和绕竖轴角速度 side_rad_s。frames=True 时，left_at_550_mm 为沿实打杆向前进 550 mm 后相对实打杆向的横移，左正右负，未到达或先触库、触球返回 null。
- noise 为 0 至 5 的波动倍数。0 表示精确出杆。1 倍按瞄准 0.10°、相对力度 3%、两个打点方向各 0.5 mm、仰角 0.25° 的标准差独立采样。它们是演示假设。每杆先抽样再计算，停点由物理模拟给出。
- 结果中 first_contacts 列出母球首次直接碰到的全部目标球，不包括之后受力的相邻球。first 兼容旧接口，取列表首项，无首碰时为 null。计分模式允许同时首碰多颗红球或指定自由球与原应击球，其他混碰会按涉及的最高分值计算罚分。pots 为球号到袋号的映射。events 的 ms 对应整毫秒回放帧，time_ms 为帧内事件时刻，wave 表示同一时刻的传力顺序。持续挤压的相邻记录已合并，support 为 true 时不播放撞球音效。points 是本杆得分，penalty 是对手所得罚分，reward 等于两者之差。player 和 state.turn 分别为出杆方和下一杆一方，A 与 B 用 0 和 1 表示。
- 浏览器的碰球、碰库事件另带接触前沿法向和切向的平面速度分量大小 normal_m_s、tangent_m_s，碰球用两球相对速度。库边记录 surface，多球解算可另给单位质量法向冲量 normal_impulse_m_s。混音器用这些量区分薄碰、正碰和擦库。旧回放缺少它们时用轨迹估算。
- frames=True 时返回 start、duration、ticks 和 paths。用 ticks[i] 查找第 i 帧的毫秒时刻，用 paths[球号][i] 读取 [x, y, z]，z 为相对台面静止高度的偏移。没有移动的目标球沿用 start。回放通常每 16 毫秒采样一次，首段飞行高度达到 1 mm 时每 4 毫秒采样，另保留所有事件时刻。复位后的最终球位以 state.balls 为准。

## 适用范围

[轨迹引擎](../sp_engine.py) 在 1 毫秒采样间隔内按事件先后更新，支持[多球接触和微跳](MULTIBALL.md)，沿用[既有袋口模型](MIDDLE.md)。复杂的空中袋角接触、挤袋、求解未收敛和 30 秒未停稳等情况可能中断。此时可减小力度、降低仰角或换一条路线。练习助手用几何筛选、物理试算与下一杆机会评分，受阻时尝试直接接触和一库解球。开启出杆波动后还会比较直接进攻的得分与走位。它无法保证每个球形都有解。

运行 `.\.venv\Scripts\python.exe -X utf8 -m unittest tests.test_room tests.test_rules tests.test_player tests.test_elevated -v` 检查摆球、计分、试算、解球、同步、回放和训练隔离。完整回归使用 `.\start.cmd all`。
