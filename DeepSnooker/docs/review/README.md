# DeepSnooker · 前沿研究与复现实验（2026-12-14）

打开 Review.html 阅读报告。这里保存独立实验，不包含任何第三方比赛素材、代码、权重或游戏文件。所有成绩来自合成局面，不能作为职业选手模仿精度、游戏胜率或原论文复现结果。

## 复现环境

本轮使用 Windows，CPython 3.12.14，NumPy 2.3.5。若有同样环境，直接在此目录运行下面三行。若希望新建环境，可在能访问 PyPI 的机器先运行 py -3.12 -m venv .venv 和 .\.venv\Scripts\python.exe -m pip install -r requirements.txt。环境名不强制。

~~~powershell
python preflight.py
python graph_benchmark.py
python search_check.py
~~~

没有标准 python 命令时，用实际解释器路径替换 python。本机可双击 reproduce.cmd 运行后两个实验。没有 NumPy 时脚本报错退出，不自动安装。约需数十秒，受处理器和 BLAS 影响。程序只覆盖 results 目录中的同名合成结果。results/preflight.json 是首次环境记录，不自动改写。

## 读结果

- geometry.py 来自本项目首轮版本。米制坐标，x 跨短边、y 沿长边。仅按合法颜色和几何线路筛选。名义袋口 ID 依次为 LB、RB、LM、RM、LT、RT。前字母标左右，后字母标开球端、中袋、黑球端。
- graph_benchmark.py 生成 2,400 个球形，重做训练、验证、测试和数值检查。benchmark.json 的 heads 表示分别选最大，filtered 表示对两头概率之积施加直攻候选掩码再取最大。ball、pocket、joint、infeasible 为整数计数，每次除以 n 即为比例。权重未外发，程序从头训练。test_cases.json 保存 200 个合成测试台面和标签，全部样本可按种子重建。
- search_check.py 读取 test_cases.json，复核采样预算。sampling.json 的 teacher 是标签规则首选在角度扰动下的复核得分，best 是逐局用高密度网格筛选的参考上限。estimated 用于挑选，checked 用于独立复核，choice 按 geometry.candidates 返回顺序从 0 开始。未计入力度、旋转、反弹、球袋、第三球动态碰撞、任何规则犯规。误差设定来自八球课程样例的其中一个参数。
- preflight.py --repo 本地仓库路径 --grasp 数据目录 只读取并哈希指定文件，不拉取、不运行外部脚本、不加载模型。后者的 README.md、splits.json、features.json、labels.jsonl 是建议的本地交换协议，不代表原作者使用这些文件名。请在独立的目标环境运行，记录源码提交哈希、依赖和实际导入路径。通过文件存在性检查不代表能执行。
- sources.csv 为证据索引，含已检索的一手链接及用途。攻略、README、论文、预印本和可读源码的可信范围不同。详见报告。

## 数据申请与复现记录

可直接使用 ask_authors.txt 草稿，尚未发送。artifacts.csv 是实验记录空表。不要将论文展示数据抄成实测行。批次按整场比赛隔离，重复转播使用同一标识。保留缺失、防守、意图不确定与真实动作不在候选中的样本。
