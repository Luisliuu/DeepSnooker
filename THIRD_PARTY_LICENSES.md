# 第三方组件和资料

DeepSnooker 的非商业限制只适用于项目有权授权的部分。第三方组件按各自许可使用。下表列出相应版本中可能包含的组件及声明位置，并非所有包都包含所有组件。

| 组件 | 随附许可和来源 | Windows 便携包中的位置 |
| --- | --- | --- |
| Three.js 及辅助模块 | MIT，见 Studio 的 `studio/vendor/three.LICENSE.txt` | `licenses/three.txt` |
| mp4-muxer | MIT，见 Studio 的 `studio/vendor/mp4.LICENSE.txt` | `licenses/mp4.txt` |
| [Mint Open Palm Hand](https://mint.gg/free-3d-models/open-palm-hand) 的原始网格和贴图 | CC0 1.0，来源与摘要见 `studio/vendor/open-palm.LICENSE.txt` | `licenses/open-palm.txt` |
| [台球录音与剪辑说明](DeepSnookerStudio/SOUND.md) | CC0 1.0，当前音库使用 Freesound 的四份录音 | `licenses/Billiards-Audio.md` |
| CPython 运行时 | 随运行时附带的 Python 许可及声明 | `licenses/Python.txt` |
| NumPy 及随附库 | NumPy 发行包内的各项许可与声明 | `licenses/NumPy.txt` |
| [Waitress 3.0.2](https://pypi.org/project/waitress/3.0.2/)（仅 Web 服务器） | Zope Public License 2.1 | `licenses/Waitress.txt` |

macOS 测试版在 `DeepSnooker Studio.app/Contents/Resources/` 下保留相同的许可文件布局，内置运行时选自 [Astral 的 CPython 发行包](https://github.com/astral-sh/python-build-standalone)。便携包的 `licenses/NOTICE.txt` 记录运行时及构建信息。再利用第三方组件时请遵守其原始条款，保留要求随附的声明。

部分碰撞与袋口参数参考了 ShootersPool 离线训练回放的轨迹。此处仅说明实验来源，项目许可不授予对第三方游戏、录像、回放、商标或原始数据的使用和再分发权。使用外部工具、数据或素材前请自行核实相应权利。

Third-party components retain their own licenses. The project license does not grant rights to third-party games, recordings, replays, trademarks or source datasets.
