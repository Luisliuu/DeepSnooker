# <img src="../preview/mark.svg" width="38" alt=""> DeepSnooker

**Play snooker against six AI levels, then switch to the overhead view to study the next shot.** Set up a drill, replay a collision frame by frame, or export a teaching clip with recorded ball and cushion sounds.

[**Play a match**](https://direct.deepsnookerstudio.com/match) · [**Practise**](https://direct.deepsnookerstudio.com/practice) · [Offline downloads](#offline-downloads) · [60-second demo](../preview/DeepSnooker-Studio.mp4?raw=1) · [Guide](GUIDE_EN.md) · [中文](../README.md)

[![Cue view looking towards the blue in the tournament arena. Click to open a practice table.](../preview/cue-view.jpg)](https://direct.deepsnookerstudio.com/practice)

**Your first shot**　Drag sideways on the table to aim. Pull the gold grip down and release to strike. Play against the AI or take turns on one device, with no sign-in. The interface and captions are in Chinese. [Web controls](https://direct.deepsnookerstudio.com/docs) · [Analysis studio](https://direct.deepsnookerstudio.com/studio)

## Offline downloads

Choose Studio to switch between 3D and 2D in the same frame. Studio 0.7.1 and the standalone 2D room 0.14.1 share the same physics engine and AI. Extract the entire ZIP before launching.

| System | Official ZIP | Open |
| --- | --- | --- |
| Windows 10 / 11 x64 | [**Studio 0.7.1**](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.7.1/DeepSnookerStudio-0.7.1-win-x64.zip) | `DeepSnookerStudio.exe` |
| Windows x64 · 2D only | [DeepSnooker 0.14.1](https://github.com/Luisliuu/DeepSnooker/releases/download/core-v0.14.1/DeepSnooker-0.14.1-win-x64.zip) | `DeepSnooker.exe` |
| macOS 14+ · Studio 0.7.1 Beta 1 | [Apple silicon](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.7.1-macos-beta.1/DeepSnookerStudio-0.7.1-macOS-arm64.zip) · [Intel](https://github.com/Luisliuu/DeepSnooker/releases/download/studio-v0.7.1-macos-beta.1/DeepSnookerStudio-0.7.1-macOS-x86_64.zip) | `DeepSnooker Studio.app` · [Mac setup](MACOS.md) |

The Windows launchers are unsigned. Apple has not notarized the Mac beta. [Verify the SHA-256 checksum](GUIDE_EN.md#downloads-and-source) · [All releases and source](https://github.com/Luisliuu/DeepSnooker/releases)

**In Studio**　Press **3** for cue view, hold **Shift** while dragging to fine-tune your aim and press **Space** to shoot. Press **2** to compare the cue ball’s final position with the predicted circle from above. [Keyboard controls](GUIDE_EN.md#desktop-quick-start) · [Filming and export](../DeepSnookerStudio/studio/README.md)

## With 13 points left, why play safe?

Only the pink and black remain. Keep every ball in place and change the score. The Standard AI changes its plan.

| Scores level · attack the pink | 16 behind · play safe |
| --- | --- |
| ![Pink heading to the middle pocket](../preview/attack.jpg) | ![Cue ball travelling back off a cushion](../preview/safety.jpg) |
| Potting both balls wins the frame. The AI still attacks when 12 behind. | Even a clearance leaves a three-point deficit. The AI tries to force a foul. |

Neural networks help select angles and assess position. The physics engine tries candidate shots and the referee scores the outcomes. Some levels plan three shots ahead and reconsider the route after every stroke. [Decision panel and simulation results](GUIDE_EN.md#how-the-ai-chooses-a-shot) · [Reproduce the example](../preview/README.md)

**Try changing the tip height.** In the [follow and draw experiment](GUIDE_EN.md#what-makes-a-shot-feel-more-like-real-snooker), moving the tip from 12 mm above centre to 12 mm below it while keeping power and elevation fixed puts the simulated cue balls **13.7 cm apart** just 0.410 seconds after the strike.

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
