// End-to-end test: loads the built extension in Chromium and runs scan -> human check -> removal -> verify against fake brokers.
// Usage: node test/e2e.mjs <built extension dir>
var S_TOTAL = -2;
import { createRequire } from 'node:module';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startFakeBrokers } from './fake-brokers.mjs';
import { runRemovalTests } from './removal-tests.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const extDir = process.argv[2];
const SHOTS = process.argv[3];
const fails = [];
const check = (name, ok, extra) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  ' + JSON.stringify(extra))); if (!ok) fails.push(name); };

const { server, base } = await startFakeBrokers(8377);
const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'unlist-')), { channel: 'chromium', headless: true,
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`], viewport: { width: 1200, height: 900 } });
try {
  let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  const extId = new URL(sw.url()).host;
  const app = await ctx.newPage();
  const errors = []; app.on('pageerror', e => errors.push(e.message)); app.on('console', m => m.type() === 'error' && errors.push(m.text()));
  await app.goto(`chrome-extension://${extId}/index.html`);
  await app.evaluate(() => { window.__sts = []; window.UnlistEngine.onStatus((id, st) => window.__sts.push({ site: st.site, mode: st.mode, text: st.text, kind: st.kind })); });
  const state = () => app.evaluate(() => JSON.parse(localStorage.getItem('unlist.state.v1')));
  const st = async (name, sid) => { const s = await state(); const p = s.people.find(x => x.first === name); return s.status[p.id + '|' + sid] || {}; };
  const addPerson = async (f) => {
    await app.click('nav [data-v=family]'); await app.click('[data-act=edit-person][data-id=new]');
    for (const [k, v] of Object.entries(f)) await app.fill(`#pform [name=${k}]`, v);
    await app.click('#pform button[type=submit]');
  };
  const showAll = async () => { if ((await app.locator('[data-act=scan-expand]').getAttribute('aria-expanded')) === 'false') await app.click('[data-act=scan-expand]'); };
  await app.click('nav [data-v=family]'); await app.click('[data-act=edit-person][data-id=new]');
  check('A1: First name has no "optional if you give a phone or address" hint', !(await app.locator('#pform').innerText()).includes('optional if you give') && (await app.locator('#pform label:has-text("First name")').first().innerText()).trim() === 'First name', await app.locator('#pform label').first().innerText());
  check('A2: no "Start scan" button while nobody is added', await app.locator('[data-act=family-scan]').count() === 0, {});
  await addPerson({ first: 'Nathan', last: 'McAllister', birthYear: '1982', emails: 'nate@example.com', phones: '555-123-4567', street: '12 North Oak Street', city: 'Austin', state: 'TX', zip: '78701' });
  await addPerson({ first: 'Sarah', last: 'McAllister', other: 'Kowalski', birthYear: '1985', emails: 'sarah@example.com', city: 'Austin', state: 'TX' });

  // ---- scan
  await app.click('nav [data-v=scan]');
  { const tilesOf = () => app.locator('[data-act=scan-tile]:not([data-k=index])').evaluateAll(els => els.map(e => e.dataset.k));
    const before = await tilesOf(), intro = (await app.locator('main .lead').first().innerText()).trim();
    check('B1: the intro is exactly one sentence', intro === 'Unlist will open a second browser window to search. Please don’t touch that window while the scan is in progress.', intro);
    const mt = await app.locator('main').innerText();
    check('B1: no long intro, no "each location is in exactly one box", no email notice at the top, a short sum line', !/each location is in exactly one box|opens a second browser window, searches|Add an email address/.test(mt) && /^\d+ checks? · 2 people × \d+ sites$/.test((await app.locator('#scan-sum').innerText()).trim()), { sum: await app.locator('#scan-sum').innerText() });
    check('B3: Search engines card is one sentence and the button says exactly "Scan Search Engines"', (await app.locator('[data-act=index-run]').innerText()).trim() === 'Scan Search Engines' && mt.includes('Optional: look on Bing and DuckDuckGo for the sites Unlist can’t read. You may have to pass a check.'), {});
    check('B4: tiles in a fixed order, "Not scanned yet" holds every check before a scan', before.join() === 'found,review,clean,needs,cant,notscanned' && +(await app.locator('[data-act=scan-tile][data-k=notscanned] b').innerText()) > 0, before);
    check('B4: tiles sit directly under the Start button', await app.evaluate(() => { const b = document.querySelector('[data-act=scan-start]').closest('.row'), t = document.querySelector('.tiles'); let n = b.nextElementSibling; return n === t; }), {});
    global.__tilesBefore = before; }
  // 0.4.4: close every scan tab twice while the slow sites of two different families are loading
  const closer = 
(async () => {
    const seen = new Set(), t0 = Date.now();
    while (Date.now() - t0 < 170000 && seen.size < 2) {
      const hs = ((await (await fetch(base + '/_state')).json()).hits || []);
      for (const s of ['fake37', 'fake38']) if (!seen.has(s) && hs.some(h => h.site === s)) { seen.add(s); await new Promise(r => setTimeout(r, 600)); for (const pg of ctx.pages()) if (pg !== app) await pg.close().catch(() => {}); }
      await new Promise(r => setTimeout(r, 250));
    }
  })();
  await app.click('nav [data-v=family]');
  check('A2: Start scan sits next to "+ Add a person" once someone is added', await app.locator('[data-act=family-scan]').count() === 1 && /Start scan/.test(await app.locator('[data-act=family-scan]').innerText()), {});
  await app.click('[data-act=family-scan]');
  await app.waitForSelector('[data-act=scan-stop]', { timeout: 10000 });
  check('A2: Start scan goes to the Scan screen and starts the scan', await app.locator('h1:has-text("Scan")').count() === 1 && await app.locator('[data-act=scan-stop]').count() === 1, {});
  if (SHOTS) await app.screenshot({ path: SHOTS + '/scan-running.png' });
  { // B6: while scanning: the bar, one line, a compact list of the sites being read - and nothing else
    let line = '', items = [], bad = '';
    for (let i = 0; i < 60 && !(items.length && /^Checking \d+ of \d+ · (about \d+ min left|less than a minute left|almost done)$/.test(line)); i++) { line = (await app.locator('.prog-line').first().innerText().catch(() => '')).trim(); items = await app.locator('.scan-now li').allInnerTexts().catch(() => []); await app.waitForTimeout(500); }
    const mt = await app.locator('main').innerText().catch(() => '');
    check('B6: progress shows the bar and one line "Checking N of M · about X min left"', await app.locator('.progress').count() === 1 && /^Checking \d+ of \d+ · (about \d+ min left|less than a minute left|almost done)$/.test(line), line);
    check('B6: the sites being read are listed as "Site – Loading | Searching | Waiting | Done | reason"', items.length > 0 && items.every(x => / – (Loading|Searching|Waiting|Done|[A-Z][a-z].+)$/.test(x.trim())), items);
    check('B6: no raw bar text ("so far", "{s}", "Please don\'t close this tab") on the Scan screen', !/so far|\{[sn]\}|close this tab|\(step \d of \d\)/.test(mt), mt.slice(0, 400));
    check('B4: the tiles look the same during the scan (same order)', (await app.locator('[data-act=scan-tile]:not([data-k=index])').evaluateAll(els => els.map(e => e.dataset.k))).join() === global.__tilesBefore.join(), {});
    check('B7: no summary while a scan is running', await app.locator('.sum').count() === 0, {}); }
  await app.waitForSelector('[data-act=scan-start]', { timeout: 900000 });
  await closer;
  { // 0.4.11: a card says the quick scan is complete; "Continue with Deep Scan" only makes the searches the quick scan did not make
    const card = app.locator('#scan-done');
    check('0.4.11: after a quick scan a card says "Quick scan complete" with See results and Continue with Deep Scan', await card.count() === 1 && /Quick scan complete/.test(await card.innerText()) && await card.locator('[data-act=scan-results]').count() === 1 && await card.locator('[data-act=scan-deeper]').count() === 1, await card.innerText().catch(() => ''));
    const snap = () => app.evaluate(() => { const A = window.UnlistApp, E = window.UnlistEngine, o = {}; let extra = 0; for (const p of A.state.people) for (const s of A.data().sources) { const st = A.getSt(p.id, s.id); if (!st.scan) continue; const x = st.scan.state === 'ok' ? E.extraSearches(p, s) : 0; extra += x; o[p.id + '|' + s.id] = { t: st.scan.t, st: st.scan.state, s: st.s, n: (st.listings || []).length, x }; } return { o, extra }; });
    const before = await snap(), h0 = ((await (await fetch(base + '/_state')).json()).hits || []).length;
    await card.locator('[data-act=scan-deeper]').click();
    await app.waitForSelector('[data-act=scan-stop]', { timeout: 10000 }); await app.waitForSelector('[data-act=scan-start]', { timeout: 600000 });
    const after = await snap(), h1 = ((await (await fetch(base + '/_state')).json()).hits || []).length;
    const bad = Object.keys(before.o).filter(k => { const b = before.o[k], a = after.o[k]; return !a || a.st !== b.st || a.n < b.n || (!b.x && a.t !== b.t) || (b.s === 'found' && a.s !== 'found'); });
    check('0.4.11: the deep scan keeps every quick result, never drops a listing, and does not touch sites with nothing extra to search', before.extra > 0 && bad.length === 0, { extra: before.extra, bad: bad.slice(0, 5).map(k => [k, before.o[k], after.o[k]]) });
    check('0.4.11: the deep scan loads no more pages than its extra searches', h1 - h0 <= before.extra, { loads: h1 - h0, extra: before.extra });
    check('0.4.11: afterwards the card says "Deep scan complete" and offers no second deep scan', /Deep scan complete/.test(await card.innerText()) && await card.locator('[data-act=scan-deeper]').count() === 0, await card.innerText().catch(() => ''));
    await card.locator('[data-act=scan-results]').click();
    check('0.4.11: "See results" closes the card', await app.locator('#scan-done').count() === 0, {});
    await app.evaluate(() => { document.querySelector('input[name=deep][value="0"]').click(); }); }
  { const sm = await app.locator('.sum').count(), ex = await app.locator('[data-act=scan-expand]').getAttribute('aria-expanded');
    check('B7: after the scan the top is a summary and the list is collapsed by default', sm === 1 && ex === 'false' && await app.locator('#scan-list').count() === 0, { sm, ex });
    const bar = await app.locator('.sbar').getAttribute('aria-label'), legend = await app.locator('.legend li').count(), sents = await app.locator('.sent:not(.sub)').allInnerTexts();
    check('B7: a stacked bar with a text equivalent and a legend', /^How the \d+ checks split: /.test(bar) && legend >= 3, { bar, legend });
    check('B7: story sentences, one per line, with one button each, zero-count ones hidden', sents.length >= 4 && sents.every(x => x.split(/\s+/).length <= 24) && /is exposed on at least \d+ sites?/.test(sents.join('|')) && !/\b0 sites/.test(sents.join('|')), sents);
    check('B7: the "found" sentence shows the add-an-email notice only if the person has no email', await app.locator('.sent.sub:has-text("Add an email address")').count() === 0, {});
    check('B7: "Show all sites" button is there', (await app.locator('[data-act=scan-expand]').innerText()).trim() === 'Show all sites', {}); }
  if (SHOTS) await app.screenshot({ path: SHOTS + '/scan-summary.png', fullPage: true });
  await showAll();
  { const mt = await app.locator('main').innerText();
    check('B2: filters are Person, Risk, Removal, Sort on one line; no "Site name contains" filter', await app.locator('.filters select').count() === 4 && await app.locator('input[data-k=q]').count() === 0 && !/name contains/i.test(mt) && await app.evaluate(() => { const f = [...document.querySelectorAll('.filters label')]; return f.every(l => Math.abs(l.getBoundingClientRect().top - f[0].getBoundingClientRect().top) < 8); }), {}); }
  const n1 = await st('Nathan', 'r-fake1-test');
  check('fake1: Nathan found', n1.s === 'found', n1);
  check('fake1: matched the "Mc Allister" spelling, rejected the 71-year-old and McGrath', (n1.listings || []).length === 1 && /Mc Allister/.test(n1.listings[0].name) && n1.listings[0].verdict === 'match', n1.listings);
  check('fake1: reasons mention relative', /Sarah/.test(JSON.stringify(n1.listings && n1.listings[0].reasons)), n1.listings);
  const s2 = await st('Sarah', 'r-fake2-test');
  check('fake2: Sarah found on sister site', s2.s === 'found', s2);
  const n3 = await st('Nathan', 'r-fake3-test');
  check('fake3: bot wall reported as needing a human, status untouched', n3.scan && n3.scan.state === 'human' && n3.s === 'unchecked', n3);
  const n5 = await st('Nathan', 'r-fake5-test');
  check('fake5: redesigned site reported as unreadable, not as clean', n5.scan && n5.scan.state === 'error' && n5.s === 'unchecked', n5);
  for (const sid of ['r-fake6-test', 'fake7', 'fake8']) {
    const g = await st('Nathan', sid);
    check(`${sid}: reported as gone, status na, goneAuto, not counted clean`, g.scan && g.scan.state === 'gone' && g.s === 'na' && g.goneAuto === true && g.s !== 'notfound', g);
  }
  console.log('gone details:', (await st('Nathan', 'r-fake6-test')).scan.detail, '|', (await st('Nathan', 'fake7')).scan.detail, '|', (await st('Nathan', 'fake8')).scan.detail);
  // 0.4.1: interactive-only sites, duplicates, strictness, changed no-results wording
  const g16 = await st('Nathan', 'r-fake16-test'), g17 = await st('Nathan', 'r-fake17-test');
  check('picture-CAPTCHA sites are not run in the bulk scan: state interactive, status untouched', g16.scan && g16.scan.state === 'interactive' && g16.s === 'unchecked' && /CAPTCHA/.test(g16.scan.detail) && g17.scan && g17.scan.state === 'interactive', [g16, g17]);
  check('interactive section: child site shown as same company, only the parent is offered', await app.locator('text=Can be checked with you').count() > 0 && await app.locator('[data-act=scan-retry][data-sid=r-fake16-test]').count() > 0 && await app.locator('[data-act=scan-retry][data-sid=r-fake17-test]').count() === 0 && await app.locator('text=same company as').count() > 0, {});
  const d19 = await st('Nathan', 'r-fake19-test'), d18 = await st('Nathan', 'r-fake18-test'), d20 = await st('Nathan', 'r-fake20-test');
  check('duplicates across name variants are collapsed into one listing', (d19.listings || []).length === 1 && d19.listings[0].dupes >= 1 && d19.listings[0].idKind === 'profileUrl', d19.listings);
  check('two same-city strangers are "possible", not "match"', d18.s === 'review' && (d18.listings || []).length === 2 && d18.listings.every(l => l.verdict === 'possible' && l.demoted), d18);
  check('changed no-results wording is "unsure", never clean', d20.scan && d20.scan.state === 'unsure' && /layout has changed/.test(d20.scan.detail) && d20.s === 'unchecked', d20);
  const pre3 = (await st('Nathan', 'r-fake3-test')).scan, pre5 = (await st('Nathan', 'r-fake5-test')).scan; // outcomes of the bulk scan, before anything is retried by hand
  check('fake5 error carries a page fingerprint', n5.scan.diag && typeof n5.scan.diag.textLen === 'number' && 'h1' in n5.scan.diag, n5.scan);
  // ---- 0.4.3: what runs in the bulk scan, shared back ends, busy pages, slow pages
  const e26 = await st('Nathan', 'r-fake26-test'), e27 = await st('Nathan', 'r-fake27-test'), e28 = await st('Nathan', 'r-fake28-test'), e29 = await st('Nathan', 'r-fake29-test');
  const e30 = await st('Nathan', 'r-fake30-test'), e31 = await st('Nathan', 'r-fake31-test'), e34 = await st('Nathan', 'r-fake34-test');
  check('a CAPTCHA step only inside a branch that does not apply runs in the bulk scan and finds the listing', e26.scan && e26.scan.state === 'ok' && (e26.listings || []).length >= 1, e26);
  check('a bulk run that meets a CAPTCHA part-way is recorded as interactive, not error', e27.scan && e27.scan.state === 'interactive' && /CAPTCHA/.test(e27.scan.detail), e27);
  check('a "Searching…" page that shows results after 14 s is waited for (timeout is 6 s)', e28.scan && e28.scan.state === 'ok' && (e28.listings || []).length >= 1, e28);
  check('a question that appears while searching is answered by its nested click', e29.scan && e29.scan.state === 'ok' && (e29.listings || []).length >= 1, e29);
  check('a tiny error page is retried once at the end and then reads fine', e30.scan && e30.scan.state === 'ok' && (e30.listings || []).length >= 1, e30);
  check('a site that keeps answering with a tiny error page after the retry is "blocked", rate-limited with a cooldown, and keeps its body text', e31.scan && e31.scan.state === 'blocked' && /Rate-limited – try this site again in a few hours/.test(e31.scan.detail) && e31.scan.cooldownUntil > Date.now() && e31.scan.diag && e31.scan.diag.body === 'Service Unavailable', e31);
  check('"This Website Has Permanently Closed" is gone, not error', e34.scan && e34.scan.state === 'gone', e34);
  { const g65 = await st('Nathan', 'r-fake65-test'), g66n = await st('Nathan', 'r-fake66-test'), h65 = ((await (await fetch(base + '/_state')).json()).hits || []).filter(h => h.site === 'fake65').length;
    check('C1: a gateway/timeout page ("Origin timed out") is tried again later and, if still down, reported as "not responding" in the try-later group', g65.scan && g65.scan.state === 'blocked' && g65.scan.detail === 'The site is not responding right now – try again later' && g65.scan.cooldownUntil > Date.now() && h65 >= 2 && await app.evaluate(() => { const A = window.UnlistApp, U = window.UnlistScanUI; const p = A.state.people[0]; return U.bucketOf(A.getSt(p.id, 'r-fake65-test')); }) === 'rate', { g65, h65 });
    check('C1: it is not reported as "could not read this page"', !/could not read/i.test(g65.scan.detail), g65.scan.detail);
    check('C1: a gateway page that clears up is read on the retry', g66n.scan && g66n.scan.state === 'ok', g66n.scan);
    check('C1: the row says so in the list', await app.locator('.trow:has-text("not responding right now")').count() >= 1, {}); }
  { const f60 = await st('Nathan', 'r-fake60-test'), f43 = await st('Nathan', 'r-fake43-test'), f20 = await st('Nathan', 'r-fake20-test'), dg = x => x.scan && x.scan.diag;
    const full = d => d && typeof d.titleLen === 'number' && typeof d.textLen === 'number' && 'forms' in d && 'inputs' in d && 'frame' in d && 'h1' in d && typeof d.snippet === 'string';
    check('C2: a human row carries a scrubbed page fingerprint and which signal triggered it (why)', f60.scan && f60.scan.state === 'human' && full(dg(f60)) && /^(title|selector|text):/.test(dg(f60).why || ''), f60.scan);
    check('C2: a clean (notfound) row carries the page fingerprint', f43.s === 'notfound' && full(dg(f43)), f43.scan);
    check('C2: an unsure row carries the page fingerprint', f20.scan && f20.scan.state === 'unsure' && full(dg(f20)), f20.scan); }
  const hits = ((await (await fetch(base + '/_state')).json()).hits || []).filter(h => ['fake30', 'fake32', 'fake33'].includes(h.site)).map(h => h.t).sort((a, b) => a - b);
  check('sites of one family are never hit back-to-back (>= 100 ms apart)', hits.length >= 4 && hits.every((x, i) => !i || x - hits[i - 1] >= 100), hits.map((x, i) => i ? x - hits[i - 1] : 0));
  check('gone sites shown in their own section', await app.locator('text=No longer operating').count() > 0, {});
  const n4 = await st('Nathan', 'fake4');
  check('fake4: generic scan found a text match', ['found', 'review'].includes(n4.s) && (n4.listings || []).length === 1, n4);
  const s4 = await st('Sarah', 'fake4');
  check('fake4: Sarah clean', s4.s === 'notfound', s4);
  if (SHOTS) await app.screenshot({ path: SHOTS + '/scan-done.png', fullPage: true });

  // ---- 0.4.5: 404 pages, rate limits, family scans, layout fallback, invisible badges, CAPTCHAs beside results
  { const hitsOf = async s => ((await (await fetch(base + '/_state')).json()).hits || []).filter(x => x.site === s && !x.kind).length;
    const x41 = await st('Nathan', 'r-fake41-test'), x42 = await st('Nathan', 'r-fake42-test'), x43 = await st('Nathan', 'r-fake43-test'), x44 = await st('Nathan', 'r-fake44-test');
    check('404: a spelling the site answers with "page not found" is skipped; the other spelling still finds the person (found, not clean)', x41.scan && x41.scan.state === 'ok' && x41.s === 'found' && (x41.listings || []).length >= 1, x41);
    check('404: when every spelling 404s the row is an error, never clean', x42.scan && x42.scan.state === 'error' && /did not accept this name in its address/.test(x42.scan.detail) && x42.s === 'unchecked', x42);
    check('invisible reCAPTCHA badge + "we could not find people named" = no results (clean), never human', x43.scan && x43.scan.state === 'ok' && x43.s === 'notfound', x43);
    check('invisible reCAPTCHA badge + results: the listing is read', x44.scan && x44.scan.state === 'ok' && x44.s === 'found' && (x44.listings || []).length >= 1, x44);
    const sts = await app.evaluate(() => window.__sts);
    check('the invisible-badge fakes never showed "needs you" or an ACTION bar', sts.filter(x => /FortyThree|FortyFour/.test(x.site || '')).length > 0 && sts.filter(x => /FortyThree|FortyFour/.test(x.site || '')).every(x => x.mode !== 'action' && !/needs you/i.test(x.text || '')), sts.filter(x => /FortyThree|FortyFour/.test(x.site || '')).slice(0, 4));
    const x45 = await st('Nathan', 'r-fake45-test'), x46 = await st('Nathan', 'r-fake46-test'), x48 = await st('Nathan', 'r-fake48-test');
    check('a long page that redirects to /ratelimited is blocked with a cooldown', x45.scan && x45.scan.state === 'blocked' && x45.scan.cooldownUntil > Date.now(), x45.scan);
    check('layout fallback: a one-person page ("Name, 44 City, ST") is read as a real listing', x46.scan && x46.scan.state === 'ok' && (x46.listings || []).length === 1 && x46.listings[0].idKind !== 'page' && !x46.listings[0].generic && ['found', 'review'].includes(x46.s), x46);
    check('a form that did not submit is named even when the URL changed', x48.scan && x48.scan.state === 'error' && /did not submit/.test(x48.scan.detail), x48.scan);
    const c = async n => (await st('Nathan', 'r-fake' + n + '-test')).scan || {};
    check('family scan (parent-only): the representative is read once, its sisters are "covered"', await hitsOf('fake49') >= 1 && await hitsOf('fake50') === 0 && await hitsOf('fake51') === 0 && await hitsOf('fake52') === 0, { h49: await hitsOf('fake49'), h50: await hitsOf('fake50') });
    const c50 = await c(50), c51 = await c(51), c52 = await c(52);
    check('covered rows say "same company as ..."', [c50, c51, c52].every(x => x.state === 'covered' && /Same company as .* checking it is enough/.test(x.detail)), [c50, c51, c52]);
    const st49 = await st('Nathan', 'r-fake49-test'); check('the representative has the listing', st49.s === 'found', st49);
    const NP = (await state()).people.length; // each person is a separate group: the head and one sister are read once per person
    check('paywall family: the first sister is tried once, then the rest are marked paywall without a visit', await hitsOf('fake53') === NP && await hitsOf('fake54') === NP && await hitsOf('fake55') === 0 && await hitsOf('fake56') === 0, { h: [await hitsOf('fake53'), await hitsOf('fake54'), await hitsOf('fake55'), await hitsOf('fake56')] });
    const c55 = await c(55), c56 = await c(56); check('unvisited paywall sisters are paywall rows', c55.state === 'paywall' && c56.state === 'paywall' && /Same company as/.test(c55.detail || ''), [c55, c56]);
    const x57 = await st('Nathan', 'r-fake57-test'), x58 = await c(58), x60 = await c(60), x61 = await st('Nathan', 'r-fake61-test');
    check('veripages shape: first spelling "no results", second spelling has people: ok with listings in the bulk scan', x57.scan && x57.scan.state === 'ok' && x57.s === 'found' && (x57.listings || []).length === 1, x57);
    check('a check on the first page is "human" in the bulk scan, a permanent check too', x58.state === 'human' && x60.state === 'human', [x58, x60]);
    check('a page that redirects and fills in slowly is read (the bar survives the redirect)', x61.scan && x61.scan.state === 'ok' && (x61.listings || []).length === 1, x61);
    const x59 = await st('Nathan', 'r-fake59-test');
    check('a CAPTCHA widget next to every result: results read, state ok, removal flagged as needing a CAPTCHA, no human check', x59.scan && x59.scan.state === 'ok' && x59.scan.captchaForRemoval === true && x59.s === 'found' && (x59.listings || []).length === 1 && x59.listings[0].captchaForRemoval === true, x59);
    check('that page never showed an ACTION bar or "needs you"', sts.filter(x => /FiftyNine/.test(x.site || '')).length > 0 && sts.filter(x => /FiftyNine/.test(x.site || '')).every(x => x.mode !== 'action' && !/needs you/i.test(x.text || '')), sts.filter(x => /FiftyNine/.test(x.site || '')).slice(0, 4));
    check('every scan tab said what it was doing: WAIT texts name the site and the person label', sts.some(x => x.mode === 'wait' && /Nathan/.test(x.text || '') && /step \d of \d/.test(x.text || '')), sts.slice(0, 3));
    check('a site that needs removal CAPTCHA shows that on the listing', await app.locator('text=Removal needs you to tick a CAPTCHA').count() > 0, {});
    // removal on that page: the person ticks the box of the matched record only; Unlist presses that row's button
    await app.waitForFunction(() => !document.querySelector('.job .spin'), null, { timeout: 60000 });
    const rmP = ctx.waitForEvent('page'); await app.click('[data-act=l-remove][data-sid=r-fake59-test] >> nth=0'); await app.click('[data-act=send-go]'); const rm = await rmP; // 0.4.9: the first real removal on a site asks once
    await rm.waitForSelector('li[data-id="101"] button.rm', { timeout: 20000 });
    const barOf = pg => pg.evaluate(() => { const h = document.getElementById('unlist-bar-host'); return h && h.shadowRoot ? h.shadowRoot.textContent.replace(/\s+/g, ' ') : ''; }).catch(() => '');
    for (let i = 0; i < 40 && !/tick .I.m not a robot/i.test(await barOf(rm)); i++) await rm.waitForTimeout(500);
    const bt = await barOf(rm);
    check('removal on a CAPTCHA-per-row page: ACTION bar names the outlined record and says Unlist presses the button afterwards', /Unlist needs you: tick .I.m not a robot. next to the outlined record/.test(bt) && /presses .Remove My Info. for you afterwards/.test(bt), bt);
    const ol = await rm.evaluate(() => [101, 102].map(i => getComputedStyle(document.querySelector(`li[data-id="${i}"]`)).outlineStyle));
    check('only the matched record is outlined', ol[0] === 'solid' && ol[1] === 'none', ol);
    check('Unlist never ticks the CAPTCHA: nothing removed before the person ticks', ((await (await fetch(base + '/_state')).json()).removals || []).length === 0, {});
    await rm.waitForTimeout(1500); check('and it still waits', ((await (await fetch(base + '/_state')).json()).removals || []).length === 0, {});
    await rm.check('li[data-id="101"] input.tick');
    await app.waitForFunction(() => { const s = JSON.parse(localStorage.getItem('unlist.state.v1')); return Object.entries(s.status).some(([k, v]) => k.endsWith('r-fake59-test') && v.s === 'requested'); }, null, { timeout: 30000 });
    const rem = (await (await fetch(base + '/_state')).json()).removals || [];
    check('after the tick, that row\'s button was pressed (record 101 only)', rem.length === 1 && rem[0].id === '101', rem);
    await app.click('[data-act=job-close]').catch(() => {});
  }

  // ---- human check retry
  console.log('fake3 before retry:', JSON.stringify(await app.evaluate(() => { const s = JSON.parse(localStorage.getItem('unlist.state.v1')); const k = Object.keys(s.status).find(k => k.endsWith('r-fake3-test')); return { scan: s.status[k].scan && s.status[k].scan.state, st: s.status[k].s, btn: document.querySelectorAll('[data-act=scan-retry][data-sid=r-fake3-test]').length, running: !!document.querySelector('[data-act=scan-stop]'), pages: 0 }; })), 'open pages', ctx.pages().length);
  const [chal] = await Promise.all([ctx.waitForEvent('page'), app.click('[data-act=scan-retry][data-sid=r-fake3-test] >> nth=0')]);
  await chal.waitForSelector('#iamhuman', { timeout: 40000 }).catch(async e => { console.log('fake3 challenge diag:', chal.url(), (await chal.evaluate(() => document.body && document.body.innerText.slice(0, 200)).catch(() => 'n/a')), ctx.pages().map(x => x.url())); throw e; });
  await chal.waitForTimeout(13500); // engine waits to see whether the check clears by itself, then asks the person
  if (SHOTS) await chal.screenshot({ path: SHOTS + '/human-check.png' });
  await chal.click('#iamhuman');
  await app.waitForFunction(() => { const s = JSON.parse(localStorage.getItem('unlist.state.v1')); return Object.entries(s.status).some(([k, v]) => k.endsWith('r-fake3-test') && v.scan && v.scan.state === 'ok'); }, null, { timeout: 60000 });
  check('fake3: readable after the person passed the check', ['found', 'notfound'].includes((await st('Nathan', 'r-fake3-test')).s) || ['found', 'notfound'].includes((await st('Sarah', 'r-fake3-test')).s), {});
  await app.click('[data-act=job-close]').catch(() => {});

  // ---- automatic removal with CAPTCHA + email confirmation
  const optP = ctx.waitForEvent('page'); await app.click('[data-act=l-remove][data-sid=r-fake1-test] >> nth=0'); await app.click('[data-act=send-go]'); const opt = await optP;
  await opt.waitForSelector('#notrobot', { timeout: 20000 });
  await opt.waitForFunction(() => document.querySelector('#user_name').value.length > 0, null, { timeout: 20000 });
  const filled = await opt.evaluate(() => ({ n: document.querySelector('#user_name').value, e: document.querySelector('#user_email').value, u: document.querySelector('#url').value }));
  check('opt-out form filled with the listing’s own name, email and URL', filled.n === 'Nathan J Mc Allister' && filled.e === 'nate@example.com' && /fake1\/p\/101/.test(filled.u), filled);
  const before = await (await fetch(base + '/_state')).json();
  check('nothing submitted before the CAPTCHA is solved', before.submissions.length === 0, before);
  await opt.waitForTimeout(1500);
  if (SHOTS) await opt.screenshot({ path: SHOTS + '/captcha-wait.png' });
  await opt.click('#notrobot');
  await app.waitForFunction(() => { const s = JSON.parse(localStorage.getItem('unlist.state.v1')); return Object.entries(s.status).some(([k, v]) => k.endsWith('r-fake1-test') && (v.listings || []).some(l => l.awaitingEmail)); }, null, { timeout: 40000 });
  check('0.4.9: after the form is sent the listing waits for the confirmation email (not marked done)', /waiting for the confirmation email/.test(await app.locator('main').innerText()), {});
  if (SHOTS) await opt.screenshot({ path: SHOTS + '/email-confirm.png' });
  await fetch(base + '/fake1/confirm?id=101'); // the person opens the link in their own mail
  await app.click('[data-act=em-clicked][data-sid=r-fake1-test] >> nth=0'); // the person clicked the link in their mail; this recipe has no steps after the link
  await app.waitForFunction(() => { const s = JSON.parse(localStorage.getItem('unlist.state.v1')); return Object.entries(s.status).some(([k, v]) => k.endsWith('r-fake1-test') && v.s === 'requested'); }, null, { timeout: 30000 });
  const after = await (await fetch(base + '/_state')).json();
  check('exactly one request submitted, with CAPTCHA token', after.submissions.length === 1 && after.submissions[0]['g-recaptcha-response'] === 'tok123' && after.submissions[0].fullname === 'Nathan J Mc Allister', after.submissions);
  check('status is "requested", not "removed"', (await st('Nathan', 'r-fake1-test')).s === 'requested', {});
  const sis = await st('Nathan', 'r-fake2-test');
  check('sister site marked as covered by the same request', sis.s === 'requested' && sis.req && sis.req.covered, sis);
  await app.click('[data-act=job-close]').catch(() => {});

  // ---- 0.4.9: safe removal (dry run, step log, email step, exact record, evidence, gates)
  await runRemovalTests({ ctx, app, base, check, SHOTS });
  await app.click('nav [data-v=scan]');

  // ---- 0.4.4: payment wall, closed tabs, rate limits, diagnostics, tiles
  const w35 = await st('Nathan', 'r-fake35-test'), w36 = await st('Nathan', 'r-fake36-test'), w39 = await st('Nathan', 'r-fake39-test'), w40 = await st('Nathan', 'r-fake40-test'), w5 = await st('Nathan', 'r-fake5-test');
  check('a payment prompt is "paywall", not human or error, with the do-not-pay wording', w35.scan && w35.scan.state === 'paywall' && /do not pay/.test(w35.scan.detail) && /email or the opt-out form/.test(w35.scan.detail), w35);
  check('a sister site of a paywalled site is still tried (it can differ)', w36.scan && w36.scan.state === 'ok' && (w36.listings || []).length >= 1, w36);
  check('paywall rows offer the opt-out steps, never "Open and retry"', await app.locator('h3:has-text("payment card")').count() > 0 && await app.locator('[data-act=scan-retry][data-sid=r-fake35-test]').count() === 0, {});
  const allSt = Object.values((await state()).status);
  check('closed scan tabs: no row says "No tab with id" and none is left at "will try once more"', allSt.every(x => !x.scan || !/No tab with id|will try once more/.test(x.scan.detail || '')), allSt.filter(x => x.scan && /No tab with id|will try once more/.test(x.scan.detail || '')).map(x => x.scan));
  const w37 = await st('Nathan', 'r-fake37-test'), w38 = await st('Nathan', 'r-fake38-test'), v37 = await st('Sarah', 'r-fake37-test'), v38 = await st('Sarah', 'r-fake38-test');
  check('closed scan tabs: the interrupted slow sites were retried and read', [w37, w38, v37, v38].every(x => x.scan && x.scan.state === 'ok'), [w37.scan, w38.scan, v37.scan, v38.scan]);
  check('a rate-limited site after the retry says so and gets a cooldown', w39.scan && w39.scan.state === 'blocked' && /Rate-limited/.test(w39.scan.detail) && w39.scan.cooldownUntil > Date.now(), w39.scan);
  check('a form that does not submit is named as such', w40.scan && w40.scan.state === 'error' && /did not submit/.test(w40.scan.detail), w40.scan);
  check('error and unsure rows carry a short text snippet of the page', w5.scan && w5.scan.diag && typeof w5.scan.diag.snippet === 'string' && /brand new look/.test(w5.scan.diag.snippet) && w40.scan.diag && /Start a Free Search/.test(w40.scan.diag.snippet), w5.scan && w5.scan.diag);
  { // 0.4.9 item 5: a Cloudflare block is a block, redirects and empty pages are retried once, every unsure row carries diag
    const BL = 'This site blocked the request – try later or open it by hand';
    const x73 = await st('Nathan', 'r-fake73-test'), x74 = await st('Nathan', 'r-fake74-test'), x75 = await st('Nathan', 'r-fake75-test'), x77 = await st('Nathan', 'fake77'), hs = (await (await fetch(base + '/_state')).json()).hits || [];
    check('5a: a Cloudflare "Attention Required! / Sorry, you have been blocked" page is a block, not a human check', x73.scan && x73.scan.state === 'blocked' && x73.scan.detail === BL, x73.scan);
    check('5a: it sits in the can\'t-be-checked / try-later group with a plain text and no "Open and solve" check', await app.locator('text=' + BL).count() > 0 && !(x73.scan.state === 'human'), {});
    check('5b: "Redirects to another website" is asked once more later, then read', hs.filter(h => h.site === 'fake74').length >= 2 && x74.scan && x74.scan.state === 'ok', [hs.filter(h => h.site === 'fake74').length, x74.scan]);
    check('5c: an empty page is asked once more later, then read', hs.filter(h => h.site === 'fake75').length >= 2 && x75.scan && x75.scan.state === 'ok', [hs.filter(h => h.site === 'fake75').length, x75.scan]);
    check('5d: a human-check row of the generic scanner carries diag and why', x77.scan && x77.scan.state === 'human' && x77.scan.diag && typeof x77.scan.diag === 'object' && !!x77.scan.diag.why, x77.scan);
    const bad = []; for (const [k, v] of Object.entries((await state()).status)) { const sc = v.scan; if (sc && ['notfound', 'human', 'unsure', 'error'].includes(sc.state) && !sc.diag && v.s !== 'notfound') bad.push(k + ':' + sc.state); else if (sc && ['human', 'unsure', 'error'].includes(sc.state) && !sc.diag) bad.push(k + ':' + sc.state); }
    const nf = Object.entries((await state()).status).filter(([k, v]) => v.scan && v.scan.state === 'ok' && v.s === 'notfound' && /r-(courtrec|propertyrecord|peoplesearch)|r-fake1-test$|r-fake20-test$/.test(k));
    check('5d: every human / unsure / error row carries diag', bad.length === 0, bad.slice(0, 8));
    check('5d: recipe-scanned "no results" rows carry diag as well', (await Promise.all(Object.values((await state()).status).filter(v => v.scan && v.scan.state === 'ok' && v.s === 'notfound').slice(0, 400).map(async v => !!v.scan.diag))).filter(x => !x).length === 0, Object.entries((await state()).status).filter(([k, v]) => v.scan && v.scan.state === 'ok' && v.s === 'notfound' && !v.scan.diag).map(([k]) => k).slice(0, 8)); }
  check('error rows offer "Open and retry"', await app.locator('[data-act=scan-retry][data-sid=r-fake5-test]').count() > 0, {});
  const hits31 = ((await (await fetch(base + '/_state')).json()).hits || []).filter(h => h.site === 'fake39').length;
  // tiles are toggle buttons that filter the list
  const tile = k => app.locator(`[data-act=scan-tile][data-k=${k}]`);
  check('tiles are buttons with aria-pressed', await tile('found').count() === 1 && (await tile('found').getAttribute('aria-pressed')) === 'false', {});
  const rowsBefore = await app.locator('.blitz, .src').count();
  await tile('found').click();
  check('clicking a tile selects it and filters the list', (await tile('found').getAttribute('aria-pressed')) === 'true' && await app.locator('h3.cathead:has-text("Could not be read")').count() === 0 && await app.locator('h3.cathead:has-text("Found")').count() === 1 && /\d+ of \d+ shown/.test(await app.locator('#shown-count').innerText()), {});
  await tile('found').click();
  check('clicking again clears it', (await tile('found').getAttribute('aria-pressed')) === 'false' && await app.locator('h3.cathead:has-text("Could not be read")').count() === 1, {});
  { const goneRows = Object.values((await state()).status).filter(x => x.scan && x.scan.state === 'gone' && ['unchecked', 'na'].includes(x.s)).length, goneSites = new Set(Object.entries((await state()).status).filter(([, x]) => x.scan && x.scan.state === 'gone' && ['unchecked', 'na'].includes(x.s)).map(([k]) => k.split('|')[1])).size;
    const gt = (await app.locator('h3.cathead:has-text("No longer operating")').innerText()).replace(/\s+/g, ' '), cant = await tile('cant').innerText();
    check('"no longer operating" counts distinct sites and says so, inside "Can\'t be checked"', goneRows > goneSites && new RegExp(goneSites + ' sites').test(gt) && /Can.t be checked/.test(cant) && +cant.match(/\d+/)[0] >= goneRows, { gt, goneRows, goneSites, cant }); }
  { const nums = await app.locator('[data-act=scan-tile]:not([data-k=index])').evaluateAll(els => els.map(e => +e.querySelector('b').textContent)), sumTxt = await app.locator('#scan-sum').innerText(), m = sumTxt.match(/^(\d+) checks? · (\d+) (?:people|person) × (\d+) sites/), sum = nums.reduce((a, b) => a + b, 0);
    check('Scan screen: the tiles add up to the headline total, and the sum line says how many people and sites', !!m && sum === +m[1] && +m[1] > 0 && +m[1] <= +m[2] * +m[3], { nums, sumTxt, sum }); S_TOTAL = m ? +m[1] : -1; }
  await app.selectOption('select[data-k=person]', { label: 'Sarah' });
  check('person filter narrows the list and the count', /\d+ of \d+ shown/.test(await app.locator('#shown-count').innerText()) && await app.locator('button:has-text("Clear filters")').count() === 1, await app.locator('#shown-count').innerText());

  await app.reload(); await app.waitForSelector('nav [data-v=scan]'); await app.click('nav [data-v=scan]');
  await app.evaluate(() => { window.__sts = []; window.UnlistEngine.onStatus((id, st) => window.__sts.push({ site: st.site, mode: st.mode, text: st.text, kind: st.kind })); }); // the page was reloaded: capture the bars again
  check('filter choices are kept (saved in the state)', (await app.locator('select[data-k=person]').inputValue()) !== '', {});
  await app.click('button:has-text("Clear filters")');
  check('Clear filters resets everything', (await app.locator('select[data-k=person]').inputValue()) === '' && await app.locator('button:has-text("Clear filters")').count() === 0, {});
  await app.selectOption('select[data-k=sort]', 'site');
  check('sort by site name works', (await app.locator('select[data-k=sort]').inputValue()) === 'site', {});
  await app.click('button:has-text("Clear filters")');
  // a site that could not be read this time keeps its old listings but is not counted as freshly found
  { const s0 = await state(), pid = s0.people.find(x => x.first === 'Nathan').id;
    await app.evaluate(([pid]) => { const A = window.UnlistApp; A.setSt(pid, 'r-fake19-test', { scan: { state: 'human', detail: 'test', t: Date.now() } }, true); A.render(true); }, [pid]);
    await app.click('nav [data-v=scan]'); await app.click('button:has-text("Clear filters")').catch(() => {});
  check('a found site whose scan now needs you is shown as needs-you with its old results labelled', await app.locator('text=from the last successful scan').count() > 0, {}); }
  // 0.4.5: a second blocked scan in a row says so plainly and points to the site's own form
  { const s0 = await state(), pid = s0.people.find(x => x.first === 'Nathan').id;
    console.log('fake31 before injection:', JSON.stringify(await app.evaluate(([pid]) => { const v = window.UnlistApp.getSt(pid, 'r-fake31-test'); return v.scan && { state: v.scan.state, cd: v.scan.cooldownUntil, streak: v.scan.streak }; }, [pid])));
    await app.evaluate(([pid]) => { const A = window.UnlistApp, v = A.getSt(pid, 'r-fake31-test'); A.setSt(pid, 'r-fake31-test', { scan: Object.assign({}, v.scan, { cooldownUntil: Date.now() - 1000, streak: 1 }) }, true); }, [pid]); }
  // ---- re-scan proves removal
  await app.click('nav [data-v=scan]'); await app.click('[data-act=scan-start]');
  await app.waitForSelector('[data-act=scan-stop]', { timeout: 10000 }); await app.waitForSelector('[data-act=scan-start]', { timeout: 420000 });
  check('re-scan leaves the rate-limited site alone (cooldown)', ((await (await fetch(base + '/_state')).json()).hits || []).filter(h => h.site === 'fake39').length === hits31, {});
  { const b31 = await st('Nathan', 'r-fake31-test');
    check('after two blocked scans in a row the row says the site refused and points to its own form, with Manual steps', b31.scan && b31.scan.state === 'blocked' && b31.scan.streak >= 2 && /refused the request – use its opt-out form by hand/.test(b31.scan.detail) && await app.locator('[data-act=open-src][data-sid=r-fake31-test]').count() > 0, b31.scan); }
  check('after re-scan: fake1 verified removed', (await st('Nathan', 'r-fake1-test')).s === 'removed', await st('Nathan', 'r-fake1-test'));
  check('after re-scan: fake2 verified removed', (await st('Nathan', 'r-fake2-test')).s === 'removed', await st('Nathan', 'r-fake2-test'));
  check('after re-scan: Sarah still found on fake2', (await st('Sarah', 'r-fake2-test')).s === 'found', {});
  // search-engine check: optional, explicit, visible tab; it stops at the first page it cannot read
  check('the scan does not run the search-engine pass: no index results yet', !(await st('Nathan', 'fake9')).index, await st('Nathan', 'fake9'));
  await app.click('nav [data-v=scan]'); await app.click('[data-act=index-run]');
  await app.waitForSelector('[data-act=index-stop]', { timeout: 15000 }); await app.waitForSelector('[data-act=index-run]', { timeout: 540000 });
  const x9 = await st('Nathan', 'fake9'), x10 = await st('Nathan', 'fake10'), x11 = await st('Nathan', 'fake11'), s9 = await st('Sarah', 'fake9');
  check('index: on-domain hit found via search engine, off-domain result ignored', x9.s === 'found' && x9.index && x9.index.state === 'index-found' && (x9.listings || []).length === 1 && x9.listings[0].via === 'index' && /fake9\.test/.test(x9.listings[0].url), x9);
  check('index: only off-domain / look-alike results leaves status unchecked, never notfound', x10.s === 'unchecked' && x10.index && x10.index.state === 'index-none' && !(x10.listings || []).length && /not read/.test(x10.index.detail), x10);
  check('index: Bing check falls back to DuckDuckGo', x11.s === 'found' && x11.index && x11.index.state === 'index-found' && /DuckDuckGo/.test(x11.index.detail), x11);
  check('index: other person with nothing indexed stays unchecked', s9.s === 'unchecked' && s9.index && s9.index.state === 'index-none', s9);
  const f12 = await st('Nathan', 'fake12'), f13 = await st('Nathan', 'fake13'), f15 = await st('Nathan', 'fake15');
  check('index: the first unreadable page stops the check; later sites are not asked (no index state, never clean)', f12.index && f12.index.state === 'index-unchecked' && !f13.index && !f15.index && f12.s === 'unchecked', [f12, f13, f15]);
  check('index: a plain message says why it stopped', await app.locator('text=Stopped:').count() > 0, {});
  check('index: direct-scan outcomes kept (fake3 human, fake5 error)', pre3.state === 'human' && pre5.state === 'error', [pre3, pre5]);
  check('index: tile says sites with search-engine hits, never that sites were checked', await app.locator('[data-act=scan-tile][data-k=index]:has-text("search-engine hit")').count() > 0 && await app.locator('text=via search engines').count() === 0, {});
  // ---- scan report has no personal data
  await app.click('nav [data-v=scan]'); await app.click('[data-act=scan-report]'); await app.waitForSelector('#scanreport');
  const rep = await app.inputValue('#scanreport'); console.log('--- REPORT ---\n' + rep + '\n--- END ---');
  check('scan report mentions the fake sites', rep.includes('r-fake1-test') || rep.includes('fake1'), rep.slice(0, 300));
  check('scan report shows index outcomes', rep.includes('index=index-found') && rep.includes('index=index-none') && rep.includes('index-unchecked (could not read') && rep.includes('Search-engine pass:') && !rep.includes('offsite.test'), rep.slice(0, 200));
  check('scan report: fingerprint, id kinds, interactive, versions', rep.includes('diag: titleLen=') && rep.includes('idKind=profileUrl') && rep.includes('scan-interactive') && /Service worker version: \d+\.\d+\.\d+/.test(rep), rep.slice(0, 400));
  check('scan report: start, end, duration, page loads and per-family counts', /Scan started: \d{4}-/.test(rep) && /duration: \d+ min/.test(rep) && /page loads: \d+/.test(rep) && /Per family \(rows\): .*blocked=\d+ paywall=\d+ human=\d+/.test(rep), rep.slice(0, 700));
  check('scan report: site and id columns are never scrubbed', rep.includes('fake1.test | r-fake1-test') || rep.includes('r-fake1-test'), rep.slice(0, 200));
  check('scan report has no personal data', !['McAllister', 'Mc Allister', 'Nathan', 'Sarah', 'Oak', 'Austin', 'example.com', '4567'].some(x => rep.includes(x)), rep);
  await app.click('nav [data-v=dashboard]');
  await app.click('nav [data-v=scan]'); { const sm = (await app.locator('#scan-sum').innerText()).match(/^(\d+) check/); S_TOTAL = sm ? +sm[1] : -1; } await app.click('nav [data-v=dashboard]');
  { const dnums = await app.locator('.tile[data-act=dash-tile]').evaluateAll(els => els.map(e => +e.querySelector('b').textContent)), dsum = await app.locator('#dash-sum').innerText(), dm = dsum.match(/^(\d+) checks?/);
    check('Dashboard: the tiles add up to the same total as the Scan screen', dm && dnums.reduce((a, b) => a + b, 0) === +dm[1] && +dm[1] === S_TOTAL, { dnums, dsum, S_TOTAL });
    const dt = (await app.locator('.hero').innerText()).replace(/\s+/g, ' ');
    check('dashboard: split into people-search sites (scanned N of M, unknown shown as unknown) and other steps; no alarming grade or "not checked"', /Scanned \d+ of \d+ checks/.test(dt) && await app.locator('.gauge').count() === 2 && await app.locator('.banner').count() === 1 && /Other steps you can take/.test(dt) && /Manual sweep: \d+ of \d+ sites checked by hand/.test(dt) && !/Grade [A-F]/.test(dt) && !/not checked/.test(dt), dt);
    await app.click('[data-act=dash-tile][data-k=found]');
    check('a dashboard tile opens the scan screen with that filter', (await app.locator('[data-act=scan-tile][data-k=found]').getAttribute('aria-pressed')) === 'true', {});
    await app.click('[data-act=scan-tile][data-k=found]'); await app.click('nav [data-v=dashboard]'); }
  if (SHOTS) { await app.click('nav [data-v=dashboard]'); await app.screenshot({ path: SHOTS + '/dashboard.png', fullPage: true }); }
  // ---- 0.4.6: the summary's buttons do the thing
  await app.click('nav [data-v=scan]'); await app.click('button:has-text("Clear filters")').catch(() => {});
  if ((await app.locator('[data-act=scan-expand]').getAttribute('aria-expanded')) === 'true') await app.click('[data-act=scan-expand]');
  check('B7: collapsing the list is remembered in settings.scanView', (await state()).settings.scanView.expanded === false && await app.locator('#scan-list').count() === 0, (await state()).settings.scanView);
  await app.locator('.sum [data-act=scan-focus][data-k=found]').first().click();
  check('B7: "Review and remove" opens the list filtered to Found', await app.locator('#scan-list').count() === 1 && (await tile('found').getAttribute('aria-pressed')) === 'true' && await app.locator('h3.cathead:has-text("Found")').count() === 1, {});
  await app.click('button:has-text("Clear filters")');
  { const sarah = (await state()).people.find(x => x.first === 'Sarah'), nathan = (await state()).people.find(x => x.first === 'Nathan');
    const humanIds = pid => app.evaluate(pid => window.UnlistScanUI.tally([window.UnlistApp.person(pid)]).by.human.map(x => x[1].id), pid), interIds = pid => app.evaluate(pid => window.UnlistScanUI.tally([window.UnlistApp.person(pid)]).by.interactive.map(x => x[1].id), pid);
    const hs = await humanIds(sarah.id), is = await interIds(sarah.id);
    check('B7: "Start – one at a time" is offered where sites need a human check or a code', hs.length > 0 && await app.locator(`.sum [data-act=scan-queue][data-pid="${sarah.id}"]`).count() === 1, { hs });
    await app.evaluate(() => { const E = window.UnlistEngine; window.__orig = E.scanInteractive; window.__calls = []; E.scanInteractive = async job => { window.__calls.push(job.source.id); await new Promise(r => setTimeout(r, 1200)); return { state: 'ok', profiles: [], urls: [] }; }; });
    await app.click(`.sum [data-act=scan-queue][data-pid="${sarah.id}"]`);
    await app.waitForFunction(() => window.__calls.length >= 1 && !window.UnlistScanUI.state.q, null, { timeout: 120000 });
    const calls = await app.evaluate(() => window.__calls);
    check('B7: the queue ran Open-and-retry one after another, human checks first', calls.length >= hs.length && calls.length >= 2 && calls.slice(0, hs.length).every(x => hs.includes(x)) && new Set(calls).size === calls.length, { calls, hs, is });
    await app.click('nav [data-v=scan]');
    await app.evaluate(() => { window.__calls = []; });
    await app.click(`.sum [data-act=scan-queue][data-pid="${nathan.id}"]`).catch(async () => { await app.click('[data-act=scan-queue] >> nth=0'); });
    await app.waitForSelector('[data-act=job-stop]', { timeout: 15000 }); await app.evaluate(() => document.querySelector('[data-act=job-stop]').click()); // the card redraws on every status tick, so a pointer click can wait forever for a 'stable' button
    await app.waitForFunction(() => !window.UnlistScanUI.state.q, null, { timeout: 60000 });
    check('B7: "Stop after this one" ends the queue after the current site', (await app.evaluate(() => window.__calls)).length === 1, await app.evaluate(() => window.__calls));
    await app.evaluate(() => { window.UnlistEngine.scanInteractive = window.__orig; }); }


  // ---- a site that comes back is scanned normally again
  await fetch(base + '/_fake6?live=1');
  await app.click('nav [data-v=scan]'); await app.click('[data-act=scan-start]');
  await app.waitForSelector('[data-act=scan-stop]', { timeout: 10000 }); await app.waitForSelector('[data-act=scan-start]', { timeout: 420000 });
  const back = await st('Nathan', 'r-fake6-test');
  check('fake6 back online: scanned normally, goneAuto cleared', back.scan && back.scan.state === 'ok' && back.s === 'found' && !back.goneAuto, back);
  check('fake7 still gone after re-scan', (await st('Nathan', 'fake7')).scan.state === 'gone', {});

  // ---- 0.4.1: check a picture-CAPTCHA site with the person
  {
    const [tab] = await Promise.all([ctx.waitForEvent('page', { timeout: 30000 }), (async () => { await app.click('nav [data-v=scan]'); await app.click('[data-act=scan-retry][data-sid=r-fake16-test]'); })()]).catch(async e => { console.log('fake16 retry diag:', JSON.stringify(await app.evaluate(() => ({ job: (document.querySelector('.job') || {}).innerText, stop: !!document.querySelector('[data-act=scan-stop]'), btn: document.querySelectorAll('[data-act=scan-retry][data-sid=r-fake16-test]').length, url: location.hash }))), ctx.pages().map(x => x.url())); throw e; });
    await tab.waitForSelector('button.ok', { timeout: 60000 });
    check('the bar asks the person to type the CAPTCHA', /Type the characters/.test(await tab.locator('.col').first().textContent()), {});
    await tab.fill('#capin', 'abcd'); await tab.click('button.ok');
    await app.waitForFunction(() => { const s = JSON.parse(localStorage.getItem('unlist.state.v1')); const p = s.people.find(x => x.first === 'Nathan'); const v = s.status[p.id + '|r-fake16-test']; return v && v.scan && v.scan.state === 'ok'; }, null, { timeout: 60000 });
    const done16 = await st('Nathan', 'r-fake16-test');
    check('after the person solved it: scanned normally and found', done16.s === 'found' && (done16.listings || []).length >= 1, done16);
  }

  // ---- 0.4.5: the Unlist bar in every tab, end states, feedback, waiting for a check that never comes, the veripages hang
  {
    const pidN = (await state()).people.find(x => x.first === 'Nathan').id;
    const run = (sid, o) => app.evaluate(([pid, sid, o]) => { const A = window.UnlistApp; window.__res = window.__res || {}; window.__res[sid] = null; window.UnlistEngine.scanInteractive({ person: A.person(pid), source: A.src(sid) }, Object.assign({ deep: false }, o || {})).then(r => { window.__res[sid] = r; }, e => { window.__res[sid] = { state: 'threw', detail: e.message }; }); return true; }, [pidN, sid, o]);
    const res = async (sid, ms) => { await app.waitForFunction(s => window.__res && window.__res[s], sid, { timeout: ms || 60000 }); return app.evaluate(s => window.__res[s], sid); };
    const pageOf = rx => ctx.pages().find(p => rx.test(p.url()));
    const barOf = pg => pg.evaluate(() => { const h = document.getElementById('unlist-bar-host'); return h && h.shadowRoot ? h.shadowRoot.textContent.replace(/\s+/g, ' ') : ''; }).catch(() => '');
    const until = async (fn, ms) => { for (let t0 = Date.now(); Date.now() - t0 < (ms || 20000); await new Promise(r => setTimeout(r, 250))) { const v = await fn(); if (v) return v; } return null; };
    // WAIT bar on a normal scan tab, and it survives a redirect inside the tab
    await run('r-fake61-test');
    const w61 = await until(async () => { const p = pageOf(/fake61\/search/); const b = p ? await barOf(p) : ''; return /Unlist is working/.test(b) ? b : null; }, 15000);
    check('WAIT bar on a normal scan tab: calm wording, site, person label, step, "do not close"', !!w61 && /Unlist is working – nothing for you to do\./.test(w61) && /Nathan/.test(w61) && /step \d of \d/.test(w61) && /close this tab/.test(w61) && !/needs you/i.test(w61), w61);
    const w61b = await until(async () => { const p = pageOf(/fake61\/step2/); const b = p ? await barOf(p) : ''; return /Unlist is working/.test(b) ? b : null; }, 20000);
    check('the bar is still there after the page redirected inside the tab', !!w61b && !/needs you/i.test(w61b), w61b);
    const tt = await until(async () => { const p = pageOf(/fake61/); return p ? (await p.title()) : null; }, 3000);
    check('the tab title carries a "Unlist:" prefix', /^Unlist: /.test(tt || ''), tt);
    const r61 = await res('r-fake61-test'); check('fake61 read', r61.state === 'ok' && r61.profiles.length === 1, r61);
    // DONE bar says what happened and what to do; Close tab works; feedback is stored, shown, scrubbed and acts
    await run('r-fake43-test');
    const d43 = await until(async () => { const p = pageOf(/fake43\/search/); const b = p ? await barOf(p) : ''; return /No listing found/.test(b) ? b : null; }, 90000);
    check('no results: the bar says nothing is needed and offers Close tab / Back to Unlist / Wrong?', !!d43 && /Nothing to do – you can close this tab/.test(d43) && /Close tab/.test(d43) && /Back to Unlist/.test(d43) && /Wrong\?/.test(d43) && !/needs you/i.test(d43), d43);
    const p43 = pageOf(/fake43\/search/);
    if (!d43) console.log('fake43 bar at timeout:', p43 ? await barOf(p43) : 'no page', ctx.pages().map(x => x.url()));
    await p43.click('button[data-a=wrong]');
    const choices = await p43.locator('button[data-c]').allTextContents();
    check('Wrong? offers choices fitted to the state', choices.includes('My listing IS on this page') && choices.includes('The page shows something else'), choices);
    await p43.fill('.fb input', 'Nathan McAllister lives at 12 North Oak Street');
    await p43.click('button[data-c=listing-here]');
    await app.waitForFunction(() => { const s = JSON.parse(localStorage.getItem('unlist.state.v1')); return Object.entries(s.status).some(([k, v]) => k.endsWith('r-fake43-test') && v.feedback); }, null, { timeout: 15000 });
    const f43 = await st('Nathan', 'r-fake43-test');
    check('feedback is stored locally on the person x site row', f43.feedback && f43.feedback.choice === 'listing-here' && f43.feedback.state === 'nores', f43.feedback);
    check('"My listing IS on this page" takes the row out of clean: unsure, never notfound', f43.scan.state === 'unsure' && /you say a listing is shown|You say a listing is shown/.test(f43.scan.detail) && f43.s !== 'notfound', f43);
    check('the stored note and page text are scrubbed (no names or street)', !/Nathan|McAllister|Oak/.test(JSON.stringify(f43.feedback)) && f43.feedback.note.includes('[redacted]') && f43.feedback.url.split('/').length >= 2 && !/\?/.test(f43.feedback.url), f43.feedback);
    check('the thank-you says it stays on this computer', /saved on this computer only/.test(await barOf(p43)), await barOf(p43));
    await app.click('nav [data-v=scan]');
    check('the row shows "You reported" with Undo', await app.locator('text=You reported').count() > 0 && await app.locator('[data-act=fb-undo][data-sid=r-fake43-test]').count() > 0, {});
    await p43.click('button[data-a=close]'); await until(async () => p43.isClosed(), 8000);
    check('Close tab closes the tab', p43.isClosed(), {});
    const r43 = await res('r-fake43-test'); check('the run had finished by itself', r43.state === 'ok', r43);
    await app.click('[data-act=fb-undo][data-sid=r-fake43-test]');
    const u43 = await st('Nathan', 'r-fake43-test');
    check('Undo restores the row and removes the report', !u43.feedback && u43.scan.state === 'ok' && u43.s === 'notfound', u43);
    await app.click('[data-act=job-close]').catch(() => {});
    for (let att = 0; att < 3; att++) { // the tab can close by itself between seeing the bar and clicking it: ask again
      await run('r-fake43-test'); // a report that stays: it must reach the scan report scrubbed
      try { const p = await until(async () => { const p = pageOf(/fake43\/search/); return p && /No listing found/.test(await barOf(p)) ? p : null; }, 90000); await p.click('button[data-a=wrong]'); await p.fill('.fb input', 'Nathan McAllister 12 North Oak Street'); await p.click('button[data-c=else]'); break; } catch (e) { console.log('fake43 second run, attempt', att, e.message.slice(0, 80)); await res('r-fake43-test').catch(() => {}); }
    }
    await app.waitForFunction(() => { const s = JSON.parse(localStorage.getItem('unlist.state.v1')); return Object.entries(s.status).some(([k, v]) => k.endsWith('r-fake43-test') && v.feedback && v.feedback.choice === 'else'); }, null, { timeout: 15000 });
    await res('r-fake43-test');
    // paywall text, rate-limit text
    await run('r-fake35-test'); await res('r-fake35-test', 60000);
    const sts2 = await app.evaluate(() => window.__sts);
    check('paywall: "do not pay – Unlist has stopped here" is shown before the tab is blanked', sts2.some(x => /FakeThirtyFive|ThirtyFive/.test(x.site || '') && /payment card – do not pay\. Unlist has stopped here/.test(x.text || '')), sts2.filter(x => /ThirtyFive/.test(x.site || '')).map(x => x.text));
    await run('r-fake39-test'); await res('r-fake39-test', 90000);
    const sts3 = await app.evaluate(() => window.__sts);
    check('rate limit: the bar says "too many requests", when Unlist retries, and offers Try again after the cooldown', sts3.some(x => /too many requests\. Nothing to do now – Unlist will try again after/.test(x.text || '')), sts3.filter(x => /39|Thirty ?Nine/.test(x.site || '')).slice(-2));
    // veripages: spelling 1 -> no results, spelling 2 -> results; without and with a check passed first
    await run('r-fake57-test'); const r57 = await res('r-fake57-test');
    check('interactive run: no-results first, people on the second spelling: it finishes with the listing', r57.state === 'ok' && r57.profiles.length === 1, r57);
    await run('r-fake58-test');
    const p58 = await until(async () => pageOf(/fake58\/search/), 20000);
    const a58 = await until(async () => { const b = await barOf(p58); return /Unlist is working/.test(b) ? b : null; }, 10000);
    check('the bar is WAIT (calm) while Unlist watches a page that might clear by itself', !!a58 && !/needs you/i.test(a58), a58);
    const act58 = await until(async () => { const b = await barOf(p58); return /Unlist needs you:/.test(b) ? b : null; }, 40000);
    check('a visible check switches the bar to ACTION with Skip / "no check here" / Wrong?', !!act58 && /complete the check shown below/.test(act58) && /Skip this site/.test(act58) && /There is no check here/.test(act58) && /Wrong\?/.test(act58), act58);
    check('the tab title says it needs you', /^Unlist: needs you/.test(await p58.title()), await p58.title());
    await p58.click('#iamhuman');
    const r58 = await res('r-fake58-test'); check('interactive run with a passed check first, then no results, then results: finishes with the listing', r58.state === 'ok' && r58.profiles.length === 1, r58);
    const back58 = await until(async () => { const b = await barOf(pageOf(/fake58/) || p58); return /Finished on this site|possible listing/.test(b) ? b : null; }, 8000);
    check('ACTION state was cleared and the DONE bar shows how it ended', !!back58 && !/needs you/i.test(back58), back58);
    // a wait that never ends: "There is no check here", then the timeout; the next site still runs
    await run('r-fake60-test');
    const p60 = await until(async () => pageOf(/fake60\/search/), 20000);
    const a60 = await until(async () => { const b = await barOf(p60); return /Unlist needs you:/.test(b) ? b : null; }, 40000);
    check('permanent check: ACTION bar with the two ways out', !!a60 && /Skip this site/.test(a60) && /There is no check here/.test(a60), a60);
    await p60.click('button[data-a=nocheck]');
    const r60 = await res('r-fake60-test', 30000); check('"There is no check here" ends the wait: the row resolves', ['error', 'unsure', 'ok'].includes(r60.state), r60);
    await run('r-fake60-test');
    const t60 = await res('r-fake60-test', 90000);
    check('a check that never completes: the row resolves by itself, "unsure – waited for a check that never completed"', t60.state === 'unsure' && /never completed/.test(t60.detail), t60);
    await run('r-fake57-test'); const r57b = await res('r-fake57-test'); check('the next site still runs afterwards', r57b.state === 'ok', r57b);
    // the "Privacy Requests" page: Unlist selects the removing option itself; with it absent it stops without sending anything
    { const opt = sid => app.evaluate(async ([pid, sid]) => { const A = window.UnlistApp; return await window.UnlistEngine.optOut(A.person(pid), A.src(sid), null, () => {}); }, [pidN, sid]);
      const o62 = await opt('r-fake62-test'); const subs62 = ((await (await fetch(base + '/_state')).json()).submissions || []).filter(x => x.site === 'fake62');
      check('Privacy Requests page: Unlist selects "Remove My Information" before filling, and sends the removal form (not the pre-selected one)', o62.state === 'requested' && subs62.length === 1 && subs62[0].chosen === 'remove' && subs62[0].fname === 'Nathan' && !('email' in subs62[0]), [o62, subs62]);
      const o63 = await opt('r-fake63-test'); const subs63 = ((await (await fetch(base + '/_state')).json()).submissions || []).filter(x => x.site === 'fake63');
      check('without the removing option Unlist stops: nothing submitted, "Opt-out page changed – do this one by hand"', o63.state === 'error' && /Opt-out page changed – do this one by hand/.test(o63.detail) && subs63.length === 0, [o63, subs63]);
      check('the page layout (labels, input names and types, no values) is kept for the report', Array.isArray(o63.diag) && o63.diag.some(x => /^input:radio\|act\|Your Privacy Choices/.test(x)) && !JSON.stringify(o63.diag).includes('Nathan'), o63.diag);
      const bar63 = await until(async () => { const p = pageOf(/fake63\/optout/); const b = p ? await barOf(p) : ''; return /Unlist needs you: choose .Remove My Information. \(not .Your Privacy Choices.\)/.test(b) ? b : null; }, 8000);
      check('the bar says what to do by hand', !!bar63, bar63);
      for (const pg of ctx.pages()) if (/fake6[23]/.test(pg.url())) await pg.close().catch(() => {}); }
    // a page opened from Unlist by hand: the bar says what to do on that page, survives a redirect, and every outcome is one tap, undoable and recorded
    { await app.click('nav [data-v=sources]'); await app.click('.chip:has-text("Nathan")'); await app.fill('input[data-input=q]', 'FakeSixtyFour');
      await app.click('#src-fake64 .srchead');
      const [man] = await Promise.all([ctx.waitForEvent('page'), app.click('#src-fake64 a:has-text("Open the opt-out page")')]);
      const g1 = await until(async () => { const b = await barOf(man); return /Unlist guide/.test(b) ? b : null; }, 15000);
      check('manual page: the bar names the site and person and shows step 1 of 3', !!g1 && /FakeSixtyFour/.test(g1) && /Nathan/.test(g1) && /step 1 of 3/.test(g1) && /Step 1 of 3: Find your record on the page/.test(g1), g1);
      check('manual page: one primary button plus More, and Close / Back to Unlist', /I sent the removal request/.test(g1) && /More/.test(g1) && /Close tab/.test(g1) && /Back to Unlist/.test(g1), g1);
      const g2 = await until(async () => /\/fake64\/second/.test(man.url()) && /Unlist guide/.test(await barOf(man)) ? await barOf(man) : null, 15000);
      check('the bar survives the redirect inside the tab', !!g2, g2);
      await man.click('button[data-a=next]');
      check('Next step shows step 2', /Step 2 of 3: Press the remove button/.test(await barOf(man)), await barOf(man));
      await man.click('button[data-a=out][data-o=sent]');
      await app.waitForFunction(() => { const s = JSON.parse(localStorage.getItem('unlist.state.v1')); return Object.entries(s.status).some(([k, v]) => k.endsWith('|fake64') && v.s === 'requested' && v.manual); }, null, { timeout: 15000 });
      const m1 = await st('Nathan', 'fake64');
      check('"I sent the removal request": row is requested, recorded as your report with a date', m1.s === 'requested' && m1.manual.choice === 'sent' && m1.manual.at > 0 && m1.req.byYou === true, m1);
      const sv = await until(async () => { const b = await barOf(man); return /Saved\. Unlist will check this site again in 3 days and in 2 weeks/.test(b) ? b : null; }, 8000);
      check('the bar says it was saved and when Unlist checks again, and offers "Same for Sarah?"', !!sv && /Same for Sarah\?/.test(sv), sv);
      const al = (await sw.evaluate(() => chrome.alarms.getAll())).map(a => a.name);
      check('verify reminders were created', al.includes('unlist-verify-3') && al.includes('unlist-verify-14'), al);
      await man.click('button[data-a=also]');
      await app.waitForFunction(() => { const s = JSON.parse(localStorage.getItem('unlist.state.v1')); const p = s.people.find(x => x.first === 'Sarah'); const v = s.status[p.id + '|fake64']; return v && v.manual && v.s === 'requested'; }, null, { timeout: 15000 });
      check('"Same for Sarah?" applies the same choice to her row', (await st('Sarah', 'fake64')).manual.choice === 'sent', {});
      await man.click('button[data-a=close]').catch(() => {});
      await app.click('nav [data-v=sources]'); await app.click('.chip:has-text("Nathan")'); await app.fill('input[data-input=q]', 'FakeSixtyFour');
      if (!(await app.locator('#src-fake64.open').count())) await app.click('#src-fake64 .srchead');
      check('the row says "You reported" and that it is not verified, with Undo', await app.locator('#src-fake64 :text("You reported on")').count() > 0 && await app.locator('#src-fake64 :text("has not verified it")').count() > 0, {});
      await app.click('#src-fake64 [data-act=out-undo]');
      const u1 = await st('Nathan', 'fake64'); check('Undo restores the row', u1.s === 'unchecked' && !u1.manual, u1);
      await app.click('#src-fake64 summary'); await app.click('#src-fake64 [data-act=out][data-k="not-listed"]');
      check('"I\'m not listed here": notfound, labelled as your report', (await st('Nathan', 'fake64')).s === 'notfound' && (await st('Nathan', 'fake64')).manual.choice === 'not-listed', await st('Nathan', 'fake64'));
      await app.click('#src-fake64 [data-act=out-undo]');
      await app.click('#src-fake64 summary'); await app.selectOption('#src-fake64 [data-change=out-pick][data-k=snooze]', '3');
      const al2 = (await sw.evaluate(() => chrome.alarms.getAll())).map(a => a.name);
      check('"Remind me later": a reminder is created and the row shows the date', al2.some(n => /^unlist-snooze-/.test(n)) && await app.locator('#src-fake64 :text("You’ll be reminded on")').count() > 0, al2);
      await app.click('#src-fake64 [data-act=out-undo]');
      check('Undo removes the reminder', !(await sw.evaluate(() => chrome.alarms.getAll())).some(a => /^unlist-snooze-/.test(a.name)), {});
      await app.click('#src-fake64 summary'); await app.click('#src-fake64 [data-act=out][data-k=broken]');
      check('"The form didn\'t work": row becomes an error you reported', (await st('Nathan', 'fake64')).scan.state === 'error' && /You reported/.test((await st('Nathan', 'fake64')).scan.detail), await st('Nathan', 'fake64'));
    }
    await app.click('nav [data-v=scan]');
    await app.click('[data-act=scan-report]'); await app.waitForSelector('#scanreport'); await app.waitForFunction(() => /Marked by you/.test((document.querySelector('#scanreport') || {}).value || ''), null, { timeout: 10000 }).catch(() => {});
    { const rep = await app.inputValue('#scanreport');
  check('scan report: a "Marked by you" section lists what you set by hand', /Marked by you \(\d+;/.test(rep) && /choice=broken/.test(rep), rep.slice(rep.indexOf('Marked by you') - 10, rep.indexOf('Marked by you') + 300));
  check('scan report: a "Feedback from you" section, scrubbed', /Feedback from you \(\d+;/.test(rep) && /choice=else/.test(rep) && /note="[^"]*\[redacted\]/.test(rep), rep.slice(rep.indexOf('Feedback from you') - 10, rep.indexOf('Feedback from you') + 500));
    check('scan report (after the marks and feedback) still has no personal data', !['McAllister', 'Mc Allister', 'Nathan', 'Sarah', 'Oak', 'Austin', 'example.com', '4567'].some(x => rep.includes(x)), rep.slice(0, 200)); }
  }
  // ---- Email blitz: handled companies stay visible, multi-select opens drafts one by one
  await app.click('nav [data-v=blitz]'); await app.click('.chip:has-text("Nathan")');
  const row1 = app.locator('.blitz:has-text("FakeOne")');
  check('blitz: a company the scan already handled is still listed, with its status', await row1.count() === 1 && /Removed|Removal requested/.test(await row1.textContent()) && /optional/.test(await row1.textContent()) && await row1.locator('a:has-text("Open email")').count() === 1, await row1.allTextContents());
  await app.click('[data-change=hide-handled]');
  check('blitz: hidden only when the toggle is switched on', await app.locator('.blitz:has-text("FakeOne")').count() === 0 && await app.locator('.blitz:has-text("MarketOne")').count() === 1, {});
  await app.click('[data-change=hide-handled]');
  await app.click('[data-act=bl-sel-all]');
  check('blitz: select all skips handled rows', await app.locator('text=2 selected').count() > 0 && !(await app.locator('.blitz:has-text("FakeOne") input[data-change=bl-sel]').isChecked()), {});
  await app.click('[data-change=bl-incl]');
  check('blitz: "Include already handled" selects them too', await app.locator('text=3 selected').count() > 0, {});
  await app.click('[data-change=bl-incl]');
  check('blitz: and unselects them again', await app.locator('text=2 selected').count() > 0, {});
  await app.evaluate(() => { window.__opened = []; window.UnlistApp.opener = u => window.__opened.push(u); });
  await app.click('[data-act=bl-open]');
  await app.waitForFunction(() => window.__opened.length === 2, null, { timeout: 15000 });
  const opened = await app.evaluate(() => window.__opened);
  check('blitz: two selected rows open two mail drafts in order', /privacy@mk1\.test/.test(opened[0]) && /privacy@mk2\.test/.test(opened[1]) && !opened.some(u => /fake1\.test/.test(u)), opened);
  check('blitz: opened rows say so, not "sent"', await app.locator('text=opened – press send in your mail app').count() === 2 && (await st('Nathan', 'mk1')).s !== 'requested', {});
  await app.click('[data-act=bl-mark-opened]');
  check('blitz: "Mark all opened as sent" marks them requested', (await st('Nathan', 'mk1')).s === 'requested' && (await st('Nathan', 'mk2')).s === 'requested', await st('Nathan', 'mk1'));

  // ---- extended email tier: name and email only
  await app.click('nav [data-v=blitz]'); await app.click('.chip:has-text("Nathan")'); await app.click('[data-act=bx-toggle]');
  check('extended batches hidden until "I understand"', await app.locator('[data-bx-open]').count() === 0, {});
  await app.check('[data-change=bx-ack]');
  const href = await app.getAttribute('[data-bx-open="0"]', 'href');
  const u = new URL(href), bcc = decodeURIComponent((href.match(/[?&]bcc=([^&]*)/) || [])[1] || ''), bodyTxt = decodeURIComponent((href.match(/[?&]body=([^&]*)/) || [])[1] || '');
  check('extended batch 1: BCC has the fixture addresses', ['privacy@alpha-bx.test', 'dpo@beta-bx.test', 'optout@gamma-bx.test'].every(x => bcc.includes(x)) && href.length < 1900, href);
  check('extended batch 1: To is the person’s own email', href.startsWith('mailto:nate@example.com?'), href.slice(0, 60));
  check('extended message has name and email but no address, phone or birth year', bodyTxt.includes('Nathan McAllister') && bodyTxt.includes('nate@example.com') && !['Oak', '78701', '4567', '1982', 'Austin'].some(x => bodyTxt.includes(x)), bodyTxt);
  await app.check('[data-change=bx-done]'); await app.waitForTimeout(200);
  check('extended batch done is remembered', Object.keys((await state()).blitzExt || {}).length === 1, await state().then(s => s.blitzExt));

  // ---- Global Privacy Control
  await app.click('nav [data-v=tools]'); await app.check('[data-change=gpc]'); await app.waitForTimeout(1500);
  const g = await ctx.newPage(); await g.goto(base + '/_gpc');
  check('GPC header sent', (await g.textContent('#hdr')) === '1', await g.textContent('#hdr'));
  check('GPC visible to page scripts', (await g.textContent('#js')) === 'true', await g.textContent('#js'));
  // ---- 0.4.6: B5 a row's text comes from the same classifier as its section; editing a person makes old "not listed" results stale
  { await addPerson({ first: 'Zed', last: 'Tester', emails: 'zed@example.com', city: 'Austin', state: 'TX' });
    await app.click('nav [data-v=scan]'); await app.click('button:has-text("Clear filters")').catch(() => {}); await tile('notscanned').click();
    const zrows = await app.locator('.trow:has-text("Zed")').evaluateAll(els => els.map(e => e.querySelector('.c-note').innerText.trim()));
    check('B5: every row under "Not scanned yet" says "not scanned yet", none says "scanned and not found"', zrows.length > 5 && zrows.every(t => t === 'not scanned yet'), zrows.slice(0, 3));
    await app.click('button:has-text("Clear filters")').catch(() => {});
    const allNotes = await app.evaluate(() => [...document.querySelectorAll('.trow')].map(e => ({ sec: e.parentElement.previousElementSibling && e.parentElement.previousElementSibling.textContent, note: (e.querySelector('.c-note') || {}).textContent })));
    check('B5: no row in any section other than Clean says "scanned and not found"', allNotes.every(x => !/scanned and not found/.test(x.note || '') || /^Clean/.test(x.sec || '')), allNotes.filter(x => /scanned and not found/.test(x.note || '') && !/^Clean/.test(x.sec || '')).slice(0, 3));
    const sarah = (await state()).people.find(x => x.first === 'Sarah'), cleanN = async () => Object.entries((await state()).status).filter(([k, v]) => k.startsWith(sarah.id + '|') && (['notfound', 'removed'].includes(v.s) || (v.scan && v.scan.state === 'ok' && !(v.listings || []).length))).length;
    const c0 = await cleanN();
    await app.click('nav [data-v=family]'); await app.click(`[data-act=edit-person][data-id="${sarah.id}"]`); await app.fill('#pform [name=birthYear]', '1986'); await app.click('#pform button[type=submit]');
    check('B5: editing a person turns their old "clean" rows back into "not scanned yet"', c0 > 0 && await cleanN() === 0, { c0, after: await cleanN() });
    await app.click('nav [data-v=family]'); await app.click('.person:has-text("Zed") [data-act=del-person]'); await app.click('.person:has-text("Zed") [data-act=del-person]'); }
  // ---- 0.4.2: an entry with only a phone number
  for (let k = 0; k < 2; k++) { await app.click('nav [data-v=family]'); await app.click('[data-act=del-person]'); await app.click('[data-act=del-person]'); }
  check('both named people removed for the phone-only test', (await state()).people.length === 0, {});
  await addPerson({ phones: '555-123-4567' });
  check('a phone-only entry is accepted and labelled by its phone', (await state()).people.length === 1 && await app.locator('.person h2:has-text("(555) 123-4567")').count() === 1, {});
  await app.click('nav [data-v=scan]'); await app.click('[data-act=scan-start]');
  await app.waitForSelector('[data-act=scan-stop]', { timeout: 10000 }); await app.waitForSelector('[data-act=scan-start]', { timeout: 540000 });
  await app.click('[data-act=index-run]'); await app.waitForSelector('[data-act=index-stop]', { timeout: 15000 }); await app.waitForSelector('[data-act=index-run]', { timeout: 540000 });
  const stN = async sid => { const s = await state(); return s.status[s.people[0].id + '|' + sid] || {}; };
  const z1 = await stN('r-fake1-test'), z4 = await stN('fake4'), z22 = await stN('fake22'), z23 = await stN('fake23'), z9 = await stN('fake9');
  check('phone-only: name-based recipe and name-templated sites are "skipped", not error or clean', z1.scan && z1.scan.state === 'skipped' && /Needs a name/.test(z1.scan.detail) && z1.s === 'unchecked' && z4.scan && z4.scan.state === 'skipped' && /Needs a name/.test(z4.scan.detail), [z1, z4]);
  check('phone-only: a phone-lookup page containing the number is a match with phone evidence', z22.s === 'found' && (z22.listings || []).length === 1 && z22.listings[0].verdict === 'match' && z22.listings[0].reasons.some(r => /^Phone/.test(r)), z22);
  check('phone-only: a lookup page without the number yields nothing', (z23.listings || []).length === 0 && z23.s !== 'found', z23);
  check('phone-only: search-engine pass finds the number on an indexed page', z9.index && z9.index.state === 'index-found' && z9.listings && z9.listings[0].verdict === 'match' && z9.listings[0].reasons.some(r => /^Phone/.test(r)), z9);
  await app.click('nav [data-v=blitz]');
  check('phone-only: the email blitz explains why it is empty', await app.locator('text=has no name').count() > 0, {});

  // ---- 0.4.6 A3: no private session; "Erase everything from this computer"
  await app.click('nav [data-v=tools]');
  { const t = await app.locator('main').innerText();
    check('A3: the "Don\'t keep anything on this computer" option is gone; Tools has the erase button', await app.locator('[data-change=priv]').count() === 0 && !/Don.t keep anything/.test(t) && await app.locator('[data-act=erase-ask]').count() === 1 && (await app.locator('[data-act=erase-ask]').innerText()).trim() === 'Erase everything from this computer', {}); }
  await app.click('nav [data-v=family]');
  check('A3: Family has the same button below the people', await app.locator('[data-act=erase-ask]').count() === 1 && await app.evaluate(() => { const b = document.querySelector('[data-act=erase-ask]'), p = document.querySelector('.person'); return !p || b.getBoundingClientRect().top > p.getBoundingClientRect().bottom; }), {});
  await app.evaluate(() => { localStorage.setItem('unlist.private', '1'); sessionStorage.setItem('unlist.tmp', '1'); });
  await app.reload(); await app.waitForSelector('nav [data-v=family]');
  check('A3: an old private flag is ignored and cleared; saved data is kept', (await app.evaluate(() => localStorage.getItem('unlist.private'))) === null && (await state()).people.length === 1, {});
  await app.evaluate(() => chrome.runtime.sendMessage({ type: 'unlist-status', tabId: 99999, st: { mode: 'wait' } })); await app.waitForTimeout(500);
  const swNow = () => ctx.serviceWorkers()[0];
  const tabSt = await swNow().evaluate(() => TAB_ST.size).catch(() => -1);
  await app.click('nav [data-v=family]'); await app.click('[data-act=erase-ask]');
  { const t = await app.locator('#erase-ask').innerText();
    check('A3: it asks first, with the exact warning and Download backup / Erase / Cancel', t.includes('This erases all people, results and settings Unlist saved in this browser. Download a backup first if you want to keep them.') && await app.locator('#erase-ask [data-act=export]').count() === 1 && await app.locator('#erase-ask [data-act=erase-go]').count() === 1 && await app.locator('#erase-ask [data-act=erase-cancel]').count() === 1, t); }
  await app.click('[data-act=erase-cancel]');
  check('A3: Cancel erases nothing', (await state()).people.length === 1 && await app.locator('#erase-ask').count() === 0, {});
  await app.click('[data-act=erase-ask]');
  await Promise.all([app.waitForEvent('load'), app.click('#erase-ask [data-act=erase-go]')]);
  await app.waitForSelector('nav [data-v=family]');
  { const left = await app.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter(k => k.startsWith('unlist.')));
    check('A3: Erase removes every unlist.* key from localStorage and sessionStorage', left.length === 0, left);
    check('A3: the alarms are cleared and the worker dropped its memory', (await swNow().evaluate(() => chrome.alarms.getAll())).length === 0 && (tabSt === -1 || tabSt > 0) && (await swNow().evaluate(() => TAB_ST.size)) === 0, { tabSt });
    check('A3: it reloads to the empty first-run state', await app.locator('text=Add the first person').count() === 1 && (await app.evaluate(() => localStorage.getItem('unlist.state.v1'))) === null, {}); }
  const realErrors = errors.filter(e => !/^Failed to load resource/.test(e)); // the dead-domain probe (fetch to a host that does not answer) makes the browser log these on purpose
  check('no errors in the app page', realErrors.length === 0, realErrors);
} catch (e) { console.log('ERROR', e.message.split('\n').slice(0, 6).join('\n')); fails.push('exception'); }
await ctx.close(); server.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASSED');
process.exit(fails.length ? 1 : 0);
