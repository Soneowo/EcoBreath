# 本地预测接入

浏览器默认读取 [历史回放结果](../web/src/model-prediction/bundled-replay.json)。从“模型预测”导入相同协议的完整 JSON，就可以查看另一批结果。仅含地图子集的 JSON 缺少全站数据，不能作为完整结果导入。

## 使用已有的模型资源

公开代码包括进程桥接、输入校验、推理适配器和结果协议。重新推理需要自行准备有权使用的配套 DeST-Former 模型实现、训练配置、权重、站表与历史 CSV。配置文件列出了相对路径及完整性摘要。只有前端或通用 PyTorch 环境无法复现这次训练。

1. 先按[首页说明](../README.md)运行 `pnpm run build:offline`。
2. 在本地复制 `model_runtime/config.example.json` 为同目录的 `config.json`。将 `python_path` 填为本机 Python 可执行文件的绝对路径，`model_root` 指向配套资源根目录。相对路径以配置文件所在目录为准。Windows 下可以使用正斜杠。
3. 保持 `model_code_relative`、`dataset_relative`、`checkpoint_relative` 对应配置中的资源布局。适配器会核对 23 个文件的 SHA-256、列序、归一化尺度、图结构与模型形状。只使用可信资源，避免为了跳过校验而改写摘要。
4. 在已配置的 Python 环境中，从仓库根目录运行 `python -B model_runtime/predictor.py --status` 检查可用性。已验证环境为 Python 3.9.19、PyTorch 2.8.0、NumPy 1.26.4、pandas 2.3.1、matplotlib 3.9.4、einops 0.8.1 和 scikit-learn 1.2.2。适配器使用 CPU 推理。

在仓库根目录执行：

```sh
cd desktop
npm ci
npm start
```

首次使用时 Electron 可能会下载对应平台的运行时。选择“历史回放预测”或“上传历史数据”，点击“运行 24h 预测”。未配置模型时仍可使用浏览器查看器和已导出的完整 JSON。

## 数据接口

- 输入为 24 个固定站点的 168 行逐时历史，按站点展开 120 个特征。每站列序为 NO₂、O₃、PM10、PM2.5、SO₂，精确列名见 [状态样例](../web/tests/bridge-status.json) 的 `feature_columns`。时间列为 `timestamp`，必须连续，无重复，浓度值须为非负有限数。
- 适配器通过标准输入接收请求。历史回放使用 `{"mode":"historical_replay"}`，可提供带时区的 `origin`。上传时用 `uploaded_history` 模式和 `history_csv` 文本。结果以 UTF-8 JSON 写到标准输出。
- `ecobreath-destformer-result/1.0` 包含 `run_id`、模型、输入窗口、站点、完整预测及地图子集。每站有 h0 至 h24 共 25 行，h0 是最后一个历史输入值。
- 预测页显示原始值。地图与活动比较依据非负显示值。完整校验逻辑位于 [validation.ts](../web/src/model-prediction/validation.ts)。

## 本地文件与隐私

桌面端通过受限的 Electron IPC 启动固定 Python 脚本。成功结果保存在系统应用数据目录下的 `EcoBreath-Community/predictions`，与参赛程序隔离。项目没有后台数据上传服务。打开在线影像服务时，浏览器会向所选地图服务商发送正常的地图请求。

请将本地配置、模型、原始数据与预测记录保留在仓库之外，或放入已忽略的路径。提交前检查 `git diff --cached --stat`，不要把访问令牌或地图密钥写入源文件。
