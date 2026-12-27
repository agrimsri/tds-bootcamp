#!/usr/bin/env python3
# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""TDS Bootcamp Day 2 lab generator, practice server, and checker.

Run from the folder that contains this script:
    uv run day2.py setup you@example.com
    uv run day2.py serve
    uv run day2.py check <task> [args...]
"""

from __future__ import annotations

import argparse
import csv
import errno
import hashlib
import html
import json
import math
import random
import re
import shutil
import struct
import sys
import threading
import time
import zlib
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlsplit

MARKER_NAME = ".tds_lab2_marker"
MARKER_TOOL = "tds-bootcamp-day2-lab"
MARKER_VERSION = 1

MONTH_ABBR = (
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
)

REGIONS = ("north", "south", "east", "west", "central")

# All names/cities verified to round-trip cleanly through UTF-8 -> cp1252 -> UTF-8.
# (Bytes 0x81, 0x8D, 0x8F, 0x90, 0x9D are unassigned in cp1252 and avoided here.)
MOJIBAKE_NAMES = (
    "José García",
    "Müller Hans",
    "François René",
    "Søren Lind",
    "Zoë Lefèvre",
    "Renée Duval",
    "André López",
    "Cécile Moreau",
    "Jürgen Weber",
    "Prīti Menon",
    "Ānand Rao",
    "Kṛṣṇa Pillai",
    "Dīpak Kulkarni",
    "Śiva Iyer",
    "Sūrya Nair",
    "Dēvī Verma",
    "मीना राव",
    "दीपक जोशी",
    "कविता सेन",
    "सूरज मेहता",
)

MOJIBAKE_CITIES = (
    "Zürich",
    "München",
    "Malmö",
    "Genève",
    "Nîmes",
    "Orléans",
    "Düsseldorf",
    "København",
    "Mysūru",
    "Bhubaneśwar",
    "Thrissūr",
    "Tirūpati",
    "Maduraī",
    "मैसूर",
)

CLEAN_NAMES = (
    "Asha Rao",
    "Ravi Menon",
    "Meena Iyer",
    "Vikram Joshi",
    "Priya Nair",
    "Karan Shah",
    "Neha Gupta",
    "Arjun Verma",
    "Divya Reddy",
    "Rohan Desai",
    "Sneha Kapoor",
    "Suresh Pillai",
    "Anita Das",
    "Deepak Malhotra",
    "Kavita Bose",
    "Nikhil Jain",
    "Pooja Kulkarni",
    "Siddharth Roy",
    "Lakshmi Subramanian",
    "Amit Sinha",
)

CLEAN_CITIES = (
    "Chennai",
    "Kochi",
    "Bengaluru",
    "Hyderabad",
    "Pune",
    "Mumbai",
    "Jaipur",
    "Kolkata",
    "Ahmedabad",
    "Lucknow",
    "Nagpur",
    "Surat",
    "Coimbatore",
    "Indore",
)

PRODUCT_ADJECTIVES = (
    "Compact", "Brass", "Ceramic", "Travel", "Canvas", "Pocket",
    "Studio", "Folding", "Insulated", "Woven", "Modular", "Steel",
    "Field", "Classic", "Slim", "Heavy", "Bright", "Quiet",
)

PRODUCT_NOUNS = (
    "Notebook", "Kettle", "Lamp", "Mug", "Backpack", "Stand",
    "Timer", "Bottle", "Planter", "Cable", "Clipboard", "Tray",
    "Speaker", "Thermos", "Compass", "Folder", "Case", "Charger",
)

PRODUCT_CATEGORIES = (
    "desk", "kitchen", "travel", "audio", "lighting", "storage",
)

PUZZLE_WORDS = (
    "BYTES", "CACHE", "CLOUD", "DEBUG", "FETCH",
    "GRAPH", "INDEX", "LOCKS", "NODES", "PARSE",
    "PROXY", "QUERY", "ROUTE", "SCALE", "SHEET",
    "STACK", "TABLE", "TOKEN", "TRACE", "VALID",
)

# 5x7 uppercase bitmap font (each row is 5 chars: '#' = ink, '.' = background)
FONT_5X7: dict[str, tuple[str, ...]] = {
    "A": (".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"),
    "B": ("####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."),
    "C": (".####", "#....", "#....", "#....", "#....", "#....", ".####"),
    "D": ("####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."),
    "E": ("#####", "#....", "#....", "####.", "#....", "#....", "#####"),
    "F": ("#####", "#....", "#....", "####.", "#....", "#....", "#...."),
    "G": (".####", "#....", "#....", "#..##", "#...#", "#...#", ".###."),
    "H": ("#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"),
    "I": ("#####", "..#..", "..#..", "..#..", "..#..", "..#..", "#####"),
    "J": ("..###", "...#.", "...#.", "...#.", "#..#.", "#..#.", ".##.."),
    "K": ("#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"),
    "L": ("#....", "#....", "#....", "#....", "#....", "#....", "#####"),
    "M": ("#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"),
    "N": ("#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#", "#...#"),
    "O": (".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."),
    "P": ("####.", "#...#", "#...#", "####.", "#....", "#....", "#...."),
    "Q": (".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"),
    "R": ("####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"),
    "S": (".####", "#....", "#....", ".###.", "....#", "....#", "####."),
    "T": ("#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."),
    "U": ("#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."),
    "V": ("#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."),
    "W": ("#...#", "#...#", "#...#", "#.#.#", "#.#.#", "##.##", "#...#"),
    "X": ("#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"),
    "Y": ("#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."),
    "Z": ("#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"),
}

LEDGER_DESCRIPTIONS = (
    "Cloud hosting invoice", "Hardware deposit", "Training workshop",
    "Support renewal", "API usage fee", "Storage expansion",
    "Consulting retainer", "Domain transfer", "Audit review",
    "Backup subscription", "License seat", "Analytics bundle",
    "Lab equipment", "Shipping charge", "Gateway fee",
)


@dataclass(frozen=True)
class LabSpec:
    seed: str
    # /escape
    escape_cookie_name: str
    escape_cookie_value: str
    escape_code: str
    # /vault
    vault_header: str
    vault_token: str
    vault_code: str
    # /shop
    products: tuple[dict[str, Any], ...]
    products_per_page: int
    api_total: Decimal
    # /ledger
    ledger_rows: tuple[tuple[str, str, int, bool], ...]  # (ref, desc, cents, is_void)
    decoy_before: tuple[tuple[str, int], ...]
    decoy_after: tuple[tuple[str, int], ...]
    ledger_total: Decimal
    # /sensors
    sensor_seed: int
    sensor_count: int
    sensor_mask: int
    sensor_readings: tuple[int, ...]
    sensors_total: int
    # records.jsonl
    records_lines: tuple[str, ...]
    records_clean: dict[int, dict[str, Any]]
    records_lost_count: int
    # sales.csv
    sales_csv_rows: tuple[tuple[str, str, str, str, str, str], ...]
    sales_unique_rows: int
    sales_revenue: Decimal
    sales_top_region: str
    sales_top_month: str
    sales_customers: int
    # puzzle
    puzzle_word: str
    puzzle_png: bytes
    puzzle_json: dict[str, Any]


def normalize_seed(raw: str) -> str:
    seed = raw.strip().lower()
    if not seed:
        raise ValueError("Seed cannot be empty. Pass your email address.")
    return seed


def seed_rng(seed: str, namespace: str) -> random.Random:
    digest = hashlib.sha256(f"{seed}::{namespace}".encode("utf-8")).digest()
    return random.Random(int.from_bytes(digest, "big"))


def _digest_hex(seed: str, namespace: str, length: int = 8) -> str:
    return hashlib.sha256(f"{seed}::{namespace}".encode("utf-8")).hexdigest()[:length]


def lab_root() -> Path:
    return Path.cwd() / "lab2"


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
            "No ./lab2 directory found here. Run 'uv run day2.py setup YOUR_EMAIL' first."
        )
    if target.is_symlink() or not target.is_dir():
        raise RuntimeError("./lab2 is not a regular lab directory created by day2.py.")
    marker = read_marker(target)
    if marker is None:
        raise RuntimeError(
            "./lab2 is missing its day2.py marker file. Run setup in a clean folder."
        )
    return target, normalize_seed(marker["seed"])


def _to_mojibake(text: str) -> str:
    """Encode UTF-8 bytes and decode them as cp1252, asserting reversibility."""
    raw = text.encode("utf-8")
    garbled = raw.decode("cp1252")
    restored = garbled.encode("cp1252").decode("utf-8")
    if restored != text:
        raise RuntimeError(f"Non-reversible mojibake string: {text!r}")
    return garbled


def _sensor_sequence(seed0: int, count: int) -> list[int]:
    """Deterministic Park-Miller MINSTD generator exact in both Python and JS."""
    state = seed0 % 2147483647
    if state <= 0:
        state = 1234567
    values: list[int] = []
    for _ in range(count):
        state = (state * 48271) % 2147483647
        values.append(1000 + (state % 9000))
    return values


def _build_records(seed: str) -> tuple[tuple[str, ...], dict[int, dict[str, Any]], int]:
    rng = seed_rng(seed, "records")
    total_lines = 200
    lost_count = rng.randint(16, 26)
    repairable_count = rng.randint(52, 66)
    clean_count = total_lines - lost_count - repairable_count

    kinds = (
        ["clean"] * clean_count
        + ["repairable"] * repairable_count
        + ["lost"] * lost_count
    )
    rng.shuffle(kinds)

    lines: list[str] = []
    expected: dict[int, dict[str, Any]] = {}
    actual_lost = 0

    for idx, kind in enumerate(kinds, start=1):
        rec_id = 1000 + idx
        use_mojibake = rng.random() < 0.35
        if use_mojibake:
            name_clean = rng.choice(MOJIBAKE_NAMES)
            city_clean = rng.choice(MOJIBAKE_CITIES)
            name_out = _to_mojibake(name_clean) if rng.random() < 0.75 else name_clean
            city_out = _to_mojibake(city_clean) if rng.random() < 0.75 else city_clean
            if name_out == name_clean and city_out == city_clean:
                name_out = _to_mojibake(name_clean)
        else:
            name_clean = rng.choice(CLEAN_NAMES)
            city_clean = rng.choice(CLEAN_CITIES)
            name_out = name_clean
            city_out = city_clean

        # Integer or 2-decimal number
        if rng.random() < 0.3:
            amount: int | float = rng.randint(25, 2500)
        else:
            amount = round(rng.randint(2500, 250000) / 100.0, 2)

        if kind == "lost":
            actual_lost += 1
            full = json.dumps(
                {"id": rec_id, "name": name_out, "city": city_out, "amount": amount},
                ensure_ascii=False,
            )
            cut_mode = rng.choice(("mid_name", "mid_city", "no_amount"))
            if cut_mode == "mid_name":
                marker = full.find('"city"')
                cut = max(12, marker - rng.randint(4, 9))
            elif cut_mode == "mid_city":
                marker = full.find('"amount"')
                cut = max(18, marker - rng.randint(3, 8))
            else:
                marker = full.find('"amount"')
                cut = marker + len('"amount": ')
            lines.append(full[:cut])
            continue

        expected[rec_id] = {
            "id": rec_id,
            "name": name_clean,
            "city": city_clean,
            "amount": amount,
        }

        if kind == "clean":
            lines.append(
                json.dumps(
                    {"id": rec_id, "name": name_out, "city": city_out, "amount": amount},
                    ensure_ascii=False,
                )
            )
        else:
            # Repairable: either trailing comma or single quotes.
            style = rng.choice(("trailing_comma", "single_quotes"))
            if style == "trailing_comma":
                body = json.dumps(
                    {"id": rec_id, "name": name_out, "city": city_out, "amount": amount},
                    ensure_ascii=False,
                )
                lines.append(body[:-1] + ",}")
            else:
                lines.append(
                    f"{{'id': {rec_id}, 'name': '{name_out}', 'city': '{city_out}', 'amount': {amount}}}"
                )

    return tuple(lines), expected, actual_lost


def _format_date(year: int, month: int, day: int, fmt: str) -> str:
    if fmt == "iso":
        return f"{year:04d}-{month:02d}-{day:02d}"
    if fmt == "dmy_mon":
        return f"{day:02d} {MONTH_ABBR[month - 1]} {year:04d}"
    return f"{year:04d}/{month:02d}/{day:02d}"


def _format_price(price_cents: int, fmt: str) -> str:
    whole, frac = divmod(price_cents, 100)
    if fmt == "plain":
        return f"{whole}.{frac:02d}"
    if fmt == "comma":
        return f"{whole:,}.{frac:02d}"
    return f"Rs {whole:,}.{frac:02d}"


def _variant_text(value: str, rng: random.Random) -> str:
    mode = rng.choice(("clean", "title", "upper", "space_left", "space_both", "upper_space"))
    if mode == "clean":
        return value
    if mode == "title":
        return value.title()
    if mode == "upper":
        return value.upper()
    if mode == "space_left":
        return f"  {value.title()}"
    if mode == "space_both":
        return f" {value} "
    return f" {value.upper()}  "


def _build_sales(
    seed: str,
) -> tuple[tuple[tuple[str, str, str, str, str, str], ...], int, Decimal, str, str, int]:
    rng = seed_rng(seed, "sales")
    winner_region = rng.choice(REGIONS)
    winner_month = rng.randint(1, 12)

    region_weights = [2.2 if r == winner_region else 1.0 for r in REGIONS]
    month_weights = [2.4 if m == winner_month else 1.0 for m in range(1, 13)]

    first_names = (
        "Asha", "Ravi", "Meena", "Vikram", "Priya", "Karan", "Neha", "Arjun",
        "Divya", "Rohan", "Sneha", "Suresh", "Anita", "Deepak", "Kavita", "Nikhil",
    )
    last_names = (
        "Rao", "Menon", "Iyer", "Joshi", "Nair", "Shah", "Gupta", "Verma",
        "Reddy", "Desai", "Kapoor", "Pillai", "Das", "Bose", "Jain", "Roy",
    )
    customer_pool: list[str] = []
    used_cust: set[str] = set()
    target_customers = rng.randint(85, 115)
    while len(customer_pool) < target_customers:
        cand = f"{rng.choice(first_names)} {rng.choice(last_names)}".lower()
        if cand not in used_cust:
            used_cust.add(cand)
            customer_pool.append(cand)

    unique_count = rng.randint(2760, 2840)
    dup_count = 3000 - unique_count

    unique_rows: list[tuple[str, str, str, str, str, str]] = []
    region_rev: dict[str, int] = {r: 0 for r in REGIONS}
    month_rev: dict[str, int] = {f"2025-{m:02d}": 0 for m in range(1, 13)}
    total_rev_cents = 0
    seen_customers: set[str] = set()

    for i in range(1, unique_count + 1):
        order_id = f"ORD-{i:05d}"
        month = rng.choices(range(1, 13), weights=month_weights, k=1)[0]
        day = rng.randint(1, 28)
        date_fmt = rng.choice(("iso", "dmy_mon", "slash"))
        date_str = _format_date(2025, month, day, date_fmt)

        region = rng.choices(REGIONS, weights=region_weights, k=1)[0]
        region_str = _variant_text(region, rng)

        customer = rng.choice(customer_pool)
        customer_str = _variant_text(customer, rng)
        seen_customers.add(customer.strip().lower())

        price_cents = rng.randint(15000, 350000)
        price_fmt = rng.choice(("plain", "comma", "rs"))
        price_str = _format_price(price_cents, price_fmt)

        roll = rng.random()
        if roll < 0.035:
            qty_str = ""
        elif roll < 0.085:
            qty = -rng.randint(1, 3)
            qty_str = str(qty)
            rev = qty * price_cents
            total_rev_cents += rev
            region_rev[region] += rev
            month_rev[f"2025-{month:02d}"] += rev
        else:
            qty = rng.randint(1, 9)
            qty_str = str(qty)
            rev = qty * price_cents
            total_rev_cents += rev
            region_rev[region] += rev
            month_rev[f"2025-{month:02d}"] += rev

        unique_rows.append((order_id, date_str, region_str, customer_str, qty_str, price_str))

    # Guarantee no ties for top region or top month.
    sorted_regions = sorted(region_rev.items(), key=lambda kv: kv[1], reverse=True)
    sorted_months = sorted(month_rev.items(), key=lambda kv: kv[1], reverse=True)
    if sorted_regions[0][1] <= sorted_regions[1][1]:
        raise RuntimeError("Unexpected tie in sales top region.")
    if sorted_months[0][1] <= sorted_months[1][1]:
        raise RuntimeError("Unexpected tie in sales top month.")

    # Add exact duplicate rows and shuffle.
    dup_rows = [rng.choice(unique_rows) for _ in range(dup_count)]
    all_rows = unique_rows + dup_rows
    rng.shuffle(all_rows)

    total_rev = (Decimal(total_rev_cents) / Decimal(100)).quantize(Decimal("0.01"))
    return (
        tuple(all_rows),
        unique_count,
        total_rev,
        sorted_regions[0][0],
        sorted_months[0][0],
        len(seen_customers),
    )


def _png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(chunk_type + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)


def _encode_png_rgb(width: int, height: int, pixels: bytearray) -> bytes:
    """Write an 8-bit RGB PNG using only stdlib zlib and struct."""
    header = b"\x89PNG\r\n\x1a\n"
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    raw = bytearray()
    stride = width * 3
    for y in range(height):
        raw.append(0)  # filter type None
        raw.extend(pixels[y * stride:(y + 1) * stride])
    idat = zlib.compress(bytes(raw), level=6)
    return header + _png_chunk(b"IHDR", ihdr) + _png_chunk(b"IDAT", idat) + _png_chunk(b"IEND", b"")


def _build_puzzle(seed: str) -> tuple[str, bytes, dict[str, Any]]:
    rng = seed_rng(seed, "puzzle")
    word = rng.choice(PUZZLE_WORDS)

    width, height = 384, 128
    cols, rows = 6, 4
    tile_w = width // cols  # 64
    tile_h = height // rows  # 32

    bg = (244, 246, 250)
    fg = (18, 38, 66)
    accent = (23, 78, 138)

    canvas = bytearray(width * height * 3)
    for y in range(height):
        color = accent if (y < 6 or y >= height - 6) else bg
        for x in range(width):
            pos = (y * width + x) * 3
            canvas[pos:pos + 3] = bytes(color)

    # Render word centered using 5x7 font scaled by 10x (Wait: 5 letters * 6 - 1 = 29; scale 10 = 290px).
    scale = 10
    char_w = 5
    char_h = 7
    gap = 2
    grid_w = len(word) * char_w + (len(word) - 1) * gap
    origin_x = (width - grid_w * scale) // 2
    origin_y = (height - char_h * scale) // 2

    for idx, ch in enumerate(word):
        glyph = FONT_5X7[ch]
        gx0 = origin_x + idx * (char_w + gap) * scale
        for ry, row_str in enumerate(glyph):
            for rx, bit in enumerate(row_str):
                if bit != "#":
                    continue
                for dy in range(scale):
                    py = origin_y + ry * scale + dy
                    if 0 <= py < height:
                        row_off = py * width * 3
                        px0 = gx0 + rx * scale
                        for dx in range(scale):
                            px = px0 + dx
                            if 0 <= px < width:
                                off = row_off + px * 3
                                canvas[off:off + 3] = bytes(fg)

    # Build a non-trivial permutation: dst slot -> src slot in puzzle.png.
    coords = [(c, r) for r in range(rows) for c in range(cols)]
    shuffled_dst_positions = coords[:]
    while True:
        rng.shuffle(shuffled_dst_positions)
        moved = sum(1 for a, b in zip(coords, shuffled_dst_positions) if a != b)
        if moved >= len(coords) - 4:
            break

    # Place original tile at orig=(oc, or) into scrambled slot src=(sc, sr) in puzzle.png.
    scrambled = bytearray(len(canvas))
    tiles_meta: list[dict[str, int]] = []
    for (oc, orow), (sc, srow) in zip(coords, shuffled_dst_positions):
        for ty in range(tile_h):
            o_start = ((orow * tile_h + ty) * width + oc * tile_w) * 3
            s_start = ((srow * tile_h + ty) * width + sc * tile_w) * 3
            scrambled[s_start:s_start + tile_w * 3] = canvas[o_start:o_start + tile_w * 3]
        tiles_meta.append({
            "dst_col": oc,
            "dst_row": orow,
            "src_col": sc,
            "src_row": srow,
        })

    png_bytes = _encode_png_rgb(width, height, scrambled)
    puzzle_meta = {
        "width": width,
        "height": height,
        "cols": cols,
        "rows": rows,
        "tile_width": tile_w,
        "tile_height": tile_h,
        "mapping_description": (
            "Each entry in 'tiles' describes one destination slot in the ORIGINAL "
            "(rebuilt) image. Crop the tile at (src_col, src_row) from puzzle.png and "
            "paste it at (dst_col, dst_row) in the rebuilt image. Coordinates are "
            "0-indexed from the top-left corner."
        ),
        "tiles": tiles_meta,
    }
    return word, png_bytes, puzzle_meta


def build_spec(seed: str) -> LabSpec:
    # 1. /escape
    escape_cookie_name = "tds_stage2"
    escape_token = _digest_hex(seed, "escape-cookie", 6)
    escape_cookie_value = f"open-console-{escape_token}"
    escape_code = f"ESC-{_digest_hex(seed, 'escape-code', 8).upper()}"

    # 2. /vault
    v_rng = seed_rng(seed, "vault")
    vault_header = v_rng.choice(("X-Vault-Key", "X-Access-Key", "X-Lab-Token", "X-Gate-Pass"))
    vault_token = f"vk_{_digest_hex(seed, 'vault-token', 12)}"
    vault_code = f"VLT-{_digest_hex(seed, 'vault-code', 8).upper()}"

    # 3. /shop
    p_rng = seed_rng(seed, "shop")
    per_page = 10
    total_products = p_rng.randint(43, 56)
    products: list[dict[str, Any]] = []
    api_total_cents = 0
    for pid in range(1, total_products + 1):
        name = f"{p_rng.choice(PRODUCT_ADJECTIVES)} {p_rng.choice(PRODUCT_NOUNS)} #{pid}"
        category = p_rng.choice(PRODUCT_CATEGORIES)
        price_cents = p_rng.randint(150, 4999)
        stock = p_rng.randint(2, 40)
        api_total_cents += price_cents * stock
        products.append({
            "id": pid,
            "name": name,
            "category": category,
            "price": round(price_cents / 100.0, 2),
            "stock": stock,
        })
    api_total = (Decimal(api_total_cents) / Decimal(100)).quantize(Decimal("0.01"))

    # 4. /ledger
    ld_rng = seed_rng(seed, "ledger")
    row_count = ld_rng.randint(26, 34)
    void_count = ld_rng.randint(6, 9)
    void_flags = [True] * void_count + [False] * (row_count - void_count)
    ld_rng.shuffle(void_flags)
    ledger_rows: list[tuple[str, str, int, bool]] = []
    ledger_total_cents = 0
    for idx, is_void in enumerate(void_flags, start=1):
        ref = f"INV-{200 + idx}"
        desc = ld_rng.choice(LEDGER_DESCRIPTIONS)
        # Mix smaller numbers and >=1000 numbers so commas appear regularly.
        if ld_rng.random() < 0.55:
            cents = ld_rng.randint(100000, 1450000)
        else:
            cents = ld_rng.randint(4500, 99999)
        if not is_void:
            ledger_total_cents += cents
        ledger_rows.append((ref, desc, cents, is_void))
    ledger_total = (Decimal(ledger_total_cents) / Decimal(100)).quantize(Decimal("0.01"))

    decoy_before = tuple(
        (f"Q{q} Forecast", ld_rng.randint(120000, 950000)) for q in range(1, 5)
    )
    decoy_after = tuple(
        (f"Draft item {i}", ld_rng.randint(20000, 350000)) for i in range(1, 6)
    )

    # 5. /sensors — ensure none of the computed readings appear verbatim in HTML source.
    s_rng = seed_rng(seed, "sensors")
    sensor_count = s_rng.randint(14, 20)
    sensor_mask = s_rng.randint(0x11111, 0x7FFFF)
    for _ in range(100):
        sensor_seed = s_rng.randint(100000, 2147483000)
        readings = _sensor_sequence(sensor_seed, sensor_count)
        total = sum(readings)
        masked_hex = format(sensor_seed ^ sensor_mask, "x")
        mask_hex = format(sensor_mask, "x")
        if all(str(v) not in masked_hex and str(v) not in mask_hex for v in readings) and str(total) not in masked_hex:
            break
    else:
        readings = _sensor_sequence(sensor_seed, sensor_count)
        total = sum(readings)

    # 6. records.jsonl
    records_lines, records_clean, records_lost_count = _build_records(seed)

    # 7. sales.csv
    (
        sales_csv_rows,
        sales_unique_rows,
        sales_revenue,
        sales_top_region,
        sales_top_month,
        sales_customers,
    ) = _build_sales(seed)

    # 8. puzzle.png + puzzle.json
    puzzle_word, puzzle_png, puzzle_json = _build_puzzle(seed)

    return LabSpec(
        seed=seed,
        escape_cookie_name=escape_cookie_name,
        escape_cookie_value=escape_cookie_value,
        escape_code=escape_code,
        vault_header=vault_header,
        vault_token=vault_token,
        vault_code=vault_code,
        products=tuple(products),
        products_per_page=per_page,
        api_total=api_total,
        ledger_rows=tuple(ledger_rows),
        decoy_before=decoy_before,
        decoy_after=decoy_after,
        ledger_total=ledger_total,
        sensor_seed=sensor_seed,
        sensor_count=sensor_count,
        sensor_mask=sensor_mask,
        sensor_readings=tuple(readings),
        sensors_total=total,
        records_lines=records_lines,
        records_clean=records_clean,
        records_lost_count=records_lost_count,
        sales_csv_rows=sales_csv_rows,
        sales_unique_rows=sales_unique_rows,
        sales_revenue=sales_revenue,
        sales_top_region=sales_top_region,
        sales_top_month=sales_top_month,
        sales_customers=sales_customers,
        puzzle_word=puzzle_word,
        puzzle_png=puzzle_png,
        puzzle_json=puzzle_json,
    )


def _format_readme(spec: LabSpec) -> str:
    return f"""TDS Bootcamp Day 2 Lab ({spec.seed})
====================================

Files in this folder:
- records.jsonl  Damaged JSON Lines file ({len(spec.records_lines)} lines)
- sales.csv      Messy sales export ({len(spec.sales_csv_rows)} data rows)
- puzzle.png     Scrambled image ({spec.puzzle_json['width']}x{spec.puzzle_json['height']} px)
- puzzle.json    Tile mapping explaining how to rebuild puzzle.png

1. records.jsonl -> clean.json
------------------------------
Task command:
    uv run day2.py check clean clean.json LOST_COUNT

Rules:
- Read records.jsonl line by line as UTF-8.
- Clean JSON lines and repairable lines must BOTH be recovered.
  Repairable syntax problems are:
    * a trailing comma before the closing brace '}}'
    * single quotes instead of double quotes around keys/strings
- Truncated lines (cut off before the record is complete) cannot be honestly
  repaired. Count them and pass that number as LOST_COUNT.
- Text fields (name, city) may contain mojibake: UTF-8 bytes that were
  wrongly decoded as Windows-1252 (cp1252). Fix every such string back to
  its original UTF-8 text.
- Write clean.json as a JSON array of objects with exact keys:
    id (integer), name (string), city (string), amount (JSON number).
- Row order in clean.json does not matter.

2. sales.csv -> five answers
----------------------------
Task command:
    uv run day2.py check sales ROWS REVENUE TOP_REGION TOP_MONTH CUSTOMERS

Columns: order_id,date,region,customer,quantity,unit_price

Exact definitions:
- First remove exact duplicate rows (keep one copy of each identical row).
- Dates appear in unambiguous formats such as 2025-03-07, 07 Mar 2025,
  and 2025/03/07.
- unit_price may be plain (e.g. 450.00), comma-formatted (1,299.00),
  or prefixed with "Rs " (e.g. "Rs 1,299.00").
- region and customer have mixed case and extra leading/trailing spaces.
- quantity may be blank (missing) or negative (a return).

Answers:
- ROWS        Number of data rows AFTER removing exact duplicates.
- REVENUE     Sum of (quantity * unit_price) across deduplicated rows where
              quantity is NOT blank. Negative quantities (returns) subtract.
              Round to 2 decimal places (e.g. 123456.78).
- TOP_REGION  Region with the highest REVENUE (trimmed, lowercase).
- TOP_MONTH   Month with the highest REVENUE formatted as YYYY-MM.
- CUSTOMERS   Count of distinct customers (trimmed, case-insensitive) across
              ALL deduplicated rows (including rows with blank quantity).

3. puzzle.png + puzzle.json
---------------------------
Task command:
    uv run day2.py check image WORD

{spec.puzzle_json['mapping_description']}
"""


def cmd_setup(seed_raw: str, force: bool) -> int:
    seed = normalize_seed(seed_raw)
    target = lab_root()
    cwd_resolved = Path.cwd().resolve()

    if target.exists() or target.is_symlink():
        if target.is_symlink():
            print("FAIL: ./lab2 is a symlink. Refusing to touch it.", file=sys.stderr)
            return 1
        if not target.is_dir():
            print(
                "FAIL: ./lab2 exists and is not a directory. Refusing to overwrite it.",
                file=sys.stderr,
            )
            return 1
        if not force:
            print(
                "FAIL: ./lab2 already exists. Pass --force to rebuild a lab created by day2.py.",
                file=sys.stderr,
            )
            return 1
        if target.resolve().parent != cwd_resolved:
            print(
                "FAIL: ./lab2 does not resolve inside the current directory. Refusing to delete it.",
                file=sys.stderr,
            )
            return 1
        if read_marker(target) is None:
            print(
                "FAIL: ./lab2 does not carry this script's marker file. Refusing to remove it.",
                file=sys.stderr,
            )
            return 1
        shutil.rmtree(target)

    spec = build_spec(seed)
    target.mkdir()
    write_marker(target, seed)

    (target / "README.txt").write_text(_format_readme(spec), encoding="utf-8")
    (target / "records.jsonl").write_text(
        "\n".join(spec.records_lines) + "\n",
        encoding="utf-8",
    )

    with (target / "sales.csv").open("w", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh)
        writer.writerow(["order_id", "date", "region", "customer", "quantity", "unit_price"])
        writer.writerows(spec.sales_csv_rows)

    (target / "puzzle.png").write_bytes(spec.puzzle_png)
    (target / "puzzle.json").write_text(
        json.dumps(spec.puzzle_json, indent=2) + "\n",
        encoding="utf-8",
    )

    print(f"PASS: lab2 created at {target} for seed '{seed}'.")
    print("Created: README.txt, records.jsonl, sales.csv, puzzle.png, puzzle.json.")
    return 0


# ---------------------------------------------------------------------------
# Local practice web server (127.0.0.1 ONLY, strictly in-memory routes)
# ---------------------------------------------------------------------------

class _TokenBucket:
    """Gentle rate limiter: allows short bursts and >=3.3 req/s sustained."""

    def __init__(self, capacity: float = 3.0, refill_per_sec: float = 5.0) -> None:
        self._capacity = capacity
        self._refill_per_sec = refill_per_sec
        self._tokens = capacity
        self._last = time.monotonic()
        self._lock = threading.Lock()

    def allow(self) -> bool:
        with self._lock:
            now = time.monotonic()
            elapsed = max(0.0, now - self._last)
            self._last = now
            self._tokens = min(self._capacity, self._tokens + elapsed * self._refill_per_sec)
            if self._tokens >= 1.0:
                self._tokens -= 1.0
                return True
            return False


_SITE_CSS = """
:root { color-scheme: light dark; font-family: system-ui, -apple-system, sans-serif; }
body { margin: 0 auto; max-width: 52rem; padding: 2rem 1.25rem 3rem; line-height: 1.55; }
a { color: #174e8a; }
@media (prefers-color-scheme: dark) { body { background: #0e1318; color: #eaeef3; } a { color: #7ab6f8; } table, .card { border-color: #2a3442; background: #161d26; } th { background: #1e2631; } .void td { color: #8c9aab; } }
h1 { margin-top: 0; font-size: 1.7rem; }
.nav { margin-bottom: 1.5rem; font-size: 0.92rem; }
.card { padding: 1rem 1.2rem; border: 1px solid #d4dae2; border-radius: 6px; background: #f8fafc; margin: 1rem 0; }
table { width: 100%; border-collapse: collapse; margin: 1rem 0 1.5rem; background: #fff; border: 1px solid #d4dae2; }
th, td { padding: 0.45rem 0.7rem; border-bottom: 1px solid #d4dae2; text-align: left; }
td.amount, th.amount { text-align: right; font-variant-numeric: tabular-nums; font-family: ui-monospace, monospace; }
tr.void td { text-decoration: line-through; opacity: 0.65; }
.pager { display: flex; align-items: center; gap: 0.75rem; margin: 1rem 0; }
button { padding: 0.4rem 0.85rem; border: 1px solid #174e8a; background: #174e8a; color: #fff; border-radius: 4px; cursor: pointer; font-size: 0.92rem; }
button:disabled { opacity: 0.45; cursor: not-allowed; }
.reading-list { list-style: none; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(7.5rem, 1fr)); gap: 0.6rem; }
.reading-list li { border: 1px solid #d4dae2; border-radius: 4px; padding: 0.6rem; text-align: center; font-family: ui-monospace, monospace; font-size: 1.05rem; }
code { font-family: ui-monospace, monospace; }
""".strip()


def _page_shell(title: str, body_html: str, extra_script: str = "") -> bytes:
    script_tag = f"\n<script>\n{extra_script}\n</script>" if extra_script else ""
    doc = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{html.escape(title)} | TDS Day 2 Practice Site</title>
  <style>{_SITE_CSS}</style>
</head>
<body>
  <p class="nav"><a href="/">Practice home</a></p>
  {body_html}{script_tag}
</body>
</html>
"""
    return doc.encode("utf-8")


def _render_index() -> bytes:
    body = """
  <h1>TDS Day 2 Practice Site</h1>
  <p>Everything here runs only on <code>127.0.0.1</code> from memory. Open DevTools (<kbd>F12</kbd>) before exploring.</p>
  <div class="card">
    <ul>
      <li><a href="/escape">/escape</a> &mdash; Header, cookie, and console escape room</li>
      <li><a href="/vault">/vault</a> &mdash; Background API request with a required header</li>
      <li><a href="/shop">/shop</a> &mdash; Paginated product catalog powered by an API</li>
      <li><a href="/ledger">/ledger</a> &mdash; Server-rendered tables with decoys and void rows</li>
      <li><a href="/sensors">/sensors</a> &mdash; Readings built only by client-side JavaScript</li>
    </ul>
  </div>
"""
    return _page_shell("Home", body)


def _render_escape(spec: LabSpec) -> bytes:
    body = """
  <h1>The Quiet Room</h1>
  <div class="card">
    <p>There is nothing to read on this page.</p>
    <p>Open your browser's DevTools and follow the trail of clues.</p>
  </div>
"""
    # Split the console message so raw value doesn't sit plainly in visible HTML text.
    msg = f"Clue 3 (final code): {spec.escape_code}"
    encoded = [ord(ch) ^ 42 for ch in msg]
    script = (
        f"(() => {{\n"
        f"  const k = 42;\n"
        f"  const bytes = {json.dumps(encoded)};\n"
        f"  console.log(bytes.map(b => String.fromCharCode(b ^ k)).join(''));\n"
        f"}})();"
    )
    return _page_shell("Escape", body, script)


def _render_vault(spec: LabSpec) -> bytes:
    body = """
  <h1>The Vault</h1>
  <div class="card">
    <p>Status: <strong id="status">Loading...</strong></p>
    <p>Vault code: <code id="code">(waiting)</code></p>
  </div>
"""
    script = f"""(() => {{
  const statusEl = document.getElementById("status");
  const codeEl = document.getElementById("code");
  fetch("/api/vault", {{
    headers: {{ {json.dumps(spec.vault_header)}: {json.dumps(spec.vault_token)} }}
  }})
    .then(r => {{
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }})
    .then(data => {{
      statusEl.textContent = "Unlocked";
      codeEl.textContent = data.code;
    }})
    .catch(err => {{
      statusEl.textContent = "Blocked (" + err.message + ")";
      codeEl.textContent = "none";
    }});
}})();"""
    return _page_shell("Vault", body, script)


def _render_shop() -> bytes:
    body = """
  <h1>Practice Shop</h1>
  <p>Browse the catalog pages below. Look at the Network tab to see where products come from.</p>
  <p id="status" role="status"></p>
  <table>
    <thead>
      <tr><th>ID</th><th>Product</th><th>Category</th><th class="amount">Price</th><th class="amount">Stock</th></tr>
    </thead>
    <tbody id="product-rows"></tbody>
  </table>
  <div class="pager">
    <button type="button" id="prev">Previous</button>
    <span id="page-info">Page -</span>
    <button type="button" id="next">Next</button>
  </div>
"""
    script = """(() => {
  let currentPage = 1;
  let totalPages = 1;
  const tbody = document.getElementById("product-rows");
  const statusEl = document.getElementById("status");
  const infoEl = document.getElementById("page-info");
  const prevBtn = document.getElementById("prev");
  const nextBtn = document.getElementById("next");

  function cell(text, cls) {
    const td = document.createElement("td");
    td.textContent = String(text);
    if (cls) td.className = cls;
    return td;
  }

  function loadPage(page) {
    statusEl.textContent = "Loading page " + page + "...";
    prevBtn.disabled = true;
    nextBtn.disabled = true;
    fetch("/api/products?page=" + page)
      .then(async r => {
        if (r.status === 429) {
          const wait = r.headers.get("Retry-After") || "1";
          throw new Error("Rate limited (429). Retry after " + wait + "s.");
        }
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(data => {
        currentPage = data.page;
        totalPages = data.total_pages;
        tbody.textContent = "";
        for (const p of data.products) {
          const tr = document.createElement("tr");
          tr.appendChild(cell(p.id));
          tr.appendChild(cell(p.name));
          tr.appendChild(cell(p.category));
          tr.appendChild(cell(p.price.toFixed(2), "amount"));
          tr.appendChild(cell(p.stock, "amount"));
          tbody.appendChild(tr);
        }
        infoEl.textContent = "Page " + currentPage + " of " + totalPages;
        statusEl.textContent = "Showing " + data.products.length + " of " + data.total + " products.";
        prevBtn.disabled = currentPage <= 1;
        nextBtn.disabled = currentPage >= totalPages;
      })
      .catch(err => {
        statusEl.textContent = err.message;
        prevBtn.disabled = currentPage <= 1;
        nextBtn.disabled = currentPage >= totalPages;
      });
  }

  prevBtn.addEventListener("click", () => { if (currentPage > 1) loadPage(currentPage - 1); });
  nextBtn.addEventListener("click", () => { if (currentPage < totalPages) loadPage(currentPage + 1); });
  loadPage(1);
})();"""
    return _page_shell("Shop", body, script)


def _fmt_cents_comma(cents: int) -> str:
    whole, frac = divmod(cents, 100)
    return f"{whole:,}.{frac:02d}"


def _render_ledger(spec: LabSpec) -> bytes:
    before_rows = "\n".join(
        f'      <tr><td>{html.escape(label)}</td><td class="amount">{_fmt_cents_comma(cents)}</td></tr>'
        for label, cents in spec.decoy_before
    )
    ledger_rows_html = []
    for ref, desc, cents, is_void in spec.ledger_rows:
        cls = ' class="void"' if is_void else ""
        status = "Void" if is_void else "Posted"
        ledger_rows_html.append(
            f'      <tr{cls}><td>{html.escape(ref)}</td><td>{html.escape(desc)}</td>'
            f'<td>{status}</td><td class="amount">{_fmt_cents_comma(cents)}</td></tr>'
        )
    after_rows = "\n".join(
        f'      <tr><td>{html.escape(label)}</td><td class="amount">{_fmt_cents_comma(cents)}</td></tr>'
        for label, cents in spec.decoy_after
    )
    body = f"""
  <h1>Account Ledger</h1>
  <p>Only posted rows inside the main ledger table count toward the balance.</p>

  <h2>Quarterly Estimates (not posted)</h2>
  <table id="estimates" class="decoy">
    <thead><tr><th>Period</th><th class="amount">Amount</th></tr></thead>
    <tbody>
{before_rows}
    </tbody>
  </table>

  <h2>Main Ledger</h2>
  <table id="ledger">
    <thead><tr><th>Ref</th><th>Description</th><th>Status</th><th class="amount">Amount</th></tr></thead>
    <tbody>
{chr(10).join(ledger_rows_html)}
    </tbody>
  </table>

  <h2>Pending Drafts (not posted)</h2>
  <table id="drafts" class="decoy">
    <thead><tr><th>Item</th><th class="amount">Amount</th></tr></thead>
    <tbody>
{after_rows}
    </tbody>
  </table>
"""
    return _page_shell("Ledger", body)


def _render_sensors(spec: LabSpec) -> bytes:
    body = """
  <h1>Sensor Board</h1>
  <p>Live readings computed in your browser. View the source to see why plain HTML parsing finds none.</p>
  <ul class="reading-list" id="readings"></ul>
"""
    masked_hex = format(spec.sensor_seed ^ spec.sensor_mask, "x")
    mask_hex = format(spec.sensor_mask, "x")
    # Encode count with simple XOR so numbers are not verbatim in source.
    cnt_key = 0x5A
    cnt_enc = spec.sensor_count ^ cnt_key
    script = f"""(() => {{
  const ul = document.getElementById("readings");
  const a = parseInt("{masked_hex}", 16);
  const b = parseInt("{mask_hex}", 16);
  let state = (a ^ b) % 2147483647;
  if (state <= 0) state = 1234567;
  const total = ({cnt_enc} ^ {cnt_key});
  for (let i = 0; i < total; i += 1) {{
    state = (state * 48271) % 2147483647;
    const val = 1000 + (state % 9000);
    const li = document.createElement("li");
    const tag = document.createElement("small");
    tag.textContent = "S-" + String(i + 1).padStart(2, "0") + ": ";
    const span = document.createElement("span");
    span.className = "reading";
    span.textContent = String(val);
    li.appendChild(tag);
    li.appendChild(span);
    ul.appendChild(li);
  }}
}})();"""
    return _page_shell("Sensors", body, script)


def create_server(
    spec: LabSpec,
    port: int = 8000,
    *,
    quiet: bool = False,
) -> ThreadingHTTPServer:
    bucket = _TokenBucket(capacity=3.0, refill_per_sec=5.0)
    per_page = spec.products_per_page
    total_pages = max(1, math.ceil(len(spec.products) / per_page))

    class PracticeHandler(BaseHTTPRequestHandler):
        server_version = "TDSDay2Practice/1.0"

        def log_message(self, fmt: str, *args: Any) -> None:
            if not quiet:
                super().log_message(fmt, *args)

        def _send_bytes(
            self,
            status: int,
            body: bytes,
            content_type: str,
            extra_headers: list[tuple[str, str]] | None = None,
        ) -> None:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            if extra_headers:
                for name, val in extra_headers:
                    self.send_header(name, val)
            self.end_headers()
            self.wfile.write(body)

        def _send_json(
            self,
            status: int,
            payload: dict[str, Any],
            extra_headers: list[tuple[str, str]] | None = None,
        ) -> None:
            headers = [("Cache-Control", "no-store")]
            if extra_headers:
                headers.extend(extra_headers)
            data = json.dumps(payload, indent=2).encode("utf-8")
            self._send_bytes(status, data, "application/json; charset=utf-8", headers)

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

            parsed = urlsplit(self.path)
            route = parsed.path

            if route == "/":
                self._send_bytes(200, _render_index(), "text/html; charset=utf-8")
                return

            if route == "/escape":
                self._send_bytes(
                    200,
                    _render_escape(spec),
                    "text/html; charset=utf-8",
                    [
                        (
                            "X-Clue-1",
                            f"Inspect cookie '{spec.escape_cookie_name}' in DevTools Application/Storage.",
                        ),
                        (
                            "Set-Cookie",
                            f"{spec.escape_cookie_name}={spec.escape_cookie_value}; Path=/escape; SameSite=Lax",
                        ),
                        ("Cache-Control", "no-store"),
                    ],
                )
                return

            if route == "/vault":
                self._send_bytes(200, _render_vault(spec), "text/html; charset=utf-8")
                return

            if route == "/api/vault":
                provided = self.headers.get(spec.vault_header)
                if provided != spec.vault_token:
                    self._send_json(
                        HTTPStatus.FORBIDDEN,
                        {"error": "Forbidden", "message": "Access denied."},
                    )
                    return
                self._send_json(200, {"code": spec.vault_code})
                return

            if route == "/shop":
                self._send_bytes(200, _render_shop(), "text/html; charset=utf-8")
                return

            if route == "/api/products":
                if not bucket.allow():
                    self._send_json(
                        HTTPStatus.TOO_MANY_REQUESTS,
                        {
                            "error": "Too many requests",
                            "message": "Slow down and retry after 1 second.",
                        },
                        extra_headers=[("Retry-After", "1")],
                    )
                    return
                qs = parse_qs(parsed.query)
                page_raw = qs.get("page", ["1"])[0]
                try:
                    page = int(page_raw)
                except ValueError:
                    self._send_json(
                        HTTPStatus.BAD_REQUEST,
                        {"error": "Bad request", "message": "page must be an integer."},
                    )
                    return
                if page < 1:
                    self._send_json(
                        HTTPStatus.BAD_REQUEST,
                        {"error": "Bad request", "message": "page must be >= 1."},
                    )
                    return
                if page > total_pages:
                    self._send_json(
                        HTTPStatus.NOT_FOUND,
                        {
                            "error": "Not found",
                            "message": f"Only {total_pages} page(s) available.",
                            "total_pages": total_pages,
                        },
                    )
                    return
                start = (page - 1) * per_page
                end = start + per_page
                self._send_json(
                    200,
                    {
                        "page": page,
                        "per_page": per_page,
                        "total": len(spec.products),
                        "total_pages": total_pages,
                        "has_next": page < total_pages,
                        "next_page": page + 1 if page < total_pages else None,
                        "products": list(spec.products[start:end]),
                    },
                )
                return

            if route == "/ledger":
                self._send_bytes(200, _render_ledger(spec), "text/html; charset=utf-8")
                return

            if route == "/sensors":
                self._send_bytes(200, _render_sensors(spec), "text/html; charset=utf-8")
                return

            self._send_bytes(
                HTTPStatus.NOT_FOUND,
                b"Not found.\n",
                "text/plain; charset=utf-8",
            )

    return ThreadingHTTPServer(("127.0.0.1", port), PracticeHandler)


def cmd_serve(port: int) -> int:
    if not (1 <= port <= 65535):
        print(f"FAIL: Port must be between 1 and 65535, got {port}.", file=sys.stderr)
        return 1
    _target, seed = require_lab_seed()
    spec = build_spec(seed)
    try:
        server = create_server(spec, port=port, quiet=False)
    except OSError as exc:
        if exc.errno == errno.EADDRINUSE:
            alt = port + 1 if port < 65535 else 8001
            print(
                f"FAIL: Port {port} is already busy. Stop the other process or run "
                f"'uv run day2.py serve --port {alt}'.",
                file=sys.stderr,
            )
            return 1
        print(f"FAIL: Could not start server on 127.0.0.1:{port} ({exc}).", file=sys.stderr)
        return 1

    actual_port = server.server_address[1]
    print(f"Serving Day 2 practice site on http://127.0.0.1:{actual_port} (Ctrl+C to stop).")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped practice server.")
    finally:
        server.server_close()
    return 0


# ---------------------------------------------------------------------------
# Offline checkers (never touch the network)
# ---------------------------------------------------------------------------

def _parse_decimal(raw: str, label: str) -> Decimal:
    cleaned = raw.strip().replace(",", "")
    try:
        val = Decimal(cleaned)
    except InvalidOperation as exc:
        raise ValueError(f"{label} must be a number, got '{raw}'.") from exc
    if not val.is_finite():
        raise ValueError(f"{label} must be a finite number, got '{raw}'.")
    return val


def check_escape(code_arg: str) -> tuple[bool, str]:
    _target, seed = require_lab_seed()
    spec = build_spec(seed)
    if code_arg.strip() != spec.escape_code:
        return (
            False,
            "That code does not match /escape. Follow the response header, then cookie, then console.",
        )
    return True, "Solved /escape and recovered the final code."


def check_vault(code_arg: str) -> tuple[bool, str]:
    _target, seed = require_lab_seed()
    spec = build_spec(seed)
    if code_arg.strip() != spec.vault_code:
        return (
            False,
            "That code does not match /vault. Inspect the Fetch/XHR request to /api/vault in DevTools.",
        )
    return True, "Recovered the /vault code."


def check_api(total_arg: str) -> tuple[bool, str]:
    _target, seed = require_lab_seed()
    spec = build_spec(seed)
    try:
        submitted = _parse_decimal(total_arg, "TOTAL")
    except ValueError as exc:
        return False, str(exc)

    diff = abs(submitted - spec.api_total)
    if diff > Decimal("0.01"):
        if submitted < spec.api_total:
            return (
                False,
                "TOTAL is too low. Make sure you fetched every page from /api/products and summed price * stock.",
            )
        return (
            False,
            "TOTAL is too high. Check for duplicate pages or wrong arithmetic (price * stock).",
        )
    return True, "API total stock value matches all pages of /api/products."


def check_books(file_arg: str) -> tuple[bool, str]:
    path = Path(file_arg)
    if not path.exists():
        return False, f"File not found: {path}"
    if not path.is_file():
        return False, f"Not a regular file: {path}"
    try:
        with path.open("r", encoding="utf-8-sig", newline="") as fh:
            reader = csv.reader(fh)
            header = next(reader, None)
            if header is None:
                return False, "CSV file is empty."
            norm_header = [col.strip() for col in header]
            if norm_header != ["title", "price", "rating"]:
                return (
                    False,
                    f"Expected header 'title,price,rating', found '{','.join(norm_header)}'.",
                )
            rows = list(reader)
    except (OSError, UnicodeDecodeError, csv.Error) as exc:
        return False, f"Could not read CSV file ({exc})."

    if len(rows) != 1000:
        return False, f"Expected 1000 data rows, found {len(rows)}."

    titles: set[str] = set()
    for idx, row in enumerate(rows, start=2):
        if len(row) != 3:
            return False, f"Line {idx}: expected 3 columns, found {len(row)}."
        title, price_raw, rating_raw = row[0].strip(), row[1].strip(), row[2].strip()
        if not title:
            return False, f"Line {idx}: title is empty."
        titles.add(title)
        try:
            price = float(price_raw)
        except ValueError:
            return False, f"Line {idx}: price must be numeric (got '{price_raw}')."
        if not math.isfinite(price) or not (10.0 <= price <= 60.0):
            return False, f"Line {idx}: price {price_raw} is outside the expected range 10-60."
        if not re.fullmatch(r"[1-5]", rating_raw):
            return False, f"Line {idx}: rating must be an integer 1-5 (got '{rating_raw}')."

    if len(titles) < 990:
        return (
            False,
            f"Expected at least 990 distinct titles, found {len(titles)} (did you repeat a page?).",
        )

    return True, f"Valid books CSV with 1000 rows and {len(titles)} distinct titles."


def check_sum(total_arg: str) -> tuple[bool, str]:
    _target, seed = require_lab_seed()
    spec = build_spec(seed)
    try:
        submitted = _parse_decimal(total_arg, "TOTAL")
    except ValueError as exc:
        return False, str(exc)

    diff = abs(submitted - spec.ledger_total)
    if diff > Decimal("0.01"):
        if submitted > spec.ledger_total:
            return (
                False,
                "TOTAL is too high. Check that you selected only table#ledger and skipped rows with class 'void'.",
            )
        return (
            False,
            "TOTAL is too low. Make sure you included every non-void td.amount in #ledger (watch for commas).",
        )
    return True, "Ledger total matches all posted rows in table#ledger."


def check_js(total_arg: str) -> tuple[bool, str]:
    _target, seed = require_lab_seed()
    spec = build_spec(seed)
    try:
        submitted = int(total_arg.strip().replace(",", ""))
    except ValueError:
        return False, f"TOTAL must be a whole number, got '{total_arg}'."

    if submitted != spec.sensors_total:
        return (
            False,
            "TOTAL does not match the sum of /sensors readings. Make sure every reading was generated and summed.",
        )
    return True, "Sensor total matches all readings generated by /sensors."


def check_clean(file_arg: str, lost_arg: str) -> tuple[bool, str]:
    _target, seed = require_lab_seed()
    spec = build_spec(seed)

    try:
        submitted_lost = int(lost_arg.strip())
    except ValueError:
        return False, f"LOST_COUNT must be an integer, got '{lost_arg}'."

    issues: list[str] = []
    if submitted_lost != spec.records_lost_count:
        direction = "too high" if submitted_lost > spec.records_lost_count else "too low"
        issues.append(
            f"LOST_COUNT is {direction} (repair trailing commas and single quotes; count only truncated lines)"
        )

    path = Path(file_arg)
    if not path.exists() or not path.is_file():
        return False, f"Clean JSON file not found: {path}"
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        return False, f"Could not parse {path} as UTF-8 JSON ({exc})."

    if not isinstance(data, list):
        return False, "clean.json must be a JSON array (list) of record objects."

    expected_keys = {"id", "name", "city", "amount"}
    seen_ids: dict[int, dict[str, Any]] = {}
    bad_schema = 0
    bad_amount_type = 0
    dup_ids = 0

    for item in data:
        if not isinstance(item, dict) or set(item.keys()) != expected_keys:
            bad_schema += 1
            continue
        rid = item["id"]
        if not isinstance(rid, int) or isinstance(rid, bool):
            bad_schema += 1
            continue
        if not isinstance(item["name"], str) or not isinstance(item["city"], str):
            bad_schema += 1
            continue
        amt = item["amount"]
        if not isinstance(amt, (int, float)) or isinstance(amt, bool) or not math.isfinite(float(amt)):
            bad_amount_type += 1
            continue
        if rid in seen_ids:
            dup_ids += 1
            continue
        seen_ids[rid] = item

    if bad_schema:
        issues.append(f"{bad_schema} record(s) do not have exact keys id (int), name (str), city (str), amount")
    if bad_amount_type:
        issues.append(f"{bad_amount_type} record(s) have a non-numeric amount")
    if dup_ids:
        issues.append(f"{dup_ids} duplicate id(s) found")

    expected_ids = set(spec.records_clean.keys())
    missing = len(expected_ids - set(seen_ids.keys()))
    extra = len(set(seen_ids.keys()) - expected_ids)
    if missing:
        issues.append(f"{missing} recoverable record(s) missing")
    if extra:
        issues.append(f"{extra} unexpected record id(s) present")

    text_mismatch = 0
    amount_mismatch = 0
    for rid in expected_ids & set(seen_ids.keys()):
        got = seen_ids[rid]
        exp = spec.records_clean[rid]
        if got["name"] != exp["name"] or got["city"] != exp["city"]:
            text_mismatch += 1
        if abs(float(got["amount"]) - float(exp["amount"])) > 1e-6:
            amount_mismatch += 1

    if text_mismatch:
        issues.append(f"{text_mismatch} record(s) have mismatched name or city text (check mojibake repair)")
    if amount_mismatch:
        issues.append(f"{amount_mismatch} record(s) have wrong amount value")

    if issues:
        return False, "; ".join(issues) + "."
    return True, f"All {len(spec.records_clean)} records recovered cleanly and LOST_COUNT matches."


def check_sales(
    rows_arg: str,
    revenue_arg: str,
    region_arg: str,
    month_arg: str,
    customers_arg: str,
) -> tuple[bool, str]:
    _target, seed = require_lab_seed()
    spec = build_spec(seed)
    issues: list[str] = []

    try:
        sub_rows = int(rows_arg.strip())
    except ValueError:
        return False, f"ROWS must be a whole number, got '{rows_arg}'."

    try:
        sub_rev = _parse_decimal(revenue_arg, "REVENUE")
    except ValueError as exc:
        return False, str(exc)

    try:
        sub_cust = int(customers_arg.strip())
    except ValueError:
        return False, f"CUSTOMERS must be a whole number, got '{customers_arg}'."

    sub_region = region_arg.strip().lower()
    sub_month = month_arg.strip()

    if sub_rows != spec.sales_unique_rows:
        hint = "remember to remove exact duplicate rows" if sub_rows > spec.sales_unique_rows else "do not drop rows with blank quantity"
        issues.append(f"ROWS does not match ({hint})")
    if abs(sub_rev - spec.sales_revenue) > Decimal("0.01"):
        issues.append(
            "REVENUE does not match (dedupe first, skip blank quantity, subtract returns, clean 'Rs ' and commas)"
        )
    if sub_region != spec.sales_top_region:
        issues.append("TOP_REGION does not match (trim and lowercase region, rank by revenue)")
    if sub_month != spec.sales_top_month:
        issues.append("TOP_MONTH does not match (use YYYY-MM format and rank by revenue)")
    if sub_cust != spec.sales_customers:
        issues.append("CUSTOMERS does not match (count distinct trimmed, lowercased customers over all deduped rows)")

    if issues:
        return False, "; ".join(issues) + "."
    return True, "All five sales.csv answers match."


def check_image(word_arg: str) -> tuple[bool, str]:
    _target, seed = require_lab_seed()
    spec = build_spec(seed)
    candidate = word_arg.strip().upper()
    if not candidate:
        return False, "Provide the word you read from the unscrambled image."
    if candidate != spec.puzzle_word:
        return (
            False,
            "That word does not match the unscrambled puzzle.png. Check the mapping direction in puzzle.json.",
        )
    return True, "Unscrambled word matches puzzle.png."


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="day2.py",
        description="Set up, serve, and check Day 2 TDS Bootcamp lab tasks.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    setup_p = sub.add_parser("setup", help="Create ./lab2/ deterministically from a seed.")
    setup_p.add_argument("seed", help="Your seed string (e.g. your email).")
    setup_p.add_argument(
        "--force",
        action="store_true",
        help="Rebuild an existing ./lab2/ that carries this script's marker file.",
    )

    serve_p = sub.add_parser("serve", help="Run the local Day 2 practice web server.")
    serve_p.add_argument("--port", type=int, default=8000, help="Port on 127.0.0.1 (default 8000).")

    check_p = sub.add_parser("check", help="Check a task solution.")
    check_sub = check_p.add_subparsers(dest="task", required=True)

    esc_p = check_sub.add_parser("escape", help="Verify the final code from /escape.")
    esc_p.add_argument("code")

    vault_p = check_sub.add_parser("vault", help="Verify the code from /vault.")
    vault_p.add_argument("code")

    api_p = check_sub.add_parser("api", help="Verify total stock value from /api/products.")
    api_p.add_argument("total")

    books_p = check_sub.add_parser("books", help="Verify books.csv scraped from books.toscrape.com.")
    books_p.add_argument("file")

    sum_p = check_sub.add_parser("sum", help="Verify total posted amount from /ledger.")
    sum_p.add_argument("total")

    js_p = check_sub.add_parser("js", help="Verify sum of readings from /sensors.")
    js_p.add_argument("total")

    clean_p = check_sub.add_parser("clean", help="Verify clean.json and LOST_COUNT.")
    clean_p.add_argument("file")
    clean_p.add_argument("lost_count")

    sales_p = check_sub.add_parser("sales", help="Verify the five answers from sales.csv.")
    sales_p.add_argument("rows")
    sales_p.add_argument("revenue")
    sales_p.add_argument("top_region")
    sales_p.add_argument("top_month")
    sales_p.add_argument("customers")

    img_p = check_sub.add_parser("image", help="Verify the word from unscrambled puzzle.png.")
    img_p.add_argument("word")

    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    try:
        args = parse_args(sys.argv[1:] if argv is None else argv)
    except SystemExit as exc:
        return int(exc.code) if isinstance(exc.code, int) else 1

    try:
        if args.command == "setup":
            return cmd_setup(args.seed, args.force)
        if args.command == "serve":
            return cmd_serve(args.port)
        if args.command == "check":
            if args.task == "escape":
                ok, msg = check_escape(args.code)
            elif args.task == "vault":
                ok, msg = check_vault(args.code)
            elif args.task == "api":
                ok, msg = check_api(args.total)
            elif args.task == "books":
                ok, msg = check_books(args.file)
            elif args.task == "sum":
                ok, msg = check_sum(args.total)
            elif args.task == "js":
                ok, msg = check_js(args.total)
            elif args.task == "clean":
                ok, msg = check_clean(args.file, args.lost_count)
            elif args.task == "sales":
                ok, msg = check_sales(
                    args.rows, args.revenue, args.top_region, args.top_month, args.customers
                )
            elif args.task == "image":
                ok, msg = check_image(args.word)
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
