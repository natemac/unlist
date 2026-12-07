// 0.4.9 removal tests: dry run, step log, email step, exact record, evidence, gates. Fake sites only.
// Used by e2e.mjs (runRemovalTests) and runnable on its own for quick iteration:
//   node test/removal-tests.mjs <built test extension dir>
import { createRequire } from 'node:module';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function runRemovalTests(env) {
  const { ctx, app, base, check, SHOTS, standalone } = env;
  const J = async p => (await fetch(base + p)).json();
  const srv = () => J('/_state');
  const state = () => app.evaluate(() => JSON.parse(localStorage.getItem('unlist.state.v1')));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const barOf = pg => pg.evaluate(() => { const h = document.getElementById('unlist-bar-host'); return h && h.shadowRoot ? h.shadowRoot.textContent.replace(/\s+/g, ' ') : ''; }).catch(() => '');
  const barClick = (pg, a) => pg.evaluate(a => { const h = document.getElementById('unlist-bar-host'), b = h && h.shadowRoot && h.shadowRoot.querySelector(`[data-a="${a}"]`); if (b) b.click(); return !!b; }, a).catch(() => false);
  const waitBar = async (pg, re, tries = 80) => { let t = ''; for (let i = 0; i < tries; i++) { t = await barOf(pg); if (re.test(t)) return t; await sleep(400); } return t; };
  const pid = async () => (await state()).people.find(p => p.first === 'Nathan').id;
  const stOf = async sid => (await state()).status[(await pid()) + '|' + sid] || {};
  const url = (site, id) => `${base}/${site}/p/${id}`;
  const L = (site, id, nm, o) => Object.assign({ id: String(id), name: nm, age: 44, addresses: ['Austin, TX'], url: url(site, id), searchUrl: `${base}/${site}/search/nathan_mc-allister/TX/austin?age=44`,
    extracted: { name: nm, age: '44', addresses: ['Austin, TX'], profileUrl: url(site, id) }, verdict: 'match', score: 92, reasons: ['Name matches'], confirmed: true, seen: Date.now() }, o || {});
  const seed = async (sid, listings, s) => { const id = await pid(); await app.evaluate(({ id, sid, listings, s }) => { const A = window.UnlistApp; const st = A.state.status; delete st[id + '|' + sid]; A.setSt(id, sid, { s: s || 'found', scan: { state: 'ok', at: Date.now() }, listings }, true); A.save(); A.render(true); }, { id, sid, listings, s }); };
  const setSettings = async patch => app.evaluate(p => { const A = window.UnlistApp; Object.assign(A.state.settings, p); A.save(); A.render(true); }, patch);
  const goScan = async () => { await app.click('nav [data-v=scan]'); await app.waitForTimeout(300); const ex = app.locator('[data-act=scan-expand]'); if (await ex.count() && (await ex.getAttribute('aria-expanded')) === 'false') await ex.click(); };
  const hasSub = async site => ((await srv()).submissions || []).filter(x => x.site === site);
  const removalsOf = async site => ((await srv()).removals || []).filter(x => x.site === site);
  let PID = ''; const sel = (act, sid) => `${/^l-/.test(act) ? ".listing " : ""}[data-act=${act}][data-sid=${sid}][data-pid="${PID}"]`;
  const openTab = async (clickSel, o) => { // clicks a button that opens a tab; answers the one-time confirm when it appears
    o = o || {}; const pp = ctx.waitForEvent('page', { timeout: 40000 }).catch(() => null);
    await app.click(clickSel);
    if (o.confirm !== false) { const go = app.locator('[data-act=send-go]'); if (await go.waitFor({ timeout: o.confirmWait || 2500 }).then(() => true).catch(() => false)) await go.click(); }
    return pp;
  };
  const closeOthers = async () => { for (const pg of ctx.pages()) if (pg !== app) await Promise.race([pg.close().catch(() => {}), sleep(8000)]); };
  const rowText = async sid => (await app.locator(`.listing:has([data-sid=${sid}][data-pid="${PID}"])`).first().innerText().catch(() => ''));
  await closeOthers();
  const nathan = await pid(); PID = nathan;
  const emailsOf = async () => app.evaluate(id => window.UnlistApp.person(id).emails, nathan);

  // ---------------------------------------------------------------- the gate, before anything has been tested
  await setSettings({ removalVerified: undefined, removalConfirmed: {}, testMode: false });
  await seed('r-fake70-test', [L('fake70', 101, 'Nathan J Mc Allister')]);
  { const r = await app.evaluate(({ id, l }) => { const A = window.UnlistApp, E = window.UnlistEngine, p = A.person(id), s = A.src('r-fake70-test'); const pl = E.planFor(p, s, l); return { email: pl.email, blockers: pl.blockers.map(b => b.key) }; },
      { id: nathan, l: L('fake70', 101, 'Nathan J Mc Allister', { query: { firstName: 'Nathan', lastName: 'McAllister', fullName: 'Nathan McAllister', city: 'Austin', state: 'TX', addresses: [{ city: 'Austin', state: 'TX' }], email: '', phone: '' } }) });
    check('0.4.10: a listing found before the email was added uses the email saved on the person now', r.email === (await emailsOf())[0] && !r.blockers.includes('email'), r); }
  await goScan();
  { const b = app.locator('[data-act=remove-all]');
    check('0.4.9 gate: "Remove all" is disabled until a test or removal finished "Looks right"', await b.count() === 1 && await b.isDisabled(), await b.count());
    check('0.4.9 gate: the disabled button explains why (tooltip)', /test|Looks right/i.test((await b.getAttribute('title')) || ''), await b.getAttribute('title'));
    check('0.4.9 listing shows both "Remove automatically" and "Test first – nothing is sent"', (await app.locator(sel('l-remove', 'r-fake70-test')).innerText()).includes('Remove automatically') && /Test first – nothing is sent/.test(await app.locator(sel('l-test', 'r-fake70-test')).innerText()), await rowText('r-fake70-test'));
    if (SHOTS) { await app.locator(`.listing:has([data-sid=r-fake70-test][data-pid="${PID}"])`).first().scrollIntoViewIfNeeded().catch(() => {}); await app.evaluate(() => window.scrollBy(0, 250)); await app.screenshot({ path: SHOTS + '/listing-two-buttons.png' }); } }

  // ---------------------------------------------------------------- dry run on a page with two lookalikes (fake70)
  const before70 = await srv();
  let pg = await openTab(sel('l-test', 'r-fake70-test'), { confirm: false });
  check('dry run: opens a visible tab', !!pg, {});
  const bt = await waitBar(pg, /Test finished/);
  check('dry run: the bar says exactly "Test finished – nothing was sent. Check that the form is filled in correctly."', bt.includes('Test finished – nothing was sent. Check that the form is filled in correctly.'), bt);
  check('dry run: bar buttons "Looks right", "Something is wrong", "Close tab"', /Looks right/.test(bt) && /Something is wrong/.test(bt) && /Close tab/.test(bt), bt);
  { const d = await pg.evaluate(() => { const b = document.querySelector('#rsend'), l = document.getElementById('unlist-would-press'); return { out: b && getComputedStyle(b).outlineStyle, w: b && getComputedStyle(b).outlineWidth, label: l && l.textContent, id: document.querySelector('input[name=id]') && document.querySelector('input[name=id]').value, nm: document.querySelector('#nm').value, em: document.querySelector('#em').value, st: document.querySelector('#st').value, zp: document.querySelector('#zp').value, ph: document.querySelector('#ph').value, agree: document.querySelector('#agree').checked, href: location.href }; });
    check('dry run: the submit control is outlined and labelled "Unlist would press this"', d.out === 'solid' && parseFloat(d.w) >= 3 && /Unlist would press this/.test(d.label || ''), d);
    check('dry run 3d: Unlist picked record 101 (the saved listing), not the first result 104', d.id === '101' && /id=101/.test(d.href), d);
    check('dry run: fields filled in the visible tab, box ticked, nothing pressed', /^Nathan/.test(d.nm) && d.em === 'nate@example.com' && d.st.length > 4 && /^\d{5}$/.test(d.zp) && d.ph.length >= 10 && d.agree === true && /\/fake70\/form/.test(d.href), d);
    if (SHOTS) await pg.screenshot({ path: SHOTS + '/dry-run-tab.png' }); }
  await pg.evaluate(() => { document.getElementById('rsend').click(); }); // a click on the outlined control must be blocked by the page guard
  await sleep(1200);
  { const a = await srv();
    check('dry run: ZERO removals and zero submissions on the fake server (even when the outlined button is clicked)', (a.removals || []).filter(x => x.site === 'fake70').length === 0 && (a.submissions || []).filter(x => x.site === 'fake70').length === 0, a);
    check('dry run: the tab stayed on the form', /\/fake70\/form/.test(pg.url()), pg.url()); }
  { const s = await stOf('r-fake70-test'), l = (s.listings || [])[0] || {}, dr = l.dryRun || {};
    check('dry run: recorded on the listing (at, steps, fields) and the status is NOT requested', !!dr.at && Array.isArray(dr.steps) || (dr.at && dr.runId), dr);
    check('dry run: the status stays "found", never "requested"', s.s === 'found' && !l.requestedAt && !(s.req && s.req.at), s);
    check('dry run: a run with a step log was saved', (s.runs || []).length >= 1 && (s.runs[s.runs.length - 1].steps || []).length >= 5, (s.runs || []).slice(-1)); }
  await goScan();
  { const t = await rowText('r-fake70-test');
    check('"What Unlist would send" panel is shown for the listing', /What Unlist would send/.test(t) || await app.locator('.wouldsend').count() > 0, t.slice(0, 300));
    const ws = await app.locator('.wouldsend').first().innerText().catch(() => '');
    check('panel lists fields (label, name, value), the tick, the record and the e-mail address', /Email/i.test(ws) && /nate@example\.com/.test(ws) && /101/.test(ws) && /I confirm this is me|agree|tick/i.test(ws), ws.slice(0, 700));
    check('panel flags made-up values amber: "made-up value from the recipe" (street, ZIP, phone)', (await app.locator('.wouldsend .amberflag').count()) >= 3 && /made-up value from the recipe/.test(ws), ws.slice(0, 700));
    check('panel names the control Unlist would press', /Remove my record|rsend|Unlist would press/i.test(ws), ws.slice(0, 700));
    const wh = app.locator('details.whathappened'); await wh.first().locator('summary').click().catch(() => {});
    const lg = await wh.first().innerText().catch(() => '');
    check('step log "What happened": numbered steps with kind, target, outcome and elapsed time, host + path only', /1\b/.test(lg) && /done/i.test(lg) && /fake70/.test(lg) && !/\?(fn|ln|id)=/.test(lg), lg.slice(0, 800));
    if (SHOTS) { await app.locator(`.listing:has([data-sid=r-fake70-test][data-pid="${PID}"])`).first().scrollIntoViewIfNeeded().catch(() => {}); await app.screenshot({ path: SHOTS + '/would-send-and-log.png' }); } }
  // the report: Removal runs, scrubbed, domains kept
  await app.click('[data-act=scan-report]'); await app.waitForSelector('#scanreport', { timeout: 5000 });
  { const rp = await app.locator('#scanreport').inputValue();
    check('report: has a "Removal runs" section with the site, dry run, outcome, step log and the final-submit line', /Removal runs/.test(rp) && /fake70/i.test(rp) && /dry/i.test(rp) && /finalSubmitPressed=no/.test(rp), rp.slice(rp.indexOf('Removal runs'), rp.indexOf('Removal runs') + 900));
    check('report: profile vs made-up fields are listed', /made-up/i.test(rp) && /profile/i.test(rp), rp.slice(rp.indexOf('Removal runs'), rp.indexOf('Removal runs') + 900));
    check('report: scrubbed - no name, e-mail, phone, street, ZIP or query strings; domains kept', !/Nathan|McAllister|Mc Allister|nate@example|555-123|12 North Oak|78701|1982/i.test(rp.slice(rp.indexOf('Removal runs'))) && /fake70/.test(rp), rp.slice(rp.indexOf('Removal runs'), rp.indexOf('Removal runs') + 1200)); }
  // "Looks right" opens the Remove-all gate
  await barClick(pg, 'verdict'); await sleep(1500);
  { const r = await app.evaluate(({ id, l }) => { const A = window.UnlistApp, E = window.UnlistEngine, p = A.person(id), s = A.src('r-fake70-test'); const pl = E.planFor(p, s, l); return { email: pl.email, blockers: pl.blockers.map(b => b.key) }; },
      { id: nathan, l: L('fake70', 101, 'Nathan J Mc Allister', { query: { firstName: 'Nathan', lastName: 'McAllister', fullName: 'Nathan McAllister', city: 'Austin', state: 'TX', addresses: [{ city: 'Austin', state: 'TX' }], email: '', phone: '' } }) });
    check('0.4.10: a listing found before the email was added uses the email saved on the person now', r.email === (await emailsOf())[0] && !r.blockers.includes('email'), r); }
  await goScan();
  { const b = app.locator('[data-act=remove-all]');
    check('gate: after "Looks right" the Remove-all button is enabled', await b.count() === 1 && !(await b.isDisabled()), await b.count());
    const s = await stOf('r-fake70-test'); check('"Looks right" is stored on the dry run', !!(s.listings[0].dryRun && s.listings[0].dryRun.ok), s.listings[0].dryRun); }
  await closeOthers();
  // "Something is wrong" shows the feedback choices
  pg = await openTab(sel('l-test', 'r-fake70-test'), { confirm: false });
  await waitBar(pg, /Test finished/); await barClick(pg, 'wrong'); await sleep(400);
  { const t = await barOf(pg); check('"Something is wrong" offers the dry-run feedback choices', /A field is wrong or missing/.test(t) && /wrong record/.test(t), t); }
  await closeOthers();

  // ---------------------------------------------------------------- test mode
  await goScan(); await app.click('nav [data-v=tools]').catch(() => {});
  { const lab = app.locator('label:has-text("Removal test mode (never press the final Send button)")');
    check('Tools has the setting "Removal test mode (never press the final Send button)"', await lab.count() === 1, {});
    await lab.locator('input').check(); await sleep(300); }
  await goScan();
  { check('test mode: a clear banner on the Scan screen', await app.locator('#testmode-banner').count() === 1 && /never presses the final Send/i.test(await app.locator('#testmode-banner').innerText()), await app.locator('#testmode-banner').count());
    if (SHOTS) await app.screenshot({ path: SHOTS + '/test-mode-banner.png' }); }
  pg = await openTab(sel('l-remove', 'r-fake70-test'));
  { const t = await waitBar(pg, /Test finished/);
    check('test mode: "Remove automatically" is a dry run (nothing sent)', /Test finished – nothing was sent/.test(t) && (await removalsOf('fake70')).length === 0, t); }
  await closeOthers();
  await app.click('nav [data-v=tools]').catch(() => {}); await app.locator('label:has-text("Removal test mode") input').uncheck(); await sleep(300);

  // ---------------------------------------------------------------- first real removal on fake70: confirm summary, Cancel, then Send
  await goScan();
  { let opened = false; const onp = () => { opened = true; }; ctx.on('page', onp);
    await app.click(sel('l-remove', 'r-fake70-test'));
    await app.waitForSelector('[data-act=send-go]', { timeout: 10000 });
    const ct = await app.locator('.sendconfirm').innerText();
    check('first real removal: a one-time confirm summarises what will be sent (same panel) with "Send the request" / "Cancel"', /What Unlist would send/.test(ct) && /Send the request/.test(ct) && /Cancel/.test(ct) && /made-up value from the recipe/.test(ct), ct.slice(0, 500));
    if (SHOTS) await app.locator('.sendconfirm').first().screenshot({ path: SHOTS + '/first-removal-confirm.png' });
    await app.click('[data-act=send-cancel]'); await sleep(1500); ctx.off('page', onp);
    check('Cancel sends nothing and opens no tab', !opened && (await removalsOf('fake70')).length === 0 && (await hasSub('fake70')).length === 0, { opened }); }
  pg = await openTab(sel('l-remove', 'r-fake70-test'));
  await app.waitForFunction(id => { const s = JSON.parse(localStorage.getItem('unlist.state.v1')); const v = s.status[id + '|r-fake70-test']; return v && v.s === 'requested'; }, nathan, { timeout: 60000 }).catch(() => {});
  { const rm = await removalsOf('fake70'), sub = await hasSub('fake70'), s = await stOf('r-fake70-test');
    check('real run 3d: exactly one removal, of record 101 - not the first row (104)', rm.length === 1 && rm[0].id === '101', rm);
    check('real run 3c: made-up street / ZIP / phone were what the recipe invents (flagged in the panel before)', sub.length === 1 && /^\d{3,4} \w+ \w+$/.test(sub[0].street || '') && /^\d{5}$/.test(sub[0].zip || '') && /^\d{10}$/.test(sub[0].phone || ''), sub);
    check('real run 3e: the recipe\'s own "Request received" text counts as evidence: requested, not unconfirmed', s.s === 'requested' && !(s.listings[0].unconfirmed), s.listings[0]);
    const steps = (s.runs || []).slice(-1)[0] || {};
    check('real run keeps a step log too', (steps.steps || []).length >= 5, steps); }
  await closeOthers();

  // ---------------------------------------------------------------- 3a: emailed link (fake67)
  await seed('r-fake67-test', [L('fake67', 101, 'Nathan J Mc Allister')]); await goScan();
  pg = await openTab(sel('l-remove', 'r-fake67-test'));
  await app.waitForFunction(id => { const s = JSON.parse(localStorage.getItem('unlist.state.v1')); const v = s.status[id + '|r-fake67-test']; return v && v.s === 'requested' && (v.listings || []).some(l => l.awaitingEmail); }, nathan, { timeout: 60000 }).catch(() => {});
  await goScan();
  { const s = await stOf('r-fake67-test'), t = await rowText('r-fake67-test'), sub = await hasSub('fake67');
    check('3a: step 1 form submitted exactly once (terms ticked)', sub.length === 1 && sub[0].step == 1 && sub[0].terms === 'yes' && sub[0].em === 'nate@example.com', sub);
    check('3a: the listing says "Removal requested – waiting for the confirmation email"', /Removal requested – waiting for the confirmation email/.test(t), t.slice(0, 600));
    check('3a: tells the person to open the email and click its link; Unlist never reads mail', /open that email and click its link/i.test(t) && /never reads your mail/i.test(t), t.slice(0, 700));
    for (const b of ['I clicked the link in the email', 'Paste the link here', 'No email arrived – send again', 'Remind me later']) check('3a: button "' + b + '"', t.includes(b), t.slice(0, 900));
    check('3a: nothing is marked done: awaiting-email, no second-step submission yet', (s.listings[0] || {}).awaitingEmail === true && (await hasSub('fake67')).filter(x => x.step == 2).length === 0, s.listings[0]);
    if (SHOTS) { await app.locator(`.listing:has([data-sid=r-fake67-test][data-pid="${PID}"])`).first().scrollIntoViewIfNeeded().catch(() => {}); await app.screenshot({ path: SHOTS + '/email-waiting.png' }); } }
  await closeOthers();
  // "I clicked the link" does not complete a site that has more steps
  await app.click(sel('em-clicked', 'r-fake67-test'));
  { const s = await stOf('r-fake67-test'), t = await rowText('r-fake67-test');
    check('3a: "I clicked the link" - the site has more steps after the link, so it is NOT marked done', (s.listings[0].awaitingEmail === true) && /more steps/i.test(t), t.slice(0, 500)); }
  await app.click(sel('em-later', 'r-fake67-test')); await sleep(400);
  check('3a: "Remind me later" is recorded', !!(await stOf('r-fake67-test')).listings[0].emailRemind, {});
  { const al = await app.evaluate(async () => (await chrome.alarms.getAll()).map(a => a.name)); check('3a: "Remind me later" created a reminder alarm', al.some(n => /^unlist-snooze-/.test(n)), al); await app.evaluate(async () => { for (const a of await chrome.alarms.getAll()) if (/^unlist-snooze-/.test(a.name)) await chrome.alarms.clear(a.name); }); }
  // send again: the form is filled and submitted again
  pg = await openTab(sel('em-resend', 'r-fake67-test'));
  await app.waitForFunction(id => { const s = JSON.parse(localStorage.getItem('unlist.state.v1')); const v = s.status[id + '|r-fake67-test']; return v && (v.listings || []).some(l => l.awaitingEmail); }, nathan, { timeout: 60000 }).catch(() => {});
  await sleep(1500);
  check('3a: "No email arrived – send again" runs the form again (second step-1 submission)', (await hasSub('fake67')).filter(x => x.step == 1).length === 2, await hasSub('fake67'));
  await closeOthers(); await goScan();
  // paste the link: the remaining steps run (suppression form with a made-up street)
  await app.fill('#paste-101', `${base}/fake67/suppress?t=abc123`); await app.click(sel('em-paste', 'r-fake67-test'));
  await app.waitForFunction(() => { const s = JSON.parse(localStorage.getItem('unlist.state.v1')); return Object.entries(s.status).some(([k, v]) => k.endsWith('r-fake67-test') && (v.listings || []).some(l => l.emailLink === 'pasted')); }, null, { timeout: 60000 }).catch(() => {});
  { const sub = (await hasSub('fake67')).filter(x => x.step == 2), s = await stOf('r-fake67-test');
    check('3a: pasting the link runs the remaining steps: the 2nd form was filled and submitted once', sub.length === 1 && sub[0].yr === '1982' && /^\d{3,4} \w+ \w+$/.test(sub[0].street || '') && sub[0].city === 'Austin' && sub[0].rec === 'yes', sub);
    check('3a: and it is marked done only now (site showed "Opt-Out Request Confirmation")', s.listings[0].awaitingEmail === false && !s.listings[0].unconfirmed, s.listings[0]); }
  await closeOthers();

  // ---------------------------------------------------------------- 3e: evidence (fake68 no text, fake69 no expectation, fake71 shows it)
  for (const [site, ok] of [['fake68', false], ['fake69', false], ['fake71', true]]) {
    await seed('r-' + site + '-test', [L(site, 101, 'Nathan J Mc Allister')]); await goScan();
    pg = await openTab(sel('l-remove', 'r-' + site + '-test'));
    await app.waitForFunction(({ id, sid }) => { const s = JSON.parse(localStorage.getItem('unlist.state.v1')); const v = s.status[id + '|' + sid]; return v && v.s === 'requested'; }, { id: nathan, sid: 'r-' + site + '-test' }, { timeout: 60000 }).catch(() => {});
    await sleep(800); await goScan();
    const s = await stOf('r-' + site + '-test'), t = await rowText('r-' + site + '-test'), lr = s.lastRemoval || {};
    check('3e ' + site + ': the form was sent once', (await removalsOf(site)).length === 1, await removalsOf(site));
    if (ok) check('3e ' + site + ': the expected confirmation text was seen: requested and NOT unconfirmed', s.s === 'requested' && !s.listings[0].unconfirmed && !/did not show a confirmation/.test(t), { l: s.listings[0], lr });
    else check('3e ' + site + ': no evidence -> "requested – unconfirmed" with "Sent, but the site did not show a confirmation – check the tab"', s.s === 'requested' && s.listings[0].unconfirmed === true && /^Sent, but the site did not show a confirmation – check the tab/.test(lr.detail || '') && /Removal requested – unconfirmed/.test(await app.locator('main').innerText()), { l: s.listings[0], lr, t: t.slice(0, 300) });
    await closeOthers();
  }

  // ---------------------------------------------------------------- 3b: child site uses the parent's own listing
  await seed('r-fake71-test', [], 'notfound'); await seed('r-fake72-test', [L('fake72', 202, 'Nathan J Mc Allister')]); await goScan();
  { const hits0 = (await removalsOf('fake71')).length; let opened = false; const onp = () => { opened = true; }; ctx.on('page', onp);
    await app.click(sel('l-remove', 'r-fake72-test')); await sleep(2500); ctx.off('page', onp);
    const t = await rowText('r-fake72-test');
    check('3b: a child site with no parent listing stops: "Remove it on … first"', /Remove it on .*first/i.test(t) && !opened && (await removalsOf('fake71')).length === hits0, t.slice(0, 500)); }
  await seed('r-fake71-test', [L('fake71', 101, 'Nathan J Mc Allister')]); await goScan();
  pg = await openTab(sel('l-remove', 'r-fake72-test'));
  await app.waitForFunction(id => { const s = JSON.parse(localStorage.getItem('unlist.state.v1')); const v = s.status[id + '|r-fake72-test']; return v && v.s === 'requested'; }, nathan, { timeout: 60000 }).catch(() => {});
  { const rm = await removalsOf('fake71');
    check('3b: the parent form got the PARENT\'s own listing address, not the child\'s', rm.length >= 1 && /\/fake71\/p\/101$/.test(rm[rm.length - 1].id) && !/fake72/.test(rm[rm.length - 1].id), rm); }
  await closeOthers();

  // ---------------------------------------------------------------- a missing required value is a blocker with an edit link
  await seed('r-fake68-test', [L('fake68', 101, 'Nathan J Mc Allister')]); await goScan();
  const emails = await emailsOf();
  await app.evaluate(id => { const A = window.UnlistApp; A.person(id).emails = []; A.save(); A.render(true); }, nathan); await goScan();
  { let opened = false; const onp = () => { opened = true; }; ctx.on('page', onp);
    await app.click(sel('l-test', 'r-fake68-test')); await sleep(1800); ctx.off('page', onp);
    const t = await rowText('r-fake68-test');
    check('missing profile data is a blocker with a link to edit the person; no tab opened', !opened && /Missing/.test(t) && await app.locator('.listing .blockers [data-act=edit-person]').count() >= 1, t.slice(0, 400)); }
  await app.evaluate(({ id, emails }) => { const A = window.UnlistApp; A.person(id).emails = emails; A.save(); A.render(true); }, { id: nathan, emails });

  // ---------------------------------------------------------------- Remove all runs one site at a time (test mode), paced
  if (standalone) {
    await seed('r-fake68-test', [L('fake68', 101, 'Nathan J Mc Allister')]); await seed('r-fake69-test', [L('fake69', 101, 'Nathan J Mc Allister')]); await seed('r-fake70-test', [L('fake70', 101, 'Nathan J Mc Allister')]); await goScan();
    await setSettings({ testMode: true }); await goScan();
    const rm0 = ((await srv()).removals || []).length;
    await app.click('[data-act=remove-all]'); await app.waitForFunction(() => !document.querySelector('.job .spin'), null, { timeout: 120000 }).catch(() => {});
    check('Remove all in test mode: nothing sent', ((await srv()).removals || []).length === rm0, {});
    await setSettings({ testMode: false }); await closeOthers();
  }
}

// ---- standalone
if (process.argv[1] && process.argv[1].endsWith('removal-tests.mjs')) {
  const require = createRequire(import.meta.url);
  const { chromium } = require('playwright');
  const { startFakeBrokers } = await import('./fake-brokers.mjs');
  const extDir = process.argv[2], SHOTS = process.argv[3]; const fails = [];
  const check = (name, ok, extra) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  ' + JSON.stringify(extra).slice(0, 700))); if (!ok) fails.push(name); };
  const { base } = await startFakeBrokers(8377);
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'unlist-')), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`], viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  try {
    const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 15000 });
    const extId = new URL(sw.url()).host, app = await ctx.newPage(); const errors = [];
    app.on('pageerror', e => errors.push(e.message));
    await app.goto(`chrome-extension://${extId}/index.html`);
    await app.click('nav [data-v=family]'); await app.click('[data-act=edit-person][data-id=new]');
    for (const [k, v] of Object.entries({ first: 'Nathan', last: 'McAllister', birthYear: '1982', emails: 'nate@example.com', phones: '555-123-4567', street: '12 North Oak Street', city: 'Austin', state: 'TX', zip: '78701' })) await app.fill(`#pform [name=${k}]`, v);
    await app.click('#pform button[type=submit]');
    await runRemovalTests({ ctx, app, base, check, SHOTS, standalone: true });
    check('no page errors in the app', errors.length === 0, errors);
  } finally { await ctx.close(); process.exit(fails.length ? 1 : 0); }
}
