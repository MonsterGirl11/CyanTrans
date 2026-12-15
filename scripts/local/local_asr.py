"""Lazy Whisper ASR for the offline worker.

Whisper is optional: importing this module never imports ``whisper`` or
``torch``. The model checkpoint is loaded from the workspace model directory by
absolute path, which prevents Whisper's loader from downloading a replacement
file when the checkpoint name is one of its built-in model names.
"""

from __future__ import annotations

import base64
import binascii
import importlib.util
import time
from pathlib import Path
from typing import Any, Optional

import worker_paths
from worker_errors import WorkerError

MAX_PCM_BYTES = 8 * 1024 * 1024  # ~87 seconds of 24 kHz mono PCM16
TARGET_SAMPLE_RATE = 16000
MIN_AUDIO_SECONDS = 0.2

_MODEL_CACHE: dict[str, Any] = {}

# Whisper knows "zh" but not Qwen' "zt" (Traditional Chinese).
WHISPER_LANGUAGE = {
    "auto": None,
    "zh": "zh",
    "zt": "zh",
    "en": "en",
    "ja": "ja",
    "fr": "fr",
    "de": "de",
    "la": "la",
    "ru": "ru",
    "ko": "ko",
}


def whisper_installed() -> bool:
    return importlib.util.find_spec("whisper") is not None


def model_path(model: str) -> Path:
    paths = worker_paths.ensure_directories()
    return worker_paths.whisper_model_path(model, paths)


def _validate_model(model: Any) -> str:
    model = str(model or worker_paths.DEFAULT_MODEL).strip()
    if model not in worker_paths.WHISPER_MODELS:
        raise WorkerError(
            "unsupported_model",
            f"不支持的 Whisper 模型：{model}。",
            {"supported": worker_paths.WHISPER_MODELS},
        )
    return model


def decode_pcm(pcm_base64: Any) -> bytes:
    if not isinstance(pcm_base64, str) or not pcm_base64:
        raise WorkerError("invalid_audio", "音频数据为空。")
    if len(pcm_base64) > MAX_PCM_BYTES * 2:
        raise WorkerError(
            "audio_too_large",
            "音频片段过大，已拒绝本地识别。",
            {"limitBytes": MAX_PCM_BYTES},
        )
    try:
        raw = base64.b64decode(pcm_base64.encode("ascii"), validate=True)
    except (binascii.Error, ValueError, UnicodeEncodeError) as error:
        raise WorkerError("invalid_audio", f"音频 base64 解码失败：{error}") from error
    if len(raw) % 2:
        # Tolerate a dangling byte from an interrupted capture frame.
        raw = raw[:-1]
    if len(raw) > MAX_PCM_BYTES:
        raise WorkerError(
            "audio_too_large",
            "音频片段过大，已拒绝本地识别。",
            {"bytes": len(raw), "limitBytes": MAX_PCM_BYTES},
        )
    return raw


def pcm_to_float32(raw: bytes, sample_rate: int = 24000) -> "Any":
    """Convert little-endian PCM16 to float32 mono at Whisper's 16 kHz rate."""

    try:
        import numpy as np
    except ImportError as error:  # pragma: no cover - numpy is a hard dependency
        raise WorkerError("numpy_missing", "未安装 numpy，无法进行本地语音识别。") from error

    if sample_rate not in (16000, 24000):
        raise WorkerError(
            "unsupported_sample_rate",
            f"不支持的采样率：{sample_rate}（仅支持 16000/24000）。",
        )

    samples = np.frombuffer(raw, dtype="<i2")
    if samples.size == 0:
        return np.zeros(0, dtype=np.float32)
    audio = samples.astype(np.float32) / 32768.0

    if sample_rate != TARGET_SAMPLE_RATE:
        duration = audio.size / float(sample_rate)
        target_length = max(1, int(round(duration * TARGET_SAMPLE_RATE)))
        if target_length != audio.size:
            source_index = np.arange(audio.size, dtype=np.float64)
            target_index = np.linspace(0.0, audio.size - 1, target_length, dtype=np.float64)
            audio = np.interp(target_index, source_index, audio).astype(np.float32)

    return audio


def _check_availability(model: str) -> Path:
    """Validate the optional runtime and workspace checkpoint without loading."""

    if not whisper_installed():
        raise WorkerError(
            "whisper_not_installed",
            "离线语音识别组件尚未就绪。"
            "请打开青译设置准备本地模型。",
        )
    path = model_path(model)
    if not path.is_file():
        raise WorkerError(
            "whisper_model_missing",
            f"未找到 Whisper 模型 {model}.pt。请把模型文件放到 {path.parent}，"
            "或重新运行安装脚本。",
            {"model": model, "modelPath": str(path), "modelsDir": str(path.parent)},
        )
    return path


def _load_whisper_module():
    if not whisper_installed():
        raise WorkerError(
            "whisper_not_installed",
            "离线语音识别组件尚未就绪。"
            "请打开青译设置准备本地模型。",
        )
    try:
        import whisper  # type: ignore
    except Exception as error:  # pragma: no cover - environment specific
        raise WorkerError(
            "whisper_import_failed",
            f"openai-whisper 无法加载：{error}",
        ) from error
    return whisper


def load_model(model: str) -> Any:
    model = _validate_model(model)
    path = _check_availability(model)

    cache_key = str(path.resolve())
    cached = _MODEL_CACHE.get(cache_key)
    if cached is not None:
        return cached

    whisper = _load_whisper_module()
    try:
        # Passing the checkpoint path (not the model name) guarantees Whisper
        # never tries to download a model from the network.
        loaded = whisper.load_model(str(path), device="cpu")
    except Exception as error:
        raise WorkerError(
            "whisper_load_failed",
            f"Whisper 模型 {model} 加载失败：{error}",
            {"model": model, "modelPath": str(path)},
        ) from error
    _MODEL_CACHE[cache_key] = loaded
    return loaded


def transcribe(
    pcm_base64: Any,
    model: Any = None,
    from_code: Any = "auto",
    sample_rate: int = 24000,
) -> dict[str, Any]:
    started = time.monotonic()
    model_name = _validate_model(model)
    # Report missing runtime/model even for a too-short silent segment; this
    # keeps setup errors actionable for direct worker callers.
    _check_availability(model_name)
    from_code = str(from_code or "").strip().lower()
    if from_code not in WHISPER_LANGUAGE:
        raise WorkerError(
            "unsupported_language",
            f"Whisper 不支持语言代码 {from_code or '(空)'}。",
            {"supported": sorted(WHISPER_LANGUAGE)},
        )

    raw = decode_pcm(pcm_base64)
    if len(raw) < int(MIN_AUDIO_SECONDS * sample_rate) * 2:
        return {
            "text": "",
            "language": WHISPER_LANGUAGE[from_code] or "auto",
            "durationMs": 0,
            "empty": True,
        }

    audio = pcm_to_float32(raw, sample_rate)
    if audio.size == 0 or not float(abs(audio).max()):
        return {
            "text": "",
            "language": WHISPER_LANGUAGE[from_code] or "auto",
            "durationMs": int((audio.size / TARGET_SAMPLE_RATE) * 1000),
            "empty": True,
        }

    loaded = load_model(model_name)
    try:
        result = loaded.transcribe(
            audio,
            language=WHISPER_LANGUAGE[from_code],
            fp16=False,
            verbose=None,
            condition_on_previous_text=False,
            temperature=0.0,
        )
    except Exception as error:
        raise WorkerError(
            "asr_failed",
            f"本地语音识别失败：{error}",
            {"model": model_name},
        ) from error

    text = str(result.get("text") or "").strip()
    return {
        "text": text,
        "language": result.get("language") or WHISPER_LANGUAGE[from_code] or "auto",
        "durationMs": int((audio.size / TARGET_SAMPLE_RATE) * 1000),
        "asrMs": int((time.monotonic() - started) * 1000),
        "empty": not bool(text),
    }


def transcribe_to_text(
    pcm_base64: Any,
    model: Any = None,
    from_code: Any = "en",
    sample_rate: int = 24000,
) -> dict[str, Any]:
    """Compatibility alias used by the worker protocol."""

    return transcribe(
        pcm_base64,
        model=model,
        from_code=from_code,
        sample_rate=sample_rate,
    )
