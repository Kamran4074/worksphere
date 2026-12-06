"""Streaming readers for CSV and JSON Lines exports.

Everything here is a generator: one row is read, validated and handed on before the next one is
read, so memory use does not grow with the size of the file.
"""

from __future__ import annotations

import csv
import json
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from pathlib import Path

from pydantic import ValidationError

from .models import ActivityEvent


class InputError(Exception):
    """The input cannot be processed at all (missing file, unsupported format, bad header)."""


@dataclass(frozen=True)
class RowError:
    """A single invalid row. Holds the line number and messages, never the raw row (it may be large)."""

    line: int
    message: str


REQUIRED_COLUMNS = {"event_id", "organization_id", "project_id", "task_id", "action", "occurred_at"}


def detect_format(path: Path) -> str:
    suffix = path.suffix.lower()
    if suffix == ".csv":
        return "csv"
    if suffix in (".jsonl", ".ndjson"):
        return "jsonl"
    raise InputError(f"unsupported file type '{suffix or path.name}': use .csv or .jsonl")


def _csv_rows(path: Path) -> Iterator[tuple[int, object]]:
    with path.open(newline="", encoding="utf-8") as file:
        reader = csv.DictReader(file)
        missing = REQUIRED_COLUMNS - set(reader.fieldnames or [])
        if missing:
            raise InputError(f"CSV header is missing columns: {', '.join(sorted(missing))}")
        for row in reader:
            # reader.line_num is the physical line, so the number matches what an editor shows.
            yield reader.line_num, row


def _jsonl_rows(path: Path) -> Iterator[tuple[int, object]]:
    with path.open(encoding="utf-8") as file:
        for line_no, line in enumerate(file, start=1):
            if not line.strip():
                continue  # tolerate blank lines
            try:
                yield line_no, json.loads(line)
            except json.JSONDecodeError as exc:
                yield line_no, exc  # reported as an invalid row, not a crash


def _describe(exc: ValidationError) -> str:
    parts = []
    for err in exc.errors():
        field = ".".join(str(p) for p in err["loc"]) or "row"
        parts.append(f"{field}: {err['msg']}")
    return "; ".join(parts)


def read_events(
    path: str | Path,
    on_error: Callable[[RowError], None] | None = None,
) -> Iterator[ActivityEvent]:
    """Yield valid events from a CSV or JSONL file.

    Invalid rows are skipped and passed to ``on_error`` (if given). To stop at the first bad row,
    raise from ``on_error``.
    """
    path = Path(path)
    if not path.is_file():
        raise InputError(f"input file not found: {path}")
    rows = _csv_rows(path) if detect_format(path) == "csv" else _jsonl_rows(path)

    try:
        for line_no, raw in rows:
            if isinstance(raw, Exception):
                error = RowError(line_no, f"invalid JSON: {raw.msg}")
            elif not isinstance(raw, dict):
                error = RowError(line_no, "row must be a JSON object")
            else:
                try:
                    yield ActivityEvent.model_validate(raw)
                    continue
                except ValidationError as exc:
                    error = RowError(line_no, _describe(exc))
            if on_error:
                on_error(error)
    except UnicodeDecodeError as exc:
        raise InputError("file is not valid UTF-8 text") from exc
