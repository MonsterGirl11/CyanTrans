"""Structured, user-readable worker errors shared by all offline modules."""

from __future__ import annotations

from typing import Any, Optional


class WorkerError(Exception):
    """An error that can cross the JSON-lines protocol without a traceback.

    ``code`` is stable for the Node adapter; ``message`` is shown to the user in
    Chinese, matching the rest of the CyanTrans UI.
    """

    def __init__(
        self,
        code: str,
        message: str,
        details: Optional[dict[str, Any]] = None,
    ):
        super().__init__(message)
        self.code = code
        self.message = message
        self.details = details or {}

    def to_payload(self) -> dict[str, Any]:
        return {
            "code": self.code,
            "message": self.message,
            "details": self.details,
        }
