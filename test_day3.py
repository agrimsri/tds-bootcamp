"""End-to-end tests for day3.py using only the Python standard library."""

from __future__ import annotations

import csv
import hmac
import http.client
import json
import os
import re
import shutil
import socket
import stat
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlsplit

DAY3_SCRIPT = Path(__file__).resolve().parent / "day3.py"

sys.path.insert(0, str(Path(__file__).resolve().parent))
import day3  # noqa: E402


def run_day3(
    cwd: Path,
    *args: str,
    env: dict[str, str] | None = None,
) -> subprocess.CompletedProcess[str]:
    run_env = os.environ.copy()
    run_env.pop("SHOP_API_KEY", None)
    if env is not None:
        run_env.update(env)
    return subprocess.run(
        [sys.executable, str(DAY3_SCRIPT), *args],
        cwd=cwd,
        env=run_env,
        capture_output=True,
        text=True,
        timeout=60,
    )


def load_orders(csv_path: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    with csv_path.open("r", encoding="utf-8", newline="") as fh:
        for r in csv.DictReader(fh):
            rows.append({
                "order_id": int(r["order_id"]),
                "date": r["date"],
                "city": r["city"],
                "item": r["item"],
                "quantity": int(r["quantity"]),
                "unit_price": int(r["unit_price"]),
            })
    return rows


def make_reference_server(
    orders: list[dict[str, Any]],
    *,
    api_key: str,
    cors_mode: str = "strict",       # "strict" | "wildcard" | "none" | "allow_all" | "no_api_key_hdr"
    enforce_auth: bool = True,
    enforce_limit: bool = True,
    wrong_revenue: bool = False,
    redirect_admin: bool = False,
    oversized_health: bool = False,
) -> ThreadingHTTPServer:
    """In-test reference implementation of SPEC.md with toggleable bugs."""
    by_id = {o["order_id"]: o for o in orders}
    allowed_origins = {"http://127.0.0.1:5500"}
    req_times: list[float] = []
    lock = threading.Lock()

    class RefHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: Any) -> None:
            return

        def _cors_headers(self, origin: str | None) -> list[tuple[str, str]]:
            if not origin or cors_mode == "none":
                return []
            if cors_mode == "wildcard":
                return [("Access-Control-Allow-Origin", "*")]
            if cors_mode == "allow_all":
                return [("Access-Control-Allow-Origin", origin)]
            if origin in allowed_origins:
                return [("Access-Control-Allow-Origin", origin)]
            return []

        def _send_json(
            self,
            status: int,
            payload: Any,
            *,
            extra: list[tuple[str, str]] | None = None,
        ) -> None:
            body = json.dumps(payload).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            for k, v in (extra or []):
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)

        def do_OPTIONS(self) -> None:  # noqa: N802
            origin = self.headers.get("Origin")
            cors_hdrs = self._cors_headers(origin)
            allow_hdrs = "Content-Type" if cors_mode == "no_api_key_hdr" else "X-API-Key"
            self.send_response(200 if cors_hdrs else 400)
            for k, v in cors_hdrs:
                self.send_header(k, v)
            if cors_hdrs:
                self.send_header("Access-Control-Allow-Methods", "GET")
                self.send_header("Access-Control-Allow-Headers", allow_hdrs)
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_GET(self) -> None:  # noqa: N802
            parsed = urlsplit(self.path)
            path = parsed.path
            qs = parse_qs(parsed.query)
            origin = self.headers.get("Origin")
            cors_hdrs = self._cors_headers(origin)

            if path == "/health":
                if oversized_health:
                    blob = b"x" * (day3.MAX_RESPONSE_BYTES + 128)
                    self.send_response(200)
                    self.send_header("Content-Length", str(len(blob)))
                    self.end_headers()
                    self.wfile.write(blob)
                    return
                self._send_json(200, {"status": "ok"}, extra=cors_hdrs)
                return

            if path == "/stats":
                if enforce_limit:
                    now = time.monotonic()
                    with lock:
                        req_times[:] = [t for t in req_times if now - t < 10.0]
                        if len(req_times) >= 10:
                            self._send_json(
                                429,
                                {"detail": "rate limit exceeded"},
                                extra=cors_hdrs + [("Retry-After", "5")],
                            )
                            return
                        req_times.append(now)

                min_q = 0
                if "min_quantity" in qs:
                    try:
                        min_q = int(qs["min_quantity"][0])
                    except ValueError:
                        self._send_json(422, {"detail": "invalid min_quantity"}, extra=cors_hdrs)
                        return
                    if min_q < 0:
                        self._send_json(422, {"detail": "min_quantity must be >= 0"}, extra=cors_hdrs)
                        return

                city = qs["city"][0] if "city" in qs else None
                matched = [
                    o for o in orders
                    if o["quantity"] >= min_q
                    and (city is None or o["city"].lower() == city.lower())
                ]
                if not matched:
                    self._send_json(404, {"detail": "no matching orders"}, extra=cors_hdrs)
                    return
                revenue = sum(o["quantity"] * o["unit_price"] for o in matched)
                if wrong_revenue:
                    revenue += 1
                item_rev: dict[str, int] = {}
                for o in matched:
                    item_rev[o["item"]] = item_rev.get(o["item"], 0) + o["quantity"] * o["unit_price"]
                top_item = min(item_rev, key=lambda name: (-item_rev[name], name))
                self._send_json(
                    200,
                    {"orders": len(matched), "revenue": revenue, "top_item": top_item},
                    extra=cors_hdrs,
                )
                return

            if path.startswith("/orders/"):
                raw_id = path.removeprefix("/orders/")
                try:
                    oid = int(raw_id)
                except ValueError:
                    self._send_json(422, {"detail": "order_id must be int"}, extra=cors_hdrs)
                    return
                order = by_id.get(oid)
                if order is None:
                    self._send_json(404, {"detail": "no such order"}, extra=cors_hdrs)
                    return
                self._send_json(200, order, extra=cors_hdrs)
                return

            if path == "/admin/summary":
                if redirect_admin:
                    self.send_response(302)
                    self.send_header("Location", "http://127.0.0.1:9999/steal")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                if enforce_auth:
                    provided = self.headers.get("X-API-Key", "")
                    if not hmac.compare_digest(provided.encode(), api_key.encode()):
                        self._send_json(401, {"detail": "missing or wrong key"}, extra=cors_hdrs)
                        return
                rev = sum(o["quantity"] * o["unit_price"] for o in orders)
                self._send_json(200, {"orders": len(orders), "revenue": rev}, extra=cors_hdrs)
                return

            self._send_json(404, {"detail": "not found"}, extra=cors_hdrs)

    return ThreadingHTTPServer(("127.0.0.1", 0), RefHandler)


class _RunningServer:
    def __init__(self, server: ThreadingHTTPServer) -> None:
        self.server = server
        self.port = server.server_address[1]
        self.url = f"http://127.0.0.1:{self.port}"
        self.thread = threading.Thread(target=server.serve_forever, daemon=True)

    def __enter__(self) -> "_RunningServer":
        self.thread.start()
        return self

    def __exit__(self, *_exc: Any) -> None:
        self.server.shutdown()
        self.server.server_close()


def solve_app_log_independently(log_text: str) -> tuple[str, str, int]:
    """Parse app.log from scratch without reading day3 internals."""
    lines = log_text.splitlines()
    errors: list[tuple[str, str]] = []  # (rid, exc_name)
    i = 0
    while i < len(lines):
        m = re.match(r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2},\d{3} ERROR id=([0-9a-f]{8}) ", lines[i])
        if m:
            rid = m.group(1)
            # Walk forward through traceback until the exception line.
            j = i + 1
            while j < len(lines) and not re.match(r"^[A-Za-z_][A-Za-z0-9_.]*:", lines[j]):
                j += 1
            assert j < len(lines), f"Missing exception line for request {rid}"
            exc_name = lines[j].split(":", 1)[0].strip()
            errors.append((rid, exc_name))
            i = j + 1
            continue
        i += 1

    counts: dict[str, int] = {}
    for _rid, exc in errors:
        counts[exc] = counts.get(exc, 0) + 1
    ranked = sorted(counts.items(), key=lambda kv: kv[1], reverse=True)
    assert len(ranked) >= 2 and ranked[0][1] > ranked[1][1], f"Ambiguous error counts: {ranked}"
    inc_exc, inc_count = ranked[0]
    first_rid = next(rid for rid, exc in errors if exc == inc_exc)
    return first_rid, inc_exc, inc_count


def init_git_repo(repo_dir: Path) -> None:
    repo_dir.mkdir(parents=True, exist_ok=True)
    subprocess.run(["git", "init", "-b", "main"], cwd=repo_dir, check=True, capture_output=True)
    subprocess.run(["git", "config", "user.name", "Test Student"], cwd=repo_dir, check=True, capture_output=True)
    subprocess.run(["git", "config", "user.email", "student@example.com"], cwd=repo_dir, check=True, capture_output=True)


def write_fake_gh(bin_dir: Path, payload: object, *, exit_code: int = 0, stderr: str = "") -> None:
    bin_dir.mkdir(parents=True, exist_ok=True)
    gh_path = bin_dir / "gh"
    script = (
        f"#!/usr/bin/env python3\n"
        f"import json, sys\n"
        f"if {exit_code} != 0:\n"
        f"    sys.stderr.write({stderr!r})\n"
        f"    sys.exit({exit_code})\n"
        f"print(json.dumps({payload!r}))\n"
    )
    gh_path.write_text(script, encoding="utf-8")
    gh_path.chmod(gh_path.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)


class Day3Tests(unittest.TestCase):
    SEED = "Student@Example.com"
    API_KEY = "sk_test_0123456789abcdef_secret"

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def _setup_lab(self) -> list[dict[str, Any]]:
        res = run_day3(self.root, "setup", self.SEED)
        self.assertEqual(res.returncode, 0, res.stderr)
        return load_orders(self.root / "lab3" / "orders.csv")

    def test_determinism_and_files(self) -> None:
        d1 = self.root / "d1"
        d2 = self.root / "d2"
        d1.mkdir()
        d2.mkdir()
        self.assertEqual(run_day3(d1, "setup", "alice@example.com").returncode, 0)
        self.assertEqual(run_day3(d2, "setup", "  ALICE@EXAMPLE.COM ").returncode, 0)

        for fname in ("SPEC.md", "orders.csv", "app.log"):
            self.assertEqual(
                (d1 / "lab3" / fname).read_text(encoding="utf-8"),
                (d2 / "lab3" / fname).read_text(encoding="utf-8"),
            )

        orders = load_orders(d1 / "lab3" / "orders.csv")
        self.assertGreaterEqual(len(orders), 280)
        self.assertEqual(len({o["order_id"] for o in orders}), len(orders))
        self.assertGreaterEqual(len({o["city"] for o in orders}), 5)
        self.assertGreaterEqual(len({o["item"] for o in orders}), 5)

        log_lines = (d1 / "lab3" / "app.log").read_text(encoding="utf-8").splitlines()
        self.assertTrue(1400 <= len(log_lines) <= 1650, f"Unexpected log line count: {len(log_lines)}")

    def test_force_safety(self) -> None:
        lab3 = self.root / "lab3"
        lab3.mkdir()
        keep = lab3 / "keep.txt"
        keep.write_text("do not delete", encoding="utf-8")

        self.assertEqual(run_day3(self.root, "setup", "a@b.com", "--force").returncode, 1)
        self.assertTrue(keep.is_file())
        shutil.rmtree(lab3)

        outside = self.root / "outside"
        outside.mkdir()
        lab3.symlink_to(outside)
        self.assertEqual(run_day3(self.root, "setup", "a@b.com", "--force").returncode, 1)
        self.assertTrue(outside.is_dir())
        lab3.unlink()

        self.assertEqual(run_day3(self.root, "setup", "a@b.com").returncode, 0)
        self.assertEqual(run_day3(self.root, "setup", "a@b.com").returncode, 1)
        self.assertEqual(run_day3(self.root, "setup", "b@c.com", "--force").returncode, 0)
        marker = json.loads((lab3 / ".tds_lab3_marker").read_text(encoding="utf-8"))
        self.assertEqual(marker["seed"], "b@c.com")

    def test_page_server_host_check_and_memory_only(self) -> None:
        server = day3.create_page_server(port=0, quiet=True)
        with _RunningServer(server) as srv:
            # Valid request
            conn = http.client.HTTPConnection("127.0.0.1", srv.port, timeout=5)
            conn.request("GET", "/")
            resp = conn.getresponse()
            body = resp.read().decode("utf-8")
            conn.close()
            self.assertEqual(resp.status, 200)
            self.assertIn("http://127.0.0.1:8000", body)
            self.assertIn("/stats", body)
            self.assertIn("Console", body)

            # Bad Host header -> 403
            conn = http.client.HTTPConnection("127.0.0.1", srv.port, timeout=5)
            conn.putrequest("GET", "/", skip_host=True)
            conn.putheader("Host", "evil.example:5500")
            conn.endheaders()
            self.assertEqual(conn.getresponse().status, 403)
            conn.close()

            # Never serve files from disk
            for p in ("/day3.py", "/../day3.py", "/lab3/orders.csv"):
                conn = http.client.HTTPConnection("127.0.0.1", srv.port, timeout=5)
                conn.request("GET", p)
                self.assertEqual(conn.getresponse().status, 404, f"Unexpected status for {p}")
                conn.close()

    def test_page_server_busy_port(self) -> None:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as blocker:
            blocker.bind(("127.0.0.1", 0))
            blocker.listen(1)
            port = blocker.getsockname()[1]
            res = run_day3(self.root, "page", "--port", str(port))
            self.assertEqual(res.returncode, 1)
            self.assertIn("busy", res.stderr.lower())

    def test_reference_server_passes_all_http_checks(self) -> None:
        orders = self._setup_lab()
        env = {"SHOP_API_KEY": self.API_KEY}

        with _RunningServer(make_reference_server(orders, api_key=self.API_KEY)) as srv:
            r_api = run_day3(self.root, "check", "api", srv.url)
            self.assertEqual(r_api.returncode, 0, r_api.stderr)

            r_cors = run_day3(self.root, "check", "cors", srv.url)
            self.assertEqual(r_cors.returncode, 0, r_cors.stderr)

            r_auth = run_day3(self.root, "check", "auth", srv.url, env=env)
            self.assertEqual(r_auth.returncode, 0, r_auth.stderr)
            self.assertNotIn(self.API_KEY, r_auth.stdout + r_auth.stderr)

            # Wait past 10s? No, api check used <= 9 /stats calls and cors used 2; use fresh server for limit.

        with _RunningServer(make_reference_server(orders, api_key=self.API_KEY)) as srv:
            r_lim = run_day3(self.root, "check", "limit", srv.url)
            self.assertEqual(r_lim.returncode, 0, r_lim.stderr)

    def test_broken_servers_fail_each_check(self) -> None:
        orders = self._setup_lab()
        env = {"SHOP_API_KEY": self.API_KEY}

        # Wrong revenue -> check api fails
        with _RunningServer(make_reference_server(orders, api_key=self.API_KEY, wrong_revenue=True)) as srv:
            res = run_day3(self.root, "check", "api", srv.url)
            self.assertEqual(res.returncode, 1)
            self.assertIn("revenue", res.stderr.lower())

        # Oversized body -> fails cleanly
        with _RunningServer(make_reference_server(orders, api_key=self.API_KEY, oversized_health=True)) as srv:
            res = run_day3(self.root, "check", "api", srv.url)
            self.assertEqual(res.returncode, 1)

        # CORS wildcard -> fails
        with _RunningServer(make_reference_server(orders, api_key=self.API_KEY, cors_mode="wildcard")) as srv:
            res = run_day3(self.root, "check", "cors", srv.url)
            self.assertEqual(res.returncode, 1)

        # CORS allow_all (echoes arbitrary origin) -> fails
        with _RunningServer(make_reference_server(orders, api_key=self.API_KEY, cors_mode="allow_all")) as srv:
            res = run_day3(self.root, "check", "cors", srv.url)
            self.assertEqual(res.returncode, 1)

        # CORS missing -> fails
        with _RunningServer(make_reference_server(orders, api_key=self.API_KEY, cors_mode="none")) as srv:
            res = run_day3(self.root, "check", "cors", srv.url)
            self.assertEqual(res.returncode, 1)

        # CORS missing X-API-Key allow header -> fails
        with _RunningServer(make_reference_server(orders, api_key=self.API_KEY, cors_mode="no_api_key_hdr")) as srv:
            res = run_day3(self.root, "check", "cors", srv.url)
            self.assertEqual(res.returncode, 1)

        # No auth -> check auth fails
        with _RunningServer(make_reference_server(orders, api_key=self.API_KEY, enforce_auth=False)) as srv:
            res = run_day3(self.root, "check", "auth", srv.url, env=env)
            self.assertEqual(res.returncode, 1)
            self.assertNotIn(self.API_KEY, res.stdout + res.stderr)

        # Redirect on /admin/summary MUST NOT be followed (and key never printed)
        with _RunningServer(make_reference_server(orders, api_key=self.API_KEY, redirect_admin=True)) as srv:
            res = run_day3(self.root, "check", "auth", srv.url, env=env)
            self.assertEqual(res.returncode, 1)
            self.assertIn("redirect", res.stderr.lower())
            self.assertNotIn(self.API_KEY, res.stdout + res.stderr)

        # No limit -> check limit fails
        with _RunningServer(make_reference_server(orders, api_key=self.API_KEY, enforce_limit=False)) as srv:
            res = run_day3(self.root, "check", "limit", srv.url)
            self.assertEqual(res.returncode, 1)

    def test_url_and_key_guards(self) -> None:
        self._setup_lab()
        # Local checks refuse non-local and https URLs
        for task in ("api", "cors", "limit", "auth"):
            self.assertEqual(run_day3(self.root, "check", task, "http://example.com").returncode, 1)
            self.assertEqual(run_day3(self.root, "check", task, "https://127.0.0.1:8000").returncode, 1)

        # Deploy refuses http URLs
        self.assertEqual(run_day3(self.root, "check", "deploy", "http://127.0.0.1:8000").returncode, 1)

        # Auth refuses missing or short key without echoing it
        self.assertEqual(run_day3(self.root, "check", "auth", "http://127.0.0.1:8000").returncode, 1)
        short = "short_secret_123"
        res_short = run_day3(self.root, "check", "auth", "http://127.0.0.1:8000", env={"SHOP_API_KEY": short})
        self.assertEqual(res_short.returncode, 1)
        self.assertNotIn(short, res_short.stdout + res_short.stderr)

    def test_repo_check_pass_and_leaked_key_fail(self) -> None:
        secret = "shop_live_super_secret_key_987654"
        repo = self.root / "shop_ok"
        init_git_repo(repo)
        (repo / ".gitignore").write_text(".env\n.venv/\n", encoding="utf-8")
        (repo / "main.py").write_text("import os\nKEY = os.environ['SHOP_API_KEY']\n", encoding="utf-8")
        (repo / ".env").write_text(f"SHOP_API_KEY={secret}\n", encoding="utf-8")
        subprocess.run(["git", "add", "."], cwd=repo, check=True, capture_output=True)
        subprocess.run(["git", "commit", "-m", "init"], cwd=repo, check=True, capture_output=True)

        ok = run_day3(self.root, "check", "repo", str(repo))
        self.assertEqual(ok.returncode, 0, ok.stderr)
        self.assertNotIn(secret, ok.stdout + ok.stderr)

        # Leak key in a commit, then remove it in the next commit -> must still FAIL
        bad = self.root / "shop_leak"
        init_git_repo(bad)
        (bad / ".gitignore").write_text(".env\n", encoding="utf-8")
        (bad / ".env").write_text(f"SHOP_API_KEY={secret}\n", encoding="utf-8")
        (bad / "main.py").write_text(f"KEY = '{secret}'\n", encoding="utf-8")
        subprocess.run(["git", "add", "."], cwd=bad, check=True, capture_output=True)
        subprocess.run(["git", "commit", "-m", "accidental leak"], cwd=bad, check=True, capture_output=True)
        (bad / "main.py").write_text("KEY = ''\n", encoding="utf-8")
        subprocess.run(["git", "add", "main.py"], cwd=bad, check=True, capture_output=True)
        subprocess.run(["git", "commit", "-m", "remove leak"], cwd=bad, check=True, capture_output=True)

        res_leak = run_day3(self.root, "check", "repo", str(bad))
        self.assertEqual(res_leak.returncode, 1)
        self.assertNotIn(secret, res_leak.stdout + res_leak.stderr)

        # Tracked .env -> must FAIL
        bad_env = self.root / "shop_env_committed"
        init_git_repo(bad_env)
        (bad_env / ".env").write_text(f"SHOP_API_KEY={secret}\n", encoding="utf-8")
        subprocess.run(["git", "add", ".env"], cwd=bad_env, check=True, capture_output=True)
        subprocess.run(["git", "commit", "-m", "commit env"], cwd=bad_env, check=True, capture_output=True)
        (bad_env / ".gitignore").write_text(".env\n", encoding="utf-8")
        subprocess.run(["git", "add", ".gitignore"], cwd=bad_env, check=True, capture_output=True)
        subprocess.run(["git", "commit", "-m", "add gitignore later"], cwd=bad_env, check=True, capture_output=True)

        res_env = run_day3(self.root, "check", "repo", str(bad_env))
        self.assertEqual(res_env.returncode, 1)
        self.assertNotIn(secret, res_env.stdout + res_env.stderr)

    def test_ci_and_cron_checks_with_fake_gh(self) -> None:
        repo = self.root / "shop_ci"
        wf_dir = repo / ".github" / "workflows"
        wf_dir.mkdir(parents=True)
        (wf_dir / "test.yml").write_text(
            "name: test\n"
            "on:\n"
            "  push:\n"
            "  workflow_dispatch:\n"
            "jobs:\n"
            "  test:\n"
            "    runs-on: ubuntu-latest\n"
            "    steps:\n"
            "      - uses: actions/checkout@v4\n"
            "      - run: uv run pytest -q\n",
            encoding="utf-8",
        )
        (wf_dir / "collect.yml").write_text(
            "name: collect\n"
            "on:\n"
            "  schedule:\n"
            '    - cron: "17 3 * * *"\n'
            "  workflow_dispatch:\n"
            "jobs:\n"
            "  collect:\n"
            "    runs-on: ubuntu-latest\n"
            "    steps:\n"
            "      - run: echo ok\n",
            encoding="utf-8",
        )

        bin_dir = self.root / "fake_bin"
        good_runs = [
            {"conclusion": "success", "event": "push", "createdAt": "2025-10-14T10:10:00Z", "workflowName": "test"},
            {"conclusion": "failure", "event": "push", "createdAt": "2025-10-14T10:05:00Z", "workflowName": "test"},
            {"conclusion": "success", "event": "workflow_dispatch", "createdAt": "2025-10-14T10:12:00Z", "workflowName": "collect"},
        ]
        write_fake_gh(bin_dir, good_runs)
        env_ok = {"PATH": f"{bin_dir}:{os.environ.get('PATH', '')}"}
        r_ci = run_day3(self.root, "check", "ci", str(repo), env=env_ok)
        self.assertEqual(r_ci.returncode, 0, r_ci.stderr)
        r_cron = run_day3(self.root, "check", "cron", str(repo), env=env_ok)
        self.assertEqual(r_cron.returncode, 0, r_cron.stderr)

        # Success BEFORE failure (wrong order) -> check ci fails
        wrong_order = [
            {"conclusion": "failure", "event": "push", "createdAt": "2025-10-14T10:20:00Z", "workflowName": "test"},
            {"conclusion": "success", "event": "push", "createdAt": "2025-10-14T10:05:00Z", "workflowName": "test"},
        ]
        write_fake_gh(bin_dir, wrong_order)
        self.assertEqual(run_day3(self.root, "check", "ci", str(repo), env=env_ok).returncode, 1)

        # No schedule/workflow_dispatch success -> check cron fails
        self.assertEqual(run_day3(self.root, "check", "cron", str(repo), env=env_ok).returncode, 1)

        # gh not signed in -> friendly error
        write_fake_gh(bin_dir, [], exit_code=1, stderr="To get started with GitHub CLI, please run: gh auth login\n")
        r_noauth = run_day3(self.root, "check", "ci", str(repo), env=env_ok)
        self.assertEqual(r_noauth.returncode, 1)
        self.assertIn("gh auth login", r_noauth.stderr)

        # gh missing from PATH -> friendly error
        empty_bin = self.root / "empty_bin"
        empty_bin.mkdir()
        r_nogh = run_day3(self.root, "check", "ci", str(repo), env={"PATH": str(empty_bin)})
        self.assertEqual(r_nogh.returncode, 1)
        self.assertIn("gh", r_nogh.stderr.lower())

    def test_logs_solved_independently(self) -> None:
        for seed in ("alice@example.com", "bob@example.com", "carol@example.com", "dave@example.com"):
            sub = self.root / seed.split("@")[0]
            sub.mkdir()
            self.assertEqual(run_day3(sub, "setup", seed).returncode, 0)
            log_text = (sub / "lab3" / "app.log").read_text(encoding="utf-8")

            # Verify every non-traceback line carries id=XXXXXXXX
            for line in log_text.splitlines():
                if (
                    line.startswith("Traceback ")
                    or line.startswith("  ")
                    or re.match(r"^[A-Za-z_][A-Za-z0-9_.]*:", line)
                ):
                    self.assertNotIn("id=", line)
                else:
                    self.assertRegex(line, r"\bid=[0-9a-f]{8}\b")

            first_rid, exc_name, count = solve_app_log_independently(log_text)
            self.assertGreaterEqual(count, 10)
            ok = run_day3(sub, "check", "logs", first_rid, exc_name, str(count))
            self.assertEqual(ok.returncode, 0, ok.stderr)

            # Wrong values fail
            self.assertEqual(run_day3(sub, "check", "logs", "00000000", exc_name, str(count)).returncode, 1)
            self.assertEqual(run_day3(sub, "check", "logs", first_rid, "RuntimeError", str(count)).returncode, 1)
            self.assertEqual(run_day3(sub, "check", "logs", first_rid, exc_name, str(count + 1)).returncode, 1)


if __name__ == "__main__":
    unittest.main()
