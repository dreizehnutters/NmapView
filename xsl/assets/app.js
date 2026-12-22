(function (root) {
  "use strict";

  const NmapView = (root.NmapView = root.NmapView || {});
  const { CONFIG, utils, model: modelApi, tableEngine, triage: triageApi, ui, charts, sections } = NmapView;

  async function readEmbeddedScanData() {
    const dataNode = document.getElementById("nmapData");
    if (!dataNode) {
      return { meta: {}, hosts: [] };
    }
    const mimeType = (dataNode.getAttribute("type") || "application/json").trim();
    return utils.decodeEmbeddedScanPayload(dataNode.textContent || "", mimeType);
  }

  function renderPayloadDecodeError(error) {
    const message = error && error.message ? error.message : "Could not decode embedded scan payload.";
    const banner = document.getElementById("reportErrorBanner");
    if (banner) {
      utils.clearEl(banner);
      banner.hidden = false;
      banner.appendChild(
        utils.el("div", { className: "report-error-content" },
          utils.el("strong", null, "Report Data Error: "),
          message
        )
      );
    }
    document.body.classList.remove("report-initializing");
    ui.setReportLoadingOverlayVisible(false);
  }

  function createHostScopeController(initialAddresses, onApplyScope) {
    const state = {
      allHosts: new Set(initialAddresses),
      selectedHosts: new Set(initialAddresses),
      pendingSelectedHosts: new Set(initialAddresses),
      dirty: false,
      redrawInProgress: false
    };

    function getOverviewTableContext() {
      const overviewTable = document.getElementById("table-overview");
      if (!overviewTable) {
        return { table: null, api: null, scopeColIdx: 11 };
      }
      const headers = Array.from(overviewTable.querySelectorAll("thead th"));
      const idx = headers.findIndex(th => th.classList.contains("host-scope-column"));
      const api = tableEngine ? tableEngine.getInstance(overviewTable) : null;
      return { table: overviewTable, api, scopeColIdx: idx !== -1 ? idx : 11 };
    }

    function getVisibleOverviewAddresses() {
      const { api } = getOverviewTableContext();
      if (api) {
        const appliedIndexes = api.getAppliedIndexes();
        const addresses = [];
        for (let i = 0; i < appliedIndexes.length; i += 1) {
          const item = api.getRowData(appliedIndexes[i]);
          const node = api.getRowNode(appliedIndexes[i]);
          const addr = utils.normalizeHostAddress((item && item.address) || (node && node.dataset && node.dataset.address));
          if (addr) {
            addresses.push(addr);
          }
        }
        return addresses;
      }
      return ui.getTableRows("table-overview", { searchApplied: true, requireAddress: true })
        .map(row => utils.normalizeHostAddress(row.dataset.address))
        .filter(Boolean);
    }

    const controller = {
      get selectedHosts() {
        return state.selectedHosts;
      },
      resetHosts(addresses, options = {}) {
        const nextAll = new Set(addresses);
        const { preserveCustomScope = false } = options;
        const hadCustomSelected = preserveCustomScope && state.allHosts.size > 0 && !utils.setEquals(state.selectedHosts, state.allHosts);
        const hadCustomPending = preserveCustomScope && state.allHosts.size > 0 && !utils.setEquals(state.pendingSelectedHosts, state.allHosts);

        state.allHosts = nextAll;
        if (hadCustomSelected) {
          state.selectedHosts = new Set([...state.selectedHosts].filter(addr => nextAll.has(addr)));
        } else {
          state.selectedHosts = new Set(nextAll);
        }
        if (hadCustomPending) {
          state.pendingSelectedHosts = new Set([...state.pendingSelectedHosts].filter(addr => nextAll.has(addr)));
        } else {
          state.pendingSelectedHosts = new Set(state.selectedHosts);
        }
        state.dirty = !utils.setEquals(state.pendingSelectedHosts, state.selectedHosts);
      },
      isInScope(address) {
        const normalized = utils.normalizeHostAddress(address);
        if (!normalized) {
          return false;
        }
        if (state.allHosts.size === 0) {
          return true;
        }
        return state.selectedHosts.has(normalized);
      },
      isPendingInScope(address) {
        const normalized = utils.normalizeHostAddress(address);
        if (!normalized) {
          return false;
        }
        if (state.allHosts.size === 0) {
          return true;
        }
        return state.pendingSelectedHosts.has(normalized);
      },
      hasCustomScope() {
        return state.allHosts.size > 0 && !utils.setEquals(state.selectedHosts, state.allHosts);
      },
      syncSummaryAndButton() {
        const summary = document.getElementById("hostScopeSummary");
        if (summary) {
          const count = state.pendingSelectedHosts.size;
          const total = state.allHosts.size;
          summary.textContent = `${count} of ${total} host${total === 1 ? "" : "s"} selected${state.dirty ? " · apply pending" : ""}`;
        }

        const applyBtn = document.getElementById("applyHostScopeButton");
        if (applyBtn) {
          applyBtn.disabled = !state.dirty || state.redrawInProgress;
        }
      },
      syncRowState(row) {
        if (!row) {
          return;
        }
        const addr = utils.normalizeHostAddress(row.dataset.address);
        const checkbox = row.querySelector(".host-scope-checkbox");
        const scopeCell = checkbox ? checkbox.closest(".host-scope-cell") : null;
        const selected = !addr || state.pendingSelectedHosts.has(addr);

        row.classList.toggle("host-scope-excluded", Boolean(addr) && !selected);
        if (checkbox) {
          checkbox.checked = selected;
        }
        if (scopeCell) {
          scopeCell.dataset.order = selected ? "1" : "0";
          scopeCell.dataset.search = selected ? "Included" : "Excluded";
        }
      },
      syncControls(options = {}) {
        const { changedRow = null, invalidateAll = true } = options;
        const { api, scopeColIdx } = getOverviewTableContext();

        if (api) {
          if (changedRow) {
            const rowIdx = api.getRowIndex(changedRow);
            const rec = rowIdx !== -1 ? api.getRowData(rowIdx) : null;
            const addr = utils.normalizeHostAddress((rec && rec.address) || changedRow.dataset.address);
            const selected = !addr || state.pendingSelectedHosts.has(addr);
            if (rec && typeof rec === "object") {
              rec.scopeIncluded = selected;
            }
            if (rowIdx !== -1) {
              api.invalidateCell(rowIdx, scopeColIdx);
            }
            controller.syncRowState(changedRow);
            controller.syncSummaryAndButton();
            return;
          }

          api.getAllIndexes().forEach(idx => {
            const rec = api.getRowData(idx);
            if (rec && typeof rec === "object") {
              const addr = utils.normalizeHostAddress(rec.address);
              rec.scopeIncluded = !addr || state.pendingSelectedHosts.has(addr);
            }
          });

          if (invalidateAll) {
            api.invalidateColumn(scopeColIdx);
          }

          api.getRenderedNodes().forEach(rowNode => {
            controller.syncRowState(rowNode);
          });

          if (invalidateAll) {
            api.draw();
          }
          controller.syncSummaryAndButton();
          return;
        }

        if (changedRow) {
          controller.syncRowState(changedRow);
          controller.syncSummaryAndButton();
          return;
        }

        const rows = ui.getTableRows("table-overview", { requireAddress: true });
        rows.forEach(row => controller.syncRowState(row));
        controller.syncSummaryAndButton();
      },
      bindEvents() {
        const table = document.getElementById("table-overview");
        if (!table || table.dataset.hostScopeInitialized === "true") {
          return;
        }

        table.addEventListener("change", event => {
          const checkbox = event.target instanceof Element ? event.target.closest(".host-scope-checkbox") : null;
          if (!checkbox) {
            return;
          }
          const addr = utils.normalizeHostAddress(checkbox.dataset.address);
          if (!addr) {
            return;
          }
          if (checkbox.checked) {
            state.pendingSelectedHosts.add(addr);
          } else {
            state.pendingSelectedHosts.delete(addr);
          }
          state.dirty = !utils.setEquals(state.pendingSelectedHosts, state.selectedHosts);
          controller.syncControls({ changedRow: checkbox.closest("tr") });
        });

        const selectVisibleBtn = document.getElementById("selectVisibleHostsButton");
        if (selectVisibleBtn) {
          selectVisibleBtn.addEventListener("click", () => {
            getVisibleOverviewAddresses().forEach(addr => state.pendingSelectedHosts.add(addr));
            state.dirty = !utils.setEquals(state.pendingSelectedHosts, state.selectedHosts);
            controller.syncControls();
          });
        }

        const clearVisibleBtn = document.getElementById("clearVisibleHostsButton");
        if (clearVisibleBtn) {
          clearVisibleBtn.addEventListener("click", () => {
            getVisibleOverviewAddresses().forEach(addr => state.pendingSelectedHosts.delete(addr));
            state.dirty = !utils.setEquals(state.pendingSelectedHosts, state.selectedHosts);
            controller.syncControls();
          });
        }

        const applyBtn = document.getElementById("applyHostScopeButton");
        if (applyBtn) {
          applyBtn.addEventListener("click", () => {
            if (state.redrawInProgress) {
              return;
            }
            state.selectedHosts = new Set(state.pendingSelectedHosts);
            state.dirty = false;
            state.redrawInProgress = true;
            controller.syncSummaryAndButton();

            ui.setReportLoadingOverlayVisible(true, "Updating Report");
            onApplyScope(() => {
              state.redrawInProgress = false;
              controller.syncSummaryAndButton();
              ui.setReportLoadingOverlayVisible(false, "Preparing Report");
            });
          });
        }

        controller.syncSummaryAndButton();
        table.dataset.hostScopeInitialized = "true";
      }
    };

    return controller;
  }

  function finalizeInitialization() {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        document.body.classList.remove("report-initializing");
        ui.setReportLoadingOverlayVisible(false);
        ui.navigateToInitialHash();
      });
    });
  }

  async function boot() {
    let rawData;
    try {
      rawData = await readEmbeddedScanData();
    } catch (error) {
      if (typeof console !== "undefined" && typeof console.error === "function") {
        console.error("Failed to decode embedded NmapView scan data:", error);
      }
      renderPayloadDecodeError(error);
      return;
    }
    let minServiceConf = CONFIG.MIN_SERVICE_CONF;
    let scanModel = modelApi.buildScanModel(rawData, { minServiceConf });
    if (scanModel.targetLabel) {
      document.title = `${scanModel.targetLabel} · NmapView`;
    }
    const triageManager = triageApi.createTriageManager(scanModel);

    const reportOptions = {
      includeDownHosts: scanModel.upHosts.length === 0 && scanModel.downHosts.length > 0,
      includeUdpOpenFiltered: false
    };

    let currentAnalytics = modelApi.computeScopedAnalytics(scanModel, null, reportOptions);

    const onPercentileToggle = () => {
      charts.renderPortHostMatrix(currentAnalytics, { displayModeBar: false, scrollZoom: false });
    };

    const scopeController = createHostScopeController(
      currentAnalytics.overviewHosts.map(h => h.address).filter(Boolean),
      done => {
        currentAnalytics = modelApi.computeScopedAnalytics(scanModel, scopeController.selectedHosts, reportOptions);
        sections.updateHostDetailsVisibility(scopeController);

        window.requestAnimationFrame(() => {
          sections.refreshOpenServicesForScope(currentAnalytics);
          sections.updateSummaryMetrics(currentAnalytics);
          sections.updateHostOverviewRarity(currentAnalytics, scopeController);

          window.requestAnimationFrame(() => {
            sections.rebuildServiceInventoryTable(currentAnalytics, scopeController, triageManager);

            window.requestAnimationFrame(() => {
              charts.renderAllVisualizations(currentAnalytics);
              ui.syncDataTableFixedHeaders();
              ui.reapplyActiveHighlights({ silent: true, preserveExpansion: true });
              done();
            });
          });
        });
      }
    );

    function captureTableSearchState() {
      const searches = {};
      if (!tableEngine) {
        return searches;
      }
      ["#table-overview", "#table-services", "#service-inventory"].forEach(selector => {
        const table = document.querySelector(selector);
        const api = tableEngine.getInstance(table);
        if (api) {
          searches[selector] = api.getSearch();
        }
      });
      return searches;
    }

    function renderAllReportSections(options = {}) {
      const { preserveState = false } = options;
      const savedSearches = preserveState ? captureTableSearchState() : {};
      const isDiffReport = Boolean(scanModel.diff && scanModel.diff.isDiffReport);
      const nextOverviewHosts = reportOptions.includeDownHosts
        ? scanModel.hosts
        : (isDiffReport ? scanModel.hosts.filter(h => h.isUp || Boolean(h.diff)) : scanModel.upHosts);
      scopeController.resetHosts(
        nextOverviewHosts.map(h => h.address).filter(Boolean),
        { preserveCustomScope: preserveState }
      );
      const activeScope = scopeController.hasCustomScope() ? scopeController.selectedHosts : null;
      currentAnalytics = modelApi.computeScopedAnalytics(scanModel, activeScope, reportOptions);

      sections.renderSummarySection(scanModel, currentAnalytics);
      const overviewDtSpec = sections.renderHostOverviewSection(scanModel, currentAnalytics, triageManager, scopeController);
      const servicesDtSpec = sections.renderOpenServicesSection(scanModel, currentAnalytics, triageManager);
      sections.renderServiceInventorySection(scanModel, currentAnalytics, scopeController, onPercentileToggle, triageManager);
      sections.renderHostDetailsSection(scanModel, triageManager);
      sections.updateHostDetailsVisibility(scopeController);

      const servicesApi = ui.initializeDataTable("#table-services", scopeController, servicesDtSpec || {});
      const overviewApi = ui.initializeDataTable("#table-overview", scopeController, overviewDtSpec || {});
      [overviewApi, servicesApi].forEach(api => {
        if (api) {
          api.on("draw", () => triageManager.syncAllControls());
        }
      });

      scopeController.bindEvents();
      if (activeScope) {
        ui.refreshServiceDropdownFilter(currentAnalytics);
        ui.refreshServicesDiffFilter(currentAnalytics);
        if (servicesApi) {
          servicesApi.draw();
        }
      }

      if (preserveState) {
        if (overviewApi && savedSearches["#table-overview"]) {
          overviewApi.setSearch(savedSearches["#table-overview"], true);
        }
        if (servicesApi && savedSearches["#table-services"]) {
          servicesApi.setSearch(savedSearches["#table-services"], true);
        }
        const invTable = document.getElementById("service-inventory");
        const invApi = tableEngine ? tableEngine.getInstance(invTable) : null;
        if (savedSearches["#service-inventory"] && invApi) {
          invApi.setSearch(savedSearches["#service-inventory"], true);
        }
      }

      ui.initializeDensityToggle();
      ui.initializeKeywordHighlighter();
      charts.renderAllVisualizations(currentAnalytics);
      charts.initializeCollapsibleVisualizations();
      triageManager.syncAllControls();
      ui.reapplyActiveHighlights({ silent: true, preserveExpansion: true });
    }

    function rebuildForReportOptions() {
      ui.setReportLoadingOverlayVisible(true, "Updating Report");
      window.requestAnimationFrame(() => {
        renderAllReportSections({ preserveState: true });
        ui.syncDataTableFixedHeaders();
        ui.setReportLoadingOverlayVisible(false, "Preparing Report");
      });
    }

    // Pin initial view to summary
    const summaryEl = document.getElementById("summary");
    if (summaryEl) {
      ui.scrollToReportTarget(summaryEl);
    } else {
      window.scrollTo(0, 0);
    }

    // Initialize settings & theme before initial render so charts match saved theme
    triageManager.initializeUi();
    ui.initializeThemeToggle(() => {
      if (currentAnalytics) {
        charts.renderAllVisualizations(currentAnalytics);
      }
    });

    const includeDownToggle = document.getElementById("settingIncludeDownHosts");
    if (includeDownToggle) {
      includeDownToggle.checked = reportOptions.includeDownHosts;
      includeDownToggle.addEventListener("change", () => {
        reportOptions.includeDownHosts = includeDownToggle.checked;
        rebuildForReportOptions();
      });
    }

    const includeUdpToggle = document.getElementById("settingIncludeUdpOpenFiltered");
    if (includeUdpToggle) {
      includeUdpToggle.checked = reportOptions.includeUdpOpenFiltered;
      includeUdpToggle.addEventListener("change", () => {
        reportOptions.includeUdpOpenFiltered = includeUdpToggle.checked;
        rebuildForReportOptions();
      });
    }

    const confSelect = document.getElementById("settingMinServiceConf");
    if (confSelect) {
      utils.clearEl(confSelect);
      for (let val = 0; val <= 9; val += 1) {
        confSelect.appendChild(utils.el("option", { value: String(val) }, String(val)));
      }
      confSelect.value = String(minServiceConf);
      confSelect.addEventListener("change", () => {
        const parsed = Number.parseInt(confSelect.value, 10);
        minServiceConf = Number.isFinite(parsed) ? parsed : CONFIG.MIN_SERVICE_CONF;
        scanModel = modelApi.buildScanModel(rawData, { minServiceConf });
        ui.updateAboutConfThresholdText(minServiceConf);
        rebuildForReportOptions();
      });
    }

    const expandAllBtn = document.getElementById("expandAllReportButton");
    if (expandAllBtn) {
      expandAllBtn.addEventListener("click", () => ui.setAllReportExpanded(true));
    }

    const collapseAllBtn = document.getElementById("collapseAllReportButton");
    if (collapseAllBtn) {
      collapseAllBtn.addEventListener("click", () => ui.setAllReportExpanded(false));
    }

    renderAllReportSections();

    // One-time global initializers
    ui.initializeSectionNav();
    ui.initializeAboutDialog();
    ui.initializeCpeCopy();
    ui.initializeTableRowCopy();
    ui.initializeSlashSearchShortcut();
    ui.initializeBackToTopButton();
    ui.initializeAnchorNavigation();
    charts.initializePlotExportButtons(scanModel);

    if (document.readyState === "complete") {
      finalizeInitialization();
    } else {
      window.addEventListener("load", finalizeInitialization, { once: true });
    }
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", boot, { once: true });
    } else {
      boot();
    }
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
