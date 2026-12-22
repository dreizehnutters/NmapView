#!/usr/bin/env node

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

function loadNmapViewCore() {
  const sandbox = {
    globalThis: null,
    console,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    RegExp,
    JSON,
    Uint8Array,
    Uint32Array,
    DataView,
    TextEncoder,
    Blob,
    Response,
    DecompressionStream,
    CompressionStream,
    atob,
    btoa
  };
  sandbox.globalThis = sandbox;
  const context = vm.createContext(sandbox);

  for (const relPath of [
    "xsl/assets/config.js",
    "xsl/assets/utils.js",
    "xsl/assets/model.js",
    "xsl/assets/table-engine.js",
    "xsl/assets/triage.js",
    "xsl/assets/ui-shared.js",
    "xsl/assets/charts.js",
    "xsl/assets/render-sections.js"
  ]) {
    const absPath = path.join(ROOT_DIR, relPath);
    const code = fs.readFileSync(absPath, "utf8");
    vm.runInContext(code, context, { filename: absPath });
  }

  return context.NmapView;
}

function buildAndTransform(xmlPath) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nmapview-test-"));
  try {
    const builtXsl = path.join(tmpDir, "built.xsl");
    const reportHtml = path.join(tmpDir, "report.html");
    execFileSync("python3", [path.join(ROOT_DIR, "tools/build_xsl.py"), path.join(ROOT_DIR, "xsl/main.xsl"), builtXsl], {
      cwd: ROOT_DIR,
      stdio: "pipe"
    });
    execFileSync("xsltproc", ["-o", reportHtml, builtXsl, xmlPath], {
      cwd: ROOT_DIR,
      stdio: "pipe"
    });
    return fs.readFileSync(reportHtml, "utf8");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function extractEmbeddedJson(html) {
  const match = html.match(/<script\s+id="nmapData"\s+type="application\/json">([\s\S]*?)<\/script>/i);
  assert.ok(match, "Expected embedded #nmapData JSON script tag in generated HTML");
  return JSON.parse(match[1]);
}

test("all JS assets have valid syntax", () => {
  const assetsDir = path.join(ROOT_DIR, "xsl/assets");
  const jsFiles = fs.readdirSync(assetsDir).filter(file => file.endsWith(".js")).sort();
  assert.ok(jsFiles.length >= 8, "Expected modular JS assets including triage.js in xsl/assets/");
  for (const file of jsFiles) {
    execFileSync(process.execPath, ["--check", path.join(assetsDir, file)], { stdio: "pipe" });
  }
});

test("CONFIG.MIN_SERVICE_CONF harmonizes service resolution, Rarity, Entropy, and Matrix", () => {
  const { CONFIG, model } = loadNmapViewCore();
  assert.equal(CONFIG.APP_VERSION, "v4.0");
  assert.equal(CONFIG.MIN_SERVICE_CONF, 5);

  const lowConf = model.resolveService({ name: "http", conf: "5", tunnel: "" }, [], "tcp", "80");
  assert.equal(lowConf.isReliable, false);
  assert.equal(lowConf.displayName, "unknown");
  assert.equal(lowConf.uniquenessKey, "");
  assert.equal(lowConf.canonicalKey, "tcp:unknown");

  // Recomputing with custom confidence threshold updates service reliability
  const customThresholdScan = model.buildScanModel(
    {
      meta: {},
      hosts: [
        {
          state: "up",
          address: "10.0.0.9",
          ports: [
            { portid: "80", protocol: "tcp", state: "open", service: { name: "http", conf: "4" }, scripts: [] }
          ]
        }
      ]
    },
    { minServiceConf: 3 }
  );
  assert.equal(customThresholdScan.allOpenPorts[0].service.displayName, "http");
  assert.equal(customThresholdScan.allOpenPorts[0].service.isReliable, true);

  const lowConfTls = model.resolveService({ name: "https", conf: "3", tunnel: "ssl" }, [], "tcp", "443");
  assert.equal(lowConfTls.isReliable, false);
  assert.equal(lowConfTls.isTls, true);
  assert.equal(lowConfTls.displayName, "ssl/unknown");
  assert.equal(lowConfTls.uniquenessKey, "");

  const certOnlyTls = model.resolveService(
    { name: "http", conf: "10", tunnel: "" },
    [{ id: "ssl-cert", output: "Subject: CN=example" }],
    "tcp",
    "8443"
  );
  assert.equal(certOnlyTls.isReliable, true);
  assert.equal(certOnlyTls.isTls, true);
  assert.equal(certOnlyTls.displayName, "ssl/http");
  assert.equal(certOnlyTls.uniquenessKey, "tcp:https");
  assert.equal(certOnlyTls.graphLabel, "ssl/http 8443/tcp");
  assert.equal(certOnlyTls.distributionKey, "ssl/http (tcp/8443)");
});

test("95th percentile uncommon port threshold marks rarest 5%, not bottom 95%", () => {
  const { charts } = loadNmapViewCore();
  const portCounts = {
    "80/tcp": 50,
    "443/tcp": 48,
    "22/tcp": 45,
    "445/tcp": 30,
    "3389/tcp": 20,
    "8080/tcp": 15,
    "5432/tcp": 10,
    "6379/tcp": 5,
    "9200/tcp": 2,
    "31337/tcp": 1
  };
  const { threshold, hasSpread } = charts.computeUncommonPortThreshold(portCounts, 0.95);
  assert.equal(hasSpread, true);
  assert.equal(threshold, 1);
  assert.equal(portCounts["31337/tcp"] <= threshold, true);
  assert.equal(portCounts["80/tcp"] <= threshold, false);
  assert.equal(portCounts["445/tcp"] <= threshold, false);

  // Uniform counts should not falsely highlight every port
  const uniform = charts.computeUncommonPortThreshold({ "80/tcp": 1, "443/tcp": 1 }, 0.95);
  assert.equal(uniform.hasSpread, false);
});

test("TCP and UDP on identical port number coexist in Matrix & Heatmap without collision", () => {
  const { model } = loadNmapViewCore();
  const scan = model.buildScanModel({
    meta: {},
    hosts: [
      {
        state: "up",
        address: "10.0.0.10",
        ports: [
          { portid: "53", protocol: "tcp", state: "open", service: { name: "domain", conf: "10" }, scripts: [] },
          { portid: "53", protocol: "udp", state: "open", service: { name: "domain", conf: "10" }, scripts: [] }
        ]
      }
    ]
  });
  const analytics = model.computeScopedAnalytics(scan, null);
  assert.deepEqual(analytics.matrix.ports, ["53/tcp", "53/udp"]);
  assert.equal(analytics.matrix.openServices["10.0.0.10"]["53/tcp"], "tcp:domain");
  assert.equal(analytics.matrix.openServices["10.0.0.10"]["53/udp"], "udp:domain");
});

test("Summary rareServices harmonizes with Services Count and Single-Host Services", () => {
  const { model } = loadNmapViewCore();
  const scan = model.buildScanModel({
    meta: {},
    hosts: [
      {
        state: "up",
        address: "10.0.0.1",
        ports: [
          { portid: "8080", protocol: "tcp", state: "open", service: { name: "http", conf: "10" }, scripts: [] },
          { portid: "8081", protocol: "tcp", state: "open", service: { name: "http", conf: "10" }, scripts: [] }
        ]
      },
      {
        state: "up",
        address: "10.0.0.2",
        ports: [
          { portid: "8080", protocol: "tcp", state: "open", service: { name: "socks", conf: "10" }, scripts: [] }
        ]
      }
    ]
  });
  const analytics = model.computeScopedAnalytics(scan, null);
  assert.equal(analytics.servicePortHostCounts.get("http|8080|tcp"), 1);
  assert.equal(analytics.servicePortHostCounts.get("http|8081|tcp"), 1);
  assert.equal(analytics.servicePortHostCounts.get("socks|8080|tcp"), 1);
  assert.equal(analytics.summary.rareServices, 3);
  const singleHostDistCount = analytics.serviceDistribution.sorted.filter(([, count]) => count === 1).length;
  assert.equal(analytics.summary.rareServices, singleHostDistCount);
});

test("hostscripts attach to matching open ports (SMB -> 445) and aggregate into Inventory", () => {
  const { model } = loadNmapViewCore();
  const scan = model.buildScanModel({
    meta: {},
    hosts: [
      {
        state: "up",
        address: "10.0.0.5",
        hostscripts: [
          { id: "smb-os-discovery", output: "OS: Windows Server 2019" },
          { id: "smb2-security-mode", output: "Message signing enabled but not required" },
          { id: "clock-skew", output: "0s" }
        ],
        ports: [
          { portid: "445", protocol: "tcp", state: "open", service: { name: "microsoft-ds", conf: "10", product: "Windows SMB" }, scripts: [] },
          { portid: "22", protocol: "tcp", state: "open", service: { name: "ssh", conf: "10" }, scripts: [] }
        ]
      }
    ]
  });

  const smbPort = scan.hosts[0].ports.find(p => p.portid === "445");
  const sshPort = scan.hosts[0].ports.find(p => p.portid === "22");
  assert.equal(smbPort.detailScripts.length, 2);
  assert.equal(smbPort.detailScripts[0].isHostScript, true);
  assert.deepEqual(smbPort.detailScripts.map(s => s.id), ["smb-os-discovery", "smb2-security-mode"]);
  assert.equal(sshPort.detailScripts.length, 0);

  // Verify aggregation into Inventory
  const analytics = model.computeScopedAnalytics(scan, null);
  const smbService = analytics.serviceInventory.find(s => s.name === "microsoft-ds");
  assert.ok(smbService, "Expected microsoft-ds in Inventory");
  const smbHostScripts = smbService.variants[0].hosts[0].scripts;
  assert.deepEqual(smbHostScripts.map(s => s.id), ["smb-os-discovery", "smb2-security-mode"]);
});

test("duplicate host entries merge by IP, preserving dual-stack IPs, multi-CPEs, and ports", () => {
  const { model } = loadNmapViewCore();
  const scan = model.buildScanModel({
    meta: {},
    hosts: [
      {
        state: "up",
        address: "10.0.0.7",
        addresses: ["10.0.0.7", "fd00::7"],
        hostnames: [{ name: "srv.local", type: "PTR" }],
        ports: [
          {
            portid: "80",
            protocol: "tcp",
            state: "open",
            service: { name: "http", conf: "10", cpes: ["cpe:/a:nginx:nginx:1.24", "cpe:/o:linux:linux_kernel"] },
            scripts: []
          }
        ],
        hostscripts: [{ id: "smb-os-discovery", output: "Windows" }]
      },
      {
        state: "down",
        address: "10.0.0.7",
        addresses: ["10.0.0.7"],
        ports: [
          { portid: "161", protocol: "udp", state: "open|filtered", service: { name: "snmp", conf: "10" }, scripts: [] }
        ]
      }
    ]
  });

  assert.equal(scan.hosts.length, 1);
  const host = scan.hosts[0];
  assert.equal(host.state, "up");
  assert.deepEqual([...host.addresses], ["10.0.0.7", "fd00::7"]);
  assert.deepEqual([...host.secondaryAddresses], ["fd00::7"]);
  assert.equal(host.ports.length, 2);
  assert.deepEqual([...host.ports[0].service.cpes], ["cpe:/a:nginx:nginx:1.24", "cpe:/o:linux:linux_kernel"]);

  // UDP open|filtered excluded by default, included when option enabled
  const defaultAnalytics = model.computeScopedAnalytics(scan, null, { includeUdpOpenFiltered: false });
  assert.equal(defaultAnalytics.summary.openPorts, 1);

  const withUdpAnalytics = model.computeScopedAnalytics(scan, null, { includeUdpOpenFiltered: true });
  assert.equal(withUdpAnalytics.summary.openPorts, 2);
});

test("down hosts are excluded from overview by default but retain Summary up/down counts", () => {
  const { model } = loadNmapViewCore();
  const scan = model.buildScanModel({
    meta: {},
    hosts: [
      { state: "up", address: "10.0.0.1", ports: [] },
      { state: "down", address: "10.0.0.2", ports: [] },
      { state: "down", address: "10.0.0.3", ports: [] }
    ]
  });

  const defaultAnalytics = model.computeScopedAnalytics(scan, null, { includeDownHosts: false });
  assert.equal(defaultAnalytics.overviewHosts.length, 1);
  assert.equal(defaultAnalytics.summary.upCount, 1);
  assert.equal(defaultAnalytics.summary.downCount, 2);
  assert.equal(defaultAnalytics.summary.totalHosts, 3);

  const withDownAnalytics = model.computeScopedAnalytics(scan, null, { includeDownHosts: true });
  assert.equal(withDownAnalytics.overviewHosts.length, 3);
  assert.equal(withDownAnalytics.summary.downCount, 2);
});

test("clean Details export formatter and Triage export serializers produce structured output", () => {
  const { model, triage } = loadNmapViewCore();

  const exportText = model.formatDetailsExportText({
    httpDetails: [{ title: "Dashboard", server: "nginx/1.25", location: "", stack: "PHP 8.2", poweredBy: "" }],
    vulnersRecords: [{ entries: [{ id: "CVE-2024-9999", scoreText: "9.8" }] }],
    scripts: [{ id: "smb-os-discovery", isHostScript: true, selfSigned: false }]
  });
  assert.equal(
    exportText,
    "HTTP: Title=Dashboard | Server=nginx/1.25 | Stack=PHP 8.2; Vulners: 1 finding (top CVSS 9.8: CVE-2024-9999); Scripts: smb-os-discovery"
  );

  const entries = new Map([
    ["host:10.0.0.1", { type: "host", label: "10.0.0.1 (dc01)", status: "flagged", note: "SMB signing disabled" }],
    ["service:10.0.0.1:445/tcp", { type: "service", label: "10.0.0.1 445/tcp (microsoft-ds)", status: "interesting", note: "" }]
  ]);
  const md = triage.formatTriageMarkdown(entries, { args: "nmap -sV 10.0.0.1" });
  assert.ok(md.includes("## Flagged (1)"));
  assert.ok(md.includes("SMB signing disabled"));
  assert.ok(md.includes("## Interesting (1)"));

  const parsedJson = JSON.parse(triage.formatTriageJson(entries, { args: "nmap -sV 10.0.0.1" }));
  assert.equal(parsedJson.items.length, 2);
});

test("HTTP header, stack, Vulners, SSH hostkey, IPv6, and cert helpers work accurately", () => {
  const { model, utils } = loadNmapViewCore();

  const httpInfo = model.extractHttpInfo([
    { id: "http-title", output: "Fallback", httpTitle: "Admin Panel", redirectUrl: "https://app.local/login" },
    { id: "http-server-header", output: "nginx/1.25.3", serverHeader: "nginx/1.25.3" },
    { id: "http-headers", output: "  X-Powered-By: PHP/8.2.12\n  Server: nginx\n" },
    { id: "fingerprint-strings", output: "", getRequest: "HTTP/1.1 200 OK\nX-Powered-By: ASP.NET Core" }
  ]);
  assert.equal(httpInfo.title, "Admin Panel");
  assert.equal(httpInfo.location, "https://app.local/login");
  assert.equal(httpInfo.server, "nginx/1.25.3");
  assert.equal(httpInfo.poweredBy, "PHP/8.2.12");
  assert.equal(httpInfo.stack, "PHP 8.2.12, ASP.NET Core");

  const vulners = model.parseVulnersEntries(
    "  CVE-2024-0001\t5.0\thttps://vulners.com/cve/CVE-2024-0001\n" +
    "  CVE-2024-9999\t9.8\thttps://vulners.com/cve/CVE-2024-9999\n" +
    "  INVALID\t7.0\thttps://example.com/not-vulners\n"
  );
  assert.equal(vulners.length, 2);
  assert.equal(vulners[0].id, "CVE-2024-9999");

  assert.equal(utils.normalizeIpSortKey("10.0.1.2"), "4-010.000.001.002");
  assert.equal(utils.normalizeIpSortKey("fe80::1%eth0"), "6-fe80:0000:0000:0000:0000:0000:0000:0001");

  const now = Date.UTC(2026, 5, 1, 0, 0, 0);
  assert.equal(utils.evaluateCertificateStatus("2020-01-01T00:00:00", "2025-01-01T00:00:00", now).statusClass, "is-expired");
  assert.equal(utils.evaluateCertificateStatus("2025-01-01T00:00:00", "2026-06-15T00:00:00", now).statusClass, "is-expiring");
  assert.equal(utils.evaluateCertificateStatus("2020-01-01T00:00:00", "2035-01-01T00:00:00", now).statusClass, "is-long-lived");
  assert.equal(utils.evaluateCertificateStatus("2025-01-01T00:00:00", "2027-01-01T00:00:00", now).statusClass, "is-valid");
});

test("xsltproc integration serializes hostscripts, dual-stack addresses, and special chars safely", () => {
  const { model } = loadNmapViewCore();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nmapview-full-"));
  const longOutput = Array.from({ length: 200 }, (_, i) => `line ${i}\t"quoted"\\path\t</script><!--`).join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<nmaprun scanner="nmap" args="nmap -sV 10.0.0.0/24" start="1000" startstr="start" version="7.98">
  <host>
    <status state="up"/>
    <address addr="10.0.0.1" addrtype="ipv4"/>
    <address addr="fd00::1" addrtype="ipv6"/>
    <hostnames><hostname name="dc01.local" type="PTR"/></hostnames>
    <ports>
      <port protocol="tcp" portid="445">
        <state state="open" reason="syn-ack"/>
        <service name="microsoft-ds" conf="10" product="Windows SMB">
          <cpe>cpe:/o:microsoft:windows</cpe>
          <cpe>cpe:/a:microsoft:smb</cpe>
        </service>
        <script id="custom-script" output="${longOutput
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;")
          .replace(/\n/g, "&#xa;")
          .replace(/\t/g, "&#x9;")}"/>
      </port>
    </ports>
    <hostscript>
      <script id="smb-os-discovery" output="OS: Windows Server 2022"/>
    </hostscript>
  </host>
  <host>
    <status state="down"/>
    <address addr="10.0.0.2" addrtype="ipv4"/>
  </host>
  <runstats><finished time="1065" timestr="end"/><hosts up="1" down="1" total="2"/></runstats>
</nmaprun>`;

  try {
    const xmlPath = path.join(tmpDir, "multi.xml");
    fs.writeFileSync(xmlPath, xml, "utf8");
    const html = buildAndTransform(xmlPath);
    const raw = extractEmbeddedJson(html);

    assert.equal(raw.hosts.length, 2);
    assert.deepEqual(raw.hosts[0].addresses, ["10.0.0.1", "fd00::1"]);
    assert.equal(raw.hosts[0].hostscripts.length, 1);
    assert.equal(raw.hosts[0].hostscripts[0].id, "smb-os-discovery");
    assert.equal(raw.hosts[0].ports[0].scripts[0].output, longOutput);

    const scanModel = model.buildScanModel(raw);
    const smbPort = scanModel.hosts[0].ports[0];
    assert.equal(smbPort.detailScripts.some(s => s.id === "smb-os-discovery" && s.isHostScript), true);
    assert.deepEqual([...smbPort.service.cpes], ["cpe:/o:microsoft:windows", "cpe:/a:microsoft:smb"]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("deriveReportTargetLabel extracts dynamic report titles from args, -iL, or host fallback", () => {
  const { model } = loadNmapViewCore();

  assert.equal(
    model.deriveReportTargetLabel({
      meta: { args: "nmap -sV -sC -p 80,443 -oX out.xml 10.10.0.0/24" },
      hosts: []
    }),
    "10.10.0.0/24"
  );

  assert.equal(
    model.deriveReportTargetLabel({
      meta: { args: "nmap -sS -T4 10.0.0.1 10.0.0.2" },
      hosts: []
    }),
    "10.0.0.1, 10.0.0.2"
  );

  assert.equal(
    model.deriveReportTargetLabel({
      meta: { args: "nmap -sS -T4 10.0.0.1 10.0.0.2 10.0.0.3 10.0.0.4" },
      hosts: []
    }),
    "10.0.0.1 (+3)"
  );

  assert.equal(
    model.deriveReportTargetLabel({
      meta: { args: "nmap -sV -iL /tmp/prod_targets.txt -oA scan_out" },
      hosts: []
    }),
    "prod_targets.txt"
  );

  assert.equal(
    model.deriveReportTargetLabel({
      meta: { args: "nmap -sV -iL/tmp/attached_targets.txt --exclude-ports 80,443 --script-timeout 15s --max-os-tries 2 --data-string hello -T 4" },
      hosts: []
    }),
    "attached_targets.txt"
  );

  assert.equal(
    model.deriveReportTargetLabel({
      meta: { args: "sudo /usr/bin/nmap -sS --exclude-ports 22 --script-timeout 10s 10.20.30.0/24" },
      hosts: []
    }),
    "10.20.30.0/24"
  );

  assert.equal(
    model.deriveReportTargetLabel({
      meta: { args: "" },
      hosts: [{ address: "192.168.1.50" }]
    }),
    "192.168.1.50"
  );

  assert.equal(
    model.deriveReportTargetLabel({
      meta: { args: "" },
      hosts: [{ address: "192.168.1.1" }, { address: "192.168.1.2" }, { address: "192.168.1.3" }]
    }),
    "192.168.1.1 (+2 hosts)"
  );
});

test("formatCopiedTableRows flattens multi-cell table rows into single-line TSV", () => {
  const { ui } = loadNmapViewCore();
  const formatted = ui.formatCopiedTableRows([
    ["up\n", "AA:BB:CC:DD:EE:FF", "  10.0.0.1  \n  +1  ", "web01.local", "3"],
    ["up", "N/A", "10.0.0.2", "db01.local\n\t", "1"]
  ]);
  assert.equal(
    formatted,
    "up\tAA:BB:CC:DD:EE:FF\t10.0.0.1 +1\tweb01.local\t3\nup\tN/A\t10.0.0.2\tdb01.local\t1"
  );
  assert.equal(ui.formatCopiedTableRows([]), "");
});

test("Host Scope filtering, synthetic down host, OS accuracy merge, and edge cases work accurately", () => {
  const { model, utils, triage, ui, charts } = loadNmapViewCore();

  // Quoted --flag="a b", -T 4, and -iL=
  assert.equal(
    model.deriveReportTargetLabel({
      meta: { args: 'nmap --script-args="foo bar" -T 4 -oX scan.xml 10.0.0.99' },
      hosts: []
    }),
    "10.0.0.99"
  );
  assert.equal(
    model.deriveReportTargetLabel({
      meta: { args: "nmap -sV -iL=/tmp/list.txt" },
      hosts: []
    }),
    "list.txt"
  );

  // Synthetic single down host when target is not the last CLI token
  const syntheticDown = model.buildScanModel({
    meta: { args: "nmap 10.0.0.99/32 -oX scan.xml", runstatsTotal: "1" },
    hosts: []
  });
  assert.equal(syntheticDown.hosts.length, 1);
  assert.equal(syntheticDown.hosts[0].address, "10.0.0.99");
  assert.equal(syntheticDown.hosts[0].state, "down");

  // Respect includeDownHosts: false even when all hosts are down
  const hiddenAllDown = model.computeScopedAnalytics(syntheticDown, null, { includeDownHosts: false });
  assert.equal(hiddenAllDown.overviewHosts.length, 0);
  const shownAllDown = model.computeScopedAnalytics(syntheticDown, null, { includeDownHosts: true });
  assert.equal(shownAllDown.overviewHosts.length, 1);

  // Duplicate host OS accuracy ordering + port state/reason/conf="0" merge
  const merged = model.buildScanModel({
    meta: {},
    hosts: [
      {
        state: "up",
        address: "10.0.0.1",
        osMatches: [{ name: "Linux 4.x", accuracy: "85" }],
        ports: [
          { portid: "80", protocol: "tcp", state: "closed", reason: "reset", service: { name: "http", conf: "0" }, scripts: [] }
        ]
      },
      {
        state: "up",
        address: "10.0.0.1",
        osMatches: [{ name: "Linux 6.x", accuracy: "98" }],
        ports: [
          { portid: "80", protocol: "tcp", state: "open", reason: "syn-ack", service: { name: "http", conf: "10" }, scripts: [] }
        ]
      },
      {
        state: "up",
        address: "10.0.0.2",
        ports: [
          { portid: "22", protocol: "tcp", state: "open", reason: "syn-ack", service: { name: "ssh", conf: "10" }, scripts: [] }
        ]
      }
    ]
  });
  assert.equal(merged.hosts[0].osName, "Linux 6.x");
  assert.equal(merged.hosts[0].ports[0].state, "open");
  assert.equal(merged.hosts[0].ports[0].reason, "syn-ack");

  // Non-null Host Scope filtering & empty scope
  const scopedOne = model.computeScopedAnalytics(merged, new Set(["10.0.0.2"]));
  assert.equal(scopedOne.scopedHosts.length, 1);
  assert.equal(scopedOne.summary.openPorts, 1);
  assert.equal(scopedOne.serviceInventory[0].name, "ssh");

  const scopedEmpty = model.computeScopedAnalytics(merged, new Set());
  assert.equal(scopedEmpty.scopedHosts.length, 0);
  assert.equal(scopedEmpty.summary.openPorts, 0);

  // Missing duration / uptime / IPv6 zone anchor / 8-char hex hash
  assert.equal(utils.formatDuration("", "1700000000"), "N/A");
  assert.equal(utils.formatDuration("1000", ""), "N/A");
  assert.equal(utils.formatUptime(null), "");
  assert.equal(utils.formatUptime(""), "");
  assert.equal(utils.hostAnchorId("fe80::1%eth0"), "onlinehosts-fe80-1-eth0");
  assert.match(triage.computeReportHash({ args: "nmap 10.0.0.1", start: "1" }, "T"), /^[0-9a-f]{8}$/);
  assert.equal(triage.nextTriageStatus(""), "interesting");
  assert.equal(triage.nextTriageStatus("flagged"), "");

  // Highlight regex preserves regex quantifiers while expanding glob wildcards
  const regex = ui.buildHighlightRegex("http*, http.*80, [a-z]*");
  assert.ok(regex.test("https-alt"));
  regex.lastIndex = 0;
  assert.ok(regex.test("http://example:80"));
  assert.ok(!regex.source.includes("..*"));

  // High-port nice axis step prevents tick/shape explosion
  assert.equal(charts.computeNiceAxisStep(10, 14), 1);
  assert.equal(charts.computeNiceAxisStep(1000, 14), 100);

  // Scroll-spy section resolution stays accurate across arbitrarily tall sections
  const navSections = [
    { hash: "#summary", top: -4200 },
    { hash: "#scannedhosts", top: -2100 },
    { hash: "#openservices", top: -350 },
    { hash: "#serviceinventory", top: 680 },
    { hash: "#onlinehosts", top: 1900 }
  ];
  assert.equal(ui.resolveActiveSectionByTops(navSections, 156).hash, "#openservices");
  assert.equal(ui.resolveActiveSectionByTops([
    { hash: "#summary", top: 60 },
    { hash: "#scannedhosts", top: 520 }
  ], 156).hash, "#summary");
});

test("evaluateSmbScriptFindings detects SMBv1 and missing SMB signing without false positives", () => {
  const { utils, model } = loadNmapViewCore();

  const smbv1 = utils.evaluateSmbScriptFindings(
    "smb-protocols",
    "\n  dialects:\n    NT LM 0.12 (SMBv1) [dangerous, but default]\n    2:0:2\n    3:1:1"
  );
  assert.equal(smbv1.length, 1);
  assert.equal(smbv1[0].text, "SMBv1");
  assert.equal(smbv1[0].statusClass, "is-expired");

  const smb2Only = utils.evaluateSmbScriptFindings(
    "smb-protocols",
    "\n  dialects:\n    2:0:2\n    2:1:0\n    3:1:1"
  );
  assert.equal(smb2Only.length, 0);

  const notRequired = utils.evaluateSmbScriptFindings(
    "smb2-security-mode",
    "\n  3:1:1:\n    Message signing enabled but not required"
  );
  assert.equal(notRequired.length, 1);
  assert.equal(notRequired[0].text, "No SMB signing");
  assert.equal(notRequired[0].statusClass, "is-expiring");

  const smb2Disabled = utils.evaluateSmbScriptFindings(
    "smb2-security-mode",
    "\n  2:0:2:\n    Message signing is disabled and not required!"
  );
  assert.equal(smb2Disabled.length, 1);
  assert.equal(smb2Disabled[0].text, "No SMB signing");

  const smb2Required = utils.evaluateSmbScriptFindings(
    "smb2-security-mode",
    "\n  3:1:1:\n    Message signing enabled and required"
  );
  assert.equal(smb2Required.length, 0);

  const smb1Disabled = utils.evaluateSmbScriptFindings(
    "smb-security-mode",
    "\n  challenge_response: supported\n  message_signing: disabled (dangerous, but default)"
  );
  assert.equal(smb1Disabled.length, 1);
  assert.equal(smb1Disabled[0].text, "No SMB signing");

  const smb1Supported = utils.evaluateSmbScriptFindings(
    "smb-security-mode",
    "\n  message_signing: supported"
  );
  assert.equal(smb1Supported.length, 1);
  assert.equal(smb1Supported[0].text, "No SMB signing");

  const smb1Required = utils.evaluateSmbScriptFindings(
    "smb-security-mode",
    "\n  message_signing: required"
  );
  assert.equal(smb1Required.length, 0);

  const exportText = model.formatDetailsExportText({
    scripts: [
      { id: "smb-protocols", output: "dialects:\n  NT LM 0.12 (SMBv1) [dangerous, but default]" },
      { id: "smb2-security-mode", output: "3:1:1:\n  Message signing enabled but not required" }
    ]
  });
  assert.equal(exportText, "Scripts: smb-protocols [SMBv1], smb2-security-mode [No SMB signing]");
});

test("xsltproc integration on repository fixture still passes end-to-end", () => {
  const { model } = loadNmapViewCore();
  const fixturePath = path.join(ROOT_DIR, "tools/fixtures/nmap-scan.xml");
  const html = buildAndTransform(fixturePath);
  const raw = extractEmbeddedJson(html);
  const scanModel = model.buildScanModel(raw);
  const analytics = model.computeScopedAnalytics(scanModel, null);

  assert.equal(analytics.summary.totalHosts, 1);
  assert.equal(analytics.summary.openPorts, 1);
  assert.equal(scanModel.allOpenPorts[0].service.displayName, "ssl/https-alt");
  assert.equal(scanModel.targetLabel, "127.0.1.11/32");
});

test("decodeEmbeddedScanPayload decodes plain JSON and gzip+base64 payloads via DecompressionStream", async () => {
  const { utils } = loadNmapViewCore();
  const sample = {
    meta: { args: "nmap -sV 10.0.0.0/24", version: "7.98" },
    hosts: [{ state: "up", address: "10.0.0.1", ports: [{ portid: "443", protocol: "tcp", state: "open" }] }]
  };

  const plainDecoded = await utils.decodeEmbeddedScanPayload(JSON.stringify(sample), "application/json");
  assert.equal(plainDecoded.hosts[0].address, "10.0.0.1");

  const emptyDecoded = await utils.decodeEmbeddedScanPayload("   ", "application/json");
  assert.deepEqual([...emptyDecoded.hosts], []);

  const compressedStream = new Blob([JSON.stringify(sample)]).stream().pipeThrough(new CompressionStream("gzip"));
  const compressedBytes = new Uint8Array(await new Response(compressedStream).arrayBuffer());
  const base64Payload = Buffer.from(compressedBytes).toString("base64");

  const gzipDecoded = await utils.decodeEmbeddedScanPayload(base64Payload, "application/gzip+base64");
  assert.equal(gzipDecoded.meta.args, sample.meta.args);
  assert.equal(gzipDecoded.hosts[0].address, "10.0.0.1");
  assert.equal(gzipDecoded.hosts[0].ports[0].portid, "443");
});

test("tools/compress_report.py compresses #nmapData and round-trips identically through decodeEmbeddedScanPayload", async () => {
  const { utils } = loadNmapViewCore();
  const fixturePath = path.join(ROOT_DIR, "tools/fixtures/nmap-scan.xml");
  const html = buildAndTransform(fixturePath);
  const originalJson = extractEmbeddedJson(html);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nmapview-gzip-"));
  try {
    const rawReportPath = path.join(tmpDir, "raw.html");
    const gzReportPath = path.join(tmpDir, "compressed.html");
    fs.writeFileSync(rawReportPath, html, "utf8");

    execFileSync("python3", [path.join(ROOT_DIR, "tools/compress_report.py"), rawReportPath, "-o", gzReportPath], {
      cwd: ROOT_DIR,
      stdio: "pipe"
    });

    const compressedHtml = fs.readFileSync(gzReportPath, "utf8");
    const match = compressedHtml.match(/<script\s+id="nmapData"\s+type="application\/gzip\+base64">([\s\S]*?)<\/script>/i);
    assert.ok(match, "Expected compressed application/gzip+base64 #nmapData script tag");

    const decoded = await utils.decodeEmbeddedScanPayload(match[1], "application/gzip+base64");
    assert.deepEqual(JSON.parse(JSON.stringify(decoded)), originalJson);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("deferRender row record builders compute export values, search indices, and variant anchors without DOM nodes", () => {
  const { model, sections } = loadNmapViewCore();
  const scan = model.buildScanModel({
    meta: { args: "nmap -sV 10.10.0.0/24" },
    hosts: [
      {
        state: "up",
        address: "10.10.0.5",
        addresses: ["10.10.0.5", "fd00::5"],
        mac: "AA:BB:CC:DD:EE:FF",
        vendor: "TestVendor",
        osMatches: [{ name: "Linux 6.x", accuracy: "99" }],
        hostnames: [{ name: "srv01.local", type: "PTR" }],
        distance: "2",
        hostscripts: [{ id: "smb2-security-mode", output: "Message signing enabled but not required" }],
        ports: [
          {
            portid: "445",
            protocol: "tcp",
            state: "open",
            service: { name: "microsoft-ds", conf: "10", product: "Samba", version: "4.19", cpes: ["cpe:/a:samba:samba:4.19"] },
            scripts: []
          }
        ]
      }
    ]
  });

  const analytics = model.computeScopedAnalytics(scan, null);

  const hostRec = sections.buildHostOverviewRowRecord(analytics.overviewHosts[0], analytics, null);
  assert.equal(hostRec.getExportValue(0), "up");
  assert.equal(hostRec.getExportValue(4), "10.10.0.5, fd00::5");
  assert.equal(hostRec.getExportValue(5), "srv01.local");
  assert.equal(hostRec.getExportValue(6), "1");
  assert.equal(hostRec.scopeIncluded, true);
  assert.ok(hostRec.searchText.includes("smb2-security-mode"));

  const svcRec = sections.buildOpenServiceRowRecord(scan.allOpenPorts[0], scan, analytics);
  assert.equal(svcRec.getExportValue(1), "10.10.0.5");
  assert.equal(svcRec.getExportValue(2), "445");
  assert.equal(svcRec.getExportValue(5), "microsoft-ds");
  assert.equal(svcRec.getExportValue(9), "cpe:/a:samba:samba:4.19");
  assert.equal(svcRec.getExportValue(10), "Scripts: smb2-security-mode [No SMB signing]");
  assert.ok(svcRec.detailSearch.includes("No SMB signing"));

  const invRec = sections.buildInventoryRowRecord(analytics.serviceInventory[0]);
  assert.equal(invRec.name, "microsoft-ds");
  assert.equal(invRec.hostCount, 1);
  assert.equal(invRec.variantAnchorIds.length, 1);
  assert.ok(invRec.variantAnchorIds[0].startsWith("servicevariant-microsoft-ds-"));
  assert.ok(invRec.nestedSearchText.includes("No SMB signing"));
  assert.ok(invRec.searchText.includes("microsoft-ds"));
});

test("large scan data pipeline (1,000 hosts / 5,000 services) builds deferRender records well under 1s", () => {
  const { model, sections } = loadNmapViewCore();
  const hosts = [];
  for (let i = 0; i < 1000; i += 1) {
    const third = Math.floor(i / 250);
    const fourth = (i % 250) + 1;
    hosts.push({
      state: "up",
      address: `10.10.${third}.${fourth}`,
      hostnames: [{ name: `host-${i}.corp.local`, type: "PTR" }],
      ports: [
        { portid: "22", protocol: "tcp", state: "open", service: { name: "ssh", conf: "10", product: "OpenSSH", version: "9.6" }, scripts: [] },
        { portid: "80", protocol: "tcp", state: "open", service: { name: "http", conf: "10", product: "nginx", version: "1.24" }, scripts: [] },
        { portid: "443", protocol: "tcp", state: "open", service: { name: "https", conf: "10", tunnel: "ssl", product: "nginx", version: "1.24" }, scripts: [] },
        { portid: "445", protocol: "tcp", state: "open", service: { name: "microsoft-ds", conf: "10", product: "Samba" }, scripts: [] },
        { portid: String(8000 + (i % 20)), protocol: "tcp", state: "open", service: { name: "http-alt", conf: "10" }, scripts: [] }
      ]
    });
  }

  const startMs = Date.now();
  const scanModel = model.buildScanModel({ meta: { args: "nmap -sV 10.10.0.0/22" }, hosts });
  const analytics = model.computeScopedAnalytics(scanModel, null);
  const hostRecords = analytics.overviewHosts.map(h => sections.buildHostOverviewRowRecord(h, analytics, null));
  const serviceRecords = scanModel.allOpenPorts.map(p => sections.buildOpenServiceRowRecord(p, scanModel, analytics));
  const invRecords = analytics.serviceInventory.map(s => sections.buildInventoryRowRecord(s));
  const elapsedMs = Date.now() - startMs;

  assert.equal(hostRecords.length, 1000);
  assert.equal(serviceRecords.length, 5000);
  assert.equal(invRecords.length, 5);
  assert.ok(elapsedMs < 2000, `Expected 1,000-host / 5,000-service pipeline to finish fast, took ${elapsedMs}ms`);
});

test("Markdown table export, CSV quoting config, IPv6 endpoints, and cascading Copy Targets work cleanly", () => {
  const { utils, ui, model } = loadNmapViewCore();

  // Markdown table escaping and formatting
  const md = ui.formatMarkdownTable(
    ["Address", "Port", "Details"],
    [
      ["10.0.0.1", "443", "HTTP: Title=Admin | Server=nginx\nExtra"],
      ["2001:db8::1", "80", "open|filtered"]
    ]
  );
  assert.equal(
    md,
    "| Address | Port | Details |\n" +
    "| --- | --- | --- |\n" +
    "| 10.0.0.1 | 443 | HTTP: Title=Admin \\| Server=nginx Extra |\n" +
    "| 2001:db8::1 | 80 | open\\|filtered |"
  );
  assert.equal(ui.formatMarkdownTable(["A"], []), "");

  // IPv6 host:port, URL zone encoding, and IP sorting
  assert.equal(utils.formatHostPort("10.0.0.1", "443"), "10.0.0.1:443");
  assert.equal(utils.formatHostPort("app.corp.local", "443"), "app.corp.local:443");
  assert.equal(utils.formatHostPort("2001:db8::1", "443"), "[2001:db8::1]:443");
  assert.equal(utils.formatHostPort("[2001:db8::1]", "443"), "[2001:db8::1]:443");
  assert.equal(utils.buildEndpointUrl("2001:db8::1", "8443", "ssl/https-alt", true), "https://[2001:db8::1]:8443");
  assert.equal(utils.buildEndpointUrl("fe80::1%eth0", "80", "http", false), "http://[fe80::1%25eth0]:80");
  assert.equal(utils.buildEndpointUrl("app.corp.local", "443", "ssl/https", true), "https://app.corp.local:443");

  const sortedIps = ["2001:db8::10", "10.0.0.10", "10.0.0.2", "2001:db8::2"].sort(utils.compareIpAddresses);
  assert.deepEqual(sortedIps, ["10.0.0.2", "10.0.0.10", "2001:db8::2", "2001:db8::10"]);

  // Native tableEngine buttons: Columns, cascading Copy -> Targets, CSV, Excel, JSON
  const targetSpecs = ui.buildServiceTargetCopySpecs((_row, data) => data);
  const buttons = ui.buildStandardExportButtons("test-export", targetSpecs, null);
  assert.deepEqual(
    [...buttons.map(b => b.text)],
    ["Columns", "Copy", "CSV", "Excel", "JSON"]
  );
  assert.equal(buttons[0].kind, "colvis");
  assert.equal(typeof buttons.find(b => b.text === "CSV").action, "function");
  assert.equal(typeof buttons.find(b => b.text === "Excel").action, "function");
  assert.equal(typeof buttons.find(b => b.text === "JSON").action, "function");

  const copyCollection = buttons.find(b => b.text === "Copy");
  assert.ok(copyCollection && copyCollection.kind === "menu");
  assert.equal(copyCollection.items[0].text, "All (TSV)");
  assert.equal(copyCollection.items[1].text, "Markdown");
  assert.equal(copyCollection.items[1].dividerAfter, true);

  const targetsMenu = copyCollection.items.find(b => b.text === "Targets");
  assert.ok(targetsMenu && Array.isArray(targetsMenu.submenu));
  assert.equal(targetsMenu.dividerBefore, true);
  assert.deepEqual(
    [...targetsMenu.submenu.map(b => b.text)],
    ["IP:Port", "Host:Port (prefer hostname)", "URLs (IP)", "URLs (SNI / hostname)"]
  );

  // Verify extractors across IPv4 with hostname, IPv6 with hostname, and IPv6 without hostname
  const rows = [
    {
      address: "10.0.0.5",
      hostname: "web.corp.local",
      ports: [{ port: "443", serviceName: "ssl/https", isTls: true }],
      cpes: ["cpe:/a:nginx:nginx:1.25"]
    },
    {
      address: "2001:db8::5",
      hostname: "v6.corp.local",
      ports: [{ port: "8443", serviceName: "ssl/http", isTls: true }],
      cpes: ["cpe:/a:apache:http_server:2.4"]
    },
    {
      address: "2001:db8::9",
      hostname: "",
      ports: [{ port: "80", serviceName: "http", isTls: false }],
      cpes: []
    }
  ];

  const ipSpec = targetSpecs.find(s => s.text === "IPs");
  const hostnameSpec = targetSpecs.find(s => s.text === "Hostnames");
  const cpeSpec = targetSpecs.find(s => s.text === "CPEs");
  const nestedSpecs = targetSpecs.find(s => s.text === "Targets").buttons;

  assert.deepEqual(rows.map(r => ipSpec.extract(r, r)), ["10.0.0.5", "2001:db8::5", "2001:db8::9"]);
  assert.deepEqual(rows.map(r => hostnameSpec.extract(r, r)).filter(Boolean), ["web.corp.local", "v6.corp.local"]);
  assert.deepEqual(rows.flatMap(r => cpeSpec.extract(r, r)), ["cpe:/a:nginx:nginx:1.25", "cpe:/a:apache:http_server:2.4"]);

  assert.deepEqual(
    rows.flatMap(r => nestedSpecs[0].extract(r, r)),
    ["10.0.0.5:443", "[2001:db8::5]:8443", "[2001:db8::9]:80"]
  );
  assert.deepEqual(
    rows.flatMap(r => nestedSpecs[1].extract(r, r)),
    ["web.corp.local:443", "v6.corp.local:8443", "[2001:db8::9]:80"]
  );
  assert.deepEqual(
    rows.flatMap(r => nestedSpecs[2].extract(r, r)),
    ["https://10.0.0.5:443", "https://[2001:db8::5]:8443", "http://[2001:db8::9]:80"]
  );
  assert.deepEqual(
    rows.flatMap(r => nestedSpecs[3].extract(r, r)),
    ["https://web.corp.local:443", "https://v6.corp.local:8443", "http://[2001:db8::9]:80"]
  );

  // Verify Inventory collects CPEs per host record
  const scan = model.buildScanModel({
    meta: {},
    hosts: [{
      state: "up",
      address: "2001:db8::7",
      hostnames: [{ name: "ipv6.local", type: "PTR" }],
      ports: [{
        portid: "443",
        protocol: "tcp",
        state: "open",
        service: { name: "https", tunnel: "ssl", conf: "10", product: "nginx", cpes: ["cpe:/a:nginx:nginx:1.25"] },
        scripts: []
      }]
    }]
  });
  const analytics = model.computeScopedAnalytics(scan, null);
  assert.deepEqual([...analytics.serviceInventory[0].variants[0].hosts[0].cpes], ["cpe:/a:nginx:nginx:1.25"]);
});

test("buildParetoServiceSlices uses 92% Pareto coverage, tie safety, no single-item Other, and optional ungrouped toggle", () => {
  const { charts } = loadNmapViewCore();
  const emptyHosts = new Map();

  // <= 8 services: show all directly without grouping
  const small = charts.buildParetoServiceSlices(
    [["ssh", 10], ["http", 8], ["https", 6], ["smb", 4], ["rdp", 2], ["dns", 1], ["smtp", 1], ["ftp", 1]],
    emptyHosts
  );
  assert.equal(small.length, 8);
  assert.equal(small.some(s => s.isOther), false);

  // 3 big services covering >=92% + 7 one-offs -> groups all 7 one-offs into Other
  const skewedData = [
    ["ssh (tcp/22)", 45],
    ["http (tcp/80)", 30],
    ["https (tcp/443)", 18],
    ...Array.from({ length: 7 }, (_, i) => [`rare-${i} (tcp/${9000 + i})`, 1])
  ];
  const skewed = charts.buildParetoServiceSlices(skewedData, emptyHosts);
  assert.equal(skewed.length, 4);
  assert.equal(skewed[3].isOther, true);
  assert.equal(skewed[3].tailCount, 7);
  assert.equal(skewed[3].count, 7);

  // groupTail: false disables grouping and returns every service individually
  const ungrouped = charts.buildParetoServiceSlices(skewedData, emptyHosts, { groupTail: false });
  assert.equal(ungrouped.length, 10);
  assert.equal(ungrouped.some(s => s.isOther), false);

  // 14 core services covering 92%+ + 10 one-offs -> shows all 14 + Other (10)
  const broad = charts.buildParetoServiceSlices(
    [
      ...Array.from({ length: 14 }, (_, i) => [`core-${i}`, 10]),
      ...Array.from({ length: 10 }, (_, i) => [`rare-${i}`, 1])
    ],
    emptyHosts
  );
  assert.equal(broad.length, 15);
  assert.equal(broad[14].isOther, true);
  assert.equal(broad[14].tailCount, 10);

  // Never wraps a single remaining tail service into "Other (1 service)"
  const almostAll = charts.buildParetoServiceSlices(
    [["a", 20], ["b", 16], ["c", 14], ["d", 12], ["e", 10], ["f", 9], ["g", 7], ["h", 7], ["i", 5]],
    emptyHosts
  );
  assert.equal(almostAll.length, 9);
  assert.equal(almostAll.some(s => s.isOther), false);

  // Tie-safety: never splits equal-count services across the 92% boundary
  const tiedBoundary = charts.buildParetoServiceSlices(
    [["a", 40], ["b", 35], ["c", 10], ["d", 7], ["e", 7], ["f", 1], ["g", 1], ["h", 1], ["i", 1]],
    emptyHosts
  );
  // a(40)+b(35)+c(10)+d(7)=92/103=89.3%, +e(7)=99/103=96.1%, leaving f,g,h,i (4 one-offs) in Other
  assert.equal(tiedBoundary.length, 6);
  assert.equal(tiedBoundary[4].label, "e");
  assert.equal(tiedBoundary[5].isOther, true);
  assert.equal(tiedBoundary[5].tailCount, 4);
});

test("computeSquarifiedTreemap tiles 100% of bounding box cleanly with zero overlap", () => {
  const { charts } = loadNmapViewCore();
  const items = [
    { id: "linux", value: 45 },
    { id: "windows", value: 30 },
    { id: "network", value: 12 },
    { id: "macos", value: 8 },
    { id: "bsd", value: 3 },
    { id: "unknown", value: 2 }
  ];
  const W = 1000;
  const H = 400;
  const rects = charts.computeSquarifiedTreemap(items, 10, 20, W, H);
  assert.equal(rects.length, items.length);

  let totalArea = 0;
  for (let i = 0; i < rects.length; i += 1) {
    const r = rects[i];
    assert.ok(r.w > 0 && r.h > 0, `Expected positive dimensions for ${r.item.id}`);
    assert.ok(r.x >= 9.99 && r.y >= 19.99, `Tile out of left/top bounds: ${JSON.stringify(r)}`);
    assert.ok(r.x + r.w <= 10 + W + 0.01 && r.y + r.h <= 20 + H + 0.01, `Tile out of right/bottom bounds: ${JSON.stringify(r)}`);
    totalArea += r.w * r.h;

    for (let j = i + 1; j < rects.length; j += 1) {
      const o = rects[j];
      const overlapX = Math.min(r.x + r.w, o.x + o.w) - Math.max(r.x, o.x);
      const overlapY = Math.min(r.y + r.h, o.y + o.h) - Math.max(r.y, o.y);
      assert.ok(overlapX <= 0.01 || overlapY <= 0.01, `Unexpected tile overlap between ${r.item.id} and ${o.item.id}`);
    }
  }
  assert.ok(Math.abs(totalArea - W * H) < 1, `Expected total area ~${W * H}, got ${totalArea}`);
});

test("Pure-JS CSV & Excel (.xlsx) exporters produce valid files and generated HTML has zero external CDN links", () => {
  const { tableEngine } = loadNmapViewCore();

  // RFC 4180 quoted comma CSV
  const csv = tableEngine.formatCsvString(
    ["Address", "Port", "Details"],
    [
      ["10.0.0.1", "443", 'HTTP: Title="Admin, Portal"\nServer=nginx'],
      ["2001:db8::1", "80", "open|filtered"]
    ],
    { delimiter: ",", quote: '"' }
  );
  assert.equal(
    csv,
    '"Address","Port","Details"\r\n' +
    '"10.0.0.1","443","HTTP: Title=""Admin, Portal"" Server=nginx"\r\n' +
    '"2001:db8::1","80","open|filtered"'
  );

  // OpenXML .xlsx generation & Python zipfile + XML strict validation
  const xlsxBytes = tableEngine.buildXlsxBytes(
    ["Address", "Port", "Score", "Details"],
    [
      ["10.0.0.1", "443", "87.5", "HTTP <Admin> & \"Portal\" 'v1'\x00\x07\x0B"],
      ["2001:db8::1", "80", "0", "plain text"]
    ],
    "nmapview-services-export"
  );
  assert.ok(xlsxBytes instanceof Uint8Array && xlsxBytes.length > 500);
  assert.equal(xlsxBytes[0], 0x50); // 'P'
  assert.equal(xlsxBytes[1], 0x4b); // 'K'

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nmapview-xlsx-"));
  try {
    const xlsxPath = path.join(tmpDir, "export.xlsx");
    fs.writeFileSync(xlsxPath, Buffer.from(xlsxBytes));
    const pyCheck = execFileSync("python3", ["-c", `
import sys, zipfile, xml.etree.ElementTree as ET
zf = zipfile.ZipFile(sys.argv[1], "r")
assert zf.testzip() is None, "CRC mismatch in xlsx zip"
names = set(zf.namelist())
expected = {
    "[Content_Types].xml", "_rels/.rels", "xl/workbook.xml",
    "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml"
}
assert expected.issubset(names), f"Missing parts: {expected - names}"
for name in expected:
    ET.fromstring(zf.read(name))
sheet = ET.fromstring(zf.read("xl/worksheets/sheet1.xml"))
ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
af = sheet.find("s:autoFilter", ns)
assert af is not None and af.attrib.get("ref") == "A1:D3", f"Bad autoFilter: {af}"
cells = {c.attrib["r"]: c for c in sheet.findall(".//s:c", ns)}
assert cells["A1"].attrib.get("s") == "1"
assert cells["B2"].attrib.get("t") == "n" and cells["B2"].find("s:v", ns).text == "443"
assert cells["C2"].attrib.get("t") == "n" and cells["C2"].find("s:v", ns).text == "87.5"
assert cells["D2"].attrib.get("t") == "inlineStr"
assert cells["D2"].find(".//s:t", ns).text == 'HTTP <Admin> & "Portal" \\'v1\\''
assert cells["A3"].find(".//s:t", ns).text == "2001:db8::1"
print("XLSX_OK")
`, xlsxPath], { encoding: "utf8" });
    assert.ok(pyCheck.includes("XLSX_OK"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // Generated HTML has zero external runtime script/stylesheet dependencies and includes offline CSP
  const html = buildAndTransform(path.join(ROOT_DIR, "tools/fixtures/nmap-scan.xml"));
  assert.doesNotMatch(html, /<script[^>]+src=/i, "Expected zero external <script src=...> tags");
  assert.doesNotMatch(html, /<link[^>]+href=["']https?:/i, "Expected zero external <link href='http...'> tags");
  assert.doesNotMatch(html, /cdn\.jsdelivr\.net|cdn\.datatables\.net|cdn\.plot\.ly/i, "Expected zero CDN URLs");
  assert.match(html, /http-equiv="Content-Security-Policy"[^>]+connect-src 'none'/i, "Expected strict offline CSP meta tag");
});

test("Security hardening: CSV formula neutralization, endpoint validation, prototype safety, ReDoS guard, Markdown escaping", () => {
  const { model, utils, ui, tableEngine } = loadNmapViewCore();

  // 1. CSV formula neutralization
  const csv = tableEngine.formatCsvString(
    ["Host", "Banner", "Score"],
    [
      ["10.0.0.1", "=CMD|'/C calc'!A0", "-5"],
      ["10.0.0.2", "+1+1", "@SUM(A1:A2)"],
      ["10.0.0.3", "-2+3", "normal"]
    ]
  );
  assert.ok(csv.includes('"\'=CMD|\'/C calc\'!A0"'), "Expected = formula neutralized with leading apostrophe");
  assert.ok(csv.includes('"\'+1+1"'), "Expected + formula neutralized");
  assert.ok(csv.includes('"\'@SUM(A1:A2)"'), "Expected @ formula neutralized");
  assert.ok(csv.includes('"\'-2+3"'), "Expected - formula neutralized");
  assert.ok(csv.includes('"-5"'), "Plain negative numbers should not be mangled");

  // 2. Endpoint URL & target injection rejection
  assert.equal(utils.buildEndpointUrl("10.0.0.1@evil.com", "80", "http", false), "");
  assert.equal(utils.buildEndpointUrl("evil.com/phish#", "443", "https", true), "");
  assert.equal(utils.buildEndpointUrl("host;id", "80", "http", false), "");
  assert.equal(utils.buildEndpointUrl("10.0.0.1", "80@evil.com", "http", false), "");
  assert.equal(utils.buildEndpointUrl("10.0.0.1", "99999", "http", false), "");
  assert.equal(utils.formatHostPort("host$(whoami)", "22"), "");
  assert.equal(utils.buildEndpointUrl("2001:db8::1", "443", "ssl/https", true), "https://[2001:db8::1]:443");
  assert.equal(utils.buildEndpointUrl("fe80::1%eth0", "8080", "http", false), "http://[fe80::1%25eth0]:8080");

  // 3. Prototype-key safety in openServices matrix
  const rawProto = {
    meta: { args: "nmap -sV test", version: "7.95" },
    hosts: [
      {
        state: "up",
        address: "10.0.0.9",
        addresses: ["10.0.0.9"],
        hostnames: [{ name: "__proto__", type: "PTR" }],
        ports: [{ portid: "80", protocol: "tcp", state: "open", service: { name: "constructor", conf: "10" }, scripts: [] }]
      },
      {
        state: "up",
        address: "10.0.0.10",
        addresses: ["10.0.0.10"],
        hostnames: [{ name: "toString", type: "PTR" }],
        ports: [{ portid: "443", protocol: "tcp", state: "open", service: { name: "http", conf: "10" }, scripts: [] }]
      }
    ]
  };
  const scanModel = model.buildScanModel(rawProto);
  const analytics = model.computeScopedAnalytics(scanModel);
  assert.equal(Object.getPrototypeOf(analytics.matrix.openServices), null);
  assert.equal(Object.prototype.polluted, undefined);

  // 4. Catastrophic regex (ReDoS) guard in buildHighlightRegex
  const t0 = Date.now();
  const safeRe = ui.buildHighlightRegex("/(a+)+$/");
  assert.ok(safeRe instanceof RegExp);
  assert.equal(safeRe.test("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!"), false);
  assert.ok(Date.now() - t0 < 100, "Expected ReDoS pattern fallback to execute instantly");

  // 5. Markdown cell HTML tag escaping
  const md = ui.formatMarkdownTable(["Banner"], [['<script>alert(1)</script> | pipe']]);
  assert.ok(md.includes("&lt;script&gt;alert(1)&lt;/script&gt; \\| pipe"), "Expected HTML tags and pipes escaped in Markdown");
});

test("getTlsSearchTerms indexes high-recall ssl/tls/starttls search terms without tagging plain services", () => {
  const { utils } = loadNmapViewCore();
  const terms = opts => Array.from(utils.getTlsSearchTerms(opts));

  assert.deepEqual(terms({ isTls: true, serviceName: "ssl/http" }), ["ssl", "tls"]);
  assert.deepEqual(terms({ tunnel: "ssl", serviceName: "http" }), ["ssl", "tls"]);
  assert.deepEqual(terms({ serviceName: "https" }), ["ssl", "tls"]);
  assert.deepEqual(terms({ serviceName: "imaps" }), ["ssl", "tls"]);
  assert.deepEqual(terms({ serviceName: "ms-wbt-server" }), ["ssl", "tls"]);
  assert.deepEqual(
    terms({
      serviceName: "smtp",
      scripts: [{ id: "smtp-commands", output: "PIPELINING\nSTARTTLS\n8BITMIME" }]
    }),
    ["ssl", "tls", "starttls"]
  );
  assert.deepEqual(
    terms({
      serviceName: "http",
      scripts: [{ id: "ssl-enum-ciphers", output: "TLSv1.2: ciphers..." }]
    }),
    ["ssl", "tls"]
  );
  assert.deepEqual(
    terms({
      serviceName: "http",
      scripts: [{ id: "ssl-enum-ciphers", output: "ERROR: Script execution failed" }]
    }),
    []
  );
  assert.deepEqual(terms({ serviceName: "http" }), []);
  assert.deepEqual(terms({ serviceName: "ssh", extrainfo: "protocol 2.0" }), []);
});

test("Native Diff Mode parses nex-diff and das-diff structured elems and text fallbacks", () => {
  const { utils } = loadNmapViewCore();

  assert.equal(utils.isDiffScriptId("nex-diff"), true);
  assert.equal(utils.isDiffScriptId("nex-diff-summary"), true);
  assert.equal(utils.isDiffScriptId("das-diff"), true);
  assert.equal(utils.isDiffScriptId("das-diff-summary"), true);
  assert.equal(utils.isDiffScriptId("ssl-cert"), false);

  // Structured port diff (nex-diff)
  const portChanged = utils.parsePortDiff([{
    id: "nex-diff",
    output: "[CHANGED] service/version changed: OpenSSH 8.2p1 -> OpenSSH 9.6p1",
    diff: { change: "changed", before: "ssh OpenSSH 8.2p1", after: "ssh OpenSSH 9.6p1" }
  }]);
  assert.equal(portChanged.status, "changed");
  assert.equal(portChanged.label, "CHANGED");
  assert.equal(portChanged.before, "ssh OpenSSH 8.2p1");
  assert.equal(portChanged.after, "ssh OpenSSH 9.6p1");
  assert.equal(portChanged.summary, "service/version changed: OpenSSH 8.2p1 -> OpenSSH 9.6p1");

  // Output-only fallback (das-diff without structured elems)
  const dasImproved = utils.parsePortDiff([{
    id: "das-diff",
    output: "[IMPROVED] port 445/tcp closed since baseline"
  }]);
  assert.equal(dasImproved.status, "improved");
  assert.equal(dasImproved.label, "IMPROVED");
  assert.equal(dasImproved.summary, "port 445/tcp closed since baseline");

  // Structured host diff summary
  const hostDiff = utils.parseHostDiff([{
    id: "das-diff-summary",
    output: "[HOST IMPROVED] host no longer active",
    diff: { hostChange: "removed", portsAdded: 0, portsRemoved: 2, portsChanged: 0 }
  }]);
  assert.equal(hostDiff.status, "improved");
  assert.equal(hostDiff.hostLabel, "HOST IMPROVED");
  assert.equal(hostDiff.portsImproved, 2);

  // Run-level diff detection
  const dasMeta = utils.detectRunDiffMeta("das diff --mode changed baseline.xml retest.xml", []);
  assert.equal(dasMeta.isDiffReport, true);
  assert.equal(dasMeta.tool, "das diff");
  assert.equal(dasMeta.mode, "changed");

  const normalMeta = utils.detectRunDiffMeta("nmap -sV 10.0.0.0/24", []);
  assert.equal(normalMeta.isDiffReport, false);
});

test("xsltproc integration on nex diff fixtures enables Native Diff Mode with remediated hosts/ports and scoped deltas", () => {
  const { model, sections } = loadNmapViewCore();

  // Normal scan must NOT activate Diff Mode
  const normalHtml = buildAndTransform(path.join(ROOT_DIR, "tools/fixtures/nmap-scan.xml"));
  const normalModel = model.buildScanModel(extractEmbeddedJson(normalHtml));
  const normalAnalytics = model.computeScopedAnalytics(normalModel, null);
  assert.equal(normalModel.diff.isDiffReport, false);
  assert.equal(normalAnalytics.diff.isDiffReport, false);

  // Authentic nex diff --mode all fixture
  const allHtml = buildAndTransform(path.join(ROOT_DIR, "tools/fixtures/diff/all.xml"));
  const allRaw = extractEmbeddedJson(allHtml);
  const allModel = model.buildScanModel(allRaw);

  assert.equal(allModel.diff.isDiffReport, true);
  assert.equal(allModel.diff.tool, "nex diff");
  assert.equal(allModel.diff.mode, "all");
  assert.equal(allModel.targetLabel, "nex diff (all)");

  // Default scope (includeDownHosts: false) must still surface remediated host 10.10.0.99 & its closed ports!
  const analytics = model.computeScopedAnalytics(allModel, null, { includeDownHosts: false });
  assert.equal(analytics.overviewHosts.length, 3);
  const remediatedHost = analytics.overviewHosts.find(h => h.address === "10.10.0.99");
  assert.ok(remediatedHost, "Expected remediated down host 10.10.0.99 in overviewHosts");
  assert.equal(remediatedHost.isRemediatedHost, true);
  assert.equal(remediatedHost.diff.status, "improved");

  // Exact Delta KPIs across all 4 hosts
  assert.equal(analytics.diff.hostsAdded, 1);
  assert.equal(analytics.diff.hostsImproved, 1);
  assert.equal(analytics.diff.hostsChanged, 1);
  assert.equal(analytics.diff.totalHosts, 3);
  assert.equal(analytics.diff.portsAdded, 2);
  assert.equal(analytics.diff.portsImproved, 3);
  assert.equal(analytics.diff.portsChanged, 2);
  assert.equal(analytics.diff.totalPorts, 7);

  // Structured before/after preserved through XSLT JSON -> model
  const webHost = allModel.hostsByAddress.get("10.10.0.10");
  const sshPort = webHost.ports.find(p => p.portid === "22");
  assert.equal(sshPort.diff.status, "changed");
  assert.ok(sshPort.diff.before.includes("8.2p1"));
  assert.ok(sshPort.diff.after.includes("9.6p1"));
  // nex-diff-summary must not leak into port detailScripts
  assert.ok(!sshPort.detailScripts.some(s => s.id === "nex-diff-summary"));

  // Host Scope recalculates Delta KPIs dynamically
  const scopedSingle = model.computeScopedAnalytics(allModel, new Set(["10.10.0.10"]), { includeDownHosts: false });
  assert.equal(scopedSingle.diff.hostsAdded, 0);
  assert.equal(scopedSingle.diff.hostsImproved, 0);
  assert.equal(scopedSingle.diff.hostsChanged, 1);
  assert.equal(scopedSingle.diff.portsAdded, 1);
  assert.equal(scopedSingle.diff.portsImproved, 1);
  assert.equal(scopedSingle.diff.portsChanged, 2);
  assert.equal(scopedSingle.diff.totalPorts, 4);

  // Row record builders expose diff badges, search terms, and Inventory diffCounts
  const hostRec = sections.buildHostOverviewRowRecord(remediatedHost, analytics, null);
  assert.equal(hostRec.effectiveState, "remediated");
  assert.equal(hostRec.getExportValue(0), "remediated (IMPROVED)");
  assert.ok(hostRec.searchText.includes("IMPROVED"));

  const svcRec = sections.buildOpenServiceRowRecord(sshPort, allModel, analytics);
  assert.equal(svcRec.diffStatus, "changed");
  assert.ok(svcRec.detailSearch.includes("CHANGED"));
  assert.ok(svcRec.detailSearch.includes("8.2p1"));

  const sshInv = analytics.serviceInventory.find(s => s.name === "ssh");
  assert.ok(sshInv, "Expected ssh in serviceInventory");
  assert.equal(sshInv.diffCounts.changed, 1);
  const invRec = sections.buildInventoryRowRecord(sshInv);
  assert.ok(invRec.nestedSearchText.includes("CHANGED"));

  // Authentic nex diff --mode removed fixture
  const removedHtml = buildAndTransform(path.join(ROOT_DIR, "tools/fixtures/diff/removed.xml"));
  const removedModel = model.buildScanModel(extractEmbeddedJson(removedHtml));
  const removedAnalytics = model.computeScopedAnalytics(removedModel, null, { includeDownHosts: false });
  assert.equal(removedModel.diff.mode, "removed");
  assert.equal(removedAnalytics.diff.portsImproved, 3);
  assert.equal(removedAnalytics.diff.portsAdded, 0);
  assert.equal(removedAnalytics.diff.portsChanged, 0);
});
