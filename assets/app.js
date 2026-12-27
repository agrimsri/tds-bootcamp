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
  const stateListeners = [];

  function saveState() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_err) {
      // Tolerate unavailable or full localStorage silently.
    }
    stateListeners.forEach((fn) => {
      try {
        fn();
      } catch (_err) {
        // Keep other listeners running.
      }
    });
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
  // 20. Widget: sampler (next-token temperature & softmax playground)
  // ---------------------------------------------------------------------------
  function initSampler(widget) {
    const PROMPT = "The capital of France is";
    const CANDIDATES = [
      { token: " Paris", display: '" Paris"', score: 4.2 },
      { token: " located", display: '" located"', score: 2.7 },
      { token: " known", display: '" known"', score: 2.1 },
      { token: " a", display: '" a"', score: 1.8 },
      { token: " Lyon", display: '" Lyon"', score: 0.9 },
    ];
    const MAX_HISTORY = 10;
    const history = [];

    const sliderId = `sampler-w-${Math.random().toString(36).slice(2, 7)}`;
    const slider = el("input", {
      type: "range",
      id: sliderId,
      className: "axis-slider sampler-slider",
      min: "0",
      max: "2",
      step: "0.1",
      value: "0.7",
    });
    const tempVal = el("span", { className: "axis-val", textContent: "0.7" });
    const pickBtn = el("button", {
      type: "button",
      textContent: "Pick next token",
    });
    const clearBtn = el("button", {
      type: "button",
      className: "btn-secondary",
      textContent: "Clear history",
    });

    const promptPreview = el("div", { className: "sampler-prompt" }, [
      el("span", { className: "sampler-prompt-label", textContent: "Prompt" }),
      el("code", { textContent: PROMPT }),
    ]);

    const rows = CANDIDATES.map((c) => {
      const fill = el("div", { className: "sampler-bar-fill" });
      const pct = el("span", { className: "sampler-pct", textContent: "0%" });
      const row = el("li", { className: "sampler-row" }, [
        el("div", { className: "sampler-row-head" }, [
          el("code", { className: "sampler-token", textContent: c.display }),
          el("span", { className: "sampler-score", textContent: `score ${c.score.toFixed(1)}` }),
          pct,
        ]),
        el("div", { className: "sampler-bar-track", "aria-hidden": "true" }, [fill]),
      ]);
      return { token: c.token, display: c.display, score: c.score, row, fill, pct, prob: 0 };
    });

    const listEl = el("ul", { className: "sampler-list", "aria-label": "Candidate next tokens" }, rows.map((r) => r.row));
    const historyList = el("ol", { className: "sampler-history", "aria-label": "Picked token history" });
    const historyEmpty = el("p", {
      className: "sampler-history-empty",
      textContent: "No picks yet. Press Pick next token to sample one.",
    });
    const live = makeLive("Adjust temperature or pick a next token. Numbers are illustrative.");

    function computeProbs(temp) {
      if (temp <= 0) {
        let bestIdx = 0;
        for (let i = 1; i < CANDIDATES.length; i += 1) {
          if (CANDIDATES[i].score > CANDIDATES[bestIdx].score) bestIdx = i;
        }
        return CANDIDATES.map((_c, i) => (i === bestIdx ? 1 : 0));
      }
      const scaled = CANDIDATES.map((c) => c.score / temp);
      const maxVal = Math.max.apply(null, scaled);
      const exps = scaled.map((v) => Math.exp(v - maxVal));
      const total = exps.reduce((a, b) => a + b, 0);
      return exps.map((e) => e / total);
    }

    function formatPct(p) {
      const val = p * 100;
      if (val === 0) return "0.0%";
      if (val < 0.1) return "<0.1%";
      return `${val.toFixed(1)}%`;
    }

    function render(announce) {
      const temp = Number(slider.value);
      tempVal.textContent = temp.toFixed(1);
      const probs = computeProbs(temp);
      rows.forEach((r, idx) => {
        r.prob = probs[idx];
        r.fill.style.width = `${(r.prob * 100).toFixed(2)}%`;
        r.pct.textContent = formatPct(r.prob);
      });
      if (announce) {
        const top = rows[0];
        if (temp === 0) {
          setLive(live, `Temperature 0.0: 100.0% goes to the highest-score token (${top.display}).`);
        } else {
          setLive(
            live,
            `Temperature ${temp.toFixed(1)}: ${top.display} has ${formatPct(top.prob)}, spread across all 5 candidates.`
          );
        }
      }
    }

    function renderHistory() {
      historyList.textContent = "";
      historyEmpty.hidden = history.length > 0;
      historyList.hidden = history.length === 0;
      clearBtn.disabled = history.length === 0;
      history.forEach((item) => {
        historyList.appendChild(
          el("li", { className: "sampler-history-item" }, [
            el("code", { textContent: item.display }),
            el("span", { textContent: `T=${item.temp.toFixed(1)} · ${formatPct(item.prob)}` }),
          ])
        );
      });
    }

    function pickToken() {
      const r = Math.random();
      let acc = 0;
      let chosenIdx = rows.length - 1;
      for (let i = 0; i < rows.length; i += 1) {
        acc += rows[i].prob;
        if (r <= acc) {
          chosenIdx = i;
          break;
        }
      }
      const chosen = rows[chosenIdx];
      const temp = Number(slider.value);
      rows.forEach((rowObj, idx) => rowObj.row.classList.toggle("is-picked", idx === chosenIdx));
      history.unshift({ display: chosen.display, temp, prob: chosen.prob });
      if (history.length > MAX_HISTORY) history.length = MAX_HISTORY;
      renderHistory();
      setLive(
        live,
        `Picked ${chosen.display} (probability ${formatPct(chosen.prob)} at T=${temp.toFixed(1)}): "${PROMPT}${chosen.token}".`,
        "ok"
      );
    }

    slider.addEventListener("input", () => render(true));
    pickBtn.addEventListener("click", pickToken);
    clearBtn.addEventListener("click", () => {
      history.length = 0;
      rows.forEach((r) => r.row.classList.remove("is-picked"));
      renderHistory();
      setLive(live, "History cleared.");
    });

    widget.appendChild(
      makeWidgetHeader("Next-token sampler", "Illustrative scores (not a live model)")
    );
    widget.appendChild(promptPreview);
    widget.appendChild(
      el("div", { className: "sampler-controls" }, [
        el("label", { for: sliderId, className: "axis-slider-label" }, [
          el("span", { textContent: "Temperature (T): " }),
          tempVal,
        ]),
        slider,
        el("div", { className: "sampler-buttons" }, [pickBtn, clearBtn]),
      ])
    );
    widget.appendChild(listEl);
    widget.appendChild(
      el("div", { className: "sampler-history-wrap" }, [
        el("div", { className: "sampler-history-title", textContent: "Recent picks (up to 10)" }),
        historyEmpty,
        historyList,
      ])
    );
    widget.appendChild(live);
    render(false);
    renderHistory();
  }

  // ---------------------------------------------------------------------------
  // 21. Widget: context (context window budget simulator)
  // ---------------------------------------------------------------------------
  function initContext(widget) {
    const LIMIT = 4000;
    const TURN_SIZE = 350;
    const DOC_SIZE = 1200;
    const REPLY_SIZE = 600;
    let nextId = 1;
    let turnCount = 0;
    let docCount = 0;
    let mode = "drop"; // "drop" | "refuse"
    let items = [];

    function seed() {
      nextId = 1;
      turnCount = 1;
      docCount = 0;
      items = [
        { id: nextId++, kind: "system", label: "System prompt", tokens: 300, dropped: false },
        { id: nextId++, kind: "turn", label: "Chat turn 1", tokens: TURN_SIZE, dropped: false },
      ];
    }

    const addTurnBtn = el("button", {
      type: "button",
      textContent: `Add chat turn (+${TURN_SIZE})`,
    });
    const addDocBtn = el("button", {
      type: "button",
      textContent: `Paste document (+${DOC_SIZE})`,
    });
    const reserveBtn = el("button", {
      type: "button",
      className: "btn-secondary",
      textContent: `Reserve reply (+${REPLY_SIZE})`,
    });
    const resetBtn = el("button", {
      type: "button",
      className: "btn-secondary",
      textContent: "Reset",
    });

    const dropModeBtn = el("button", {
      type: "button",
      className: "btn-secondary sel-chip",
      textContent: "Drop oldest turns",
      "aria-pressed": "true",
    });
    const refuseModeBtn = el("button", {
      type: "button",
      className: "btn-secondary sel-chip",
      textContent: "Refuse request",
      "aria-pressed": "false",
    });

    const meterWrap = el("div", { className: "ctx-meter-wrap" });
    const meterSummary = el("div", { className: "ctx-summary" });
    const meterBar = el("div", {
      className: "ctx-bar",
      role: "img",
      "aria-label": "Context window usage bar",
    });
    const activeList = el("ul", { className: "ctx-list", "aria-label": "Items inside the request" });
    const droppedWrap = el("div", { className: "ctx-dropped-wrap" });
    const droppedList = el("ul", { className: "ctx-list ctx-list--dropped", "aria-label": "Dropped items" });
    const live = makeLive("");

    function totalTokens(list) {
      return list.reduce((sum, item) => sum + item.tokens, 0);
    }

    function reconcile(lastAction) {
      let refused = false;
      const newlyDropped = [];

      if (mode === "drop") {
        // Restore items first only if explicitly switching? Keep previously dropped items dropped.
        const active = () => items.filter((it) => !it.dropped);
        while (totalTokens(active()) > LIMIT) {
          const oldestTurn = items.find((it) => !it.dropped && it.kind === "turn");
          if (!oldestTurn) {
            refused = true;
            break;
          }
          oldestTurn.dropped = true;
          newlyDropped.push(oldestTurn.label);
        }
      } else {
        const active = items.filter((it) => !it.dropped);
        if (totalTokens(active) > LIMIT) refused = true;
      }

      const active = items.filter((it) => !it.dropped);
      const dropped = items.filter((it) => it.dropped);
      const used = totalTokens(active);
      const free = Math.max(0, LIMIT - used);
      const over = Math.max(0, used - LIMIT);

      meterSummary.textContent = refused
        ? `${used.toLocaleString()} / ${LIMIT.toLocaleString()} tokens (+${over.toLocaleString()} over — request refused)`
        : `${used.toLocaleString()} / ${LIMIT.toLocaleString()} tokens (${free.toLocaleString()} free)`;
      meterSummary.classList.toggle("is-over", refused);

      meterBar.textContent = "";
      meterBar.setAttribute(
        "aria-label",
        refused
          ? `${used} of ${LIMIT} tokens used, over limit by ${over}`
          : `${used} of ${LIMIT} tokens used, ${free} free`
      );
      const denom = Math.max(LIMIT, used);
      active.forEach((it) => {
        const seg = el("div", {
          className: `ctx-seg ctx-seg--${it.kind}`,
          title: `${it.label}: ${it.tokens} tokens`,
        });
        seg.style.width = `${(it.tokens / denom) * 100}%`;
        meterBar.appendChild(seg);
      });
      if (free > 0) {
        const freeSeg = el("div", {
          className: "ctx-seg ctx-seg--free",
          title: `Free space: ${free} tokens`,
        });
        freeSeg.style.width = `${(free / denom) * 100}%`;
        meterBar.appendChild(freeSeg);
      }

      const KIND_LABELS = {
        system: "System",
        turn: "Turn",
        doc: "Doc",
        reply: "Reply",
      };

      activeList.textContent = "";
      active.forEach((it) => {
        activeList.appendChild(
          el("li", { className: `ctx-item ctx-item--${it.kind}` }, [
            el("span", { className: "ctx-kind-badge", textContent: KIND_LABELS[it.kind] }),
            el("span", { className: "ctx-item-label", textContent: it.label }),
            el("code", { textContent: `${it.tokens}` }),
          ])
        );
      });

      droppedWrap.hidden = dropped.length === 0;
      droppedList.textContent = "";
      dropped.forEach((it) => {
        droppedList.appendChild(
          el("li", { className: "ctx-item is-dropped" }, [
            el("span", { className: "ctx-kind-badge", textContent: "Dropped" }),
            el("span", { className: "ctx-item-label", textContent: it.label }),
            el("code", { textContent: `${it.tokens}` }),
          ])
        );
      });

      const hasReply = items.some((it) => it.kind === "reply" && !it.dropped);
      reserveBtn.textContent = hasReply
        ? `Remove reply reserve (-${REPLY_SIZE})`
        : `Reserve reply (+${REPLY_SIZE})`;

      dropModeBtn.setAttribute("aria-pressed", String(mode === "drop"));
      dropModeBtn.classList.toggle("is-selected", mode === "drop");
      refuseModeBtn.setAttribute("aria-pressed", String(mode === "refuse"));
      refuseModeBtn.classList.toggle("is-selected", mode === "refuse");

      if (refused) {
        setLive(
          live,
          `${lastAction} Request refused: ${used.toLocaleString()} tokens exceed the ${LIMIT.toLocaleString()}-token window by ${over.toLocaleString()}.`,
          "bad"
        );
      } else if (newlyDropped.length > 0) {
        setLive(
          live,
          `${lastAction} Window full, so pushed out: ${newlyDropped.join(", ")}.`,
          "bad"
        );
      } else {
        setLive(
          live,
          `${lastAction} ${used.toLocaleString()} of ${LIMIT.toLocaleString()} tokens fit (${free.toLocaleString()} free).`,
          "ok"
        );
      }
    }

    addTurnBtn.addEventListener("click", () => {
      turnCount += 1;
      items.push({ id: nextId++, kind: "turn", label: `Chat turn ${turnCount}`, tokens: TURN_SIZE, dropped: false });
      reconcile(`Added Chat turn ${turnCount}.`);
    });

    addDocBtn.addEventListener("click", () => {
      docCount += 1;
      items.push({ id: nextId++, kind: "doc", label: `Document ${docCount}`, tokens: DOC_SIZE, dropped: false });
      reconcile(`Pasted Document ${docCount}.`);
    });

    reserveBtn.addEventListener("click", () => {
      const idx = items.findIndex((it) => it.kind === "reply");
      if (idx >= 0) {
        items.splice(idx, 1);
        reconcile("Removed reserved reply budget.");
      } else {
        items.push({ id: nextId++, kind: "reply", label: "Reserved reply", tokens: REPLY_SIZE, dropped: false });
        reconcile(`Reserved ${REPLY_SIZE} tokens for the reply.`);
      }
    });

    dropModeBtn.addEventListener("click", () => {
      mode = "drop";
      reconcile("Overflow mode: drop oldest turns.");
    });

    refuseModeBtn.addEventListener("click", () => {
      mode = "refuse";
      // Keep items as currently shown; new additions will refuse instead of dropping.
      reconcile("Overflow mode: refuse request.");
    });

    resetBtn.addEventListener("click", () => {
      seed();
      reconcile("Reset context window.");
    });

    meterWrap.appendChild(meterSummary);
    meterWrap.appendChild(meterBar);
    meterWrap.appendChild(
      el("div", { className: "ctx-legend" }, [
        el("span", { className: "ctx-legend-item" }, [el("i", { className: "ctx-swatch ctx-seg--system" }), "System"]),
        el("span", { className: "ctx-legend-item" }, [el("i", { className: "ctx-swatch ctx-seg--turn" }), "Chat turn"]),
        el("span", { className: "ctx-legend-item" }, [el("i", { className: "ctx-swatch ctx-seg--doc" }), "Document"]),
        el("span", { className: "ctx-legend-item" }, [el("i", { className: "ctx-swatch ctx-seg--reply" }), "Reply"]),
      ])
    );

    droppedWrap.appendChild(el("h4", { className: "ctx-subhead", textContent: "Pushed out (no longer sent)" }));
    droppedWrap.appendChild(droppedList);

    widget.appendChild(
      makeWidgetHeader("Context window budget", `${LIMIT.toLocaleString()}-token limit`)
    );
    widget.appendChild(
      el("div", { className: "ctx-actions" }, [addTurnBtn, addDocBtn, reserveBtn, resetBtn])
    );
    widget.appendChild(
      el("div", { className: "ctx-mode-row", role: "group", "aria-label": "When the window fills up" }, [
        el("span", { className: "ctx-mode-label", textContent: "When full:" }),
        dropModeBtn,
        refuseModeBtn,
      ])
    );
    widget.appendChild(meterWrap);
    widget.appendChild(
      el("div", { className: "ctx-lists" }, [
        el("div", { className: "ctx-active-wrap" }, [
          el("h4", { className: "ctx-subhead", textContent: "Sent in this request" }),
          activeList,
        ]),
        droppedWrap,
      ])
    );
    widget.appendChild(live);

    seed();
    reconcile("Started with system prompt and one chat turn.");
  }

  // ---------------------------------------------------------------------------
  // 22. Widget: cost (token cost calculator with disk cache share)
  // ---------------------------------------------------------------------------
  function initCost(widget) {
    const idBase = `cost-w-${Math.random().toString(36).slice(2, 7)}`;

    function makeNumInput(suffix, value, min, max, step) {
      const attrs = {
        type: "number",
        id: `${idBase}-${suffix}`,
        className: "val-input",
        value: String(value),
        min: String(min),
        step: String(step),
      };
      if (max !== undefined) attrs.max = String(max);
      const input = el("input", attrs);
      input.value = String(value);
      return input;
    }

    const callsInput = makeNumInput("calls", 1000, 0, undefined, 1);
    const inTokInput = makeNumInput("in-tok", 800, 0, undefined, 10);
    const outTokInput = makeNumInput("out-tok", 200, 0, undefined, 10);
    const inPriceInput = makeNumInput("in-price", "0.10", 0, undefined, 0.01);
    const outPriceInput = makeNumInput("out-price", "0.40", 0, undefined, 0.01);
    const cacheInput = makeNumInput("cache", 0, 0, 100, 5);

    const totalEl = el("strong", { className: "cost-big" });
    const inCostEl = el("strong");
    const outCostEl = el("strong");
    const savedEl = el("strong");
    const tokensEl = el("span", { className: "cost-tokens" });
    const live = makeLive("");

    function money(n) {
      if (!Number.isFinite(n) || n <= 0) return "$0.00";
      if (n < 0.01) return `$${n.toFixed(4)}`;
      if (n < 1) return `$${n.toFixed(3)}`;
      return `$${n.toFixed(2)}`;
    }

    function nonNeg(input) {
      const v = Number(input.value);
      return Number.isFinite(v) && v >= 0 ? v : 0;
    }

    function render() {
      const calls = nonNeg(callsInput);
      const inTok = nonNeg(inTokInput);
      const outTok = nonNeg(outTokInput);
      const inPrice = nonNeg(inPriceInput);
      const outPrice = nonNeg(outPriceInput);
      const cachedPct = Math.min(100, nonNeg(cacheInput));
      const billableShare = 1 - cachedPct / 100;

      const billableCalls = calls * billableShare;
      const totalInTokens = billableCalls * inTok;
      const totalOutTokens = billableCalls * outTok;

      const fullInCost = ((calls * inTok) / 1e6) * inPrice;
      const fullOutCost = ((calls * outTok) / 1e6) * outPrice;
      const fullTotal = fullInCost + fullOutCost;

      const inCost = (totalInTokens / 1e6) * inPrice;
      const outCost = (totalOutTokens / 1e6) * outPrice;
      const total = inCost + outCost;
      const saved = fullTotal - total;

      totalEl.textContent = money(total);
      inCostEl.textContent = money(inCost);
      outCostEl.textContent = money(outCost);
      savedEl.textContent = money(saved);
      tokensEl.textContent =
        `Billable calls: ${Math.round(billableCalls).toLocaleString()} of ${Math.round(calls).toLocaleString()} · ` +
        `${Math.round(totalInTokens).toLocaleString()} input tokens · ${Math.round(totalOutTokens).toLocaleString()} output tokens`;

      setLive(
        live,
        cachedPct > 0
          ? `Total ${money(total)} (${money(inCost)} input + ${money(outCost)} output). ${cachedPct}% cached saves ${money(saved)}.`
          : `Total ${money(total)} (${money(inCost)} input + ${money(outCost)} output) across ${Math.round(calls).toLocaleString()} calls.`
      );
    }

    [callsInput, inTokInput, outTokInput, inPriceInput, outPriceInput, cacheInput].forEach((inp) =>
      inp.addEventListener("input", render)
    );

    widget.appendChild(
      makeWidgetHeader("Token cost estimator", "Example prices ($/1M tokens, not live rates)")
    );
    widget.appendChild(
      el("div", { className: "cost-grid" }, [
        el("label", { for: callsInput.id, className: "widget-field" }, [
          el("span", { textContent: "Calls" }),
          callsInput,
        ]),
        el("label", { for: inTokInput.id, className: "widget-field" }, [
          el("span", { textContent: "Input tokens / call" }),
          inTokInput,
        ]),
        el("label", { for: outTokInput.id, className: "widget-field" }, [
          el("span", { textContent: "Output tokens / call" }),
          outTokInput,
        ]),
        el("label", { for: inPriceInput.id, className: "widget-field" }, [
          el("span", { textContent: "Example input $ / 1M" }),
          inPriceInput,
        ]),
        el("label", { for: outPriceInput.id, className: "widget-field" }, [
          el("span", { textContent: "Example output $ / 1M" }),
          outPriceInput,
        ]),
        el("label", { for: cacheInput.id, className: "widget-field" }, [
          el("span", { textContent: "Cached share (%)" }),
          cacheInput,
        ]),
      ])
    );
    widget.appendChild(
      el("p", {
        className: "cost-note",
        textContent:
          "Prices shown (defaults $0.10 input, $0.40 output per 1M tokens) are example rates. Cached share models a disk cache that skips repeated calls completely.",
      })
    );
    widget.appendChild(
      el("div", { className: "cost-results" }, [
        el("div", { className: "cost-card is-total" }, [el("small", { textContent: "Total cost" }), totalEl]),
        el("div", { className: "cost-card" }, [el("small", { textContent: "Input cost" }), inCostEl]),
        el("div", { className: "cost-card" }, [el("small", { textContent: "Output cost" }), outCostEl]),
        el("div", { className: "cost-card is-saved" }, [el("small", { textContent: "Saved by cache" }), savedEl]),
      ])
    );
    widget.appendChild(tokensEl);
    widget.appendChild(live);
    render();
  }

  // ---------------------------------------------------------------------------
  // 23. Widget: liar (enhances ol.liar-rounds into calibration game)
  // ---------------------------------------------------------------------------
  function initLiar(widget) {
    const sourceList = widget.querySelector("ol.liar-rounds");
    if (!sourceList) return;

    const rounds = Array.from(sourceList.children)
      .filter((li) => li.tagName === "LI")
      .map((li, idx) => {
        const lieIdx = Number(li.getAttribute("data-lie"));
        const pNodes = Array.from(li.querySelectorAll(":scope > p"));
        const topicEl = pNodes.find((p) => !p.classList.contains("why"));
        const whyEl = pNodes.find((p) => p.classList.contains("why"));
        const claims = Array.from(li.querySelectorAll(":scope > ul > li"));
        if (!claims.length || !Number.isInteger(lieIdx)) return null;
        return {
          index: idx,
          topic: topicEl ? topicEl.textContent.trim() : `Round ${idx + 1}`,
          claims: claims.map((c) => c.cloneNode(true)),
          why: whyEl ? whyEl.cloneNode(true) : null,
          lieIdx,
        };
      })
      .filter(Boolean);

    if (!rounds.length) return;

    sourceList.hidden = true;
    const CONF_LEVELS = [50, 70, 90];

    let roundPos = 0;
    let selectedClaim = null;
    let selectedConf = null;
    let revealed = false;
    let results = []; // { topic, conf, correct, brier }

    const shell = el("div", { className: "liar-app" });
    const live = makeLive("");

    function appendClonedChildren(target, sourceNode) {
      Array.from(sourceNode.childNodes).forEach((child) => {
        target.appendChild(child.cloneNode(true));
      });
    }

    function computeSummary() {
      const n = results.length;
      const meanBrier = n > 0 ? results.reduce((s, r) => s + r.brier, 0) / n : 0;
      const hits = results.filter((r) => r.correct).length;
      const byConf = CONF_LEVELS.map((conf) => {
        const bucket = results.filter((r) => r.conf === conf);
        const bucketHits = bucket.filter((r) => r.correct).length;
        return {
          conf,
          count: bucket.length,
          hits: bucketHits,
          rate: bucket.length ? Math.round((bucketHits / bucket.length) * 100) : null,
        };
      });
      return { n, hits, meanBrier, byConf };
    }

    function renderSummary() {
      const summary = computeSummary();
      shell.textContent = "";

      const brierCard = el("div", { className: "liar-summary-stats" }, [
        el("div", { className: "cost-card is-total" }, [
          el("small", { textContent: "Mean Brier-style score" }),
          el("strong", { className: "cost-big", textContent: summary.meanBrier.toFixed(3) }),
        ]),
        el("div", { className: "cost-card" }, [
          el("small", { textContent: "Rounds right" }),
          el("strong", { textContent: `${summary.hits} / ${summary.n}` }),
        ]),
      ]);

      const tbody = el("tbody");
      summary.byConf.forEach((row) => {
        tbody.appendChild(
          el("tr", null, [
            el("td", { textContent: `${row.conf}%` }),
            el("td", { textContent: row.count ? `${row.hits} / ${row.count}` : "—" }),
            el("td", { textContent: row.rate !== null ? `${row.rate}%` : "Not used" }),
          ])
        );
      });

      const table = el("div", { className: "join-table-wrap" }, [
        el("table", { className: "join-table liar-table" }, [
          el("thead", null, [
            el("tr", null, [
              el("th", { textContent: "Confidence" }),
              el("th", { textContent: "Hits" }),
              el("th", { textContent: "Hit rate" }),
            ]),
          ]),
          tbody,
        ]),
      ]);

      const replayBtn = el("button", { type: "button", textContent: "Replay" });
      replayBtn.addEventListener("click", () => {
        roundPos = 0;
        selectedClaim = null;
        selectedConf = null;
        revealed = false;
        results = [];
        renderRound();
      });

      shell.appendChild(el("h4", { className: "liar-topic", textContent: "Calibration summary" }));
      shell.appendChild(brierCard);
      shell.appendChild(
        el("p", {
          className: "liar-brier-note",
          textContent:
            "Brier score is the average of (confidence − outcome)², from 0 (perfect) to 1 (always 100% sure and wrong), so confident mistakes hurt much more than cautious ones.",
        })
      );
      shell.appendChild(table);
      shell.appendChild(el("div", { className: "liar-actions" }, [replayBtn]));
      setLive(
        live,
        `Finished ${summary.n} rounds: ${summary.hits} right, mean Brier score ${summary.meanBrier.toFixed(3)}.`,
        summary.meanBrier <= 0.2 ? "ok" : ""
      );
    }

    function renderRound() {
      const round = rounds[roundPos];
      shell.textContent = "";

      const meta = el("div", { className: "liar-meta" }, [
        el("span", {
          className: "liar-progress",
          textContent: `Round ${roundPos + 1} of ${rounds.length}`,
        }),
        el("span", { className: "liar-running", textContent: `Completed: ${results.length} / ${rounds.length}` }),
      ]);

      const topicHeading = el("h4", { className: "liar-topic", textContent: round.topic });
      const claimList = el("div", {
        className: "liar-claims",
        role: "group",
        "aria-label": `Choose the false claim for ${round.topic}`,
      });

      round.claims.forEach((claimLi, idx) => {
        const isPicked = selectedClaim === idx;
        const isLie = idx === round.lieIdx;
        let stateCls = "";
        let tagText = "";
        if (revealed) {
          if (isLie) {
            stateCls = " is-lie";
            tagText = isPicked ? "Lie (your pick)" : "Lie";
          } else {
            stateCls = isPicked ? " is-wrong-pick" : " is-true";
            tagText = isPicked ? "True (your pick)" : "True";
          }
        } else if (isPicked) {
          stateCls = " is-selected";
        }

        const btn = el("button", {
          type: "button",
          className: `liar-claim-btn${stateCls}`,
          "aria-pressed": String(isPicked),
          disabled: revealed,
        });
        const textWrap = el("span", { className: "liar-claim-text" });
        appendClonedChildren(textWrap, claimLi);
        btn.appendChild(textWrap);
        if (tagText) {
          btn.appendChild(el("span", { className: "liar-claim-tag", textContent: tagText }));
        }
        btn.addEventListener("click", () => {
          selectedClaim = idx;
          renderRound();
        });
        claimList.appendChild(btn);
      });

      const confGroup = el("div", {
        className: "liar-conf-group",
        role: "group",
        "aria-label": "How sure are you?",
      }, [el("span", { className: "liar-conf-label", textContent: "Confidence:" })]);

      CONF_LEVELS.forEach((level) => {
        const active = selectedConf === level;
        const cBtn = el("button", {
          type: "button",
          className: `btn-secondary sel-chip${active ? " is-selected" : ""}`,
          "aria-pressed": String(active),
          disabled: revealed,
          textContent: `${level}%`,
        });
        cBtn.addEventListener("click", () => {
          selectedConf = level;
          renderRound();
        });
        confGroup.appendChild(cBtn);
      });

      const actions = el("div", { className: "liar-actions" });
      if (!revealed) {
        const revealBtn = el("button", {
          type: "button",
          textContent: "Reveal",
          disabled: selectedClaim === null || selectedConf === null,
        });
        revealBtn.addEventListener("click", () => {
          if (selectedClaim === null || selectedConf === null) return;
          revealed = true;
          const correct = selectedClaim === round.lieIdx;
          const p = selectedConf / 100;
          const brier = Math.pow(p - (correct ? 1 : 0), 2);
          results.push({ topic: round.topic, conf: selectedConf, correct, brier });
          renderRound();
          setLive(
            live,
            correct
              ? `Right at ${selectedConf}% confidence (round penalty ${brier.toFixed(3)}).`
              : `Missed: claim ${round.lieIdx + 1} was the lie. At ${selectedConf}% confidence, penalty is ${brier.toFixed(3)}.`,
            correct ? "ok" : "bad"
          );
        });
        actions.appendChild(revealBtn);
      } else {
        const isLast = roundPos === rounds.length - 1;
        const nextBtn = el("button", {
          type: "button",
          textContent: isLast ? "See summary" : "Next round",
        });
        nextBtn.addEventListener("click", () => {
          if (isLast) {
            renderSummary();
          } else {
            roundPos += 1;
            selectedClaim = null;
            selectedConf = null;
            revealed = false;
            renderRound();
          }
        });
        actions.appendChild(nextBtn);
      }

      shell.appendChild(meta);
      shell.appendChild(topicHeading);
      shell.appendChild(claimList);
      shell.appendChild(confGroup);
      shell.appendChild(actions);

      if (revealed && round.why) {
        const whyBox = el("p", { className: "liar-why" });
        appendClonedChildren(whyBox, round.why);
        shell.appendChild(whyBox);
      }

      if (!revealed) {
        if (selectedClaim === null && selectedConf === null) {
          setLive(live, `Round ${roundPos + 1}: pick the false claim and choose your confidence (50%, 70%, or 90%).`);
        } else if (selectedClaim === null) {
          setLive(live, `Confidence set to ${selectedConf}%. Now pick the false claim.`);
        } else if (selectedConf === null) {
          setLive(live, "Claim selected. Now choose your confidence (50%, 70%, or 90%).");
        } else {
          setLive(live, `Ready to reveal at ${selectedConf}% confidence.`);
        }
      }
    }

    widget.appendChild(makeWidgetHeader("Liar's Terminal", `${rounds.length} rounds · calibration game`));
    widget.appendChild(shell);
    widget.appendChild(live);
    renderRound();
  }

  // ---------------------------------------------------------------------------
  // 24. Widget: vectors (2D cosine similarity SVG playground)
  // ---------------------------------------------------------------------------
  function initVectors(widget) {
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

    const POINTS = [
      { id: "A", text: "The gate closes at 22:30.", x: 0.90, y: 0.20 },
      { id: "B", text: "Late entry needs warden permission.", x: 0.78, y: 0.42 },
      { id: "C", text: "Wi-Fi resets every night at 03:00.", x: 0.86, y: 0.76 },
      { id: "D", text: "Submit complaints at the front desk.", x: 0.56, y: 0.62 },
      { id: "E", text: "Late payment carries a Rs 50 fine.", x: 0.44, y: 0.84 },
      { id: "F", text: "Mess fee is due on the 5th.", x: 0.24, y: 0.92 },
    ];

    const QUERIES = [
      { id: "lock", label: "When do the doors lock?", x: 0.92, y: 0.24 },
      { id: "fine", label: "What happens if I pay late?", x: 0.34, y: 0.90 },
      { id: "wifi", label: "Why did my internet drop at 3 am?", x: 0.84, y: 0.80 },
    ];

    function cosine(ax, ay, bx, by) {
      const magA = Math.hypot(ax, ay);
      const magB = Math.hypot(bx, by);
      if (!magA || !magB) return 0;
      return (ax * bx + ay * by) / (magA * magB);
    }

    let activeQuery = QUERIES[0];
    const markerId = `vec-arrow-${Math.random().toString(36).slice(2, 7)}`;

    const qButtons = QUERIES.map((q) => {
      const btn = el("button", {
        type: "button",
        className: "btn-secondary sel-chip",
        textContent: q.label,
      });
      btn.addEventListener("click", () => {
        activeQuery = q;
        render();
      });
      return { q, btn };
    });

    const chartWrap = el("div", { className: "vec-chart-wrap" });
    const listWrap = el("div", { className: "vec-list-wrap" });
    const live = makeLive("");

    function render() {
      qButtons.forEach(({ q, btn }) => {
        const active = q.id === activeQuery.id;
        btn.setAttribute("aria-pressed", String(active));
        btn.classList.toggle("is-selected", active);
      });

      const scored = POINTS.map((p) => ({
        ...p,
        sim: cosine(activeQuery.x, activeQuery.y, p.x, p.y),
      })).sort((a, b) => b.sim - a.sim);

      const topIds = new Set([scored[0].id, scored[1].id]);

      const W = 380;
      const H = 300;
      const padL = 40;
      const padR = 24;
      const padT = 22;
      const padB = 34;
      const plotW = W - padL - padR;
      const plotH = H - padT - padB;
      const toX = (vx) => padL + vx * plotW;
      const toY = (vy) => padT + plotH - vy * plotH;

      const svg = svgEl("svg", {
        viewBox: `0 0 ${W} ${H}`,
        class: "vec-svg",
        role: "img",
        "aria-label": `2D illustrative embedding vectors for query "${activeQuery.label}"`,
      });

      const defs = svgEl("defs");
      function addMarker(id, cls) {
        const m = svgEl("marker", {
          id,
          viewBox: "0 0 10 10",
          refX: "8",
          refY: "5",
          markerWidth: "6",
          markerHeight: "6",
          orient: "auto-start-reverse",
        });
        m.appendChild(svgEl("path", { d: "M 0 1 L 10 5 L 0 9 z", class: cls }));
        defs.appendChild(m);
      }
      addMarker(`${markerId}-muted`, "vec-head-muted");
      addMarker(`${markerId}-top`, "vec-head-top");
      addMarker(`${markerId}-query`, "vec-head-query");
      svg.appendChild(defs);

      [0, 0.25, 0.5, 0.75, 1].forEach((tick) => {
        const gx = toX(tick);
        const gy = toY(tick);
        svg.appendChild(
          svgEl("line", { x1: gx, x2: gx, y1: padT, y2: padT + plotH, class: tick === 0 ? "axis-baseline" : "axis-grid" })
        );
        svg.appendChild(
          svgEl("line", { x1: padL, x2: padL + plotW, y1: gy, y2: gy, class: tick === 0 ? "axis-baseline" : "axis-grid" })
        );
        if (tick === 0 || tick === 0.5 || tick === 1) {
          const tx = svgEl("text", { x: gx, y: padT + plotH + 16, "text-anchor": "middle", class: "axis-tick" });
          tx.textContent = tick.toFixed(1);
          svg.appendChild(tx);
          const ty = svgEl("text", { x: padL - 8, y: gy + 4, "text-anchor": "end", class: "axis-tick" });
          ty.textContent = tick.toFixed(1);
          svg.appendChild(ty);
        }
      });

      const ox = toX(0);
      const oy = toY(0);

      // Draw non-top arrows first, then top 2, then query arrow on top.
      scored
        .slice()
        .reverse()
        .forEach((p) => {
          const isTop = topIds.has(p.id);
          const px = toX(p.x);
          const py = toY(p.y);
          svg.appendChild(
            svgEl("line", {
              x1: ox,
              y1: oy,
              x2: px,
              y2: py,
              class: isTop ? "vec-line-top" : "vec-line-muted",
              "marker-end": `url(#${markerId}-${isTop ? "top" : "muted"})`,
            })
          );
          svg.appendChild(
            svgEl("circle", {
              cx: px,
              cy: py,
              r: isTop ? 5 : 3.5,
              class: isTop ? "vec-dot-top" : "vec-dot-muted",
            })
          );
          const lbl = svgEl("text", {
            x: px + (p.x > 0.85 ? -10 : 8),
            y: py + (p.y > 0.88 ? 14 : -6),
            "text-anchor": p.x > 0.85 ? "end" : "start",
            class: isTop ? "vec-label-top" : "vec-label-muted",
          });
          lbl.textContent = `${p.id}`;
          svg.appendChild(lbl);
        });

      const qx = toX(activeQuery.x);
      const qy = toY(activeQuery.y);
      svg.appendChild(
        svgEl("line", {
          x1: ox,
          y1: oy,
          x2: qx,
          y2: qy,
          class: "vec-line-query",
          "marker-end": `url(#${markerId}-query)`,
        })
      );
      svg.appendChild(svgEl("circle", { cx: qx, cy: qy, r: 5.5, class: "vec-dot-query" }));
      const qLbl = svgEl("text", {
        x: qx + (activeQuery.x > 0.75 ? -10 : 8),
        y: qy + (activeQuery.y < 0.3 ? -10 : 16),
        "text-anchor": activeQuery.x > 0.75 ? "end" : "start",
        class: "vec-label-query",
      });
      qLbl.textContent = "Q";
      svg.appendChild(qLbl);

      chartWrap.textContent = "";
      chartWrap.appendChild(svg);

      const list = el("ol", { className: "vec-rank", "aria-label": "Sentences ranked by cosine similarity" });
      scored.forEach((p, rankIdx) => {
        const isTop = rankIdx < 2;
        list.appendChild(
          el("li", { className: `vec-rank-item${isTop ? " is-top" : ""}` }, [
            el("span", { className: "vec-id", textContent: p.id }),
            el("div", { className: "vec-item-body" }, [
              el("span", { className: "vec-item-text", textContent: p.text }),
              el("small", {
                className: "vec-coords",
                textContent: `(${p.x.toFixed(2)}, ${p.y.toFixed(2)})`,
              }),
            ]),
            el("div", { className: "vec-score-col" }, [
              el("code", { className: "vec-sim", textContent: p.sim.toFixed(3) }),
              isTop
                ? el("span", { className: "vec-top-badge", textContent: `Top ${rankIdx + 1}` })
                : null,
            ]),
          ])
        );
      });
      listWrap.textContent = "";
      listWrap.appendChild(list);

      setLive(
        live,
        `Top 2 for "${activeQuery.label}": ${scored[0].id} (${scored[0].sim.toFixed(3)}) and ${scored[1].id} (${scored[1].sim.toFixed(3)}).`,
        "ok"
      );
    }

    widget.appendChild(
      makeWidgetHeader("2D vector similarity", "Illustrative coordinates only")
    );
    widget.appendChild(
      el("p", {
        className: "cost-note",
        textContent:
          "Real embeddings have hundreds or thousands of dimensions. These 2D positions are illustrative so you can see the angles directly.",
      })
    );
    widget.appendChild(
      el("div", { className: "sel-examples", role: "group", "aria-label": "Choose a query" }, qButtons.map((b) => b.btn))
    );
    widget.appendChild(el("div", { className: "vec-layout" }, [chartWrap, listWrap]));
    widget.appendChild(live);
    render();
  }

  // ---------------------------------------------------------------------------
  // 25. Widget: chunks (matches rag.py split rule from day4.html)
  // ---------------------------------------------------------------------------
  function initChunks(widget) {
    const ANSWER = "Quiet hours begin at 23:00 on weeknights and 00:30 on weekends.";
    const TEXT =
      "Kaveri Residence welcomes guests between 09:00 and 20:00 at the main reception desk. " +
      "All visitors must sign the register and leave an ID badge before entering the wing. " +
      "Laundry machines on the ground floor accept coins and close for cleaning every Tuesday morning. " +
      ANSWER + " " +
      "Residents using shared study rooms after midnight should wear headphones and keep the door shut. " +
      "Lost keys cost Rs 150 to replace at the warden office during weekday hours.";
    const ANS_START = TEXT.indexOf(ANSWER);
    const ANS_END = ANS_START + ANSWER.length;

    const idBase = `chunks-w-${Math.random().toString(36).slice(2, 7)}`;
    const sizeSlider = el("input", {
      type: "range",
      id: `${idBase}-size`,
      className: "axis-slider",
      min: "80",
      max: "400",
      step: "10",
      value: "300",
    });
    const overlapSlider = el("input", {
      type: "range",
      id: `${idBase}-overlap`,
      className: "axis-slider",
      min: "0",
      max: "290",
      step: "10",
      value: "0",
    });
    const sizeVal = el("span", { className: "axis-val", textContent: "300" });
    const overlapVal = el("span", { className: "axis-val", textContent: "0" });
    const summaryEl = el("div", { className: "chunks-summary" });
    const container = el("div", { className: "chunks-list" });
    const live = makeLive("");

    function splitLikeRagPy(text, size, overlap) {
      // Exact match to rag.py:
      // step = size - overlap
      // [text[i:i + size] for i in range(0, max(len(text) - overlap, 1), step)]
      const step = size - overlap;
      const limit = Math.max(text.length - overlap, 1);
      const out = [];
      for (let i = 0; i < limit; i += step) {
        out.push({ start: i, end: Math.min(i + size, text.length), text: text.slice(i, i + size) });
      }
      return out;
    }

    function appendHighlightedSlice(parent, sliceText, absStart, prevEnd) {
      const absEnd = absStart + sliceText.length;
      const cuts = new Set([absStart, absEnd]);
      if (prevEnd > absStart && prevEnd < absEnd) cuts.add(prevEnd);
      if (ANS_START > absStart && ANS_START < absEnd) cuts.add(ANS_START);
      if (ANS_END > absStart && ANS_END < absEnd) cuts.add(ANS_END);
      const sorted = Array.from(cuts).sort((a, b) => a - b);
      for (let k = 0; k < sorted.length - 1; k += 1) {
        const s = sorted[k];
        const e = sorted[k + 1];
        const segText = sliceText.slice(s - absStart, e - absStart);
        const inOverlap = s < prevEnd;
        const inAnswer = s >= ANS_START && e <= ANS_END;
        if (inOverlap && inAnswer) {
          parent.appendChild(
            el("mark", { className: "chunk-overlap chunk-answer", textContent: segText })
          );
        } else if (inOverlap) {
          parent.appendChild(el("mark", { className: "chunk-overlap", textContent: segText }));
        } else if (inAnswer) {
          parent.appendChild(el("span", { className: "chunk-answer", textContent: segText }));
        } else {
          parent.appendChild(document.createTextNode(segText));
        }
      }
    }

    function render() {
      const size = Number(sizeSlider.value);
      const maxOverlap = Math.max(0, size - 10);
      overlapSlider.max = String(maxOverlap);
      let overlap = Number(overlapSlider.value);
      if (overlap >= size) {
        overlap = maxOverlap;
        overlapSlider.value = String(overlap);
      }

      sizeVal.textContent = String(size);
      overlapVal.textContent = String(overlap);

      const pieces = splitLikeRagPy(TEXT, size, overlap);
      const wholeHits = [];

      container.textContent = "";
      pieces.forEach((piece, idx) => {
        const hasWhole = piece.text.includes(ANSWER);
        if (hasWhole) wholeHits.push(idx + 1);
        const prevEnd = idx > 0 ? pieces[idx - 1].end : 0;
        const overlapCount = Math.max(0, prevEnd - piece.start);

        const body = el("p", { className: "chunk-text" });
        appendHighlightedSlice(body, piece.text, piece.start, prevEnd);

        const badges = [];
        if (overlapCount > 0) {
          badges.push(el("span", { className: "chunk-badge", textContent: `${overlapCount} chars overlap` }));
        }
        if (hasWhole) {
          badges.push(el("span", { className: "chunk-badge is-whole", textContent: "Whole answer" }));
        }

        container.appendChild(
          el("article", { className: `chunk-card${hasWhole ? " is-whole" : ""}` }, [
            el("div", { className: "chunk-head" }, [
              el("strong", { textContent: `Chunk ${idx + 1} · chars ${piece.start}–${piece.end}` }),
              el("div", { className: "chunk-badges" }, badges),
            ]),
            body,
          ])
        );
      });

      summaryEl.textContent = "";
      summaryEl.appendChild(
        el("span", { textContent: `${pieces.length} chunk${pieces.length === 1 ? "" : "s"} · ` })
      );
      summaryEl.appendChild(
        el("span", {
          className: wholeHits.length ? "chunks-verdict is-ok" : "chunks-verdict is-bad",
          textContent: wholeHits.length
            ? `Whole answer in chunk ${wholeHits.join(", ")}`
            : "Answer sentence is split across chunks",
        })
      );

      setLive(
        live,
        wholeHits.length
          ? `${pieces.length} chunks (size ${size}, overlap ${overlap}). The answer sentence is whole in chunk ${wholeHits.join(", ")}.`
          : `${pieces.length} chunks (size ${size}, overlap ${overlap}). The answer sentence is cut in two — increase size or overlap.`,
        wholeHits.length ? "ok" : "bad"
      );
    }

    sizeSlider.addEventListener("input", render);
    overlapSlider.addEventListener("input", render);

    widget.appendChild(
      makeWidgetHeader("Chunk size & overlap", "Same split rule as rag.py")
    );
    widget.appendChild(
      el("div", { className: "chunks-controls" }, [
        el("div", { className: "chunks-slider-row" }, [
          el("label", { for: sizeSlider.id, className: "axis-slider-label" }, [
            el("span", { textContent: "Chunk size (chars): " }),
            sizeVal,
          ]),
          sizeSlider,
        ]),
        el("div", { className: "chunks-slider-row" }, [
          el("label", { for: overlapSlider.id, className: "axis-slider-label" }, [
            el("span", { textContent: "Overlap (chars): " }),
            overlapVal,
          ]),
          overlapSlider,
        ]),
      ])
    );
    widget.appendChild(
      el("p", { className: "cost-note" }, [
        el("span", { textContent: "Target sentence: " }),
        el("span", { className: "chunk-answer", textContent: ANSWER }),
        el("span", { textContent: " · " }),
        el("mark", { className: "chunk-overlap", textContent: "Shaded" }),
        el("span", { textContent: " = overlap repeated from previous chunk." }),
      ])
    );
    widget.appendChild(summaryEl);
    widget.appendChild(container);
    widget.appendChild(live);
    render();
  }

  // ---------------------------------------------------------------------------
  // 26. Widget: agentloop (enhances ol.agent-steps with stepping + msg count)
  // ---------------------------------------------------------------------------
  function initAgentloop(widget) {
    const sourceList = widget.querySelector("ol.agent-steps");
    if (!sourceList) return;

    const KIND_META = {
      you: "You",
      model: "Model",
      code: "Your code",
    };

    const steps = Array.from(sourceList.children)
      .filter((li) => li.tagName === "LI")
      .map((li, idx) => {
        const kind = (li.getAttribute("data-kind") || "code").toLowerCase();
        const heading = li.querySelector("b");
        const body = li.querySelector("p");
        const codeCount = body ? body.querySelectorAll("code").length : 0;
        // Count how many entries this step appends to messages[] in agent.py:
        // code returns 1 tool message per tool call result; you/model append 1 message.
        const msgDelta = kind === "code" ? Math.max(1, codeCount) : 1;
        return {
          idx,
          kind,
          kindLabel: KIND_META[kind] || kind,
          title: heading ? heading.textContent.trim() : `Step ${idx + 1}`,
          bodyNode: body ? body.cloneNode(true) : null,
          msgDelta,
        };
      });

    if (!steps.length) return;
    sourceList.hidden = true;

    let current = 1; // 1..steps.length

    const backBtn = el("button", { type: "button", className: "btn-secondary", textContent: "Back" });
    const nextBtn = el("button", { type: "button", textContent: "Next" });
    const resetBtn = el("button", { type: "button", className: "btn-secondary", textContent: "Reset" });
    const stepStat = el("span", { className: "agent-stat" });
    const msgStat = el("span", { className: "agent-stat agent-stat--msgs" });
    const trail = el("ol", { className: "agent-trail", "aria-label": "Agent run trace" });
    const live = makeLive("");

    function appendClonedChildren(target, sourceNode) {
      Array.from(sourceNode.childNodes).forEach((child) => {
        target.appendChild(child.cloneNode(true));
      });
    }

    function render() {
      let msgCount = 1; // starts with 1 system message
      trail.textContent = "";

      steps.forEach((step, i) => {
        const stepNum = i + 1;
        const shown = stepNum <= current;
        if (shown) msgCount += step.msgDelta;
        if (!shown) return;

        const isCurrent = stepNum === current;
        const li = el("li", {
          className: `agent-card agent-card--${step.kind}${isCurrent ? " is-current" : ""}`,
        });
        const head = el("div", { className: "agent-card-head" }, [
          el("span", { className: `agent-kind agent-kind--${step.kind}`, textContent: step.kindLabel }),
          el("strong", { textContent: step.title }),
          el("span", { className: "agent-msg-pill", textContent: `messages: ${msgCount}` }),
        ]);
        li.appendChild(head);
        if (step.bodyNode) {
          const p = el("p", { className: "agent-card-body" });
          appendClonedChildren(p, step.bodyNode);
          li.appendChild(p);
        }
        trail.appendChild(li);
      });

      stepStat.textContent = `Step ${current} of ${steps.length}`;
      msgStat.textContent = `messages list: ${msgCount} ${msgCount === 1 ? "item" : "items"} (incl. system)`;
      backBtn.disabled = current <= 1;
      nextBtn.disabled = current >= steps.length;

      const cur = steps[current - 1];
      setLive(
        live,
        `Step ${current} of ${steps.length} (${cur.kindLabel}): ${cur.title}. messages list now has ${msgCount} items.`
      );
    }

    backBtn.addEventListener("click", () => {
      if (current > 1) {
        current -= 1;
        render();
      }
    });
    nextBtn.addEventListener("click", () => {
      if (current < steps.length) {
        current += 1;
        render();
      }
    });
    resetBtn.addEventListener("click", () => {
      current = 1;
      render();
    });

    widget.appendChild(makeWidgetHeader("Agent loop stepper", "Watch the messages list grow"));
    widget.appendChild(
      el("div", { className: "agent-bar" }, [
        el("div", { className: "agent-controls" }, [backBtn, nextBtn, resetBtn]),
        el("div", { className: "agent-stats" }, [stepStat, msgStat]),
      ])
    );
    widget.appendChild(trail);
    widget.appendChild(live);
    render();
  }

  // ---------------------------------------------------------------------------
  // 27. Widget: trifecta (lethal trifecta risk explorer)
  // ---------------------------------------------------------------------------
  function initTrifecta(widget) {
    const idBase = `trifecta-w-${Math.random().toString(36).slice(2, 7)}`;

    const LEGS = [
      {
        key: "priv",
        id: `${idBase}-priv`,
        title: "Private data",
        desc: "Access to files, emails, databases or keys.",
        checked: true,
      },
      {
        key: "untrusted",
        id: `${idBase}-untrusted`,
        title: "Untrusted content",
        desc: "Reads web pages, incoming emails or outside documents.",
        checked: true,
      },
      {
        key: "exfil",
        id: `${idBase}-exfil`,
        title: "Can send out",
        desc: "Can email, post publicly or call an outside URL.",
        checked: true,
      },
    ];

    const toggles = {};
    const grid = el("div", { className: "trifecta-grid", role: "group", "aria-label": "Lethal trifecta legs" });

    LEGS.forEach((leg) => {
      const cb = el("input", { type: "checkbox", id: leg.id });
      cb.checked = leg.checked;
      const stateTag = el("span", { className: "trifecta-state" });
      const card = el("label", { for: leg.id, className: "trifecta-card" }, [
        el("div", { className: "trifecta-card-head" }, [
          cb,
          el("strong", { textContent: leg.title }),
          stateTag,
        ]),
        el("span", { className: "trifecta-desc", textContent: leg.desc }),
      ]);
      toggles[leg.key] = { cb, card, stateTag, title: leg.title };
      cb.addEventListener("change", render);
      grid.appendChild(card);
    });

    const verdictEl = el("div", { className: "trifecta-verdict" });
    const live = makeLive("");

    function render() {
      const p = toggles.priv.cb.checked;
      const u = toggles.untrusted.cb.checked;
      const e = toggles.exfil.cb.checked;

      Object.values(toggles).forEach((t) => {
        t.card.classList.toggle("is-on", t.cb.checked);
        t.stateTag.textContent = t.cb.checked ? "On" : "Off";
      });

      const key = `${p ? 1 : 0}${u ? 1 : 0}${e ? 1 : 0}`;
      const CASES = {
        "111": {
          risk: true,
          headline: "Data can be stolen",
          msg: "All three legs are active: a hidden instruction in an incoming email can make the agent read a private file and send it to an attacker's address.",
        },
        "011": {
          risk: false,
          headline: "Missing leg: Private data",
          msg: "An attacker can still trick the agent into sending spam or bad requests, but there is no private data for it to steal.",
        },
        "101": {
          risk: false,
          headline: "Missing leg: Untrusted content",
          msg: "Only your own instructions enter the context, so no outside document can tell the agent to send your private data away.",
        },
        "110": {
          risk: false,
          headline: "Missing leg: Can send out",
          msg: "Untrusted text may still mislead the model while it reads private data, but the agent has no tool to ship the data out.",
        },
        "100": {
          risk: false,
          headline: "Missing legs: Untrusted content and Can send out",
          msg: "The agent touches your private data only on your instructions and cannot send anything outward.",
        },
        "010": {
          risk: false,
          headline: "Missing legs: Private data and Can send out",
          msg: "A sandboxed summarizer reading outside text can still produce a wrong summary, but it cannot leak secrets or act outside.",
        },
        "001": {
          risk: false,
          headline: "Missing legs: Private data and Untrusted content",
          msg: "Only your own commands trigger outbound actions, with no private records to expose and no outsider text to hijack it.",
        },
        "000": {
          risk: false,
          headline: "All three legs removed",
          msg: "Without private data, untrusted input, or outbound access, there is no path to steal data through prompt injection.",
        },
      };

      const info = CASES[key];
      verdictEl.className = `trifecta-verdict ${info.risk ? "is-danger" : "is-safe"}`;
      verdictEl.textContent = info.headline;
      setLive(live, `${info.headline} — ${info.msg}`, info.risk ? "bad" : "ok");
    }

    widget.appendChild(makeWidgetHeader("Lethal trifecta explorer", "Toggle any leg off"));
    widget.appendChild(grid);
    widget.appendChild(verdictEl);
    widget.appendChild(live);
    render();
  }

  // ---------------------------------------------------------------------------
  // 28. Widget: calibration (reads localStorage for days 1..5)
  // ---------------------------------------------------------------------------
  function initCalibration(widget) {
    const spec = widget.getAttribute("data-days") || "";
    const days = spec
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const colonIdx = part.indexOf(":");
        if (colonIdx === -1) return null;
        const dayNum = Number(part.slice(0, colonIdx).trim());
        const ids = part
          .slice(colonIdx + 1)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        return Number.isInteger(dayNum) && dayNum > 0 ? { day: dayNum, ids } : null;
      })
      .filter(Boolean);

    if (!days.length) return;

    const tableWrap = el("div", { className: "join-table-wrap" });
    const live = makeLive("");

    function readDayState(dayNum) {
      if (`day${dayNum}` === PAGE_ID) {
        return { data: state, corrupt: false, missing: false };
      }
      try {
        const raw = window.localStorage.getItem(`tds-bootcamp-day${dayNum}-state-v1`);
        if (!raw) return { data: null, corrupt: false, missing: true };
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          return { data: null, corrupt: true, missing: false };
        }
        return {
          data: {
            tasks: parsed.tasks && typeof parsed.tasks === "object" ? parsed.tasks : {},
            fields: parsed.fields && typeof parsed.fields === "object" ? parsed.fields : {},
          },
          corrupt: false,
          missing: false,
        };
      } catch (_err) {
        return { data: null, corrupt: true, missing: false };
      }
    }

    function render() {
      const tbody = el("tbody");
      let daysWithData = 0;
      let corruptCount = 0;
      let totalTicked = 0;
      let totalTasks = 0;

      days.forEach(({ day, ids }) => {
        const total = ids.length;
        totalTasks += total;
        const res = readDayState(day);
        if (res.corrupt) corruptCount += 1;

        let ticked = 0;
        let predicted = null;
        if (res.data) {
          if (!res.missing) daysWithData += 1;
          ids.forEach((id) => {
            if (res.data.tasks[id] && res.data.tasks[id].done) ticked += 1;
          });
          const rawProphecy = res.data.fields && res.data.fields.prophecy;
          if (rawProphecy !== undefined && rawProphecy !== null && String(rawProphecy).trim() !== "") {
            const num = Number(rawProphecy);
            if (Number.isFinite(num) && num >= 0) {
              predicted = Math.min(total, num);
            }
          }
        }
        totalTicked += ticked;

        const predPct = predicted !== null && total > 0 ? Math.round((predicted / total) * 100) : 0;
        const tickPct = total > 0 ? Math.round((ticked / total) * 100) : 0;

        const predBar = el("div", { className: "cal-bar-fill is-pred" });
        predBar.style.width = `${predPct}%`;
        const tickBar = el("div", { className: "cal-bar-fill is-tick" });
        tickBar.style.width = `${tickPct}%`;

        const barsCell = el("td", { className: "cal-bars-cell" }, [
          el("div", { className: "cal-bar-row" }, [
            el("span", { className: "cal-bar-key", textContent: "Pred" }),
            el("div", { className: "cal-bar-track", "aria-hidden": "true" }, [predBar]),
          ]),
          el("div", { className: "cal-bar-row" }, [
            el("span", { className: "cal-bar-key", textContent: "Tick" }),
            el("div", { className: "cal-bar-track", "aria-hidden": "true" }, [tickBar]),
          ]),
        ]);

        const dayLabel = `Day ${day}${`day${day}` === PAGE_ID ? " (today)" : ""}`;
        const predText = res.corrupt
          ? "Invalid"
          : predicted !== null
            ? `${predicted} / ${total}`
            : "—";

        tbody.appendChild(
          el("tr", { className: `day${day}` === PAGE_ID ? "is-today" : null }, [
            el("th", { scope: "row", textContent: dayLabel }),
            el("td", { className: "cal-num", textContent: predText }),
            el("td", { className: "cal-num", textContent: res.corrupt ? "Invalid" : `${ticked} / ${total}` }),
            barsCell,
          ])
        );
      });

      const table = el("table", { className: "join-table cal-table" }, [
        el("thead", null, [
          el("tr", null, [
            el("th", { textContent: "Day" }),
            el("th", { textContent: "Predicted" }),
            el("th", { textContent: "Ticked" }),
            el("th", { textContent: "Bars" }),
          ]),
        ]),
        tbody,
      ]);

      tableWrap.textContent = "";
      tableWrap.appendChild(table);

      let msg = `${totalTicked} / ${totalTasks} core tasks ticked across Days 1–${days.length} (${daysWithData} day${daysWithData === 1 ? "" : "s"} with saved data).`;
      if (corruptCount > 0) {
        msg += ` Ignored ${corruptCount} unreadable saved day${corruptCount === 1 ? "" : "s"}.`;
      }
      setLive(live, msg, corruptCount > 0 ? "bad" : "");
    }

    widget.appendChild(
      makeWidgetHeader("Predicted vs ticked", "Reads saved progress from this browser")
    );
    widget.appendChild(
      el("div", { className: "cal-legend" }, [
        el("span", { className: "ctx-legend-item" }, [el("i", { className: "cal-swatch is-pred" }), "Predicted"]),
        el("span", { className: "ctx-legend-item" }, [el("i", { className: "cal-swatch is-tick" }), "Ticked"]),
      ])
    );
    widget.appendChild(tableWrap);
    widget.appendChild(live);

    stateListeners.push(render);
    window.addEventListener("storage", (e) => {
      if (e.key && /^tds-bootcamp-day\d+-state-v1$/.test(e.key)) render();
    });
    render();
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
      sampler: initSampler,
      context: initContext,
      cost: initCost,
      liar: initLiar,
      vectors: initVectors,
      chunks: initChunks,
      agentloop: initAgentloop,
      trifecta: initTrifecta,
      calibration: initCalibration,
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
