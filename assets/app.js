/* TDS Bootcamp — Day 1 Interactive Lab Notebook JS
 * Vanilla JS, zero dependencies, no innerHTML used anywhere.
 * Every feature is guarded so it works cleanly on both index.html and day1.html.
 */

(function () {
  "use strict";

  const STORAGE_KEY = "tds-bootcamp-day1-state-v1";

  // ---------------------------------------------------------------------------
  // Tiny DOM + safe storage helpers
  // ---------------------------------------------------------------------------
  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [key, val] of Object.entries(attrs)) {
        if (val === undefined || val === null || val === false) continue;
        if (key === "className") {
          node.className = val;
        } else if (key === "textContent") {
          node.textContent = val;
        } else if (key === "dataset" && typeof val === "object") {
          for (const [dk, dv] of Object.entries(val)) {
            node.dataset[dk] = dv;
          }
        } else {
          node.setAttribute(key, val === true ? "" : String(val));
        }
      }
    }
    if (Array.isArray(children)) {
      for (const child of children) {
        if (child === null || child === undefined || child === false) continue;
        node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
      }
    }
    return node;
  }

  function makeLive(initialText) {
    return el("p", {
      className: "widget-live",
      role: "status",
      "aria-live": "polite",
      textContent: initialText || "",
    });
  }

  function setLive(node, text, tone) {
    node.textContent = text;
    node.classList.remove("is-ok", "is-bad");
    if (tone === "ok") node.classList.add("is-ok");
    if (tone === "bad") node.classList.add("is-bad");
  }

  function makeWidgetHeader(title, rightText) {
    const kids = [el("span", { textContent: title })];
    if (rightText) kids.push(el("span", { textContent: rightText }));
    return el("div", { className: "widget-kicker" }, kids);
  }

  function loadState() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return { tasks: {}, fields: {}, predict: {} };
      const parsed = JSON.parse(raw);
      return {
        tasks: parsed && typeof parsed.tasks === "object" && parsed.tasks ? parsed.tasks : {},
        fields: parsed && typeof parsed.fields === "object" && parsed.fields ? parsed.fields : {},
        predict: parsed && typeof parsed.predict === "object" && parsed.predict ? parsed.predict : {},
      };
    } catch (_err) {
      return { tasks: {}, fields: {}, predict: {} };
    }
  }

  const state = loadState();

  function saveState() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_err) {
      // Tolerate unavailable or full localStorage silently.
    }
  }

  // ---------------------------------------------------------------------------
  // 1. Rail scrollspy (nested anchors) + fallback topbar nav highlight
  // ---------------------------------------------------------------------------
  function initNavHighlight() {
    const rail = document.getElementById("rail");
    const navLinks = Array.from(
      document.querySelectorAll('.rail a[href^="#"], .topbar nav a[href^="#"]')
    );
    if (!navLinks.length) return;

    const pairs = navLinks
      .map((link) => {
        const href = link.getAttribute("href");
        if (!href || href.length < 2) return null;
        const target = document.getElementById(href.slice(1));
        return target ? { link, target } : null;
      })
      .filter(Boolean);

    if (!pairs.length) return;

    function clearParentFlags() {
      if (!rail) return;
      rail.querySelectorAll("li.has-active-child").forEach((li) => {
        li.classList.remove("has-active-child");
      });
    }

    let currentActive = null;

    function setActive(activeLink) {
      if (activeLink === currentActive) return;
      currentActive = activeLink;
      clearParentFlags();

      for (const { link } of pairs) {
        const active = link === activeLink;
        link.classList.toggle("is-active", active);
        if (active) {
          link.setAttribute("aria-current", "location");
          if (rail && rail.contains(link)) {
            let parentLi = link.parentElement ? link.parentElement.parentElement : null;
            while (parentLi && rail.contains(parentLi)) {
              if (parentLi.tagName === "LI") {
                parentLi.classList.add("has-active-child");
              }
              parentLi = parentLi.parentElement;
            }
            // Keep active link visible inside the scrollable rail without moving window scroll.
            if (rail.scrollHeight > rail.clientHeight) {
              const linkTop = link.offsetTop;
              const linkBottom = linkTop + link.offsetHeight;
              if (linkTop < rail.scrollTop + 24) {
                rail.scrollTop = Math.max(0, linkTop - 24);
              } else if (linkBottom > rail.scrollTop + rail.clientHeight - 24) {
                rail.scrollTop = linkBottom - rail.clientHeight + 24;
              }
            }
          }
        } else {
          link.removeAttribute("aria-current");
        }
      }
    }

    function getTargetTop(node) {
      return node.getBoundingClientRect().top + window.scrollY;
    }

    let ticking = false;
    function updateActive() {
      ticking = false;
      const offset = 140;
      const scrollPos = window.scrollY + offset;
      const atBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;

      if (atBottom) {
        setActive(pairs[pairs.length - 1].link);
        return;
      }

      let activePair = pairs[0];
      let bestTop = -Infinity;
      for (const p of pairs) {
        const top = getTargetTop(p.target);
        if (top <= scrollPos && top >= bestTop) {
          bestTop = top;
          activePair = p;
        }
      }
      setActive(activePair.link);
    }

    function onScroll() {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(updateActive);
      }
    }

    pairs.forEach(({ link }) => {
      link.addEventListener("click", () => {
        setActive(link);
      });
    });

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    updateActive();
  }

  // ---------------------------------------------------------------------------
  // 1b. Mobile rail drawer toggle (<900px)
  // ---------------------------------------------------------------------------
  function initRailDrawer() {
    const toggle = document.querySelector(".rail-toggle");
    const rail = document.getElementById("rail");
    if (!toggle || !rail) return;

    const backdrop = el("div", { className: "rail-backdrop", "aria-hidden": "true" });
    document.body.appendChild(backdrop);

    const mq = window.matchMedia("(max-width: 899px)");

    function isOpen() {
      return rail.classList.contains("is-open");
    }

    function setOpen(open, returnFocus) {
      const next = Boolean(open && mq.matches);
      rail.classList.toggle("is-open", next);
      backdrop.classList.toggle("is-open", next);
      document.body.classList.toggle("is-rail-open", next);
      toggle.setAttribute("aria-expanded", String(next));
      if (!next && returnFocus) {
        toggle.focus();
      }
    }

    toggle.addEventListener("click", () => {
      setOpen(!isOpen(), false);
    });

    backdrop.addEventListener("click", () => {
      setOpen(false, true);
    });

    rail.addEventListener("click", (e) => {
      const link = e.target.closest('a[href^="#"]');
      if (link && mq.matches) {
        setOpen(false, false);
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && isOpen()) {
        e.preventDefault();
        setOpen(false, true);
      }
    });

    function onMediaChange() {
      if (!mq.matches && isOpen()) {
        setOpen(false, false);
      }
    }

    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", onMediaChange);
    } else if (typeof mq.addListener === "function") {
      mq.addListener(onMediaChange);
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Copy buttons on pre.cmd and pre.prompt
  // ---------------------------------------------------------------------------
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise((resolve, reject) => {
      const ta = el("textarea", {
        "aria-hidden": "true",
        tabindex: "-1",
      });
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      try {
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        if (ok) resolve();
        else reject(new Error("Copy failed"));
      } catch (err) {
        document.body.removeChild(ta);
        reject(err);
      }
    });
  }

  function initCopyButtons() {
    const blocks = document.querySelectorAll("pre.cmd, pre.prompt, pre.out");
    blocks.forEach((pre) => {
      if (pre.parentElement && pre.parentElement.classList.contains("code-block")) return;
      const code = pre.querySelector("code");
      if (!code) return;

      const isPrompt = pre.classList.contains("prompt");
      const isOut = pre.classList.contains("out");
      const kind = isPrompt ? "prompt" : isOut ? "out" : "cmd";
      const labelText = pre.dataset.label ? pre.dataset.label : isPrompt
        ? "AI prompt · adapt it"
        : isOut
          ? "Expected output"
          : "Command";

      const headChildren = [el("span", { className: "code-block-label", textContent: labelText })];

      if (!isOut) {
        const btn = el("button", {
          type: "button",
          className: "copy-btn",
          "aria-label": isPrompt ? "Copy AI prompt" : "Copy command",
          textContent: "Copy",
        });
        let resetTimer = null;
        btn.addEventListener("click", () => {
          copyText(code.textContent.trim()).then(
            () => {
              btn.textContent = "Copied";
              btn.classList.add("is-copied");
              if (resetTimer) clearTimeout(resetTimer);
              resetTimer = setTimeout(() => {
                btn.textContent = "Copy";
                btn.classList.remove("is-copied");
              }, 1800);
            },
            () => {
              btn.textContent = "Select text";
              if (resetTimer) clearTimeout(resetTimer);
              resetTimer = setTimeout(() => {
                btn.textContent = "Copy";
              }, 1800);
            }
          );
        });
        headChildren.push(btn);
      }

      const wrapper = el("div", { className: `code-block code-block--${kind}` }, [
        el("div", { className: "code-block-head" }, headChildren),
      ]);
      pre.parentNode.insertBefore(wrapper, pre);
      wrapper.appendChild(pre);
    });
  }

  // ---------------------------------------------------------------------------
  // 3. .predict quizzes
  // ---------------------------------------------------------------------------
  function initPredicts() {
    const fieldsets = document.querySelectorAll("fieldset.predict");
    fieldsets.forEach((fs, idx) => {
      const answer = fs.getAttribute("data-answer");
      const radios = Array.from(fs.querySelectorAll('input[type="radio"]'));
      if (answer === null || !radios.length) return;

      const key = radios[0].name || `predict-${idx}`;
      fs.classList.add("js-ready");

      const feedback = el("p", {
        className: "predict-feedback",
        role: "status",
        "aria-live": "polite",
      });
      const why = fs.querySelector(".why");
      if (why) fs.insertBefore(feedback, why);
      else fs.appendChild(feedback);

      function applyChoice(val) {
        fs.classList.add("is-answered");
        const isRight = String(val) === String(answer);
        radios.forEach((radio) => {
          const label = radio.closest("label");
          if (!label) return;
          label.classList.remove("is-right", "is-wrong");
          if (String(radio.value) === String(answer)) {
            label.classList.add("is-right");
          } else if (radio.checked && !isRight) {
            label.classList.add("is-wrong");
          }
        });
        feedback.classList.toggle("is-right", isRight);
        feedback.classList.toggle("is-wrong", !isRight);
        feedback.textContent = isRight
          ? "Right — here is why."
          : "Not quite — the correct option is highlighted.";
      }

      radios.forEach((radio) => {
        radio.addEventListener("change", () => {
          state.predict[key] = radio.value;
          saveState();
          applyChoice(radio.value);
        });
      });

      if (Object.prototype.hasOwnProperty.call(state.predict, key)) {
        const savedVal = String(state.predict[key]);
        const target = radios.find((r) => String(r.value) === savedVal);
        if (target) {
          target.checked = true;
          applyChoice(savedVal);
        }
      }
    });
  }

  // ---------------------------------------------------------------------------
  // 4. .task checklists + core progress meter
  // ---------------------------------------------------------------------------
  function initTasks() {
    const tasks = Array.from(document.querySelectorAll("article.task"));
    if (!tasks.length) return;

    const coreTasks = tasks.filter((t) => (t.getAttribute("data-level") || "core") === "core");
    const totalCore = coreTasks.length;

    const progressLabel = el("span", { className: "progress-label" });
    const progressFill = el("div", { className: "progress-fill" });
    const progressTrack = el(
      "div",
      {
        className: "progress-track",
        role: "progressbar",
        "aria-label": "Core tasks completed",
        "aria-valuemin": "0",
        "aria-valuemax": String(totalCore),
        "aria-valuenow": "0",
      },
      [progressFill]
    );
    const progressWrap = el("div", { className: "progress-bar-wrap" }, [
      progressLabel,
      progressTrack,
    ]);

    const progressSlot = document.getElementById("progress-slot");
    if (progressSlot) {
      progressSlot.appendChild(progressWrap);
    } else {
      const firstSession = document.getElementById("setup") || document.getElementById("s1") || tasks[0];
      if (firstSession && firstSession.parentNode) {
        firstSession.parentNode.insertBefore(progressWrap, firstSession);
      }
    }

    function updateProgress() {
      let doneCore = 0;
      coreTasks.forEach((t) => {
        const id = t.getAttribute("data-id");
        if (id && state.tasks[id] && state.tasks[id].done) doneCore += 1;
      });
      progressLabel.textContent = `${doneCore} / ${totalCore} core tasks checked`;
      progressTrack.setAttribute("aria-valuenow", String(doneCore));
      const pct = totalCore > 0 ? Math.round((doneCore / totalCore) * 100) : 0;
      progressFill.style.width = `${pct}%`;
    }

    tasks.forEach((task, idx) => {
      const id = task.getAttribute("data-id") || `task-${idx}`;
      const level = (task.getAttribute("data-level") || "core").toLowerCase();
      const heading = task.querySelector("h4");

      const badge = el("span", {
        className: `task-badge ${level === "stretch" ? "is-stretch" : "is-core"}`,
        textContent: level === "stretch" ? "Stretch" : "Core",
      });

      if (heading) {
        const head = el("div", { className: "task-head" }, [heading.cloneNode(true), badge]);
        heading.replaceWith(head);
      }

      if (!state.tasks[id]) {
        state.tasks[id] = { done: false, note: "" };
      }
      const entry = state.tasks[id];

      const noteId = `${id}-note`;
      const checkId = `${id}-done`;

      const noteLabel = el("label", {
        className: "note-label",
        for: noteId,
        textContent: "How did I check it?",
      });
      const textarea = el("textarea", {
        id: noteId,
        rows: "2",
        placeholder: "Write the command, output, or second check that proved your answer.",
      });
      textarea.value = typeof entry.note === "string" ? entry.note : "";

      const checkbox = el("input", {
        type: "checkbox",
        id: checkId,
      });
      checkbox.checked = Boolean(entry.done && textarea.value.trim().length > 0);
      entry.done = checkbox.checked;

      const checkLabel = el("label", { className: "task-done-toggle", for: checkId }, [
        checkbox,
        el("span", { textContent: "Mark done" }),
      ]);

      const errMsg = el("p", {
        className: "task-error",
        role: "alert",
        "aria-live": "polite",
        hidden: true,
      });

      function showError(msg) {
        errMsg.textContent = msg;
        errMsg.hidden = !msg;
      }

      function syncDoneClass() {
        task.classList.toggle("is-done", checkbox.checked);
      }

      checkbox.addEventListener("change", () => {
        if (checkbox.checked && !textarea.value.trim()) {
          checkbox.checked = false;
          entry.done = false;
          showError('Write how you checked it first — "The AI said so" is not a check.');
          textarea.focus();
        } else {
          entry.done = checkbox.checked;
          showError("");
        }
        syncDoneClass();
        saveState();
        updateProgress();
      });

      textarea.addEventListener("input", () => {
        entry.note = textarea.value;
        if (!textarea.value.trim() && checkbox.checked) {
          checkbox.checked = false;
          entry.done = false;
          showError("Unchecked because the check note is empty.");
          syncDoneClass();
        } else if (textarea.value.trim()) {
          showError("");
        }
        saveState();
        updateProgress();
      });

      syncDoneClass();

      const panel = el("div", { className: "task-check-panel" }, [
        noteLabel,
        textarea,
        el("div", { className: "task-done-row" }, [checkLabel]),
        errMsg,
      ]);
      task.appendChild(panel);
    });

    updateProgress();
  }

  // ---------------------------------------------------------------------------
  // 5. [data-save] inputs + #export Markdown download
  // ---------------------------------------------------------------------------
  function initDataSave() {
    const inputs = document.querySelectorAll("[data-save]");
    inputs.forEach((input, idx) => {
      const key = input.id || input.name || `field-${idx}`;
      if (Object.prototype.hasOwnProperty.call(state.fields, key)) {
        input.value = state.fields[key];
      }
      input.addEventListener("input", () => {
        state.fields[key] = input.value;
        saveState();
      });
    });
  }

  function initExport() {
    const btn = document.getElementById("export");
    if (!btn) return;

    btn.addEventListener("click", () => {
      const lines = [];
      lines.push("# TDS Bootcamp — Day 1 Lab Log");
      lines.push("");
      lines.push(`Exported: ${new Date().toISOString().slice(0, 10)}`);
      lines.push("");

      const prophecyEl = document.getElementById("prophecy");
      const prophecyVal = prophecyEl && prophecyEl.value !== "" ? prophecyEl.value : "(not answered)";
      lines.push(`## Prophecy`);
      lines.push(`Tasks I can redo tomorrow without AI: **${prophecyVal} / 7**`);
      lines.push("");

      lines.push("## Tasks");
      lines.push("");

      const tasks = Array.from(document.querySelectorAll("article.task"));
      let doneCore = 0;
      let totalCore = 0;
      tasks.forEach((task, idx) => {
        const id = task.getAttribute("data-id") || `task-${idx}`;
        const level = (task.getAttribute("data-level") || "core").toLowerCase();
        const titleEl = task.querySelector("h4");
        const title = titleEl ? titleEl.textContent.trim() : id;
        const entry = state.tasks[id] || { done: false, note: "" };
        if (level === "core") {
          totalCore += 1;
          if (entry.done) doneCore += 1;
        }
        const mark = entry.done ? "x" : " ";
        lines.push(`### [${mark}] ${title} (${level})`);
        lines.push("");
        lines.push("**How did I check it?**");
        lines.push(entry.note && entry.note.trim() ? entry.note.trim() : "_No note recorded._");
        lines.push("");
      });

      lines.push("---");
      lines.push(`Core tasks completed: ${doneCore} / ${totalCore}`);
      lines.push("");

      const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = el("a", {
        href: url,
        download: "tds-day1-log.md",
      });
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  // ---------------------------------------------------------------------------
  // 6. Widget: anatomy
  // ---------------------------------------------------------------------------
  function initAnatomy(widget) {
    const spans = Array.from(widget.querySelectorAll("span[data-explain]"));
    if (!spans.length) return;

    widget.insertBefore(
      makeWidgetHeader("Command anatomy", "Hover, focus, or tap a part"),
      widget.firstChild
    );

    const live = makeLive("Select any part of the command to see what role it plays.");
    widget.appendChild(live);

    function show(span) {
      spans.forEach((s) => s.classList.toggle("is-selected", s === span));
      setLive(live, `${span.textContent}  —  ${span.getAttribute("data-explain")}`);
    }

    spans.forEach((span) => {
      span.setAttribute("tabindex", "0");
      span.setAttribute("role", "button");
      span.addEventListener("mouseenter", () => show(span));
      span.addEventListener("focus", () => show(span));
      span.addEventListener("click", () => show(span));
      span.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          show(span);
        }
      });
    });
  }

  // ---------------------------------------------------------------------------
  // 7. Widget: paths
  // ---------------------------------------------------------------------------
  function initPaths(widget) {
    const HOME = "/home/asha";
    const NODES = [
      { path: "/", name: "/", type: "dir", depth: 0 },
      { path: "/etc", name: "etc/", type: "dir", depth: 1 },
      { path: "/etc/hosts", name: "hosts", type: "file", depth: 2 },
      { path: "/home", name: "home/", type: "dir", depth: 1 },
      { path: "/home/asha", name: "asha/ (~)", type: "dir", depth: 2 },
      { path: "/home/asha/notes", name: "notes/", type: "dir", depth: 3 },
      { path: "/home/asha/notes/todo.txt", name: "todo.txt", type: "file", depth: 4 },
      { path: "/home/asha/tds", name: "tds/", type: "dir", depth: 3 },
      { path: "/home/asha/tds/lab.py", name: "lab.py", type: "file", depth: 4 },
      { path: "/home/asha/tds/lab", name: "lab/", type: "dir", depth: 4 },
      { path: "/home/asha/tds/lab/server.log", name: "server.log", type: "file", depth: 5 },
      { path: "/home/asha/tds/lab/photos", name: "photos/", type: "dir", depth: 5 },
      { path: "/home/asha/tds/lab/broken", name: "broken/", type: "dir", depth: 5 },
    ];

    let cwd = "/home/asha/tds/lab/broken";
    let target = "/home/asha/notes/todo.txt";

    function splitPath(p) {
      if (p === "/") return [];
      return p.split("/").filter(Boolean);
    }

    function computeRelative(fromDir, toPath) {
      const a = splitPath(fromDir);
      const b = splitPath(toPath);
      let i = 0;
      while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
      const ups = Array(a.length - i).fill("..");
      const downs = b.slice(i);
      const rel = ups.concat(downs).join("/");
      return rel || ".";
    }

    function computeTilde(p) {
      if (p === HOME) return "~";
      if (p.startsWith(HOME + "/")) return "~" + p.slice(HOME.length);
      return p + " (outside ~)";
    }

    function computeRouteSet(fromDir, toPath) {
      const a = splitPath(fromDir);
      const b = splitPath(toPath);
      let i = 0;
      while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
      const route = new Set();
      route.add(i === 0 ? "/" : "/" + a.slice(0, i).join("/"));
      for (let k = a.length; k > i; k -= 1) {
        route.add("/" + a.slice(0, k).join("/"));
      }
      for (let k = i + 1; k <= b.length; k += 1) {
        route.add("/" + b.slice(0, k).join("/"));
      }
      return route;
    }

    const cwdList = el("ul", { className: "path-tree", role: "group", "aria-label": "Current folder" });
    const tgtList = el("ul", { className: "path-tree", role: "group", "aria-label": "Target path" });

    const absCode = el("code");
    const relCode = el("code");
    const tildeCode = el("code");
    const live = makeLive("");

    const cwdButtons = new Map();
    const tgtButtons = new Map();

    NODES.forEach((node) => {
      const pad = `${0.45 + node.depth * 0.85}rem`;

      if (node.type === "dir") {
        const b1 = el("button", {
          type: "button",
          className: "path-node-btn",
          "data-type": "dir",
          textContent: node.name,
        });
        b1.style.paddingLeft = pad;
        b1.addEventListener("click", () => {
          cwd = node.path;
          render();
        });
        cwdButtons.set(node.path, b1);
        cwdList.appendChild(el("li", null, [b1]));
      }

      const b2 = el("button", {
        type: "button",
        className: "path-node-btn",
        "data-type": node.type,
        textContent: node.name,
      });
      b2.style.paddingLeft = pad;
      b2.addEventListener("click", () => {
        target = node.path;
        render();
      });
      tgtButtons.set(node.path, b2);
      tgtList.appendChild(el("li", null, [b2]));
    });

    function render() {
      const rel = computeRelative(cwd, target);
      const route = computeRouteSet(cwd, target);

      cwdButtons.forEach((btn, path) => {
        btn.classList.toggle("is-selected", path === cwd);
        btn.classList.toggle("is-on-route", path !== cwd && route.has(path));
        btn.setAttribute("aria-pressed", String(path === cwd));
      });
      tgtButtons.forEach((btn, path) => {
        btn.classList.toggle("is-selected", path === target);
        btn.classList.toggle("is-on-route", path !== target && route.has(path));
        btn.setAttribute("aria-pressed", String(path === target));
      });

      absCode.textContent = target;
      relCode.textContent = rel;
      tildeCode.textContent = computeTilde(target);

      const upCount = rel === "." ? 0 : rel.split("/").filter((s) => s === "..").length;
      setLive(
        live,
        upCount === 0
          ? `From ${cwd} to ${target} stays inside or below your current folder.`
          : `From ${cwd} to ${target}, step up ${upCount} level${upCount === 1 ? "" : "s"} (..) and walk down to the target.`
      );
    }

    widget.appendChild(makeWidgetHeader("Path explorer", "Pick where you stand and a target"));
    widget.appendChild(
      el("div", { className: "paths-grid" }, [
        el("div", { className: "paths-col" }, [el("h4", { textContent: "1. I am here (folder)" }), cwdList]),
        el("div", { className: "paths-col" }, [el("h4", { textContent: "2. Target (file or folder)" }), tgtList]),
      ])
    );
    widget.appendChild(
      el("div", { className: "paths-output" }, [
        el("div", { className: "path-readout" }, [el("small", { textContent: "Absolute" }), absCode]),
        el("div", { className: "path-readout" }, [el("small", { textContent: "Relative" }), relCode]),
        el("div", { className: "path-readout" }, [el("small", { textContent: "Home (~)" }), tildeCode]),
      ])
    );
    widget.appendChild(live);
    render();
  }

  // ---------------------------------------------------------------------------
  // 8. Widget: pipeline
  // ---------------------------------------------------------------------------
  function initPipeline(widget) {
    const LOG_LINES = [
      '203.0.113.42 - - [04/Oct/2025:10:01:02 +0000] "GET /api/orders HTTP/1.1" 500 512',
      '198.51.100.7 - - [04/Oct/2025:10:01:09 +0000] "GET /docs/500 HTTP/1.1" 200 1024',
      '192.0.2.15 - - [04/Oct/2025:10:01:14 +0000] "POST /checkout HTTP/1.1" 500 384',
      '203.0.113.42 - - [04/Oct/2025:10:01:18 +0000] "GET /health HTTP/1.1" 200 500',
      '198.51.100.7 - - [04/Oct/2025:10:01:22 +0000] "POST /checkout HTTP/1.1" 500 412',
      '10.14.2.9 - - [04/Oct/2025:10:01:29 +0000] "GET /api/orders HTTP/1.1" 500 512',
      '203.0.113.42 - - [04/Oct/2025:10:01:33 +0000] "POST /checkout HTTP/1.1" 500 620',
      '192.0.2.88 - - [04/Oct/2025:10:01:41 +0000] "GET /index.html HTTP/1.1" 200 2048',
      '192.0.2.15 - - [04/Oct/2025:10:01:47 +0000] "GET /api/orders HTTP/1.1" 500 512',
      '198.51.100.7 - - [04/Oct/2025:10:01:53 +0000] "GET /api/items/500 HTTP/1.1" 200 500',
      '203.0.113.42 - - [04/Oct/2025:10:02:01 +0000] "GET /api/orders HTTP/1.1" 500 512',
      '10.14.2.9 - - [04/Oct/2025:10:02:07 +0000] "GET /login HTTP/1.1" 401 256',
      '192.0.2.15 - - [04/Oct/2025:10:02:11 +0000] "GET /api/orders HTTP/1.1" 500 512',
      '203.0.113.42 - - [04/Oct/2025:10:02:19 +0000] "GET /api/orders HTTP/1.1" 500 512',
      '198.51.100.7 - - [04/Oct/2025:10:02:26 +0000] "GET /api/orders HTTP/1.1" 500 512',
      '203.0.113.99 - - [04/Oct/2025:10:02:34 +0000] "GET /about HTTP/1.1" 200 1536',
      '10.14.2.9 - - [04/Oct/2025:10:02:41 +0000] "GET /api/orders HTTP/1.1" 500 512',
      '192.0.2.15 - - [04/Oct/2025:10:02:49 +0000] "GET /assets/app.js HTTP/1.1" 304 0',
      '203.0.113.42 - - [04/Oct/2025:10:02:55 +0000] "POST /checkout HTTP/1.1" 500 500',
      '198.51.100.7 - - [04/Oct/2025:10:03:04 +0000] "GET /api/orders HTTP/1.1" 500 512',
    ];

    // Faithful Unix semantics — uniq -c ONLY merges adjacent identical lines.
    function unixUniqC(lines) {
      if (!lines.length) return [];
      const out = [];
      let prev = lines[0];
      let count = 1;
      for (let i = 1; i < lines.length; i += 1) {
        if (lines[i] === prev) {
          count += 1;
        } else {
          out.push(`${String(count).padStart(7, " ")} ${prev}`);
          prev = lines[i];
          count = 1;
        }
      }
      out.push(`${String(count).padStart(7, " ")} ${prev}`);
      return out;
    }

    const STAGES = [
      {
        label: 'grep " 500 "',
        desc: "Keep lines containing ' 500 ' (note: also matches byte size 500!).",
        apply: (lines) => lines.filter((l) => l.includes(" 500 ")),
      },
      {
        label: "cut -d' ' -f1",
        desc: "Keep only the first space-separated column (the IP).",
        apply: (lines) => lines.map((l) => l.split(" ")[0] || ""),
      },
      {
        label: "sort",
        desc: "Group identical lines next to each other.",
        apply: (lines) => lines.slice().sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
      },
      {
        label: "uniq -c",
        desc: "Collapse ADJACENT duplicate lines and prefix counts.",
        apply: unixUniqC,
      },
      {
        label: "sort -rn",
        desc: "Sort numerically from largest to smallest.",
        apply: (lines) =>
          lines.slice().sort((a, b) => {
            const na = parseFloat(a.trim()) || 0;
            const nb = parseFloat(b.trim()) || 0;
            return nb - na;
          }),
      },
      {
        label: "head -3",
        desc: "Keep only the first 3 lines.",
        apply: (lines) => lines.slice(0, 3),
      },
    ];

    const enabled = STAGES.map(() => false);
    const stageRow = el("div", { className: "pipe-stages", role: "group", "aria-label": "Pipeline stages" });
    const cmdBox = el("pre", { className: "pipe-cmd" });
    const outBox = el("pre", { className: "pipe-out" });
    const live = makeLive("");

    const buttons = STAGES.map((stage, idx) => {
      if (idx > 0) {
        stageRow.appendChild(el("span", { className: "pipe-arrow", "aria-hidden": "true", textContent: "|" }));
      }
      const btn = el("button", {
        type: "button",
        className: "pipe-btn",
        "aria-pressed": "false",
        title: stage.desc,
        textContent: stage.label,
      });
      btn.addEventListener("click", () => {
        enabled[idx] = !enabled[idx];
        btn.setAttribute("aria-pressed", String(enabled[idx]));
        render();
      });
      stageRow.appendChild(btn);
      return btn;
    });

    function render() {
      let current = LOG_LINES.slice();
      const parts = ["cat access.log"];
      STAGES.forEach((stage, idx) => {
        if (enabled[idx]) {
          current = stage.apply(current);
          parts.push(stage.label);
        }
      });
      cmdBox.textContent = parts.join(" | ");
      outBox.textContent = current.length ? current.join("\n") : "(no lines matched)";

      const uniqWithoutSort = enabled[3] && !enabled[2];
      const grepNote =
        enabled[0]
          ? ' Notice the spaces around " 500 " skip the status-200 traps (byte size 500 at line end and /500 in URLs).'
          : "";
      if (uniqWithoutSort) {
        setLive(
          live,
          `${current.length} line(s). Tip: uniq -c only merges ADJACENT duplicates — turn on sort before uniq -c to combine them.`
        );
      } else {
        const activeCount = buttons.filter((_, i) => enabled[i]).length;
        setLive(
          live,
          `Showing ${current.length} line(s) after ${activeCount} stage${activeCount === 1 ? "" : "s"}.${grepNote}`
        );
      }
    }

    widget.appendChild(makeWidgetHeader("Unix pipeline builder", "Toggle stages in order"));
    widget.appendChild(stageRow);
    widget.appendChild(cmdBox);
    widget.appendChild(outBox);
    widget.appendChild(live);
    render();
  }

  // ---------------------------------------------------------------------------
  // 9. Widget: traceback (3 rounds)
  // ---------------------------------------------------------------------------
  function initTraceback(widget) {
    const ROUNDS = [
      {
        title: "Round 1 of 3 — KeyError inside a helper call",
        lines: [
          { text: "Traceback (most recent call last):", kind: "hdr" },
          { text: '  File "/app/report.py", line 42, in <module>', kind: "user", note: "This starts the program, not where the bad key is read." },
          { text: "    main()", kind: "code" },
          { text: '  File "/app/report.py", line 18, in main', kind: "user", note: "Good — closer! Look deeper for the line in your own code that reads the dict." },
          { text: "    print(average_score(rows))", kind: "code" },
          { text: '  File "/app/report.py", line 9, in average_score', kind: "user", answer: true, note: "Yes! This is the deepest frame in your own code — row['score'] expects a key that does not exist (maybe it is 'points')." },
          { text: "    return sum(r['score'] for r in rows) / len(rows)", kind: "code", answer: true, note: "Yes! Fix this line in report.py (or validate the column names before summing)." },
          { text: "KeyError: 'score'", kind: "error", note: "That tells you WHAT failed ('score' missing), not WHERE to edit." },
        ],
      },
      {
        title: "Round 2 of 3 — Error bubbles out of a library",
        lines: [
          { text: "Traceback (most recent call last):", kind: "hdr" },
          { text: '  File "/home/asha/tds/weather.py", line 27, in <module>', kind: "user", note: "The script entrypoint called fetch_json; check the deeper frame in weather.py." },
          { text: "    data = fetch_json(url)", kind: "code" },
          { text: '  File "/home/asha/tds/weather.py", line 14, in fetch_json', kind: "user", answer: true, note: "Yes! Never edit files inside site-packages. Fix the URL or response check here in your own fetch_json()." },
          { text: "    return json.loads(body)", kind: "code", answer: true, note: "Yes! weather.py handed invalid JSON (probably an HTML error page) to the standard library parser." },
          { text: '  File "/usr/lib/python3.12/json/__init__.py", line 346, in loads', kind: "lib", note: "That is Python's standard library — do not edit it. Look up at your own code." },
          { text: '  File "/usr/lib/python3.12/json/decoder.py", line 337, in decode', kind: "lib", note: "Still inside Python's json library. Walk UP until you hit your own file." },
          { text: "json.decoder.JSONDecodeError: Expecting value: line 1 column 1 (char 0)", kind: "error", note: "This says the body was not valid JSON (often empty or HTML). Fix the caller in weather.py." },
        ],
      },
      {
        title: "Round 3 of 3 — Deep stack inside a third-party package",
        lines: [
          { text: "Traceback (most recent call last):", kind: "hdr" },
          { text: '  File "/home/asha/tds/clean.py", line 11, in <module>', kind: "user", answer: true, note: "Spot on! The deepest frame inside your own code is clean.py line 11 — check the file path you passed to read_csv()." },
          { text: '    df = pd.read_csv("data/sales_2025.csv")', kind: "code", answer: true, note: "Yes! The typo or wrong working directory is right here in clean.py, not inside pandas." },
          { text: '  File "/venv/lib/python3.12/site-packages/pandas/io/parsers/readers.py", line 1026, in read_csv', kind: "lib", note: "Inside pandas (site-packages). Go up one frame to find your own script." },
          { text: '  File "/venv/lib/python3.12/site-packages/pandas/io/common.py", line 873, in get_handle', kind: "lib", note: "Deep inside pandas internals. Never patch installed packages for a bad filename." },
          { text: "FileNotFoundError: [Errno 2] No such file or directory: 'data/sales_2025.csv'", kind: "error", note: "That names the missing file — click the line in your own code that asked for it." },
        ],
      },
    ];

    let roundIdx = 0;
    const solved = new Set();

    const progress = el("span", { className: "tb-progress" });
    const nextBtn = el("button", { type: "button", className: "btn-secondary", textContent: "Next round →" });
    const board = el("div", { className: "tb-board", role: "group", "aria-label": "Python traceback lines" });
    const live = makeLive("");

    function renderRound() {
      const round = ROUNDS[roundIdx];
      progress.textContent = `${round.title}  (${solved.size}/3 solved)`;
      board.textContent = "";
      nextBtn.textContent = roundIdx < ROUNDS.length - 1 ? "Next round →" : "Restart rounds";
      setLive(live, "Click the line in your own code that you should fix.");

      round.lines.forEach((entry) => {
        const isHdr = entry.kind === "hdr";
        const cls = ["tb-line"];
        if (entry.kind === "error") cls.push("is-error-line");

        const btn = el("button", {
          type: "button",
          className: cls.join(" "),
          textContent: entry.text,
          disabled: isHdr,
        });

        btn.addEventListener("click", () => {
          Array.from(board.querySelectorAll(".tb-line")).forEach((b) => {
            b.classList.remove("is-right", "is-wrong");
          });
          if (entry.answer) {
            btn.classList.add("is-right");
            solved.add(roundIdx);
            progress.textContent = `${round.title}  (${solved.size}/3 solved)`;
            setLive(live, entry.note, "ok");
          } else {
            btn.classList.add("is-wrong");
            setLive(live, entry.note || "Not that line — look for the deepest frame inside your own file.", "bad");
          }
        });

        board.appendChild(btn);
      });
    }

    nextBtn.addEventListener("click", () => {
      roundIdx = (roundIdx + 1) % ROUNDS.length;
      renderRound();
    });

    widget.appendChild(makeWidgetHeader("Traceback detective", "Click the line to fix"));
    widget.appendChild(el("div", { className: "tb-controls" }, [progress, nextBtn]));
    widget.appendChild(board);
    widget.appendChild(live);
    renderRound();
  }

  // ---------------------------------------------------------------------------
  // 10. Widget: gitflow
  // ---------------------------------------------------------------------------
  function initGitflow(widget) {
    let workingVer = 1;
    let stagedVer = 1;
    let localVer = 1;
    let remoteVer = 1;
    let lastCmd = "# Press any button to move a change across the four places";

    const colsWrap = el("div", { className: "git-cols" });
    const actionsWrap = el("div", { className: "git-actions" });
    const statusBox = el("pre", { className: "git-status-box" });
    const live = makeLive("Everything is clean at v1.");

    function buildStatus() {
      const lines = [`$ ${lastCmd}`, "", "On branch main"];
      if (localVer > remoteVer) {
        const ahead = localVer - remoteVer;
        lines.push(`Your branch is ahead of 'origin/main' by ${ahead} commit${ahead === 1 ? "" : "s"}.`);
      } else {
        lines.push("Your branch is up to date with 'origin/main'.");
      }

      const hasStaged = stagedVer > localVer;
      const hasUnstaged = workingVer > stagedVer;

      if (hasStaged) {
        lines.push("", "Changes to be committed:", "\tmodified:   app.py (v" + stagedVer + ")");
      }
      if (hasUnstaged) {
        lines.push("", "Changes not staged for commit:", "\tmodified:   app.py (v" + workingVer + ")");
      }
      if (!hasStaged && !hasUnstaged) {
        lines.push("", "nothing to commit, working tree clean");
      }
      return lines.join("\n");
    }

    function makeCol(title, chipText, chipClass, detail) {
      return el("div", { className: "git-col" }, [
        el("h4", { textContent: title }),
        el("span", { className: `git-chip ${chipClass}`, textContent: chipText }),
        el("small", { textContent: detail }),
      ]);
    }

    function render() {
      colsWrap.textContent = "";
      const hasUnstaged = workingVer > stagedVer;
      const hasStaged = stagedVer > localVer;
      const hasUnpushed = localVer > remoteVer;

      colsWrap.appendChild(
        makeCol(
          "1. Working folder",
          `app.py v${workingVer}`,
          hasUnstaged ? "is-dirty" : "is-clean",
          hasUnstaged ? "Unstaged edit" : "Matches staging"
        )
      );
      colsWrap.appendChild(
        makeCol(
          "2. Staging",
          `app.py v${stagedVer}`,
          hasStaged ? "is-staged" : "is-clean",
          hasStaged ? "Ready to commit" : "Matches HEAD"
        )
      );
      colsWrap.appendChild(
        makeCol(
          "3. Local repo",
          `commit v${localVer}`,
          hasUnpushed ? "is-staged" : "is-clean",
          hasUnpushed ? "Not pushed yet" : "Matches remote"
        )
      );
      colsWrap.appendChild(
        makeCol(
          "4. Remote",
          `origin v${remoteVer}`,
          "is-clean",
          "Shared copy on GitHub"
        )
      );
      statusBox.textContent = buildStatus();
    }

    const actions = [
      {
        label: "edit",
        cls: "btn-secondary",
        run: () => {
          workingVer += 1;
          lastCmd = "# edited app.py in your editor";
          setLive(live, `Edited app.py to v${workingVer} in the Working folder. Git notices, nothing is saved in history yet.`, "ok");
        },
      },
      {
        label: "git add",
        run: () => {
          if (workingVer === stagedVer) {
            lastCmd = "git add app.py";
            setLive(live, "Nothing happened: the Working folder has no unstaged changes. Click 'edit' first.", "bad");
            return;
          }
          stagedVer = workingVer;
          lastCmd = "git add app.py";
          setLive(live, `Staged app.py v${stagedVer}. It is now lined up for the next commit.`, "ok");
        },
      },
      {
        label: "git commit",
        run: () => {
          if (stagedVer === localVer) {
            lastCmd = 'git commit -m "Update app.py"';
            const hint =
              workingVer > stagedVer
                ? "You have unstaged edits — run 'git add' first."
                : "Nothing is staged to commit.";
            setLive(live, `Nothing happened: ${hint}`, "bad");
            return;
          }
          localVer = stagedVer;
          lastCmd = `git commit -m "Update app.py to v${localVer}"`;
          setLive(live, `Created local commit v${localVer}. Remote still has v${remoteVer} until you push.`, "ok");
        },
      },
      {
        label: "git push",
        run: () => {
          if (localVer === remoteVer) {
            lastCmd = "git push";
            setLive(live, "Everything up-to-date: no new local commits to send to Remote.", "bad");
            return;
          }
          remoteVer = localVer;
          lastCmd = "git push";
          setLive(live, `Pushed commit v${remoteVer} to Remote (origin/main).`, "ok");
        },
      },
      {
        label: "git restore",
        cls: "btn-secondary",
        run: () => {
          if (workingVer === stagedVer) {
            lastCmd = "git restore app.py";
            setLive(live, "Nothing happened: there are no unstaged working-folder edits to throw away.", "bad");
            return;
          }
          const discarded = workingVer;
          workingVer = stagedVer;
          lastCmd = "git restore app.py";
          setLive(live, `Threw away unstaged edit v${discarded}. Working folder is back to v${workingVer}.`, "ok");
        },
      },
      {
        label: "reset demo",
        cls: "btn-secondary",
        run: () => {
          workingVer = 1;
          stagedVer = 1;
          localVer = 1;
          remoteVer = 1;
          lastCmd = "# demo reset";
          setLive(live, "Reset all four places back to v1.");
        },
      },
    ];

    actions.forEach((act) => {
      const btn = el("button", {
        type: "button",
        className: act.cls || "",
        textContent: act.label,
      });
      btn.addEventListener("click", () => {
        act.run();
        render();
      });
      actionsWrap.appendChild(btn);
    });

    widget.appendChild(makeWidgetHeader("Git state machine", "4 places a change can live"));
    widget.appendChild(colsWrap);
    widget.appendChild(actionsWrap);
    widget.appendChild(statusBox);
    widget.appendChild(live);
    render();
  }

  // ---------------------------------------------------------------------------
  // 11. Widget: bisect (40 commit dots)
  // ---------------------------------------------------------------------------
  function initBisect(widget) {
    const TOTAL = 40;
    let culprit = 1; // 1-indexed, 2..40 (commit 1 is known good)
    let lo = 1; // highest known good commit
    let hi = TOTAL; // lowest known bad commit
    let tests = 0;
    let tested = new Map(); // commit -> 'pass' | 'fail'
    let solved = false;

    const testsStat = el("span");
    const leftStat = el("span");
    const newBtn = el("button", { type: "button", className: "btn-secondary", textContent: "New round" });
    const grid = el("div", { className: "bisect-grid", role: "group", "aria-label": "40 commits" });
    const live = makeLive("");
    const dots = [];

    for (let c = 1; c <= TOTAL; c += 1) {
      const dot = el("button", {
        type: "button",
        className: "bisect-dot",
        textContent: String(c),
        "aria-label": `Test commit ${c}`,
      });
      dot.addEventListener("click", () => onTest(c));
      dots.push(dot);
      grid.appendChild(dot);
    }

    function reset() {
      culprit = 2 + Math.floor(Math.random() * (TOTAL - 1));
      lo = 1;
      hi = TOTAL;
      tests = 0;
      tested = new Map();
      solved = false;
      // Known endpoints: commit 1 passes, commit 40 fails.
      tested.set(1, "pass");
      tested.set(TOTAL, "fail");
      setLive(live, "Commit 1 passes and commit 40 fails. Click any commit in the middle to test it.");
      render();
    }

    function onTest(c) {
      if (solved || c <= lo || c >= hi || tested.has(c)) return;
      tests += 1;
      const fails = c >= culprit;
      if (fails) {
        tested.set(c, "fail");
        hi = c;
      } else {
        tested.set(c, "pass");
        lo = c;
      }

      const suspects = hi - lo; // commits in (lo, hi]
      if (suspects === 1) {
        solved = true;
        setLive(
          live,
          `Found it! Commit ${hi} is the first bad commit. It took ${tests} test${tests === 1 ? "" : "s"} instead of 40.`,
          "ok"
        );
      } else if (fails) {
        setLive(
          live,
          `Commit ${c} FAIL — ruled out everything after ${c}. ${suspects} suspects left.`
        );
      } else {
        setLive(
          live,
          `Commit ${c} PASS — ruled out 1 through ${c}. ${suspects} suspects left.`
        );
      }
      render();
    }

    function render() {
      const suspects = hi - lo;
      testsStat.textContent = `Tests: ${tests}`;
      leftStat.textContent = `Suspects left: ${suspects}`;

      for (let c = 1; c <= TOTAL; c += 1) {
        const dot = dots[c - 1];
        const status = tested.get(c);
        const ruledOut = c <= lo || c > hi;
        const isCulprit = solved && c === hi;

        dot.classList.remove("is-pass", "is-fail", "is-ruled-out", "is-culprit");
        if (isCulprit) {
          dot.classList.add("is-culprit");
          dot.setAttribute("aria-label", `Commit ${c}: first bad commit!`);
          dot.disabled = true;
        } else if (status === "pass") {
          dot.classList.add("is-pass");
          dot.setAttribute("aria-label", `Commit ${c}: passed`);
          dot.disabled = true;
        } else if (status === "fail") {
          dot.classList.add("is-fail");
          dot.setAttribute("aria-label", `Commit ${c}: failed`);
          dot.disabled = true;
        } else if (ruledOut) {
          dot.classList.add("is-ruled-out");
          dot.setAttribute("aria-label", `Commit ${c}: ruled out`);
          dot.disabled = true;
        } else {
          dot.setAttribute("aria-label", `Test commit ${c}`);
          dot.disabled = solved;
        }
      }
    }

    newBtn.addEventListener("click", reset);

    widget.appendChild(makeWidgetHeader("Git bisect simulator", "Find the first bad commit"));
    widget.appendChild(
      el("div", { className: "bisect-top" }, [
        el("div", { className: "bisect-stats" }, [testsStat, leftStat]),
        newBtn,
      ])
    );
    widget.appendChild(grid);
    widget.appendChild(
      el("div", { className: "bisect-legend" }, [
        el("span", null, [el("i", { className: "bisect-swatch pass" }), "Pass"]),
        el("span", null, [el("i", { className: "bisect-swatch fail" }), "Fail"]),
        el("span", null, [el("i", { className: "bisect-swatch out" }), "Ruled out"]),
      ])
    );
    widget.appendChild(live);
    reset();
  }

  // ---------------------------------------------------------------------------
  // Boot everything safely
  // ---------------------------------------------------------------------------
  function initWidgets() {
    const handlers = {
      anatomy: initAnatomy,
      paths: initPaths,
      pipeline: initPipeline,
      traceback: initTraceback,
      gitflow: initGitflow,
      bisect: initBisect,
    };
    document.querySelectorAll(".widget[data-widget]").forEach((node) => {
      const kind = node.getAttribute("data-widget");
      if (kind && Object.prototype.hasOwnProperty.call(handlers, kind)) {
        handlers[kind](node);
      }
    });
  }

  function boot() {
    initNavHighlight();
    initRailDrawer();
    initCopyButtons();
    initPredicts();
    initTasks();
    initDataSave();
    initExport();
    initWidgets();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
