# DeepSnooker Studio 与网页版的台球录音

Studio 的 3D、同局 2D 和网页版玩家页共用同一份声音库，使用剪辑过的台球现场录音。原作者在 Freesound 上将下列四段作品标记为 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)。音频素材的许可独立于项目代码的许可。

| 作者 | 来源 | 本版用途 |
|---|---|---|
| craigsmith | [S02-22 Billiards cue stick hits ball.wav](https://freesound.org/people/craigsmith/sounds/675330/) | 出杆、碰球、低频碰库和滚动底声 |
| AmberdeMeillon | [Pool_Table_Ball_Hit.WAV](https://freesound.org/people/AmberdeMeillon/sounds/443067/) | 轻杆和球碰球 |
| AmberdeMeillon | [Pool_Table_Ball_Hit_Sink.WAV](https://freesound.org/people/AmberdeMeillon/sounds/443066/) | 触球和进袋 |
| rvdw2004 | [SFXPool-Int_Hitting pool balls-Ruan_OwSfx](https://freesound.org/people/rvdw2004/sounds/709674/) | 球碰球 |

这些录音来自不同球桌和环境。回放使用引擎时间戳、碰撞前后的速度变化、镜头投影和少量房间反射进行混音。它们不能作为某张比赛台或某个场馆的声学校准数据。

## 素材制作

游戏运行时只读取随包的 studio/play/table.wav，无外部音频请求。制作脚本使用 48 kHz 高质量 MP3 预览。将原始预览按编号命名为 675330.mp3、443067.mp3、443066.mp3 和 709674.mp3 后放入单独的素材目录。使用 Python、NumPy、SciPy 和 SoundFile 执行以下命令。

```
python DeepSnookerStudio/make_sounds.py <素材目录>
```

脚本校验每份输入的 SHA-256，混为单声道、切分瞬态、滤除极低频、淡入淡出、归一化并制作交叉淡化的无缝滚动循环。首十二格分别含五段杆声、四段碰球声和三段低频碰撞声，每格 250 毫秒。第 3 秒起为落袋片段，第 3.75 至 4.27 秒为滚动循环。输出为 48 kHz、16 位 PCM WAV。只分发经过剪辑的声音库。
