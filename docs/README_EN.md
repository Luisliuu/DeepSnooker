# <img src="../preview/mark.svg" width="38" alt=""> DeepSnooker

**Play snooker against an AI in 3D and see where it wants the cue ball to finish.** Two neural networks help select the aim and evaluate position. A physics engine tries candidate shots and a referee tracks fouls, points and changes of turn.

[**Windows 3D download**](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.5.1/DeepSnookerStudio-0.5.1-win-x64.zip) · [Standalone 2D](https://github.com/Luisliuu/DeepSnooker/releases/download/core-v0.14.1/DeepSnooker-0.14.1-win-x64.zip) · [**60-second demo**](../preview/DeepSnooker-Studio.mp4?raw=1) · [Releases](https://github.com/Luisliuu/DeepSnooker/releases) · [中文](../README.md)

[![Full 22-ball table with the AI break-off route and predicted cue ball finish](../preview/overview.jpg)](../preview/DeepSnooker-Studio.mp4?raw=1)

*The AI clips the edge of the pack and sends the cue ball back towards baulk. White marks the cue ball path and its predicted finish. Gold marks object ball paths.*

**Studio 0.5.1 and DeepSnooker 0.14.1** both include live AI analysis and candidate aiming. Start with Studio for 3D and a 2D view of the same frame. In cue view (**3**), drag with the left mouse button horizontally to aim or vertically to raise or lower the camera. Release to change direction. The interface and video captions are in Chinese.

## Play a frame

1. Extract the entire ZIP on Windows 10 or 11 x64. Run `DeepSnookerStudio.exe` for 3D or `DeepSnooker.exe` for 2D. Keep the launcher window open. The runtime and weights are bundled.
2. Select **人机对战 · 我先** to break or **人机对战 · AI 先** to let the computer open. Starting from free practice sets up a standard frame. There are six levels, from **入门** to **精控连杆**.
3. Click the cloth to aim and press Space to strike. Press **3** for a view down the cue. Drag horizontally to aim and hold Shift for fine adjustments. **暂停 AI** pauses subsequent shots. **跳至落点** skips to the end of the shot.
4. Open **AI 分析** to follow each shot or analyse the position for the side to play. **工具 → AI 决策** shows the last AI choice in detail.

| Controls | What you can do |
| --- | --- |
| 对战 · Play | Play against the computer or score a local two-player frame. Handle fouls, free balls and replay decisions. |
| 练习 · Practice | Set up a drill, edit ball positions and adjust the tip. Power is a percentage of the maximum q setting. Initial speed comes from the first physics sample. |
| AI 分析 · Analysis | Compare trial counts, fouls and ranking scores. Click 瞄准 to aim along an eligible candidate without playing a shot. |
| 制作 · Production | Pick one of eight cameras, pause on first contact or export a PNG or silent H.264 clip in Studio. |

## How the AI chooses a shot

![The Studio analysis panel during an attack on red 8](../preview/decision.jpg)

Red 8 goes to the top right corner in this example. The candidate scores on 10 of 11 perturbed trials. Its ranking score of 23.20 compares it with other shots on the same table. Execution draws fresh noise. Neither figure gives a match win probability.

### Same balls, different score

With pink and black left, only 13 points remain. The Standard player attacks the pink when level or 12 behind. At 16 behind, clearing up would still leave a three-point deficit. It plays safe to keep a chance of earning penalty points.

| Level · attack the pink | 16 behind · play safe |
| --- | --- |
| ![Attacking the pink into the middle](../preview/attack.jpg) | ![A safety with the cue ball returning up the table](../preview/safety.jpg) |

### Three shots ahead

Select **红球排阵** and **精控连杆**. The first search proposes red 15, pink, then red 6. Only the first shot is committed. At 33–42 seconds in the demo, the second shot leaves a different position. The AI switches to red 4 and scores eight points over the three shots.

![Three ideal positions in the original search](../preview/planning.jpg)

## AI performance

![Two paired aiming trials and twenty simulated frames](../preview/performance.svg)

| Paired shot selection | Geometric aim | Neural aim | Difference |
| --- | ---: | ---: | ---: |
| 10,000 pairs · seed 92821 | 37.36% | **48.99%** | +11.63 pp |
| 10,000 pairs · seed 92822 | 36.78% | **48.14%** | +11.36 pp |

| Standard rack · 20 frames | Expert | Master |
| --- | ---: | ---: |
| Frames won | 2 | **18** |
| Mean score including opponent penalties | 38.60 | **77.35** |
| Highest break | 31 | **66** |

These are synthetic tests on [Core 0.14.0 at 813d780](https://github.com/Luisliuu/DeepSnooker/commit/813d780f92325f08bd08ac636dd6db5ed6548bfc), Windows x64, Python 3.12.14 and NumPy 2.3.5. Each pair shares the same lie, pocket, intended power, tip and execution error. All 20,000 pairs were valid. Each seed from 64013 to 64022 was played with both opening orders. All 20 frames finished. Match play includes candidate ranking and estimates of future chances. This small sample is specific to the simulator and opponents tested.

[Scores, weights and seeds](../preview/evaluation.json) · [Reproduction commands](../preview/README.md) · [Player design](../DeepSnooker/docs/PLAYER.md) · [Benchmark suite](../DeepSnooker/docs/BENCHMARKS.md)

## Shot mechanics and filming

| Follow and draw | Bridging over a ball |
| --- | --- |
| ![Follow and draw 410 milliseconds after the strike](../preview/pair.jpg) | ![Bridge over the blue](../preview/bridge-close.jpg) |
| Same power and angle, tip 12 mm above or below centre. Watch the split screen at 12 seconds. | Select 越球架杆 and press 7. At tip heights of −4, 0 and +7 mm the minimum cue elevations are 18.3°, 16.2° and 12.7°. |

<details>
<summary>Studio controls and camera keys</summary>

![Studio controls](../preview/studio.jpg)

Keys **1–8** select wide, overhead, cue, close-up, side, follow, bridge and club views. **H** hides panels and **F** toggles full screen. Outside the cue view, drag to orbit and double-click to focus. Select **摆球** to move balls. Studio hides the bridge in wide, overhead, follow and club views. The other cameras retain your layer preference.

[Camera and export guide](../DeepSnookerStudio/studio/README.md) · [Sample lessons](../DeepSnookerStudio/studio/LESSONS.md)
</details>

## Downloads and source

| Release notes | Windows x64 | Source | SHA-256 |
| --- | --- | --- | --- |
| [Studio 0.5.1](https://github.com/Luisliuu/DeepSnooker/releases/tag/studio-v0.5.1) | [3D and 2D](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.5.1/DeepSnookerStudio-0.5.1-win-x64.zip) | [Full repository](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.5.1/DeepSnookerStudio-0.5.1-source.zip) | [Studio checksums](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.5.1/SHA256SUMS.txt) |
| [DeepSnooker 0.14.1](https://github.com/Luisliuu/DeepSnooker/releases/tag/core-v0.14.1) | [Standalone 2D](https://github.com/Luisliuu/DeepSnooker/releases/download/core-v0.14.1/DeepSnooker-0.14.1-win-x64.zip) | [Core and 2D](https://github.com/Luisliuu/DeepSnooker/releases/download/core-v0.14.1/DeepSnooker-0.14.1-source.zip) | [Core checksums](https://github.com/Luisliuu/DeepSnooker/releases/download/core-v0.14.1/SHA256SUMS.txt) |

In PowerShell, run `Get-FileHash -Algorithm SHA256 .\DeepSnookerStudio-0.5.1-win-x64.zip` with your ZIP filename and compare the result with the matching entry in that release's checksum file. The launchers are unsigned.

Keep the two project folders side by side. Use Python 3.12 and a WebGL 2 browser. MP4 export needs a browser with an H.264 WebCodecs encoder. From the repository root on Windows run

```powershell
.\DeepSnooker\start.cmd setup
.\DeepSnookerStudio\studio.cmd
```

For a separate 2D session use `.\DeepSnooker\room.cmd`. For a manual installation run

```sh
python -m pip install -r DeepSnooker/requirements.txt
python DeepSnookerStudio/studio/serve.py --no-open
```

Open the loopback address printed by the server. The default [3D page](http://127.0.0.1:8790/) and [2D page](http://127.0.0.1:8790/flat) share a session. Run automated play from one page at a time.

## Development and scope

[Core](../DeepSnooker/README.md) handles physics, rules and planning. [Studio](../DeepSnookerStudio/README.md) renders the scene and exports clips. The [Room API](../DeepSnooker/docs/ROOM.md) supports headless Python and HTTP clients. Run `python preview/check.py` to verify the tables and replay the two examples. See [contributing](CONTRIBUTING.md) for the full tests, including Chrome and Node.js. One middle-pocket regression is skipped when private input data is unavailable.

[Documentation](README.md) · [Architecture](ARCHITECTURE.md) · [Versions](../versions.toml) · [Roadmap](ROADMAP.md) · [Changes](CHANGELOG.md) · [Limitations](KNOWN_ISSUES.md)

Table parameters and finger contacts are approximations. Hand poses do not influence the impulse calculation. The project has no repository-wide open-source licence. The hand uses [Mint Open Palm Hand](https://mint.gg/free-3d-models/open-palm-hand) under [CC0](../DeepSnookerStudio/studio/vendor/open-palm.LICENSE.txt). See the notices for [Three.js](../DeepSnookerStudio/studio/vendor/three.LICENSE.txt) and [mp4-muxer](../DeepSnookerStudio/studio/vendor/mp4.LICENSE.txt).
