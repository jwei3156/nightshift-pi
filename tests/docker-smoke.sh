#!/bin/sh
# No API calls or access to application data are required for this test.
set -eu
docker run --rm -i --pull=never --network=none --init --read-only \
    --memory=960m --cpus=1.25 --pids-limit=180 --shm-size=128m \
    --tmpfs=/tmp:rw,nosuid,nodev,size=256m,mode=1777 \
    --user=999:988 --cap-drop=ALL --security-opt=no-new-privileges \
    -e HOME=/tmp -w /tmp --entrypoint=/bin/sh nightshift-agent -es <<'TEST'
pi --version
cat > test_orders.py <<'PY'
import pandas as pd
from openpyxl import load_workbook

def test_excel():
    df = pd.DataFrame({"品类": ["苹果", "香蕉", "苹果"], "金额": [13, 9, 24]})
    df.to_excel("input.xlsx", index=False)
    total = pd.read_excel("input.xlsx").groupby("品类", sort=False).sum()
    total.to_excel("summary.xlsx")
    rows = list(load_workbook("summary.xlsx", read_only=True).active.values)
    assert rows == [("品类", "金额"), ("苹果", 37), ("香蕉", 9)]
PY
python3 -m pytest -q test_orders.py
node <<'JS'
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  try {
    const page = await b.newPage();
    await page.setContent('<button onclick="this.textContent=123">测试</button>');
    await page.click("button");
    require("node:assert/strict").equal(await page.textContent("button"), "123");
    console.log("Chromium click passed");
  } finally {
    await b.close();
  }
})().catch(err => { console.error(err); process.exitCode=1 });
JS
TEST
