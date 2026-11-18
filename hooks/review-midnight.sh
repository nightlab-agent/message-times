#!/bin/sh
# Reproduce the midnight/cache boundary without waiting for a real midnight.
# Product files stay untouched; the instrumentation changes only the clock source.
set -eu
cd "$(dirname "$0")/.."
probe=$(mktemp -d /tmp/message-times-midnight.XXXXXX)
trap 'rm -rf "$probe"' EXIT HUP INT TERM
mkdir -p "$probe/hooks" "$probe/.claude-plugin" "$probe/types"
cp .claude-plugin/plugin.json "$probe/.claude-plugin/"
cp hooks/hooks.json hooks/notes.tsx "$probe/hooks/"
cp types/index.d.ts "$probe/types/"
cp hooks/review-midnight.fixture.tsx "$probe/hooks/register.test.tsx"
python3 -I - "$probe" <<'PY'
from pathlib import Path
import sys

source = Path('hooks/register.tsx').read_text(encoding='utf-8')
old = 'const now = new Date()'
assert source.count(old) == 1, 'Review the clock instrumentation against changed source'
source = source.replace(old, 'const now = new Date(await $.clock.now())')
(Path(sys.argv[1]) / 'hooks/register.tsx').write_text(source, encoding='utf-8')
PY
claude plugin test "$probe"
