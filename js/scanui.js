/* Unlist – Scan screen, listing cards and automatic removal flow (extension mode). MIT. */
(function () {
  'use strict';
  const A = window.UnlistApp, E = window.UnlistEngine, M = window.UnlistMatch, V = window.UnlistVariants;
  const h = A.h;
  const S = { running: false, handle: null, deep: false, rows: {}, total: 0, done: 0, job: null, gpc: false, access: true, reminder: 0, lastRender: 0 };
  const key = (p, s) => p + '|' + s;
  const ago = t => { const d = Math.floor((Date.now() - t) / 864e5); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago'; };

  if (E.available) { E.hostAccess().then(v => { S.access = v; }); E.gpcEnabled().then(v => { S.gpc = v; }); E.getReminder().then(v => { S.reminder = v; }); }

  /* ---------- what can be scanned ---------- */
  function jobsFor(people) {
    const jobs = [];
    for (const person of people) for (const source of A.data().sources) {
      if (A.kindOf(source) !== 'listing') continue;
      if (!V.hasName(person)) { // phone or address only: reverse-lookup pages through the text scan; name-based sites are skipped with a reason
        const c = A.ctxFor(person), pu = (person.phones || [])[0] && A.fillUrl(source.searchUrlPhone, c), au = (person.addresses || []).some(a => a.street) && A.fillUrl(source.searchUrlAddress, c);
        if (pu) jobs.push({ person, source, genericUrl: pu, mode: 'phone' });
        else if (au) jobs.push({ person, source, genericUrl: au, mode: 'address' });
        else if (E.recipeFor(source)) jobs.push({ person, source });
        else if (source.searchUrl && /\{\w+\}/.test(source.searchUrl)) jobs.push({ person, source, skipName: true });
        continue;
      }
      if (E.recipeFor(source)) jobs.push({ person, source });
      else if (source.searchUrl && /\{\w+\}/.test(source.searchUrl)) { const u = A.fillUrl(source.searchUrl, A.ctxFor(person)); if (u) jobs.push({ person, source, genericUrl: u }); }
    }
    // Company opt-outs first (their results decide how sister sites are removed), then the sites that show the most for free.
    const par = j => { const r = E.recipeFor(j.source); return r && !r.parent ? 0 : 1; };
    return jobs.sort((a, b) => par(a) - par(b) || A.tierOf(a.source) - A.tierOf(b.source));
  }
  const slim = p => ({ name: p.name, age: p.age || null, addresses: (p.addresses || []).slice(0, 8), profileUrl: p.profileUrl || null, identifier: p.identifier || null, extras: p.extras, deceased: !!p.deceased });

  function applyResult(job, res) {
    const { person, source } = job, prev = A.getSt(person.id, source.id);
    if (job.extra) { // a deep scan continuing after a quick one only adds: what the quick scan found or cleared stays, whatever the extra searches say
      if (res.state !== 'ok' || !(res.profiles || []).length) return;
      const have = new Set(res.profiles.map(p => String(p.identifier || p.profileUrl || [p.name, p.age].join('|'))));
      res = Object.assign({}, res, { profiles: res.profiles.concat((prev.listings || []).filter(l => !have.has(l.id) && !l.generic && l.extracted).map(l => Object.assign({}, l.extracted, { query: l.query, searchUrl: l.searchUrl, phoneNumbers: l.phones, relatives: l.relatives }))) });
    }
    if (res.state === 'gone') { // the site no longer operates: mark "not applicable" unless there is a listing or request to keep track of
      const mark = ['unchecked', 'notfound', 'na'].includes(prev.s) && (prev.s !== 'na' || prev.goneAuto);
      A.setSt(person.id, source.id, Object.assign({ scan: { state: 'gone', detail: res.detail || '', t: Date.now(), diag: res.diag } }, mark ? { s: 'na', goneAuto: true } : {}), true); return;
    }
    if (res.state === 'blocked') { // a site that refused twice in a row: say so plainly and point to its own form. The first pass of a scan stores "blocked" before the retry decides, so the count from before this scan is carried over.
      const was = prev.scan && prev.scan.state === 'blocked' ? (prev.scan.streak || (prev.scan.cooldownUntil ? 1 : 0)) : 0;
      res.carry = res.retry && prev.scan && prev.scan.carry !== undefined ? prev.scan.carry : was;
      if (res.cooldownUntil) { res.streak = res.carry + 1; if (res.streak >= 2 && !/not responding right now/.test(res.detail || '') && res.detail !== E.BLOCKED) res.detail = `${source.name} refused the request – use its opt-out form by hand`; }
    }
    if (res.state !== 'ok' && !(res.state === 'unsure' && res.profiles && res.profiles.length)) { A.setSt(person.id, source.id, Object.assign({ scan: { state: res.state, detail: res.detail || '', tech: res.tech, t: Date.now(), diag: res.diag, cooldownUntil: res.cooldownUntil, streak: res.streak, carry: res.carry, covers: res.covers } }, prev.goneAuto ? { s: 'unchecked', goneAuto: undefined } : {}), true); return; }
    const ps = prev.goneAuto ? 'unchecked' : prev.s; // an automatic "gone" mark does not stick once the site answers again
    const old = prev.listings || [];
    let listings = res.profiles.map(prof => {
      const ev = prof.generic ? { verdict: V.hasName(person) ? (prof.textScore >= 85 ? 'match' : 'possible') : (prof.textReasons || []).some(x => /^Phone/.test(x)) ? 'match' : 'possible', score: prof.textScore, reasons: prof.textReasons } : M.evaluate(person, A.state.people, prof);
      if (ev.verdict === 'no') return null;
      const id = String(prof.identifier || prof.profileUrl || [prof.name, prof.age].join('|'));
      const o = old.find(l => l.id === id) || {};
      return { id, name: prof.name, age: prof.age || '', addresses: (prof.addresses || []).slice(0, 5), relatives: (prof.relatives || []).slice(0, 6), phones: (prof.phoneNumbers || []).slice(0, 3),
        idKind: prof.idKind || (prof.generic ? 'name-age' : prof.identifier && prof.identifier !== prof.profileUrl ? 'identifier' : prof.profileUrl ? 'profileUrl' : 'name-age'),
        url: prof.profileUrl || prof.searchUrl, searchUrl: prof.searchUrl || undefined, deceased: !!prof.deceased, captchaForRemoval: !!res.captchaForRemoval, verdict: ev.verdict, score: ev.score, reasons: ev.reasons, generic: !!prof.generic, extracted: prof.generic ? null : slim(prof), query: prof.query || null,
        seen: Date.now(), confirmed: o.confirmed, dismissed: o.dismissed, requestedAt: o.requestedAt, awaitingEmail: o.awaitingEmail, emailLink: o.emailLink, emailMore: o.emailMore, unconfirmed: o.unconfirmed, dryRun: o.dryRun, runVerdict: o.runVerdict };
    }).filter(Boolean);
    M.demoteWeak(listings = M.dedupeListings(listings)); listings = M.capNameOnly(listings.sort((a, b) => b.score - a.score), 3).slice(0, 12);
    const active = listings.filter(l => !l.dismissed && (l.verdict === 'match' || l.confirmed));
    const poss = listings.filter(l => !l.dismissed && l.verdict === 'possible' && !l.confirmed);
    let s;
    if (active.length) s = active.every(l => l.requestedAt) ? 'requested' : 'found';
    else if (poss.length) s = 'review';
    else if (res.lowConfidence) s = ps;
    else s = ['requested', 'removed'].includes(ps) || (ps === 'found' && prev.req) ? 'removed' : ps === 'na' ? 'na' : 'notfound';
    A.setSt(person.id, source.id, { s, listings, url: active[0] ? active[0].url : prev.url, reappeared: ['removed', 'notfound'].includes(ps) && s === 'found', goneAuto: undefined,
      scan: { state: res.state === 'unsure' || (res.lowConfidence && !listings.length) ? 'unsure' : 'ok', diag: res.diag, captchaForRemoval: res.captchaForRemoval || undefined, t: Date.now(), detail: res.state === 'unsure' ? res.detail : res.lowConfidence && !listings.length ? res.detail || 'Unlist could not tell from the page – check this one by hand' : '' } });
  }
  /** What a search-engine result says about this person: the name is required; 'match' needs the name plus another piece of evidence. */
  function indexEval(person, r) {
    if (!V.hasName(person)) { // no name: a phone hit is a match, a street-only hit is possible
      const m = V.matchText(person, r.title + ' ' + r.snippet), ph = m.reasons.some(x => /^Phone/.test(x)), sh = m.reasons.some(x => /^Street/.test(x));
      return ph || sh ? { verdict: ph ? 'match' : 'possible', score: Math.min(100, m.score + (ph ? 40 : 0)), reasons: [ph ? 'Phone number matches' : 'Street address matches'] } : null;
    }
    const m = V.matchText(person, r.title + ' ' + r.snippet), nm = m.reasons.find(x => /^Name /.test(x));
    const pct = nm ? +((nm.match(/\((\d+)%\)/) || [])[1] || 0) : 0;
    if (pct < 85) return null;
    const reasons = [pct >= 99 ? 'Same name' : 'Name matches your spelling'];
    m.reasons.forEach(x => { let c; if ((c = x.match(/^City matches (.+)/))) reasons.push('Lived in ' + c[1]); else if (/^Street/.test(x)) reasons.push('Street address matches'); else if (/^Phone/.test(x)) reasons.push('Phone number matches'); else if (/^ZIP/.test(x)) reasons.push('ZIP matches ' + x.slice(12)); });
    const am = person.birthYear && (r.title + ' ' + r.snippet).match(/\b(?:aged?\s*:?\s*(\d{2})|(\d{2})\s*(?:years? old|yrs))\b/i), age = am ? +(am[1] || am[2]) : 0;
    if (age && Math.abs(age - (new Date().getFullYear() - person.birthYear)) <= 1) reasons.push(`Age ${age} matches`);
    return { verdict: pct >= 95 && reasons.length > 1 ? 'match' : 'possible', score: Math.min(100, m.score + (reasons.some(x => /^Age/.test(x)) ? 20 : 0)), reasons };
  }
  /** A search-engine result can ADD listings and set found/review. An empty one never sets notfound/removed and never clears what a direct scan found. */
  function applyIndex(job, res) {
    const { person, source } = job, prev = A.getSt(person.id, source.id);
    if (res.state !== 'index-ok') { A.setSt(person.id, source.id, { index: { state: 'index-unchecked', detail: res.detail || 'Not checked', t: Date.now() } }, true); return; }
    const old = prev.listings || [], fresh = [];
    for (const r of res.results || []) {
      const ev = indexEval(person, r); if (!ev || fresh.some(f => f.id === r.url)) continue;
      fresh.push({ id: r.url, name: r.title, age: '', addresses: [], relatives: [], phones: [], url: r.url, verdict: ev.verdict, score: ev.score, reasons: ev.reasons, generic: true, via: 'index', extracted: null, query: null, seen: Date.now() });
    }
    if (!fresh.length) { A.setSt(person.id, source.id, { index: { state: 'index-none', detail: `Nothing indexed on ${res.engine || 'the search engine'} for this name – the site itself was not read`, t: Date.now() } }, true); return; }
    const listings = old.map(o => { const f = fresh.find(x => x.id === o.id); return f ? Object.assign({}, o, { seen: f.seen }) : o; });
    fresh.forEach(f => { if (!old.some(o => o.id === f.id)) listings.push(f); });
    listings.sort((a, b) => b.score - a.score); listings.splice(12);
    const active = listings.filter(l => !l.dismissed && (l.verdict === 'match' || l.confirmed)), poss = listings.filter(l => !l.dismissed && l.verdict === 'possible' && !l.confirmed);
    const s = active.length ? (active.every(l => l.requestedAt) ? 'requested' : 'found') : poss.length ? 'review' : prev.s;
    A.setSt(person.id, source.id, { s, listings, url: active[0] ? active[0].url : prev.url, reappeared: ['removed', 'notfound'].includes(prev.s) && s === 'found',
      index: { state: 'index-found', detail: `${fresh.length} result${fresh.length === 1 ? '' : 's'} on ${res.engine || 'the search engine'}`, t: Date.now() } });
  }
  function recompute(pid, sid) {
    const st = A.getSt(pid, sid), ls = st.listings || [];
    const active = ls.filter(l => !l.dismissed && (l.verdict === 'match' || l.confirmed)), poss = ls.filter(l => !l.dismissed && l.verdict === 'possible' && !l.confirmed);
    const s = active.length ? (active.every(l => l.requestedAt) ? 'requested' : 'found') : poss.length ? 'review' : (st.req ? 'requested' : st.scan && st.scan.state === 'ok' ? 'notfound' : 'unchecked'); // dismissing search-engine hits must not turn a site that was never read into "clean"
    A.setSt(pid, sid, { s, listings: ls });
  }
  function refresh(force) {
    const now = Date.now();
    if (!force && now - S.lastRender < 500) { clearTimeout(S.timer); S.timer = setTimeout(() => refresh(true), 520); return; }
    S.lastRender = now; A.render(true);
  }

  /* ---------- scanning ---------- */
  
  /** Sites Unlist cannot read itself (no recipe and no search URL), or whose direct scan hit a check or failed. */
  function indexJobs(people, direct) {
    const jobs = [], direct0 = new Set(jobsFor(people).map(j => key(j.person.id, j.source.id)));
    for (const person of people) for (const source of A.data().sources) {
      if (A.kindOf(source) !== 'listing' || !source.domain || source.status === 'gone') continue;
      const st = A.getSt(person.id, source.id), k = key(person.id, source.id);
      if (st.scan && st.scan.state === 'gone') continue;
      if (!V.hasName(person)) { if ((person.phones || [])[0] || (person.addresses || []).some(a => a.street)) jobs.push({ person, source }); } // every reverse-lookup site is worth a search for a phone or address
      else if (!direct0.has(k) || ['human', 'blocked', 'error'].includes(direct[k])) jobs.push({ person, source });
    }
    return jobs.sort((a, b) => A.tierOf(a.source) - A.tierOf(b.source));
  }
  /** Search-engine results from an older version or run are not evidence about this scan: clear "nothing indexed" and "not checked" before any new run. */
  function clearStaleIndex() {
    for (const p of A.state.people) for (const s of A.data().sources) { const st = A.getSt(p.id, s.id); if (st.index && st.index.state !== 'index-found') A.setSt(p.id, s.id, { index: undefined }, true); }
    A.state.settings.indexLog = [];
  }
  /** The searches a deep scan adds after a quick one: only sites the quick scan read properly, only spellings and cities it did not try. */
  const extraJobs = people => jobsFor(people).filter(j => { const sc = A.getSt(j.person.id, j.source.id).scan; return sc && sc.state === 'ok' && E.extraSearches(j.person, j.source) > 0; }).map(j => Object.assign({ extra: true }, j));
  function doneCard(people, T) {
    if (!S.quickDone || S.running) return '';
    const deep = S.quickDone === 'deep', n = deep ? 0 : extraJobs(people).length;
    return `<section class="card donecard" id="scan-done" role="status"><div class="doneicon" aria-hidden="true">✓</div>
      <div class="donetext"><h2>${deep ? 'Deep scan complete' : 'Quick scan complete'}</h2>
        <p>${deep ? 'Unlist tried the other spellings and past cities too. New listings were added to your results.' : n ? `Your results are ready. A deep scan can also try other spellings and past cities on ${n} site${n === 1 ? '' : 's'}. It skips every search the quick scan already did.` : 'Your results are ready. There are no other spellings or past cities to try, so a deep scan would add nothing.'}</p></div>
      <div class="doneacts"><button class="btn primary big" data-act="scan-results">See results</button>${n ? `<button class="btn big" data-act="scan-deeper">Continue with Deep Scan</button>` : ''}</div></section>`;
  }
  async function start(people, only, extra) {
    if (!extra) clearStaleIndex();
    S.quickDone = false; if (extra) S.deep = true;
    const now = Date.now(), all = extra ? extraJobs(people) : jobsFor(people), cool = all.filter(j => { const sc = A.getSt(j.person.id, j.source.id).scan; return sc && sc.cooldownUntil > now; });
    const jobs = all.filter(j => !cool.includes(j) && (!only || only.has(key(j.person.id, j.source.id)))); S.cooling = only ? 0 : cool.length;
    if (S.running || !jobs.length) return;
    S.running = true; S.stopped = false; S.idx = null; S.rows = {}; S.live = {}; S.t0 = Date.now(); S.total = jobs.length; S.done = 0; A.state.settings.lastScanStart = Date.now(); A.state.settings.lastScanEnd = null; A.state.settings.lastScanLoads = null;
    jobs.forEach(j => { S.rows[key(j.person.id, j.source.id)] = 'queued'; });
    refresh(true);
    const sh = S.handle = await E.scanAll(jobs, { deep: S.deep, extraOnly: !!extra }, (job, res) => {
      const k = key(job.person.id, job.source.id);
      if (res.state === 'running') S.rows[k] = 'running'; else { delete S.rows[k]; if (!res.retry) S.done++; applyResult(job, res); }
      refresh();
    });
    await sh.done;
    A.state.settings.lastScanEnd = Date.now(); A.state.settings.lastScanLoads = sh.stats ? sh.stats().loads : null;
    S.running = false; S.handle = null; S.rows = {};
    A.state.settings.lastScan = Date.now(); A.state.settings.lastScanDeep = S.deep; A.save();
    if (!only && !S.stopped) S.quickDone = extra ? 'deep' : S.deep ? false : 'quick';
    refresh(true);
  }
  /** The optional search-engine check. It is never part of the scan: engines refuse automated tabs, so this opens a visible tab you can use to pass a check. */
  async function checkEngines() {
    if (S.running || S.idx) return;
    clearStaleIndex();
    const people = A.state.people, direct = {};
    for (const p of people) for (const s of A.data().sources) { const sc = A.getSt(p.id, s.id).scan; if (sc) direct[key(p.id, s.id)] = sc.state; }
    const jobs = indexJobs(people, direct); S.idxMsg = '';
    if (!jobs.length) { S.idxMsg = 'Nothing to check.'; refresh(true); return; }
    S.idx = { total: jobs.length, done: 0 }; refresh(true);
    const h = S.handle = await E.indexInteractiveRun(jobs, { deep: S.deep }, (job, res) => { if (res.state === 'running') return; S.idx.done++; applyIndex(job, res); refresh(); });
    await h.done;
    A.state.settings.indexLog = (h.log || []).slice(0, 300); // one compact diagnostic per query: engine, outcome, counts, scrubbed short page text. No query text, no names
    S.idxMsg = h.stopped ? 'Stopped: ' + h.stopped.detail : 'Finished. Search results are evidence of a listing, not proof, and nothing indexed does not mean a site is clean.';
    S.idx = null; S.handle = null; A.save(); refresh(true);
  }
  async function retry(pid, sid, keep) {
    const person = A.person(pid), source = A.src(sid);
    const job = jobsFor([person]).find(j => j.source.id === sid);
    if (!job) return;
    S.job = { title: `Checking ${source.name} for ${A.short(person)}${S.q ? ` (${S.q.i + 1} of ${S.q.n})` : ''}`, lines: ['A tab is opening – pass the site’s check there and Unlist does the rest.'], busy: true, stop: S.q ? false : undefined }; refresh(true);
    const res = await E.scanInteractive(job, { deep: S.deep, keep: !!keep, log: l => { S.job.lines.push(l); refresh(); } });
    applyResult(job, res);
    S.job.busy = false; S.job.lines.push(res.state === 'ok' ? 'Done.' : 'Still could not read it: ' + (res.detail || res.state) + '. Use the manual steps for this site.');
    refresh(true);
    return res;
  }
  /** "Open the first one", "Start": run Open-and-retry on a list of sites, one after another. A closed tab or "Stop after this one" ends the run. */
  async function runQueue(items) {
    if (S.q || S.running || (S.job && S.job.busy) || !items.length) return;
    S.q = { n: items.length, i: 0, stop: false };
    for (const [pid, sid] of items) {
      if (S.q.stop) break;
      const r = await retry(pid, sid); S.q.i++;
      if (r && r.state === 'cancelled') break;
    }
    const n = S.q.i, stopped = S.q.stop; S.q = null;
    if (S.job) { S.job.stop = undefined; S.job.title = stopped ? `Stopped after ${n} of ${items.length}` : `Finished ${n} of ${items.length}`; }
    refresh(true);
  }
  const queueFor = (kind, pid) => { // 'needs' = human checks first, then the sites that want a code or puzzle (sister sites are covered by the first one)
    const people = pid ? [A.person(pid)].filter(Boolean) : A.state.people, T = tally(people), keys = new Set(T.by.interactive.map(x => x[0].id + '|' + x[1].id));
    const human = T.by.human.map(x => [x[0].id, x[1].id]), inter = T.by.interactive.filter(x => !(x[1].coveredBy && keys.has(x[0].id + '|' + x[1].coveredBy))).sort((a, b) => A.tierOf(a[1]) - A.tierOf(b[1])).map(x => [x[0].id, x[1].id]);
    return kind === 'human' ? human : kind === 'interactive' ? inter : human.concat(inter);
  };

  async function retryIndex(pid, sid) {
    const person = A.person(pid), source = A.src(sid), job = { person, source };
    S.job = { title: `Asking search engines about ${source.name} for ${A.short(person)}`, lines: ['A tab is opening – pass the search engine’s check there if it shows one.'], busy: true }; refresh(true);
    const res = await E.indexInteractive(job, { deep: S.deep, log: l => { S.job.lines.push(l); refresh(); } });
    applyIndex(job, res);
    S.job.busy = false; S.job.lines.push(res.state === 'index-ok' ? 'Done.' : 'Still not checked: ' + (res.detail || 'unreadable') + '. Use the manual steps for this site.'); refresh(true);
  }

  /* ---------- removal ---------- */
  const valuesFor = (person, listing) => {
    const c = A.ctxFor(person);
    return { firstName: person.first, lastName: person.last, middleName: person.middle || '', fullName: [person.first, person.last].filter(Boolean).join(' '), email: c.email, phone: c.phone, street: c.street, city: c.city, state: c.state, zip: c.zip,
      profileUrl: listing && listing.url || '', birthYear: person.birthYear || '', birthMonth: person.birthMonth || '', birthDay: person.birthDay || '', age: person.birthYear ? new Date().getFullYear() - person.birthYear : '' };
  };
  const SET = () => A.state.settings;
  const testMode = () => !!SET().testMode;
  const gateOk = () => !!SET().removalVerified;
  const GATE_TIP = 'Test one removal first: press “Test first – nothing is sent” on a listing, look at the form in the tab, and answer “Looks right”. Then this button works.';
  function markRequested(person, source, listing, res) {
    const st = A.getSt(person.id, source.id), ls = st.listings || [], wait = res.state === 'awaiting-email';
    ls.forEach(l => { if (!listing || l.id === listing.id) { l.requestedAt = Date.now(); l.awaitingEmail = wait; l.emailMore = wait ? !!res.more : undefined; l.emailLink = undefined; l.unconfirmed = !!res.unconfirmed || undefined; } });
    A.setSt(person.id, source.id, { listings: ls, req: { t: Date.now(), via: res.via || 'manual', awaitingEmail: wait, unconfirmed: !!res.unconfirmed || undefined } });
    recompute(person.id, source.id);
    // one opt-out at the parent company also covers its sister sites
    const used = E.optOutRecipe(source);
    if (used && res.via) for (const other of A.data().sources) {
      if (other.id === source.id || E.optOutRecipe(other) !== used) continue;
      const os = A.getSt(person.id, other.id);
      if (os.s !== 'found') continue;
      (os.listings || []).forEach(l => { if (!l.dismissed && (l.verdict === 'match' || l.confirmed)) { l.requestedAt = Date.now(); l.awaitingEmail = wait; l.emailMore = wait ? !!res.more : undefined; l.unconfirmed = !!res.unconfirmed || undefined; } });
      A.setSt(person.id, other.id, { listings: os.listings, req: { t: Date.now(), via: res.via, covered: true, awaitingEmail: wait, unconfirmed: !!res.unconfirmed || undefined } });
      recompute(person.id, other.id);
    }
    if (E.available && E.setVerifyReminders) E.setVerifyReminders();
  }
  /** For a sister site whose removal goes through the parent's form: the parent's own listing for this person (confirmed first, else the one clear best match). */
  function parentFor(person, source) {
    const used = E.optOutRecipe(source), ps = A.data().sources.find(x => E.recipeFor(x) === used) || null, name = ps ? ps.name : used.name;
    const st = ps ? A.getSt(person.id, ps.id) : null, cands = st ? (st.listings || []).filter(l => !l.dismissed && (l.verdict === 'match' || l.confirmed)) : [];
    const sure = cands.filter(l => l.confirmed), pool = sure.length ? sure : cands, top = pool.slice().sort((x, y) => (y.score || 0) - (x.score || 0));
    const pick = pool.length === 1 ? pool[0] : pool.length > 1 && (top[0].score || 0) > (top[1].score || 0) ? top[0] : null;
    return { source: ps, name, listing: pick, many: pool.length > 1 && !pick };
  }
  /** direct = the first request did not work: use this site's own form rather than its parent company's. o.dry = a test run: nothing is sent. */
  const busyMsg = () => { if (S.job && S.job.busy) { A.toast('Unlist is still working on something else. Wait for it to finish, then press this again.'); return true; } return false; };
  let RUN_N = 0;
  const slimPlan = pl => !pl ? null : { fields: (pl.fields || []).slice(0, 40), ticks: (pl.ticks || []).slice(0, 20), chosen: pl.chosen || [], selected: pl.selected || null, control: pl.control || null, form: pl.form ? { action: pl.form.action, method: pl.form.method, fields: (pl.form.fields || []).slice(0, 40) } : null, email: pl.email || '', listingUrl: pl.listingUrl || '', listingName: pl.listingName || '' };
  /** Every run, test or real, keeps its step log for the row ("What happened") and the report. The last six per site are kept. */
  function saveRun(pid, sid, listing, res) {
    const st = A.getSt(pid, sid), id = 'r' + Date.now().toString(36) + (++RUN_N);
    const run = { id, lid: listing && listing.id, at: Date.now(), dry: !!res.dry, state: res.state, detail: res.detail || '', why: res.why, evidence: res.evidence, unconfirmed: !!res.unconfirmed || undefined, finalPressed: !!res.finalPressed, via: res.via || '', steps: (res.steps || []).slice(0, 60), formDiag: Array.isArray(res.formDiag) ? res.formDiag : Array.isArray(res.diag) ? res.diag : undefined, plan: slimPlan(res.plan), ms: res.ms };
    A.setSt(pid, sid, { runs: [...(st.runs || []), run].slice(-6) }, true); return id;
  }
  function askConfirm(person, source, listing, parentListing, plan) {
    return new Promise(resolve => { S.confirm = { pid: person.id, sid: source.id, lid: listing && listing.id, plan, resolve }; refresh(true); setTimeout(() => { const el = document.getElementById('send-confirm'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' }); }, 50); });
  }
  const confirmedSite = recipe => !!(SET().removalConfirmed || {})[recipe.url];
  async function removeOne(pid, sid, lid, quiet, direct, o) {
    o = o || {};
    const person = A.person(pid), source = A.src(sid), st = A.getSt(pid, sid), dry = !!o.dry || testMode();
    const listing = (st.listings || []).find(l => l.id === lid) || null;
    if (!quiet) S.job = { title: `${dry ? 'Testing the removal of' : 'Removing'} ${A.short(person)} ${dry ? 'on' : 'from'} ${source.name}`, lines: [], busy: true };
    const log = l => { S.job.lines.push(l); refresh(); };
    let res; const recipe = E.optOutRecipe(source);
    const own = recipe && recipe === E.recipeFor(source);
    let parentListing = null;
    if (recipe && V.hasName(person) && E.needsParentListing(source) && !(direct && !own && source.optOutUrl)) {
      const pr = parentFor(person, source);
      if (pr.listing) parentListing = pr.listing;
      else res = { state: 'needs-parent', detail: `Remove it on ${pr.name} first`, parentName: pr.name, parentSid: pr.source && pr.source.id, many: pr.many };
    }
    if (res) log(`Remove it on ${res.parentName} first: ${source.name} is removed through ${res.parentName}’s form, which needs ${res.parentName}’s own listing – Unlist will not send ${source.name}’s address there.`);
    else if (E.ownOptOut(source)) {
      const own1 = E.ownOptOut(source);
      {
        log(`Opening ${source.name}’s own opt-out page. Unlist fills the form; you solve the puzzle and press Submit.`);
        res = await E.assist(Object.assign({}, source, { optOutUrl: own1.url, steps: own1.steps }), valuesFor(person, listing));
        res = { state: 'own-opened' }; log('Form opened. When you have submitted it and clicked the link in the site’s email, press “Completed” on its row.');
      }
    } else if (!V.hasName(person)) {
      log('This entry has no name, so opt-out forms cannot be filled in for you. Opening the page with the helper bar for guided steps…');
      res = dry ? { state: 'error', detail: 'A test needs a name' } : await E.assist(source, valuesFor(person, listing));
    } else if (listing && listing.captchaForRemoval && (listing.searchUrl || listing.url) && E.removeRows) {
      const group = (st.listings || []).filter(l => !l.dismissed && !l.requestedAt && (l.verdict === 'match' || l.confirmed) && (l.searchUrl || l.url) === (listing.searchUrl || listing.url));
      let go = true;
      if (!dry && !confirmedSite({ url: 'rows:' + source.id })) { go = await askConfirm(person, source, listing, null, { rows: true, site: source.name, listingName: listing.name, listingUrl: listing.searchUrl || listing.url, fields: [], blockers: [] }); if (go) { SET().removalConfirmed = Object.assign({}, SET().removalConfirmed, { ['rows:' + source.id]: true }); A.save(); } }
      if (!go) res = { state: 'cancelled', detail: 'You cancelled – nothing was sent' };
      else {
        log(dry ? `Opening ${source.name}’s results page to test (nothing is pressed)…` : `Opening ${source.name}’s results page. Tick “I’m not a robot” next to the outlined record in that tab – Unlist presses the remove button for you.`);
        res = await E.removeRows(person, source, group.some(l => l.id === listing.id) ? group : [listing], log, { dry, listing });
        (res.doneIds || []).forEach(id => { const l = (A.getSt(pid, sid).listings || []).find(x => x.id === id); if (l && l.id !== listing.id) markRequested(person, source, l, res); });
      }
    } else if (direct && !own && source.optOutUrl) {
      log(`Opening ${source.name}’s own removal page with Unlist’s helper bar…`);
      res = dry ? { state: 'error', detail: 'A test is only possible with the automatic form' } : await E.assist(source, valuesFor(person, listing));
    } else if (recipe) {
      const plan = E.planFor(person, source, listing, { parentListing });
      if (plan && plan.blockers.length) { res = { state: 'blocked', detail: plan.blockers[0].text, blockers: plan.blockers }; log('Not started: ' + plan.blockers.map(b => b.text).join('; ') + '.'); A.toast('Not started: ' + plan.blockers[0].text + '.'); }
      else {
        let go = true;
        if (!dry && !confirmedSite(recipe)) { go = await askConfirm(person, source, listing, parentListing, plan); if (go) { SET().removalConfirmed = Object.assign({}, SET().removalConfirmed, { [recipe.url]: true }); A.save(); } }
        if (!go) res = { state: 'cancelled', detail: 'You cancelled – nothing was sent' };
        else {
          log(`${dry ? 'Testing' : 'Opening'} ${recipe.name}’s opt-out form in a new tab${dry ? ' – nothing will be sent' : ''}…`);
          res = await E.optOut(person, source, listing, log, { dry, parentListing });
          if (!dry && (res.state === 'human' || res.state === 'error') && !res.finalPressed) {
            log(`Automatic steps stopped: ${res.detail}. Switching to guided mode in the same tab.`);
            const ran = res; res = res.tabId != null && source.optOutUrl ? await E.assist(source, valuesFor(person, listing), res.tabId) : { state: 'error', detail: res.detail };
            res.steps = ran.steps; res.plan = ran.plan; res.formDiag = ran.formDiag || ran.diag; res.via = res.via || ran.via; res.guided = true;
          }
        }
      }
    } else {
      log('No automatic opt-out for this site – opening its opt-out page with Unlist’s helper bar.');
      res = dry ? { state: 'error', detail: 'This site has no automatic form to test' } : await E.assist(source, valuesFor(person, listing));
    }
    if (res.steps && res.state !== 'cancelled') res.runId = saveRun(pid, sid, listing, Object.assign({ dry }, res));
    if (res.state === 'dry' || (dry && res.steps)) { // a test never changes the status of the listing
      const ls = A.getSt(pid, sid).listings || [], l = ls.find(x => x.id === lid);
      if (l) { l.dryRun = { at: Date.now(), runId: res.runId, why: res.why, status: res.state === 'dry' ? 'finished' : 'failed', problem: res.state === 'dry' ? undefined : true, steps: (res.steps || []).length, fields: ((res.plan && res.plan.fields) || []).length, note: res.state === 'dry' ? '' : res.detail || '' }; A.setSt(pid, sid, { listings: ls }, true); }
      log(res.state === 'dry' ? '✓ Test finished – nothing was sent. Look at the form in the tab and answer “Looks right” or “Something is wrong”.' : '✗ The test stopped: ' + (res.detail || res.state) + ' – nothing was sent.');
    } else if (res.state === 'needs-parent' || res.state === 'own-opened') {
      /* explained above */
    } else if (['requested', 'confirmed', 'awaiting-email'].includes(res.state)) {
      markRequested(person, source, listing, res);
      log(res.state === 'awaiting-email' ? `✓ Request sent. ${source.name} is emailing a confirmation link – open that email and click the link (Unlist never reads your mail).`
        : res.unconfirmed ? '✓ ' + res.detail : res.state === 'confirmed' ? '✓ Request sent and confirmed by the site.' : '✓ Request sent – the site showed its confirmation.');
    } else log(res.state === 'cancelled' ? 'Stopped – nothing was recorded.' : '✗ Could not finish: ' + (res.detail || res.state));
    if (!(res.state === 'dry' || (dry && res.steps) || res.state === 'own-opened')) A.setSt(pid, sid, { lastRemoval: { state: res.state, detail: res.detail || '', via: res.via || '', direct: !!direct, t: Date.now(), parentName: res.parentName, parentSid: res.parentSid, many: res.many, blocked: res.blockers ? true : undefined } }, true);
    else A.save();
    if (!quiet) { S.job.busy = false; refresh(true); }
    return res;
  }
  /** After the person pasted the link from the confirmation email: open it and finish the steps that come after it. */
  async function finishAfterEmail(pid, sid, lid, link) {
    const person = A.person(pid), source = A.src(sid), st = A.getSt(pid, sid), listing = (st.listings || []).find(l => l.id === lid) || null; if (!person || !source || !listing) return;
    S.job = { title: `Finishing the removal of ${A.short(person)} on ${source.name}`, lines: ['Opening the link from the email and running the steps that come after it…'], busy: true }; refresh(true);
    const pr = E.needsParentListing(source) ? parentFor(person, source) : null;
    const res = await E.resumeAfterEmail(person, source, listing, link, l => { S.job.lines.push(l); refresh(); }, { parentListing: pr && pr.listing });
    if (res.steps) res.runId = saveRun(pid, sid, listing, res);
    if (['requested', 'confirmed'].includes(res.state)) {
      const ls = A.getSt(pid, sid).listings || [];
      ls.forEach(l => { if (l.id === lid) { l.awaitingEmail = false; l.emailLink = 'pasted'; l.unconfirmed = !!res.unconfirmed || undefined; } });
      A.setSt(pid, sid, { listings: ls, req: Object.assign({}, A.getSt(pid, sid).req, { awaitingEmail: false, unconfirmed: !!res.unconfirmed || undefined }) }, true);
      S.job.lines.push(res.unconfirmed ? '✓ ' + res.detail : '✓ Done – the site showed its confirmation.');
    } else S.job.lines.push('✗ ' + (res.detail || 'Could not finish') + ' Nothing was marked as done.');
    A.setSt(pid, sid, { lastRemoval: { state: res.state, detail: res.detail || '', via: res.via || '', t: Date.now(), resumed: true } }, true);
    S.job.busy = false; refresh(true);
  }
  function emailAct(act, d) {
    const st = A.getSt(d.pid, d.sid), ls = st.listings || [], l = ls.find(x => x.id === d.lid); if (!l) return;
    if (act === 'em-clicked') { l.emailLink = 'clicked'; if (!l.emailMore) l.awaitingEmail = false; A.setSt(d.pid, d.sid, { listings: ls }, true); A.save(); A.render(true); }
    else if (act === 'em-later') { if (E.remind) E.remind(`unlist-snooze-${d.pid}-${d.sid}`, 1); l.emailRemind = Date.now() + 864e5; A.setSt(d.pid, d.sid, { listings: ls }, true); A.save(); A.toast('OK – Unlist will remind you tomorrow to click the link in the email.'); A.render(true); }
    else if (act === 'em-resend') { l.awaitingEmail = false; l.emailLink = undefined; A.setSt(d.pid, d.sid, { listings: ls }, true); removeOne(d.pid, d.sid, d.lid, false, false, { resend: true }); }
    else if (act === 'em-paste') { const el = document.getElementById('paste-' + d.lid), v = el ? el.value.trim() : ''; if (!v) { A.toast('Paste the link from the email first.'); return; } finishAfterEmail(d.pid, d.sid, d.lid, v); }
  }
  function foundList() {
    const out = [];
    for (const p of A.state.people) for (const s of A.data().sources) {
      const st = A.getSt(p.id, s.id);
      if (st.s !== 'found') continue;
      for (const l of st.listings || []) if (!l.dismissed && !l.requestedAt && (l.verdict === 'match' || l.confirmed)) out.push({ p, s, l });
    }
    return out.sort((a, b) => A.tierOf(a.s) - A.tierOf(b.s));
  }
  /** What "Remove all" would do: listings, sites, and how many sister sites one request covers (same opt-out recipe, same person). Possible matches are never included. */
  function removalPlan() {
    const todo = foundList().filter(x => E.optOutRecipe(x.s) && V.hasName(x.p));
    const pairs = new Set(todo.map(x => x.p.id + '|' + x.s.id)), reqs = new Set(todo.map(x => x.p.id + '|' + E.optOutRecipe(x.s).url));
    return { todo, n: todo.length, m: new Set(todo.map(x => x.s.id)).size, k: pairs.size - reqs.size, requests: reqs.size };
  }
  const planText = pl => `${pl.n} listing${pl.n === 1 ? '' : 's'} on ${pl.m} site${pl.m === 1 ? '' : 's'}; ${pl.k} sister site${pl.k === 1 ? ' is' : 's are'} covered by the same request${pl.requests === 1 ? '' : 's'} (${pl.requests} request${pl.requests === 1 ? '' : 's'} in all). Possible matches are not included.`;
  async function removeAll() {
    if (!gateOk()) { A.toast(GATE_TIP); return; }
    const pl = removalPlan(), todo = pl.todo;
    S.job = { title: `${testMode() ? 'Testing the removal of' : 'Removing'} ${todo.length} listing${todo.length === 1 ? '' : 's'}`, lines: [planText(pl), 'One site at a time, with a short pause between sites of one company.'], busy: true, stop: false }; refresh(true);
    for (const x of todo) {
      if (S.job.stop) break;
      if (A.getSt(x.p.id, x.s.id).s !== 'found') continue; // already covered by a sister site's request
      await E.paceRemoval(x.s, () => S.job.stop);
      if (S.job.stop) break;
      S.job.lines.push(`— ${A.short(x.p)} · ${x.s.name}`);
      const r = await removeOne(x.p.id, x.s.id, x.l.id, true);
      E.paceDone(x.s);
      if (r.state === 'cancelled') break;
    }
    S.job.busy = false; S.job.lines.push('Finished.'); refresh(true);
  }
  /** The answer from the bar in the tab: "Looks right" opens the Remove-all button; "Something is wrong" is kept on the listing. */
  function storeVerdict(m, sender) {
    const person = A.person(m.pid), source = A.src(m.sid); if (!person || !source) return;
    const st = A.getSt(m.pid, m.sid), ls = st.listings || [], l = ls.find(x => x.id === m.lid), ok = m.v === 'ok', dry = m.kind === 'dry';
    if (ok) SET().removalVerified = { at: Date.now(), site: source.name, dry };
    if (l && dry && l.dryRun) { l.dryRun.ok = ok || undefined; l.dryRun.problem = !ok || undefined; }
    if (l && !dry) l.runVerdict = ok ? 'ok' : 'problem';
    A.setSt(m.pid, m.sid, { listings: ls }, true); A.save();
    if (sender && sender.tab && E.setStatus) E.setStatus(sender.tab.id, { mode: 'done', kind: 'done', site: source.name, pid: m.pid, sid: m.sid, lid: m.lid, text: ok ? (dry ? 'Thanks – saved on this computer. Nothing was sent. You can close this tab.' : 'Thanks – saved on this computer. You can close this tab.') : 'Saved.', buttons: ['close', 'back'] });
    refresh(true);
  }

  /* ---------- diagnostic report (no personal data) ---------- */
  const evKinds = l => { const t = (l.reasons || []).join(' | '), k = [];
    if (/^Age /m.test(t) || /(^| \| )Age /.test(t)) k.push('age'); if (/Lived in|City matches/.test(t)) k.push('city'); if (/Same state/.test(t)) k.push('state'); if (/(^| \| )Street/i.test(t)) k.push('street'); if (/zip/i.test(t)) k.push('zip');
    if (/Phone/i.test(t)) k.push('phone'); if (/relative/i.test(t)) k.push('relative'); if (/Same name/.test(t)) k.push('name-exact'); if (/Name matches/.test(t)) k.push('name-close'); return k.join('+') || 'none'; };
  const outcomeOf = st => st.scan && !['ok'].includes(st.scan.state) ? 'scan-' + st.scan.state : !st.scan && st.index && st.s === 'unchecked' ? st.index.state : st.s;
  function scrub(text) {
    const bad = new Set(), add = v => { v = String(v || '').trim(); if (v.length >= 3) bad.add(v); };
    for (const p of A.state.people) {
      [p.first, p.middle, p.last].forEach(add); (p.otherNames || []).forEach(add); (p.emails || []).forEach(add);
      (p.addresses || []).forEach(a => { add(a.street); add(a.city); add(a.zip); });
      try { for (const v of V.personNameVariants(p)) { add(v.first); add(v.last); add(v.full); } } catch (e) {} // spellings like “Mc Allister” too
    }
    const esc = v => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const v of [...bad].sort((a, b) => b.length - a.length)) text = text.replace(new RegExp('(?<![A-Za-z0-9])' + esc(v) + '(?![A-Za-z0-9])', 'gi'), '[redacted]'); // whole words only: a nickname inside "nationalpublicdata" stays
    for (const v of [...bad]) if (v.length >= 5 && /^[A-Za-z]+$/.test(v)) text = text.replace(new RegExp(esc(v[0].toUpperCase() + v.slice(1).toLowerCase()), 'g'), '[redacted]'); // a capitalised name glued to the word before or after it ("ProfileNathan", "Austinnot")
    for (const p of A.state.people) (p.phones || []).forEach(ph => { const d = String(ph).replace(/\D/g, ''); if (d.length >= 7) text = text.split(d).join('[redacted]'); });
    return text.replace(/\d{7,}/g, '[redacted]');
  }
  function reportText(sw) {
    let ver = ''; try { ver = chrome.runtime.getManifest().version; } catch (e) {}
    const R = window.UNLIST_RECIPES || {}, src = R.source || {}, D = A.data(), people = A.state.people, set = A.state.settings || {};
    const rows = [], sum = {}, idx = {}, unchk = {};
    people.forEach((p, i) => D.sources.forEach(s => {
      const st = A.getSt(p.id, s.id);
      if (!(st.scan || st.listings || st.req || st.lastRemoval || st.index || st.runs)) return;
      const out = outcomeOf(st), ls = st.listings || [], n = f => ls.filter(f).length, rec = E.recipeFor(s), oo = E.optOutRecipe(s);
      sum[out] = (sum[out] || 0) + 1; if (st.index) idx[st.index.state] = (idx[st.index.state] || 0) + 1;
      if (out === 'index-unchecked' && !st.scan && !ls.length) { (unchk[i] = unchk[i] || []).push(s.domain || s.id); return; } // one line per person instead of one row per site
      const lines = [`P${i + 1} | ${s.domain || ''} | ${s.id} | outcome=${out} | recipe=${rec ? 'yes' : 'no'} | autoOptOut=${oo ? 'yes' : 'no'} | tier=${A.tierOf(s)} | s=${st.s}${st.scan && st.scan.captchaForRemoval ? ' | captchaForRemoval=yes' : ''}`
        + ` | scan=${st.scan ? st.scan.state + (st.scan.detail ? ' (' + st.scan.detail + ')' : '') : 'none'}`
        + (st.scan && st.scan.tech ? ` | tech="${String(st.scan.tech).replace(/"/g, "'").slice(0, 160)}"` : '') + (st.scan && st.scan.diag && st.scan.diag.unavailable ? ` | diag: unavailable (${String(st.scan.diag.unavailable).replace(/"/g, "'")})` : st.scan && st.scan.diag ? ` | diag: titleLen=${st.scan.diag.titleLen} textLen=${st.scan.diag.textLen} forms=${st.scan.diag.forms} inputs=${st.scan.diag.inputs} frame=${st.scan.diag.frame} h1="${st.scan.diag.h1}"${st.scan.diag.why ? ` why="${String(st.scan.diag.why).replace(/"/g, "'")}"` : ''}${st.scan.diag.body ? ` body="${st.scan.diag.body}"` : ''}${st.scan.diag.snippet ? ` text="${String(st.scan.diag.snippet).replace(/"/g, "'")}"` : ''}` : '')
        + ` | listings: match=${n(l => l.verdict === 'match')} possible=${n(l => l.verdict === 'possible')} dismissed=${n(l => l.dismissed)} confirmed=${n(l => l.confirmed)} requested=${n(l => l.requestedAt)}`
        + (st.index ? ` | index=${st.index.state}${st.index.detail ? ' (' + st.index.detail + ')' : ''}` : '')
        + (st.req ? ` | req: via=${st.req.via || ''} covered=${!!st.req.covered} awaitingEmail=${!!st.req.awaitingEmail}` : '')
        + (st.lastRemoval ? ` | lastRemoval=${st.lastRemoval.state}${st.lastRemoval.detail ? ' (' + st.lastRemoval.detail + ')' : ''} via=${st.lastRemoval.via || ''} direct=${!!st.lastRemoval.direct}` : '')];
      ls.forEach((l, j) => lines.push(`    L${j + 1}: ${l.verdict} score=${l.score} evidence=${evKinds(l)} idKind=${l.idKind || 'n/a'} dupes=${l.dupes || 0}${l.demoted ? ' demoted' : ''}${l.via ? ' via=' + l.via : ''}`));
      const cols = lines[0].split(' | '), head = cols.slice(0, 3).join(' | ') + ' | ';
      lines[0] = head + scrub(cols.slice(3).join(' | ')); for (let q = 1; q < lines.length; q++) lines[q] = scrub(lines[q]); // site and id columns are never scrubbed
      rows.push({ out, dom: s.domain || '', text: lines.join('\n') });
    }));
    rows.sort((a, b) => a.out.localeCompare(b.out) || a.dom.localeCompare(b.dom));
    Object.keys(unchk).forEach(i => rows.push({ out: 'index-unchecked', dom: '', text: `P${+i + 1} | index-unchecked (could not read the search results page, or not asked) – ${unchk[i].length} sites: ${unchk[i].sort().join(', ')}` }));
    const ql = set.indexLog || [], qc = {}; ql.forEach(q => { const k = q.engine + ' ' + q.outcome; qc[k] = (qc[k] || 0) + 1; });
    const qlines = ql.length ? ['', `Search-engine queries (${ql.length}; no query text or names):`, ...Object.keys(qc).sort().map(k => `  ${k}: ${qc[k]}`),
      ...ql.slice(0, 60).map((q, n) => `  Q${n + 1} | ${q.engine} | outcome=${q.outcome} | blocks=${q.blocks == null ? 'n/a' : q.blocks} | onTargetDomains=${q.target == null ? 'n/a' : q.target} | sitesInQuery=${q.domains} | textLen=${q.text == null ? 'n/a' : q.text} | containers=${q.containers || 'n/a'} | li=${q.li == null ? 'n/a' : q.li} article=${q.article == null ? 'n/a' : q.article} h2=${q.h2 == null ? 'n/a' : q.h2} | zeroResultsMarker=${q.noneMarker == null ? 'n/a' : q.noneMarker}${q.pageText ? ` | text="${String(q.pageText).replace(/"/g, "'")}"` : ''}`), ...(ql.length > 60 ? [`  … ${ql.length - 60} more`] : [])].map(scrub) : [];
    const fams = {}; people.forEach(p => D.sources.forEach(s => { const sc = A.getSt(p.id, s.id).scan; if (!sc || !['blocked', 'paywall', 'human', 'covered'].includes(sc.state)) return; const f = String(E.familyOf({ source: s })).replace(/^(fam|pat|site):/, ''); (fams[f] = fams[f] || { blocked: 0, paywall: 0, human: 0, covered: 0 })[sc.state]++; }));
    const famLines = Object.keys(fams).length ? ['Per family (rows): ' + Object.keys(fams).sort().map(f => `${f} blocked=${fams[f].blocked} paywall=${fams[f].paywall} human=${fams[f].human} covered=${fams[f].covered}`).join('; ')] : [];
    const mkLines = []; people.forEach((p, i) => D.sources.forEach(s => { const m = A.getSt(p.id, s.id).manual; if (m) mkLines.push(`  P${i + 1} | ${s.domain || ''} | ${s.id} | ${new Date(m.at).toISOString()} | choice=${m.choice}${m.sub ? ' (' + m.sub + ')' : ''} | note="${scrub(String(m.note || '')).replace(/"/g, "'")}"`); }));
    const runLines = [], rk = { dry: 0, real: 0 };
    people.forEach((p, i) => D.sources.forEach(s => (A.getSt(p.id, s.id).runs || []).forEach(r => {
      rk[r.dry ? 'dry' : 'real']++; const pl = r.plan || {}, fl = pl.fields || [];
      const head = `  R${rk.dry + rk.real} | P${i + 1} | ${s.domain || ''} | ${s.id} | ${r.dry ? 'TEST (nothing sent)' : 'REAL'} | ${new Date(r.at).toISOString()} | outcome=${r.state}${r.why ? ' (' + r.why + ')' : ''}${r.detail ? ' – ' + String(r.detail).replace(/\n/g, ' ') : ''} | finalSubmitPressed=${r.finalPressed ? 'yes' : 'no'} | evidence=${r.evidence ? (r.evidence.kind || 'page') : 'none'}${r.unconfirmed ? ' | unconfirmed' : ''} | via=${r.via || ''} | ${r.ms == null ? '' : r.ms + ' ms'}`;
      const lines = [head, `     fields: ${fl.length ? fl.map(f => `${f.type}(${f.name || '?'})=${f.kind === 'made-up' ? 'MADE-UP' : f.kind}`).join(', ') : 'none'}${(pl.ticks || []).length ? ' | ticked: ' + pl.ticks.length : ''}${pl.selected ? ' | record: ' + (pl.selected.exact ? 'matched by its own address' : 'matched by name/age/place') + ' (1 of ' + pl.selected.of + ')' : ''}${pl.control ? ' | control: ' + pl.control.desc + (pl.control.action ? ' -> ' + pl.control.action : '') : ''}`];
      if (r.formDiag && r.formDiag.length) lines.push(`     formDiag: ${r.formDiag.slice(0, 30).join(' ; ')}`);
      (r.steps || []).forEach(x => lines.push(`     ${x.n} ${x.kind} | ${String(x.target || '').replace(/\n/g, ' ')} | ${x.outcome}${x.reason ? ' (' + x.reason + ')' : ''} | ${x.page || ''} | ${x.ms == null ? '' : x.ms + ' ms'}`));
      runLines.push(...lines.map(scrub));
    })));
    const runsBlock = runLines.length ? ['', `Removal runs (${rk.dry + rk.real}: ${rk.dry} test, ${rk.real} real; no personal values – fields show only whether the value came from the profile, the listing, or was MADE-UP by the recipe):`, ...runLines] : [];
    const fbLines = [];
    people.forEach((p, i) => D.sources.forEach(s => { const f = A.getSt(p.id, s.id).feedback; if (f) fbLines.push(`  P${i + 1} | ${s.domain || ''} | ${s.id} | ${new Date(f.at).toISOString()} | state=${f.state} | choice=${f.choice} | note="${scrub(String(f.note || '')).replace(/"/g, "'")}" | page=${scrub(f.url || '')} | text="${scrub(String(f.snippet || '')).replace(/"/g, "'")}"`); }));
    const out = ['Unlist scan report', `Extension version: ${ver || 'n/a'}`, `Service worker version: ${sw || 'n/a'}${ver && sw && ver !== sw ? ' – DIFFERENT: reload the extension on chrome://extensions' : ''}`, `Site list version: ${D.version || 'n/a'}`, `Recipes: commit ${src.commit || src.sha || 'n/a'}, imported ${src.imported || src.date || 'n/a'}${src.note ? ' (' + src.note + ')' : ''}`,
      `Browser: ${navigator.userAgent}`, `Date: ${new Date().toISOString()}`, `People: ${people.length}`, `Last full scan: ${set.lastScan ? new Date(set.lastScan).toISOString() : 'never'}`,
      `Scan started: ${set.lastScanStart ? new Date(set.lastScanStart).toISOString() : 'n/a'} | ended: ${set.lastScanEnd ? new Date(set.lastScanEnd).toISOString() : 'n/a'} | duration: ${set.lastScanStart && set.lastScanEnd ? Math.floor((set.lastScanEnd - set.lastScanStart) / 60000) + ' min ' + Math.round(((set.lastScanEnd - set.lastScanStart) % 60000) / 1000) + ' s' : 'n/a'} | page loads: ${set.lastScanLoads == null ? 'n/a' : set.lastScanLoads}`,
      ...famLines,
      `Removal test mode: ${set.testMode ? 'ON' : 'off'} | Remove-all gate: ${set.removalVerified ? 'open since ' + new Date(set.removalVerified.at).toISOString() + ' (after a ' + (set.removalVerified.dry ? 'test' : 'real') + ' run was marked "Looks right")' : 'closed'}`,
      `Mode: ${set.lastScanDeep == null ? (S.deep ? 'deep (current setting)' : 'quick (current setting)') : set.lastScanDeep ? 'deep' : 'quick'}`, '', 'Summary:',
      ...Object.keys(sum).sort().map(k => `  ${k}: ${sum[k]}`), ...(Object.keys(idx).length ? ['Search-engine pass:', ...Object.keys(idx).sort().map(k => `  ${k}: ${idx[k]}`)] : []), '', 'Details (P# = person number, L# = listing):', ...rows.map(r => r.text), ...runsBlock, ...(mkLines.length ? ['', `Marked by you (${mkLines.length}; your own reports, not verified by Unlist):`, ...mkLines] : []), ...(fbLines.length ? ['', `Feedback from you (${fbLines.length}; scrubbed, stored only on this computer):`, ...fbLines] : []), ...qlines];
    return out.join('\n'); // only the details are scrubbed: the header (user agent, versions, dates) holds no personal data
  }
  async function swVersion() {
    try { return await Promise.race([chrome.runtime.sendMessage({ type: 'unlist-version' }).then(r => r && r.version), new Promise(r => setTimeout(() => r('no answer (old service worker?)'), 1500))]); } catch (e) { return 'no answer (old service worker?)'; }
  }
  async function copyReport() {
    S.report = reportText(await swVersion()); S.reportMsg = '';
    const done = ok => { S.reportMsg = ok ? 'Copied – paste it into your message.' : 'Could not copy automatically – select the text below and copy it by hand.'; A.render(true); };
    const fb = () => { const ta = document.createElement('textarea'); ta.value = S.report; document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e) {} ta.remove(); done(ok); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(S.report).then(() => done(true), fb); else fb();
  }
  const reportHtml = () => `<div class="row"><button class="btn" data-act="scan-report">Copy scan report</button><span class="hint">Contains site names and results only – no names, addresses or phone numbers.</span></div>`
    + (S.report ? `${S.reportMsg ? `<p class="hint">${h(S.reportMsg)}</p>` : ''}<textarea id="scanreport" readonly rows="10" style="width:100%;font-family:monospace;font-size:12px">${h(S.report)}</textarea>` : '');

  /* ---------- html ---------- */
  const secs = ms => ms == null ? '' : ms < 950 ? '<1 s' : (ms / 1000).toFixed(ms < 10000 ? 1 : 0) + ' s';
  const KIND = { navigate: 'Open', fillForm: 'Fill in', click: 'Press', expectation: 'Check', condition: 'Check', solveCaptcha: 'CAPTCHA', getCaptchaInfo: 'CAPTCHA', generateEmail: 'Email', getEmailData: 'Code', emailConfirmation: 'Link', chooseOption: 'Choose', executeScript: 'Helper', extract: 'Read', scroll: 'Scroll' };
  /** "What happened": every step of a run, with how it ended. Collapsed by default. */
  function stepLogHtml(run) {
    if (!run || !(run.steps || []).length) return '';
    const fin = run.finalPressed ? 'The final submit button was pressed.' : 'The final submit button was NOT pressed.';
    return `<details class="whathappened"><summary>What happened${run.dry ? ' in the test' : ''}</summary><p class="hint">${h(run.dry ? 'Test run' : 'Real run')} · ${h(new Date(run.at).toLocaleString())} · ${h(fin)}</p><ol class="steplog">${run.steps.map(x => `<li class="st-${h(String(x.outcome || '').replace(/\s+/g, '-'))}"><span class="stn">${x.n}</span> <b>${h(KIND[x.kind] || x.kind)}</b> ${h(String(x.target || '').replace(/^(open|fill in:?|press|check|look for|choose) ?/i, ''))} <span class="sto">– ${h(x.outcome || '')}${x.reason ? ' (' + h(x.reason) + ')' : ''}</span>${x.page ? ` <small class="hint">${h(x.page)}</small>` : ''}${x.ms != null ? ` <small class="hint">${h(secs(x.ms))}</small>` : ''}</li>`).join('')}</ol></details>`;
  }
  /** "What Unlist would send": the fields, boxes and record of a test run (or the plan worked out from the recipe, before a first real removal), with made-up values flagged and missing details as blockers. */
  function wouldSendHtml(p, s, l, run, o) {
    o = o || {}; let plan = null; try { plan = E.planFor(p, s, l, { parentListing: o.parentListing }); } catch (e) {}
    const rp = run && run.plan, now = rp ? rp.fields : (plan ? plan.fields.filter(f => !f.later) : (o.plan ? o.plan.fields || [] : [])), later = plan ? plan.fields.filter(f => f.later) : [];
    const email = (rp && rp.email) || (plan && plan.email) || '', blockers = (plan && plan.blockers) || (o.plan && o.plan.blockers) || [];
    const amber = '<span class="amberflag">made-up value from the recipe</span>';
    const row = f => `<tr class="${f.kind === 'made-up' ? 'madeup' : ''}"><td>${h(f.label)}</td><td><code>${h(f.name || f.type || '')}</code></td><td>${h(f.value || '')} ${f.kind === 'made-up' ? amber : f.kind === 'listing' ? '<small class="hint">from the listing you confirmed</small>' : f.kind === 'code' ? '<small class="hint">you type it</small>' : '<small class="hint">from the profile</small>'}</td></tr>`;
    const sel = rp && rp.selected, ticks = (rp && rp.ticks) || [], chosen = (rp && rp.chosen) || [], form = rp && rp.form;
    return `<div class="wouldsend" data-lid="${h(l.id)}"><h4>What Unlist would send</h4>
      ${blockers.length ? `<ul class="blockers">${blockers.map(b => `<li><b>${b.key === 'profileUrl' ? 'Listing address:' : 'Missing:'}</b> ${h(b.text)}${b.key === 'profileUrl' ? '' : ` – <button type="button" class="link" data-act="edit-person" data-id="${p.id}" data-focus="${h(b.key || '')}">${b.key === 'email' ? 'Add an email address' : 'Edit this person'}</button>`}</li>`).join('')}</ul>` : ''}
      <p class="small">To <b>${h((plan && plan.form) || s.name)}</b>${plan && plan.via ? ` (through ${h(plan.via)}’s form)` : ''}. The confirmation email would go to <b>${email ? h(email) : 'nobody – add an email address'}</b>.</p>
      <p class="small">Listing it acts on: <b>${h((plan && plan.listingName) || l.name || '')}</b>${(rp && rp.listingUrl) || (plan && plan.listingUrl) ? ` <span class="hint">${h((rp && rp.listingUrl) || plan.listingUrl)}</span>` : ''}${sel ? `<br>Record chosen on the page: <b>${h(sel.name || 'the record on this page')}</b> – ${sel.exact ? 'matched by its own address' : 'matched by name, age and place'}${sel.of > 1 ? ` (1 of ${sel.of} on the page)` : ''}` : ''}</p>
      ${now.length ? `<table class="fields"><thead><tr><th>Field</th><th>Name on the page</th><th>Value</th></tr></thead><tbody>${now.map(row).join('')}</tbody></table>` : '<p class="hint">No fields are typed on the first page of this form.</p>'}
      ${ticks.length ? `<p class="small">Boxes and options ticked: ${ticks.map(t => h(t.label)).join(', ')}</p>` : ''}${chosen.length ? `<p class="small">Choice made on the page: ${chosen.map(h).join(', ')}</p>` : ''}
      ${rp && rp.control ? `<p class="small">It would press: <b>${h(rp.control.desc)}</b>${rp.control.action ? ` <span class="hint">(sends the form to ${h(rp.control.action)})</span>` : ''} – it is outlined in the tab and nothing was pressed.</p>` : ''}
      ${later.length ? `<p class="small"><b>Later, after you click the link in the email</b> (not part of the test):</p><table class="fields"><tbody>${later.map(row).join('')}</tbody></table>` : ''}
      ${form && (form.fields || []).length ? `<details class="hint"><summary>Everything in the form when Unlist stopped</summary><ul class="formdump">${form.fields.map(f => `<li>${h(f.label || f.name)}: ${f.checked != null ? (f.checked ? 'ticked' : 'not ticked') : h(f.value || '(empty)')}</li>`).join('')}</ul></details>` : ''}</div>`;
  }
  /** The state of a listing's emailed link: what to do next, never a claim that the removal is done. */
  function emailWaitHtml(p, s, l, d) {
    const nm = (E.optOutRecipe(s) || s).name, plan = (() => { try { return E.planFor(p, s, l); } catch (e) { return null; } })(), to = plan && plan.email ? ` It was sent to ${h(plan.email)}.` : '';
    if (l.emailLink === 'clicked' && !l.awaitingEmail) return `<p class="callout small">You said you clicked the link in the email. Unlist did not see ${h(nm)}’s confirmation – that is your report, not a check. Scan again from ${new Date(l.requestedAt + 3 * 864e5).toLocaleDateString()} to see whether the listing is gone.</p>`;
    return `<div class="emailwait callout"><p><b>Removal requested – waiting for the confirmation email.</b> ${h(nm)} has emailed you a link.${to} Open that email and click its link to finish. Unlist never reads your mail.</p>
      ${l.emailLink === 'clicked' ? `<p class="small">You said you clicked the link. ${l.emailMore ? 'This site has more steps after the link. If the page the link opened asks for more, finish it there – or paste the link below and Unlist finishes them for you.' : ''}</p>` : ''}
      <div class="row">${l.emailLink === 'clicked' ? '' : `<button class="btn sm" data-act="em-clicked" ${d}>I clicked the link in the email</button>`}<button class="btn sm" data-act="em-resend" ${d}>No email arrived – send again</button><button class="btn sm" data-act="em-later" ${d}>Remind me later</button></div>
      <div class="row"><input class="paste" id="paste-${h(l.id)}" type="url" placeholder="Paste the link from the email" aria-label="Link from the confirmation email" autocomplete="off"><button class="btn sm primary" data-act="em-paste" ${d}>Paste the link here (Unlist finishes the remaining steps)</button></div>${l.emailRemind && l.emailRemind > Date.now() ? `<p class="hint">Unlist will remind you on ${h(new Date(l.emailRemind).toLocaleDateString())}.</p>` : ''}</div>`;
  }
  function listingCard(p, s, l) {
    const you = l.verdict === 'match' || l.confirmed;
    const bits = [l.deceased ? (l.age ? 'Age at death ' + h(l.age) + ' – ' : '') + 'the site marks this record as deceased' : l.age ? 'Age ' + h(l.age) : '', l.captchaForRemoval ? 'Removal needs you to tick a CAPTCHA' : '', (l.addresses || []).map(a => h([a.street, a.city, a.state].filter(Boolean).join(', '))).join(' · '), (l.relatives || []).length ? 'Relatives: ' + l.relatives.map(h).join(', ') : '', (l.phones || []).length ? 'Phone: ' + l.phones.map(h).join(', ') : ''].filter(Boolean);
    const d = `data-pid="${p.id}" data-sid="${s.id}" data-lid="${h(l.id)}"`;
    let acts;
    const still = l.requestedAt ? Math.floor((l.seen - l.requestedAt) / 864e5) : 0; // days after the request that a scan still saw it
    const tl = () => { const R = l.requestedAt, d3 = R + 3 * 864e5, d14 = R + 14 * 864e5, dt = t => new Date(t).toLocaleDateString(), seen = l.seen || 0;
      const n = [['Found', true, ''], ['Requested', true, dt(R)], ['3-day re-check', seen >= d3, dt(d3)], ['2-week re-check', seen >= d14, dt(d14)], ['Gone', false, 'only a scan can confirm']];
      return `<ol class="timeline" aria-label="Removal timeline">${n.map(([t, done, w]) => `<li class="${done ? 'done' : ''}"><b>${t}</b>${w ? ` <small>${h(w)}</small>` : ''}</li>`).join('')}</ol>`; };
    const auto = !!E.optOutRecipe(s) && V.hasName(p), tm = testMode();
    if (l.requestedAt) acts = `<span class="pill st-req">${l.awaitingEmail ? 'Removal requested – waiting for the confirmation email' : l.unconfirmed ? 'Removal requested – unconfirmed' : 'Removal requested ' + ago(l.requestedAt)}</span>` + (l.unconfirmed ? '<p class="small">Sent, but the site did not show a confirmation – check the tab it opened, or scan again in 3 days.</p>' : '') + (l.awaitingEmail || l.emailLink ? emailWaitHtml(p, s, l, d) : '') + tl() +
      (still >= 14 ? `<button class="btn sm primary" data-act="l-again" ${d}>Still listed after ${still} days – request again</button>`
        : still >= 3 ? `<span class="hint">Still listed ${still} days after the request. Sites can take up to two weeks; scan again then.</span>`
        : `<span class="hint">Scan again from ${new Date(l.requestedAt + 3 * 864e5).toLocaleDateString()} to check that it worked.</span>`) + (l.awaitingEmail ? ` <a class="btn sm" target="_blank" rel="noopener noreferrer" href="https://mail.google.com/mail/u/0/#search/${encodeURIComponent('newer_than:7d ' + (E.optOutRecipe(s) ? E.optOutRecipe(s).name : s.name))}">Find the confirmation email in Gmail ↗</a>` : '');
    else if (!you) acts = `<button class="btn sm warn" data-act="l-confirm" ${d}>That’s me</button><button class="btn sm" data-act="l-dismiss" ${d}>Not me</button>`;
    else if (!V.hasName(p)) acts = `<button class="btn sm primary" data-act="l-remove" ${d}>Remove with guided steps</button><button class="btn sm" data-act="l-dismiss" ${d}>Not me</button><span class="hint">Add the name shown on this listing to request removal</span>`;
    else acts = `<button class="btn sm primary" data-act="l-remove" ${d}>${auto ? '⚡ Remove automatically' + (tm ? ' (test only)' : '') : 'Remove with guided steps'}</button>${auto ? `<button class="btn sm" data-act="l-test" ${d}>Test first – nothing is sent</button>` : ''}<button class="btn sm" data-act="l-dismiss" ${d}>Not me</button>`;
    const pill = `<span class="pill ${you ? 'st-found' : 'st-req'}">${you ? 'Match' : 'Possible match'} · ${l.score}%</span>`;
    const view = l.url ? `<a class="btn sm" href="${h(l.url)}" target="_blank" rel="noopener noreferrer">View listing ↗</a>` : '';
    const side = !l.requestedAt; // buttons sit on the right under the percentage; a requested listing keeps its timeline full width below
    // what a test showed, and what any run did
    const st = A.getSt(p.id, s.id), runs = st.runs || [], dr = l.dryRun, drun = dr && runs.find(r => r.id === dr.runId), lastRun = runs.filter(r => r.lid === l.id).slice(-1)[0];
    const lr = st.lastRemoval, nb = lr && lr.state === 'needs-parent' && !l.requestedAt, bl = lr && lr.blocked && !l.requestedAt;
    let extra = '';
    { const or = E.optOutRecipe(s), own = E.recipeFor(s); if (or && own && or !== own && !l.requestedAt) extra += `<p class="hint small viahint">Removal goes through <b>${h(or.name)}</b>’s form: ${h(s.name)} belongs to the same company, so the test and the removal open ${h(or.name)}’s page.</p>`; }
    if (nb) extra += `<p class="callout warnbox small"><b>Remove it on ${h(lr.parentName || 'the parent site')} first.</b> ${h(s.name)} is removed through ${h(lr.parentName || 'its parent')}’s form, and that form needs ${h(lr.parentName || 'the parent')}’s own listing address – Unlist will not send ${h(s.name)}’s address there. ${lr.many ? 'More than one listing there could be you: tell Unlist which one (That’s me) first.' : 'Scan it, then press “That’s me” on your listing there.'}${lr.parentSid ? ` <button type="button" class="btn sm" data-act="scan-retry" data-pid="${p.id}" data-sid="${h(lr.parentSid)}">Scan ${h(lr.parentName)} now</button>` : ''}</p>`;
    if (bl || (dr && dr.status === 'blocked')) { let pl = null; try { pl = E.planFor(p, s, l); } catch (e) {} if (pl && E.optOutRecipe(s) !== E.recipeFor(s)) pl.blockers = pl.blockers.filter(b => b.key !== 'profileUrl'); if (pl && pl.blockers.length) extra += `<ul class="blockers">${pl.blockers.map(b => `<li><b>${b.key === 'profileUrl' ? 'Listing address:' : 'Missing:'}</b> ${h(b.text)}${b.key === 'profileUrl' ? '' : ` – <button type="button" class="link" data-act="edit-person" data-id="${p.id}" data-focus="${h(b.key || '')}">${b.key === 'email' ? 'Add an email address' : 'Edit this person'}</button>`}</li>`).join('')}</ul>`; }
    if (dr) extra += `<p class="callout small dryres">Test ${h(new Date(dr.at).toLocaleString())}: ${dr.status === 'failed' ? 'the test stopped (' + h(dr.note || 'a step failed') + ') – nothing was sent.' : 'finished – nothing was sent.'} ${dr.ok ? '<b>You said it looks right.</b>' : dr.problem ? '<b>You said something is wrong.</b>' : dr.status === 'finished' ? 'Look at the form in the tab and answer “Looks right” or “Something is wrong”.' : ''}</p>` + (drun ? wouldSendHtml(p, s, l, drun) : '');
    if (lastRun && (!dr || lastRun.id !== dr.runId)) extra += stepLogHtml(lastRun); else if (drun) extra += stepLogHtml(drun);
    return `<div class="listing ${you ? 'you' : ''}"><div class="lgrid"><div class="linfo"><b>${h(l.name)}</b>${l.via === 'index' ? ' <span class="tag">from search engine results</span>' : ''}
      ${bits.length ? `<p class="small">${bits.join('<br>')}</p>` : ''}<p class="hint">${(l.reasons || []).map(h).join(' · ')}${l.moreSame ? ` · +${l.moreSame} more with the same name` : ''}${l.demoted ? ' · Other listings here match on name and city only – tell Unlist which one is you' : ''}</p></div>
      <div class="lside">${pill}${side ? `<div class="lacts">${view}${acts}</div>` : ''}</div></div>
      ${side ? '' : `<div class="row">${view}${acts}</div>`}${extra}</div>`;
  }
  const confirmTop = () => { const c = S.confirm; if (!c) return ''; const p = A.person(c.pid), s = A.src(c.sid), l = p && s && (A.getSt(c.pid, c.sid).listings || []).find(x => x.id === c.lid); return l ? confirmCard(p, s, l) : ''; };
  /** Before the first real removal on a site: exactly what will be sent, with "Send the request" and "Cancel". Shown under the listing. */
  function confirmCard(p, s, l) {
    const c = S.confirm; let parent = null; try { const pr = E.needsParentListing(s) ? parentFor(p, s) : null; parent = pr && pr.listing; } catch (e) {}
    const rows = c.plan && c.plan.rows;
    return `<div class="card warnbox sendconfirm" id="send-confirm" role="alertdialog" aria-labelledby="sc-t"><h3 id="sc-t">Send this request to ${h((c.plan && c.plan.form) || s.name)}?</h3>
      <p class="small">This is the first real removal Unlist sends to this site. A request is not a removal: the listing is gone only when a later scan no longer finds it. Please check what will be sent.</p>
      ${rows ? `<p class="small">Unlist opens the site’s results page. You tick “I’m not a robot” next to the outlined record; Unlist then presses the remove button for <b>${h(c.plan.listingName || l.name)}</b> only.</p>` : wouldSendHtml(p, s, l, (A.getSt(p.id, s.id).runs || []).find(r => r.id === (l.dryRun && l.dryRun.runId)) || null, { parentListing: parent, plan: c.plan })}
      <div class="row"><button class="btn primary" data-act="send-go">Send the request</button><button class="btn" data-act="send-cancel">Cancel</button></div></div>`;
  }
  /** Shown inside every source's detail panel. */
  function listingsHtml(p, s) {
    if (!E.available || A.kindOf(s) !== 'listing') return '';
    const st = A.getSt(p.id, s.id), ls = (st.listings || []).filter(l => !l.dismissed);
    const can = E.recipeFor(s) || (s.searchUrl && /\{\w+\}/.test(s.searchUrl));
    let o = '';
    if (st.reappeared && st.s === 'found') o += '<p class="callout warnbox">This listing came back after it was removed. Remove it again.</p>';
    if (ls.length) o += ls.map(l => listingCard(p, s, l)).join('');
    else if (st.scan && st.scan.state === 'ok') o += `<p class="callout">✓ Unlist scanned this site ${ago(st.scan.t)} and found no listing for ${h(A.short(p))}.</p>`;
    if (st.scan && st.scan.state === 'gone') o += `<p class="callout">This site no longer operates${st.scan.detail ? ' (' + h(st.scan.detail) + ')' : ''}. There is nothing to remove. Unlist checks again on every scan.</p>`;
    if (st.scan && st.scan.tech) o += `<details class="hint"><summary>Technical details</summary><p>${h(String(st.scan.tech).slice(0, 200))}</p></details>`;
    else if (st.scan && st.scan.state !== 'ok') o += `<p class="callout warnbox">${st.scan.state === 'paywall' ? 'This site asks for a payment card before showing results. Do not pay: use its opt-out form or an email instead' : st.scan.state === 'human' || st.scan.state === 'blocked' ? 'This site asked for a human check during the scan' : 'Unlist could not read this site automatically'}${st.scan.detail ? ' (' + h(st.scan.detail) + ')' : ''}.</p>`;
    o += outcomeHtml(p, s, st);
    if (st.feedback) o += `<p class="callout">You reported: “${h(st.feedback.label || st.feedback.choice)}”${st.feedback.note ? ' – ' + h(st.feedback.note) : ''}. <button class="btn sm" data-act="fb-undo" data-pid="${p.id}" data-sid="${s.id}">Undo</button></p>`;
    if (st.scan && st.scan.captchaForRemoval && ls.length) o += '<p class="hint">Removal needs you to tick a CAPTCHA. The results above were readable without one.</p>';
    if (st.index && st.index.state === 'index-none') o += `<p class="callout">${h(st.index.detail)}. This is not a clean result.</p>`;
    else if (st.index && st.index.state === 'index-unchecked') o += `<p class="callout warnbox">Search engines were not checked for this site (${h(st.index.detail)}).</p>`;
    if (!can && s.domain && s.status !== 'gone') { const terms = E.indexTerms(p, false), q = encodeURIComponent(`site:${s.domain} ${terms[0] || ''}`.trim());
      o += `<p class="hint">Search for this name on ${h(s.domain)} yourself: <a href="https://www.bing.com/search?q=${q}" target="_blank" rel="noopener">Bing</a> · <a href="https://www.google.com/search?q=${q}" target="_blank" rel="noopener">Google</a> · <a href="https://duckduckgo.com/?q=${q}" target="_blank" rel="noopener">DuckDuckGo</a></p>`; }
    if (E.indexInteractive && (!can || (st.scan && st.scan.state !== 'ok')) && s.domain && s.status !== 'gone') o += `<div class="row"><button class="btn sm" data-act="index-retry" data-pid="${p.id}" data-sid="${s.id}">Check search engines for this site</button></div>`;
    if (can) o += `<div class="row"><button class="btn sm" data-act="scan-retry" data-pid="${p.id}" data-sid="${s.id}">${st.scan ? 'Scan this site again' : 'Scan this site now'}</button></div>`;
    return o;
  }
  function jobHtml() {
    const j = S.job; if (!j) return '';
    return `<section class="card job"><div class="row between"><h2>${j.busy ? '<span class="spin"></span>' : ''}${h(j.title)}</h2>${j.busy ? (j.stop === false ? '<button class="btn sm" data-act="job-stop">Stop after this one</button>' : '') : '<button class="btn sm" data-act="job-close">Close</button>'}</div>
      <ul class="log">${j.lines.slice(-8).map(l => `<li>${h(l)}</li>`).join('')}</ul><p class="hint unlist-live" aria-live="polite">${j.busy ? h(liveText()) : ''}</p></section>`;
  }
  /* ---------- the one list of locations (person x site): every location is in exactly ONE bucket, and every bucket is in exactly ONE tile, so the tiles always add up to the total ---------- */
  const BUCKETS = ['found', 'review', 'pending', 'removed', 'clean', 'human', 'interactive', 'error', 'paywall', 'rate', 'covered', 'gone', 'notscanned'];
  /** The top-level tiles, in their fixed order. hide0 tiles appear only when they have something in them. */
  const TILES = [
    { k: 'found', label: 'Found', b: ['found'], tip: 'Your details are published on these sites' },
    { k: 'review', label: 'Possible', b: ['review'], tip: 'Same name, but not sure it is you' },
    { k: 'pending', label: 'Removal requested', b: ['pending'], hide0: true, tip: 'A request is not a removal: scan again to check' },
    { k: 'removed', label: 'Removed', b: ['removed'], hide0: true, tip: 'A later scan no longer finds the listing' },
    { k: 'clean', label: 'Clean', b: ['clean'], tip: 'Unlist read the site and found no listing' },
    { k: 'needs', label: 'Needs you', b: ['human', 'interactive'], tip: 'A human check, a code or a puzzle' },
    { k: 'cant', label: 'Can’t be checked', b: ['error', 'rate', 'paywall', 'gone', 'covered'], tip: 'Unreadable, busy, asks for a payment card, closed down, or covered by a sister site' },
    { k: 'notscanned', label: 'Not scanned yet', b: ['notscanned'], tip: '' }];
  const TILE_OF = {}; TILES.forEach(t => t.b.forEach(b => { TILE_OF[b] = t.k; }));
  const scannable = s => A.kindOf(s) === 'listing' && !!(E.recipeFor(s) || (s.searchUrl && /\{\w+\}/.test(s.searchUrl)));
  function bucketOf(st) {
    const sc = st.scan && st.scan.state;
    if (!st.scan && !st.listings) return 'notscanned';
    if (sc === 'interactive' && !['found', 'review', 'requested'].includes(st.s)) return 'interactive';
    if (st.req && st.s === 'requested' && (sc === 'paywall' || sc === 'covered')) return 'pending'; // a request was sent on the site's own free form
    if (sc === 'paywall') return 'paywall';
    if (sc === 'covered') return 'covered';
    if (sc === 'gone' && ['unchecked', 'na'].includes(st.s)) return 'gone';
    if (sc === 'blocked') return 'rate';
    if (sc === 'human') return 'human';
    if (['error', 'skipped', 'unsure'].includes(sc) && !(sc === 'unsure' && ['review', 'found'].includes(st.s))) return 'error';
    if (st.s === 'found') return 'found'; if (st.s === 'review') return 'review'; if (st.s === 'requested') return 'pending'; if (st.s === 'removed') return 'removed'; if (st.s === 'notfound') return 'clean';
    return 'notscanned';
  }
  /** The words under a row come from the SAME classifier as its section, so a row can never say "scanned and not found" under "Not scanned yet". */
  function rowText(b, st) {
    const sc = st.scan, d = (sc && sc.detail) || '';
    switch (b) {
      case 'notscanned': return 'not scanned yet';
      case 'clean': return 'scanned and not found' + (sc && sc.t ? ' ' + ago(sc.t) : '');
      case 'removed': return sc && sc.state === 'ok' ? 'a removal was requested and a later scan no longer finds it' : 'you marked this as removed';
      case 'index': return (st.index && st.index.detail) || 'a search engine shows a page on this site';
      case 'human': return d || 'wanted a human check';
      case 'interactive': return d || 'needs a code or a puzzle';
      case 'rate': return d || 'refused too many requests – try later';
      case 'paywall': return d || 'asks for a payment card';
      case 'gone': return d || 'no longer operating';
      case 'covered': return d || 'same company as another site – checking one is enough';
      case 'error': return d || 'could not be read';
      default: return d;
    }
  }
  /** Every location the scan checks. Covered sister sites count as their own location (bucket "covered", labelled with the parent). Manual-only sites are not part of it. */
  function tally(people) {
    const by = {}, counts = {}; BUCKETS.forEach(b => { by[b] = []; counts[b] = 0; });
    let total = 0; const sites = new Set(), goneSites = new Set(), foundSites = new Set();
    for (const p of people) for (const s of A.data().sources) {
      const st = A.getSt(p.id, s.id), b = bucketOf(st), sc = scannable(s);
      if (!sc || (st.s === 'na' && b === 'notscanned')) continue; // manual-only sites and rows marked not applicable are not part of the number
      by[b].push([p, s, st]); counts[b]++; total++; sites.add(s.id); if (b === 'gone') goneSites.add(s.id); if (b === 'found') foundSites.add(s.id);
    }
    const tiles = {}; TILES.forEach(t => { tiles[t.k] = t.b.reduce((n, b) => n + counts[b], 0); });
    return { total, counts, by, tiles, sites: sites.size, goneSites: goneSites.size, foundSites: foundSites.size, people: people.length, sum: BUCKETS.reduce((n, b) => n + counts[b], 0), tileSum: TILES.reduce((n, t) => n + tiles[t.k], 0) };
  }
  /** One row of equal tiles, always in the same order; empty ones are dimmed. act = the data-act of each tile. */
  function tilesHtml(T, act, sel) {
    return `<div class="tiles" role="group" aria-label="Filter the results by status">${TILES.filter(t => T.tiles[t.k] || !t.hide0 || sel === t.k).map(t => { const n = T.tiles[t.k];
      return `<button type="button" class="tile t-${t.k}${n ? '' : ' zero'}${sel === t.k ? ' on' : ''}" data-act="${act}" data-k="${t.k}" aria-pressed="${sel === t.k}" ${t.tip ? `title="${h(t.tip)}"` : ''}><i class="chip">${icon(t.k)}</i><b>${n}</b><span>${h(t.label)}</span></button>`; }).join('')}</div>`;
  }
  /* ---------- the summary after a scan: a bar, and a few short sentences with one button each ---------- */
  const ICON = { found: '<path d="M12 3 2 21h20L12 3z"/><path d="M12 10v5M12 18v.5"/>', review: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17v.5"/>', clean: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>',
    needs: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>', cant: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>', pending: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', removed: '<path d="M5 12l5 5L20 7"/>', notscanned: '<path d="M5 12h.01M12 12h.01M19 12h.01"/>' };
  const icon = k => `<svg class="ic t-${k}" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;
  const sites = n => n === 1 ? 'site' : 'sites';
  function barHtml(T) {
    const segs = TILES.filter(t => T.tiles[t.k]);
    return `<div class="sbar" role="img" aria-label="How the ${T.total} checks split: ${h(segs.map(t => `${T.tiles[t.k]} ${t.label.toLowerCase()}`).join(', '))}">${segs.map(t => `<i class="seg t-${t.k}" style="flex:${T.tiles[t.k]}"></i>`).join('')}</div>
      <ul class="legend">${segs.map(t => `<li><span class="sw t-${t.k}" aria-hidden="true"></span>${h(t.label)} <b class="n t-${t.k}">${T.tiles[t.k]}</b></li>`).join('')}</ul>`;
  }
  /** A half-ring gauge: segments in the tile colours, with a text alternative. */
  function gauge(segs, big, small, alt) {
    const tot = segs.reduce((n, x) => n + x.n, 0); let off = 0;
    const paths = segs.filter(x => x.n).map(x => { const w = 100 * x.n / tot, o = `<path d="M12 84 A68 68 0 0 1 148 84" pathLength="100" class="g-seg t-${x.k}" stroke-dasharray="${w} ${100 - w}" stroke-dashoffset="${-off}"/>`; off += w; return o; }).join('');
    return `<div class="gauge" role="img" aria-label="${h(alt)}"><svg viewBox="0 0 160 92" aria-hidden="true"><path d="M12 84 A68 68 0 0 1 148 84" pathLength="100" class="g-bg"/>${paths}</svg><div class="g-txt"><b>${big}</b><span>${h(small)}</span></div></div>`;
  }
  function gaugesHtml(T) {
    const t = T.tiles, ex = ['found', 'review', 'clean', 'needs', 'cant'].map(k => ({ k, n: t[k] })), rm = [{ k: 'removed', n: t.removed }, { k: 'pending', n: t.pending }, { k: 'found', n: t.found }];
    const exAlt = `Exposure: ${t.found} found, ${t.review} possible, ${t.clean} clean, ${t.needs} need you, ${t.cant} can’t be checked`, rmAlt = `Removal progress: ${t.removed} removed, ${t.pending} requested, ${t.found} still listed`;
    return `<div class="gauges"><div class="gcard"><h3>Exposure</h3>${gauge(ex, T.foundSites, T.foundSites === 1 ? 'site exposed' : 'sites exposed', exAlt)}<p class="g-cap">at least – unread sites are not counted as clean</p></div>
      <div class="gcard"><h3>Removal progress</h3>${gauge(rm, t.removed, 'removed', rmAlt)}<p class="g-cap"><b class="n t-pending">${t.pending}</b> requested · <b class="n t-found">${t.found}</b> still listed</p></div></div>`;
  }
  /** The one most important next action, as a strip. act = what its button does ('dash-tile' on the Dashboard, 'scan-focus' here). */
  function bannerHtml(T, act) {
    act = act || 'dash-tile'; const t = T.tiles; let msg, btn;
    const go = (k, label) => `<button type="button" class="btn light" data-act="${act}" data-k="${k}">${label}</button>`;
    if (t.found) { msg = `${T.foundSites} ${sites(T.foundSites)} show your family’s details. Remove them first.`; btn = go('found', 'Review and remove'); }
    else if (t.review) { msg = `${t.review} possible ${t.review === 1 ? 'match is' : 'matches are'} waiting for you to say whether ${t.review === 1 ? 'it is' : 'they are'} you.`; btn = go('review', 'Check them'); }
    else if (t.needs) { msg = `${t.needs} ${t.needs === 1 ? 'site needs' : 'sites need'} a quick check from you before Unlist can look.`; btn = act === 'scan-focus' ? '<button type="button" class="btn light" data-act="scan-queue">Start – one at a time</button>' : go('needs', 'Show them'); }
    else if (t.notscanned || !T.total) { msg = T.total - t.notscanned > 0 ? `${t.notscanned} ${sites(t.notscanned)} not scanned yet.` : 'Scan your family to see where their details are published.'; btn = act === 'scan-focus' ? '<button type="button" class="btn light" data-act="scan-go">Scan</button>' : '<button type="button" class="btn light" data-act="nav" data-v="scan">Go to Scan</button>'; }
    else { msg = 'Nothing needs you right now. Scan again in a few weeks – listings come back.'; btn = ''; }
    return `<div class="banner" role="status"><svg class="ic" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg><span class="b-txt">${h(msg)}</span>${btn}</div>`;
  }
  const cdOf = st => (st.scan && st.scan.cooldownUntil) || 0;
  const timeOf = ms => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  /** The sites a person was found on, grouped by the company whose one removal form covers them: the company is the header with the buttons, its sites sit below it. */
  /** Mirror sites (same records under another address) of the company whose form a group uses, and of the sites in it. */
  const mirrorsOf = g => { const out = new Set(); [g.recipe].concat(g.sites.map(x => E.recipeFor(x.s))).filter(Boolean).forEach(r => (r.mirrorSites || []).forEach(m => out.add(m.url))); return [...out].sort(); };
  function groupsHtml(p, TP) {
    const groups = new Map(), tm = testMode();
    for (const x of TP.by.found || []) { const s = x[1], st = x[2], r = V.hasName(p) ? E.optOutRecipe(s) : null, k = r ? r.url : E.ownOptOut(s) ? 'own' : '';
      const g = groups.get(k) || { recipe: r, own: k === 'own', sites: [] }; groups.set(k, g);
      g.sites.push({ s, own: !!r && E.recipeFor(s) === r, open: (st.listings || []).filter(l => !l.dismissed && (l.verdict === 'match' || l.confirmed) && !l.requestedAt), n: (st.listings || []).filter(l => !l.dismissed && (l.verdict === 'match' || l.confirmed)).length }); }
    const list = [...groups.values()].sort((a, b) => (!a.recipe - !b.recipe) || b.sites.length - a.sites.length);
    return `<li class="grpwrap">${list.map(g => {
      g.sites.sort((a, b) => (b.own - a.own) || a.s.name.localeCompare(b.s.name));
      const rep = g.sites.find(x => x.open.length), left = g.sites.filter(x => x.open.length).length, n = g.sites.length, d = rep ? `data-pid="${p.id}" data-sid="${rep.s.id}" data-lid="${h(rep.open[0].id)}"` : '';
      const head = g.recipe ? h(g.recipe.name) : g.own ? 'Opt out on each site' : 'No automatic form';
      const sub = g.own ? 'every site below needs its own request – Unlist fills each form' : !g.recipe ? `${n} ${sites(n)} – Unlist shows the steps for each` : n === 1 && g.sites[0].own ? 'its own removal form' : `one request covers ${n === 1 ? 'this site' : (n === 2 ? 'both' : 'all ' + n) + ' sites below'}`;
      const acts = !g.recipe ? '' : !rep ? '<span class="pill st-req">Removal requested</span>' : `<button type="button" class="btn sm" data-act="l-test" ${d}>Test first – nothing is sent</button><button type="button" class="btn sm primary" data-act="l-remove" ${d}>⚡ Remove${n > 1 ? ' from ' + (n === 2 ? 'both' : 'all ' + n) : ''}${tm ? ' (test only)' : ''}</button>`;
      return `<div class="grp" data-grp="${h(g.recipe ? g.recipe.url : 'manual')}"><div class="grphead"><span class="grpname"><b>${head}</b><small>${sub}</small></span><span class="grpacts">${acts}</span></div>
        <ul class="grpsites">${g.sites.map(x => `<li><span class="dot ${x.open.length ? 't-found' : 't-pending'}"></span><span class="sn">${h(x.s.name)}</span>${x.n > 1 ? `<small>${x.n} listings</small>` : ''}<button type="button" class="link" data-act="grp-site" data-pid="${p.id}" data-sid="${x.s.id}">${g.recipe ? 'View' : 'Show steps'}</button>${g.own && x.open.length ? `<button type="button" class="btn sm primary" data-act="own-optout" data-pid="${p.id}" data-sid="${x.s.id}">Opt out</button>` : ''}</li>`).join('')}</ul>${mirrorsOf(g).length ? `<p class="grpmirrors"><small>Mirror sites: ${mirrorsOf(g).map(h).join(', ')}</small></p>` : ''}</div>`; }).join('')}</li>`;
  }
  function personBlock(p, multi) {
    const TP = tally([p]), c = TP.tiles, nm = `<b class="pn">${h(A.short(p))}</b>`, now = Date.now(), pid = `data-pid="${p.id}"`, out = [];
    const line = (k, text, btn, extra) => { const n = c[k], pct = TP.total ? Math.max(3, Math.round(100 * n / TP.total)) : 0;
      out.push(`<li class="sent"><span class="ico t-${k}">${icon(k)}</span><span class="txt">${text}</span><span class="mbar" aria-hidden="true"><i class="t-${k}" style="width:${pct}%"></i></span><span class="act">${btn || ''}</span></li>${extra ? `<li class="sent sub">${extra}</li>` : ''}`); };
    const N = k => `<b class="n t-${k}">${c[k]}</b>`, go = (k, label, act) => `<button type="button" class="btn sm ${k === 'found' ? 'primary' : ''}" data-act="${act || 'scan-focus'}" data-k="${k}" ${pid}>${label}</button>`;
    if (c.found) line('found', `${nm} is exposed on at least ${N('found')} ${sites(c.found)}.`, go('found', 'Review and remove'),
      (p.emails || []).length ? '' : `<span class="callout warnbox small">Add an email address for ${h(A.short(p))} – removal forms send their confirmation link there. <button type="button" class="link" data-act="nav" data-v="family">Add it</button></span>`);
    if (c.found) out.push(groupsHtml(p, TP));
    if (c.review) line('review', `${N('review')} ${c.found ? 'more ' : ''}${c.review === 1 ? 'site might' : 'sites might'} be ${nm} – take a quick look.`, go('review', 'Check them'));
    if (c.pending) line('pending', `${N('pending')} removal ${c.pending === 1 ? 'request is' : 'requests are'} sent. Scan again in a few days.`, '');
    if (c.removed) line('removed', `${N('removed')} ${sites(c.removed)} no longer ${c.removed === 1 ? 'shows' : 'show'} ${nm}.`, '');
    if (c.clean) line('clean', `${N('clean')} ${c.clean === 1 ? 'site is' : 'sites are'} clean.`, '');
    if (c.needs) line('needs', `${N('needs')} ${c.needs === 1 ? 'site needs' : 'sites need'} you to pass a human check or type a code before Unlist can look.`, `<button type="button" class="btn sm primary" data-act="scan-queue" ${pid} ${S.q || S.job && S.job.busy ? 'disabled' : ''}>Start – one at a time</button>`);
    if (c.cant) {
      const pw = TP.counts.paywall, rt = TP.by.rate, ready = rt.filter(x => cdOf(x[2]) <= now), soon = rt.length ? Math.min(...rt.map(x => cdOf(x[2]))) : 0;
      const sub = [];
      if (pw) sub.push(`<span class="txt">${N('cant').replace(c.cant, pw)} ${pw === 1 ? 'asks' : 'ask'} for a payment card – never pay.</span><span class="act"><button type="button" class="btn sm" data-act="nav" data-v="blitz">See how to remove by email</button></span>`);
      if (rt.length) sub.push(`<span class="txt"><b class="n t-cant">${rt.length}</b> ${rt.length === 1 ? 'is' : 'are'} busy right now.</span><span class="act"><button type="button" class="btn sm" data-act="scan-rate" ${pid} ${ready.length && !S.running ? '' : 'disabled'}>${ready.length ? 'Try again' : 'Try again after ' + timeOf(soon)}</button></span>`);
      line('cant', `${N('cant')} ${c.cant === 1 ? 'site' : 'sites'} couldn’t be checked (payment wall, closed down, busy).`, go('cant', 'Show them'), sub.length ? sub.join('</li><li class="sent sub">') : '');
    }
    if (c.notscanned) line('notscanned', `${N('notscanned')} ${sites(c.notscanned)} not scanned yet.`, `<button type="button" class="btn sm" data-act="scan-go" ${S.running ? 'disabled' : ''}>Scan</button>`);
    return `<div class="pblock">${multi ? `<h3 class="pname">${h(A.short(p))}</h3>` : ''}<ul class="sents">${out.join('')}</ul></div>`;
  }
  function summaryHtml(people, T) {
    const multi = people.length > 1, read = T.tiles.found + T.tiles.review + T.tiles.pending + T.tiles.removed + T.tiles.clean, fs = T.foundSites;
    const head = fs ? `${multi ? 'Your family is' : 'You are'} exposed on at least <b class="n t-found">${fs}</b> ${sites(fs)}.` : read ? `Unlist did not find ${multi ? 'your family' : 'you'} on the ${read} ${sites(read)} it could read.` : 'Nothing has been read yet.';
    return `<section class="card sum" aria-label="Summary of the scan">${bannerHtml(T, 'scan-focus')}<div class="sum-top">${gaugesHtml(T)}<div class="sum-head"><h2>${head}</h2><p class="small">“At least”: sites Unlist could not read are not counted as clean.</p></div></div>
      ${barHtml(T)}${people.map(p => personBlock(p, multi)).join('')}</section>`;
  }
  /** What the scan tabs are doing right now: one short line per tab. */
  function nowState(x) {
    if (x.mode === 'done') return { found: 'Done', nores: 'Done', done: 'Done', rate: x.retryAt ? 'Busy – will try later' : 'Busy', paywall: 'Asks for a card', 'human-end': 'Needs a human check', error: 'Could not read', gone: 'Closed down', timeout: 'Gave up waiting', unsure: 'Not sure' }[x.kind] || 'Done';
    if (x.mode === 'action') return 'Needs you';
    return x.phase === 'waiting' ? 'Waiting' : x.phase === 'loading' ? 'Loading' : 'Searching';
  }
  function nowItems() {
    const list = Object.values(S.live).filter(x => x && x.mode !== 'guide' && x.since >= (S.t0 || 0) && (x.phase === 'waiting' || (x.sid && (S.rows[key(x.pid, x.sid)] || x.mode === 'done')))).sort((a, b) => a.since - b.since).slice(-4);
    return list.map(x => `<li><b>${h(x.phase === 'waiting' ? 'Next site' : x.site || 'A site')}</b> – ${h(nowState(x))}</li>`).join('');
  }
  function progressHtml() {
    const per = S.done ? (Date.now() - (A.state.settings.lastScanStart || Date.now())) / S.done : 5000, left = Math.max(0, S.total - S.done), mins = Math.ceil(per * left / 60000);
    return `<div class="progress" role="progressbar" aria-label="Scan progress" aria-valuemin="0" aria-valuemax="${S.total}" aria-valuenow="${S.done}"><div style="width:${100 * S.done / Math.max(1, S.total)}%"></div></div>
      <p class="prog-line" aria-live="polite">Checking ${Math.min(S.done + 1, S.total)} of ${S.total} · ${!left ? 'almost done' : mins <= 1 ? 'less than a minute left' : 'about ' + mins + ' min left'}</p><ul class="now scan-now">${nowItems()}</ul>`;
  }
  const emailNote = people => { const no = people.filter(p => !(p.emails || []).length); return no.length ? `<p class="callout warnbox">Add an email address for ${no.map(p => h(A.short(p))).join(', ')} – removal forms send their confirmation link there. <button type="button" class="link" data-act="nav" data-v="family">Add it</button></p>` : ''; };
  function view() {
    if (!E.available) return `<h1>Automatic scan</h1><section class="card prose"><h2>Install the Unlist browser extension to scan and remove automatically</h2>
      <p>A plain web page is not allowed to read other websites, so this copy of Unlist can only guide you by hand. The extension version runs inside your own Chrome, Edge or Brave and can:</p>
      <ul><li>open ${E.recipes.brokers.length || 'dozens of'} people-search sites and read the results for every spelling of your names,</li><li>fill in and submit their opt-out forms for you,</li><li>re-scan later to prove the listing is gone.</li></ul>
      <p><b>Install:</b> unzip the Unlist download, open <code>chrome://extensions</code>, switch on <b>Developer mode</b>, choose <b>Load unpacked</b> and pick the <code>dist/extension-chrome</code> folder. Then click the Unlist icon.</p>
      <button class="btn" data-act="nav" data-v="sweep">Use the manual sweep instead →</button></section>`;
    if (!A.state.people.length) return A.needPerson();
    const people = A.state.people, jobs = jobsFor(people), nSites = new Set(jobs.map(j => j.source.id)).size;
    const T = tally(people), cat = {}; BUCKETS.forEach(k => { cat[k] = T.by[k].slice(); });
    cat.index = []; for (const p of people) for (const s of A.data().sources) { const st = A.getSt(p.id, s.id); if (st.index && st.index.state === 'index-found') cat.index.push([p, s, st]); }
    // ---- view: the tile filters the list; person / risk / removal filters and a sort order. All kept in the settings.
    const V0 = viewState(), sel = V0.tile === 'index' ? 'index' : TILE_OF[V0.tile] || V0.tile || '', expanded = !!V0.expanded;
    const total = Object.keys(cat).filter(k => k !== 'index').reduce((n, k) => n + cat[k].length, 0);
    const passes = ([p, s]) => (!V0.person || p.id === V0.person) && (!V0.tier || String(A.tierOf(s)) === V0.tier) && (!V0.mode || (V0.mode === 'auto') === !!E.optOutRecipe(s));
    const SORT = { risk: (a, b) => A.tierOf(a[1]) - A.tierOf(b[1]), site: (a, b) => a[1].name.localeCompare(b[1].name), person: (a, b) => people.indexOf(a[0]) - people.indexOf(b[0]),
      status: (a, b) => (a[2].s || '').localeCompare(b[2].s || ''), scanned: (a, b) => ((b[2].scan && b[2].scan.t) || 0) - ((a[2].scan && a[2].scan.t) || 0) };
    const sorter = (a, b) => (SORT[V0.sort] || SORT.risk)(a, b) || SORT.risk(a, b);
    for (const k of Object.keys(cat)) cat[k] = cat[k].filter(passes).sort(sorter);
    const shown = Object.keys(cat).reduce((n, k) => n + (k === 'index' ? (sel === 'index' ? cat[k].length : 0) : (!sel || sel === TILE_OF[k] ? cat[k].length : 0)), 0);
    const show = k => sel ? (k === 'index' ? sel === 'index' : sel === TILE_OF[k]) : k !== 'clean' && k !== 'index'; // clean rows and search-engine hits are listed only when their tile is selected
    const risky = cat.found.filter(x => x[1].tier === 1).length;
    const noAge = people.filter(p => !p.birthYear).map(p => A.short(p));
    const idxSites = new Set(); for (const p of people) for (const s of A.data().sources) { const st = A.getSt(p.id, s.id); if (st.index && st.index.state === 'index-found') idxSites.add(s.id); }
    const auto = foundList().filter(x => E.optOutRecipe(x.s)).length, hasResults = T.total - T.tiles.notscanned > 0;
    const row = ([p, s, st], extra) => `<div class="src open"><div class="srchead static"><span class="nm"><b>${h(s.name)}</b> <small>${h(A.short(p))} · ${h(s.domain || '')}</small></span>${A.riskHtml(s)}${extra || ''}</div><div class="srcbody">${listingsHtml(p, s)}</div></div>`;
    const stale = st => { const n = (st.listings || []).filter(l => !l.dismissed).length; return n && ['found', 'review', 'requested'].includes(st.s) && st.scan && st.scan.state !== 'ok' ? ` <small class="hint">Showing ${n} listing${n === 1 ? '' : 's'} from the last successful scan – this site could not be read this time, so it is not counted as freshly found.</small>` : ''; };
    const BADGE = { human: 'Human check', interactive: 'Code or puzzle', error: 'Could not read', paywall: 'Payment card', rate: 'Busy', covered: 'Sister site', gone: 'Closed down', notscanned: 'Not scanned', clean: 'Clean', removed: 'Removed', index: 'Search hit' };
    const THEAD = '<div class="thead trow" aria-hidden="true"><span>Site</span><span>Person</span><span>Status</span><span>What Unlist saw</span><span></span></div>';
    const simple = ([p, s, st], btn, b, note) => `<div class="blitz trow"><span class="c-site nm"><b>${h(s.name)}</b><small>${h(s.domain || '')}</small></span><span class="c-person">${h(A.short(p))}</span><span class="c-status"><span class="badge t-${TILE_OF[b] || 'cant'}">${h(BADGE[b] || b)}</span></span><span class="c-note"><small>${h(note || rowText(b, st))}</small>${stale(st)}${st.feedback ? ` <small class="hint">You reported: “${h(st.feedback.label || st.feedback.choice)}”. <button type="button" class="btn sm" data-act="fb-undo" data-pid="${p.id}" data-sid="${s.id}">Undo</button></small>` : ''}</span><span class="c-act">${btn}</span></div>`;
    /** Sister sites of one company are one row: the company first, its other sites named under it, one button. */
    /** A site whose search asks for a card may still be removable through its company's removal page, which also shows whether the person is listed. */
    const freeRoute = s => { const r = E.optOutRecipe(s), par = r && A.data().sources.find(x => E.recipeFor(x) === r); return par && E.lookupViaRemovalPage(par) ? par : null; };
    const payBtn = x => { const par = freeRoute(x[1]); return (par ? `<button class="btn sm primary" data-act="scan-retry" data-pid="${x[0].id}" data-sid="${par.id}" title="Opens ${h(par.name)}’ removal page, which shows whether you are listed">Look up on removal page</button> ` : '') + `<button class="btn sm ${par ? '' : 'primary'}" data-act="open-src" data-pid="${x[0].id}" data-sid="${x[1].id}">${par ? 'Manual steps' : 'Opt-out and email steps'}</button>`; };
    const payNote = x => { const par = freeRoute(x[1]); return par ? `The search asks for a payment card – never pay. The removal page of ${par.name} covers this company and shows whether you are listed.` : ''; };
    /** Sites with their own free opt-out page: one row and one request per site, whatever the search said. */
    const ownRows = []; for (const p of people) for (const s of A.data().sources) { if (!E.ownOptOut(s) || !passes([p, s, A.getSt(p.id, s.id)]) || A.getSt(p.id, s.id).req) continue; ownRows.push([p, s, A.getSt(p.id, s.id)]); }
    const isOwn = x => !!E.ownOptOut(x[1]);
    cat.paywall = cat.paywall.filter(x => !isOwn(x)); cat.covered = cat.covered.filter(x => !isOwn(x));
    const ownRow = ([p, s, st]) => {
      const o = E.ownOptOut(s), d = `data-pid="${p.id}" data-sid="${s.id}"`, listed = st.s === 'found';
      const status = listed ? ['found', 'Listed'] : o.paidSearch ? ['cant', 'Didn’t Search (Paid)'] : ['cant', 'Not checked'];
      const note = listed ? 'Found by the scan.' : o.paidSearch ? 'Search unavailable (paid service).' : 'Not searched on its own.';
      return `<div class="blitz trow ownrow" data-own="${h(s.id)}"><span class="c-site nm"><b>${h(s.name)}</b><small>${h(s.domain || '')}${o.operator ? ' · ' + h(o.operator) : ''}</small></span><span class="c-person">${h(A.short(p))}</span><span class="c-status"><span class="badge t-${status[0]}">${status[1]}</span></span><span class="c-note"><small>${h(note)}</small></span><span class="c-act"><button class="btn sm primary" data-act="own-optout" ${d}>Opt out</button><button class="btn sm" data-act="own-done" ${d}>Completed</button></span></div>`;
    };
    const ownDone = ([p, s, st]) => `<div class="blitz trow ownrow" data-own-done="${h(s.id)}"><span class="c-site nm"><b>${h(s.name)}</b><small>${h(s.domain || '')}</small></span><span class="c-person">${h(A.short(p))}</span><span class="c-status"><span class="badge t-pending">Requested</span></span><span class="c-note"><small>You marked the opt-out completed on ${new Date(st.req.t).toLocaleDateString()}.</small></span><span class="c-act"><button class="btn sm" data-act="own-undo" data-pid="${p.id}" data-sid="${s.id}">Undo</button></span></div>`;
    const pendRow = x => isOwn(x) && x[2].req && x[2].req.via === 'own-form' && !(x[2].listings || []).some(l => !l.dismissed) ? ownDone(x) : row(x);
    const ownHtml = () => ownRows.length && (!sel || ['cant', 'pending'].includes(sel)) ? `<h3 class="cathead" id="sec-own">Paid search sites</h3><div class="card nopad table">${THEAD}${ownRows.map(ownRow).join('')}</div>` : '';
    const famRows = (rows, btn, b, note) => {
      const gs = new Map(); rows.forEach(x => { const k = x[0].id + '|' + E.familyOf({ source: x[1] }); (gs.get(k) || gs.set(k, []).get(k)).push(x); });
      return [...gs.values()].map(g => {
        if (g.length === 1) return simple(g[0], btn(g[0]), b, note && note(g[0]));
        const txt = x => rowText(b, x[2]), lead = g.find(x => !/^same company as/i.test(txt(x))), par = lead ? '' : ((/^same company as (.+?)(,| –| - |$)/i.exec(txt(g[0])) || [])[1] || '');
        const rest = g.filter(x => x !== lead), [p, , st] = lead || g[0];
        const title = lead ? `${h(lead[1].name)} <span class="more">+ ${rest.length} sister site${rest.length === 1 ? '' : 's'}</span>` : `${h(par || 'One company')} <span class="more">– ${g.length} sister sites</span>`;
        return `<div class="blitz trow famrow"><span class="c-site nm"><b>${title}</b><small>${rest.map(x => h(x[1].name)).join(' · ')}</small></span><span class="c-person">${h(A.short(p))}</span><span class="c-status"><span class="badge t-${TILE_OF[b] || 'cant'}">${h(BADGE[b] || b)}</span></span><span class="c-note"><small>${h(lead && note && note(lead) ? note(lead) : lead ? txt(lead) : `Same company as ${par || 'another site'} – checking ${par || 'it'} is enough`)}</small></span><span class="c-act">${lead ? btn(lead) : ''}</span></div>`;
      }).join('');
    };
    const list = () => `<div class="filters" role="group" aria-label="Filter the list"><label class="inline">Person <select data-change="scan-f" data-k="person" aria-label="Person"><option value="">everyone</option>${people.map(p => `<option value="${p.id}" ${V0.person === p.id ? 'selected' : ''}>${h(A.short(p))}</option>`).join('')}</select></label>
          <label class="inline">Risk <select data-change="scan-f" data-k="tier" aria-label="Risk"><option value="">any</option>${[[1, 'highest'], [2, 'high'], [3, 'medium'], [4, 'lower']].map(([n, l]) => `<option value="${n}" ${V0.tier === String(n) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <label class="inline">Removal <select data-change="scan-f" data-k="mode" aria-label="Removal kind"><option value="">any</option><option value="auto" ${V0.mode === 'auto' ? 'selected' : ''}>automatic</option><option value="manual" ${V0.mode === 'manual' ? 'selected' : ''}>by hand</option></select></label>
          <label class="inline">Sort <select data-change="scan-f" data-k="sort" aria-label="Sort order">${[['risk', 'risk'], ['site', 'site name'], ['person', 'person'], ['status', 'status'], ['scanned', 'last scanned']].map(([k, l]) => `<option value="${k}" ${V0.sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
        <p class="hint"><span id="shown-count">${shown} of ${total} shown</span>${sel || V0.person || V0.tier || V0.mode || V0.sort !== 'risk' ? ` <button type="button" class="btn sm" data-act="scan-clear">Clear filters</button>` : ''}</p>
      ${show('found') && cat.found.length ? `<div class="row between"><h3 class="cathead">Found – your details are published here${risky ? ` <small>${risky} high risk: these show a home address or phone number to anyone for free. They are listed first.</small>` : ''}</h3>${auto ? `<button class="btn primary" data-act="remove-all" ${S.job && S.job.busy || !gateOk() ? 'disabled' : ''} ${gateOk() ? '' : `title="${h(GATE_TIP)}" aria-describedby="gate-note"`}>⚡ Remove all ${auto} automatically${testMode() ? ' (test only)' : ''}</button>` : ''}</div>${auto ? `<p class="hint" id="removal-plan">${h(planText(removalPlan()))}</p>` : ''}${auto && !gateOk() ? `<p class="callout small" id="gate-note">“Remove all” is switched off until one removal has been tested. Press “Test first – nothing is sent” on a listing, check the form in the tab, and answer “Looks right”.</p>` : ''}${emailNote(people.filter(p => cat.found.some(x => x[0].id === p.id)))}<div class="card nopad">${cat.found.map(x => row(x)).join('')}</div>` : ''}
      ${show('review') && cat.review.length ? `<h3 class="cathead">Possible matches <small>Same name, but nothing else to go on. Tell Unlist whether each one is you.</small></h3><div class="card nopad">${cat.review.map(x => row(x)).join('')}</div>` : ''}
      ${show('pending') && cat.pending.length ? `<h3 class="cathead">Removal requested <small>A request is not a removal. Scan again after 3 days and after 2 weeks – Unlist marks a listing removed only when a scan no longer finds it.</small></h3><div class="card nopad">${cat.pending.map(pendRow).join('')}</div>` : ''}
      ${show('removed') && cat.removed.length ? `<h3 class="cathead">Removed <small>A scan after your request no longer finds these listings.</small></h3><div class="card nopad table">${THEAD}${cat.removed.map(x => simple(x, `<button class="btn sm" data-act="scan-view" data-pid="${x[0].id}" data-sid="${x[1].id}" title="Opens the site and searches again in a tab you can see. The tab stays open.">View on site ↗</button>`, 'removed')).join('')}</div>` : ''}
      ${show('human') && cat.human.length ? `<h3 class="cathead" id="sec-human">Needs you <small>These sites wanted a human check. Open each one, pass the check, and Unlist reads the page. Rows marked “removal page” have no public search: Unlist looks you up on the site’s own removal page, which only searches and removes nothing.</small></h3><div class="card nopad table">${THEAD}${cat.human.map(x => simple(x, `<button class="btn sm primary" data-act="scan-retry" data-pid="${x[0].id}" data-sid="${x[1].id}">${E.lookupViaRemovalPage(x[1]) ? 'Look up on removal page' : 'Open and retry'}</button> <button class="btn sm" data-act="open-src" data-pid="${x[0].id}" data-sid="${x[1].id}">Manual steps</button>`, 'human')).join('')}</div>` : ''}
      ${show('interactive') && cat.interactive.length ? (() => {
        const keys = new Set(cat.interactive.map(x => x[0].id + '|' + x[1].id)), child = x => x[1].coveredBy && keys.has(x[0].id + '|' + x[1].coveredBy);
        const parents = cat.interactive.filter(x => !child(x)).sort((a, b) => A.tierOf(a[1]) - A.tierOf(b[1]));
        return `<h3 class="cathead" id="sec-interactive">Can be checked with you <small>These sites ask for a CAPTCHA or send a code to your email, so Unlist cannot search them alone. Press “Check now”: a bar on the site’s page tells you what to type. Sister sites of the same company are covered by checking the first one.</small></h3><div class="card nopad table">${THEAD}${parents.map(x => simple(x, `<button class="btn sm primary" data-act="scan-retry" data-pid="${x[0].id}" data-sid="${x[1].id}">Check now</button>`, 'interactive')
          + cat.interactive.filter(c => child(c) && c[0].id === x[0].id && c[1].coveredBy === x[1].id).map(c => `<div class="blitz" style="margin-left:28px"><span class="nm"><b>${h(c[1].name)}</b> <small>same company as ${h(x[1].name)} – checking it is enough</small></span></div>`).join('')).join('')}</div>`; })() : ''}
      ${show('error') && cat.error.length ? `<h3 class="cathead" id="sec-error">Could not be read <small>The site changed or needs more details. Check these by hand.</small></h3><div class="card nopad table">${THEAD}${cat.error.map(x => simple(x, `<button class="btn sm primary" data-act="scan-retry" data-pid="${x[0].id}" data-sid="${x[1].id}">Open and retry</button> <button class="btn sm" data-act="open-src" data-pid="${x[0].id}" data-sid="${x[1].id}">Manual steps</button>`, 'error')).join('')}</div>` : ''}
      ${ownHtml()}
      ${show('paywall') && cat.paywall.length ? `<h3 class="cathead">Asks for a payment card <small>These sites show an “authorization hold” or card form before they show search results. Do not pay; Unlist never types into such fields. Use the company’s removal page or email instead.</small></h3><div class="card nopad table">${THEAD}${famRows(cat.paywall, payBtn, 'paywall', payNote)}</div>` : ''}
      ${show('covered') && cat.covered.length ? `<h3 class="cathead">Same company and page <small>Nothing for you to do here. These sites appear to share one database, and Unlist read only the first of each group. Whether one removal covers all of them is not confirmed – Unlist re-checks each one after a removal.</small></h3><div class="card nopad table">${THEAD}${famRows(cat.covered, () => '', 'covered')}</div>` : ''}
      ${show('rate') && cat.rate.length ? `<h3 class="cathead">Rate-limited – try later <small>These sites refused too many requests or are not responding. Unlist tries them again after a cooldown. Nothing to do now.</small></h3><div class="card nopad table">${THEAD}${cat.rate.map(x => simple(x, `<button class="btn sm" data-act="open-src" data-pid="${x[0].id}" data-sid="${x[1].id}">Manual steps</button>`, 'rate')).join('')}</div>` : ''}
      ${show('notscanned') && cat.notscanned.length ? `<h3 class="cathead">Not scanned yet <small>Press Start scan to check these.</small></h3><div class="card nopad table">${THEAD}${cat.notscanned.map(x => simple(x, '', 'notscanned')).join('')}</div>` : ''}
      ${show('clean') && cat.clean.length ? `<h3 class="cathead">Clean <small>Scanned and not found.</small></h3><div class="card nopad table">${THEAD}${cat.clean.map(x => simple(x, `<button class="btn sm" data-act="scan-view" data-pid="${x[0].id}" data-sid="${x[1].id}" title="Opens the site and searches again in a tab you can see. The tab stays open.">View on site ↗</button>`, 'clean')).join('')}</div>` : ''}
      ${show('index') && cat.index.length ? `<h3 class="cathead">Hits from the search-engine check <small>Evidence of a listing, not proof.</small></h3><div class="card nopad table">${THEAD}${cat.index.map(x => simple(x, '', 'index')).join('')}</div>` : ''}
      ${show('gone') && cat.gone.length ? `<h3 class="cathead">No longer operating <small>${T.goneSites} ${sites(T.goneSites)}. These sites showed a takeover notice, a parked page or did not load. Nothing to remove. Unlist checks them again on every scan in case they come back.</small></h3><div class="card nopad table">${THEAD}${cat.gone.map(x => simple(x, '', 'gone')).join('')}</div>` : ''}`;
    return `<h1>Scan</h1>
      ${testMode() ? `<p class="callout warnbox" id="testmode-banner" role="status"><b>Removal test mode is on.</b> Unlist fills in the forms but never presses the final Send button, so nothing is sent to any site. Turn it off in Tools when you are ready to send requests.</p>` : ''}
      ${S.access ? '' : `<section class="card"><h2>Firefox needs your permission to read the people-search sites</h2><p class="hint">Unlist only touches the sites on its list. Your browser asks you once to allow that.</p><div class="row"><button class="btn primary" data-act="grant-access">Allow access to the sites</button></div></section>`}
      <section class="card"><p class="lead">Unlist will open a second browser window to search. Please don’t touch that window while the scan is in progress.</p>
        ${people.map(p => ({ p, n: jobs.filter(j => j.person.id === p.id && E.needsPlace(j.source)).length, m: jobs.filter(j => j.person.id === p.id).length })).filter(x => x.n && !(x.p.addresses || []).some(a => a.city && a.state)).map(x => `<p class="callout warnbox"><b>${h(A.short(x.p))}</b> has no city and state: ${x.n} of ${x.m} sites search by location and will be skipped. Add them in Family.</p>`).join('')}
        ${noAge.length ? `<p class="callout warnbox">Add a birth year for ${noAge.map(h).join(', ')} (Family tab). Several sites search by age and matching is far more accurate with it.</p>` : ''}
        <div class="row"><label class="inline"><input type="radio" name="deep" data-change="scan-mode" value="0" ${S.deep ? '' : 'checked'} ${S.running ? 'disabled' : ''}> Quick</label>
          <label class="inline"><input type="radio" name="deep" data-change="scan-mode" value="1" ${S.deep ? 'checked' : ''} ${S.running ? 'disabled' : ''}> Deep (every spelling and past city, slower)</label></div>
        <div class="row">${S.running ? `<button class="btn" data-act="scan-stop">Stop scan</button>` : `<button class="btn primary big" data-act="scan-start">${A.state.settings.lastScan ? 'Scan again' : 'Start scan'}</button>`}
          ${A.state.settings.lastScan && !S.running ? `<span class="hint">Last full scan ${ago(A.state.settings.lastScan)}</span>` : ''}</div>
        ${tilesHtml(T, 'scan-tile', sel)}
        <p class="hint" id="scan-sum">${T.total} check${T.total === 1 ? '' : 's'} · ${T.people} ${T.people === 1 ? 'person' : 'people'} × ${T.sites} sites</p>
        ${S.running ? progressHtml() : ''}
      </section>
      ${S.cooling && !S.running ? `<p class="callout warnbox">${S.cooling} site${S.cooling === 1 ? ' was' : 's were'} skipped because they refused too many requests a short while ago. Unlist tries them again after the cooldown (a few hours).</p>` : ''}
      ${doneCard(people, T)}${jobHtml()}${confirmTop()}
      ${hasResults && !S.running ? summaryHtml(people, T) : ''}
      <div class="row"><button type="button" class="btn" data-act="scan-expand" aria-expanded="${expanded}" aria-controls="scan-list">${expanded ? 'Hide the list of sites' : 'Show all sites'}</button></div>
      ${expanded ? `<div id="scan-list">${list()}</div>` : ''}
      <section class="card"><h2>Search engines <small>(optional)</small></h2>
        <p class="hint">Optional: look on Bing and DuckDuckGo for the sites Unlist can’t read. You may have to pass a check.</p>
        <div class="row">${S.idx ? `<button class="btn" data-act="index-stop">Stop</button><span class="hint"><span class="spin"></span>${S.idx.done} of ${S.idx.total} sites asked. Leave the tab open.</span>` : `<button class="btn" data-act="index-run" ${S.running ? 'disabled' : ''}>Scan Search Engines</button>`}
        ${idxSites.size ? `<button type="button" class="link" data-act="scan-tile" data-k="index">${idxSites.size} ${idxSites.size === 1 ? 'site' : 'sites'} with a search-engine hit</button>` : ''}</div>
        ${S.idxMsg ? `<p class="hint">${h(S.idxMsg)}</p>` : ''}</section>
      ${!S.running && A.state.people.some(p => A.data().sources.some(s => { const t = A.getSt(p.id, s.id); return t.scan || t.listings || t.req || t.lastRemoval; })) ? reportHtml() : ''}
      <p class="hint">Sites Unlist cannot read automatically (and search engines, marketing brokers, social media) are in the <button class="link" data-act="nav" data-v="sweep">Sweep</button>.</p>`;
  }
  function toolsHtml() {
    if (!E.available) return '';
    return `<section class="card"><h2>Scan report</h2><p class="hint">Diagnostic summary of your last scan to send when something looks wrong.</p>${S.running ? '' : reportHtml()}</section>
      <section class="card"><h2>Removal test mode</h2><p class="hint">When this is on, every removal is only a test: Unlist opens the form and fills it in as it would for real, outlines the button it would press, and stops. Nothing is sent to any site.</p>
        <label class="inline"><input type="checkbox" data-change="testmode" ${testMode() ? 'checked' : ''}> Removal test mode (never press the final Send button)</label></section>
      <section class="card"><h2>Global Privacy Control</h2><p class="hint">Sends every website you visit a “do not sell or share my personal information” signal (the <code>Sec-GPC</code> header). Businesses covered by California, Colorado, Connecticut and several other state laws must honour it. Needs permission to add the header on all sites.</p>
        <label class="inline"><input type="checkbox" data-change="gpc" ${S.gpc ? 'checked' : ''}> Send the Global Privacy Control signal</label>${S.gpc && !E.gpcJsOk() ? `<p class="hint">This browser cannot set the page-level flag, so only the header is sent.</p>` : ''}</section>
      <section class="card"><h2>Re-scan reminder</h2><p class="hint">Brokers re-list people when they buy new records. Unlist can remind you to scan again.</p>
        <label class="inline">Remind me <select data-change="reminder">${[[0, 'never'], [30, 'every month'], [60, 'every 2 months'], [90, 'every 3 months']].map(([d, l]) => `<option value="${d}" ${S.reminder == d ? 'selected' : ''}>${l}</option>`).join('')}</select></label></section>`;
  }

  /* ---------- events ---------- */
  const act2 = d => d.act !== 'em-resend' && d.act !== 'em-paste' || !busyMsg();
  function onAction(d) {
    switch (d.act) {
      case 'scan-tile': { const v = viewState(); v.tile = v.tile === d.k ? '' : d.k; if (v.tile) v.expanded = true; saveView(v, !!v.tile); return true; }
      case 'scan-expand': { const v = viewState(); v.expanded = !v.expanded; saveView(v); return true; }
      case 'own-optout': removeOne(d.pid, d.sid, null, false, false, {}); break;
      case 'own-done': { markRequested(A.person(d.pid), A.src(d.sid), null, { state: 'requested', via: 'own-form' }); A.save(); A.toast('Moved to “Removal requested”.'); A.render(true); break; }
      case 'own-undo': { const st = A.getSt(d.pid, d.sid), ls = st.listings || []; ls.forEach(l => { l.requestedAt = undefined; }); A.setSt(d.pid, d.sid, { listings: ls, req: undefined }, true); recompute(d.pid, d.sid); A.save(); A.render(true); break; }
      case 'grp-site': { const v = viewState(); v.tile = 'found'; v.person = d.pid || ''; v.expanded = true; saveView(v, true); setTimeout(() => { const el = document.querySelector(`.listing [data-sid="${d.sid}"][data-pid="${d.pid}"]`); if (el) (el.closest('.listing') || el).scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 150); return true; }
      case 'scan-focus': { const v = viewState(); v.tile = d.k; v.person = d.pid || ''; v.expanded = true; saveView(v, true); return true; }
      case 'scan-clear': { const v = viewState(); saveView({ tile: '', person: '', tier: '', mode: '', sort: 'risk', expanded: v.expanded }); return true; }
      case 'scan-queue': runQueue(queueFor('both', d.pid)); return true;
      case 'scan-rate': { const now = Date.now(), only = new Set(tally(d.pid ? [A.person(d.pid)] : A.state.people).by.rate.filter(x => ((x[2].scan && x[2].scan.cooldownUntil) || 0) <= now).map(x => key(x[0].id, x[1].id))); if (only.size && !S.running) start(A.state.people, only); return true; }
      case 'index-run': checkEngines(); return true;
      case 'index-stop': if (S.handle) S.handle.cancel(); return true;
      case 'grant-access': E.requestHostAccess().then(v => { S.access = v; A.render(true); }); return true;
      case 'scan-start': case 'scan-go': if (!S.access) { E.hostAccess().then(v => { S.access = v; A.render(true); }); return true; } start(A.state.people); return true;
      case 'scan-results': { S.quickDone = false; A.render(true); const t = document.querySelector('.sum, .sents, #scan-sum'); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); return true; }
      case 'scan-deeper': if (!S.running) start(A.state.people, null, true); return true;
      case 'scan-stop': S.stopped = true; if (S.handle) S.handle.cancel(); return true;
      case 'index-retry': retryIndex(d.pid, d.sid); return true;
      case 'scan-report': copyReport(); return true;
      case 'scan-retry': retry(d.pid, d.sid); return true;
      case 'scan-view': if (!busyMsg() && !S.running) retry(d.pid, d.sid, true); return true;
      case 'fb-undo': undoFeedback(d.pid, d.sid); return true;
      case 'out': markOutcome(d.pid, d.sid, d.k, ''); return true;
      case 'out-undo': undoOutcome(d.pid, d.sid); return true;
      case 'l-confirm': case 'l-dismiss': {
        const st = A.getSt(d.pid, d.sid), l = (st.listings || []).find(x => x.id === d.lid);
        if (l) { if (d.act === 'l-confirm') l.confirmed = true; else l.dismissed = true; A.setSt(d.pid, d.sid, { listings: st.listings }); recompute(d.pid, d.sid); }
        A.render(true); return true;
      }
      case 'l-remove': if (!busyMsg()) removeOne(d.pid, d.sid, d.lid); return true;
      case 'l-test': if (!busyMsg()) removeOne(d.pid, d.sid, d.lid, false, false, { dry: true }); return true;
      case 'send-go': if (S.confirm) { const c = S.confirm; S.confirm = null; c.resolve(true); refresh(true); } return true;
      case 'send-cancel': if (S.confirm) { const c = S.confirm; S.confirm = null; c.resolve(false); refresh(true); } return true;
      case 'em-clicked': case 'em-later': case 'em-resend': case 'em-paste': if (act2(d)) emailAct(d.act, d); return true;
      case 'l-again': if (!busyMsg()) removeOne(d.pid, d.sid, d.lid, false, true); return true;
      case 'remove-all': if (!busyMsg()) removeAll(); return true;
      case 'job-stop': if (S.job) { S.job.stop = true; } if (S.q) S.q.stop = true; A.render(true); return true;
      case 'job-close': S.job = null; A.render(true); return true;
    }
    return false;
  }
  const viewState = () => Object.assign({ tile: '', person: '', tier: '', mode: '', sort: 'risk', expanded: false }, A.state.settings.scanView || {});
  function saveView(v, scroll) { A.state.settings.scanView = v; A.save(); A.render(true); if (scroll) setTimeout(() => { const el = document.getElementById('scan-list'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); }, 0); } // A.save keeps nothing on disk in a private session
  function onChange(d, el) {
    switch (d.change) {
      case 'scan-mode': S.deep = el.value === '1'; return true;
      case 'out-pick': if (el.value) markOutcome(d.pid, d.sid, d.k, el.value); return true;
      case 'scan-f': { const v = viewState(); v[d.k] = el.value; saveView(v); return true; }
      case 'gpc': E.setGpc(el.checked).then(v => { S.gpc = v; A.render(true); }); return true;
      case 'reminder': S.reminder = +el.value; E.setReminder(S.reminder); return true;
      case 'testmode': SET().testMode = !!el.checked; A.save(); A.render(true); return true;
    }
    return false;
  }
  /* ---------- outcomes you set by hand (from the bar on a page you opened, or from the row): identical, undoable, recorded, never shown as "Removed" ---------- */
  const OUT = {
    sent: { label: 'I sent the removal request', say: 'Saved. Unlist will check this site again in 3 days and in 2 weeks.' },
    'site-removed': { label: 'The site says it’s removed', say: 'Saved. Unlist will confirm on the next scan.' },
    'waiting-email': { label: 'Waiting for a confirmation email', say: 'Click the link in that email to finish. Unlist will remind you tomorrow.' },
    'not-listed': { label: 'I’m not listed here', say: 'Saved. Unlist will check this site again on the next scan.' },
    'not-me': { label: 'This listing isn’t me', say: 'Saved. That listing is hidden.' },
    blocked: { label: 'The site wants payment, an ID or an account', say: 'Don’t pay. Use the email request instead.', subs: { card: 'a payment card', id: 'a photo ID', account: 'creating an account', phone: 'a phone call' } },
    broken: { label: 'The form didn’t work / the page is broken', say: 'Saved. Use the email request instead.' },
    snooze: { label: 'Remind me later', say: 'Saved. Unlist will remind you.', subs: { 1: 'tomorrow', 3: 'in 3 days', 7: 'in 1 week' } },
    skip: { label: 'Skip this site', say: 'Skipped. You can bring it back from the row.' }
  };
  const OUT_KEYS = ['sent', 'site-removed', 'waiting-email', 'not-listed', 'not-me', 'blocked', 'broken', 'snooze', 'skip'];
  /** Apply one outcome to a person x site row. Returns the sentence to show. */
  function markOutcome(pid, sid, choice, sub, o) {
    o = o || {}; const person = A.person(pid), source = A.src(sid), def = OUT[choice]; if (!person || !source || !def) return '';
    const st = A.getSt(pid, sid), now = Date.now();
    const m = { at: now, choice, sub: sub || '', label: def.label, note: scrub(String(o.note || '').slice(0, 200)), prev: { s: st.s, scan: st.scan, req: st.req, skipped: st.skipped, snooze: st.snooze } };
    const patch = { manual: m };
    if (choice === 'sent' || choice === 'site-removed' || choice === 'waiting-email') { patch.s = 'requested'; patch.req = { t: now, via: 'manual', byYou: true, awaitingEmail: choice === 'waiting-email', note: choice === 'site-removed' ? 'site confirmed removal' : '' }; }
    if (choice === 'sent' || choice === 'site-removed') if (E.setVerifyReminders) E.setVerifyReminders();
    if (choice === 'waiting-email' && E.remind) E.remind(`unlist-snooze-${pid}-${sid}`, 1);
    if (choice === 'not-listed') patch.s = 'notfound';
    if (choice === 'not-me') { const ls = st.listings || []; m.dismissed = ls.filter(l => !l.dismissed && !l.confirmed && (!o.lid || l.id === o.lid)).map(l => l.id); ls.forEach(l => { if (m.dismissed.includes(l.id)) l.dismissed = true; }); patch.listings = ls; }
    if (choice === 'blocked') patch.scan = { state: 'paywall', detail: `You reported: this site wants ${def.subs[sub] || 'payment, an ID or an account'}`, t: now };
    if (choice === 'broken') patch.scan = { state: 'error', detail: 'You reported that this page did not work', t: now, diag: { snippet: scrub(String(o.snippet || '')).slice(0, 160) } };
    if (choice === 'snooze') { const d = +sub || 1; patch.snooze = now + d * 864e5; if (E.remind) E.remind(`unlist-snooze-${pid}-${sid}`, d); }
    if (choice === 'skip') patch.skipped = true;
    A.setSt(pid, sid, patch, true); if (choice === 'not-me') recompute(pid, sid);
    A.save(); A.render(true);
    return def.say;
  }
  function undoOutcome(pid, sid) {
    const st = A.getSt(pid, sid), m = st.manual; if (!m) return;
    const patch = { manual: undefined, s: m.prev.s, scan: m.prev.scan, req: m.prev.req, skipped: m.prev.skipped, snooze: m.prev.snooze };
    if (m.dismissed) { const ls = st.listings || []; ls.forEach(l => { if (m.dismissed.includes(l.id)) l.dismissed = false; }); patch.listings = ls; }
    A.setSt(pid, sid, patch, true); if (m.dismissed) recompute(pid, sid);
    try { chrome.alarms.clear(`unlist-snooze-${pid}-${sid}`); } catch (e) {}
    A.save(); A.render(true);
  }
  /** The outcome menu shown on a row (the same choices as in the bar). */
  function outcomeHtml(p, s, st) {
    if (st.manual) { const m = st.manual, d = new Date(m.at).toLocaleDateString(), sub = m.sub && OUT[m.choice].subs ? ' (' + OUT[m.choice].subs[m.sub] + ')' : '';
      return `<p class="callout">You reported on ${h(d)}: ${h(m.label)}${h(sub)}${m.choice === 'snooze' && st.snooze ? '. You’ll be reminded on ' + h(new Date(st.snooze).toLocaleDateString()) : ''}. This is your report – Unlist has not verified it. <button class="btn sm" data-act="out-undo" data-pid="${p.id}" data-sid="${s.id}">Undo</button></p>`; }
    return `<details class="hint"><summary>I did something on this site by hand</summary><div class="row">${OUT_KEYS.filter(k => k !== 'not-me').map(k => OUT[k].subs ? `<label class="inline">${h(OUT[k].label)} <select data-change="out-pick" data-k="${k}" data-pid="${p.id}" data-sid="${s.id}"><option value="">choose…</option>${Object.entries(OUT[k].subs).map(([v, l]) => `<option value="${v}">${h(l)}</option>`).join('')}</select></label>` : `<button class="btn sm" data-act="out" data-k="${k}" data-pid="${p.id}" data-sid="${s.id}">${h(OUT[k].label)}</button>`).join('')}</div></details>`;
  }
  /* ---------- the Unlist bar in broker tabs talks back: Try again, Back to Unlist, "Wrong?" feedback ---------- */
  function storeFeedback(m, sender) {
    const person = A.person(m.pid), source = A.src(m.sid); if (!person || !source) return;
    const st = A.getSt(m.pid, m.sid);
    const fb = { at: Date.now(), state: String(m.state || '').slice(0, 30), choice: String(m.choice || '').slice(0, 30), label: String(m.label || '').slice(0, 60), note: scrub(String(m.note || '').slice(0, 200)),
      url: scrub(String(m.url || '').split(/[?#]/)[0].slice(0, 120)), snippet: scrub(String(m.snippet || '')).slice(0, 160), prev: { s: st.s, scan: st.scan } };
    if (m.choice === 'listing-here') { // you say a listing is shown: never leave this row in "clean"
      A.setSt(m.pid, m.sid, { feedback: fb, s: st.s === 'notfound' ? 'unchecked' : st.s, scan: { state: 'unsure', detail: 'You say a listing is shown on this page – check by hand', t: Date.now() } }, true);
    } else if (m.choice === 'not-me') {
      const ls = st.listings || []; fb.dismissed = ls.filter(l => !l.dismissed && !l.confirmed).map(l => l.id); ls.forEach(l => { if (fb.dismissed.includes(l.id)) l.dismissed = true; });
      A.setSt(m.pid, m.sid, { feedback: fb, listings: ls }, true); recompute(m.pid, m.sid);
    } else A.setSt(m.pid, m.sid, { feedback: fb }, true);
    if ((m.state === 'dry' || m.state === 'sent') && m.lid) { // "Something is wrong" in the tab of a test or a sent request
      const ls = A.getSt(m.pid, m.sid).listings || [], l = ls.find(x => x.id === m.lid);
      if (l) { if (m.state === 'dry' && l.dryRun) { l.dryRun.ok = undefined; l.dryRun.problem = true; l.dryRun.note = fb.label + (fb.note ? ' – ' + fb.note : ''); } else l.runVerdict = 'problem'; A.setSt(m.pid, m.sid, { listings: ls }, true); }
    }
    if (m.choice === 'no-check' && sender && sender.tab) { // read this page again, ignoring the human-check signal
      const job = jobsFor([person]).find(j => j.source.id === m.sid);
      if (job) { S.rows[key(m.pid, m.sid)] = 'running'; E.scanInteractive(job, { deep: S.deep, tabId: sender.tab.id, ignoreWall: true }).then(res => { delete S.rows[key(m.pid, m.sid)]; applyResult(job, res); A.save(); refresh(true); }); }
    }
    A.save(); refresh(true);
  }
  function undoFeedback(pid, sid) {
    const st = A.getSt(pid, sid), fb = st.feedback; if (!fb) return;
    const patch = { feedback: undefined };
    if (fb.choice === 'listing-here' && fb.prev) { patch.s = fb.prev.s; patch.scan = fb.prev.scan; }
    if (fb.dismissed) { const ls = st.listings || []; ls.forEach(l => { if (fb.dismissed.includes(l.id)) l.dismissed = false; }); patch.listings = ls; }
    A.setSt(pid, sid, patch, true); if (fb.dismissed) recompute(pid, sid); A.save(); refresh(true);
  }
  if (E.onBarMessage) E.onBarMessage((m, sender) => {
    if (m.type === 'unlist-retry' && m.pid) retry(m.pid, m.sid);
    else if (m.type === 'unlist-back' && m.pid) { setTimeout(() => { const el = document.querySelector(`[data-pid="${m.pid}"][data-sid="${m.sid}"]`); if (el) { el.scrollIntoView({ block: 'center' }); el.focus && el.focus(); } }, 200); }
    else if (m.type === 'unlist-feedback' && m.pid) storeFeedback(m, sender);
    else if (m.type === 'unlist-verdict' && m.pid) storeVerdict(m, sender);
    else if (m.type === 'unlist-outcome' && m.pid && m.sid) { // an outcome picked in the bar of a page you opened from Unlist
      const say = markOutcome(m.pid, m.sid, m.choice, m.sub, { lid: m.lid, note: m.note, snippet: m.snippet });
      if (sender && sender.tab && E.setStatus && !m.also) {
        const also = A.state.people.filter(q => q.id !== m.pid && ['unchecked', 'found', 'review'].includes(A.getSt(q.id, m.sid).s)).map(q => ({ pid: q.id, label: A.short(q) }));
        E.setStatus(sender.tab.id, { mode: 'done', kind: 'done', site: (A.src(m.sid) || {}).name, pid: m.pid, sid: m.sid, text: say + (['blocked', 'broken'].includes(m.choice) ? ' [Open email request] is in the Unlist tab.' : ''), buttons: ['close', 'back'], also, lastChoice: m.choice, lastSub: m.sub });
      }
    }
  });
  /** What the tabs say, mirrored here: pages that cannot show the bar (about:blank, error pages) never leave you guessing. */
  S.live = {};
  const liveText = () => Object.values(S.live).filter(x => x && x.mode !== 'done').map(x => (x.mode === 'action' ? 'Needs you: ' : '') + String(x.text || '').replace(/,? \{[sn]\} s\b/g, '').replace(/\{[sn]\}/g, '').replace(/ ?Please don.t close this tab\.?/, '')).slice(-3).join(' · ');
  if (E.onStatus) E.onStatus((tabId, st) => { S.live[tabId] = st; document.querySelectorAll('.unlist-live').forEach(el => { el.textContent = liveText(); }); document.querySelectorAll('.scan-now').forEach(el => { el.innerHTML = nowItems(); }); });
  try { chrome.tabs.onRemoved.addListener(id => { delete S.live[id]; document.querySelectorAll('.scan-now').forEach(el => { el.innerHTML = nowItems(); }); }); } catch (e) {}
  window.UnlistScanUI = { gaugesHtml, bannerHtml, tally, bucketOf, rowText, TILES, TILE_OF, tilesHtml, BUCKETS, markOutcome, undoOutcome, view, listingsHtml, toolsHtml, onAction, onChange, jobHtml, state: S };
})();
