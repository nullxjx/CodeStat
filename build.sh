#!/bin/bash
set -eu
cd "$(dirname "$0")"
cargo test --locked
cargo build --locked --release --target wasm32-wasip2
mkdir -p dist
cp target/wasm32-wasip2/release/statistic_classic.wasm dist/plugin.wasm
python3 - <<'PY'
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
name = "local.statistic-classic-1.4.0.oiplugin"
with ZipFile(name,"w",ZIP_DEFLATED) as z:
    for path in ("plugin.toml","chart.svg","dist/plugin.wasm","web/index.html","web/table.css","web/table.js","web/trend.js","web/trend.css","LICENSE","NOTICE","README.md"):
        z.write(path)
print(Path(name).resolve())
PY
