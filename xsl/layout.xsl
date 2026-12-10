<?xml version="1.0" encoding="utf-8"?>
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
  <xsl:template name="render-head">
    <head>
      <meta name="referrer" content="no-referrer"/>
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none';"/>
      <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%23f7f9fb'/%3E%3Ccircle cx='27' cy='27' r='15' fill='none' stroke='%2324313d' stroke-width='6'/%3E%3Cpath d='M38 38 L52 52' stroke='%2324313d' stroke-width='6' stroke-linecap='round'/%3E%3C/svg%3E"/>
      <?include-asset type="css" href="assets/base.css"?>
      <?include-asset type="css" href="assets/layout.css"?>
      <?include-asset type="css" href="assets/visualizations.css"?>
      <title>NmapView</title>
    </head>
  </xsl:template>

  <xsl:template name="render-loading-overlay">
    <div id="reportLoadingOverlay" class="report-loading-overlay report-loading-overlay-no-blur" role="status" aria-live="polite" aria-label="Loading report">
      <div class="report-loading-card">
        <p class="report-loading-title"><span id="reportLoadingTitleText">Preparing Report</span><span class="report-loading-dots" aria-hidden="true"><span class="report-loading-dot"/><span class="report-loading-dot"/><span class="report-loading-dot"/></span></p>
      </div>
    </div>
  </xsl:template>

  <xsl:template name="render-navbar">
    <nav id="mainNavbar" class="navbar navbar-light bg-light fixed-top" aria-label="Report sections">
      <div class="container-fluid">
        <div id="navbarNav">
          <ul class="navbar-nav me-auto">
            <li class="nav-item">
              <a class="nav-link" href="#summary">Summary</a>
            </li>
            <li class="nav-item">
              <a class="nav-link" href="#scannedhosts">Hosts</a>
            </li>
            <li class="nav-item">
              <a class="nav-link" href="#openservices">Services</a>
            </li>
            <li class="nav-item">
              <a class="nav-link" href="#serviceinventory">Inventory</a>
            </li>
            <li class="nav-item">
              <a class="nav-link" href="#onlinehosts">Details</a>
            </li>
          </ul>
          <ul class="navbar-nav ms-auto">
            <li class="nav-item">
              <button
                type="button"
                class="nav-link navbar-about-trigger"
                id="aboutDialogTrigger"
                aria-haspopup="dialog"
                aria-controls="aboutDialog"
                aria-label="Open NmapView settings and about"
                title="NmapView settings &amp; about"
              >
                <span class="navbar-about-trigger-label">NmapView</span>
                <svg class="navbar-brand-mark" height="64" width="64" viewBox="0 0 64 64" aria-hidden="true" style="max-height: 42px; width: auto;">
                  <rect width="64" height="64" rx="14" fill="#f7f9fb"/>
                  <circle class="navbar-brand-mark-lens" cx="27" cy="27" r="15" fill="none" stroke="#24313d" stroke-width="6"/>
                  <path class="navbar-brand-mark-lens" d="M38 38 L52 52" stroke="#24313d" stroke-width="6" stroke-linecap="round"/>
                </svg>
              </button>
            </li>
          </ul>
        </div>
      </div>
    </nav>
  </xsl:template>

  <xsl:template name="render-about-dialog">
    <dialog id="aboutDialog" class="report-dialog" aria-labelledby="aboutDialogTitle">
      <div class="report-dialog-shell">
        <div class="report-dialog-header">
          <div>
            <h2 id="aboutDialogTitle" class="report-dialog-title">NmapView</h2>
            <p class="report-dialog-subtitle">Settings and report information. Analysis stays local and no scan data is sent anywhere.</p>
          </div>
          <button type="button" class="btn-close report-dialog-close" data-dialog-close="aboutDialog" aria-label="Close"/>
        </div>
        <div class="report-dialog-body">
          <section class="report-dialog-section report-dialog-settings" aria-labelledby="aboutDialogSettingsTitle">
            <h3 id="aboutDialogSettingsTitle" class="report-dialog-section-title">Settings</h3>
            <div class="report-settings-list">
              <label class="report-setting-item" for="settingDarkMode">
                <div class="report-setting-copy">
                  <span class="report-setting-name">Dark Mode</span>
                  <span class="report-setting-desc">Switch tables, surfaces, and charts to a dark color palette.</span>
                </div>
                <span class="form-check form-switch mb-0">
                  <input type="checkbox" class="form-check-input" id="settingDarkMode" role="switch"/>
                </span>
              </label>
              <label class="report-setting-item" for="settingTriageMode">
                <div class="report-setting-copy">
                  <span class="report-setting-name">Analyst Triage Mode</span>
                  <span class="report-setting-desc">Show compact host status badges and notes across Hosts, Services, Inventory, and Details (saved in browser localStorage).</span>
                </div>
                <span class="form-check form-switch mb-0">
                  <input type="checkbox" class="form-check-input" id="settingTriageMode" role="switch"/>
                </span>
              </label>
              <div id="triageActionsPanel" class="report-triage-actions" hidden="hidden">
                <span class="report-triage-summary" id="triageSummaryText">0 items triaged</span>
                <div class="report-triage-action-buttons">
                  <button type="button" class="btn btn-sm btn-outline-secondary" id="exportTriageJsonButton">Export JSON</button>
                  <button type="button" class="btn btn-sm btn-outline-secondary" id="exportTriageMarkdownButton">Export Markdown</button>
                  <button type="button" class="btn btn-sm btn-outline-danger" id="clearTriageButton">Clear</button>
                </div>
              </div>
              <label class="report-setting-item" for="settingIncludeDownHosts">
                <div class="report-setting-copy">
                  <span class="report-setting-name">Include Down Hosts</span>
                  <span class="report-setting-desc">Show offline hosts in the Hosts table (hidden by default for large scans).</span>
                </div>
                <span class="form-check form-switch mb-0">
                  <input type="checkbox" class="form-check-input" id="settingIncludeDownHosts" role="switch"/>
                </span>
              </label>
              <label class="report-setting-item" for="settingIncludeUdpOpenFiltered">
                <div class="report-setting-copy">
                  <span class="report-setting-name">Include UDP open|filtered Ports</span>
                  <span class="report-setting-desc">Treat UDP open|filtered ports as open across tables, summary, and charts.</span>
                </div>
                <span class="form-check form-switch mb-0">
                  <input type="checkbox" class="form-check-input" id="settingIncludeUdpOpenFiltered" role="switch"/>
                </span>
              </label>
              <label class="report-setting-item" for="settingMinServiceConf">
                <div class="report-setting-copy">
                  <span class="report-setting-name">Service Confidence Threshold</span>
                  <span class="report-setting-desc">Treat Nmap service names as reliable when <code>service/@conf</code> is greater than this value (recomputes report).</span>
                </div>
                <select id="settingMinServiceConf" class="form-select form-select-sm report-setting-select" aria-label="Minimum Nmap service confidence threshold"/>
              </label>
              <div class="report-setting-item report-setting-item-static">
                <div class="report-setting-copy">
                  <span class="report-setting-name">Tables &amp; Sections</span>
                  <span class="report-setting-desc">Expand all table rows, detail panels, scripts, and charts at once, or collapse them back.</span>
                </div>
                <div class="report-setting-actions">
                  <button type="button" class="btn btn-sm btn-outline-secondary" id="expandAllReportButton">Expand all</button>
                  <button type="button" class="btn btn-sm btn-outline-secondary" id="collapseAllReportButton">Collapse all</button>
                </div>
              </div>
            </div>
          </section>

          <section class="report-dialog-section" aria-labelledby="aboutDialogOverviewTitle">
            <h3 id="aboutDialogOverviewTitle" class="report-dialog-section-title">About</h3>
            <p class="report-dialog-lead">NmapView turns Nmap XML into a single interactive HTML analysis report. It helps you review hosts, open services, service variants, script output, and visualizations in one portable file.</p>
            <p class="report-dialog-note">Tip: Press <kbd class="report-dialog-note-kbd">/</kbd> to search the active table.</p>
            <p class="report-dialog-note">Tip: Click port numbers to open the endpoint in a new browser tab.</p>
            <p class="report-dialog-note">Note: Service names are treated as reliable when Nmap reports <code id="aboutConfThreshold">service/@conf</code>. Lower-confidence matches fall back to <code>unknown</code>.</p>
            <p class="report-dialog-meta"><a class="report-dialog-version-link" id="aboutVersionLink" href="https://github.com/dreizehnutters/NmapView/releases" target="_blank" rel="noopener noreferrer">NmapView</a><span class="report-dialog-meta-separator">·</span><a class="report-dialog-version-link" href="https://nmapview.github.io/" target="_blank" rel="noopener noreferrer">Website</a><span class="report-dialog-meta-separator">·</span><a class="report-dialog-version-link" href="https://github.com/dreizehnutters/NmapView" target="_blank" rel="noopener noreferrer">GitHub</a></p>
          </section>

          <section class="report-dialog-section" aria-labelledby="aboutDialogProjectTitle">
            <h3 id="aboutDialogProjectTitle" class="report-dialog-section-title">Project</h3>
            <div class="report-source-list">
              <div class="report-source-item">
                <div class="report-source-top">
                  <a class="report-source-name" href="https://github.com/dreizehnutters/NmapView" target="_blank" rel="noopener noreferrer">NmapView</a>
                  <span class="report-license-badge">MIT</span>
                </div>
                <p class="report-source-note">Project source, releases, and standalone XSL download.</p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </dialog>
  </xsl:template>

  <xsl:template name="render-report-shell">
    <div id="reportContent" class="container-fluid px-4">
      <div id="reportErrorBanner" class="report-error-banner" role="alert" hidden="hidden"/>
      <div id="summary" class="bg-light p-4 rounded shadow-sm"/>
      <section id="section-scannedhosts" aria-labelledby="scannedhosts"/>
      <section id="section-openservices" aria-labelledby="openservices"/>
      <section id="section-serviceinventory" aria-labelledby="serviceinventory"/>
      <section id="section-onlinehosts" aria-labelledby="onlinehosts"/>
    </div>
  </xsl:template>

  <xsl:template name="render-footer">
    <footer class="report-footer">
      <div class="container-fluid px-4">
        <p class="report-footer-text mb-0">
          <a class="report-footer-link" id="footerVersionLink" href="https://nmapview.github.io/" target="_blank" rel="noopener noreferrer">NmapView</a>
        </p>
      </div>
    </footer>
  </xsl:template>

  <xsl:template name="render-scripts">
    <?include-asset type="js" href="assets/config.js"?>
    <?include-asset type="js" href="assets/utils.js"?>
    <?include-asset type="js" href="assets/model.js"?>
    <?include-asset type="js" href="assets/table-engine.js"?>
    <?include-asset type="js" href="assets/triage.js"?>
    <?include-asset type="js" href="assets/ui-shared.js"?>
    <?include-asset type="js" href="assets/charts.js"?>
    <?include-asset type="js" href="assets/render-sections.js"?>
    <?include-asset type="js" href="assets/app.js"?>
  </xsl:template>
</xsl:stylesheet>
