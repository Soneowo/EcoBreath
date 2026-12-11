<img src="assets/brand/ecobreath-mark.svg" width="68" height="68" alt="EcoBreath">

# EcoBreath 未来空气场

**城市空气预测与交互决策系统**  |  Interactive air quality forecasts for Changsha

同样跑半小时，换个时段或地点，PM2.5 相对负荷会怎样变化？在长沙地图上选一个站点，拖动时间轴看预测变化，再从站点曲线和活动规划中比较方案。

![呼吸世界中的马坡岭站，历史回放第 6 小时](docs/images/world.jpg)

## 快速上手

前端自带一份 DeST-Former 历史预测结果和离线地图。查看样例无需 Python、模型权重或地图密钥。首次安装依赖需要联网。

在仓库根目录使用 Node.js 24 或 26 和 pnpm 11。命令行进入 `web` 后执行：

```sh
cd web
pnpm install --frozen-lockfile --ignore-scripts
pnpm run dev
```

在浏览器打开终端输出的本机地址。使用近期版本的 Chrome 或 Edge，并启用 WebGL。要带到离线电脑演示，可在 `web` 目录运行下面的命令：

```sh
pnpm run build:offline
```

完成后直接打开 `output/EcoBreath未来空气场.html`。网页支持历史回放、地图交互、活动比较和导入完整预测 JSON。要重新计算，需要另行配置本地模型与 [Electron 桌面端](docs/inference.md)。

## 试一遍跨页联动

1. 在“模型预测”中选择马坡岭站、PM2.5 和起报后第 6 小时。
2. 切换到“呼吸世界”，在右侧明细中核对 **72.5 µg/m³**。对应的北京时间为 2022 年 12 月 31 日 05 时，该站 24 小时峰值为 79.4 µg/m³。
3. 在时间轴上移动到其他小时，切换污染物，再回到站点分析查看相应曲线。
4. 打开“活动规划”，改变时段或地点，比较同一批 PM2.5 预测下的相对负荷。它不代表个人吸入剂量或医学风险。

![本机配置模型资源后的预测页面](docs/images/prediction.jpg)

*截图展示配置了本地模型的桌面应用。公开仓库包含推理接口与历史结果，模型实现依赖、权重和原始历史数据需另行提供。*

## 数据口径

| 项目 | 说明 |
| --- | --- |
| 时间 | 内置样例以北京时间 2022 年 12 月 30 日 23 时为起点，使用之前连续 168 小时的数据，预测其后 24 小时。h0 为输入窗口末值。 |
| 站点 | 预测页保留 24 个模型站点。地图使用长沙研究范围内的 5 站，其他站点可在预测页查看。 |
| 污染物 | PM2.5、PM10、SO₂、NO₂、O₃。单位按模型配套资料的浓度尺度解释为 µg/m³。 |
| 可视化 | 站间区域来自空间插值。站点坐标沿用模型资料，原坐标基准未声明。连续色块不代表逐网格实测。 |
| 数值处理 | 预测曲线和完整结果保留带符号的原始值。地图和活动比较使用 `max(0, raw)`。 |

样例是历史回放，系统不自动采集实时监测数据。仓库中的模拟场景用于独立功能和测试，与模型结果分开标识。默认使用本地地理数据，天地图和 MapTiler 影像需要使用者自己的授权密钥与网络连接，密钥仅在当前会话中使用。

## 开发与验证

在 `web` 目录运行 `pnpm test`。测试会验证离线地图摘要，逐项比较 5 站 × 24 小时 × 5 项污染物的 600 个数值，并检查跨页选择、文件校验、活动规划、推理进程与结果恢复。测试使用随附样例和进程模拟，不评估预测准确率。

| 目录 | 内容 |
| --- | --- |
| [web/src](web/src) | React、TypeScript、MapLibre GL 和可视化交互 |
| [web/src/model-prediction](web/src/model-prediction) | 历史回放样例、结果校验和预测页 |
| [desktop](desktop) | Electron 窗口、隔离的 IPC 和本地进程控制 |
| [model_runtime](model_runtime) | Python 推理适配器和示例配置 |
| [docs](docs) | 模型接入、交互设计和实机截图 |

## 许可与来源

- 本项目原创应用代码采用 [MIT 许可](LICENSE)。第三方依赖、地图、字体和数据各自保留原有授权，MIT 不替代这些授权。
- 地图数据 © OpenStreetMap contributors、Overture Maps Foundation。研究建筑轮廓来自 [Qian Shi 等，2023](https://doi.org/10.5281/zenodo.8174931)，采用 CC BY 4.0。衍生地理数据库按 ODbL 1.0 提供。在 `web` 目录运行 `pnpm run map:unpack` 可还原完整 GeoJSON，详见 [数据来源及加工记录](web/src/data/tianxin-geography-source.json)。
- 界面嵌入 Noto Sans SC 字体子集，保留 [SIL OFL 1.1](assets/fonts/NotoSansSC-OFL.txt)。动画与上传交互参考 [Aceternity UI 的公开示例](docs/Aceternity交互设计说明.md)。
- 详见 [第三方许可与署名](THIRD_PARTY_LICENSES.txt)。仓库没有提供第三方卫星影像、服务密钥或模型训练集。
