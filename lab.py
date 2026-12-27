#!/usr/bin/env python3
# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""TDS Bootcamp Day 1 lab generator and checker.

Run from the folder that contains this script:
    uv run lab.py setup you@example.com
    uv run lab.py check <task> [args...]
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import random
import re
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any

MARKER_NAME = ".tds_lab_marker"
MARKER_TOOL = "tds-bootcamp-day1-lab"
MARKER_VERSION = 1

CONFLICT_MARKERS = ("<<<<<<<", "=======", ">>>>>>>")

PLACES = (
    "goa",
    "chennai",
    "kochi",
    "jaipur",
    "pune",
    "mysuru",
    "varanasi",
    "shimla",
    "hampi",
    "udaipur",
    "darjeeling",
    "munnar",
    "ladakh",
    "ooty",
    "rishikesh",
)

MONTHS = (
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
)

MYSTERY_MESSAGES = (
    "Initial invoice calculator and tests",
    "Add module docstring and type hints",
    "Extract subtotal helper function",
    "Format currency comment wording",
    "Tidy whitespace in calculator module",
    "Add brief README notes",
    "Rename local variable for clarity",
    "Document rounding expectation in comments",
    "Extract line item validation helper",
    "Update sample docstring example",
    "Split discount lookup into helper",
    "Reorganize imports cleanly",
    "Adjust helper variable naming",
    "Refine edge case comment",
    "Simplify conditional branch",
    "Normalize trailing newlines",
    "Update internal helper signature",
    "Move rate constants to module top",
    "Clarify threshold variable name",
    "Clean up redundant conversion",
    "Tighten subtotal loop readability",
    "Add note about tax ordering",
    "Refactor tier lookup structure",
    "Adjust comment style to match repo",
    "Group related constants together",
    "Simplify final total assembly",
    "Update helper docstring wording",
    "Reorder pure helper definitions",
    "Remove unused local variable",
    "Polish formatting across lines",
    "Make intermediate name explicit",
    "Clarify return value description",
    "Add concise inline explanation",
    "Tidy blank lines around helpers",
    "Refactor rounding step helper",
    "Align parameter names consistently",
    "Keep calculation steps grouped",
    "Update README usage note",
    "Minor readability pass in calculator",
    "Final formatting cleanup",
)


@dataclass(frozen=True)
class LabSpec:
    seed: str
    photos: dict[str, tuple[str, str]]  # old_name -> (new_name, content)
    log_lines: list[str]
    top_ip: str
    count_5xx: int
    broken_a_rows: list[tuple[str, int]]
    broken_a_expected: str
    broken_b_values: list[int]
    broken_b_expected: str
    broken_c_values: list[int]
    broken_c_expected: str
    mystery_bad_index: int
    mystery_threshold: int
    conflict_retries: int
    conflict_timeout: int
    conflict_flag_a: str
    conflict_flag_b: str
    leak_key: str


def normalize_seed(raw: str) -> str:
    seed = raw.strip().lower()
    if not seed:
        raise ValueError("Seed cannot be empty. Pass your email address.")
    return seed


def seed_rng(seed: str, namespace: str) -> random.Random:
    digest = hashlib.sha256(f"{seed}::{namespace}".encode("utf-8")).digest()
    return random.Random(int.from_bytes(digest, "big"))


def lab_root() -> Path:
    return Path.cwd() / "lab"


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
            "No ./lab directory found here. Run 'uv run lab.py setup YOUR_EMAIL' first."
        )
    if target.is_symlink() or not target.is_dir():
        raise RuntimeError("./lab is not a regular lab directory created by lab.py.")
    marker = read_marker(target)
    if marker is None:
        raise RuntimeError(
            "./lab is missing its lab.py marker file. Run setup in a clean folder."
        )
    return target, normalize_seed(marker["seed"])


def build_spec(seed: str) -> LabSpec:
    # 1. Photos: 500 unique files with unambiguous valid DD-MM-YYYY dates (day 13..28).
    p_rng = seed_rng(seed, "photos")
    photos: dict[str, tuple[str, str]] = {}
    numbers = list(range(1, 501))
    p_rng.shuffle(numbers)
    for n in numbers:
        year = p_rng.choice((2022, 2023, 2024, 2025))
        month = p_rng.randint(1, 12)
        day = p_rng.randint(13, 28)  # unambiguous: day > 12, valid in every month
        place = p_rng.choice(PLACES)
        old_name = f"IMG {day:02d}-{month:02d}-{year} {place} ({n}).txt"
        new_name = f"{year:04d}-{month:02d}-{day:02d}_{place}_{n}.txt"
        token = hashlib.sha256(f"{seed}:photo:{n}".encode("utf-8")).hexdigest()[:12]
        content = f"Photo {n}: {place} {year:04d}-{month:02d}-{day:02d} ref={token}\n"
        photos[old_name] = (new_name, content)

    # 2. Server log: 3200 common-log-format lines with one clear top IP,
    #    seeded 5xx responses, and 500 traps in URLs and byte sizes.
    l_rng = seed_rng(seed, "server-log")
    total_lines = 3200
    ip_pool: list[str] = []
    used_ips: set[str] = set()
    prefixes = ("10.14.", "172.16.", "192.0.2.", "198.51.100.", "203.0.113.")
    while len(ip_pool) < 14:
        prefix = l_rng.choice(prefixes)
        if prefix.count(".") == 2:
            ip = f"{prefix}{l_rng.randint(1, 250)}.{l_rng.randint(2, 250)}"
        else:
            ip = f"{prefix}{l_rng.randint(2, 250)}"
        if ip not in used_ips:
            used_ips.add(ip)
            ip_pool.append(ip)

    top_ip = ip_pool[0]
    other_ips = ip_pool[1:]
    top_count = l_rng.randint(520, 620)
    count_5xx = l_rng.randint(115, 225)
    trap_count = l_rng.randint(160, 240)

    # Ensure no other IP comes close to top_ip.
    ips: list[str] = [top_ip] * top_count
    remaining = total_lines - top_count
    for i in range(remaining):
        ips.append(other_ips[i % len(other_ips)])
    l_rng.shuffle(ips)

    statuses = ["5xx"] * count_5xx + ["trap"] * trap_count
    statuses += ["normal"] * (total_lines - len(statuses))
    l_rng.shuffle(statuses)

    normal_paths = (
        "/", "/index.html", "/api/v1/items", "/api/v1/health",
        "/assets/app.js", "/assets/style.css", "/login", "/dashboard",
        "/api/v1/users", "/reports/daily", "/search?q=logs",
    )
    trap_paths = (
        "/api/v1/items/500",
        "/errors/500",
        "/docs/status-500.html",
        "/images/banner-500x500.png",
        "/search?code=500",
        "/api/v2/records/503",
    )
    methods = ("GET", "GET", "GET", "POST", "HEAD")
    normal_sizes = (128, 256, 384, 512, 768, 1024, 1536, 2048, 4096, 8192)
    trap_sizes = (500, 502, 503, 504)
    normal_statuses = (200, 200, 200, 200, 201, 204, 301, 302, 304, 400, 401, 403, 404)
    err_5xx = (500, 500, 502, 503, 504)

    log_lines: list[str] = []
    actual_5xx = 0
    for idx in range(total_lines):
        ip = ips[idx]
        kind = statuses[idx]
        day = 1 + (idx // 150)
        hour = (idx // 13) % 24
        minute = (idx * 7) % 60
        second = (idx * 19) % 60
        method = l_rng.choice(methods)
        if kind == "5xx":
            code = l_rng.choice(err_5xx)
            path = l_rng.choice(normal_paths)
            size = l_rng.choice(normal_sizes)
            actual_5xx += 1
        elif kind == "trap":
            code = l_rng.choice((200, 200, 304, 404))
            trap_mode = l_rng.choice(("url", "size", "both"))
            path = l_rng.choice(trap_paths) if trap_mode in ("url", "both") else l_rng.choice(normal_paths)
            size = l_rng.choice(trap_sizes) if trap_mode in ("size", "both") else l_rng.choice(normal_sizes)
        else:
            code = l_rng.choice(normal_statuses)
            path = l_rng.choice(normal_paths)
            size = l_rng.choice(normal_sizes)
        timestamp = f"{day:02d}/Oct/2025:{hour:02d}:{minute:02d}:{second:02d} +0000"
        log_lines.append(f'{ip} - - [{timestamp}] "{method} {path} HTTP/1.1" {code} {size}')

    # 3. Broken scripts.
    b_rng = seed_rng(seed, "broken")
    broken_a_rows = [
        ("North", b_rng.randint(110, 190)),
        ("South", b_rng.randint(110, 190)),
        ("West", b_rng.randint(110, 190)),
    ]
    broken_a_expected = format_simple_table(broken_a_rows)

    broken_b_values = [b_rng.randint(10, 95) for _ in range(12)]
    broken_b_expected = f"count={len(broken_b_values)} sum={sum(broken_b_values)}"

    broken_c_values = [b_rng.randint(15, 85) for _ in range(14)]
    broken_c_expected = f"total={sum(broken_c_values)}"

    # 4. Mystery repo (40 commits, bisect finds bad_index).
    m_rng = seed_rng(seed, "mystery")
    mystery_bad_index = m_rng.randint(9, 31)
    mystery_threshold = m_rng.choice((100, 150, 200, 250))

    # 5. Conflict repo.
    c_rng = seed_rng(seed, "conflict")
    conflict_retries = c_rng.randint(2, 5)
    conflict_timeout = c_rng.choice((5, 10, 15, 20))
    flag_pairs = (
        ("backoff", "jitter"),
        ("cache", "compression"),
        ("audit", "metrics"),
    )
    conflict_flag_a, conflict_flag_b = c_rng.choice(flag_pairs)

    # 6. Leak repo.
    leak_hex = hashlib.sha256(f"{seed}::leak-key".encode("utf-8")).hexdigest()[:16].upper()
    leak_key = f"FAKE-KEY-{leak_hex}"

    return LabSpec(
        seed=seed,
        photos=photos,
        log_lines=log_lines,
        top_ip=top_ip,
        count_5xx=actual_5xx,
        broken_a_rows=broken_a_rows,
        broken_a_expected=broken_a_expected,
        broken_b_values=broken_b_values,
        broken_b_expected=broken_b_expected,
        broken_c_values=broken_c_values,
        broken_c_expected=broken_c_expected,
        mystery_bad_index=mystery_bad_index,
        mystery_threshold=mystery_threshold,
        conflict_retries=conflict_retries,
        conflict_timeout=conflict_timeout,
        conflict_flag_a=conflict_flag_a,
        conflict_flag_b=conflict_flag_b,
        leak_key=leak_key,
    )


def format_simple_table(rows: list[tuple[str, int]]) -> str:
    """Match tabulate(..., headers=['Region', 'Score'], tablefmt='simple')."""
    col1_w = max(len("Region"), *(len(name) for name, _ in rows))
    col2_w = max(len("Score"), *(len(str(score)) for _, score in rows))
    lines = [
        f"{'Region':<{col1_w}}  {'Score':>{col2_w}}",
        f"{'-' * col1_w}  {'-' * col2_w}",
    ]
    for name, score in rows:
        lines.append(f"{name:<{col1_w}}  {score:>{col2_w}}")
    lines.append(f"Total: {sum(score for _, score in rows)}")
    return "\n".join(lines)


def git_env(author_epoch: int | None = None) -> dict[str, str]:
    env = os.environ.copy()
    env["GIT_CONFIG_NOSYSTEM"] = "1"
    env["GIT_TERMINAL_PROMPT"] = "0"
    if author_epoch is not None:
        stamp = f"{author_epoch} +0000"
        env["GIT_AUTHOR_DATE"] = stamp
        env["GIT_COMMITTER_DATE"] = stamp
    env["GIT_AUTHOR_NAME"] = "Lab Bot"
    env["GIT_AUTHOR_EMAIL"] = "lab@example.com"
    env["GIT_COMMITTER_NAME"] = "Lab Bot"
    env["GIT_COMMITTER_EMAIL"] = "lab@example.com"
    return env


def run_git(
    repo: Path,
    args: list[str],
    *,
    author_epoch: int | None = None,
    check: bool = True,
) -> subprocess.CompletedProcess[str]:
    empty_hooks = repo / ".git" / "empty-hooks"
    cmd = [
        "git",
        "-c", "commit.gpgsign=false",
        "-c", "tag.gpgsign=false",
        "-c", "gpg.format=openpgp",
    ]
    if empty_hooks.is_dir():
        cmd += ["-c", f"core.hooksPath={empty_hooks}"]
    cmd += args
    return subprocess.run(
        cmd,
        cwd=repo,
        env=git_env(author_epoch),
        capture_output=True,
        text=True,
        check=check,
    )


def init_repo(repo: Path) -> None:
    repo.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["git", "init", "-b", "main"],
        cwd=repo,
        env=git_env(),
        capture_output=True,
        text=True,
        check=True,
    )
    empty_hooks = repo / ".git" / "empty-hooks"
    empty_hooks.mkdir(exist_ok=True)
    run_git(repo, ["config", "user.name", "Lab Bot"])
    run_git(repo, ["config", "user.email", "lab@example.com"])
    run_git(repo, ["config", "commit.gpgsign", "false"])
    run_git(repo, ["config", "tag.gpgsign", "false"])
    run_git(repo, ["config", "core.hooksPath", str(empty_hooks)])


def create_photos(target: Path, spec: LabSpec) -> None:
    photos_dir = target / "photos"
    photos_dir.mkdir(parents=True, exist_ok=True)
    for old_name, (_new_name, content) in spec.photos.items():
        (photos_dir / old_name).write_text(content, encoding="utf-8")


def create_server_log(target: Path, spec: LabSpec) -> None:
    (target / "server.log").write_text(
        "\n".join(spec.log_lines) + "\n",
        encoding="utf-8",
    )


def create_broken_scripts(target: Path, spec: LabSpec) -> None:
    broken_dir = target / "broken"
    data_dir = broken_dir / "data"
    data_dir.mkdir(parents=True, exist_ok=True)

    rows_repr = "\n".join(f'    ("{name}", {score}),' for name, score in spec.broken_a_rows)
    a_py = f'''"""Print a simple table of regional scores followed by their grand total.

Expected output renders a simple text table with Region and Score headers,
one row per region listed below, and a final line displaying the sum of all
region scores with a "Total:" prefix.
"""

from tabulate import tabulate

ROWS = [
{rows_repr}
]


def main() -> None:
    print(tabulate(ROWS, headers=["Region", "Score"], tablefmt="simple"))
    print(f"Total: {{sum(score for _, score in ROWS)}}")


if __name__ == "__main__":
    main()
'''
    (broken_dir / "a.py").write_text(a_py, encoding="utf-8")

    csv_lines = ["label,value"]
    for i, val in enumerate(spec.broken_b_values, start=1):
        csv_lines.append(f"sample_{i:02d},{val}")
    (data_dir / "readings.csv").write_text("\n".join(csv_lines) + "\n", encoding="utf-8")

    b_py = '''"""Summarize the readings CSV located in the data folder next to this script.

Expected output is a single line showing how many numeric data rows are in the
CSV file and the sum of their values, formatted as "count=<n> sum=<total>".
It must work no matter which folder you run it from.
"""

import csv


def main() -> None:
    with open("data/readings.csv", encoding="utf-8", newline="") as handle:
        values = [int(row["value"]) for row in csv.DictReader(handle)]
    print(f"count={len(values)} sum={sum(values)}")


if __name__ == "__main__":
    main()
'''
    (broken_dir / "b.py").write_text(b_py, encoding="utf-8")

    values_repr = ", ".join(str(v) for v in spec.broken_c_values)
    c_py = f'''"""Compute and print the sum of every measurement in VALUES.

Expected output is a single line formatted as "total=<sum>" where the sum
includes every entry in VALUES from the first item through the last item.
"""

VALUES = [{values_repr}]


def main() -> None:
    running = 0
    for i in range(len(VALUES) - 1):
        running += VALUES[i]
    print(f"total={{running}}")


if __name__ == "__main__":
    main()
'''
    (broken_dir / "c.py").write_text(c_py, encoding="utf-8")


def mystery_calc_source(threshold: int, buggy: bool, step: int) -> str:
    op = ">" if buggy else ">="
    note = f"Revision note {step}: tidy invoice helper layout."
    return f'''"""Invoice discount helper."""

DISCOUNT_THRESHOLD = {threshold}
DISCOUNT_RATE = 0.10


def _subtotal(items: list[float]) -> float:
    return sum(items)


def _qualifies_for_discount(subtotal: float) -> bool:
    # {note}
    return subtotal {op} DISCOUNT_THRESHOLD


def final_total(items: list[float]) -> float:
    subtotal = _subtotal(items)
    if _qualifies_for_discount(subtotal):
        return round(subtotal * (1.0 - DISCOUNT_RATE), 2)
    return round(subtotal, 2)
'''


def create_mystery_repo(target: Path, spec: LabSpec) -> None:
    repo = target / "mystery"
    init_repo(repo)
    base_epoch = 1759276800  # 2025-10-01T00:00:00Z

    test_py = f'''"""Check invoice discount boundary behavior."""

import sys
from calc import final_total

THRESHOLD = {spec.mystery_threshold}


def main() -> int:
    if final_total([THRESHOLD]) != round(THRESHOLD * 0.90, 2):
        print("FAIL: exact threshold order should receive the discount")
        return 1
    if final_total([THRESHOLD - 1]) != float(THRESHOLD - 1):
        print("FAIL: below-threshold order should not receive a discount")
        return 1
    if final_total([THRESHOLD + 50]) != round((THRESHOLD + 50) * 0.90, 2):
        print("FAIL: above-threshold order should receive the discount")
        return 1
    print("PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
'''

    for idx in range(40):
        epoch = base_epoch + idx * 3600
        if idx == 0:
            (repo / "test.py").write_text(test_py, encoding="utf-8")
            (repo / "README.md").write_text("# Mystery Repo\n\nRun `python3 test.py`.\n", encoding="utf-8")
        elif idx % 7 == 0:
            (repo / "README.md").write_text(
                f"# Mystery Repo\n\nRun `python3 test.py`.\n\nUpdated at step {idx}.\n",
                encoding="utf-8",
            )
        is_buggy = idx >= spec.mystery_bad_index
        (repo / "calc.py").write_text(
            mystery_calc_source(spec.mystery_threshold, is_buggy, idx),
            encoding="utf-8",
        )
        run_git(repo, ["add", "."], author_epoch=epoch)
        msg = MYSTERY_MESSAGES[idx]
        run_git(repo, ["commit", "-m", msg], author_epoch=epoch)


def create_conflict_repo(target: Path, spec: LabSpec) -> None:
    repo = target / "conflict"
    init_repo(repo)
    base_epoch = 1759363200  # 2025-10-02T00:00:00Z

    r = spec.conflict_retries
    t = spec.conflict_timeout
    fa = spec.conflict_flag_a
    fb = spec.conflict_flag_b

    base_cfg = f'RETRY_POLICY = {{"retries": {r}, "timeout": {t}}}\n'
    main_cfg = f'RETRY_POLICY = {{"retries": {r}, "timeout": {t}, "{fa}": True}}\n'
    feat_cfg = f'RETRY_POLICY = {{"retries": {r}, "timeout": {t}, "{fb}": True}}\n'

    test_py = f'''"""Verify that both main and feature retry settings are kept."""

import sys
from config import RETRY_POLICY


def main() -> int:
    ok = (
        RETRY_POLICY.get("retries") == {r}
        and RETRY_POLICY.get("timeout") == {t}
        and RETRY_POLICY.get("{fa}") is True
        and RETRY_POLICY.get("{fb}") is True
    )
    if not ok:
        print("FAIL: expected both branch intentions and original base settings.")
        return 1
    print("PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
'''

    (repo / "config.py").write_text(base_cfg, encoding="utf-8")
    (repo / "test.py").write_text(test_py, encoding="utf-8")
    (repo / "README.md").write_text(
        "# Conflict Lab\n\nMerge `feature` into `main`, keeping both intentions.\n",
        encoding="utf-8",
    )
    run_git(repo, ["add", "."], author_epoch=base_epoch)
    run_git(repo, ["commit", "-m", "Add initial retry policy config"], author_epoch=base_epoch)

    # Branch feature from base commit.
    run_git(repo, ["switch", "-c", "feature"], author_epoch=base_epoch + 600)
    (repo / "config.py").write_text(feat_cfg, encoding="utf-8")
    run_git(repo, ["add", "config.py"], author_epoch=base_epoch + 1200)
    run_git(
        repo,
        ["commit", "-m", f"Enable {fb} in retry policy"],
        author_epoch=base_epoch + 1200,
    )

    # Return to main and make conflicting compatible edit on the same line.
    run_git(repo, ["switch", "main"], author_epoch=base_epoch + 1800)
    (repo / "config.py").write_text(main_cfg, encoding="utf-8")
    run_git(repo, ["add", "config.py"], author_epoch=base_epoch + 2400)
    run_git(
        repo,
        ["commit", "-m", f"Enable {fa} in retry policy"],
        author_epoch=base_epoch + 2400,
    )


def create_leak_repo(target: Path, spec: LabSpec) -> None:
    repo = target / "leak"
    init_repo(repo)
    base_epoch = 1759449600  # 2025-10-03T00:00:00Z

    (repo / "README.md").write_text("# Client App\n\nInternal demo service.\n", encoding="utf-8")
    (repo / "app.py").write_text('def greet() -> str:\n    return "ready"\n', encoding="utf-8")
    run_git(repo, ["add", "."], author_epoch=base_epoch)
    run_git(repo, ["commit", "-m", "Initial app skeleton"], author_epoch=base_epoch)

    (repo / "settings.py").write_text(
        f'SERVICE_URL = "https://api.example.invalid"\nAPI_KEY = "{spec.leak_key}"\n',
        encoding="utf-8",
    )
    run_git(repo, ["add", "settings.py"], author_epoch=base_epoch + 3600)
    run_git(repo, ["commit", "-m", "Add API client settings"], author_epoch=base_epoch + 3600)

    (repo / "app.py").write_text(
        'def greet() -> str:\n    return "service ready"\n',
        encoding="utf-8",
    )
    run_git(repo, ["add", "app.py"], author_epoch=base_epoch + 7200)
    run_git(repo, ["commit", "-m", "Update status greeting"], author_epoch=base_epoch + 7200)

    (repo / "settings.py").write_text(
        'import os\n\nSERVICE_URL = "https://api.example.invalid"\nAPI_KEY = os.environ.get("API_KEY", "")\n',
        encoding="utf-8",
    )
    run_git(repo, ["add", "settings.py"], author_epoch=base_epoch + 10800)
    run_git(repo, ["commit", "-m", "Read API key from environment"], author_epoch=base_epoch + 10800)

    (repo / "README.md").write_text(
        "# Client App\n\nInternal demo service.\n\nSet `API_KEY` before running.\n",
        encoding="utf-8",
    )
    run_git(repo, ["add", "README.md"], author_epoch=base_epoch + 14400)
    run_git(repo, ["commit", "-m", "Document required environment variable"], author_epoch=base_epoch + 14400)


def cmd_setup(seed_raw: str, force: bool) -> int:
    seed = normalize_seed(seed_raw)
    if shutil.which("git") is None:
        print("FAIL: git is required to set up the lab repositories.", file=sys.stderr)
        return 1

    target = lab_root()
    cwd_resolved = Path.cwd().resolve()

    if target.exists() or target.is_symlink():
        if target.is_symlink():
            print(
                "FAIL: ./lab is a symlink. Refusing to touch it.",
                file=sys.stderr,
            )
            return 1
        if not target.is_dir():
            print(
                "FAIL: ./lab exists and is not a directory. Refusing to overwrite it.",
                file=sys.stderr,
            )
            return 1
        if not force:
            print(
                "FAIL: ./lab already exists. Pass --force to rebuild a lab created by lab.py.",
                file=sys.stderr,
            )
            return 1
        if target.resolve().parent != cwd_resolved:
            print(
                "FAIL: ./lab does not resolve inside the current directory. Refusing to delete it.",
                file=sys.stderr,
            )
            return 1
        if read_marker(target) is None:
            print(
                "FAIL: ./lab does not carry this script's marker file. Refusing to remove it.",
                file=sys.stderr,
            )
            return 1
        shutil.rmtree(target)

    spec = build_spec(seed)
    target.mkdir()
    write_marker(target, seed)
    create_photos(target, spec)
    create_server_log(target, spec)
    create_broken_scripts(target, spec)
    create_mystery_repo(target, spec)
    create_conflict_repo(target, spec)
    create_leak_repo(target, spec)

    print(f"PASS: lab created at {target} for seed '{seed}'.")
    print("Created: photos/ (500 files), server.log, broken/, mystery/, conflict/, leak/.")
    return 0


def check_rename() -> tuple[bool, str]:
    target, seed = require_lab_seed()
    spec = build_spec(seed)
    photos_dir = target / "photos"
    if not photos_dir.is_dir():
        return False, "lab/photos/ directory is missing."

    expected: dict[str, str] = {new_name: content for new_name, content in spec.photos.values()}
    old_names = set(spec.photos.keys())

    entries = list(photos_dir.iterdir())
    subdirs = [p for p in entries if p.is_dir()]
    if subdirs:
        return False, f"lab/photos/ should only contain files, found {len(subdirs)} folder(s)."

    actual_names = {p.name for p in entries}
    still_old = len(actual_names & old_names)
    if still_old:
        return False, f"{still_old} photo(s) still have their original IMG names."

    if len(actual_names) != len(expected):
        return (
            False,
            f"Expected {len(expected)} files in lab/photos/, found {len(actual_names)}.",
        )

    missing = len(set(expected.keys()) - actual_names)
    extra = len(actual_names - set(expected.keys()))
    if missing or extra:
        return (
            False,
            f"{missing} expected filename(s) missing and {extra} unexpected filename(s) present. "
            "Check date order (YYYY-MM-DD), underscores, and file number.",
        )

    mismatched_contents = 0
    for name, expected_content in expected.items():
        try:
            content = (photos_dir / name).read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            mismatched_contents += 1
            continue
        if content != expected_content:
            mismatched_contents += 1

    if mismatched_contents:
        return (
            False,
            f"{mismatched_contents} file(s) have contents that do not match their filename "
            "(check whether files were overwritten or swapped).",
        )

    return True, "All 500 photo files have the expected names and matching contents."


def check_log(top_ip_arg: str, count_arg: str) -> tuple[bool, str]:
    _target, seed = require_lab_seed()
    spec = build_spec(seed)

    try:
        submitted_count = int(count_arg.strip())
    except ValueError:
        return False, f"COUNT_5XX must be a whole number, got '{count_arg}'."

    submitted_ip = top_ip_arg.strip()
    issues: list[str] = []
    if submitted_ip != spec.top_ip:
        issues.append("that IP is not the one with the most total requests")
    if submitted_count != spec.count_5xx:
        if submitted_count > spec.count_5xx:
            issues.append(
                "the 5xx count is too high (check that you match the HTTP status field, not URLs or byte sizes)"
            )
        else:
            issues.append(
                "the 5xx count is too low (make sure you include every 5xx code such as 500, 502, 503, and 504)"
            )

    if issues:
        return False, "; ".join(issues) + "."
    return True, "Top IP and 5xx response count both match lab/server.log."


def validate_cast_file(path: Path) -> tuple[bool, str]:
    if not path.exists():
        return False, f"Recording file not found: {path}"
    if not path.is_file():
        return False, f"Not a regular file: {path}"
    try:
        raw = path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return False, f"Could not read {path} as UTF-8 text."

    lines = [ln for ln in raw.splitlines() if ln.strip()]
    if not lines:
        return False, "Recording file is empty."

    try:
        header = json.loads(lines[0])
    except json.JSONDecodeError:
        return False, "First line is not valid JSON (expected an asciinema v2 or v3 header)."

    if not isinstance(header, dict):
        return False, "Recording header must be a JSON object."

    version = header.get("version")
    if version == 2:
        width = header.get("width")
        height = header.get("height")
        if not (isinstance(width, int) and width > 0 and isinstance(height, int) and height > 0):
            return False, "asciinema v2 header is missing positive integer width/height."
    elif version == 3:
        term = header.get("term")
        if not isinstance(term, dict):
            return False, "asciinema v3 header is missing the 'term' object."
        cols = term.get("cols")
        rows = term.get("rows")
        if not (isinstance(cols, int) and cols > 0 and isinstance(rows, int) and rows > 0):
            return False, "asciinema v3 header term object is missing positive integer cols/rows."
    else:
        return False, "Unsupported recording version (expected asciinema version 2 or 3)."

    output_events = 0
    non_empty_output = False
    for idx, line in enumerate(lines[1:], start=2):
        # v3 allows '#' comment lines; ignore them if present.
        if version == 3 and line.lstrip().startswith("#"):
            continue
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            return False, f"Line {idx} is not valid JSON."
        if (
            not isinstance(event, list)
            or len(event) != 3
            or not isinstance(event[0], (int, float))
            or isinstance(event[0], bool)
            or event[0] < 0
            or not isinstance(event[1], str)
            or not isinstance(event[2], str)
        ):
            return False, f"Line {idx} is not a valid [time, type, data] asciinema event."
        if event[1] == "o":
            output_events += 1
            if event[2].strip():
                non_empty_output = True

    if output_events == 0 or not non_empty_output:
        return False, "Recording contains no visible terminal output events."

    return True, f"Valid asciinema v{version} recording with {output_events} output event(s)."


def check_record(file_arg: str) -> tuple[bool, str]:
    return validate_cast_file(Path(file_arg))


def _run_python_script(script: Path, cwd: Path, use_uv_if_metadata: bool) -> subprocess.CompletedProcess[str]:
    text = script.read_text(encoding="utf-8", errors="replace")
    has_uv_meta = "# /// script" in text
    uv_bin = shutil.which("uv")
    if use_uv_if_metadata and has_uv_meta and uv_bin:
        cmd = [uv_bin, "run", "--quiet", str(script.resolve())]
    else:
        cmd = [sys.executable, str(script.resolve())]
    return subprocess.run(
        cmd,
        cwd=cwd,
        capture_output=True,
        text=True,
        timeout=30,
    )


def _normalize_output(text: str) -> str:
    return "\n".join(line.rstrip() for line in text.replace("\r\n", "\n").strip().splitlines())


def _cells(text: str) -> list[list[str]]:
    # tabulate's padding varies by version, so compare values, not spacing.
    return [line.split() for line in text.splitlines() if set(line) - set("- ")]


def check_fix() -> tuple[bool, str]:
    target, seed = require_lab_seed()
    spec = build_spec(seed)
    broken_dir = target / "broken"
    failures: list[str] = []

    a_path = broken_dir / "a.py"
    b_path = broken_dir / "b.py"
    c_path = broken_dir / "c.py"

    for p in (a_path, b_path, c_path):
        if not p.is_file():
            failures.append(f"{p.name} is missing")

    if failures:
        return False, "; ".join(failures) + "."

    # a.py
    try:
        res_a = _run_python_script(a_path, broken_dir, use_uv_if_metadata=True)
    except (subprocess.TimeoutExpired, OSError) as exc:
        failures.append(f"a.py could not run ({exc})")
    else:
        if res_a.returncode != 0:
            if "ModuleNotFoundError" in res_a.stderr or "No module named" in res_a.stderr:
                failures.append("a.py is still missing its third-party dependency (add inline uv metadata)")
            else:
                failures.append(f"a.py exited with code {res_a.returncode}")
        elif _cells(res_a.stdout) != _cells(spec.broken_a_expected):
            failures.append("a.py ran, but its output does not match the expected table and total")

    # b.py — run from a different temporary working directory
    with tempfile.TemporaryDirectory() as other_cwd:
        try:
            res_b = _run_python_script(b_path, Path(other_cwd), use_uv_if_metadata=True)
        except (subprocess.TimeoutExpired, OSError) as exc:
            failures.append(f"b.py could not run ({exc})")
        else:
            if res_b.returncode != 0:
                if "FileNotFoundError" in res_b.stderr or "No such file" in res_b.stderr:
                    failures.append(
                        "b.py failed when run from a different working directory (resolve paths from __file__)"
                    )
                else:
                    failures.append(f"b.py exited with code {res_b.returncode} from another directory")
            elif _normalize_output(res_b.stdout) != _normalize_output(spec.broken_b_expected):
                failures.append("b.py ran from another directory, but its output did not match the CSV data")

    # c.py
    try:
        res_c = _run_python_script(c_path, broken_dir, use_uv_if_metadata=True)
    except (subprocess.TimeoutExpired, OSError) as exc:
        failures.append(f"c.py could not run ({exc})")
    else:
        if res_c.returncode != 0:
            failures.append(f"c.py exited with code {res_c.returncode}")
        elif _normalize_output(res_c.stdout) != _normalize_output(spec.broken_c_expected):
            failures.append(
                "c.py ran without error, but its total is wrong (look for a silent off-by-one bug)"
            )

    if failures:
        return False, "; ".join(failures) + "."
    return True, "All three scripts (a.py, b.py from another folder, and c.py) produced the expected output."


def check_bisect(commit_arg: str) -> tuple[bool, str]:
    target, seed = require_lab_seed()
    spec = build_spec(seed)
    repo = target / "mystery"
    if not (repo / ".git").is_dir():
        return False, "lab/mystery/ git repository is missing."

    candidate = commit_arg.strip().lower()
    if len(candidate) < 7:
        return False, "Provide at least 7 characters of the commit hash."
    if not re.fullmatch(r"[0-9a-f]{7,40}", candidate):
        return False, "Commit hash must contain only hexadecimal characters (0-9, a-f)."

    rev_list = run_git(repo, ["rev-list", "--reverse", "main"], check=False)
    if rev_list.returncode != 0:
        return False, "Could not read commits on branch 'main' in lab/mystery/."
    commits = [line.strip() for line in rev_list.stdout.splitlines() if line.strip()]
    if spec.mystery_bad_index >= len(commits):
        return False, "lab/mystery/ history looks modified; expected 40 commits."

    resolved = run_git(repo, ["rev-parse", "--verify", f"{candidate}^{{commit}}"], check=False)
    if resolved.returncode != 0:
        return False, "That hash does not unambiguously match a commit in lab/mystery/."
    full_hash = resolved.stdout.strip().lower()

    expected_hash = commits[spec.mystery_bad_index].lower()
    if full_hash != expected_hash:
        try:
            pos = commits.index(full_hash)
        except ValueError:
            return False, "That commit is not on the original lab/mystery/ history."
        if pos < spec.mystery_bad_index:
            return False, "That commit still passes test.py. The bug was introduced later."
        return False, "That commit fails test.py, but it is not the FIRST bad commit."

    return True, f"Found the first bad commit ({expected_hash[:12]})."


def check_conflict() -> tuple[bool, str]:
    target, _seed = require_lab_seed()
    repo = target / "conflict"
    if not (repo / ".git").is_dir():
        return False, "lab/conflict/ git repository is missing."

    if (repo / ".git" / "MERGE_HEAD").exists():
        return False, "A merge is still in progress. Resolve the conflict, stage, and commit."

    # Check for leftover conflict markers in repo files.
    tracked = run_git(repo, ["ls-files"], check=False)
    if tracked.returncode != 0:
        return False, "Could not inspect tracked files in lab/conflict/."
    for rel in tracked.stdout.splitlines():
        path = repo / rel
        if not path.is_file():
            continue
        try:
            content = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
        for line in content.splitlines():
            if any(line.startswith(m) for m in CONFLICT_MARKERS):
                return False, f"Conflict marker still present in {rel}."

    status = run_git(repo, ["status", "--porcelain"], check=False)
    if status.returncode != 0:
        return False, "Could not check git status in lab/conflict/."
    if status.stdout.strip():
        return False, "Working tree is not clean. Commit or clean your changes first."

    branch = run_git(repo, ["branch", "--show-current"], check=False)
    if branch.returncode != 0 or branch.stdout.strip() != "main":
        return False, "Switch to branch 'main' and merge 'feature' into it."

    ancestor = run_git(repo, ["merge-base", "--is-ancestor", "feature", "main"], check=False)
    if ancestor.returncode != 0:
        return False, "Branch 'feature' has not been merged into 'main' yet."

    merges = run_git(repo, ["log", "--merges", "--format=%H %P", "main"], check=False)
    has_real_merge = any(len(line.split()) >= 3 for line in merges.stdout.splitlines() if line.strip())
    if not has_real_merge:
        return False, "No merge commit found on 'main' (use git merge, not cherry-pick or rewrite)."

    test_script = repo / "test.py"
    if not test_script.is_file():
        return False, "lab/conflict/test.py is missing."
    res = subprocess.run(
        [sys.executable, str(test_script)],
        cwd=repo,
        capture_output=True,
        text=True,
        timeout=15,
    )
    if res.returncode != 0:
        return False, "Merge commit exists, but test.py failed — make sure both branch intentions are kept."

    return True, "Merge commit is clean, markers are gone, and both branch intentions pass test.py."


def check_secret(key_arg: str) -> tuple[bool, str]:
    _target, seed = require_lab_seed()
    spec = build_spec(seed)
    candidate = key_arg.strip()
    if not candidate.startswith("FAKE-KEY-"):
        return False, "Expected a key starting with 'FAKE-KEY-'."
    if candidate != spec.leak_key:
        return False, "That key does not match the secret committed in lab/leak/ history."
    return True, "Recovered the exact deleted secret from lab/leak/ history."


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="lab.py",
        description="Set up and check Day 1 TDS Bootcamp lab tasks.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    setup_p = sub.add_parser("setup", help="Create ./lab/ deterministically from a seed.")
    setup_p.add_argument("seed", help="Your seed string (e.g. your email).")
    setup_p.add_argument(
        "--force",
        action="store_true",
        help="Rebuild an existing ./lab/ that carries this script's marker file.",
    )

    check_p = sub.add_parser("check", help="Check a task solution.")
    check_sub = check_p.add_subparsers(dest="task", required=True)

    check_sub.add_parser("rename", help="Verify lab/photos/ renames and contents.")

    log_p = check_sub.add_parser("log", help="Verify server.log top IP and 5xx count.")
    log_p.add_argument("top_ip", help="IP address with the most requests.")
    log_p.add_argument("count_5xx", help="Number of 5xx responses.")

    rec_p = check_sub.add_parser("record", help="Verify an asciinema v2 or v3 recording.")
    rec_p.add_argument("file", help="Path to the .cast file.")

    check_sub.add_parser("fix", help="Verify lab/broken/a.py, b.py, and c.py.")

    bis_p = check_sub.add_parser("bisect", help="Verify the first bad commit hash in lab/mystery/.")
    bis_p.add_argument("commit_hash", help="Commit hash or prefix (7+ hex chars).")

    check_sub.add_parser("conflict", help="Verify the merge in lab/conflict/.")

    sec_p = check_sub.add_parser("secret", help="Verify the recovered key from lab/leak/.")
    sec_p.add_argument("key", help="The recovered FAKE-KEY-... string.")

    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    try:
        args = parse_args(sys.argv[1:] if argv is None else argv)
    except SystemExit as exc:
        return int(exc.code) if isinstance(exc.code, int) else 1

    try:
        if args.command == "setup":
            return cmd_setup(args.seed, args.force)

        if args.command == "check":
            if args.task == "rename":
                ok, msg = check_rename()
            elif args.task == "log":
                ok, msg = check_log(args.top_ip, args.count_5xx)
            elif args.task == "record":
                ok, msg = check_record(args.file)
            elif args.task == "fix":
                ok, msg = check_fix()
            elif args.task == "bisect":
                ok, msg = check_bisect(args.commit_hash)
            elif args.task == "conflict":
                ok, msg = check_conflict()
            elif args.task == "secret":
                ok, msg = check_secret(args.key)
            else:
                ok, msg = False, f"Unknown task: {args.task}"

            prefix = "PASS" if ok else "FAIL"
            stream = sys.stdout if ok else sys.stderr
            print(f"{prefix}: {msg}", file=stream)
            return 0 if ok else 1

        print("FAIL: Unknown command.", file=sys.stderr)
        return 1
    except (ValueError, RuntimeError, OSError, subprocess.SubprocessError) as exc:
        print(f"FAIL: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
