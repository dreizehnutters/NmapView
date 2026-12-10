<?xml version="1.0" encoding="utf-8"?>
<!--
NmapView XSL
This software must not be used by military or secret service organisations.
Andreas Hontzia (@honze_net) & LRVT (@l4rm4nd) & Fabian Kopp (@dreizehnutters)
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
  <xsl:include href="data.xsl"/>
  <xsl:include href="layout.xsl"/>

  <xsl:template match="/">
    <html lang="en">
      <xsl:call-template name="render-head"/>
      <body class="report-initializing">
        <xsl:call-template name="render-loading-overlay"/>
        <xsl:call-template name="render-navbar"/>
        <xsl:call-template name="render-about-dialog"/>
        <xsl:call-template name="render-report-shell"/>
        <xsl:call-template name="render-footer"/>
        <xsl:call-template name="render-scan-data-json"/>
        <xsl:call-template name="render-scripts"/>
      </body>
    </html>
  </xsl:template>
</xsl:stylesheet>
