// Unit tests for the listing clean-up helpers in js/match.js. Usage: node test/unit.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../js/match.js');
let bad = 0; const check = (n, ok, x) => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : '  ' + JSON.stringify(x))); if (!ok) bad++; };
const L = (o) => Object.assign({ name: 'Nathan McAllister', age: '44', addresses: [{ city: 'Austin', state: 'TX' }], verdict: 'match', score: 60, reasons: ['Same name', 'Lived in Austin, TX'], idKind: 'profileUrl' }, o);
let r = M.dedupeListings([L({ id: 'a' }), L({ id: 'b', idKind: 'identifier', score: 55 }), L({ id: 'c', score: 90, idKind: 'profileUrl' })]);
check('dedupe: same name/age/city collapses to one, preferring identifier', r.length === 1 && r[0].id === 'b' && r[0].dupes === 2, r);
r = M.dedupeListings([L({ id: 'a' }), L({ id: 'b', addresses: [{ city: 'Dallas', state: 'TX' }] }), L({ id: 'c', age: '45' })]);
check('dedupe: different city or age stays separate', r.length === 3, r);
r = M.dedupeListings([L({ id: 'a', confirmed: true, score: 10 }), L({ id: 'b', score: 70 })]);
check('dedupe: confirmation is carried over to the kept listing', r.length === 1 && r[0].confirmed === true, r);
const R = (id, reasons) => ({ id, verdict: 'match', reasons });
r = M.demoteWeak([R('a', ['Same name', 'Lived in Austin, TX']), R('b', ['Same name', 'Lived in Austin, TX'])]);
check('(b) two weak matches and no strong one: all become possible', r.every(l => l.verdict === 'possible' && l.demoted), r);
r = M.demoteWeak([R('a', ['Same name', 'Age 44 matches', 'Same state'])]);
check('(c) a single weak match with age + state + exact name stays a match', r[0].verdict === 'match', r);
r = M.demoteWeak([R('a', ['Same name', 'Age 44 matches', 'Same state']), R('b', ['Same name', 'Age 44 matches', 'Same state']), R('c', ['Same name', 'Lived in Austin, TX', 'Age 44 matches']), R('d', ['Same name', 'Street address matches'])]);
check('(a) with a strong match, every weak match becomes possible; strong ones stay', r[0].verdict === 'possible' && r[1].verdict === 'possible' && r[2].verdict === 'match' && r[3].verdict === 'match', r);
r = M.demoteWeak([R('a', ['Same name', 'Phone number matches']), R('b', ['Same name', 'Lived in Austin, TX'])]);
check('(a) phone is strong, a city-only match is demoted', r[0].verdict === 'match' && r[1].verdict === 'possible', r);
r = M.demoteWeak([{ id: 'c', verdict: 'match', confirmed: true, reasons: ['Same name'] }, R('a', ['Same name', 'Lived in Austin, TX'])]);
check('a confirmed listing is never demoted and a lone weak match stays', r[0].verdict === 'match' && r[1].verdict === 'match', r);
r = M.demoteWeak([R('a', ['Name matches your spelling “x”', 'Age 44 matches'])]);
check('a lone listing with only age + a close name is possible', r[0].verdict === 'possible' && r[0].demoted, r);
r = M.demoteWeak([R('a', ['Name matches your spelling “x”', 'Age 44 matches', 'Same state'])]);
check('a lone listing with age + state but only a close name is possible', r[0].verdict === 'possible', r);
r = M.demoteWeak([R('a', ['Same name', 'Age 44 matches', 'Same state'])]);
check('a lone listing with age + state + exact name stays a match', r[0].verdict === 'match', r);
r = M.demoteWeak([R('a', ['Name matches your spelling “x”', 'Lived in Austin, TX'])]);
check('a lone listing with a city stays a match', r[0].verdict === 'match', r);
r = M.demoteWeak([R('a', ['Same name', 'Age 44 matches'])]);
check('a lone listing with age and name only is possible', r[0].verdict === 'possible', r);
const rec = i => ({ id: 'n' + i, verdict: 'possible', reasons: ['Same name'] });
r = M.capNameOnly([1, 2, 3, 4, 5, 6].map(rec), 3);
check('recipe (non-generic) name-only possibles are capped at 3 with a count', r.length === 3 && r[2].moreSame === 3, r);
const g = i => ({ id: 'g' + i, generic: true, verdict: 'possible', reasons: ['Name is close to “x” (90%)'] });
r = M.capNameOnly([1, 2, 3, 4, 5, 6, 7].map(g), 3);
check('generic name-only possibles are capped at 3 with a count', r.length === 3 && r[2].moreSame === 4, r);
r = M.capNameOnly([g(1), { id: 'z', generic: true, verdict: 'possible', reasons: ['Name matches “x” (100%)', 'City matches Austin'] }, g(2), g(3), g(4)], 3);
check('generic hits with other evidence are never capped', r.some(l => l.id === 'z') && r.length === 4, r);
// ---- entries without a name (phone / address only)
const nobody = { id: 'n', first: '', last: '', phones: ['555-123-4567'], addresses: [{ street: '12 N Oak St', city: 'Austin', state: 'TX' }] };
let ev = M.evaluate(nobody, [], { name: 'Someone Else', phoneNumbers: ['5551234567'], addresses: [] });
check('nameless: phone match is a match, whatever the listing name', ev.verdict === 'match' && ev.reasons.includes('Phone number matches'), ev);
ev = M.evaluate(nobody, [], { name: 'Someone Else', phoneNumbers: ['5559999999'], addresses: [{ city: 'Austin', state: 'TX' }] });
check('nameless: city only is at best possible', ev.verdict === 'possible', ev);
ev = M.evaluate(nobody, [], { name: 'Someone Else', phoneNumbers: ['5559999999'], addresses: [{ city: 'Boise', state: 'ID' }] });
check('nameless: no evidence at all is no', ev.verdict === 'no', ev);
ev = M.evaluate(nobody, [], { name: 'X', phoneNumbers: [], addresses: [{ street: '12 North Oak Street', city: 'Austin', state: 'TX' }] });
check('nameless: street match is possible, never a name rejection', ev.verdict === 'possible' && ev.reasons.includes('Street address matches'), ev);
const V = require('../js/variants.js');
check('nameless: no name variants, hasName false', V.personNameVariants(nobody).length === 0 && !V.hasName(nobody) && V.hasName({ first: 'A', last: 'B' }), {});

/* ---- which real recipes can only run with you present (interactive-only) ---- */
{
  const vm = require('node:vm'), fs = require('node:fs'), ctx = vm.createContext({ console, setTimeout, clearTimeout, URL, navigator: { onLine: true }, localStorage: { getItem() { return null; }, setItem() {} } });
  ctx.window = ctx;
  for (const f of ['js/pirlib.js', 'js/variants.js', 'data/recipes.js', 'js/engine.js']) vm.runInContext(fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'), ctx, { filename: f });
  const E = ctx.UnlistEngine, recipes = JSON.parse(fs.readFileSync(new URL('../data/recipes.json', import.meta.url), 'utf8')).brokers;
  const inter = recipes.filter(b => { const n = E.scanNeeds(b); return n.captcha || n.email; }).map(b => b.url).sort();
  console.log('interactive-only recipes (' + inter.length + '): ' + inter.join(' '));
  for (const u of ['fastpeoplesearch.com', 'infotracer.com', 'fastbackgroundcheck.com', 'truepeoplesearch.com', 'spokeo.com', 'peoplefinders.com', 'whitepages.com'])
    check('bulk-scannable, not interactive-only: ' + u, recipes.some(b => b.url === u) && !inter.includes(u), inter);
  check('recipes with an unconditional CAPTCHA at the top of the scan step are interactive-only', inter.length > 0 && inter.every(u => { const b = recipes.find(x => x.url === u), st = b.steps.find(s => s.stepType === 'scan'); return st.actions.some(a => ['solveCaptcha', 'getCaptchaInfo', 'generateEmail', 'getEmailData'].includes(a.actionType)) || JSON.stringify(st).includes('generateEmail') || JSON.stringify(st).includes('getEmailData'); }), inter);
  const tn = ctx.UnlistEngine.scanNeeds({ steps: [{ stepType: 'scan', actions: [{ actionType: 'navigate', url: 'x' }, { actionType: 'condition', expectations: [], actions: [{ actionType: 'solveCaptcha' }] }] }] });
  check('a CAPTCHA inside a conditional branch does not make a recipe interactive-only', !tn.captcha, tn);
}

/* ---- 0.4.3: data a recipe needs, shared back ends, search batches ---- */
{
  const vm = require('node:vm'), fs = require('node:fs'), ctx = vm.createContext({ console, setTimeout, clearTimeout, URL, navigator: { onLine: true }, localStorage: { getItem() { return null; }, setItem() {} } });
  ctx.window = ctx;
  for (const f of ['js/pirlib.js', 'js/variants.js', 'data/recipes.js', 'js/engine.js']) vm.runInContext(fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'), ctx, { filename: f });
  const E = ctx.UnlistEngine;
  for (const d of ['backgroundcheckers.net', 'checksecrets.com', 'inmatessearcher.com', 'peoplesearch123.com', 'peoplesearchusa.org', 'personsearchers.com', 'privaterecords.net', 'sealedrecords.net', 'spydialer.com', 'whitepages.com'])
    check('no city/state is known up front for ' + d, E.needsPlace({ domain: d }) === true, d);
  const r = E.recipeFor({ domain: 'backgroundcheckers.net' });
  check('the up-front message is the friendly one', E.missingFor(r, { age: 44, city: '', state: '' }) === 'Add a city and state for this person – this site searches by location', E.missingFor(r, { age: 44 }));
  check('a run-time "no value for city" becomes the same friendly text', E.missingMsg('no value for “city”') === 'Add a city and state for this person – this site searches by location' && E.missingMsg('no value for “age”') !== null && E.missingMsg('missing x') === null, 0);
  const fam = d => E.familyOf({ source: { domain: d } });
  check('PropertyRecord sites share one throttle family', new Set(['courtrec.com', 'propertyrec.com', 'propertyrecs.com', 'publicrecords.info', 'publicrecords.us', 'vehiclehistory.us'].map(fam)).size === 1, ['courtrec.com', 'publicrecords.us'].map(fam));
  check('PrivateReports children and truepeoplesearch/peoplefinders families are grouped', fam('backgroundcheckers.net') === fam('checksecrets.com') && fam('truepeoplesearch.com') === fam('peoplefinders.com') && fam('spokeo.com') !== fam('peoplefinders.com'), 0);
  const P = id => ({ id }), J = (p, i) => ({ person: P(p), source: { domain: 'd' + i + '.test' } });
  const b = E.indexBatches([...Array(14).keys()].map(i => J('a', i)).concat([J('b', 20)]), 6);
  check('search batches: up to 6 sites per batch, one person per batch', b.map(x => x.length).join() === '6,6,2,1' && b.every(x => new Set(x.map(j => j.person.id)).size === 1), b.map(x => x.length));
  const nm = { first: 'Ann', last: 'Lee', phones: [], addresses: [] };
  check('search terms: quick mode uses 1 name variant, deep 2', E.indexTerms(nm, false).length === 1 && E.indexTerms(nm, true).length <= 2 && /^"Ann Lee"$/.test(E.indexTerms(nm, false)[0]), E.indexTerms(nm, true));
  // ---- 0.4.5: spellings, deceased rows, name-exact, captcha order
  { const q = (last, deep, path) => E.queriesFor({ first: 'Nathan', last, addresses: [{ city: 'Austin', state: 'TX' }] }, deep, path).map(x => x.lastName);
    for (const [last, compact] of [['Mc Allister', 'McAllister'], ["O' Brien", 'OBrien'], ['De La Cruz', 'DeLaCruz'], ['Smith-Jones', 'SmithJones']]) {
      check(`"${last}": the compact form "${compact}" comes first, with and without the name in the path`, q(last, false, true)[0] === compact && q(last, false, false)[0] === compact, [q(last, false, true), q(last, false, false)]);
      check(`"${last}": quick mode keeps both spellings`, q(last, false, false).includes(compact) && q(last, false, false).includes(last), q(last, false, false));
    }
    check('a plain surname has no extra spelling', q('Lee', false, true).length === 1, q('Lee', false, true)); }
  { const M = require('../js/match.js'), me = { first: 'Nathan', last: 'Mc Allister', birthYear: String(new Date().getFullYear() - 44), addresses: [{ city: 'Austin', state: 'TX' }] };
    for (const n of ['Nathan Mcallister', 'Nathan McAllister', 'Nathan Mc Allister', 'NATHAN MC ALLISTER']) check(`"${n}" is name-exact`, M.evaluate(me, [me], { name: n }).reasons.includes('Same name'), M.evaluate(me, [me], { name: n }));
    const ev = p => M.evaluate(me, [me], Object.assign({ name: 'Nathan McAllister', addresses: [{ city: 'Austin', state: 'TX' }] }, p));
    const a = ev({ age: '44' }), d = ev({ age: '45', deceased: true }), none = ev({}), far = ev({ age: '80', deceased: true });
    check('row shape 1: an age line matches', a.verdict !== 'no' && a.reasons.some(r => /Age 44/.test(r)), a);
    check('row shape 2: "Deceased at N" is age at death, matched loosely, and flagged', d.verdict !== 'no' && d.reasons.some(r => /Age at death 45/.test(r)) && d.reasons.some(r => /marks this record as deceased/.test(r)), d);
    check('row shape 3: no age line never fails the row', none.verdict !== 'no', none);
    check('a different age at death does not reject the row', far.verdict !== 'no' && far.reasons.some(r => /deceased/.test(r)), far); }
  { const mk = acts => ({ steps: [{ stepType: 'scan', actions: acts.map(a => ({ actionType: a })) }] });
    check('a CAPTCHA before the extract makes the recipe interactive', E.scanNeeds(mk(['navigate', 'solveCaptcha', 'extract'])).captcha === true, {});
    check('a CAPTCHA after the extract (it only gates removal) does not', E.scanNeeds(mk(['navigate', 'extract', 'solveCaptcha'])).captcha === false, {}); }
  { // every way out to a site goes through the engine's one door (openSite), so the bar can guide the page
    const fs = require('node:fs'), bad2 = [];
    for (const f of fs.readdirSync(new URL('../js/', import.meta.url)).filter(x => x.endsWith('.js'))) {
      fs.readFileSync(new URL('../js/' + f, import.meta.url), 'utf8').split('\n').forEach((l, i) => {
        if (/window\.open\(/.test(l)) bad2.push(`${f}:${i + 1} window.open`);
        if (/tabs\.create\(\{[^}]*url:/.test(l) && !/url: 'about:blank'/.test(l) && !/url: o\.url/.test(l)) bad2.push(`${f}:${i + 1} tabs.create`);
      });
    }
    check('no window.open or tabs.create to a site outside the engine door (openSite)', bad2.length === 0, bad2); }
}

{ // dashboard/scan invariant: every person x site is in exactly one tile and the tiles add up to the total
  const vm = require('node:vm'), fs = require('node:fs');
  const mk = (list) => { // list: [[sourceId, scan.state|null, s, listings?]] per person
    const people = [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }];
    const sources = list.map(([id, , , , kind]) => ({ id, name: id, domain: id + '.test', searchUrl: kind === 'manual' ? '' : 'https://' + id + '.test/{first}' }));
    const st = {}; people.forEach((p, i) => list.forEach(([id, scan, s, ls]) => { st[p.id + '|' + id] = { s: s || 'unchecked', scan: scan ? { state: scan } : undefined, listings: ls ? [{}] : undefined }; }));
    const A = { state: { people, settings: {} }, data: () => ({ sources }), getSt: (p, s) => st[p + '|' + s], kindOf: s => 'listing', h: x => x, tierOf: () => 1, riskHtml: () => '', short: p => p.id, person: id => people.find(p => p.id === id), src: id => sources.find(s => s.id === id) };
    const E = { available: false, recipeFor: s => ({}), hostAccess: async () => true, gpcEnabled: async () => false, getReminder: async () => 0, recipes: { brokers: [] } };
    const ctx = vm.createContext({ window: { UnlistApp: A, UnlistEngine: E, UnlistMatch: {}, UnlistVariants: {} }, console, setTimeout, clearTimeout, URL, document: {}, navigator: {} });
    vm.runInContext(fs.readFileSync(new URL('../js/scanui.js', import.meta.url), 'utf8'), ctx, { filename: 'js/scanui.js' });
    return { U: ctx.window.UnlistScanUI, people };
  };
  const states = [
    [['a', 'ok', 'found', 1], ['b', 'ok', 'review', 1], ['c', 'ok', 'requested', 1], ['d', 'ok', 'notfound'], ['e', 'human', 'unchecked'], ['f', 'interactive', 'unchecked'], ['g', 'error', 'unchecked'], ['h', 'paywall', 'unchecked'], ['i', 'blocked', 'unchecked'], ['j', 'covered', 'unchecked'], ['k', 'gone', 'unchecked'], ['l', null, 'unchecked']],
    [['a', 'human', 'found', 1], ['b', 'unsure', 'review', 1], ['c', 'skipped', 'unchecked'], ['d', 'gone', 'na'], ['e', null, 'unchecked'], ['f', 'ok', 'removed']],
    [['a', null, 'unchecked'], ['b', null, 'unchecked']],
  ];
  states.forEach((list, i) => { const { U, people } = mk(list), T = U.tally(people);
    const sum = U.BUCKETS.reduce((n, b) => n + T.counts[b], 0), seen = new Set(); let dup = 0; U.BUCKETS.forEach(b => T.by[b].forEach(([p, s]) => { const k = p.id + '|' + s.id; if (seen.has(k)) dup++; seen.add(k); }));
    check(`tiles add up to the total (synthetic state ${i + 1}: ${T.total} locations)`, sum === T.total && T.total === list.length * people.length && dup === 0, { sum, total: T.total, dup });
    const tsum = U.TILES.reduce((n, t) => n + T.tiles[t.k], 0), inOne = U.BUCKETS.every(b => U.TILES.filter(t => t.b.includes(b)).length === 1);
    check(`top-level tiles (found, possible, requested, removed, clean, needs you, can't be checked, not scanned) add up to the total (state ${i + 1})`, tsum === T.total && T.tileSum === T.total && inOne, { tsum, total: T.total, tiles: T.tiles });
    if (i === 0) { const nd = U.TILES.map(t => t.k).join(); check('tiles are always in the same order', nd === 'found,review,pending,removed,clean,needs,cant,notscanned', nd);
      check('"Needs you" = human check + CAPTCHA/code; "Can\'t be checked" = unreadable + rate-limited + payment card + closed + covered', T.tiles.needs === T.counts.human + T.counts.interactive && T.tiles.cant === T.counts.error + T.counts.rate + T.counts.paywall + T.counts.gone + T.counts.covered && T.counts.human > 0 && T.counts.rate > 0, T.tiles); }
    if (i === 1) check('a row with stale listings and scan=human is only in "need you"', T.counts.human === 3 && T.counts.found === 0, T.counts);
  });
}
{ // B5: the words under a row come from the same classifier as its section
  const vm = require('node:vm'), fs = require('node:fs');
  const A = { state: { people: [], settings: {} }, data: () => ({ sources: [] }), getSt: () => ({}), kindOf: () => 'listing', h: x => x, tierOf: () => 1, riskHtml: () => '', short: p => p, person: () => null, src: () => null };
  const E = { available: false, recipeFor: () => ({}), hostAccess: async () => true, gpcEnabled: async () => false, getReminder: async () => 0, recipes: { brokers: [] } };
  const ctx = vm.createContext({ window: { UnlistApp: A, UnlistEngine: E, UnlistMatch: {}, UnlistVariants: {} }, console, setTimeout, clearTimeout, URL, document: {}, navigator: {} });
  vm.runInContext(fs.readFileSync(new URL('../js/scanui.js', import.meta.url), 'utf8'), ctx, { filename: 'js/scanui.js' });
  const U = ctx.window.UnlistScanUI, rows = [{ s: 'unchecked' }, { s: 'notfound' }, { s: 'removed' }, { s: 'unchecked', scan: { state: 'ok', t: Date.now() } }, { s: 'notfound', scan: { state: 'ok', t: Date.now() } }, { s: 'unchecked', scan: { state: 'human' } }, { s: 'unchecked', scan: { state: 'blocked' } }, { s: 'found', listings: [{}], scan: { state: 'ok' } }];
  for (const st of rows) { const b = U.bucketOf(st), t = U.rowText(b, st); if (b === 'notscanned') check('a row in "not scanned yet" says so (' + JSON.stringify(st) + ')', t === 'not scanned yet', t); else if (b === 'clean') check('a clean row says it was scanned and not found', /^scanned and not found/.test(t), t); else check('a "' + b + '" row never says "scanned and not found"', !/scanned and not found/.test(t), t); }
  check('stale s=notfound without any scan is "not scanned yet", not clean', U.bucketOf({ s: 'notfound' }) === 'notscanned' && U.rowText('notscanned', { s: 'notfound' }) === 'not scanned yet', {});
}
console.log(bad ? `\n${bad} FAILED` : '\nALL PASSED'); process.exit(bad ? 1 : 0);
