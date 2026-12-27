"""End-to-end tests for lab.py using only the Python standard library."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

LAB_SCRIPT = Path(__file__).resolve().parent / "lab.py"


def run_lab(cwd: Path, *args: str, env: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(LAB_SCRIPT), *args],
        cwd=cwd,
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
    )


def run_git(repo: Path, *args: str) -> subprocess.CompletedProcess[str]:
    env = os.environ.copy()
    env["GIT_CONFIG_NOSYSTEM"] = "1"
    env["GIT_TERMINAL_PROMPT"] = "0"
    return subprocess.run(
        ["git", "-c", "commit.gpgsign=false", "-c", f"core.hooksPath={repo / '.git' / 'empty-hooks'}", *args],
        cwd=repo,
        env=env,
        capture_output=True,
        text=True,
        check=True,
    )


class LabWorkflowTests(unittest.TestCase):
    SEED = "Student@Example.com"

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_full_lifecycle_fail_then_solve_then_pass(self) -> None:
        # Setup succeeds
        res = run_lab(self.root, "setup", f"  {self.SEED}  ")
        self.assertEqual(res.returncode, 0, res.stderr + res.stdout)
        lab_dir = self.root / "lab"
        self.assertTrue((lab_dir / ".tds_lab_marker").is_file())

        # Photo count and naming format check
        photo_files = list((lab_dir / "photos").iterdir())
        self.assertEqual(len(photo_files), 500)
        pat = re.compile(r"^IMG (\d{2})-(\d{2})-(\d{4}) ([a-z]+) \((\d+)\)\.txt$")
        seen_nums = set()
        contents = set()
        for pf in photo_files:
            m = pat.match(pf.name)
            self.assertIsNotNone(m, f"Bad photo name: {pf.name}")
            day, month, year, _place, num = m.groups()
            self.assertGreater(int(day), 12)
            self.assertLessEqual(int(day), 28)
            self.assertTrue(1 <= int(month) <= 12)
            seen_nums.add(int(num))
            contents.add(pf.read_text(encoding="utf-8"))
        self.assertEqual(seen_nums, set(range(1, 501)))
        self.assertEqual(len(contents), 500)

        # Every check fails when unsolved
        self.assertEqual(run_lab(self.root, "check", "rename").returncode, 1)
        self.assertEqual(run_lab(self.root, "check", "log", "10.0.0.1", "0").returncode, 1)
        self.assertEqual(run_lab(self.root, "check", "log", "10.0.0.1", "notanumber").returncode, 1)
        empty_cast = self.root / "empty.cast"
        empty_cast.write_text("", encoding="utf-8")
        self.assertEqual(run_lab(self.root, "check", "record", str(empty_cast)).returncode, 1)
        self.assertEqual(run_lab(self.root, "check", "record", str(self.root / "missing.cast")).returncode, 1)
        self.assertEqual(run_lab(self.root, "check", "fix").returncode, 1)
        self.assertEqual(run_lab(self.root, "check", "bisect", "abc").returncode, 1)
        self.assertEqual(run_lab(self.root, "check", "bisect", "0000000").returncode, 1)
        self.assertEqual(run_lab(self.root, "check", "conflict").returncode, 1)
        self.assertEqual(run_lab(self.root, "check", "secret", "WRONG").returncode, 1)
        self.assertEqual(run_lab(self.root, "check", "secret", "FAKE-KEY-0000000000000000").returncode, 1)

        # 1. Solve rename
        for pf in list((lab_dir / "photos").iterdir()):
            m = pat.match(pf.name)
            assert m is not None
            day, month, year, place, num = m.groups()
            pf.rename(pf.with_name(f"{year}-{month}-{day}_{place}_{num}.txt"))
        self.assertEqual(run_lab(self.root, "check", "rename").returncode, 0)

        # 2. Solve log
        log_lines = (lab_dir / "server.log").read_text(encoding="utf-8").splitlines()
        self.assertGreaterEqual(len(log_lines), 2000)
        counts: dict[str, int] = {}
        count_5xx = 0
        line_re = re.compile(r'^(\S+) - - \[[^\]]+\] "[^"]+" (\d{3}) (\d+)$')
        for ln in log_lines:
            lm = line_re.match(ln)
            self.assertIsNotNone(lm, f"Bad CLF line: {ln}")
            assert lm is not None
            ip, status, _size = lm.groups()
            counts[ip] = counts.get(ip, 0) + 1
            if status.startswith("5"):
                count_5xx += 1
        top_ip = max(counts.items(), key=lambda item: item[1])[0]
        # Verify traps exist in the log (500 in URL or byte size on non-5xx)
        has_size_trap = any(
            line_re.match(ln).group(3) == "500" and not line_re.match(ln).group(2).startswith("5")
            for ln in log_lines
        )
        has_url_trap = any(
            "500" in ln.split('"')[1] and not line_re.match(ln).group(2).startswith("5")
            for ln in log_lines
        )
        self.assertTrue(has_size_trap)
        self.assertTrue(has_url_trap)
        self.assertEqual(run_lab(self.root, "check", "log", top_ip, str(count_5xx)).returncode, 0)

        # 3. Solve record (both v2 and v3)
        cast_v2 = self.root / "day1_v2.cast"
        cast_v2.write_text(
            "\n".join([
                json.dumps({"version": 2, "width": 80, "height": 24}),
                json.dumps([0.1, "o", "hello terminal\r\n"]),
            ]) + "\n",
            encoding="utf-8",
        )
        self.assertEqual(run_lab(self.root, "check", "record", str(cast_v2)).returncode, 0)

        cast_v3 = self.root / "day1_v3.cast"
        cast_v3.write_text(
            "\n".join([
                json.dumps({"version": 3, "term": {"cols": 80, "rows": 24}}),
                "# optional comment line",
                json.dumps([0.25, "o", "v3 output\r\n"]),
            ]) + "\n",
            encoding="utf-8",
        )
        self.assertEqual(run_lab(self.root, "check", "record", str(cast_v3)).returncode, 0)

        # Header with no output events must fail
        cast_empty_out = self.root / "no_out.cast"
        cast_empty_out.write_text(
            json.dumps({"version": 2, "width": 80, "height": 24}) + "\n",
            encoding="utf-8",
        )
        self.assertEqual(run_lab(self.root, "check", "record", str(cast_empty_out)).returncode, 1)

        # 4. Solve fix (a.py stubbed without network by providing local tabulate shim in PYTHONPATH,
        #    while keeping real b.py and c.py fixes!)
        broken_dir = lab_dir / "broken"
        shim_dir = self.root / "shim"
        shim_dir.mkdir()
        (shim_dir / "tabulate.py").write_text(
            '''def tabulate(rows, headers=(), tablefmt="simple"):
    c1 = max(len(headers[0]) + 2, *(len(r[0]) for r in rows))
    c2 = max(len(headers[1]) + 2, *(len(str(r[1])) for r in rows))
    out = [f"{headers[0]:<{c1}}  {headers[1]:>{c2}}", f"{'-'*c1}  {'-'*c2}"]
    for a, b in rows:
        out.append(f"{a:<{c1}}  {b:>{c2}}")
    return "\\n".join(out)
''',
            encoding="utf-8",
        )

        # Fix b.py to resolve relative to __file__
        b_path = broken_dir / "b.py"
        b_src = b_path.read_text(encoding="utf-8")
        b_fixed = b_src.replace(
            "import csv",
            "import csv\nfrom pathlib import Path",
        ).replace(
            'open("data/readings.csv"',
            'open(Path(__file__).resolve().parent / "data" / "readings.csv"',
        )
        b_path.write_text(b_fixed, encoding="utf-8")

        # Fix c.py off-by-one
        c_path = broken_dir / "c.py"
        c_path.write_text(
            c_path.read_text(encoding="utf-8").replace("range(len(VALUES) - 1)", "range(len(VALUES))"),
            encoding="utf-8",
        )

        # Still fails before a.py can import tabulate
        self.assertEqual(run_lab(self.root, "check", "fix").returncode, 1)

        fix_env = os.environ.copy()
        fix_env["PYTHONPATH"] = str(shim_dir)
        res_fix = run_lab(self.root, "check", "fix", env=fix_env)
        self.assertEqual(res_fix.returncode, 0, res_fix.stderr + res_fix.stdout)

        # 5. Solve bisect using binary search on lab/mystery/
        mystery = lab_dir / "mystery"
        commits = run_git(mystery, "rev-list", "--reverse", "main").stdout.splitlines()
        self.assertEqual(len(commits), 40)
        lo, hi = 0, len(commits) - 1
        try:
            while lo < hi:
                mid = (lo + hi) // 2
                run_git(mystery, "checkout", "--quiet", commits[mid])
                t = subprocess.run([sys.executable, "test.py"], cwd=mystery, capture_output=True)
                if t.returncode == 0:
                    lo = mid + 1
                else:
                    hi = mid
        finally:
            run_git(mystery, "checkout", "--quiet", "main")
        bad_commit = commits[lo]
        self.assertGreater(lo, 0)
        # Wrong neighboring commits fail
        self.assertEqual(run_lab(self.root, "check", "bisect", commits[lo - 1][:10]).returncode, 1)
        if lo + 1 < len(commits):
            self.assertEqual(run_lab(self.root, "check", "bisect", commits[lo + 1][:10]).returncode, 1)
        # 7-char prefix passes
        res_bis = run_lab(self.root, "check", "bisect", bad_commit[:7])
        self.assertEqual(res_bis.returncode, 0, res_bis.stderr + res_bis.stdout)

        # 6. Solve conflict by merging feature into main and keeping both keys
        conflict = lab_dir / "conflict"
        merge_attempt = subprocess.run(
            ["git", "-c", "commit.gpgsign=false", "merge", "--no-ff", "feature"],
            cwd=conflict,
            capture_output=True,
            text=True,
        )
        self.assertNotEqual(merge_attempt.returncode, 0, "Expected a merge conflict")
        # Extract both sides' key/value entries cleanly
        main_line = run_git(conflict, "show", "main:config.py").stdout.strip()
        feat_line = run_git(conflict, "show", "feature:config.py").stdout.strip()
        merged_dict: dict[str, object] = {}
        for line in (main_line, feat_line):
            ns: dict[str, object] = {}
            exec(line, {}, ns)
            merged_dict.update(ns["RETRY_POLICY"])  # type: ignore[arg-type]
        (conflict / "config.py").write_text(f"RETRY_POLICY = {merged_dict!r}\n", encoding="utf-8")
        # Verify leaving marker fails check
        run_git(conflict, "add", "config.py")
        self.assertEqual(run_lab(self.root, "check", "conflict").returncode, 1)
        run_git(conflict, "commit", "-m", "Merge feature keeping both retry settings")
        res_conf = run_lab(self.root, "check", "conflict")
        self.assertEqual(res_conf.returncode, 0, res_conf.stderr + res_conf.stdout)

        # 7. Solve leak by inspecting git history
        leak = lab_dir / "leak"
        hist = run_git(leak, "log", "-p").stdout
        key_match = re.search(r"FAKE-KEY-[0-9A-F]+", hist)
        self.assertIsNotNone(key_match)
        assert key_match is not None
        res_sec = run_lab(self.root, "check", "secret", key_match.group(0))
        self.assertEqual(res_sec.returncode, 0, res_sec.stderr + res_sec.stdout)

    def test_determinism_for_same_seed(self) -> None:
        d1 = self.root / "run1"
        d2 = self.root / "run2"
        d1.mkdir()
        d2.mkdir()
        self.assertEqual(run_lab(d1, "setup", "alice@example.com").returncode, 0)
        self.assertEqual(run_lab(d2, "setup", "  ALICE@EXAMPLE.COM  ").returncode, 0)

        p1 = {p.name: p.read_text(encoding="utf-8") for p in (d1 / "lab" / "photos").iterdir()}
        p2 = {p.name: p.read_text(encoding="utf-8") for p in (d2 / "lab" / "photos").iterdir()}
        self.assertEqual(p1, p2)

        self.assertEqual(
            (d1 / "lab" / "server.log").read_text(encoding="utf-8"),
            (d2 / "lab" / "server.log").read_text(encoding="utf-8"),
        )
        self.assertEqual(
            run_git(d1 / "lab" / "mystery", "rev-list", "main").stdout,
            run_git(d2 / "lab" / "mystery", "rev-list", "main").stdout,
        )
        self.assertEqual(
            run_git(d1 / "lab" / "leak", "log", "-p").stdout,
            run_git(d2 / "lab" / "leak", "log", "-p").stdout,
        )

    def test_force_refuses_lab_without_marker_and_allows_marked_lab(self) -> None:
        unmarked = self.root / "lab"
        unmarked.mkdir()
        sentinel = unmarked / "important.txt"
        sentinel.write_text("do not delete", encoding="utf-8")

        res = run_lab(self.root, "setup", "alice@example.com", "--force")
        self.assertEqual(res.returncode, 1)
        self.assertTrue(sentinel.is_file())
        self.assertEqual(sentinel.read_text(encoding="utf-8"), "do not delete")

        # Now replace cleanly with a marked lab and confirm --force works
        shutil.rmtree(unmarked)
        self.assertEqual(run_lab(self.root, "setup", "alice@example.com").returncode, 0)
        self.assertEqual(run_lab(self.root, "setup", "alice@example.com").returncode, 1)
        self.assertEqual(run_lab(self.root, "setup", "bob@example.com", "--force").returncode, 0)


if __name__ == "__main__":
    unittest.main()
