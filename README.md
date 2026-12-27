# TDS Bootcamp — Day 1

A static, zero-dependency site for Day 1 of the TDS Bootcamp (*Machine, code, history*): Terminal, Python with `uv`, and Git. Includes interactive practice widgets and a single-file Python lab generator/checker (`lab.py`).

## Preview locally

```bash
python3 -m http.server 8765
```

Open <http://localhost:8765/> (or <http://localhost:8765/day1.html>) in your browser.

To run the lab test suite:

```bash
python3 -m unittest test_lab -v
```

## Publish with GitHub Pages

1. Push this repository to GitHub with `main` as the default branch.
2. Open **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**, pick **`main`** and **`/ (root)`**, and save.
4. `.nojekyll` is included so GitHub Pages serves all files verbatim. All links use relative paths, so it works from a project subpath (`https://<user>.github.io/<repo>/`).
