#!/bin/sh
# Checks the expected results in vectors/authz/{decide,plan,merge}.json with authz-oracle.rego
# and the real OPA (in Docker). It exits 1 when a case does not agree.
set -eu
spec="$(cd "$(dirname "$0")/.." && pwd)"
input="$(mktemp)"
trap 'rm -f "$input"' EXIT
python3 - "$spec" > "$input" <<'PY'
import json, sys
spec = sys.argv[1]
docs = {n: json.load(open(f"{spec}/vectors/authz/{n}.json")) for n in ("decide", "plan", "merge")}
json.dump(docs, sys.stdout)
PY
result="$(docker run --rm -i -v "$spec/tools:/oracle:ro" openpolicyagent/opa:1.23.0 \
  eval --format raw --stdin-input --data /oracle/authz-oracle.rego 'data.benchdog.oracle.result' < "$input")"
echo "$result"
echo "$result" | python3 -c 'import json,sys; r=json.load(sys.stdin); sys.exit(1 if any(v["failures"] for v in r.values()) else 0)'
