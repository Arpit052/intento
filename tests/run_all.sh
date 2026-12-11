#!/usr/bin/env bash
# Runs every end-to-end test against the extension in this repository, in a real (headless) Chrome.
# Needs: Python 3, `pip install playwright`, and Chrome or Chromium. Set CHROME=/path/to/chrome if it isn't /usr/bin/google-chrome.
set -u
cd "$(dirname "$0")/.."
EXT="$(pwd)"
OUT="$(mktemp -d)"
failed=0
for t in tests/test_*.py; do
  echo "== $t"
  out="$(python3 "$t" "$EXT" "$OUT" 2>&1)"
  echo "$out" | grep -E '^(PASS|FAIL)'
  if echo "$out" | grep -qE '^FAIL|Traceback'; then failed=1; echo "$out" | grep -A5 Traceback; fi
done
echo
if [ "$failed" = 0 ]; then echo "All tests passed. Screenshots from the run: $OUT"; else echo "Some tests failed."; exit 1; fi
