#!/usr/bin/env python3
"""Create the workspace-local Whisper data layout and report readiness.

This script never downloads model weights. Qwen2.5 is managed by the Electron
app in the current user's profile and is not bundled with the repository.
"""

from __future__ import annotations

import importlib.metadata
import importlib.util
import json
import sys

import worker_paths


def _version(package: str):
    try:
        return importlib.metadata.version(package)
    except importlib.metadata.PackageNotFoundError:
        return None


def main() -> int:
    paths = worker_paths.configure_environment()
    whisper_available = importlib.util.find_spec("whisper") is not None
    missing_models = [
        model
        for model in ("tiny", "base", "small")
        if not worker_paths.whisper_model_path(model, paths).is_file()
    ]
    report = {
        "dataDir": paths["dataDir"],
        "python": sys.version.split()[0],
        "whisper": {
            "installed": whisper_available,
            "version": _version("openai-whisper"),
            "modelsDir": paths["modelsDir"],
            "modelsPresent": [
                model
                for model in ("tiny", "base", "small", "medium", "large")
                if worker_paths.whisper_model_path(model, paths).is_file()
            ],
            "modelsMissing": missing_models,
        },
        "translation": {
            "engine": "Qwen2.5-1.5B-Instruct (Apache 2.0)",
            "managedBy": "Electron main process / user profile",
            "bundled": False,
        },
        "supportedLanguages": [item["code"] for item in worker_paths.SUPPORTED_LANGUAGES],
        "notes": [
            "Whisper 模型需要手动把 <model>.pt 放进 modelsDir；应用不会自动下载。",
            "Qwen2.5 由应用在首次使用时下载或从本地导入，不在安装包内。",
            "本脚本只检查环境，不执行任何模型推理。",
        ],
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
