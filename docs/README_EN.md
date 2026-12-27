# <img src="../preview/mark.svg" width="38" alt=""> DeepSnooker

**Play matches, practise shots and review each collision frame by frame on a 3D snooker table.** Six AI levels weigh attack against safety as the score changes. Some plan three shots ahead. The physics engine models tip contact, sliding and rolling, spin, successive cushion rebounds and multi-ball collisions.

[**English site**](https://direct.deepsnookerstudio.com/en) · [**Tutorial**](https://direct.deepsnookerstudio.com/en/tutorial) · [Practise](https://direct.deepsnookerstudio.com/en/practice) · [Play a match](https://direct.deepsnookerstudio.com/en/match) · [Downloads](#downloads) · [Guide](GUIDE_EN.md) · [中文官网](https://direct.deepsnookerstudio.com/) · [中文 README](../README.md)

[![Cue view in the Studio 0.7.1 arena. Open the 66-second gameplay trailer with English and Chinese captions and shot sounds.](../preview/studio-banner.jpg)](../preview/Studio-0.7.1.mp4?raw=1)

## Play your first shot online

Open the [tutorial](https://direct.deepsnookerstudio.com/en/tutorial) on a phone or computer without signing in. Pick any of four lessons — **Your first shot**, **Table controls**, **Spin and elevation** or **Camera views**. Lessons use your personal practice table. To keep a frame in progress, open the [player guide](https://direct.deepsnookerstudio.com/en/docs#guide) instead. You can look up controls and compare three simulated shots at different powers without taking a table.

1. **Aim.** Drag sideways across the table. To identify a control, tap the question mark at the top right, select **Table controls** and tap the control.
2. **Preview or shoot.** Tap the power scale to set the power without shooting. With **Full path** selected, check the predicted paths, then tap **Shoot** or cancel. Pulling the gold grip down and releasing it takes the shot immediately.
3. **Repeat a shot.** Open [practice](https://direct.deepsnookerstudio.com/en/practice) and choose free practice or one of five classic drills. Use **Edit layout** at the bottom left in any drill. Once the balls stop, undo the shot or restart. Only colours that were potted or knocked off the table are re-spotted.

[Analysis studio](https://direct.deepsnookerstudio.com/en/studio) · [66-second trailer](../preview/Studio-0.7.1.mp4?raw=1) · [Switch to Chinese](https://direct.deepsnookerstudio.com/)

## Play a match online

[Play the AI or take turns on one device](https://direct.deepsnookerstudio.com/en/match). To [play a friend](https://direct.deepsnookerstudio.com/en/match#friends), share the room code or invitation link. Watch your opponent aim, feather the cue and shoot. Rooms support a shot clock and a separate spectator link. Only the two players can read the room chat.

When awarded a free ball, you can nominate a substitute before shooting. In **Auto**, the game uses first contact to decide whether you played a substitute. A legal substitute scores the value of the ball on.

### Guest play and accounts

- **Guests** can take lessons, practise freely and run preset drills. Progress stays in the current browser. Both players must sign in for a friend match. Signing in from an invitation returns you to that invitation.
- **[Sign in by email](https://direct.deepsnookerstudio.com/account?lang=en)** to restore up to 12 recent practice, AI and local two-player saves across devices. Friend matches and spectator seats stay in their room. Returning players can set a first password with their original email to keep their profile and saves.
- Registration, first-time setup and recovery show the requirements before you request a code. New passwords take **8–128 characters**, with at least 4 distinct characters when ignoring case. Spaces and Chinese characters are welcome. No particular mix of letters, numbers or symbols is required. Subsequent sign-ins use your password.

### Aim previews and match physics

Browsers with WebAssembly preview trajectories and check cue clearance locally. If the module is unavailable or times out, the page requests a server preview. **The server checks clearance again and handles the shot, rulings and AI play.** Power shots, repeated cushions and clusters can amplify differences in final position. [Prediction accuracy tests](../DeepSnookerWeb/lite/RESULTS-V2.md)

The server prioritises player shots and reuses AI calculations for identical positions. A short, isolated test combined 24 Standard AI tables with 16 practice tables, averaging one action per table every 11 seconds. With different positions, the 95th percentile of server response time was **0.79 s for player shots** and **2.37 s for AI replies**. The test excluded internet latency, rendering and the later stages of long frames. [Workload and results](../DeepSnookerWeb/lite/AI-CAPACITY.md)

[Web deployment](../DeepSnookerWeb/README.md) · [Accounts and saves](../DeepSnookerWeb/email_preview/gateway/README.md) · [Announcement management](../DeepSnookerWeb/deploy/noticeboard/publisher/README.md) · [Changelog](CHANGELOG.md)

<a id="offline-downloads"></a>

## Downloads

**Software requests and partnerships** · Public downloads of the standalone game 0.8.1 for Windows and Android are closed. To request Studio or the standalone game, email [luis.liu1830@gmail.com](mailto:luis.liu1830@gmail.com) with the software, OS version and intended use. For partnerships, describe your proposal and requirements. The GitHub downloads below are existing releases. Recent account, announcement and browser prediction updates are available on the website and in the current source tree.

**Offline play** includes four guided lessons, a searchable player guide and six practice layouts in English and Chinese. No sign-in is required. Friend matches and spectating use the website.

**Studio 0.8.1** adds an **离线游戏** (Offline play) button to the launcher. It opens a separate table and leaves the analysis frame intact. Select **English** on the game home page. Studio and the 2D room 0.15.0 share the same physics and AI. Extract the entire ZIP before launching.

| System | Official download | Open |
| --- | --- | --- |
| Windows 10 / 11 x64 | [**Studio 0.8.1**](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.8.1/DeepSnookerStudio-0.8.1-win-x64.zip) | `DeepSnookerStudio.exe` |
| Windows x64 · 2D only | [DeepSnooker 0.15.0](https://github.com/Luisliuu/DeepSnooker/releases/download/core-v0.15.0/DeepSnooker-0.15.0-win-x64.zip) | `DeepSnooker.exe` |
| macOS 14+ · Intel | [**Studio 0.8.1**](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.8.1/DeepSnookerStudio-0.8.1-macOS-x86_64.zip) | `DeepSnooker Studio.app` · [Mac setup](MACOS.md) |

The Windows launchers are unsigned. Apple has not notarized the Intel Mac app. [0.8.1 checksums](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.8.1/SHA256SUMS.txt) · [Previous Apple silicon build (0.8.0 Beta 1)](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.8.0-macos-beta.1/DeepSnookerStudio-0.8.0-macOS-arm64.zip) · [All releases and source](https://github.com/Luisliuu/DeepSnooker/releases)

**In Studio**　Press **3** for cue view, hold **Shift** while dragging to fine-tune your aim and press **Space** to shoot. Press **2** to compare the cue ball’s final position with the predicted circle from above. [Keyboard controls](GUIDE_EN.md#desktop-quick-start) · [Filming and export](../DeepSnookerStudio/studio/README.md)

## How does the AI choose a shot?

Neural networks help select angles and evaluate position. The physics engine simulates candidate shots and the referee scores each outcome. These two replays show how the score and the cue ball’s final position affect the decision.

### Same pink, different score

Only the pink and black remain, worth 13 points. **12 behind**, the Standard AI attacks the pink. A clearance would win by one. **16 behind**, even a clearance leaves it three points short. It plays safe, sending the cue ball back up the table to try to force a foul.

![Identical layouts. On the left the AI pots the pink in the middle. On the right the cue ball comes back off a cushion to play safe.](../preview/endgame.gif)

### Why change the third shot?

At the highest level (精控连杆), the AI initially planned **red 15 → pink → red 6**. After the pink went in, the cue ball finished away from its predicted position. The AI recalculated, switched to **red 4** and made a break of eight.

![Three actual shots. Red 15 goes into a corner pocket, followed by the pink and red 4 into the middle.](../preview/three-shots.gif)

[Initial routes](../preview/planning.jpg) · [Decision panel](GUIDE_EN.md#how-the-ai-chooses-a-shot) · [AI benchmarks](GUIDE_EN.md#ai-performance) · [Reproduce both examples](../preview/README.md)

## From tip contact to the ball return

| [Follow and draw](GUIDE_EN.md#what-makes-a-shot-feel-more-like-real-snooker) | [Pocket and ball return](GUIDE_EN.md#table-detail-and-recorded-sound) |
| --- | --- |
| ![The cue ball follows the red in the upper view and draws back in the lower view.](../preview/follow-draw.gif) | ![A red drops into a corner pocket, passes through the net and rolls along the metal rails to the stop.](../preview/ball-return.gif) |
| Keep power and elevation fixed. Strike 12 mm above centre, then 12 mm below. Just 0.410 seconds after the strike, the two cue ball positions are **13.7 cm apart**. | Switch to a camera outside the pocket to follow the same red through the net and along the rails until it comes to rest. |

Studio offers three venues and eight camera angles. Pause at first contact, inspect spin and collisions frame by frame, then export a teaching clip with shot sounds. [Footage and shot settings](../preview/README.md)

## Run from source

Use Python 3.12 and a WebGL 2 browser. Run these commands in a fresh virtual environment at the repository root, then open the local URL printed by the server.

```sh
python -m pip install -r DeepSnooker/requirements.txt
python DeepSnookerStudio/studio/serve.py --no-open
```

| Task | Start here |
| --- | --- |
| Study physics, rules and AI | [Core](../DeepSnooker/README.md) · [Room API](../DeepSnooker/docs/ROOM.md) · [Benchmarks](../DeepSnooker/docs/BENCHMARKS.md) |
| Work on rendering or controls | [Studio](../DeepSnookerStudio/README.md) · [Web](../DeepSnookerWeb/README.md) · [Local tests](../DeepSnookerWeb/DEVELOPMENT.md) |
| Find work in progress | [Development branches](BRANCHES.md) · [Architecture](ARCHITECTURE.md) · [Changes](CHANGELOG.md) |
| Report a problem or contribute | [Known issues](KNOWN_ISSUES.md) · [Open an issue](https://github.com/Luisliuu/DeepSnooker/issues/new/choose) · [Contributing](CONTRIBUTING.md) |

[![Main branch tests](https://github.com/Luisliuu/DeepSnooker/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Luisliuu/DeepSnooker/actions/workflows/ci.yml)　[Documentation](README.md) · [Versions](../versions.toml) · [Developer guide](../AGENTS.md)

## Licensing

The [DeepSnooker Noncommercial Source-Available License 1.1](../LICENSE) covers personal play, study, and restricted internal noncommercial teaching and research. [Model weights have separate terms](../DeepSnooker/weights/MODEL_LICENSE.md). Earlier releases retain their original terms.

- When sharing modified source or patches free of charge for noncommercial use, credit DeepSnooker and Luisliuu, link to the repository, preserve notices and the license, describe your changes and identify the build as unofficial. Remove binaries and weights, including weights bundled in official source ZIPs.
- Obtain [prior written permission](../COMMERCIAL.md) for public hosting even when free, advertising or fundraising through a fork or deployment, commercial use, commercial AI training or distillation, and redistribution of builds or weights. Voluntary support for the official project grants no additional rights.

[Contributor rights](CONTRIBUTING.md) · [Official weights](../DeepSnooker/weights/) · [Third-party components and assets](../THIRD_PARTY_LICENSES.md)
