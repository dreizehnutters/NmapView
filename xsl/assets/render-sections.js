(function (root) {
  "use strict";

  const NmapView = (root.NmapView = root.NmapView || {});
  const { utils, model: modelApi, tableEngine, ui, charts } = NmapView;
  const { el, clearEl } = utils;

  function renderSummaryCard(label, valueId, initialValue, options = {}) {
    const { href = "", title = "" } = options;
    const card = el("div", {
      className: href ? "summary-card is-clickable" : "summary-card",
      title: title || undefined
    },
      el("div", { className: "summary-card-label" }, label),
      el("div", { className: "summary-card-value", id: valueId }, String(initialValue))
    );

    const content = href ? el("a", { className: "summary-card-link", href }, card) : card;
    return el("div", { className: "col-6 col-lg" }, content);
  }

  function renderSummaryDiffCard(options) {
    const {
      label,
      valueId,
      subId,
      initialValue,
      initialSub,
      statusClass,
      filterStatus,
      title = ""
    } = options;
    const button = el("button", {
      type: "button",
      className: `summary-card summary-card-button is-clickable ${statusClass}`,
      title: title || undefined,
      onclick: () => ui.setServicesDiffFilter(filterStatus)
    },
      el("div", { className: "summary-card-label" }, label),
      el("div", { className: "summary-card-value", id: valueId }, String(initialValue)),
      el("div", { className: "summary-card-sub", id: subId }, initialSub || "")
    );
    return el("div", { className: "col-6 col-lg" }, button);
  }

  function formatDiffSubLabel(hostCount, fallbackText) {
    if (hostCount > 0) {
      return `${hostCount} host${hostCount === 1 ? "" : "s"}`;
    }
    return fallbackText;
  }

  function renderSummarySection(model, analytics) {
    const container = document.getElementById("summary");
    if (!container) {
      return;
    }
    clearEl(container);

    const { meta, targetLabel } = model;
    const isDiffReport = Boolean(analytics.diff && analytics.diff.isDiffReport);
    const summaryText = `Nmap ${meta.version || "unknown"} · ${meta.startstr || "N/A"} – ${meta.finishedStr || "N/A"} (${meta.durationText})`;
    const baseTitle = isDiffReport ? "Diff Report" : "Network Scan Report";
    const headingTitle = targetLabel ? `${baseTitle} · ${targetLabel}` : baseTitle;

    container.appendChild(
      el("div", { className: "summary-header" },
        el("div", { className: "summary-header-title-group" },
          el("div", { className: "summary-title-row" },
            el("h1", { className: "summary-report-title" }, headingTitle),
            isDiffReport
              ? el("span", {
                className: "summary-diff-mode-badge",
                title: "Native Diff Mode detected from comparison XML"
              }, "Diff Mode")
              : null
          ),
          el("span", { className: "summary-report-meta" }, summaryText)
        ),
        el("span", { className: "summary-note" },
          el("span", { className: "summary-note-icon", "aria-hidden": "true" }, "ⓘ"),
          "Service detection is heuristic and may include false positives."
        )
      )
    );

    if (isDiffReport) {
      const d = analytics.diff;
      container.appendChild(
        el("div", { className: "row g-3 mb-3 summary-diff-strip", id: "summaryDiffStrip" },
          renderSummaryDiffCard({
            label: "Added",
            valueId: "summaryDiffAddedValue",
            subId: "summaryDiffAddedSub",
            initialValue: `+${d.portsAdded}`,
            initialSub: formatDiffSubLabel(d.hostsAdded, "New exposure"),
            statusClass: "is-diff-added",
            filterStatus: "added",
            title: "Filter Services to newly exposed ports"
          }),
          renderSummaryDiffCard({
            label: "Improved",
            valueId: "summaryDiffImprovedValue",
            subId: "summaryDiffImprovedSub",
            initialValue: `−${d.portsImproved}`,
            initialSub: formatDiffSubLabel(d.hostsImproved, "Remediated"),
            statusClass: "is-diff-improved",
            filterStatus: "improved",
            title: "Filter Services to remediated ports"
          }),
          renderSummaryDiffCard({
            label: "Changed",
            valueId: "summaryDiffChangedValue",
            subId: "summaryDiffChangedSub",
            initialValue: `~${d.portsChanged}`,
            initialSub: formatDiffSubLabel(d.hostsChanged, "Service or banner"),
            statusClass: "is-diff-changed",
            filterStatus: "changed",
            title: "Filter Services to changed services or banners"
          }),
          renderSummaryDiffCard({
            label: "Total deltas",
            valueId: "summaryDiffTotalValue",
            subId: "summaryDiffTotalSub",
            initialValue: String(d.totalPorts),
            initialSub: `${d.totalHosts} host${d.totalHosts === 1 ? "" : "s"} affected`,
            statusClass: "is-diff-total",
            filterStatus: "",
            title: "Show all diff entries in Services"
          })
        )
      );
    }

    container.appendChild(
      el("div", { className: "row g-3 mb-3" },
        renderSummaryCard("Open ports", "summaryOpenPortsValue", analytics.summary.openPorts, { href: "#openservices" }),
        renderSummaryCard("Unique services", "summaryUniqueServicesValue", analytics.summary.uniqueServices, { href: "#serviceinventory" }),
        renderSummaryCard("Rare services", "summaryRareServicesValue", analytics.summary.rareServices, { href: "#serviceChart" }),
        renderSummaryCard(
          "Subnet entropy",
          "summaryServiceEntropyValue",
          analytics.summary.entropy !== null ? analytics.summary.entropy.toFixed(2) : "N/A",
          { title: "Shannon entropy of the in-scope subnet's service distribution across up hosts. Higher values indicate a more heterogeneous service mix." }
        )
      )
    );

    container.appendChild(
      el("div", { className: "summary-host-bar-block" },
        el("div", { className: "summary-host-bar-legend" },
          el("span", { className: "summary-legend-item" },
            el("span", { className: "status-dot status-dot-up", "aria-hidden": "true" }),
            el("span", { id: "summaryUpHostsLabel" }, `${analytics.summary.upCount} Hosts up`)
          ),
          el("span", { className: "summary-legend-item", id: "summaryDownHostsLegend" },
            el("span", { className: "status-dot status-dot-down", "aria-hidden": "true" }),
            el("span", { id: "summaryDownHostsLabel" }, `${analytics.summary.downCount} Hosts down`)
          ),
          el("span", { className: "summary-legend-total", id: "summaryTotalHostsLabel" },
            `${analytics.summary.totalHosts} total`
          )
        ),
        el("div", { className: "progress summary-progress" },
          el("div", {
            className: "progress-bar summary-progress-up",
            id: "summaryUpHostsBar",
            role: "progressbar",
            "aria-valuenow": "0",
            "aria-valuemin": "0",
            "aria-valuemax": "100"
          }),
          el("div", {
            className: "progress-bar summary-progress-down",
            id: "summaryDownHostsBar",
            role: "progressbar",
            "aria-valuenow": "0",
            "aria-valuemin": "0",
            "aria-valuemax": "100"
          })
        )
      )
    );

    container.appendChild(
      el("div", { className: "summary-utility-bar" },
        el("div", { className: "keyword-highlight-controls", role: "group", "aria-label": "Keyword highlighter" },
          el("input", {
            type: "text",
            id: "keywordHighlightInput",
            className: "form-control form-control-sm",
            placeholder: "Highlight globally: sha1, ^ftp, ssh$, http*",
            "aria-label": "Comma-separated keywords or regex patterns to highlight"
          }),
          el("button", { type: "button", className: "btn btn-sm btn-warning", id: "highlightKeywordsButton" }, "Highlight"),
          el("button", { type: "button", className: "btn btn-sm btn-outline-secondary", id: "resetHighlightsButton" }, "Reset")
        ),
        el("div", { className: "density-controls", role: "group", "aria-label": "Table density controls" },
          el("span", { className: "density-controls-label" }, "Density"),
          el("div", { className: "btn-group btn-group-sm density-toggle-group", role: "group", "aria-label": "Select table density" },
            el("button", { type: "button", className: "btn btn-outline-secondary", id: "densityComfortable", dataset: { density: "comfortable" }, "aria-pressed": "true" }, "Comfortable"),
            el("button", { type: "button", className: "btn btn-outline-secondary", id: "densityDense", dataset: { density: "dense" }, "aria-pressed": "false" }, "Dense")
          )
        )
      )
    );

    container.appendChild(
      el("div", { className: "summary-meta-row" },
        el("details", { className: "summary-command" },
          el("summary", null, "Scan Command"),
          el("pre", null, meta.args)
        )
      )
    );

    updateSummaryMetrics(analytics);
  }

  function updateSummaryMetrics(analytics) {
    const { summary } = analytics;
    const setText = (id, text) => {
      const node = document.getElementById(id);
      if (node) node.textContent = text;
    };

    setText("summaryOpenPortsValue", String(summary.openPorts));
    setText("summaryUniqueServicesValue", String(summary.uniqueServices));
    setText("summaryRareServicesValue", String(summary.rareServices));
    setText("summaryServiceEntropyValue", summary.entropy !== null ? summary.entropy.toFixed(2) : "N/A");
    const upLabel = `${summary.upCount} Host${summary.upCount === 1 ? "" : "s"} up`;
    const downLabel = `${summary.downCount} Host${summary.downCount === 1 ? "" : "s"} down`;
    setText("summaryUpHostsLabel", upLabel);
    setText("summaryDownHostsLabel", downLabel);
    setText("summaryTotalHostsLabel", `${summary.totalHosts} total`);

    const downLegend = document.getElementById("summaryDownHostsLegend");
    if (downLegend) {
      downLegend.hidden = summary.downCount <= 0;
    }

    const upWidth = summary.totalHosts > 0 ? (summary.upCount / summary.totalHosts) * 100 : 0;
    const downWidth = summary.totalHosts > 0 ? (summary.downCount / summary.totalHosts) * 100 : 0;

    const upBar = document.getElementById("summaryUpHostsBar");
    if (upBar) {
      upBar.style.width = `${upWidth}%`;
      upBar.setAttribute("aria-valuenow", String(Math.round(upWidth)));
      upBar.setAttribute("aria-label", upLabel);
    }

    const downBar = document.getElementById("summaryDownHostsBar");
    if (downBar) {
      downBar.hidden = summary.downCount <= 0;
      downBar.style.width = `${downWidth}%`;
      downBar.setAttribute("aria-valuenow", String(Math.round(downWidth)));
      downBar.setAttribute("aria-label", downLabel);
    }

    if (analytics.diff && analytics.diff.isDiffReport) {
      const d = analytics.diff;
      setText("summaryDiffAddedValue", `+${d.portsAdded}`);
      setText("summaryDiffAddedSub", formatDiffSubLabel(d.hostsAdded, "New exposure"));
      setText("summaryDiffImprovedValue", `−${d.portsImproved}`);
      setText("summaryDiffImprovedSub", formatDiffSubLabel(d.hostsImproved, "Remediated"));
      setText("summaryDiffChangedValue", `~${d.portsChanged}`);
      setText("summaryDiffChangedSub", formatDiffSubLabel(d.hostsChanged, "Service or banner"));
      setText("summaryDiffTotalValue", String(d.totalPorts));
      setText("summaryDiffTotalSub", `${d.totalHosts} host${d.totalHosts === 1 ? "" : "s"} affected`);
    }
  }

  function setHostRarityCell(cell, options) {
    if (!cell) {
      return;
    }
    const {
      score = null,
      rawScore = 0,
      contributors = [],
      isUp = false,
      hasQualifyingServices = false,
      isExcluded = false
    } = options || {};

    clearEl(cell);

    if (isExcluded) {
      cell.dataset.order = "-1";
      cell.dataset.search = "Out";
      cell.dataset.export = "Out";
      cell.appendChild(el("span", { className: "text-muted", title: "Excluded from current host scope." }, "Out"));
      return;
    }

    if (!isUp) {
      cell.dataset.order = "-1";
      cell.dataset.search = "N/A";
      cell.dataset.export = "N/A";
      cell.appendChild(utils.createMutedNa());
      return;
    }

    const normalizedScore = Number.isFinite(score) ? score : 0;
    let tooltip = "No qualifying named services on this host.";
    if (contributors.length > 0) {
      tooltip = `Relative rarity score within this scan. Raw score: ${rawScore.toFixed(2)}. Top contributors: ${contributors.join(", ")}.`;
    } else if (hasQualifyingServices) {
      tooltip = `Relative rarity score within this scan. Raw score: ${rawScore.toFixed(2)}. No standout services on this host.`;
    }

    cell.dataset.order = normalizedScore.toFixed(4);
    cell.dataset.search = normalizedScore.toFixed(1);
    cell.dataset.export = normalizedScore.toFixed(1);
    cell.appendChild(
      el("span", {
        className: normalizedScore <= 0 ? "cell-mono text-muted" : "cell-mono",
        title: tooltip
      }, normalizedScore.toFixed(1))
    );
  }

  function populateUptimeCell(td, host) {
    clearEl(td);
    const orderValue = host.hasUptimeEstimate && host.uptimeSeconds !== null
      ? String(host.uptimeSeconds)
      : "-1";
    td.dataset.order = orderValue;

    if (!host.hasUptimeEstimate) {
      td.appendChild(utils.createMutedNa());
      return;
    }

    const titleParts = ["Estimated by Nmap from TCP timestamps"];
    if (host.uptimeLastboot) {
      titleParts.push(`Last boot guess: ${host.uptimeLastboot}`);
    }
    if (host.rawUptimeSeconds) {
      titleParts.push(`Raw seconds: ${host.rawUptimeSeconds}`);
    }
    td.appendChild(
      el("span", { title: titleParts.join(". ") }, utils.formatUptime(host.uptimeSeconds))
    );
  }

  function buildHostOverviewRowRecord(host, analytics, scopeController) {
    const includeUdpOpenFiltered = analytics.options.includeUdpOpenFiltered;
    const effectiveUdpCount = host.ports.filter(
      p => p.protocol === "udp" && modelApi.isPortEffectivelyOpen(p, includeUdpOpenFiltered)
    ).length;
    const isExcluded = Boolean(host.address && scopeController && !scopeController.isInScope(host.address));
    const rarityDetails = analytics.hostRarity.get(host.address);
    const rarity = isExcluded
      ? { isExcluded: true, isUp: host.isUp, score: -1, rawScore: 0, contributors: [], hasQualifyingServices: false }
      : {
        isExcluded: false,
        isUp: host.isUp,
        score: rarityDetails ? rarityDetails.score : 0,
        rawScore: rarityDetails ? rarityDetails.rawScore : 0,
        contributors: rarityDetails ? rarityDetails.contributors : [],
        hasQualifyingServices: rarityDetails ? rarityDetails.hasQualifyingServices : false
      };

    const hostScriptSearch = host.hostscripts.map(s => `${s.id} ${s.output}`).join(" ");
    const effectiveState = host.isRemediatedHost ? "remediated" : host.state;
    const diffSearch = host.diff
      ? [host.diff.status, host.diff.label, host.diff.hostLabel, host.diff.summary].filter(Boolean).join(" ")
      : "";
    const stateSearch = `${host.state} ${effectiveState} ${diffSearch} ${hostScriptSearch}`.trim();
    const stateExport = host.diff ? `${effectiveState} (${host.diff.label})` : effectiveState;
    const addressSearch = host.addresses.join(" ");
    const addressExport = host.addresses.join(", ") || "N/A";
    const uptimeDisplay = host.hasUptimeEstimate ? utils.formatUptime(host.uptimeSeconds) : "N/A";
    const hopsDisplay = host.distance !== null ? String(host.distance) : "N/A";
    const tcpDisplay = host.isUp ? String(host.openTcpCount) : "N/A";
    const udpDisplay = host.isUp ? String(effectiveUdpCount) : "N/A";
    const scopeIncluded = !(host.address && scopeController && (
      typeof scopeController.isPendingInScope === "function"
        ? !scopeController.isPendingInScope(host.address)
        : !scopeController.isInScope(host.address)
    ));

    const record = {
      host,
      address: host.address,
      addresses: [...host.addresses],
      hostname: host.hostname,
      hostnames: host.hostnames.map(h => h.name).filter(Boolean),
      state: host.state,
      effectiveState,
      stateExport,
      isUp: host.isUp,
      diff: host.diff || null,
      diffStatus: host.diff ? host.diff.status : "",
      isRemediatedHost: Boolean(host.isRemediatedHost),
      mac: host.mac || "N/A",
      vendor: host.vendor || "N/A",
      osName: host.osName || "N/A",
      stateSearch,
      addressSearch,
      addressExport,
      addressSortKey: host.addressSortKey,
      openTcpCount: host.openTcpCount,
      effectiveUdpCount,
      tcpDisplay,
      udpDisplay,
      uptimeDisplay,
      uptimeOrder: host.hasUptimeEstimate && host.uptimeSeconds !== null ? host.uptimeSeconds : -1,
      hopsDisplay,
      hopsOrder: host.distance !== null ? host.distance : -1,
      rarity,
      scopeIncluded,
      searchText: [
        stateSearch, host.mac, host.vendor, host.osName, addressSearch, host.hostname,
        tcpDisplay, udpDisplay, uptimeDisplay, hopsDisplay
      ].filter(Boolean).join(" "),
      getExportValue(colIdx) {
        switch (colIdx) {
          case 0: return record.stateExport;
          case 1: return record.mac;
          case 2: return record.vendor;
          case 3: return record.osName;
          case 4: return record.addressExport;
          case 5: return record.hostname || "N/A";
          case 6: return record.tcpDisplay;
          case 7: return record.udpDisplay;
          case 8: return record.uptimeDisplay;
          case 9: return record.hopsDisplay;
          case 10:
            if (record.rarity.isExcluded) return "Out";
            if (!record.isUp) return "N/A";
            return (Number.isFinite(record.rarity.score) ? record.rarity.score : 0).toFixed(1);
          default: return "";
        }
      }
    };
    return record;
  }

  function populateHostScopeCell(td, rec) {
    if (!td || !rec) {
      return null;
    }
    clearEl(td);
    td.dataset.order = rec.scopeIncluded ? "1" : "0";
    td.dataset.search = rec.scopeIncluded ? "Included" : "Excluded";
    const checkbox = el("input", {
      type: "checkbox",
      className: "form-check-input host-scope-checkbox",
      dataset: { address: rec.address },
      checked: rec.scopeIncluded,
      "aria-label": `Include ${rec.address} in host scope`
    });
    td.appendChild(checkbox);
    return checkbox;
  }

  function createHostOverviewDtSpec(records, triageManager) {
    const columns = [
      {
        data: null,
        className: "host-compact-col host-state-col",
        render: (rec, type) => (type === "filter" ? rec.stateSearch : (type === "display" ? "" : rec.stateExport)),
        createdCell: (td, _cellData, rec) => {
          clearEl(td);
          td.dataset.search = rec.stateSearch;
          td.dataset.export = rec.stateExport;
          const stateBadge = ui.renderStateBadge(rec.state, rec.isUp, { isRemediated: rec.isRemediatedHost });
          const diffBadge = ui.renderDiffBadge(rec.diff);
          if (diffBadge) {
            td.appendChild(el("span", { className: "host-state-cell-content" }, stateBadge, diffBadge));
          } else {
            td.appendChild(stateBadge);
          }
        }
      },
      {
        data: null,
        className: "cell-mono host-nowrap-col",
        render: (rec, type) => (type === "display" ? "" : rec.mac),
        createdCell: (td, _cellData, rec) => {
          clearEl(td);
          td.appendChild(rec.host.mac ? document.createTextNode(rec.host.mac) : utils.createMutedNa());
        }
      },
      {
        data: null,
        className: "host-nowrap-col",
        render: (rec, type) => (type === "display" ? "" : rec.vendor),
        createdCell: (td, _cellData, rec) => {
          clearEl(td);
          td.appendChild(rec.host.vendor ? document.createTextNode(rec.host.vendor) : utils.createMutedNa());
        }
      },
      {
        data: null,
        className: "host-nowrap-col",
        render: (rec, type) => (type === "display" ? "" : rec.osName),
        createdCell: (td, _cellData, rec) => {
          clearEl(td);
          td.appendChild(rec.host.osName ? document.createTextNode(rec.host.osName) : utils.createMutedNa());
        }
      },
      {
        data: null,
        className: "cell-mono host-nowrap-col",
        render: (rec, type) => {
          if (type === "sort") return rec.addressSortKey;
          if (type === "filter") return rec.addressSearch;
          if (type === "export") return rec.addressExport;
          return "";
        },
        createdCell: (td, _cellData, rec) => {
          clearEl(td);
          td.dataset.order = rec.addressSortKey;
          td.dataset.search = rec.addressSearch;
          td.dataset.export = rec.addressExport;
          const secondaryIpBadge = rec.host.secondaryAddresses.length > 0
            ? el("span", {
              className: "secondary-ip-badge",
              title: `Additional addresses: ${rec.host.secondaryAddresses.join(", ")}`
            }, `+${rec.host.secondaryAddresses.length}`)
            : null;
          const hostTriageControls = triageManager && rec.host.address
            ? triageManager.createInlineControls(
              `host:${rec.host.address}`,
              rec.host.hostname ? `${rec.host.address} (${rec.host.hostname})` : rec.host.address,
              "host"
            )
            : null;
          td.appendChild(
            el("span", { className: "host-address-cell-content" },
              rec.host.address
                ? ((rec.isUp || Boolean(rec.diff)) ? utils.createHostLink(rec.host.address) : rec.host.address)
                : utils.createMutedNa(),
              secondaryIpBadge,
              hostTriageControls
            )
          );
        }
      },
      {
        data: null,
        className: "host-nowrap-col",
        render: (rec, type) => (type === "display" ? "" : (rec.hostname || "N/A")),
        createdCell: (td, _cellData, rec) => {
          clearEl(td);
          td.appendChild(rec.host.hostname ? document.createTextNode(rec.host.hostname) : utils.createMutedNa());
        }
      },
      {
        data: null,
        className: "cell-mono host-compact-col",
        render: (rec, type) => {
          if (type === "sort") return rec.isUp ? rec.openTcpCount : -1;
          if (type === "display") return "";
          return rec.tcpDisplay;
        },
        createdCell: (td, _cellData, rec) => {
          clearEl(td);
          td.dataset.order = rec.isUp ? String(rec.openTcpCount) : "-1";
          td.appendChild(rec.isUp ? document.createTextNode(String(rec.openTcpCount)) : utils.createMutedNa());
        }
      },
      {
        data: null,
        className: "cell-mono host-compact-col",
        render: (rec, type) => {
          if (type === "sort") return rec.isUp ? rec.effectiveUdpCount : -1;
          if (type === "display") return "";
          return rec.udpDisplay;
        },
        createdCell: (td, _cellData, rec) => {
          clearEl(td);
          td.dataset.order = rec.isUp ? String(rec.effectiveUdpCount) : "-1";
          td.appendChild(rec.isUp ? document.createTextNode(String(rec.effectiveUdpCount)) : utils.createMutedNa());
        }
      },
      {
        data: null,
        className: "host-compact-col",
        render: (rec, type) => {
          if (type === "sort") return rec.uptimeOrder;
          if (type === "display") return "";
          return rec.uptimeDisplay;
        },
        createdCell: (td, _cellData, rec) => populateUptimeCell(td, rec.host)
      },
      {
        data: null,
        className: "cell-mono host-compact-col",
        render: (rec, type) => {
          if (type === "sort") return rec.hopsOrder;
          if (type === "display") return "";
          return rec.hopsDisplay;
        },
        createdCell: (td, _cellData, rec) => {
          clearEl(td);
          td.dataset.order = String(rec.hopsOrder);
          td.appendChild(
            rec.host.distance !== null
              ? el("span", { title: "Approximate hop distance from the scanner" }, String(rec.host.distance))
              : utils.createMutedNa()
          );
        }
      },
      {
        data: null,
        className: "host-uniqueness-cell host-compact-col",
        render: (rec, type) => {
          if (type === "sort") {
            if (rec.rarity.isExcluded || !rec.isUp) return -1;
            return Number.isFinite(rec.rarity.score) ? rec.rarity.score : 0;
          }
          if (type === "display") return "";
          return rec.getExportValue(10);
        },
        createdCell: (td, _cellData, rec) => setHostRarityCell(td, rec.rarity)
      },
      {
        data: null,
        className: "host-scope-cell not-export",
        render: (rec, type) => {
          if (type === "sort") return rec.scopeIncluded ? 1 : 0;
          if (type === "filter") return rec.scopeIncluded ? "Included" : "Excluded";
          return "";
        },
        createdCell: (td, _cellData, rec) => {
          populateHostScopeCell(td, rec);
        }
      }
    ];

    const createdRow = (tr, rec) => {
      tr.dataset.state = rec.state;
      tr.dataset.address = rec.address;
      tr.dataset.addresses = rec.addresses.join(",");
      tr.dataset.hostname = rec.hostname;
      if (rec.diffStatus) {
        tr.dataset.diffStatus = rec.diffStatus;
        tr.classList.add(`is-diff-row-${rec.diffStatus}`);
      }
      tr.classList.toggle("host-scope-excluded", Boolean(rec.address) && !rec.scopeIncluded);
    };

    return { data: records, columns, createdRow };
  }

  function renderFallbackRowsFromSpec(tbody, dtSpec) {
    dtSpec.data.forEach((rec, rowIdx) => {
      const tr = el("tr");
      dtSpec.columns.forEach((col, colIdx) => {
        const td = el("td", col.className ? { className: col.className } : null);
        if (typeof col.createdCell === "function") {
          col.createdCell(td, null, rec, rowIdx, colIdx);
        }
        tr.appendChild(td);
      });
      if (typeof dtSpec.createdRow === "function") {
        dtSpec.createdRow(tr, rec, rowIdx);
      }
      tbody.appendChild(tr);
    });
  }

  function renderHostOverviewSection(model, analytics, triageManager, scopeController = null) {
    const container = document.getElementById("section-scannedhosts");
    if (!container) {
      return null;
    }

    const existingTable = document.getElementById("table-overview");
    const existingApi = tableEngine ? tableEngine.getInstance(existingTable) : null;
    if (existingApi) {
      existingApi.destroy();
    }
    if (charts && typeof charts.purgeChartsInContainer === "function") {
      charts.purgeChartsInContainer(container);
    }
    clearEl(container);

    container.appendChild(ui.renderSectionHeading("scannedhosts", "Hosts"));

    if (model.hosts.length === 0) {
      container.appendChild(ui.renderEmptyState("No hosts were recorded in this scan."));
      return null;
    }

    const isDiffReport = Boolean(model.diff && model.diff.isDiffReport);
    const hiddenDownCount = !analytics.options.includeDownHosts
      ? (isDiffReport ? model.downHosts.filter(h => !h.diff).length : model.downHosts.length)
      : 0;

    container.appendChild(
      el("div", { className: "host-scope-controls mb-3", id: "hostScopeControls" },
        el("span", { className: "host-scope-label" }, "Host Scope"),
        el("div", { className: "btn-group btn-group-sm", role: "group", "aria-label": "Host scope controls" },
          el("button", { type: "button", className: "btn btn-outline-secondary", id: "selectVisibleHostsButton" }, "All visible"),
          el("button", { type: "button", className: "btn btn-outline-secondary", id: "clearVisibleHostsButton" }, "None visible")
        ),
        el("button", { type: "button", className: "btn btn-sm btn-primary", id: "applyHostScopeButton", disabled: true }, "Apply Scope"),
        el("span", { className: "host-scope-summary", id: "hostScopeSummary" }, "All hosts selected"),
        hiddenDownCount > 0
          ? el("span", {
            className: "host-scope-down-note",
            id: "hiddenDownHostsNote",
            title: "Enable 'Include Down Hosts' in NmapView Settings to show offline hosts."
          }, `(${hiddenDownCount} down host${hiddenDownCount === 1 ? "" : "s"} hidden)`)
          : null
      )
    );

    const includeUdpOpenFiltered = analytics.options.includeUdpOpenFiltered;
    const records = analytics.overviewHosts.map(host => buildHostOverviewRowRecord(host, analytics, scopeController));
    const dtSpec = createHostOverviewDtSpec(records, triageManager);
    const tbody = el("tbody");

    if (!tableEngine) {
      renderFallbackRowsFromSpec(tbody, dtSpec);
    }

    const table = el("table", {
      id: "table-overview",
      className: "table table-striped table-hover align-middle",
      role: "grid"
    },
      el("thead", { className: "table-light" },
        el("tr", null,
          el("th", { scope: "col", className: "host-compact-col host-state-col" }, "State"),
          el("th", { scope: "col", className: "host-nowrap-col" }, "MAC"),
          el("th", { scope: "col", className: "host-nowrap-col" }, "Vendor"),
          el("th", { scope: "col", className: "host-nowrap-col" }, "OS (est.)"),
          el("th", { scope: "col", className: "host-nowrap-col" }, "Address"),
          el("th", { scope: "col", className: "host-nowrap-col" }, "Hostname"),
          el("th", { scope: "col", className: "host-compact-col" }, "TCP Ports"),
          el("th", { scope: "col", className: "host-compact-col" }, "UDP Ports"),
          el("th", { scope: "col", className: "host-compact-col" }, el("span", { title: "Estimated by Nmap from TCP timestamps; useful as context, not an exact reboot time." }, "Uptime (est.)")),
          el("th", { scope: "col", className: "host-compact-col" }, el("span", { title: "Approximate hop distance from the scanner, as reported by Nmap." }, "Hops")),
          el("th", { scope: "col", className: "host-compact-col" }, el("span", { title: "Relative rarity of this host's open services within this scan. Higher scores indicate hosts with less common service combinations." }, "Rarity")),
          el("th", { scope: "col", className: "host-scope-column not-export" }, "Scope")
        )
      ),
      tbody
    );

    container.appendChild(el("div", { className: "table-responsive" }, table));

    if (model.hasRecordedHosts) {
      if (model.allOpenPorts.length > 0 || (includeUdpOpenFiltered && model.allUdpOpenFilteredPorts.length > 0)) {
        container.appendChild(charts.createOpenPortsPerHostCard());
      }
      container.appendChild(charts.createOsDistributionCard());
    }

    return dtSpec;
  }

  function updateHostOverviewRarity(analytics, scopeController) {
    const table = document.getElementById("table-overview");
    if (!table) {
      return;
    }

    const api = tableEngine ? tableEngine.getInstance(table) : null;
    if (api) {
      const rarityColIdx = 10;
      const indexes = api.getAllIndexes();
      indexes.forEach(idx => {
        const rec = api.getRowData(idx);
        if (rec && rec.host) {
          const addr = utils.normalizeHostAddress(rec.address);
          const excluded = Boolean(addr && scopeController && !scopeController.isInScope(addr));
          const details = analytics.hostRarity.get(addr) || {
            score: 0,
            rawScore: 0,
            contributors: [],
            hasQualifyingServices: false
          };
          rec.rarity = excluded
            ? { isExcluded: true, isUp: rec.isUp, score: -1, rawScore: 0, contributors: [], hasQualifyingServices: false }
            : { isExcluded: false, isUp: rec.isUp, ...details };
        }
      });
      api.invalidateColumn(rarityColIdx);
      indexes.forEach(idx => {
        const cellNode = api.getCellNode(idx, rarityColIdx);
        if (!cellNode) {
          return;
        }
        const rec = api.getRowData(idx);
        if (rec && rec.rarity) {
          setHostRarityCell(cellNode, rec.rarity);
        }
      });
      api.draw();
      api.syncStickyHeader();
      return;
    }

    const rows = ui.getTableRows("table-overview");
    rows.forEach(row => {
      const cell = row.querySelector(".host-uniqueness-cell");
      if (!cell) {
        return;
      }
      const address = utils.normalizeHostAddress(row.dataset.address);
      if (address && scopeController && !scopeController.isInScope(address)) {
        setHostRarityCell(cell, { isExcluded: true });
        return;
      }
      const isUp = (row.dataset.state || "").trim() === "up";
      const details = analytics.hostRarity.get(address) || {
        score: 0,
        rawScore: 0,
        contributors: [],
        hasQualifyingServices: false
      };
      setHostRarityCell(cell, { isUp, ...details });
    });
  }

  function buildOpenServiceRowRecord(port, model, analytics) {
    const countKey = `${port.service.displayName.toLowerCase()}|${port.portid}|${port.protocol}`;
    const hostCount = analytics.servicePortHostCounts.get(countKey) || 0;
    const httpDetails = port.http.hasDetails ? [{ portLabel: port.portLabel, ...port.http }] : [];
    const vulnersRecords = port.vulners.length > 0 ? [{ portLabel: port.portLabel, entries: port.vulners }] : [];

    const detailSearchTerms = [];
    if (port.http.hasDetails) {
      detailSearchTerms.push(port.http.title, port.http.server, port.http.location, port.http.stack, port.http.poweredBy);
    }
    port.vulners.forEach(v => detailSearchTerms.push(v.id, v.scoreText));
    port.detailScripts.forEach(s => {
      detailSearchTerms.push(s.id, s.output);
      utils.evaluateSmbScriptFindings(s.id, s.output).forEach(f => detailSearchTerms.push(f.text));
    });
    if (port.diff) {
      detailSearchTerms.push(port.diff.status, port.diff.label, port.diff.summary, port.diff.before, port.diff.after);
    }
    if (port.isRemediatedPort) {
      detailSearchTerms.push("remediated");
    }
    utils.getTlsSearchTerms({
      isTls: port.service.isTls,
      tunnel: port.service.tunnel,
      serviceName: port.service.displayName,
      rawName: port.service.rawName,
      extrainfo: port.service.extrainfo,
      scripts: port.detailScripts
    }).forEach(term => detailSearchTerms.push(term));

    const detailSearch = detailSearchTerms.map(utils.normalizeSearchValue).filter(Boolean).join(" ");
    const detailCount = httpDetails.length + vulnersRecords.length + port.detailScripts.length;
    const host = model.hostsByAddress.get(port.address);
    const addressSortKey = host ? host.addressSortKey : utils.normalizeIpSortKey(port.address);
    const cpeExport = port.service.cpes.join(", ");
    let cachedDetailExport = null;

    const record = {
      port,
      address: port.address,
      portid: port.portid,
      portOrder: Number(port.portid) || 0,
      protocol: port.protocol,
      hostname: port.hostname || "",
      addressSortKey,
      countKey,
      hostCount,
      serviceName: port.service.displayName,
      isTls: Boolean(port.service.isTls),
      diff: port.diff || null,
      diffStatus: port.diff ? port.diff.status : "",
      isRemediatedPort: Boolean(port.isRemediatedPort),
      product: port.service.product,
      version: port.service.version,
      extrainfo: port.service.extrainfo,
      cpes: [...port.service.cpes],
      cpeExport,
      httpDetails,
      vulnersRecords,
      detailCount,
      detailSearch,
      searchText: [
        port.hostname, port.address, port.portid, port.protocol,
        port.service.displayName, port.service.product, port.service.version,
        port.service.extrainfo, cpeExport, detailSearch
      ].filter(Boolean).join(" "),
      getDetailExportText() {
        if (cachedDetailExport === null) {
          cachedDetailExport = modelApi.formatDetailsExportText({
            httpDetails,
            vulnersRecords,
            scripts: port.detailScripts
          });
        }
        return cachedDetailExport;
      },
      getExportValue(colIdx) {
        switch (colIdx) {
          case 0: return record.hostname || "N/A";
          case 1: return record.address;
          case 2: return record.portid;
          case 3: return record.protocol;
          case 4: return String(record.hostCount);
          case 5: return record.serviceName;
          case 6: return record.product;
          case 7: return record.version;
          case 8: return record.extrainfo;
          case 9: return record.cpeExport;
          case 10: return record.getDetailExportText();
          default: return "";
        }
      }
    };
    return record;
  }

  function createOpenServicesDtSpec(records, triageManager) {
    const columns = [
      {
        data: null,
        className: "service-nowrap-col",
        render: (rec, type) => (type === "display" ? "" : (rec.hostname || "N/A")),
        createdCell: (td, _cellData, rec) => {
          clearEl(td);
          td.dataset.export = rec.hostname || "N/A";
          td.dataset.search = rec.hostname || "N/A";
          td.appendChild(rec.hostname ? document.createTextNode(rec.hostname) : utils.createMutedNa());
        }
      },
      {
        data: null,
        className: "cell-mono service-nowrap-col",
        render: (rec, type) => (type === "sort" ? rec.addressSortKey : (type === "display" ? "" : rec.address)),
        createdCell: (td, _cellData, rec) => {
          clearEl(td);
          td.dataset.order = rec.addressSortKey;
          td.dataset.export = rec.address;
          const hostTriageControls = triageManager && rec.address
            ? triageManager.createInlineControls(
              `host:${rec.address}`,
              rec.hostname ? `${rec.address} (${rec.hostname})` : rec.address,
              "host"
            )
            : null;
          td.appendChild(
            el("span", { className: "host-address-cell-content" },
              utils.createHostLink(rec.address),
              hostTriageControls
            )
          );
        }
      },
      {
        data: null,
        className: "cell-mono service-compact-col",
        render: (rec, type) => (type === "sort" ? rec.portOrder : (type === "display" ? "" : rec.portid)),
        createdCell: (td, _cellData, rec) => {
          clearEl(td);
          td.dataset.order = rec.portid;
          td.dataset.search = rec.portid;
          td.dataset.export = rec.portid;
          td.appendChild(
            utils.createEndpointLink(rec.address, rec.portid, rec.serviceName, rec.port.service.isTls, rec.portid)
          );
          if (rec.port.isUdpOpenFiltered) {
            td.appendChild(el("span", { className: "udp-open-filtered-badge", title: "Port state is open|filtered" }, "o|f"));
          }
        }
      },
      {
        data: null,
        className: "service-compact-col",
        render: (rec, type) => (type === "display" ? "" : rec.protocol),
        createdCell: (td, _cellData, rec) => {
          clearEl(td);
          td.dataset.export = rec.protocol;
          td.appendChild(ui.renderProtocolBadge(rec.protocol));
        }
      },
      {
        data: null,
        className: "open-service-count-cell cell-mono service-compact-col",
        render: (rec, type) => (type === "sort" ? rec.hostCount : String(rec.hostCount)),
        createdCell: (td, _cellData, rec) => {
          td.dataset.order = String(rec.hostCount);
          td.textContent = String(rec.hostCount);
        }
      },
      {
        data: "serviceName",
        createdCell: (td, _cellData, rec) => {
          clearEl(td);
          if (rec.diff) {
            td.appendChild(
              el("span", { className: "service-name-cell-content" },
                el("span", null, rec.serviceName),
                ui.renderDiffBadge(rec.diff)
              )
            );
          } else {
            td.textContent = rec.serviceName;
          }
        }
      },
      {
        data: "product",
        createdCell: (td, _cellData, rec) => {
          td.textContent = rec.product;
        }
      },
      {
        data: "version",
        createdCell: (td, _cellData, rec) => {
          td.textContent = rec.version;
        }
      },
      {
        data: "extrainfo",
        createdCell: (td, _cellData, rec) => {
          td.textContent = rec.extrainfo;
        }
      },
      {
        data: null,
        className: "service-compact-col",
        render: (rec, type) => (type === "display" ? "" : rec.cpeExport),
        createdCell: (td, _cellData, rec) => {
          clearEl(td);
          td.dataset.export = rec.cpeExport;
          const cpeLinks = rec.port.service.cpes
            .map(utils.createPentestFactoryCpeLink)
            .filter(Boolean);
          if (cpeLinks.length > 0) {
            td.appendChild(el("span", { className: "cpe-inline-group" }, cpeLinks));
          }
        }
      },
      {
        data: null,
        className: "open-service-details-cell",
        render: (rec, type) => {
          if (type === "sort") return rec.detailCount;
          if (type === "filter") return rec.detailSearch;
          if (type === "export") return rec.getDetailExportText();
          return "";
        },
        createdCell: (td, _cellData, rec) => {
          clearEl(td);
          td.dataset.order = String(rec.detailCount);
          td.dataset.search = rec.detailSearch;
          td.dataset.export = rec.getDetailExportText();
          const disclosure = ui.renderDetailsDisclosure({
            httpDetails: rec.httpDetails,
            vulnersRecords: rec.vulnersRecords,
            scripts: rec.port.detailScripts,
            hostLabel: rec.address
          });
          if (disclosure) {
            td.appendChild(disclosure);
          }
        }
      }
    ];

    const createdRow = (tr, rec) => {
      tr.dataset.address = rec.address;
      tr.dataset.hostname = rec.hostname;
      tr.dataset.portid = rec.portid;
      tr.dataset.protocol = rec.protocol;
      tr.dataset.service = rec.serviceName;
      tr.dataset.tls = rec.isTls ? "true" : "false";
      tr.dataset.cpes = rec.cpes.join("\n");
      tr.dataset.countKey = rec.countKey;
      if (rec.diffStatus) {
        tr.dataset.diffStatus = rec.diffStatus;
        tr.classList.add(`is-diff-row-${rec.diffStatus}`);
      }
    };

    return { data: records, columns, createdRow };
  }

  function renderOpenServicesSection(model, analytics, triageManager) {
    const container = document.getElementById("section-openservices");
    if (!container) {
      return null;
    }

    const existingTable = document.getElementById("table-services");
    const existingApi = tableEngine ? tableEngine.getInstance(existingTable) : null;
    if (existingApi) {
      existingApi.destroy();
    }
    if (charts && typeof charts.purgeChartsInContainer === "function") {
      charts.purgeChartsInContainer(container);
    }
    clearEl(container);

    container.appendChild(ui.renderSectionHeading("openservices", "Services"));

    const includeUdpOpenFiltered = analytics.options.includeUdpOpenFiltered;
    const isDiffReport = Boolean(model.diff && model.diff.isDiffReport);
    const candidatePorts = model.hosts.flatMap(host =>
      host.ports.filter(p =>
        modelApi.isPortEffectivelyOpen(p, includeUdpOpenFiltered) || (isDiffReport && p.isDiffPort)
      )
    );

    if (candidatePorts.length === 0) {
      container.appendChild(ui.renderEmptyState("No open services were found in this scan."));
      return null;
    }

    const records = candidatePorts.map(port => buildOpenServiceRowRecord(port, model, analytics));
    const dtSpec = createOpenServicesDtSpec(records, triageManager);
    const tbody = el("tbody");

    if (!tableEngine) {
      renderFallbackRowsFromSpec(tbody, dtSpec);
    }

    const table = el("table", {
      id: "table-services",
      className: "table table-striped table-hover align-middle",
      role: "grid"
    },
      el("thead", { className: "table-light" },
        el("tr", null,
          el("th", { scope: "col", className: "service-nowrap-col" }, "Hostname"),
          el("th", { scope: "col", className: "service-nowrap-col" }, "Address"),
          el("th", { scope: "col", className: "service-compact-col" }, "Port"),
          el("th", { scope: "col", className: "service-compact-col" }, "Protocol"),
          el("th", { scope: "col", className: "service-compact-col" }, el("span", { title: "Unique hosts exposing this exact service/port combination within the current host scope. Lower values are rarer." }, "Count")),
          el("th", { scope: "col" }, "Service"),
          el("th", { scope: "col" }, "Product"),
          el("th", { scope: "col" }, "Version"),
          el("th", { scope: "col" }, "Extra Info"),
          el("th", { scope: "col", className: "service-compact-col" }, "CPE"),
          el("th", { scope: "col", className: "open-service-details-col" }, "Details")
        )
      ),
      tbody
    );

    container.appendChild(el("div", { className: "table-responsive" }, table));
    container.appendChild(charts.createServiceDistributionCard());
    container.appendChild(charts.createHostServiceRelationshipsCard());
    return dtSpec;
  }

  function refreshOpenServicesForScope(analytics) {
    const table = document.getElementById("table-services");
    if (!table) {
      return;
    }

    const api = tableEngine ? tableEngine.getInstance(table) : null;
    if (api) {
      const countColIdx = 4;
      const indexes = api.getAllIndexes();
      indexes.forEach(idx => {
        const rec = api.getRowData(idx);
        if (rec && rec.countKey !== undefined) {
          rec.hostCount = analytics.servicePortHostCounts.get(rec.countKey) || 0;
        }
      });
      api.invalidateColumn(countColIdx);
      indexes.forEach(idx => {
        const cellNode = api.getCellNode(idx, countColIdx);
        if (!cellNode) {
          return;
        }
        const rec = api.getRowData(idx);
        if (rec) {
          cellNode.dataset.order = String(rec.hostCount);
          cellNode.textContent = String(rec.hostCount);
        }
      });
      ui.refreshServiceDropdownFilter(analytics);
      ui.refreshServicesDiffFilter(analytics);
      api.draw();
      api.syncStickyHeader();
      return;
    }

    const rows = ui.getTableRows("table-services", { requireAddress: true });
    rows.forEach(row => {
      const countCell = row.querySelector(".open-service-count-cell");
      if (!countCell) {
        return;
      }
      const count = analytics.servicePortHostCounts.get(row.dataset.countKey || "") || 0;
      countCell.dataset.order = String(count);
      countCell.textContent = String(count);
    });

    ui.refreshServiceDropdownFilter(analytics);
    ui.refreshServicesDiffFilter(analytics);
  }

  function refreshServiceInventoryNestedTableGrouping(tableElement) {
    if (!tableElement) {
      return;
    }
    const headers = Array.from(tableElement.querySelectorAll("thead th")).map(h => (h.textContent || "").trim());
    const hostCountCol = headers.indexOf("Host Count");
    const rows = Array.from(tableElement.querySelectorAll("tbody tr:not(.nv-empty-row)"));
    let prevProductGroup = "";
    let prevVariantLabel = "";
    let bandIndex = -1;

    rows.forEach((row, index) => {
      row.classList.remove(
        "service-inventory-product-separator",
        "service-inventory-variant-separator",
        "service-inventory-variant-band-even",
        "service-inventory-variant-band-odd"
      );

      const productGroup = (row.dataset.productGroup || "").trim();
      const variantLabel = (row.dataset.variantLabel || "").trim();
      const hostCountDisplay = (row.dataset.variantHostCountDisplay || "").trim();
      const cells = row.querySelectorAll("td");

      if (hostCountCol !== -1 && cells.length > hostCountCol) {
        cells[hostCountCol].textContent = "";
      }

      if (index === 0) {
        bandIndex = 0;
        if (hostCountCol !== -1 && cells.length > hostCountCol) {
          cells[hostCountCol].textContent = hostCountDisplay;
        }
        row.classList.add("service-inventory-variant-band-even");
        prevProductGroup = productGroup;
        prevVariantLabel = variantLabel;
        return;
      }

      if (productGroup !== prevProductGroup) {
        row.classList.add("service-inventory-product-separator");
      } else if (variantLabel !== prevVariantLabel) {
        row.classList.add("service-inventory-variant-separator");
      }

      if (variantLabel !== prevVariantLabel) {
        bandIndex += 1;
        if (hostCountCol !== -1 && cells.length > hostCountCol) {
          cells[hostCountCol].textContent = hostCountDisplay;
        }
      }

      row.classList.add(bandIndex % 2 === 0 ? "service-inventory-variant-band-even" : "service-inventory-variant-band-odd");
      prevProductGroup = productGroup;
      prevVariantLabel = variantLabel;
    });
  }

  function initializeNestedInventoryTable(tableElement, scopeController) {
    if (!tableElement || !tableEngine) {
      return null;
    }

    const existing = tableEngine.getInstance(tableElement);
    if (existing) {
      refreshServiceInventoryNestedTableGrouping(tableElement);
      return existing;
    }

    const exportName = tableElement.getAttribute("data-export-name") || "nmapview-service-details";
    const buttons = ui.buildStandardExportButtons(
      exportName,
      ui.buildServiceTargetCopySpecs(row => {
        const rawPorts = (row.getAttribute("data-ports") || "").trim();
        const serviceName = (row.getAttribute("data-service") || "").trim();
        const isTls = row.getAttribute("data-tls") === "true";
        const ports = rawPorts
          ? rawPorts.split(",").map(p => p.trim().split("/")[0]).filter(Boolean).map(port => ({ port, serviceName, isTls }))
          : [];
        const rawCpes = row.getAttribute("data-cpes") || "";
        const cpes = rawCpes ? rawCpes.split("\n").map(c => c.trim()).filter(Boolean) : [];
        return {
          address: row.getAttribute("data-address") || "",
          hostname: row.getAttribute("data-hostname") || "",
          ports,
          cpes
        };
      }),
      scopeController
    );

    const api = tableEngine.createTable(tableElement, {
      paging: false,
      searching: true,
      info: true,
      ordering: true,
      order: [[0, "asc"], [2, "asc"]],
      numericColumns: [1],
      buttons,
      enableStickyHeader: false,
      wrapperClass: "service-inventory-host-table-wrapper"
    });

    if (api) {
      api.on("draw", () => refreshServiceInventoryNestedTableGrouping(tableElement));
    }
    refreshServiceInventoryNestedTableGrouping(tableElement);
    return api;
  }

  function formatVariantSummary(variants) {
    const knownCount = variants.filter(v => !v.isUnknown).length;
    const hasUnknown = variants.some(v => v.isUnknown);
    if (knownCount === 0) {
      return "Unknown";
    }
    return `${knownCount} Variant${knownCount === 1 ? "" : "s"}${hasUnknown ? " + Unknown" : ""}`;
  }

  function buildInventoryRowRecord(serviceRecord) {
    const nestedTerms = new Set();
    const variantAnchorIds = [];

    serviceRecord.variants.forEach(variant => {
      if (variant.anchorId) {
        variantAnchorIds.push(variant.anchorId);
      }
      const normLabel = utils.normalizeSearchValue(variant.label);
      const normGroup = utils.normalizeSearchValue(variant.productGroup);
      if (normLabel) nestedTerms.add(normLabel);
      if (normGroup) nestedTerms.add(normGroup);

      variant.hosts.forEach(hostRec => {
        const hostTlsTerms = utils.getTlsSearchTerms({
          isTls: serviceRecord.isTls,
          serviceName: serviceRecord.name,
          extrainfo: hostRec.extraInfoRecords.map(r => r.value).join(" "),
          scripts: hostRec.scripts
        });
        [
          hostRec.displayLabel,
          hostRec.address,
          hostRec.hostname,
          ...hostRec.ports,
          ...hostRec.extraInfoRecords.map(r => r.value),
          ...hostRec.httpDetails.flatMap(h => [h.title, h.server, h.location, h.stack, h.poweredBy]),
          ...hostRec.scripts.flatMap(s => [s.id, ...utils.evaluateSmbScriptFindings(s.id, s.output).map(f => f.text)]),
          ...(hostRec.diffStatuses || []).flatMap(st => {
            const meta = utils.getDiffStatusMeta(st);
            return meta ? [st, meta.label] : [st];
          }),
          ...hostTlsTerms
        ].map(utils.normalizeSearchValue).filter(Boolean).forEach(term => nestedTerms.add(term));
      });
    });

    const searchTerms = new Set([
      utils.normalizeSearchValue(serviceRecord.name),
      ...utils.getTlsSearchTerms({
        isTls: serviceRecord.isTls,
        serviceName: serviceRecord.name
      })
    ].filter(Boolean));
    nestedTerms.forEach(term => searchTerms.add(term));

    const hostCountText = `${serviceRecord.hostCount} Host${serviceRecord.hostCount === 1 ? "" : "s"}`;
    return {
      serviceRecord,
      name: serviceRecord.name,
      hostCount: serviceRecord.hostCount,
      summaryMeta: `${hostCountText} · ${formatVariantSummary(serviceRecord.variants)}`,
      variantAnchorIds,
      searchText: Array.from(searchTerms).join(" "),
      nestedSearchText: Array.from(nestedTerms).join(" ")
    };
  }

  function buildInventoryNestedTable(serviceRecord, nestedTableId, triageManager = null) {
    const nestedBody = el("tbody");

    serviceRecord.variants.forEach(variant => {
      let anchorAssigned = false;

      variant.hosts.forEach(hostRec => {
        const isFirstRow = !anchorAssigned;
        const rowAttrs = {
          dataset: {
            address: hostRec.address,
            hostname: hostRec.hostname || "",
            service: serviceRecord.name,
            tls: serviceRecord.isTls ? "true" : "false",
            ports: hostRec.ports.join(","),
            cpes: (hostRec.cpes || []).join("\n"),
            productGroup: variant.productGroup,
            variantLabel: variant.label,
            variantHostCountDisplay: String(variant.hostCount)
          }
        };
        if (!anchorAssigned) {
          rowAttrs.id = variant.anchorId;
          anchorAssigned = true;
        }

        const portsCell = el("td", { className: "cell-mono" });
        hostRec.ports.forEach((portLabel, idx) => {
          const [portNum] = portLabel.split("/");
          if (idx > 0) {
            portsCell.appendChild(document.createTextNode(", "));
          }
          portsCell.appendChild(
            utils.createEndpointLink(hostRec.address, portNum, serviceRecord.name, serviceRecord.isTls, portLabel)
          );
        });

        const disclosure = ui.renderDetailsDisclosure({
          extraInfoRecords: hostRec.extraInfoRecords,
          httpDetails: hostRec.httpDetails,
          vulnersRecords: hostRec.vulnersRecords,
          scripts: hostRec.scripts,
          hostLabel: hostRec.displayLabel
        });

        const exportText = modelApi.formatDetailsExportText({
          extraInfoRecords: hostRec.extraInfoRecords,
          httpDetails: hostRec.httpDetails,
          vulnersRecords: hostRec.vulnersRecords,
          scripts: hostRec.scripts
        });

        const invTriageControls = triageManager && hostRec.address
          ? triageManager.createInlineControls(
            `host:${hostRec.address}`,
            hostRec.hostname ? `${hostRec.address} (${hostRec.hostname})` : hostRec.address,
            "host"
          )
          : null;

        nestedBody.appendChild(
          el("tr", rowAttrs,
            el("td", null,
              el("a", { className: "service-inventory-bucket-label", href: `#${variant.anchorId}` }, variant.label)
            ),
            el("td", { className: "cell-mono", dataset: { order: String(variant.hostCount), search: String(variant.hostCount) } },
              isFirstRow ? String(variant.hostCount) : ""
            ),
            el("td", null,
              el("span", { className: "host-address-cell-content" },
                el("a", { className: "service-inventory-host-link", href: `#${utils.hostAnchorId(hostRec.address)}` }, hostRec.displayLabel),
                ...(hostRec.diffStatuses || []).map(st => ui.renderDiffBadge(st)),
                invTriageControls
              )
            ),
            portsCell,
            el("td", { dataset: { export: exportText } }, disclosure)
          )
        );
      });
    });

    const hostTable = el("table", {
      className: "service-inventory-host-table",
      id: nestedTableId,
      dataset: { exportName: `nmapview-service-${utils.sanitizeFilename(serviceRecord.name)}` }
    },
      el("thead", null,
        el("tr", null,
          el("th", { className: "service-inventory-host-bucket-column" }, "Product"),
          el("th", { className: "service-inventory-host-count-column" },
            el("span", { title: "Unique in-scope hosts in this product/version variant." }, "Host Count")
          ),
          el("th", { className: "service-inventory-host-column" }, "Host"),
          el("th", { className: "service-inventory-host-ports-column" }, "Port(s)"),
          el("th", { className: "service-inventory-host-service-column" }, "Details")
        )
      ),
      nestedBody
    );

    refreshServiceInventoryNestedTableGrouping(hostTable);
    return hostTable;
  }

  function createInventoryServiceDetails(rec, scopeController, nextNestedId, triageManager = null) {
    const bodyDiv = el("div", { className: "service-inventory-service-body" });
    const diffCounts = rec.serviceRecord && rec.serviceRecord.diffCounts;
    const diffPills = [];
    if (diffCounts) {
      if (diffCounts.added > 0) {
        diffPills.push(el("span", { className: "diff-badge is-diff-added is-compact", title: `${diffCounts.added} added` }, `+${diffCounts.added}`));
      }
      if (diffCounts.improved > 0) {
        diffPills.push(el("span", { className: "diff-badge is-diff-improved is-compact", title: `${diffCounts.improved} improved` }, `−${diffCounts.improved}`));
      }
      if (diffCounts.changed > 0) {
        diffPills.push(el("span", { className: "diff-badge is-diff-changed is-compact", title: `${diffCounts.changed} changed` }, `~${diffCounts.changed}`));
      }
    }

    const details = el("details", {
      className: "service-inventory-service-details",
      dataset: { nestedRendered: "false" }
    },
      el("summary", { className: "service-inventory-service-summary" },
        el("div", { className: "service-inventory-summary-line" },
          el("span", { className: "service-inventory-service-title" }, rec.name),
          el("span", { className: "service-inventory-service-meta" }, rec.summaryMeta),
          diffPills.length > 0 ? el("span", { className: "inventory-diff-counts" }, diffPills) : null
        )
      ),
      bodyDiv
    );

    function materializeNestedTable() {
      let hostTable = bodyDiv.querySelector(".service-inventory-host-table");
      if (details.dataset.nestedRendered !== "true" || !hostTable) {
        clearEl(bodyDiv);
        hostTable = buildInventoryNestedTable(rec.serviceRecord, nextNestedId(), triageManager);
        bodyDiv.appendChild(hostTable);
        details.dataset.nestedRendered = "true";
      }
      initializeNestedInventoryTable(hostTable, scopeController);
      if (triageManager && typeof triageManager.syncAllControls === "function") {
        triageManager.syncAllControls();
      }
      if (ui && typeof ui.applyActiveHighlightsToNode === "function") {
        ui.applyActiveHighlightsToNode(bodyDiv);
      }
      return hostTable;
    }

    details._materializeNestedTable = materializeNestedTable;
    details._variantAnchorIds = rec.variantAnchorIds;
    details._nestedSearchText = rec.nestedSearchText;

    details.addEventListener("toggle", () => {
      if (!details.open) {
        return;
      }
      materializeNestedTable();
    });

    return details;
  }

  function createServiceInventoryDtSpec(records, scopeController, triageManager = null) {
    let nestedIdx = 0;
    const nextNestedId = () => {
      nestedIdx += 1;
      return `serviceInventoryNestedTable${nestedIdx}`;
    };

    const columns = [
      {
        data: null,
        className: "service-inventory-hosts-cell",
        render: (rec, type) => {
          if (type === "sort") return rec.hostCount;
          if (type === "filter") return rec.searchText;
          return "";
        },
        createdCell: (td, _cellData, rec) => {
          clearEl(td);
          td.dataset.order = String(rec.hostCount);
          td.dataset.search = rec.searchText;
          td.appendChild(createInventoryServiceDetails(rec, scopeController, nextNestedId, triageManager));
        }
      }
    ];

    return { data: records, columns };
  }

  function destroyNestedInventoryTables(tableElement) {
    if (!tableElement || !tableEngine) {
      return;
    }
    const nestedTables = new Set();
    tableElement.querySelectorAll(".service-inventory-host-table").forEach(tbl => nestedTables.add(tbl));
    const api = tableEngine.getInstance(tableElement);
    if (api) {
      api.getRenderedNodes().forEach(row => {
        if (row && typeof row.querySelectorAll === "function") {
          row.querySelectorAll(".service-inventory-host-table").forEach(tbl => nestedTables.add(tbl));
        }
      });
    }
    nestedTables.forEach(tbl => {
      const nestedApi = tableEngine.getInstance(tbl);
      if (nestedApi) {
        nestedApi.destroy();
      }
    });
  }

  function rebuildServiceInventoryTable(analytics, scopeController, triageManager = null) {
    const tableElement = document.getElementById("service-inventory");
    const tableBody = document.getElementById("serviceInventoryTableBody");
    if (!tableElement || !tableBody) {
      return;
    }

    let prevSearch = "";
    let prevOrder = null;
    if (tableEngine) {
      destroyNestedInventoryTables(tableElement);
      const existing = tableEngine.getInstance(tableElement);
      if (existing) {
        prevSearch = existing.getSearch();
        prevOrder = existing.getOrder();
        existing.destroy();
      }
    }

    clearEl(tableBody);

    const records = analytics.serviceInventory.map(buildInventoryRowRecord);
    const dtSpec = createServiceInventoryDtSpec(records, scopeController, triageManager);

    let outerApi = null;
    if (tableEngine) {
      outerApi = ui.initializeDataTable("#service-inventory", scopeController, dtSpec);
    } else {
      renderFallbackRowsFromSpec(tableBody, dtSpec);
    }

    // Mount "Toggle all" directly inside the Inventory table toolbar
    const oldToggleBtn = document.getElementById("toggle-all-service-inventory");
    if (oldToggleBtn) {
      oldToggleBtn.remove();
    }
    const toggleBtn = el("button", {
      type: "button",
      className: "btn btn-outline-secondary btn-sm",
      id: "toggle-all-service-inventory",
      "aria-controls": "serviceInventoryTableBody",
      "aria-expanded": "false",
      title: "Expand all visible service details"
    }, "Toggle all");

    const toolbarEnd = outerApi ? outerApi.toolbarEndEl : null;
    if (toolbarEnd) {
      toolbarEnd.appendChild(toggleBtn);
    } else {
      const headerCell = tableElement.querySelector("thead th");
      if (headerCell) {
        toggleBtn.classList.add("service-inventory-inline-toggle");
        headerCell.appendChild(toggleBtn);
      }
    }

    const toggleController = ui.bindToggleAllController({
      buttonId: "toggle-all-service-inventory",
      containerId: "serviceInventoryTableBody",
      itemSelector: "details.service-inventory-service-details",
      expandTitle: "Expand all visible service details",
      collapseTitle: "Collapse all visible service details",
      onBeforeOpenAll: items => {
        items.forEach(item => {
          if (typeof item._materializeNestedTable === "function") {
            item._materializeNestedTable();
          }
        });
      }
    });

    if (outerApi) {
      if (toggleController) {
        outerApi.on("draw", () => toggleController.syncLabel());
      }
      if (prevSearch) {
        outerApi.setSearch(prevSearch, false);
      }
      if (Array.isArray(prevOrder) && prevOrder.length > 0) {
        outerApi.setOrder(prevOrder, false);
      }
      outerApi.draw();
    }
  }

  function renderServiceInventorySection(model, analytics, scopeController, onPercentileToggle, triageManager = null) {
    const container = document.getElementById("section-serviceinventory");
    if (!container) {
      return;
    }

    const existingTable = document.getElementById("service-inventory");
    if (existingTable && tableEngine) {
      destroyNestedInventoryTables(existingTable);
      const existingApi = tableEngine.getInstance(existingTable);
      if (existingApi) {
        existingApi.destroy();
      }
    }
    if (charts && typeof charts.purgeChartsInContainer === "function") {
      charts.purgeChartsInContainer(container);
    }
    clearEl(container);

    container.appendChild(ui.renderSectionHeading("serviceinventory", "Inventory"));

    const isDiffReport = Boolean(model.diff && model.diff.isDiffReport);
    const hasDiffPorts = isDiffReport && model.hosts.some(h => h.ports.some(p => p.isDiffPort));
    const hasPorts = model.allOpenPorts.length > 0 ||
      hasDiffPorts ||
      (analytics.options.includeUdpOpenFiltered && model.allUdpOpenFilteredPorts.length > 0);

    if (!hasPorts) {
      container.appendChild(ui.renderEmptyState("No open services are available for the inventory view."));
      return;
    }

    container.appendChild(
      el("div", { className: "table-responsive" },
        el("table", {
          id: "service-inventory",
          className: "table table-hover table-bordered align-middle",
          role: "grid"
        },
          el("thead", { className: "table-light" },
            el("tr", null, el("th", { scope: "col" }, "Services"))
          ),
          el("tbody", { id: "serviceInventoryTableBody" })
        )
      )
    );

    container.appendChild(charts.createHostPortMatrixCard(onPercentileToggle));
    container.appendChild(charts.createServicePortHeatmapCard());

    rebuildServiceInventoryTable(analytics, scopeController, triageManager);
  }

  function formatHostHeaderLabel(host) {
    let label = host.address;
    if (host.mac) {
      label += host.vendor ? ` (${host.mac} - ${host.vendor})` : ` (${host.mac})`;
    }
    if (host.hostname) {
      label += ` - ${host.hostname}`;
    }
    return label;
  }

  function renderCpeLinkList(cpes) {
    if (!Array.isArray(cpes) || cpes.length === 0) {
      return null;
    }
    const children = [];
    cpes.forEach((cpe, idx) => {
      if (idx > 0) {
        children.push(", ");
      }
      children.push(el("span", { className: "cpe-list-item" }, utils.createNvdCpeLink(cpe)));
    });
    return el("span", { className: "cpe-list" }, children);
  }

  function buildHostDetailsBodyContent(host) {
    const bodyChildren = [];

    if (host.diff) {
      const hostDiffCallout = ui.renderDiffCallout(host.diff, { hostLevel: true });
      if (hostDiffCallout) {
        bodyChildren.push(hostDiffCallout);
      }
    }

    if (host.secondaryAddresses.length > 0) {
      bodyChildren.push(
        el("h4", { className: "fs-6" }, "Additional Addresses"),
        el("ul", null,
          host.secondaryAddresses.map(addr => el("li", null, addr))
        )
      );
    }

    if (host.hostnames.length > 0) {
      bodyChildren.push(
        el("h4", { className: "fs-6" }, "Hostnames"),
        el("ul", null,
          host.hostnames.map(item => el("li", null, item.type ? `${item.name} (${item.type})` : item.name))
        )
      );
    }

    const portsTbody = el("tbody");
    host.ports.forEach(port => {
      const scriptList = port.allScripts.length > 0
        ? el("ul", { className: "list-unstyled mb-0" },
          port.allScripts.map(script => {
            if (utils.isDiffScriptId(script.id) && port.diff) {
              return el("li", null, ui.renderDiffCallout(port.diff));
            }
            return el("li", null,
              el("div", { className: "host-script-header" },
                el("strong", null, script.id),
                ...ui.renderScriptFindingBadges(script)
              ),
              el("pre", { className: "bg-light p-2 rounded" }, script.output)
            );
          })
        )
        : null;

      const stateCellContent = port.diff
        ? el("span", { className: "host-state-cell-content" },
          port.isRemediatedPort ? ui.renderStateBadge(port.state, false, { isRemediated: true }) : port.state,
          ui.renderDiffBadge(port.diff)
        )
        : port.state;

      portsTbody.appendChild(
        el("tr", port.diff ? { className: `is-diff-row-${port.diff.status}` } : null,
          el("td", { className: "cell-mono" },
            utils.createEndpointLink(host.address, port.portid, port.service.displayName, port.service.isTls, port.portid)
          ),
          el("td", null, ui.renderProtocolBadge(port.protocol)),
          el("td", null, stateCellContent),
          el("td", null, port.reason),
          el("td", null, port.service.displayName),
          el("td", null, port.service.product),
          el("td", null, port.service.version),
          el("td", null, port.service.extrainfo),
          el("td", { className: "cell-mono" }, renderCpeLinkList(port.service.cpes)),
          el("td", null, scriptList)
        )
      );
    });

    bodyChildren.push(
      el("h4", { className: "fs-6" }, "Ports"),
      el("div", { className: "table-responsive" },
        el("table", { className: "table table-striped table-bordered align-middle" },
          el("thead", { className: "table-light" },
            el("tr", null,
              el("th", null, "Port"),
              el("th", null, "Protocol"),
              el("th", null, "State"),
              el("th", null, "Reason"),
              el("th", null, "Service"),
              el("th", null, "Product"),
              el("th", null, "Version"),
              el("th", null, "Extra Info"),
              el("th", null, "CPE"),
              el("th", null, "Scripts")
            )
          ),
          portsTbody
        )
      )
    );

    const regularHostScripts = host.diff
      ? host.hostscripts.filter(script => !utils.isDiffScriptId(script.id))
      : host.hostscripts;

    if (regularHostScripts.length > 0) {
      bodyChildren.push(
        el("h4", { className: "fs-6 mt-4" }, "Host Scripts"),
        el("ul", { className: "list-unstyled mb-0 host-scripts-list" },
          regularHostScripts.map(script =>
            el("li", null,
              el("div", { className: "host-script-header" },
                el("strong", null, script.id),
                ...ui.renderScriptFindingBadges(script)
              ),
              el("pre", { className: "bg-light p-2 rounded" }, script.output)
            )
          )
        )
      );
    }

    if (host.topOsMatches.length > 0) {
      bodyChildren.push(el("h4", { className: "fs-6 mt-4" }, "Operating System Detection"));
      host.topOsMatches.forEach(match => {
        bodyChildren.push(el("h5", null, `OS Details: ${match.name} (${match.accuracy}%)`));
        match.classes.forEach(cls => {
          const running = [cls.vendor, cls.osfamily, cls.osgen].filter(Boolean).join(" ");
          const osCpeLine = cls.cpes.length > 0
            ? [el("br"), el("strong", null, "OS CPE:"), " ", renderCpeLinkList(cls.cpes)]
            : [];
          bodyChildren.push(
            el("p", null,
              el("strong", null, "Device Type:"), " ", cls.type || "N/A", el("br"),
              el("strong", null, "Running:"), " ", `${running || "N/A"}${cls.accuracy ? ` (${cls.accuracy}%)` : ""}`,
              ...osCpeLine
            )
          );
        });
      });
    }

    return bodyChildren;
  }

  let activeHostLookup = new Map();

  function materializeHostDetailsBody(detailsEl) {
    if (!detailsEl) {
      return;
    }
    const body = detailsEl.querySelector(".host-entry-body");
    if (!body || body.dataset.rendered === "true") {
      return;
    }
    const address = utils.normalizeHostAddress(detailsEl.dataset.address);
    const host = activeHostLookup.get(address);
    if (!host) {
      return;
    }
    clearEl(body);
    buildHostDetailsBodyContent(host).forEach(child => body.appendChild(child));
    body.dataset.rendered = "true";
    if (ui && typeof ui.applyActiveHighlightsToNode === "function") {
      ui.applyActiveHighlightsToNode(body);
    }
  }

  function renderHostDetailsSection(model, triageManager) {
    const container = document.getElementById("section-onlinehosts");
    if (!container) {
      return;
    }
    clearEl(container);
    activeHostLookup = model.hostsByAddress;
    ui.setHostBodyMaterializer(materializeHostDetailsBody);

    container.appendChild(ui.renderSectionHeading("onlinehosts", "Details"));

    const isDiffReport = Boolean(model.diff && model.diff.isDiffReport);
    const detailHosts = isDiffReport
      ? model.hosts.filter(h => h.isUp || Boolean(h.diff))
      : model.upHosts;

    if (detailHosts.length === 0) {
      container.appendChild(ui.renderEmptyState("No hosts are marked as up in this scan."));
      return;
    }

    container.appendChild(
      el("div", { className: "host-controls mb-3" },
        el("button", {
          type: "button",
          className: "btn btn-outline-secondary btn-sm",
          id: "toggle-all-hosts",
          "aria-controls": "onlinehosts-list",
          "aria-expanded": "false",
          title: "Expand all visible host details"
        }, "Toggle all")
      )
    );

    const hostList = el("div", { className: "host-list", id: "onlinehosts-list" });
    detailHosts.forEach(host => {
      const anchorId = utils.hostAnchorId(host.address);
      const slug = anchorId.replace(/^onlinehosts-/, "");
      const triageControls = triageManager && host.address
        ? triageManager.createInlineControls(
          `host:${host.address}`,
          host.hostname ? `${host.address} (${host.hostname})` : host.address,
          "host"
        )
        : null;
      const hostDiffBadge = host.diff ? ui.renderDiffBadge(host.diff, { hostLevel: true }) : null;

      const entry = el("details", {
        className: host.diff ? `host-entry is-diff-entry-${host.diff.status}` : "host-entry",
        id: `host-entry-${slug}`,
        dataset: { address: host.address }
      },
        el("summary", { className: "host-entry-summary" },
          el("span", { className: "host-entry-anchor", id: anchorId }),
          el("span", { className: "host-entry-label" }, formatHostHeaderLabel(host)),
          hostDiffBadge,
          triageControls
        ),
        el("div", { className: "host-entry-body", dataset: { rendered: "false" } })
      );

      // Lazy-render Host Details body on first toggle open!
      entry.addEventListener("toggle", () => {
        if (entry.open) {
          materializeHostDetailsBody(entry);
        }
      });

      hostList.appendChild(entry);
    });

    container.appendChild(hostList);
    bindHostDetailsToggle();
  }

  function bindHostDetailsToggle() {
    ui.bindToggleAllController({
      buttonId: "toggle-all-hosts",
      containerId: "onlinehosts-list",
      itemSelector: "details.host-entry",
      expandTitle: "Expand all visible host details",
      collapseTitle: "Collapse all visible host details",
      onBeforeOpenAll: items => items.forEach(materializeHostDetailsBody)
    });
  }

  function updateHostDetailsVisibility(scopeController) {
    document.querySelectorAll("#onlinehosts-list details.host-entry").forEach(entry => {
      const address = utils.normalizeHostAddress(entry.dataset.address);
      const visible = !address || !scopeController || scopeController.isInScope(address);
      entry.hidden = !visible;
      if (!visible) {
        entry.open = false;
      }
    });
    bindHostDetailsToggle();
  }

  NmapView.sections = {
    buildHostOverviewRowRecord,
    buildOpenServiceRowRecord,
    buildInventoryRowRecord,
    populateHostScopeCell,
    renderSummarySection,
    updateSummaryMetrics,
    renderHostOverviewSection,
    updateHostOverviewRarity,
    renderOpenServicesSection,
    refreshOpenServicesForScope,
    renderServiceInventorySection,
    rebuildServiceInventoryTable,
    renderHostDetailsSection,
    materializeHostDetailsBody,
    updateHostDetailsVisibility
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
