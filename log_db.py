"""log_db.py — NeonLogHandler: ships Python log records to the app_log table."""
from __future__ import annotations

import json
import logging
import threading
from datetime import datetime, timezone

_BATCH_SIZE = 50

_SKIP_FIELDS = frozenset((
    "msg", "args", "levelname", "levelno", "name", "pathname", "filename",
    "module", "exc_info", "exc_text", "stack_info", "lineno", "funcName",
    "created", "msecs", "relativeCreated", "thread", "threadName",
    "processName", "process", "message", "taskName",
))


def _to_row(r: logging.LogRecord) -> dict:
    payload: dict = {}
    for k, v in r.__dict__.items():
        if k in _SKIP_FIELDS:
            continue
        try:
            json.dumps(v)
            payload[k] = v
        except (TypeError, ValueError):
            payload[k] = str(v)
    return {
        "ts": datetime.fromtimestamp(r.created, tz=timezone.utc),
        "run_id": getattr(r, "run_id", None),
        "level": r.levelname,
        "logger": r.name,
        "message": r.getMessage(),
        "payload": payload,
    }


class NeonLogHandler(logging.Handler):
    def __init__(self, store, level: int = logging.INFO):
        super().__init__(level)
        self._store = store
        self._buf: list[logging.LogRecord] = []
        self._lock = threading.Lock()

    def emit(self, record: logging.LogRecord) -> None:
        with self._lock:
            self._buf.append(record)
            if len(self._buf) >= _BATCH_SIZE:
                self._flush_locked()

    def close(self) -> None:
        with self._lock:
            self._flush_locked()
        super().close()

    def _flush_locked(self) -> None:
        if not self._buf:
            return
        rows, self._buf = self._buf, []
        try:
            self._store.insert_log_batch([_to_row(r) for r in rows])
        except Exception as e:  # noqa: BLE001
            logging.getLogger("yad2.log_db").debug(
                "NeonLogHandler flush failed: %s", e)


def add_neon_log_handler(store) -> None:
    """Attach a NeonLogHandler to the yad2 root logger. Safe to call multiple times."""
    root = logging.getLogger("yad2")
    for h in root.handlers:
        if isinstance(h, NeonLogHandler):
            return  # already attached
    root.addHandler(NeonLogHandler(store, level=logging.ERROR))
