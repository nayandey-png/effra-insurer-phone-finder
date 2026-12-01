"use strict";
// Copy-triggered CTA: link URLs (Node) and behaviour in a real browser (Playwright).
// The browser tests are skipped, with a message, where Playwright/Chromium isn't installed.
var test = require("node:test");
var assert = require("node:assert/strict");
var path = require("path");
var E = require("../src/engine.js");
var build = require("../build.js");

var COPY_URL = "https://www.effra.io/get-a-demo?lp_source=Insurer+Phone+Number+Finder";
var BUPA_PAGE = "https://www.effra.io/integrations/insurers/bupa-automated-billing-for-healthcare-providers";
var DEFAULT_PAGE = "https://www.effra.io/?lp_source=Insurer+Phone+Number+Tool";
var D = E.DATA;

test("copy CTA: one get-a-demo URL and its own text; band URLs unchanged", function () {
  assert.equal(D.cta.copyUrl, COPY_URL);
  assert.equal(D.cta.copyText, "About to sit on hold? You have better things to be doing. Join the 1000+ providers letting Effra do their chasing.");
  // Band links are untouched.
  assert.equal(E.getStep({ insurer: "bupa", query: "invoice" }).result.ctaUrl, BUPA_PAGE);
  assert.equal(E.getStep({ insurer: "cigna", memberId: "none" }).result.ctaUrl, DEFAULT_PAGE);
  assert.equal(D.cta.defaultUrl, DEFAULT_PAGE);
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

test("first copy on each card opens the box and hides the band; later copies on that card don't", { skip: skip }, async function () {
  await withPage({}, async function (page) {
    await page.goto(URL0 + "?insurer=bupa&query=invoice");
    var s = await state(page);
    assert.equal(s.boxShown, false); assert.equal(s.bandShown, true);
    assert.deepEqual(await page.$eval(".ipf-band a", function (a) { return [a.getAttribute("href"), a.getAttribute("target")]; }), [BUPA_PAGE, "_top"]);
    await page.click(".ipf-number-row .ipf-copy");
    await page.waitForTimeout(100);
    s = await state(page);
    assert.equal(s.boxShown, true); assert.equal(s.bandShown, false);
    assert.equal(s.href, COPY_URL); assert.equal(s.target, "_top");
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
    // A second result (via Return to main menu): band shows until its first copy,
    // which opens the box with the animation again; a second copy there doesn't.
    await page.click("text=Return to main menu");
    await page.click(".ipf-option:has-text('Cigna')");
    await page.click("text=No member ID");
    s = await state(page);
    assert.equal(s.boxShown, false); assert.equal(s.bandShown, true);
    await page.click(".ipf-number-row .ipf-copy");
    await page.waitForTimeout(100);
    s = await state(page);
    assert.equal(s.boxShown, true); assert.equal(s.bandShown, false);
    assert.match(s.wrapClass, /is-expanding/, "expand animation runs on the second card");
    await page.waitForTimeout(800);
    assert.match((await state(page)).boxClass, /is-swaying/, "sway runs on the second card");
    await page.waitForTimeout(1600);
    await page.evaluate(function () { document.querySelector(".ipf-copycta").classList.remove("is-swaying"); });
    await page.click(".ipf-number-row .ipf-copy");
    await page.waitForTimeout(800);
    s = await state(page);
    assert.ok(!/is-swaying/.test(s.boxClass) && !/is-expanding/.test(s.wrapClass), "second copy on the same card must not animate");
    // Back, then the same answer again: the same result is a fresh card, so its first
    // copy opens the box again.
    await page.click(".ipf-actions button:has-text('Back')");
    await page.click("text=No member ID");
    s = await state(page);
    assert.equal(s.boxShown, false); assert.equal(s.bandShown, true);
    await page.click(".ipf-number-row .ipf-copy");
    await page.waitForTimeout(100);
    s = await state(page);
    assert.equal(s.boxShown, true); assert.equal(s.bandShown, false);
  });
});

test("default-URL insurer (Cigna): box link is the get-a-demo URL, target _top; band unchanged", { skip: skip }, async function () {
  await withPage({}, async function (page) {
    await page.goto(URL0 + "?insurer=cigna&memberId=none");
    await page.click(".ipf-number-row .ipf-copy");
    await page.waitForTimeout(100);
    var s = await state(page);
    assert.equal(s.href, COPY_URL); assert.equal(s.target, "_top");
    var band = await page.$eval(".ipf-band a", function (a) { return [a.getAttribute("href"), a.getAttribute("target")]; });
    assert.deepEqual(band, [DEFAULT_PAGE, "_top"]);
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

// Click a tel: link in the page and report whether anything prevented its default.
// A window listener (registered by the test, runs after the link's own handlers)
// records defaultPrevented, then cancels the navigation so the test page stays put.
async function tapNumber(page, selector) {
  return page.evaluate(function (sel) {
    var a = document.querySelector(sel);
    var before = [a.getAttribute("href"), a.getAttribute("target")];
    var seen = null;
    function spy(e) { seen = e.defaultPrevented; e.preventDefault(); }
    window.addEventListener("click", spy);
    a.click();
    window.removeEventListener("click", spy);
    return { prevented: seen, before: before, after: [a.getAttribute("href"), a.getAttribute("target")] };
  }, selector);
}

test("tapping the phone number opens the box without blocking the call; shares the per-card flag with Copy", { skip: skip }, async function () {
  await withPage({}, async function (page) {
    // Fresh card: tap the main number.
    await page.goto(URL0 + "?insurer=bupa&query=invoice");
    var t = await tapNumber(page, ".ipf-number-row > a.ipf-number");
    assert.equal(t.prevented, false, "the tel: click's default must not be prevented");
    assert.deepEqual(t.before, ["tel:03457553333", "_top"]);
    assert.deepEqual(t.after, t.before, "href and target unchanged");
    await page.waitForTimeout(100);
    var s = await state(page);
    assert.equal(s.boxShown, true); assert.equal(s.bandShown, false);
    assert.match(s.wrapClass, /is-expanding/);
    // Then Copy on the same card: no re-animation.
    await page.waitForTimeout(2300);
    await page.evaluate(function () { document.querySelector(".ipf-copycta").classList.remove("is-swaying"); });
    await page.click(".ipf-number-row .ipf-copy");
    await page.waitForTimeout(800);
    s = await state(page);
    assert.ok(!/is-swaying/.test(s.boxClass) && !/is-expanding/.test(s.wrapClass), "Copy after a number tap must not re-animate");

    // Fresh card the other way round: Copy first, then tap the number.
    await page.goto(URL0 + "?insurer=healix&query=preauth");
    await page.click(".ipf-number-row .ipf-copy");
    await page.waitForTimeout(2500);
    await page.evaluate(function () { document.querySelector(".ipf-copycta").classList.remove("is-swaying"); });
    t = await tapNumber(page, ".ipf-number-row > a.ipf-number");
    assert.equal(t.prevented, false);
    await page.waitForTimeout(800);
    s = await state(page);
    assert.equal(s.boxShown, true);
    assert.ok(!/is-swaying/.test(s.boxClass) && !/is-expanding/.test(s.wrapClass), "number tap after Copy must not re-animate");

    // An alternative number also triggers it on a fresh card, and isn't blocked.
    await page.goto(URL0 + "?insurer=wpa&query=payment");
    await page.evaluate(function () { document.querySelector("details.ipf-others").open = true; });
    t = await tapNumber(page, ".ipf-other a.ipf-number");
    assert.equal(t.prevented, false);
    assert.deepEqual(t.after, t.before);
    await page.waitForTimeout(100);
    s = await state(page);
    assert.equal(s.boxShown, true); assert.equal(s.bandShown, false);
  });
});

test("'Other … lines' panel never shows the same label text twice", { skip: skip }, async function () {
  var withAlts = E.enumeratePaths().filter(function (p) { return p.step.type === "result" && p.step.result.alternatives.length; });
  assert.ok(withAlts.length > 10);
  await withPage({}, async function (page) {
    for (var i = 0; i < withAlts.length; i++) {
      var p = withAlts[i];
      await page.goto(URL0 + "?" + new URLSearchParams(p.state).toString());
      var texts = await page.evaluate(function () {
        var d = document.querySelector("details.ipf-others"); d.open = true;
        return [d.querySelector("summary > span").textContent]
          .concat([].map.call(d.querySelectorAll(".ipf-other-label"), function (l) { return l.textContent; }));
      });
      var norm = texts.map(function (t) { return t.replace(/\s*\(\d+\)\s*$/, "").trim().toLowerCase(); });
      assert.equal(new Set(norm).size, norm.length, p.step.result.routeId + " repeats a label: " + JSON.stringify(texts));
    }
    // Allianz: no label inside, number and Copy still shown.
    await page.goto(URL0 + "?insurer=allianz");
    var allianz = await page.evaluate(function () {
      var d = document.querySelector("details.ipf-others"); d.open = true;
      var li = d.querySelector(".ipf-other");
      return { heading: d.querySelector("summary > span").textContent, labels: d.querySelectorAll(".ipf-other-label").length,
        number: li.querySelector("a.ipf-number").textContent, copy: !!li.querySelector(".ipf-copy") };
    });
    assert.deepEqual(allianz, { heading: "Other Allianz number", labels: 0, number: "+353 160 1300", copy: true });
    // Other insurers keep their labels.
    await page.goto(URL0 + "?insurer=wpa&query=payment");
    assert.deepEqual(await page.$$eval(".ipf-other-label", function (l) { return l.map(function (x) { return x.textContent; }); }),
      ["Invoice queries", "Treatment or claim queries"]);
    await page.goto(URL0 + "?insurer=axa&query=invoice&invoiceType=specific");
    assert.deepEqual(await page.$$eval(".ipf-other-label", function (l) { return l.map(function (x) { return x.textContent; }); }),
      ["Invoice queries and invoice statuses"]);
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
