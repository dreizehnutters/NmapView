<p align="center">
  <a href="https://nmapview.github.io/">
    <img src="./.github/assets/banner.gif" alt="NmapView — Nmap XML to Interactive Offline HTML Report" width="960"/>
  </a>
</p>

<p align="center">
  <a href="https://github.com/dreizehnutters/NmapView/releases/latest/download/NmapView.xsl"><img src="https://img.shields.io/github/v/release/dreizehnutters/NmapView?label=latest%20release" alt="Latest Release"/></a>
  <a href="https://github.com/dreizehnutters/NmapView/actions/workflows/report-html-regression.yml"><img src="https://img.shields.io/github/actions/workflow/status/dreizehnutters/NmapView/report-html-regression.yml?label=ci" alt="CI"/></a>
  <a href="https://möbius.band/report.html"><img src="https://img.shields.io/badge/demo-live%20report-1f6feb" alt="Demo Report"/></a>
  <a href="https://github.com/dreizehnutters/NmapView/releases/latest/download/NmapView.xsl"><img src="https://img.shields.io/badge/download-standalone%20XSL-0d6efd" alt="Download Standalone XSL"/></a>
  <a href="https://github.com/dreizehnutters/NmapView/releases/"><img src="https://img.shields.io/github/downloads/dreizehnutters/nmapview/total.svg" alt="Stats"/></a>
</p>

**Stop staring at raw data. Get instant, interactive insights.**

NmapView transforms flat Nmap XML into a **single, self-contained, offline HTML dashboard** for analysis and triage — with **zero external runtime dependencies** and zero CDN requests.


> No backend, no database, and no internet connection required. Open the generated file locally (even in air-gapped environments) to review hosts, open services, service variants, and interactive SVG visualizations. Share it, export from it, or archive it.


<p align="center">
  <a href="https://nmapview.github.io/">
    <img src="./.github/assets/sample.gif" alt="Report Screenshot"/>
  </a>
</p>

<p align="center">
  <a target="_blank" href="https://nmapview.github.io/">&gt; Website &lt;</a>
  &nbsp;·&nbsp;
  <a target="_blank" href="https://möbius.band/report.html">&gt; Open Demo Report &lt;</a>
  &nbsp;·&nbsp;
  <a target="_blank" href="https://möbius.band/blog/nmapview/">&gt; Blog Post &lt;</a>
</p>

## Quick Start

Render any existing Nmap XML file in seconds using `xsltproc` (pre-installed on most Linux/macOS systems):

```bash
# 1. Download the latest stylesheet
curl -fsSL -o NmapView.xsl https://github.com/dreizehnutters/NmapView/releases/latest/download/NmapView.xsl

# 2. Transform your scan
xsltproc -o report.html NmapView.xsl scan.xml

# Optional (for large scans): gzip-compress the embedded JSON payload (~80-90% smaller;
# decompressed natively in the browser via DecompressionStream)
python3 tools/compress_report.py report.html
```

Open the generated HTML file in your browser.

### Optional: Convenience Mode

As an alternative to `xsltproc`, you can transform Nmap XML files directly in your browser using NmapView.

[> NmapView Web Transformer <](https://möbius.band/proc/)

> Nmap XML data is processed entirely client-side. No network transmission of scan data.

## Why Try It

- Turn raw XML into a report you can read and share without extra tooling
- Review hosts, open services, service variants, and host details in one place
- Search, sort, highlight, and export data to find "low-hanging fruit"
- Visualize technical scan data into insightful plots
- Keep the result as one portable HTML file

## Core Features

- **100% self-contained & air-gapped**: zero external JS/CSS/CDN dependencies — layout, interactive table engine, exporters, and SVG charts are bundled inline (~100 KB gzipped)
- Dynamic report tab titles derived from scan targets, plus deferred row rendering (`deferRender`) and optional gzip payload compression (`DecompressionStream`) for fast handling of large scans
- Searchable, multi-column sortable tables with keyboard search (`/`), column visibility toggles, sticky headers, density switcher, and single-line TSV manual row copy
- Built-in offline exporters: quoted comma-delimited CSV (UTF-8 BOM), native Excel (`.xlsx`), JSON, Markdown tables, and cascading quick-copy actions (`IPs`, `Hostnames`, `Ports`, `CPEs`, and `Targets`: `IP:Port`, hostname-preferring `Host:Port`, `URLs (IP)`, and SNI-aware `URLs`) with full IPv6 support
- Global keyword and regex highlighting across tables and script output
- Full `<hostscript>` integration (e.g., SMB scripts) across `Details`, `Services`, and `Inventory`
- Dual-stack address preservation, duplicate `<host>` merging, multi-CPE lookup links, and TLS certificate / SMB (`SMBv1`, `No SMB signing`) finding badges
- Built-in **NmapView Settings** dialog: Dark Mode, optional localStorage **Analyst Triage Mode** (status badges, notes, JSON/Markdown export), toggleable Down Hosts (hidden by default for large scans), optional UDP `open|filtered` inclusion, live `service/@conf` reliability threshold, and Expand/Collapse all
- Print-ready stylesheet and built-in 2× Retina PNG chart exports

## Report Sections

- **Summary**: Executive KPI cards (open ports, unique services, rare services, subnet entropy), host availability bar, global keyword highlighter, density switcher, and collapsible scan command.
- **Hosts**: Triage hosts by IP, hostname, MAC/vendor, OS estimate, open TCP/UDP port counts, uptime, hop distance, and relative service rarity — plus **Host Scope** controls to recalculate downstream tables, exports, and plots for a chosen subset of hosts.
- **Services**: Review exposed endpoints across hosts with versions, extra info, structured script/HTTP/Vulners details, and CPE lookup links via [CVEHunter](https://cve.pentestfactory.de/).
- **Inventory**: Group services, product/version variants, HTTP stacks, and NSE output across hosts so repeated software baselines and unusual deployments stand out immediately.
- **Details**: Drill into each up host's complete port table, CPEs, OS detection matches, port scripts, and host-level scripts.

## Visualizations

All charts render natively as interactive inline SVGs (with theme-aware Dark Mode and 2× PNG export):

- **Open Ports Per Host**: Horizontally scrollable vertical bar chart showing open TCP/UDP port counts per host with service rarity overlay and interactive series toggles (capped to top 250 hosts by exposure on very large scans).
- **Operating System Distribution**: Squarified treemap of detected operating system families and versions with click-to-drill-down.
- **Service Distribution Across Hosts**: Direct-labeled horizontal stacked bar showing relative service shares, with optional `Other` grouping for minor services and shared gradient shading for equal-share tiers.
- **Host-Service Relationships**: Bipartite Sankey mapping hosts to their detected services with connection highlighting on hover (automatically omitted on large scopes and restored when narrowed via **Host Scope**).
- **Host-Port Matrix**: Uncapped sparse square-tile matrix mapping open ports across all hosts in scope, with optional 95th-percentile uncommon port highlighting.
- **Service-Port Heatmap**: Sparse square-tile heatmap showing service frequency by port number.


## Requirements

- `xsltproc` to transform XML into HTML
- Any modern browser to view the report (100% offline — zero internet access, CDN requests, Python, Node, or backend required)

## Typical Use Cases

- Internal network assessments
- External attack surface reviews
- Pentest evidence packaging
- Asset and service inventory review
- Comparing repeated service exposure across hosts
- Sharing scan results with engineers, clients, or internal stakeholders
- Reviewing large scans without working through raw XML

## For Contributors

PRs are welcome.

- `xsl/`: thin XSLT 1.0 XML-to-JSON bridge (`main.xsl`, `data.xsl`, `layout.xsl`) and modular frontend assets (`xsl/assets/`)
- `tools/`: standalone stylesheet builder (`build_xsl.py`), optional report payload compressor (`compress_report.py`), hygiene/XSL validation scripts, Node unit/integration tests (`test_nmapview.mjs`), and XML fixtures

Build and verify the standalone stylesheet with:

```bash
python3 tools/build_xsl.py xsl/main.xsl dist/NmapView.xsl
bash tools/validate_repo_rules.sh
bash tools/validate_xsl_tooling.sh
node --test tools/test_nmapview.mjs
```

## Feedback

If the project is useful and saved you an hour of manual grepping today, star it. Open an issue for bugs, UX friction, or feature requests.

## Acknowledgment & Credits

Special thanks to the foundations laid by:

- [honze-net](https://github.com/honze-net) for [nmap-bootstrap-xsl](https://github.com/honze-net/nmap-bootstrap-xsl)
- [Haxxnet](https://github.com/Haxxnet) for [nmap-bootstrap-xsl](https://github.com/Haxxnet/nmap-bootstrap-xsl)


---

### Part of the Toolkit
* **Upstream:** `nmap`, [DivideAndScan](https://github.com/dreizehnutters/DivideAndScan), or [nex](https://github.com/dreizehnutters/nex) (`nex merge` / `nex diff` XML)
* **This tool:** Zero-dependency, offline HTML dashboard for Nmap XML analysis and reporting.
* **Sibling viewers & follow-up:** [vide](https://github.com/dreizehnutters/vide) (web/TLS/SSH enumeration) · [TLSView](https://github.com/dreizehnutters/TLSView) (offline `testssl.sh` HTML report)
