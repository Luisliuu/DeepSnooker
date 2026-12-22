# <img src="../preview/mark.svg" width="38" alt=""> DeepSnooker

**DeepSnooker is a snooker simulator for matches, practice and teaching.** Choose from six AI levels. The AI weighs attack against safety based on the score, with higher levels planning up to three shots ahead. The 3D room, 2D table and AI simulations share a physics engine.

[**Play online · Hong Kong**](https://direct.deepsnookerstudio.com/) · [60-second demo](../preview/DeepSnooker-Studio.mp4?raw=1) · [Documentation](README.md) · [Noncommercial source-available license](../LICENSE) · [Commercial licensing](../COMMERCIAL.md) · [中文](../README.md)

| Platform | Start here | Details |
| --- | --- | --- |
| Browser | [Match](https://direct.deepsnookerstudio.com/match) · [Practice](https://direct.deepsnookerstudio.com/practice) · [Studio](https://direct.deepsnookerstudio.com/studio) | Phone or desktop, no account required. [Controls (中文)](https://direct.deepsnookerstudio.com/docs) |
| Windows x64 | [**Studio 0.7.1**](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.7.1/DeepSnookerStudio-0.7.1-win-x64.zip) · [Standalone 2D](https://github.com/Luisliuu/DeepSnooker/releases/download/core-v0.14.1/DeepSnooker-0.14.1-win-x64.zip) | Extract and play offline. Studio includes both views of the same frame. |
| macOS 14+ | [Apple silicon](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.7.1-macos-beta.1/DeepSnookerStudio-0.7.1-macOS-arm64.zip) · [Intel](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.7.1-macos-beta.1/DeepSnookerStudio-0.7.1-macOS-x86_64.zip) | 0.7.1 Beta 1 prerelease. [Installation guide](MACOS.md) |

**First shot on the web**　Drag across the cloth to aim, pull the gold cue handle down and release to strike. Play against the AI or take turns on one device. Idle seats are released automatically. The server keeps progress for up to 60 minutes, subject to capacity and restarts.

[Desktop quick start](#desktop-quick-start) · [Shot physics](#what-makes-a-shot-feel-more-like-real-snooker) · [AI decisions](#how-the-ai-chooses-a-shot) · [Results](#ai-performance) · [Downloads and source](#downloads-and-source) · [Model terms](../DeepSnooker/weights/MODEL_LICENSE.md)

## Web player · Cue view and sound

Start [practice](https://direct.deepsnookerstudio.com/practice) or a [match](https://direct.deepsnookerstudio.com/match) on the Hong Kong site. Select full, simple or no aiming aids. Press **F** for full screen.

- **Cue view**　Move up to 20 cm toward or away from the cue ball using the slider in table settings, Shift and the mouse wheel, or a two-finger pinch. Switch distance adjustment off to lock the view. Turn it back on to reset.
- **Cloth and sound**　Look for directional nap and tighter contact shadows. Sliding, rolling, collisions, cushions and pocket returns respond to ball motion. [Sound design and sources](../DeepSnookerStudio/SOUND.md)
- **Music**　Use the music button at the top right or open Table settings → Background music on narrow screens. Choose one of three original pieces or play a local file. Personal tracks stay on your device. Video exports include game sounds only.

These controls apply to the updated Web player. Desktop downloads correspond to the releases below.

## Studio 0.7.1 · Optional sound in teaching videos

[Windows release notes and source](https://github.com/Luisliuu/DeepSnooker/releases/tag/studio-v0.7.1) · [macOS Beta 1 release notes](https://github.com/Luisliuu/DeepSnooker/releases/tag/studio-v0.7.1-macos-beta.1)

Open **导出** and leave **保留击球音效** checked to include stereo table sounds in the MP4. Clear it for a silent clip. Slow motion spreads impacts apart while preserving their pitch. Save a cue camera and select an overhead view, then choose **首碰时从已存机位切到当前** to cut between them on first contact. A one-second freeze holds the picture without repeating the impact.

### Table detail and recorded sound

Press **3** to see the level cushion tops, cloth around the jaws and the curves of the pocket openings. Pot a red and replay the shot from another angle. Impact volume follows the strength of contact, rolling sounds fade as balls slow, and the camera determines where each sound comes from. The 3D and 2D views both play the [recordings](../DeepSnookerStudio/SOUND.md) offline.

### Rooms and camera angles

| Crucible-style arena | Snooker hall |
| --- | --- |
| [![Single-table stage with a live scoreboard and tiered seating](../preview/theatre.jpg)](../preview/theatre.jpg) | [![The main table under warm lights with the bar in the background](../preview/hall.jpg)](../preview/hall.jpg) |
| Frame the players’ entrance or the stands. The side screen tracks ball positions as you scrub a replay. The scoreboard keeps the latest score. | Face the bar or the window booths. Eight neighbouring tables form the background. |

Go to **工具 → 球杆与球房**, select the club, arena or hall and press **8** for a wide view. Reopen the panel to select either of the two venue cameras. Your position, score and shot settings carry over. Studio 0.7.1 shares the physics engine and AI analysis with DeepSnooker 0.14.1. The 3D bundle includes a 2D view of the same frame.

| **Look down the cue** | **Follow a potted ball** |
| --- | --- |
| ![Looking down the shaft of the olive cue](../preview/cue-view.jpg) | [![A red stretches the pocket net. Click to watch it roll onto the rails.](../preview/return.jpg)](../preview/Pocket-Return.mp4?raw=1) |
| Pick ebony, olive or rosewood. Press **3** for the grain along the shaft or **4** for the 9.5 mm leather tip and brass ferrule. The bridge hand is off by default. | [Watch the 7.5-second clip](../preview/Pocket-Return.mp4?raw=1). After potting a ball, choose **接球滑道**, seek to the green pot marker and play at **0.1×** to see the net rebound and the ball roll to a stop. |

Pair classic green, brushed green or teal cloth with any wood finish. These visual choices leave the cloth friction unchanged. The interface and video captions are in Chinese. [Studio changelog](../DeepSnookerStudio/CHANGELOG.md) · [Camera and replay guide](../DeepSnookerStudio/studio/README.md)

## Desktop quick start

1. Extract the ZIP. On macOS 14 or later, open `DeepSnooker Studio.app`. On Windows 10 or 11 x64, run `DeepSnookerStudio.exe` for 3D or `DeepSnooker.exe` for standalone 2D. Keep the launcher open. The runtime and weights are bundled.
2. Select **人机对战 · 我先** to break or **人机对战 · AI 先** to let the computer open. Starting from free practice sets up a standard frame. There are six levels, from **入门** to **精控连杆**.
3. Click the cloth to aim and press Space to strike. Press **3** for a view down the cue. Left-drag horizontally to aim or vertically to raise or lower the camera. Release to change direction. Hold Shift for fine adjustments. **暂停 AI** pauses subsequent shots. **跳至落点** skips to the end of the shot.
4. Open **AI 分析** to follow each shot or analyse the position for the side to play. **工具 → AI 决策** shows the last AI choice in detail.

| Controls | What you can do |
| --- | --- |
| 对战 · Play | Play against the computer or score a local two-player frame. Handle fouls, free balls and replay decisions. |
| 练习 · Practice | Set up a drill, edit ball positions and adjust the tip. Power is a percentage of the maximum q setting. Initial speed comes from the first physics sample. |
| AI 分析 · Analysis | Compare trial counts, fouls and ranking scores. Click 瞄准 to aim along an eligible candidate without playing a shot. |
| 制作 · Production | Pick one of eight cameras, pause on first contact or export a PNG or an H.264 clip with optional stereo sound. |

<details>
<summary>Studio controls and camera keys</summary>

[![Full 22-ball table with the AI break-off route and predicted cue ball finish](../preview/overview.jpg)](../preview/DeepSnooker-Studio.mp4?raw=1)

*The AI clips the edge of the pack and sends the cue ball back towards baulk. White marks the cue ball path and its predicted finish. Gold marks object ball paths.*

![Studio controls](../preview/studio.jpg)

Keys **1–8** select wide, overhead, cue, close-up, side, follow, bridge and club views. **H** hides panels and **F** toggles full screen. Outside the cue view, drag to orbit and double-click to focus. Select **摆球** to move balls. Studio hides the bridge in wide, overhead, follow and club views. The other cameras retain your layer preference.

[Camera and export guide](../DeepSnookerStudio/studio/README.md)
</details>

## What makes a shot feel more like real snooker?

A simpler billiards game might give sidespin a fixed aiming offset or treat a cushion like a mirror. DeepSnooker tracks how speed and spin change throughout the shot. When you bridge over a ball or play from the cushion, lowering the tip often means raising the butt to clear the obstacle. To get strong draw, you also have to judge how much backspin will survive the trip to the object ball.

**Does the cue ball reverse the instant it hits the red on a draw shot?** Watch the split screen at 12 seconds in the [demo](../preview/DeepSnooker-Studio.mp4?raw=1). The balls start 450 mm apart, centre to centre. Both shots hit the red full on at a power setting of 2.7 q and a cue elevation of 4.1°. Move the tip from 12 mm above centre to 12 mm below it and the two cue ball positions are **13.7 cm apart** just 0.410 seconds after the strike.

| Follow and draw | Bridging over the blue |
| --- | --- |
| ![At 410 ms the cue ball follows the red in the top view and draws back in the bottom view](../preview/pair.jpg) | ![The bridge and butt rise to let the shaft clear the blue](../preview/bridge-close.jpg) |
| Relative to its position at first contact, the cue ball travels **87.5 mm forward** with follow or **49.2 mm back** with draw. | Select **越球架杆**, enable **近景手架** and press **7**. Move the tip from 4 mm below centre to centre and then 7 mm above. The minimum elevation drops from **18.3° to 16.2° to 12.7°**. |

Watch the lower shot in slow motion. The cue ball hits the red at about **143 ms** and slides forward another **millimetre**. It still has backspin. Friction with the cloth slows it down until it reverses at about **175 ms**. Move the red farther away and try again to see how much backspin survives the longer approach.

- **Squirt and swerve.** In **加塞练习**, use 6 mm of left side and 10° of elevation. The cue ball starts about 1.13° to the right, then curves left. After 550 mm of forward travel it is almost back on the aim line at 1.0 q, **3.1 mm right** at 1.5 q and **8.5 mm right** at 2.5 q. [Squirt and swerve model](../DeepSnooker/docs/SQUIRT.md)
- **Cut shots and the pack.** Friction at contact can throw the object ball off the line of centres. Sidespin can reduce or increase that throw. On a break, the solver separates successive impacts within a millisecond and solves connected simultaneous contacts together. [Multi-ball collision tests](../DeepSnooker/docs/MULTIBALL.md)
- **Sidespin off the cushion.** Roll the cue ball square into a straight cushion at 1 m/s. With no sidespin it comes straight back. With two revolutions per second of sidespin at contact, it rebounds about **6.7°** off that line. Reverse the spin and it comes off on the other side. [Cushion response](../DeepSnooker/deepsnooker/physics/rails.py)
- **Pocket jaws and slow rolls.** As a slow ball approaches a middle pocket, the engine tracks its descent, support from the rim and jaw contacts to determine whether it drops or rebounds. [Middle-pocket solver](../DeepSnooker/deepsnooker/physics/middle.py)
- **Jump and massé.** In **跳球练习**, keep the cue at 50°. At 3.4 q the cue ball clips the blue in mid-air. At 4.0 q it clears the blue and lands before hitting the red. In **扎杆练习** it curves around the blue. Match mode penalises the jump over the blue. [3D trajectory tests](../DeepSnooker/tests/test_elevated.py)

<details>
<summary>Reproduce the three left-side shots in Python</summary>

After installing the dependencies, run this from the `DeepSnooker` directory. The columns show power, initial deflection in degrees and lateral displacement in millimetres after 550 mm of forward travel. Positive values point left and negative values point right.

```python
from deepsnooker.environment.room import Room

table = Room("spin")
for power in (1.0, 1.5, 2.5):
    shot = dict(azimuth_deg=90, drive=power, left_mm=6, elevation_deg=10)
    result = table.preview(shot, frames=True)
    angle = result["strike"]["deflection_deg"]
    offset = result["left_at_550_mm"]
    print(f"{power:.1f} q  {angle:+.2f}°  {offset:+.2f} mm")
```

</details>

**Model calibration.** Some collision and pocket parameters were fitted to trajectory data from **ShootersPool** replays recorded in offline free practice. The examples above use DeepSnooker’s standard cloth setting. The model has yet to be calibrated against a specific physical table. [Collision experiments](../DeepSnooker/docs/COLLISION.md) · [Pocket experiments](../DeepSnooker/docs/POCKETS.md) · [Physics source](../DeepSnooker/deepsnooker/physics/) · [Sample lessons](../DeepSnookerStudio/studio/LESSONS.md)

## How the AI chooses a shot

Two neural networks help the AI choose an aim and evaluate position. The engine plays out candidate shots and the referee tracks points, fouls and changes of turn.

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

## Downloads and source

**[Mac 0.7.1 Beta 1](https://github.com/Luisliuu/DeepSnooker/releases/tag/studio-v0.7.1-macos-beta.1)** includes Studio, the shared 2D room and AI. Check About This Mac to choose Apple silicon or Intel above. The app has an ad hoc signature and has not been notarized by Apple. [SHA-256 checksums](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.7.1-macos-beta.1/SHA256SUMS.txt) · [Installation guide](MACOS.md)

| Release notes | Windows x64 | Source | SHA-256 |
| --- | --- | --- | --- |
| [Studio 0.7.1](https://github.com/Luisliuu/DeepSnooker/releases/tag/studio-v0.7.1) | [3D and 2D](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.7.1/DeepSnookerStudio-0.7.1-win-x64.zip) | [Full repository](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.7.1/DeepSnookerStudio-0.7.1-source.zip) | [Studio checksums](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.7.1/SHA256SUMS.txt) |
| [DeepSnooker 0.14.1](https://github.com/Luisliuu/DeepSnooker/releases/tag/core-v0.14.1) | [Standalone 2D](https://github.com/Luisliuu/DeepSnooker/releases/download/core-v0.14.1/DeepSnooker-0.14.1-win-x64.zip) | [Core and 2D](https://github.com/Luisliuu/DeepSnooker/releases/download/core-v0.14.1/DeepSnooker-0.14.1-source.zip) | [Core checksums](https://github.com/Luisliuu/DeepSnooker/releases/download/core-v0.14.1/SHA256SUMS.txt) |

In PowerShell, run `Get-FileHash -Algorithm SHA256 .\DeepSnookerStudio-0.7.1-win-x64.zip` with your ZIP filename and compare the result with the matching entry in that release's checksum file. The launchers are unsigned.

Keep the two project folders side by side. Use Python 3.12 and a WebGL 2 browser. MP4 export needs a browser with an H.264 WebCodecs encoder. Sound requires an AAC or Opus encoder. From the repository root on Windows run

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

[DeepSnooker Web](../DeepSnookerWeb/README.md) supports touch and mouse controls and keeps browser sessions separate. The [web development guide](../DeepSnookerWeb/DEVELOPMENT.md) covers local setup, browser tests and optional Cloudflare Tunnel hosting.

[Core](../DeepSnooker/README.md) handles physics, rules and planning. [Studio](../DeepSnookerStudio/README.md) renders the scene and exports clips. The [Room API](../DeepSnooker/docs/ROOM.md) supports headless Python and HTTP clients. Run `python preview/check.py` to verify the tables and replay the two examples. See [contributing](CONTRIBUTING.md) for the full tests, including Chrome and Node.js. One middle-pocket regression is skipped when private input data is unavailable.

[Documentation](README.md) · [Architecture](ARCHITECTURE.md) · [Versions](../versions.toml) · [Roadmap](ROADMAP.md) · [Changes](CHANGELOG.md) · [Limitations](KNOWN_ISSUES.md)

Finger contacts are approximate. Hand poses do not influence the impulse calculation.

## Licensing

The [noncommercial source-available license 1.1](../LICENSE) permits free personal and restricted internal noncommercial use, study and modification. You may share modified source or patches free of charge for noncommercial purposes. Credit DeepSnooker and Luisliuu, link to the official repository, preserve all notices and the license, describe your changes and mark your version as unofficial.

Obtain [prior written permission](../COMMERCIAL.md) for external services even if free, advertising or fundraising through a fork or deployment, commercial use, and commercial AI training or distillation. Voluntary support for the official project grants no extra rights. Do not imply official endorsement. [Contributors](CONTRIBUTING.md) retain their rights and must expressly agree to additional commercial use and sublicensing.

Exclude binaries, portable packages and model weights from shared source. Official source ZIPs also contain weights. Direct users to [official releases](https://github.com/Luisliuu/DeepSnooker/releases) and [official weights](https://github.com/Luisliuu/DeepSnooker/tree/main/DeepSnooker/weights). Earlier releases retain their existing terms.

The hand uses [Mint Open Palm Hand](https://mint.gg/free-3d-models/open-palm-hand) under [CC0](../DeepSnookerStudio/studio/vendor/open-palm.LICENSE.txt). See the notices for [Three.js](../DeepSnookerStudio/studio/vendor/three.LICENSE.txt), [mp4-muxer](../DeepSnookerStudio/studio/vendor/mp4.LICENSE.txt) and [other third-party components](../THIRD_PARTY_LICENSES.md).
