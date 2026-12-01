"use strict";
// Copy-triggered CTA: link URLs (Node) and behaviour in a real browser (Playwright).
// The browser tests are skipped, with a message, where Playwright/Chromium isn't installed.
var test = require("node:test");
var assert = require("node:assert/strict");
var path = require("path");
var E = require("../src/engine.js");
var build = require("../build.js");

var COPY_SRC = "lp_source=Insurer+Phone+Number+Tool+Copy";
var BUPA_PAGE = "https://www.effra.io/integrations/insurers/bupa-automated-billing-for-healthcare-providers";

test("copy CTA URLs: lp_source added to insurer pages, replaced on the default URL", function () {
  var bupa = E.getStep({ insurer: "bupa", query: "invoice" }).result;
  assert.equal(bupa.ctaUrl, BUPA_PAGE);
  assert.equal(bupa.copyCtaUrl, BUPA_PAGE + "?" + COPY_SRC);
  var cigna = E.getStep({ insurer: "cigna", memberId: "none" }).result;
  assert.equal(cigna.ctaUrl, "https://www.effra.io/?lp_source=Insurer+Phone+Number+Tool");
  assert.equal(cigna.copyCtaUrl, "https://www.effra.io/?" + COPY_SRC);
  assert.equal(E.withLpSource("https://x.io/a#b", "Q"), "https://x.io/a?lp_source=Q#b");
  assert.equal(E.withLpSource("https://x.io/?k=1&lp_source=old&z=2", "Q"), "https://x.io/?k=1&lp_source=Q&z=2");
});

var playwright = null;
try { playwright = require("playwright"); } catch (e) { /* skipped below */ }
var skip = playwright ? false : "Playwright isn't installed here, so the browser checks are skipped";

var fs = require("fs"), os = require("os");
var pageFile = path.join(os.tmpdir(), "ipf-copycta-test-" + process.pid + ".html");
fs.writeFileSync(pageFile, build.buildPage().html);
var URL0 = "file://" + pageFile;

async function withPage(opts, fn) {
  var browser = await playwright.chromium.launch();
  try {
    var ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: opts.reducedMotion || "no-preference" });
    var page = await ctx.newPage();
    var errors = [];
    page.on("pageerror", function (e) { errors.push(e.message); });
    await fn(page);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}
var state = function (page) {
  return page.evaluate(function () {
    var wrap = document.querySelector(".ipf-copycta-wrap"), band = document.querySelector(".ipf-band");
    var a = wrap && wrap.querySelector("a");
    return { boxShown: !!wrap && !wrap.hidden, bandShown: !!band && !band.hidden,
      wrapClass: wrap ? wrap.className : "", boxClass: wrap ? wrap.firstChild.className : "",
      href: a ? a.getAttribute("href") : "", target: a ? a.getAttribute("target") : "",
      focusInBox: !!wrap && wrap.contains(document.activeElement) };
  });
};

test("first copy opens the box and hides the band; later copies don't re-trigger", { skip: skip }, async function () {
  await withPage({}, async function (page) {
    await page.goto(URL0 + "?insurer=bupa&query=invoice");
    var s = await state(page);
    assert.equal(s.boxShown, false); assert.equal(s.bandShown, true);
    await page.click(".ipf-number-row .ipf-copy");
    await page.waitForTimeout(100);
    s = await state(page);
    assert.equal(s.boxShown, true); assert.equal(s.bandShown, false);
    assert.equal(s.href, BUPA_PAGE + "?" + COPY_SRC); assert.equal(s.target, "_top");
    assert.equal(s.focusInBox, false, "focus must not move into the box");
    assert.match(await page.textContent(".ipf-number-row .ipf-copy"), /Copied/);
    await page.waitForTimeout(2300); // expand + sway finished
    var classes = (await state(page)).boxClass;
    // Second copy: no re-trigger (no new animation), box stays as it is.
    await page.evaluate(function () { document.querySelector(".ipf-copycta").classList.remove("is-swaying"); });
    await page.click(".ipf-number-row .ipf-copy");
    await page.waitForTimeout(800);
    s = await state(page);
    assert.equal(s.boxShown, true); assert.equal(s.bandShown, false);
    assert.ok(!/is-swaying/.test(s.boxClass) && !/is-expanding/.test(s.wrapClass), "second copy must not animate again (was: " + classes + ")");
    // A different result in the same page load: band shows, box doesn't reappear.
    await page.click("text=Return to main menu");
    await page.click(".ipf-option:has-text('Cigna')");
    await page.click("text=No member ID");
    await page.click(".ipf-number-row .ipf-copy");
    await page.waitForTimeout(800);
    s = await state(page);
    assert.equal(s.boxShown, false); assert.equal(s.bandShown, true);
  });
});

test("default-URL insurer (Cigna): box link uses the Copy lp_source, target _top", { skip: skip }, async function () {
  await withPage({}, async function (page) {
    await page.goto(URL0 + "?insurer=cigna&memberId=none");
    await page.click(".ipf-number-row .ipf-copy");
    await page.waitForTimeout(100);
    var s = await state(page);
    assert.equal(s.href, "https://www.effra.io/?" + COPY_SRC); assert.equal(s.target, "_top");
  });
});

test("copying an alternative number also triggers the box (under the main number)", { skip: skip }, async function () {
  await withPage({}, async function (page) {
    await page.goto(URL0 + "?insurer=wpa&query=payment");
    await page.evaluate(function () { document.querySelector("details.ipf-others").open = true; });
    await page.click(".ipf-other .ipf-copy");
    await page.waitForTimeout(100);
    var s = await state(page);
    assert.equal(s.boxShown, true); assert.equal(s.bandShown, false);
    var under = await page.evaluate(function () {
      var row = document.querySelector(".ipf-number-row").getBoundingClientRect();
      var box = document.querySelector(".ipf-copycta-wrap").getBoundingClientRect();
      return box.top >= row.bottom - 1;
    });
    assert.equal(under, true);
  });
});

test("reduced motion: box appears instantly, without animation classes", { skip: skip }, async function () {
  await withPage({ reducedMotion: "reduce" }, async function (page) {
    await page.goto(URL0 + "?insurer=bupa&query=invoice");
    await page.click(".ipf-number-row .ipf-copy");
    await page.waitForTimeout(50);
    var s = await state(page);
    assert.equal(s.boxShown, true); assert.equal(s.bandShown, false);
    assert.ok(!/is-expanding/.test(s.wrapClass) && !/is-swaying/.test(s.boxClass), s.wrapClass + " / " + s.boxClass);
    var h = await page.$eval(".ipf-copycta-wrap", function (w) { return w.getBoundingClientRect().height; });
    assert.ok(h > 20, "box at full height immediately");
  });
});

test.after(function () { try { fs.unlinkSync(pageFile); } catch (e) {} });
