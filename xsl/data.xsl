<?xml version="1.0" encoding="utf-8"?>
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
  <xsl:output method="html" encoding="utf-8" indent="yes" doctype-system="about:legacy-compat"/>

  <xsl:template name="json-replace-char">
    <xsl:param name="text"/>
    <xsl:param name="search"/>
    <xsl:param name="replace"/>
    <xsl:choose>
      <xsl:when test="not(contains($text, $search))">
        <xsl:value-of select="$text"/>
      </xsl:when>
      <xsl:when test="string-length($text) &gt; 128">
        <xsl:variable name="mid" select="floor(string-length($text) div 2)"/>
        <xsl:call-template name="json-replace-char">
          <xsl:with-param name="text" select="substring($text, 1, $mid)"/>
          <xsl:with-param name="search" select="$search"/>
          <xsl:with-param name="replace" select="$replace"/>
        </xsl:call-template>
        <xsl:call-template name="json-replace-char">
          <xsl:with-param name="text" select="substring($text, $mid + 1)"/>
          <xsl:with-param name="search" select="$search"/>
          <xsl:with-param name="replace" select="$replace"/>
        </xsl:call-template>
      </xsl:when>
      <xsl:otherwise>
        <xsl:value-of select="substring-before($text, $search)"/>
        <xsl:value-of select="$replace"/>
        <xsl:call-template name="json-replace-char">
          <xsl:with-param name="text" select="substring-after($text, $search)"/>
          <xsl:with-param name="search" select="$search"/>
          <xsl:with-param name="replace" select="$replace"/>
        </xsl:call-template>
      </xsl:otherwise>
    </xsl:choose>
  </xsl:template>

  <xsl:template name="json-string">
    <xsl:param name="value" select="''"/>
    <xsl:variable name="raw" select="string($value)"/>
    <xsl:text>"</xsl:text>
    <xsl:choose>
      <xsl:when test="contains($raw, '\') or contains($raw, '&quot;') or contains($raw, '&#xA;') or contains($raw, '&#xD;') or contains($raw, '&#x9;') or contains($raw, '&lt;')">
        <xsl:variable name="s1">
          <xsl:call-template name="json-replace-char">
            <xsl:with-param name="text" select="$raw"/>
            <xsl:with-param name="search" select="'\'"/>
            <xsl:with-param name="replace" select="'\\'"/>
          </xsl:call-template>
        </xsl:variable>
        <xsl:variable name="s2">
          <xsl:call-template name="json-replace-char">
            <xsl:with-param name="text" select="$s1"/>
            <xsl:with-param name="search" select="'&quot;'"/>
            <xsl:with-param name="replace" select="'\&quot;'"/>
          </xsl:call-template>
        </xsl:variable>
        <xsl:variable name="s3">
          <xsl:call-template name="json-replace-char">
            <xsl:with-param name="text" select="$s2"/>
            <xsl:with-param name="search" select="'&#xA;'"/>
            <xsl:with-param name="replace" select="'\n'"/>
          </xsl:call-template>
        </xsl:variable>
        <xsl:variable name="s4">
          <xsl:call-template name="json-replace-char">
            <xsl:with-param name="text" select="$s3"/>
            <xsl:with-param name="search" select="'&#xD;'"/>
            <xsl:with-param name="replace" select="'\r'"/>
          </xsl:call-template>
        </xsl:variable>
        <xsl:variable name="s5">
          <xsl:call-template name="json-replace-char">
            <xsl:with-param name="text" select="$s4"/>
            <xsl:with-param name="search" select="'&#x9;'"/>
            <xsl:with-param name="replace" select="'\t'"/>
          </xsl:call-template>
        </xsl:variable>
        <xsl:call-template name="json-replace-char">
          <xsl:with-param name="text" select="$s5"/>
          <xsl:with-param name="search" select="'&lt;'"/>
          <xsl:with-param name="replace" select="'\u003c'"/>
        </xsl:call-template>
      </xsl:when>
      <xsl:otherwise>
        <xsl:value-of select="$raw"/>
      </xsl:otherwise>
    </xsl:choose>
    <xsl:text>"</xsl:text>
  </xsl:template>

  <xsl:template name="render-scan-data-json">
    <script id="nmapData" type="application/json">
      <xsl:text>{"meta":{"args":</xsl:text>
      <xsl:call-template name="json-string"><xsl:with-param name="value" select="/nmaprun/@args"/></xsl:call-template>
      <xsl:text>,"version":</xsl:text>
      <xsl:call-template name="json-string"><xsl:with-param name="value" select="/nmaprun/@version"/></xsl:call-template>
      <xsl:text>,"start":</xsl:text>
      <xsl:call-template name="json-string"><xsl:with-param name="value" select="/nmaprun/@start"/></xsl:call-template>
      <xsl:text>,"startstr":</xsl:text>
      <xsl:call-template name="json-string"><xsl:with-param name="value" select="/nmaprun/@startstr"/></xsl:call-template>
      <xsl:text>,"finishedTime":</xsl:text>
      <xsl:call-template name="json-string"><xsl:with-param name="value" select="/nmaprun/runstats/finished/@time"/></xsl:call-template>
      <xsl:text>,"finishedStr":</xsl:text>
      <xsl:call-template name="json-string"><xsl:with-param name="value" select="/nmaprun/runstats/finished/@timestr"/></xsl:call-template>
      <xsl:text>,"runstatsTotal":</xsl:text>
      <xsl:call-template name="json-string"><xsl:with-param name="value" select="/nmaprun/runstats/hosts/@total"/></xsl:call-template>
      <xsl:text>},"hosts":[</xsl:text>
      <xsl:for-each select="/nmaprun/host">
        <xsl:if test="position() &gt; 1"><xsl:text>,</xsl:text></xsl:if>
        <xsl:text>{"state":</xsl:text>
        <xsl:call-template name="json-string"><xsl:with-param name="value" select="status/@state"/></xsl:call-template>
        <xsl:text>,"address":</xsl:text>
        <xsl:call-template name="json-string"><xsl:with-param name="value" select="address[not(@addrtype='mac')][1]/@addr"/></xsl:call-template>
        <xsl:text>,"addresses":[</xsl:text>
        <xsl:for-each select="address[not(@addrtype='mac')]">
          <xsl:if test="position() &gt; 1"><xsl:text>,</xsl:text></xsl:if>
          <xsl:call-template name="json-string"><xsl:with-param name="value" select="@addr"/></xsl:call-template>
        </xsl:for-each>
        <xsl:text>],"mac":</xsl:text>
        <xsl:call-template name="json-string"><xsl:with-param name="value" select="address[@addrtype='mac'][1]/@addr"/></xsl:call-template>
        <xsl:text>,"vendor":</xsl:text>
        <xsl:call-template name="json-string"><xsl:with-param name="value" select="address[@addrtype='mac'][1]/@vendor"/></xsl:call-template>
        <xsl:text>,"uptime":{"seconds":</xsl:text>
        <xsl:call-template name="json-string"><xsl:with-param name="value" select="uptime/@seconds"/></xsl:call-template>
        <xsl:text>,"lastboot":</xsl:text>
        <xsl:call-template name="json-string"><xsl:with-param name="value" select="uptime/@lastboot"/></xsl:call-template>
        <xsl:text>},"distance":</xsl:text>
        <xsl:call-template name="json-string"><xsl:with-param name="value" select="distance/@value"/></xsl:call-template>
        <xsl:text>,"hostnames":[</xsl:text>
        <xsl:for-each select="hostnames/hostname">
          <xsl:if test="position() &gt; 1"><xsl:text>,</xsl:text></xsl:if>
          <xsl:text>{"name":</xsl:text>
          <xsl:call-template name="json-string"><xsl:with-param name="value" select="@name"/></xsl:call-template>
          <xsl:text>,"type":</xsl:text>
          <xsl:call-template name="json-string"><xsl:with-param name="value" select="@type"/></xsl:call-template>
          <xsl:text>}</xsl:text>
        </xsl:for-each>
        <xsl:text>],"osMatches":[</xsl:text>
        <xsl:for-each select="os/osmatch">
          <xsl:if test="position() &gt; 1"><xsl:text>,</xsl:text></xsl:if>
          <xsl:text>{"name":</xsl:text>
          <xsl:call-template name="json-string"><xsl:with-param name="value" select="@name"/></xsl:call-template>
          <xsl:text>,"accuracy":</xsl:text>
          <xsl:call-template name="json-string"><xsl:with-param name="value" select="@accuracy"/></xsl:call-template>
          <xsl:text>,"classes":[</xsl:text>
          <xsl:for-each select="osclass">
            <xsl:if test="position() &gt; 1"><xsl:text>,</xsl:text></xsl:if>
            <xsl:text>{"type":</xsl:text>
            <xsl:call-template name="json-string"><xsl:with-param name="value" select="@type"/></xsl:call-template>
            <xsl:text>,"vendor":</xsl:text>
            <xsl:call-template name="json-string"><xsl:with-param name="value" select="@vendor"/></xsl:call-template>
            <xsl:text>,"osfamily":</xsl:text>
            <xsl:call-template name="json-string"><xsl:with-param name="value" select="@osfamily"/></xsl:call-template>
            <xsl:text>,"osgen":</xsl:text>
            <xsl:call-template name="json-string"><xsl:with-param name="value" select="@osgen"/></xsl:call-template>
            <xsl:text>,"accuracy":</xsl:text>
            <xsl:call-template name="json-string"><xsl:with-param name="value" select="@accuracy"/></xsl:call-template>
            <xsl:text>,"cpes":[</xsl:text>
            <xsl:for-each select="cpe">
              <xsl:if test="position() &gt; 1"><xsl:text>,</xsl:text></xsl:if>
              <xsl:call-template name="json-string"><xsl:with-param name="value" select="."/></xsl:call-template>
            </xsl:for-each>
            <xsl:text>]}</xsl:text>
          </xsl:for-each>
          <xsl:text>]}</xsl:text>
        </xsl:for-each>
        <xsl:text>],"ports":[</xsl:text>
        <xsl:for-each select="ports/port">
          <xsl:if test="position() &gt; 1"><xsl:text>,</xsl:text></xsl:if>
          <xsl:text>{"portid":</xsl:text>
          <xsl:call-template name="json-string"><xsl:with-param name="value" select="@portid"/></xsl:call-template>
          <xsl:text>,"protocol":</xsl:text>
          <xsl:call-template name="json-string"><xsl:with-param name="value" select="@protocol"/></xsl:call-template>
          <xsl:text>,"state":</xsl:text>
          <xsl:call-template name="json-string"><xsl:with-param name="value" select="state/@state"/></xsl:call-template>
          <xsl:text>,"reason":</xsl:text>
          <xsl:call-template name="json-string"><xsl:with-param name="value" select="state/@reason"/></xsl:call-template>
          <xsl:text>,"service":{"name":</xsl:text>
          <xsl:call-template name="json-string"><xsl:with-param name="value" select="service/@name"/></xsl:call-template>
          <xsl:text>,"conf":</xsl:text>
          <xsl:call-template name="json-string"><xsl:with-param name="value" select="service/@conf"/></xsl:call-template>
          <xsl:text>,"tunnel":</xsl:text>
          <xsl:call-template name="json-string"><xsl:with-param name="value" select="service/@tunnel"/></xsl:call-template>
          <xsl:text>,"product":</xsl:text>
          <xsl:call-template name="json-string"><xsl:with-param name="value" select="service/@product"/></xsl:call-template>
          <xsl:text>,"version":</xsl:text>
          <xsl:call-template name="json-string"><xsl:with-param name="value" select="service/@version"/></xsl:call-template>
          <xsl:text>,"extrainfo":</xsl:text>
          <xsl:call-template name="json-string"><xsl:with-param name="value" select="service/@extrainfo"/></xsl:call-template>
          <xsl:text>,"cpes":[</xsl:text>
          <xsl:for-each select="service/cpe">
            <xsl:if test="position() &gt; 1"><xsl:text>,</xsl:text></xsl:if>
            <xsl:call-template name="json-string"><xsl:with-param name="value" select="."/></xsl:call-template>
          </xsl:for-each>
          <xsl:text>]},"scripts":[</xsl:text>
          <xsl:for-each select="script">
            <xsl:if test="position() &gt; 1"><xsl:text>,</xsl:text></xsl:if>
            <xsl:text>{"id":</xsl:text>
            <xsl:call-template name="json-string"><xsl:with-param name="value" select="@id"/></xsl:call-template>
            <xsl:text>,"output":</xsl:text>
            <xsl:call-template name="json-string"><xsl:with-param name="value" select="@output"/></xsl:call-template>
            <xsl:if test="elem[@key='title']">
              <xsl:text>,"httpTitle":</xsl:text>
              <xsl:call-template name="json-string"><xsl:with-param name="value" select="elem[@key='title'][1]"/></xsl:call-template>
            </xsl:if>
            <xsl:if test="elem[@key='redirect_url']">
              <xsl:text>,"redirectUrl":</xsl:text>
              <xsl:call-template name="json-string"><xsl:with-param name="value" select="elem[@key='redirect_url'][1]"/></xsl:call-template>
            </xsl:if>
            <xsl:if test="@id='http-server-header' and elem">
              <xsl:text>,"serverHeader":</xsl:text>
              <xsl:call-template name="json-string"><xsl:with-param name="value" select="elem[1]"/></xsl:call-template>
            </xsl:if>
            <xsl:if test="@id='fingerprint-strings' and elem[@key='GetRequest']">
              <xsl:text>,"getRequest":</xsl:text>
              <xsl:call-template name="json-string"><xsl:with-param name="value" select="elem[@key='GetRequest'][1]"/></xsl:call-template>
            </xsl:if>
            <xsl:if test="@id='ssl-cert'">
              <xsl:text>,"cert":{"subjectCn":</xsl:text>
              <xsl:call-template name="json-string"><xsl:with-param name="value" select="table[@key='subject']/elem[@key='commonName']"/></xsl:call-template>
              <xsl:text>,"subjectOrg":</xsl:text>
              <xsl:call-template name="json-string"><xsl:with-param name="value" select="table[@key='subject']/elem[@key='organizationName']"/></xsl:call-template>
              <xsl:text>,"issuerCn":</xsl:text>
              <xsl:call-template name="json-string"><xsl:with-param name="value" select="table[@key='issuer']/elem[@key='commonName']"/></xsl:call-template>
              <xsl:text>,"issuerOrg":</xsl:text>
              <xsl:call-template name="json-string"><xsl:with-param name="value" select="table[@key='issuer']/elem[@key='organizationName']"/></xsl:call-template>
              <xsl:text>,"validFrom":</xsl:text>
              <xsl:call-template name="json-string"><xsl:with-param name="value" select="table[@key='validity']/elem[@key='notBefore']"/></xsl:call-template>
              <xsl:text>,"validTo":</xsl:text>
              <xsl:call-template name="json-string"><xsl:with-param name="value" select="table[@key='validity']/elem[@key='notAfter']"/></xsl:call-template>
              <xsl:text>}</xsl:text>
            </xsl:if>
            <xsl:if test="elem[@key='change']">
              <xsl:text>,"diff":{"change":</xsl:text>
              <xsl:call-template name="json-string"><xsl:with-param name="value" select="elem[@key='change'][1]"/></xsl:call-template>
              <xsl:text>,"scope":</xsl:text>
              <xsl:call-template name="json-string"><xsl:with-param name="value" select="elem[@key='scope'][1]"/></xsl:call-template>
              <xsl:text>,"before":</xsl:text>
              <xsl:call-template name="json-string"><xsl:with-param name="value" select="elem[@key='before'][1]"/></xsl:call-template>
              <xsl:text>,"after":</xsl:text>
              <xsl:call-template name="json-string"><xsl:with-param name="value" select="elem[@key='after'][1]"/></xsl:call-template>
              <xsl:text>}</xsl:text>
            </xsl:if>
            <xsl:text>}</xsl:text>
          </xsl:for-each>
          <xsl:text>]}</xsl:text>
        </xsl:for-each>
        <xsl:text>],"hostscripts":[</xsl:text>
        <xsl:for-each select="hostscript/script">
          <xsl:if test="position() &gt; 1"><xsl:text>,</xsl:text></xsl:if>
          <xsl:text>{"id":</xsl:text>
          <xsl:call-template name="json-string"><xsl:with-param name="value" select="@id"/></xsl:call-template>
          <xsl:text>,"output":</xsl:text>
          <xsl:call-template name="json-string"><xsl:with-param name="value" select="@output"/></xsl:call-template>
          <xsl:if test="elem[@key='host_change']">
            <xsl:text>,"diff":{"hostChange":</xsl:text>
            <xsl:call-template name="json-string"><xsl:with-param name="value" select="elem[@key='host_change'][1]"/></xsl:call-template>
            <xsl:text>,"portsAdded":</xsl:text>
            <xsl:call-template name="json-string"><xsl:with-param name="value" select="elem[@key='ports_added'][1]"/></xsl:call-template>
            <xsl:text>,"portsRemoved":</xsl:text>
            <xsl:call-template name="json-string"><xsl:with-param name="value" select="elem[@key='ports_removed'][1]"/></xsl:call-template>
            <xsl:text>,"portsChanged":</xsl:text>
            <xsl:call-template name="json-string"><xsl:with-param name="value" select="elem[@key='ports_changed'][1]"/></xsl:call-template>
            <xsl:text>}</xsl:text>
          </xsl:if>
          <xsl:text>}</xsl:text>
        </xsl:for-each>
        <xsl:text>]}</xsl:text>
      </xsl:for-each>
      <xsl:text>]}</xsl:text>
    </script>
  </xsl:template>
</xsl:stylesheet>
