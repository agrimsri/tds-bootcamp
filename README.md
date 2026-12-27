# TDS Bootcamp

A static, zero-dependency site for the TDS Bootcamp.

- **Day 1** (*Machine, code, history*): Terminal, Python with `uv`, and Git (`lab.py`).
- **Day 2** (*Web and data*): HTTP, scraping, DuckDB and charts (`day2.py`, local practice server, interactive widgets).
- **Day 3** (*Build and ship*): FastAPI, secrets, deployment and CI (`day3.py`, CORS practice page, interactive widgets).
- **Day 4** (*LLM engineering*): Prompting, structured output, RAG and evals (`day4.py`, interactive widgets).
- **Day 5** (*Agents and trust*): Agents, MCP, review, prompt injection, and the Night Shift capstone (`day5.py`, interactive widgets).

## Preview locally

```bash
python3 -m http.server 8765
```

Open <http://localhost:8765/> (or <http://localhost:8765/day1.html> through <http://localhost:8765/day5.html>) in your browser.

To run the lab test suites:

```bash
python3 -m unittest test_lab test_day2 test_day3 test_day4 test_day5 -v
```

## Publish with GitHub Pages

1. Push this repository to GitHub with `main` as the default branch.
2. Open **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**, pick **`main`** and **`/ (root)`**, and save.
4. `.nojekyll` is included so GitHub Pages serves all files verbatim. All links use relative paths, so it works from a project subpath (`https://<user>.github.io/<repo>/`).
