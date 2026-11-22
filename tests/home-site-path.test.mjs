import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const sources = await Promise.all(["../data/pages.js", "../js/content.js"].map(path =>
  readFile(new URL(path, import.meta.url), "utf8")));
const storageKey = "mevion.home.tcLogSite";

function createPage(storage = new Map(), blocked = false) {
  const copied = [];
  const writes = [];
  const context = vm.createContext({ window: {
    isSecureContext: true, setTimeout() {},
    localStorage: {
      getItem(key) { if (blocked) throw Error("Storage blocked"); return storage.get(key); },
      setItem(key, value) { if (blocked) throw Error("Storage blocked"); writes.push(value); storage.set(key, value); }
    }
  }, navigator: { clipboard: { async writeText(text) { copied.push(text); } } } });
  vm.runInContext(sources.join("\n") + `\nglobalThis.api = {
    buildCopyListHtml, bindMainContentNavigation,
    items: pageContent.home.sections.find(s => s.type === "copyGroups").groups[0].items
  };`, context);
  const api = context.api;
  const paths = api.items[0].sitePaths;
  const code = { textContent: "", title: "" };
  const icon = { textContent: "⧉" };
  const button = { classList: { remove() {}, toggle() {} }, title: "复制",
    querySelector: () => icon, addEventListener(_type, callback) { this.click = callback; },
    closest: () => row };
  const select = { selectedOptions: [], closest: () => row,
    addEventListener(_type, callback) { this.change = callback; } };
  const row = { querySelector: selector => selector === ".copy-list-value" ? code : button };
  api.bindMainContentNavigation({ querySelectorAll: selector =>
    selector === "[data-tc-log-site]" ? [select] : selector === ".copy-value-btn" ? [button] : [] });
  return { copied, writes, code, button, html: () => api.buildCopyListHtml(api.items),
    choose(site) { select.selectedOptions = [{ value: site, dataset: { sitePath: paths[site] } }]; select.change(); } };
}

test("home defaults to Tongji R7 without persisting an automatic choice", () => {
  const page = createPage();
  assert.match(page.html(), /2\.9\.1R7_PRODUCTION\/logs\//);
  assert.match(page.html(), /value="Tongji"[^>]* selected/);
  assert.deepEqual(page.writes, []);
});

test("explicit site choices update the copied path and survive opening the page again", async () => {
  const storage = new Map();
  const page = createPage(storage);
  for (const [site, version] of [["CUCH", "2.9.1R5"], ["CJFH", "2.8.2R8"], ["Tongji", "2.9.1R7"]]) {
    page.choose(site);
    const expected = `/opt/mevion/apps/${version}_PRODUCTION/logs/`;
    assert.equal(page.code.textContent, expected);
    assert.equal(page.code.title, expected);
    await page.button.click();
    assert.equal(page.copied.at(-1), expected);
    assert.equal(storage.get(storageKey), site);
    const reopened = createPage(storage);
    assert.match(reopened.html(), new RegExp(`value="${site}"[^>]* selected`));
    assert.deepEqual(reopened.writes, []);
  }
});

test("unknown saved sites fall back to Tongji, and blocked storage still allows switching and copying", async () => {
  const invalid = createPage(new Map([[storageKey, "unknown"]]));
  assert.match(invalid.html(), /value="Tongji"[^>]* selected/);
  const blocked = createPage(new Map(), true);
  assert.match(blocked.html(), /value="Tongji"[^>]* selected/);
  blocked.choose("CJFH");
  await blocked.button.click();
  assert.equal(blocked.copied[0], "/opt/mevion/apps/2.8.2R8_PRODUCTION/logs/");
  assert.match(blocked.html(), /value="CJFH"[^>]* selected/);
});
