(function (root) {
  "use strict";

  const NmapView = (root.NmapView = root.NmapView || {});
  const { CONFIG, utils } = NmapView;
  const { el, clearEl } = utils;

  const instancesByTable = new WeakMap();
  const activeInstances = new Set();

  /* -------------------------------------------------------------------------
   * Pure-JS CRC-32 + Minimal ZIP (STORE) + OpenXML (.xlsx) Writer
   * ------------------------------------------------------------------------- */
  const CRC32_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) {
      let c = i;
      for (let k = 0; k < 8; k += 1) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[i] = c >>> 0;
    }
    return table;
  })();

  function computeCrc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i += 1) {
      crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function encodeUtf8(text) {
    if (typeof TextEncoder === "function") {
      return new TextEncoder().encode(String(text || ""));
    }
    const str = unescape(encodeURIComponent(String(text || "")));
    const arr = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i += 1) {
      arr[i] = str.charCodeAt(i);
    }
    return arr;
  }

  function buildZipArchive(files) {
    const localParts = [];
    const centralParts = [];
    let offset = 0;
    // Fixed valid DOS timestamp (2026-01-01 00:00:00)
    const dosTime = 0;
    const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;

    files.forEach(file => {
      const nameBytes = encodeUtf8(file.name);
      const dataBytes = file.data instanceof Uint8Array ? file.data : encodeUtf8(file.data);
      const crc = computeCrc32(dataBytes);
      const size = dataBytes.length;

      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true); // Local file header signature
      lv.setUint16(4, 20, true);         // Version needed (2.0)
      lv.setUint16(6, 0x0800, true);     // General purpose bit flag (UTF-8)
      lv.setUint16(8, 0, true);          // Compression method: STORE
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      localHeader.set(nameBytes, 30);

      localParts.push(localHeader, dataBytes);

      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(centralHeader.buffer);
      cv.setUint32(0, 0x02014b50, true); // Central directory signature
      cv.setUint16(4, 20, true);         // Version made by
      cv.setUint16(6, 20, true);         // Version needed
      cv.setUint16(8, 0x0800, true);     // UTF-8 flag
      cv.setUint16(10, 0, true);         // STORE
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      centralHeader.set(nameBytes, 46);

      centralParts.push(centralHeader);
      offset += localHeader.length + size;
    });

    const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);   // End of central directory signature
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    const totalSize = offset + centralSize + eocd.length;
    const result = new Uint8Array(totalSize);
    let pos = 0;
    localParts.forEach(part => {
      result.set(part, pos);
      pos += part.length;
    });
    centralParts.forEach(part => {
      result.set(part, pos);
      pos += part.length;
    });
    result.set(eocd, pos);
    return result;
  }

  function escapeXmlText(value) {
    // Strip illegal XML 1.0 control characters so Excel never flags corrupt XML
    return String(value === undefined || value === null ? "" : value)
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  function colIndexToExcelRef(index) {
    let n = index + 1;
    let letters = "";
    while (n > 0) {
      const rem = (n - 1) % 26;
      letters = String.fromCharCode(65 + rem) + letters;
      n = Math.floor((n - 1) / 26);
    }
    return letters;
  }

  function isPlainExcelNumber(str) {
    return /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(str) && str.length <= 15 && Number.isFinite(Number(str));
  }

  function buildXlsxBytes(headers, rows, sheetName = "Sheet1") {
    const safeHeaders = Array.isArray(headers) ? headers.map(h => String(h === undefined || h === null ? "" : h)) : [];
    const safeRows = Array.isArray(rows) ? rows : [];
    const safeSheetName = escapeXmlText(String(sheetName || "Sheet1").replace(/[\\/*?:[\]]/g, " ").trim().slice(0, 31) || "Sheet1");

    const colWidths = safeHeaders.map(h => Math.min(48, Math.max(10, h.length + 3)));
    safeRows.forEach(row => {
      for (let c = 0; c < safeHeaders.length; c += 1) {
        const len = String(row[c] === undefined || row[c] === null ? "" : row[c]).length;
        if (len + 2 > colWidths[c]) {
          colWidths[c] = Math.min(48, len + 2);
        }
      }
    });

    const colsXml = colWidths.length > 0
      ? `<cols>${colWidths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`
      : "";

    const rowXmlParts = [];
    if (safeHeaders.length > 0) {
      const headerCells = safeHeaders.map((text, cIdx) => {
        const ref = `${colIndexToExcelRef(cIdx)}1`;
        return `<c r="${ref}" s="1" t="inlineStr"><is><t xml:space="preserve">${escapeXmlText(text)}</t></is></c>`;
      }).join("");
      rowXmlParts.push(`<row r="1">${headerCells}</row>`);
    }

    safeRows.forEach((row, rIdx) => {
      const rowNum = rIdx + 2;
      const cells = safeHeaders.map((_, cIdx) => {
        const raw = String(row[cIdx] === undefined || row[cIdx] === null ? "" : row[cIdx]);
        const ref = `${colIndexToExcelRef(cIdx)}${rowNum}`;
        if (raw && isPlainExcelNumber(raw)) {
          return `<c r="${ref}" t="n"><v>${raw}</v></c>`;
        }
        return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXmlText(raw)}</t></is></c>`;
      }).join("");
      rowXmlParts.push(`<row r="${rowNum}">${cells}</row>`);
    });

    const lastColRef = safeHeaders.length > 0 ? colIndexToExcelRef(safeHeaders.length - 1) : "A";
    const lastRowNum = Math.max(1, safeRows.length + 1);
    const autoFilterXml = safeHeaders.length > 0
      ? `<autoFilter ref="A1:${lastColRef}${lastRowNum}"/>`
      : "";

    const sheetXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      colsXml +
      `<sheetData>${rowXmlParts.join("")}</sheetData>` +
      autoFilterXml +
      "</worksheet>";

    const stylesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<fonts count="2">' +
      '<font><sz val="11"/><name val="Calibri"/></font>' +
      '<font><b/><sz val="11"/><name val="Calibri"/></font>' +
      "</fonts>" +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="2">' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
      "</cellXfs>" +
      "</styleSheet>";

    const workbookXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      `<sheets><sheet name="${safeSheetName}" sheetId="1" r:id="rId1"/></sheets>` +
      "</workbook>";

    const workbookRelsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      "</Relationships>";

    const rootRelsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      "</Relationships>";

    const contentTypesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      "</Types>";

    return buildZipArchive([
      { name: "[Content_Types].xml", data: contentTypesXml },
      { name: "_rels/.rels", data: rootRelsXml },
      { name: "xl/workbook.xml", data: workbookXml },
      { name: "xl/_rels/workbook.xml.rels", data: workbookRelsXml },
      { name: "xl/styles.xml", data: stylesXml },
      { name: "xl/worksheets/sheet1.xml", data: sheetXml }
    ]);
  }

  function neutralizeCsvFormula(str) {
    if (!str || isPlainExcelNumber(str)) {
      return str;
    }
    if (/^[=+\-@]/.test(str)) {
      return `'${str}`;
    }
    return str;
  }

  function formatCsvString(headers, rows, options = {}) {
    const { delimiter = ",", quote = '"' } = options || {};
    const quoteCell = val => {
      const str = neutralizeCsvFormula(
        String(val === undefined || val === null ? "" : val).replace(/\r?\n/g, " ").trim()
      );
      return `${quote}${str.replace(new RegExp(utils.escapeRegex(quote), "g"), quote + quote)}${quote}`;
    };
    const lines = [];
    if (Array.isArray(headers) && headers.length > 0) {
      lines.push(headers.map(quoteCell).join(delimiter));
    }
    (rows || []).forEach(row => {
      lines.push(row.map(quoteCell).join(delimiter));
    });
    return lines.join("\r\n");
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = el("a", { href: url, download: filename });
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* -------------------------------------------------------------------------
   * Shared Floating Menu Controller (ColVis & Cascading Copy -> Targets)
   * ------------------------------------------------------------------------- */
  let openMenuState = null;
  let globalMenuCloseBound = false;

  function closeAllMenus() {
    if (!openMenuState) {
      return;
    }
    const { menuEl, triggerBtn } = openMenuState;
    if (menuEl && menuEl.parentNode) {
      menuEl.parentNode.removeChild(menuEl);
    }
    if (triggerBtn) {
      triggerBtn.setAttribute("aria-expanded", "false");
    }
    openMenuState = null;
  }

  function ensureGlobalMenuDismissers() {
    if (globalMenuCloseBound || typeof document === "undefined") {
      return;
    }
    globalMenuCloseBound = true;
    document.addEventListener("pointerdown", event => {
      if (!openMenuState) {
        return;
      }
      const target = event.target;
      if (target instanceof Node) {
        if (openMenuState.menuEl.contains(target) || openMenuState.triggerBtn.contains(target)) {
          return;
        }
      }
      closeAllMenus();
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && openMenuState) {
        const trigger = openMenuState.triggerBtn;
        closeAllMenus();
        if (trigger && typeof trigger.focus === "function") {
          trigger.focus();
        }
      }
    });
    const syncOpenMenuPosition = () => {
      if (!openMenuState) {
        return;
      }
      positionFloatingMenu(openMenuState.menuEl, openMenuState.triggerBtn);
      const openSub = openMenuState.menuEl.querySelector(".nv-submenu");
      const openTrigger = openMenuState.menuEl.querySelector(".nv-submenu-trigger.is-open");
      if (openSub && openTrigger) {
        positionSubmenu(openSub, openTrigger);
      }
    };
    window.addEventListener("scroll", syncOpenMenuPosition, { passive: true });
    window.addEventListener("resize", syncOpenMenuPosition, { passive: true });
  }

  function positionFloatingMenu(menuEl, triggerBtn) {
    const rect = triggerBtn.getBoundingClientRect();
    const vw = window.innerWidth || document.documentElement.clientWidth || 1024;
    const vh = window.innerHeight || document.documentElement.clientHeight || 768;
    const pad = 8;

    menuEl.style.left = "0px";
    menuEl.style.top = "0px";
    const menuRect = menuEl.getBoundingClientRect();

    let left = rect.left;
    if (left + menuRect.width + pad > vw) {
      left = Math.max(pad, rect.right - menuRect.width);
    }
    let top = rect.bottom + 4;
    if (top + menuRect.height + pad > vh && rect.top - menuRect.height - 4 >= pad) {
      top = rect.top - menuRect.height - 4;
    }
    menuEl.style.left = `${Math.round(left)}px`;
    menuEl.style.top = `${Math.round(top)}px`;
  }

  function positionSubmenu(subMenuEl, itemEl) {
    const itemRect = itemEl.getBoundingClientRect();
    const vw = window.innerWidth || document.documentElement.clientWidth || 1024;
    const vh = window.innerHeight || document.documentElement.clientHeight || 768;
    const pad = 8;

    subMenuEl.style.left = "0px";
    subMenuEl.style.top = "0px";
    const subRect = subMenuEl.getBoundingClientRect();

    let left = itemRect.right + 4;
    if (left + subRect.width + pad > vw) {
      left = Math.max(pad, itemRect.left - subRect.width - 4);
    }
    let top = itemRect.top - 4;
    if (top + subRect.height + pad > vh) {
      top = Math.max(pad, vh - subRect.height - pad);
    }
    subMenuEl.style.left = `${Math.round(left)}px`;
    subMenuEl.style.top = `${Math.round(top)}px`;
  }

  function openDropdownMenu(triggerBtn, buildContent) {
    ensureGlobalMenuDismissers();
    if (openMenuState && openMenuState.triggerBtn === triggerBtn) {
      closeAllMenus();
      return;
    }
    closeAllMenus();

    const menuEl = el("div", { className: "nv-menu", role: "menu" });
    buildContent(menuEl, closeAllMenus);
    document.body.appendChild(menuEl);
    triggerBtn.setAttribute("aria-expanded", "true");
    openMenuState = { menuEl, triggerBtn };
    positionFloatingMenu(menuEl, triggerBtn);
  }

  /* -------------------------------------------------------------------------
   * Sticky Table Header (Zero-Dependency FixedHeader Replacement)
   * ------------------------------------------------------------------------- */
  let stickyScrollScheduled = false;
  let globalStickyListenersBound = false;

  function syncAllStickyHeaders() {
    stickyScrollScheduled = false;
    activeInstances.forEach(inst => {
      if (typeof inst.syncStickyHeader === "function") {
        inst.syncStickyHeader();
      }
    });
  }

  function scheduleStickyHeaderSync() {
    if (!stickyScrollScheduled && typeof window !== "undefined") {
      stickyScrollScheduled = true;
      window.requestAnimationFrame(syncAllStickyHeaders);
    }
  }

  function ensureGlobalStickyListeners() {
    if (globalStickyListenersBound || typeof window === "undefined") {
      return;
    }
    globalStickyListenersBound = true;
    window.addEventListener("scroll", scheduleStickyHeaderSync, { passive: true });
    window.addEventListener("resize", scheduleStickyHeaderSync, { passive: true });
  }

  /* -------------------------------------------------------------------------
   * Native Virtual / Paginated Table Instance
   * ------------------------------------------------------------------------- */
  function createTable(tableElement, options = {}) {
    if (!tableElement) {
      return null;
    }
    if (instancesByTable.has(tableElement)) {
      instancesByTable.get(tableElement).destroy();
    }

    const {
      data = null,
      columns = null,
      createdRow = null,
      order: initialOrder = [[0, "desc"]],
      paging = true,
      lengthMenu = [10, 25, 50, 100, -1],
      pageLength: initialPageLength = 10,
      searching = true,
      info = true,
      ordering = true,
      numericColumns = [],
      nonSearchableColumns = [],
      fixedHeaderOffset = () => 0,
      enableStickyHeader = false,
      buttons = [],
      rowFilter = null,
      onReset = null,
      wrapperClass = ""
    } = options || {};

    const isDataBacked = Array.isArray(data) && Array.isArray(columns);
    const thead = tableElement.querySelector("thead");
    const headerRow = thead ? thead.querySelector("tr") : null;
    const headerCells = headerRow ? Array.from(headerRow.querySelectorAll("th")) : [];
    const colCount = isDataBacked ? columns.length : headerCells.length;
    const tbody = tableElement.querySelector("tbody") || tableElement.appendChild(el("tbody"));

    const numericColSet = new Set(numericColumns);
    const nonSearchableSet = new Set(nonSearchableColumns);
    const colVisible = Array.from({ length: colCount }, () => true);

    const state = {
      searchText: "",
      columnFilters: new Map(),
      order: (Array.isArray(initialOrder) && initialOrder.length > 0 ? initialOrder : [[0, "desc"]])
        .map(([col, dir]) => [Number(col), dir === "asc" ? "asc" : "desc"]),
      pageLength: paging ? initialPageLength : -1,
      pageIndex: 0,
      appliedIndexes: [],
      listeners: {
        draw: [],
        order: [],
        search: []
      }
    };

    function getDomCellText(cell) {
      if (!cell) return "";
      if (cell.dataset && cell.dataset.export !== undefined) {
        return String(cell.dataset.export).trim();
      }
      if (cell.querySelector && cell.querySelector(".not-export")) {
        const clone = cell.cloneNode(true);
        clone.querySelectorAll(".not-export").forEach(n => n.remove());
        return String(clone.textContent || "").replace(/\s+/g, " ").trim();
      }
      return String(cell.textContent || "").replace(/\r?\n/g, " ").trim();
    }

    function readDomSortValue(cell) {
      if (!cell) return "";
      if (cell.dataset && cell.dataset.order !== undefined) {
        return cell.dataset.order;
      }
      return String(cell.textContent || "").trim();
    }

    function readDomSearchValue(cell) {
      if (!cell) return "";
      if (cell.dataset && cell.dataset.search !== undefined) {
        return cell.dataset.search;
      }
      return String(cell.textContent || "").trim();
    }

    const rowsMeta = isDataBacked
      ? data.map((rec, idx) => ({
        idx,
        data: rec,
        node: null,
        cells: null,
        sortCache: new Array(colCount),
        filterCache: new Array(colCount),
        rowSearchCache: null
      }))
      : Array.from(tbody.querySelectorAll("tr")).map((tr, idx) => {
        const tds = Array.from(tr.cells || []);
        return {
          idx,
          data: null,
          node: tr,
          cells: tds,
          sortCache: tds.map(readDomSortValue),
          filterCache: tds.map(readDomSearchValue),
          rowSearchCache: null
        };
      });

    function evalColumnValue(colIdx, rec, type) {
      const col = columns && columns[colIdx];
      if (!col) return "";
      if (typeof col.render === "function") {
        return col.render(rec, type, rec);
      }
      if (typeof col.data === "string" && rec && rec[col.data] !== undefined) {
        return rec[col.data];
      }
      return "";
    }

    function getSortValue(rowIdx, colIdx) {
      const meta = rowsMeta[rowIdx];
      if (!meta) return "";
      if (meta.sortCache[colIdx] === undefined) {
        if (isDataBacked) {
          meta.sortCache[colIdx] = evalColumnValue(colIdx, meta.data, "sort");
        } else {
          meta.sortCache[colIdx] = readDomSortValue(meta.cells && meta.cells[colIdx]);
        }
      }
      return meta.sortCache[colIdx];
    }

    function getFilterValue(rowIdx, colIdx) {
      const meta = rowsMeta[rowIdx];
      if (!meta) return "";
      if (meta.filterCache[colIdx] === undefined) {
        if (isDataBacked) {
          meta.filterCache[colIdx] = String(evalColumnValue(colIdx, meta.data, "filter") || "");
        } else {
          meta.filterCache[colIdx] = readDomSearchValue(meta.cells && meta.cells[colIdx]);
        }
      }
      return meta.filterCache[colIdx];
    }

    function getRowSearchString(rowIdx) {
      const meta = rowsMeta[rowIdx];
      if (!meta) return "";
      if (meta.rowSearchCache === null) {
        const parts = [];
        for (let c = 0; c < colCount; c += 1) {
          if (nonSearchableSet.has(c)) continue;
          const val = getFilterValue(rowIdx, c);
          if (val) parts.push(val);
        }
        meta.rowSearchCache = parts.join(" ").toLowerCase();
      }
      return meta.rowSearchCache;
    }

    function ensureRowCreated(rowIdx) {
      const meta = rowsMeta[rowIdx];
      if (!meta) return null;
      if (meta.node) {
        applyVisibilityToRow(meta);
        return meta.node;
      }
      if (!isDataBacked) {
        return null;
      }

      const tr = el("tr");
      const cells = [];
      for (let c = 0; c < colCount; c += 1) {
        const col = columns[c] || {};
        const td = el("td", col.className ? { className: col.className } : null);
        const disp = evalColumnValue(c, meta.data, "display");
        if (disp !== undefined && disp !== null && disp !== "") {
          td.textContent = String(disp);
        }
        if (typeof col.createdCell === "function") {
          col.createdCell(td, disp, meta.data, rowIdx, c);
        }
        if (!colVisible[c]) {
          td.hidden = true;
        }
        tr.appendChild(td);
        cells.push(td);
      }
      if (typeof createdRow === "function") {
        createdRow(tr, meta.data, rowIdx);
      }
      meta.node = tr;
      meta.cells = cells;
      return tr;
    }

    function applyVisibilityToRow(meta) {
      if (!meta || !meta.cells) return;
      for (let c = 0; c < colCount; c += 1) {
        if (meta.cells[c]) {
          meta.cells[c].hidden = !colVisible[c];
        }
      }
    }

    function emit(eventName) {
      const list = state.listeners[eventName] || [];
      for (let i = 0; i < list.length; i += 1) {
        list[i]();
      }
    }

    // Build wrapper chrome around tableElement
    const originalParent = tableElement.parentNode;
    const originalNextSibling = tableElement.nextSibling;
    const tableResponsiveParent = originalParent && originalParent.classList && originalParent.classList.contains("table-responsive")
      ? originalParent
      : null;

    const wrapper = el("div", { className: `dt-container nv-table-container${wrapperClass ? ` ${wrapperClass}` : ""}` });
    const toolbar = el("div", { className: "datatable-toolbar" });
    const toolbarStart = el("div", { className: "datatable-toolbar-start" });
    const toolbarCenter = el("div", { className: "datatable-toolbar-center" });
    const toolbarEnd = el("div", { className: "datatable-toolbar-end" });

    let lengthSelect = null;
    if (paging) {
      const lenId = `${tableElement.id || "nv-table"}-length`;
      lengthSelect = el("select", {
        id: lenId,
        className: "form-select form-select-sm nv-length-select",
        "aria-label": "Entries per page"
      },
        lengthMenu.map(val =>
          el("option", { value: String(val), selected: val === state.pageLength }, val === -1 ? "All" : String(val))
        )
      );
      lengthSelect.addEventListener("change", () => {
        const parsed = Number.parseInt(lengthSelect.value, 10);
        state.pageLength = Number.isFinite(parsed) ? parsed : 10;
        state.pageIndex = 0;
        draw();
      });
      toolbarStart.appendChild(
        el("div", { className: "nv-length-control" },
          el("label", { for: lenId, className: "nv-toolbar-label" }, "Show"),
          lengthSelect,
          el("span", { className: "nv-toolbar-label" }, "entries")
        )
      );
    }

    let searchInput = null;
    let searchContainer = null;
    if (searching) {
      const searchId = `${tableElement.id || "nv-table"}-search`;
      searchInput = el("input", {
        type: "search",
        id: searchId,
        className: "form-control form-control-sm",
        placeholder: "Filter rows...",
        "aria-label": "Filter table rows"
      });
      const searchWrap = el("label", { className: "datatable-search-wrap", for: searchId },
        searchInput,
        el("kbd", { className: "datatable-search-kbd", "aria-hidden": "true", title: "Press / to focus search" }, "/")
      );
      searchContainer = el("div", { className: "dt-search" }, searchWrap);
      searchInput.addEventListener("input", () => {
        state.searchText = searchInput.value;
        state.pageIndex = 0;
        draw();
        emit("search");
      });
      searchInput.addEventListener("keydown", event => {
        if (event.key !== "Escape") {
          return;
        }
        event.preventDefault();
        if (searchInput.value !== "") {
          searchInput.value = "";
          state.searchText = "";
          state.pageIndex = 0;
          draw();
          emit("search");
        } else {
          searchInput.blur();
        }
      });
      toolbarCenter.appendChild(searchContainer);
    }

    const buttonsGroup = el("div", { className: "dt-buttons" });
    if (Array.isArray(buttons) && buttons.length > 0) {
      toolbarEnd.appendChild(buttonsGroup);
    }

    if (toolbarStart.childNodes.length > 0) toolbar.appendChild(toolbarStart);
    if (toolbarCenter.childNodes.length > 0) toolbar.appendChild(toolbarCenter);
    toolbar.appendChild(toolbarEnd);

    const footer = el("div", { className: "datatable-footer" });
    const footerStart = el("div", { className: "datatable-footer-start" });
    const footerEnd = el("div", { className: "datatable-footer-end" });
    const infoEl = el("div", { className: "nv-table-info", role: "status", "aria-live": "polite" });
    const paginationEl = el("nav", { className: "dt-paging", "aria-label": "Table pagination" });
    if (info) footerStart.appendChild(infoEl);
    if (paging) footerStart.appendChild(paginationEl);
    footer.appendChild(footerStart);
    footer.appendChild(footerEnd);

    // Mount wrapper around .table-responsive if present, otherwise directly around table
    if (tableResponsiveParent && tableResponsiveParent.parentNode) {
      tableResponsiveParent.parentNode.insertBefore(wrapper, tableResponsiveParent);
      wrapper.appendChild(toolbar);
      wrapper.appendChild(tableResponsiveParent);
      wrapper.appendChild(footer);
    } else if (originalParent) {
      originalParent.insertBefore(wrapper, originalNextSibling);
      wrapper.appendChild(toolbar);
      wrapper.appendChild(tableElement);
      wrapper.appendChild(footer);
    }

    // Wire header click sorting
    function syncHeaderSortIndicators() {
      headerCells.forEach((th, colIdx) => {
        const orderEntry = state.order.find(([c]) => c === colIdx);
        th.classList.remove("nv-sort-asc", "nv-sort-desc");
        if (orderEntry) {
          th.classList.add(orderEntry[1] === "asc" ? "nv-sort-asc" : "nv-sort-desc");
          th.setAttribute("aria-sort", orderEntry[1] === "asc" ? "ascending" : "descending");
        } else if (ordering) {
          th.setAttribute("aria-sort", "none");
        }
        th.hidden = !colVisible[colIdx];
      });
    }

    function toggleSortColumn(colIdx, append) {
      if (!ordering) return;
      const existingIdx = state.order.findIndex(([c]) => c === colIdx);
      if (append) {
        if (existingIdx !== -1) {
          if (state.order[existingIdx][1] === "asc") {
            state.order[existingIdx][1] = "desc";
          } else {
            state.order.splice(existingIdx, 1);
          }
        } else {
          state.order.push([colIdx, "asc"]);
        }
      } else if (existingIdx === 0 && state.order.length === 1) {
        if (state.order[0][1] === "asc") {
          state.order = [[colIdx, "desc"]];
        } else {
          state.order = [];
        }
      } else {
        state.order = [[colIdx, "asc"]];
      }
      state.pageIndex = 0;
      draw();
      emit("order");
    }

    const headerListeners = [];
    headerCells.forEach((th, colIdx) => {
      if (!ordering) return;
      th.classList.add("nv-sortable");
      th.tabIndex = 0;
      const onActivate = event => {
        if (event.target instanceof Element && event.target.closest("button, input, select, a")) {
          return;
        }
        toggleSortColumn(colIdx, Boolean(event.shiftKey));
      };
      const onKeydown = event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          toggleSortColumn(colIdx, Boolean(event.shiftKey));
        }
      };
      th.addEventListener("click", onActivate);
      th.addEventListener("keydown", onKeydown);
      headerListeners.push({ th, onActivate, onKeydown });
    });

    // Sticky Header Mirror
    let stickyHost = null;
    const scrollTarget = tableResponsiveParent || wrapper;
    if (enableStickyHeader) {
      ensureGlobalStickyListeners();
      scrollTarget.addEventListener("scroll", scheduleStickyHeaderSync, { passive: true });
    }

    function removeStickyHeader() {
      if (stickyHost && stickyHost.parentNode) {
        stickyHost.parentNode.removeChild(stickyHost);
      }
      stickyHost = null;
    }

    function syncStickyHeader() {
      if (!enableStickyHeader || !thead || !document.body.contains(tableElement)) {
        removeStickyHeader();
        return;
      }
      const headerOffset = typeof fixedHeaderOffset === "function" ? fixedHeaderOffset() : 0;
      const tableRect = tableElement.getBoundingClientRect();
      const theadRect = thead.getBoundingClientRect();
      const scrollRect = scrollTarget.getBoundingClientRect();
      const shouldShow = theadRect.top < headerOffset && tableRect.bottom > (headerOffset + theadRect.height + 24);

      if (!shouldShow) {
        removeStickyHeader();
        return;
      }

      if (!stickyHost) {
        stickyHost = el("div", { className: "nv-sticky-header-host", "aria-hidden": "true" });
        document.body.appendChild(stickyHost);
      }

      clearEl(stickyHost);
      stickyHost.style.top = `${headerOffset}px`;
      stickyHost.style.left = `${Math.round(scrollRect.left)}px`;
      stickyHost.style.width = `${Math.round(scrollRect.width)}px`;

      const clonedTable = el("table", {
        className: tableElement.className,
        style: {
          width: `${Math.round(tableRect.width)}px`,
          minWidth: `${Math.round(tableRect.width)}px`,
          marginLeft: `${-Math.round(scrollTarget.scrollLeft)}px`,
          marginBottom: "0"
        }
      });
      const clonedHead = el("thead", { className: thead.className });
      const clonedRow = el("tr");

      headerCells.forEach((th, colIdx) => {
        if (!colVisible[colIdx]) return;
        const rect = th.getBoundingClientRect();
        const cloneTh = th.cloneNode(true);
        cloneTh.style.width = `${rect.width.toFixed(1)}px`;
        cloneTh.style.minWidth = `${rect.width.toFixed(1)}px`;
        cloneTh.style.maxWidth = `${rect.width.toFixed(1)}px`;
        cloneTh.addEventListener("click", event => {
          toggleSortColumn(colIdx, Boolean(event.shiftKey));
        });
        clonedRow.appendChild(cloneTh);
      });

      clonedHead.appendChild(clonedRow);
      clonedTable.appendChild(clonedHead);
      stickyHost.appendChild(clonedTable);
    }

    function compareByOrder(idxA, idxB) {
      for (let i = 0; i < state.order.length; i += 1) {
        const [colIdx, dir] = state.order[i];
        const aVal = getSortValue(idxA, colIdx);
        const bVal = getSortValue(idxB, colIdx);
        let cmp = 0;
        if (numericColSet.has(colIdx) || (typeof aVal === "number" && typeof bVal === "number")) {
          const aNum = Number(aVal);
          const bNum = Number(bVal);
          const aValid = Number.isFinite(aNum);
          const bValid = Number.isFinite(bNum);
          if (aValid && bValid) {
            cmp = aNum - bNum;
          } else if (aValid !== bValid) {
            cmp = aValid ? 1 : -1;
          } else {
            cmp = utils.compareNatural(aVal, bVal);
          }
        } else {
          cmp = utils.compareNatural(aVal, bVal);
        }
        if (cmp !== 0) {
          return dir === "desc" ? -cmp : cmp;
        }
      }
      return idxA - idxB;
    }

    function computeAppliedIndexes() {
      const query = state.searchText.trim().toLowerCase();
      const terms = query ? query.split(/\s+/).filter(Boolean) : [];
      const applied = [];

      for (let i = 0; i < rowsMeta.length; i += 1) {
        const meta = rowsMeta[i];
        if (typeof rowFilter === "function" && !rowFilter(meta.data, meta.node, i)) {
          continue;
        }
        let colPass = true;
        for (const [colIdx, matcher] of state.columnFilters.entries()) {
          if (!matcher) continue;
          const cellVal = getFilterValue(i, colIdx);
          if (matcher instanceof RegExp) {
            if (!matcher.test(cellVal)) {
              colPass = false;
              break;
            }
          } else if (typeof matcher === "function") {
            if (!matcher(cellVal, meta.data, meta.node)) {
              colPass = false;
              break;
            }
          }
        }
        if (!colPass) continue;

        if (terms.length > 0) {
          const hay = getRowSearchString(i);
          let allMatch = true;
          for (let t = 0; t < terms.length; t += 1) {
            if (!hay.includes(terms[t])) {
              allMatch = false;
              break;
            }
          }
          if (!allMatch) continue;
        }
        applied.push(i);
      }

      if (ordering && state.order.length > 0) {
        applied.sort(compareByOrder);
      }
      state.appliedIndexes = applied;
      return applied;
    }

    function renderPagination(totalApplied) {
      if (!paging) return;
      clearEl(paginationEl);

      const totalPages = state.pageLength === -1 ? 1 : Math.max(1, Math.ceil(totalApplied / state.pageLength));
      if (state.pageIndex >= totalPages) {
        state.pageIndex = Math.max(0, totalPages - 1);
      }
      if (totalPages <= 1) {
        return;
      }

      const ul = el("ul", { className: "pagination pagination-sm mb-0" });
      const addPageBtn = (label, targetPage, { disabled = false, active = false, ariaLabel = "" } = {}) => {
        const btn = el("button", {
          type: "button",
          className: `page-link${active ? " is-active" : ""}`,
          disabled,
          "aria-label": ariaLabel || `Page ${label}`,
          "aria-current": active ? "page" : null
        }, label);
        if (!disabled && !active) {
          btn.addEventListener("click", () => {
            state.pageIndex = targetPage;
            draw(false);
          });
        }
        ul.appendChild(el("li", { className: `page-item${disabled ? " disabled" : ""}${active ? " active" : ""}` }, btn));
      };

      addPageBtn("‹", Math.max(0, state.pageIndex - 1), { disabled: state.pageIndex === 0, ariaLabel: "Previous page" });

      const pages = new Set([0, totalPages - 1]);
      for (let p = state.pageIndex - 1; p <= state.pageIndex + 1; p += 1) {
        if (p >= 0 && p < totalPages) pages.add(p);
      }
      const sortedPages = Array.from(pages).sort((a, b) => a - b);
      let prev = -1;
      sortedPages.forEach(p => {
        if (prev !== -1 && p - prev > 1) {
          ul.appendChild(el("li", { className: "page-item disabled" }, el("span", { className: "page-link" }, "…")));
        }
        addPageBtn(String(p + 1), p, { active: p === state.pageIndex });
        prev = p;
      });

      addPageBtn("›", Math.min(totalPages - 1, state.pageIndex + 1), { disabled: state.pageIndex >= totalPages - 1, ariaLabel: "Next page" });
      paginationEl.appendChild(ul);
    }

    function draw(recompute = true) {
      if (recompute) {
        computeAppliedIndexes();
      }
      const applied = state.appliedIndexes;
      const total = rowsMeta.length;
      const filtered = applied.length;
      const totalPages = state.pageLength === -1 ? 1 : Math.max(1, Math.ceil(filtered / state.pageLength));
      if (state.pageIndex >= totalPages) {
        state.pageIndex = Math.max(0, totalPages - 1);
      }

      const start = state.pageLength === -1 ? 0 : state.pageIndex * state.pageLength;
      const end = state.pageLength === -1 ? filtered : Math.min(filtered, start + state.pageLength);
      const visibleSlice = applied.slice(start, end);

      const frag = document.createDocumentFragment();
      if (visibleSlice.length === 0) {
        const visibleCols = colVisible.filter(Boolean).length || 1;
        frag.appendChild(
          el("tr", { className: "nv-empty-row" },
            el("td", { colSpan: visibleCols, className: "text-center text-muted py-3 fst-italic" },
              total === 0 ? "No data available in table" : "No matching records found"
            )
          )
        );
      } else {
        for (let i = 0; i < visibleSlice.length; i += 1) {
          const tr = ensureRowCreated(visibleSlice[i]);
          if (tr) {
            frag.appendChild(tr);
          }
        }
      }

      clearEl(tbody);
      tbody.appendChild(frag);
      syncHeaderSortIndicators();

      if (info) {
        if (filtered === 0) {
          infoEl.textContent = total > 0
            ? `Showing 0 to 0 of 0 entries (filtered from ${total} total entries)`
            : "Showing 0 entries";
        } else {
          const suffix = filtered < total ? ` (filtered from ${total} total entries)` : "";
          infoEl.textContent = `Showing ${start + 1} to ${end} of ${filtered} entries${suffix}`;
        }
      }

      renderPagination(filtered);
      emit("draw");
      if (enableStickyHeader) {
        scheduleStickyHeaderSync();
      }
      return api;
    }

    // Build toolbar buttons (Columns / Copy cascading / CSV / Excel / JSON)
    function renderMenuItems(menuEl, items, closeMenu) {
      let activeSubmenuEl = null;
      let activeSubTrigger = null;

      function closeSubmenu() {
        if (activeSubmenuEl && activeSubmenuEl.parentNode) {
          activeSubmenuEl.parentNode.removeChild(activeSubmenuEl);
        }
        if (activeSubTrigger) {
          activeSubTrigger.classList.remove("is-open");
          activeSubTrigger.setAttribute("aria-expanded", "false");
        }
        activeSubmenuEl = null;
        activeSubTrigger = null;
      }

      items.forEach(item => {
        if (item.dividerBefore) {
          menuEl.appendChild(el("div", { className: "nv-menu-divider", role: "separator" }));
        }

        if (Array.isArray(item.submenu)) {
          const trigger = el("button", {
            type: "button",
            className: "nv-menu-item nv-submenu-trigger",
            role: "menuitem",
            "aria-haspopup": "menu",
            "aria-expanded": "false"
          },
            el("span", null, item.text),
            el("span", { className: "nv-submenu-arrow", "aria-hidden": "true" }, "▸")
          );

          let openedAt = 0;
          const openSub = fromPointer => {
            if (activeSubTrigger === trigger && activeSubmenuEl) {
              return;
            }
            closeSubmenu();
            const sub = el("div", { className: "nv-menu nv-submenu", role: "menu" });
            renderMenuItems(sub, item.submenu, closeMenu);
            menuEl.appendChild(sub);
            trigger.classList.add("is-open");
            trigger.setAttribute("aria-expanded", "true");
            activeSubmenuEl = sub;
            activeSubTrigger = trigger;
            if (fromPointer) {
              openedAt = Date.now();
            }
            positionSubmenu(sub, trigger);
          };

          trigger.addEventListener("pointerenter", () => openSub(true));
          trigger.addEventListener("click", event => {
            event.stopPropagation();
            if (activeSubTrigger === trigger) {
              if (Date.now() - openedAt > 300) {
                closeSubmenu();
              }
            } else {
              openSub(false);
            }
          });
          menuEl.appendChild(trigger);
        } else {
          const btn = el("button", {
            type: "button",
            className: `nv-menu-item${item.active ? " is-active" : ""}`,
            role: item.isToggle ? "menuitemcheckbox" : "menuitem",
            "aria-checked": item.isToggle ? (item.active ? "true" : "false") : null
          },
            el("span", null, item.text),
            item.isToggle ? el("span", { className: "nv-menu-check", "aria-hidden": "true" }, item.active ? "✓" : "") : null
          );
          btn.addEventListener("pointerenter", closeSubmenu);
          btn.addEventListener("click", async event => {
            event.stopPropagation();
            if (typeof item.action === "function") {
              await item.action(api, btn);
            }
            if (!item.keepOpen) {
              closeMenu();
            }
          });
          menuEl.appendChild(btn);
        }

        if (item.dividerAfter) {
          menuEl.appendChild(el("div", { className: "nv-menu-divider", role: "separator" }));
        }
      });
    }

    function renderColVisMenu(menuEl) {
      headerCells.forEach((th, colIdx) => {
        const label = (th.textContent || "").trim() || `Column ${colIdx + 1}`;
        const active = colVisible[colIdx];
        const btn = el("button", {
          type: "button",
          className: `nv-menu-item${active ? " is-active" : ""}`,
          role: "menuitemcheckbox",
          "aria-checked": active ? "true" : "false"
        },
          el("span", null, label),
          el("span", { className: "nv-menu-check", "aria-hidden": "true" }, active ? "✓" : "")
        );
        btn.addEventListener("click", event => {
          event.stopPropagation();
          colVisible[colIdx] = !colVisible[colIdx];
          btn.classList.toggle("is-active", colVisible[colIdx]);
          btn.setAttribute("aria-checked", colVisible[colIdx] ? "true" : "false");
          const check = btn.querySelector(".nv-menu-check");
          if (check) check.textContent = colVisible[colIdx] ? "✓" : "";
          syncHeaderSortIndicators();
          rowsMeta.forEach(applyVisibilityToRow);
          if (enableStickyHeader) {
            scheduleStickyHeaderSync();
          }
        });
        menuEl.appendChild(btn);
      });
    }

    function mountButtons() {
      clearEl(buttonsGroup);
      (buttons || []).forEach(spec => {
        if (spec.kind === "colvis") {
          const btn = el("button", {
            type: "button",
            className: "btn btn-light nv-toolbar-btn",
            "aria-haspopup": "menu",
            "aria-expanded": "false"
          }, spec.text || "Columns", el("span", { className: "nv-btn-caret", "aria-hidden": "true" }, "▾"));
          btn.addEventListener("click", event => {
            event.stopPropagation();
            openDropdownMenu(btn, renderColVisMenu);
          });
          buttonsGroup.appendChild(btn);
          return;
        }

        if (spec.kind === "menu" && Array.isArray(spec.items)) {
          const btn = el("button", {
            type: "button",
            className: "btn btn-light nv-toolbar-btn",
            "aria-haspopup": "menu",
            "aria-expanded": "false"
          }, spec.text || "Menu", el("span", { className: "nv-btn-caret", "aria-hidden": "true" }, "▾"));
          btn.addEventListener("click", event => {
            event.stopPropagation();
            openDropdownMenu(btn, (menuEl, closeMenu) => renderMenuItems(menuEl, spec.items, closeMenu));
          });
          buttonsGroup.appendChild(btn);
          return;
        }

        const btn = el("button", {
          type: "button",
          className: "btn btn-light nv-toolbar-btn"
        }, spec.text || "Action");
        btn.addEventListener("click", async () => {
          closeAllMenus();
          if (typeof spec.action === "function") {
            await spec.action(api);
          }
        });
        buttonsGroup.appendChild(btn);
      });
    }

    const api = {
      tableEl: tableElement,
      wrapperEl: wrapper,
      toolbarEndEl: toolbarEnd,
      footerEndEl: footerEnd,
      searchContainerEl: searchContainer,
      searchInputEl: searchInput,
      isDataBacked,
      getExportColumnIndexes() {
        const idxs = [];
        headerCells.forEach((th, i) => {
          if (colVisible[i] && !th.classList.contains("not-export")) {
            idxs.push(i);
          }
        });
        return idxs;
      },
      getExportHeaders() {
        return api.getExportColumnIndexes().map(i => (headerCells[i].textContent || "").replace(/\s+/g, " ").trim());
      },
      getAllIndexes() {
        return rowsMeta.map(m => m.idx);
      },
      getAppliedIndexes() {
        return state.appliedIndexes.slice();
      },
      getRowData(idx) {
        return rowsMeta[idx] ? rowsMeta[idx].data : undefined;
      },
      getRowNode(idx) {
        return rowsMeta[idx] ? rowsMeta[idx].node : null;
      },
      getRowIndex(tr) {
        return rowsMeta.findIndex(m => m.node === tr);
      },
      getRenderedNodes() {
        const nodes = [];
        for (let i = 0; i < rowsMeta.length; i += 1) {
          if (rowsMeta[i].node) nodes.push(rowsMeta[i].node);
        }
        return nodes;
      },
      getCellNode(rowIdx, colIdx) {
        const meta = rowsMeta[rowIdx];
        return meta && meta.cells ? meta.cells[colIdx] || null : null;
      },
      getCellExportText(rowIdx, colIdx) {
        const meta = rowsMeta[rowIdx];
        if (!meta) return "";
        if (isDataBacked) {
          if (meta.data && typeof meta.data.getExportValue === "function") {
            return String(meta.data.getExportValue(colIdx) || "").trim();
          }
          const rendered = evalColumnValue(colIdx, meta.data, "export");
          return String(rendered === undefined || rendered === null ? "" : rendered).replace(/\r?\n/g, " ").trim();
        }
        return getDomCellText(meta.cells && meta.cells[colIdx]);
      },
      getColumnData(colIdx) {
        const out = [];
        for (let i = 0; i < rowsMeta.length; i += 1) {
          if (isDataBacked) {
            out.push(evalColumnValue(colIdx, rowsMeta[i].data, "display"));
          } else {
            out.push(getDomCellText(rowsMeta[i].cells && rowsMeta[i].cells[colIdx]));
          }
        }
        return out;
      },
      invalidateCell(rowIdx, colIdx) {
        const meta = rowsMeta[rowIdx];
        if (!meta) return;
        meta.sortCache[colIdx] = undefined;
        meta.filterCache[colIdx] = undefined;
        meta.rowSearchCache = null;
      },
      invalidateColumn(colIdx) {
        for (let i = 0; i < rowsMeta.length; i += 1) {
          rowsMeta[i].sortCache[colIdx] = undefined;
          rowsMeta[i].filterCache[colIdx] = undefined;
          rowsMeta[i].rowSearchCache = null;
        }
      },
      getSearch() {
        return state.searchText;
      },
      setSearch(value, shouldDraw = true) {
        state.searchText = String(value || "");
        if (searchInput && searchInput.value !== state.searchText) {
          searchInput.value = state.searchText;
        }
        state.pageIndex = 0;
        if (shouldDraw) {
          draw();
        }
        emit("search");
        return api;
      },
      setColumnFilter(colIdx, matcher, shouldDraw = true) {
        if (!matcher) {
          state.columnFilters.delete(colIdx);
        } else {
          state.columnFilters.set(colIdx, matcher);
        }
        state.pageIndex = 0;
        if (shouldDraw) {
          draw();
        }
        return api;
      },
      getOrder() {
        return state.order.map(([c, d]) => [c, d]);
      },
      setOrder(nextOrder, shouldDraw = true) {
        if (Array.isArray(nextOrder)) {
          state.order = nextOrder.map(([c, d]) => [Number(c), d === "asc" ? "asc" : "desc"]);
        }
        if (shouldDraw) {
          draw();
        }
        emit("order");
        return api;
      },
      setPageLength(len, shouldDraw = true) {
        state.pageLength = Number.isFinite(Number(len)) ? Number(len) : 10;
        state.pageIndex = 0;
        if (lengthSelect) {
          lengthSelect.value = String(state.pageLength);
        }
        if (shouldDraw) {
          draw(false);
        }
        return api;
      },
      getPageLength() {
        return state.pageLength;
      },
      resetView() {
        state.searchText = "";
        if (searchInput) searchInput.value = "";
        state.columnFilters.clear();
        state.order = (Array.isArray(initialOrder) && initialOrder.length > 0 ? initialOrder : [[0, "desc"]])
          .map(([col, dir]) => [Number(col), dir === "asc" ? "asc" : "desc"]);
        state.pageIndex = 0;
        if (typeof onReset === "function") {
          onReset(api);
        }
        draw();
        emit("search");
        emit("order");
      },
      on(eventName, fn) {
        if (state.listeners[eventName] && typeof fn === "function") {
          state.listeners[eventName].push(fn);
        }
        return api;
      },
      draw,
      syncStickyHeader,
      destroy() {
        closeAllMenus();
        removeStickyHeader();
        activeInstances.delete(api);
        instancesByTable.delete(tableElement);
        if (enableStickyHeader) {
          scrollTarget.removeEventListener("scroll", scheduleStickyHeaderSync);
        }
        if (wrapper.parentNode) {
          if (tableResponsiveParent) {
            wrapper.parentNode.insertBefore(tableResponsiveParent, wrapper);
          } else {
            wrapper.parentNode.insertBefore(tableElement, wrapper);
          }
          wrapper.parentNode.removeChild(wrapper);
        }
        headerListeners.forEach(({ th, onActivate, onKeydown }) => {
          th.removeEventListener("click", onActivate);
          th.removeEventListener("keydown", onKeydown);
        });
        headerCells.forEach(th => {
          th.hidden = false;
          th.classList.remove("nv-sortable", "nv-sort-asc", "nv-sort-desc");
          th.removeAttribute("aria-sort");
          th.removeAttribute("tabindex");
        });
      }
    };

    mountButtons();
    instancesByTable.set(tableElement, api);
    activeInstances.add(api);
    draw();
    return api;
  }

  function getInstance(tableElement) {
    return tableElement ? (instancesByTable.get(tableElement) || null) : null;
  }

  function isTable(tableElement) {
    return Boolean(tableElement && instancesByTable.has(tableElement));
  }

  function getAllInstances() {
    return Array.from(activeInstances);
  }

  NmapView.tableEngine = {
    createTable,
    getInstance,
    isTable,
    getAllInstances,
    syncAllStickyHeaders,
    closeAllMenus,
    computeCrc32,
    buildZipArchive,
    buildXlsxBytes,
    formatCsvString,
    triggerBlobDownload
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
