#!/usr/bin/env python3
"""Compress the embedded #nmapData JSON payload in a generated NmapView HTML report.

Replaces <script id="nmapData" type="application/json">...</script> with a
gzip+base64 payload decoded natively in the browser via DecompressionStream.
"""

import argparse
import base64
import gzip
import json
import re
import sys
from pathlib import Path

DATA_TAG_RE = re.compile(
    r'(<script\s+id="nmapData"\s+type=")application/json(">)([\s\S]*?)(</script>)',
    re.IGNORECASE,
)


def compress_report_html(html: str) -> tuple[str, int, int]:
    match = DATA_TAG_RE.search(html)
    if not match:
        raise ValueError('Could not find <script id="nmapData" type="application/json"> in HTML.')

    raw_json = match.group(3)
    try:
        json.loads(raw_json)
    except json.JSONDecodeError as exc:
        raise ValueError(f"Embedded #nmapData payload is not valid JSON: {exc}") from exc

    raw_bytes = raw_json.encode("utf-8")
    compressed_b64 = base64.b64encode(gzip.compress(raw_bytes, compresslevel=9)).decode("ascii")
    replacement = f"{match.group(1)}application/gzip+base64{match.group(2)}{compressed_b64}{match.group(4)}"
    updated = html[: match.start()] + replacement + html[match.end() :]
    return updated, len(raw_bytes), len(compressed_b64)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Gzip-compress the embedded #nmapData JSON payload in a generated NmapView HTML report."
    )
    parser.add_argument("input_report", type=Path, help="Input NmapView HTML report")
    parser.add_argument("output_report", nargs="?", type=Path, help="Optional output path (defaults to in-place)")
    parser.add_argument("-o", "--output", dest="output_flag", type=Path, help="Optional output path")
    args = parser.parse_args(argv)

    src = args.input_report
    dst = args.output_flag or args.output_report or src
    html = src.read_text(encoding="utf-8")
    updated, before_len, after_len = compress_report_html(html)
    dst.write_text(updated, encoding="utf-8")
    ratio = (after_len / before_len * 100.0) if before_len else 0.0
    print(f"Compressed #nmapData: {before_len:,} -> {after_len:,} bytes ({ratio:.1f}%) -> {dst}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
