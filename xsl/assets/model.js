(function (root) {
  "use strict";

  const NmapView = (root.NmapView = root.NmapView || {});
  const { CONFIG, utils } = NmapView;

  function extractHeaderValue(text, headerName) {
    if (!text) {
      return "";
    }
    const pattern = new RegExp(`^\\s*${utils.escapeRegex(headerName)}\\s*:\\s*(.+)$`, "im");
    const match = String(text).match(pattern);
    return match ? match[1].trim() : "";
  }

  function extractPoweredByValue(text) {
    if (!text) {
      return "";
    }
    const match = String(text).match(/powered-by\s*:\s*([^\r\n]+)/i);
    return match ? match[1].trim() : "";
  }

  function extractStackHintLine(text) {
    if (!text) {
      return "";
    }
    const lines = String(text).split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        continue;
      }
      if (/powered|php|asp/i.test(line)) {
        return line;
      }
    }
    return "";
  }

  function normalizePoweredByStack(text) {
    const normalized = String(text || "").trim();
    if (!normalized) {
      return "";
    }
    const lower = normalized.toLowerCase();
    const tokens = [];

    if (lower.includes("php")) {
      const versionMatch = normalized.match(/php\/([^\s,;()[\]]+)/i);
      tokens.push(versionMatch ? `PHP ${versionMatch[1]}` : "PHP");
    }

    if (lower.includes("asp.net core") || lower.includes("aspnetcore")) {
      tokens.push("ASP.NET Core");
    } else if (lower.includes("asp.net") || lower.includes("aspnet") || /\basp\b/.test(lower)) {
      tokens.push("ASP.NET");
    }

    return tokens.join(", ");
  }

  function extractHttpInfo(rawScripts) {
    const scripts = Array.isArray(rawScripts) ? rawScripts : [];
    const byId = new Map();
    scripts.forEach(script => {
      if (script && script.id && !byId.has(script.id)) {
        byId.set(script.id, script);
      }
    });

    const titleScript = byId.get("http-title");
    const serverScript = byId.get("http-server-header");
    const headersScript = byId.get("http-headers");
    const fingerprintScript = byId.get("fingerprint-strings");

    const headersOutput = headersScript ? String(headersScript.output || "") : "";
    const fingerprintOutput = fingerprintScript ? String(fingerprintScript.getRequest || "") : "";
    const stackSource = `${headersOutput}\n${fingerprintOutput}`;

    const title = titleScript
      ? String(titleScript.httpTitle || titleScript.output || "").trim()
      : "";

    const location = (
      (titleScript && String(titleScript.redirectUrl || "").trim()) ||
      extractHeaderValue(headersOutput, "Location") ||
      extractHeaderValue(fingerprintOutput, "Location")
    ).trim();

    const server = (
      (serverScript && String(serverScript.serverHeader || serverScript.output || "").trim()) ||
      extractHeaderValue(headersOutput, "Server") ||
      extractHeaderValue(fingerprintOutput, "Server")
    ).trim();

    const poweredByHeader = extractPoweredByValue(headersOutput) || extractPoweredByValue(fingerprintOutput);
    const poweredBy = (poweredByHeader || extractStackHintLine(stackSource)).trim();
    const stack = normalizePoweredByStack(stackSource);

    return {
      title,
      location,
      server,
      stack,
      poweredBy,
      hasDetails: Boolean(title || location || server || stack || poweredBy)
    };
  }

  function parseVulnersEntries(rawOutput) {
    const cleaned = String(rawOutput || "").replace(/\r\n/g, "\n").trim();
    if (!cleaned) {
      return [];
    }

    const entries = [];
    cleaned
      .split("\n")
      .map(line => line.trim())
      .filter(Boolean)
      .forEach(line => {
        if (!line.includes("\t")) {
          return;
        }
        const parts = line.split("\t").map(part => part.trim()).filter(Boolean);
        if (parts.length < 3) {
          return;
        }
        const [id, scoreText, href] = parts;
        if (!id || !scoreText || !href || !CONFIG.VULNERS_URL_REGEX.test(href)) {
          return;
        }
        entries.push({
          id,
          score: Number(scoreText),
          scoreText,
          href
        });
      });

    return entries.sort((a, b) => (b.score - a.score) || utils.compareNatural(a.id, b.id));
  }

  function formatScriptOutput(id, rawOutput) {
    const output = String(rawOutput || "").replace(/\r\n/g, "\n");
    if (String(id || "").trim() !== "ssh-hostkey") {
      return output;
    }
    return output
      .split("\n")
      .filter(line => !CONFIG.SSH_HOSTKEY_BLOB_REGEX.test(line))
      .map(line => line.replace(/^\s+/, ""))
      .join("\n")
      .trim();
  }

  function isCertSelfSigned(cert) {
    if (!cert) {
      return false;
    }
    const subject = `${String(cert.subjectCn || "").trim()}|${String(cert.subjectOrg || "").trim()}`;
    const issuer = `${String(cert.issuerCn || "").trim()}|${String(cert.issuerOrg || "").trim()}`;
    return subject !== "|" && subject === issuer;
  }

  function resolveService(rawService, rawScripts, protocol, portid, minServiceConf = CONFIG.MIN_SERVICE_CONF) {
    const scripts = Array.isArray(rawScripts) ? rawScripts : [];
    const rawName = String((rawService && rawService.name) || "").trim();
    const rawConf = rawService && rawService.conf !== undefined ? String(rawService.conf).trim() : "";
    const conf = rawConf !== "" ? Number(rawConf) : NaN;
    const tunnel = String((rawService && rawService.tunnel) || "").trim().toLowerCase();
    const hasSslCert = scripts.some(script => script && script.id === "ssl-cert");
    const isTls = tunnel === "ssl" || hasSslCert;
    const confThreshold = Number.isFinite(Number(minServiceConf)) ? Number(minServiceConf) : CONFIG.MIN_SERVICE_CONF;

    const isReliable = Boolean(rawName) &&
      rawName.toLowerCase() !== CONFIG.UNKNOWN_SERVICE_NAME &&
      Number.isFinite(conf) &&
      conf > confThreshold;

    const baseName = isReliable ? rawName : CONFIG.UNKNOWN_SERVICE_NAME;
    const displayName = isTls && !baseName.toLowerCase().startsWith("ssl/")
      ? `ssl/${baseName}`
      : baseName;

    const proto = String(protocol || "").trim().toLowerCase();
    const canonicalKey = proto ? `${proto}:${displayName.toLowerCase()}` : displayName.toLowerCase();

    let uniquenessKey = "";
    if (isReliable) {
      let normalizedForUniqueness = displayName.toLowerCase();
      if (
        normalizedForUniqueness === "ssl/http" ||
        normalizedForUniqueness === "ssl/https" ||
        normalizedForUniqueness === "https"
      ) {
        normalizedForUniqueness = "https";
      }
      uniquenessKey = proto ? `${proto}:${normalizedForUniqueness}` : normalizedForUniqueness;
    }

    const uniquenessLabel = uniquenessKey
      ? (() => {
        const sep = uniquenessKey.indexOf(":");
        if (sep === -1) return uniquenessKey;
        return `${uniquenessKey.slice(sep + 1)} (${uniquenessKey.slice(0, sep).toUpperCase()})`;
      })()
      : CONFIG.UNKNOWN_SERVICE_NAME;

    const portText = String(portid || "").trim();
    const graphLabel = `${displayName} ${portText}/${proto}`;
    const distributionKey = `${displayName} (${proto}/${portText})`;

    const cpes = Array.isArray(rawService && rawService.cpes)
      ? [...new Set(rawService.cpes.map(c => String(c || "").trim()).filter(Boolean))]
      : [];

    return {
      rawName,
      conf: Number.isFinite(conf) ? conf : null,
      tunnel,
      isTls,
      isReliable,
      displayName,
      canonicalKey,
      uniquenessKey,
      uniquenessLabel,
      graphLabel,
      distributionKey,
      product: String((rawService && rawService.product) || "").trim(),
      version: String((rawService && rawService.version) || "").trim(),
      extrainfo: String((rawService && rawService.extrainfo) || "").trim(),
      cpes
    };
  }

  function isSignificantServiceDisplay(displayName) {
    const normalized = String(displayName || "").trim().toLowerCase();
    return normalized !== "" &&
      normalized !== CONFIG.UNKNOWN_SERVICE_NAME &&
      normalized !== `ssl/${CONFIG.UNKNOWN_SERVICE_NAME}`;
  }

  function buildVariantLabel(product, version) {
    const normalizedProduct = String(product || "").trim();
    const normalizedVersion = String(version || "").trim();
    if (!normalizedProduct) {
      return "Unknown product/version";
    }
    if (!normalizedVersion) {
      return `${normalizedProduct} (version unknown)`;
    }
    return `${normalizedProduct} ${normalizedVersion}`;
  }

  function buildProductGroup(product) {
    return String(product || "").trim() || "Unknown product/version";
  }

  function buildHostLabel(hostname, address) {
    const h = String(hostname || "").trim();
    const a = String(address || "").trim();
    return h ? `${h} - ${a}` : a;
  }

  function buildMatrixHostLabel(address, hostname) {
    const a = String(address || "").trim();
    const h = String(hostname || "").trim();
    return h ? `${a} - ${h}` : a;
  }

  function isPortEffectivelyOpen(port, includeUdpOpenFiltered = false) {
    return Boolean(port && (port.isOpen || (includeUdpOpenFiltered && port.isUdpOpenFiltered)));
  }

  function matchHostScriptToPort(scriptId, port) {
    const normalizedId = String(scriptId || "").trim().toLowerCase();
    if (!normalizedId || !port) {
      return false;
    }

    const rawSvc = String(port.service && port.service.rawName || "").toLowerCase();
    const displaySvc = String(port.service && port.service.displayName || "").toLowerCase();
    const strippedDisplay = displaySvc.startsWith("ssl/") ? displaySvc.slice(4) : displaySvc;

    for (const rule of CONFIG.HOST_SCRIPT_PORT_RULES) {
      const idMatches = rule.prefixes.some(prefix =>
        normalizedId === prefix || normalizedId.startsWith(prefix)
      );
      if (!idMatches) {
        continue;
      }

      if (rule.ports.includes(port.portNum)) {
        return true;
      }
      if (port.service && port.service.isReliable && rule.services.some(svc => svc === rawSvc || svc === strippedDisplay)) {
        return true;
      }
    }

    return false;
  }

  function attachHostScriptsToPorts(ports, hostscripts) {
    if (!Array.isArray(ports) || !Array.isArray(hostscripts) || hostscripts.length === 0) {
      return;
    }

    const eligibleHostScripts = hostscripts
      .map(script => ({
        id: String(script.id || "").trim(),
        output: String(script.output || "").trim()
      }))
      .filter(script => script.id && script.output && !script.output.includes("ERROR: ") && !utils.isDiffScriptId(script.id));

    if (eligibleHostScripts.length === 0) {
      return;
    }

    ports.forEach(port => {
      if (!port.isOpen && !port.isUdpOpenFiltered) {
        return;
      }
      const existingKeys = new Set(port.detailScripts.map(s => `${s.id}::${s.output}`));

      eligibleHostScripts.forEach(hScript => {
        if (!matchHostScriptToPort(hScript.id, port)) {
          return;
        }
        const key = `${hScript.id}::${hScript.output}`;
        if (existingKeys.has(key)) {
          return;
        }
        existingKeys.add(key);
        port.detailScripts.push({
          id: hScript.id,
          output: hScript.output,
          formattedOutput: formatScriptOutput(hScript.id, hScript.output),
          portLabel: port.portLabel,
          validFrom: "",
          validTo: "",
          selfSigned: false,
          isHostScript: true
        });
      });

      port.detailScripts.sort((a, b) =>
        utils.comparePortLabels(a.portLabel, b.portLabel) ||
        utils.compareNatural(a.id, b.id) ||
        utils.compareNatural(a.output, b.output)
      );
    });
  }

  function formatDetailsExportText(options) {
    const {
      extraInfoRecords = [],
      httpDetails = [],
      vulnersRecords = [],
      scripts = []
    } = options || {};

    const parts = [];

    if (extraInfoRecords.length > 0) {
      const vals = [...new Set(extraInfoRecords.map(r => String(r.value || "").trim()).filter(Boolean))];
      if (vals.length > 0) {
        parts.push(`Extra: ${vals.join(" | ")}`);
      }
    }

    if (httpDetails.length > 0) {
      const httpParts = httpDetails.map(h => {
        const fields = [];
        if (h.title) fields.push(`Title=${h.title}`);
        if (h.server) fields.push(`Server=${h.server}`);
        if (h.location) fields.push(`Location=${h.location}`);
        if (h.stack) fields.push(`Stack=${h.stack}`);
        if (h.poweredBy) fields.push(`Powered-By=${h.poweredBy}`);
        return fields.join(" | ");
      }).filter(Boolean);
      if (httpParts.length > 0) {
        parts.push(`HTTP: ${httpParts.join(" ; ")}`);
      }
    }

    if (vulnersRecords.length > 0) {
      const allEntries = vulnersRecords.flatMap(r => r.entries || []);
      if (allEntries.length > 0) {
        const top = allEntries[0];
        parts.push(`Vulners: ${allEntries.length} finding${allEntries.length === 1 ? "" : "s"} (top CVSS ${top.scoreText}: ${top.id})`);
      }
    }

    if (scripts.length > 0) {
      const scriptLabels = [...new Set(scripts.map(s => {
        const flags = [];
        if (s.selfSigned) flags.push("self-signed");
        if (s.id === "ssl-cert" && s.validTo) {
          const status = utils.evaluateCertificateStatus(s.validFrom, s.validTo);
          if (status) flags.push(status.text);
        }
        utils.evaluateSmbScriptFindings(s.id, s.output).forEach(finding => flags.push(finding.text));
        return flags.length > 0 ? `${s.id} [${flags.join(", ")}]` : s.id;
      }))];
      parts.push(`Scripts: ${scriptLabels.join(", ")}`);
    }

    return parts.join("; ");
  }

  function normalizePort(rawPort, hostAddress, hostName, minServiceConf = CONFIG.MIN_SERVICE_CONF) {
    const portid = String(rawPort.portid || "").trim();
    const portNum = Number.parseInt(portid, 10);
    const protocol = String(rawPort.protocol || "").trim().toLowerCase();
    const portLabel = portid && protocol ? `${portid}/${protocol}` : portid;
    const state = String(rawPort.state || "").trim();
    const reason = String(rawPort.reason || "").trim();
    const rawScripts = Array.isArray(rawPort.scripts) ? rawPort.scripts : [];

    const service = resolveService(rawPort.service, rawScripts, protocol, portid, minServiceConf);
    const http = extractHttpInfo(rawScripts);

    const vulnersScript = rawScripts.find(script => script && script.id === "vulners");
    const vulners = vulnersScript ? parseVulnersEntries(vulnersScript.output) : [];

    const allScripts = rawScripts.map(script => ({
      id: String(script.id || "").trim(),
      output: String(script.output || ""),
      cert: script.cert || null,
      diff: script.diff || null
    })).filter(script => script.id);

    const diff = utils.parsePortDiff(allScripts);
    const isDiffPort = Boolean(diff);
    const isRemediatedPort = Boolean(diff && diff.status === "improved") ||
      reason === "remediated" ||
      reason === "remediated-in-diff";

    const detailScripts = allScripts
      .filter(script => {
        const trimmed = script.output.trim();
        if (!trimmed || trimmed.includes("ERROR: ")) {
          return false;
        }
        if (script.id === "vulners") {
          return false;
        }
        if (http.hasDetails && CONFIG.SUPPRESSED_RAW_HTTP_SCRIPTS.includes(script.id)) {
          return false;
        }
        return true;
      })
      .map(script => ({
        id: script.id,
        output: script.output.trim(),
        formattedOutput: formatScriptOutput(script.id, script.output.trim()),
        portLabel,
        validFrom: script.cert ? String(script.cert.validFrom || "").trim() : "",
        validTo: script.cert ? String(script.cert.validTo || "").trim() : "",
        selfSigned: script.id === "ssl-cert" && isCertSelfSigned(script.cert),
        isHostScript: false,
        isDiffScript: utils.isDiffScriptId(script.id) || Boolean(script.diff),
        diff: utils.isDiffScriptId(script.id) || Boolean(script.diff) ? diff : null
      }))
      .sort((a, b) =>
        (a.isDiffScript === b.isDiffScript ? 0 : (a.isDiffScript ? -1 : 1)) ||
        utils.comparePortLabels(a.portLabel, b.portLabel) ||
        utils.compareNatural(a.id, b.id) ||
        utils.compareNatural(a.output, b.output)
      );

    return {
      address: hostAddress,
      hostname: hostName,
      portid,
      portNum: Number.isFinite(portNum) ? portNum : 0,
      protocol,
      portLabel,
      state,
      isOpen: state === "open",
      isUdpOpenFiltered: protocol === "udp" && state === "open|filtered",
      isDiffPort,
      isRemediatedPort,
      diff,
      reason,
      service,
      http,
      vulners,
      allScripts,
      detailScripts
    };
  }

  const NMAP_FLAGS_WITH_VALUE = new Set([
    "-p", "-oA", "-oX", "-oN", "-oG", "-oS", "-iL", "-iR", "-S", "-e", "-g", "-D", "-b", "-T", "-M",
    "--script", "--script-args", "--script-args-file", "--script-timeout", "--script-help",
    "--version-intensity", "--min-rate", "--max-rate", "--exclude", "--excludefile", "--exclude-ports",
    "--datadir", "--servicedb", "--versiondb", "--proxies", "--dns-servers", "--top-ports", "--port-ratio",
    "--max-retries", "--max-os-tries", "--host-timeout", "--scan-delay", "--max-scan-delay",
    "--min-hostgroup", "--max-hostgroup", "--min-parallelism", "--max-parallelism", "--stats-every",
    "--ttl", "--data", "--data-string", "--data-length", "--spoof-mac", "--source-port", "--scanflags",
    "--resume", "--stylesheet", "--nsock-engine",
    "--initial-rtt-timeout", "--min-rtt-timeout", "--max-rtt-timeout", "--mtu", "--ip-options"
  ]);

  function tokenizeShellArgs(rawArgs) {
    const str = String(rawArgs || "");
    const tokens = [];
    let current = "";
    let quote = "";
    let hasToken = false;

    for (let i = 0; i < str.length; i += 1) {
      const ch = str[i];
      if (quote) {
        if (ch === "\\" && quote === "\"" && i + 1 < str.length) {
          current += str[i + 1];
          i += 1;
        } else if (ch === quote) {
          quote = "";
        } else {
          current += ch;
        }
        hasToken = true;
      } else if (ch === "\"" || ch === "'") {
        quote = ch;
        hasToken = true;
      } else if (/\s/.test(ch)) {
        if (hasToken) {
          tokens.push(current);
          current = "";
          hasToken = false;
        }
      } else {
        current += ch;
        hasToken = true;
      }
    }
    if (hasToken) {
      tokens.push(current);
    }
    return tokens;
  }

  function extractScanTargetsFromArgs(rawArgs) {
    const tokens = tokenizeShellArgs(String(rawArgs || "").trim());
    const targets = [];
    let inputListFile = "";
    let startIndex = 1;
    if (tokens.length > 1 && tokens[0] === "sudo" && /(^|[\\/])nmap(\.exe)?$/i.test(tokens[1])) {
      startIndex = 2;
    }

    let endOfOptions = false;
    for (let i = startIndex; i < tokens.length; i += 1) {
      const token = tokens[i];
      if (!token) continue;
      if (!endOfOptions && token === "--") {
        endOfOptions = true;
        continue;
      }
      if (!endOfOptions) {
        if (token === "-iL" && i + 1 < tokens.length) {
          inputListFile = tokens[i + 1];
          i += 1;
          continue;
        }
        if (token.startsWith("-iL=") && token.length > 4) {
          inputListFile = token.slice(4);
          continue;
        }
        if (token.startsWith("-iL") && token.length > 3) {
          inputListFile = token.slice(3);
          continue;
        }
        if (NMAP_FLAGS_WITH_VALUE.has(token)) {
          i += 1;
          continue;
        }
        if (token.startsWith("-")) {
          continue;
        }
      }
      targets.push(token);
    }

    return { targets, inputListFile };
  }

  function deriveReportTargetLabel(model) {
    if (model && model.diff && model.diff.isDiffReport) {
      const toolLabel = model.diff.tool || "diff";
      const modeLabel = model.diff.mode ? ` (${model.diff.mode})` : "";
      return `${toolLabel}${modeLabel}`;
    }
    const args = model && model.meta ? String(model.meta.args || "").trim() : "";
    const { targets, inputListFile } = extractScanTargetsFromArgs(args);

    if (targets.length === 1) {
      return targets[0];
    }
    if (targets.length > 1) {
      const joined = targets.slice(0, 2).join(", ");
      if (targets.length === 2 && joined.length <= 36) {
        return joined;
      }
      return `${targets[0]} (+${targets.length - 1})`;
    }
    if (inputListFile) {
      const parts = inputListFile.split(/[\\/]/).filter(Boolean);
      if (parts.length > 0) {
        return parts[parts.length - 1];
      }
    }

    const hosts = (model && Array.isArray(model.hosts)) ? model.hosts : [];
    const upHosts = (model && Array.isArray(model.upHosts)) ? model.upHosts : [];
    const primaryList = upHosts.length > 0 ? upHosts : hosts;
    if (primaryList.length === 1) {
      return primaryList[0].hostname || primaryList[0].address || "";
    }
    if (primaryList.length > 1) {
      const first = primaryList[0].hostname || primaryList[0].address || "";
      return first ? `${first} (+${primaryList.length - 1} hosts)` : `${primaryList.length} hosts`;
    }
    return "";
  }

  function extractScanTargetFromArgs(args) {
    const { targets } = extractScanTargetsFromArgs(args);
    if (targets.length === 0) {
      return "";
    }
    const primary = targets[0];
    return primary.includes("/") ? primary.slice(0, primary.indexOf("/")) : primary;
  }

  function mergeRawHosts(rawHosts) {
    const byAddress = new Map();
    const unkeyed = [];

    rawHosts.forEach(raw => {
      if (!raw || typeof raw !== "object") {
        return;
      }
      const primaryAddr = utils.normalizeHostAddress(
        raw.address || (Array.isArray(raw.addresses) && raw.addresses[0]) || ""
      );
      if (!primaryAddr) {
        unkeyed.push(raw);
        return;
      }

      if (!byAddress.has(primaryAddr)) {
        const initAddresses = Array.isArray(raw.addresses) && raw.addresses.length > 0
          ? raw.addresses.map(utils.normalizeHostAddress).filter(Boolean)
          : [primaryAddr];
        byAddress.set(primaryAddr, {
          state: String(raw.state || "").trim() || "down",
          address: primaryAddr,
          addresses: [...new Set(initAddresses)],
          mac: String(raw.mac || "").trim(),
          vendor: String(raw.vendor || "").trim(),
          uptime: {
            seconds: raw.uptime && raw.uptime.seconds ? String(raw.uptime.seconds).trim() : "",
            lastboot: raw.uptime && raw.uptime.lastboot ? String(raw.uptime.lastboot).trim() : ""
          },
          distance: raw.distance !== undefined ? String(raw.distance).trim() : "",
          hostnames: Array.isArray(raw.hostnames) ? [...raw.hostnames] : [],
          osMatches: Array.isArray(raw.osMatches) ? [...raw.osMatches] : [],
          ports: Array.isArray(raw.ports) ? [...raw.ports] : [],
          hostscripts: Array.isArray(raw.hostscripts) ? [...raw.hostscripts] : []
        });
        return;
      }

      const target = byAddress.get(primaryAddr);
      if (String(raw.state || "").trim() === "up") {
        target.state = "up";
      }

      const incomingAddresses = Array.isArray(raw.addresses)
        ? raw.addresses.map(utils.normalizeHostAddress).filter(Boolean)
        : [primaryAddr];
      incomingAddresses.forEach(addr => {
        if (!target.addresses.includes(addr)) {
          target.addresses.push(addr);
        }
      });

      if (!target.mac && raw.mac) target.mac = String(raw.mac).trim();
      if (!target.vendor && raw.vendor) target.vendor = String(raw.vendor).trim();
      if (!target.uptime.seconds && raw.uptime && raw.uptime.seconds) {
        target.uptime.seconds = String(raw.uptime.seconds).trim();
      }
      if (!target.uptime.lastboot && raw.uptime && raw.uptime.lastboot) {
        target.uptime.lastboot = String(raw.uptime.lastboot).trim();
      }
      if (!target.distance && raw.distance) {
        target.distance = String(raw.distance).trim();
      }

      // Merge hostnames
      const seenHostnames = new Set(target.hostnames.map(h => `${String(h.name || "").trim()}|${String(h.type || "").trim()}`));
      (Array.isArray(raw.hostnames) ? raw.hostnames : []).forEach(h => {
        const key = `${String(h.name || "").trim()}|${String(h.type || "").trim()}`;
        if (!seenHostnames.has(key)) {
          seenHostnames.add(key);
          target.hostnames.push(h);
        }
      });

      // Merge OS matches
      const osByName = new Map(target.osMatches.map(m => [String(m.name || "").trim(), m]));
      (Array.isArray(raw.osMatches) ? raw.osMatches : []).forEach(m => {
        const name = String(m.name || "").trim();
        if (!name) return;
        const existing = osByName.get(name);
        if (!existing || Number(m.accuracy) > Number(existing.accuracy)) {
          osByName.set(name, m);
        }
      });
      target.osMatches = Array.from(osByName.values());

      // Merge hostscripts
      const seenHostScripts = new Set(target.hostscripts.map(s => `${String(s.id || "").trim()}|${String(s.output || "").trim()}`));
      (Array.isArray(raw.hostscripts) ? raw.hostscripts : []).forEach(s => {
        const key = `${String(s.id || "").trim()}|${String(s.output || "").trim()}`;
        if (!seenHostScripts.has(key)) {
          seenHostScripts.add(key);
          target.hostscripts.push(s);
        }
      });

      // Merge ports by portid/protocol
      const portMap = new Map();
      target.ports.forEach(p => {
        portMap.set(`${String(p.portid || "").trim()}/${String(p.protocol || "").trim().toLowerCase()}`, p);
      });

      (Array.isArray(raw.ports) ? raw.ports : []).forEach(incoming => {
        const pKey = `${String(incoming.portid || "").trim()}/${String(incoming.protocol || "").trim().toLowerCase()}`;
        const existing = portMap.get(pKey);
        if (!existing) {
          portMap.set(pKey, incoming);
          return;
        }

        const stateRank = st => (st === "open" ? 3 : (st === "open|filtered" ? 2 : (st ? 1 : 0)));
        const incomingWinsState = stateRank(incoming.state) > stateRank(existing.state);
        const mergedState = incomingWinsState ? incoming.state : (existing.state || incoming.state);
        const mergedReason = incomingWinsState
          ? (incoming.reason || existing.reason)
          : (existing.reason || incoming.reason);

        const parseConfValue = svc => {
          if (!svc || svc.conf === "" || svc.conf === undefined || svc.conf === null) {
            return -1;
          }
          const num = Number(svc.conf);
          return Number.isFinite(num) ? num : -1;
        };
        const existingSvc = existing.service || {};
        const incomingSvc = incoming.service || {};
        const existingConf = parseConfValue(existingSvc);
        const incomingConf = parseConfValue(incomingSvc);
        const primarySvc = incomingConf > existingConf ? incomingSvc : existingSvc;
        const fallbackSvc = incomingConf > existingConf ? existingSvc : incomingSvc;

        const mergedCpes = [
          ...(Array.isArray(existingSvc.cpes) ? existingSvc.cpes : []),
          ...(Array.isArray(incomingSvc.cpes) ? incomingSvc.cpes : [])
        ];

        const mergedScripts = Array.isArray(existing.scripts) ? [...existing.scripts] : [];
        const seenScripts = new Set(mergedScripts.map(s => `${String(s.id || "").trim()}|${String(s.output || "").trim()}`));
        (Array.isArray(incoming.scripts) ? incoming.scripts : []).forEach(s => {
          const sKey = `${String(s.id || "").trim()}|${String(s.output || "").trim()}`;
          if (!seenScripts.has(sKey)) {
            seenScripts.add(sKey);
            mergedScripts.push(s);
          }
        });

        portMap.set(pKey, {
          ...existing,
          state: mergedState,
          reason: mergedReason,
          service: {
            name: primarySvc.name || fallbackSvc.name || "",
            conf: primarySvc.conf !== "" && primarySvc.conf !== undefined ? primarySvc.conf : (fallbackSvc.conf || ""),
            tunnel: primarySvc.tunnel || fallbackSvc.tunnel || "",
            product: primarySvc.product || fallbackSvc.product || "",
            version: primarySvc.version || fallbackSvc.version || "",
            extrainfo: primarySvc.extrainfo || fallbackSvc.extrainfo || "",
            cpes: [...new Set(mergedCpes.filter(Boolean))]
          },
          scripts: mergedScripts
        });
      });

      target.ports = Array.from(portMap.values());
    });

    return [...byAddress.values(), ...unkeyed];
  }

  function normalizeHost(rawHost, minServiceConf = CONFIG.MIN_SERVICE_CONF) {
    const state = String(rawHost.state || "").trim() || "down";
    const isUp = state === "up";
    const allAddresses = Array.isArray(rawHost.addresses) && rawHost.addresses.length > 0
      ? [...new Set(rawHost.addresses.map(utils.normalizeHostAddress).filter(Boolean))]
      : [utils.normalizeHostAddress(rawHost.address)].filter(Boolean);
    const address = allAddresses[0] || utils.normalizeHostAddress(rawHost.address);
    const secondaryAddresses = allAddresses.slice(1);
    const mac = String(rawHost.mac || "").trim();
    const vendor = String(rawHost.vendor || "").trim();
    const hostnames = Array.isArray(rawHost.hostnames)
      ? rawHost.hostnames
        .map(entry => ({
          name: String(entry.name || "").trim(),
          type: String(entry.type || "").trim()
        }))
        .filter(entry => entry.name)
      : [];
    const hostname = hostnames.length > 0 ? hostnames[0].name : "";

    const rawUptimeSec = rawHost.uptime && rawHost.uptime.seconds !== undefined
      ? String(rawHost.uptime.seconds).trim()
      : "";
    const uptimeSeconds = rawUptimeSec !== "" ? Number(rawUptimeSec) : NaN;
    const uptimeLastboot = rawHost.uptime ? String(rawHost.uptime.lastboot || "").trim() : "";
    const hasUptimeEstimate = isUp && Number.isFinite(uptimeSeconds) && uptimeSeconds >= 0;

    const rawDistance = rawHost.distance !== undefined ? String(rawHost.distance).trim() : "";
    const distance = isUp && rawDistance !== "" && Number.isFinite(Number(rawDistance))
      ? Number(rawDistance)
      : null;

    const osMatches = Array.isArray(rawHost.osMatches)
      ? rawHost.osMatches.map(match => ({
        name: String(match.name || "").trim(),
        accuracy: Number(match.accuracy) || 0,
        classes: Array.isArray(match.classes)
          ? match.classes.map(cls => ({
            type: String(cls.type || "").trim(),
            vendor: String(cls.vendor || "").trim(),
            osfamily: String(cls.osfamily || "").trim(),
            osgen: String(cls.osgen || "").trim(),
            accuracy: String(cls.accuracy || "").trim(),
            cpes: Array.isArray(cls.cpes)
              ? [...new Set(cls.cpes.map(c => String(c || "").trim()).filter(Boolean))]
              : []
          }))
          : []
      })).filter(match => match.name)
      : [];

    const maxOsAccuracy = osMatches.reduce((max, item) => Math.max(max, item.accuracy), -1);
    const topOsMatches = maxOsAccuracy >= 0
      ? osMatches.filter(item => item.accuracy === maxOsAccuracy)
      : [];
    const osName = topOsMatches.length > 0 ? topOsMatches[0].name : "";

    const hostscripts = Array.isArray(rawHost.hostscripts)
      ? rawHost.hostscripts
        .map(script => ({
          id: String(script.id || "").trim(),
          output: String(script.output || ""),
          diff: script.diff || null
        }))
        .filter(script => script.id)
      : [];

    const ports = Array.isArray(rawHost.ports)
      ? rawHost.ports.map(rawPort => normalizePort(rawPort, address, hostname, minServiceConf))
      : [];

    attachHostScriptsToPorts(ports, hostscripts);

    const diff = utils.parseHostDiff(hostscripts, ports);
    const isRemediatedHost = Boolean(diff && diff.status === "improved") || (!isUp && Boolean(diff));

    const openPorts = ports.filter(port => port.isOpen);
    const openTcpCount = openPorts.filter(port => port.protocol === "tcp").length;

    return {
      state,
      isUp,
      isRemediatedHost,
      diff,
      address,
      addresses: allAddresses,
      secondaryAddresses,
      addressSortKey: utils.normalizeIpSortKey(address),
      mac,
      vendor,
      hostnames,
      hostname,
      matrixLabel: buildMatrixHostLabel(address, hostname),
      osName,
      osMatches,
      topOsMatches,
      uptimeSeconds: Number.isFinite(uptimeSeconds) ? uptimeSeconds : null,
      rawUptimeSeconds: rawUptimeSec,
      uptimeLastboot,
      hasUptimeEstimate,
      distance,
      hostscripts,
      ports,
      openPorts,
      openTcpCount
    };
  }

  function buildScanModel(rawData, options = {}) {
    const minServiceConf = Number.isFinite(Number(options.minServiceConf))
      ? Number(options.minServiceConf)
      : CONFIG.MIN_SERVICE_CONF;
    const rawMeta = (rawData && rawData.meta) || {};
    const meta = {
      args: String(rawMeta.args || ""),
      version: String(rawMeta.version || ""),
      start: String(rawMeta.start || ""),
      startstr: String(rawMeta.startstr || ""),
      finishedTime: String(rawMeta.finishedTime || ""),
      finishedStr: String(rawMeta.finishedStr || ""),
      durationText: utils.formatDuration(rawMeta.start, rawMeta.finishedTime),
      runstatsTotal: Number(rawMeta.runstatsTotal) || 0
    };

    const rawHosts = Array.isArray(rawData && rawData.hosts) ? rawData.hosts : [];
    const mergedRawHosts = mergeRawHosts(rawHosts);
    let hosts = mergedRawHosts.map(rawHost => normalizeHost(rawHost, minServiceConf));

    if (hosts.length === 0 && meta.runstatsTotal === 1) {
      const target = extractScanTargetFromArgs(meta.args);
      hosts = [normalizeHost({ state: "down", address: target }, minServiceConf)];
    }

    const hostsByAddress = new Map();
    hosts.forEach(host => {
      if (host.address) {
        hostsByAddress.set(host.address, host);
      }
    });

    const upHosts = hosts.filter(host => host.isUp);
    const downHosts = hosts.filter(host => !host.isUp);
    const allOpenPorts = hosts.flatMap(host => host.openPorts);
    const allUdpOpenFilteredPorts = hosts.flatMap(host => host.ports.filter(p => p.isUdpOpenFiltered));

    const diffMeta = utils.detectRunDiffMeta(meta.args, hosts);

    const scanModel = {
      meta,
      diff: diffMeta,
      hosts,
      hostsByAddress,
      upHosts,
      downHosts,
      allOpenPorts,
      allUdpOpenFilteredPorts,
      hasRecordedHosts: rawHosts.length > 0
    };
    scanModel.targetLabel = deriveReportTargetLabel(scanModel);
    return scanModel;
  }

  function computeScopedAnalytics(model, selectedAddresses, options = {}) {
    const {
      includeUdpOpenFiltered = false,
      includeDownHosts = false
    } = options;

    const isDiffReport = Boolean(model && model.diff && model.diff.isDiffReport);
    const overviewHosts = includeDownHosts
      ? model.hosts
      : (isDiffReport ? model.hosts.filter(host => host.isUp || Boolean(host.diff)) : model.upHosts);
    const useScopeFilter = selectedAddresses instanceof Set && overviewHosts.length > 0;
    const isInScope = address => !useScopeFilter || selectedAddresses.has(address);

    const scopedHosts = overviewHosts.filter(host => isInScope(host.address));
    const scopedUpHosts = scopedHosts.filter(host => host.isUp);
    const scopedDownCount = includeDownHosts
      ? (scopedHosts.length - scopedUpHosts.length)
      : model.downHosts.length;

    const getEffectiveOpenPorts = host => host.ports.filter(
      p => isPortEffectivelyOpen(p, includeUdpOpenFiltered) || (isDiffReport && p.isDiffPort)
    );
    const scopedOpenPorts = scopedHosts.flatMap(getEffectiveOpenPorts);

    let diffHostsAdded = 0;
    let diffHostsImproved = 0;
    let diffHostsChanged = 0;
    let diffPortsAdded = 0;
    let diffPortsImproved = 0;
    let diffPortsChanged = 0;
    if (isDiffReport) {
      scopedHosts.forEach(host => {
        if (!host.diff) return;
        if (host.diff.status === "added") diffHostsAdded += 1;
        else if (host.diff.status === "improved") diffHostsImproved += 1;
        else if (host.diff.status === "changed") diffHostsChanged += 1;
      });
      scopedOpenPorts.forEach(port => {
        if (!port.diff) return;
        if (port.diff.status === "added") diffPortsAdded += 1;
        else if (port.diff.status === "improved") diffPortsImproved += 1;
        else if (port.diff.status === "changed") diffPortsChanged += 1;
      });
    }

    // 1. Open services unique host count per (displayService, portid, protocol)
    const servicePortHostSets = new Map();
    scopedOpenPorts.forEach(port => {
      const key = `${port.service.displayName.toLowerCase()}|${port.portid}|${port.protocol}`;
      if (!servicePortHostSets.has(key)) {
        servicePortHostSets.set(key, new Set());
      }
      servicePortHostSets.get(key).add(port.address);
    });
    const servicePortHostCounts = new Map();
    servicePortHostSets.forEach((hostSet, key) => {
      servicePortHostCounts.set(key, hostSet.size);
    });

    // 2. Summary metrics (Unique services, Rare services, Subnet Entropy) & Host Rarity
    const uniqueServiceKeys = new Set();
    const rareServiceKeys = new Set();
    const entropyServiceFrequency = new Map();
    const hostUniquenessServices = new Map();
    const uniquenessServiceFreq = new Map();

    scopedHosts.forEach(host => {
      const hostEntropyServices = new Set();
      const hostRarityServices = new Map();

      getEffectiveOpenPorts(host).forEach(port => {
        const canonical = port.service.canonicalKey;
        const countKey = `${port.service.displayName.toLowerCase()}|${port.portid}|${port.protocol}`;
        if (canonical) {
          uniqueServiceKeys.add(canonical);
          if ((servicePortHostCounts.get(countKey) || 0) === 1) {
            rareServiceKeys.add(countKey);
          }
        }

        if (port.service.uniquenessKey) {
          hostEntropyServices.add(port.service.uniquenessKey);
          if (!hostRarityServices.has(port.service.uniquenessKey)) {
            hostRarityServices.set(port.service.uniquenessKey, {
              key: port.service.uniquenessKey,
              label: port.service.uniquenessLabel
            });
          }
        }
      });

      hostEntropyServices.forEach(key => {
        entropyServiceFrequency.set(key, (entropyServiceFrequency.get(key) || 0) + 1);
      });

      if (host.isUp) {
        hostUniquenessServices.set(host.address, hostRarityServices);
        hostRarityServices.forEach((_, key) => {
          uniquenessServiceFreq.set(key, (uniquenessServiceFreq.get(key) || 0) + 1);
        });
      }
    });

    const totalEntropyObs = Array.from(entropyServiceFrequency.values()).reduce((sum, count) => sum + count, 0);
    const entropy = totalEntropyObs > 0
      ? Array.from(entropyServiceFrequency.values()).reduce((sum, count) => {
        const p = count / totalEntropyObs;
        return p > 0 ? sum - (p * Math.log2(p)) : sum;
      }, 0)
      : null;

    // Host Rarity (IDF weighted across in-scope up hosts)
    const totalUpHosts = scopedUpHosts.length;
    const hostRawScores = new Map();
    let maxRawScore = 0;

    scopedUpHosts.forEach(host => {
      const services = hostUniquenessServices.get(host.address) || new Map();
      const contributors = [];
      let rawScore = 0;

      services.forEach(entry => {
        const freq = uniquenessServiceFreq.get(entry.key) || 0;
        if (!freq || totalUpHosts <= 1) {
          return;
        }
        const weight = Math.log2(totalUpHosts / freq);
        if (!Number.isFinite(weight) || weight <= 0) {
          return;
        }
        rawScore += weight;
        contributors.push({ label: entry.label, weight });
      });

      contributors.sort((a, b) => (b.weight - a.weight) || utils.compareNatural(a.label, b.label));
      hostRawScores.set(host.address, {
        rawScore,
        contributors: contributors.slice(0, 3).map(item => `${item.label} (${item.weight.toFixed(2)})`),
        hasQualifyingServices: services.size > 0
      });
      maxRawScore = Math.max(maxRawScore, rawScore);
    });

    const hostRarity = new Map();
    hostRawScores.forEach((details, address) => {
      hostRarity.set(address, {
        ...details,
        score: maxRawScore > 0 ? (details.rawScore / maxRawScore) * 100 : 0
      });
    });

    // 3. Service Distribution
    const distCounts = new Map();
    const distHosts = new Map();
    scopedOpenPorts.forEach(port => {
      const key = port.service.distributionKey;
      distCounts.set(key, (distCounts.get(key) || 0) + 1);
      if (!distHosts.has(key)) {
        distHosts.set(key, new Set());
      }
      distHosts.get(key).add(port.address);
    });
    const sortedDistribution = Array.from(distCounts.entries()).sort(
      (a, b) => (b[1] - a[1]) || utils.compareNatural(a[0], b[0])
    );

    // 4. OS Distribution
    const osMap = new Map();
    scopedHosts.forEach(host => {
      const os = host.osName || "N/A";
      const hostLabel = host.address && host.hostname
        ? `${host.address} (${host.hostname})`
        : (host.address || host.hostname || "N/A");
      const current = osMap.get(os) || { os, family: utils.classifyOperatingSystemFamily(os), hosts: 0, hostDetails: [] };
      current.hosts += 1;
      current.hostDetails.push(hostLabel);
      osMap.set(os, current);
    });
    const osEntries = Array.from(osMap.values()).sort(
      (a, b) => (b.hosts - a.hosts) || utils.compareNatural(a.os, b.os)
    );

    // 5. Matrix / Heatmap / Open Ports Per Host / Sankey (keyed by portLabel to prevent TCP/UDP collision!)
    const matrixHostLabels = [];
    const portLabelsSet = new Set();
    const servicesSet = new Set();
    const openServices = Object.create(null);
    const serviceGraphCounts = new Map();
    const hostServiceLabels = new Map();
    const hostOpenPortCounts = [];

    scopedHosts.forEach(host => {
      if (!host.matrixLabel) {
        return;
      }
      const label = host.matrixLabel;
      matrixHostLabels.push(label);
      openServices[label] = Object.create(null);
      const seenGraphLabels = new Set();
      let tcpCount = 0;
      let udpCount = 0;

      getEffectiveOpenPorts(host).forEach(port => {
        if (!port.portLabel) {
          return;
        }
        openServices[label][port.portLabel] = port.service.canonicalKey;
        portLabelsSet.add(port.portLabel);
        servicesSet.add(port.service.canonicalKey);

        if (port.protocol === "tcp") tcpCount += 1;
        if (port.protocol === "udp") udpCount += 1;

        if (port.service.graphLabel && !seenGraphLabels.has(port.service.graphLabel)) {
          seenGraphLabels.add(port.service.graphLabel);
          serviceGraphCounts.set(port.service.graphLabel, (serviceGraphCounts.get(port.service.graphLabel) || 0) + 1);
        }
      });

      hostServiceLabels.set(label, seenGraphLabels);
      const rarityDetails = hostRarity.get(host.address) || null;
      hostOpenPortCounts.push({
        host: label,
        address: host.address,
        tcp: tcpCount,
        udp: udpCount,
        total: tcpCount + udpCount,
        uniqueness: rarityDetails && Number.isFinite(rarityDetails.score) ? rarityDetails.score : 0,
        uniquenessContributors: rarityDetails ? rarityDetails.contributors : []
      });
    });

    hostOpenPortCounts.sort((a, b) => (b.total - a.total) || utils.compareNatural(a.host, b.host));

    // 6. Inventory grouping
    const inventoryMap = new Map();
    scopedOpenPorts.forEach(port => {
      const serviceName = port.service.displayName;
      if (!serviceName || !port.address) {
        return;
      }
      const variantLabel = buildVariantLabel(port.service.product, port.service.version);
      const productGroup = buildProductGroup(port.service.product);

      if (!inventoryMap.has(serviceName)) {
        inventoryMap.set(serviceName, {
          name: serviceName,
          isTls: port.service.isTls,
          hosts: new Map(),
          variants: new Map()
        });
      }
      const serviceRecord = inventoryMap.get(serviceName);
      serviceRecord.hosts.set(port.address, { address: port.address, hostname: port.hostname });

      if (!serviceRecord.variants.has(variantLabel)) {
        serviceRecord.variants.set(variantLabel, {
          label: variantLabel,
          productGroup,
          isUnknown: variantLabel === "Unknown product/version",
          anchorId: utils.buildServiceVariantAnchorId(serviceName, variantLabel),
          hosts: new Map()
        });
      }
      const variantRecord = serviceRecord.variants.get(variantLabel);
      if (!variantRecord.hosts.has(port.address)) {
        variantRecord.hosts.set(port.address, {
          address: port.address,
          hostname: port.hostname,
          displayLabel: buildHostLabel(port.hostname, port.address),
          ports: new Set(),
          cpes: new Set(),
          diffStatuses: new Set(),
          extraInfoRecords: new Map(),
          httpDetails: new Map(),
          vulners: new Map(),
          scripts: new Map()
        });
      }
      const hostRec = variantRecord.hosts.get(port.address);
      if (!hostRec.hostname && port.hostname) {
        hostRec.hostname = port.hostname;
        hostRec.displayLabel = buildHostLabel(port.hostname, port.address);
      }
      if (port.portLabel) {
        hostRec.ports.add(port.portLabel);
      }
      if (port.diff && port.diff.status) {
        hostRec.diffStatuses.add(port.diff.status);
        if (!serviceRecord.diffCounts) {
          serviceRecord.diffCounts = { added: 0, improved: 0, changed: 0 };
        }
        serviceRecord.diffCounts[port.diff.status] = (serviceRecord.diffCounts[port.diff.status] || 0) + 1;
      }
      if (port.service && Array.isArray(port.service.cpes)) {
        port.service.cpes.forEach(cpe => {
          if (cpe) {
            hostRec.cpes.add(cpe);
          }
        });
      }

      if (port.service.extrainfo) {
        const key = port.portLabel || `${serviceName}|${port.address}|extra`;
        if (!hostRec.extraInfoRecords.has(key)) {
          hostRec.extraInfoRecords.set(key, {
            portLabel: port.portLabel,
            value: port.service.extrainfo
          });
        }
      }

      if (port.http.hasDetails) {
        const key = port.portLabel || `${serviceName}|${port.address}`;
        if (!hostRec.httpDetails.has(key)) {
          hostRec.httpDetails.set(key, {
            portLabel: port.portLabel,
            ...port.http
          });
        }
      }

      if (port.vulners.length > 0) {
        const key = port.portLabel || `${serviceName}|${port.address}|vulners`;
        if (!hostRec.vulners.has(key)) {
          hostRec.vulners.set(key, {
            portLabel: port.portLabel,
            entries: port.vulners
          });
        }
      }

      port.detailScripts.forEach(script => {
        const key = `${script.portLabel}::${script.id}::${script.output}`;
        if (!hostRec.scripts.has(key)) {
          hostRec.scripts.set(key, script);
        }
      });
    });

    const serviceInventory = Array.from(inventoryMap.values())
      .sort((a, b) => (b.hosts.size - a.hosts.size) || utils.compareNatural(a.name, b.name))
      .map(serviceRec => {
        const variants = Array.from(serviceRec.variants.values())
          .sort((a, b) => {
            if (a.isUnknown !== b.isUnknown) {
              return a.isUnknown ? 1 : -1;
            }
            return utils.compareNatural(a.productGroup, b.productGroup) || utils.compareNatural(a.label, b.label);
          })
          .map(variantRec => {
            const hosts = Array.from(variantRec.hosts.values())
              .sort((a, b) => utils.compareNatural(a.displayLabel, b.displayLabel))
              .map(hostRec => ({
                address: hostRec.address,
                hostname: hostRec.hostname,
                displayLabel: hostRec.displayLabel,
                ports: Array.from(hostRec.ports).sort(utils.comparePortLabels),
                cpes: Array.from(hostRec.cpes).sort(utils.compareNatural),
                diffStatuses: Array.from(hostRec.diffStatuses || []),
                extraInfoRecords: Array.from(hostRec.extraInfoRecords.values()).sort(
                  (a, b) => utils.comparePortLabels(a.portLabel, b.portLabel) || utils.compareNatural(a.value, b.value)
                ),
                httpDetails: Array.from(hostRec.httpDetails.values()).sort(
                  (a, b) => utils.comparePortLabels(a.portLabel, b.portLabel)
                ),
                vulnersRecords: Array.from(hostRec.vulners.values()).sort(
                  (a, b) => utils.comparePortLabels(a.portLabel, b.portLabel)
                ),
                scripts: Array.from(hostRec.scripts.values()).sort(
                  (a, b) =>
                    utils.comparePortLabels(a.portLabel, b.portLabel) ||
                    utils.compareNatural(a.id, b.id) ||
                    utils.compareNatural(a.output, b.output)
                )
              }));

            return {
              label: variantRec.label,
              productGroup: variantRec.productGroup,
              isUnknown: variantRec.isUnknown,
              anchorId: variantRec.anchorId,
              hostCount: hosts.length,
              hosts
            };
          });

        return {
          name: serviceRec.name,
          isTls: serviceRec.isTls,
          hostCount: serviceRec.hosts.size,
          diffCounts: serviceRec.diffCounts || { added: 0, improved: 0, changed: 0 },
          variants
        };
      });

    return {
      options: {
        includeUdpOpenFiltered,
        includeDownHosts
      },
      overviewHosts,
      scopedHosts,
      scopedUpHosts,
      scopedOpenPorts,
      servicePortHostCounts,
      hostRarity,
      summary: {
        openPorts: isDiffReport
          ? scopedOpenPorts.filter(p => isPortEffectivelyOpen(p, includeUdpOpenFiltered)).length
          : scopedOpenPorts.length,
        uniqueServices: uniqueServiceKeys.size,
        rareServices: rareServiceKeys.size,
        entropy,
        totalHosts: scopedUpHosts.length + scopedDownCount,
        upCount: scopedUpHosts.length,
        downCount: scopedDownCount
      },
      diff: {
        isDiffReport,
        tool: (model && model.diff && model.diff.tool) || "",
        mode: (model && model.diff && model.diff.mode) || "",
        hostsAdded: diffHostsAdded,
        hostsImproved: diffHostsImproved,
        hostsChanged: diffHostsChanged,
        portsAdded: diffPortsAdded,
        portsImproved: diffPortsImproved,
        portsChanged: diffPortsChanged,
        totalHosts: diffHostsAdded + diffHostsImproved + diffHostsChanged,
        totalPorts: diffPortsAdded + diffPortsImproved + diffPortsChanged
      },
      serviceDistribution: {
        sorted: sortedDistribution,
        hostMap: distHosts
      },
      osDistribution: {
        entries: osEntries
      },
      matrix: {
        hosts: matrixHostLabels,
        ports: Array.from(portLabelsSet).sort(utils.comparePortLabels),
        services: Array.from(servicesSet).sort(utils.compareNatural),
        openServices,
        hostOpenPortCounts,
        serviceGraphCounts,
        hostServiceLabels
      },
      serviceInventory
    };
  }

  NmapView.model = {
    extractHeaderValue,
    extractPoweredByValue,
    extractStackHintLine,
    normalizePoweredByStack,
    extractHttpInfo,
    parseVulnersEntries,
    formatScriptOutput,
    isCertSelfSigned,
    resolveService,
    isSignificantServiceDisplay,
    buildVariantLabel,
    buildProductGroup,
    buildHostLabel,
    isPortEffectivelyOpen,
    matchHostScriptToPort,
    attachHostScriptsToPorts,
    formatDetailsExportText,
    deriveReportTargetLabel,
    mergeRawHosts,
    buildScanModel,
    computeScopedAnalytics
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
