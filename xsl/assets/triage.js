(function (root) {
  "use strict";

  const NmapView = (root.NmapView = root.NmapView || {});
  const { CONFIG, utils } = NmapView;
  const { el } = utils;

  function computeReportHash(meta, title) {
    const m = meta || {};
    const source = [m.args || "", m.start || "", m.version || "", title || ""].join("|");
    return utils.computeStableHashFragment(source, 8);
  }

  function nextTriageStatus(current) {
    const statuses = CONFIG.TRIAGE_STATUSES;
    const idx = statuses.indexOf(String(current || ""));
    return statuses[(idx + 1) % statuses.length];
  }

  function formatTriageJson(entriesMap, meta) {
    const items = [];
    entriesMap.forEach((entry, key) => {
      if (!entry.status && !entry.note) {
        return;
      }
      items.push({
        key,
        type: entry.type || "item",
        label: entry.label || key,
        status: entry.status || "",
        note: entry.note || "",
        updatedAt: entry.updatedAt || ""
      });
    });

    items.sort((a, b) => utils.compareNatural(a.type, b.type) || utils.compareNatural(a.label, b.label));
    return JSON.stringify({
      tool: `NmapView ${CONFIG.APP_VERSION}`,
      scanArgs: (meta && meta.args) || "",
      exportedAt: new Date().toISOString(),
      items
    }, null, 2);
  }

  function formatTriageMarkdown(entriesMap, meta) {
    const groups = {
      flagged: [],
      interesting: [],
      reviewed: [],
      noted: []
    };

    entriesMap.forEach((entry, key) => {
      if (!entry.status && !entry.note) {
        return;
      }
      const bucket = groups[entry.status] || groups.noted;
      bucket.push({
        key,
        type: entry.type || "item",
        label: entry.label || key,
        status: entry.status || "",
        note: entry.note || ""
      });
    });

    const lines = ["# NmapView Triage Notes", ""];
    if (meta && meta.args) {
      lines.push(`- **Command:** \`${meta.args}\``);
    }
    lines.push(`- **Exported:** ${new Date().toISOString()}`, "");

    const sections = [
      ["flagged", "Flagged"],
      ["interesting", "Interesting"],
      ["reviewed", "Reviewed"],
      ["noted", "Notes Only"]
    ];

    let total = 0;
    sections.forEach(([key, heading]) => {
      const list = groups[key].sort((a, b) => utils.compareNatural(a.label, b.label));
      if (list.length === 0) {
        return;
      }
      total += list.length;
      lines.push(`## ${heading} (${list.length})`, "");
      list.forEach(item => {
        const prefix = item.type === "host" ? "[Host]" : "[Service]";
        const noteSuffix = item.note ? ` — ${item.note.replace(/\r?\n/g, " ")}` : "";
        lines.push(`- ${prefix} **${item.label}**${noteSuffix}`);
      });
      lines.push("");
    });

    if (total === 0) {
      lines.push("_No triaged items._", "");
    }

    return lines.join("\n");
  }

  function downloadFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = el("a", { href: url, download: filename });
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function createTriageManager(scanModel) {
    const reportHash = computeReportHash(scanModel && scanModel.meta, typeof document !== "undefined" ? document.title : "");
    const dataStorageKey = `${CONFIG.TRIAGE_DATA_STORAGE_PREFIX}${reportHash}`;
    const entries = new Map();
    let enabled = false;
    let noteDialog = null;
    let activeNoteContext = null;

    function loadState() {
      try {
        enabled = window.localStorage.getItem(CONFIG.TRIAGE_ENABLED_STORAGE_KEY) === "true";
      } catch (_err) {
        enabled = false;
      }

      try {
        const raw = window.localStorage.getItem(dataStorageKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === "object") {
            Object.entries(parsed).forEach(([key, val]) => {
              if (val && typeof val === "object" && (val.status || val.note)) {
                entries.set(key, {
                  status: String(val.status || ""),
                  note: String(val.note || ""),
                  label: String(val.label || key),
                  type: String(val.type || "item"),
                  updatedAt: String(val.updatedAt || "")
                });
              }
            });
          }
        }
      } catch (_err) {
        // Ignore storage read errors
      }
    }

    function persistEntries() {
      try {
        const obj = {};
        entries.forEach((val, key) => {
          if (val.status || val.note) {
            obj[key] = val;
          }
        });
        if (Object.keys(obj).length === 0) {
          window.localStorage.removeItem(dataStorageKey);
        } else {
          window.localStorage.setItem(dataStorageKey, JSON.stringify(obj));
        }
      } catch (_err) {
        // Ignore storage write errors
      }
    }

    function getEntry(key) {
      return entries.get(key) || { status: "", note: "", label: key, type: "item" };
    }

    function updateEntry(key, patch, metaInfo) {
      const prev = getEntry(key);
      const next = {
        status: patch.status !== undefined ? String(patch.status) : prev.status,
        note: patch.note !== undefined ? String(patch.note).trim() : prev.note,
        label: (metaInfo && metaInfo.label) || prev.label || key,
        type: (metaInfo && metaInfo.type) || prev.type || "item",
        updatedAt: new Date().toISOString()
      };

      if (!next.status && !next.note) {
        entries.delete(key);
      } else {
        entries.set(key, next);
      }
      persistEntries();
      syncControlsForKey(key);
      syncSummary();
      return next;
    }

    function syncControlElement(wrapper, entry) {
      const pill = wrapper.querySelector(".triage-status-pill");
      const noteBtn = wrapper.querySelector(".triage-note-button");

      if (pill) {
        const status = entry.status || "";
        const statusLabel = CONFIG.TRIAGE_STATUS_LABELS[status] || "—";
        pill.dataset.status = status;
        pill.textContent = statusLabel;
        const accessibleLabel = status
          ? `Triage status: ${statusLabel} (click to cycle)`
          : "Set triage status (click to cycle)";
        pill.title = accessibleLabel;
        pill.setAttribute("aria-label", accessibleLabel);
      }

      if (noteBtn) {
        const hasNote = Boolean(entry.note);
        noteBtn.classList.toggle("has-note", hasNote);
        noteBtn.title = hasNote ? `Note: ${entry.note}` : "Add analyst note";
        noteBtn.setAttribute("aria-label", hasNote ? "Edit analyst note" : "Add analyst note");
      }
    }

    function collectAllTriageControls() {
      const controls = new Set();
      if (typeof document === "undefined") {
        return controls;
      }
      document.querySelectorAll(".triage-control").forEach(node => controls.add(node));
      const engine = NmapView.tableEngine;
      if (engine && typeof engine.getAllInstances === "function") {
        engine.getAllInstances().forEach(api => {
          if (!api || typeof api.getRenderedNodes !== "function") {
            return;
          }
          api.getRenderedNodes().forEach(row => {
            if (row && typeof row.querySelectorAll === "function") {
              row.querySelectorAll(".triage-control").forEach(node => controls.add(node));
            }
          });
        });
      }
      return controls;
    }

    function syncControlsForKey(key) {
      if (typeof document === "undefined") {
        return;
      }
      const entry = getEntry(key);
      collectAllTriageControls().forEach(wrapper => {
        if (wrapper.dataset.triageKey === key) {
          syncControlElement(wrapper, entry);
        }
      });
    }

    function syncAllControls() {
      if (typeof document === "undefined") {
        return;
      }
      collectAllTriageControls().forEach(wrapper => {
        const key = wrapper.dataset.triageKey;
        if (key) {
          syncControlElement(wrapper, getEntry(key));
        }
      });
    }

    function syncSummary() {
      if (typeof document === "undefined") {
        return;
      }
      const summary = document.getElementById("triageSummaryText");
      if (summary) {
        const count = entries.size;
        summary.textContent = `${count} item${count === 1 ? "" : "s"} triaged`;
      }
    }

    function ensureNoteDialog() {
      if (noteDialog || typeof document === "undefined") {
        return noteDialog;
      }

      const titleEl = el("h3", { className: "triage-note-dialog-title", id: "triageNoteDialogTitle" }, "Analyst Note");
      const subtitleEl = el("p", { className: "triage-note-dialog-subtitle", id: "triageNoteDialogSubtitle" });
      const textarea = el("textarea", {
        id: "triageNoteTextarea",
        className: "form-control triage-note-textarea",
        rows: "4",
        placeholder: "Add quick triage notes...",
        "aria-label": "Analyst note"
      });

      const closeDialog = () => {
        if (typeof noteDialog.close === "function") {
          noteDialog.close();
        } else {
          noteDialog.removeAttribute("open");
        }
      };

      const saveBtn = el("button", { type: "button", className: "btn btn-sm btn-primary" }, "Save");
      const clearBtn = el("button", { type: "button", className: "btn btn-sm btn-outline-danger" }, "Clear Note");
      const cancelBtn = el("button", { type: "button", className: "btn btn-sm btn-outline-secondary" }, "Cancel");

      saveBtn.addEventListener("click", () => {
        if (activeNoteContext) {
          updateEntry(activeNoteContext.key, { note: textarea.value }, activeNoteContext);
        }
        closeDialog();
      });

      textarea.addEventListener("keydown", event => {
        if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
          event.preventDefault();
          saveBtn.click();
        }
      });

      clearBtn.addEventListener("click", () => {
        if (activeNoteContext) {
          updateEntry(activeNoteContext.key, { note: "" }, activeNoteContext);
        }
        closeDialog();
      });

      cancelBtn.addEventListener("click", closeDialog);

      noteDialog = el("dialog", {
        id: "triageNoteDialog",
        className: "report-dialog triage-note-dialog",
        "aria-labelledby": "triageNoteDialogTitle"
      },
        el("div", { className: "triage-note-dialog-shell" },
          el("div", { className: "triage-note-dialog-header" },
            el("div", null, titleEl, subtitleEl),
            el("button", {
              type: "button",
              className: "btn-close",
              "aria-label": "Close",
              onClick: closeDialog
            })
          ),
          el("div", { className: "triage-note-dialog-body" }, textarea),
          el("div", { className: "triage-note-dialog-footer" }, clearBtn, cancelBtn, saveBtn)
        )
      );

      noteDialog.addEventListener("click", event => {
        if (event.target === noteDialog) {
          const rect = noteDialog.getBoundingClientRect();
          const inside = rect.top <= event.clientY && event.clientY <= rect.bottom &&
            rect.left <= event.clientX && event.clientX <= rect.right;
          if (!inside) closeDialog();
        }
      });

      document.body.appendChild(noteDialog);
      return noteDialog;
    }

    function openNoteEditor(key, label, type) {
      const dialog = ensureNoteDialog();
      if (!dialog) {
        return;
      }
      activeNoteContext = { key, label, type };
      const entry = getEntry(key);
      const subtitle = dialog.querySelector("#triageNoteDialogSubtitle");
      const textarea = dialog.querySelector("#triageNoteTextarea");
      if (subtitle) subtitle.textContent = label || key;
      if (textarea) textarea.value = entry.note || "";

      if (typeof dialog.showModal === "function") {
        dialog.showModal();
      } else {
        dialog.setAttribute("open", "open");
      }
      if (textarea) {
        textarea.focus();
      }
    }

    function createInlineControls(key, label, type) {
      const existing = entries.get(key);
      if (existing && label && existing.label !== label) {
        existing.label = label;
        persistEntries();
      }
      const entry = existing || getEntry(key);
      const pill = el("button", {
        type: "button",
        className: "triage-status-pill"
      });
      const noteBtn = el("button", {
        type: "button",
        className: "triage-note-button"
      }, "✎");

      const wrapper = el("span", {
        className: "triage-control not-export",
        dataset: { triageKey: key, triageLabel: label, triageType: type }
      }, pill, noteBtn);

      syncControlElement(wrapper, entry);
      return wrapper;
    }

    function bindDelegatedControlEvents() {
      if (typeof document === "undefined" || document.body.dataset.triageDelegated === "true") {
        return;
      }
      document.body.dataset.triageDelegated = "true";
      document.addEventListener("click", event => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target) {
          return;
        }
        const pill = target.closest(".triage-status-pill");
        if (pill) {
          const wrapper = pill.closest(".triage-control");
          const key = wrapper ? wrapper.dataset.triageKey : "";
          if (!key) return;
          event.preventDefault();
          event.stopPropagation();
          const current = getEntry(key);
          updateEntry(
            key,
            { status: nextTriageStatus(current.status) },
            { label: wrapper.dataset.triageLabel || key, type: wrapper.dataset.triageType || "item" }
          );
          return;
        }

        const noteBtn = target.closest(".triage-note-button");
        if (noteBtn) {
          const wrapper = noteBtn.closest(".triage-control");
          const key = wrapper ? wrapper.dataset.triageKey : "";
          if (!key) return;
          event.preventDefault();
          event.stopPropagation();
          openNoteEditor(key, wrapper.dataset.triageLabel || key, wrapper.dataset.triageType || "item");
        }
      });
    }

    function setEnabled(nextEnabled) {
      enabled = Boolean(nextEnabled);
      try {
        window.localStorage.setItem(CONFIG.TRIAGE_ENABLED_STORAGE_KEY, enabled ? "true" : "false");
      } catch (_err) {
        // Ignore storage write errors
      }
      if (typeof document !== "undefined") {
        document.body.classList.toggle("triage-mode-enabled", enabled);
        const toggle = document.getElementById("settingTriageMode");
        if (toggle) toggle.checked = enabled;
        const panel = document.getElementById("triageActionsPanel");
        if (panel) panel.hidden = !enabled;
      }
      syncSummary();
    }

    function initializeUi() {
      if (typeof document === "undefined") {
        return;
      }
      loadState();
      setEnabled(enabled);
      bindDelegatedControlEvents();

      const toggle = document.getElementById("settingTriageMode");
      if (toggle && toggle.dataset.bound !== "true") {
        toggle.addEventListener("change", () => setEnabled(toggle.checked));
        toggle.dataset.bound = "true";
      }

      const jsonBtn = document.getElementById("exportTriageJsonButton");
      if (jsonBtn && jsonBtn.dataset.bound !== "true") {
        jsonBtn.addEventListener("click", () => {
          downloadFile(
            formatTriageJson(entries, scanModel && scanModel.meta),
            `nmapview-triage-${reportHash}.json`,
            "application/json"
          );
          utils.showClipboardFeedback("Exported triage JSON");
        });
        jsonBtn.dataset.bound = "true";
      }

      const mdBtn = document.getElementById("exportTriageMarkdownButton");
      if (mdBtn && mdBtn.dataset.bound !== "true") {
        mdBtn.addEventListener("click", () => {
          downloadFile(
            formatTriageMarkdown(entries, scanModel && scanModel.meta),
            `nmapview-triage-${reportHash}.md`,
            "text/markdown"
          );
          utils.showClipboardFeedback("Exported triage Markdown");
        });
        mdBtn.dataset.bound = "true";
      }

      const clearBtn = document.getElementById("clearTriageButton");
      if (clearBtn && clearBtn.dataset.bound !== "true") {
        clearBtn.addEventListener("click", () => {
          entries.clear();
          persistEntries();
          syncAllControls();
          syncSummary();
          utils.showClipboardFeedback("Cleared triage statuses and notes");
        });
        clearBtn.dataset.bound = "true";
      }
    }

    return {
      reportHash,
      get enabled() {
        return enabled;
      },
      setEnabled,
      getEntry,
      updateEntry,
      createInlineControls,
      syncAllControls,
      syncSummary,
      initializeUi
    };
  }

  NmapView.triage = {
    computeReportHash,
    nextTriageStatus,
    formatTriageJson,
    formatTriageMarkdown,
    createTriageManager
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
