# DeepSnooker 模型权重许可 1.2

本文件补充随附的《DeepSnooker 限制性非商业源码公开许可 1.2》。仅适用于本版随附且权利人有权许可的下列权重。涉及权重的特别规定以本文件为准。模型结构、训练和推理代码适用主许可。历史版本的授权保持不变。

| 文件 | 用途 |
| --- | --- |
| `pot_v1.npz` | 进球选角 |
| `position_v1.npz` | 走位评价 |

## 个人推理

在主许可第二条范围内，个人可免费、非独占、不可转许可地下载、保存、复制和加载权重，在个人设备或仅本人可访问的服务器上运行非商业推理，进行个人游玩、学习和功能测试。可以分享[官方模型目录](https://github.com/Luisliuu/DeepSnooker/tree/main/DeepSnooker/weights)或[官方发布页](https://github.com/Luisliuu/DeepSnooker/releases)链接。

## 须事先取得书面授权的用途

以下活动即使免费、仅供个人研究或不直接下载权重，也须取得相应权利人明确覆盖有关用途的书面授权。

- **修改与训练。** 修改、转换、量化权重，训练、微调、蒸馏、提取或复制模型，以及利用推理结果训练其他模型。正常加载及推理所需的临时表示转换除外。
- **数据采集。** 批量调用或运行模型，将选杆、走位评分等输出采集、整理为数据集，或向他人提供上述训练数据。委托第三方操作同样适用。
- **机构、服务及商业用途。** 机构或团队内部使用、集成到其他项目、托管推理、联机游戏、API、商业评测或其他商业用途。
- **传播。** 分发、镜像、托管、捆绑原始或修改后的权重，包括转换、量化、微调或嵌入程序的副本。获得训练授权不自动取得向他人提供相关权重或蒸馏模型的许可，须在协议中单独约定。

各项权限分别申请，见随包的 `COMMERCIAL.md`。主许可关于 GitHub 平台操作、法定权利、第三方条款及责任的规定同样适用。不得在贡献补丁中附带权重。本许可不主张取得研究成果的所有权，也不限制独立训练且未使用本项目受保护内容或推理输出的模型。

## English summary

The Chinese text governs. Version 1.2 covers the two listed weights for private, individual noncommercial inference and functional testing. Prior written permission is required for modification, conversion beyond routine inference, quantization, training, fine-tuning, distillation, extraction, training on outputs, bulk dataset creation, institutional use, integration into other projects, hosting for others, commercial use and redistribution, even when free. Earlier grants, GitHub platform permissions, third-party terms and statutory rights remain intact.
