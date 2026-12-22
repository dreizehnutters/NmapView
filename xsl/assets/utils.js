(function (root) {
  "use strict";

  const NmapView = (root.NmapView = root.NmapView || {});
  const { CONFIG } = NmapView;

  function compareNatural(left, right) {
    return String(left || "").localeCompare(String(right || ""), undefined, {
      numeric: true,
      sensitivity: "base"
    });
  }

  function comparePortLabels(left, right) {
    const [leftPort, leftProtocol] = String(left || "").split("/");
    const [rightPort, rightProtocol] = String(right || "").split("/");
    return (Number(leftPort) - Number(rightPort)) || compareNatural(leftProtocol, rightProtocol);
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function truncateLabel(text, maxLength = 42) {
    const str = String(text || "");
    if (!str || str.length <= maxLength) {
      return str;
    }
    return `${str.slice(0, maxLength - 1)}…`;
  }

  function calculatePercentile(values, percentile) {
    const numbers = (values || [])
      .map(value => Number(value))
      .filter(value => Number.isFinite(value))
      .sort((a, b) => a - b);

    if (numbers.length === 0) {
      return 0;
    }

    const clamped = clamp(Number(percentile), 0, 1);
    const index = Math.max(0, Math.min(numbers.length - 1, Math.floor((numbers.length - 1) * clamped)));
    return numbers[index];
  }

  function computeStableHashFragment(value, length = 8) {
    const normalized = String(value || "");
    let hash = 2166136261;

    for (let index = 0; index < normalized.length; index += 1) {
      hash ^= normalized.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }

    const hex = (hash >>> 0).toString(16).padStart(8, "0");
    return length >= 8 ? hex : hex.slice(-length);
  }

  function setEquals(left, right) {
    if (left.size !== right.size) {
      return false;
    }

    for (const value of left) {
      if (!right.has(value)) {
        return false;
      }
    }

    return true;
  }

  function normalizeHostAddress(address) {
    return String(address || "").trim();
  }

  function hostAnchorId(address) {
    const slug = normalizeHostAddress(address)
      .replace(/[^A-Za-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return `onlinehosts-${slug}`;
  }

  function sanitizeFilename(value) {
    return String(value || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "service";
  }

  function buildServiceVariantAnchorId(serviceName, variantLabel) {
    return `servicevariant-${sanitizeFilename(serviceName)}-${sanitizeFilename(variantLabel)}`;
  }

  function normalizeSearchValue(value) {
    return String(value || "")
      .replace(/https?:\/\//gi, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function escapeRegex(text) {
    return String(text || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function normalizeIpv6SortValue(address) {
    let value = String(address || "").trim().toLowerCase();
    if (!value) {
      return "";
    }

    const zoneIndex = value.indexOf("%");
    if (zoneIndex !== -1) {
      value = value.slice(0, zoneIndex);
    }

    if (value.includes(".")) {
      const lastColonIndex = value.lastIndexOf(":");
      const ipv4Part = lastColonIndex === -1 ? value : value.slice(lastColonIndex + 1);

      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ipv4Part)) {
        const octets = ipv4Part.split(".").map(part => Number.parseInt(part, 10));
        if (octets.every(octet => Number.isInteger(octet) && octet >= 0 && octet <= 255)) {
          const high = ((octets[0] << 8) | octets[1]).toString(16);
          const low = ((octets[2] << 8) | octets[3]).toString(16);
          value = `${lastColonIndex === -1 ? "" : value.slice(0, lastColonIndex)}:${high}:${low}`;
        }
      }
    }

    const parts = value.split("::");
    if (parts.length > 2) {
      return `z-${value}`;
    }

    const left = parts[0] ? parts[0].split(":").filter(Boolean) : [];
    const right = parts.length === 2 && parts[1] ? parts[1].split(":").filter(Boolean) : [];
    const missingGroups = 8 - (left.length + right.length);

    if ((parts.length === 1 && left.length !== 8) || missingGroups < 0) {
      return `z-${value}`;
    }

    const expanded = parts.length === 2
      ? [...left, ...Array.from({ length: missingGroups }, () => "0"), ...right]
      : left;

    if (expanded.length !== 8) {
      return `z-${value}`;
    }

    return `6-${expanded.map(part => part.padStart(4, "0")).join(":")}`;
  }

  function normalizeIpSortKey(rawValue) {
    const value = String(rawValue || "").trim().replace(/^\[/, "").replace(/\]$/, "");
    if (!value || value.toLowerCase() === "n/a") {
      return "";
    }

    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) {
      const octets = value.split(".").map(part => Number.parseInt(part, 10));
      if (octets.every(octet => Number.isInteger(octet) && octet >= 0 && octet <= 255)) {
        return `4-${octets.map(octet => String(octet).padStart(3, "0")).join(".")}`;
      }
    }

    if (value.includes(":")) {
      return normalizeIpv6SortValue(value);
    }

    return `z-${value.toLowerCase()}`;
  }

  function compareIpAddresses(left, right) {
    const leftKey = normalizeIpSortKey(left);
    const rightKey = normalizeIpSortKey(right);
    if (leftKey && rightKey && leftKey !== rightKey) {
      return leftKey.localeCompare(rightKey);
    }
    return compareNatural(left, right);
  }

  function isSafeEndpointPort(port) {
    const str = String(port || "").trim();
    if (!/^\d{1,5}$/.test(str)) {
      return false;
    }
    const num = Number.parseInt(str, 10);
    return num >= 1 && num <= 65535;
  }

  function isSafeEndpointHost(raw) {
    if (!raw || raw.length > 255) {
      return false;
    }
    if (raw.includes(":")) {
      return /^[0-9a-fA-F:.]+(?:%[A-Za-z0-9._-]+)?$/.test(raw);
    }
    return /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,253}[A-Za-z0-9])?$/.test(raw);
  }

  function formatEndpointHost(address, options = {}) {
    const normalized = normalizeHostAddress(address);
    if (!normalized) {
      return "";
    }
    const raw = normalized.replace(/^\[/, "").replace(/\]$/, "");
    if (!isSafeEndpointHost(raw)) {
      return "";
    }
    if (!raw.includes(":")) {
      return raw;
    }
    const body = options.forUrl ? raw.replace(/%(?!25)/gi, "%25") : raw;
    return `[${body}]`;
  }

  function formatHostPort(host, port) {
    const formattedHost = formatEndpointHost(host);
    const normalizedPort = String(port || "").trim();
    if (!formattedHost || !isSafeEndpointPort(normalizedPort)) {
      return "";
    }
    return `${formattedHost}:${normalizedPort}`;
  }

  function inferEndpointScheme(serviceDisplayName, isTls) {
    const normalized = String(serviceDisplayName || "").trim().toLowerCase();
    if (isTls || normalized.startsWith("ssl/") || normalized.includes("https")) {
      return "https";
    }
    return "http";
  }

  function buildEndpointUrl(address, port, serviceDisplayName, isTls) {
    const host = formatEndpointHost(address, { forUrl: true });
    const normalizedPort = String(port || "").trim();
    if (!host || !isSafeEndpointPort(normalizedPort)) {
      return "";
    }
    const scheme = inferEndpointScheme(serviceDisplayName, isTls);
    return `${scheme}://${host}:${normalizedPort}`;
  }

  function formatDuration(startSec, endSec) {
    if (
      startSec === null || startSec === undefined || String(startSec).trim() === "" ||
      endSec === null || endSec === undefined || String(endSec).trim() === ""
    ) {
      return "N/A";
    }
    const start = Number(startSec);
    const end = Number(endSec);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
      return "N/A";
    }
    const total = Math.floor(end - start);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    const parts = [];
    if (hours > 0) {
      parts.push(`${hours}h`);
    }
    if (minutes > 0 || hours > 0) {
      parts.push(`${minutes}m`);
    }
    parts.push(`${seconds}s`);
    return parts.join(" ");
  }

  function formatUptime(seconds) {
    if (seconds === null || seconds === undefined || String(seconds).trim() === "") {
      return "";
    }
    const total = Number(seconds);
    if (!Number.isFinite(total) || total < 0) {
      return "";
    }
    const days = Math.floor(total / 86400);
    const hours = Math.floor((total % 86400) / 3600);
    const minutes = Math.floor((total % 3600) / 60);

    if (days > 0) {
      return hours > 0 ? `~${days}d ${hours}h` : `~${days}d`;
    }
    if (hours > 0) {
      return minutes > 0 ? `~${hours}h ${minutes}m` : `~${hours}h`;
    }
    if (minutes > 0) {
      return `~${minutes}m`;
    }
    return "~<1m";
  }

  function classifyOperatingSystemFamily(name) {
    const normalized = String(name || "").toLowerCase();
    if (!normalized || normalized === "unknown" || normalized === "n/a") return "unknown";
    if (normalized.includes("windows")) return "windows";
    if (normalized.includes("linux")) return "linux";
    if (
      normalized.includes("freebsd") ||
      normalized.includes("openbsd") ||
      normalized.includes("netbsd") ||
      normalized.includes("bsd")
    ) {
      return "bsd";
    }
    if (
      normalized.includes("mac os") ||
      normalized.includes("macos") ||
      normalized.includes("os x") ||
      normalized.includes("darwin")
    ) {
      return "macos";
    }
    if (
      normalized.includes("cisco") ||
      normalized.includes("router") ||
      normalized.includes("switch") ||
      normalized.includes("embedded")
    ) {
      return "network";
    }
    return "unknown";
  }

  function parseCertificateTimestamp(rawValue) {
    const trimmed = String(rawValue || "").trim();
    const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
    if (!match) {
      return null;
    }

    const [, year, month, day, hour, minute, second = "00"] = match;
    const timestamp = Date.UTC(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hour),
      Number(minute),
      Number(second)
    );
    return Number.isNaN(timestamp) ? null : timestamp;
  }

  function formatCertificateDayCount(days) {
    if (days === 0) {
      return "today";
    }
    const absoluteDays = Math.abs(days);
    const label = absoluteDays === 1 ? "day" : "days";
    return days > 0 ? `in ${absoluteDays} ${label}` : `${absoluteDays} ${label} ago`;
  }

  function formatCertificateLifetimeYears(years) {
    const rounded = years >= 10 ? Math.round(years * 10) / 10 : Math.round(years * 100) / 100;
    return `${rounded} year${rounded === 1 ? "" : "s"}`;
  }

  function evaluateCertificateStatus(rawValidFrom, rawValidTo, nowMs = Date.now()) {
    const dayMs = 24 * 60 * 60 * 1000;
    const msPerYear = 365.2425 * dayMs;
    const normalizedExpiry = String(rawValidTo || "").trim();
    const expiryTs = parseCertificateTimestamp(normalizedExpiry);
    if (expiryTs === null) {
      return null;
    }

    const normalizedFrom = String(rawValidFrom || "").trim();
    const fromTs = parseCertificateTimestamp(normalizedFrom);
    const daysRemaining = Math.ceil((expiryTs - nowMs) / dayMs);
    const validityYears = fromTs !== null ? (expiryTs - fromTs) / msPerYear : null;
    const isLongLived = validityYears !== null && validityYears >= CONFIG.CERT_LONG_LIVED_YEARS;

    let text = "Valid";
    let statusClass = "is-valid";

    if (expiryTs < nowMs) {
      text = "Expired";
      statusClass = "is-expired";
    } else if (daysRemaining <= CONFIG.CERT_EXPIRING_SOON_DAYS) {
      text = "Expiring soon";
      statusClass = "is-expiring";
    } else if (isLongLived) {
      text = `${CONFIG.CERT_LONG_LIVED_YEARS}y+ lifetime`;
      statusClass = "is-long-lived";
    }

    const title = statusClass === "is-long-lived"
      ? `${normalizedFrom} to ${normalizedExpiry} (${formatCertificateLifetimeYears(validityYears)})`
      : `${normalizedExpiry} (${formatCertificateDayCount(daysRemaining)})`;

    return { text, statusClass, title };
  }

  function evaluateSmbScriptFindings(scriptId, rawOutput) {
    const id = String(scriptId || "").trim().toLowerCase();
    const output = String(rawOutput || "");
    if (!id || !output) {
      return [];
    }

    const findings = [];

    if (id === "smb-protocols") {
      const hasSmbv1 = output.split(/\r?\n/).some(line =>
        (/\bNT\s+LM\s+0\.12\b/i.test(line) || /\bSMBv1\b/i.test(line)) &&
        !/\b(?:disabled|not\s+(?:supported|enabled|available))\b/i.test(line)
      );
      if (hasSmbv1) {
        findings.push({
          text: "SMBv1",
          statusClass: "is-expired",
          title: "SMBv1 (NT LM 0.12) dialect is enabled on this host"
        });
      }
    }

    if (id === "smb2-security-mode" || id === "smb-security-mode") {
      if (/message[\s_-]*signing\s*:?\s*(?:is\s+)?disabled\b/i.test(output)) {
        findings.push({
          text: "No SMB signing",
          statusClass: "is-expiring",
          title: "SMB message signing is disabled"
        });
      } else if (
        /message[\s_-]*signing\s*:?\s*enabled[\s_-]+but[\s_-]+not[\s_-]+required\b/i.test(output) ||
        /message[\s_-]*signing\s*:\s*supported\b/i.test(output) ||
        /signing[^\n]*\bnot\s+required\b/i.test(output)
      ) {
        findings.push({
          text: "No SMB signing",
          statusClass: "is-expiring",
          title: "SMB message signing is enabled/supported but not required"
        });
      }
    }

    return findings;
  }

  function clearEl(element) {
    if (element) {
      element.textContent = "";
    }
  }

  function appendChildSafe(parent, child) {
    if (child === null || child === undefined || child === false) {
      return;
    }
    if (Array.isArray(child)) {
      child.forEach(item => appendChildSafe(parent, item));
      return;
    }
    if (typeof child === "string" || typeof child === "number") {
      parent.appendChild(document.createTextNode(String(child)));
      return;
    }
    parent.appendChild(child);
  }

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs && typeof attrs === "object") {
      Object.entries(attrs).forEach(([key, value]) => {
        if (value === undefined || value === null || value === false) {
          return;
        }
        if (key === "className") {
          node.className = String(value);
        } else if (key === "dataset" && typeof value === "object") {
          Object.entries(value).forEach(([dataKey, dataVal]) => {
            if (dataVal !== undefined && dataVal !== null) {
              node.dataset[dataKey] = String(dataVal);
            }
          });
        } else if (key === "style" && typeof value === "object") {
          Object.assign(node.style, value);
        } else if (key === "textContent") {
          node.textContent = String(value);
        } else if (key.startsWith("on") && typeof value === "function") {
          node.addEventListener(key.slice(2).toLowerCase(), value);
        } else if (key === "checked" || key === "disabled" || key === "open" || key === "hidden") {
          node[key] = Boolean(value);
          if (value) {
            node.setAttribute(key, key);
          }
        } else if (value === true) {
          node.setAttribute(key, "");
        } else {
          node.setAttribute(key, String(value));
        }
      });
    }
    children.forEach(child => appendChildSafe(node, child));
    return node;
  }

  function createEndpointLink(address, port, serviceDisplayName, isTls, text, className = "endpoint-link") {
    const linkText = String(text || port || "").trim();
    const href = buildEndpointUrl(address, port, serviceDisplayName, isTls);
    if (!href) {
      return el("span", null, linkText);
    }
    return el("a", {
      className,
      href,
      target: "_blank",
      rel: "noopener noreferrer"
    }, linkText);
  }

  function createMutedNa() {
    return el("span", { className: "text-muted" }, "N/A");
  }

  function createHostLink(address, label) {
    return el("a", {
      href: `#${hostAnchorId(address)}`
    }, label || address);
  }

  function createNvdCpeLink(cpe) {
    const normalized = String(cpe || "").trim();
    return el("a", {
      className: "cpe-copy",
      target: "_blank",
      rel: "noopener noreferrer",
      title: "Open in NVD and copy CPE",
      href: `${CONFIG.NVD_CPE_BASE_URL}${encodeURIComponent(normalized)}`,
      dataset: { cpe: normalized }
    }, normalized);
  }

  function createPentestFactoryCpeLink(cpe) {
    const normalized = String(cpe || "").trim();
    if (!normalized || normalized.toLowerCase() === CONFIG.UNKNOWN_SERVICE_NAME) {
      return null;
    }
    return el("a", {
      className: "cpe-inline-link",
      target: "_blank",
      rel: "noopener noreferrer",
      title: "Open CPE in CVEHunter (PentestFactory)",
      "aria-label": `Open ${normalized} in CVEHunter (PentestFactory)`,
      href: `${CONFIG.PENTESTFACTORY_CPE_BASE_URL}${encodeURIComponent(normalized)}`
    }, el("span", { "aria-hidden": "true" }, "⌕"));
  }

  async function copyTextToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const input = el("textarea", {
      readonly: true,
      style: { position: "absolute", left: "-9999px" }
    });
    input.value = text;
    document.body.appendChild(input);
    input.select();
    document.execCommand("copy");
    document.body.removeChild(input);
  }

  let clipboardFeedbackTimer = null;

  function showClipboardFeedback(message, isError = false) {
    if (!message) {
      return;
    }

    let feedback = document.getElementById("clipboardFeedback");
    if (!feedback) {
      feedback = el("div", {
        id: "clipboardFeedback",
        className: "clipboard-feedback",
        "aria-live": "polite"
      });
    }

    const openDialog = document.querySelector("dialog[open]");
    const hostParent = openDialog || document.body;
    if (feedback.parentElement !== hostParent) {
      hostParent.appendChild(feedback);
    }

    feedback.textContent = message;
    feedback.classList.toggle("is-error", isError);
    feedback.classList.add("is-visible");

    if (clipboardFeedbackTimer) {
      window.clearTimeout(clipboardFeedbackTimer);
    }
    clipboardFeedbackTimer = window.setTimeout(() => {
      feedback.classList.remove("is-visible");
    }, 1400);
  }

  async function copyTextWithFeedback(text, successMessage, emptyMessage = "Nothing to copy") {
    const normalizedText = String(text || "");
    if (!normalizedText.trim()) {
      showClipboardFeedback(emptyMessage, true);
      return false;
    }

    try {
      await copyTextToClipboard(normalizedText);
      showClipboardFeedback(successMessage || "Copied");
      return true;
    } catch (_error) {
      showClipboardFeedback("Copy failed", true);
      return false;
    }
  }

  function decodeBase64ToBytes(base64Text) {
    const cleaned = String(base64Text || "").replace(/\s+/g, "");
    if (!cleaned) {
      return new Uint8Array(0);
    }
    const binary = atob(cleaned);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  async function decodeEmbeddedScanPayload(rawText, mimeType = "application/json") {
    const normalizedType = String(mimeType || "").trim().toLowerCase();
    const text = String(rawText || "");
    if (!text.trim()) {
      return { meta: {}, hosts: [] };
    }

    if (normalizedType.includes("gzip")) {
      if (typeof DecompressionStream !== "function") {
        throw new Error("Browser does not support DecompressionStream for compressed NmapView reports.");
      }
      const MAX_DECOMPRESSED_BYTES = 128 * 1024 * 1024;
      const bytes = decodeBase64ToBytes(text);
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
      const reader = stream.getReader();
      const chunks = [];
      let totalBytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        totalBytes += value.byteLength;
        if (totalBytes > MAX_DECOMPRESSED_BYTES) {
          try {
            await reader.cancel();
          } catch (_cancelErr) {
            // Ignore stream cancellation error
          }
          throw new Error("Compressed scan payload exceeds safe decompression size limit (128 MB).");
        }
        chunks.push(value);
      }
      const merged = new Uint8Array(totalBytes);
      let offset = 0;
      chunks.forEach(chunk => {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
      });
      const decompressedText = typeof TextDecoder === "function"
        ? new TextDecoder("utf-8").decode(merged)
        : await new Response(new Blob([merged])).text();
      return JSON.parse(decompressedText || "{}");
    }

    return JSON.parse(text);
  }

  const TLS_SERVICE_NAME_SET = new Set([
    "ssl", "tls", "https", "https-alt", "https-proxy",
    "imaps", "pop3s", "smtps", "ldaps", "ftps", "ftps-data",
    "telnets", "ircs", "nntps", "sips", "sip-tls", "ms-wbt-server",
    "wbem-https", "radsec", "syslog-tls"
  ]);
  const TLS_SCRIPT_ID_REGEX = /^(?:ssl(?:v[23])?[-_]|tls[-_])|starttls/i;
  const TLS_TEXT_SIGNAL_REGEX = /\b(?:starttls|tlsv1(?:\.[0-3])?|sslv[23])\b/i;
  const TLS_EXTRAINFO_REGEX = /\b(?:ssl|tls|starttls)\b/i;

  function getTlsSearchTerms(options = {}) {
    const {
      isTls = false,
      tunnel = "",
      serviceName = "",
      rawName = "",
      extrainfo = "",
      scripts = []
    } = options || {};

    const normTunnel = String(tunnel || "").trim().toLowerCase();
    const normService = String(serviceName || "").trim().toLowerCase();
    const normRaw = String(rawName || "").trim().toLowerCase();
    const normExtra = String(extrainfo || "").trim();

    let hasTls = Boolean(isTls) ||
      normTunnel === "ssl" ||
      normTunnel === "tls" ||
      normService.startsWith("ssl/") ||
      normService.startsWith("tls/") ||
      normRaw.startsWith("ssl/") ||
      normRaw.startsWith("tls/") ||
      TLS_SERVICE_NAME_SET.has(normService) ||
      TLS_SERVICE_NAME_SET.has(normRaw) ||
      TLS_EXTRAINFO_REGEX.test(normExtra);

    let hasStartTls = /\bstarttls\b/i.test(normExtra);

    if (Array.isArray(scripts)) {
      for (const script of scripts) {
        if (!script) {
          continue;
        }
        const id = String(script.id || "").trim();
        const output = String(script.output || "");
        const hasValidOutput = output.trim() !== "" && !output.includes("ERROR: ");
        const hasCert = Boolean(script.cert);
        if (!hasValidOutput && !hasCert) {
          continue;
        }
        if (TLS_SCRIPT_ID_REGEX.test(id)) {
          hasTls = true;
        }
        if (/starttls/i.test(id) || /\bstarttls\b/i.test(output)) {
          hasTls = true;
          hasStartTls = true;
        } else if (!hasTls && hasValidOutput && TLS_TEXT_SIGNAL_REGEX.test(output)) {
          hasTls = true;
        }
      }
    }

    if (!hasTls) {
      return [];
    }
    return hasStartTls ? ["ssl", "tls", "starttls"] : ["ssl", "tls"];
  }

  const DIFF_PORT_SCRIPT_ID_REGEX = /^(?:nex|das)-diff$/i;
  const DIFF_HOST_SCRIPT_ID_REGEX = /^(?:nex|das)-diff-summary$/i;
  const DIFF_PORT_OUTPUT_PREFIX_REGEX = /^\[(ADDED|IMPROVED|CHANGED|REMOVED)\]\s*/i;
  const DIFF_HOST_OUTPUT_PREFIX_REGEX = /^\[HOST\s+(ADDED|IMPROVED|CHANGED|REMOVED)\]\s*/i;

  function isDiffScriptId(scriptId) {
    const id = String(scriptId || "").trim();
    return DIFF_PORT_SCRIPT_ID_REGEX.test(id) || DIFF_HOST_SCRIPT_ID_REGEX.test(id);
  }

  function normalizeDiffStatus(rawStatus) {
    const token = String(rawStatus || "").trim().toLowerCase();
    if (token === "added") {
      return "added";
    }
    if (token === "improved" || token === "removed" || token === "remediated") {
      return "improved";
    }
    if (token === "changed" || token === "modified") {
      return "changed";
    }
    return "";
  }

  function getDiffStatusMeta(status) {
    switch (status) {
      case "added":
        return { status: "added", label: "ADDED", hostLabel: "HOST ADDED", statusClass: "is-diff-added" };
      case "improved":
        return { status: "improved", label: "IMPROVED", hostLabel: "HOST IMPROVED", statusClass: "is-diff-improved" };
      case "changed":
        return { status: "changed", label: "CHANGED", hostLabel: "HOST CHANGED", statusClass: "is-diff-changed" };
      default:
        return null;
    }
  }

  function parsePortDiff(scripts) {
    if (!Array.isArray(scripts) || scripts.length === 0) {
      return null;
    }

    for (const script of scripts) {
      if (!script) {
        continue;
      }
      const id = String(script.id || "").trim();
      const rawOutput = String(script.output || "").trim();
      const rawDiff = script.diff && typeof script.diff === "object" ? script.diff : null;
      const prefixMatch = rawOutput.match(DIFF_PORT_OUTPUT_PREFIX_REGEX);

      if (!DIFF_PORT_SCRIPT_ID_REGEX.test(id) && !(rawDiff && rawDiff.change) && !prefixMatch) {
        continue;
      }

      const status = normalizeDiffStatus(
        (rawDiff && rawDiff.change) || (prefixMatch && prefixMatch[1]) || ""
      );
      const meta = getDiffStatusMeta(status);
      if (!meta) {
        continue;
      }

      const summary = prefixMatch
        ? rawOutput.slice(prefixMatch[0].length).trim()
        : rawOutput;

      return {
        ...meta,
        scope: rawDiff ? String(rawDiff.scope || "").trim() : "",
        before: rawDiff ? String(rawDiff.before || "").trim() : "",
        after: rawDiff ? String(rawDiff.after || "").trim() : "",
        summary,
        rawOutput,
        scriptId: id || "diff"
      };
    }

    return null;
  }

  function parseHostDiff(hostscripts, ports = []) {
    const portList = Array.isArray(ports) ? ports : [];
    let countedAdded = 0;
    let countedImproved = 0;
    let countedChanged = 0;
    portList.forEach(port => {
      if (!port || !port.diff) {
        return;
      }
      if (port.diff.status === "added") countedAdded += 1;
      else if (port.diff.status === "improved") countedImproved += 1;
      else if (port.diff.status === "changed") countedChanged += 1;
    });

    const list = Array.isArray(hostscripts) ? hostscripts : [];
    for (const script of list) {
      if (!script) {
        continue;
      }
      const id = String(script.id || "").trim();
      const rawOutput = String(script.output || "").trim();
      const rawDiff = script.diff && typeof script.diff === "object" ? script.diff : null;
      const prefixMatch = rawOutput.match(DIFF_HOST_OUTPUT_PREFIX_REGEX);

      if (!DIFF_HOST_SCRIPT_ID_REGEX.test(id) && !(rawDiff && rawDiff.hostChange) && !prefixMatch) {
        continue;
      }

      const status = normalizeDiffStatus(
        (rawDiff && rawDiff.hostChange) || (prefixMatch && prefixMatch[1]) || ""
      );
      const meta = getDiffStatusMeta(status);
      if (!meta) {
        continue;
      }

      const parseCount = (val, fallback) => {
        const s = String(val === undefined || val === null ? "" : val).trim();
        if (s === "") return fallback;
        const n = Number(s);
        return Number.isFinite(n) && n >= 0 ? n : fallback;
      };

      const summary = prefixMatch
        ? rawOutput.slice(prefixMatch[0].length).trim()
        : rawOutput;

      return {
        ...meta,
        portsAdded: parseCount(rawDiff && rawDiff.portsAdded, countedAdded),
        portsImproved: parseCount(rawDiff && rawDiff.portsRemoved, countedImproved),
        portsChanged: parseCount(rawDiff && rawDiff.portsChanged, countedChanged),
        summary,
        rawOutput,
        scriptId: id || "diff-summary"
      };
    }

    if (countedAdded + countedImproved + countedChanged > 0) {
      let inferred = "changed";
      if (countedAdded > 0 && countedImproved === 0 && countedChanged === 0) inferred = "added";
      else if (countedImproved > 0 && countedAdded === 0 && countedChanged === 0) inferred = "improved";
      const meta = getDiffStatusMeta(inferred);
      const parts = [];
      if (countedAdded > 0) parts.push(`+${countedAdded} opened`);
      if (countedImproved > 0) parts.push(`-${countedImproved} remediated`);
      if (countedChanged > 0) parts.push(`~${countedChanged} changed`);
      return {
        ...meta,
        portsAdded: countedAdded,
        portsImproved: countedImproved,
        portsChanged: countedChanged,
        summary: parts.join(", "),
        rawOutput: `[${meta.hostLabel}] ${parts.join(", ")}`,
        scriptId: "diff-summary"
      };
    }

    return null;
  }

  function detectRunDiffMeta(rawArgs, hosts = []) {
    const args = String(rawArgs || "").trim();
    const argsMatch = args.match(/\b(nex|das)\s+diff\b/i);
    const modeMatch = args.match(/(?:--mode|-m)(?:\s+|=)([a-z0-9_-]+)/i);
    const hasDiffRecords = Array.isArray(hosts) && hosts.some(
      host => host && (host.diff || (Array.isArray(host.ports) && host.ports.some(p => p && p.diff)))
    );

    if (!argsMatch && !hasDiffRecords) {
      return {
        isDiffReport: false,
        tool: "",
        mode: ""
      };
    }

    return {
      isDiffReport: true,
      tool: argsMatch ? `${argsMatch[1].toLowerCase()} diff` : "diff",
      mode: modeMatch ? modeMatch[1].toLowerCase() : "all"
    };
  }

  NmapView.utils = {
    compareNatural,
    comparePortLabels,
    clamp,
    truncateLabel,
    calculatePercentile,
    computeStableHashFragment,
    setEquals,
    normalizeHostAddress,
    hostAnchorId,
    sanitizeFilename,
    buildServiceVariantAnchorId,
    normalizeSearchValue,
    escapeRegex,
    normalizeIpSortKey,
    compareIpAddresses,
    formatEndpointHost,
    formatHostPort,
    inferEndpointScheme,
    buildEndpointUrl,
    formatDuration,
    formatUptime,
    classifyOperatingSystemFamily,
    parseCertificateTimestamp,
    evaluateCertificateStatus,
    evaluateSmbScriptFindings,
    getTlsSearchTerms,
    isDiffScriptId,
    normalizeDiffStatus,
    getDiffStatusMeta,
    parsePortDiff,
    parseHostDiff,
    detectRunDiffMeta,
    clearEl,
    el,
    createEndpointLink,
    createMutedNa,
    createHostLink,
    createNvdCpeLink,
    createPentestFactoryCpeLink,
    copyTextToClipboard,
    showClipboardFeedback,
    copyTextWithFeedback,
    decodeEmbeddedScanPayload
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
