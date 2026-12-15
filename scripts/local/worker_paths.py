"""Workspace-local paths and environment for the offline speech worker.

Only Whisper ASR runs in Python now. Translation is performed by the local
Qwen2.5 model in the Electron main process; no language packs are downloaded.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Dict

# Languages exposed by local ASR. Whisper knows zh but not zt; zt maps to zh.
SUPPORTED_LANGUAGES = [
    {"code": "zh", "label": "简体中文", "whisper": "zh"},
    {"code": "zt", "label": "繁體中文", "whisper": "zh"},
    {"code": "en", "label": "English", "whisper": "en"},
    {"code": "ja", "label": "日本語", "whisper": "ja"},
    {"code": "fr", "label": "Français", "whisper": "fr"},
    {"code": "de", "label": "Deutsch", "whisper": "de"},
    {"code": "la", "label": "Latina", "whisper": "la"},
    {"code": "ru", "label": "Русский", "whisper": "ru"},
    {"code": "ko", "label": "한국어", "whisper": "ko"},
]

SUPPORTED_LANGUAGE_CODES = {item["code"] for item in SUPPORTED_LANGUAGES}
LANGUAGE_LABELS = {item["code"]: item["label"] for item in SUPPORTED_LANGUAGES}
LANGUAGE_NAMES = {
    "zh": "Chinese",
    "zt": "Traditional Chinese",
    "en": "English",
    "ja": "Japanese",
    "fr": "French",
    "de": "German",
    "la": "Latin",
    "ru": "Russian",
    "ko": "Korean",
}

WHISPER_MODELS = [
    "tiny",
    "base",
    "small",
    "medium",
    "large",
    "tiny.en",
    "base.en",
    "small.en",
    "medium.en",
]

DEFAULT_MODEL = "tiny"


def repo_root() -> Path:
    """Return the ``fuyi`` repository root (scripts/local -> fuyi)."""

    return Path(__file__).resolve().parents[2]


def data_dir() -> Path:
    """Return the workspace-local data directory.

    ``FUYI_LOCAL_DATA_DIR`` allows tests and power users to relocate it. The
    default stays inside the repository.
    """

    configured = os.environ.get("FUYI_LOCAL_DATA_DIR")
    if configured:
        return Path(configured).expanduser().resolve()
    return repo_root() / "local-data"


def resolve_paths(base: Path | None = None) -> Dict[str, str]:
    """Build the full path map without touching the filesystem."""

    root = Path(base) if base is not None else data_dir()
    return {
        "dataDir": str(root),
        "modelsDir": str(root / "models" / "whisper"),
        "logsDir": str(root / "logs"),
        "localAppData": str(root / "cache"),
        "tmpDir": str(root / "tmp"),
    }


def ensure_directories(base: Path | None = None) -> Dict[str, str]:
    """Create every workspace-local directory and return the path map."""

    paths = resolve_paths(base)
    for key in (
        "dataDir",
        "modelsDir",
        "logsDir",
        "localAppData",
        "tmpDir",
    ):
        Path(paths[key]).mkdir(parents=True, exist_ok=True)
    return paths


def configure_environment(base: Path | None = None) -> Dict[str, str]:
    """Point Whisper and temporary caches at workspace-local directories."""

    paths = ensure_directories(base)

    # Keep any library that calls Path.home() inside the app data directory.
    os.environ["HOME"] = paths["dataDir"]
    os.environ["USERPROFILE"] = paths["dataDir"]
    os.environ["XDG_DATA_HOME"] = paths["dataDir"]
    os.environ["XDG_CONFIG_HOME"] = paths["dataDir"]
    os.environ["XDG_CACHE_HOME"] = paths["localAppData"]
    os.environ["LOCALAPPDATA"] = paths["localAppData"]
    os.environ["TEMP"] = paths["tmpDir"]
    os.environ["TMP"] = paths["tmpDir"]
    os.environ["TMPDIR"] = paths["tmpDir"]
    os.environ.setdefault("PYTHONIOENCODING", "utf-8")
    os.environ.setdefault("PYTHONUTF8", "1")


    return paths


def whisper_model_path(model: str, paths: Dict[str, str] | None = None) -> Path:
    paths = paths or resolve_paths()
    return Path(paths["modelsDir"]) / f"{model}.pt"


