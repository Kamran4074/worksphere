"""Command line interface.

    worksphere-reports process exports/activity.jsonl --out reports --as-of 2026-12-06
    worksphere-reports generate samples/big.jsonl --events 1000000 --tasks 5000

Exit codes: 0 = success, 1 = invalid data in --strict mode, 2 = cannot process the input (usage/file error).
Errors are printed as one readable line, never a stack trace.
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import date

from .generate import write_events
from .readers import InputError
from .report import StrictModeError, process_file


def _date(value: str) -> date:
    try:
        return date.fromisoformat(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"invalid date '{value}', expected YYYY-MM-DD") from exc


def _positive(value: str) -> int:
    if not value.isdigit() or int(value) < 1:
        raise argparse.ArgumentTypeError(f"expected a positive integer, got '{value}'")
    return int(value)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="worksphere-reports", description="WorkSphere activity export reports")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("process", help="process an export and write reports")
    p.add_argument("input", help="export file (.csv or .jsonl)")
    p.add_argument("--out", default="reports", help="output folder (default: reports)")
    p.add_argument("--as-of", type=_date, default=date.today(), help="date for overdue calculation (default: today)")
    p.add_argument("--organization", help="only include this organization's events")
    p.add_argument("--format", choices=["csv", "json", "both"], default="both")
    p.add_argument("--strict", action="store_true", help="stop at the first invalid row")

    g = sub.add_parser("generate", help="write a synthetic export file")
    g.add_argument("output", help="file to create (.csv or .jsonl)")
    g.add_argument("--events", type=_positive, default=1000)
    g.add_argument("--tasks", type=_positive, default=100)
    g.add_argument("--seed", type=int, default=42)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        if args.command == "generate":
            path = write_events(args.output, args.events, args.tasks, args.seed)
            print(f"wrote {args.events} events to {path}")
            return 0

        formats = ("csv", "json") if args.format == "both" else (args.format,)
        summary = process_file(args.input, args.out, args.as_of, args.organization, formats, args.strict)
    except StrictModeError as exc:
        print(f"error: invalid row ({exc}); no reports written", file=sys.stderr)
        return 1
    except (InputError, OSError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    print(json.dumps({k: v for k, v in summary.items() if k != "error_samples"}, indent=2))
    if summary["invalid_rows"]:
        print(f"warning: {summary['invalid_rows']} invalid rows skipped, see {args.out}/errors.csv", file=sys.stderr)
    return 0


if __name__ == "__main__":  # pragma: no cover
    sys.exit(main())
