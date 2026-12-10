#!/usr/bin/env bash

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

fail() {
  echo "$1"
  exit 1
}

if find tools -type d -name '__pycache__' | grep -q .; then
  fail "Repository hygiene check failed: remove committed __pycache__ directories under tools/."
fi

if rg -n '(innerHTML|outerHTML)\s*=|insertAdjacentHTML\s*\(' xsl >/dev/null; then
  fail "Repository hygiene check failed: innerHTML/outerHTML/insertAdjacentHTML is not allowed in xsl/."
fi

if rg -n 'target="_blank"' xsl/*.xsl | grep -v 'rel="noopener noreferrer"' >/dev/null; then
  fail "Repository hygiene check failed: target=_blank links must include rel=\"noopener noreferrer\"."
fi

if rg -n 'MIN_SERVICE_CONF\s*:' xsl/assets --glob '!config.js' >/dev/null; then
  fail "Repository hygiene check failed: MIN_SERVICE_CONF must only be defined in xsl/assets/config.js."
fi

if rg -n 'service/@conf\s*(&gt;|&lt;|=)|number\(service/@conf\)' xsl/*.xsl >/dev/null; then
  fail "Repository hygiene check failed: service confidence thresholds must live in xsl/assets/config.js, not XSL."
fi

if rg -n '<script[^>]+src=|<link[^>]+href=["'\'']https?:' xsl/*.xsl >/dev/null; then
  fail "Repository hygiene check failed: external runtime script/stylesheet URLs are not allowed in xsl/."
fi

echo "Repository rules validation passed"
