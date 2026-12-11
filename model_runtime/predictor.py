"""Read-only DeST-Former inference bridge; one JSON request and response per process.

The original model/dataset directory is never written. Run with the existing
model Python environment and -B. Historical replay is explicitly dated; an
uploaded history must retain all 24 stations and the trained 120-column order.
"""
import argparse
import contextlib
import csv
import hashlib
import io
import json
import os
from pathlib import Path
import sys
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4
from datetime import datetime, timezone

sys.dont_write_bytecode = True
os.environ["PYTHONDONTWRITEBYTECODE"] = "1"
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8", errors="replace")

CANONICAL = ("no2", "o3", "pm10", "pm25", "so2")
SOURCE_VARIABLES = ("NO2", "O3", "PM10", "PM2.5", "SO2")
LOCAL_ZONE = "Asia/Shanghai"
MAX_REQUEST_BYTES = 2_000_000


class PredictionError(ValueError):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def sha256(path):
    digest = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8-sig"))


def _resolve(root, path):
    candidate = Path(path).expanduser()
    return candidate.resolve() if candidate.is_absolute() else (root / candidate).resolve()


class Predictor:
    def __init__(self, config_path=None):
        self.config_path = Path(config_path or Path(__file__).with_name("config.json")).resolve()
        self.config = _read_json(self.config_path)
        self.root = _resolve(self.config_path.parent, self.config["model_root"])
        self.model_dir = self.root / self.config["model_code_relative"]
        self.checkpoint = self.root / self.config["checkpoint_relative"]
        self.run_config_path = self.checkpoint.with_name("run_config.json")
        self.csv_root = self.root / self.config["dataset_relative"]
        self._verify_files()
        self.saved = _read_json(self.run_config_path)
        if self.saved.get("smoke") is not False or self.saved.get("format_version") != "destformer-legacy-csv-1":
            raise PredictionError("INVALID_CHECKPOINT", "仅接受已核定的完整 legacy_csv 长株潭训练权重。")
        if self.saved["schema"]["dataset_id"] != "ChangZhuTan":
            raise PredictionError("INVALID_CHECKPOINT", "模型数据集必须为 ChangZhuTan。")
        if tuple(self.saved["model_config"]["variable_names"]) != SOURCE_VARIABLES:
            raise PredictionError("INVALID_SCHEMA", "模型变量顺序与已核定的五项污染物不同。")
        if (self.saved["model_config"]["seq_len"], self.saved["model_config"]["pred_len"], self.saved["model_config"]["enc_in"]) != (168, 24, 120):
            raise PredictionError("INVALID_SCHEMA", "模型必须使用 168 小时、24 站、五项污染物输入和 24 小时输出。")
        # Import the original project in isolation and suppress any stdout chatter.
        # No cwd changes, bytecode, original-project logs, or optimizer steps.
        sys.path.insert(0, str(self.model_dir))
        with contextlib.redirect_stdout(sys.stderr):
            import numpy as np
            import pandas as pd
            import torch
            from data_provider.legacy_csv_adapter import LegacyCSVAdapter, dataset_identity
            from model.DiTransformer import Model
            from utils.timefeatures import time_features
            self.np, self.pd, self.torch, self.time_features = np, pd, torch, time_features
            self.adapter = LegacyCSVAdapter(self.csv_root, "ChangZhuTan", split="test")
            current = dataset_identity(self.adapter)
            expected = self.saved["dataset_identity"]
            if {k: v for k, v in current.items() if k != "dataset_dir"} != {k: v for k, v in expected.items() if k != "dataset_dir"}:
                raise PredictionError("DATA_IDENTITY_MISMATCH", "历史 CSV、列序、训练标准化或数据适配代码与训练权重不匹配。")
            torch.set_num_threads(int(self.config.get("cpu_threads", 2)))
            with patch("model.DiTransformer.log_module"), patch("utils.tools.log_module"):
                self.model = Model(SimpleNamespace(**self.saved["model_config"])).float().cpu().eval()
            state = torch.load(self.checkpoint, map_location="cpu", weights_only=True)
            if not isinstance(state, dict) or not all(isinstance(value, torch.Tensor) for value in state.values()):
                raise PredictionError("INVALID_CHECKPOINT", "权重必须仅包含张量 state_dict。")
            for name, expected_buffer in self.model.named_buffers():
                if name.rsplit(".", 1)[-1] in {"adjacency", "geo_coords"}:
                    value = state.get(name)
                    if value is None or value.dtype != expected_buffer.dtype or not torch.equal(value.cpu(), expected_buffer.cpu()):
                        raise PredictionError("GEOGRAPHY_MISMATCH", "权重中的地理或邻接信息与当前模型配置不同。")
            self.model.load_state_dict(state, strict=True)
        self.feature_columns = list(self.adapter.metadata["flat_columns"])
        self.stations = self._stations()

    def _verify_files(self):
        expected_files = {self.config["checkpoint_relative"]: self.config["checkpoint_sha256"], **self.config["trusted_files_sha256"]}
        for relative, expected in expected_files.items():
            path = (self.root / relative).resolve()
            if self.root not in path.parents or not path.is_file():
                raise PredictionError("MODEL_FILE_MISSING", "模型运行文件缺失，请在设置中检查完整模型资源位置。")
            if sha256(path) != expected:
                raise PredictionError("MODEL_FILE_CHANGED", "模型文件校验失败；为避免混用权重，已停止预测。")

    def _local_time(self, value, require_timezone=False):
        try:
            stamp = self.pd.Timestamp(value)
            if self.pd.isna(stamp):
                raise ValueError("NaT")
            if require_timezone and stamp.tzinfo is None:
                raise ValueError("timezone required")
            stamp = stamp.tz_localize(LOCAL_ZONE) if stamp.tzinfo is None else stamp.tz_convert(LOCAL_ZONE)
            if stamp.minute or stamp.second or stamp.microsecond or stamp.nanosecond:
                raise ValueError("not hourly")
            return stamp
        except Exception as error:
            raise PredictionError("INVALID_TIME", "时间必须有效且位于整点；起报 origin 必须是带时区的 ISO 时间。") from error

    def _iso(self, value):
        return self._local_time(value).isoformat()

    def _stations(self):
        geo_file = self.csv_root / "ChangTzeZhu_LatLon_aligned.csv"
        with geo_file.open("r", encoding="utf-8-sig", newline="") as handle:
            geo = {row["station"]: row for row in csv.DictReader(handle)}
        bounds = self.config["map_bounds_wsen"]
        result = []
        for index, station_id in enumerate(self.saved["model_config"]["station_ids"]):
            row = geo[station_id]
            lat, lon = float(row["latitude"]), float(row["longitude"])
            if [lat, lon] != self.saved["model_config"]["station_coords_raw"][index]:
                raise PredictionError("GEOGRAPHY_MISMATCH", "站点坐标表与权重配置不同。")
            result.append({"id": station_id, "name": row["site_name"], "city": row["city"], "lat": lat, "lon": lon,
                           "in_map_scope": bounds[0] <= lon <= bounds[2] and bounds[1] <= lat <= bounds[3],
                           "scope_note": "模型训练数据中的历史站点身份；未验证当前设备安装状态。"})
        return result

    def _model_meta(self):
        return {"name": "DeST-Former", "version": "tune44-k5-lr1-d005-rm1-ChangZhuTan", "seed": 2023,
                "checkpoint_sha256": self.config["checkpoint_sha256"], "input_length": 168, "pred_len": 24,
                "variables": list(CANONICAL), "units": {name: "µg/m³" for name in CANONICAL},
                "data_protocol": "legacy_csv", "smoke": False, "device": "cpu", "co_supported": False,
                "selection": "在三个长株潭正式种子中按已有验证集标准化 MSE 选择种子 2023。",
                "unit_provenance": self.config["unit_provenance"]}

    def status(self):
        first, last = int(self.adapter.origins[0]), int(self.adapter.origins[-1])
        return {"schema_version": "ecobreath-destformer-status/1.0", "available": True, "model": self._model_meta(),
                "default_origin": self._iso(self.adapter.timestamps[last]), "origin_min": self._iso(self.adapter.timestamps[first]),
                "origin_max": self._iso(self.adapter.timestamps[last]), "origin_step_hours": 1,
                "stations": self.stations, "feature_columns": self.feature_columns, "time_column": "timestamp",
                "history_rows": 168, "timezone": LOCAL_ZONE, "map_bounds_wsen": self.config["map_bounds_wsen"],
                "supported_modes": ["historical_replay", "uploaded_history"],
                "message": "真实权重已就绪。内置数据为 2020–2022 年历史清洗数据；支持历史回放或导入 168 小时新历史，不提供实时采集。"}

    def _historical_input(self, request):
        np = self.np
        if request.get("history_csv") is not None:
            raise PredictionError("INVALID_REQUEST", "历史回放模式不接受 history_csv。")
        if request.get("origin") is None:
            origin = int(self.adapter.origins[-1])
        else:
            target = self._local_time(request["origin"], require_timezone=True).tz_localize(None).to_datetime64().astype("datetime64[h]")
            indices = np.flatnonzero(self.adapter.timestamps == target)
            if len(indices) != 1:
                raise PredictionError("ORIGIN_OUT_OF_RANGE", "起报时刻不在内置历史数据内。")
            origin = int(indices[0])
        if not int(self.adapter.origins[0]) <= origin <= int(self.adapter.origins[-1]):
            raise PredictionError("ORIGIN_OUT_OF_RANGE", "起报时刻必须位于可回放的完整测试区间。")
        history = np.asarray(self.adapter.raw_values[origin + 1 - 168:origin + 1], dtype=np.float64).copy()
        stamps = self.pd.DatetimeIndex(self.adapter.timestamps[origin + 1 - 168:origin + 1]).tz_localize(LOCAL_ZONE)
        return history, stamps, "配套 legacy_csv 历史清洗数据；非实时数据，原始观测掩码不可恢复。"

    def _uploaded_input(self, request):
        text = request.get("history_csv")
        if not isinstance(text, str) or not text.strip() or len(text.encode("utf-8")) > MAX_REQUEST_BYTES:
            raise PredictionError("INVALID_CSV", "请提供不超过 2 MB 的历史 CSV 文本。")
        try:
            rows = list(csv.reader(io.StringIO(text.lstrip("\ufeff")), strict=True))
        except csv.Error as error:
            raise PredictionError("INVALID_CSV", "CSV 格式无效。") from error
        header = rows[0] if rows else []
        if len(header) != 121 or header[0] not in {"timestamp", "date", "datetime", "time"} or header[1:] != self.feature_columns:
            raise PredictionError("INVALID_COLUMNS", "CSV 必须为时间列加原 120 个特征列，且列名、站点和变量顺序完全一致；请使用模板。")
        if len(rows) != 169 or any(len(row) != 121 for row in rows[1:]):
            raise PredictionError("INVALID_HISTORY_LENGTH", "CSV 必须恰好包含 168 行历史，且每行列数完整。")
        stamps = self.pd.DatetimeIndex([self._local_time(row[0]) for row in rows[1:]])
        if not self.np.all(self.np.diff(stamps.asi8) == 3_600_000_000_000):
            raise PredictionError("NONCONTIGUOUS_TIME", "168 小时必须按时间升序连续，不能重复或缺小时。")
        try:
            history = self.np.asarray([[float(value) for value in row[1:]] for row in rows[1:]], dtype=self.np.float64).reshape(168, 24, 5)
        except (ValueError, OverflowError) as error:
            raise PredictionError("INVALID_VALUES", "污染物列必须全部是有限数值。") from error
        if not self.np.isfinite(history).all() or (history < 0).any():
            raise PredictionError("INVALID_VALUES", "历史污染物浓度必须为非负有限数值；不会自动补值或清洗。")
        if request.get("origin") is not None and self._local_time(request["origin"], require_timezone=True) != stamps[-1]:
            raise PredictionError("ORIGIN_MISMATCH", "上传模式的起报时刻必须等于第 168 行的历史时间。")
        return history, stamps, "用户上传的完整 168 小时历史；未独立核验其观测来源，使用原训练标准化，不重训。"

    def predict(self, request):
        if not isinstance(request, dict):
            raise PredictionError("INVALID_REQUEST", "请求必须是 JSON 对象。")
        if set(request) - {"mode", "origin", "history_csv"}:
            raise PredictionError("INVALID_REQUEST", "请求包含不支持的字段。")
        mode = request.get("mode", "historical_replay")
        if mode == "historical_replay":
            history, stamps, source = self._historical_input(request)
        elif mode == "uploaded_history":
            history, stamps, source = self._uploaded_input(request)
        else:
            raise PredictionError("INVALID_MODE", "仅支持 historical_replay 或 uploaded_history。")
        np, torch = self.np, self.torch
        standardized = self.adapter.normalizer.transform(history).astype(np.float32)
        if not np.isfinite(standardized).all():
            raise PredictionError("INVALID_VALUES", "输入标准化后超出 float32 有限范围。")
        future = self.pd.date_range(stamps[-1] + self.pd.Timedelta(hours=1), periods=24, freq="h")
        x_mark = self.time_features(stamps.tz_localize(None), freq="h").T.astype(np.float32)
        future_mark = self.time_features(future.tz_localize(None), freq="h").T.astype(np.float32)
        with contextlib.redirect_stdout(sys.stderr), torch.inference_mode():
            output = self.model(torch.from_numpy(standardized).unsqueeze(0).flatten(2),
                                torch.from_numpy(x_mark).unsqueeze(0), None,
                                torch.from_numpy(future_mark).unsqueeze(0))
        if isinstance(output, tuple):
            output = output[0]
        if tuple(output.shape) != (1, 24, 120):
            raise PredictionError("INVALID_OUTPUT", "模型返回形状不符合 24 小时 × 24 站 × 五项污染物。")
        raw = output.detach().cpu().numpy().reshape(24, 24, 5).astype(np.float64) * self.adapter.normalizer.scale + self.adapter.normalizer.mean
        if not np.isfinite(raw).all():
            raise PredictionError("INVALID_OUTPUT", "模型返回非有限预测；未生成展示数据。")
        raw_with_base = np.concatenate([history[-1:], raw], axis=0)
        display = np.maximum(raw_with_base, 0)
        times = [stamps[-1], *future]
        points = []
        for station_index, station in enumerate(self.stations):
            for horizon, timestamp in enumerate(times):
                points.append({"station_id": station["id"], "timestamp": timestamp.isoformat(), "horizon_h": horizon,
                               "pollutants": {name: float(display[horizon, station_index, index]) for index, name in enumerate(CANONICAL)},
                               "raw_pollutants": {name: float(raw_with_base[horizon, station_index, index]) for index, name in enumerate(CANONICAL)},
                               "value_origin": "cleaned_history_baseline" if horizon == 0 else "model_prediction"})
        produced = datetime.now(timezone.utc).isoformat()
        result = {"schema": "ecobreath-destformer-result/1.0", "schema_version": "ecobreath-destformer-result/1.0", "run_id": str(uuid4()), "produced_at": produced,
                  "model": self._model_meta(), "input": {"mode": mode, "history_start": stamps[0].isoformat(),
                  "history_end": stamps[-1].isoformat(), "source": source, "timezone": LOCAL_ZONE,
                  "original_observation_mask_available": False, "normalization": "unchanged_train_only_standard_scaler"},
                  "stations": self.stations, "forecast": points,
                  "postprocessing": {"kind": "negative_to_zero", "negative_count": int((raw < 0).sum()),
                  "description": "仅展示浓度取 max(0, 原始预测)；raw_pollutants 完整保留有符号输出。h0 为最后一小时清洗历史，不是模型预测或原始观测。"}}
        result["map_dataset"] = self._map_dataset(result, times)
        return result

    def _map_dataset(self, result, times):
        bounds = self.config["map_bounds_wsen"]
        stations = []
        for site in self.stations:
            if not site["in_map_scope"]:
                continue
            stations.append({**site, "x": (site["lon"] - bounds[0]) / (bounds[2] - bounds[0]) * 100,
                             "y": (bounds[3] - site["lat"]) / (bounds[3] - bounds[1]) * 100,
                             "supported_activities": ["commute"], "site_role": "candidate_site", "installed": False,
                             "deployable": False, "deployment_cost": None, "source": "MODEL", "status": "computed",
                             "areaLabel": "模型历史站点", "activity_scope_note": "commute 仅用于已有比较接口计算，不代表现场适宜性认证。"})
        ids = {site["id"] for site in stations}
        return {"protocol_version": "2.0", "meta": {"schema_version": "1.0", "city": "长沙",
                "generated_at": result["produced_at"], "forecast_start": times[0].isoformat(), "forecast_end": times[-1].isoformat(),
                "source": "model", "source_kind": "MODEL", "status": "computed", "uncertainty_kind": "none", "observed_until": None,
                "model_version": result["model"]["version"], "dataset_label": "DeST-Former 长株潭真实权重 · " + ("历史回放" if result["input"]["mode"] == "historical_replay" else "上传历史预测"),
                "source_details": result["input"]["source"] + " 地图只显示范围内 5 个模型原站点，未将 60 个展示节点当作训练站点。原站表未声明坐标基准，仅按原经纬度近似显示，精确叠合未经核验。",
                "timezone": LOCAL_ZONE, "utc_offset_minutes": 480, "pollutant_units": result["model"]["units"],
                "coordinates_are_fictional": False, "coordinate_system": "原模型配套站点坐标（经纬度）；未另行校准坐标基准。",
                "coordinate_reference_assumption": "display_original_lon_lat_as_EPSG4326_unverified",
                "disclaimer": "真实模型计算结果，不等于实时监测。h0 为清洗历史；负预测仅在展示值中归零，原始输出保留。当前安装状态未核实。",
                "explanation_note": "未生成特征归因、校准区间或虚构解释。", "checkpoint_sha256": self.config["checkpoint_sha256"],
                "run_id": result["run_id"], "input_mode": result["input"]["mode"], "baseline_source": "cleaned_history_not_original_observation",
                "postprocessing": result["postprocessing"], "unit_provenance": self.config["unit_provenance"]},
                "stations": stations, "forecast": [{**point, "source": "MODEL", "status": "computed"} for point in result["forecast"] if point["station_id"] in ids], "explanations": []}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path)
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--status", action="store_true")
    action.add_argument("--predict", action="store_true")
    args = parser.parse_args()
    try:
        predictor = Predictor(args.config)
        if args.status:
            response = predictor.status()
        else:
            text = sys.stdin.buffer.read(MAX_REQUEST_BYTES + 1)
            if len(text) > MAX_REQUEST_BYTES:
                raise PredictionError("REQUEST_TOO_LARGE", "预测请求不得超过 2 MB。")
            try:
                request = json.loads(text.decode("utf-8-sig")) if text.strip() else {}
            except (UnicodeDecodeError, json.JSONDecodeError) as error:
                raise PredictionError("INVALID_JSON", "请求必须是 UTF-8 JSON 对象。") from error
            response = predictor.predict(request)
        sys.stdout.write(json.dumps(response, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n")
        return 0
    except Exception as error:
        code = getattr(error, "code", "PREDICTION_FAILED")
        message = str(error) if isinstance(error, (PredictionError, FileNotFoundError)) else "本地推理失败，请检查 Python 环境及模型资源。"
        print("DeST-Former inference error: " + str(error), file=sys.stderr)
        sys.stdout.write(json.dumps({"available": False, "error": {"code": code, "message": message}, "message": message}, ensure_ascii=False) + "\n")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
