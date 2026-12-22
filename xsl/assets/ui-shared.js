(function (root) {
  "use strict";

  const NmapView = (root.NmapView = root.NmapView || {});
  const { CONFIG, utils, model: modelApi, tableEngine } = NmapView;
  const { el, clearEl } = utils;

  let activeHighlightRaw = "";
  let activeHighlightRegex = null;
  let hostBodyMaterializer = null;

  function setHostBodyMaterializer(fn) {
    hostBodyMaterializer = typeof fn === "function" ? fn : null;
  }

  function renderSectionHeading(id, title) {
    return el("div", { className: "section-header" },
      el("h2", { id, className: "section-heading" },
        el("span", { className: "section-heading-title" }, title)
      )
    );
  }

  function renderStateBadge(state, isUp, options = {}) {
    if (options && options.isRemediated) {
      return el("span", {
        className: "status-badge status-badge-remediated",
        title: "Host no longer active in retest scan"
      }, "remediated");
    }
    const normalized = String(state || "").trim() || (isUp ? "up" : "down");
    return el("span", {
      className: isUp ? "status-badge status-badge-up" : "status-badge status-badge-down"
    }, normalized);
  }

  function renderDiffBadge(diffOrStatus, options = {}) {
    if (!diffOrStatus) {
      return null;
    }
    const { hostLevel = false, compact = false } = options || {};
    const isObj = typeof diffOrStatus === "object";
    const status = isObj ? diffOrStatus.status : utils.normalizeDiffStatus(diffOrStatus);
    const meta = utils.getDiffStatusMeta(status);
    if (!meta) {
      return null;
    }
    const text = compact
      ? (status === "added" ? "+" : (status === "improved" ? "−" : "~"))
      : (hostLevel ? meta.hostLabel : meta.label);
    const title = isObj && diffOrStatus.summary
      ? `${meta.label}: ${diffOrStatus.summary}`
      : meta.label;
    return el("span", {
      className: `diff-badge ${meta.statusClass}${compact ? " is-compact" : ""}`,
      title
    }, text);
  }

  function renderDiffCallout(diffObj, options = {}) {
    if (!diffObj) {
      return null;
    }
    const { hostLevel = false } = options || {};
    const hasComparison = Boolean(diffObj.before || diffObj.after);
    return el("div", { className: `diff-callout ${diffObj.statusClass || ""}` },
      el("div", { className: "diff-callout-header" },
        renderDiffBadge(diffObj, { hostLevel }),
        diffObj.summary ? el("span", { className: "diff-callout-summary" }, diffObj.summary) : null
      ),
      hasComparison
        ? el("div", { className: "diff-before-after" },
          diffObj.before
            ? el("span", { className: "diff-val diff-val-before", title: "Baseline" }, diffObj.before)
            : null,
          diffObj.before && diffObj.after
            ? el("span", { className: "diff-val-arrow", "aria-hidden": "true" }, "→")
            : null,
          diffObj.after
            ? el("span", { className: "diff-val diff-val-after", title: "Current" }, diffObj.after)
            : null
        )
        : null
    );
  }

  function renderProtocolBadge(protocol) {
    const normalized = String(protocol || "").trim().toLowerCase();
    const variant = normalized === "udp" ? "proto-badge-udp" : "proto-badge-tcp";
    return el("span", { className: `proto-badge ${variant}` }, normalized || "tcp");
  }

  function renderEmptyState(message) {
    return el("p", { className: "text-muted fst-italic mb-3" }, message);
  }

  function renderHttpDetailRow(label, value) {
    const normalized = String(value || "").trim();
    if (!normalized) {
      return null;
    }
    return el("div", { className: "service-inventory-http-row" },
      el("span", { className: "service-inventory-http-label" }, `${label}:`),
      el("span", { className: "service-inventory-http-value" }, normalized)
    );
  }

  function renderScriptFindingBadges(scriptRecord) {
    const badges = [];
    if (!scriptRecord) {
      return badges;
    }

    const validFrom = scriptRecord.validFrom || (scriptRecord.cert && scriptRecord.cert.validFrom) || "";
    const validTo = scriptRecord.validTo || (scriptRecord.cert && scriptRecord.cert.validTo) || "";
    const selfSigned = Boolean(
      scriptRecord.selfSigned || (scriptRecord.id === "ssl-cert" && scriptRecord.cert && modelApi.isCertSelfSigned(scriptRecord.cert))
    );

    if (scriptRecord.id === "ssl-cert" && validTo) {
      const status = utils.evaluateCertificateStatus(validFrom, validTo);
      if (status) {
        badges.push(el("span", {
          className: `certificate-expiry-badge ${status.statusClass}`,
          title: status.title
        }, status.text));
      }
    }
    if (scriptRecord.id === "ssl-cert" && selfSigned) {
      badges.push(el("span", {
        className: "certificate-expiry-badge is-self-signed",
        title: "Certificate subject and issuer match"
      }, "Self-signed"));
    }

    utils.evaluateSmbScriptFindings(scriptRecord.id, scriptRecord.output).forEach(finding => {
      badges.push(el("span", {
        className: `certificate-expiry-badge ${finding.statusClass}`,
        title: finding.title
      }, finding.text));
    });

    if (scriptRecord.diff) {
      const diffBadge = renderDiffBadge(scriptRecord.diff);
      if (diffBadge) {
        badges.push(diffBadge);
      }
    }

    return badges;
  }

  function renderDetailsDisclosure(options) {
    const {
      extraInfoRecords = [],
      httpDetails = [],
      vulnersRecords = [],
      scripts = [],
      hostLabel = ""
    } = options || {};

    const diffScripts = scripts.filter(s => s && s.isDiffScript && s.diff);
    const regularScripts = scripts.filter(s => !(s && s.isDiffScript && s.diff));
    const hiddenScriptCount = regularScripts.length;
    const hiddenDetailCount = extraInfoRecords.length + httpDetails.length + vulnersRecords.length + scripts.length;
    if (hiddenDetailCount === 0) {
      return null;
    }

    const otherDetailCount = extraInfoRecords.length + httpDetails.length + vulnersRecords.length;
    let summaryText;
    if (diffScripts.length > 0 && hiddenScriptCount === 0 && otherDetailCount === 0) {
      summaryText = "Show Diff";
    } else if (diffScripts.length > 0) {
      const extraCount = hiddenScriptCount + otherDetailCount;
      summaryText = `Show Diff & Details (+${extraCount})`;
    } else if (hiddenScriptCount > 0 && otherDetailCount > 0) {
      summaryText = `Show Details (${hiddenScriptCount} script${hiddenScriptCount === 1 ? "" : "s"}, +${otherDetailCount})`;
    } else if (hiddenScriptCount > 0) {
      summaryText = `Show Details (${hiddenScriptCount} script${hiddenScriptCount === 1 ? "" : "s"})`;
    } else {
      summaryText = `Show Details (${hiddenDetailCount})`;
    }

    const bodyChildren = [];

    if (diffScripts.length > 0) {
      diffScripts.forEach(s => {
        const callout = renderDiffCallout(s.diff);
        if (callout) {
          bodyChildren.push(callout);
        }
      });
    }

    if (extraInfoRecords.length > 0) {
      bodyChildren.push(
        el("div", { className: "service-inventory-extra-info-details" },
          extraInfoRecords.map(record =>
            el("div", { className: "service-inventory-extra-info-block" },
              record.portLabel
                ? el("div", { className: "service-inventory-extra-info-port-label" }, `Extra Info (${record.portLabel})`)
                : null,
              el("div", { className: "service-inventory-extra-info-value" }, record.value)
            )
          )
        )
      );
    }

    if (httpDetails.length > 0) {
      const blocks = httpDetails.map(httpRecord =>
        el("div", { className: "http-details-block service-inventory-http-block" },
          httpRecord.portLabel
            ? el("div", { className: "service-inventory-http-port-label" }, `HTTP (${httpRecord.portLabel})`)
            : null,
          renderHttpDetailRow("Title", httpRecord.title),
          renderHttpDetailRow("Server", httpRecord.server),
          renderHttpDetailRow("Location", httpRecord.location),
          renderHttpDetailRow("Stack", httpRecord.stack),
          renderHttpDetailRow("Powered-By", httpRecord.poweredBy)
        )
      );
      bodyChildren.push(
        httpDetails.length > 1
          ? el("div", { className: "service-inventory-http-details" }, blocks)
          : blocks[0]
      );
    }

    if (vulnersRecords.length > 0) {
      const flattened = vulnersRecords.flatMap(record =>
        record.entries.map(entry => ({
          ...entry,
          portLabel: record.portLabel || ""
        }))
      );
      const totalFindings = flattened.length;
      const topFinding = flattened[0];
      const summaryLabel = topFinding
        ? `Vulners: ${totalFindings} finding${totalFindings === 1 ? "" : "s"}, top CVSS ${topFinding.scoreText}`
        : `Vulners: ${totalFindings} finding${totalFindings === 1 ? "" : "s"}`;

      const listItems = flattened.slice(0, CONFIG.VULNERS_COMPACT_LIMIT).map(entry =>
        el("div", { className: "service-inventory-vulners-item" },
          el("strong", null, `CVSS ${entry.scoreText}`),
          el("a", {
            href: entry.href,
            target: "_blank",
            rel: "noopener noreferrer"
          }, entry.portLabel ? `${entry.id} (${entry.portLabel})` : entry.id)
        )
      );

      if (totalFindings > CONFIG.VULNERS_COMPACT_LIMIT) {
        listItems.push(
          el("div", { className: "service-inventory-vulners-more" }, `Showing top ${CONFIG.VULNERS_COMPACT_LIMIT} of ${totalFindings} findings`)
        );
      }

      bodyChildren.push(
        el("div", { className: "service-inventory-vulners" },
          el("div", { className: "service-inventory-vulners-summary" }, summaryLabel),
          el("div", { className: "service-inventory-vulners-list" }, listItems)
        )
      );
    }

    if (regularScripts.length > 0) {
      const scriptItems = regularScripts.map(scriptRecord => {
        const labelText = scriptRecord.portLabel
          ? `${scriptRecord.id} (${hostLabel} | ${scriptRecord.portLabel})`
          : `${scriptRecord.id} (${hostLabel})`;

        const badges = renderScriptFindingBadges(scriptRecord);

        return el("details", { className: "service-inventory-script-item-details" },
          el("summary", { className: "service-inventory-script-item-summary" }, labelText, ...badges),
          el("pre", { className: "service-inventory-script-output" }, scriptRecord.formattedOutput)
        );
      });

      bodyChildren.push(
        el("div", { className: "service-inventory-script-list service-inventory-script-group-body" }, scriptItems)
      );
    }

    return el("details", { className: "service-inventory-script-group-details" },
      el("summary", { className: "service-inventory-script-group-summary" }, summaryText),
      el("div", { className: "service-inventory-script-group-body" }, bodyChildren)
    );
  }

  function bindToggleAllController(options) {
    const {
      buttonId,
      containerId,
      itemSelector,
      expandTitle,
      collapseTitle,
      onBeforeOpenAll = null
    } = options;

    const toggle = document.getElementById(buttonId);
    const container = document.getElementById(containerId);
    if (!toggle || !container) {
      return null;
    }

    function getVisibleItems() {
      return Array.from(container.querySelectorAll(itemSelector)).filter(item => !item.hidden);
    }

    function syncLabel() {
      const items = getVisibleItems();
      toggle.hidden = items.length === 0;
      if (items.length === 0) {
        return;
      }
      const allOpen = items.every(item => item.open);
      toggle.setAttribute("aria-expanded", allOpen ? "true" : "false");
      toggle.setAttribute("title", allOpen ? collapseTitle : expandTitle);
    }

    if (toggle.dataset.toggleAllInitialized !== "true") {
      toggle.addEventListener("click", () => {
        const items = getVisibleItems();
        if (items.length === 0) {
          return;
        }
        const shouldOpen = !items.every(item => item.open);
        if (shouldOpen && typeof onBeforeOpenAll === "function") {
          onBeforeOpenAll(items);
        }
        items.forEach(item => {
          item.open = shouldOpen;
        });
        syncLabel();
      });
      toggle.dataset.toggleAllInitialized = "true";
    }

    container._toggleAllConfig = { itemSelector, syncLabel };
    if (container.dataset.toggleAllCaptureBound !== "true") {
      container.addEventListener("toggle", event => {
        const cfg = container._toggleAllConfig;
        if (cfg && event.target instanceof Element && event.target.matches(cfg.itemSelector)) {
          cfg.syncLabel();
        }
      }, true);
      container.dataset.toggleAllCaptureBound = "true";
    }

    syncLabel();
    return { syncLabel };
  }

  function getCellExportText(cell) {
    if (!cell) {
      return "";
    }
    if (cell.dataset && cell.dataset.export !== undefined) {
      return String(cell.dataset.export).trim();
    }
    if (cell.querySelector && cell.querySelector(".not-export")) {
      const clone = cell.cloneNode(true);
      clone.querySelectorAll(".not-export").forEach(node => node.remove());
      return String(clone.textContent || "").replace(/\s+/g, " ").trim();
    }
    return String(cell.textContent || "").replace(/\r?\n/g, " ").trim();
  }

  function isRowInExportScope(rowOrData, scopeController) {
    if (!rowOrData || !scopeController) {
      return true;
    }
    const rawAddr = (typeof Element !== "undefined" && rowOrData instanceof Element)
      ? (rowOrData.dataset ? rowOrData.dataset.address : rowOrData.getAttribute("data-address"))
      : (rowOrData.address || "");
    const address = utils.normalizeHostAddress(rawAddr);
    return !address || scopeController.isInScope(address);
  }

  function getScopedDataTableEntries(api, scopeController) {
    if (!api || typeof api.getAppliedIndexes !== "function") {
      return [];
    }
    const indexes = api.getAppliedIndexes();
    const entries = [];
    for (let i = 0; i < indexes.length; i += 1) {
      const idx = indexes[i];
      const data = api.getRowData(idx);
      const node = api.getRowNode(idx);
      if (isRowInExportScope(node || data, scopeController)) {
        entries.push({ index: idx, data, node });
      }
    }
    return entries;
  }

  function getEntryCellExportText(api, entry, columnIndex) {
    if (api && typeof api.getCellExportText === "function") {
      return api.getCellExportText(entry.index, columnIndex);
    }
    if (entry.data && typeof entry.data.getExportValue === "function") {
      return String(entry.data.getExportValue(columnIndex) || "").trim();
    }
    return "";
  }

  function extractVisibleTableMatrix(api, scopeController) {
    if (!api) {
      return { header: [], body: [] };
    }
    const normalizeCell = value => String(value || "").replace(/\r?\n/g, " ").trim();
    const headerIndexes = api.getExportColumnIndexes();
    const header = api.getExportHeaders().map(normalizeCell);
    const body = getScopedDataTableEntries(api, scopeController).map(entry =>
      headerIndexes.map(columnIndex => normalizeCell(getEntryCellExportText(api, entry, columnIndex)))
    );
    return { header, body };
  }

  function buildDataTableCsvExportAction(exportName, scopeController) {
    return function (api) {
      const { header, body } = extractVisibleTableMatrix(api, scopeController);
      const csv = `\uFEFF${tableEngine.formatCsvString(header, body, { delimiter: ",", quote: '"' })}`;
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      tableEngine.triggerBlobDownload(blob, `${exportName}.csv`);
      utils.showClipboardFeedback(`Exported ${body.length} row${body.length === 1 ? "" : "s"} as CSV`);
    };
  }

  function buildDataTableXlsxExportAction(exportName, scopeController) {
    return function (api) {
      const { header, body } = extractVisibleTableMatrix(api, scopeController);
      const bytes = tableEngine.buildXlsxBytes(header, body, exportName);
      const blob = new Blob([bytes], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      });
      tableEngine.triggerBlobDownload(blob, `${exportName}.xlsx`);
      utils.showClipboardFeedback(`Exported ${body.length} row${body.length === 1 ? "" : "s"} as Excel`);
    };
  }

  function buildDataTableJsonExportAction(exportName, scopeController) {
    return function (api) {
      const { header, body } = extractVisibleTableMatrix(api, scopeController);
      const data = body.map(row => {
        const obj = Object.create(null);
        header.forEach((colName, i) => {
          obj[colName] = row[i] !== undefined ? row[i] : "";
        });
        return obj;
      });

      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
      tableEngine.triggerBlobDownload(blob, `${exportName}.json`);
      utils.showClipboardFeedback(`Exported ${data.length} row${data.length === 1 ? "" : "s"} as JSON`);
    };
  }

  function escapeMarkdownTableCell(value) {
    return String(value === undefined || value === null ? "" : value)
      .replace(/\r?\n/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/\|/g, "\\|")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function formatMarkdownTable(headers, rows) {
    const cleanHeaders = Array.isArray(headers) ? headers.map(escapeMarkdownTableCell) : [];
    const cleanRows = Array.isArray(rows)
      ? rows.map(row => (Array.isArray(row) ? row.map(escapeMarkdownTableCell) : []))
      : [];
    if (cleanHeaders.length === 0 || cleanRows.length === 0) {
      return "";
    }
    const lines = [
      `| ${cleanHeaders.join(" | ")} |`,
      `| ${cleanHeaders.map(() => "---").join(" | ")} |`
    ];
    cleanRows.forEach(row => {
      const padded = cleanHeaders.map((_, idx) => row[idx] || "");
      lines.push(`| ${padded.join(" | ")} |`);
    });
    return lines.join("\n");
  }

  async function copyVisibleDataTableRows(dt, scopeController, rowLabel = "row") {
    const { header, body } = extractVisibleTableMatrix(dt, scopeController);
    if (body.length === 0) {
      await utils.copyTextWithFeedback("", "", "Nothing to copy");
      return;
    }
    const lines = [];
    if (header.length > 0) {
      lines.push(header.join("\t"));
    }
    body.forEach(row => lines.push(row.join("\t")));

    await utils.copyTextWithFeedback(
      lines.join("\n"),
      `Copied ${body.length} ${rowLabel}${body.length === 1 ? "" : "s"}`,
      "Nothing to copy"
    );
  }

  async function copyVisibleDataTableMarkdown(dt, scopeController, rowLabel = "row") {
    const { header, body } = extractVisibleTableMatrix(dt, scopeController);
    const markdown = formatMarkdownTable(header, body);
    await utils.copyTextWithFeedback(
      markdown,
      `Copied ${body.length} ${rowLabel}${body.length === 1 ? "" : "s"} as Markdown`,
      "Nothing to copy"
    );
  }

  function createUniqueCopyButton(options, scopeController) {
    const {
      text,
      extract,
      sort = utils.compareNatural,
      separator = "\n",
      formatCount,
      emptyMessage = "Nothing to copy",
      dividerBefore = false,
      dividerAfter = false
    } = options;

    return {
      text,
      dividerBefore,
      dividerAfter,
      action: async function (api) {
        const values = [];
        getScopedDataTableEntries(api, scopeController).forEach(entry => {
          const extracted = extract(entry.node || entry.data, entry.data);
          if (Array.isArray(extracted)) {
            extracted.forEach(val => {
              if (val) values.push(val);
            });
          } else if (extracted) {
            values.push(extracted);
          }
        });

        const unique = [...new Set(values)];
        if (sort) {
          unique.sort(sort);
        }

        await utils.copyTextWithFeedback(
          unique.join(separator),
          formatCount(unique.length),
          emptyMessage
        );
      }
    };
  }

  function buildCopyCollectionItems(specs, scopeController) {
    return (specs || []).map(spec => {
      if (Array.isArray(spec.buttons)) {
        return {
          text: spec.text,
          dividerBefore: Boolean(spec.dividerBefore),
          dividerAfter: Boolean(spec.dividerAfter),
          submenu: buildCopyCollectionItems(spec.buttons, scopeController)
        };
      }
      if (typeof spec.action === "function") {
        return spec;
      }
      return createUniqueCopyButton(spec, scopeController);
    });
  }

  function sanitizeCopyValue(value) {
    const trimmed = String(value || "").replace(/[\r\n]+/g, " ").trim();
    return trimmed && trimmed.toLowerCase() !== "n/a" ? trimmed : "";
  }

  function buildServiceTargetCopySpecs(extractEntry) {
    const readEntry = (row, data) => {
      const raw = extractEntry(row, data) || {};
      const address = sanitizeCopyValue(utils.normalizeHostAddress(raw.address));
      const hostname = sanitizeCopyValue(raw.hostname);
      const ports = Array.isArray(raw.ports) ? raw.ports.filter(p => p && p.port) : [];
      const cpes = Array.isArray(raw.cpes) ? raw.cpes.map(sanitizeCopyValue).filter(Boolean) : [];
      return { address, hostname, ports, cpes };
    };

    return [
      {
        text: "IPs",
        extract: (row, data) => readEntry(row, data).address,
        sort: utils.compareIpAddresses,
        formatCount: n => `Copied ${n} IP${n === 1 ? "" : "s"}`
      },
      {
        text: "Hostnames",
        extract: (row, data) => readEntry(row, data).hostname,
        sort: utils.compareNatural,
        emptyMessage: "No hostnames to copy",
        formatCount: n => `Copied ${n} hostname${n === 1 ? "" : "s"}`
      },
      {
        text: "Ports",
        extract: (row, data) => readEntry(row, data).ports.map(p => p.port),
        sort: (a, b) => (Number(a) - Number(b)) || utils.compareNatural(a, b),
        separator: ",",
        formatCount: n => `Copied ${n} port${n === 1 ? "" : "s"}`
      },
      {
        text: "CPEs",
        extract: (row, data) => readEntry(row, data).cpes,
        sort: utils.compareNatural,
        emptyMessage: "No CPEs to copy",
        formatCount: n => `Copied ${n} CPE${n === 1 ? "" : "s"}`
      },
      {
        text: "Targets",
        dividerBefore: true,
        buttons: [
          {
            text: "IP:Port",
            extract: (row, data) => {
              const { address, ports } = readEntry(row, data);
              if (!address) return [];
              return ports.map(p => utils.formatHostPort(address, p.port)).filter(Boolean);
            },
            sort: null,
            formatCount: n => `Copied ${n} IP:Port target${n === 1 ? "" : "s"}`
          },
          {
            text: "Host:Port (prefer hostname)",
            dividerAfter: true,
            extract: (row, data) => {
              const { address, hostname, ports } = readEntry(row, data);
              const targetHost = hostname || address;
              if (!targetHost) return [];
              return ports.map(p => utils.formatHostPort(targetHost, p.port)).filter(Boolean);
            },
            sort: null,
            formatCount: n => `Copied ${n} Host:Port target${n === 1 ? "" : "s"}`
          },
          {
            text: "URLs (IP)",
            extract: (row, data) => {
              const { address, ports } = readEntry(row, data);
              if (!address) return [];
              return ports.map(p => utils.buildEndpointUrl(address, p.port, p.serviceName, p.isTls)).filter(Boolean);
            },
            sort: null,
            formatCount: n => `Copied ${n} IP URL${n === 1 ? "" : "s"}`
          },
          {
            text: "URLs (SNI / hostname)",
            extract: (row, data) => {
              const { address, hostname, ports } = readEntry(row, data);
              const targetHost = hostname || address;
              if (!targetHost) return [];
              return ports.map(p => utils.buildEndpointUrl(targetHost, p.port, p.serviceName, p.isTls)).filter(Boolean);
            },
            sort: null,
            formatCount: n => `Copied ${n} SNI URL${n === 1 ? "" : "s"}`
          }
        ]
      }
    ];
  }

  function buildStandardExportButtons(exportName, copySubButtons, scopeController) {
    const buttons = [
      {
        kind: "colvis",
        text: "Columns"
      }
    ];

    if (Array.isArray(copySubButtons) && copySubButtons.length > 0) {
      buttons.push({
        kind: "menu",
        text: "Copy",
        items: [
          {
            text: "All (TSV)",
            action: async api => copyVisibleDataTableRows(api, scopeController)
          },
          {
            text: "Markdown",
            dividerAfter: true,
            action: async api => copyVisibleDataTableMarkdown(api, scopeController)
          },
          ...buildCopyCollectionItems(copySubButtons, scopeController)
        ]
      });
    }

    buttons.push(
      {
        text: "CSV",
        action: buildDataTableCsvExportAction(exportName, scopeController)
      },
      {
        text: "Excel",
        action: buildDataTableXlsxExportAction(exportName, scopeController)
      },
      {
        text: "JSON",
        action: buildDataTableJsonExportAction(exportName, scopeController)
      }
    );

    return buttons;
  }

  function getDataTableHeaderOffset() {
    const navbar = document.getElementById("mainNavbar");
    return navbar ? Math.ceil(navbar.getBoundingClientRect().height) : 0;
  }

  function syncDataTableFixedHeaders() {
    if (tableEngine && typeof tableEngine.syncAllStickyHeaders === "function") {
      tableEngine.syncAllStickyHeaders();
    }
  }

  function syncDataTableSearchInputState(table, wrapper) {
    if (!table || !wrapper) {
      return;
    }
    const searchInput = table.searchInputEl || wrapper.querySelector(".dt-search input");
    if (!searchInput) {
      return;
    }
    const hasActiveSearch = String(table.getSearch() || "").trim() !== "";
    searchInput.classList.toggle("datatable-filter-active", hasActiveSearch);
  }

  function resolveResetScrollTarget(table, selector) {
    const mappedId = CONFIG.TABLE_SECTION_IDS[selector];
    if (mappedId) {
      const elById = document.getElementById(mappedId);
      if (elById) {
        return elById;
      }
    }
    return table ? table.tableEl : null;
  }

  function initializeDataTableResetButton(table, wrapper, selector) {
    if (!table || !wrapper) {
      return;
    }
    const resetContainer = table.footerEndEl || wrapper.querySelector(".datatable-footer-end");
    if (!resetContainer || resetContainer.querySelector(".datatable-reset-button")) {
      return;
    }

    const resetButton = el("button", {
      type: "button",
      className: "btn btn-outline-secondary btn-sm datatable-reset-button",
      "aria-label": "Reset table filters and sort order"
    }, "Reset");

    resetButton.addEventListener("click", () => {
      const searchInput = table.searchInputEl || wrapper.querySelector(".dt-search input");
      if (searchInput) {
        searchInput.value = "";
        searchInput.classList.remove("datatable-filter-active");
      }

      wrapper.querySelectorAll(".datatable-inline-filter .form-select").forEach(selectEl => {
        selectEl.value = "";
        selectEl.classList.remove("datatable-filter-active");
      });

      table.resetView();

      if (selector === "#service-inventory") {
        const tbody = document.getElementById("serviceInventoryTableBody");
        if (tbody) {
          tbody.querySelectorAll("details[open]").forEach(details => {
            details.open = false;
          });
        }
      }

      const target = resolveResetScrollTarget(table, selector);
      if (target) {
        window.requestAnimationFrame(() => {
          window.scrollTo({
            top: getReportScrollTop(target),
            behavior: "smooth"
          });
        });
      }
    });

    resetContainer.appendChild(resetButton);
  }

  function populateServiceDropdownOptions(select, serviceEntries, currentSelection) {
    clearEl(select);
    select.appendChild(el("option", { value: "" }, "All services"));
    serviceEntries.forEach(([service, count]) => {
      select.appendChild(el("option", { value: service }, `${service} (${count})`));
    });
    const valid = serviceEntries.some(([service]) => service === currentSelection);
    select.value = valid ? currentSelection : "";
    return select.value;
  }

  function initializeServiceDropdownFilter(table, tableElement, options = {}) {
    if (!table || !tableElement) {
      return;
    }
    const tableLabel = options.tableLabel || "Services";
    const wrapper = table.wrapperEl;
    if (!wrapper) {
      return;
    }

    const headers = Array.from(tableElement.querySelectorAll("thead th")).map(h => (h.textContent || "").trim());
    const serviceCol = headers.indexOf("Service");
    const productCol = headers.indexOf("Product");
    const versionCol = headers.indexOf("Version");
    if (serviceCol === -1 || productCol === -1 || versionCol === -1) {
      return;
    }

    const searchContainer = table.searchContainerEl || wrapper.querySelector(".dt-search");
    if (!searchContainer) {
      return;
    }

    const filterId = `${tableElement.id || "table-services"}-service-filter`;
    const defaultOrder = CONFIG.TABLE_DEFAULT_ORDERS["#table-services"] || [[0, "desc"]];
    let activeServiceFilter = "";
    let lastUnfilteredOrder = defaultOrder.map(([col, dir]) => [Number(col), dir]);

    const select = el("select", {
      className: "form-select form-select-sm",
      id: filterId,
      "aria-label": `Filter ${tableLabel} by service name`
    });

    const container = el("div", { className: "datatable-inline-filter" },
      el("label", { className: "datatable-inline-filter-label", for: filterId }, "Service"),
      select
    );

    searchContainer.appendChild(container);

    function applyFilter(service, shouldDraw = true) {
      activeServiceFilter = service || "";
      select.classList.toggle("datatable-filter-active", activeServiceFilter !== "");

      if (activeServiceFilter) {
        table.setColumnFilter(serviceCol, new RegExp(`^${utils.escapeRegex(activeServiceFilter)}$`, "i"), false);
        table.setOrder([[productCol, "asc"], [versionCol, "asc"]], shouldDraw);
        return;
      }

      table.setColumnFilter(serviceCol, null, false);
      table.setOrder(lastUnfilteredOrder, shouldDraw);
    }

    function refreshFromRows(serviceNames) {
      const counts = new Map();
      serviceNames
        .map(v => String(v || "").trim())
        .filter(modelApi.isSignificantServiceDisplay)
        .forEach(svc => counts.set(svc, (counts.get(svc) || 0) + 1));

      const entries = Array.from(counts.entries())
        .sort((a, b) => (b[1] - a[1]) || utils.compareNatural(a[0], b[0]));

      container.hidden = entries.length === 0;
      const nextSelection = populateServiceDropdownOptions(select, entries, activeServiceFilter);
      if (nextSelection !== activeServiceFilter) {
        applyFilter(nextSelection, false);
      }
    }

    refreshFromRows(table.getColumnData(serviceCol));

    table.on("order", () => {
      if (activeServiceFilter) {
        return;
      }
      const currentOrder = table.getOrder();
      if (Array.isArray(currentOrder)) {
        lastUnfilteredOrder = currentOrder.map(([col, dir]) => [Number(col), dir]);
      }
    });

    select.addEventListener("change", event => applyFilter(event.target.value));
    tableElement._resetServiceFilterState = () => {
      activeServiceFilter = "";
      lastUnfilteredOrder = defaultOrder.map(([col, dir]) => [Number(col), dir]);
      select.value = "";
      select.classList.remove("datatable-filter-active");
    };
    tableElement._refreshServiceFilter = analytics => {
      const names = (analytics && Array.isArray(analytics.scopedOpenPorts) ? analytics.scopedOpenPorts : [])
        .map(p => p.service.displayName);
      refreshFromRows(names);
    };
  }

  function refreshServiceDropdownFilter(analytics) {
    const tableElement = document.getElementById("table-services");
    if (tableElement && typeof tableElement._refreshServiceFilter === "function") {
      tableElement._refreshServiceFilter(analytics);
    }
  }

  function initializeServicesDiffFilter(table, tableElement, records) {
    const hasDiffRows = Array.isArray(records) && records.some(rec => rec && rec.diffStatus);
    if (!hasDiffRows || !table || !tableElement) {
      return;
    }
    const wrapper = table.wrapperEl;
    const searchContainer = table.searchContainerEl || (wrapper && wrapper.querySelector(".dt-search"));
    if (!searchContainer) {
      return;
    }

    const filterId = `${tableElement.id || "table-services"}-diff-filter`;
    const select = el("select", {
      className: "form-select form-select-sm",
      id: filterId,
      "aria-label": "Filter Services by diff status"
    });
    const container = el("div", { className: "datatable-inline-filter datatable-diff-filter" },
      el("label", { className: "datatable-inline-filter-label", for: filterId }, "Diff"),
      select
    );
    searchContainer.appendChild(container);

    let activeDiffFilter = "";
    tableElement._activeDiffFilter = "";

    function populateOptions(counts, selected) {
      clearEl(select);
      const total = (counts.added || 0) + (counts.improved || 0) + (counts.changed || 0);
      const defs = [
        ["", `All deltas (${total})`],
        ["added", `Added (${counts.added || 0})`],
        ["improved", `Improved (${counts.improved || 0})`],
        ["changed", `Changed (${counts.changed || 0})`]
      ];
      defs.forEach(([val, label]) => {
        if (val !== "" && (counts[val] || 0) === 0 && val !== selected) {
          return;
        }
        select.appendChild(el("option", { value: val }, label));
      });
      select.value = defs.some(([v]) => v === selected) ? selected : "";
      return select.value;
    }

    function applyDiffFilter(status, shouldDraw = true) {
      const normalized = utils.normalizeDiffStatus(status);
      activeDiffFilter = normalized;
      tableElement._activeDiffFilter = normalized;
      select.value = normalized;
      select.classList.toggle("datatable-filter-active", normalized !== "");
      if (shouldDraw) {
        table.draw();
      }
    }

    function countFromList(list) {
      const counts = { added: 0, improved: 0, changed: 0 };
      (Array.isArray(list) ? list : []).forEach(item => {
        const st = item && (item.diffStatus || (item.diff && item.diff.status));
        if (st && counts[st] !== undefined) {
          counts[st] += 1;
        }
      });
      return counts;
    }

    populateOptions(countFromList(records), "");

    select.addEventListener("change", event => applyDiffFilter(event.target.value, true));
    tableElement._setDiffFilter = (status, shouldDraw = true) => applyDiffFilter(status, shouldDraw);
    tableElement._resetDiffFilterState = () => applyDiffFilter("", false);
    tableElement._refreshDiffFilter = analytics => {
      const ports = analytics && Array.isArray(analytics.scopedOpenPorts) ? analytics.scopedOpenPorts : [];
      const next = populateOptions(countFromList(ports), activeDiffFilter);
      if (next !== activeDiffFilter) {
        applyDiffFilter(next, false);
      }
    };
  }

  function refreshServicesDiffFilter(analytics) {
    const tableElement = document.getElementById("table-services");
    if (tableElement && typeof tableElement._refreshDiffFilter === "function") {
      tableElement._refreshDiffFilter(analytics);
    }
  }

  function setServicesDiffFilter(status) {
    const tableElement = document.getElementById("table-services");
    if (tableElement && typeof tableElement._setDiffFilter === "function") {
      tableElement._setDiffFilter(status, true);
    }
    scrollToReportTarget("#openservices");
  }

  function initializeDataTable(selector, scopeController, extraOptions = {}) {
    const tableElement = document.querySelector(selector);
    if (!tableElement || !tableEngine) {
      return null;
    }

    const isDataBacked = Array.isArray(extraOptions.data) && Array.isArray(extraOptions.columns);
    const readRowProp = (rowOrData, rowData, prop) => {
      if (rowData && rowData[prop] !== undefined) {
        return String(rowData[prop] || "").trim();
      }
      if (rowOrData && rowOrData.dataset && rowOrData.dataset[prop] !== undefined) {
        return String(rowOrData.dataset[prop] || "").trim();
      }
      return "";
    };

    const exportName = CONFIG.TABLE_EXPORT_NAMES[selector] || "nmapview-table-export";
    const defaultOrder = CONFIG.TABLE_DEFAULT_ORDERS[selector]
      ? CONFIG.TABLE_DEFAULT_ORDERS[selector].map(([col, dir]) => [Number(col), dir])
      : [[0, "desc"]];

    let buttons = [];
    if (selector === "#table-services") {
      buttons = buildStandardExportButtons(
        exportName,
        buildServiceTargetCopySpecs((row, data) => {
          const port = readRowProp(row, data, "portid");
          const serviceName = (data && data.serviceName) || readRowProp(row, data, "service");
          const isTls = data && data.isTls !== undefined
            ? Boolean(data.isTls)
            : readRowProp(row, data, "tls") === "true";
          const cpes = data && Array.isArray(data.cpes)
            ? data.cpes
            : readRowProp(row, data, "cpes").split("\n").map(c => c.trim()).filter(Boolean);
          return {
            address: readRowProp(row, data, "address"),
            hostname: readRowProp(row, data, "hostname"),
            ports: port ? [{ port, serviceName, isTls }] : [],
            cpes
          };
        }),
        scopeController
      );
    } else if (selector === "#table-overview") {
      buttons = buildStandardExportButtons(exportName, [
        {
          text: "IPs",
          extract: (row, data) => {
            if (data && Array.isArray(data.addresses) && data.addresses.length > 0) {
              return data.addresses.map(a => sanitizeCopyValue(utils.normalizeHostAddress(a))).filter(Boolean);
            }
            const rawMulti = readRowProp(row, data, "addresses");
            if (rawMulti) {
              return rawMulti.split(",").map(a => sanitizeCopyValue(utils.normalizeHostAddress(a))).filter(Boolean);
            }
            return sanitizeCopyValue(utils.normalizeHostAddress(readRowProp(row, data, "address")));
          },
          sort: utils.compareIpAddresses,
          formatCount: n => `Copied ${n} IP${n === 1 ? "" : "s"}`
        },
        {
          text: "Hostnames",
          extract: (row, data) => {
            if (data && Array.isArray(data.hostnames) && data.hostnames.length > 0) {
              return data.hostnames.map(sanitizeCopyValue).filter(Boolean);
            }
            return sanitizeCopyValue(readRowProp(row, data, "hostname"));
          },
          sort: utils.compareNatural,
          emptyMessage: "No hostnames to copy",
          formatCount: n => `Copied ${n} hostname${n === 1 ? "" : "s"}`
        }
      ], scopeController);
    }

    const headerNodes = Array.from(tableElement.querySelectorAll("thead th"));
    const headers = headerNodes.map(header => (header.textContent || "").trim());
    const numericColumns = [];
    const nonSearchableColumns = [];

    CONFIG.NUMERIC_COLUMN_HEADERS.forEach(name => {
      const idx = headers.indexOf(name);
      if (idx !== -1) {
        numericColumns.push(idx);
      }
    });

    if (selector === "#service-inventory") {
      const detailsIdx = headers.indexOf("Services");
      if (detailsIdx !== -1) {
        numericColumns.push(detailsIdx);
      }
    }

    if (selector === "#table-overview") {
      const scopeIdx = headerNodes.findIndex(header => header.classList.contains("host-scope-column"));
      if (scopeIdx !== -1) {
        numericColumns.push(scopeIdx);
        nonSearchableColumns.push(scopeIdx);
      }
    }

    const tableConfig = {
      lengthMenu: [10, 25, 50, 100, -1],
      pageLength: 10,
      order: defaultOrder,
      numericColumns,
      nonSearchableColumns,
      buttons,
      enableStickyHeader: true,
      fixedHeaderOffset: getDataTableHeaderOffset,
      onReset: () => {
        if (typeof tableElement._resetServiceFilterState === "function") {
          tableElement._resetServiceFilterState();
        }
        if (typeof tableElement._resetDiffFilterState === "function") {
          tableElement._resetDiffFilterState();
        }
      }
    };

    if (selector === "#table-services" && scopeController) {
      tableConfig.rowFilter = (rowData, rowNode) => {
        const rawAddr = (rowData && rowData.address) || (rowNode && rowNode.dataset && rowNode.dataset.address) || "";
        const address = utils.normalizeHostAddress(rawAddr);
        if (address && !scopeController.isInScope(address)) {
          return false;
        }
        const activeDiff = tableElement._activeDiffFilter || "";
        if (activeDiff) {
          const rowDiff = (rowData && rowData.diffStatus) || (rowNode && rowNode.dataset && rowNode.dataset.diffStatus) || "";
          if (rowDiff !== activeDiff) {
            return false;
          }
        }
        return true;
      };
    }

    if (isDataBacked) {
      tableConfig.data = extraOptions.data;
      tableConfig.columns = extraOptions.columns;
      if (typeof extraOptions.createdRow === "function") {
        tableConfig.createdRow = extraOptions.createdRow;
      }
    }

    const table = tableEngine.createTable(tableElement, tableConfig);
    if (!table) {
      return null;
    }

    table.on("draw", () => {
      if (activeHighlightRegex) {
        applyHighlightsToSubtree(tableElement, activeHighlightRegex);
      }
    });

    const wrapper = table.wrapperEl;
    if (wrapper) {
      const syncSearch = () => syncDataTableSearchInputState(table, wrapper);
      table.on("search", syncSearch);
      syncSearch();
      initializeDataTableResetButton(table, wrapper, selector);
    }

    if (selector === "#table-services") {
      initializeServiceDropdownFilter(table, tableElement, { tableLabel: "Services" });
      initializeServicesDiffFilter(table, tableElement, extraOptions.data);
    }

    window.requestAnimationFrame(syncDataTableFixedHeaders);
    return table;
  }

  function getTableRows(tableId, options = {}) {
    const { searchApplied = false, requireAddress = false } = options;
    const table = document.getElementById(tableId);
    if (!table) {
      return [];
    }

    let rows = [];
    const api = tableEngine ? tableEngine.getInstance(table) : null;
    if (api) {
      const indexes = searchApplied ? api.getAppliedIndexes() : api.getAllIndexes();
      rows = indexes.map(idx => api.getRowNode(idx)).filter(Boolean);
    }
    if (rows.length === 0) {
      rows = Array.from(table.querySelectorAll("tbody tr:not(.nv-empty-row)"));
    }
    if (requireAddress) {
      rows = rows.filter(row => utils.normalizeHostAddress(row.dataset.address));
    }
    return rows;
  }

  function getElementByHash(hash) {
    if (!hash || typeof hash !== "string" || !hash.startsWith("#") || hash.length < 2) {
      return null;
    }
    const rawId = hash.slice(1);
    let target = document.getElementById(rawId);
    if (!target) {
      try {
        target = document.getElementById(decodeURIComponent(rawId));
      } catch (_err) {
        target = null;
      }
    }
    return target;
  }

  function openAncestorDetails(target) {
    let current = target ? target.parentElement : null;
    while (current) {
      if (current.tagName === "DETAILS") {
        current.open = true;
      }
      current = current.parentElement;
    }
  }

  function openLinkedHost(hash) {
    if (!hash || !hash.startsWith("#onlinehosts-")) {
      return null;
    }
    const target = getElementByHash(hash);
    if (!target) {
      return null;
    }
    const hostEntry = target.closest("details.host-entry");
    if (hostEntry) {
      if (hostBodyMaterializer && hostEntry.dataset.address) {
        hostBodyMaterializer(hostEntry);
      }
      hostEntry.open = true;
    }
    return hostEntry || target;
  }

  function openLinkedServiceVariant(hash) {
    if (!hash || !hash.startsWith("#servicevariant-")) {
      return null;
    }
    const rawId = hash.slice(1);
    let target = getElementByHash(hash);
    if (!target) {
      const inventoryTable = document.getElementById("service-inventory");
      const api = inventoryTable && tableEngine ? tableEngine.getInstance(inventoryTable) : null;
      if (api) {
        let matchIndex = -1;
        const indexes = api.getAllIndexes();
        for (let i = 0; i < indexes.length; i += 1) {
          const idx = indexes[i];
          const rowData = api.getRowData(idx);
          if (rowData && Array.isArray(rowData.variantAnchorIds) && rowData.variantAnchorIds.includes(rawId)) {
            matchIndex = idx;
            break;
          }
          const rowNode = api.getRowNode(idx);
          if (rowNode && typeof rowNode.querySelectorAll === "function") {
            const candidates = rowNode.querySelectorAll("[id]");
            for (let j = 0; j < candidates.length; j += 1) {
              if (candidates[j].id === rawId) {
                matchIndex = idx;
                break;
              }
            }
            if (matchIndex !== -1) {
              break;
            }
          }
        }
        if (matchIndex !== -1) {
          let rowNode = api.getRowNode(matchIndex);
          if (!rowNode || !document.body.contains(rowNode)) {
            api.setPageLength(-1, true);
            rowNode = api.getRowNode(matchIndex);
          }
          const detailsEl = rowNode ? rowNode.querySelector("details.service-inventory-service-details") : null;
          if (detailsEl) {
            if (typeof detailsEl._materializeNestedTable === "function") {
              detailsEl._materializeNestedTable();
            }
            detailsEl.open = true;
          }
          target = getElementByHash(hash);
        }
      } else {
        const detailsList = document.querySelectorAll("#serviceInventoryTableBody details.service-inventory-service-details");
        for (let i = 0; i < detailsList.length; i += 1) {
          const detailsEl = detailsList[i];
          if (Array.isArray(detailsEl._variantAnchorIds) && detailsEl._variantAnchorIds.includes(rawId)) {
            if (typeof detailsEl._materializeNestedTable === "function") {
              detailsEl._materializeNestedTable();
            }
            detailsEl.open = true;
            target = getElementByHash(hash);
            break;
          }
        }
      }
    }
    if (!target) {
      return null;
    }
    openAncestorDetails(target);
    return target;
  }

  function openLinkedChart(hash) {
    if (!hash || hash !== "#serviceChart") {
      return null;
    }
    const target = getElementByHash(hash);
    if (!target) {
      return null;
    }
    const card = target.closest("details.visualization-card-collapsible");
    if (card) {
      card.open = true;
      return card;
    }
    return target;
  }

  function getReportScrollTop(target) {
    if (!target) {
      return 0;
    }
    const top = target.getBoundingClientRect().top + window.pageYOffset - CONFIG.SCROLL_HEADER_OFFSET;
    return Math.max(0, top);
  }

  function scrollToReportTarget(target) {
    if (target) {
      window.scrollTo(0, getReportScrollTop(target));
    }
  }

  function navigateToInitialHash() {
    const hash = window.location.hash;
    if (!hash || hash === "#summary") {
      return;
    }

    const hostTarget = openLinkedHost(hash);
    if (hostTarget) {
      scrollToReportTarget(hostTarget);
      return;
    }

    const variantTarget = openLinkedServiceVariant(hash);
    if (variantTarget) {
      scrollToReportTarget(variantTarget);
      return;
    }

    const chartTarget = openLinkedChart(hash);
    if (chartTarget) {
      scrollToReportTarget(chartTarget);
      return;
    }

    const target = getElementByHash(hash);
    if (target) {
      openAncestorDetails(target);
      scrollToReportTarget(target);
    }
  }

  function setReportLoadingOverlayVisible(isVisible, titleText = "Preparing Report") {
    const overlay = document.getElementById("reportLoadingOverlay");
    const title = document.getElementById("reportLoadingTitleText");
    if (!overlay) {
      return;
    }
    if (title) {
      title.textContent = titleText;
    }
    overlay.classList.toggle("is-hidden", !isVisible);
    overlay.setAttribute("aria-hidden", isVisible ? "false" : "true");
  }

  function initializeThemeToggle(onThemeChange) {
    const toggle = document.getElementById("settingDarkMode");

    function applyTheme(theme) {
      const isDark = theme === "dark";
      const normalized = isDark ? "dark" : "light";
      document.documentElement.dataset.theme = normalized;
      if (toggle) {
        toggle.checked = isDark;
      }
      try {
        window.localStorage.setItem(CONFIG.THEME_STORAGE_KEY, normalized);
      } catch (_err) {
        // Ignore storage write errors
      }
      if (typeof onThemeChange === "function") {
        onThemeChange(normalized);
      }
    }

    let saved = "light";
    try {
      saved = window.localStorage.getItem(CONFIG.THEME_STORAGE_KEY) || "light";
    } catch (_err) {
      saved = "light";
    }
    applyTheme(saved);

    if (toggle && toggle.dataset.bound !== "true") {
      toggle.addEventListener("change", () => applyTheme(toggle.checked ? "dark" : "light"));
      toggle.dataset.bound = "true";
    }
  }

  function updateAboutConfThresholdText(threshold = CONFIG.MIN_SERVICE_CONF) {
    const confCode = document.getElementById("aboutConfThreshold");
    if (confCode) {
      confCode.textContent = `service/@conf > ${threshold}`;
    }
  }

  function setAllReportExpanded(expanded) {
    const container = document.getElementById("reportContent");
    if (!container) {
      return;
    }

    if (tableEngine) {
      ["#table-overview", "#table-services", "#service-inventory"].forEach(selector => {
        const table = document.querySelector(selector);
        const api = tableEngine.getInstance(table);
        if (api) {
          api.setPageLength(expanded ? -1 : 10, true);
        }
      });
    }

    if (expanded) {
      if (hostBodyMaterializer) {
        container.querySelectorAll("#onlinehosts-list details.host-entry").forEach(entry => {
          if (!entry.hidden) {
            hostBodyMaterializer(entry);
          }
        });
      }
      container.querySelectorAll("#serviceInventoryTableBody details.service-inventory-service-details").forEach(detailsEl => {
        if (!detailsEl.hidden && typeof detailsEl._materializeNestedTable === "function") {
          detailsEl._materializeNestedTable();
        }
      });
    }

    container.querySelectorAll("details").forEach(detailsEl => {
      if (detailsEl.hidden) {
        return;
      }
      detailsEl.open = Boolean(expanded);
    });

    window.requestAnimationFrame(() => {
      syncDataTableFixedHeaders();
      if (expanded) {
        container.querySelectorAll("details.service-inventory-service-details[open]").forEach(detailsEl => {
          detailsEl.dispatchEvent(new Event("toggle"));
        });
        container.querySelectorAll("details.visualization-card-collapsible[open]").forEach(card => {
          card.dispatchEvent(new Event("toggle"));
        });
      }
      reapplyActiveHighlights({ silent: true, preserveExpansion: true });
    });

    utils.showClipboardFeedback(expanded ? "Expanded all tables and sections" : "Collapsed all tables and sections");
  }

  function initializeAboutDialog() {
    updateAboutConfThresholdText(CONFIG.MIN_SERVICE_CONF);
    const versionText = `NmapView ${CONFIG.APP_VERSION}`;
    ["aboutVersionLink", "footerVersionLink"].forEach(id => {
      const link = document.getElementById(id);
      if (link) {
        link.textContent = versionText;
      }
    });

    const trigger = document.getElementById("aboutDialogTrigger");
    const dialog = document.getElementById("aboutDialog");
    if (!trigger || !dialog) {
      return;
    }

    let returnFocusTarget = trigger;

    function openDialog() {
      returnFocusTarget = document.activeElement instanceof HTMLElement ? document.activeElement : trigger;
      if (typeof dialog.showModal === "function") {
        dialog.showModal();
      } else {
        dialog.setAttribute("open", "open");
      }
    }

    function closeDialog() {
      if (typeof dialog.close === "function") {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }
      if (returnFocusTarget && typeof returnFocusTarget.focus === "function") {
        returnFocusTarget.focus();
      }
    }

    trigger.addEventListener("click", event => {
      event.preventDefault();
      openDialog();
    });

    dialog.querySelectorAll("[data-dialog-close='aboutDialog']").forEach(button => {
      button.addEventListener("click", closeDialog);
    });

    dialog.addEventListener("click", event => {
      if (event.target !== dialog) {
        return;
      }
      const rect = dialog.getBoundingClientRect();
      const inside = rect.top <= event.clientY &&
        event.clientY <= rect.bottom &&
        rect.left <= event.clientX &&
        event.clientX <= rect.right;
      if (!inside) {
        closeDialog();
      }
    });

    dialog.addEventListener("close", () => {
      if (returnFocusTarget && typeof returnFocusTarget.focus === "function") {
        returnFocusTarget.focus();
      }
    });
  }

  function resolveActiveSectionByTops(items, anchorLine) {
    if (!Array.isArray(items) || items.length === 0) {
      return null;
    }
    let active = items[0];
    for (let i = 0; i < items.length; i += 1) {
      if (items[i].top <= anchorLine) {
        active = items[i];
      } else {
        break;
      }
    }
    return active;
  }

  function getReportNavSections() {
    const sectionContainerMap = {
      "#summary": "summary",
      "#scannedhosts": "section-scannedhosts",
      "#openservices": "section-openservices",
      "#serviceinventory": "section-serviceinventory",
      "#onlinehosts": "section-onlinehosts"
    };
    const navLinks = Array.from(document.querySelectorAll("#navbarNav .navbar-nav.me-auto .nav-link[href^='#']"));
    return navLinks
      .map(link => {
        const hash = link.getAttribute("href");
        const containerId = hash ? sectionContainerMap[hash] : "";
        const section = (containerId ? document.getElementById(containerId) : null) || getElementByHash(hash);
        return section ? { link, hash, section } : null;
      })
      .filter(Boolean);
  }

  function getActiveReportSectionHash(sections) {
    const list = Array.isArray(sections) && sections.length > 0 ? sections : getReportNavSections();
    if (list.length === 0) {
      return "";
    }
    const anchorLine = CONFIG.SCROLL_HEADER_OFFSET + 96;
    const measured = list.map(item => ({
      hash: item.hash,
      top: item.section.getBoundingClientRect().top
    }));
    const active = resolveActiveSectionByTops(measured, anchorLine);
    return active ? active.hash : "";
  }

  function initializeSectionNav() {
    const menu = document.getElementById("navbarNav");
    if (menu) {
      menu.hidden = false;
    }

    const sections = getReportNavSections();
    if (sections.length === 0) {
      return;
    }

    function setActiveLink(hash) {
      let normalizedHash = hash;
      if (hash && hash.startsWith("#onlinehosts-")) {
        normalizedHash = "#onlinehosts";
      } else if (hash && hash.startsWith("#servicevariant-")) {
        normalizedHash = "#serviceinventory";
      } else if (hash === "#serviceChart") {
        normalizedHash = "#openservices";
      }
      sections.forEach(({ link, hash: sectionHash }) => {
        const isActive = sectionHash === normalizedHash;
        link.classList.toggle("is-active", isActive);
        if (isActive) {
          link.setAttribute("aria-current", "page");
        } else {
          link.removeAttribute("aria-current");
        }
      });
    }

    let scrollRafId = null;
    function syncActiveNavFromScroll() {
      scrollRafId = null;
      const hash = getActiveReportSectionHash(sections);
      if (hash) {
        setActiveLink(hash);
      }
    }

    function scheduleNavSync() {
      if (scrollRafId === null) {
        scrollRafId = window.requestAnimationFrame(syncActiveNavFromScroll);
      }
    }

    if (typeof window !== "undefined") {
      window.addEventListener("scroll", scheduleNavSync, { passive: true });
      window.addEventListener("resize", scheduleNavSync, { passive: true });
    }

    sections.forEach(({ link, hash }) => {
      link.addEventListener("click", () => {
        if (hash) {
          setActiveLink(hash);
        }
      });
    });

    if (typeof window !== "undefined" && !document.body.dataset.fixedHeaderSyncBound) {
      document.body.dataset.fixedHeaderSyncBound = "true";
      let resizeTimer = null;
      window.addEventListener("resize", () => {
        if (resizeTimer) {
          window.clearTimeout(resizeTimer);
        }
        resizeTimer = window.setTimeout(syncDataTableFixedHeaders, 120);
      }, { passive: true });
      const reportRoot = document.getElementById("reportContent");
      if (reportRoot) {
        reportRoot.addEventListener("toggle", () => {
          window.requestAnimationFrame(syncDataTableFixedHeaders);
          scheduleNavSync();
        }, true);
      }
    }

    setActiveLink(window.location.hash || getActiveReportSectionHash(sections) || sections[0].hash);
    window.requestAnimationFrame(syncDataTableFixedHeaders);
  }

  function findActiveTableSearchInput() {
    const viewTop = CONFIG.SCROLL_HEADER_OFFSET;
    const viewBottom = window.innerHeight || document.documentElement.clientHeight || 0;
    const selectors = Object.values(CONFIG.SECTION_TABLE_SELECTORS);

    let bestInput = null;
    let bestOverlap = 0;

    selectors.forEach(selector => {
      const tableElement = document.querySelector(selector);
      const wrapper = tableElement ? tableElement.closest(".nv-table-container") : null;
      const searchInput = wrapper ? wrapper.querySelector(".dt-search input") : null;
      if (!wrapper || !searchInput) {
        return;
      }
      const rect = wrapper.getBoundingClientRect();
      const overlap = Math.max(0, Math.min(rect.bottom, viewBottom) - Math.max(rect.top, viewTop));
      if (overlap > bestOverlap) {
        bestOverlap = overlap;
        bestInput = searchInput;
      }
    });

    if (bestInput) {
      return bestInput;
    }

    const activeHash = getActiveReportSectionHash();
    const fallbackSelector = CONFIG.SECTION_TABLE_SELECTORS[activeHash || ""];
    const fallbackTable = fallbackSelector ? document.querySelector(fallbackSelector) : null;
    const fallbackWrapper = fallbackTable ? fallbackTable.closest(".nv-table-container") : null;
    return fallbackWrapper ? fallbackWrapper.querySelector(".dt-search input") : null;
  }

  function initializeSlashSearchShortcut() {
    document.addEventListener("keydown", event => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      const target = event.target;
      if (target instanceof HTMLElement) {
        if (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) {
          return;
        }
      }

      const searchInput = findActiveTableSearchInput();
      if (!searchInput) {
        return;
      }

      event.preventDefault();
      searchInput.focus();
      if (typeof searchInput.select === "function") {
        searchInput.select();
      }
    });
  }

  function initializeCpeCopy() {
    document.addEventListener("click", async event => {
      const target = event.target instanceof Element ? event.target.closest(".cpe-copy") : null;
      if (!target) {
        return;
      }
      const cpe = target.getAttribute("data-cpe");
      if (!cpe) {
        return;
      }
      try {
        await utils.copyTextToClipboard(cpe);
        const previousTitle = target.getAttribute("title") || "";
        target.setAttribute("title", "Copied");
        target.classList.add("copied");
        utils.showClipboardFeedback("Copied CPE");
        window.setTimeout(() => {
          target.setAttribute("title", previousTitle || "Open in NVD and copy CPE");
          target.classList.remove("copied");
        }, 1200);
      } catch (_error) {
        target.setAttribute("title", "Copy failed");
        window.setTimeout(() => {
          target.setAttribute("title", "Open in NVD and copy CPE");
        }, 1200);
      }
    });
  }

  function initializeDensityToggle() {
    const body = document.body;
    const buttons = Array.from(document.querySelectorAll("[data-density]"));
    if (!body || buttons.length === 0) {
      return;
    }

    function applyDensity(density) {
      const normalized = density === "dense" ? "dense" : "comfortable";
      body.classList.remove("report-density-comfortable", "report-density-dense");
      body.classList.add(`report-density-${normalized}`);
      buttons.forEach(button => {
        const isActive = button.getAttribute("data-density") === normalized;
        button.classList.toggle("btn-secondary", isActive);
        button.classList.toggle("btn-outline-secondary", !isActive);
        button.setAttribute("aria-pressed", isActive ? "true" : "false");
      });
      try {
        window.localStorage.setItem(CONFIG.DENSITY_STORAGE_KEY, normalized);
      } catch (_error) {
        // Ignore storage errors
      }

      syncDataTableFixedHeaders();
    }

    let saved = null;
    try {
      saved = window.localStorage.getItem(CONFIG.DENSITY_STORAGE_KEY);
    } catch (_error) {
      saved = null;
    }
    applyDensity(saved || "comfortable");

    buttons.forEach(button => {
      button.addEventListener("click", () => applyDensity(button.getAttribute("data-density")));
    });
  }

  function unwrapHighlight(node) {
    const parent = node.parentNode;
    if (!parent) return;
    while (node.firstChild) {
      parent.insertBefore(node.firstChild, node);
    }
    parent.removeChild(node);
  }

  function clearHighlightsInRoot(rootNode) {
    if (!rootNode) return;
    rootNode.querySelectorAll("mark.keyword-highlight-mark").forEach(unwrapHighlight);
  }

  function clearKeywordHighlights() {
    activeHighlightRaw = "";
    activeHighlightRegex = null;
    clearHighlightsInRoot(document);
    if (tableEngine) {
      tableEngine.getAllInstances().forEach(api => {
        api.getRenderedNodes().forEach(clearHighlightsInRoot);
      });
    }
  }

  const MAX_HIGHLIGHT_TERMS = 25;
  const MAX_HIGHLIGHT_TERM_LEN = 120;
  const MAX_HIGHLIGHT_MARKS = 5000;

  function isLikelyCatastrophicRegex(source) {
    // Reject obvious nested-quantifier patterns like (a+)+, (a*)*, (a+){2,}, (.+)+
    return /\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)\s*(?:[+*]|\{\s*\d+\s*,)/.test(source) ||
      /\((?:[^()\\]|\\.)*\|(?:[^()\\]|\\.)*\)\s*(?:[+*]|\{\s*\d+\s*,)/.test(source);
  }

  function buildHighlightRegex(rawTerms) {
    const terms = [...new Set(
      String(rawTerms || "")
        .split(",")
        .map(term => term.trim().slice(0, MAX_HIGHLIGHT_TERM_LEN))
        .filter(Boolean)
    )].slice(0, MAX_HIGHLIGHT_TERMS);
    if (terms.length === 0) {
      return null;
    }

    const sources = terms.map(term => {
      const isRegex = /^\/.+\/$/.test(term) ||
        /^\^/.test(term) ||
        /\$$/.test(term) ||
        /(^|[^\\])\*/.test(term) ||
        /\\[dDsSwWbB]/.test(term) ||
        /(^|[^\\])[\[\]\(\)\|\+\?\{\}]/.test(term);

      if (!isRegex) {
        return utils.escapeRegex(term);
      }

      const source = /^\/.+\/$/.test(term)
        ? term.slice(1, -1)
        : term.replace(/(^|[^\\.\])+*?])\*/g, "$1.*");

      if (!source || isLikelyCatastrophicRegex(source)) {
        return utils.escapeRegex(term);
      }

      try {
        new RegExp(source, "i");
        return source;
      } catch (_error) {
        return utils.escapeRegex(term);
      }
    });

    return new RegExp(`(${sources.join("|")})`, "gi");
  }

  function highlightTextNode(textNode, regex, budget) {
    const text = textNode.nodeValue;
    if (!text || (budget && budget.remaining <= 0) || !regex.test(text)) {
      regex.lastIndex = 0;
      return 0;
    }

    regex.lastIndex = 0;
    const fragment = document.createDocumentFragment();
    let lastIndex = 0;
    let matchCount = 0;
    let match;

    while ((match = regex.exec(text)) !== null) {
      if (match[0].length === 0) {
        regex.lastIndex += 1;
        continue;
      }
      if (budget && budget.remaining <= 0) {
        break;
      }
      if (match.index > lastIndex) {
        fragment.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
      }
      fragment.appendChild(el("mark", { className: "keyword-highlight-mark" }, match[0]));
      lastIndex = match.index + match[0].length;
      matchCount += 1;
      if (budget) {
        budget.remaining -= 1;
      }
    }

    if (matchCount === 0) {
      regex.lastIndex = 0;
      return 0;
    }
    if (lastIndex < text.length) {
      fragment.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
    textNode.parentNode.replaceChild(fragment, textNode);
    regex.lastIndex = 0;
    return matchCount;
  }

  function applyHighlightsToSubtree(rootNode, regex) {
    if (!rootNode || !regex) {
      return 0;
    }
    clearHighlightsInRoot(rootNode);

    const walker = document.createTreeWalker(rootNode, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent || parent.closest(".keyword-highlight-controls, .triage-control, svg")) {
          return NodeFilter.FILTER_REJECT;
        }
        if (["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT", "MARK"].includes(parent.tagName)) {
          return NodeFilter.FILTER_REJECT;
        }
        if (!node.nodeValue || !node.nodeValue.trim()) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    const textNodes = [];
    let current;
    while ((current = walker.nextNode())) {
      textNodes.push(current);
    }

    const budget = { remaining: MAX_HIGHLIGHT_MARKS };
    let matchCount = 0;
    for (let i = 0; i < textNodes.length; i += 1) {
      if (budget.remaining <= 0) {
        break;
      }
      matchCount += highlightTextNode(textNodes[i], regex, budget);
    }
    return matchCount;
  }

  function countRegexMatchesInText(text, regex) {
    if (!text || !regex) {
      return 0;
    }
    regex.lastIndex = 0;
    let count = 0;
    let match;
    while ((match = regex.exec(text)) !== null) {
      if (match[0].length === 0) {
        regex.lastIndex += 1;
        continue;
      }
      count += 1;
    }
    regex.lastIndex = 0;
    return count;
  }

  function highlightKeywords(rawTerms, options = {}) {
    const { silent = false, preserveExpansion = false } = options || {};
    clearKeywordHighlights();
    const regex = buildHighlightRegex(rawTerms);
    const container = document.getElementById("reportContent");
    if (!regex || !container) {
      return 0;
    }

    activeHighlightRaw = String(rawTerms || "");
    activeHighlightRegex = regex;

    // Materialize lazy Host Details entries only on explicit user highlight searches
    if (!preserveExpansion && hostBodyMaterializer) {
      document.querySelectorAll("#onlinehosts-list details.host-entry").forEach(entry => {
        if (!entry.hidden) {
          hostBodyMaterializer(entry);
        }
      });
    }

    let totalMatches = applyHighlightsToSubtree(container, regex);

    // Also highlight/count off-page rows inside paginated tables without forcing deferred DOM creation
    const countedUnmaterializedInventory = new Set();
    if (tableEngine) {
      tableEngine.getAllInstances().forEach(api => {
        if (!api.tableEl || !document.body.contains(api.tableEl)) {
          return;
        }
        api.getAllIndexes().forEach(idx => {
          const rowNode = api.getRowNode(idx);
          const rowData = api.getRowData(idx);
          if (rowNode) {
            if (!document.body.contains(rowNode)) {
              totalMatches += applyHighlightsToSubtree(rowNode, regex);
            }
            const lazyInv = rowNode.querySelector("details.service-inventory-service-details[data-nested-rendered='false']");
            if (lazyInv) {
              countedUnmaterializedInventory.add(lazyInv);
              if (rowData && typeof rowData.nestedSearchText === "string") {
                totalMatches += countRegexMatchesInText(rowData.nestedSearchText, regex);
              }
            }
            return;
          }
          if (rowData && typeof rowData.searchText === "string") {
            totalMatches += countRegexMatchesInText(rowData.searchText, regex);
          }
        });
      });
    }

    // Offline fallback: count matches inside unmaterialized Inventory service details
    document.querySelectorAll("#serviceInventoryTableBody details.service-inventory-service-details[data-nested-rendered='false']").forEach(detailsEl => {
      if (!countedUnmaterializedInventory.has(detailsEl) && typeof detailsEl._nestedSearchText === "string") {
        totalMatches += countRegexMatchesInText(detailsEl._nestedSearchText, regex);
      }
    });

    if (!preserveExpansion && totalMatches > 0) {
      document.querySelectorAll("mark.keyword-highlight-mark").forEach(mark => {
        const hostEntry = mark.closest("details.host-entry");
        if (hostEntry) {
          hostEntry.open = true;
        }
      });
      const firstMatch = document.querySelector("mark.keyword-highlight-mark");
      if (firstMatch) {
        firstMatch.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }

    if (!silent) {
      if (totalMatches > 0) {
        utils.showClipboardFeedback(`Highlighted ${totalMatches} match${totalMatches === 1 ? "" : "es"}`);
      } else {
        utils.showClipboardFeedback("No matches found", true);
      }
    }

    return totalMatches;
  }

  function applyActiveHighlightsToNode(node) {
    if (node && activeHighlightRegex) {
      applyHighlightsToSubtree(node, activeHighlightRegex);
    }
  }

  function reapplyActiveHighlights(options = {}) {
    if (activeHighlightRaw) {
      highlightKeywords(activeHighlightRaw, { silent: true, preserveExpansion: true, ...options });
    }
  }

  function initializeKeywordHighlighter() {
    const input = document.getElementById("keywordHighlightInput");
    const highlightButton = document.getElementById("highlightKeywordsButton");
    const resetButton = document.getElementById("resetHighlightsButton");
    if (!input || !highlightButton || !resetButton) {
      return;
    }

    if (activeHighlightRaw && !input.value) {
      input.value = activeHighlightRaw;
    }

    highlightButton.addEventListener("click", () => highlightKeywords(input.value));
    resetButton.addEventListener("click", () => {
      input.value = "";
      clearKeywordHighlights();
      input.focus();
    });
    input.addEventListener("keydown", event => {
      if (event.key === "Enter") {
        event.preventDefault();
        highlightKeywords(input.value);
      }
    });
  }

  function initializeBackToTopButton() {
    if (document.getElementById("backToTopButton")) {
      return;
    }

    const button = el("button", {
      type: "button",
      id: "backToTopButton",
      className: "back-to-top-button",
      "aria-label": "Back to top",
      title: "Back to top"
    }, "↑ Top");

    button.addEventListener("click", () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    const syncVisibility = () => {
      button.classList.toggle("is-visible", window.scrollY > 420);
    };

    window.addEventListener("scroll", syncVisibility, { passive: true });
    document.body.appendChild(button);
    syncVisibility();
  }

  function initializeAnchorNavigation() {
    function bindHashLink(selector, opener) {
      document.addEventListener("click", event => {
        const link = event.target instanceof Element ? event.target.closest(selector) : null;
        if (!link) {
          return;
        }
        const hash = link.getAttribute("href");
        const target = opener(hash);
        if (!target) {
          return;
        }
        event.preventDefault();
        if (window.history && window.history.pushState) {
          window.history.pushState(null, "", hash);
        }
        window.scrollTo({ top: getReportScrollTop(target), behavior: "smooth" });
      });
    }

    bindHashLink("a[href^='#onlinehosts-']", openLinkedHost);
    bindHashLink("a[href^='#servicevariant-']", openLinkedServiceVariant);
    bindHashLink("a[href='#serviceChart']", openLinkedChart);
  }

  function formatCopiedTableRows(rowCells) {
    if (!Array.isArray(rowCells)) {
      return "";
    }
    return rowCells
      .filter(cells => Array.isArray(cells) && cells.length > 0)
      .map(cells => cells.map(cell => String(cell === undefined || cell === null ? "" : cell).replace(/\s+/g, " ").trim()).join("\t"))
      .join("\n");
  }

  function getClosestTableCell(node) {
    if (!node) {
      return null;
    }
    const element = node.nodeType === 1 ? node : node.parentElement;
    return element && typeof element.closest === "function" ? element.closest("td, th") : null;
  }

  function getClampedCellRange(cell, range) {
    if (!cell || !range || typeof document === "undefined" || typeof document.createRange !== "function") {
      return null;
    }
    try {
      const cellRange = document.createRange();
      cellRange.selectNodeContents(cell);
      // START_TO_END compares range.end vs cellRange.start; END_TO_START compares range.start vs cellRange.end
      if (range.compareBoundaryPoints(Range.START_TO_END, cellRange) <= 0) {
        return null;
      }
      if (range.compareBoundaryPoints(Range.END_TO_START, cellRange) >= 0) {
        return null;
      }
      if (range.compareBoundaryPoints(Range.START_TO_START, cellRange) > 0) {
        cellRange.setStart(range.startContainer, range.startOffset);
      }
      if (range.compareBoundaryPoints(Range.END_TO_END, cellRange) < 0) {
        cellRange.setEnd(range.endContainer, range.endOffset);
      }
      return cellRange.collapsed ? null : cellRange;
    } catch (_err) {
      return null;
    }
  }

  function extractSelectedCellText(cell, cellRange) {
    if (!cell) {
      return "";
    }
    if (cell.classList.contains("service-inventory-hosts-cell")) {
      const summary = cell.querySelector(".service-inventory-summary-line");
      return String(summary ? summary.textContent : "").replace(/\s+/g, " ").trim();
    }
    if (cell.querySelector && cell.querySelector("details")) {
      return getCellExportText(cell);
    }
    if (cellRange) {
      if (cell.querySelector && cell.querySelector(".not-export")) {
        const frag = cellRange.cloneContents();
        frag.querySelectorAll(".not-export").forEach(node => node.remove());
        return String(frag.textContent || "").replace(/\s+/g, " ").trim();
      }
      return String(cellRange.toString() || "").replace(/\s+/g, " ").trim();
    }
    if (cell.querySelector && cell.querySelector(".not-export")) {
      return getCellExportText(cell);
    }
    return getCellExportText(cell);
  }

  function initializeTableRowCopy() {
    if (typeof document === "undefined" || document.body.dataset.tableRowCopyInitialized === "true") {
      return;
    }
    document.body.dataset.tableRowCopyInitialized = "true";

    document.addEventListener("copy", event => {
      if (!event.clipboardData || typeof window === "undefined" || !window.getSelection) {
        return;
      }
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
        return;
      }

      const range = selection.getRangeAt(0);
      const startCell = getClosestTableCell(range.startContainer);
      const endCell = getClosestTableCell(range.endContainer);

      if (!startCell || !endCell) {
        return;
      }
      const startTable = startCell.closest("table");
      const endTable = endCell.closest("table");
      if (!startTable || startTable !== endTable || !startTable.closest("#reportContent")) {
        return;
      }

      // Single-cell selection: strip any .not-export triage chrome or stray leading/trailing whitespace
      // (preserve verbatim indentation inside <pre> script output blocks)
      if (startCell === endCell) {
        const startEl = range.startContainer.nodeType === Node.ELEMENT_NODE
          ? range.startContainer
          : range.startContainer.parentElement;
        if (startEl && startEl.closest("pre")) {
          return;
        }
        const rawText = String(selection.toString() || "");
        const hasNotExport = Boolean(startCell.querySelector && startCell.querySelector(".not-export"));
        if (!hasNotExport && rawText === rawText.trim()) {
          return;
        }
        const cleaned = extractSelectedCellText(startCell, range);
        if (!cleaned) {
          return;
        }
        event.clipboardData.setData("text/plain", cleaned);
        event.preventDefault();
        return;
      }

      const rowCells = [];
      let totalSelectedCells = 0;

      Array.from(startTable.rows || []).forEach(row => {
        if (row.hidden || (row.closest && row.closest("[hidden]"))) {
          return;
        }
        const cells = [];
        Array.from(row.cells || []).forEach(cell => {
          if (cell.classList.contains("not-export")) {
            return;
          }
          if (cell.hidden || (window.getComputedStyle && window.getComputedStyle(cell).display === "none")) {
            return;
          }
          let activeCellRange = null;
          for (let i = 0; i < selection.rangeCount; i += 1) {
            const clamped = getClampedCellRange(cell, selection.getRangeAt(i));
            if (clamped) {
              activeCellRange = clamped;
              break;
            }
          }
          if (!activeCellRange) {
            return;
          }
          const cellText = extractSelectedCellText(cell, selection.rangeCount === 1 ? activeCellRange : null);
          if (cellText || totalSelectedCells > 0) {
            cells.push(cellText);
            totalSelectedCells += 1;
          }
        });
        // Trim any trailing empty phantom cell caused by dragging 1px into the next column
        while (cells.length > 1 && cells[cells.length - 1] === "") {
          cells.pop();
        }
        if (cells.length > 0 && cells.some(Boolean)) {
          rowCells.push(cells);
        }
      });

      if (totalSelectedCells === 0 || rowCells.length === 0) {
        return;
      }

      const formatted = formatCopiedTableRows(rowCells);
      if (!formatted) {
        return;
      }

      event.preventDefault();
      event.clipboardData.setData("text/plain", formatted);
    });
  }

  NmapView.ui = {
    setHostBodyMaterializer,
    renderSectionHeading,
    renderStateBadge,
    renderDiffBadge,
    renderDiffCallout,
    renderProtocolBadge,
    renderEmptyState,
    renderScriptFindingBadges,
    renderDetailsDisclosure,
    bindToggleAllController,
    getCellExportText,
    formatCopiedTableRows,
    formatMarkdownTable,
    initializeTableRowCopy,
    buildStandardExportButtons,
    buildServiceTargetCopySpecs,
    buildDataTableJsonExportAction,
    copyVisibleDataTableRows,
    copyVisibleDataTableMarkdown,
    getTableRows,
    getDataTableHeaderOffset,
    syncDataTableFixedHeaders,
    initializeDataTable,
    refreshServiceDropdownFilter,
    refreshServicesDiffFilter,
    setServicesDiffFilter,
    getReportScrollTop,
    scrollToReportTarget,
    navigateToInitialHash,
    setReportLoadingOverlayVisible,
    initializeThemeToggle,
    updateAboutConfThresholdText,
    setAllReportExpanded,
    initializeAboutDialog,
    resolveActiveSectionByTops,
    initializeSectionNav,
    initializeSlashSearchShortcut,
    initializeCpeCopy,
    initializeDensityToggle,
    initializeKeywordHighlighter,
    buildHighlightRegex,
    applyActiveHighlightsToNode,
    reapplyActiveHighlights,
    initializeBackToTopButton,
    initializeAnchorNavigation
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
