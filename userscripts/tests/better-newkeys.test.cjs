/** @format */

// Run with node --test userscripts/tests/better-newkeys.test.cjs.
// Set BETTER_NEWKEYS_BROWSER to override the Chromium-based browser executable.

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");

// Exercise the real DOM and styles without making requests or opening tabs.
async function checkUserscript(source) {
  const result = document.querySelector("output");
  const values = new Map([
    ["addressed-keys", ["old:key"]],
    ["overpass-server", "https://api.openstreetmap.fr/oapi/"],
  ]);
  const listeners = new Map();
  const requests = [];
  const tabs = [];
  let response;
  let rejectedKey;
  const level0 = "https://level0.osmz.ru/";
  const originalQuery = "[out:xml];node[\"example\"];out meta;";
  const interpreter = "https://overpass-api.de/api/interpreter";
  const legacyJosm =
    "http://localhost:8111/import?url=http://overpass-api.de/api/xapi_meta?*[example=*]";

  function check(condition, description) {
    if (!condition) {
      throw new Error(description);
    }
  }

  function openPage({ watchStorage = true, width = 900 } = {}) {
    const frame = document.createElement("iframe");
    frame.width = width;
    document.body.append(frame);
    const win = frame.contentWindow;
    const doc = frame.contentDocument;
    const validEndpoint = `${interpreter}?other=value%2Ftest&data=${encodeURIComponent(originalQuery)}`;
    const invalidEndpoint = `${interpreter}?data=&data=ambiguous`;
    const markup = `
      <meta http-equiv="Content-Security-Policy" content="img-src 'none'">
      <table class="table-sort">
        <thead><tr><th>Key<th>Count<th>FirstSeen<th>LastSeen<th>Editor</thead>
        <tbody>
          <tr><td><a href="http://taginfo.openstreetmap.org/keys/old:key">old:key</a><td>1<td>2026-01-01<td><td>
            <a href="${level0}?url=${encodeURIComponent(validEndpoint)}">(L)</a><a href="http://taginfo.openstreetmap.org/keys/old:key">&nbsp;(T)</a><a href="${legacyJosm}" target="hI">&nbsp;(J)</a><a href="http://overpass-turbo.eu/?Q=example">&nbsp;(O)</a>
          <tr><td>new:key<td>2<td>2026-01-02<td><td>
            <a id="direct-josm" href="http://localhost:8111/import?url=${interpreter}?data=example&amp;url=secondary">(J)</a>
          <tr><td><a href="https://taginfo.openstreetmap.org/keys/new:key%20">new:key </a><td>10<td>2026-01-02<td><td>
            <a href="https://taginfo.openstreetmap.org/keys/new:key%20">(T)</a>
          <tr><td>new:key<td>2<td>2026-01-02<td><td>
          <tr><td><a href="https://taginfo.openstreetmap.org/keys/a%22%5Cb%20">a&quot;\\b </a><td>1<td>2026-01-02<td><td>
          <tr><td>invalid:key<td><td>2026-01-02<td><td>
            <a id="invalid-level0" href="${level0}?url=${encodeURIComponent(invalidEndpoint)}">(L)</a>
            <a id="invalid-josm" href="${legacyJosm}">(J)</a>
        </tbody>
      </table>`;
    doc.open();
    doc.write(markup);
    doc.close();

    win.GM_addStyle = (css) => {
      const style = doc.createElement("style");
      style.textContent = css.replace(/@import .*/g, "");
      doc.head.append(style);
    };
    win.GM_openInTab = (url, options) => tabs.push({ url, ...options });
    win.fetch = undefined;
    win.GM_xmlhttpRequest = (request) => {
      requests.push(request);
      const { event, status, responseText } = response;
      queueMicrotask(() => request["on" + event]({ status, responseText }));
    };
    win.GM_getValue = (key, fallback) =>
      values.has(key) ? values.get(key) : fallback;
    win.GM_addValueChangeListener = (key, listener) => {
      if (!watchStorage) {
        throw new Error("Storage notifications unavailable");
      }
      if (!listeners.has(key)) {
        listeners.set(key, []);
      }
      listeners.get(key).push({ win, listener });
    };
    win.GM_setValue = (key, value) => {
      if (key === rejectedKey) {
        throw new Error("Storage rejected write");
      }

      const previous = values.get(key);
      values.set(key, value);
      for (const observer of listeners.get(key) ?? []) {
        observer.listener(key, previous, value, observer.win !== win);
      }
    };
    win.eval(source);
    return doc;
  }

  function nestedEndpoint(link) {
    return new URL(new URL(link.href).searchParams.get("url"));
  }

  function checkIcon(control) {
    const svg = control.querySelector("svg");
    const path = svg?.querySelector("path");
    const style = (node) => control.ownerDocument.defaultView.getComputedStyle(node);
    check(
      path && svg.getAttribute("aria-hidden") === "true" &&
        svg.getAttribute("focusable") === "false" &&
        path.getBoundingClientRect().width > 0 &&
        path.getBoundingClientRect().height > 0 &&
        style(path).stroke === style(svg).color,
      `${control.title} should have a visible inline icon with image loading blocked`
    );
    return path.getAttribute("d");
  }

  function checkbox(doc, key) {
    return doc.querySelector(`input[aria-label="Addressed: ${CSS.escape(key)}"]`);
  }

  function saveServer(doc, server) {
    const input = doc.querySelector("#better-newkeys-overpass-server-input");
    input.value = server;
    input.dispatchEvent(new doc.defaultView.Event("input", { bubbles: true }));
    input.form.requestSubmit();
  }

  function checkSettingsLayout(doc, narrow) {
    const input = doc.querySelector("#better-newkeys-overpass-server-input");
    const form = input.form;
    const save = form.querySelector('button[type="submit"]');
    const switches = [...form.querySelectorAll('[role="switch"]')];
    const [theme, font] = switches.map((item) => item.getBoundingClientRect());
    const field = input.getBoundingClientRect();
    check(
      form.scrollWidth <= form.clientWidth &&
        form.getBoundingClientRect().right <= doc.documentElement.clientWidth &&
        field.top === save.getBoundingClientRect().top,
      "The server field and Save button should share a row without overflow"
    );
    check(
      switches.every((item) => item.labels[0].textContent.trim()) &&
        theme.top === font.top &&
        (narrow ? theme.top >= field.bottom : theme.bottom <= field.bottom),
      "Both labeled switches should stay together and move below the field on narrow screens"
    );
  }

  function lookup(button, data, { event = "load", status = 200 } = {}) {
    response = {
      event,
      status,
      responseText: typeof data === "string" ? data : JSON.stringify(data),
    };
    button.click();
    check(button.getAttribute("aria-busy") === "true", "Lookup should start on click");
    return new Promise((resolve) => {
      const observer = new MutationObserver(() => {
        if (!button.hasAttribute("aria-busy")) {
          observer.disconnect();
          resolve();
        }
      });
      observer.observe(button, { attributes: true });
    });
  }

  try {
    const first = openPage();
    checkSettingsLayout(first, false);
    const second = openPage();
    const row = checkbox(first, "old:key").closest("tr");
    const key = row.cells[1].querySelector("a");
    const editor = row.cells[5];
    const osm = editor.querySelector("button");
    const icons = [...editor.querySelectorAll("[data-better-newkeys-icon]")];
    const styles = (node, pseudo) => first.defaultView.getComputedStyle(node, pseudo);
    const controls = [first.querySelector("#better-newkeys-overpass-server > label"), ...icons];
    check(
      new Set(controls.map(checkIcon)).size === 5,
      "The server and each editor should have distinct icons"
    );
    const darkStroke = styles(osm.querySelector("path")).stroke;
    check(
      key.href === "https://taginfo.openstreetmap.org/keys/old:key" &&
        styles(key).color === styles(row.cells[1]).color &&
        styles(key).textDecorationLine === "none" &&
        !first.querySelector('td:nth-child(6) a[href*="taginfo"]'),
      "Only the muted key name should link to Taginfo"
    );
    check(
      icons.map((icon) => icon.dataset.betterNewkeysIcon).join() === "level0,josm,turbo,osm" &&
        icons.every((icon) => icon.title && icon.getAttribute("aria-label") && !icon.textContent) &&
        icons[2].href === "https://overpass-turbo.eu/?Q=example" &&
        icons[0].offsetTop === osm.offsetTop,
      "Labeled editor icons should fit on one line and keep the Turbo URL"
    );
    check(
      !requests.length &&
        first.querySelectorAll("tbody button").length === 2 &&
        [...first.querySelectorAll("tbody button")].every((button) =>
          button.closest("tr").cells[2].textContent === "1"),
      "Only single-use rows should offer OSM, without any automatic lookups"
    );
    const pending = lookup(osm, { elements: [{ type: "way", id: 123 }] });
    osm.click();
    await pending;
    check(
      requests.length === 1 && requests[0].url === "https://api.openstreetmap.fr/oapi/interpreter" &&
        new URLSearchParams(requests[0].data).get("data") === '[out:json][timeout:15];nwr["old:key"];out ids 2;' &&
        tabs.length === 1 && tabs[0].active &&
        tabs[0].url === "https://www.openstreetmap.org/way/123",
      "A repeated click during a lookup should open just the matching way once"
    );
    for (const data of [
      null,
      { elements: [] },
      { elements: [{ type: "node", id: 1 }, { type: "way", id: 2 }] },
      { elements: [{ type: "node", id: 1 }], remark: "timeout" },
      { elements: [{ type: "area", id: 1 }] },
      { elements: [{ type: "node", id: -1 }] },
    ]) {
      await lookup(osm, data);
      check(
        tabs.length === 1 && editor.querySelector('[role="status"]').textContent,
        "Stale counts and invalid results should explain the issue without opening a tab"
      );
    }
    check(checkbox(first, "old:key").checked, "A legacy mark should load");
    checkbox(first, "old:key").click();
    checkbox(second, "new:key").click();
    const reloaded = openPage();
    check(
      !checkbox(reloaded, "old:key").checked &&
        checkbox(reloaded, "new:key").checked,
      "Independent writes should survive reload, including a cleared legacy mark"
    );
    check(checkbox(first, "new:key").checked, "An open tab should reflect remote marks");
    check(
      [...first.querySelectorAll('input[aria-label="Addressed: new:key"]')]
        .every((input) => input.checked),
      "Duplicate rows for the same key should show the same review mark"
    );
    check(
      !checkbox(first, "new:key ").checked,
      "A whitespace variant should have an independent review mark"
    );
    const quietTab = openPage({ watchStorage: false });
    checkbox(second, "new:key").click();
    quietTab.defaultView.dispatchEvent(new quietTab.defaultView.Event("focus"));
    check(
      !checkbox(quietTab, "new:key").checked &&
        quietTab.querySelector("#better-newkeys-overpass-server-input"),
      "If storage notifications fail, the page should still load and refresh marks on focus"
    );
    checkbox(second, "new:key").click();
    rejectedKey = "addressed-key:new:key";
    checkbox(first, "new:key").click();
    check(checkbox(first, "new:key").checked, "Rejected writes should restore the mark");

    const josm = first.querySelector("a[target=hI]");
    const level0Link = first.querySelector(`a[href^="${level0}"]`);
    const directJosm = first.querySelector("#direct-josm");
    check(
      nestedEndpoint(josm).pathname === "/oapi/interpreter" &&
        nestedEndpoint(josm).href === nestedEndpoint(level0Link).href,
      "JOSM and Level0 should use the same resolved endpoint for an /oapi/ base"
    );
    check(
      nestedEndpoint(josm).searchParams.get("data") === originalQuery,
      "The original query should survive encoding and JOSM XAPI conversion"
    );
    check(
      nestedEndpoint(level0Link).search.startsWith("?data=") &&
        nestedEndpoint(level0Link).search.endsWith("&other=value%2Ftest"),
      "Level0 should get data first while preserving other parameter encoding"
    );
    check(
      nestedEndpoint(directJosm).host === "api.openstreetmap.fr" &&
        nestedEndpoint(directJosm).searchParams.get("url") === "secondary",
      "A nested URL parameter should survive JOSM import rewriting"
    );
    check(
      nestedEndpoint(first.querySelector("#invalid-level0")).host === "overpass-api.de" &&
        first.querySelector("#invalid-josm").getAttribute("href") === legacyJosm,
      "Ambiguous Level0 query data should not be used to replace a JOSM link"
    );
    saveServer(first, "https://custom.example/api/interpreter");
    check(
      nestedEndpoint(josm).host === "custom.example" &&
        nestedEndpoint(josm).pathname === "/api/interpreter",
      "A complete interpreter URL should be used as provided"
    );
    const narrowPage = openPage({ width: 320 });
    checkSettingsLayout(narrowPage, true);
    check(
      nestedEndpoint(level0Link).host === "overpass-api.de" &&
        narrowPage.querySelector("output").textContent.includes("Level0"),
      "An incompatible Level0 server should fall back and explain why after reload"
    );
    saveServer(first, "https://user:secret@custom.example/api/interpreter");
    check(
      values.get("overpass-server") === "https://custom.example/api/interpreter" &&
        nestedEndpoint(josm).host === "custom.example",
      "Server URLs containing credentials should be rejected"
    );
    rejectedKey = "overpass-server";
    saveServer(first, "https://overpass-api.de");
    check(
      nestedEndpoint(josm).host === "custom.example" &&
        first.querySelector("output").textContent.includes("Could not save"),
      "A failed server write should leave the active editor links intact"
    );

    const theme = first.querySelector("#better-newkeys-theme-toggle");
    rejectedKey = "theme";
    theme.click();
    check(
      theme.checked && first.documentElement.dataset.betterNewkeysTheme === "dark",
      "A failed appearance write should restore the checkbox and leave the theme applied"
    );
    rejectedKey = undefined;
    theme.labels[0].click();
    check(
      !theme.checked && first.documentElement.dataset.betterNewkeysTheme === "light",
      "The theme should apply after a successful retry"
    );
    controls.forEach(checkIcon);
    check(
      styles(osm.querySelector("path")).stroke !== darkStroke,
      "Icon strokes should follow the active theme"
    );
    const mono = first.querySelector("#better-newkeys-monospace-toggle");
    mono.labels[0].click();
    check(
      !mono.checked && values.get("monospace") === false,
      "The font toggle should still persist its value"
    );
    const countButton = first.querySelector('button[aria-label="Sort by Count"]');
    const readCounts = () =>
      Array.from(
        first.querySelectorAll(".better-newkeys-table-scroll tbody tr"),
        (row) => row.cells[2].textContent
      ).join(",");
    countButton.click();
    check(readCounts() === "1,1,2,2,10,", "Count sort should be numeric with blanks last");
    countButton.click();
    check(
      readCounts() === "10,2,2,1,1," && checkbox(first, "new:key").checked,
      "Reversing count sort should keep blanks last and preserve review state"
    );
    const custom = "https://custom.example/mirror/api/interpreter?option=a%2Fb&mode=fast";
    saveServer(first, custom);
    await lookup(osm, { elements: [{ type: "node", id: 9876543210 }] });
    const other = [...first.querySelectorAll("tbody button")].find((item) => item !== osm);
    await lookup(other, { elements: [{ type: "relation", id: 42 }] });
    check(
      requests.at(-1).url === custom &&
        new URLSearchParams(requests.at(-1).data).get("data").includes('nwr["a\\"\\\\b "]') &&
        tabs[1].url === "https://www.openstreetmap.org/node/9876543210" &&
        tabs[2].url === "https://www.openstreetmap.org/relation/42" &&
        !editor.querySelector('[role="status"]').textContent,
      "Retry and sorting should preserve the saved server, exact key, and element type"
    );

    const fairway = "https://api.fairwaymapper.com/k/YOUR_KEY/api";
    const requestCount = requests.length;
    const tabCount = tabs.length;
    saveServer(first, fairway);
    const status = editor.querySelector('[role="status"]');
    const failures = [
      [{ status: 401 }, "401"],
      [{ status: 403 }, "403"],
      [{ status: 429 }, "429"],
      [{ status: 504 }, "504"],
      [{ event: "timeout" }, "timed out"],
      [{ event: "error" }, "Overpass"],
      [{ event: "abort" }, "Overpass"],
      [{ status: 200 }, "Invalid Overpass response"],
    ];
    for (const [reply, expected] of failures) {
      await lookup(osm, fairway, reply);
      check(
        tabs.length === tabCount && status.textContent.includes(expected) &&
          !status.textContent.includes("YOUR_KEY"),
        "Lookups should report " + expected + " without exposing the key or opening a tab"
      );
    }
    const retry = lookup(osm, { elements: [{ type: "node", id: 4215122318 }] });
    osm.click();
    await retry;
    const post = requests.at(-1);
    check(
      requests.length === requestCount + failures.length + 1 &&
        post.url === fairway + "/interpreter" && post.data === requests[0].data &&
        tabs.length === tabCount + 1 &&
        tabs.at(-1).url === "https://www.openstreetmap.org/node/4215122318" &&
        !status.textContent,
      "A retry should preserve the API key path and send the same query once"
    );
    saveServer(first, "https://overpass-api.de");
    const openInTab = first.defaultView.GM_openInTab;
    first.defaultView.GM_openInTab = () => {
      throw new Error("Tab permission denied");
    };
    await lookup(osm, { elements: [{ type: "way", id: 123 }] });
    first.defaultView.GM_openInTab = openInTab;
    check(
      requests.at(-1).url === interpreter && status.textContent.includes("OpenStreetMap tab"),
      "A tab error should be distinct from a failed lookup"
    );
    check(
      requests.every((request) =>
        request.method === "POST" && request.anonymous === true && request.timeout === 20000 &&
        request.headers["Content-Type"] === "application/x-www-form-urlencoded" &&
        request.headers["User-Agent"].includes("Better-NewKeys") &&
        !new URL(request.url).searchParams.has("data") &&
        new URLSearchParams(request.data).getAll("data").length === 1
      ),
      "Every server should receive one anonymous form POST with the query in the body"
    );
    result.textContent = "PASS";
  } catch (error) {
    result.textContent = error.message;
  }
}

const source = fs.readFileSync(
  path.join(__dirname, "../better-newkeys.user.js"),
  "utf8"
);

test("declares the default and keyed Overpass hosts without wildcard access", () => {
  assert.match(source, /^\/\/ @grant\s+GM_xmlhttpRequest\s*$/m);
  assert.deepEqual(
    Array.from(source.matchAll(/^\/\/ @connect\s+(\S+)/gm), (match) => match[1]),
    ["overpass-api.de", "api.fairwaymapper.com"]
  );
});

test("checks editor icons, OSM lookups, review marks, settings, and sorting in the browser", () => {
  const programFiles = process.env["ProgramFiles(x86)"];
  const defaultBrowser = process.platform === "win32" && programFiles
    ? path.join(programFiles, "Microsoft", "Edge", "Application", "msedge.exe")
    : "chromium";
  const browser = process.env.BETTER_NEWKEYS_BROWSER ?? defaultBrowser;
  const tempRoot = fs.realpathSync(os.tmpdir());
  const directory = fs.mkdtempSync(path.join(tempRoot, "better-newkeys-"));
  const fixture = path.join(directory, "check.html");

  try {
    const serializedSource = JSON.stringify(source).replaceAll("<", "\\u003c");
    fs.writeFileSync(fixture, `<!doctype html><output>Did not run</output><script>
      (${checkUserscript})(${serializedSource});
    </script>`);
    const result = spawnSync(
      browser,
      [
        "--headless",
        "--no-first-run",
        "--disable-background-networking",
        `--user-data-dir=${path.join(directory, "profile")}`,
        "--dump-dom",
        pathToFileURL(fixture).href,
      ],
      { encoding: "utf8", timeout: 30_000, windowsHide: true }
    );

    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    const outcome = result.stdout.match(/<output>([^<]*)<\/output>/)?.[1];
    assert.equal(outcome, "PASS");
  } finally {
    const resolved = fs.realpathSync(directory);
    assert.equal(path.dirname(resolved), tempRoot);
    fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 3 });
  }
});
