(function (root) {
  "use strict";

  const NmapView = (root.NmapView = root.NmapView || {});
  const { CONFIG, utils } = NmapView;
  const { el, clearEl } = utils;
  const SVG_NS = "http://www.w3.org/2000/svg";

  function isDarkThemeActive() {
    return typeof document !== "undefined" && document.documentElement.dataset.theme === "dark";
  }

  function getCssVar(name, fallback) {
    if (typeof window === "undefined" || typeof document === "undefined") {
      return fallback;
    }
    const value = window.getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return value || fallback;
  }

  function getPlotTheme() {
    const dark = isDarkThemeActive();
    const paperBg = getCssVar("--report-surface", dark ? "#161b22" : "#ffffff");
    const surfaceMuted = getCssVar("--report-surface-muted", dark ? "#1c2128" : "#f8fafc");
    const textColor = getCssVar("--report-text", dark ? "#e6edf3" : "#0f172a");
    const mutedColor = getCssVar("--report-muted", dark ? "#8b949e" : "#64748b");
    const lineColor = dark ? "#484f58" : "#94a3b8";
    const guideColor = dark ? "#30363d" : "#e2e8f0";
    const zeroCellColor = dark ? "#1c2128" : "#f1f5f9";
    const fontFamily = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

    return {
      dark,
      paperBg,
      surfaceMuted,
      textColor,
      mutedColor,
      lineColor,
      guideColor,
      zeroCellColor,
      fontFamily
    };
  }

  function svgEl(tag, attrs, ...children) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs && typeof attrs === "object") {
      Object.entries(attrs).forEach(([key, value]) => {
        if (value === undefined || value === null || value === false) {
          return;
        }
        if (key === "className") {
          node.setAttribute("class", String(value));
        } else if (key === "dataset" && typeof value === "object") {
          Object.entries(value).forEach(([dKey, dVal]) => {
            if (dVal !== undefined && dVal !== null) {
              node.dataset[dKey] = String(dVal);
            }
          });
        } else if (key === "style" && typeof value === "object") {
          Object.entries(value).forEach(([sKey, sVal]) => {
            if (sVal !== undefined && sVal !== null) {
              node.style[sKey] = String(sVal);
            }
          });
        } else {
          node.setAttribute(key, String(value));
        }
      });
    }

    const appendChild = child => {
      if (child === undefined || child === null || child === false) {
        return;
      }
      if (Array.isArray(child)) {
        child.forEach(appendChild);
      } else if (typeof child === "string" || typeof child === "number") {
        node.appendChild(document.createTextNode(String(child)));
      } else {
        node.appendChild(child);
      }
    };
    children.forEach(appendChild);
    return node;
  }

  function setChartCapNotice(container, message) {
    if (!container) {
      return;
    }
    const cardBody = container.closest(".visualization-card-body");
    if (!cardBody) {
      return;
    }
    let notice = cardBody.querySelector(".visualization-cap-notice");
    if (!message) {
      if (notice) {
        notice.remove();
      }
      return;
    }
    if (!notice) {
      notice = el("div", { className: "visualization-cap-notice", role: "status" });
      const scrollWrap = container.closest(".visualization-scroll-x") || container;
      cardBody.insertBefore(notice, scrollWrap);
    }
    notice.textContent = message;
  }

  function createSvgRoot(width, height, theme, ariaLabel) {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    const svg = svgEl("svg", {
      xmlns: SVG_NS,
      width: w,
      height: h,
      viewBox: `0 0 ${w} ${h}`,
      role: "img",
      "aria-label": ariaLabel || "Chart",
      className: "nmapview-svg-chart",
      dataset: { bgColor: theme.paperBg },
      style: {
        display: "block",
        fontFamily: theme.fontFamily
      }
    },
      svgEl("rect", {
        x: 0,
        y: 0,
        width: w,
        height: h,
        fill: theme.paperBg,
        className: "svg-chart-bg"
      })
    );
    return svg;
  }

  let sharedTooltipEl = null;
  let tooltipScrollBound = false;

  function ensureTooltipElement() {
    if (typeof document === "undefined") {
      return null;
    }
    if (!sharedTooltipEl || !document.body.contains(sharedTooltipEl)) {
      sharedTooltipEl = document.getElementById("nmapviewChartTooltip");
      if (!sharedTooltipEl) {
        sharedTooltipEl = el("div", {
          id: "nmapviewChartTooltip",
          className: "svg-chart-tooltip",
          role: "tooltip",
          hidden: true
        });
        document.body.appendChild(sharedTooltipEl);
      }
    }
    if (!tooltipScrollBound && typeof window !== "undefined") {
      tooltipScrollBound = true;
      window.addEventListener("scroll", hideTooltip, { passive: true });
      window.addEventListener("resize", hideTooltip, { passive: true });
    }
    return sharedTooltipEl;
  }

  function hideTooltip() {
    if (sharedTooltipEl) {
      sharedTooltipEl.hidden = true;
    }
  }

  function positionTooltip(event) {
    const tip = sharedTooltipEl;
    if (!tip || tip.hidden) {
      return;
    }
    const pad = 12;
    const offset = 14;
    const vw = window.innerWidth || document.documentElement.clientWidth || 1024;
    const vh = window.innerHeight || document.documentElement.clientHeight || 768;
    const rect = tip.getBoundingClientRect();

    let x = (event && typeof event.clientX === "number" ? event.clientX : 0) + offset;
    let y = (event && typeof event.clientY === "number" ? event.clientY : 0) + offset;

    if (x + rect.width + pad > vw) {
      x = Math.max(pad, x - rect.width - offset * 2);
    }
    if (y + rect.height + pad > vh) {
      y = Math.max(pad, y - rect.height - offset * 2);
    }
    x = Math.max(pad, Math.min(vw - rect.width - pad, x));
    y = Math.max(pad, Math.min(vh - rect.height - pad, y));

    tip.style.left = `${Math.round(x)}px`;
    tip.style.top = `${Math.round(y)}px`;
  }

  function showTooltip(lines, event) {
    const tip = ensureTooltipElement();
    if (!tip || !Array.isArray(lines) || lines.length === 0) {
      hideTooltip();
      return;
    }
    clearEl(tip);
    lines.filter(line => line !== null && line !== undefined && String(line).trim() !== "").forEach((line, idx) => {
      if (idx === 0) {
        tip.appendChild(el("div", { className: "svg-chart-tooltip-title" }, String(line)));
      } else {
        tip.appendChild(el("div", { className: "svg-chart-tooltip-line" }, String(line)));
      }
    });
    tip.hidden = false;
    positionTooltip(event);
  }

  function bindTooltip(targetNode, linesOrFn) {
    if (!targetNode) {
      return targetNode;
    }
    const resolveLines = () => (typeof linesOrFn === "function" ? linesOrFn() : linesOrFn);
    targetNode.addEventListener("pointerenter", event => {
      showTooltip(resolveLines(), event);
    });
    targetNode.addEventListener("pointermove", event => {
      positionTooltip(event);
    });
    targetNode.addEventListener("pointerleave", () => {
      hideTooltip();
    });
    return targetNode;
  }

  function computeUncommonPortThreshold(portHostCounts, percentile = CONFIG.UNCOMMON_PORT_PERCENTILE) {
    const counts = Object.values(portHostCounts || {})
      .map(value => Number(value))
      .filter(value => Number.isFinite(value) && value > 0);

    if (counts.length === 0) {
      return { threshold: 0, hasSpread: false };
    }

    const minCount = Math.min(...counts);
    const maxCount = Math.max(...counts);
    const rareTail = utils.clamp(1 - Number(percentile), 0, 1);
    const threshold = utils.calculatePercentile(counts, rareTail);
    return {
      threshold,
      hasSpread: maxCount > minCount
    };
  }

  function getDynamicTileSize(columns, rows, options = {}) {
    const winW = typeof window !== "undefined" ? window.innerWidth : 1280;
    const availableWidth = options.availableWidth || Math.max(winW - 220, 720);
    const minSize = options.minSize || 12;
    const maxSize = options.maxSize || 42;
    if (!columns || !rows) {
      return maxSize;
    }
    // Fill available horizontal width while keeping exact 1:1 squares and staying safely under browser SVG height limits (~32k px)
    const widthFit = Math.floor(availableWidth / columns);
    const safeHeightFit = Math.floor(28000 / rows);
    return utils.clamp(Math.min(widthFit, safeHeightFit), minSize, maxSize);
  }

  let latestAnalytics = null;
  let osTreemapDrillFamily = null;
  const openPortsSeriesVisibility = { TCP: true, UDP: true, Rarity: true };

  const PLOT_EXPORT_SLUGS = Object.freeze({
    openPortsPerHostChart: "open-ports-per-host",
    osTreemap: "os-distribution",
    serviceChart: "service-distribution",
    hostServiceGraph: "host-service-relationships",
    portHostMatrix: "host-port-matrix",
    protocolPortMatrix: "service-port-heatmap"
  });

  const OS_FAMILY_DARK_LEAF_COLORS = Object.freeze({
    linux: "#1e3a5f",
    windows: "#14453d",
    bsd: "#4a3714",
    macos: "#332559",
    network: "#13414e",
    unknown: "#2b3440"
  });

  function purgePlot(plotId, emptyMessage = "No data available for current scope.") {
    const element = document.getElementById(plotId);
    if (!element) {
      return;
    }
    hideTooltip();
    setChartCapNotice(element, "");
    clearEl(element);
    delete element.dataset.needsRender;
    element.style.height = "auto";
    element.style.width = "100%";
    if (emptyMessage) {
      element.appendChild(
        el("p", { className: "text-muted fst-italic mb-0 py-3 text-center" }, emptyMessage)
      );
    }
  }

  function purgeChartsInContainer(container) {
    if (!container) {
      return;
    }
    hideTooltip();
    container.querySelectorAll("[data-plot-targets]").forEach(card => {
      const targets = (card.dataset.plotTargets || "").split(/\s+/).filter(Boolean);
      targets.forEach(plotId => {
        const elNode = document.getElementById(plotId);
        if (elNode) {
          clearEl(elNode);
        }
      });
    });
  }

  function isPlotCardOpen(plotId) {
    const element = document.getElementById(plotId);
    if (!element) {
      return false;
    }
    const card = element.closest("details.visualization-card-collapsible");
    return !card || (!card.hidden && card.open);
  }

  function computeNiceAxisStep(maxValue, maxTicks = 12) {
    if (!Number.isFinite(maxValue) || maxValue <= maxTicks) {
      return 1;
    }
    const rawStep = maxValue / maxTicks;
    const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
    const normalized = rawStep / magnitude;
    let nice = 1;
    if (normalized > 5) nice = 10;
    else if (normalized > 2) nice = 5;
    else if (normalized > 1) nice = 2;
    return Math.max(1, nice * magnitude);
  }

  function parseHexRgb(hex) {
    const clean = String(hex || "").replace(/^#/, "");
    return [
      Number.parseInt(clean.slice(0, 2), 16) || 0,
      Number.parseInt(clean.slice(2, 4), 16) || 0,
      Number.parseInt(clean.slice(4, 6), 16) || 0
    ];
  }

  function sampleColorGradient(stops, t) {
    const clamped = utils.clamp(Number.isFinite(t) ? t : 0, 0, 1);
    if (stops.length === 1) {
      return stops[0].color;
    }
    for (let i = 0; i < stops.length - 1; i += 1) {
      const a = stops[i];
      const b = stops[i + 1];
      if (clamped >= a.pos && clamped <= b.pos) {
        const span = b.pos - a.pos || 1;
        const localT = (clamped - a.pos) / span;
        const [r1, g1, b1] = parseHexRgb(a.color);
        const [r2, g2, b2] = parseHexRgb(b.color);
        const r = Math.round(r1 + (r2 - r1) * localT);
        const g = Math.round(g1 + (g2 - g1) * localT);
        const bl = Math.round(b1 + (b2 - b1) * localT);
        return `#${[r, g, bl].map(v => v.toString(16).padStart(2, "0")).join("")}`;
      }
    }
    return stops[stops.length - 1].color;
  }

  function pickContrastTextColor(hex) {
    const [r, g, b] = parseHexRgb(hex).map(channel => {
      const s = channel / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return luminance > 0.34 ? "#0f172a" : "#ffffff";
  }

  function mountSvg(container, svg) {
    if (!container) {
      return;
    }
    delete container.dataset.needsRender;
    clearEl(container);
    container.appendChild(svg);
  }

  function createVisualizationCard(options) {
    const {
      plotId,
      title,
      note,
      open = false,
      splitActions = false,
      leadingAction = null,
      bodyContent
    } = options;

    const actionsClass = splitActions ? "visualization-actions visualization-actions-split" : "visualization-actions";
    return el("details", {
      className: "visualization-card visualization-card-collapsible my-4",
      dataset: { plotTargets: plotId },
      open
    },
      el("summary", { className: "visualization-card-summary" },
        el("div", { className: "visualization-card-header" },
          el("h4", { className: "visualization-card-title" }, title),
          el("p", { className: "visualization-card-note" }, note)
        )
      ),
      el("div", { className: "visualization-card-body" },
        el("div", { className: actionsClass },
          leadingAction,
          el("button", {
            type: "button",
            className: "btn btn-sm btn-outline-secondary",
            dataset: { plotExport: plotId },
            title: `Export ${title} as PNG`,
            "aria-label": `Export ${title} as PNG`
          }, "Export")
        ),
        bodyContent
      )
    );
  }

  function createOpenPortsPerHostCard() {
    return createVisualizationCard({
      plotId: "openPortsPerHostChart",
      title: "Open Ports Per Host",
      note: "Open TCP and UDP port counts per host, with service rarity overlay.",
      open: true,
      bodyContent: el("div", { className: "visualization-scroll-x" },
        el("div", { id: "openPortsPerHostChart", style: { width: "100%" } })
      )
    });
  }

  function createOsDistributionCard() {
    return createVisualizationCard({
      plotId: "osTreemap",
      title: "Operating System Distribution",
      note: "Detected operating system families and versions across hosts. Click a family to inspect versions.",
      open: false,
      bodyContent: el("div", { className: "visualization-scroll-x" },
        el("div", {
          id: "osTreemap",
          style: { width: "1250px", maxWidth: "100%", height: "420px", margin: "0 auto" }
        })
      )
    });
  }

  function createServiceDistributionCard() {
    const toggle = el("input", {
      type: "checkbox",
      className: "form-check-input",
      id: "serviceChartGroupTailToggle",
      checked: true
    });
    toggle.addEventListener("change", () => {
      if (latestAnalytics) {
        renderServiceChart(latestAnalytics);
      }
    });

    return createVisualizationCard({
      plotId: "serviceChart",
      title: "Service Distribution Across Hosts",
      note: "Relative share of detected services across all open ports.",
      open: true,
      splitActions: true,
      leadingAction: el("div", { className: "form-check form-switch mb-0", id: "serviceChartGroupTailControl" },
        toggle,
        el("label", { className: "form-check-label small", for: "serviceChartGroupTailToggle" },
          "Group minor services into Other"
        )
      ),
      bodyContent: el("div", {
        id: "serviceChart",
        style: { width: "100%", height: "204px" }
      })
    });
  }

  function createHostServiceRelationshipsCard() {
    return createVisualizationCard({
      plotId: "hostServiceGraph",
      title: "Host-Service Relationships",
      note: "Mapping of hosts to their detected services. Hover a host or service to highlight its connections.",
      open: false,
      bodyContent: el("div", { className: "visualization-scroll-x" },
        el("div", { id: "hostServiceGraph", style: { width: "100%" } })
      )
    });
  }

  function createHostPortMatrixCard(onPercentileToggle) {
    const pctLabel = Math.round(CONFIG.UNCOMMON_PORT_PERCENTILE * 100);
    const toggle = el("input", {
      type: "checkbox",
      className: "form-check-input",
      id: "portHostPercentileToggle"
    });
    if (typeof onPercentileToggle === "function") {
      toggle.addEventListener("change", onPercentileToggle);
    }

    return createVisualizationCard({
      plotId: "portHostMatrix",
      title: "Host-Port Matrix",
      note: "Open ports mapped across all hosts in scope.",
      open: true,
      splitActions: true,
      leadingAction: el("div", { className: "form-check form-switch mb-0" },
        toggle,
        el("label", { className: "form-check-label small", for: "portHostPercentileToggle" },
          `Mark ${pctLabel}th percentile uncommon ports`
        )
      ),
      bodyContent: el("div", { className: "visualization-scroll-x" },
        el("div", { id: "portHostMatrix", style: { width: "100%" } })
      )
    });
  }

  function createServicePortHeatmapCard() {
    return createVisualizationCard({
      plotId: "protocolPortMatrix",
      title: "Service-Port Heatmap",
      note: "Frequency of detected services by port number.",
      open: false,
      bodyContent: el("div", { className: "visualization-scroll-x" },
        el("div", { id: "protocolPortMatrix", style: { width: "100%" } })
      )
    });
  }

  function buildServiceTooltipLines(service, count, hostMap, pctStr) {
    const hosts = Array.from(hostMap.get(service) || []).sort(utils.compareNatural);
    const previewLimit = 6;
    const preview = hosts.slice(0, previewLimit).join(", ");
    const extra = hosts.length > previewLimit ? ` (+${hosts.length - previewLimit} more)` : "";
    const lines = [service, `${count} host${count === 1 ? "" : "s"} (${pctStr})`];
    if (hosts.length > 0) {
      lines.push(`Hosts: ${preview}${extra}`);
    }
    return lines;
  }

  function computeParetoCutoff(counts, options = {}) {
    const {
      coverageTarget = 0.92,
      maxIndividual = 18,
      minDirectCount = 8,
      groupTail = true
    } = options || {};

    if (!Array.isArray(counts) || counts.length === 0) {
      return 0;
    }
    if (!groupTail || counts.length <= minDirectCount) {
      return counts.length;
    }

    const totalCount = counts.reduce((sum, c) => sum + c, 0) || 1;
    let cutIdx = 0;
    let cumSum = 0;
    while (cutIdx < counts.length && (cutIdx === 0 || (cumSum / totalCount) < coverageTarget)) {
      cumSum += counts[cutIdx];
      cutIdx += 1;
    }

    // Preserve ties at the Pareto boundary when possible
    if (cutIdx < counts.length && counts[cutIdx] === counts[cutIdx - 1]) {
      const boundaryCount = counts[cutIdx - 1];
      let tieStart = cutIdx - 1;
      while (tieStart > 0 && counts[tieStart - 1] === boundaryCount) {
        tieStart -= 1;
      }
      let tieEnd = cutIdx;
      while (tieEnd < counts.length && counts[tieEnd] === boundaryCount) {
        tieEnd += 1;
      }
      if (tieEnd <= maxIndividual) {
        cutIdx = tieEnd;
      } else if (tieStart > 0) {
        cutIdx = tieStart;
      }
    }

    // Apply soft cap without splitting ties if a clean boundary exists below maxIndividual
    if (cutIdx > maxIndividual) {
      let safeCut = maxIndividual;
      if (safeCut < counts.length && counts[safeCut] === counts[safeCut - 1]) {
        const tieCount = counts[safeCut - 1];
        let tieStart = safeCut - 1;
        while (tieStart > 0 && counts[tieStart - 1] === tieCount) {
          tieStart -= 1;
        }
        if (tieStart > 0) {
          safeCut = tieStart;
        }
      }
      cutIdx = safeCut;
    }

    // Never wrap a single remaining item into "Other (1 ...)"
    if (counts.length - cutIdx === 1) {
      cutIdx = counts.length;
    }
    return cutIdx;
  }

  function buildParetoServiceSlices(sorted, hostMap, options = {}) {
    if (!Array.isArray(sorted) || sorted.length === 0) {
      return [];
    }

    const totalCount = sorted.reduce((sum, [, count]) => sum + count, 0) || 1;
    const makeSlice = ([service, count]) => {
      const pct = ((count / totalCount) * 100).toFixed(1) + "%";
      return {
        label: service,
        shortLabel: utils.truncateLabel(service, 22),
        count,
        isOther: false,
        tooltipLines: buildServiceTooltipLines(service, count, hostMap, pct)
      };
    };

    const cutIdx = computeParetoCutoff(sorted.map(([, count]) => count), options);
    const head = sorted.slice(0, cutIdx).map(makeSlice);
    if (cutIdx >= sorted.length) {
      return head;
    }

    const tail = sorted.slice(cutIdx);
    const otherCount = tail.reduce((sum, [, count]) => sum + count, 0);
    const maxTail = tail[0][1];
    const minTail = tail[tail.length - 1][1];
    const rangeNote = maxTail === minTail
      ? `${maxTail} host${maxTail === 1 ? "" : "s"} each`
      : `${minTail}–${maxTail} hosts each`;
    const pct = ((otherCount / totalCount) * 100).toFixed(1) + "%";
    const lines = [
      `Other (${tail.length} services · ${rangeNote})`,
      `${otherCount} total occurrences (${pct})`,
      ...tail.slice(0, 8).map(([svc, c]) => `${svc}: ${c}`)
    ];
    if (tail.length > 8) {
      lines.push(`(+${tail.length - 8} more services)`);
    }

    head.push({
      label: `Other (${tail.length} services)`,
      shortLabel: `Other (${tail.length})`,
      count: otherCount,
      isOther: true,
      tailCount: tail.length,
      tooltipLines: lines
    });
    return head;
  }

  function layoutServiceBarCallouts(sideItems, totalCount, plotWidth) {
    if (sideItems.length === 0) {
      return { placed: [], maxTier: 0 };
    }

    const safeWidth = Math.max(plotWidth, 320);
    const padPx = 10;
    const tiers = [[], [], []];

    sideItems.forEach(item => {
      const halfPx = item.calloutPx / 2;
      const anchorPx = (item.xMid / totalCount) * safeWidth;
      const clampedPx = Math.max(halfPx, Math.min(safeWidth - halfPx, anchorPx));
      const entry = { ...item, anchorPx, halfPx, labelPx: clampedPx, tier: 0 };

      let chosenTier = -1;
      for (let t = 0; t < tiers.length; t += 1) {
        const last = tiers[t][tiers[t].length - 1];
        const overlaps = last && (clampedPx - halfPx) < (last.labelPx + last.halfPx + padPx);
        if (!overlaps) {
          chosenTier = t;
          break;
        }
      }
      if (chosenTier === -1) {
        let bestTier = 0;
        let minRight = Infinity;
        for (let t = 0; t < tiers.length; t += 1) {
          const last = tiers[t][tiers[t].length - 1];
          const right = last ? (last.labelPx + last.halfPx) : -Infinity;
          if (right < minRight) {
            minRight = right;
            bestTier = t;
          }
        }
        chosenTier = bestTier;
      }
      entry.tier = chosenTier;
      tiers[chosenTier].push(entry);
    });

    tiers.forEach(tierList => {
      if (tierList.length < 2) {
        return;
      }
      for (let pass = 0; pass < 10; pass += 1) {
        let moved = false;
        for (let i = 1; i < tierList.length; i += 1) {
          const prev = tierList[i - 1];
          const curr = tierList[i];
          const minGap = prev.halfPx + curr.halfPx + padPx;
          const actualGap = curr.labelPx - prev.labelPx;
          if (actualGap < minGap) {
            const shift = (minGap - actualGap) / 2;
            prev.labelPx -= shift;
            curr.labelPx += shift;
            moved = true;
          }
        }
        tierList.forEach(entry => {
          entry.labelPx = Math.max(entry.halfPx, Math.min(safeWidth - entry.halfPx, entry.labelPx));
        });
        if (!moved) {
          break;
        }
      }
    });

    const placed = [...tiers[0], ...tiers[1], ...tiers[2]];
    const maxTier = tiers[2].length > 0 ? 3 : (tiers[1].length > 0 ? 2 : 1);
    return { placed, maxTier };
  }

  /* -------------------------------------------------------------------------
   * Shared Horizontal Stacked Bar Renderer (Services & Open Ports Per Host)
   * ------------------------------------------------------------------------- */
  function renderHorizontalStackedBar(container, slices, ariaLabel) {
    const theme = getPlotTheme();
    const dark = theme.dark;
    const totalCount = slices.reduce((sum, slice) => sum + slice.count, 0) || 1;
    const distinctCounts = [];
    slices.forEach(slice => {
      if (!slice.isOther && !distinctCounts.includes(slice.count)) {
        distinctCounts.push(slice.count);
      }
    });
    const tierCount = distinctCounts.length;

    const gradientStops = dark
      ? [
        { pos: 0.0, color: "#1d4ed8" },
        { pos: 0.45, color: "#3b82f6" },
        { pos: 0.8, color: "#60a5fa" },
        { pos: 1.0, color: "#bfdbfe" }
      ]
      : [
        { pos: 0.0, color: "#1e3a8a" },
        { pos: 0.42, color: "#2563eb" },
        { pos: 0.78, color: "#60a5fa" },
        { pos: 1.0, color: "#bfdbfe" }
      ];
    const otherStyle = dark
      ? { fill: "#2d333b", text: "#cbd5e1" }
      : { fill: "#e2e8f0", text: "#334155" };

    const containerWidth = container.clientWidth || (container.parentElement ? container.parentElement.clientWidth : 0) || 960;
    const padX = 12;
    const plotWidth = Math.max(320, containerWidth - padX * 2);
    const barHeight = 56;

    const segments = [];
    const topCallouts = [];
    const bottomCallouts = [];
    let cursorX = 0;
    let calloutSideToggle = 0;

    slices.forEach(slice => {
      let style;
      if (slice.isOther) {
        style = otherStyle;
      } else {
        const tierIdx = distinctCounts.indexOf(slice.count);
        const t = tierCount <= 1 ? 0.35 : (tierIdx / (tierCount - 1));
        const fill = sampleColorGradient(gradientStops, t);
        style = { fill, text: pickContrastTextColor(fill) };
      }

      const pct = (slice.count / totalCount) * 100;
      const pctStr = pct >= 10 ? `${Math.round(pct)}%` : `${pct.toFixed(1)}%`;
      const xStart = cursorX;
      const xEnd = cursorX + slice.count;
      const xMid = (xStart + xEnd) / 2;
      cursorX = xEnd;

      const xPx = padX + (xStart / totalCount) * plotWidth;
      const wPx = (slice.count / totalCount) * plotWidth;
      const line1Px = slice.shortLabel.length * 6.9 + 18;
      const metaText = `${pctStr} · ${slice.count}`;
      const line2Px = metaText.length * 6.3 + 18;
      const fitsInside = wPx >= Math.max(line1Px, line2Px, 78);

      segments.push({ slice, style, xPx, wPx, pctStr, metaText, fitsInside });

      if (!fitsInside) {
        const calloutPx = Math.max((slice.shortLabel.length + pctStr.length + 2) * 6.6 + 12, 68);
        const side = calloutSideToggle % 2 === 0 ? 1 : -1;
        calloutSideToggle += 1;
        const bucket = side > 0 ? topCallouts : bottomCallouts;
        bucket.push({
          xMid,
          side,
          shortLabel: slice.shortLabel,
          pctStr,
          calloutPx,
          tooltipLines: slice.tooltipLines
        });
      }
    });

    const topLayout = layoutServiceBarCallouts(topCallouts, totalCount, plotWidth);
    const bottomLayout = layoutServiceBarCallouts(bottomCallouts, totalCount, plotWidth);
    const bandHeight = tiers => (tiers === 0 ? 18 : 20 + tiers * 24 + 14);
    const topBand = bandHeight(topLayout.maxTier);
    const bottomBand = bandHeight(bottomLayout.maxTier);
    const chartHeight = topBand + barHeight + bottomBand;
    const barY = topBand;

    container.dataset.chartHeight = String(chartHeight);
    container.style.height = `${chartHeight}px`;
    container.style.width = "100%";

    const svg = createSvgRoot(plotWidth + padX * 2, chartHeight, theme, ariaLabel);
    const clipId = `${container.id || "stackedBar"}BarClip`;
    svg.appendChild(
      svgEl("defs", null,
        svgEl("clipPath", { id: clipId },
          svgEl("rect", { x: padX, y: barY, width: plotWidth, height: barHeight, rx: 4, ry: 4 })
        )
      )
    );

    const barGroup = svgEl("g", { "clip-path": `url(#${clipId})` });
    const insideTextGroup = svgEl("g");
    segments.forEach((seg, idx) => {
      const rect = svgEl("rect", {
        x: seg.xPx.toFixed(2),
        y: barY,
        width: Math.max(1, seg.wPx).toFixed(2),
        height: barHeight,
        fill: seg.style.fill,
        className: "svg-bar-segment"
      });
      bindTooltip(rect, seg.slice.tooltipLines);
      barGroup.appendChild(rect);

      if (idx > 0) {
        barGroup.appendChild(
          svgEl("line", {
            x1: seg.xPx.toFixed(2),
            x2: seg.xPx.toFixed(2),
            y1: barY,
            y2: barY + barHeight,
            stroke: theme.paperBg,
            "stroke-width": 2,
            "pointer-events": "none"
          })
        );
      }

      if (seg.fitsInside) {
        const cx = (seg.xPx + seg.wPx / 2).toFixed(2);
        insideTextGroup.appendChild(
          svgEl("text", {
            x: cx,
            y: barY + barHeight / 2 - 4,
            fill: seg.style.text,
            "font-size": 11.5,
            "font-weight": 600,
            "text-anchor": "middle",
            "dominant-baseline": "auto",
            "pointer-events": "none"
          }, seg.slice.shortLabel)
        );
        insideTextGroup.appendChild(
          svgEl("text", {
            x: cx,
            y: barY + barHeight / 2 + 12,
            fill: seg.style.text,
            "fill-opacity": 0.88,
            "font-size": 10,
            "text-anchor": "middle",
            "dominant-baseline": "auto",
            "pointer-events": "none"
          }, seg.metaText)
        );
      }
    });
    svg.appendChild(barGroup);
    svg.appendChild(insideTextGroup);

    const leaderColor = dark ? "#6e7681" : "#94a3b8";
    const calloutGroup = svgEl("g");
    [...topLayout.placed, ...bottomLayout.placed].forEach(item => {
      const isTop = item.side > 0;
      const anchorX = padX + item.anchorPx;
      const labelX = padX + item.labelPx;
      const yEdge = isTop ? (barY - 2) : (barY + barHeight + 2);
      const dist = 16 + item.tier * 24;
      const yLineEnd = isTop ? (barY - dist) : (barY + barHeight + dist);
      const yText = isTop ? (yLineEnd - 4) : (yLineEnd + 13);

      calloutGroup.appendChild(
        svgEl("line", {
          x1: anchorX.toFixed(2),
          y1: yEdge.toFixed(2),
          x2: labelX.toFixed(2),
          y2: yLineEnd.toFixed(2),
          stroke: leaderColor,
          "stroke-width": 1.25,
          "pointer-events": "none"
        })
      );

      const labelNode = svgEl("text", {
        x: labelX.toFixed(2),
        y: yText.toFixed(2),
        fill: theme.textColor,
        "font-size": 11,
        "text-anchor": "middle",
        className: "svg-callout-label"
      },
        svgEl("tspan", { "font-weight": 600 }, item.shortLabel),
        svgEl("tspan", { fill: theme.mutedColor }, ` ${item.pctStr}`)
      );
      bindTooltip(labelNode, item.tooltipLines);
      calloutGroup.appendChild(labelNode);
    });
    svg.appendChild(calloutGroup);

    mountSvg(container, svg);
  }

  /* -------------------------------------------------------------------------
   * 1. Service Distribution Across Hosts (SVG Horizontal Stacked Bar)
   * ------------------------------------------------------------------------- */
  function renderServiceChart(analytics) {
    const { sorted, hostMap } = analytics.serviceDistribution;
    const serviceChart = document.getElementById("serviceChart");
    if (!serviceChart) {
      return;
    }

    if (sorted.length === 0) {
      purgePlot("serviceChart");
      return;
    }

    const groupedPreview = buildParetoServiceSlices(sorted, hostMap, { groupTail: true });
    const hasGroupableTail = groupedPreview.some(slice => slice.isOther);
    const groupControl = document.getElementById("serviceChartGroupTailControl");
    if (groupControl) {
      groupControl.hidden = !hasGroupableTail;
    }
    const groupToggle = document.getElementById("serviceChartGroupTailToggle");
    const groupTail = groupToggle ? groupToggle.checked : true;
    const slices = groupTail ? groupedPreview : buildParetoServiceSlices(sorted, hostMap, { groupTail: false });

    renderHorizontalStackedBar(serviceChart, slices, "Service Distribution Across Hosts");
  }

  /* -------------------------------------------------------------------------
   * 2. Operating System Distribution (Squarified SVG Treemap w/ Drill-Down)
   * ------------------------------------------------------------------------- */
  function computeSquarifiedTreemap(items, x, y, width, height) {
    const valid = (items || []).filter(item => Number(item.value) > 0);
    if (valid.length === 0 || width <= 0 || height <= 0) {
      return [];
    }
    const sorted = [...valid].sort((a, b) => b.value - a.value);
    const totalValue = sorted.reduce((sum, item) => sum + item.value, 0);
    const totalArea = width * height;
    const scaled = sorted.map(item => ({ item, area: (item.value / totalValue) * totalArea }));

    const rects = [];
    let rx = x;
    let ry = y;
    let rw = width;
    let rh = height;

    function worstAspect(row, sideLen) {
      if (row.length === 0 || sideLen <= 0) {
        return Infinity;
      }
      const sum = row.reduce((s, entry) => s + entry.area, 0);
      if (sum <= 0) {
        return Infinity;
      }
      const sideSq = sideLen * sideLen;
      let maxRatio = 0;
      for (let i = 0; i < row.length; i += 1) {
        const a = row[i].area;
        const ratio = Math.max((sideSq * a) / (sum * sum), (sum * sum) / (sideSq * a));
        if (ratio > maxRatio) {
          maxRatio = ratio;
        }
      }
      return maxRatio;
    }

    function commitRow(row) {
      const rowArea = row.reduce((s, entry) => s + entry.area, 0);
      if (rowArea <= 0) {
        return;
      }
      if (rw >= rh) {
        const colW = rh > 0 ? (rowArea / rh) : 0;
        let cy = ry;
        row.forEach(entry => {
          const cellH = colW > 0 ? (entry.area / colW) : 0;
          rects.push({ item: entry.item, x: rx, y: cy, w: colW, h: cellH });
          cy += cellH;
        });
        rx += colW;
        rw = Math.max(0, rw - colW);
      } else {
        const rowH = rw > 0 ? (rowArea / rw) : 0;
        let cx = rx;
        row.forEach(entry => {
          const cellW = rowH > 0 ? (entry.area / rowH) : 0;
          rects.push({ item: entry.item, x: cx, y: ry, w: cellW, h: rowH });
          cx += cellW;
        });
        ry += rowH;
        rh = Math.max(0, rh - rowH);
      }
    }

    let currentRow = [];
    for (let i = 0; i < scaled.length; i += 1) {
      const candidate = scaled[i];
      const shortSide = Math.min(rw, rh);
      if (currentRow.length === 0) {
        currentRow.push(candidate);
        continue;
      }
      const prevWorst = worstAspect(currentRow, shortSide);
      const nextWorst = worstAspect([...currentRow, candidate], shortSide);
      if (nextWorst <= prevWorst) {
        currentRow.push(candidate);
      } else {
        commitRow(currentRow);
        currentRow = [candidate];
      }
    }
    if (currentRow.length > 0) {
      commitRow(currentRow);
    }
    return rects;
  }

  function formatHostDetailsLines(hostDetails) {
    const unique = [...new Set((hostDetails || []).filter(Boolean))].sort(utils.compareNatural);
    if (unique.length === 0) {
      return ["Host details: N/A"];
    }
    const maxPreview = 14;
    const shown = unique.slice(0, maxPreview);
    const lines = ["Host details:", ...shown];
    if (unique.length > maxPreview) {
      lines.push(`(+${unique.length - maxPreview} more)`);
    }
    return lines;
  }

  function renderOsTreemap(analytics) {
    const osTreemap = document.getElementById("osTreemap");
    if (!osTreemap) {
      return;
    }

    const { entries } = analytics.osDistribution;
    if (entries.length === 0) {
      purgePlot("osTreemap");
      return;
    }

    const theme = getPlotTheme();
    const dark = theme.dark;
    const familyMap = new Map();
    entries.forEach(entry => {
      if (!familyMap.has(entry.family)) {
        familyMap.set(entry.family, { family: entry.family, value: 0, entries: [], hostDetails: [] });
      }
      const rec = familyMap.get(entry.family);
      rec.value += entry.hosts;
      rec.entries.push(entry);
      rec.hostDetails.push(...entry.hostDetails);
    });

    if (osTreemapDrillFamily && !familyMap.has(osTreemapDrillFamily)) {
      osTreemapDrillFamily = null;
    }

    const total = entries.reduce((sum, entry) => sum + entry.hosts, 0);
    const parentWidth = osTreemap.parentElement ? osTreemap.parentElement.clientWidth : 1250;
    const width = Math.min(1250, Math.max(parentWidth || 1250, 320));
    const height = Math.max(320, Math.round(width * 0.34));
    osTreemap.style.width = `${width}px`;
    osTreemap.style.height = `${height}px`;
    osTreemap.style.margin = "0 auto";

    const svg = createSvgRoot(width, height, theme, "Operating System Distribution");
    const defs = svgEl("defs");
    svg.appendChild(defs);
    const leafPalette = dark ? OS_FAMILY_DARK_LEAF_COLORS : CONFIG.OS_FAMILY_LIGHT_COLORS;
    const borderStroke = dark ? "#0d1117" : "#ffffff";
    const pad = 6;
    const rootHeaderH = 26;
    let clipSeq = 0;

    function addClippedTile(parentGroup, rect, fill, textColor, titleText, subText, tooltipLines, onClick) {
      const rw = Math.max(0, rect.w);
      const rh = Math.max(0, rect.h);
      if (rw <= 0.5 || rh <= 0.5) {
        return;
      }
      clipSeq += 1;
      const cid = `osTileClip${clipSeq}`;
      defs.appendChild(
        svgEl("clipPath", { id: cid },
          svgEl("rect", { x: rect.x + 2, y: rect.y + 2, width: Math.max(0, rw - 4), height: Math.max(0, rh - 4) })
        )
      );

      const tileG = svgEl("g", { className: onClick ? "svg-treemap-clickable" : "svg-treemap-tile" });
      const bg = svgEl("rect", {
        x: rect.x.toFixed(2),
        y: rect.y.toFixed(2),
        width: rw.toFixed(2),
        height: rh.toFixed(2),
        fill,
        stroke: borderStroke,
        "stroke-width": 1.25,
        rx: 2,
        ry: 2
      });
      tileG.appendChild(bg);

      if (rw >= 34 && rh >= 20) {
        const textG = svgEl("g", { "clip-path": `url(#${cid})`, "pointer-events": "none" });
        const maxChars = Math.max(4, Math.floor((rw - 12) / 6.6));
        textG.appendChild(
          svgEl("text", {
            x: (rect.x + 7).toFixed(2),
            y: (rect.y + 16).toFixed(2),
            fill: textColor,
            "font-size": 11.5,
            "font-weight": 600
          }, utils.truncateLabel(titleText, maxChars))
        );
        if (subText && rh >= 34) {
          textG.appendChild(
            svgEl("text", {
              x: (rect.x + 7).toFixed(2),
              y: (rect.y + 31).toFixed(2),
              fill: textColor,
              "fill-opacity": 0.85,
              "font-size": 10.5
            }, subText)
          );
        }
        tileG.appendChild(textG);
      }

      bindTooltip(tileG, tooltipLines);
      if (typeof onClick === "function") {
        tileG.addEventListener("click", onClick);
      }
      parentGroup.appendChild(tileG);
    }

    // Top breadcrumb / header bar
    const headerGroup = svgEl("g", { className: osTreemapDrillFamily ? "svg-treemap-clickable" : "" });
    headerGroup.appendChild(
      svgEl("rect", {
        x: pad,
        y: pad,
        width: width - pad * 2,
        height: rootHeaderH,
        rx: 3,
        ry: 3,
        fill: theme.surfaceMuted,
        stroke: theme.guideColor,
        "stroke-width": 1
      })
    );
    const activeFamRec = osTreemapDrillFamily ? familyMap.get(osTreemapDrillFamily) : null;
    const headerLabel = activeFamRec
      ? `← Operating Systems / ${activeFamRec.family.toUpperCase()} (${activeFamRec.value} host${activeFamRec.value === 1 ? "" : "s"})`
      : `Operating Systems (${total} host${total === 1 ? "" : "s"})`;
    headerGroup.appendChild(
      svgEl("text", {
        x: pad + 10,
        y: pad + 17,
        fill: theme.textColor,
        "font-size": 12,
        "font-weight": 600
      }, headerLabel)
    );
    if (activeFamRec) {
      headerGroup.addEventListener("click", () => {
        osTreemapDrillFamily = null;
        renderOsTreemap(analytics);
      });
      bindTooltip(headerGroup, ["Click to return to all OS families"]);
    } else {
      bindTooltip(headerGroup, [
        `Operating Systems (${total} hosts)`,
        ...formatHostDetailsLines(entries.flatMap(e => e.hostDetails))
      ]);
    }
    svg.appendChild(headerGroup);

    const bodyX = pad;
    const bodyY = pad + rootHeaderH + 4;
    const bodyW = width - pad * 2;
    const bodyH = Math.max(60, height - bodyY - pad);
    const tilesGroup = svgEl("g");

    if (activeFamRec) {
      const leafItems = activeFamRec.entries.map(entry => ({ ...entry, value: entry.hosts }));
      const leafRects = computeSquarifiedTreemap(leafItems, bodyX, bodyY, bodyW, bodyH);
      const leafFill = leafPalette[activeFamRec.family] || leafPalette.unknown;
      const leafTextColor = pickContrastTextColor(leafFill);
      leafRects.forEach(r => {
        const pct = ((r.item.hosts / activeFamRec.value) * 100).toFixed(1) + "%";
        addClippedTile(
          tilesGroup,
          r,
          leafFill,
          leafTextColor,
          r.item.os,
          `${r.item.hosts} host${r.item.hosts === 1 ? "" : "s"} (${pct})`,
          [r.item.os, `Hosts: ${r.item.hosts} (${pct} of ${activeFamRec.family.toUpperCase()})`, ...formatHostDetailsLines(r.item.hostDetails)],
          null
        );
      });
    } else {
      const families = Array.from(familyMap.values()).sort(
        (a, b) => (b.value - a.value) || utils.compareNatural(a.family, b.family)
      );
      const familyRects = computeSquarifiedTreemap(families, bodyX, bodyY, bodyW, bodyH);

      familyRects.forEach(fr => {
        const fam = fr.item;
        const famColor = CONFIG.OS_FAMILY_COLORS[fam.family] || CONFIG.OS_FAMILY_COLORS.unknown;
        const famTextColor = pickContrastTextColor(famColor);
        const leafFill = leafPalette[fam.family] || leafPalette.unknown;
        const leafTextColor = pickContrastTextColor(leafFill);
        const famPct = ((fam.value / total) * 100).toFixed(1) + "%";
        const onDrill = () => {
          osTreemapDrillFamily = fam.family;
          renderOsTreemap(analytics);
        };

        // Family container background
        const famContainer = svgEl("rect", {
          x: fr.x.toFixed(2),
          y: fr.y.toFixed(2),
          width: Math.max(0, fr.w).toFixed(2),
          height: Math.max(0, fr.h).toFixed(2),
          fill: famColor,
          stroke: borderStroke,
          "stroke-width": 2,
          rx: 3,
          ry: 3,
          className: "svg-treemap-clickable"
        });
        bindTooltip(famContainer, [
          `${fam.family.toUpperCase()} (${famPct})`,
          `Hosts: ${fam.value} · Click to inspect`,
          ...formatHostDetailsLines(fam.hostDetails)
        ]);
        famContainer.addEventListener("click", onDrill);
        tilesGroup.appendChild(famContainer);

        const famHeaderH = fr.h >= 46 && fr.w >= 48 ? 20 : 0;
        if (famHeaderH > 0) {
          clipSeq += 1;
          const hCid = `osFamHeadClip${clipSeq}`;
          defs.appendChild(
            svgEl("clipPath", { id: hCid },
              svgEl("rect", { x: fr.x + 2, y: fr.y + 1, width: Math.max(0, fr.w - 4), height: famHeaderH })
            )
          );
          const famHeaderLabel = svgEl("text", {
            x: (fr.x + 7).toFixed(2),
            y: (fr.y + 14).toFixed(2),
            fill: famTextColor,
            "font-size": 11,
            "font-weight": 700,
            "clip-path": `url(#${hCid})`,
            "pointer-events": "none"
          }, `${fam.family.toUpperCase()} (${fam.value})`);
          tilesGroup.appendChild(famHeaderLabel);
        }

        const innerX = fr.x + 2;
        const innerY = fr.y + (famHeaderH > 0 ? famHeaderH + 1 : 2);
        const innerW = Math.max(0, fr.w - 4);
        const innerH = Math.max(0, fr.h - (famHeaderH > 0 ? famHeaderH + 3 : 4));

        if (innerW >= 12 && innerH >= 12) {
          const leafItems = fam.entries.map(entry => ({ ...entry, value: entry.hosts }));
          const leafRects = computeSquarifiedTreemap(leafItems, innerX, innerY, innerW, innerH);
          leafRects.forEach(lr => {
            addClippedTile(
              tilesGroup,
              lr,
              leafFill,
              leafTextColor,
              lr.item.os,
              String(lr.item.hosts),
              [lr.item.os, `Family: ${fam.family.toUpperCase()} · Hosts: ${lr.item.hosts}`, ...formatHostDetailsLines(lr.item.hostDetails)],
              onDrill
            );
          });
        }
      });
    }

    svg.appendChild(tilesGroup);
    mountSvg(osTreemap, svg);
  }

  /* -------------------------------------------------------------------------
   * 3. Host-Port Matrix (Sparse, Capped, Delegated 1:1 Square SVG Tile Grid)
   * ------------------------------------------------------------------------- */
  function buildMatrixGridPath(marginLeft, marginTop, cols, rows, tileSize) {
    const gridW = cols * tileSize;
    const gridH = rows * tileSize;
    const segments = [];
    for (let c = 1; c < cols; c += 1) {
      const x = (marginLeft + c * tileSize).toFixed(1);
      segments.push(`M${x},${marginTop}V${marginTop + gridH}`);
    }
    for (let r = 1; r < rows; r += 1) {
      const y = (marginTop + r * tileSize).toFixed(1);
      segments.push(`M${marginLeft},${y}H${marginLeft + gridW}`);
    }
    return segments.join("");
  }

  function renderPortHostMatrix(analytics) {
    const container = document.getElementById("portHostMatrix");
    if (!container) {
      return;
    }

    const { hosts, ports, openServices } = analytics.matrix;
    if (hosts.length === 0 || ports.length === 0) {
      purgePlot("portHostMatrix");
      return;
    }

    const theme = getPlotTheme();
    const toggle = document.getElementById("portHostPercentileToggle");
    const highlightPercentile = Boolean(toggle && toggle.checked);
    const pct = CONFIG.UNCOMMON_PORT_PERCENTILE;
    const pctLabel = Math.round(pct * 100);
    const sortedHosts = [...hosts].sort(utils.compareNatural);
    const displayPorts = ports;

    setChartCapNotice(container, "");

    const hostServiceCounts = Object.create(null);
    sortedHosts.forEach(host => {
      hostServiceCounts[host] = Object.values(openServices[host] || {}).filter(Boolean).length;
    });
    const portHostCounts = Object.create(null);
    displayPorts.forEach(portLabel => {
      portHostCounts[portLabel] = sortedHosts.reduce((sum, host) => sum + (openServices[host][portLabel] ? 1 : 0), 0);
    });

    const { threshold: uncommonPortThreshold, hasSpread } = highlightPercentile
      ? computeUncommonPortThreshold(portHostCounts, pct)
      : { threshold: 0, hasSpread: false };

    const isUncommon = portLabel =>
      highlightPercentile &&
      hasSpread &&
      (portHostCounts[portLabel] || 0) <= uncommonPortThreshold;

    const displayHosts = sortedHosts.map(h => utils.truncateLabel(h, 40));
    const maxHostLen = displayHosts.reduce((max, label) => Math.max(max, label.length), 0);
    const maxPortLen = displayPorts.reduce((max, label) => Math.max(max, String(label || "").length), 0);
    const marginLeft = Math.min(310, Math.max(110, Math.ceil(maxHostLen * 6.8 + 26)));
    const marginTop = Math.min(125, Math.max(74, Math.ceil(maxPortLen * 4.8 + 42)));
    const marginRight = 32;
    const marginBottom = 20;

    const parentWidth = container.parentElement ? container.parentElement.clientWidth : 0;
    const winW = typeof window !== "undefined" ? window.innerWidth : 1280;
    const availableWidth = Math.max(320, (parentWidth || (winW - 64)) - marginLeft - marginRight - 4);
    const tileSize = getDynamicTileSize(displayPorts.length, sortedHosts.length, {
      availableWidth,
      minSize: 18,
      maxSize: 42
    });

    const gridW = displayPorts.length * tileSize;
    const gridH = sortedHosts.length * tileSize;
    const dynamicWidth = gridW + marginLeft + marginRight;
    const dynamicHeight = gridH + marginTop + marginBottom;

    container.style.height = `${dynamicHeight}px`;
    container.style.width = `${dynamicWidth}px`;
    container.style.margin = "0 auto";

    const svg = createSvgRoot(dynamicWidth, dynamicHeight, theme, "Host-Port Matrix");

    // Top axis title
    svg.appendChild(
      svgEl("text", {
        x: (marginLeft + gridW / 2).toFixed(1),
        y: 18,
        fill: theme.mutedColor,
        "font-size": 11.5,
        "font-weight": 600,
        "text-anchor": "middle"
      }, "Port")
    );

    // X-axis rotated port ticks
    const xAxisGroup = svgEl("g");
    displayPorts.forEach((portLabel, colIdx) => {
      const cx = marginLeft + colIdx * tileSize + tileSize / 2;
      xAxisGroup.appendChild(
        svgEl("line", {
          x1: cx.toFixed(1),
          x2: cx.toFixed(1),
          y1: marginTop - 6,
          y2: marginTop - 1,
          stroke: theme.guideColor,
          "stroke-width": 1
        })
      );
      xAxisGroup.appendChild(
        svgEl("text", {
          x: cx.toFixed(1),
          y: marginTop - 10,
          fill: theme.textColor,
          "font-size": 10.5,
          "text-anchor": "start",
          transform: `rotate(-45 ${cx.toFixed(1)} ${marginTop - 10})`
        }, portLabel)
      );
    });
    svg.appendChild(xAxisGroup);

    // Y-axis host ticks
    const yAxisGroup = svgEl("g");
    sortedHosts.forEach((host, rowIdx) => {
      const cy = marginTop + rowIdx * tileSize + tileSize / 2;
      yAxisGroup.appendChild(
        svgEl("line", {
          x1: marginLeft - 6,
          x2: marginLeft - 1,
          y1: cy.toFixed(1),
          y2: cy.toFixed(1),
          stroke: theme.guideColor,
          "stroke-width": 1
        })
      );
      const labelAttrs = {
        x: marginLeft - 10,
        y: (cy + 3.5).toFixed(1),
        fill: theme.textColor,
        "font-size": 11,
        "text-anchor": "end"
      };
      if (displayHosts[rowIdx] !== host) {
        labelAttrs.dataset = { hostLabelIdx: String(rowIdx) };
      }
      yAxisGroup.appendChild(svgEl("text", labelAttrs, displayHosts[rowIdx]));
    });
    svg.appendChild(yAxisGroup);

    // Sparse tile layer: 1 background rect + 1 gridline path + active tiles only
    const gap = 2;
    const cellSize = Math.max(4, tileSize - gap);
    const tileGroup = svgEl("g");

    tileGroup.appendChild(
      svgEl("rect", {
        x: marginLeft,
        y: marginTop,
        width: gridW,
        height: gridH,
        rx: 2,
        ry: 2,
        fill: theme.zeroCellColor
      })
    );

    const gridPath = buildMatrixGridPath(marginLeft, marginTop, displayPorts.length, sortedHosts.length, tileSize);
    if (gridPath) {
      tileGroup.appendChild(
        svgEl("path", {
          d: gridPath,
          fill: "none",
          stroke: theme.paperBg,
          "stroke-width": gap,
          "pointer-events": "none"
        })
      );
    }

    sortedHosts.forEach((host, rowIdx) => {
      const hostPorts = openServices[host] || {};
      const y = marginTop + rowIdx * tileSize + gap / 2;
      displayPorts.forEach((portLabel, colIdx) => {
        const svc = hostPorts[portLabel];
        if (!svc) {
          return;
        }
        const x = marginLeft + colIdx * tileSize + gap / 2;
        const uncommon = isUncommon(portLabel);
        tileGroup.appendChild(
          svgEl("rect", {
            x: x.toFixed(1),
            y: y.toFixed(1),
            width: cellSize.toFixed(1),
            height: cellSize.toFixed(1),
            rx: 2,
            ry: 2,
            fill: uncommon ? "#f59e0b" : "#10b981",
            className: "svg-matrix-tile is-active",
            "pointer-events": "none"
          })
        );
      });
    });

    const hoverOutline = svgEl("rect", {
      x: 0,
      y: 0,
      width: cellSize.toFixed(1),
      height: cellSize.toFixed(1),
      rx: 2,
      ry: 2,
      fill: "none",
      stroke: theme.textColor,
      "stroke-width": 1.25,
      "stroke-opacity": 0.55,
      "pointer-events": "none",
      style: { display: "none" }
    });
    tileGroup.appendChild(hoverOutline);
    svg.appendChild(tileGroup);

    // Single delegated pointer handler for all cells & truncated host labels
    let activeKey = "";
    svg.addEventListener("pointermove", event => {
      const rect = svg.getBoundingClientRect();
      const sx = (event.clientX - rect.left) * (dynamicWidth / (rect.width || dynamicWidth));
      const sy = (event.clientY - rect.top) * (dynamicHeight / (rect.height || dynamicHeight));

      if (sx >= marginLeft && sx < marginLeft + gridW && sy >= marginTop && sy < marginTop + gridH) {
        const colIdx = Math.floor((sx - marginLeft) / tileSize);
        const rowIdx = Math.floor((sy - marginTop) / tileSize);
        if (rowIdx >= 0 && rowIdx < sortedHosts.length && colIdx >= 0 && colIdx < displayPorts.length) {
          const key = `c:${rowIdx}:${colIdx}`;
          if (key !== activeKey) {
            activeKey = key;
            const host = sortedHosts[rowIdx];
            const portLabel = displayPorts[colIdx];
            const svc = openServices[host] && openServices[host][portLabel];
            const uncommon = Boolean(svc) && isUncommon(portLabel);
            hoverOutline.setAttribute("x", (marginLeft + colIdx * tileSize + gap / 2).toFixed(1));
            hoverOutline.setAttribute("y", (marginTop + rowIdx * tileSize + gap / 2).toFixed(1));
            hoverOutline.style.display = "";
            showTooltip([
              `${host} · ${portLabel}`,
              `Service: ${svc || "No open service"}`,
              `Open services on host: ${svc ? String(hostServiceCounts[host] || 0) : "0"}`,
              `Hosts with port: ${svc ? String(portHostCounts[portLabel] || 0) : "0"}`,
              `Status: ${svc ? (uncommon ? `${pctLabel}th percentile uncommon port` : "Open service") : "No open service"}`
            ], event);
          } else {
            positionTooltip(event);
          }
          return;
        }
      }

      hoverOutline.style.display = "none";
      const target = event.target instanceof Element ? event.target : null;
      const rawHostIdx = target && target.dataset ? target.dataset.hostLabelIdx : "";
      if (rawHostIdx !== "") {
        const idx = Number(rawHostIdx);
        const key = `h:${idx}`;
        if (key !== activeKey && sortedHosts[idx]) {
          activeKey = key;
          const host = sortedHosts[idx];
          showTooltip([host, `Open services: ${hostServiceCounts[host] || 0}`], event);
        } else {
          positionTooltip(event);
        }
        return;
      }

      if (activeKey) {
        activeKey = "";
        hideTooltip();
      }
    });

    svg.addEventListener("pointerleave", () => {
      activeKey = "";
      hoverOutline.style.display = "none";
      hideTooltip();
    });

    mountSvg(container, svg);
  }

  /* -------------------------------------------------------------------------
   * 4. Service-Port Heatmap (Sparse, Capped, Delegated 1:1 Square SVG Grid)
   * ------------------------------------------------------------------------- */
  function renderProtocolPortMatrix(analytics) {
    const container = document.getElementById("protocolPortMatrix");
    if (!container) {
      return;
    }

    const { hosts, ports, services, openServices } = analytics.matrix;
    if (hosts.length === 0 || ports.length === 0 || services.length === 0) {
      purgePlot("protocolPortMatrix");
      return;
    }

    const theme = getPlotTheme();
    const dark = theme.dark;

    const portCoverage = Object.create(null);
    const servicePortCounts = new Map();
    const serviceTotalsMap = new Map();

    hosts.forEach(host => {
      const hostPorts = openServices[host];
      if (!hostPorts) {
        return;
      }
      Object.entries(hostPorts).forEach(([portLabel, service]) => {
        if (!service) {
          return;
        }
        portCoverage[portLabel] = (portCoverage[portLabel] || 0) + 1;
        serviceTotalsMap.set(service, (serviceTotalsMap.get(service) || 0) + 1);
        let portMap = servicePortCounts.get(service);
        if (!portMap) {
          portMap = new Map();
          servicePortCounts.set(service, portMap);
        }
        portMap.set(portLabel, (portMap.get(portLabel) || 0) + 1);
      });
    });

    const heatmapPorts = [...ports].sort((a, b) => ((portCoverage[b] || 0) - (portCoverage[a] || 0)) || utils.comparePortLabels(a, b));
    const sortedServices = [...services].sort((a, b) => ((serviceTotalsMap.get(b) || 0) - (serviceTotalsMap.get(a) || 0)) || utils.compareNatural(a, b));
    const sortedTotals = sortedServices.map(svc => serviceTotalsMap.get(svc) || 0);
    setChartCapNotice(container, "");

    let maxCellCount = 1;
    const sortedZ = sortedServices.map(service => {
      const portMap = servicePortCounts.get(service);
      return heatmapPorts.map(portLabel => {
        const count = portMap ? (portMap.get(portLabel) || 0) : 0;
        if (count > maxCellCount) {
          maxCellCount = count;
        }
        return count;
      });
    });

    const heatStops = dark
      ? [
        { pos: 0.0, color: "#064e3b" },
        { pos: 0.5, color: "#047857" },
        { pos: 1.0, color: "#059669" }
      ]
      : [
        { pos: 0.0, color: "#d1fae5" },
        { pos: 0.5, color: "#34d399" },
        { pos: 1.0, color: "#059669" }
      ];

    const yLabels = sortedServices.map((svc, i) => utils.truncateLabel(`${svc} (${sortedTotals[i]})`, 36));
    const maxServiceLen = yLabels.reduce((max, label) => Math.max(max, label.length), 0);
    const maxPortLen = heatmapPorts.reduce((max, label) => Math.max(max, String(label || "").length), 0);
    const marginLeft = Math.min(310, Math.max(140, Math.ceil(maxServiceLen * 6.8 + 26)));
    const marginTop = Math.min(125, Math.max(74, Math.ceil(maxPortLen * 4.8 + 42)));
    const marginRight = 32;
    const marginBottom = 20;

    const parentWidth = container.parentElement ? container.parentElement.clientWidth : 0;
    const winW = typeof window !== "undefined" ? window.innerWidth : 1280;
    const availableWidth = Math.max(320, (parentWidth || (winW - 64)) - marginLeft - marginRight - 4);
    const tileSize = getDynamicTileSize(heatmapPorts.length, sortedServices.length, {
      availableWidth,
      minSize: 24,
      maxSize: 44
    });

    const gridW = heatmapPorts.length * tileSize;
    const gridH = sortedServices.length * tileSize;
    const dynamicWidth = gridW + marginLeft + marginRight;
    const dynamicHeight = gridH + marginTop + marginBottom;

    container.style.height = `${dynamicHeight}px`;
    container.style.width = `${dynamicWidth}px`;
    container.style.margin = "0 auto";

    const svg = createSvgRoot(dynamicWidth, dynamicHeight, theme, "Service-Port Heatmap");

    svg.appendChild(
      svgEl("text", {
        x: (marginLeft + gridW / 2).toFixed(1),
        y: 18,
        fill: theme.mutedColor,
        "font-size": 11.5,
        "font-weight": 600,
        "text-anchor": "middle"
      }, "Port")
    );

    const xAxisGroup = svgEl("g");
    heatmapPorts.forEach((portLabel, colIdx) => {
      const cx = marginLeft + colIdx * tileSize + tileSize / 2;
      xAxisGroup.appendChild(
        svgEl("line", {
          x1: cx.toFixed(1),
          x2: cx.toFixed(1),
          y1: marginTop - 6,
          y2: marginTop - 1,
          stroke: theme.guideColor,
          "stroke-width": 1
        })
      );
      xAxisGroup.appendChild(
        svgEl("text", {
          x: cx.toFixed(1),
          y: marginTop - 10,
          fill: theme.textColor,
          "font-size": 10.5,
          "text-anchor": "start",
          transform: `rotate(-45 ${cx.toFixed(1)} ${marginTop - 10})`
        }, portLabel)
      );
    });
    svg.appendChild(xAxisGroup);

    const yAxisGroup = svgEl("g");
    sortedServices.forEach((svc, rowIdx) => {
      const cy = marginTop + rowIdx * tileSize + tileSize / 2;
      yAxisGroup.appendChild(
        svgEl("text", {
          x: marginLeft - 10,
          y: (cy + 3.5).toFixed(1),
          fill: theme.textColor,
          "font-size": 11,
          "text-anchor": "end"
        }, yLabels[rowIdx])
      );
    });
    svg.appendChild(yAxisGroup);

    // Sparse tile layer: 1 background rect + 1 gridline path + non-zero tiles only
    const gap = 2;
    const cellSize = Math.max(8, tileSize - gap);
    const tileGroup = svgEl("g");

    tileGroup.appendChild(
      svgEl("rect", {
        x: marginLeft,
        y: marginTop,
        width: gridW,
        height: gridH,
        rx: 2,
        ry: 2,
        fill: theme.zeroCellColor
      })
    );

    const gridPath = buildMatrixGridPath(marginLeft, marginTop, heatmapPorts.length, sortedServices.length, tileSize);
    if (gridPath) {
      tileGroup.appendChild(
        svgEl("path", {
          d: gridPath,
          fill: "none",
          stroke: theme.paperBg,
          "stroke-width": gap,
          "pointer-events": "none"
        })
      );
    }

    sortedServices.forEach((svc, rowIdx) => {
      const y = marginTop + rowIdx * tileSize + gap / 2;
      heatmapPorts.forEach((portLabel, colIdx) => {
        const count = sortedZ[rowIdx][colIdx];
        if (count <= 0) {
          return;
        }
        const x = marginLeft + colIdx * tileSize + gap / 2;
        const fill = sampleColorGradient(heatStops, maxCellCount > 1 ? (count - 1) / (maxCellCount - 1) : 1);

        tileGroup.appendChild(
          svgEl("rect", {
            x: x.toFixed(1),
            y: y.toFixed(1),
            width: cellSize.toFixed(1),
            height: cellSize.toFixed(1),
            rx: 2,
            ry: 2,
            fill,
            className: "svg-matrix-tile is-active",
            "pointer-events": "none"
          })
        );

        tileGroup.appendChild(
          svgEl("text", {
            x: (x + cellSize / 2).toFixed(1),
            y: (y + cellSize / 2 + 4).toFixed(1),
            fill: pickContrastTextColor(fill),
            "font-size": cellSize >= 26 ? 11.5 : 10,
            "font-weight": 600,
            "text-anchor": "middle",
            "pointer-events": "none"
          }, String(count))
        );
      });
    });

    const hoverOutline = svgEl("rect", {
      x: 0,
      y: 0,
      width: cellSize.toFixed(1),
      height: cellSize.toFixed(1),
      rx: 2,
      ry: 2,
      fill: "none",
      stroke: theme.textColor,
      "stroke-width": 1.25,
      "stroke-opacity": 0.55,
      "pointer-events": "none",
      style: { display: "none" }
    });
    tileGroup.appendChild(hoverOutline);
    svg.appendChild(tileGroup);

    // Single delegated pointer handler for all cells
    let activeKey = "";
    svg.addEventListener("pointermove", event => {
      const rect = svg.getBoundingClientRect();
      const sx = (event.clientX - rect.left) * (dynamicWidth / (rect.width || dynamicWidth));
      const sy = (event.clientY - rect.top) * (dynamicHeight / (rect.height || dynamicHeight));

      if (sx >= marginLeft && sx < marginLeft + gridW && sy >= marginTop && sy < marginTop + gridH) {
        const colIdx = Math.floor((sx - marginLeft) / tileSize);
        const rowIdx = Math.floor((sy - marginTop) / tileSize);
        if (rowIdx >= 0 && rowIdx < sortedServices.length && colIdx >= 0 && colIdx < heatmapPorts.length) {
          const key = `${rowIdx}:${colIdx}`;
          if (key !== activeKey) {
            activeKey = key;
            const svc = sortedServices[rowIdx];
            const portLabel = heatmapPorts[colIdx];
            const count = sortedZ[rowIdx][colIdx];
            hoverOutline.setAttribute("x", (marginLeft + colIdx * tileSize + gap / 2).toFixed(1));
            hoverOutline.setAttribute("y", (marginTop + rowIdx * tileSize + gap / 2).toFixed(1));
            hoverOutline.style.display = "";
            showTooltip([
              `${svc} · ${portLabel}`,
              `Occurrences: ${count}`,
              `Service total: ${sortedTotals[rowIdx]}`
            ], event);
          } else {
            positionTooltip(event);
          }
          return;
        }
      }

      if (activeKey) {
        activeKey = "";
        hoverOutline.style.display = "none";
        hideTooltip();
      }
    });

    svg.addEventListener("pointerleave", () => {
      activeKey = "";
      hoverOutline.style.display = "none";
      hideTooltip();
    });

    mountSvg(container, svg);
  }

  /* -------------------------------------------------------------------------
   * 5. Open Ports Per Host (Horizontally Scrollable Vertical Bars + Rarity)
   * ------------------------------------------------------------------------- */
  function renderOpenPortsPerHostChart(analytics) {
    const container = document.getElementById("openPortsPerHostChart");
    if (!container) {
      return;
    }

    const allEntries = analytics.matrix.hostOpenPortCounts;
    if (allEntries.length === 0) {
      setChartCapNotice(container, "");
      purgePlot("openPortsPerHostChart");
      return;
    }

    const MAX_HOSTS = 250;
    const entries = allEntries.slice(0, MAX_HOSTS);
    setChartCapNotice(
      container,
      allEntries.length > MAX_HOSTS
        ? `Showing top ${MAX_HOSTS} of ${allEntries.length} hosts by open port count. Filter via Host Scope to inspect other hosts.`
        : ""
    );

    const theme = getPlotTheme();
    const dark = theme.dark;
    const showTcp = openPortsSeriesVisibility.TCP;
    const showUdp = openPortsSeriesVisibility.UDP;
    const showRarity = openPortsSeriesVisibility.Rarity;

    const maxVisibleTotal = Math.max(
      1,
      ...entries.map(e => (showTcp ? e.tcp : 0) + (showUdp ? e.udp : 0))
    );
    const yStep = computeNiceAxisStep(maxVisibleTotal, 8);
    const yAxisTop = Math.max(yStep, Math.ceil(maxVisibleTotal / yStep) * yStep);
    const yTicks = [];
    for (let v = 0; v <= yAxisTop; v += yStep) {
      yTicks.push(v);
    }

    const labels = entries.map(e => utils.truncateLabel(e.host, 24));
    const maxLabelLen = labels.reduce((max, s) => Math.max(max, s.length), 0);

    const parentWidth = container.parentElement ? container.parentElement.clientWidth : 0;
    const winW = typeof window !== "undefined" ? window.innerWidth : 1280;
    const minViewportWidth = Math.max(640, (parentWidth || (winW - 64)) - 4);
    const marginLeft = Math.max(60, Math.min(110, Math.ceil(maxLabelLen * 3.9)));
    const marginRight = showRarity ? 56 : 24;
    const marginTop = 52;
    const plotH = 220;
    const marginBottom = Math.min(142, Math.max(78, Math.ceil(maxLabelLen * 4.8 + 26)));
    const dynamicHeight = marginTop + plotH + marginBottom;

    const minPitch = 34;
    const naturalPlotW = Math.max(entries.length * minPitch, minViewportWidth - marginLeft - marginRight);
    const dynamicWidth = Math.round(marginLeft + naturalPlotW + marginRight);
    const pitch = naturalPlotW / entries.length;
    const barWidth = Math.max(12, Math.min(44, Math.floor(pitch * 0.66)));

    container.style.height = `${dynamicHeight}px`;
    container.style.width = `${dynamicWidth}px`;
    container.style.margin = dynamicWidth <= minViewportWidth ? "0 auto" : "0";

    const svg = createSvgRoot(dynamicWidth, dynamicHeight, theme, "Open Ports Per Host");
    const bottomY = marginTop + plotH;
    const scaleY = val => bottomY - (val / yAxisTop) * plotH;
    const scaleRarityY = score => bottomY - (utils.clamp(score, 0, 100) / 100) * plotH;

    // Interactive top legend (anchored near left-of-visible area so always accessible without scrolling)
    const rarityColor = dark ? "#818cf8" : "#4f46e5";
    const legendItems = [
      { key: "TCP", label: "TCP", color: "#3b82f6", shape: "rect" },
      { key: "UDP", label: "UDP", color: "#0891b2", shape: "rect" },
      { key: "Rarity", label: "Rarity", color: rarityColor, shape: "diamond" }
    ];
    const legendGroup = svgEl("g");
    const legendAnchorRight = Math.min(dynamicWidth - marginRight, Math.max(marginLeft + 260, minViewportWidth - marginRight));
    let lx = legendAnchorRight;
    for (let i = legendItems.length - 1; i >= 0; i -= 1) {
      const item = legendItems[i];
      const active = openPortsSeriesVisibility[item.key];
      const itemW = item.label.length * 7 + 26;
      lx -= itemW;
      const itemG = svgEl("g", {
        className: active ? "svg-legend-item" : "svg-legend-item is-muted",
        role: "button",
        tabindex: 0,
        "aria-pressed": active ? "true" : "false"
      });
      if (item.shape === "diamond") {
        const cx = lx + 7;
        const cy = 18;
        itemG.appendChild(
          svgEl("polygon", {
            points: `${cx},${cy - 5} ${cx + 5},${cy} ${cx},${cy + 5} ${cx - 5},${cy}`,
            fill: item.color,
            stroke: theme.paperBg,
            "stroke-width": 1
          })
        );
      } else {
        itemG.appendChild(
          svgEl("rect", { x: lx + 1, y: 13, width: 12, height: 10, rx: 2, fill: item.color })
        );
      }
      itemG.appendChild(
        svgEl("text", { x: lx + 18, y: 22, fill: theme.textColor, "font-size": 11.5, "font-weight": 500 }, item.label)
      );
      const toggleSeries = () => {
        openPortsSeriesVisibility[item.key] = !openPortsSeriesVisibility[item.key];
        renderOpenPortsPerHostChart(analytics);
      };
      itemG.addEventListener("click", toggleSeries);
      itemG.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggleSeries();
        }
      });
      legendGroup.appendChild(itemG);
      lx -= 12;
    }
    svg.appendChild(legendGroup);

    // Horizontal gridlines & Left Y-Axis (Open ports)
    yTicks.forEach(val => {
      const y = scaleY(val);
      svg.appendChild(
        svgEl("line", {
          x1: marginLeft,
          x2: marginLeft + naturalPlotW,
          y1: y.toFixed(1),
          y2: y.toFixed(1),
          stroke: val === 0 ? theme.lineColor : theme.guideColor,
          "stroke-width": val === 0 ? 1.2 : 1
        })
      );
      svg.appendChild(
        svgEl("text", {
          x: marginLeft - 8,
          y: (y + 3.5).toFixed(1),
          fill: theme.mutedColor,
          "font-size": 10.5,
          "text-anchor": "end"
        }, String(val))
      );
    });
    svg.appendChild(
      svgEl("line", { x1: marginLeft, x2: marginLeft, y1: marginTop, y2: bottomY, stroke: theme.lineColor, "stroke-width": 1 })
    );
    svg.appendChild(
      svgEl("text", {
        x: 15,
        y: (marginTop + plotH / 2).toFixed(1),
        fill: theme.mutedColor,
        "font-size": 11,
        "font-weight": 600,
        "text-anchor": "middle",
        transform: `rotate(-90 15 ${(marginTop + plotH / 2).toFixed(1)})`
      }, "Open ports")
    );

    // Right Y-Axis (Rarity 0..100)
    if (showRarity) {
      const rxAxis = marginLeft + naturalPlotW;
      svg.appendChild(
        svgEl("line", { x1: rxAxis, x2: rxAxis, y1: marginTop, y2: bottomY, stroke: theme.lineColor, "stroke-width": 1 })
      );
      [0, 20, 40, 60, 80, 100].forEach(val => {
        const y = scaleRarityY(val);
        svg.appendChild(
          svgEl("line", { x1: rxAxis, x2: rxAxis + 4, y1: y.toFixed(1), y2: y.toFixed(1), stroke: theme.lineColor, "stroke-width": 1 })
        );
        svg.appendChild(
          svgEl("text", {
            x: rxAxis + 8,
            y: (y + 3.5).toFixed(1),
            fill: theme.mutedColor,
            "font-size": 10,
            "text-anchor": "start"
          }, String(val))
        );
      });
      svg.appendChild(
        svgEl("text", {
          x: dynamicWidth - 13,
          y: (marginTop + plotH / 2).toFixed(1),
          fill: rarityColor,
          "font-size": 11,
          "font-weight": 600,
          "text-anchor": "middle",
          transform: `rotate(90 ${dynamicWidth - 13} ${(marginTop + plotH / 2).toFixed(1)})`
        }, "Rarity")
      );
    }

    // Vertical bars, angled host labels, and rarity diamonds
    const barsGroup = svgEl("g");
    const rarityGroup = svgEl("g");
    const labelsGroup = svgEl("g");

    entries.forEach((entry, idx) => {
      const cx = marginLeft + idx * pitch + pitch / 2;
      const barX = cx - barWidth / 2;

      const drivers = entry.uniquenessContributors.length > 0
        ? ` (${entry.uniquenessContributors.slice(0, 3).join(", ")})`
        : "";
      const tooltipLines = [
        entry.host,
        `Total open ports: ${entry.total}`,
        `TCP: ${entry.tcp} · UDP: ${entry.udp}`,
        `Rarity: ${entry.uniqueness.toFixed(1)}${drivers}`
      ];

      let yCursor = bottomY;
      if (showTcp && entry.tcp > 0) {
        const h = Math.max(2, (entry.tcp / yAxisTop) * plotH);
        const yTop = yCursor - h;
        const rect = svgEl("rect", {
          x: barX.toFixed(1),
          y: yTop.toFixed(1),
          width: barWidth.toFixed(1),
          height: h.toFixed(1),
          rx: 2,
          ry: 2,
          fill: "#3b82f6",
          stroke: "#2563eb",
          "stroke-width": 1,
          className: "svg-bar-segment"
        });
        bindTooltip(rect, tooltipLines);
        barsGroup.appendChild(rect);
        yCursor = yTop;
      }

      if (showUdp && entry.udp > 0) {
        const h = Math.max(2, (entry.udp / yAxisTop) * plotH);
        const yTop = yCursor - h;
        const rect = svgEl("rect", {
          x: barX.toFixed(1),
          y: yTop.toFixed(1),
          width: barWidth.toFixed(1),
          height: h.toFixed(1),
          rx: 2,
          ry: 2,
          fill: "#0891b2",
          stroke: "#0e7490",
          "stroke-width": 1,
          className: "svg-bar-segment"
        });
        bindTooltip(rect, tooltipLines);
        barsGroup.appendChild(rect);
        yCursor = yTop;
      }

      const visibleTotal = (showTcp ? entry.tcp : 0) + (showUdp ? entry.udp : 0);
      const ry = showRarity ? scaleRarityY(entry.uniqueness) : null;
      if (visibleTotal > 0 && pitch >= 26) {
        const defaultLabelY = yCursor - 6;
        const labelY = (ry !== null && Math.abs(ry - defaultLabelY) < 10)
          ? Math.min(defaultLabelY, ry - 10)
          : defaultLabelY;
        barsGroup.appendChild(
          svgEl("text", {
            x: cx.toFixed(1),
            y: Math.max(marginTop - 12, labelY).toFixed(1),
            fill: theme.mutedColor,
            "font-size": 10,
            "font-weight": 600,
            "text-anchor": "middle",
            "pointer-events": "none"
          }, String(visibleTotal))
        );
      }

      if (showRarity) {
        const r = 5;
        const diamond = svgEl("polygon", {
          points: `${cx.toFixed(1)},${(ry - r).toFixed(1)} ${(cx + r).toFixed(1)},${ry.toFixed(1)} ${cx.toFixed(1)},${(ry + r).toFixed(1)} ${(cx - r).toFixed(1)},${ry.toFixed(1)}`,
          fill: rarityColor,
          stroke: theme.paperBg,
          "stroke-width": 1.5,
          className: "svg-rarity-marker"
        });
        bindTooltip(diamond, tooltipLines);
        rarityGroup.appendChild(diamond);
      }

      labelsGroup.appendChild(
        svgEl("line", { x1: cx.toFixed(1), x2: cx.toFixed(1), y1: bottomY, y2: bottomY + 5, stroke: theme.lineColor, "stroke-width": 1 })
      );
      const labelNode = svgEl("text", {
        x: cx.toFixed(1),
        y: (bottomY + 14).toFixed(1),
        fill: theme.textColor,
        "font-size": 10.5,
        "text-anchor": "end",
        transform: `rotate(-38 ${cx.toFixed(1)} ${(bottomY + 14).toFixed(1)})`
      }, labels[idx]);
      bindTooltip(labelNode, tooltipLines);
      labelsGroup.appendChild(labelNode);
    });

    svg.appendChild(barsGroup);
    svg.appendChild(rarityGroup);
    svg.appendChild(labelsGroup);
    mountSvg(container, svg);
  }

  /* -------------------------------------------------------------------------
   * 6. Host-Service Relationships (Delegated 2-Column SVG Sankey; Omitted on Large Scopes)
   * ------------------------------------------------------------------------- */
  const SANKEY_LIMITS = Object.freeze({
    MAX_HOSTS: 50,
    MAX_SERVICES: 35,
    MAX_LINKS: 500
  });

  function isHostServiceGraphWithinLimits(analytics) {
    if (!analytics || !analytics.matrix) {
      return false;
    }
    const { hosts, serviceGraphCounts, hostServiceLabels } = analytics.matrix;
    if (hosts.length === 0 || serviceGraphCounts.size === 0) {
      return true;
    }
    if (serviceGraphCounts.size > SANKEY_LIMITS.MAX_SERVICES) {
      return false;
    }
    let activeHosts = 0;
    let totalLinks = 0;
    for (let i = 0; i < hosts.length; i += 1) {
      const svcs = hostServiceLabels.get(hosts[i]);
      const count = svcs ? svcs.size : 0;
      if (count > 0) {
        activeHosts += 1;
        totalLinks += count;
        if (activeHosts > SANKEY_LIMITS.MAX_HOSTS || totalLinks > SANKEY_LIMITS.MAX_LINKS) {
          return false;
        }
      }
    }
    return true;
  }

  function syncHostServiceGraphVisibility(analytics) {
    const container = document.getElementById("hostServiceGraph");
    const card = container ? container.closest("details.visualization-card-collapsible") : null;
    const allowed = isHostServiceGraphWithinLimits(analytics);
    if (card) {
      card.hidden = !allowed;
      if (!allowed) {
        card.open = false;
      }
    }
    if (!allowed) {
      purgePlot("hostServiceGraph", "");
    }
    return allowed;
  }

  function renderHostServiceGraph(analytics) {
    const container = document.getElementById("hostServiceGraph");
    if (!container) {
      return;
    }

    if (!syncHostServiceGraphVisibility(analytics)) {
      return;
    }

    const { hosts, serviceGraphCounts, hostServiceLabels } = analytics.matrix;
    if (hosts.length === 0) {
      purgePlot("hostServiceGraph");
      return;
    }

    const theme = getPlotTheme();
    const dark = theme.dark;

    const sortedServices = Array.from(serviceGraphCounts.entries())
      .sort((a, b) => (b[1] - a[1]) || utils.compareNatural(a[0], b[0]))
      .map(([service]) => service);
    const sortedHosts = hosts
      .filter(host => (hostServiceLabels.get(host) || new Set()).size > 0)
      .sort(utils.compareNatural);

    if (sortedHosts.length === 0 || sortedServices.length === 0) {
      purgePlot("hostServiceGraph");
      return;
    }

    setChartCapNotice(container, "");

    const serviceIndex = new Map(sortedServices.map((svc, i) => [svc, i]));
    const links = [];
    const hostDegree = new Array(sortedHosts.length).fill(0);
    const svcDegree = new Array(sortedServices.length).fill(0);

    sortedHosts.forEach((host, hIdx) => {
      const seen = Array.from(hostServiceLabels.get(host) || [])
        .filter(svc => serviceIndex.has(svc))
        .sort((a, b) => (serviceIndex.get(a) || 0) - (serviceIndex.get(b) || 0));
      seen.forEach(svc => {
        const sIdx = serviceIndex.get(svc);
        links.push({ hIdx, sIdx, host, svc });
        hostDegree[hIdx] += 1;
        svcDegree[sIdx] += 1;
      });
    });

    if (links.length === 0) {
      purgePlot("hostServiceGraph");
      return;
    }

    const parentWidth = container.parentElement ? container.parentElement.clientWidth : 0;
    const winW = typeof window !== "undefined" ? window.innerWidth : 1280;
    const dynamicWidth = Math.max(820, Math.min(parentWidth || (winW - 48), 1500));
    const maxNodeCount = Math.max(sortedHosts.length, sortedServices.length);
    const dynamicHeight = Math.min(1280, Math.max(460, maxNodeCount * 22 + 40));

    const hostDisplay = sortedHosts.map(h => utils.truncateLabel(h, 30));
    const svcDisplay = sortedServices.map(s => utils.truncateLabel(s, 30));
    const leftLabelW = Math.min(220, Math.max(120, Math.ceil(Math.max(...hostDisplay.map(s => s.length)) * 6.5 + 16)));
    const rightLabelW = Math.min(220, Math.max(120, Math.ceil(Math.max(...svcDisplay.map(s => s.length)) * 6.5 + 16)));
    const nodeW = 14;
    const padTop = 20;
    const padBottom = 20;
    const usableH = dynamicHeight - padTop - padBottom;
    const leftX = leftLabelW;
    const rightX = dynamicWidth - rightLabelW - nodeW;

    function layoutColumn(degrees) {
      const count = degrees.length;
      const gap = count > 30 ? 4 : (count > 16 ? 7 : 10);
      const totalGap = Math.max(0, count - 1) * gap;
      const availH = Math.max(count * 8, usableH - totalGap);
      const totalDeg = degrees.reduce((sum, d) => sum + Math.max(1, d), 0) || 1;
      const nodes = [];
      let y = padTop;
      degrees.forEach((deg, idx) => {
        const h = Math.max(8, (Math.max(1, deg) / totalDeg) * availH);
        nodes.push({ idx, y, h, deg, cursor: y });
        y += h + gap;
      });
      const used = y - gap - padTop;
      if (used > usableH && used > 0) {
        const scale = usableH / used;
        let ny = padTop;
        nodes.forEach(n => {
          n.y = ny;
          n.h = Math.max(4, n.h * scale);
          n.cursor = n.y;
          ny += n.h + gap * scale;
        });
      }
      return nodes;
    }

    const hostNodes = layoutColumn(hostDegree);
    const svcNodes = layoutColumn(svcDegree);

    container.style.height = `${dynamicHeight}px`;
    container.style.width = `${dynamicWidth}px`;
    container.style.margin = "0 auto";

    const svg = createSvgRoot(dynamicWidth, dynamicHeight, theme, "Host-Service Relationships");
    const linkBaseColor = dark ? "rgba(96, 165, 250, 0.28)" : "rgba(59, 130, 246, 0.22)";
    const linkHighlightColor = dark ? "rgba(96, 165, 250, 0.78)" : "rgba(37, 99, 235, 0.72)";
    svg.style.setProperty("--sankey-highlight-color", linkHighlightColor);

    const linkGroup = svgEl("g", { className: "svg-sankey-links" });
    const nodeGroup = svgEl("g");
    const linksByHost = Array.from({ length: sortedHosts.length }, () => []);
    const linksBySvc = Array.from({ length: sortedServices.length }, () => []);

    links.sort((a, b) => (a.hIdx - b.hIdx) || (a.sIdx - b.sIdx));

    const x0 = leftX + nodeW;
    const x1 = rightX;
    const cx = (x0 + x1) / 2;

    links.forEach((link, lIdx) => {
      const hn = hostNodes[link.hIdx];
      const sn = svcNodes[link.sIdx];
      const lh = hn.deg > 0 ? hn.h / hn.deg : 4;
      const sh = sn.deg > 0 ? sn.h / sn.deg : 4;
      const y0a = hn.cursor;
      const y0b = y0a + lh;
      hn.cursor = y0b;

      const y1a = sn.cursor;
      const y1b = y1a + sh;
      sn.cursor = y1b;

      const d = [
        `M ${x0.toFixed(1)},${y0a.toFixed(1)}`,
        `C ${cx.toFixed(1)},${y0a.toFixed(1)} ${cx.toFixed(1)},${y1a.toFixed(1)} ${x1.toFixed(1)},${y1a.toFixed(1)}`,
        `L ${x1.toFixed(1)},${y1b.toFixed(1)}`,
        `C ${cx.toFixed(1)},${y1b.toFixed(1)} ${cx.toFixed(1)},${y0b.toFixed(1)} ${x0.toFixed(1)},${y0b.toFixed(1)}`,
        "Z"
      ].join(" ");

      const path = svgEl("path", {
        d,
        fill: linkBaseColor,
        className: "svg-sankey-link",
        dataset: { kind: "link", idx: String(lIdx) }
      });
      linksByHost[link.hIdx].push(path);
      linksBySvc[link.sIdx].push(path);
      linkGroup.appendChild(path);
    });

    hostNodes.forEach((hn, i) => {
      nodeGroup.appendChild(
        svgEl("rect", {
          x: leftX,
          y: hn.y.toFixed(1),
          width: nodeW,
          height: hn.h.toFixed(1),
          rx: 2,
          fill: dark ? "#64748b" : "#475569",
          stroke: theme.lineColor,
          "stroke-width": 0.8,
          className: "svg-sankey-node",
          dataset: { kind: "host", idx: String(i) }
        })
      );
      nodeGroup.appendChild(
        svgEl("text", {
          x: leftX - 8,
          y: (hn.y + hn.h / 2 + 3.5).toFixed(1),
          fill: theme.textColor,
          "font-size": 10.5,
          "text-anchor": "end",
          dataset: { kind: "host", idx: String(i) }
        }, hostDisplay[i])
      );
    });

    svcNodes.forEach((sn, i) => {
      nodeGroup.appendChild(
        svgEl("rect", {
          x: rightX,
          y: sn.y.toFixed(1),
          width: nodeW,
          height: sn.h.toFixed(1),
          rx: 2,
          fill: dark ? "#60a5fa" : "#3b82f6",
          stroke: theme.lineColor,
          "stroke-width": 0.8,
          className: "svg-sankey-node",
          dataset: { kind: "svc", idx: String(i) }
        })
      );
      nodeGroup.appendChild(
        svgEl("text", {
          x: rightX + nodeW + 8,
          y: (sn.y + sn.h / 2 + 3.5).toFixed(1),
          fill: theme.textColor,
          "font-size": 10.5,
          "text-anchor": "start",
          dataset: { kind: "svc", idx: String(i) }
        }, svcDisplay[i])
      );
    });

    // O(degree) CSS-class hover highlighting + single delegated tooltip listener
    let activeKey = "";
    let activePaths = [];

    function clearHighlight() {
      if (activePaths.length > 0) {
        for (let i = 0; i < activePaths.length; i += 1) {
          activePaths[i].classList.remove("is-highlighted");
        }
        activePaths = [];
      }
      linkGroup.classList.remove("is-dimmed");
      activeKey = "";
    }

    function applyHighlight(paths, key) {
      if (key === activeKey) {
        return;
      }
      clearHighlight();
      activeKey = key;
      activePaths = paths;
      linkGroup.classList.add("is-dimmed");
      for (let i = 0; i < activePaths.length; i += 1) {
        activePaths[i].classList.add("is-highlighted");
      }
    }

    svg.addEventListener("pointermove", event => {
      const target = event.target instanceof Element ? event.target : null;
      const kind = target && target.dataset ? target.dataset.kind : "";
      const rawIdx = target && target.dataset ? target.dataset.idx : "";
      const idx = rawIdx !== "" ? Number(rawIdx) : -1;

      if (!kind || idx < 0) {
        if (activeKey) {
          clearHighlight();
          hideTooltip();
        }
        return;
      }

      const key = `${kind}:${idx}`;
      if (key !== activeKey) {
        if (kind === "link" && links[idx]) {
          applyHighlight([target], key);
          showTooltip([`${links[idx].host} → ${links[idx].svc}`], event);
        } else if (kind === "host" && hostNodes[idx]) {
          applyHighlight(linksByHost[idx] || [], key);
          const deg = hostNodes[idx].deg;
          showTooltip([sortedHosts[idx], `${deg} service${deg === 1 ? "" : "s"}`], event);
        } else if (kind === "svc" && svcNodes[idx]) {
          applyHighlight(linksBySvc[idx] || [], key);
          const deg = svcNodes[idx].deg;
          showTooltip([sortedServices[idx], `${deg} host${deg === 1 ? "" : "s"}`], event);
        }
      } else {
        positionTooltip(event);
      }
    });

    svg.addEventListener("pointerleave", () => {
      clearHighlight();
      hideTooltip();
    });

    svg.appendChild(linkGroup);
    svg.appendChild(nodeGroup);
    mountSvg(container, svg);
  }

  /* -------------------------------------------------------------------------
   * Chart Lifecycle, Lazy Card Rendering & Pure-JS 2x Retina PNG Export
   * ------------------------------------------------------------------------- */
  function renderVisualizationById(plotId, analytics) {
    if (!analytics) {
      return;
    }
    switch (plotId) {
      case "serviceChart":
        renderServiceChart(analytics);
        break;
      case "osTreemap":
        renderOsTreemap(analytics);
        break;
      case "portHostMatrix":
        renderPortHostMatrix(analytics);
        break;
      case "protocolPortMatrix":
        renderProtocolPortMatrix(analytics);
        break;
      case "openPortsPerHostChart":
        renderOpenPortsPerHostChart(analytics);
        break;
      case "hostServiceGraph":
        renderHostServiceGraph(analytics);
        break;
      default:
        break;
    }
  }

  function renderAllVisualizations(analytics) {
    latestAnalytics = analytics;
    const sankeyAllowed = syncHostServiceGraphVisibility(analytics);
    const allPlotIds = [
      "serviceChart",
      "osTreemap",
      "portHostMatrix",
      "protocolPortMatrix",
      "openPortsPerHostChart",
      "hostServiceGraph"
    ];
    allPlotIds.forEach(plotId => {
      if (plotId === "hostServiceGraph" && !sankeyAllowed) {
        return;
      }
      const elNode = document.getElementById(plotId);
      if (!elNode) {
        return;
      }
      if (isPlotCardOpen(plotId)) {
        renderVisualizationById(plotId, analytics);
      } else {
        elNode.dataset.needsRender = "true";
      }
    });
  }

  function refreshPlot(plotId) {
    const plotElement = document.getElementById(plotId);
    if (!plotElement || !latestAnalytics) {
      return;
    }
    if (plotElement.dataset.needsRender === "true" || plotId === "serviceChart" || plotId === "osTreemap" || plotId === "openPortsPerHostChart" || plotId === "hostServiceGraph") {
      renderVisualizationById(plotId, latestAnalytics);
    }
  }

  function initializeCollapsibleVisualizations() {
    document.querySelectorAll("details.visualization-card-collapsible").forEach(detailsEl => {
      if (detailsEl.dataset.collapsibleBound === "true") {
        return;
      }
      const refresh = () => {
        const targets = (detailsEl.dataset.plotTargets || "").split(/\s+/).filter(Boolean);
        targets.forEach(refreshPlot);
      };

      detailsEl.addEventListener("toggle", () => {
        if (!detailsEl.open) {
          hideTooltip();
          return;
        }
        refresh();
      });

      if (detailsEl.open) {
        window.requestAnimationFrame(refresh);
      }
      detailsEl.dataset.collapsibleBound = "true";
    });

    if (typeof window !== "undefined" && !document.body.dataset.svgChartResizeBound) {
      document.body.dataset.svgChartResizeBound = "true";
      let resizeTimer = null;
      window.addEventListener("resize", () => {
        if (resizeTimer) {
          window.clearTimeout(resizeTimer);
        }
        resizeTimer = window.setTimeout(() => {
          if (!latestAnalytics) {
            return;
          }
          ["serviceChart", "osTreemap", "openPortsPerHostChart", "hostServiceGraph", "portHostMatrix", "protocolPortMatrix"].forEach(id => {
            if (isPlotCardOpen(id)) {
              renderVisualizationById(id, latestAnalytics);
            }
          });
        }, 160);
      }, { passive: true });
    }
  }

  function exportSvgElementToPng(svgElement, filename) {
    return new Promise((resolve, reject) => {
      if (!svgElement) {
        reject(new Error("Missing SVG element"));
        return;
      }
      const width = Number(svgElement.getAttribute("width")) || svgElement.clientWidth || 800;
      const height = Number(svgElement.getAttribute("height")) || svgElement.clientHeight || 400;
      const maxCanvasDim = 16000;
      const scale = Math.min(2, maxCanvasDim / Math.max(width, height, 1));
      const bgColor = (svgElement.dataset && svgElement.dataset.bgColor) || getPlotTheme().paperBg;

      const clone = svgElement.cloneNode(true);
      clone.setAttribute("xmlns", SVG_NS);
      clone.setAttribute("width", String(width));
      clone.setAttribute("height", String(height));

      const serializer = new XMLSerializer();
      const svgString = serializer.serializeToString(clone);
      const svgBlob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
      const svgUrl = URL.createObjectURL(svgBlob);

      const image = new Image();
      image.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(width * scale);
          canvas.height = Math.round(height * scale);
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            URL.revokeObjectURL(svgUrl);
            reject(new Error("Canvas 2D context unavailable"));
            return;
          }
          ctx.scale(scale, scale);
          ctx.fillStyle = bgColor;
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(image, 0, 0, width, height);
          URL.revokeObjectURL(svgUrl);

          canvas.toBlob(pngBlob => {
            if (!pngBlob) {
              reject(new Error("PNG encoding failed"));
              return;
            }
            const pngUrl = URL.createObjectURL(pngBlob);
            const link = el("a", { href: pngUrl, download: `${filename}.png` });
            link.click();
            window.setTimeout(() => URL.revokeObjectURL(pngUrl), 1000);
            resolve(pngBlob);
          }, "image/png");
        } catch (err) {
          URL.revokeObjectURL(svgUrl);
          reject(err);
        }
      };
      image.onerror = () => {
        URL.revokeObjectURL(svgUrl);
        reject(new Error("Failed to rasterize SVG chart"));
      };
      image.src = svgUrl;
    });
  }

  function initializePlotExportButtons(model) {
    const meta = (model && model.meta) || {};
    const hashSource = [meta.args || "", meta.start || "", meta.version || "", document.title || ""].join("|");
    const exportHash = utils.computeStableHashFragment(hashSource, 4);

    if (typeof document === "undefined" || document.body.dataset.plotExportBound === "true") {
      return;
    }
    document.body.dataset.plotExportBound = "true";

    document.addEventListener("click", async event => {
      const button = event.target instanceof Element ? event.target.closest("[data-plot-export]") : null;
      if (!button) {
        return;
      }
      const plotId = button.getAttribute("data-plot-export");
      const plotElement = plotId ? document.getElementById(plotId) : null;
      const svgElement = plotElement ? plotElement.querySelector("svg.nmapview-svg-chart") : null;
      if (!svgElement) {
        utils.showClipboardFeedback("No chart data to export", true);
        return;
      }
      const exportSlug = PLOT_EXPORT_SLUGS[plotId] || utils.sanitizeFilename(plotId);
      try {
        await exportSvgElementToPng(svgElement, `nmapview-${exportSlug}-${exportHash}`);
        utils.showClipboardFeedback("Exported chart PNG");
      } catch (_error) {
        utils.showClipboardFeedback("Chart PNG export failed", true);
      }
    });
  }

  NmapView.charts = {
    computeUncommonPortThreshold,
    computeNiceAxisStep,
    buildParetoServiceSlices,
    computeSquarifiedTreemap,
    exportSvgElementToPng,
    purgeChartsInContainer,
    createOpenPortsPerHostCard,
    createOsDistributionCard,
    createServiceDistributionCard,
    createHostServiceRelationshipsCard,
    createHostPortMatrixCard,
    createServicePortHeatmapCard,
    renderAllVisualizations,
    renderPortHostMatrix,
    initializeCollapsibleVisualizations,
    initializePlotExportButtons
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
