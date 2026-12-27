/* TDS Bootcamp — Interactive Lab Notebook JS
 * Vanilla JS, zero dependencies, no innerHTML used anywhere.
 * Every feature is guarded so it works cleanly on index.html and day pages.
 */

(function () {
  "use strict";

  const PAGE_ID = (document.body && document.body.getAttribute("data-page")) || "day1";
  const STORAGE_KEY = `tds-bootcamp-${PAGE_ID}-state-v1`;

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
      const tasks = Array.from(document.querySelectorAll("article.task"));
      const totalCoreCount = tasks.filter(
        (t) => (t.getAttribute("data-level") || "core").toLowerCase() === "core"
      ).length;
      const dayMatch = /^day(\d+)$/.exec(PAGE_ID);
      const dayLabel = dayMatch ? `Day ${dayMatch[1]}` : PAGE_ID;

      const lines = [];
      lines.push(`# TDS Bootcamp — ${dayLabel} Lab Log`);
      lines.push("");
      lines.push(`Exported: ${new Date().toISOString().slice(0, 10)}`);
      lines.push("");

      const prophecyEl = document.getElementById("prophecy");
      const prophecyVal = prophecyEl && prophecyEl.value !== "" ? prophecyEl.value : "(not answered)";
      lines.push(`## Prophecy`);
      lines.push(`Tasks I can redo tomorrow without AI: **${prophecyVal} / ${totalCoreCount}**`);
      lines.push("");

      lines.push("## Tasks");
      lines.push("");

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
        download: `tds-${PAGE_ID}-log.md`,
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

    const title = widget.getAttribute("data-title") || "Command anatomy";
    widget.insertBefore(
      makeWidgetHeader(title, "Hover, focus, or tap a part"),
      widget.firstChild
    );

    const live = makeLive("Select any part to see what role it plays.");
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
  // 12. Widget: http (pretend request/response explorer)
  // ---------------------------------------------------------------------------
  function initHttp(widget) {
    const idBase = `http-w-${Math.random().toString(36).slice(2, 7)}`;
    const methodId = `${idBase}-method`;
    const pathId = `${idBase}-path`;
    const authId = `${idBase}-auth`;

    const methodSelect = el("select", { id: methodId }, [
      el("option", { value: "GET", textContent: "GET" }),
      el("option", { value: "POST", textContent: "POST" }),
      el("option", { value: "DELETE", textContent: "DELETE" }),
    ]);

    const pathSelect = el("select", { id: pathId }, [
      el("option", { value: "/api/books", textContent: "/api/books (list or add)" }),
      el("option", { value: "/old-catalog", textContent: "/old-catalog (moved)" }),
      el("option", { value: "/api/profile", textContent: "/api/profile (needs sign-in)" }),
      el("option", { value: "/api/admin", textContent: "/api/admin (admin only)" }),
      el("option", { value: "/api/missing", textContent: "/api/missing (unknown)" }),
      el("option", { value: "/api/burst", textContent: "/api/burst (rate-limited)" }),
      el("option", { value: "/api/broken", textContent: "/api/broken (server bug)" }),
    ]);

    const authSelect = el("select", { id: authId }, [
      el("option", { value: "", textContent: "(none)" }),
      el("option", { value: "Bearer demo-token", textContent: "Bearer demo-token (user)" }),
      el("option", { value: "Bearer bad-token", textContent: "Bearer bad-token (invalid)" }),
    ]);

    const reqPre = el("pre", { className: "http-pre" });
    const resPre = el("pre", { className: "http-pre" });
    const statusChip = el("span", { className: "http-status-chip" });
    const live = makeLive("");

    function simulate(method, path, auth) {
      const reqLines = [
        `${method} ${path} HTTP/1.1`,
        "Host: api.example.com",
        "Accept: application/json",
      ];
      if (auth) reqLines.push(`Authorization: ${auth}`);
      if (method === "POST") {
        reqLines.push("Content-Type: application/json", "", '{"title": "Dune", "price": 9.99}');
      }

      const validUser = auth === "Bearer demo-token";
      const badAuth = auth === "Bearer bad-token";
      let status = 200;
      let reason = "OK";
      let headers = ["Content-Type: application/json"];
      let body = {};
      let note = "";

      if (badAuth) {
        status = 401;
        reason = "Unauthorized";
        headers.push('WWW-Authenticate: Bearer realm="api"');
        body = { error: "Invalid token" };
        note = "401 Unauthorized: the server rejected your credentials. Check the Authorization header.";
      } else if (path === "/old-catalog") {
        status = 301;
        reason = "Moved Permanently";
        headers = ["Location: /api/books", "Content-Type: application/json"];
        body = { moved_to: "/api/books" };
        note = "301 Moved Permanently: follow the Location header to the new address.";
      } else if (path === "/api/missing") {
        status = 404;
        reason = "Not Found";
        body = { error: "No resource at /api/missing" };
        note = "404 Not Found: check the path spelling.";
      } else if (path === "/api/burst") {
        status = 429;
        reason = "Too Many Requests";
        headers.push("Retry-After: 5");
        body = { error: "Rate limit exceeded", retry_after: 5 };
        note = "429 Too Many Requests: slow down and wait at least Retry-After seconds before retrying.";
      } else if (path === "/api/broken") {
        status = 500;
        reason = "Internal Server Error";
        body = { error: "Unexpected server failure" };
        note = "500 Internal Server Error: the problem is on the server side, not your request.";
      } else if (path === "/api/profile") {
        if (!validUser) {
          status = 401;
          reason = "Unauthorized";
          headers.push('WWW-Authenticate: Bearer realm="api"');
          body = { error: "Sign in required" };
          note = "401 Unauthorized: pick Bearer demo-token to send valid credentials.";
        } else {
          status = 200;
          reason = "OK";
          body = { user: "asha", role: "student" };
          note = "200 OK: your Authorization header proved who you are.";
        }
      } else if (path === "/api/admin") {
        if (!validUser) {
          status = 401;
          reason = "Unauthorized";
          headers.push('WWW-Authenticate: Bearer realm="api"');
          body = { error: "Sign in required" };
          note = "401 Unauthorized: sign in first (then try again to see 403).";
        } else {
          status = 403;
          reason = "Forbidden";
          body = { error: "Admin role required" };
          note = "403 Forbidden: the server knows you (asha), but you are not allowed to view /api/admin.";
        }
      } else if (path === "/api/books") {
        if (method === "POST") {
          status = 201;
          reason = "Created";
          headers.push("Location: /api/books/3");
          body = { id: 3, title: "Dune", price: 9.99 };
          note = "201 Created: POST succeeded and made a new book record.";
        } else if (method === "DELETE") {
          if (!validUser) {
            status = 401;
            reason = "Unauthorized";
            body = { error: "Sign in required to delete" };
            note = "401 Unauthorized: DELETE needs credentials.";
          } else {
            status = 403;
            reason = "Forbidden";
            body = { error: "Only librarians may delete books" };
            note = "403 Forbidden: valid user, insufficient permission.";
          }
        } else {
          status = 200;
          reason = "OK";
          body = { items: [{ id: 1, title: "Dune" }, { id: 2, title: "Emma" }] };
          note = "200 OK: standard success response with JSON data.";
        }
      }

      const resLines = [
        `HTTP/1.1 ${status} ${reason}`,
        ...headers,
        "",
        JSON.stringify(body, null, 2),
      ];

      return { reqText: reqLines.join("\n"), resText: resLines.join("\n"), status, reason, note };
    }

    function render() {
      const out = simulate(methodSelect.value, pathSelect.value, authSelect.value);
      reqPre.textContent = out.reqText;
      resPre.textContent = out.resText;
      statusChip.textContent = `${out.status} ${out.reason}`;
      statusChip.className = "http-status-chip";
      if (out.status >= 200 && out.status < 300) statusChip.classList.add("is-2xx");
      else if (out.status >= 300 && out.status < 400) statusChip.classList.add("is-3xx");
      else if (out.status >= 400 && out.status < 500) statusChip.classList.add("is-4xx");
      else statusChip.classList.add("is-5xx");
      const tone = out.status < 300 ? "ok" : out.status >= 400 ? "bad" : "";
      setLive(live, out.note, tone);
    }

    methodSelect.addEventListener("change", render);
    pathSelect.addEventListener("change", render);
    authSelect.addEventListener("change", render);

    widget.appendChild(makeWidgetHeader("HTTP conversation simulator", "Try different methods, paths, and auth"));
    widget.appendChild(
      el("div", { className: "http-controls" }, [
        el("label", { for: methodId, className: "widget-field" }, [el("span", { textContent: "Method" }), methodSelect]),
        el("label", { for: pathId, className: "widget-field" }, [el("span", { textContent: "Path" }), pathSelect]),
        el("label", { for: authId, className: "widget-field" }, [el("span", { textContent: "Authorization" }), authSelect]),
      ])
    );
    widget.appendChild(
      el("div", { className: "http-panels" }, [
        el("div", { className: "http-panel" }, [
          el("div", { className: "http-panel-head" }, [el("span", { textContent: "Request" })]),
          reqPre,
        ]),
        el("div", { className: "http-panel" }, [
          el("div", { className: "http-panel-head" }, [el("span", { textContent: "Response" }), statusChip]),
          resPre,
        ]),
      ])
    );
    widget.appendChild(live);
    render();
  }

  // ---------------------------------------------------------------------------
  // 13. Widget: selectors (detached DOM matching, visible source tree)
  // ---------------------------------------------------------------------------
  function initSelectors(widget) {
    const TREE = {
      tag: "section",
      attrs: { class: "catalog" },
      children: [
        {
          tag: "ul",
          attrs: { id: "books" },
          children: [
            {
              tag: "li",
              attrs: { class: "book sale" },
              children: [
                { tag: "a", attrs: { href: "/b/1" }, text: "Dune" },
                " ",
                { tag: "span", attrs: { class: "price" }, text: "£9.99" },
              ],
            },
            {
              tag: "li",
              attrs: { class: "book" },
              children: [
                { tag: "a", attrs: { href: "/b/2" }, text: "Emma" },
                " ",
                { tag: "span", attrs: { class: "price" }, text: "£5.50" },
              ],
            },
            {
              tag: "li",
              attrs: { class: "book sale" },
              children: [
                { tag: "a", attrs: { href: "/b/3" }, text: "Foundation" },
                " ",
                { tag: "span", attrs: { class: "price" }, text: "£8.20" },
              ],
            },
            {
              tag: "li",
              attrs: { class: "book out" },
              children: [
                { tag: "a", attrs: { href: "/b/4" }, text: "Beloved" },
                " ",
                { tag: "span", attrs: { class: "price" }, text: "£7.00" },
              ],
            },
            {
              tag: "li",
              attrs: { class: "book" },
              children: [
                { tag: "a", attrs: { href: "/b/5" }, text: "Gitanjali" },
                " ",
                { tag: "span", attrs: { class: "price" }, text: "£6.40" },
              ],
            },
          ],
        },
        {
          tag: "p",
          attrs: { class: "note" },
          children: [
            "Prices include tax. ",
            { tag: "a", attrs: { href: "/help" }, text: "Shipping info" },
          ],
        },
      ],
    };

    // Build a detached sample DOM strictly with el(); never attach it to document.
    const offscreenRoot = el("div", null, []);
    const lineEntries = [];
    const nodeToLines = new Map();

    function formatAttrs(attrs) {
      if (!attrs) return "";
      return Object.entries(attrs)
        .map(([k, v]) => ` ${k}="${v}"`)
        .join("");
    }

    function inlineText(spec) {
      if (typeof spec === "string") return spec;
      const open = `<${spec.tag}${formatAttrs(spec.attrs)}>`;
      const close = `</${spec.tag}>`;
      if (spec.text !== undefined) return `${open}${spec.text}${close}`;
      const inner = (spec.children || []).map(inlineText).join("");
      return `${open}${inner}${close}`;
    }

    function buildSample(spec, parentDom, depth) {
      if (typeof spec === "string") {
        parentDom.appendChild(document.createTextNode(spec));
        return;
      }
      const domNode = el(spec.tag, spec.attrs || null, []);
      parentDom.appendChild(domNode);

      const indent = "  ".repeat(depth);
      const isInlineRow = spec.tag === "li" || spec.tag === "p";
      if (isInlineRow) {
        const lineNodes = [];
        const lineEl = el("div", { className: "sel-line" });
        lineEl.appendChild(document.createTextNode(indent));

        // Build children into domNode AND create matching highlightable inline tokens.
        const openTag = el("span", {
          className: "sel-tag",
          textContent: `<${spec.tag}${formatAttrs(spec.attrs)}>`,
        });
        lineEl.appendChild(openTag);
        (spec.children || []).forEach((ch) => {
          if (typeof ch === "string") {
            domNode.appendChild(document.createTextNode(ch));
            lineEl.appendChild(document.createTextNode(ch));
          } else {
            const chDom = el(ch.tag, ch.attrs || null, ch.text !== undefined ? [ch.text] : []);
            domNode.appendChild(chDom);
            const tok = el("span", { className: "sel-token", textContent: inlineText(ch) });
            nodeToLines.set(chDom, [tok]);
            lineNodes.push(tok);
            lineEl.appendChild(tok);
          }
        });
        lineEl.appendChild(el("span", { className: "sel-tag", textContent: `</${spec.tag}>` }));
        nodeToLines.set(domNode, [lineEl]);
        lineEntries.push(lineEl, ...lineNodes);
        sourceBox.appendChild(lineEl);
      } else {
        const openLine = el("div", {
          className: "sel-line",
          textContent: `${indent}<${spec.tag}${formatAttrs(spec.attrs)}>`,
        });
        sourceBox.appendChild(openLine);
        const refs = [openLine];
        (spec.children || []).forEach((ch) => buildSample(ch, domNode, depth + 1));
        const closeLine = el("div", {
          className: "sel-line",
          textContent: `${indent}</${spec.tag}>`,
        });
        sourceBox.appendChild(closeLine);
        refs.push(closeLine);
        nodeToLines.set(domNode, refs);
        lineEntries.push(openLine, closeLine);
      }
    }

    const inputId = `sel-w-${Math.random().toString(36).slice(2, 7)}`;
    const input = el("input", {
      type: "text",
      id: inputId,
      className: "sel-input",
      placeholder: "Type a CSS selector, e.g. li.book.sale",
      spellcheck: "false",
      autocomplete: "off",
    });
    input.value = "li.book.sale";

    const EXAMPLES = [
      "li.book.sale",
      "li:not(.sale)",
      "#books .price",
      "a[href]",
      "ul#books li a",
      "li.out",
    ];

    const exampleRow = el("div", { className: "sel-examples", role: "group", "aria-label": "Example selectors" });
    EXAMPLES.forEach((sel) => {
      const btn = el("button", {
        type: "button",
        className: "btn-secondary sel-chip",
        textContent: sel,
      });
      btn.addEventListener("click", () => {
        input.value = sel;
        evaluate();
        input.focus();
      });
      exampleRow.appendChild(btn);
    });

    const sourceBox = el("div", { className: "sel-source", role: "region", "aria-label": "Sample HTML source" });
    buildSample(TREE, offscreenRoot, 0);

    const live = makeLive("");

    function evaluate() {
      lineEntries.forEach((node) => node.classList.remove("is-match"));
      const raw = input.value.trim();
      if (!raw) {
        setLive(live, "Enter a CSS selector or click an example above.");
        return;
      }
      let matches;
      try {
        matches = offscreenRoot.querySelectorAll(raw);
      } catch (_err) {
        setLive(live, `Invalid selector "${raw}". Check brackets, quotes, and punctuation.`, "bad");
        return;
      }
      const matchedArr = Array.from(matches);
      matchedArr.forEach((m) => {
        const mapped = nodeToLines.get(m);
        if (mapped) mapped.forEach((targetEl) => targetEl.classList.add("is-match"));
      });
      if (matchedArr.length === 0) {
        setLive(live, `0 matches for "${raw}".`);
      } else {
        const preview = matchedArr
          .slice(0, 4)
          .map((m) => m.textContent.trim().replace(/\s+/g, " "))
          .map((s) => (s.length > 24 ? s.slice(0, 24) + "…" : s))
          .join(" | ");
        const suffix = matchedArr.length > 4 ? ` (+${matchedArr.length - 4} more)` : "";
        setLive(
          live,
          `${matchedArr.length} match${matchedArr.length === 1 ? "" : "es"} for "${raw}": ${preview}${suffix}`,
          "ok"
        );
      }
    }

    input.addEventListener("input", evaluate);

    widget.appendChild(makeWidgetHeader("CSS selector playground", "Matches against sample HTML only"));
    widget.appendChild(
      el("div", { className: "sel-bar" }, [
        el("label", { for: inputId, className: "sr-only", textContent: "CSS selector" }),
        input,
      ])
    );
    widget.appendChild(exampleRow);
    widget.appendChild(sourceBox);
    widget.appendChild(live);
    evaluate();
  }

  // ---------------------------------------------------------------------------
  // 14. Widget: encoding (UTF-8 bytes vs Windows-1252 mojibake)
  // ---------------------------------------------------------------------------
  function initEncoding(widget) {
    const encoder = new TextEncoder();
    const utf8Decoder = new TextDecoder("utf-8");
    let win1252Decoder = null;
    try {
      win1252Decoder = new TextDecoder("windows-1252");
    } catch (_err) {
      win1252Decoder = null;
    }

    const inputId = `enc-w-${Math.random().toString(36).slice(2, 7)}`;
    const input = el("input", {
      type: "text",
      id: inputId,
      className: "enc-input",
      value: "José Müller ₹500",
    });
    input.value = "José Müller ₹500";

    const bytesBox = el("div", { className: "enc-bytes" });
    const badBox = el("div", { className: "enc-readout-val" });
    const goodBox = el("div", { className: "enc-readout-val" });
    const live = makeLive("");

    function render() {
      const text = input.value;
      const bytes = encoder.encode(text);
      const hex = Array.from(bytes, (b) => b.toString(16).toUpperCase().padStart(2, "0"));
      bytesBox.textContent = hex.length ? hex.join(" ") : "(no bytes)";

      const decodedBad = win1252Decoder ? win1252Decoder.decode(bytes) : "(windows-1252 unavailable)";
      const decodedGood = utf8Decoder.decode(bytes);
      badBox.textContent = decodedBad || "(empty)";
      goodBox.textContent = decodedGood || "(empty)";

      const charCount = Array.from(text).length;
      const differs = decodedBad !== decodedGood;
      setLive(
        live,
        differs
          ? `${charCount} character(s) stored as ${bytes.length} UTF-8 bytes. Reading them as Windows-1252 turns non-ASCII bytes into mojibake.`
          : `${charCount} character(s) stored as ${bytes.length} ASCII byte(s). Both encodings agree on plain ASCII.`,
        differs ? "bad" : "ok"
      );
    }

    input.addEventListener("input", render);

    const presets = ["José Müller ₹500", "François · Zürich", "Rādhā · Mysūru", "Hello 123"];
    const presetRow = el("div", { className: "enc-presets" });
    presets.forEach((sample) => {
      const btn = el("button", {
        type: "button",
        className: "btn-secondary sel-chip",
        textContent: sample,
      });
      btn.addEventListener("click", () => {
        input.value = sample;
        render();
        input.focus();
      });
      presetRow.appendChild(btn);
    });

    widget.appendChild(makeWidgetHeader("Bytes and mojibake", "UTF-8 bytes read with the right vs wrong rule"));
    widget.appendChild(
      el("div", { className: "enc-input-wrap" }, [
        el("label", { for: inputId, className: "widget-field-label", textContent: "Type text" }),
        input,
      ])
    );
    widget.appendChild(presetRow);
    widget.appendChild(
      el("div", { className: "enc-card enc-bytes-card" }, [
        el("small", { textContent: "UTF-8 bytes (hex)" }),
        bytesBox,
      ])
    );
    widget.appendChild(
      el("div", { className: "enc-compare" }, [
        el("div", { className: "enc-card is-wrong" }, [
          el("small", { textContent: "Read as Windows-1252 (wrong — mojibake)" }),
          badBox,
        ]),
        el("div", { className: "enc-card is-right" }, [
          el("small", { textContent: "Read as UTF-8 (correct)" }),
          goodBox,
        ]),
      ])
    );
    widget.appendChild(live);
    render();
  }

  // ---------------------------------------------------------------------------
  // 15. Widget: joins (INNER / LEFT / FULL with missing + duplicate keys)
  // ---------------------------------------------------------------------------
  function initJoins(widget) {
    const ORDERS = [
      { order_id: 101, cust_id: 1, amount: "₹400" },
      { order_id: 102, cust_id: 2, amount: "₹650" },
      { order_id: 103, cust_id: 1, amount: "₹250" },
      { order_id: 104, cust_id: 99, amount: "₹500" },
    ];
    const CUSTOMERS = [
      { cust_id: 1, name: "Asha", city: "Kochi" },
      { cust_id: 2, name: "Ravi", city: "Pune" },
      { cust_id: 2, name: "Ravi", city: "Mumbai" },
      { cust_id: 3, name: "Meena", city: "Chennai" },
    ];

    let mode = "inner";

    function computeJoin(kind) {
      const rows = [];
      const matchedCustIdx = new Set();

      ORDERS.forEach((ord) => {
        const matches = [];
        CUSTOMERS.forEach((cust, cIdx) => {
          if (cust.cust_id === ord.cust_id) {
            matches.push({ cust, cIdx });
          }
        });
        if (matches.length > 0) {
          matches.forEach(({ cust, cIdx }) => {
            matchedCustIdx.add(cIdx);
            rows.push({
              order_id: String(ord.order_id),
              cust_id: String(ord.cust_id),
              amount: ord.amount,
              name: cust.name,
              city: cust.city,
              dup: matches.length > 1,
              missing: false,
            });
          });
        } else if (kind === "left" || kind === "full") {
          rows.push({
            order_id: String(ord.order_id),
            cust_id: String(ord.cust_id),
            amount: ord.amount,
            name: null,
            city: null,
            dup: false,
            missing: true,
          });
        }
      });

      if (kind === "full") {
        CUSTOMERS.forEach((cust, cIdx) => {
          if (!matchedCustIdx.has(cIdx)) {
            rows.push({
              order_id: null,
              cust_id: String(cust.cust_id),
              amount: null,
              name: cust.name,
              city: cust.city,
              dup: false,
              missing: true,
            });
          }
        });
      }
      return rows;
    }

    function miniTable(caption, cols, rows, markFn) {
      const thead = el("thead", null, [
        el("tr", null, cols.map((c) => el("th", { textContent: c }))),
      ]);
      const tbody = el(
        "tbody",
        null,
        rows.map((r) => {
          const cls = markFn ? markFn(r) : "";
          return el(
            "tr",
            { className: cls || false },
            cols.map((c) => {
              const val = r[c];
              if (val === null) return el("td", { className: "join-null", textContent: "NULL" });
              return el("td", { textContent: String(val) });
            })
          );
        })
      );
      return el("div", { className: "join-table-wrap" }, [
        el("table", { className: "join-table" }, [
          el("caption", { textContent: caption }),
          thead,
          tbody,
        ]),
      ]);
    }

    const modeRow = el("div", { className: "join-modes", role: "group", "aria-label": "Join type" });
    const buttons = ["inner", "left", "full"].map((kind) => {
      const btn = el("button", {
        type: "button",
        className: "pipe-btn",
        "aria-pressed": String(kind === mode),
        textContent: `${kind.toUpperCase()} JOIN`,
      });
      btn.addEventListener("click", () => {
        mode = kind;
        render();
      });
      modeRow.appendChild(btn);
      return { kind, btn };
    });

    const resultSlot = el("div");
    const countChip = el("span", { className: "join-count" });
    const live = makeLive("");

    function render() {
      buttons.forEach(({ kind, btn }) => {
        btn.setAttribute("aria-pressed", String(kind === mode));
      });
      const joined = computeJoin(mode);
      countChip.textContent = `${joined.length} result rows (from ${ORDERS.length} orders)`;
      resultSlot.textContent = "";
      resultSlot.appendChild(
        miniTable(
          `Result: ${mode.toUpperCase()} JOIN ON orders.cust_id = customers.cust_id`,
          ["order_id", "cust_id", "amount", "name", "city"],
          joined,
          (r) => (r.dup ? "is-dup" : r.missing ? "is-missing" : "")
        )
      );

      if (mode === "inner") {
        setLive(
          live,
          `4 rows: order 104 (missing customer 99) and customer 3 (Meena) disappeared, while order 102 duplicated because cust_id 2 appears twice in customers.`,
          "bad"
        );
      } else if (mode === "left") {
        setLive(
          live,
          `5 rows: all 4 orders are kept (order 104 gets NULL customer fields), customer 3 is omitted, and order 102 still duplicated to 2 rows because of cust_id 2.`
        );
      } else {
        setLive(
          live,
          `6 rows: unmatched rows from BOTH sides stay with NULLs (order 104 and customer 3), and duplicate key cust_id 2 still multiplies order 102.`,
          "ok"
        );
      }
    }

    widget.appendChild(makeWidgetHeader("SQL join explorer", "Watch missing and duplicate keys"));
    widget.appendChild(
      el("div", { className: "join-inputs" }, [
        miniTable("orders (4 rows)", ["order_id", "cust_id", "amount"], ORDERS, (r) =>
          r.cust_id === 99 ? "is-missing" : r.cust_id === 2 ? "is-dup" : ""
        ),
        miniTable("customers (4 rows)", ["cust_id", "name", "city"], CUSTOMERS, (r) =>
          r.cust_id === 3 ? "is-missing" : r.cust_id === 2 ? "is-dup" : ""
        ),
      ])
    );
    widget.appendChild(el("div", { className: "join-controls" }, [modeRow, countChip]));
    widget.appendChild(resultSlot);
    widget.appendChild(live);
    render();
  }

  // ---------------------------------------------------------------------------
  // 16. Widget: axis (truncated y-axis SVG bar chart)
  // ---------------------------------------------------------------------------
  function initAxis(widget) {
    const SVG_NS = "http://www.w3.org/2000/svg";
    function svgEl(tag, attrs) {
      const node = document.createElementNS(SVG_NS, tag);
      if (attrs) {
        for (const [k, v] of Object.entries(attrs)) {
          node.setAttribute(k, String(v));
        }
      }
      return node;
    }

    const DATA = [
      { label: "North", value: 96 },
      { label: "South", value: 98 },
      { label: "West", value: 100 },
    ];
    const Y_MAX = 104;
    const trueRatio = 100 / 96;

    const sliderId = `axis-w-${Math.random().toString(36).slice(2, 7)}`;
    const slider = el("input", {
      type: "range",
      id: sliderId,
      className: "axis-slider",
      min: "0",
      max: "95",
      step: "1",
      value: "0",
    });
    const yStartLabel = el("span", { className: "axis-val", textContent: "0" });
    const resetBtn = el("button", {
      type: "button",
      className: "btn-secondary sel-chip",
      textContent: "Reset to 0",
    });

    const trueStat = el("strong", { textContent: `${trueRatio.toFixed(2)}×` });
    const visualStat = el("strong", { textContent: `${trueRatio.toFixed(2)}×` });
    const chartWrap = el("div", { className: "axis-chart-wrap" });
    const live = makeLive("");

    function render() {
      const yMin = Number(slider.value);
      yStartLabel.textContent = String(yMin);

      const minVisual = Math.max(0.01, DATA[0].value - yMin);
      const maxVisual = DATA[2].value - yMin;
      const visualRatio = maxVisual / minVisual;

      visualStat.textContent = `${visualRatio.toFixed(2)}×`;

      const W = 420;
      const H = 220;
      const padL = 48;
      const padR = 20;
      const padT = 22;
      const padB = 34;
      const plotW = W - padL - padR;
      const plotH = H - padT - padB;

      const svg = svgEl("svg", {
        viewBox: `0 0 ${W} ${H}`,
        class: "axis-svg",
        role: "img",
        "aria-label": `Bar chart of North 96, South 98, West 100 with y-axis starting at ${yMin}`,
      });

      const ticks = 4;
      for (let i = 0; i <= ticks; i += 1) {
        const val = yMin + ((Y_MAX - yMin) * i) / ticks;
        const y = padT + plotH - (plotH * i) / ticks;
        svg.appendChild(
          svgEl("line", {
            x1: padL,
            x2: W - padR,
            y1: y,
            y2: y,
            class: i === 0 ? "axis-baseline" : "axis-grid",
          })
        );
        const tickText = svgEl("text", {
          x: padL - 8,
          y: y + 4,
          "text-anchor": "end",
          class: "axis-tick",
        });
        tickText.textContent = Number.isInteger(val) ? String(val) : val.toFixed(1);
        svg.appendChild(tickText);
      }

      svg.appendChild(
        svgEl("line", {
          x1: padL,
          x2: padL,
          y1: padT,
          y2: padT + plotH,
          class: "axis-baseline",
        })
      );

      const slotW = plotW / DATA.length;
      const barW = slotW * 0.56;
      DATA.forEach((d, idx) => {
        const frac = (d.value - yMin) / (Y_MAX - yMin);
        const barH = Math.max(0, frac * plotH);
        const x = padL + idx * slotW + (slotW - barW) / 2;
        const y = padT + plotH - barH;
        svg.appendChild(
          svgEl("rect", {
            x,
            y,
            width: barW,
            height: barH,
            rx: 3,
            class: idx === DATA.length - 1 ? "axis-bar is-top" : "axis-bar",
          })
        );
        const valLabel = svgEl("text", {
          x: x + barW / 2,
          y: y - 6,
          "text-anchor": "middle",
          class: "axis-bar-val",
        });
        valLabel.textContent = String(d.value);
        svg.appendChild(valLabel);

        const catLabel = svgEl("text", {
          x: x + barW / 2,
          y: padT + plotH + 20,
          "text-anchor": "middle",
          class: "axis-cat",
        });
        catLabel.textContent = d.label;
        svg.appendChild(catLabel);
      });

      chartWrap.textContent = "";
      chartWrap.appendChild(svg);

      if (yMin === 0) {
        setLive(
          live,
          "Honest axis: bars start at 0, so the visual ratio matches the true ratio (1.04×).",
          "ok"
        );
      } else {
        setLive(
          live,
          `Misleading axis: starting at ${yMin} makes West look ${visualRatio.toFixed(2)}× taller than North, even though the true ratio is only ${trueRatio.toFixed(2)}× (4% higher).`,
          "bad"
        );
      }
    }

    slider.addEventListener("input", render);
    resetBtn.addEventListener("click", () => {
      slider.value = "0";
      render();
      slider.focus();
    });

    widget.appendChild(makeWidgetHeader("Y-axis honesty slider", "Compare true vs visual bar heights"));
    widget.appendChild(
      el("div", { className: "axis-controls" }, [
        el("label", { for: sliderId, className: "axis-slider-label" }, [
          el("span", { textContent: "Y-axis starts at: " }),
          yStartLabel,
        ]),
        slider,
        resetBtn,
      ])
    );
    widget.appendChild(
      el("div", { className: "axis-stats" }, [
        el("div", { className: "axis-stat" }, [el("small", { textContent: "True ratio (West / North)" }), trueStat]),
        el("div", { className: "axis-stat" }, [el("small", { textContent: "Visual bar ratio" }), visualStat]),
      ])
    );
    widget.appendChild(chartWrap);
    widget.appendChild(live);
    render();
  }

  // ---------------------------------------------------------------------------
  // 17. Widget: validate (FastAPI query validation simulator for /price)
  // ---------------------------------------------------------------------------
  function initValidate(widget) {
    const PRICES = { tea: 20, coffee: 35 };
    const idBase = `val-w-${Math.random().toString(36).slice(2, 7)}`;
    const itemId = `${idBase}-item`;
    const qtyId = `${idBase}-qty`;

    const itemInput = el("input", {
      type: "text",
      id: itemId,
      className: "val-input",
      value: "tea",
      spellcheck: "false",
      autocomplete: "off",
    });
    itemInput.value = "tea";

    const qtyInput = el("input", {
      type: "text",
      id: qtyId,
      className: "val-input",
      value: "3",
      placeholder: "blank = default 1",
      spellcheck: "false",
      autocomplete: "off",
    });
    qtyInput.value = "3";

    const EXAMPLES = [
      { label: "tea, 3", item: "tea", qty: "3" },
      { label: "coffee (default qty)", item: "coffee", qty: "" },
      { label: "cake, 2", item: "cake", qty: "2" },
      { label: "tea, abc", item: "tea", qty: "abc" },
      { label: "tea, 0", item: "tea", qty: "0" },
      { label: "tea, 101", item: "tea", qty: "101" },
      { label: "(missing item)", item: "", qty: "2" },
    ];

    const exampleRow = el("div", {
      className: "sel-examples",
      role: "group",
      "aria-label": "Example inputs",
    });
    EXAMPLES.forEach((ex) => {
      const btn = el("button", {
        type: "button",
        className: "btn-secondary sel-chip",
        textContent: ex.label,
      });
      btn.addEventListener("click", () => {
        itemInput.value = ex.item;
        qtyInput.value = ex.qty;
        render();
        itemInput.focus();
      });
      exampleRow.appendChild(btn);
    });

    const urlCode = el("code", { className: "val-url" });
    const statusChip = el("span", { className: "http-status-chip" });
    const bodyPre = el("pre", { className: "http-pre" });
    const live = makeLive("");

    function evaluate(itemRaw, qtyRaw) {
      const params = [];
      if (itemRaw !== "") params.push(`item=${encodeURIComponent(itemRaw)}`);
      if (qtyRaw !== "") params.push(`quantity=${encodeURIComponent(qtyRaw)}`);
      const url = `/price${params.length ? "?" + params.join("&") : ""}`;

      const errors = [];
      let parsedQty = 1;

      if (itemRaw === "") {
        errors.push({
          type: "missing",
          loc: ["query", "item"],
          msg: "Field required",
          input: null,
        });
      }

      if (qtyRaw !== "") {
        if (!/^[+-]?\d+$/.test(qtyRaw)) {
          errors.push({
            type: "int_parsing",
            loc: ["query", "quantity"],
            msg: "Input should be a valid integer, unable to parse string as an integer",
            input: qtyRaw,
          });
        } else {
          parsedQty = Number(qtyRaw);
          if (parsedQty < 1) {
            errors.push({
              type: "greater_than_equal",
              loc: ["query", "quantity"],
              msg: "Input should be greater than or equal to 1",
              input: qtyRaw,
              ctx: { ge: 1 },
            });
          } else if (parsedQty > 100) {
            errors.push({
              type: "less_than_equal",
              loc: ["query", "quantity"],
              msg: "Input should be less than or equal to 100",
              input: qtyRaw,
              ctx: { le: 100 },
            });
          }
        }
      }

      if (errors.length > 0) {
        const extra =
          itemRaw !== "" && !Object.prototype.hasOwnProperty.call(PRICES, itemRaw)
            ? " Validation runs before your function, so 422 is returned even though the item is unknown."
            : "";
        return {
          url,
          status: 422,
          reason: "Unprocessable Entity",
          body: { detail: errors },
          note: `422: FastAPI rejected the request shape before calling price().${extra}`,
          tone: "bad",
        };
      }

      if (!Object.prototype.hasOwnProperty.call(PRICES, itemRaw)) {
        return {
          url,
          status: 404,
          reason: "Not Found",
          body: { detail: "unknown item" },
          note: `404: "${itemRaw}" passed validation as text, so your code ran and raised HTTPException(404).`,
          tone: "bad",
        };
      }

      const total = PRICES[itemRaw] * parsedQty;
      const defaultNote = qtyRaw === "" ? " Used default quantity=1." : "";
      return {
        url,
        status: 200,
        reason: "OK",
        body: { item: itemRaw, total },
        note: `200: valid request. ${parsedQty} × ${itemRaw} (${PRICES[itemRaw]}) = ${total}.${defaultNote}`,
        tone: "ok",
      };
    }

    function render() {
      const res = evaluate(itemInput.value.trim(), qtyInput.value.trim());
      urlCode.textContent = `GET ${res.url}`;
      statusChip.textContent = `${res.status} ${res.reason}`;
      statusChip.className = "http-status-chip";
      if (res.status === 200) statusChip.classList.add("is-2xx");
      else statusChip.classList.add("is-4xx");
      bodyPre.textContent = JSON.stringify(res.body, null, 2);
      setLive(live, res.note, res.tone);
    }

    itemInput.addEventListener("input", render);
    qtyInput.addEventListener("input", render);

    widget.appendChild(
      makeWidgetHeader("Request validation simulator", "GET /price?item=&quantity= (int, 1..100)")
    );
    widget.appendChild(
      el("div", { className: "val-controls" }, [
        el("label", { for: itemId, className: "widget-field" }, [
          el("span", { textContent: "item (tea or coffee)" }),
          itemInput,
        ]),
        el("label", { for: qtyId, className: "widget-field" }, [
          el("span", { textContent: "quantity (int, 1..100, blank = 1)" }),
          qtyInput,
        ]),
      ])
    );
    widget.appendChild(exampleRow);
    widget.appendChild(
      el("div", { className: "http-panel" }, [
        el("div", { className: "http-panel-head" }, [urlCode, statusChip]),
        bodyPre,
      ])
    );
    widget.appendChild(live);
    render();
  }

  // ---------------------------------------------------------------------------
  // 18. Widget: cors (preflight vs simple request simulator)
  // ---------------------------------------------------------------------------
  function initCors(widget) {
    const API_ORIGIN = "http://127.0.0.1:8000";
    const idBase = `cors-w-${Math.random().toString(36).slice(2, 7)}`;
    const pageId = `${idBase}-page`;
    const allowId = `${idBase}-allow`;
    const methodId = `${idBase}-method`;
    const keyId = `${idBase}-key`;
    const callerId = `${idBase}-caller`;

    const pageSelect = el("select", { id: pageId }, [
      el("option", { value: "http://127.0.0.1:5500", textContent: "http://127.0.0.1:5500" }),
      el("option", { value: "https://alice.github.io", textContent: "https://alice.github.io" }),
      el("option", { value: "https://evil.example", textContent: "https://evil.example" }),
      el("option", { value: API_ORIGIN, textContent: `${API_ORIGIN} (same origin)` }),
    ]);

    const allowSelect = el("select", { id: allowId }, [
      el("option", { value: "practice", textContent: '["http://127.0.0.1:5500"]' }),
      el("option", { value: "none", textContent: "[] (none)" }),
      el("option", { value: "pages", textContent: '["https://alice.github.io"]' }),
      el("option", { value: "wildcard", textContent: '["*"] (everyone)' }),
    ]);

    const methodSelect = el("select", { id: methodId }, [
      el("option", { value: "GET", textContent: "GET" }),
      el("option", { value: "DELETE", textContent: "DELETE" }),
    ]);

    const callerSelect = el("select", { id: callerId }, [
      el("option", { value: "browser", textContent: "Browser" }),
      el("option", { value: "curl", textContent: "curl" }),
    ]);

    const keyCheck = el("input", { type: "checkbox", id: keyId });
    const keyLabel = el("label", { for: keyId, className: "cors-check" }, [
      keyCheck,
      el("span", { textContent: "Send X-API-Key header" }),
    ]);

    const preflightBadge = el("span", { className: "http-status-chip" });
    const preflightPre = el("pre", { className: "http-pre" });
    const actualBadge = el("span", { className: "http-status-chip" });
    const actualPre = el("pre", { className: "http-pre" });
    const receivedVal = el("strong");
    const readableVal = el("strong");
    const receivedCard = el("div", { className: "cors-outcome-card" }, [
      el("small", { textContent: "Server received actual request?" }),
      receivedVal,
    ]);
    const readableCard = el("div", { className: "cors-outcome-card" }, [
      el("small", { textContent: "Caller can read response?" }),
      readableVal,
    ]);
    const live = makeLive("");

    function allowedList(mode) {
      if (mode === "practice") return ["http://127.0.0.1:5500"];
      if (mode === "pages") return ["https://alice.github.io"];
      if (mode === "wildcard") return ["*"];
      return [];
    }

    function render() {
      const pageOrigin = pageSelect.value;
      const allowMode = allowSelect.value;
      const allowed = allowedList(allowMode);
      const method = methodSelect.value;
      const sendKey = keyCheck.checked;
      const caller = callerSelect.value;

      const sameOrigin = pageOrigin === API_ORIGIN;
      const isBrowser = caller === "browser";
      const needsPreflight = isBrowser && !sameOrigin && (method !== "GET" || sendKey);
      const originAllowed = allowed.includes("*") || allowed.includes(pageOrigin);
      const methodAllowed = method === "GET"; // matches snippet: allow_methods=["GET"]
      const acaoHeader = allowMode === "wildcard" ? "*" : originAllowed ? pageOrigin : null;

      let serverReceived = true;
      let canRead = true;
      let preText = "";
      let preStatus = "Not needed";
      let preCls = "is-3xx";
      let actText = "";
      let actStatus = "Sent";
      let actCls = "is-2xx";
      let note = "";
      let tone = "ok";

      const reqHdrs = [
        `${method} /stats HTTP/1.1`,
        "Host: 127.0.0.1:8000",
      ];
      if (isBrowser) reqHdrs.push(`Origin: ${pageOrigin}`);
      if (sendKey) reqHdrs.push("X-API-Key: your-key");

      if (!isBrowser) {
        preText = "curl is not a browser.\nNo preflight is sent; CORS headers are ignored.";
        preStatus = "Skipped (curl)";
        actText = reqHdrs.join("\n") + "\n\n-> 200 OK (caller reads full body)";
        note = "curl ignores CORS completely. Only browsers enforce allow_origins; use authentication to lock endpoints.";
        tone = "ok";
      } else if (sameOrigin) {
        preText = `Page origin equals API origin (${API_ORIGIN}).\nNo CORS check or preflight is needed.`;
        preStatus = "Same origin";
        actText = reqHdrs.join("\n") + "\n\n-> 200 OK (page reads response)";
        note = "Same-origin requests are allowed by default with no preflight.";
        tone = "ok";
      } else if (needsPreflight) {
        const preLines = [
          "OPTIONS /stats HTTP/1.1",
          `Origin: ${pageOrigin}`,
          `Access-Control-Request-Method: ${method}`,
        ];
        if (sendKey) preLines.push("Access-Control-Request-Headers: X-API-Key");

        const preOk = originAllowed && methodAllowed;
        if (preOk) {
          preStatus = "200 OK";
          preCls = "is-2xx";
          preLines.push(
            "",
            "<- HTTP/1.1 200 OK",
            `<- Access-Control-Allow-Origin: ${acaoHeader}`,
            "<- Access-Control-Allow-Methods: GET",
            "<- Access-Control-Allow-Headers: X-API-Key"
          );
          actText = reqHdrs.join("\n") + `\n\n<- HTTP/1.1 200 OK\n<- Access-Control-Allow-Origin: ${acaoHeader}`;
          actStatus = "Sent (readable)";
          actCls = "is-2xx";
          note =
            allowMode === "wildcard"
              ? 'Preflight passed because allow_origins=["*"]. Both the request and response work, but any site on the internet can read the response (check cors rejects "*").'
              : "Preflight passed, so the browser sent the actual request and let the page read the response.";
          tone = allowMode === "wildcard" ? "bad" : "ok";
        } else {
          serverReceived = false;
          canRead = false;
          preStatus = "Blocked";
          preCls = "is-4xx";
          const why = [];
          if (!originAllowed) why.push("origin not in allow_origins");
          if (!methodAllowed) why.push(`method ${method} not in allow_methods=["GET"]`);
          preLines.push(
            "",
            `<- HTTP/1.1 400 Bad Request (${why.join("; ")})`
          );
          actText = "Not sent.\nThe failed preflight stopped the browser before sending the actual request.";
          actStatus = "Not sent";
          actCls = "is-4xx";
          const reasonParts = [];
          if (method !== "GET") reasonParts.push("non-simple method DELETE");
          if (sendKey) reasonParts.push("custom header X-API-Key");
          note = `Preflight required (${reasonParts.join(" + ")}) and failed (${why.join("; ")}). The server never received the ${method} request.`;
          tone = "bad";
        }
        preText = preLines.join("\n");
      } else {
        // Cross-origin simple GET without X-API-Key: NO preflight.
        preText = "Simple GET with no custom headers.\nThe browser does not send a preflight OPTIONS request.";
        preStatus = "Not needed";
        if (originAllowed) {
          actText = reqHdrs.join("\n") + `\n\n<- HTTP/1.1 200 OK\n<- Access-Control-Allow-Origin: ${acaoHeader}`;
          actStatus = "Sent (readable)";
          actCls = "is-2xx";
          note =
            allowMode === "wildcard"
              ? 'No preflight needed. allow_origins=["*"] lets this page (and every other site) read the response; check cors rejects "*".'
              : "No preflight needed. The server received GET /stats and returned the matching Access-Control-Allow-Origin header, so the page can read it.";
          tone = allowMode === "wildcard" ? "bad" : "ok";
        } else {
          canRead = false;
          actText =
            reqHdrs.join("\n") +
            "\n\n<- HTTP/1.1 200 OK (no matching Access-Control-Allow-Origin)\nBrowser blocks JavaScript from reading the body.";
          actStatus = "Sent (blocked)";
          actCls = "is-4xx";
          note =
            "Simple cross-origin GET still reached the server (look at the server logs!). The browser hid the response from JavaScript because the origin is not allowed.";
          tone = "bad";
        }
      }

      preflightBadge.textContent = preStatus;
      preflightBadge.className = `http-status-chip ${preCls}`;
      preflightPre.textContent = preText;

      actualBadge.textContent = actStatus;
      actualBadge.className = `http-status-chip ${actCls}`;
      actualPre.textContent = actText;

      receivedVal.textContent = serverReceived ? "Yes" : "No";
      receivedCard.className = `cors-outcome-card ${serverReceived ? "is-yes" : "is-no"}`;

      readableVal.textContent = canRead ? "Yes" : "No";
      readableCard.className = `cors-outcome-card ${canRead ? "is-yes" : "is-no"}`;

      setLive(live, note, tone);
    }

    [pageSelect, allowSelect, methodSelect, callerSelect].forEach((s) =>
      s.addEventListener("change", render)
    );
    keyCheck.addEventListener("change", render);

    widget.appendChild(
      makeWidgetHeader(
        "CORS request simulator",
        'Server API: http://127.0.0.1:8000 · allow_methods=["GET"], allow_headers=["X-API-Key"]'
      )
    );
    widget.appendChild(
      el("div", { className: "cors-controls" }, [
        el("label", { for: pageId, className: "widget-field" }, [
          el("span", { textContent: "Page origin" }),
          pageSelect,
        ]),
        el("label", { for: allowId, className: "widget-field" }, [
          el("span", { textContent: "Server allow_origins" }),
          allowSelect,
        ]),
        el("label", { for: methodId, className: "widget-field" }, [
          el("span", { textContent: "Method" }),
          methodSelect,
        ]),
        el("label", { for: callerId, className: "widget-field" }, [
          el("span", { textContent: "Caller" }),
          callerSelect,
        ]),
      ])
    );
    widget.appendChild(el("div", { className: "cors-check-row" }, [keyLabel]));
    widget.appendChild(
      el("div", { className: "http-panels" }, [
        el("div", { className: "http-panel" }, [
          el("div", { className: "http-panel-head" }, [
            el("span", { textContent: "1. Preflight (OPTIONS)" }),
            preflightBadge,
          ]),
          preflightPre,
        ]),
        el("div", { className: "http-panel" }, [
          el("div", { className: "http-panel-head" }, [
            el("span", { textContent: "2. Actual request" }),
            actualBadge,
          ]),
          actualPre,
        ]),
      ])
    );
    widget.appendChild(el("div", { className: "cors-outcomes" }, [receivedCard, readableCard]));
    widget.appendChild(live);
    render();
  }

  // ---------------------------------------------------------------------------
  // 19. Widget: ci (vertical GitHub Actions workflow simulator)
  // ---------------------------------------------------------------------------
  function initCi(widget) {
    const idBase = `ci-w-${Math.random().toString(36).slice(2, 7)}`;
    const breakId = `${idBase}-break`;
    const lockId = `${idBase}-lock`;
    const keyId = `${idBase}-key`;

    const breakToggle = el("input", { type: "checkbox", id: breakId });
    const lockToggle = el("input", { type: "checkbox", id: lockId });
    const keyToggle = el("input", { type: "checkbox", id: keyId });

    const runBtn = el("button", { type: "button", className: "ci-run-btn", textContent: "Run workflow" });
    const resetBtn = el("button", { type: "button", className: "btn-secondary", textContent: "Reset" });

    const STEPS = [
      { id: "push", label: "on: push", detail: "Start fresh ubuntu-latest runner" },
      { id: "checkout", label: "actions/checkout@v7", detail: "Fetch repository files" },
      { id: "setup-uv", label: "astral-sh/setup-uv", detail: "Install Python and uv" },
      { id: "sync", label: "uv sync --locked", detail: "Install locked dependencies" },
      { id: "pytest", label: "uv run pytest -q", detail: "Run test suite" },
    ];

    const stepNodes = STEPS.map((step) => {
      const badge = el("span", { className: "ci-badge is-ready", textContent: "Ready" });
      const reason = el("span", { className: "ci-reason", textContent: step.detail });
      const li = el("li", { className: "ci-step is-ready" }, [
        el("div", { className: "ci-step-head" }, [
          el("code", { textContent: step.label }),
          badge,
        ]),
        reason,
      ]);
      return { id: step.id, label: step.label, detail: step.detail, li, badge, reason };
    });

    const listEl = el("ol", { className: "ci-pipeline", "aria-label": "CI workflow steps" }, stepNodes.map((s) => s.li));
    const live = makeLive("Toggle failure conditions and click Run workflow.");

    function setStepState(node, stateName, text) {
      node.li.className = `ci-step is-${stateName}`;
      node.badge.className = `ci-badge is-${stateName}`;
      const labelMap = {
        ready: "Ready",
        passed: "Passed",
        failed: "Failed",
        skipped: "Skipped",
      };
      node.badge.textContent = labelMap[stateName] || stateName;
      node.reason.textContent = text;
    }

    function reset() {
      stepNodes.forEach((n) => setStepState(n, "ready", n.detail));
      setLive(live, "Toggle failure conditions and click Run workflow.");
    }

    function runWorkflow() {
      const breakTest = breakToggle.checked;
      const badLock = lockToggle.checked;
      const missingKey = keyToggle.checked;

      let failedStep = null;

      stepNodes.forEach((node) => {
        if (failedStep) {
          setStepState(node, "skipped", `Skipped because ${failedStep} failed.`);
          return;
        }
        if (node.id === "push") {
          setStepState(node, "passed", "Push event triggered a clean ubuntu-latest machine.");
        } else if (node.id === "checkout") {
          setStepState(node, "passed", "Checked out your latest commit.");
        } else if (node.id === "setup-uv") {
          setStepState(node, "passed", "Installed uv and Python on the runner.");
        } else if (node.id === "sync") {
          if (badLock) {
            failedStep = node.label;
            setStepState(node, "failed", "uv.lock is out of sync with pyproject.toml. Run uv lock and commit it.");
          } else {
            setStepState(node, "passed", "Installed exact versions from uv.lock.");
          }
        } else if (node.id === "pytest") {
          if (missingKey) {
            failedStep = node.label;
            setStepState(
              node,
              "failed",
              "KeyError: 'SHOP_API_KEY' when importing main.py. Add SHOP_API_KEY under env in test.yml."
            );
          } else if (breakTest) {
            failedStep = node.label;
            setStepState(node, "failed", "1 failed: AssertionError in test_main.py.");
          } else {
            setStepState(node, "passed", "All tests passed.");
          }
        }
      });

      if (failedStep) {
        setLive(live, `Workflow failed at "${failedStep}". Later steps were skipped.`, "bad");
      } else {
        setLive(live, "Workflow passed: every step succeeded on a clean machine.", "ok");
      }
    }

    runBtn.addEventListener("click", runWorkflow);
    resetBtn.addEventListener("click", () => {
      breakToggle.checked = false;
      lockToggle.checked = false;
      keyToggle.checked = false;
      reset();
    });

    widget.appendChild(makeWidgetHeader("CI pipeline simulator", ".github/workflows/test.yml"));
    widget.appendChild(
      el("div", { className: "ci-toggles", role: "group", "aria-label": "Fault toggles" }, [
        el("label", { for: breakId, className: "cors-check" }, [breakToggle, el("span", { textContent: "Break a test" })]),
        el("label", { for: lockId, className: "cors-check" }, [lockToggle, el("span", { textContent: "Lock file out of date" })]),
        el("label", { for: keyId, className: "cors-check" }, [keyToggle, el("span", { textContent: "Forget SHOP_API_KEY" })]),
      ])
    );
    widget.appendChild(el("div", { className: "ci-actions" }, [runBtn, resetBtn]));
    widget.appendChild(listEl);
    widget.appendChild(live);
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
      http: initHttp,
      selectors: initSelectors,
      encoding: initEncoding,
      joins: initJoins,
      axis: initAxis,
      validate: initValidate,
      cors: initCors,
      ci: initCi,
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
