#!/bin/sh
# Compile the real hooks module; the probe supplies a small engine adapter and uses real temp files.
# This checks activation ownership, not the native host's window/reload lifecycle.
set -eu
cd "$(dirname "$0")/.."
probe=$(mktemp -d /tmp/message-times-writers.XXXXXX)
trap 'rm -rf "$probe"' EXIT HUP INT TERM
# The same declarations and compiler tests/typecheck.sh finds.
types="${CC_TYPES:-}"
[ -n "$types" ] || { [ -f .claude-plugin/types/claude-code/index.d.ts ] && types=.claude-plugin/types/claude-code/index.d.ts; }
[ -n "$types" ] || types=/nightlab/tools/cc-types/current/claude-code.d.ts
[ -f "$types" ] || { echo "writers probe: FAIL, no engine types at $types (set CC_TYPES)"; exit 1; }
compiler=${TSC:-}
[ -n "$compiler" ] || compiler=/nightlab/tools/node_modules/.bin/tsc
[ -x "$compiler" ] || compiler="$(command -v tsc || true)"
[ -n "$compiler" ] || { echo 'writers probe: FAIL, no tsc (npm install typescript, or set TSC)'; exit 1; }
extra=''
major=$("$compiler" --version | sed -n 's/^Version \([0-9]*\).*/\1/p')
if [ -f tsconfig.json ] && [ "${major:-0}" -ge 6 ]; then extra='--ignoreConfig'; fi
"$compiler" $extra --rootDir . --outDir "$probe" --target es2023 --lib es2023 --module esnext \
  --moduleResolution bundler --strict --noUncheckedIndexedAccess --skipLibCheck \
  --jsx react --jsxFactory h --jsxFragmentFactory Fragment \
  "$types" hooks/register.tsx hooks/notes.tsx types/index.d.ts
mkdir -p "$probe/node_modules/claude-code"
printf '%s\n' '{"type":"module"}' > "$probe/package.json"
printf '%s\n' '{"type":"module","exports":"./index.js"}' > "$probe/node_modules/claude-code/package.json"
cat > "$probe/node_modules/claude-code/index.js" <<'JS'
// Only the state primitives are adapted. Persistence runs the compiled production code.
export const atom = (name, initial) => ({ key: name.key, initial })
export const read = async ($, a) => $.state.get(a.key) ?? a.initial
export const update = async ($, a, f) => $.state.set(a.key, f(await read($, a)))
JS
# The hooks use extensionless relative imports, as required by their native loader.
# Add .js in this temporary Node copy; no product source is changed.
python3 -I - "$probe/hooks/register.js" <<'PY'
from pathlib import Path
import sys
p = Path(sys.argv[1])
s = p.read_text(encoding='utf-8')
assert "from './notes'" in s
p.write_text(s.replace("from './notes'", "from './notes.js'"), encoding='utf-8')
PY
node tests/writers-probe.mjs "$probe"
