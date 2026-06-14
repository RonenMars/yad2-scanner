# JSON Structured Logging — Implementation Guide

## Goal

Replace the current plain-text log formatter with JSON output so every log line
is machine-parseable and can be streamed to Datadog, Grafana Loki, or any other
log aggregator that consumes JSON.

## Current state

`scan.py` → `setup_logging()` uses `logging.Formatter` which produces lines like:

```
2026-06-14 18:50:21 INFO    yad2.scraper: page 1: 11 cards (11 new)
```

The file handler writes to `scan.log` (daily rotation, 6 days retention).
The console handler writes INFO+ to stdout.
All `yad2.*` child loggers propagate to the root `yad2` logger.

## What to implement

### 1. Install `python-json-logger`

```
pip install python-json-logger
```

Add to `requirements.txt` (pinned, e.g. `python-json-logger==2.0.7`).

### 2. Replace the formatter in `setup_logging()` in `scan.py`

Import at the top of `scan.py`:

```python
from pythonjsonlogger import jsonlogger
```

Replace the `fmt = logging.Formatter(...)` block and both handler setups with:

```python
def setup_logging() -> None:
    # JSON formatter — every field is a top-level key in the JSON object.
    # `timestamp` instead of `asctime` so Datadog/Loki auto-detect the time field.
    json_fmt = jsonlogger.JsonFormatter(
        fmt="%(timestamp)s %(levelname)s %(name)s %(message)s",
        rename_fields={"levelname": "level", "name": "logger"},
        timestamp=True,
    )

    # Plain formatter for the console — JSON is unreadable for humans.
    plain_fmt = logging.Formatter(
        "%(asctime)s %(levelname)-7s %(name)s: %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )

    fh = logging.handlers.TimedRotatingFileHandler(
        LOG_PATH, when="midnight", backupCount=6, encoding="utf-8")
    fh.setLevel(logging.DEBUG)
    fh.setFormatter(json_fmt)   # <-- JSON to file

    sh = logging.StreamHandler(sys.stdout)
    sh.setLevel(logging.INFO)
    sh.setFormatter(plain_fmt)  # <-- plain text to console
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:  # noqa: BLE001
        pass

    root = logging.getLogger("yad2")
    root.setLevel(logging.DEBUG)
    root.handlers.clear()
    root.addHandler(fh)
    root.addHandler(sh)
    root.propagate = False

    for child in ("yad2.scraper", "yad2.db", "yad2.notifier", "yad2.sheets",
                  "yad2.summarizer", "yad2.remind", "yad2.gauth", "yad2.bot",
                  "yad2.api"):
        lg = logging.getLogger(child)
        lg.setLevel(logging.DEBUG)
        lg.handlers.clear()
        lg.propagate = True
```

### 3. Add a `run_id` to every log line

Each scan run should emit a shared `run_id` so you can filter all lines from a
single execution in Datadog/Loki. Do this with a `logging.Filter`:

```python
import uuid

class _RunContext(logging.Filter):
    """Injects run_id and app name into every log record."""
    def __init__(self):
        super().__init__()
        self.run_id = str(uuid.uuid4())[:8]

    def filter(self, record):
        record.run_id = self.run_id
        record.app = "yad2-scanner"
        return True
```

Add the filter to the file handler inside `setup_logging()`:

```python
_ctx = _RunContext()
fh.addFilter(_ctx)
```

Add `run_id` and `app` to the JSON formatter's `fmt` string:

```python
json_fmt = jsonlogger.JsonFormatter(
    fmt="%(timestamp)s %(levelname)s %(name)s %(message)s %(run_id)s %(app)s",
    rename_fields={"levelname": "level", "name": "logger"},
    timestamp=True,
)
```

### 4. Resulting log line shape

```json
{
  "timestamp": "2026-06-14T18:50:21.123456Z",
  "level": "INFO",
  "logger": "yad2.scraper",
  "message": "page 1: 11 cards (11 new)",
  "run_id": "a3f9c812",
  "app": "yad2-scanner"
}
```

Extra kwargs passed to `log.debug("...", extra={...})` appear as top-level keys,
which is useful for structured fields on existing log calls:

```python
log.info("detail scraped", extra={"listing_id": lid, "features": features, "elapsed": 3.2})
```

becomes:

```json
{
  "timestamp": "...",
  "level": "INFO",
  "logger": "yad2.scraper",
  "message": "detail scraped",
  "listing_id": "e4ivhevj",
  "features": ["מרפסת", "חניה"],
  "elapsed": 3.2,
  "run_id": "a3f9c812",
  "app": "yad2-scanner"
}
```

### 5. Shipping to Datadog

Install the Datadog Agent on this Windows machine and add to
`C:\ProgramData\Datadog\conf.d\yad2.d\conf.yaml`:

```yaml
logs:
  - type: file
    path: C:\Users\PC\Desktop\dev\yad2-scanner\scan.log
    service: yad2-scanner
    source: python
    log_processing_rules:
      - type: multi_line
        name: json_newline
        pattern: '^\{'   # each JSON object starts a new log entry
```

Datadog will auto-parse the JSON and index every key as a facet.

### 6. Shipping to Grafana Loki

If using Grafana Alloy or Promtail, add to the config:

```yaml
- job_name: yad2
  static_configs:
    - targets: [localhost]
      labels:
        app: yad2-scanner
        __path__: C:\Users\PC\Desktop\dev\yad2-scanner\scan.log
  pipeline_stages:
    - json:
        expressions:
          level: level
          logger: logger
          run_id: run_id
    - labels:
        level:
        logger:
        run_id:
    - timestamp:
        source: timestamp
        format: RFC3339Nano
```

## What NOT to change

- The console handler stays plain-text (do not apply `json_fmt` to `sh`).
- The `_trim_log_by_age` / `_prune_old_logs` functions parse the timestamp from
  the first 19 characters of each line — this breaks for JSON lines. Update the
  parser to use `json.loads(line)["timestamp"][:19]` instead of `line[:19]`.
- `bot.error.log` and `remind.error.log` are Task Scheduler stderr captures and
  are NOT affected (those processes don't call `setup_logging()`).
  Either update `bot.py` and `remind.py` to call a shared `setup_logging()`, or
  accept that only `scan.log` is JSON-structured.

## Verification

After the change, run:

```powershell
.venv\Scripts\python.exe scan.py --dry-run
```

Then inspect `scan.log` — every line should be valid JSON:

```powershell
Get-Content scan.log | ForEach-Object { $_ | ConvertFrom-Json } | Select-Object timestamp, level, logger, message | Format-Table
```
