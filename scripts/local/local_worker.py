#!/usr/bin/env python3
"""JSON-lines worker for CyanTrans's local/offline translation mode.

Protocol
--------
Requests (one JSON object per stdin line)::

    {"id": "3", "command": "translate", "params": {"from": "en", "to": "zh", "text": "Hello"}}

Responses are written to stdout, one JSON object per line::

    {"type": "result", "id": "3", "ok": true, "result": {...}}
    {"type": "result", "id": "3", "ok": false, "error": {"code": "...", "message": "..."}}
    {"type": "progress", "id": "3", "command": "download_pack", "phase": "downloading",
     "bytes": 1048576, "total": 10485760, "percent": 10.0}

Only stdout is protocol data; diagnostics go to stderr. Commands are handled
sequentially, so a long pack download blocks other requests on this worker. The
Node side uses a separate short-lived worker for pack management and therefore
never blocks live transcription.
"""

from __future__ import annotations

import importlib.util
import json
import os
import signal
import sys
import time
import traceback
from typing import Any, Optional

PROTOCOL_VERSION = 1

# Support both `python scripts/local/local_worker.py` and
# `python -m scripts.local.local_worker` without requiring a package install.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

# Configure local HOME/XDG/temp paths before importing ASR.
import worker_paths  # noqa: E402

WORKER_PATHS = worker_paths.configure_environment()

import local_asr  # noqa: E402
from worker_errors import WorkerError  # noqa: E402


def _write(payload: dict[str, Any]) -> None:
    sys.stdout.write(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))
    sys.stdout.write("\n")
    sys.stdout.flush()


def _emit_ready() -> None:
    _write(
        {
            "type": "ready",
            "protocol": PROTOCOL_VERSION,
            "python": sys.version.split()[0],
            "pid": os.getpid(),
            "paths": WORKER_PATHS,
            "whisperInstalled": local_asr.whisper_installed(),
            "supportedLanguages": worker_paths.SUPPORTED_LANGUAGES,
            "whisperModels": worker_paths.WHISPER_MODELS,
            "defaultModel": worker_paths.DEFAULT_MODEL,
        }
    )


class ProgressReporter:
    """Throttle download progress so stdout is not flooded."""

    def __init__(self, request_id: Any, command: str, minimum_interval: float = 0.1):
        self.request_id = request_id
        self.command = command
        self.minimum_interval = minimum_interval
        self._last_emit = 0.0
        self._last_phase: Optional[str] = None

    def __call__(self, payload: dict[str, Any]) -> None:
        phase = str(payload.get("phase") or "progress")
        now = time.monotonic()
        if (
            phase == "downloading"
            and phase == self._last_phase
            and now - self._last_emit < self.minimum_interval
            and payload.get("bytes") != payload.get("total")
        ):
            return
        self._last_emit = now
        self._last_phase = phase

        written = payload.get("bytes")
        total = payload.get("total")
        percent = None
        if isinstance(total, (int, float)) and total > 0 and isinstance(written, (int, float)):
            percent = round(min(100.0, (float(written) / float(total)) * 100.0), 1)
        message = {
            "type": "progress",
            "id": self.request_id,
            "command": self.command,
            "phase": phase,
            "bytes": int(written or 0),
            "total": int(total) if isinstance(total, (int, float)) and total > 0 else None,
            "percent": percent,
        }
        for key in ("from", "to"):
            if payload.get(key):
                message[key] = payload[key]
        _write(message)


def _retryable(code: str) -> bool:
    return code not in {
        "unsupported_language",
        "unsupported_model",
        "invalid_language_pair",
        "text_too_long",
        "invalid_text",
        "unknown_command",
        "invalid_request",
    }


def _handle(command: str, params: dict[str, Any], request_id: Any) -> Any:
    if command == "ping":
        return {"pong": True, "protocol": PROTOCOL_VERSION, "time": time.time()}

    if command in ("asr_status", "packs_status", "runtime_status"):
        model = local_asr.model_path(params.get("model") or worker_paths.DEFAULT_MODEL)
        return {
            "available": True,
            "whisper": {
                "installed": local_asr.whisper_installed(),
                "model": params.get("model") or worker_paths.DEFAULT_MODEL,
                "modelPresent": model.exists(),
                "modelPath": str(model),
                "modelsDir": str(worker_paths.ensure_directories()["modelsDir"]),
            },
            "paths": WORKER_PATHS,
        }

    if command == "warmup_asr":
        # First visible stage of local startup. Loading Whisper can take
        # several seconds on CPU; the JS provider reports this stage to the UI.
        local_asr.load_model(params.get("model"))
        return {"warm": True, "stage": "asr", "model": params.get("model")}

    if command == "warmup":
        local_asr.load_model(params.get("model"))
        return {"warm": True, "model": params.get("model")}

    if command == "transcribe":
        started = time.monotonic()
        asr = local_asr.transcribe(
            params.get("pcmBase64"),
            model=params.get("model"),
            from_code=params.get("from"),
            sample_rate=int(params.get("sampleRate") or 24000),
        )
        return {
            "source": asr.get("text", ""),
            "empty": bool(asr.get("empty")),
            "language": asr.get("language"),
            "durationMs": asr.get("durationMs", 0),
            "asrMs": asr.get("asrMs"),
            "totalMs": int((time.monotonic() - started) * 1000),
        }

    raise WorkerError(
        "unknown_command",
        f"未知的本地 worker 命令：{command}",
        {"command": command},
    )


def _handle_line(line: str) -> bool:
    """Handle one request line. Returns False when the worker should exit."""

    line = line.strip()
    if not line:
        return True

    request_id: Any = None
    try:
        request = json.loads(line)
        if not isinstance(request, dict):
            raise ValueError("request root is not an object")
        request_id = request.get("id")
        command = str(request.get("command") or "").strip()
        params = request.get("params")
        if not isinstance(params, dict):
            params = {}

        # Accept both the nested {"params": {...}} form used by Node and a flat
        # {"command": "...", "from": ...} form for manual/scripted use.
        aliases = {
            "from_code": "from",
            "to_code": "to",
            "from_language": "from",
            "to_language": "to",
            "pcm_base64": "pcmBase64",
            "sample_rate": "sampleRate",
        }
        for key, value in request.items():
            if key in ("id", "command", "params"):
                continue
            canonical = aliases.get(key, key)
            params.setdefault(canonical, value)
        for alias, canonical in aliases.items():
            if alias in params and canonical not in params:
                params[canonical] = params[alias]

        if not command:
            raise WorkerError("invalid_request", "请求缺少 command 字段。")

        if command == "shutdown":
            _write({"type": "result", "id": request_id, "ok": True, "result": {"bye": True}})
            return False

        result = _handle(command, params, request_id)
        _write({"type": "result", "id": request_id, "ok": True, "result": result})
        return True
    except WorkerError as error:
        _write(
            {
                "type": "result",
                "id": request_id,
                "ok": False,
                "error": {
                    **error.to_payload(),
                    "retryable": _retryable(error.code),
                },
            }
        )
        return True
    except Exception as error:  # pragma: no cover - unexpected bugs
        if os.environ.get("FUYI_LOCAL_DEBUG") == "1":
            traceback.print_exc(file=sys.stderr)
        _write(
            {
                "type": "result",
                "id": request_id,
                "ok": False,
                "error": {
                    "code": "internal_error",
                    "message": f"本地 worker 内部错误：{error}",
                    "details": {"type": type(error).__name__},
                    "retryable": True,
                },
            }
        )
        return True


def main() -> int:
    try:
        sys.stdin.reconfigure(encoding="utf-8", errors="replace")
        sys.stdout.reconfigure(encoding="utf-8", newline="\n")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):  # pragma: no cover - very old Python
        pass

    def _terminate(_signum, _frame):  # pragma: no cover - signal timing
        raise SystemExit(0)

    for name in ("SIGTERM", "SIGINT"):
        if hasattr(signal, name):
            try:
                signal.signal(getattr(signal, name), _terminate)
            except (ValueError, OSError):  # pragma: no cover - non-main thread
                pass

    _emit_ready()

    for line in sys.stdin:
        if not _handle_line(line):
            break
    return 0


if __name__ == "__main__":
    sys.exit(main())
