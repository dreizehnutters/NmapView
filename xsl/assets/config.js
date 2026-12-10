(function (root) {
  "use strict";

  const NmapView = (root.NmapView = root.NmapView || {});

  const CONFIG = Object.freeze({
    APP_VERSION: "v4.0",
    MIN_SERVICE_CONF: 5,
    UNKNOWN_SERVICE_NAME: "unknown",
    CERT_EXPIRING_SOON_DAYS: 30,
    CERT_LONG_LIVED_YEARS: 10,
    UNCOMMON_PORT_PERCENTILE: 0.95,
    VULNERS_COMPACT_LIMIT: 3,
    DENSITY_STORAGE_KEY: "nmapview-table-density",
    THEME_STORAGE_KEY: "nmapview-theme",
    TRIAGE_ENABLED_STORAGE_KEY: "nmapview-triage-enabled",
    TRIAGE_DATA_STORAGE_PREFIX: "nmapview-triage-",
    TRIAGE_STATUSES: Object.freeze(["", "interesting", "reviewed", "flagged"]),
    TRIAGE_STATUS_LABELS: Object.freeze({
      "": "—",
      interesting: "Interesting",
      reviewed: "Reviewed",
      flagged: "Flagged"
    }),
    SCROLL_HEADER_OFFSET: 60,
    SUPPRESSED_RAW_HTTP_SCRIPTS: Object.freeze([
      "http-title",
      "http-server-header",
      "http-headers",
      "fingerprint-strings"
    ]),
    HOST_SCRIPT_PORT_RULES: Object.freeze([
      Object.freeze({
        prefixes: Object.freeze(["smb-", "smb2-", "nbstat", "msrpc-"]),
        ports: Object.freeze([445, 139, 137]),
        services: Object.freeze(["microsoft-ds", "netbios-ssn", "netbios-ns", "smb", "cifs"])
      }),
      Object.freeze({
        prefixes: Object.freeze(["rdp-"]),
        ports: Object.freeze([3389]),
        services: Object.freeze(["ms-wbt-server", "rdp"])
      }),
      Object.freeze({
        prefixes: Object.freeze(["ms-sql-"]),
        ports: Object.freeze([1433, 1434]),
        services: Object.freeze(["ms-sql", "ms-sql-s", "ms-sql-m"])
      }),
      Object.freeze({
        prefixes: Object.freeze(["ldap-"]),
        ports: Object.freeze([389, 636, 3268, 3269]),
        services: Object.freeze(["ldap", "ldaps", "globalcatldap"])
      }),
      Object.freeze({
        prefixes: Object.freeze(["nfs-", "rpc-"]),
        ports: Object.freeze([111, 2049]),
        services: Object.freeze(["rpcbind", "nfs"])
      }),
      Object.freeze({
        prefixes: Object.freeze(["snmp-"]),
        ports: Object.freeze([161, 162]),
        services: Object.freeze(["snmp"])
      }),
      Object.freeze({
        prefixes: Object.freeze(["dns-"]),
        ports: Object.freeze([53]),
        services: Object.freeze(["domain", "dns"])
      }),
      Object.freeze({
        prefixes: Object.freeze(["ntp-"]),
        ports: Object.freeze([123]),
        services: Object.freeze(["ntp"])
      }),
      Object.freeze({
        prefixes: Object.freeze(["http-"]),
        ports: Object.freeze([80, 443, 8080, 8443]),
        services: Object.freeze(["http", "https", "http-alt", "https-alt", "http-proxy"])
      })
    ]),
    NVD_CPE_BASE_URL: "https://nvd.nist.gov/vuln/search/results?form_type=Advanced&cves=on&cpe_version=",
    PENTESTFACTORY_CPE_BASE_URL: "https://cve.pentestfactory.de/?cpe=",
    VULNERS_URL_REGEX: /^https:\/\/vulners\.com\/[^\s"'<>@]+\/[^\s"'<>@]+$/,
    SSH_HOSTKEY_BLOB_REGEX: /^\s*(ssh-rsa|ssh-dss|ssh-ed25519|ecdsa-sha2-[^\s]+|sk-ssh-ed25519[^\s]*|sk-ecdsa-sha2-[^\s]+)\s+/i,
    OS_FAMILY_COLORS: Object.freeze({
      linux: "#3b82f6",
      windows: "#10b981",
      bsd: "#f59e0b",
      macos: "#8b5cf6",
      network: "#06b6d4",
      unknown: "#64748b"
    }),
    OS_FAMILY_LIGHT_COLORS: Object.freeze({
      linux: "#dbeafe",
      windows: "#d1fae5",
      bsd: "#fef3c7",
      macos: "#ede9fe",
      network: "#cffafe",
      unknown: "#e2e8f0"
    }),
    TABLE_EXPORT_NAMES: Object.freeze({
      "#table-services": "nmapview-services",
      "#table-overview": "nmapview-hosts"
    }),
    TABLE_DEFAULT_ORDERS: Object.freeze({
      "#table-services": Object.freeze([[2, "asc"], [1, "asc"]]),
      "#service-inventory": Object.freeze([[0, "desc"]])
    }),
    SECTION_TABLE_SELECTORS: Object.freeze({
      "#scannedhosts": "#table-overview",
      "#openservices": "#table-services",
      "#serviceinventory": "#service-inventory"
    }),
    TABLE_SECTION_IDS: Object.freeze({
      "#table-services": "openservices",
      "#table-overview": "scannedhosts",
      "#service-inventory": "serviceinventory"
    }),
    NUMERIC_COLUMN_HEADERS: Object.freeze([
      "Port",
      "Count",
      "Host Count",
      "Uptime (est.)",
      "Hops",
      "Rarity",
      "TCP Ports",
      "UDP Ports"
    ])
  });

  NmapView.CONFIG = CONFIG;
})(typeof globalThis !== "undefined" ? globalThis : window);
