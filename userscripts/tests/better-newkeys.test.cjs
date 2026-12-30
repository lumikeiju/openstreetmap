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

// Run the installable script against a synthetic Latest Keys page. Mock only
// userscript storage and CSS loading so the browser exercises the real DOM.
function checkUserscript(source) {
  const result = document.querySelector("output");
  const values = new Map([
    ["addressed-keys", ["old:key"]],
    ["overpass-server", "https://api.openstreetmap.fr/oapi/"],
  ]);
  const listeners = new Map();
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

  function openPage({ watchStorage = true } = {}) {
    const frame = document.createElement("iframe");
    document.body.append(frame);
    const win = frame.contentWindow;
    const doc = frame.contentDocument;
    const validEndpoint = `${interpreter}?other=value%2Ftest&data=${encodeURIComponent(originalQuery)}`;
    const invalidEndpoint = `${interpreter}?data=&data=ambiguous`;
    const markup = `
      <table class="table-sort">
        <thead><tr><th>Key<th>Count<th>FirstSeen<th>LastSeen<th>Editor</thead>
        <tbody>
          <tr><td>old:key<td>1<td>2026-01-01<td><td>
            <a href="${level0}?url=${encodeURIComponent(validEndpoint)}">(L)</a>
            <a href="${legacyJosm}" target="hI">(J)</a>
          <tr><td>new:key<td>2<td>2026-01-02<td><td>
            <a id="direct-josm" href="http://localhost:8111/import?url=${interpreter}?data=example&amp;url=secondary">(J)</a>
          <tr><td><a href="https://taginfo.openstreetmap.org/keys/new:key%20">new:key </a><td>10<td>2026-01-02<td><td>
          <tr><td>new:key<td>2<td>2026-01-02<td><td>
          <tr><td>invalid:key<td><td>2026-01-02<td><td>
            <a id="invalid-level0" href="${level0}?url=${encodeURIComponent(invalidEndpoint)}">(L)</a>
            <a id="invalid-josm" href="${legacyJosm}">(J)</a>
        </tbody>
      </table>`;
    doc.open();
    doc.write(markup);
    doc.close();

    win.GM_addStyle = () => {};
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

  function checkbox(doc, key) {
    return doc.querySelector(`input[aria-label="Addressed: ${CSS.escape(key)}"]`);
  }

  function saveServer(doc, server) {
    const input = doc.querySelector("#better-newkeys-overpass-server-input");
    input.value = server;
    input.dispatchEvent(new doc.defaultView.Event("input", { bubbles: true }));
    input.form.requestSubmit();
  }

  try {
    const first = openPage();
    const second = openPage();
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
    check(
      nestedEndpoint(level0Link).host === "overpass-api.de" &&
        openPage().querySelector("output").textContent.includes("Level0"),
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
    theme.click();
    check(
      !theme.checked && first.documentElement.dataset.betterNewkeysTheme === "light",
      "The theme should apply after a successful retry"
    );
    const mono = first.querySelector("#better-newkeys-monospace-toggle");
    mono.click();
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
    check(readCounts() === "1,2,2,10,", "Count sort should be numeric with blanks last");
    countButton.click();
    check(
      readCounts() === "10,2,2,1," && checkbox(first, "new:key").checked,
      "Reversing count sort should keep blanks last and preserve review state"
    );
    result.textContent = "PASS";
  } catch (error) {
    result.textContent = error.message;
  }
}

test("preserves review, editor, settings, and sort behavior in the browser", () => {
  const programFiles = process.env["ProgramFiles(x86)"];
  const defaultBrowser = process.platform === "win32" && programFiles
    ? path.join(programFiles, "Microsoft", "Edge", "Application", "msedge.exe")
    : "chromium";
  const browser = process.env.BETTER_NEWKEYS_BROWSER ?? defaultBrowser;
  const source = fs.readFileSync(
    path.join(__dirname, "../better-newkeys.user.js"),
    "utf8"
  );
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
