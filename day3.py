#!/usr/bin/env python3
# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""TDS Bootcamp Day 3 lab generator, practice page server, and checker.

Run from the folder that contains this script:
    uv run day3.py setup you@example.com
    uv run day3.py page
    uv run day3.py check <task> [args...]
"""

from __future__ import annotations

import argparse
import csv
import errno
import hashlib
import http.client
import json
import os
import random
import re
import shutil
import socket
import ssl
import subprocess
import sys
import time
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlencode, urlsplit

MARKER_NAME = ".tds_lab3_marker"
MARKER_TOOL = "tds-bootcamp-day3-lab"
MARKER_VERSION = 1

PRACTICE_ORIGIN = "http://127.0.0.1:5500"
LOCAL_HOSTS = frozenset({"127.0.0.1", "localhost"})
REDIRECT_STATUSES = frozenset({301, 302, 303, 307, 308})
MAX_RESPONSE_BYTES = 1024 * 1024  # 1 MiB
DEFAULT_TIMEOUT = 10.0
MIN_KEY_LEN = 20

CITIES = (
    "Pune", "Chennai", "Kochi", "Jaipur", "Indore", "Mysuru",
    "Bhopal", "Nagpur", "Surat", "Lucknow", "Coimbatore", "Nashik",
)

ITEMS = (
    "tea", "coffee", "sugar", "cups", "kettle", "flask",
    "biscuits", "honey", "cardamom", "ginger", "milk", "cocoa",
)

UNKNOWN_CITIES = ("Atlantis", "Narnia", "Xanadu", "ElDorado", "Blefuscu")

ERROR_TEMPLATES: dict[str, dict[str, Any]] = {
    "KeyError": {
        "path": "/stats",
        "frame": ('File "/app/main.py", line 54, in stats', "revenue += item_totals[row['item']]"),
        "detail": "'cardamom'",
    },
    "ZeroDivisionError": {
        "path": "/stats",
        "frame": ('File "/app/main.py", line 61, in stats', "avg_price = revenue / order_count"),
        "detail": "division by zero",
    },
    "sqlite3.OperationalError": {
        "path": "/orders/1042",
        "frame": ('File "/app/main.py", line 73, in one_order', "row = conn.execute('SELECT * FROM orders WHERE order_id = ?', (order_id,)).fetchone()"),
        "detail": "database is locked",
    },
    "ValueError": {
        "path": "/stats",
        "frame": ('File "/app/main.py", line 49, in stats', "qty = int(row['quantity'])"),
        "detail": "invalid literal for int() with base 10: ''",
    },
    "TypeError": {
        "path": "/admin/summary",
        "frame": ('File "/app/main.py", line 88, in summary', "total = sum(o['quantity'] * o['unit_price'] for o in orders)"),
        "detail": "can't multiply sequence by non-int of type 'str'",
    },
}

UNRELATED_ERRORS: tuple[tuple[str, str, str, str, str], ...] = (
    (
        "FileNotFoundError",
        "/export",
        'File "/app/main.py", line 102, in export_csv',
        "with open('reports/daily.csv', 'r', encoding='utf-8') as f:",
        "[Errno 2] No such file or directory: 'reports/daily.csv'",
    ),
    (
        "json.decoder.JSONDecodeError",
        "/webhook",
        'File "/app/main.py", line 118, in webhook',
        "payload = json.loads(raw_body)",
        "Expecting value: line 1 column 1 (char 0)",
    ),
    (
        "TimeoutError",
        "/notify",
        'File "/app/main.py", line 131, in notify',
        "resp = client.get('https://hooks.internal/ping', timeout=2.0)",
        "timed out",
    ),
    (
        "PermissionError",
        "/backup",
        'File "/app/main.py", line 145, in backup',
        "shutil.copy('orders.csv', '/var/backups/orders.csv')",
        "[Errno 13] Permission denied: '/var/backups/orders.csv'",
    ),
    (
        "LookupError",
        "/import",
        'File "/app/main.py", line 159, in import_batch',
        "text = raw.decode('utf-9')",
        "unknown encoding: utf-9",
    ),
)


@dataclass(frozen=True)
class LabSpec:
    seed: str
    orders: tuple[dict[str, Any], ...]
    spec_md: str
    app_log: str
    incident_first_rid: str
    incident_exc: str
    incident_count: int


def normalize_seed(raw: str) -> str:
    seed = raw.strip().lower()
    if not seed:
        raise ValueError("Seed cannot be empty. Pass your email address.")
    return seed


def seed_rng(seed: str, namespace: str) -> random.Random:
    digest = hashlib.sha256(f"{seed}::{namespace}".encode("utf-8")).digest()
    return random.Random(int.from_bytes(digest, "big"))


def lab_root() -> Path:
    return Path.cwd() / "lab3"


def read_marker(target: Path) -> dict[str, Any] | None:
    marker_path = target / MARKER_NAME
    if not marker_path.is_file() or marker_path.is_symlink():
        return None
    try:
        data = json.loads(marker_path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError):
        return None
    if (
        isinstance(data, dict)
        and data.get("tool") == MARKER_TOOL
        and data.get("version") == MARKER_VERSION
        and isinstance(data.get("seed"), str)
        and data["seed"].strip()
    ):
        return data
    return None


def write_marker(target: Path, seed: str) -> None:
    marker_path = target / MARKER_NAME
    payload = {
        "tool": MARKER_TOOL,
        "version": MARKER_VERSION,
        "seed": seed,
    }
    marker_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")


def require_lab_seed() -> tuple[Path, str]:
    target = lab_root()
    if not target.exists():
        raise RuntimeError(
            "No ./lab3 directory found here. Run 'uv run day3.py setup YOUR_EMAIL' first."
        )
    if target.is_symlink() or not target.is_dir():
        raise RuntimeError("./lab3 is not a regular lab directory created by day3.py.")
    marker = read_marker(target)
    if marker is None:
        raise RuntimeError(
            "./lab3 is missing its day3.py marker file. Run setup in a clean folder."
        )
    return target, normalize_seed(marker["seed"])


# ---------------------------------------------------------------------------
# Deterministic lab data generation
# ---------------------------------------------------------------------------

def _build_orders(seed: str) -> tuple[dict[str, Any], ...]:
    rng = seed_rng(seed, "orders")
    selected_cities = rng.sample(CITIES, 6)
    selected_items = rng.sample(ITEMS, 7)
    base_prices = {item: rng.randint(25, 420) for item in selected_items}
    start_date = date(2025, 1, 1)

    orders: list[dict[str, Any]] = []
    oid = rng.randint(1000, 1200)
    total_rows = 300

    for i in range(total_rows):
        oid += rng.choice((1, 1, 1, 2, 3))
        order_date = (start_date + timedelta(days=rng.randint(0, 299))).isoformat()
        # Guarantee every chosen city appears regularly.
        city = selected_cities[i % len(selected_cities)] if i < 60 else rng.choice(selected_cities)
        item = rng.choice(selected_items)
        # Spread quantities from 1 to 15 so min_quantity filters meaningfully.
        quantity = (i % 12) + 1 if i < 60 else rng.randint(1, 15)
        jitter = rng.choice((-10, 0, 0, 0, 10, 20))
        unit_price = max(10, base_prices[item] + jitter)
        orders.append({
            "order_id": oid,
            "date": order_date,
            "city": city,
            "item": item,
            "quantity": quantity,
            "unit_price": unit_price,
        })

    return tuple(orders)


def _format_ts(dt: datetime) -> str:
    ms = dt.microsecond // 1000
    return dt.strftime("%Y-%m-%d %H:%M:%S") + f",{ms:03d}"


def _build_app_log(
    seed: str, orders: tuple[dict[str, Any], ...]
) -> tuple[str, str, str, int]:
    rng = seed_rng(seed, "app_log")
    incident_exc = rng.choice(tuple(ERROR_TEMPLATES.keys()))
    incident_meta = ERROR_TEMPLATES[incident_exc]
    incident_count = rng.randint(14, 22)

    # Pick 3 unrelated error templates guaranteed distinct from incident_exc.
    unrelated_pool = [t for t in UNRELATED_ERRORS if t[0] != incident_exc]
    chosen_unrelated = rng.sample(unrelated_pool, 3)

    # Generate unique 8-hex-char request IDs.
    used_rids: set[str] = set()

    def next_rid() -> str:
        while True:
            rid = f"{rng.getrandbits(32):08x}"
            if rid not in used_rids:
                used_rids.add(rid)
                return rid

    # Build a sequence of events totaling ~1500 lines.
    # Normal request = 1 line; error request = 6 lines (ERROR + 4 traceback + INFO 500).
    normal_events = 1350
    unrelated_events: list[tuple[str, str, str, str, str]] = []
    for idx, tpl in enumerate(chosen_unrelated):
        repeats = 1 if idx == 0 else rng.randint(2, 3)
        unrelated_events.extend([tpl] * repeats)

    # Guarantee at least 1 unrelated error before the incident, and some after.
    incident_start_normal_idx = rng.randint(680, 860)
    total_normal_before = incident_start_normal_idx
    before_unrelated = [unrelated_events[0]]
    rest_unrelated = unrelated_events[1:]
    rng.shuffle(rest_unrelated)
    if rest_unrelated:
        before_unrelated.append(rest_unrelated[0])
        rest_unrelated = rest_unrelated[1:]

    # Map normal slot index -> list of error tuples to emit right before that slot.
    error_slots: dict[int, list[tuple[str, str, str, str, str, bool]]] = {}

    def add_error(slot: int, exc: str, path: str, f_loc: str, f_code: str, detail: str, is_inc: bool) -> None:
        error_slots.setdefault(slot, []).append((exc, path, f_loc, f_code, detail, is_inc))

    # Place unrelated errors before the incident.
    for tpl in before_unrelated:
        slot = rng.randint(40, total_normal_before - 20)
        add_error(slot, tpl[0], tpl[1], tpl[2], tpl[3], tpl[4], False)

    # Place remaining unrelated errors after the incident starts (well separated from start).
    for tpl in rest_unrelated:
        slot = rng.randint(incident_start_normal_idx + 120, normal_events - 30)
        add_error(slot, tpl[0], tpl[1], tpl[2], tpl[3], tpl[4], False)

    # Place incident errors in a realistic burst starting at incident_start_normal_idx.
    inc_path = incident_meta["path"]
    inc_loc, inc_code = incident_meta["frame"]
    inc_detail = incident_meta["detail"]
    cur_slot = incident_start_normal_idx
    for k in range(incident_count):
        if k > 0:
            cur_slot += rng.randint(3, 18)
        slot = min(cur_slot, normal_events - 5)
        add_error(slot, incident_exc, inc_path, inc_loc, inc_code, inc_detail, True)

    cities = sorted({o["city"] for o in orders})
    order_ids = [o["order_id"] for o in orders]
    current_dt = datetime(2025, 10, 14, 2, 10, 0)

    lines: list[str] = []
    first_incident_rid: str | None = None
    actual_incident_count = 0

    for slot in range(normal_events):
        # Emit any scheduled error requests at this slot.
        for exc, path, f_loc, f_code, detail, is_inc in error_slots.get(slot, ()):
            current_dt += timedelta(milliseconds=rng.randint(80, 950))
            rid = next_rid()
            if is_inc:
                actual_incident_count += 1
                if first_incident_rid is None:
                    first_incident_rid = rid
            ts_err = _format_ts(current_dt)
            lines.append(f"{ts_err} ERROR id={rid} unhandled error in GET {path}")
            lines.append("Traceback (most recent call last):")
            lines.append(f"  {f_loc}")
            lines.append(f"    {f_code}")
            lines.append(f"{exc}: {detail}")
            current_dt += timedelta(milliseconds=rng.randint(1, 9))
            ts_done = _format_ts(current_dt)
            ms = rng.uniform(1.2, 14.5)
            lines.append(f"{ts_done} INFO id={rid} GET {path} -> 500 {ms:.1f}ms")

        # Emit normal request line.
        current_dt += timedelta(milliseconds=rng.randint(120, 2400))
        rid = next_rid()
        roll = rng.random()
        if roll < 0.25:
            path = "/health"
            status = 200
            ms = rng.uniform(0.4, 2.8)
        elif roll < 0.62:
            if rng.random() < 0.6:
                path = f"/stats?city={rng.choice(cities)}"
            else:
                path = "/stats"
            status = 200
            ms = rng.uniform(3.0, 22.0)
        elif roll < 0.86:
            oid = rng.choice(order_ids)
            path = f"/orders/{oid}"
            status = 200
            ms = rng.uniform(1.5, 9.5)
        elif roll < 0.93:
            path = "/admin/summary"
            status = 200 if rng.random() < 0.75 else 401
            ms = rng.uniform(1.8, 10.0)
        elif roll < 0.97:
            path = "/orders/999999"
            status = 404
            ms = rng.uniform(1.0, 4.5)
        else:
            path = f"/stats?city={rng.choice(UNKNOWN_CITIES)}"
            status = 404
            ms = rng.uniform(1.5, 6.0)
        lines.append(f"{_format_ts(current_dt)} INFO id={rid} GET {path} -> {status} {ms:.1f}ms")

    # Pad or trim? Keep exact structure intact; normal_events=1350 + ~25*6=150 -> ~1500 lines.
    if first_incident_rid is None:
        raise RuntimeError("Failed to place incident error in app.log.")
    if actual_incident_count != incident_count:
        raise RuntimeError("Incident error count mismatch.")

    return "\n".join(lines) + "\n", first_incident_rid, incident_exc, actual_incident_count


def _format_spec_md(seed: str, order_count: int) -> str:
    return f"""# Shop API Specification

Seed: `{seed}`
Data file: `orders.csv` ({order_count} rows). Copy `orders.csv` into your `shop/` folder before running the API.

Columns: `order_id,date,city,item,quantity,unit_price`
(`order_id`, `quantity`, and `unit_price` are integers; `date`, `city`, and `item` are strings.)

## Endpoints

### `GET /health`
- Returns `200` with JSON `{{"status": "ok"}}`.

### `GET /stats`
- Optional query parameters:
  - `city`: string, matched case-insensitively.
  - `min_quantity`: integer `>= 0` (default `0`).
- Returns `200` with JSON `{{"orders": int, "revenue": int, "top_item": str}}` computed over matching rows:
  - `orders`: number of matching rows.
  - `revenue`: sum of `quantity * unit_price` over matching rows (integer).
  - `top_item`: item with the highest revenue over matching rows (ties broken alphabetically).
- No matching rows: `404` with a JSON error body.
- Invalid `min_quantity` (non-integer or `< 0`): `422`.

### `GET /orders/{{order_id}}`
- Returns `200` with a JSON object for that order:
  - integer fields: `order_id`, `quantity`, `unit_price`
  - string fields: `date`, `city`, `item`
- Unknown `order_id`: `404` with a JSON error body.
- Non-integer `order_id`: `422`.

### `GET /admin/summary`
- Requires header `X-API-Key` matching environment variable `SHOP_API_KEY`.
- Valid key: `200` with JSON `{{"orders": int, "revenue": int}}` over all rows in `orders.csv`.
- Missing or wrong key: `401` with a JSON error body.

## CORS
- Allow exactly `{PRACTICE_ORIGIN}` (plus your own GitHub Pages origin, e.g. `https://USERNAME.github.io`, with no path).
- Do not allow `*` or arbitrary other origins.
- Allow header `X-API-Key`.

## Rate limit (stretch)
- On `GET /stats`, allow at most 10 requests in a 10-second window per caller; return `429` with a `Retry-After` header after that.
"""


def build_spec(seed: str) -> LabSpec:
    orders = _build_orders(seed)
    spec_md = _format_spec_md(seed, len(orders))
    app_log, first_rid, inc_exc, inc_count = _build_app_log(seed, orders)
    return LabSpec(
        seed=seed,
        orders=orders,
        spec_md=spec_md,
        app_log=app_log,
        incident_first_rid=first_rid,
        incident_exc=inc_exc,
        incident_count=inc_count,
    )


def _load_orders_csv(path: Path) -> list[dict[str, Any]]:
    if not path.is_file():
        raise RuntimeError(f"Missing {path}. Run 'uv run day3.py setup YOUR_EMAIL' first.")
    rows: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8", newline="") as fh:
        reader = csv.DictReader(fh)
        expected = ["order_id", "date", "city", "item", "quantity", "unit_price"]
        if reader.fieldnames != expected:
            raise RuntimeError(f"{path} has unexpected columns: {reader.fieldnames}")
        for raw in reader:
            rows.append({
                "order_id": int(raw["order_id"]),
                "date": raw["date"],
                "city": raw["city"],
                "item": raw["item"],
                "quantity": int(raw["quantity"]),
                "unit_price": int(raw["unit_price"]),
            })
    return rows


def _compute_stats(
    orders: list[dict[str, Any]],
    city: str | None = None,
    min_quantity: int = 0,
) -> dict[str, Any] | None:
    matched = [
        o for o in orders
        if o["quantity"] >= min_quantity
        and (city is None or o["city"].lower() == city.lower())
    ]
    if not matched:
        return None
    revenue = sum(o["quantity"] * o["unit_price"] for o in matched)
    item_rev: dict[str, int] = {}
    for o in matched:
        item_rev[o["item"]] = item_rev.get(o["item"], 0) + o["quantity"] * o["unit_price"]
    top_item = min(item_rev.keys(), key=lambda name: (-item_rev[name], name))
    return {
        "orders": len(matched),
        "revenue": revenue,
        "top_item": top_item,
    }


def cmd_setup(seed_raw: str, force: bool) -> int:
    seed = normalize_seed(seed_raw)
    target = lab_root()
    cwd_resolved = Path.cwd().resolve()

    if target.exists() or target.is_symlink():
        if target.is_symlink():
            print("FAIL: ./lab3 is a symlink. Refusing to touch it.", file=sys.stderr)
            return 1
        if not target.is_dir():
            print(
                "FAIL: ./lab3 exists and is not a directory. Refusing to overwrite it.",
                file=sys.stderr,
            )
            return 1
        if not force:
            print(
                "FAIL: ./lab3 already exists. Pass --force to rebuild a lab created by day3.py.",
                file=sys.stderr,
            )
            return 1
        if target.resolve().parent != cwd_resolved:
            print(
                "FAIL: ./lab3 does not resolve inside the current directory. Refusing to delete it.",
                file=sys.stderr,
            )
            return 1
        if read_marker(target) is None:
            print(
                "FAIL: ./lab3 does not carry this script's marker file. Refusing to remove it.",
                file=sys.stderr,
            )
            return 1
        shutil.rmtree(target)

    spec = build_spec(seed)
    target.mkdir()
    write_marker(target, seed)

    (target / "SPEC.md").write_text(spec.spec_md, encoding="utf-8")

    with (target / "orders.csv").open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(
            fh,
            fieldnames=["order_id", "date", "city", "item", "quantity", "unit_price"],
        )
        writer.writeheader()
        writer.writerows(spec.orders)

    (target / "app.log").write_text(spec.app_log, encoding="utf-8")

    print(f"PASS: lab3 created at {target} for seed '{seed}'.")
    print("Created: SPEC.md, orders.csv, app.log.")
    return 0


# ---------------------------------------------------------------------------
# Local practice page server (127.0.0.1 ONLY, strictly in-memory)
# ---------------------------------------------------------------------------

_PAGE_HTML = """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Day 3 CORS Practice Page</title>
  <style>
    :root { color-scheme: light dark; font-family: system-ui, -apple-system, sans-serif; }
    body { margin: 0 auto; max-width: 42rem; padding: 2rem 1.25rem; line-height: 1.55; }
    @media (prefers-color-scheme: dark) {
      body { background: #0e1318; color: #eaeef3; }
      .card { background: #161d26; border-color: #2a3442; }
      input { background: #0e1318; color: #eaeef3; border-color: #3a4759; }
      pre { background: #090d12; border-color: #2a3442; }
    }
    h1 { margin-top: 0; font-size: 1.55rem; }
    .card { padding: 1.1rem 1.25rem; border: 1px solid #d4dae2; border-radius: 6px; background: #f8fafc; margin: 1rem 0; }
    label { display: block; font-weight: 600; font-size: 0.92rem; margin-bottom: 0.35rem; }
    .controls { display: flex; flex-wrap: wrap; gap: 0.5rem; }
    input[type="url"] { flex: 1 1 16rem; min-width: 0; padding: 0.45rem 0.65rem; border: 1px solid #b6c0cc; border-radius: 4px; font-family: ui-monospace, monospace; font-size: 0.92rem; }
    button { padding: 0.45rem 0.95rem; border: 1px solid #174e8a; background: #174e8a; color: #fff; border-radius: 4px; cursor: pointer; font-size: 0.92rem; font-weight: 600; }
    button:disabled { opacity: 0.5; cursor: not-allowed; }
    pre { padding: 0.85rem; border: 1px solid #d4dae2; border-radius: 4px; background: #fff; overflow-x: auto; font-family: ui-monospace, monospace; font-size: 0.86rem; min-height: 3rem; }
    .status { font-weight: 600; margin: 0.75rem 0 0.5rem; }
    .status.ok { color: #1a6e3e; }
    .status.bad { color: #a32626; }
    @media (prefers-color-scheme: dark) {
      .status.ok { color: #6ad395; }
      .status.bad { color: #f58a8a; }
    }
    code { font-family: ui-monospace, monospace; }
  </style>
</head>
<body>
  <h1>Day 3 CORS Practice Page</h1>
  <p>This page runs at <code>http://127.0.0.1</code> and calls <code>/stats</code> on your API from the browser. Open DevTools (<kbd>F12</kbd>) and switch to the <strong>Console</strong> tab before pressing the button.</p>
  <div class="card">
    <label for="api-url">API base URL</label>
    <div class="controls">
      <input id="api-url" type="url" value="http://127.0.0.1:8000" spellcheck="false" autocomplete="off">
      <button type="button" id="fetch-btn">Call /stats</button>
    </div>
    <p id="status" class="status" role="status" aria-live="polite">Ready.</p>
    <pre id="output">(no response yet)</pre>
  </div>
  <script>
    (() => {
      const input = document.getElementById("api-url");
      const btn = document.getElementById("fetch-btn");
      const statusEl = document.getElementById("status");
      const outEl = document.getElementById("output");

      function setStatus(text, kind) {
        statusEl.textContent = text;
        statusEl.className = kind ? "status " + kind : "status";
      }

      btn.addEventListener("click", async () => {
        const base = input.value.trim().replace(/\\/+$/, "");
        if (!base) {
          setStatus("Enter an API base URL first.", "bad");
          return;
        }
        const target = base + "/stats";
        btn.disabled = true;
        setStatus("Calling " + target + " ...", "");
        outEl.textContent = "(waiting)";
        try {
          const resp = await fetch(target);
          const text = await resp.text();
          if (!resp.ok) {
            setStatus("HTTP " + resp.status + " from " + target + ". Check the Console tab for details.", "bad");
            outEl.textContent = text || "(empty response)";
            return;
          }
          setStatus("Success: HTTP " + resp.status + " from " + target + ".", "ok");
          try {
            outEl.textContent = JSON.stringify(JSON.parse(text), null, 2);
          } catch (_err) {
            outEl.textContent = text;
          }
        } catch (err) {
          setStatus(
            "Request failed (" + (err && err.message ? err.message : "network or CORS error") +
            "). Open DevTools -> Console to read the browser error message.",
            "bad"
          );
          outEl.textContent = "The browser blocked or could not complete the request to " + target + ".";
        } finally {
          btn.disabled = false;
        }
      });
    })();
  </script>
</body>
</html>
""".encode("utf-8")


def create_page_server(port: int = 5500, *, quiet: bool = False) -> ThreadingHTTPServer:
    class PageHandler(BaseHTTPRequestHandler):
        server_version = "TDSDay3Page/1.0"

        def log_message(self, fmt: str, *args: Any) -> None:
            if not quiet:
                super().log_message(fmt, *args)

        def _send_bytes(self, status: int, body: bytes, content_type: str) -> None:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            if body:
                self.wfile.write(body)

        def _check_host(self) -> bool:
            host_header = self.headers.get("Host")
            if not host_header:
                return False
            actual_port = self.server.server_address[1]
            allowed = {f"127.0.0.1:{actual_port}", f"localhost:{actual_port}"}
            return host_header.strip().lower() in allowed

        def do_GET(self) -> None:  # noqa: N802
            if not self._check_host():
                self._send_bytes(
                    HTTPStatus.FORBIDDEN,
                    b"Forbidden: invalid Host header.\n",
                    "text/plain; charset=utf-8",
                )
                return

            route = urlsplit(self.path).path
            if route == "/":
                self._send_bytes(200, _PAGE_HTML, "text/html; charset=utf-8")
                return
            if route == "/favicon.ico":
                self._send_bytes(204, b"", "image/x-icon")
                return

            self._send_bytes(HTTPStatus.NOT_FOUND, b"Not found.\n", "text/plain; charset=utf-8")

    return ThreadingHTTPServer(("127.0.0.1", port), PageHandler)


def cmd_page(port: int) -> int:
    if not (1 <= port <= 65535):
        print(f"FAIL: Port must be between 1 and 65535, got {port}.", file=sys.stderr)
        return 1
    try:
        server = create_page_server(port=port, quiet=False)
    except OSError as exc:
        if exc.errno == errno.EADDRINUSE:
            alt = port + 1 if port < 65535 else 5501
            print(
                f"FAIL: Port {port} is already busy. Stop the other process or run "
                f"'uv run day3.py page --port {alt}'.",
                file=sys.stderr,
            )
            return 1
        print(f"FAIL: Could not start page server on 127.0.0.1:{port} ({exc}).", file=sys.stderr)
        return 1

    actual_port = server.server_address[1]
    print(f"Serving Day 3 practice page on http://127.0.0.1:{actual_port} (Ctrl+C to stop).")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped practice page server.")
    finally:
        server.server_close()
    return 0


# ---------------------------------------------------------------------------
# Safe HTTP helper (no redirects, timeout, capped response, redacted secrets)
# ---------------------------------------------------------------------------

def _redact(text: str, secret: str | None) -> str:
    if secret and len(secret) >= 4:
        return text.replace(secret, "[REDACTED]")
    return text


def _validate_base_url(raw: str, *, mode: str) -> tuple[str, str, int, str]:
    """Validate and split base URL into (scheme, host, port, base_path).

    mode='local' requires http on 127.0.0.1 or localhost.
    mode='https' requires https on any valid hostname.
    """
    parsed = urlsplit(raw.strip())
    scheme = parsed.scheme.lower()
    host = parsed.hostname

    if not scheme or not host:
        raise ValueError(f"Invalid URL '{raw}'. Include scheme and host (e.g. http://127.0.0.1:8000).")
    if parsed.username is not None or parsed.password is not None:
        raise ValueError("URL must not contain credentials.")
    if parsed.query or parsed.fragment:
        raise ValueError("Base URL must not include a query string or fragment.")

    if mode == "local":
        if scheme != "http":
            raise ValueError(f"Local checks require an http:// URL, got '{scheme}://'.")
        if host.lower() not in LOCAL_HOSTS:
            raise ValueError(
                f"Local checks only allow 127.0.0.1 or localhost, got '{host}'."
            )
    elif mode == "https":
        if scheme != "https":
            raise ValueError(f"Deploy check requires an https:// URL, got '{scheme}://'.")
    else:
        raise ValueError(f"Unknown URL validation mode: {mode}")

    try:
        port = parsed.port
    except ValueError as exc:
        raise ValueError(f"Invalid port in URL '{raw}'.") from exc
    if port is None:
        port = 443 if scheme == "https" else 80

    base_path = parsed.path.rstrip("/")
    return scheme, host, port, base_path


def _http_request(
    base: tuple[str, str, int, str],
    method: str,
    path: str,
    *,
    headers: dict[str, str] | None = None,
    timeout: float = DEFAULT_TIMEOUT,
    secret_to_redact: str | None = None,
) -> tuple[int, dict[str, str], bytes]:
    """Make one HTTP/HTTPS request without following redirects, capping body size."""
    scheme, host, port, base_path = base
    full_path = f"{base_path}{path}" if base_path else path
    req_headers = {"Connection": "close"}
    if headers:
        req_headers.update(headers)

    conn: http.client.HTTPConnection | None = None
    try:
        if scheme == "https":
            conn = http.client.HTTPSConnection(host, port, timeout=timeout, context=ssl.create_default_context())
        else:
            conn = http.client.HTTPConnection(host, port, timeout=timeout)
        conn.request(method, full_path, headers=req_headers)
        resp = conn.getresponse()
        body = resp.read(MAX_RESPONSE_BYTES + 1)
        if len(body) > MAX_RESPONSE_BYTES:
            raise RuntimeError(f"Response from {method} {path} exceeded {MAX_RESPONSE_BYTES} bytes.")
        resp_headers = {k.lower(): v for k, v in resp.getheaders()}
        status = resp.status
    except ConnectionRefusedError as exc:
        raise RuntimeError(
            f"Could not connect to {scheme}://{host}:{port}. Is your server running?"
        ) from exc
    except (socket.timeout, TimeoutError) as exc:
        raise RuntimeError(f"Request {method} {path} timed out after {timeout:.0f}s.") from exc
    except socket.gaierror as exc:
        raise RuntimeError(f"Could not resolve host '{host}'.") from exc
    except ssl.SSLError as exc:
        raise RuntimeError(_redact(f"TLS/SSL error connecting to {host}: {exc}", secret_to_redact)) from exc
    except (OSError, http.client.HTTPException) as exc:
        raise RuntimeError(
            _redact(f"HTTP error on {method} {path}: {exc}", secret_to_redact)
        ) from exc
    finally:
        if conn is not None:
            try:
                conn.close()
            except OSError:
                pass

    if status in REDIRECT_STATUSES:
        raise RuntimeError(
            f"{method} {path} returned redirect status {status}. Redirects are not followed."
        )
    return status, resp_headers, body


def _parse_json_body(body: bytes, label: str, secret: str | None = None) -> Any:
    try:
        return json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise RuntimeError(_redact(f"{label} did not return valid JSON.", secret)) from exc


def _is_int(val: Any) -> bool:
    return isinstance(val, int) and not isinstance(val, bool)


def _require_api_key_from_env() -> str:
    key = os.environ.get("SHOP_API_KEY", "")
    if not key:
        raise RuntimeError(
            "SHOP_API_KEY is not set in the environment. Run with 'uv run --env-file shop/.env ...'."
        )
    if len(key) < MIN_KEY_LEN:
        raise RuntimeError(
            f"SHOP_API_KEY must be at least {MIN_KEY_LEN} characters long."
        )
    return key


# ---------------------------------------------------------------------------
# HTTP checkers (api, cors, limit, auth, deploy)
# ---------------------------------------------------------------------------

def _patient_request(*args: Any, **kwargs: Any) -> tuple[int, dict[str, str], bytes]:
    """Wait out a student's rate limit, so adding the stretch task cannot fail this check."""
    result = _http_request(*args, **kwargs)
    if result[0] == 429:
        wait = result[1].get("retry-after", "")
        time.sleep(min(int(wait), 15) if wait.isdigit() else 10)
        result = _http_request(*args, **kwargs)
    return result


def _run_api_checks(
    base: tuple[str, str, int, str],
    orders: list[dict[str, Any]],
    seed: str,
    *,
    secret_to_redact: str | None = None,
) -> tuple[bool, str]:
    rng = seed_rng(seed, "api-check")

    def get(path: str) -> tuple[int, dict[str, str], bytes]:
        return _patient_request(base, "GET", path, secret_to_redact=secret_to_redact)

    # 1. GET /health
    st, _, body = get("/health")
    if st != 200:
        return False, f"GET /health returned status {st}, expected 200."
    health_data = _parse_json_body(body, "GET /health", secret_to_redact)
    if not isinstance(health_data, dict) or health_data.get("status") != "ok":
        return False, 'GET /health must return {"status": "ok"}.'

    # Helper to verify /stats payload matches expected dict.
    def verify_stats(path: str, expected: dict[str, Any], desc: str) -> str | None:
        s, _, b = get(path)
        if s != 200:
            return f"{desc} returned status {s}, expected 200."
        data = _parse_json_body(b, desc, secret_to_redact)
        if not isinstance(data, dict):
            return f"{desc} must return a JSON object."
        for key in ("orders", "revenue", "top_item"):
            if key not in data:
                return f"{desc} response is missing key '{key}'."
        if not _is_int(data["orders"]):
            return f"{desc} field 'orders' must be an integer."
        if not _is_int(data["revenue"]):
            return f"{desc} field 'revenue' must be an integer."
        if not isinstance(data["top_item"], str):
            return f"{desc} field 'top_item' must be a string."
        if data["orders"] != expected["orders"]:
            return f"{desc} returned the wrong order count."
        if data["revenue"] != expected["revenue"]:
            return f"{desc} returned the wrong revenue. Sum quantity * unit_price as integers over matching rows."
        if data["top_item"] != expected["top_item"]:
            return f"{desc} returned the wrong top_item. Rank items by revenue (ties broken alphabetically)."
        return None

    # Stay at <= 9 total /stats calls so a 10-req/10s stretch rate limiter never trips here.
    full_stats = _compute_stats(orders)
    assert full_stats is not None

    # 2. GET /stats (all rows)
    err = verify_stats("/stats", full_stats, "GET /stats")
    if err:
        return False, err

    # 3. GET /stats?city=<mixed/upper case>
    cities = sorted({o["city"] for o in orders})
    picked_city = rng.choice(cities)
    city_query_val = picked_city.upper() if rng.random() < 0.5 else picked_city.lower()
    city_stats = _compute_stats(orders, city=city_query_val)
    assert city_stats is not None
    err = verify_stats(
        f"/stats?{urlencode({'city': city_query_val})}",
        city_stats,
        "GET /stats with city filter",
    )
    if err:
        return False, err

    # 4. GET /stats?min_quantity=<q>
    min_q = rng.randint(5, 10)
    min_q_stats = _compute_stats(orders, min_quantity=min_q)
    assert min_q_stats is not None
    err = verify_stats(
        f"/stats?{urlencode({'min_quantity': min_q})}",
        min_q_stats,
        "GET /stats with min_quantity filter",
    )
    if err:
        return False, err

    # 5. GET /stats?city=<c>&min_quantity=<q>
    combo_city = rng.choice([c for c in cities if c != picked_city])
    combo_q = 0
    for cand_q in (4, 6, 8, 3, 2, 1):
        if _compute_stats(orders, city=combo_city, min_quantity=cand_q) is not None:
            combo_q = cand_q
            break
    combo_stats = _compute_stats(orders, city=combo_city, min_quantity=combo_q)
    assert combo_stats is not None
    combo_case = combo_city.swapcase()
    err = verify_stats(
        f"/stats?{urlencode({'city': combo_case, 'min_quantity': combo_q})}",
        combo_stats,
        "GET /stats with city and min_quantity filters",
    )
    if err:
        return False, err

    # 6. GET /stats?min_quantity=0
    err = verify_stats("/stats?min_quantity=0", full_stats, "GET /stats?min_quantity=0")
    if err:
        return False, err

    # 7. GET /stats?city=<unknown> -> 404 JSON
    fake_city = next(c for c in UNKNOWN_CITIES if c.lower() not in {x.lower() for x in cities})
    st, _, body = get(f"/stats?{urlencode({'city': fake_city})}")
    if st != 404:
        return False, f"GET /stats for an unknown city returned status {st}, expected 404."
    _parse_json_body(body, "GET /stats 404 response", secret_to_redact)

    # 8. GET /stats?min_quantity=<too high> -> 404 JSON
    too_high = max(o["quantity"] for o in orders) + 50
    st, _, body = get(f"/stats?{urlencode({'min_quantity': too_high})}")
    if st != 404:
        return False, f"GET /stats with no matching rows returned status {st}, expected 404."
    _parse_json_body(body, "GET /stats 404 response", secret_to_redact)

    # 9. GET /stats invalid min_quantity -> 422
    st, _, _ = get("/stats?min_quantity=-1")
    if st != 422:
        return False, f"GET /stats?min_quantity=-1 returned status {st}, expected 422."
    st, _, _ = get("/stats?min_quantity=abc")
    if st != 422:
        return False, f"GET /stats?min_quantity=abc returned status {st}, expected 422."

    # 10. GET /orders/{order_id} for 2 sampled orders
    sample_orders = rng.sample(orders, 2)
    for exp in sample_orders:
        path = f"/orders/{exp['order_id']}"
        st, _, body = get(path)
        if st != 200:
            return False, f"GET {path} returned status {st}, expected 200."
        got = _parse_json_body(body, f"GET {path}", secret_to_redact)
        if not isinstance(got, dict):
            return False, f"GET {path} must return a JSON object."
        for int_field in ("order_id", "quantity", "unit_price"):
            if int_field not in got or not _is_int(got[int_field]):
                return False, f"GET {path} field '{int_field}' must be an integer."
            if got[int_field] != exp[int_field]:
                return False, f"GET {path} field '{int_field}' does not match orders.csv."
        for str_field in ("date", "city", "item"):
            if str_field not in got or not isinstance(got[str_field], str):
                return False, f"GET {path} field '{str_field}' must be a string."
            if got[str_field] != exp[str_field]:
                return False, f"GET {path} field '{str_field}' does not match orders.csv."

    # 11. Unknown order_id -> 404 JSON
    known_ids = {o["order_id"] for o in orders}
    unknown_id = max(known_ids) + 999
    st, _, body = get(f"/orders/{unknown_id}")
    if st != 404:
        return False, f"GET /orders/{unknown_id} (unknown) returned status {st}, expected 404."
    _parse_json_body(body, "GET /orders 404 response", secret_to_redact)

    # 12. Non-integer order_id -> 422
    st, _, _ = get("/orders/not-a-number")
    if st != 422:
        return False, f"GET /orders/not-a-number returned status {st}, expected 422."

    return True, "All SPEC API routes and error cases passed."


def _run_auth_checks(
    base: tuple[str, str, int, str],
    orders: list[dict[str, Any]],
    api_key: str,
) -> tuple[bool, str]:
    # 1. No key -> 401
    st, _, _ = _http_request(base, "GET", "/admin/summary", secret_to_redact=api_key)
    if st != 401:
        return False, f"GET /admin/summary with no X-API-Key returned status {st}, expected 401."

    # 2. Wrong key -> 401
    wrong_key = "wrong-key-" + hashlib.sha256(api_key.encode("utf-8")).hexdigest()[:24]
    if wrong_key == api_key:
        wrong_key += "-other"
    st, _, _ = _http_request(
        base,
        "GET",
        "/admin/summary",
        headers={"X-API-Key": wrong_key},
        secret_to_redact=api_key,
    )
    if st != 401:
        return False, f"GET /admin/summary with a wrong X-API-Key returned status {st}, expected 401."

    # 3. Right key -> 200 with full orders and revenue
    st, _, body = _http_request(
        base,
        "GET",
        "/admin/summary",
        headers={"X-API-Key": api_key},
        secret_to_redact=api_key,
    )
    if st != 200:
        return False, f"GET /admin/summary with SHOP_API_KEY returned status {st}, expected 200."

    data = _parse_json_body(body, "GET /admin/summary", secret=api_key)
    if not isinstance(data, dict):
        return False, "GET /admin/summary must return a JSON object."
    if "orders" not in data or not _is_int(data["orders"]):
        return False, "GET /admin/summary field 'orders' must be an integer."
    if "revenue" not in data or not _is_int(data["revenue"]):
        return False, "GET /admin/summary field 'revenue' must be an integer."

    exp_orders = len(orders)
    exp_revenue = sum(o["quantity"] * o["unit_price"] for o in orders)
    if data["orders"] != exp_orders:
        return False, "GET /admin/summary returned the wrong total order count."
    if data["revenue"] != exp_revenue:
        return False, "GET /admin/summary returned the wrong total revenue."

    return True, "Admin authentication check passed (401 without/wrong key, 200 with valid key)."


def check_api(url_arg: str) -> tuple[bool, str]:
    target, seed = require_lab_seed()
    orders = _load_orders_csv(target / "orders.csv")
    base = _validate_base_url(url_arg, mode="local")
    return _run_api_checks(base, orders, seed)


def check_cors(url_arg: str) -> tuple[bool, str]:
    base = _validate_base_url(url_arg, mode="local")
    bad_origin = "https://untrusted-origin-check.example"

    # 1. Simple GET with allowed practice page origin.
    st, hdrs, _ = _http_request(base, "GET", "/stats", headers={"Origin": PRACTICE_ORIGIN})
    if st >= 500:
        return False, f"GET /stats with Origin {PRACTICE_ORIGIN} returned status {st}."
    acao = hdrs.get("access-control-allow-origin", "").strip()
    if acao == "*":
        return False, "CORS returned Access-Control-Allow-Origin: '*'. Allow specific origins only."
    if acao != PRACTICE_ORIGIN:
        return (
            False,
            f"Simple GET /stats with Origin {PRACTICE_ORIGIN} must return "
            f"Access-Control-Allow-Origin: {PRACTICE_ORIGIN} (got {acao!r}).",
        )

    # 2. Simple GET with disallowed origin.
    st, hdrs, _ = _http_request(base, "GET", "/stats", headers={"Origin": bad_origin})
    acao_bad = hdrs.get("access-control-allow-origin", "").strip()
    if acao_bad == "*":
        return False, "CORS returned Access-Control-Allow-Origin: '*' for an untrusted origin."
    if acao_bad == bad_origin:
        return False, f"CORS allowed untrusted origin {bad_origin}."
    if acao_bad:
        return (
            False,
            f"Unexpected Access-Control-Allow-Origin header ({acao_bad!r}) for untrusted origin.",
        )

    # 3. Preflight OPTIONS with allowed origin + X-API-Key header.
    st, hdrs, _ = _http_request(
        base,
        "OPTIONS",
        "/stats",
        headers={
            "Origin": PRACTICE_ORIGIN,
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "X-API-Key",
        },
    )
    if st not in (200, 204):
        return (
            False,
            f"CORS preflight OPTIONS /stats for {PRACTICE_ORIGIN} with X-API-Key returned status {st}.",
        )
    p_acao = hdrs.get("access-control-allow-origin", "").strip()
    if p_acao == "*":
        return False, "CORS preflight returned Access-Control-Allow-Origin: '*'. Allow specific origins only."
    if p_acao != PRACTICE_ORIGIN:
        return (
            False,
            f"CORS preflight must return Access-Control-Allow-Origin: {PRACTICE_ORIGIN} (got {p_acao!r}).",
        )
    allow_hdrs_raw = hdrs.get("access-control-allow-headers", "")
    allow_hdrs = {h.strip().lower() for h in allow_hdrs_raw.split(",") if h.strip()}
    if "x-api-key" not in allow_hdrs and "*" not in allow_hdrs:
        return (
            False,
            "CORS preflight response does not allow header 'X-API-Key'.",
        )

    # 4. Preflight OPTIONS with disallowed origin.
    st, hdrs, _ = _http_request(
        base,
        "OPTIONS",
        "/stats",
        headers={
            "Origin": bad_origin,
            "Access-Control-Request-Method": "GET",
        },
    )
    pb_acao = hdrs.get("access-control-allow-origin", "").strip()
    if pb_acao == "*":
        return False, "CORS preflight returned Access-Control-Allow-Origin: '*' for an untrusted origin."
    if pb_acao == bad_origin:
        return False, f"CORS preflight allowed untrusted origin {bad_origin}."

    return True, "CORS allows http://127.0.0.1:5500 (with X-API-Key) and rejects other origins and '*'."


def check_limit(url_arg: str) -> tuple[bool, str]:
    base = _validate_base_url(url_arg, mode="local")
    statuses: list[int] = []
    retry_after: str | None = None

    for i in range(1, 21):
        st, hdrs, _ = _http_request(base, "GET", "/stats")
        statuses.append(st)
        if i <= 10:
            if st == 429:
                return (
                    False,
                    f"Request {i} of 10 was rate limited (429). Wait 10 seconds and retry; the first 10 must succeed.",
                )
            if st != 200:
                return False, f"Request {i} to /stats returned status {st}, expected 200."
        elif st == 429:
            retry_after = hdrs.get("retry-after", "").strip()
            break

    if 429 not in statuses[10:]:
        return (
            False,
            "Sent 20 rapid requests to /stats and never received 429. Limit /stats to 10 requests per 10s window.",
        )
    if not retry_after:
        return False, "Received 429 on /stats, but the Retry-After header is missing or empty."
    try:
        ra_val = float(retry_after)
    except ValueError:
        return False, f"Retry-After header must be a positive number of seconds (got {retry_after!r})."
    if ra_val <= 0:
        return False, f"Retry-After header must be > 0 (got {retry_after!r})."

    return True, "Rate limit works: first 10 /stats requests succeeded, then 429 with Retry-After."


def check_auth(url_arg: str) -> tuple[bool, str]:
    target, _seed = require_lab_seed()
    orders = _load_orders_csv(target / "orders.csv")
    base = _validate_base_url(url_arg, mode="local")
    api_key = _require_api_key_from_env()
    return _run_auth_checks(base, orders, api_key)


def check_deploy(url_arg: str) -> tuple[bool, str]:
    target, seed = require_lab_seed()
    orders = _load_orders_csv(target / "orders.csv")
    base = _validate_base_url(url_arg, mode="https")
    api_key = _require_api_key_from_env()

    ok, msg = _run_api_checks(base, orders, seed, secret_to_redact=api_key)
    if not ok:
        return False, msg
    ok, msg = _run_auth_checks(base, orders, api_key)
    if not ok:
        return False, msg
    return True, "Deployed HTTPS API passed all SPEC and authentication checks."


# ---------------------------------------------------------------------------
# Repo, CI, cron, and logs checkers
# ---------------------------------------------------------------------------

def _parse_dotenv_key(env_path: Path, name: str) -> str | None:
    try:
        content = env_path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        raise RuntimeError(f"Could not read {env_path}: {exc}") from exc

    pattern = re.compile(rf"^\s*(?:export\s+)?{re.escape(name)}\s*=\s*(.*)\s*$")
    found: str | None = None
    for raw_line in content.splitlines():
        stripped = raw_line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        match = pattern.match(raw_line)
        if not match:
            continue
        val = match.group(1).strip()
        if len(val) >= 2 and val[0] == val[-1] and val[0] in ("'", '"'):
            val = val[1:-1]
        found = val
    return found


def _run_cmd(cmd: list[str], *, cwd: Path | None = None, timeout: float = 30.0) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        cmd,
        cwd=cwd,
        capture_output=True,
        text=True,
        timeout=timeout,
        shell=False,
    )


def _stream_contains_bytes(cmd: list[str], needle: bytes, *, cwd: Path) -> tuple[int, bool, str]:
    """Run a command and scan stdout bytes for needle without putting needle in argv."""
    if not needle:
        return 0, False, ""
    overlap = len(needle) - 1
    tail = b""
    found = False
    proc = subprocess.Popen(
        cmd,
        cwd=cwd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        shell=False,
    )
    assert proc.stdout is not None
    assert proc.stderr is not None
    try:
        while True:
            chunk = proc.stdout.read(65536)
            if not chunk:
                break
            buf = tail + chunk
            if needle in buf:
                found = True
            tail = buf[-overlap:] if overlap > 0 else b""
        stderr_data = proc.stderr.read().decode("utf-8", errors="replace")
        rc = proc.wait(timeout=30)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait()
        raise RuntimeError(f"Command timed out: {' '.join(cmd)}")
    return rc, found, stderr_data


def check_repo(dir_arg: str) -> tuple[bool, str]:
    repo_dir = Path(dir_arg).resolve()
    if not repo_dir.exists() or not repo_dir.is_dir():
        return False, f"Directory not found: {dir_arg}"

    try:
        res = _run_cmd(["git", "-C", str(repo_dir), "rev-parse", "--is-inside-work-tree"])
    except FileNotFoundError:
        return False, "git is not installed or not on PATH."
    if res.returncode != 0 or res.stdout.strip() != "true":
        return False, f"{dir_arg} is not a Git repository. Run 'git init' inside it."

    head_res = _run_cmd(["git", "-C", str(repo_dir), "rev-parse", "--verify", "HEAD"])
    if head_res.returncode != 0:
        return False, f"{dir_arg} has no commits yet. Make a commit before running check repo."

    env_path = repo_dir / ".env"
    if not env_path.is_file() or env_path.is_symlink():
        return False, f"Missing {dir_arg}/.env file containing SHOP_API_KEY."

    api_key = _parse_dotenv_key(env_path, "SHOP_API_KEY")
    if not api_key:
        return False, f"{dir_arg}/.env does not define SHOP_API_KEY."
    if len(api_key) < MIN_KEY_LEN:
        return False, f"SHOP_API_KEY in {dir_arg}/.env must be at least {MIN_KEY_LEN} characters long."

    # .env must be ignored by git.
    ign_res = _run_cmd(["git", "-C", str(repo_dir), "check-ignore", "-q", ".env"])
    if ign_res.returncode != 0:
        return False, ".env is not ignored by Git. Add '.env' to .gitignore."

    # .env must not be currently tracked.
    tracked_env = _run_cmd(["git", "-C", str(repo_dir), "ls-files", "--error-unmatch", ".env"])
    if tracked_env.returncode == 0:
        return False, ".env is currently tracked by Git. Remove it from Git and rotate your key."

    # .env must never have been committed on any branch.
    hist_env = _run_cmd(
        ["git", "-C", str(repo_dir), "log", "--all", "--full-history", "--format=%H", "--", ".env"]
    )
    if hist_env.returncode != 0:
        return False, "Could not inspect Git history for .env."
    if hist_env.stdout.strip():
        return (
            False,
            ".env appears in Git commit history. Rotate SHOP_API_KEY and use a clean history without .env.",
        )

    key_bytes = api_key.encode("utf-8")

    # Key value must not appear in any tracked file.
    ls_res = subprocess.run(
        ["git", "-C", str(repo_dir), "ls-files", "-z"],
        capture_output=True,
        timeout=30,
        shell=False,
    )
    if ls_res.returncode != 0:
        return False, "Could not list tracked files in repository."
    for raw_name in ls_res.stdout.split(b"\x00"):
        if not raw_name:
            continue
        rel_name = raw_name.decode("utf-8", errors="surrogateescape")
        fpath = repo_dir / rel_name
        if not fpath.is_file() or fpath.is_symlink():
            continue
        try:
            content = fpath.read_bytes()
        except OSError:
            continue
        if key_bytes in content:
            return (
                False,
                f"SHOP_API_KEY value appears in tracked file '{rel_name}'. Remove it and rotate the key.",
            )

    # Key value must not appear in any commit diff on any branch.
    rc, leaked, _stderr = _stream_contains_bytes(
        ["git", "-C", str(repo_dir), "log", "--all", "-p"],
        key_bytes,
        cwd=repo_dir,
    )
    if rc != 0:
        return False, "Could not scan Git commit history."
    if leaked:
        return (
            False,
            "SHOP_API_KEY value appears in Git commit history. Rotate the key and remove it from history.",
        )

    return True, "Repository checks passed: .env is ignored, untracked, and the key is absent from files and history."


def _strip_yaml_comment(line: str) -> str:
    in_single = False
    in_double = False
    for idx, ch in enumerate(line):
        if ch == "'" and not in_double:
            in_single = not in_single
        elif ch == '"' and not in_single:
            in_double = not in_double
        elif ch == "#" and not in_single and not in_double:
            return line[:idx]
    return line


def _parse_workflow_info(path: Path) -> dict[str, Any]:
    raw_lines = path.read_text(encoding="utf-8").splitlines()
    name: str | None = None
    on_triggers: set[str] = set()
    has_cron = False
    has_pytest_run = False

    in_on = False
    on_indent = -1
    in_schedule = False
    schedule_indent = -1
    in_run_block = False
    run_indent = -1

    for raw in raw_lines:
        line = _strip_yaml_comment(raw).rstrip()
        if not line.strip():
            continue
        indent = len(line) - len(line.lstrip(" "))
        content = line.strip()

        # Check multi-line run block first.
        if in_run_block:
            if indent > run_indent:
                if re.search(r"\bpytest\b", content):
                    has_pytest_run = True
                continue
            in_run_block = False

        # Top-level keys.
        if indent == 0:
            in_on = False
            in_schedule = False
            m_name = re.match(r"^name\s*:\s*(.+)$", content)
            if m_name:
                val = m_name.group(1).strip().strip("'\"")
                if val:
                    name = val
                continue
            m_on = re.match(r"^(?:on|['\"]on['\"])\s*:\s*(.*)$", content)
            if m_on:
                rest = m_on.group(1).strip()
                if not rest:
                    in_on = True
                    on_indent = indent
                elif rest.startswith("[") and rest.endswith("]"):
                    for part in rest[1:-1].split(","):
                        trig = part.strip().strip("'\"")
                        if trig:
                            on_triggers.add(trig)
                else:
                    on_triggers.add(rest.strip("'\""))
                continue

        if in_on:
            if indent <= on_indent:
                in_on = False
                in_schedule = False
            else:
                if in_schedule and indent <= schedule_indent:
                    in_schedule = False
                m_trig = re.match(r"^([A-Za-z0-9_-]+)\s*:", content)
                if m_trig and indent > on_indent and not in_schedule:
                    trig = m_trig.group(1)
                    on_triggers.add(trig)
                    if trig == "schedule":
                        in_schedule = True
                        schedule_indent = indent
                        continue
                if in_schedule:
                    m_cron = re.match(r"^(?:-\s+)?cron\s*:\s*(.+)$", content)
                    if m_cron and m_cron.group(1).strip().strip("'\""):
                        has_cron = True
                    continue

        # Detect pytest in run: steps (single-line or block scalar).
        m_run = re.match(r"^(?:-\s+)?run\s*:\s*(.*)$", content)
        if m_run:
            rest = m_run.group(1).strip()
            if rest in ("|", "|-", "|+", ">", ">-", ">+"):
                in_run_block = True
                run_indent = indent
            elif re.search(r"\bpytest\b", rest):
                has_pytest_run = True

    rel_name = f".github/workflows/{path.name}"
    aliases = {path.name, rel_name, path.stem}
    if name:
        aliases.add(name)
    return {
        "path": path,
        "name": name or rel_name,
        "aliases": aliases,
        "triggers": on_triggers,
        "has_cron": has_cron,
        "has_pytest_run": has_pytest_run,
    }


def _load_workflows(repo_dir: Path) -> list[dict[str, Any]]:
    wf_dir = repo_dir / ".github" / "workflows"
    if not wf_dir.is_dir():
        return []
    files = sorted(p for p in wf_dir.iterdir() if p.is_file() and p.suffix.lower() in (".yml", ".yaml"))
    out: list[dict[str, Any]] = []
    for p in files:
        try:
            out.append(_parse_workflow_info(p))
        except (OSError, UnicodeDecodeError) as exc:
            raise RuntimeError(f"Could not read workflow file {p.name}: {exc}") from exc
    return out


def _gh_run_list(repo_dir: Path) -> tuple[list[dict[str, Any]] | None, str | None]:
    try:
        res = _run_cmd(
            [
                "gh", "run", "list",
                "--json", "conclusion,event,createdAt,workflowName",
                "--limit", "50",
            ],
            cwd=repo_dir,
            timeout=30.0,
        )
    except FileNotFoundError:
        return None, "GitHub CLI ('gh') is not installed or not on PATH."
    except subprocess.TimeoutExpired:
        return None, "Timed out running 'gh run list'."

    if res.returncode != 0:
        err = (res.stderr or res.stdout or "").strip()
        err_l = err.lower()
        if any(tok in err_l for tok in ("auth", "login", "not logged in", "token", "gh_token")):
            return None, "GitHub CLI is not signed in. Run 'gh auth login' and try again."
        msg = f"'gh run list' failed: {err}" if err else "'gh run list' failed."
        return None, msg

    try:
        data = json.loads(res.stdout)
    except json.JSONDecodeError:
        return None, "Could not parse JSON output from 'gh run list'."
    if not isinstance(data, list):
        return None, "Unexpected output from 'gh run list' (expected a JSON list)."
    return data, None


def _parse_iso_ts(raw: str) -> datetime | None:
    try:
        s = raw.strip()
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except ValueError:
        return None


def check_ci(dir_arg: str) -> tuple[bool, str]:
    repo_dir = Path(dir_arg).resolve()
    if not repo_dir.is_dir():
        return False, f"Directory not found: {dir_arg}"

    workflows = _load_workflows(repo_dir)
    if not workflows:
        return False, f"No workflow files found in {dir_arg}/.github/workflows/."

    ci_workflows = [
        wf for wf in workflows
        if "push" in wf["triggers"] and wf["has_pytest_run"]
    ]
    if not ci_workflows:
        return (
            False,
            "No workflow in .github/workflows/ triggers on 'push' and runs pytest.",
        )

    runs, err = _gh_run_list(repo_dir)
    if err is not None or runs is None:
        return False, err or "Could not fetch workflow runs."

    aliases = set().union(*(wf["aliases"] for wf in ci_workflows))
    push_runs: list[tuple[datetime, str]] = []
    for run in runs:
        if not isinstance(run, dict):
            continue
        if run.get("event") != "push":
            continue
        wf_name = str(run.get("workflowName", ""))
        if wf_name and wf_name not in aliases:
            continue
        dt = _parse_iso_ts(str(run.get("createdAt", "")))
        if dt is None:
            continue
        push_runs.append((dt, str(run.get("conclusion", "")).lower()))

    push_runs.sort(key=lambda pair: pair[0])
    failed_times = [dt for dt, concl in push_runs if concl == "failure"]
    success_times = [dt for dt, concl in push_runs if concl == "success"]

    if not failed_times:
        return (
            False,
            "No failed push run found for the pytest workflow. Push a failing test first, then fix it.",
        )
    first_fail = failed_times[0]
    if not any(dt > first_fail for dt in success_times):
        return (
            False,
            "Found a failed push run, but no later successful push run for the pytest workflow.",
        )

    return True, "CI workflow runs pytest on push and history shows a failure followed by a success."


def check_cron(dir_arg: str) -> tuple[bool, str]:
    repo_dir = Path(dir_arg).resolve()
    if not repo_dir.is_dir():
        return False, f"Directory not found: {dir_arg}"

    workflows = _load_workflows(repo_dir)
    if not workflows:
        return False, f"No workflow files found in {dir_arg}/.github/workflows/."

    cron_workflows = [
        wf for wf in workflows
        if "schedule" in wf["triggers"] and wf["has_cron"]
    ]
    if not cron_workflows:
        return (
            False,
            "No workflow in .github/workflows/ defines an 'on: schedule' trigger with a cron entry.",
        )

    runs, err = _gh_run_list(repo_dir)
    if err is not None or runs is None:
        return False, err or "Could not fetch workflow runs."

    aliases = set().union(*(wf["aliases"] for wf in cron_workflows))
    for run in runs:
        if not isinstance(run, dict):
            continue
        event = str(run.get("event", ""))
        conclusion = str(run.get("conclusion", "")).lower()
        wf_name = str(run.get("workflowName", ""))
        if event in ("schedule", "workflow_dispatch") and conclusion == "success" and wf_name in aliases:
            return True, f"Scheduled workflow '{wf_name}' has a successful {event} run."

    return (
        False,
        "No successful run with event 'schedule' or 'workflow_dispatch' found for the scheduled workflow.",
    )


def check_logs(rid_arg: str, exc_arg: str, count_arg: str) -> tuple[bool, str]:
    _target, seed = require_lab_seed()
    spec = build_spec(seed)

    try:
        sub_count = int(count_arg.strip())
    except ValueError:
        return False, f"COUNT must be a whole number, got '{count_arg}'."

    issues: list[str] = []
    if rid_arg.strip().lower() != spec.incident_first_rid.lower():
        issues.append(
            "REQUEST_ID is not the first failing request of the incident (ignore unrelated error types)"
        )
    if exc_arg.strip() != spec.incident_exc:
        issues.append(
            "ExceptionName does not match the incident exception class (use the name before ':' in the traceback)"
        )
    if sub_count != spec.incident_count:
        issues.append(
            "COUNT does not match the number of failed requests caused by the incident exception"
        )

    if issues:
        return False, "; ".join(issues) + "."
    return True, "Log investigation matches the first failing request, exception class, and count."


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="day3.py",
        description="Set up, serve the CORS practice page, and check Day 3 TDS Bootcamp tasks.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    setup_p = sub.add_parser("setup", help="Create ./lab3/ deterministically from a seed.")
    setup_p.add_argument("seed", help="Your seed string (e.g. your email).")
    setup_p.add_argument(
        "--force",
        action="store_true",
        help="Rebuild an existing ./lab3/ that carries this script's marker file.",
    )

    page_p = sub.add_parser("page", help="Run the local Day 3 CORS practice page on 127.0.0.1.")
    page_p.add_argument("--port", type=int, default=5500, help="Port on 127.0.0.1 (default 5500).")

    check_p = sub.add_parser("check", help="Check a Day 3 task.")
    check_sub = check_p.add_subparsers(dest="task", required=True)

    api_p = check_sub.add_parser("api", help="Check local API routes against SPEC.md.")
    api_p.add_argument("url")

    cors_p = check_sub.add_parser("cors", help="Check local CORS rules.")
    cors_p.add_argument("url")

    limit_p = check_sub.add_parser("limit", help="Check local /stats rate limiting (429 + Retry-After).")
    limit_p.add_argument("url")

    auth_p = check_sub.add_parser("auth", help="Check local /admin/summary auth using env SHOP_API_KEY.")
    auth_p.add_argument("url")

    deploy_p = check_sub.add_parser("deploy", help="Check deployed HTTPS API (routes + auth).")
    deploy_p.add_argument("url")

    repo_p = check_sub.add_parser("repo", help="Check Git repository hygiene and .env secret safety.")
    repo_p.add_argument("dir")

    ci_p = check_sub.add_parser("ci", help="Check pytest-on-push workflow and run history via gh.")
    ci_p.add_argument("dir")

    cron_p = check_sub.add_parser("cron", help="Check scheduled workflow and successful run via gh.")
    cron_p.add_argument("dir")

    logs_p = check_sub.add_parser("logs", help="Check incident diagnosis for lab3/app.log.")
    logs_p.add_argument("request_id")
    logs_p.add_argument("exception_name")
    logs_p.add_argument("count")

    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    try:
        args = parse_args(sys.argv[1:] if argv is None else argv)
    except SystemExit as exc:
        return int(exc.code) if isinstance(exc.code, int) else 1

    try:
        if args.command == "setup":
            return cmd_setup(args.seed, args.force)
        if args.command == "page":
            return cmd_page(args.port)
        if args.command == "check":
            if args.task == "api":
                ok, msg = check_api(args.url)
            elif args.task == "cors":
                ok, msg = check_cors(args.url)
            elif args.task == "limit":
                ok, msg = check_limit(args.url)
            elif args.task == "auth":
                ok, msg = check_auth(args.url)
            elif args.task == "deploy":
                ok, msg = check_deploy(args.url)
            elif args.task == "repo":
                ok, msg = check_repo(args.dir)
            elif args.task == "ci":
                ok, msg = check_ci(args.dir)
            elif args.task == "cron":
                ok, msg = check_cron(args.dir)
            elif args.task == "logs":
                ok, msg = check_logs(args.request_id, args.exception_name, args.count)
            else:
                ok, msg = False, f"Unknown task: {args.task}"

            prefix = "PASS" if ok else "FAIL"
            stream = sys.stdout if ok else sys.stderr
            print(f"{prefix}: {msg}", file=stream)
            return 0 if ok else 1

        print("FAIL: Unknown command.", file=sys.stderr)
        return 1
    except (ValueError, RuntimeError, OSError) as exc:
        print(f"FAIL: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
