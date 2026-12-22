# DeepSnooker 模型权重许可 1.1

本文件补充随本版本提供的《DeepSnooker 非商业源码公开许可 1.1》，专门适用于以下官方权重。权重事项有特别规定的，以本文件为准。模型结构、训练代码和推理代码适用随版本提供的 `LICENSE`。早期版本的授权保持不变。

| 文件 | 用途 |
| --- | --- |
| `pot_v1.npz` | 进球选角 |
| `position_v1.npz` | 走位评价 |

## 允许的用途

可在主许可第二条规定的个人或机构内部环境中，出于非商业目的下载、复制、加载、运行和评测上述权重。可以为非商业研究在该环境内修改权重、微调或蒸馏模型。复现实验时请注明官方标签或提交。

## 需要事先书面授权的用途

- **对外服务。** 向上述范围以外的用户提供载入这些权重的网页游戏、托管推理、联机服务或 API，即使免费且用户无法下载权重，也须获得对外服务授权。
- **商业 AI 使用。** 将权重集成到商业产品或服务，或为商业目的使用权重训练、微调、蒸馏、提取或评测模型，均须事先获得相应授权。即使不下载权重，仅调用本项目的推理服务批量收集选杆、走位评分等输出作为商业训练样本，或委托第三方完成这些工作，也须按主许可第五条申请授权。
- **对外提供权重。** 向他人分发、镜像、托管、捆绑官方权重或其副本，须取得明确的分发授权。格式转换、量化、参数修改、微调或嵌入程序不免除对其中所含官方权重的限制。非商业研究许可本身不授予对外分发基于这些权重蒸馏所得模型的许可。

各项授权范围须分别写明，申请方式见 `COMMERCIAL.md`。分享修改版源码时，请移除官方权重及其修改、转换或重新打包的副本，提供[官方模型目录](https://github.com/Luisliuu/DeepSnooker/tree/main/DeepSnooker/weights)或[官方发布页](https://github.com/Luisliuu/DeepSnooker/releases)的链接。GitHub 服务条款允许的站内查看与 Fork 不受影响。

本文件不对未使用这些权重或其推理输出而独立训练的模型主张权利，也不因研究使用而转移研究者的成果权属。主许可关于法定权利、第三方许可和责任的条款同样适用。

## Model weights

The Chinese terms govern. Version 1.1 covers the two named weights. Noncommercial use and evaluation are allowed in personal or restricted internal settings, including modification, fine-tuning and distillation for noncommercial research there. Obtain prior written permission for external services even when free, commercial AI use including training on collected outputs, and distribution of weights or modified or converted copies. Internal research permission does not grant distribution rights for distilled models. Keep official weights out of shared source and link to official downloads. GitHub's on-platform viewing and forking permissions, earlier grants and independent work remain unaffected.
