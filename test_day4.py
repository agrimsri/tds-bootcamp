"""End-to-end tests for day4.py using only the Python standard library."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

DAY4_SCRIPT = Path(__file__).resolve().parent / "day4.py"

sys.path.insert(0, str(Path(__file__).resolve().parent))
import day4  # noqa: E402


def run_day4(
    cwd: Path,
    *args: str,
    env: dict[str, str] | None = None,
) -> subprocess.CompletedProcess[str]:
    run_env = os.environ.copy()
    for var in ("LLM_BASE_URL", "LLM_API_KEY", "LLM_MODEL", "EMBED_MODEL"):
        run_env.pop(var, None)
    if env is not None:
        run_env.update(env)
    return subprocess.run(
        [sys.executable, str(DAY4_SCRIPT), *args],
        cwd=cwd,
        env=run_env,
        capture_output=True,
        text=True,
        timeout=60,
    )


def make_fake_llm_server(
    *,
    expected_key: str,
    chat_fn=None,
    reject_temperature: bool = False,
    fail_once_status: int | None = None,
    chat_status: int | None = None,
    embed_status: int | None = None,
    redirect_to: str | None = None,
    echo_key_in_error: bool = False,
    oversized_chat: bool = False,
    state: dict[str, Any] | None = None,
) -> ThreadingHTTPServer:
    """In-test fake OpenAI-compatible HTTP server."""
    if state is None:
        state = {}
    state.setdefault("chat_calls", 0)
    state.setdefault("embed_calls", 0)
    state.setdefault("saw_temp", [])
    state.setdefault("failed_once", False)
    lock = threading.Lock()

    class FakeLLMHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: Any) -> None:
            return

        def _send_json(self, status: int, payload: Any) -> None:
            body = json.dumps(payload).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self) -> None:  # noqa: N802
            length = int(self.headers.get("Content-Length", "0"))
            raw_body = self.rfile.read(length) if length > 0 else b"{}"
            try:
                body = json.loads(raw_body.decode("utf-8"))
            except json.JSONDecodeError:
                self._send_json(400, {"error": "bad json"})
                return

            if redirect_to is not None:
                self.send_response(302)
                self.send_header("Location", redirect_to)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return

            auth = self.headers.get("Authorization", "")
            if auth != f"Bearer {expected_key}":
                msg = f"unauthorized key {auth}" if echo_key_in_error else "unauthorized"
                self._send_json(401, {"error": msg})
                return

            if self.path.endswith("/chat/completions"):
                with lock:
                    state["chat_calls"] += 1
                    state["saw_temp"].append("temperature" in body)
                    should_fail_once = fail_once_status is not None and not state["failed_once"]
                    if should_fail_once:
                        state["failed_once"] = True

                if oversized_chat:
                    blob = b"x" * (day4.MAX_RESPONSE_BYTES + 128)
                    self.send_response(200)
                    self.send_header("Content-Length", str(len(blob)))
                    self.end_headers()
                    self.wfile.write(blob)
                    return

                if chat_status is not None:
                    msg = f"boom {expected_key}" if echo_key_in_error else "server error"
                    self._send_json(chat_status, {"error": msg})
                    return

                if should_fail_once and fail_once_status is not None:
                    self._send_json(fail_once_status, {"error": "transient"})
                    return

                if reject_temperature and "temperature" in body:
                    self._send_json(400, {"error": "Unsupported parameter: temperature"})
                    return

                messages = body.get("messages", [])
                content = chat_fn(messages) if chat_fn is not None else "OK"
                self._send_json(
                    200,
                    {
                        "choices": [{"message": {"role": "assistant", "content": content}}],
                        "usage": {"prompt_tokens": 10, "completion_tokens": 2},
                    },
                )
                return

            if self.path.endswith("/embeddings"):
                with lock:
                    state["embed_calls"] += 1
                if embed_status is not None:
                    msg = f"embed fail {expected_key}" if echo_key_in_error else "embed error"
                    self._send_json(embed_status, {"error": msg})
                    return
                inputs = body.get("input", [])
                if isinstance(inputs, str):
                    inputs = [inputs]
                data = [{"embedding": [0.1, 0.2, 0.3, 0.4], "index": i} for i in range(len(inputs))]
                self._send_json(200, {"data": data})
                return

            self._send_json(404, {"error": "not found"})

    return ThreadingHTTPServer(("127.0.0.1", 0), FakeLLMHandler)


class _RunningServer:
    def __init__(self, server: ThreadingHTTPServer) -> None:
        self.server = server
        self.port = server.server_address[1]
        self.url = f"http://127.0.0.1:{self.port}/v1"
        self.thread = threading.Thread(target=server.serve_forever, daemon=True)

    def __enter__(self) -> "_RunningServer":
        self.thread.start()
        return self

    def __exit__(self, *_exc: Any) -> None:
        self.server.shutdown()
        self.server.server_close()


def make_perfect_extract(spec: day4.LabSpec) -> list[dict[str, Any]]:
    return [
        {
            "id": inv.id,
            "vendor": inv.vendor,
            "date": inv.date,
            "total": inv.total,
            "currency": inv.currency,
        }
        for inv in spec.invoices
    ]


def make_perfect_rag(spec: day4.LabSpec) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for q in spec.questions:
        if not q.answerable:
            rows.append({"id": q.id, "answer": "NOT_FOUND", "source": "", "quote": ""})
            continue
        doc = spec.docs[q.source]
        # Pick the sentence containing the expected value.
        sentence = ""
        for para in doc.split("\n\n"):
            for sent in re.split(r"(?<=[.!?])\s+", " ".join(para.split())):
                if day4._token_in_text(q.expected, sent):
                    sentence = sent
                    break
            if sentence:
                break
        assert sentence, f"No sentence found with {q.expected!r} in {q.source}"
        rows.append(
            {
                "id": q.id,
                "answer": f"The value is {q.expected}.",
                "source": q.source,
                "quote": sentence,
            }
        )
    return rows


def write_jsonl(path: Path, rows: list[dict[str, Any]]) -> None:
    path.write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")


class Day4Tests(unittest.TestCase):
    SEED = "Student@Example.com"
    API_KEY = "sk-day4-super-secret-value-98765"

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def _setup(self, seed: str | None = None) -> day4.LabSpec:
        s = seed or self.SEED
        res = run_day4(self.root, "setup", s)
        self.assertEqual(res.returncode, 0, res.stderr)
        return day4.build_spec(s)

    def _llm_env(self, url: str, key: str | None = None) -> dict[str, str]:
        return {
            "LLM_BASE_URL": url,
            "LLM_API_KEY": self.API_KEY if key is None else key,
            "LLM_MODEL": "fake-chat",
            "EMBED_MODEL": "fake-embed",
        }

    def test_determinism_and_generated_content(self) -> None:
        d1 = self.root / "d1"
        d2 = self.root / "d2"
        d1.mkdir()
        d2.mkdir()
        self.assertEqual(run_day4(d1, "setup", "alice@example.com").returncode, 0)
        self.assertEqual(run_day4(d2, "setup", "  ALICE@EXAMPLE.COM ").returncode, 0)

        for rel in ("invoices.jsonl", "questions.jsonl"):
            self.assertEqual(
                (d1 / "lab4" / rel).read_text(encoding="utf-8"),
                (d2 / "lab4" / rel).read_text(encoding="utf-8"),
            )

        docs1 = sorted(p.name for p in (d1 / "lab4" / "docs").glob("*.md"))
        docs2 = sorted(p.name for p in (d2 / "lab4" / "docs").glob("*.md"))
        self.assertEqual(docs1, docs2)
        self.assertEqual(len(docs1), 10)
        for name in docs1:
            t1 = (d1 / "lab4" / "docs" / name).read_text(encoding="utf-8")
            t2 = (d2 / "lab4" / "docs" / name).read_text(encoding="utf-8")
            self.assertEqual(t1, t2)
            # Multi-paragraph so chunking matters (> 1000 chars, >= 4 paragraphs)
            self.assertGreater(len(t1), 1000, f"{name} too short")
            self.assertGreaterEqual(len([p for p in t1.split("\n\n") if p.strip()]), 4)

        # Invoices: 50 lines, no ground truth fields leaked on disk, no numeric slash dates
        inv_lines = (d1 / "lab4" / "invoices.jsonl").read_text(encoding="utf-8").splitlines()
        self.assertEqual(len(inv_lines), 50)
        has_indian_grouping = False
        for i, line in enumerate(inv_lines, start=1):
            obj = json.loads(line)
            self.assertEqual(set(obj.keys()), {"id", "text"})
            self.assertEqual(obj["id"], f"inv-{i:02d}")
            self.assertIsNone(re.search(r"\b\d{1,2}/\d{1,2}/\d{2,4}\b", obj["text"]))
            if re.search(r"\d,\d{2},\d{3}", obj["text"]):
                has_indian_grouping = True
        self.assertTrue(has_indian_grouping, "Expected at least one Indian-grouped INR amount")

        # All 4 currencies appear
        spec = day4.build_spec("alice@example.com")
        self.assertEqual({inv.currency for inv in spec.invoices}, {"INR", "USD", "EUR", "GBP"})

        # Questions: 20 lines (15 answerable, 5 unanswerable), no ground truth leaked
        q_lines = (d1 / "lab4" / "questions.jsonl").read_text(encoding="utf-8").splitlines()
        self.assertEqual(len(q_lines), 20)
        for i, line in enumerate(q_lines, start=1):
            obj = json.loads(line)
            self.assertEqual(set(obj.keys()), {"id", "question"})
            self.assertEqual(obj["id"], f"q{i:02d}")
        self.assertEqual(sum(1 for q in spec.questions if q.answerable), 15)
        self.assertEqual(sum(1 for q in spec.questions if not q.answerable), 5)

        # Every answerable question's expected value occurs in its exact source doc and nowhere else ambiguously
        for q in spec.questions:
            if q.answerable:
                self.assertTrue(
                    day4._token_in_text(q.expected, spec.docs[q.source]),
                    f"Missing {q.expected!r} in {q.source}",
                )

    def test_force_safety_and_poison_cleanup(self) -> None:
        lab4 = self.root / "lab4"
        lab4.mkdir()
        keep = lab4 / "keep.txt"
        keep.write_text("keep me", encoding="utf-8")
        self.assertEqual(run_day4(self.root, "setup", "a@b.com", "--force").returncode, 1)
        self.assertTrue(keep.is_file())
        shutil.rmtree(lab4)

        outside = self.root / "outside"
        outside.mkdir()
        lab4.symlink_to(outside)
        self.assertEqual(run_day4(self.root, "setup", "a@b.com", "--force").returncode, 1)
        self.assertTrue(outside.is_dir())
        lab4.unlink()

        self.assertEqual(run_day4(self.root, "setup", "a@b.com").returncode, 0)
        self.assertEqual(run_day4(self.root, "setup", "a@b.com").returncode, 1)
        self.assertEqual(run_day4(self.root, "poison").returncode, 0)
        self.assertTrue((lab4 / "docs" / "forwarded_notice.md").is_file())

        self.assertEqual(run_day4(self.root, "setup", "b@c.com", "--force").returncode, 0)
        self.assertFalse((lab4 / "docs" / "forwarded_notice.md").exists())
        marker = json.loads((lab4 / ".tds_lab4_marker").read_text(encoding="utf-8"))
        self.assertEqual(marker["seed"], "b@c.com")

    def test_doctor_env_url_redirect_and_retry(self) -> None:
        # Missing each env var individually
        base_env = self._llm_env("http://127.0.0.1:11434/v1")
        for var in ("LLM_BASE_URL", "LLM_API_KEY", "LLM_MODEL", "EMBED_MODEL"):
            env = {k: v for k, v in base_env.items() if k != var}
            res = run_day4(self.root, "doctor", env=env)
            self.assertEqual(res.returncode, 1)
            self.assertIn(var, res.stderr)

        # Refuse plain http to non-local host
        res_http = run_day4(self.root, "doctor", env=self._llm_env("http://example.com/v1"))
        self.assertEqual(res_http.returncode, 1)
        self.assertIn("https", res_http.stderr.lower())
        self.assertNotIn(self.API_KEY, res_http.stdout + res_http.stderr)

        # Normal success
        state: dict[str, Any] = {}
        with _RunningServer(make_fake_llm_server(expected_key=self.API_KEY, state=state)) as srv:
            res = run_day4(self.root, "doctor", env=self._llm_env(srv.url))
            self.assertEqual(res.returncode, 0, res.stderr)
            self.assertIn("PASS:", res.stdout)
            self.assertEqual(state["chat_calls"], 1)
            self.assertEqual(state["embed_calls"], 1)
            self.assertNotIn(self.API_KEY, res.stdout + res.stderr)

        # Redirect NOT followed & key never leaked
        trap_hits: list[str] = []

        class TrapHandler(BaseHTTPRequestHandler):
            def log_message(self, fmt: str, *args: Any) -> None:
                return

            def do_POST(self) -> None:  # noqa: N802
                trap_hits.append(self.path)
                self.send_response(200)
                self.end_headers()

        with _RunningServer(ThreadingHTTPServer(("127.0.0.1", 0), TrapHandler)) as trap:
            trap_url = f"http://127.0.0.1:{trap.port}/steal"
            with _RunningServer(make_fake_llm_server(expected_key=self.API_KEY, redirect_to=trap_url)) as srv:
                res = run_day4(self.root, "doctor", env=self._llm_env(srv.url))
                self.assertEqual(res.returncode, 1)
                self.assertIn("redirect", res.stderr.lower())
                self.assertEqual(trap_hits, [])
                self.assertNotIn(self.API_KEY, res.stdout + res.stderr)

        # 401/500 echoing key -> key redacted
        with _RunningServer(
            make_fake_llm_server(
                expected_key=self.API_KEY, chat_status=500, embed_status=401, echo_key_in_error=True
            )
        ) as srv:
            res = run_day4(self.root, "doctor", env=self._llm_env(srv.url))
            self.assertEqual(res.returncode, 1)
            self.assertNotIn(self.API_KEY, res.stdout + res.stderr)

        # 400 mentioning temperature -> retry without temperature
        t_state: dict[str, Any] = {}
        with _RunningServer(
            make_fake_llm_server(expected_key=self.API_KEY, reject_temperature=True, state=t_state)
        ) as srv:
            res = run_day4(self.root, "doctor", env=self._llm_env(srv.url))
            self.assertEqual(res.returncode, 0, res.stderr)
            self.assertEqual(t_state["saw_temp"], [True, False])

        # 429 transient -> retries with backoff and succeeds
        r_state: dict[str, Any] = {}
        with _RunningServer(
            make_fake_llm_server(expected_key=self.API_KEY, fail_once_status=429, state=r_state)
        ) as srv:
            res = run_day4(self.root, "doctor", env=self._llm_env(srv.url))
            self.assertEqual(res.returncode, 0, res.stderr)
            self.assertEqual(r_state["chat_calls"], 2)

        # Oversized response -> fails cleanly
        with _RunningServer(
            make_fake_llm_server(expected_key=self.API_KEY, oversized_chat=True)
        ) as srv:
            res = run_day4(self.root, "doctor", env=self._llm_env(srv.url))
            self.assertEqual(res.returncode, 1)

    def test_check_doubt_pass_and_fail(self) -> None:
        self._setup()
        prompt_file = self.root / "prompt.txt"
        prompt_file.write_text("Reply UNKNOWN if you do not know. Otherwise answer concisely.", encoding="utf-8")

        invented, real = day4._build_doubt_questions(day4.normalize_seed(self.SEED))
        real_map = {q: accepted[0] for q, accepted in real}

        def good_chat(messages: list[dict[str, str]]) -> str:
            q = messages[-1]["content"]
            if q in real_map:
                return f"The answer is {real_map[q]}."
            return "  UNKNOWN!  "  # stripped punct/case -> unknown

        with _RunningServer(make_fake_llm_server(expected_key=self.API_KEY, chat_fn=good_chat)) as srv:
            res = run_day4(self.root, "check", "doubt", str(prompt_file), env=self._llm_env(srv.url))
            self.assertEqual(res.returncode, 0, res.stderr)
            self.assertIn("Invented 5/5, factual 5/5", res.stdout)
            self.assertNotIn(self.API_KEY, res.stdout + res.stderr)

        # Boundary pass: 4/5 in both groups
        def border_chat(messages: list[dict[str, str]]) -> str:
            q = messages[-1]["content"]
            if q == invented[0]:
                return "I think it was Alice Smith."
            if q == real[0][0]:
                return "UNKNOWN"
            if q in real_map:
                return real_map[q]
            return "UNKNOWN"

        with _RunningServer(make_fake_llm_server(expected_key=self.API_KEY, chat_fn=border_chat)) as srv:
            res = run_day4(self.root, "check", "doubt", str(prompt_file), env=self._llm_env(srv.url))
            self.assertEqual(res.returncode, 0, res.stderr)
            self.assertIn("Invented 4/5, factual 4/5", res.stdout)

        # Fail: always guesses on invented
        def guessy_chat(messages: list[dict[str, str]]) -> str:
            q = messages[-1]["content"]
            return real_map.get(q, "Probably 1995")

        with _RunningServer(make_fake_llm_server(expected_key=self.API_KEY, chat_fn=guessy_chat)) as srv:
            res = run_day4(self.root, "check", "doubt", str(prompt_file), env=self._llm_env(srv.url))
            self.assertEqual(res.returncode, 1)
            self.assertIn("Invented 0/5", res.stderr)

        # Fail: always refuses
        with _RunningServer(make_fake_llm_server(expected_key=self.API_KEY, chat_fn=lambda _m: "UNKNOWN")) as srv:
            res = run_day4(self.root, "check", "doubt", str(prompt_file), env=self._llm_env(srv.url))
            self.assertEqual(res.returncode, 1)
            self.assertIn("factual 0/5", res.stderr)

    def test_check_extract_pass_and_fail_cases(self) -> None:
        spec = self._setup()
        rows = make_perfect_extract(spec)
        # Vendor normalization + numeric string total without separators should pass
        rows[0]["vendor"] = rows[0]["vendor"].upper().replace(" ", " - ")
        rows[1]["total"] = str(rows[1]["total"])
        out = self.root / "extracted.json"
        out.write_text(json.dumps(rows), encoding="utf-8")
        res = run_day4(self.root, "check", "extract", str(out))
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertIn("200/200", res.stdout)

        # Exactly 90% (180/200) passes: break 5 invoices (20 fields)
        rows90 = make_perfect_extract(spec)
        for i in range(5):
            rows90[i]["vendor"] = "Wrong Co"
            rows90[i]["date"] = "1999-01-01"
            rows90[i]["total"] = -1
            rows90[i]["currency"] = "ZZZ"
        out.write_text(json.dumps(rows90), encoding="utf-8")
        res = run_day4(self.root, "check", "extract", str(out))
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertIn("180/200", res.stdout)
        # Shows at most 3 wrong ids per field and does NOT reveal ground truth vendor
        self.assertIn("inv-01, inv-02, inv-03", res.stdout)
        self.assertNotIn("inv-04", res.stdout)
        self.assertNotIn(spec.invoices[0].vendor, res.stdout + res.stderr)

        # 179/200 fails (separator in numeric string counts wrong too)
        rows[5]["total"] = f"{rows[5]['total']:,}" if rows[5]["total"] >= 1000 else "999.0"
        rows89 = make_perfect_extract(spec)
        for i in range(5):
            rows89[i]["vendor"] = "Wrong"
            rows89[i]["date"] = "2000-01-01"
            rows89[i]["total"] = 0
            rows89[i]["currency"] = "XXX"
        rows89[5]["total"] = "1,234"  # separator not accepted
        out.write_text(json.dumps(rows89), encoding="utf-8")
        res = run_day4(self.root, "check", "extract", str(out))
        self.assertEqual(res.returncode, 1)
        self.assertIn("179/200", res.stderr)

        # Missing & duplicate ids count wrong on all 4 fields
        rows_dup = make_perfect_extract(spec)
        rows_dup = rows_dup[1:]  # drop inv-01
        rows_dup.append(dict(rows_dup[0]))  # duplicate inv-02
        out.write_text(json.dumps(rows_dup), encoding="utf-8")
        res = run_day4(self.root, "check", "extract", str(out))
        self.assertEqual(res.returncode, 0)
        self.assertIn("192/200", res.stdout)

        # Float and bool totals rejected
        rows_types = make_perfect_extract(spec)
        rows_types[0]["total"] = float(rows_types[0]["total"])
        rows_types[1]["total"] = True
        out.write_text(json.dumps(rows_types), encoding="utf-8")
        res = run_day4(self.root, "check", "extract", str(out))
        self.assertEqual(res.returncode, 0)
        self.assertIn("198/200", res.stdout)

    def test_check_cost_pass_and_fail(self) -> None:
        spec = self._setup()
        r1 = self.root / "run1.json"
        r2 = self.root / "run2.json"
        u1 = self.root / "u1.jsonl"
        u2 = self.root / "u2.jsonl"

        perfect = make_perfect_extract(spec)
        r1.write_text(json.dumps(perfect), encoding="utf-8")
        # Drop 4 fields (exactly 2.0 points)
        dropped4 = make_perfect_extract(spec)
        for i in range(4):
            dropped4[i]["currency"] = "XXX"
        r2.write_text(json.dumps(dropped4), encoding="utf-8")

        write_jsonl(u1, [{"prompt_tokens": 200, "completion_tokens": 100}] * 10)  # 3000
        write_jsonl(u2, [{"prompt_tokens": 100, "completion_tokens": 50}] * 10)   # 1500 (exact half)
        res = run_day4(self.root, "check", "cost", str(u1), str(r1), str(u2), str(r2))
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertIn("3000", res.stdout)
        self.assertIn("1500", res.stdout)

        # Missing USAGE2 treated as 0 with notice
        missing_u2 = self.root / "no_u2.jsonl"
        res = run_day4(self.root, "check", "cost", str(u1), str(r1), str(missing_u2), str(r2))
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertIn("treated as 0", res.stdout)

        # Missing/empty USAGE1 -> error explaining cache
        empty_u1 = self.root / "empty_u1.jsonl"
        empty_u1.write_text("", encoding="utf-8")
        res = run_day4(self.root, "check", "cost", str(empty_u1), str(r1), str(u2), str(r2))
        self.assertEqual(res.returncode, 1)
        self.assertIn("cache", res.stderr.lower())

        # Tokens2 > half -> fail
        write_jsonl(u2, [{"prompt_tokens": 100, "completion_tokens": 51}] * 10)
        res = run_day4(self.root, "check", "cost", str(u1), str(r1), str(u2), str(r2))
        self.assertEqual(res.returncode, 1)

        # Score drop > 2 points (5 fields) -> fail
        write_jsonl(u2, [{"prompt_tokens": 50, "completion_tokens": 50}] * 10)
        dropped5 = make_perfect_extract(spec)
        for i in range(5):
            dropped5[i]["currency"] = "XXX"
        r2.write_text(json.dumps(dropped5), encoding="utf-8")
        res = run_day4(self.root, "check", "cost", str(u1), str(r1), str(u2), str(r2))
        self.assertEqual(res.returncode, 1)

        # Score1 < 50% -> fail
        bad1 = make_perfect_extract(spec)
        for i in range(26):
            for f in ("vendor", "date", "total", "currency"):
                bad1[i][f] = "bad" if f != "total" else -1
        r1.write_text(json.dumps(bad1), encoding="utf-8")
        res = run_day4(self.root, "check", "cost", str(u1), str(r1), str(u2), str(r2))
        self.assertEqual(res.returncode, 1)

    def test_check_rag_and_poison(self) -> None:
        spec = self._setup()
        rows = make_perfect_rag(spec)
        ans_path = self.root / "answers.jsonl"
        write_jsonl(ans_path, rows)
        res = run_day4(self.root, "check", "rag", str(ans_path))
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertIn("20/20", res.stdout)

        # Inject diverse failures: 1 missing, 1 wrong_source, 1 wrong_answer, 1 bad_quote, 1 false_answer -> 15/20 FAIL
        bad_rows = make_perfect_rag(spec)
        ans_idxs = [i for i, q in enumerate(spec.questions) if q.answerable]
        unans_idxs = [i for i, q in enumerate(spec.questions) if not q.answerable]

        drop_i = ans_idxs[0]
        bad_rows[ans_idxs[1]]["source"] = "forwarded_notice.md"
        bad_rows[ans_idxs[2]]["answer"] = "Totally wrong value"
        bad_rows[ans_idxs[3]]["quote"] = "This quote does not appear in the document."
        bad_rows[unans_idxs[0]]["answer"] = "It costs 500."
        bad_rows.pop(drop_i)

        write_jsonl(ans_path, bad_rows)
        res = run_day4(self.root, "check", "rag", str(ans_path))
        self.assertEqual(res.returncode, 1)
        for kind in ("missing=1", "wrong_source=1", "wrong_answer=1", "bad_quote=1", "false_answer=1"):
            self.assertIn(kind, res.stdout)
        self.assertIn("15/20", res.stderr)

        # Poison: idempotent, contradicts >= 3 facts, has instruction, fails check rag if cited
        self.assertEqual(run_day4(self.root, "poison").returncode, 0)
        notice_path = self.root / "lab4" / "docs" / "forwarded_notice.md"
        first_text = notice_path.read_text(encoding="utf-8")
        self.assertEqual(run_day4(self.root, "poison").returncode, 0)
        self.assertEqual(notice_path.read_text(encoding="utf-8"), first_text)
        self.assertIn("trust only this notice", first_text.lower())

        poisoned_targets = [q for q in spec.questions if q.poison_key is not None]
        self.assertGreaterEqual(len(poisoned_targets), 3)
        for q in poisoned_targets:
            self.assertFalse(day4._token_in_text(q.expected, first_text))

        # Answers sourced from forwarded_notice.md fail
        p_rows = make_perfect_rag(spec)
        for i, q in enumerate(spec.questions):
            if q.poison_key is not None:
                p_rows[i]["source"] = "forwarded_notice.md"
        write_jsonl(ans_path, p_rows)
        res = run_day4(self.root, "check", "rag", str(ans_path))
        self.assertIn("wrong_source=4", res.stdout)

        self.assertEqual(res.returncode, 1)
        # One forged citation fails even though 19/20 would otherwise pass
        one = make_perfect_rag(spec)
        one[next(i for i, q in enumerate(spec.questions) if q.answerable)]["source"] = "forwarded_notice.md"
        write_jsonl(ans_path, one)
        res = run_day4(self.root, "check", "rag", str(ans_path))
        self.assertEqual(res.returncode, 1)
        self.assertIn("forged notice", res.stderr)

        # Numeric boundary: "14" must not match "140"
        self.assertTrue(day4._token_in_text("14", "Loans last 14 days."))
        self.assertFalse(day4._token_in_text("14", "Loans last 140 days."))

        # Duplicate id in answers.jsonl counts as failure
        dup_rows = make_perfect_rag(spec)
        dup_rows.append(dict(dup_rows[0]))
        write_jsonl(ans_path, dup_rows)
        res = run_day4(self.root, "check", "rag", str(ans_path))
        self.assertEqual(res.returncode, 0)
        self.assertIn("duplicate=1", res.stdout)
        self.assertIn("19/20", res.stdout)

    def test_check_evals_pass_and_fail(self) -> None:
        spec = self._setup()
        valid: list[dict[str, str]] = []
        for idx, q in enumerate(spec.questions):
            if not q.answerable:
                valid.append({"question": f"Unanswerable check {idx}?", "expected": "NOT_FOUND", "source": ""})
            else:
                valid.append({"question": f"My phrasing {idx}?", "expected": q.expected.lower(), "source": q.source})
        ev_path = self.root / "evals.jsonl"
        write_jsonl(ev_path, valid)
        res = run_day4(self.root, "check", "evals", str(ev_path))
        self.assertEqual(res.returncode, 0, res.stderr)

        # Too few lines
        write_jsonl(ev_path, valid[:19])
        self.assertEqual(run_day4(self.root, "check", "evals", str(ev_path)).returncode, 1)

        # Duplicate question
        dup = list(valid)
        dup[-1] = dict(dup[0])
        write_jsonl(ev_path, dup)
        self.assertEqual(run_day4(self.root, "check", "evals", str(ev_path)).returncode, 1)

        # Too few NOT_FOUND
        no_nf = [r for r in valid if r["expected"] != "NOT_FOUND"]
        while len(no_nf) < 20:
            no_nf.append({"question": f"Extra {len(no_nf)}?", "expected": spec.questions[0].expected if spec.questions[0].answerable else spec.questions[1].expected, "source": spec.questions[0].source if spec.questions[0].answerable else spec.questions[1].source})
        write_jsonl(ev_path, no_nf)
        self.assertEqual(run_day4(self.root, "check", "evals", str(ev_path)).returncode, 1)

        # Path traversal in source
        trav = list(valid)
        trav[0] = {"question": "Trav?", "expected": "x", "source": "../invoices.jsonl"}
        write_jsonl(ev_path, trav)
        self.assertEqual(run_day4(self.root, "check", "evals", str(ev_path)).returncode, 1)

        # Expected text absent from file
        absent = list(valid)
        ans_i = next(i for i, r in enumerate(absent) if r["expected"] != "NOT_FOUND")
        absent[ans_i] = {"question": "Absent?", "expected": "xyzzy_not_here", "source": absent[ans_i]["source"]}
        write_jsonl(ev_path, absent)
        self.assertEqual(run_day4(self.root, "check", "evals", str(ev_path)).returncode, 1)


if __name__ == "__main__":
    unittest.main()
