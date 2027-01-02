/** @format */

// ==UserScript==
// @name         better-newkeys
// @namespace    https://github.com/Lumikeiju/openstreetmap
// @version      1.8.4
// @description  Review OSM Latest Keys, open single-use keys on OpenStreetMap, and customize the Overpass server, theme, and table font.
// @match        https://osm.janmichel.eu/taginfo/newkeys.htm
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_openInTab
// @grant        GM_xmlhttpRequest
// @connect      overpass-api.de
// @connect      api.fairwaymapper.com
// @run-at       document-idle
// @noframes
// ==/UserScript==

(function () {
  "use strict";

  const DEFAULT_SERVER = "https://overpass-api.de";
  const SERVER_STORAGE_KEY = "overpass-server";
  const THEME_STORAGE_KEY = "theme";
  const MONOSPACE_STORAGE_KEY = "monospace";
  const LEGACY_ADDRESSED_KEYS_STORAGE_KEY = "addressed-keys";
  const ADDRESSED_KEY_STORAGE_PREFIX = "addressed-key:";
  const LIGHT_THEME = "light";
  const DARK_THEME = "dark";
  const DEFAULT_MONOSPACE = true;
  const NEXT_FONT = "atkinson-hyperlegible-next";
  const MONOSPACE_FONT = "atkinson-hyperlegible-mono";
  const ORIGINAL_OVERPASS_HOST = "overpass-api.de";
  const LOOKUP_TIMEOUT_MS = 20000;
  const CONTROL_ID = "better-newkeys-overpass-server";
  const THEME_TOGGLE_ID = "better-newkeys-theme-toggle";
  const MONOSPACE_TOGGLE_ID = "better-newkeys-monospace-toggle";
  const ADDRESSED_COLUMN_CLASS = "better-newkeys-addressed-column";
  const ADDRESSED_SAVE_ERROR = "Could not save the addressed mark. Try again.";
  const CREDITS_ID = "better-newkeys-credits";
  const COLUMN_LABELS = ["Key", "Count", "First Seen", "Last Seen", "Editor"];
  // Build each drawing once. Clones stay inline even when image loads are blocked.
  const ICONS = {
    level0: createIcon(
      "M3.5 2.5h11q2 0 2 2v9q0 2-2 2h-11q-2 0-2-2v-9q0-2 2-2Z M5 6.5 7.5 9 5 11.5 M10 11.5h3"
    ),
    josm: createIcon(
      "M2 16l1-4 9.5-9.5a2.12 2.12 0 0 1 3 3L6 15Z M10.5 4.5l3 3 M10.5 15.5H16"
    ),
    turbo: createIcon("M10.5 1.5 2.75 10h5.5l-.75 6.5L15.25 8h-5.5Z"),
    osm: createIcon("M1.5 4l5-2 5 2 5-2v12l-5 2-5-2-5 2Z M6.5 2v12 M11.5 4v12"),
    server: createIcon(
      "M3 2h12q1.5 0 1.5 1.5V6q0 1.5-1.5 1.5H3Q1.5 7.5 1.5 6V3.5Q1.5 2 3 2Z " +
      "M3 10.5h12q1.5 0 1.5 1.5v2.5q0 1.5-1.5 1.5H3q-1.5 0-1.5-1.5V12q0-1.5 1.5-1.5Z " +
      "M4.5 4.75H5 M4.5 13.25H5"
    )
  };
  const EDITORS = new Map([
    ["L", { name: "Level0", icon: "level0" }],
    ["J", { name: "JOSM", icon: "josm" }],
    ["O", { name: "Overpass Turbo", icon: "turbo" }]
  ]);
  const LEVEL0_HOST = "level0.osmz.ru";
  const INTERPRETER_PATH = "/api/interpreter";
  const LEGACY_XAPI_PATH = "/api/xapi_meta";
  const LEVEL0_SUPPORTED_ENDPOINTS = [
    /^overpass\.osm\.rambler\.ru\/cgi\/interpreter$/,
    /^overpass-api\.de\/api\/interpreter$/,
    /^api\.openstreetmap\.fr\/oapi\/interpreter$/,
    /^overpass\.openstreetmap\.ie\/api\/interpreter$/,
    /^dev\.overpass-api\.de\/[a-z0-9_]+\/interpreter$/,
    /^overpass\.private\.coffee\/api\/interpreter$/,
    /^overpass\.osm\.jp\/api\/interpreter$/,
    /^maps\.mail\.ru\/osm\/tools\/overpass\/api\/interpreter$/
  ];
  const originalEditorHrefs = new WeakMap();

  function isHttpUrl(url) {
    return url.protocol === "http:" || url.protocol === "https:";
  }

  function parseUrl(value, base) {
    try {
      return new URL(value, base);
    } catch {
      return null;
    }
  }

  function normalizeServer(value) {
    const server = typeof value === "string" ? value.trim() : "";
    const serverUrl = parseUrl(server);

    if (
      !serverUrl ||
      !/^https?:\/\/[^/?#]/i.test(server) ||
      /[\u0000-\u0020\u007f\\]/.test(server)
    ) {
      throw new TypeError("Enter a complete HTTP or HTTPS Overpass URL.");
    }
    if (serverUrl.username || serverUrl.password) {
      throw new TypeError(
        "Remove the username and password from the Overpass URL."
      );
    }
    if (serverUrl.searchParams.has("data")) {
      throw new TypeError("Remove the data parameter from the Overpass URL.");
    }

    return server;
  }

  function isLevel0CompatibleEndpoint(endpoint) {
    return (
      !endpoint.port &&
      LEVEL0_SUPPORTED_ENDPOINTS.some((pattern) =>
        pattern.test(`${endpoint.hostname}${endpoint.pathname}`)
      )
    );
  }

  function getServerInterpreter(server) {
    const endpoint = new URL(server);
    const serverPath = endpoint.pathname.replace(/\/+$/, "");
    endpoint.pathname = serverPath;

    if (!/\/interpreter$/i.test(serverPath)) {
      endpoint.pathname = `${serverPath}/interpreter`;
      // Keep the existing prefix convention for proxies and custom mounts.
      if (
        !/\/(?:api|oapi|cgi)$/i.test(serverPath) &&
        !isLevel0CompatibleEndpoint(endpoint)
      ) {
        endpoint.pathname = `${serverPath}${INTERPRETER_PATH}`;
      }
    }

    return endpoint;
  }

  function createServerEndpoint(interpreter, originalEndpoint) {
    const endpoint = new URL(interpreter);
    const serverSearch = endpoint.search;
    if (originalEndpoint.search) {
      // Keep any leading data= parameter ahead of the configured options.
      endpoint.search = serverSearch
        ? `${originalEndpoint.search}&${serverSearch.slice(1)}`
        : originalEndpoint.search;
    }
    endpoint.hash ||= originalEndpoint.hash;
    return endpoint.href;
  }

  function isOriginalOverpassEndpoint(url, path = INTERPRETER_PATH) {
    return (
      url?.hostname === ORIGINAL_OVERPASS_HOST &&
      !url.port &&
      !url.username &&
      !url.password &&
      isHttpUrl(url) &&
      url.pathname === path
    );
  }

  function getLevel0OverpassEndpoint(linkUrl) {
    const value = linkUrl.searchParams.get("url");
    const endpoint = value ? parseUrl(value) : null;
    if (!isOriginalOverpassEndpoint(endpoint)) {
      return null;
    }

    const queries = endpoint.searchParams.getAll("data");
    if (queries.length !== 1 || !queries[0].trim()) {
      return null;
    }

    // Level0 recognizes a literal data= at the start of the query string.
    const parameters = endpoint.search.slice(1).split("&");
    const dataIndex = parameters.findIndex((part) => part.startsWith("data="));
    if (dataIndex === -1) {
      return null;
    }
    if (dataIndex > 0) {
      const [query] = parameters.splice(dataIndex, 1);
      endpoint.search = [query, ...parameters].join("&");
    }
    return endpoint;
  }

  function readJosmImport(url) {
    // JOSM treats everything following url= as the nested URL.
    const query = url.search;
    const urlStart = query.startsWith("?url=") ? 0 : query.indexOf("&url=");
    if (urlStart === -1) {
      return null;
    }
    const options = query.slice(1, urlStart);
    const encodedUrl = query.slice(urlStart + "&url=".length);
    try {
      const value = decodeURIComponent(encodedUrl.replaceAll("+", " "));
      return { options, endpoint: parseUrl(value) };
    } catch {
      return null;
    }
  }

  function isLevel0Link(url) {
    return url.hostname === LEVEL0_HOST && !url.port;
  }

  function isJosmImportLink(url) {
    return (
      url.port === "8111" &&
      url.pathname === "/import" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    );
  }

  function readEditorLink(link) {
    const href = originalEditorHrefs.get(link) ?? link.getAttribute("href");
    const url = href ? parseUrl(href, document.baseURI) : null;

    if (!url || !isHttpUrl(url) || url.username || url.password) {
      return null;
    }

    return { link, href, url };
  }

  function getEditorColumnIndex(table) {
    const headerRow = table.querySelector("thead tr");

    if (!headerRow) {
      return -1;
    }

    return Array.from(headerRow.cells).findIndex(
      (cell) => cell.textContent.trim() === "Editor"
    );
  }

  function rewriteEditorLinks(editorSurface, server) {
    const editorColumnIndex = getEditorColumnIndex(editorSurface);

    if (editorColumnIndex === -1) {
      return { rewrittenLinkCount: 0, skippedLevel0LinkCount: 0 };
    }

    let rewrittenLinkCount = 0;
    let skippedLevel0LinkCount = 0;
    const interpreter = getServerInterpreter(server);
    const level0Compatible = isLevel0CompatibleEndpoint(interpreter);

    editorSurface.querySelectorAll("tbody tr").forEach((row) => {
      const editorCell = row.cells[editorColumnIndex];

      if (!editorCell) {
        return;
      }

      const editorLinks = [];
      let level0Endpoint;
      for (const link of editorCell.querySelectorAll("a")) {
        const original = readEditorLink(link);
        if (original) {
          if (isLevel0Link(original.url)) {
            const endpoint = getLevel0OverpassEndpoint(original.url);
            if (endpoint) {
              original.level0Endpoint = endpoint;
              level0Endpoint ??= endpoint;
            }
          }
          editorLinks.push(original);
        }
      }

      for (const original of editorLinks) {
        const { link, href, url } = original;
        let rewrittenHref;

        if (original.level0Endpoint) {
          if (!level0Compatible) {
            if (link.getAttribute("href") !== href) {
              link.setAttribute("href", href);
            }
            skippedLevel0LinkCount += 1;
            continue;
          }
          url.searchParams.set(
            "url",
            createServerEndpoint(interpreter, original.level0Endpoint)
          );
          rewrittenHref = url.href;
        } else if (isJosmImportLink(url)) {
          const request = readJosmImport(url);
          if (!request) {
            continue;
          }
          // The upstream JOSM link uses legacy XAPI. Reuse the row's XML query.
          const endpoint = isOriginalOverpassEndpoint(
            request.endpoint,
            LEGACY_XAPI_PATH
          )
            ? level0Endpoint
            : request.endpoint;
          if (!isOriginalOverpassEndpoint(endpoint)) {
            continue;
          }
          const nestedUrl = encodeURIComponent(
            createServerEndpoint(interpreter, endpoint)
          );
          const options = request.options ? `${request.options}&` : "";
          url.search = `?${options}url=${nestedUrl}`;
          rewrittenHref = url.href;
        } else if (isOriginalOverpassEndpoint(url)) {
          rewrittenHref = createServerEndpoint(interpreter, url);
        } else {
          continue;
        }

        originalEditorHrefs.set(link, href);
        if (link.getAttribute("href") !== rewrittenHref) {
          link.setAttribute("href", rewrittenHref);
        }
        rewrittenLinkCount += 1;
      }
    });

    return { rewrittenLinkCount, skippedLevel0LinkCount };
  }

  function upgradePublicLinks(table) {
    const publicHosts = new Set([
      "taginfo.openstreetmap.org",
      "overpass-turbo.eu"
    ]);

    for (const link of table.querySelectorAll("a[href]")) {
      const url = parseUrl(link.getAttribute("href"), document.baseURI);
      if (
        url?.protocol === "http:" &&
        publicHosts.has(url.hostname) &&
        !url.port &&
        !url.username &&
        !url.password
      ) {
        url.protocol = "https:";
        link.href = url.href;
      }
    }
  }

  function createIcon(d) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const path = document.createElementNS(svg.namespaceURI, "path");
    svg.classList.add("better-newkeys-icon");
    svg.setAttribute("viewBox", "0 0 18 18");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    path.setAttribute("d", d);
    svg.append(path);
    return svg;
  }

  function labelEditorLinks(table) {
    const editorColumnIndex = getEditorColumnIndex(table);
    for (const row of table.tBodies[0].rows) {
      const cell = row.cells[editorColumnIndex];
      if (!cell) {
        continue;
      }

      for (const link of cell.querySelectorAll("a")) {
        const match = link.textContent.trim().match(/^\(([^()]+)\)$/);
        if (!match) {
          continue;
        }

        const shortcut = match[1];
        if (shortcut === "T") {
          link.remove();
          continue;
        }
        const editor = EDITORS.get(shortcut);
        if (editor) {
          link.replaceChildren(ICONS[editor.icon].cloneNode(true));
          link.dataset.betterNewkeysIcon = editor.icon;
          link.setAttribute("aria-label", editor.name);
          link.title = editor.name;
        }
      }
    }
  }

  function createAppearanceToggle(id, text, checked, save) {
    const label = document.createElement("label");
    const toggle = document.createElement("input");
    label.className = "better-newkeys-appearance-toggle";
    label.htmlFor = id;
    toggle.id = id;
    toggle.type = "checkbox";
    toggle.checked = checked;
    toggle.setAttribute("role", "switch");
    toggle.addEventListener("change", () => {
      if (!save(toggle.checked)) {
        toggle.checked = !toggle.checked;
      }
    });
    label.append(text, toggle);
    return label;
  }

  function addServerControl(editorSurface, settings, status) {
    const form = document.createElement("form");
    const label = document.createElement("label");
    const input = document.createElement("input");
    const saveButton = document.createElement("button");
    const appearanceToggles = document.createElement("div");

    form.id = CONTROL_ID;

    label.htmlFor = "better-newkeys-overpass-server-input";
    label.append(ICONS.server.cloneNode(true), "Overpass server");
    label.title = "Used for OpenStreetMap lookups, JOSM, and Level0";

    input.id = "better-newkeys-overpass-server-input";
    input.type = "text";
    input.value = settings.server;
    input.autocomplete = "url";
    input.inputMode = "url";
    input.placeholder = "https://overpass.example/api/interpreter";
    input.spellcheck = false;

    saveButton.type = "submit";
    saveButton.textContent = "Save";

    appearanceToggles.className = "better-newkeys-appearance-toggles";
    appearanceToggles.setAttribute("role", "group");
    appearanceToggles.setAttribute("aria-label", "Appearance");
    appearanceToggles.append(
      createAppearanceToggle(
        THEME_TOGGLE_ID,
        "Dark mode",
        settings.theme === DARK_THEME,
        (enabled) => {
          const theme = enabled ? DARK_THEME : LIGHT_THEME;
          if (!saveSetting(THEME_STORAGE_KEY, theme)) {
            return false;
          }
          applyTheme(theme);
          return true;
        }
      ),
      createAppearanceToggle(
        MONOSPACE_TOGGLE_ID,
        "Monospace",
        settings.monospace,
        (enabled) => {
          if (!saveSetting(MONOSPACE_STORAGE_KEY, enabled)) {
            return false;
          }
          applyTableFont(enabled);
          return true;
        }
      )
    );

    form.append(label, input, saveButton, appearanceToggles, status.output);
    editorSurface.before(form);

    input.addEventListener("input", () => {
      input.setCustomValidity("");
    });

    function saveSetting(key, value) {
      try {
        GM_setValue(key, value);
      } catch {
        status.message.textContent = "Could not save the setting. Try again.";
        return false;
      }
      status.message.textContent = "";
      return true;
    }

    function applyServer(server, showSavedMessage) {
      const { rewrittenLinkCount, skippedLevel0LinkCount } = rewriteEditorLinks(
        editorSurface,
        server
      );
      if (showSavedMessage) {
        status.message.textContent = rewrittenLinkCount === 1
          ? "Saved. 1 editor link uses this server."
          : `Saved. ${rewrittenLinkCount} editor links use this server.`;
      }
      status.serverNotice.textContent = skippedLevel0LinkCount
        ? "Level0 keeps its original server because it cannot load this endpoint."
        : "";
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();

      let server;

      try {
        server = normalizeServer(input.value);
      } catch (error) {
        input.setCustomValidity(error.message);
        input.reportValidity();
        return;
      }

      input.setCustomValidity("");
      if (!saveSetting(SERVER_STORAGE_KEY, server)) {
        return;
      }

      settings.server = server;
      input.value = server;
      applyServer(server, true);
    });

    applyServer(settings.server, false);
  }

  function readStoredValue(key, fallback) {
    try {
      return GM_getValue(key, fallback);
    } catch {
      return fallback;
    }
  }

  function getSavedServer() {
    try {
      const value = readStoredValue(SERVER_STORAGE_KEY, DEFAULT_SERVER);
      return normalizeServer(value);
    } catch {
      return DEFAULT_SERVER;
    }
  }

  function getSavedSettings() {
    const theme = readStoredValue(THEME_STORAGE_KEY, DARK_THEME);
    const monospace = readStoredValue(MONOSPACE_STORAGE_KEY, DEFAULT_MONOSPACE);

    return {
      server: getSavedServer(),
      theme: theme === LIGHT_THEME ? LIGHT_THEME : DARK_THEME,
      monospace: typeof monospace === "boolean" ? monospace : DEFAULT_MONOSPACE
    };
  }

  function applyTheme(theme) {
    document.documentElement.dataset.betterNewkeysTheme = theme;
  }

  function applyTableFont(monospace) {
    document.documentElement.dataset.betterNewkeysTableFont = monospace
      ? MONOSPACE_FONT
      : NEXT_FONT;
  }

  function bindAddressedCheckboxes(key, checkboxes, wasAddressed, message) {
    // Preserve old marks as defaults. Each explicit choice, including false,
    // belongs to a single key so independent tabs cannot overwrite other keys.
    const storageKey = ADDRESSED_KEY_STORAGE_PREFIX + key;
    let addressed = wasAddressed;

    function showAddressed(value) {
      addressed = typeof value === "boolean" ? value : wasAddressed;
      checkboxes.forEach((checkbox) => {
        checkbox.checked = addressed;
      });
    }

    function refresh() {
      showAddressed(readStoredValue(storageKey, addressed));
    }

    let refreshOnFocus;
    try {
      GM_addValueChangeListener(storageKey, (_key, _oldValue, value, remote) => {
        if (remote) {
          showAddressed(value);
        }
      });
    } catch {
      // A missing listener must not prevent the table or settings from loading.
      refreshOnFocus = refresh;
    }
    refresh();

    checkboxes.forEach((checkbox) => {
      checkbox.addEventListener("change", () => {
        const checked = checkbox.checked;

        try {
          GM_setValue(storageKey, checked);
        } catch {
          showAddressed(addressed);
          message.textContent = ADDRESSED_SAVE_ERROR;
          return;
        }

        showAddressed(checked);
        if (message.textContent === ADDRESSED_SAVE_ERROR) {
          message.textContent = "";
        }
      });
    });
    return refreshOnFocus;
  }

  // Only display our own messages. Request errors can include a private server URL.
  class LookupError extends Error {}

  function checkLookupStatus(status) {
    if (status >= 200 && status < 300) {
      return;
    }
    if (status === 401 || status === 403) {
      throw new LookupError(`Check Overpass access (HTTP ${status}).`);
    }
    if (status === 429) {
      throw new LookupError("Overpass rate limit (HTTP 429). Try later.");
    }
    throw new LookupError(`Overpass error (HTTP ${status}).`);
  }

  async function queryOverpass(endpoint, query) {
    // The saved server may require POST or disallow page requests from Latest Keys.
    const result = await new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: "POST",
        url: endpoint.href,
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          // Extension requests can lack the browser referrer used to identify clients.
          "User-Agent": "Better-NewKeys (https://github.com/lumikeiju/openstreetmap)"
        },
        data: new URLSearchParams({ data: query }).toString(),
        anonymous: true,
        timeout: LOOKUP_TIMEOUT_MS,
        onload: resolve,
        onerror: reject,
        onabort: reject,
        ontimeout: () => reject(new DOMException("", "TimeoutError"))
      });
    });
    checkLookupStatus(result.status);
    return JSON.parse(result.responseText);
  }

  async function findSingleElement(server, key) {
    // A second match means the count is stale. Only count objects with the key.
    const query = `[out:json][timeout:15];nwr[${JSON.stringify(key)}];out ids 2;`;
    const result = await queryOverpass(getServerInterpreter(server), query);
    if (result?.remark || !Array.isArray(result?.elements)) {
      throw new LookupError("Incomplete Overpass response.");
    }
    const { elements } = result;
    if (elements.length !== 1) {
      return null;
    }
    const { type, id } = elements[0] ?? {};
    if (
      !["node", "way", "relation"].includes(type) ||
      !Number.isSafeInteger(id) ||
      id <= 0
    ) {
      throw new LookupError("Invalid element in Overpass response.");
    }
    return `https://www.openstreetmap.org/${type}/${id}`;
  }

  function addElementButton(editorCell, key, settings) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.betterNewkeysIcon = "osm";
    button.append(ICONS.osm.cloneNode(true));
    button.title = "Open the element on OpenStreetMap in a new tab";
    button.setAttribute(
      "aria-label",
      `Open the element using ${key} on OpenStreetMap in a new tab`
    );
    editorCell.append(button);

    let status;
    async function openElement(event) {
      if (event.button > 1 || button.hasAttribute("aria-busy")) {
        return;
      }
      if (!status) {
        status = document.createElement("span");
        status.className = "better-newkeys-lookup-status";
        status.setAttribute("role", "status");
        editorCell.append(status);
      }
      button.setAttribute("aria-busy", "true");
      status.textContent = "Looking up…";
      let url;
      try {
        url = await findSingleElement(settings.server, key);
        if (!url) {
          status.textContent = "No unique match";
          return;
        }
        GM_openInTab(url, {
          active: !event.ctrlKey && !event.metaKey && event.button !== 1
        });
        status.textContent = "";
      } catch (error) {
        if (url) {
          status.textContent = "Could not open the OpenStreetMap tab.";
        } else if (error instanceof LookupError) {
          status.textContent = error.message;
        } else if (error?.name === "TimeoutError") {
          status.textContent = "Overpass timed out. Try again.";
        } else if (error instanceof SyntaxError) {
          status.textContent = "Invalid Overpass response.";
        } else {
          status.textContent = "Cannot reach Overpass. Check server access.";
        }
      } finally {
        button.removeAttribute("aria-busy");
      }
    }
    button.addEventListener("click", openElement);
    button.addEventListener("auxclick", openElement);
  }

  function addRowControls(table, message, settings) {
    const headerRow = table.tHead?.rows[0];
    const tableBody = table.tBodies[0];

    if (!headerRow || !tableBody) {
      return;
    }

    const originalColumnCount = headerRow.cells.length;
    const headerCell = document.createElement("th");
    const savedKeys = readStoredValue(LEGACY_ADDRESSED_KEYS_STORAGE_KEY, []);
    const legacyKeys = new Set(Array.isArray(savedKeys) ? savedKeys : []);
    const checkboxesByKey = new Map();

    headerCell.className = ADDRESSED_COLUMN_CLASS;
    headerCell.scope = "col";
    headerCell.title = "Addressed";
    headerCell.setAttribute("aria-label", "Addressed");
    headerRow.insertBefore(headerCell, headerRow.firstChild);

    Array.from(tableBody.rows).forEach((row) => {
      const keyCell = row.cells[0];
      if (row.cells.length !== originalColumnCount) {
        if (row.cells.length === 1 && keyCell.colSpan === originalColumnCount) {
          keyCell.colSpan += 1;
        }
        return;
      }

      const cell = document.createElement("td");
      cell.className = ADDRESSED_COLUMN_CLASS;
      row.prepend(cell);

      const keyLink = keyCell.querySelector("a");
      const key = keyLink?.textContent ?? keyCell.textContent;
      if (!key || (!keyLink && !key.trim())) {
        return;
      }

      if (row.cells[2].textContent.trim() === "1") {
        addElementButton(row.cells[5], key, settings);
      }

      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.setAttribute("aria-label", `Addressed: ${key}`);
      cell.append(checkbox);

      if (!keyCell.title) {
        keyCell.title = key;
      }

      if (!checkboxesByKey.has(key)) {
        checkboxesByKey.set(key, []);
      }
      checkboxesByKey.get(key).push(checkbox);
    });

    const refreshOnFocus = [];
    for (const [key, checkboxes] of checkboxesByKey) {
      const refresh = bindAddressedCheckboxes(
        key,
        checkboxes,
        legacyKeys.has(key),
        message
      );
      if (refresh) {
        refreshOnFocus.push(refresh);
      }
    }
    if (refreshOnFocus.length) {
      window.addEventListener("focus", () => {
        refreshOnFocus.forEach((refresh) => refresh());
      });
    }
  }

  function fixTableHeaders(table) {
    // Rebuild the header so the upstream sorter cannot compete with ours.
    table.classList.remove("table-sort");
    const head = document.createElement("thead");
    const headerRow = head.insertRow();

    for (const label of COLUMN_LABELS) {
      const header = document.createElement("th");
      header.scope = "col";
      header.textContent = label;
      headerRow.append(header);
    }
    table.tHead = head;
  }

  function findNewKeysTable() {
    const compactLabels = COLUMN_LABELS.map((label) => label.replace(/ /g, ""));
    return Array.from(document.querySelectorAll("table")).find((table) => {
      const cells = Array.from(table.tHead?.rows[0]?.cells ?? []);
      return (
        table.tBodies.length <= 1 &&
        table.tHead?.rows.length === 1 &&
        cells.length === compactLabels.length &&
        cells.every(
          (cell, index) =>
            cell.colSpan === 1 &&
            cell.rowSpan === 1 &&
            cell.textContent.replace(/\s/g, "") === compactLabels[index]
        )
      );
    });
  }

  function splitTableIntoColumns(table) {
    const headerRow = table.tHead?.rows[0];
    const tableBody = table.tBodies[0];

    if (!headerRow || !tableBody || tableBody.rows.length < 2) {
      return table;
    }

    const rows = Array.from(tableBody.rows);
    const secondTable = document.createElement("table");
    const secondTableBody = secondTable.createTBody();
    const columns = document.createElement("div");

    secondTable.tHead = table.tHead.cloneNode(true);
    rows.slice(Math.ceil(rows.length / 2)).forEach((row) => {
      secondTableBody.append(row);
    });

    columns.className = "better-newkeys-table-columns";
    table.parentNode.insertBefore(columns, table);
    columns.append(table, secondTable);

    return columns;
  }

  function addTableScrollContainer(content) {
    const container = document.createElement("div");

    container.className = "better-newkeys-table-scroll";
    container.tabIndex = 0;
    container.setAttribute("role", "region");
    container.setAttribute("aria-label", "Latest keys");
    content.parentNode.insertBefore(container, content);
    container.append(content);

    return container;
  }

  function addTableSorting(tableColumns) {
    const tables = Array.from(tableColumns.querySelectorAll(":scope > table"));
    const headers = tables.map((table) => table.tHead?.rows[0]);
    const tableBodies = tables.map((table) => table.tBodies[0]);

    if (
      tables.length !== 2 ||
      headers.some((header) => !header) ||
      tableBodies.some((tableBody) => !tableBody)
    ) {
      return;
    }

    const collator = new Intl.Collator(undefined, { numeric: true });
    const sortHeaders = [];
    let sortedColumnIndex = -1;
    let sortDirection = 1;

    function sortRows(columnIndex, isCount) {
      sortDirection = columnIndex === sortedColumnIndex ? -sortDirection : 1;
      sortedColumnIndex = columnIndex;

      const columns = headers[0].cells.length;
      const rowGroups = tableBodies.map((body) =>
        Array.from(body.rows, (row) => ({
          row,
          sortable:
            row.cells.length === columns &&
            Array.from(row.cells).every((cell) => cell.colSpan === 1)
        }))
      );
      const entries = rowGroups
        .flat()
        .filter(({ sortable }) => sortable)
        .map(({ row }) => {
          const text = row.cells[columnIndex].textContent.trim();
          let value = text || null;

          if (isCount && value !== null) {
            const count = /^(?:\d+|\d{1,3}(?:[,\s]\d{3})+)$/.test(value)
              ? Number(value.replace(/[,\s]/g, ""))
              : NaN;
            value = Number.isSafeInteger(count) ? count : null;
          }

          return { row, value };
        });
      entries.sort((left, right) => {
        if (left.value === right.value) {
          return 0;
        }
        if (left.value === null) {
          return 1;
        }
        if (right.value === null) {
          return -1;
        }

        const comparison = isCount
          ? left.value - right.value
          : collator.compare(left.value, right.value);
        return sortDirection * comparison;
      });

      let sortedIndex = 0;
      rowGroups.forEach((group, index) => {
        const fragment = document.createDocumentFragment();
        for (const { row, sortable } of group) {
          fragment.append(sortable ? entries[sortedIndex++].row : row);
        }
        tableBodies[index].append(fragment);
      });

      sortHeaders.forEach(({ header, index, indicator }) => {
        if (index === sortedColumnIndex) {
          header.setAttribute(
            "aria-sort",
            sortDirection === 1 ? "ascending" : "descending"
          );
          indicator.textContent = sortDirection === 1 ? "▴" : "▾";
        } else {
          header.removeAttribute("aria-sort");
          indicator.textContent = "";
        }
      });
    }

    for (const headerRow of headers) {
      for (const [index, header] of Array.from(headerRow.cells).entries()) {
        const label = header.textContent.trim();
        if (
          header.classList.contains(ADDRESSED_COLUMN_CLASS) ||
          label === "Editor"
        ) {
          continue;
        }

        const button = document.createElement("button");
        const indicator = document.createElement("span");
        button.type = "button";
        button.className = "better-newkeys-sort";
        button.setAttribute("aria-label", `Sort by ${label}`);
        indicator.setAttribute("aria-hidden", "true");
        button.append(label, indicator);
        header.replaceChildren(button);
        button.addEventListener("click", (event) => {
          event.stopPropagation();
          sortRows(index, label === "Count");
        });
        sortHeaders.push({ header, index, indicator });
      }
    }
  }

  function addCredits(insertionPoint) {
    const credits = document.createElement("footer");
    const originalSite = document.createElement("a");
    const updateSite = document.createElement("a");

    credits.id = CREDITS_ID;

    originalSite.href = "https://osm.janmichel.eu/";
    originalSite.textContent = "osm.janmichel.eu";
    originalSite.target = "_blank";
    originalSite.rel = "noopener noreferrer";

    updateSite.href = "https://lumikeiju.dev/";
    updateSite.textContent = "lumikeiju.dev";
    updateSite.target = "_blank";
    updateSite.rel = "noopener noreferrer";

    credits.append(
      "Created by: Jan Michel - ",
      originalSite,
      " • better-newkeys: Lumikeiju - ",
      updateSite
    );
    insertionPoint.after(credits);
  }

  function addStyles() {
    const table = ".better-newkeys-table-scroll table";

    GM_addStyle(`
            @import url("https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Mono:wght@400;500;600;700&family=Atkinson+Hyperlegible+Next:wght@400;500;600;700&display=swap");

            :root {
                color-scheme: light;
                --better-newkeys-ink: #18332b;
                --better-newkeys-muted: #536862;
                --better-newkeys-line: #cbd8d2;
                --better-newkeys-surface: #ffffff;
                --better-newkeys-surface-alt: #f2f7f4;
                --better-newkeys-accent: #1c7655;
                --better-newkeys-accent-strong: #14583f;
                --better-newkeys-focus: #186f94;
                --better-newkeys-page-edge: #eaf1ee;
                --better-newkeys-page: #f7faf8;
                --better-newkeys-heading: #123c2d;
                --better-newkeys-notice-border: #70a88f;
                --better-newkeys-notice-surface: #edf6f0;
                --better-newkeys-notice-ink: #304c41;
                --better-newkeys-link: #176b8d;
                --better-newkeys-link-hover: #0e5270;
                --better-newkeys-link-decoration: #8ab4c4;
                --better-newkeys-scrollbar: #637f72;
                --better-newkeys-table-head-surface: #dcebe3;
                --better-newkeys-table-head-ink: #173d2e;
                --better-newkeys-table-head-line: #afc9bb;
                --better-newkeys-cell-line: #e1eae5;
                --better-newkeys-cell-bottom-line: #e7eeea;
                --better-newkeys-row-hover: #e2f1e9;
                --better-newkeys-editor-link: #195c45;
                --better-newkeys-editor-link-hover: #cae5d6;
                --better-newkeys-input-line: #637f72;
                --better-newkeys-label: #234738;
                --better-newkeys-on-accent: #ffffff;
                --better-newkeys-shadow: rgb(21 59 44 / 8%);
                --better-newkeys-control-shadow: rgb(21 59 44 / 6%);
                --better-newkeys-row-height: 2.75rem;
            }

            :root[data-better-newkeys-theme="dark"] {
                color-scheme: dark;
                --better-newkeys-ink: #e3eee7;
                --better-newkeys-muted: #a8bbb1;
                --better-newkeys-line: #3f564b;
                --better-newkeys-surface: #1b2b24;
                --better-newkeys-surface-alt: #21352d;
                --better-newkeys-accent: #319b6d;
                --better-newkeys-accent-strong: #58c793;
                --better-newkeys-focus: #70d2f4;
                --better-newkeys-page-edge: #0d1512;
                --better-newkeys-page: #14201b;
                --better-newkeys-heading: #e6f4eb;
                --better-newkeys-notice-border: #5aa77f;
                --better-newkeys-notice-surface: #213b2e;
                --better-newkeys-notice-ink: #c7ded2;
                --better-newkeys-link: #78c7e8;
                --better-newkeys-link-hover: #a5ddf3;
                --better-newkeys-link-decoration: #5a96aa;
                --better-newkeys-scrollbar: #678b7e;
                --better-newkeys-table-head-surface: #2a4338;
                --better-newkeys-table-head-ink: #d8ebe0;
                --better-newkeys-table-head-line: #537362;
                --better-newkeys-cell-line: #334b40;
                --better-newkeys-cell-bottom-line: #2e4339;
                --better-newkeys-row-hover: #294b3d;
                --better-newkeys-editor-link: #9bd7b9;
                --better-newkeys-editor-link-hover: #315d48;
                --better-newkeys-input-line: #6b8d7d;
                --better-newkeys-label: #d4e8dc;
                --better-newkeys-on-accent: #0e2419;
                --better-newkeys-shadow: rgb(0 0 0 / 30%);
                --better-newkeys-control-shadow: rgb(0 0 0 / 25%);
            }

            html {
                box-sizing: border-box;
                background: var(--better-newkeys-page-edge);
            }

            *,
            *::before,
            *::after {
                box-sizing: inherit;
            }

            body {
                min-width: 0;
                max-width: 1920px;
                margin: 0 auto;
                padding: 2.5rem 1rem 4rem;
                color: var(--better-newkeys-ink);
                background: var(--better-newkeys-page);
                font: 0.9375rem/1.5 "Atkinson Hyperlegible Next", sans-serif;
            }

            h1 {
                margin: 0 0 1.25rem;
                color: var(--better-newkeys-heading);
                font-size: 1.875rem;
                font-weight: 700;
                letter-spacing: 0;
                line-height: 1.15;
            }

            p {
                max-width: 74rem;
                margin: 0.625rem 0;
            }

            body > p:nth-of-type(2) {
                padding: 0.875rem 1rem;
                border-left: 3px solid var(--better-newkeys-notice-border);
                background: var(--better-newkeys-notice-surface);
                color: var(--better-newkeys-notice-ink);
                font-size: 0.875rem;
            }

            a {
                color: var(--better-newkeys-link);
                text-decoration-color: var(--better-newkeys-link-decoration);
                text-underline-offset: 0.15em;
            }

            a:hover {
                color: var(--better-newkeys-link-hover);
                text-decoration-thickness: 2px;
            }

            a:focus-visible,
            input:focus-visible,
            button:focus-visible {
                outline: 3px solid var(--better-newkeys-focus);
                outline-offset: 2px;
            }

            .better-newkeys-table-scroll {
                max-width: 100%;
                margin-top: 1rem;
            }

            .better-newkeys-table-scroll:focus-visible {
                outline: 3px solid var(--better-newkeys-focus);
                outline-offset: -3px;
            }

            .better-newkeys-table-columns {
                display: grid;
                align-items: start;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                gap: 1rem;
                width: 100%;
                min-width: 0;
            }

            ${table} {
                width: 100%;
                min-width: 0;
                margin: 0;
                border: 1px solid var(--better-newkeys-line);
                border-collapse: separate;
                border-spacing: 0;
                background: var(--better-newkeys-surface);
                box-shadow: 0 1px 2px var(--better-newkeys-shadow);
                font-family: "Atkinson Hyperlegible Next", sans-serif;
                font-size: 0.875rem;
                table-layout: fixed;
            }

            :root[data-better-newkeys-table-font="atkinson-hyperlegible-mono"] ${table} {
                font-family: "Atkinson Hyperlegible Mono", monospace;
            }

            ${table} th,
            ${table} td:nth-child(6) {
                font-family: "Atkinson Hyperlegible Next", sans-serif;
            }

            ${table} td:nth-child(3),
            ${table} td:nth-child(4),
            ${table} td:nth-child(5) {
                font-family: "Atkinson Hyperlegible Mono", monospace;
                font-variant-numeric: tabular-nums;
                white-space: nowrap;
            }

            ${table} th {
                position: sticky;
                top: 0;
                z-index: 1;
                background: var(--better-newkeys-table-head-surface);
                color: var(--better-newkeys-table-head-ink);
                border-bottom: 1px solid var(--better-newkeys-table-head-line);
                font-size: 0.75rem;
                letter-spacing: 0;
                text-transform: uppercase;
                white-space: nowrap;
            }

            .better-newkeys-sort {
                display: inline-flex;
                align-items: center;
                gap: 0.25rem;
                min-height: 1.5rem;
                padding: 0;
                border: 0;
                color: inherit;
                background: transparent;
                font: inherit;
                text-transform: inherit;
                cursor: pointer;
            }

            .better-newkeys-sort:hover {
                text-decoration: underline;
            }

            ${table} th,
            ${table} td {
                height: var(--better-newkeys-row-height);
                padding: 0.45rem 0.625rem;
                border-right: 1px solid var(--better-newkeys-cell-line);
                text-align: left;
                vertical-align: middle;
            }

            ${table} th:last-child,
            ${table} td:last-child {
                border-right: 0;
            }

            ${table} tbody td {
                border-bottom: 1px solid var(--better-newkeys-cell-bottom-line);
                background: var(--better-newkeys-surface);
            }

            ${table} tbody tr:nth-child(even) td {
                background: var(--better-newkeys-surface-alt);
            }

            ${table} tbody tr:hover td,
            ${table} tbody tr:focus-within td {
                background: var(--better-newkeys-row-hover);
            }

            ${table} tbody tr:last-child td {
                border-bottom: 0;
            }

            ${table} .better-newkeys-addressed-column {
                width: 2.5rem;
                min-width: 2.5rem;
                padding-right: 0.375rem;
                padding-left: 0.375rem;
                text-align: center;
                vertical-align: middle;
            }

            ${table} .better-newkeys-addressed-column input[type="checkbox"] {
                width: 1.5rem;
                height: 1.5rem;
                margin: 0;
                accent-color: var(--better-newkeys-accent);
                cursor: pointer;
            }

            ${table} th:nth-child(3) {
                width: 4.5rem;
            }

            ${table} th:nth-child(4),
            ${table} th:nth-child(5) {
                width: 7rem;
            }

            ${table} th:nth-child(6) {
                width: 8rem;
            }

            ${table} td:nth-child(6) {
                padding-inline: 0.375rem;
            }

            ${table} td:nth-child(2) {
                font-weight: 700;
                overflow-wrap: anywhere;
            }

            ${table} td:nth-child(2) a {
                color: inherit;
                text-decoration: none;
            }

            ${table} td:nth-child(2) a:hover,
            ${table} td:nth-child(2) a:focus-visible {
                color: var(--better-newkeys-link-hover);
                text-decoration: underline;
            }

            ${table} button[data-better-newkeys-icon] {
                border: 0;
                background: transparent;
                font: inherit;
                cursor: pointer;
            }

            ${table} button[data-better-newkeys-icon][aria-busy] {
                cursor: progress;
            }

            .better-newkeys-lookup-status {
                display: block;
                color: var(--better-newkeys-muted);
                font-size: 0.8125rem;
            }

            ${table} td:nth-child(6) [data-better-newkeys-icon] {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                vertical-align: middle;
                width: 1.625rem;
                height: 1.75rem;
                padding: 0;
                border-radius: 3px;
                color: var(--better-newkeys-editor-link);
                text-decoration: none;
            }

            ${table} a[data-better-newkeys-icon] {
                margin-right: 0.125rem;
            }

            ${table} [data-better-newkeys-icon]:hover,
            ${table} [data-better-newkeys-icon]:focus-visible {
                background: var(--better-newkeys-editor-link-hover);
            }

            .better-newkeys-icon {
                flex: none;
                width: 1.125rem;
                height: 1.125rem;
                fill: none;
                stroke: currentColor;
                stroke-width: 1.6;
                stroke-linecap: round;
                stroke-linejoin: round;
                pointer-events: none;
            }

            #${CONTROL_ID} {
                display: grid;
                grid-template-columns: max-content minmax(0, 50%) max-content 1fr;
                align-items: center;
                column-gap: 0.5rem;
                margin: 1.5rem 0 0;
                padding: 0.875rem 1.125rem;
                border: 1px solid var(--better-newkeys-line);
                border-radius: 0.625rem;
                background: var(--better-newkeys-surface);
                box-shadow: 0 1px 2px var(--better-newkeys-control-shadow);
            }

            #${CONTROL_ID} label {
                display: inline-flex;
                align-items: center;
                gap: 0.625rem;
                color: var(--better-newkeys-label);
                font-size: 0.875rem;
                font-weight: 600;
            }

            #${CONTROL_ID} > label {
                margin-right: 0.375rem;
                font-weight: 700;
            }

            #${CONTROL_ID} > label .better-newkeys-icon {
                color: var(--better-newkeys-editor-link);
            }

            #${CONTROL_ID} > input,
            #${CONTROL_ID} > button {
                min-height: 2.5rem;
                border-radius: 0.4375rem;
                font: inherit;
            }

            #${CONTROL_ID} > input {
                min-width: 0;
                padding: 0.4375rem 0.75rem;
                border: 1px solid var(--better-newkeys-input-line);
                color: var(--better-newkeys-ink);
                background: var(--better-newkeys-page);
            }

            #${CONTROL_ID} button {
                padding: 0.4375rem 1.125rem;
                border: 1px solid transparent;
                color: var(--better-newkeys-on-accent);
                background: var(--better-newkeys-accent);
                font-weight: 700;
                cursor: pointer;
            }

            #${CONTROL_ID} button:hover,
            #${CONTROL_ID} button:focus-visible {
                background: var(--better-newkeys-accent-strong);
            }

            #${CONTROL_ID} .better-newkeys-appearance-toggles {
                display: flex;
                justify-self: end;
                gap: 1.5rem;
                margin-left: 0.75rem;
                padding-left: 1.25rem;
                border-left: 1px solid var(--better-newkeys-line);
            }

            #${CONTROL_ID} .better-newkeys-appearance-toggle {
                min-height: 2.25rem;
                cursor: pointer;
                white-space: nowrap;
            }

            #${CONTROL_ID} .better-newkeys-appearance-toggle input {
                appearance: none;
                flex: none;
                width: 2.25rem;
                height: 1.25rem;
                margin: 0;
                padding: 0.125rem;
                border: 1px solid var(--better-newkeys-input-line);
                border-radius: 999px;
                background: var(--better-newkeys-surface-alt);
                cursor: pointer;
                transition: background-color 150ms ease;
            }

            #${CONTROL_ID} .better-newkeys-appearance-toggle input::before {
                content: "";
                display: block;
                width: 0.875rem;
                height: 0.875rem;
                border-radius: 50%;
                background: var(--better-newkeys-muted);
                transition: transform 150ms ease;
            }

            #${CONTROL_ID} .better-newkeys-appearance-toggle input:checked {
                border-color: var(--better-newkeys-accent);
                background: var(--better-newkeys-accent);
            }

            #${CONTROL_ID} .better-newkeys-appearance-toggle input:checked::before {
                background: white;
                box-shadow: 0 1px 2px rgb(0 0 0 / 25%);
                transform: translateX(1rem);
            }

            #${CONTROL_ID} .better-newkeys-appearance-toggle:hover input {
                box-shadow: 0 0 0 4px var(--better-newkeys-row-hover);
            }

            #${CONTROL_ID} .better-newkeys-status {
                grid-column: 2 / -1;
                color: var(--better-newkeys-muted);
                font-size: 0.8125rem;
                overflow-wrap: anywhere;
            }

            #${CONTROL_ID} .better-newkeys-status:has(span:not(:empty)) {
                margin-top: 0.5rem;
            }

            #${CREDITS_ID} {
                margin-top: 1.25rem;
                padding-top: 0.875rem;
                border-top: 1px solid var(--better-newkeys-line);
                color: var(--better-newkeys-muted);
                font-size: 0.8125rem;
            }

            @media (max-width: 37rem) {
                .better-newkeys-table-scroll {
                    overflow-x: auto;
                    scrollbar-color: var(--better-newkeys-scrollbar) transparent;
                }

                ${table} {
                    min-width: 34rem;
                }
            }

            @media (max-width: 52rem) {
                #${CONTROL_ID} {
                    grid-template-columns: max-content minmax(0, 1fr) max-content;
                    padding: 0.875rem 1rem 0.625rem;
                }

                #${CONTROL_ID} .better-newkeys-appearance-toggles {
                    grid-column: 1 / -1;
                    justify-self: stretch;
                    flex-wrap: wrap;
                    margin: 0.75rem 0 0;
                    padding: 0.375rem 0 0;
                    border-left: 0;
                    border-top: 1px solid var(--better-newkeys-line);
                }

                #${CONTROL_ID} .better-newkeys-status {
                    grid-column: 1 / -1;
                    grid-row: 2;
                }
            }

            @media (max-width: 34rem) {
                #${CONTROL_ID} {
                    grid-template-columns: minmax(0, 1fr) max-content;
                    padding-inline: 0.75rem;
                }

                #${CONTROL_ID} > label {
                    grid-column: 1 / -1;
                    margin: 0 0 0.5rem;
                }

                #${CONTROL_ID} .better-newkeys-appearance-toggles {
                    justify-content: space-between;
                    gap: 0 0.75rem;
                }

                #${CONTROL_ID} .better-newkeys-status {
                    grid-row: 3;
                }
            }

            @media (max-width: 560px) {
                body {
                    padding: 1.5rem 0.5rem 4rem;
                }

                h1 {
                    font-size: 1.5rem;
                }

                ${table} {
                    font-size: 0.8125rem;
                }

                ${table} th,
                ${table} td {
                    padding: 0.4rem;
                }
            }

            @media (max-width: 86rem) {
                .better-newkeys-table-columns {
                    grid-template-columns: minmax(0, 1fr);
                    min-width: 0;
                }
            }

            @media (prefers-reduced-motion: reduce) {
                #${CONTROL_ID} .better-newkeys-appearance-toggle input,
                #${CONTROL_ID} .better-newkeys-appearance-toggle input::before {
                    transition: none;
                }
            }

            @media (forced-colors: active) {
                #${CONTROL_ID} .better-newkeys-appearance-toggle input {
                    appearance: auto;
                    width: 1.25rem;
                    height: 1.25rem;
                    padding: 0;
                }

                #${CONTROL_ID} .better-newkeys-appearance-toggle input::before {
                    content: none;
                }
            }
        `);
  }

  const table = findNewKeysTable();

  if (!table || document.getElementById(CONTROL_ID)) {
    return;
  }

  if (!document.querySelector('meta[name="viewport" i]')) {
    const viewport = document.createElement("meta");
    viewport.name = "viewport";
    viewport.content = "width=device-width, initial-scale=1";
    document.head.append(viewport);
  }
  if (!table.tBodies.length) {
    table.createTBody();
  }

  const settings = getSavedSettings();
  const status = {
    output: document.createElement("output"),
    message: document.createElement("span"),
    serverNotice: document.createElement("span")
  };
  status.output.className = "better-newkeys-status";
  status.output.setAttribute("aria-live", "polite");
  status.output.append(status.message, " ", status.serverNotice);

  applyTheme(settings.theme);
  applyTableFont(settings.monospace);
  addStyles();
  fixTableHeaders(table);
  addRowControls(table, status.message, settings);
  upgradePublicLinks(table);
  labelEditorLinks(table);
  const tableColumns = splitTableIntoColumns(table);
  const tableContainer = addTableScrollContainer(tableColumns);
  addTableSorting(tableColumns);
  addServerControl(tableContainer, settings, status);
  addCredits(tableContainer);
})();
