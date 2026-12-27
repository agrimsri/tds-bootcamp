"""End-to-end tests for day2.py using only the Python standard library."""

from __future__ import annotations

import ast
import csv
import http.client
import json
import re
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import zlib
from decimal import Decimal
from html.parser import HTMLParser
from pathlib import Path

DAY2_SCRIPT = Path(__file__).resolve().parent / "day2.py"

sys.path.insert(0, str(Path(__file__).resolve().parent))
import day2  # noqa: E402


def run_day2(cwd: Path, *args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(DAY2_SCRIPT), *args],
        cwd=cwd,
        capture_output=True,
        text=True,
        timeout=60,
    )


def http_get(
    port: int,
    path: str,
    *,
    headers: dict[str, str] | None = None,
    host_override: str | None = None,
) -> tuple[int, dict[str, str], bytes]:
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    try:
        req_headers = dict(headers or {})
        if host_override is not None:
            conn.putrequest("GET", path, skip_host=True)
            conn.putheader("Host", host_override)
        else:
            conn.putrequest("GET", path)
        for k, v in req_headers.items():
            conn.putheader(k, v)
        conn.endheaders()
        resp = conn.getresponse()
        body = resp.read()
        resp_headers = {k.lower(): v for k, v in resp.getheaders()}
        return resp.status, resp_headers, body
    finally:
        conn.close()


class LedgerParser(HTMLParser):
    """Collect td.amount text from non-void rows of table#ledger only."""

    def __init__(self) -> None:
        super().__init__()
        self.in_ledger = False
        self.table_depth = 0
        self.in_void_row = False
        self.in_amount = False
        self.buf: list[str] = []
        self.amounts: list[str] = []
        self.void_amounts: list[str] = []
        self.all_amounts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attr = dict(attrs)
        classes = (attr.get("class") or "").split()
        if tag == "table":
            if attr.get("id") == "ledger":
                self.in_ledger = True
                self.table_depth = 1
            elif self.in_ledger:
                self.table_depth += 1
        elif tag == "tr" and self.in_ledger:
            self.in_void_row = "void" in classes
        elif tag == "td" and "amount" in classes:
            self.in_amount = True
            self.buf = []

    def handle_data(self, data: str) -> None:
        if self.in_amount:
            self.buf.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag == "td" and self.in_amount:
            text = "".join(self.buf).strip()
            self.all_amounts.append(text)
            if self.in_ledger:
                if self.in_void_row:
                    self.void_amounts.append(text)
                else:
                    self.amounts.append(text)
            self.in_amount = False
        elif tag == "tr" and self.in_ledger:
            self.in_void_row = False
        elif tag == "table" and self.in_ledger:
            self.table_depth -= 1
            if self.table_depth == 0:
                self.in_ledger = False


class VisibleTextParser(HTMLParser):
    """Extract visible text outside script/style tags."""

    def __init__(self) -> None:
        super().__init__()
        self.skip = 0
        self.parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in ("script", "style"):
            self.skip += 1

    def handle_endtag(self, tag: str) -> None:
        if tag in ("script", "style") and self.skip > 0:
            self.skip -= 1

    def handle_data(self, data: str) -> None:
        if self.skip == 0:
            self.parts.append(data)

    def text(self) -> str:
        return " ".join(self.parts)


def decode_png_rgb(data: bytes) -> tuple[int, int, bytearray]:
    assert data.startswith(b"\x89PNG\r\n\x1a\n")
    pos = 8
    width = height = 0
    idat = bytearray()
    while pos < len(data):
        length = struct.unpack(">I", data[pos:pos + 4])[0]
        ctype = data[pos + 4:pos + 8]
        chunk = data[pos + 8:pos + 8 + length]
        pos += 12 + length
        if ctype == b"IHDR":
            width, height, bit_depth, color_type, *_ = struct.unpack(">IIBBBBB", chunk)
            assert bit_depth == 8 and color_type == 2
        elif ctype == b"IDAT":
            idat.extend(chunk)
        elif ctype == b"IEND":
            break
    raw = zlib.decompress(bytes(idat))
    stride = width * 3
    pixels = bytearray(width * height * 3)
    for y in range(height):
        assert raw[y * (stride + 1)] == 0
        pixels[y * stride:(y + 1) * stride] = raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)]
    return width, height, pixels


def solve_puzzle_word(png_path: Path, json_path: Path) -> str:
    width, height, scrambled = decode_png_rgb(png_path.read_bytes())
    meta = json.loads(json_path.read_text(encoding="utf-8"))
    assert meta["width"] == width and meta["height"] == height
    tw, th = meta["tile_width"], meta["tile_height"]

    rebuilt = bytearray(len(scrambled))
    for entry in meta["tiles"]:
        sc, sr = entry["src_col"], entry["src_row"]
        dc, dr = entry["dst_col"], entry["dst_row"]
        for ty in range(th):
            s_off = ((sr * th + ty) * width + sc * tw) * 3
            d_off = ((dr * th + ty) * width + dc * tw) * 3
            rebuilt[d_off:d_off + tw * 3] = scrambled[s_off:s_off + tw * 3]

    # Sample the foreground pixels independently to read the 5-letter bitmap word.
    def is_ink(x: int, y: int) -> bool:
        off = (y * width + x) * 3
        r, g, b = rebuilt[off], rebuilt[off + 1], rebuilt[off + 2]
        return r < 80 and g < 80 and b < 80

    # Find vertical bounding box of the word (excluding top/bottom accent stripes).
    rows_with_ink = [y for y in range(10, height - 10) if any(is_ink(x, y) for x in range(width))]
    cols_with_ink = [x for x in range(width) if any(is_ink(x, y) for y in rows_with_ink)]
    top, bottom = min(rows_with_ink), max(rows_with_ink)
    left, right = min(cols_with_ink), max(cols_with_ink)
    scale = round((bottom - top + 1) / 7)
    assert scale >= 1

    # Split letters by empty vertical columns.
    word_chars: list[str] = []
    cur_start = None
    for x in range(left, right + 2):
        has_ink = x <= right and any(is_ink(x, y) for y in range(top, bottom + 1))
        if has_ink and cur_start is None:
            cur_start = x
        elif not has_ink and cur_start is not None:
            # Sample 5x7 grid aligned to the 10px font scale.
            # Glyphs can have blank side columns (e.g. 'I' or 'L'), so snap width to 5*scale.
            gx0 = cur_start
            # For narrow glyphs like I, check centered offsets.
            best_ch = None
            for offset in range(-scale * 2, scale + 1, scale):
                x0 = gx0 + offset
                if x0 < 0 or x0 + 5 * scale > width:
                    continue
                pattern = []
                for gy in range(7):
                    row_bits = []
                    for gx in range(5):
                        sx = x0 + gx * scale + scale // 2
                        sy = top + gy * scale + scale // 2
                        row_bits.append("#" if is_ink(sx, sy) else ".")
                    pattern.append("".join(row_bits))
                tup = tuple(pattern)
                for ch, glyph in day2.FONT_5X7.items():
                    if glyph == tup:
                        best_ch = ch
                        break
                if best_ch:
                    break
            assert best_ch is not None, f"Could not decode glyph at x={cur_start}"
            word_chars.append(best_ch)
            cur_start = None
    return "".join(word_chars)


def fix_mojibake_if_needed(text: str) -> str:
    """Recover strings that were UTF-8 bytes decoded as cp1252."""
    # Only decode if it looks like cp1252-mangled UTF-8 and round-trips cleanly.
    if not any(ord(ch) > 127 for ch in text):
        return text
    try:
        candidate = text.encode("cp1252").decode("utf-8")
    except (UnicodeEncodeError, UnicodeDecodeError):
        return text
    return candidate


def parse_sales_month(date_str: str) -> str:
    months = {m: f"{i:02d}" for i, m in enumerate(day2.MONTH_ABBR, start=1)}
    s = date_str.strip()
    m1 = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", s)
    if m1:
        return f"{m1.group(1)}-{m1.group(2)}"
    m2 = re.fullmatch(r"(\d{4})/(\d{2})/(\d{2})", s)
    if m2:
        return f"{m2.group(1)}-{m2.group(2)}"
    m3 = re.fullmatch(r"(\d{2}) ([A-Za-z]{3}) (\d{4})", s)
    if m3 and m3.group(2) in months:
        return f"{m3.group(3)}-{months[m3.group(2)]}"
    raise AssertionError(f"Unrecognized date format: {date_str!r}")


class Day2Tests(unittest.TestCase):
    SEED = "Student@Example.com"

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_determinism_for_same_seed(self) -> None:
        d1 = self.root / "r1"
        d2 = self.root / "r2"
        d1.mkdir()
        d2.mkdir()
        self.assertEqual(run_day2(d1, "setup", "alice@example.com").returncode, 0)
        self.assertEqual(run_day2(d2, "setup", "  ALICE@EXAMPLE.COM  ").returncode, 0)

        for fname in ("README.txt", "records.jsonl", "sales.csv", "puzzle.json"):
            self.assertEqual(
                (d1 / "lab2" / fname).read_text(encoding="utf-8"),
                (d2 / "lab2" / fname).read_text(encoding="utf-8"),
            )
        self.assertEqual(
            (d1 / "lab2" / "puzzle.png").read_bytes(),
            (d2 / "lab2" / "puzzle.png").read_bytes(),
        )

    def test_force_safety(self) -> None:
        lab2 = self.root / "lab2"
        lab2.mkdir()
        keep = lab2 / "keep.txt"
        keep.write_text("important", encoding="utf-8")

        self.assertEqual(run_day2(self.root, "setup", "a@b.com", "--force").returncode, 1)
        self.assertTrue(keep.is_file())
        self.assertEqual(keep.read_text(encoding="utf-8"), "important")

        shutil.rmtree(lab2)

        # Symlink target must be refused even with --force.
        outside = self.root / "outside_dir"
        outside.mkdir()
        lab2.symlink_to(outside)
        self.assertEqual(run_day2(self.root, "setup", "a@b.com", "--force").returncode, 1)
        self.assertTrue(outside.is_dir())
        lab2.unlink()

        # Normal setup -> repeat fails -> --force rebuilds marked folder.
        self.assertEqual(run_day2(self.root, "setup", "a@b.com").returncode, 0)
        self.assertEqual(run_day2(self.root, "setup", "a@b.com").returncode, 1)
        self.assertEqual(run_day2(self.root, "setup", "b@c.com", "--force").returncode, 0)
        marker = json.loads((lab2 / ".tds_lab2_marker").read_text(encoding="utf-8"))
        self.assertEqual(marker["seed"], "b@c.com")

    def test_busy_port_friendly_error(self) -> None:
        self.assertEqual(run_day2(self.root, "setup", self.SEED).returncode, 0)
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as blocker:
            blocker.bind(("127.0.0.1", 0))
            blocker.listen(1)
            busy_port = blocker.getsockname()[1]
            res = run_day2(self.root, "serve", "--port", str(busy_port))
            self.assertEqual(res.returncode, 1)
            self.assertIn("busy", res.stderr.lower())

    def test_all_files_and_checks_end_to_end(self) -> None:
        self.assertEqual(run_day2(self.root, "setup", self.SEED).returncode, 0)
        lab2 = self.root / "lab2"
        for name in ("README.txt", "records.jsonl", "sales.csv", "puzzle.png", "puzzle.json"):
            self.assertTrue((lab2 / name).is_file(), f"Missing {name}")

        # --- books check ---
        valid_books = self.root / "books.csv"
        with valid_books.open("w", encoding="utf-8", newline="") as fh:
            w = csv.writer(fh)
            w.writerow(["title", "price", "rating"])
            for i in range(1000):
                w.writerow([f"Book Title {i}", f"{12.5 + (i % 40):.2f}", str((i % 5) + 1)])
        self.assertEqual(run_day2(self.root, "check", "books", str(valid_books)).returncode, 0)

        # Invalid books cases
        bad_header = self.root / "bad_hdr.csv"
        bad_header.write_text("name,price,rating\nA,12.0,3\n", encoding="utf-8")
        self.assertEqual(run_day2(self.root, "check", "books", str(bad_header)).returncode, 1)

        bad_dups = self.root / "bad_dups.csv"
        with bad_dups.open("w", encoding="utf-8", newline="") as fh:
            w = csv.writer(fh)
            w.writerow(["title", "price", "rating"])
            for i in range(1000):
                w.writerow([f"Book {i % 500}", "20.00", "4"])
        self.assertEqual(run_day2(self.root, "check", "books", str(bad_dups)).returncode, 1)

        bad_price = self.root / "bad_price.csv"
        with bad_price.open("w", encoding="utf-8", newline="") as fh:
            w = csv.writer(fh)
            w.writerow(["title", "price", "rating"])
            for i in range(1000):
                w.writerow([f"Book {i}", "95.00" if i == 5 else "20.00", "4"])
        self.assertEqual(run_day2(self.root, "check", "books", str(bad_price)).returncode, 1)

        bad_rating = self.root / "bad_rating.csv"
        with bad_rating.open("w", encoding="utf-8", newline="") as fh:
            w = csv.writer(fh)
            w.writerow(["title", "price", "rating"])
            for i in range(1000):
                w.writerow([f"Book {i}", "20.00", "6" if i == 0 else "3"])
        self.assertEqual(run_day2(self.root, "check", "books", str(bad_rating)).returncode, 1)

        # --- records.jsonl solved independently ---
        raw_lines = (lab2 / "records.jsonl").read_text(encoding="utf-8").splitlines()
        self.assertEqual(len(raw_lines), 200)
        cleaned: list[dict[str, object]] = []
        lost = 0
        saw_trailing_comma = False
        saw_single_quotes = False
        saw_mojibake = False
        for line in raw_lines:
            obj = None
            try:
                obj = json.loads(line)
            except json.JSONDecodeError:
                if line.endswith(",}"):
                    try:
                        obj = json.loads(line[:-2] + "}")
                        saw_trailing_comma = True
                    except json.JSONDecodeError:
                        pass
                if obj is None and line.startswith("{'") and line.endswith("}"):
                    try:
                        obj = ast.literal_eval(line)
                        saw_single_quotes = True
                    except (ValueError, SyntaxError):
                        pass
            if obj is None:
                lost += 1
                continue
            fixed_name = fix_mojibake_if_needed(obj["name"])
            fixed_city = fix_mojibake_if_needed(obj["city"])
            if fixed_name != obj["name"] or fixed_city != obj["city"]:
                saw_mojibake = True
            cleaned.append({
                "id": obj["id"],
                "name": fixed_name,
                "city": fixed_city,
                "amount": obj["amount"],
            })

        self.assertTrue(saw_trailing_comma)
        self.assertTrue(saw_single_quotes)
        self.assertTrue(saw_mojibake)
        self.assertGreater(lost, 0)

        clean_path = self.root / "clean.json"
        clean_path.write_text(json.dumps(cleaned, ensure_ascii=False, indent=2), encoding="utf-8")
        res_clean = run_day2(self.root, "check", "clean", str(clean_path), str(lost))
        self.assertEqual(res_clean.returncode, 0, res_clean.stderr + res_clean.stdout)
        # Wrong lost count fails
        self.assertEqual(run_day2(self.root, "check", "clean", str(clean_path), str(lost + 1)).returncode, 1)
        # String amount fails
        bad_amt = json.loads(json.dumps(cleaned))
        bad_amt[0]["amount"] = str(bad_amt[0]["amount"])
        bad_amt_path = self.root / "bad_amt.json"
        bad_amt_path.write_text(json.dumps(bad_amt), encoding="utf-8")
        self.assertEqual(run_day2(self.root, "check", "clean", str(bad_amt_path), str(lost)).returncode, 1)

        # --- sales.csv solved independently ---
        with (lab2 / "sales.csv").open("r", encoding="utf-8", newline="") as fh:
            reader = csv.reader(fh)
            hdr = next(reader)
            self.assertEqual(hdr, ["order_id", "date", "region", "customer", "quantity", "unit_price"])
            all_rows = [tuple(r) for r in reader]
        self.assertEqual(len(all_rows), 3000)
        deduped = list(dict.fromkeys(all_rows))
        self.assertLess(len(deduped), len(all_rows))

        has_blank_qty = any(r[4] == "" for r in deduped)
        has_neg_qty = any(r[4].startswith("-") for r in deduped)
        has_rs = any(r[5].startswith("Rs ") for r in deduped)
        has_space_variant = any(r[2] != r[2].strip() for r in deduped)
        self.assertTrue(has_blank_qty and has_neg_qty and has_rs and has_space_variant)

        total_rev = Decimal("0.00")
        reg_rev: dict[str, Decimal] = {}
        mon_rev: dict[str, Decimal] = {}
        customers: set[str] = set()
        for _oid, d_raw, reg_raw, cust_raw, qty_raw, price_raw in deduped:
            customers.add(cust_raw.strip().lower())
            if qty_raw.strip() == "":
                continue
            qty = int(qty_raw.strip())
            price = Decimal(price_raw.strip().removeprefix("Rs ").replace(",", ""))
            rev = qty * price
            total_rev += rev
            reg = reg_raw.strip().lower()
            mon = parse_sales_month(d_raw)
            reg_rev[reg] = reg_rev.get(reg, Decimal("0")) + rev
            mon_rev[mon] = mon_rev.get(mon, Decimal("0")) + rev

        top_reg_sorted = sorted(reg_rev.items(), key=lambda kv: kv[1], reverse=True)
        top_mon_sorted = sorted(mon_rev.items(), key=lambda kv: kv[1], reverse=True)
        self.assertGreater(top_reg_sorted[0][1], top_reg_sorted[1][1])
        self.assertGreater(top_mon_sorted[0][1], top_mon_sorted[1][1])

        rows_arg = str(len(deduped))
        rev_arg = f"{total_rev:.2f}"
        top_reg = top_reg_sorted[0][0]
        top_mon = top_mon_sorted[0][0]
        cust_arg = str(len(customers))

        res_sales = run_day2(self.root, "check", "sales", rows_arg, rev_arg, top_reg, top_mon, cust_arg)
        self.assertEqual(res_sales.returncode, 0, res_sales.stderr + res_sales.stdout)
        # Wrong answers fail
        self.assertEqual(run_day2(self.root, "check", "sales", "3000", rev_arg, top_reg, top_mon, cust_arg).returncode, 1)
        self.assertEqual(run_day2(self.root, "check", "sales", rows_arg, "0.00", top_reg, top_mon, cust_arg).returncode, 1)
        self.assertEqual(run_day2(self.root, "check", "sales", rows_arg, rev_arg, "invalid", top_mon, cust_arg).returncode, 1)
        self.assertEqual(run_day2(self.root, "check", "sales", rows_arg, rev_arg, top_reg, "2020-01", cust_arg).returncode, 1)
        self.assertEqual(run_day2(self.root, "check", "sales", rows_arg, rev_arg, top_reg, top_mon, "1").returncode, 1)

        # --- puzzle.png + puzzle.json solved independently ---
        word = solve_puzzle_word(lab2 / "puzzle.png", lab2 / "puzzle.json")
        self.assertTrue(5 <= len(word) <= 6)
        self.assertEqual(run_day2(self.root, "check", "image", word).returncode, 0)
        self.assertEqual(run_day2(self.root, "check", "image", word.lower()).returncode, 0)
        self.assertEqual(run_day2(self.root, "check", "image", "WRONG").returncode, 1)

    def test_server_routes_security_and_solutions(self) -> None:
        self.assertEqual(run_day2(self.root, "setup", self.SEED).returncode, 0)
        seed = day2.normalize_seed(self.SEED)
        spec = day2.build_spec(seed)
        server = day2.create_server(spec, port=0, quiet=True)
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            self.assertEqual(server.server_address[0], "127.0.0.1")

            # Host header rejection
            st, _, _ = http_get(port, "/", host_override="evil.example:8000")
            self.assertEqual(st, 403)
            st, _, _ = http_get(port, "/", host_override=f"127.0.0.1:{port + 1}")
            self.assertEqual(st, 403)
            st, _, _ = http_get(port, "/", host_override=f"localhost:{port}")
            self.assertEqual(st, 200)

            # Never serve files from disk
            for disk_path in ("/day2.py", "/README.txt", "/../day2.py", "/records.jsonl", "/lab2/sales.csv"):
                st, _, _ = http_get(port, disk_path)
                self.assertEqual(st, 404, f"Unexpected status for {disk_path}: {st}")

            # Home lists all 5 practice pages
            st, _, body = http_get(port, "/")
            self.assertEqual(st, 200)
            home_html = body.decode("utf-8")
            for route in ("/escape", "/vault", "/shop", "/ledger", "/sensors"):
                self.assertIn(f'href="{route}"', home_html)

            # /escape solved independently
            st, hdrs, body = http_get(port, "/escape")
            self.assertEqual(st, 200)
            self.assertIn("x-clue-1", hdrs)
            self.assertIn("set-cookie", hdrs)
            esc_html = body.decode("utf-8")
            vis = VisibleTextParser()
            vis.feed(esc_html)
            # Decode the console message from the script
            m_bytes = re.search(r"const bytes = (\[[0-9,\s]+\]);", esc_html)
            m_key = re.search(r"const k = (\d+);", esc_html)
            self.assertIsNotNone(m_bytes)
            self.assertIsNotNone(m_key)
            assert m_bytes and m_key
            key = int(m_key.group(1))
            decoded_msg = "".join(chr(b ^ key) for b in json.loads(m_bytes.group(1)))
            m_code = re.search(r"(ESC-[0-9A-F]+)", decoded_msg)
            self.assertIsNotNone(m_code)
            assert m_code
            esc_code = m_code.group(1)
            self.assertNotIn(esc_code, vis.text())
            self.assertEqual(run_day2(self.root, "check", "escape", esc_code).returncode, 0)
            self.assertEqual(run_day2(self.root, "check", "escape", "ESC-00000000").returncode, 1)

            # /vault solved independently
            st, hdrs, body = http_get(port, "/api/vault")
            self.assertEqual(st, 403)
            self.assertIn("application/json", hdrs.get("content-type", ""))
            st, _, vbody = http_get(port, "/vault")
            self.assertEqual(st, 200)
            vhtml = vbody.decode("utf-8")
            m_hdr = re.search(r'headers:\s*\{\s*"([^"]+)":\s*"([^"]+)"\s*\}', vhtml)
            self.assertIsNotNone(m_hdr)
            assert m_hdr
            v_header, v_token = m_hdr.groups()
            st, _, ok_body = http_get(port, "/api/vault", headers={v_header: v_token})
            self.assertEqual(st, 200)
            v_code = json.loads(ok_body.decode("utf-8"))["code"]
            self.assertNotIn(v_code, vhtml)
            self.assertEqual(run_day2(self.root, "check", "vault", v_code).returncode, 0)
            self.assertEqual(run_day2(self.root, "check", "vault", "VLT-00000000").returncode, 1)

            # /shop HTML has no product data; paginated API works at 0.3s spacing
            st, _, sbody = http_get(port, "/shop")
            self.assertEqual(st, 200)
            shtml = sbody.decode("utf-8")
            self.assertNotIn(spec.products[0]["name"], shtml)

            page = 1
            total_value = Decimal("0.00")
            all_pids: list[int] = []
            while True:
                st, hdrs, abody = http_get(port, f"/api/products?page={page}")
                self.assertEqual(st, 200, f"Unexpected 429 or error on gentle pace page {page}")
                data = json.loads(abody.decode("utf-8"))
                for item in data["products"]:
                    all_pids.append(item["id"])
                    total_value += Decimal(str(item["price"])) * int(item["stock"])
                if not data["has_next"]:
                    break
                page = data["next_page"]
                time.sleep(0.3)

            self.assertEqual(len(all_pids), len(set(all_pids)))
            self.assertGreater(page, 2)
            self.assertEqual(run_day2(self.root, "check", "api", f"{total_value:.2f}").returncode, 0)
            self.assertEqual(run_day2(self.root, "check", "api", "0.00").returncode, 1)

            # Rapid burst MUST trigger 429 + Retry-After
            got_429 = False
            retry_after = None
            for _ in range(15):
                st, hdrs, _ = http_get(port, "/api/products?page=1")
                if st == 429:
                    got_429 = True
                    retry_after = hdrs.get("retry-after")
                    break
            self.assertTrue(got_429, "Expected 429 when firing rapid requests")
            self.assertIsNotNone(retry_after)

            # /ledger solved independently
            st, _, lbody = http_get(port, "/ledger")
            self.assertEqual(st, 200)
            lp = LedgerParser()
            lp.feed(lbody.decode("utf-8"))
            self.assertGreater(len(lp.void_amounts), 0)
            self.assertGreater(len(lp.all_amounts), len(lp.amounts) + len(lp.void_amounts))
            self.assertTrue(any("," in a for a in lp.amounts))
            ledger_sum = sum(Decimal(a.replace(",", "")) for a in lp.amounts)
            self.assertEqual(run_day2(self.root, "check", "sum", f"{ledger_sum:.2f}").returncode, 0)
            wrong_sum = sum(Decimal(a.replace(",", "")) for a in lp.all_amounts)
            self.assertEqual(run_day2(self.root, "check", "sum", f"{wrong_sum:.2f}").returncode, 1)

            # /sensors solved independently; no readings verbatim in HTML source
            st, _, sns_body = http_get(port, "/sensors")
            self.assertEqual(st, 200)
            sns_html = sns_body.decode("utf-8")
            m_a = re.search(r'const a = parseInt\("([0-9a-f]+)", 16\);', sns_html)
            m_b = re.search(r'const b = parseInt\("([0-9a-f]+)", 16\);', sns_html)
            m_cnt = re.search(r"const total = \((\d+) \^ (\d+)\);", sns_html)
            self.assertIsNotNone(m_a)
            self.assertIsNotNone(m_b)
            self.assertIsNotNone(m_cnt)
            assert m_a and m_b and m_cnt
            state = (int(m_a.group(1), 16) ^ int(m_b.group(1), 16)) % 2147483647
            if state <= 0:
                state = 1234567
            cnt = int(m_cnt.group(1)) ^ int(m_cnt.group(2))
            vals = []
            for _ in range(cnt):
                state = (state * 48271) % 2147483647
                val = 1000 + (state % 9000)
                self.assertNotIn(str(val), sns_html)
                vals.append(val)
            self.assertEqual(run_day2(self.root, "check", "js", str(sum(vals))).returncode, 0)
            self.assertEqual(run_day2(self.root, "check", "js", str(sum(vals) + 1)).returncode, 1)
        finally:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    unittest.main()
