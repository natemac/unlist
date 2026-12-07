/* Unlist – free, open-source family data-removal helper. Everything stays in this browser. MIT. */
(function () {
  'use strict';
  const V = window.UnlistVariants;
  const STORE_KEY = 'unlist.state.v1', SRC_KEY = 'unlist.sources.override';

  const CATS = {
    'search-engine':    { label: 'Search engines & maps', w: 4, kind: 'action', blurb: 'What shows up when someone searches your name.' },
    'people-search':    { label: 'People-search sites', w: 3, kind: 'listing', blurb: 'Sites that publish your address, phone, age and relatives.' },
    'background-check': { label: 'Background-check sites', w: 3, kind: 'listing', blurb: 'Paid report sites built from public records.' },
    'phone-lookup':     { label: 'Phone lookup sites', w: 2, kind: 'listing', blurb: 'Reverse phone directories and caller-ID apps.' },
    'address-lookup':   { label: 'Address lookup sites', w: 2, kind: 'listing', blurb: 'Sites that list who lives at an address.' },
    'universal':        { label: 'One-shot opt-outs & protections', w: 4, kind: 'action', blurb: 'Single requests that cover many companies at once.' },
    'marketing-broker': { label: 'Marketing & data brokers', w: 2, kind: 'action', blurb: 'Companies that trade your data behind the scenes. You can’t search them – you just tell them to delete.' },
    'social':           { label: 'Social media & accounts', w: 2, kind: 'action', blurb: 'Lock down public profiles and stop search engines indexing them.' },
    'public-record':    { label: 'Public records & overlooked places', w: 1, kind: 'action', blurb: 'Things most people never think to check.' }
  };
  const CAT_ORDER = Object.keys(CATS);
  const STATUS = {
    unchecked: { l: 'Not checked', a: 'To do', cls: 'st-un' },
    found:     { l: 'Found – exposed', a: 'To do', cls: 'st-found' },
    review:    { l: 'Possible match – check', a: 'To do', cls: 'st-req' },
    requested: { l: 'Removal requested', a: 'In progress', cls: 'st-req' },
    removed:   { l: 'Removed', a: 'Done', cls: 'st-ok' },
    notfound:  { l: 'Not listed', a: 'Done', cls: 'st-ok' },
    na:        { l: 'Not applicable', a: 'Not applicable', cls: 'st-na' }
  };
  const REQ_LABEL = { 'email-confirm': 'email confirmation', 'phone-verify': 'phone verification', captcha: 'CAPTCHA', 'profile-url': 'your listing’s URL', 'id-upload': 'photo ID', account: 'an account', 'ssn-last4': 'last 4 of SSN', 'california-resident': 'California residency', notarized: 'notarized letter' };

  /* ---------- data ---------- */
  function loadSources() {
    try { const o = JSON.parse(localStorage.getItem(SRC_KEY) || 'null'); if (o && Array.isArray(o.sources) && o.sources.length) return Object.assign({}, window.UNLIST_DATA || {}, o); } catch (e) {}
    return window.UNLIST_DATA || { version: 'none', sources: [] };
  }
  /** Add brokers that only exist as automation recipes, and link sister sites to the company whose opt-out covers them. */
  function augment(data) {
    const R = window.UNLIST_RECIPES; if (!R) return rank(data);
    const bare = d => String(d || '').toLowerCase().replace(/^www\./, '');
    const byDomain = Object.fromEntries(data.sources.map(s => [bare(s.domain), s]));
    for (const b of R.brokers) {
      if (byDomain[b.url]) continue;
      const src = { id: 'r-' + b.url.replace(/[^a-z0-9]+/g, '-'), name: b.name, domain: b.url, category: 'people-search', searchUrl: null, searchUrlPhone: null, optOutUrl: b.optOutUrl, method: 'form', privacyEmail: null,
        requires: [], steps: ['Run the Unlist scan – it searches this site for you.', 'If you are listed, press “Remove automatically”.', 'Without the extension: open the opt-out page, find your record and submit the removal form.'],
        processingTime: b.confirmOptOutScanHours ? 'about ' + Math.round(b.confirmOptOutScanHours / 24) + ' days' : null, coveredBy: null, relists: true,
        notes: b.mirrorSites && b.mirrorSites.length ? 'Same database as: ' + b.mirrorSites.map(m => m.name).join(', ') + '.' : '', sourceUrl: R.source.repo, confidence: 'medium' };
      data.sources.push(src); byDomain[b.url] = src;
    }
    for (const b of R.brokers) { const s = byDomain[b.url], par = b.parent && byDomain[b.parent]; if (s && par && !s.coveredBy && par.id !== s.id) s.coveredBy = par.id; }
    return rank(data);
  }
  /** Attach the risk tier (1 = shows a home address free) from data/priority.json. */
  function rank(data) {
    const P = (data.priority && data.priority.sites) || {};
    for (const s of data.sources) { const pr = P[String(s.domain || '').toLowerCase().replace(/^www\./, '')]; if (pr) { s.tier = pr.tier; s.why = pr.why; s.exposes = pr.exposes || []; } }
    return data;
  }
  let DATA = augment(loadSources());
  const srcById = id => DATA.sources.find(s => s.id === id);
  const kindOf = s => (CATS[s.category] || CATS['public-record']).kind;
  const weightOf = s => (CATS[s.category] || CATS['public-record']).w * (s.tier === 1 ? 2 : s.tier === 2 ? 1.3 : 1);
  const tierOf = s => s.tier || 4;
  const EXPOSES = { fullAddress: 'street address', addressHistory: 'past addresses', phones: 'phone numbers', emails: 'email addresses', relatives: 'relatives', associates: 'associates', age: 'age', cityState: 'town', aliases: 'other names', propertyValue: 'property value', dob: 'date of birth', neighbors: 'neighbours' };
  const riskHtml = s => s.tier === 1 ? '<span class="tag tag-risk" title="Shows a home address or phone number to anyone, free">High risk</span>' : '';
  const STATUS_NOTE = { unstable: 'This site has been changing hands or going offline. If it does not load, skip it and check again next quarter.', gone: 'This site appears to have shut down. If it does not load, mark it “Not applicable”.' };
  // The generic deletion letter only makes sense for brokers and listing sites; others (e.g. map blurring) need a specific message.
  const canDraft = s => !!s.privacyEmail && (s.category === 'marketing-broker' || kindOf(s) === 'listing');
  function autoType(s) {
    if (s.coveredBy && srcById(s.coveredBy)) return 'covered';
    if (canDraft(s) && (s.method === 'email' || s.category === 'marketing-broker')) return 'email';
    return 'guided';
  }

  try { localStorage.removeItem('unlist.private'); } catch (e) {} // 0.4.6 dropped the private-session feature: an old flag is cleared and the saved data is used as normal
  let memoryOnly = false;
  let state = { v: 1, people: [], status: {}, plan: {}, settings: { recheckDays: 90 } };
  try { const s = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); if (s && s.people) state = Object.assign(state, s); }
  catch (e) { memoryOnly = true; }
  function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { memoryOnly = true; } }

  const ui = { sweepCat: 'all', view: 'dashboard', person: null, open: new Set(), variant: {}, addr: {}, filter: { cat: 'all', status: 'all', q: '' }, sweepSkip: new Set(), editing: null, emailOpts: { phones: false, emails: true, past: true }, hideHandled: false, blIncl: false, blSel: new Set(), series: null };

  const key = (pid, sid) => pid + '|' + sid;
  const getSt = (pid, sid) => state.status[key(pid, sid)] || { s: 'unchecked' };
  function setSt(pid, sid, patch, keepTime) {
    const k = key(pid, sid);
    state.status[k] = Object.assign({ s: 'unchecked' }, state.status[k], patch, keepTime ? {} : { t: Date.now() });
    save();
  }
  const person = id => state.people.find(p => p.id === id);
  const curPerson = () => person(ui.person) || state.people[0] || null;
  const fullName = p => [p.first, p.last].filter(Boolean).join(' ');
  /** An entry may have no name: it is then searched by phone number or street address. label() is what to show for any entry. */
  const hasName = p => !!(p.first && p.last);
  const label = p => hasName(p) ? fullName(p) : (p.phones || [])[0] ? (V.phoneVariants(p.phones[0])[0] || p.phones[0]) : ((p.addresses || []).find(a => a.street) || {}).street || 'Unnamed entry';
  const shortName = p => p.first || label(p);
  const daysAgo = t => Math.floor((Date.now() - t) / 864e5);
  function recheckDue(p, s) {
    const st = getSt(p.id, s.id);
    return s.relists && (st.s === 'removed' || st.s === 'notfound') && st.t && daysAgo(st.t) >= (state.settings.recheckDays || 90);
  }

  /* ---------- scoring ---------- */
  function scoreFor(people) {
    let total = 0, earned = 0; const c = { unchecked: 0, found: 0, review: 0, requested: 0, removed: 0, notfound: 0, na: 0, due: 0 };
    people.forEach(p => DATA.sources.forEach(s => {
      const st = getSt(p.id, s.id).s; c[st] = (c[st] || 0) + 1;
      if (st === 'na') return;
      const w = weightOf(s); total += w;
      if (recheckDue(p, s)) { c.due++; earned += w * 0.5; }
      else if (st === 'removed' || st === 'notfound') earned += w;
      else if (st === 'requested') earned += w * 0.6;
    }));
    const checked = c.found + c.review + c.requested + c.removed + c.notfound;
    return { score: total ? Math.round(100 * earned / total) : 0, c, checked, total: checked + c.unchecked };
  }
  const grade = n => n >= 90 ? 'A' : n >= 75 ? 'B' : n >= 55 ? 'C' : n >= 30 ? 'D' : 'F';

  /* ---------- helpers ---------- */
  const h = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slug = s => V.normAddress(s).replace(/'/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const uid = () => Math.random().toString(36).slice(2, 10);
  const ext = (url, label, cls) => `<a class="${cls || 'btn'}" href="${h(url)}" target="_blank" rel="noopener noreferrer">${label} <span aria-hidden="true">↗</span></a>`;

  function ctxFor(p) {
    const vars = V.personNameVariants(p);
    const v = vars[Math.min(ui.variant[p.id] || 0, vars.length - 1)] || { first: p.first || '', last: p.last || '', full: fullName(p) };
    const a = (p.addresses || [])[Math.min(ui.addr[p.id] || 0, Math.max(0, (p.addresses || []).length - 1))] || {};
    return { first: v.first, last: v.last, fullname: v.full, city: a.city || '', state: a.state || '', zip: a.zip || '', street: a.street || '',
      phone: V.phoneDigits((p.phones || [])[0] || ''), email: (p.emails || [])[0] || '', vars };
  }
  /** Fill {tokens}. In the path: lowercase-hyphenated. In the query string: URL-encoded. Returns null if a needed value is missing. */
  function fillUrl(tpl, ctx) {
    if (!tpl) return null;
    let missing = false;
    const qi = tpl.indexOf('?');
    const rep = (part, inQuery) => part.replace(/\{(\w+)\}/g, (m, k) => {
      const val = ctx[k];
      if (val == null || val === '') { missing = true; return ''; }
      return inQuery ? encodeURIComponent(val) : (k === 'phone' || k === 'email' ? encodeURIComponent(val) : slug(val));
    });
    const out = qi < 0 ? rep(tpl, false) : rep(tpl.slice(0, qi), false) + rep(tpl.slice(qi), true);
    return missing ? null : out;
  }
  function googleSite(s, ctx) {
    const names = ctx.vars.filter(v => !v.loose).slice(0, 5).map(v => `"${v.full}"`);
    if (!names.length) return null;
    const q = `site:${s.domain} (${names.join(' OR ')})` + (ctx.state ? ` ${ctx.state}` : '');
    return 'https://www.google.com/search?q=' + encodeURIComponent(q);
  }
  function quickSearches(p) {
    const ctx = ctxFor(p), out = [];
    const names = ctx.vars.filter(v => !v.loose).slice(0, 5).map(v => `"${v.full}"`).join(' OR ');
    const add = (label, q) => out.push({ label, q });
    if (names) add('Name' + (ctx.city ? ' + city' : ''), `(${names})` + (ctx.city ? ` "${ctx.city}"` : ''));
    (p.phones || []).slice(0, 3).forEach(ph => { const f = V.phoneVariants(ph); if (f.length > 1) add('Phone ' + f[0], f.slice(0, 4).map(x => `"${x}"`).join(' OR ')); });
    (p.addresses || []).slice(0, 3).forEach(a => { const sv = V.streetVariants(a.street); if (sv.length) add('Address ' + a.street, '(' + sv.slice(0, 3).map(x => `"${x}"`).join(' OR ') + ')' + (a.city ? ` "${a.city}"` : '')); });
    (p.emails || []).slice(0, 3).forEach(e => add('Email ' + e, `"${e}"`));
    if (names) add('Documents (PDF, spreadsheets)', `(${names}) (filetype:pdf OR filetype:xls OR filetype:xlsx OR filetype:doc)`);
    return out;
  }

  function emailDraft(p, s) {
    const st = getSt(p.id, s.id), o = ui.emailOpts;
    const vars = V.personNameVariants(p).filter(v => !v.loose).map(v => v.full);
    const main = fullName(p), aka = vars.filter(n => n !== main);
    const addrs = (p.addresses || []).filter((a, i) => i === 0 || o.past).map(a => [a.street, a.city, [a.state, a.zip].filter(Boolean).join(' ')].filter(Boolean).join(', '));
    const L = [];
    L.push(`To the Privacy Team at ${s.name},`, '');
    L.push('I am writing to exercise my privacy rights under the laws that apply to me, including (where applicable) the California Consumer Privacy Act as amended by the CPRA, and comparable U.S. state privacy laws.', '');
    L.push('I request that you:');
    L.push('1. Delete all personal information you hold about me, and direct your service providers and any third parties you shared it with to do the same.');
    L.push('2. Opt me out of any sale or sharing of my personal information and of targeted advertising.');
    L.push('3. Remove and suppress any public profile, listing or search result about me so that it is not re-published.');
    L.push('4. Confirm in writing when this has been completed.', '');
    L.push('Details to help you locate my records (to be used only to process this request):');
    L.push('Name: ' + main);
    if (aka.length) L.push('Also appears as: ' + aka.join('; '));
    if (addrs.length) L.push((addrs.length > 1 ? 'Current and past addresses: ' : 'Address: ') + addrs.join(' | '));
    if (o.phones && (p.phones || []).length) L.push('Phone: ' + p.phones.join(', '));
    if (o.emails && (p.emails || []).length) L.push('Email: ' + p.emails.join(', '));
    if (st.url) L.push('Listing URL: ' + st.url);
    L.push('', 'I do not consent to this information being used for any purpose other than fulfilling this request. Please respond within the period required by law (45 days under the CCPA).', '', 'Thank you,', main);
    const subject = `Data deletion and opt-out request – ${main}`, body = L.join('\n');
    return { to: s.privacyEmail, subject, body, mailto: `mailto:${s.privacyEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` };
  }

  /* ---------- shared pieces ---------- */
  function tagHtml(s) { return riskHtml(s) + tagHtml0(s); }
  function tagHtml0(s) {
    const t = autoType(s);
    if (t === 'email') return '<span class="tag tag-auto" title="Unlist writes the request for you – you just press send">⚡ One-click email</span>';
    if (t === 'covered') return `<span class="tag tag-cov">Covered by ${h(srcById(s.coveredBy).name)}</span>`;
    return '<span class="tag tag-man" title="You fill in a form or change a setting; Unlist walks you through it">✋ Guided manual</span>';
  }
  function statusPill(p, s) {
    const st = getSt(p.id, s.id).s, m = STATUS[st];
    if (recheckDue(p, s)) return '<span class="pill st-due">Re-check due</span>';
    return `<span class="pill ${m.cls}">${kindOf(s) === 'action' ? (st === 'found' ? 'To do' : st === 'unchecked' ? 'To do' : st === 'removed' || st === 'notfound' ? 'Done' : m.l) : m.l}</span>`;
  }
  function personPicker() {
    if (state.people.length < 2) return '';
    const cur = curPerson();
    return `<div class="chips" role="tablist" aria-label="Family member">${state.people.map(p =>
      `<button class="chip ${p.id === cur.id ? 'on' : ''}" data-act="pick-person" data-id="${p.id}">${h(shortName(p))}</button>`).join('')}</div>`;
  }
  function variantPicker(p) {
    const ctx = ctxFor(p), addrs = p.addresses || [];
    let out = `<label class="inline">Search as <select data-change="variant" data-id="${p.id}">${ctx.vars.map((v, i) =>
      `<option value="${i}" ${i === (ui.variant[p.id] || 0) ? 'selected' : ''}>${h(v.full)}${v.loose ? ' (possible)' : ''}</option>`).join('')}</select></label>`;
    if (addrs.length > 1) out += ` <label class="inline">in <select data-change="addr" data-id="${p.id}">${addrs.map((a, i) =>
      `<option value="${i}" ${i === (ui.addr[p.id] || 0) ? 'selected' : ''}>${h([a.city, a.state].filter(Boolean).join(', ') || a.street)}</option>`).join('')}</select></label>`;
    return out;
  }

  function detailHtml(p, s, numbered) {
    const st = getSt(p.id, s.id), ctx = ctxFor(p), kind = kindOf(s), t = autoType(s);
    const n = i => numbered ? `<span class="stepn">${i}</span>` : '';
    let o = '';
    if (t === 'covered') {
      const c = srcById(s.coveredBy);
      o += `<p class="callout">Good news: removing yourself through <b>${h(c.name)}</b> also covers ${h(s.name)}. Do that one first, then just check here.</p>`;
    }
    if (s.status && STATUS_NOTE[s.status]) o += `<p class="callout warnbox">${STATUS_NOTE[s.status]}</p>`;
    if (s.tier === 1 || (s.tier === 2 && s.exposes && s.exposes.length)) { const ex = (s.exposes || []).map(x => EXPOSES[x]).filter(Boolean); if (ex.length) o += `<p class="hint">${s.tier === 1 ? '<b>High risk.</b> ' : ''}Shows without payment: ${h(ex.join(', '))}.</p>`; }
    if (window.UnlistScanUI) o += window.UnlistScanUI.listingsHtml(p, s);
    // 1. look
    const links = [];
    const su = fillUrl(s.searchUrl, ctx), sp = fillUrl(s.searchUrlPhone, ctx), gs = googleSite(s, ctx);
    const deep = su && /\{\w+\}/.test(s.searchUrl);
    if (su) links.push(ext(su, kind !== 'listing' ? 'Check your exposure' : deep ? `Search ${h(s.name)} for ${h(ctx.fullname)}` : `Open ${h(s.name)} and search`, 'btn primary'));
    else if (kind === 'listing') links.push(ext('https://' + s.domain, `Open ${h(s.name)} and search`, 'btn primary'));
    if (deep && kind === 'listing') links.push(ext('https://' + s.domain, 'Site home page'));
    if (sp) links.push(ext(sp, 'Search by phone'));
    if (kind === 'listing' && gs) links.push(ext(gs, 'Google this site for all name spellings'));
    if (links.length) {
      o += `<h4>${n(1)}Look for ${h(shortName(p))}</h4>`;
      if (kind === 'listing') o += `<div class="row">${variantPicker(p)}</div>`;
      o += `<div class="row">${links.join('')}</div>`;
      if (kind === 'listing') o += `<p class="hint">Listings often use a different spelling, an old address or a relative’s name – check near-matches too. If you find yourself, copy the page address into the box below.</p>
        <input class="wide" type="url" placeholder="Paste the address (URL) of your listing – optional" value="${h(st.url || '')}" data-change="url" data-pid="${p.id}" data-sid="${s.id}">`;
    }
    // 2. status
    const sb = (code, label, cls) => `<button class="btn ${cls || ''} ${st.s === code ? 'sel' : ''}" data-act="status" data-pid="${p.id}" data-sid="${s.id}" data-s="${code}">${label}</button>`;
    if (kind === 'listing') {
      o += `<h4>${n(2)}What did you find?</h4><div class="row">${sb('found', 'I’m listed', 'warn')}${sb('notfound', 'Not listed', 'good')}${sb('na', 'Skip / not applicable')}</div>`;
    }
    // 3. remove
    const showRemoval = kind === 'action' || st.s === 'found' || st.s === 'review' || st.s === 'requested' || !numbered;
    if (showRemoval) {
      o += `<h4>${n(kind === 'listing' ? 3 : links.length ? 2 : 1)}${kind === 'listing' ? 'Remove it' : 'What to do'}</h4>`;
      const pt = s.processingTime ? ' Typical timing: ' + h(s.processingTime) + '.' : '';
      if ((s.requires || []).length) o += `<p class="hint">You’ll need: ${s.requires.map(r => h(REQ_LABEL[r] || r)).join(', ')}.${pt}</p>`;
      else if (pt) o += `<p class="hint">${pt}</p>`;
      if ((s.steps || []).length) o += `<ol class="steps">${s.steps.map(x => `<li>${h(x)}</li>`).join('')}</ol>`;
      if (s.notes) o += `<p class="note">${h(s.notes)}</p>`;
      const acts = [];
      if (s.optOutUrl) acts.push(ext(s.optOutUrl, kind === 'listing' ? 'Open the opt-out page' : 'Open the page', 'btn primary'));
      if (acts.length) o += `<div class="row">${acts.join('')}</div>`;
      // copy helpers
      const bits = [['Name', ctx.fullname], ['Email', ctx.email], ['Phone', (V.phoneVariants(ctx.phone)[0] || '')], ['Address', [ctx.street, ctx.city, ctx.state, ctx.zip].filter(Boolean).join(', ')], ['Listing URL', st.url]].filter(b => b[1]);
      if (bits.length && s.method !== 'browser-setting') o += `<div class="copybits">${bits.map(b => `<button class="copybit" data-act="copy" data-text="${h(b[1])}" title="Copy"><small>${b[0]}</small>${h(b[1])}</button>`).join('')}</div>`;
      if (s.privacyEmail && !canDraft(s)) o += `<div class="copybits"><button class="copybit" data-act="copy" data-text="${h(s.privacyEmail)}" title="Copy"><small>Send your request to</small>${h(s.privacyEmail)}</button></div>`;
      if (canDraft(s) && !hasName(p)) o += '<p class="hint">Add a name to this entry to send an email request.</p>';
      else if (canDraft(s)) {
        const d = emailDraft(p, s), id = 'em-' + p.id + '-' + s.id;
        o += `<details class="email" ${t === 'email' ? 'open' : ''}><summary>${t === 'email' ? '⚡ Ready-to-send deletion request to' : 'Backup option if the form fails: email a deletion request to'} <b>${h(d.to)}</b></summary>
          <div class="row opts"><label><input type="checkbox" data-change="eopt" data-k="emails" ${ui.emailOpts.emails ? 'checked' : ''}> include my email</label>
          <label><input type="checkbox" data-change="eopt" data-k="phones" ${ui.emailOpts.phones ? 'checked' : ''}> include my phone</label>
          <label><input type="checkbox" data-change="eopt" data-k="past" ${ui.emailOpts.past ? 'checked' : ''}> include past addresses</label></div>
          <textarea id="${id}" readonly rows="9">${h(d.body)}</textarea>
          <div class="row"><a class="btn primary" href="${h(d.mailto)}">Open in my email app</a>
          <button class="btn" data-act="copy" data-from="${id}">Copy message</button>
          <button class="btn" data-act="copy" data-text="${h(d.to)}">Copy address</button>
          <button class="btn" data-act="copy" data-text="${h(d.subject)}">Copy subject</button></div>
          <p class="hint">Only share what the company needs to find you. Send from the email address you want removed if you can.</p></details>`;
      }
      o += `<div class="row done">${kind === 'listing'
        ? sb('requested', 'I’ve sent the removal request', 'good') + sb('removed', 'Confirmed removed ✓', 'good')
        : sb('requested', 'In progress') + sb('removed', 'Done ✓', 'good') + sb('na', 'Doesn’t apply to me') + (st.s !== 'unchecked' ? sb('unchecked', 'Reset') : '')}</div>`;
    }
    o += `<div class="meta">${s.sourceUrl ? ext(s.sourceUrl, 'Where these steps come from', 'link') : ''}${s.confidence === 'low' ? ' <span class="lowc">Steps not fully verified – check the site.</span>' : ''}${st.t ? ` <span>Updated ${daysAgo(st.t) === 0 ? 'today' : daysAgo(st.t) + ' days ago'}</span>` : ''}</div>`;
    return o;
  }

  /* ---------- views ---------- */
  function ring(score, label) {
    const r = 52, c = 2 * Math.PI * r, col = score >= 75 ? 'var(--good)' : score >= 40 ? 'var(--warn)' : 'var(--bad)';
    return `<div class="ring" role="img" aria-label="Cleanup score ${score} out of 100"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="${r}" class="ring-bg"/><circle cx="60" cy="60" r="${r}" stroke="${col}" class="ring-fg" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - score / 100)}"/></svg><div class="ring-txt"><b>${score}</b><span>${label}</span></div></div>`;
  }
  const EXT = !!(window.UnlistEngine && window.UnlistEngine.available) || (typeof chrome !== 'undefined' && !!(chrome.runtime && chrome.runtime.id));
  const split0 = () => (EXT && window.UnlistScanUI && window.UnlistScanUI.tally ? window.UnlistScanUI : null);
  function vDashboard() {
    if (!state.people.length) return vWelcome();
    const all = scoreFor(state.people), c = all.c;
    const Eng = window.UnlistEngine, scannable = s => !!(EXT && Eng && Eng.available && kindOf(s) === 'listing' && (Eng.recipeFor(s) || (s.searchUrl && /\{\w+\}/.test(s.searchUrl))));
    // part 1: the people-search sites Unlist can read by itself, per person; part 2: everything done by hand. The score looks at part 1 only.
    const P1 = { rows: 0, scanned: 0, found: 0, review: 0, requested: 0, clean: 0, unknown: 0, earned: 0, total: 0 }, P2 = { rows: 0, checked: 0 };
    state.people.forEach(p => DATA.sources.forEach(s => {
      const st = getSt(p.id, s.id); if (st.s === 'na') return;
      if (!scannable(s)) { P2.rows++; if (st.s !== 'unchecked') P2.checked++; return; }
      P1.rows++; if (st.scan) P1.scanned++;
      const w = weightOf(s);
      if (st.s === 'found') { P1.found++; P1.total += w; }
      else if (st.s === 'review') { P1.review++; P1.total += w; P1.earned += 0.3 * w; }
      else if (st.s === 'requested') { P1.requested++; P1.total += w; P1.earned += 0.6 * w; }
      else if (st.s === 'removed' || st.s === 'notfound') { P1.clean++; P1.total += w; P1.earned += w; }
      else P1.unknown++; // not scanned, could not be read, or needs you: neither clean nor exposed
    }));
    const SU = split0() , T = SU ? SU.tally(state.people) : null;
    if (T) { P1.rows = T.total; P1.scanned = T.total - T.counts.notscanned; P1.unknown = T.total - P1.found - P1.review - P1.requested - P1.clean; }
    const score1 = P1.total ? Math.round(100 * P1.earned / P1.total) : 0, split = !!(EXT && T && T.total > 0);
    const plan = window.UnlistPlan && window.UnlistPlan.progress ? window.UnlistPlan.progress() : null;
    const rows = { email: [], guided: [] };
    state.people.forEach(p => DATA.sources.forEach(s => {
      const st = getSt(p.id, s.id).s;
      if (st === 'found' || st === 'review' || recheckDue(p, s)) rows[autoType(s) === 'email' ? 'email' : 'guided'].push([p, s]);
    }));
    const pend = []; state.people.forEach(p => DATA.sources.forEach(s => { if (getSt(p.id, s.id).s === 'requested') pend.push([p, s]); }));
    const rowHtml = ([p, s]) => `<li><button class="rowlink" data-act="open-src" data-pid="${p.id}" data-sid="${s.id}"><span><b>${h(s.name)}</b> <small>${h(shortName(p))} · ${h(CATS[s.category].label)}</small></span>${statusPill(p, s)}</button></li>`;
    const nextCat = CAT_ORDER.find(cat => state.people.some(p => DATA.sources.some(s => s.category === cat && getSt(p.id, s.id).s === 'unchecked')));
    return `<section class="hero card">
        ${split ? window.UnlistScanUI.gaugesHtml(T) : ring(all.score, all.checked ? 'Grade ' + grade(all.score) : 'not started')}
        <div><h1>${split ? 'Your family’s exposure' : 'Family cleanup score'}</h1>
        ${split ? `${window.UnlistScanUI.bannerHtml(T)}
        <p class="hint">Scanned <b>${P1.scanned}</b> of ${P1.rows} checks. Sites Unlist could not read are never counted as clean.</p>
        ${window.UnlistScanUI.tilesHtml(T, 'dash-tile', '')}
        <p class="hint" id="dash-sum">${T.total} check${T.total === 1 ? '' : 's'} · ${state.people.length} ${state.people.length === 1 ? 'person' : 'people'} × ${T.sites} sites</p>
        <h2>Other steps you can take</h2><p class="hint">${plan && plan.total ? `${plan.done} of ${plan.total} safety steps done. ` : ''}Manual sweep: ${P2.checked} of ${P2.rows} sites checked by hand. These are optional extras Unlist cannot do for you.</p>` : `<p class="lead">${all.checked === 0 ? (EXT ? 'Nothing checked yet. Run the automatic scan first, then use the sweep for the places a scan cannot reach.' : 'Nothing checked yet. Start the sweep and Unlist will walk you through each site, one at a time.') : `You’ve checked <b>${all.checked}</b> of ${all.total} places. The score rises as listings are confirmed clean or removed.`}</p>
        <div class="stats"><div class="stat bad"><b>${c.found}</b>exposed</div>${c.review ? `<div class="stat warn"><b>${c.review}</b>possible</div>` : ''}<div class="stat warn"><b>${c.requested}</b>removal pending</div><div class="stat good"><b>${c.removed + c.notfound}</b>clean</div><div class="stat"><b>${c.unchecked}</b>not checked</div>${c.due ? `<div class="stat warn"><b>${c.due}</b>re-check due</div>` : ''}</div>`}
        <div class="row">${EXT ? (split && P1.found ? `<button class="btn primary big" data-act="dash-tile" data-k="found">Remove ${P1.found} listing${P1.found === 1 ? '' : 's'} found →</button><button class="btn big" data-act="nav" data-v="scan">${state.settings.lastScan ? 'Scan again' : 'Scan automatically'}</button>` : `<button class="btn primary big" data-act="nav" data-v="scan">${state.settings.lastScan ? 'Scan again' : 'Scan automatically'} →</button>`) + `<button class="btn big" data-act="nav" data-v="sweep">Manual sweep</button>` : `<button class="btn primary big" data-act="nav" data-v="sweep">${all.checked ? 'Continue the sweep' : 'Start the sweep'} →</button>`}${nextCat ? `<span class="hint">Next up: ${h(CATS[nextCat].label)}</span>` : ''}</div></div>
      </section>
      ${window.UnlistPlan ? window.UnlistPlan.cardHtml() : ''}
      <section class="grid2">
        ${state.people.map(p => { const sc = scoreFor([p]); return `<button class="card pcard" data-act="pick-person-go" data-id="${p.id}"><div class="mini">${ring(sc.score, '')}</div><div><b>${h(label(p))}</b><small>${sc.c.found} exposed · ${sc.c.requested} pending · ${sc.c.unchecked} to check</small></div></button>`; }).join('')}
      </section>
      <section class="grid2">
        ${window.UnlistScanUI ? window.UnlistScanUI.jobHtml() : ''}<div class="card"><h2>⚡ Can be removed with one click <span class="count">${rows.email.length}</span></h2><p class="hint">Unlist has a ready-to-send deletion email for these.</p>
          ${rows.email.length ? `<ul class="list">${rows.email.map(rowHtml).join('')}</ul>` : '<p class="empty">Nothing waiting here.</p>'}
          <button class="btn" data-act="nav" data-v="blitz">Open the email blitz →</button></div>
        <div class="card"><h2>✋ Needs you to do it by hand <span class="count">${rows.guided.length}</span></h2><p class="hint">Forms, CAPTCHAs or settings – Unlist gives you the steps and links.</p>
          ${rows.guided.length ? `<ul class="list">${rows.guided.map(rowHtml).join('')}</ul>` : '<p class="empty">Nothing found yet that needs manual work.</p>'}</div>
      </section>
      ${pend.length ? `<section class="card"><h2>⏳ Waiting on the company <span class="count">${pend.length}</span></h2><p class="hint">Check back after the processing time and mark them “Confirmed removed”.</p><ul class="list cols">${pend.map(rowHtml).join('')}</ul></section>` : ''}`;
  }
  function vWelcome() {
    return `<section class="card welcome"><h1>Take your family’s info back off the internet.</h1>
      <p class="lead">Unlist is a free, open-source helper that does what paid removal services do: finds where your name, phone and address are published, and gets them taken down.</p>
      <ol class="how"><li><b>Add your family.</b> Names, phones, addresses – including old ones. Unlist works out the spelling variations (McAllister / Mc Allister / Mcallister) for you.</li>
      <li><b>Scan.</b> With the browser extension, Unlist searches dozens of people-search sites for you and shows what it found. Everything else is a guided sweep, one site at a time.</li>
      <li><b>Remove.</b> Unlist fills in and submits opt-out forms (you solve any CAPTCHA), drafts deletion emails, and gives exact steps for the rest.</li></ol>
      <p class="privacy">🔒 Everything you type stays in this browser. Unlist has no server, no account and no tracking.</p>
      <button class="btn primary big" data-act="edit-person" data-id="new">Add the first person →</button></section>`;
  }

  /** "Erase everything from this computer": asks first, then removes every Unlist key here and in the background worker, and reloads to the empty first-run state. */
  function eraseHtml() {
    if (ui.eraseAsk) return `<section class="card warnbox" id="erase-ask" role="alertdialog" aria-labelledby="erase-t"><h2 id="erase-t">Erase everything?</h2><p>This erases all people, results and settings Unlist saved in this browser. Download a backup first if you want to keep them.</p>
      <div class="row"><button class="btn" data-act="export">Download backup</button><button class="btn danger-soft" data-act="erase-go">Erase</button><button class="btn" data-act="erase-cancel">Cancel</button></div></section>`;
    return `<div class="row erase-row"><button class="btn danger-soft sm" data-act="erase-ask">Erase everything from this computer</button></div>`;
  }
  async function eraseAll() {
    const wipe = st => { try { Object.keys(st).filter(k => k.startsWith('unlist.')).forEach(k => st.removeItem(k)); } catch (e) {} };
    wipe(localStorage); wipe(sessionStorage);
    try { for (const area of ['local', 'sync', 'session']) if (chrome.storage && chrome.storage[area]) await chrome.storage[area].clear(); } catch (e) {}
    try { if (chrome.alarms) await chrome.alarms.clearAll(); } catch (e) {}
    try { await Promise.race([chrome.runtime.sendMessage({ type: 'unlist-reset' }), new Promise(r => setTimeout(r, 1500))]); } catch (e) {}
    state = { v: 1, people: [], status: {}, plan: {}, settings: { recheckDays: 90 } }; wipe(localStorage);
    try { history.replaceState(null, '', location.pathname); } catch (e) {}
    location.reload();
  }
  function vFamily() {
    const ed = ui.editing;
    const list = state.people.map(p => {
      const vars = V.personNameVariants(p);
      return `<div class="card person"><div class="row between"><h2>${h(label(p))}</h2><div><button class="btn" data-act="edit-person" data-id="${p.id}">Edit</button> <button class="btn danger" data-act="del-person" data-id="${p.id}">Remove</button></div></div>
        <p class="hint">Also searching for: ${vars.slice(1).map(v => `<span class="var ${v.loose ? 'loose' : ''}">${h(v.full)}</span>`).join(' ') || '—'}</p>
        <p class="small">${[(p.phones || []).map(x => V.phoneVariants(x)[0] || x).join(', '), (p.emails || []).join(', '), (p.addresses || []).map(a => [a.street, a.city, a.state].filter(Boolean).join(', ')).join(' · ')].filter(Boolean).map(h).join('<br>')}</p></div>`;
    }).join('');
    if (ed) return personForm(ed === 'new' ? { id: '', addresses: [{}] } : person(ed));
    return `<div class="row between"><h1>Your family</h1><div class="row"><button class="btn" data-act="edit-person" data-id="new">+ Add a person</button>${state.people.length ? '<button class="btn primary" data-act="family-scan">Start scan</button>' : ''}</div></div>
      <p class="lead">Add everyone you want to protect. The more old addresses, phone numbers and former names you include, the more listings you’ll catch.</p>
      ${list || '<p class="empty card">No one added yet.</p>'}
      ${eraseHtml()}`;
  }
  function addrRow(a) {
    a = a || {};
    return `<div class="addr"><input name="street" placeholder="Street address" value="${h(a.street || '')}" autocomplete="off"><input name="city" placeholder="City" value="${h(a.city || '')}"><input name="state" placeholder="ST" maxlength="2" value="${h(a.state || '')}"><input name="zip" placeholder="ZIP" maxlength="10" value="${h(a.zip || '')}"></div>`;
  }
  function personForm(p) {
    return `<form class="card form" id="pform" data-id="${h(p.id || '')}" autocomplete="off"><h1>${p.id ? 'Edit ' + h(label(p)) : 'Add a person'}</h1>
      <div class="f3"><label>First name<input name="first" value="${h(p.first || '')}"></label><label>Middle <span class="opt">optional</span><input name="middle" value="${h(p.middle || '')}"></label><label>Last name<input name="last" value="${h(p.last || '')}"></label></div>
      <div class="f3" style="margin-top:.75rem"><label>Birth month <span class="opt">optional</span><select name="birthMonth"><option value="">–</option>${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map((m, i) => `<option value="${i + 1}" ${+p.birthMonth === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}</select></label><label>Birth day <span class="opt">optional</span><input name="birthDay" inputmode="numeric" pattern="[0-9]{1,2}" maxlength="2" value="${h(p.birthDay || '')}"></label><label>Birth year <input name="birthYear" inputmode="numeric" pattern="(19|20)[0-9]{2}" maxlength="4" placeholder="e.g. 1982" value="${h(p.birthYear || '')}"></label></div>
      <p class="hint" id="varprev"></p>
      <label>Former, maiden or other names <span class="opt">optional – separate with commas</span><input name="other" placeholder="e.g. Jane Smith, Kowalski" value="${h((p.otherNames || []).join(', '))}"></label>
      <label>Phone numbers <span class="opt">current and old – separate with commas</span><input name="phones" inputmode="tel" placeholder="555-123-4567, 555-987-6543" value="${h((p.phones || []).join(', '))}"></label>
      <label>Email addresses <span class="opt">separate with commas</span><input name="emails" placeholder="you@example.com" value="${h((p.emails || []).join(', '))}"></label>
      <fieldset><legend>Addresses <span class="opt">current first, then past ones</span></legend><div id="addrs">${(p.addresses && p.addresses.length ? p.addresses : [{}]).map(addrRow).join('')}</div>
      <button type="button" class="btn" data-act="add-addr">+ Another address</button></fieldset>
      <p class="privacy">🔒 Saved only in this browser.</p>
      <div class="row"><button class="btn primary big" type="submit">Save</button><button type="button" class="btn" data-act="cancel-edit">Cancel</button></div></form>`;
  }

  // Search engines first, then listing sites by risk (company opt-outs before the sister sites they cover), then the rest.
  const LISTING_CATS = ['people-search', 'background-check', 'phone-lookup', 'address-lookup'];
  const catRank = c => LISTING_CATS.includes(c) ? 1 : CAT_ORDER.indexOf(c);
  const sweepOrder = () => DATA.sources.slice().sort((a, b) => catRank(a.category) - catRank(b.category) || (LISTING_CATS.includes(a.category) ? (a.coveredBy ? 1 : 0) - (b.coveredBy ? 1 : 0) || tierOf(a) - tierOf(b) : 0) || CAT_ORDER.indexOf(a.category) - CAT_ORDER.indexOf(b.category));
  function vSweep() {
    const p = curPerson(); if (!p) return needPerson();
    const order = sweepOrder().filter(s => ui.sweepCat === 'all' || s.category === ui.sweepCat);
    const todo = order.filter(s => { const st = getSt(p.id, s.id).s; return (st === 'unchecked' || st === 'found' || st === 'review' || recheckDue(p, s)) && !ui.sweepSkip.has(key(p.id, s.id)) && !getSt(p.id, s.id).skipped; });
    const done = order.length - order.filter(s => getSt(p.id, s.id).s === 'unchecked').length;
    const s = todo[0];
    const qs = quickSearches(p);
    let o = `<div class="row between"><h1>Sweep</h1>${personPicker()}</div>
      <div class="row"><label class="inline">Focus on <select data-change="fcat"><option value="all">everything, in the best order</option>${CAT_ORDER.map(c => `<option value="${c}" ${ui.sweepCat === c ? 'selected' : ''}>${h(CATS[c].label)}</option>`).join('')}</select></label></div>
      <div class="progress" aria-label="Progress"><div style="width:${order.length ? 100 * done / order.length : 0}%"></div></div><p class="hint">${done} of ${order.length} checked for ${h(shortName(p))}</p>`;
    if (!s) return o + `<div class="card"><h2>🎉 Nothing left in this list for ${h(shortName(p))}.</h2><p>Pick another focus or family member, or see everything in <button class="link" data-act="nav" data-v="sources">All sources</button>.</p>${ui.sweepSkip.size ? '<button class="btn" data-act="unskip">Show the ones I skipped</button>' : ''}</div>`;
    o += `<article class="card sweep"><div class="row between"><div><small class="cat">${h(CATS[s.category].label)}</small><h2>${h(s.name)} <small>${h(s.domain || '')}</small></h2></div><div>${tagHtml(s)}</div></div>
      <p class="hint">${h(CATS[s.category].blurb)}</p>
      ${detailHtml(p, s, true)}
      <div class="row end"><button class="btn" data-act="skip" data-pid="${p.id}" data-sid="${s.id}">Come back to this later →</button></div></article>`;
    if (qs.length) o += `<details class="card"><summary><b>Quick search-engine checks for ${h(shortName(p))}</b> – every spelling, phone format and address at once</summary>
      <ul class="list">${qs.map(x => `<li class="row between"><span>${h(x.label)}</span><span>${ext('https://www.google.com/search?q=' + encodeURIComponent(x.q), 'Google', 'btn sm')}${ext('https://www.bing.com/search?q=' + encodeURIComponent(x.q), 'Bing', 'btn sm')}${ext('https://duckduckgo.com/?q=' + encodeURIComponent(x.q), 'DuckDuckGo', 'btn sm')}</span></li>`).join('')}</ul></details>`;
    return o;
  }
  const needPerson = () => `<div class="card"><h2>Add a person first</h2><p>Unlist needs a name to search for.</p><button class="btn primary" data-act="nav" data-v="family">Add a person →</button></div>`;

  function vSources() {
    const p = curPerson(); if (!p) return needPerson();
    const f = ui.filter, q = f.q.toLowerCase();
    const match = s => (f.cat === 'all' || s.category === f.cat) && (!q || (s.name + ' ' + s.domain).toLowerCase().includes(q)) &&
      (f.status === 'all' || (f.status === 'email' ? autoType(s) === 'email' : f.status === 'manual' ? autoType(s) !== 'email' : f.status === 'due' ? recheckDue(p, s) : f.status === 'clean' ? ['removed', 'notfound'].includes(getSt(p.id, s.id).s) : getSt(p.id, s.id).s === f.status));
    let o = `<div class="row between"><h1>All sources <small>${DATA.sources.length} places · list updated ${h(DATA.version)}</small></h1>${personPicker()}</div>
      <div class="row filters"><input type="search" placeholder="Find a site…" value="${h(f.q)}" data-input="q" aria-label="Find a site">
      <select data-change="fcat" aria-label="Category"><option value="all">All categories</option>${CAT_ORDER.map(c => `<option value="${c}" ${f.cat === c ? 'selected' : ''}>${h(CATS[c].label)}</option>`).join('')}</select>
      <select data-change="fstatus" aria-label="Status">${[['all', 'Any status'], ['unchecked', 'Not checked'], ['found', 'Exposed'], ['requested', 'Removal pending'], ['clean', 'Clean'], ['due', 'Re-check due'], ['email', '⚡ One-click email'], ['manual', '✋ Guided manual']].map(([v, l]) => `<option value="${v}" ${f.status === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div><div id="srclist">`;
    let any = false;
    CAT_ORDER.forEach(cat => {
      const items = DATA.sources.filter(s => s.category === cat && match(s)).sort((a, b) => tierOf(a) - tierOf(b));
      if (!items.length) return; any = true;
      o += `<h3 class="cathead">${h(CATS[cat].label)} <small>${h(CATS[cat].blurb)}</small></h3><div class="card nopad">` + items.map(s => {
        const k = key(p.id, s.id), open = ui.open.has(k);
        return `<div class="src ${open ? 'open' : ''}" id="src-${s.id}"><button class="srchead" data-act="toggle" data-k="${k}" aria-expanded="${open}"><span class="nm"><b>${h(s.name)}</b> <small>${h(s.domain || '')}</small></span>${tagHtml(s)}${statusPill(p, s)}<span class="chev" aria-hidden="true">▾</span></button>${open ? `<div class="srcbody">${detailHtml(p, s, false)}</div>` : ''}</div>`;
      }).join('') + '</div>';
    });
    return o + (any ? '' : '<p class="empty card">Nothing matches those filters.</p>') + '</div>';
  }

  /* ---------- Email blitz: what the scan already handled, and opening several drafts in a row ---------- */
  const regDom = d => String(d || '').toLowerCase().replace(/^www\./, '').split('.').slice(-2).join('.');
  const openedMap = () => (state.blitzOpened = state.blitzOpened || {});
  /** Other sources that share this site's company: same domain, parent/sister, same opt-out recipe, or listed as a mirror. */
  function relatedSources(s) {
    const E = window.UnlistEngine, rec = x => E && E.recipeFor ? E.recipeFor(x) : null, oo = x => E && E.optOutRecipe ? E.optOutRecipe(x) : null;
    const mir = r => ((r && r.mirrorSites) || []).map(m => regDom(m.url || m)), rs = rec(s), rd = regDom(s.domain), mine = oo(s);
    return DATA.sources.filter(o => o.id !== s.id && (o.coveredBy === s.id || s.coveredBy === o.id || regDom(o.domain) === rd || (mine && oo(o) === mine) || mir(rs).includes(regDom(o.domain)) || mir(rec(o)).includes(rd)));
  }
  /** {h: how it was handled (or null), backup: still listed 14+ days after a request, handled: h && !backup} */
  function handledInfo(p, s) {
    const st = getSt(p.id, s.id), day = 864e5;
    const backup = (st.listings || []).some(l => l.requestedAt && !l.dismissed && (l.seen - l.requestedAt) >= 14 * day);
    const check = (x, via) => { const t = getSt(p.id, x.id); if (t.s === 'requested' || t.s === 'removed') return { kind: t.s, t: (t.req && t.req.t) || t.t, via }; if (t.s === 'notfound' && t.scan && t.scan.state === 'ok') return { kind: 'notfound', t: t.scan.t, via }; return null; };
    let hh = check(s, null); if (!hh) for (const o of relatedSources(s)) { hh = check(o, o.name); if (hh) break; }
    return { h: hh, backup: !!hh && backup, handled: !!hh && !backup };
  }
  const handledPill = i => `<span class="pill ${i.h.kind === 'notfound' ? 'st-removed' : 'st-req'}">${i.h.kind === 'requested' ? 'Removal requested' : i.h.kind === 'removed' ? 'Removed' : 'Not listed – scanned ' + new Date(i.h.t).toLocaleDateString()}${i.h.via ? ' (via ' + h(i.h.via) + ')' : ''}</span>`;
  const sleepMs = ms => new Promise(r => setTimeout(r, ms));
  /** Opens mailto drafts one after another from a single click (browsers block several at once), 10 per run. items: [{key, url}] */
  async function stepSeries() {
    const s = ui.series; s.running = true; s.paused = false;
    while (s.i < s.items.length && !s.stop) {
      if (s.i - s.runStart >= 10) { s.paused = true; s.running = false; render(true); return; }
      render(true);
      try { window.UnlistApp.opener(s.items[s.i].url); } catch (e) {}
      openedMap()[s.items[s.i].key] = Date.now(); save(); s.i++;
      render(true);
      if (s.i < s.items.length && s.i - s.runStart < 10) await sleepMs(1500);
    }
    s.running = false; s.finished = true; render(true);
  }
  function openSeries(items) { if (!items.length || (ui.series && ui.series.running)) return; ui.series = { items, i: 0, runStart: 0, running: false, paused: false, stop: false }; stepSeries(); }
  /* Every link that leaves Unlist for a site goes through the engine's one door, so the page opens with the Unlist bar telling you what to do there. */
  document.addEventListener('click', ev => {
    const a = ev.target && ev.target.closest ? ev.target.closest('a[target="_blank"][href^="http"]') : null, E = window.UnlistEngine;
    if (!a || a.dataset.raw || !E || !E.available || !E.openSite || ev.defaultPrevented || ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
    ev.preventDefault();
    let host = ''; try { host = new URL(a.href).hostname.replace(/^www\./, ''); } catch (e) {}
    const reg = x => String(x || '').toLowerCase().replace(/^www\./, '').split('.').slice(-2).join('.');
    const strip = u => String(u || '').split(/[?#]/)[0], src = DATA.sources.find(s => s.optOutUrl && strip(s.optOutUrl) === strip(a.href)) || DATA.sources.find(s => s.domain && reg(s.domain) === reg(host)) || null; // an opt-out page on another domain still belongs to its site
    const purpose = a.dataset.purpose || (src && src.optOutUrl && a.href.split(/[?#]/)[0] === String(src.optOutUrl).split(/[?#]/)[0] ? 'optout' : src && src.steps && src.steps.length && /opt.?out|remov|suppress|privacy/i.test(a.href) ? 'manual' : src ? 'search' : 'info');
    E.openSite({ url: a.href, source: src, person: curPerson(), purpose }).then(r => { if (r && r.noBar && r.note) toast(r.note); }).catch(() => { a.dataset.raw = '1'; a.click(); });
  }, true);
  function opener(url) { const a = document.createElement('a'); a.href = url; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove(); }
  function seriesHtml() {
    const s = ui.series, n = Object.keys(openedMap()).length; let o = '';
    if (s && s.running) o += `<p class="callout"><span class="spin"></span>Opening ${Math.min(s.i + 1, s.items.length)} of ${s.items.length}… <button class="btn sm" data-act="bl-stop">Stop</button></p>`;
    else if (s && s.paused) o += `<p class="callout warnbox">Opened ${s.i} of ${s.items.length}. Send these, then press Continue for the next 10. <button class="btn sm primary" data-act="bl-continue">Continue</button> <button class="btn sm" data-act="bl-stop">Stop</button></p>`;
    else if (s && s.finished) o += `<p class="callout">${s.stop ? 'Stopped after' : 'Opened'} ${s.i} draft${s.i === 1 ? '' : 's'}. Press send in your mail app for each one.</p>`;
    if (n) o += `<p class="hint">${n} draft${n === 1 ? '' : 's'} opened but not marked as sent. <button class="btn sm" data-act="bl-mark-opened">Mark all opened as sent</button></p>`;
    return o;
  }
  function markOpenedSent() {
    for (const k of Object.keys(openedMap())) {
      const [kind, ...rest] = k.split('|');
      if (kind === 'm') setSt(rest[0], rest[1], { s: 'requested' });
      else if (kind === 'x') (state.blitzExt = state.blitzExt || {})[rest.join('|')] = Date.now();
    }
    state.blitzOpened = {}; save(); render(true);
  }
  function vBlitz() {
    const p = curPerson(); if (!p) return needPerson();
    if (!hasName(p)) return `<div class="row between"><h1>Email blitz</h1>${personPicker()}</div><p class="callout warnbox">${h(label(p))} has no name, so there is nothing to put in an email request. Add the name shown on a listing (Family tab) to use the email blitz.</p>`;
    const items = DATA.sources.filter(canDraft), info = new Map(items.map(s => [s.id, handledInfo(p, s)]));
    const nHandled = items.filter(s => info.get(s.id).handled).length, shown = items.filter(s => !(ui.hideHandled && info.get(s.id).handled));
    const left = items.filter(s => ['unchecked', 'found'].includes(getSt(p.id, s.id).s)), sel = shown.filter(s => ui.blSel.has(p.id + '|' + s.id));
    const scannable = s => (window.UnlistEngine && window.UnlistEngine.recipeFor && window.UnlistEngine.recipeFor(s)) || (s.searchUrl && /\{\w+\}/.test(s.searchUrl));
    return `<div class="row between"><h1>Email blitz</h1>${personPicker()}</div>
      <p class="lead">These ${items.length} companies accept deletion requests by email. Each row opens a finished message in your email app – press send, then tick it off. ${left.length} left for ${h(shortName(p))}.</p>
      <div class="row opts card"><b>Include in each message:</b><label><input type="checkbox" data-change="eopt" data-k="emails" ${ui.emailOpts.emails ? 'checked' : ''}> my email</label><label><input type="checkbox" data-change="eopt" data-k="phones" ${ui.emailOpts.phones ? 'checked' : ''}> my phone</label><label><input type="checkbox" data-change="eopt" data-k="past" ${ui.emailOpts.past ? 'checked' : ''}> past addresses</label></div>
      <div class="row"><label class="inline"><input type="checkbox" data-change="hide-handled" ${ui.hideHandled ? 'checked' : ''}> Hide companies already handled by the scan (${nHandled} ${ui.hideHandled ? 'hidden' : 'would be hidden'})</label></div>
      <p class="hint">No need to send your details again where a removal is already requested or nothing was found. An email there is optional.</p>
      <div class="row"><button class="btn sm" data-act="bl-sel-all">Select all</button><button class="btn sm" data-act="bl-sel-none">Select none</button>
        <label class="inline"><input type="checkbox" data-change="bl-incl" ${ui.blIncl ? 'checked' : ''}> Include already handled (${nHandled})</label><span class="hint">${sel.length} selected</span>
        <button class="btn primary" data-act="bl-open" ${sel.length && !(ui.series && ui.series.running) ? '' : 'disabled'}>Open ${sel.length} selected in email app</button></div>
      ${seriesHtml()}
      <div class="card nopad">${shown.map(s => { const d = emailDraft(p, s), st = getSt(p.id, s.id), sent = st.s === 'requested' || st.s === 'removed', inf = info.get(s.id), k = p.id + '|' + s.id, op = openedMap()['m|' + k];
        return `<div class="blitz ${sent ? 'sent' : ''}" ${inf.handled ? 'style="opacity:.75"' : ''}><input type="checkbox" data-change="bl-sel" data-pid="${p.id}" data-sid="${s.id}" ${ui.blSel.has(k) ? 'checked' : ''} aria-label="Select ${h(s.name)}"> <span class="nm"><b>${h(s.name)}</b> <small>${h(d.to)}</small>
          ${inf.h ? handledPill(inf) : ''}${inf.handled ? ' <small>Already handled by the scan – an email is optional</small>' : ''}${inf.backup ? ' <small><b>Form request did not work – email as backup</b></small>' : ''}${!inf.h && scannable(s) && st.s === 'unchecked' && !st.scan ? ' <small>Not scanned yet – scanning first shows whether you are listed</small>' : ''}${op && !sent ? ' <span class="pill st-req">opened – press send in your mail app</span>' : ''}</span>
          <a class="btn sm primary" href="${h(d.mailto)}">Open email</a><button class="btn sm" data-act="copy" data-text="${h(d.body)}">Copy text</button><button class="btn sm" data-act="copy" data-text="${h(d.to)}">Copy address</button>
          <button class="btn sm ${sent ? 'sel good' : ''}" data-act="status" data-pid="${p.id}" data-sid="${s.id}" data-s="${sent ? 'unchecked' : 'requested'}">${sent ? '✓ Sent' : 'Mark as sent'}</button></div>`; }).join('')}</div>
      <p class="hint">Tip: companies may reply asking you to confirm it’s really you. Answer from the same email address; never send your full Social Security number.</p>${window.UnlistBlitzExt ? window.UnlistBlitzExt.html() : ''}`;
  }

  function vTools() {
    return `<h1>Tools</h1>
      <section class="card"><h2>Is this me? <small>near-match checker</small></h2><p class="hint">Paste a line from a listing or search result. Unlist compares it with everyone in your family, ignoring spacing, capitals, punctuation, nicknames and small misspellings.</p>
        <textarea id="mt" rows="3" placeholder="e.g. Nate Mc Allister, age 44, 12 N Oak St, Austin TX" data-input="match"></textarea><div id="mtout"></div></section>
      <section class="card"><h2>Back up or move your progress</h2><p class="hint">Your data lives only in this browser. Save a backup file to keep it safe or move it to another device.</p>
        <div class="row"><button class="btn" data-act="export">Download backup file</button><button class="btn" data-act="copy-backup">Copy backup as text</button><label class="btn">Restore from file<input type="file" accept=".json,application/json" data-change="import" hidden></label></div>
        <details><summary>Restore from pasted text</summary><textarea id="imp" rows="3" placeholder="Paste backup text here"></textarea><button class="btn" data-act="import-text">Restore</button></details></section>
      <section class="card"><h2>Update the list of sites</h2><p class="hint">Opt-out pages change. This copy’s list is dated <b>${h(DATA.version)}</b> (${DATA.sources.length} places). Load a newer <code>sources.json</code> from the project to update without reinstalling.</p>
        <div class="row"><label class="btn">Load sources.json<input type="file" accept=".json,application/json" data-change="import-src" hidden></label>${localStorage.getItem && safeGet(SRC_KEY) ? '<button class="btn" data-act="reset-src">Go back to the built-in list</button>' : ''}</div></section>
      ${window.UnlistScanUI ? window.UnlistScanUI.toolsHtml() : ''}
      <section class="card"><h2>Re-check reminder</h2><p class="hint">Many sites re-add you when they buy fresh records. Unlist flags clean listings for another look after this many days.</p>
        <label class="inline">Re-check every <select data-change="recheck">${[30, 60, 90, 180].map(d => `<option ${state.settings.recheckDays == d ? 'selected' : ''}>${d}</option>`).join('')}</select> days</label></section>
      <section class="card"><h2>Erase everything</h2><p class="hint">Removes all names, addresses, results and settings Unlist saved in this browser.</p>${eraseHtml()}</section>`;
  }
  function safeGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }

  function vAbout() {
    const R = window.UNLIST_RECIPES, nR = R ? R.brokers.length : 0;
    return `<h1>About Unlist</h1>
      <section class="card prose"><h2>What it does</h2>
      <p>Paid services (DeleteMe, Incogni, Aura) search people-search sites for you and send removal requests. Unlist does the same job for free, from your own computer, and shows you every step.</p>
      <ul><li><b>Automatic scan</b> ${EXT ? `(this copy: ${nR} sites)` : '(browser extension only)'}. Unlist opens each site in a second window, searches every spelling of your names, and reads the results. It decides “match” only when something besides the name agrees: age, town, street, phone or a relative.</li>
      <li><b>Automatic removal</b>. For a listing you confirm, Unlist opens the site’s opt-out form, fills it in and submits it. One request to a parent company also covers its sister sites.</li>
      <li><b>One-click email</b>. For brokers that accept requests by email, Unlist writes the message and you press send.</li>
      <li><b>Guided manual</b>. For everything else – search engines, social media, public records, sites with no automation yet – Unlist gives the direct link, the steps and your details ready to copy.</li>
      <li><b>Safety plan</b>. The steps that matter beyond opt-outs, in order.</li></ul>
      <h2>What it honestly can’t do</h2>
      <ul><li><b>It never solves a CAPTCHA or pretends to be you.</b> When a site asks for a human check, or emails a confirmation link, Unlist stops and asks you. That takes seconds, and it is why the sites do not block it.</li>
      <li><b>“Requested” is not “removed”.</b> Unlist marks a listing removed only after a later scan no longer finds it. Scan again after 3 days and after 2 weeks.</li>
      <li><b>Sites change.</b> When a site is redesigned, Unlist reports “could not be read” instead of “clean”. Install the latest Unlist update, or do that site by hand.</li>
      <li><b>Listings come back.</b> Brokers buy new records. Scan every three months and after any move.</li>
      <li><b>Some records cannot be removed</b>, only limited: property deeds, court files, voter rolls. The safety plan covers what can be done about them.</li></ul>
      <h2>Your privacy</h2><p>Unlist has no server, no account and no analytics. Names and addresses are stored only in this browser. They leave it only when Unlist searches a site for you, submits a removal form you asked for, or you send an email yourself. The extension can touch only the people-search sites on its list; it asks before applying the “do not sell” signal to other sites.</p>
      <h2>Free and open source</h2><p>MIT licensed. Share it, change it, pass it on. Three plain files hold everything that goes out of date: <code>data/sources.json</code> (the sites and their steps), <code>data/priority.json</code> (which sites matter most) and <code>data/plan.json</code> (the safety plan).</p>
      ${R && R.source ? `<p>The automation recipes in <code>data/recipes.json</code> are imported from ${h(R.source.project)} (${h(R.source.license)}), which publishes and maintains them in the open. Unlist’s scanning and form-filling code is its own. To update, run <code>node tools/import-recipes.mjs</code> against a fresh copy of that project and rebuild.</p>` : ''}
      <h2>Not legal advice</h2><p>Opt-out procedures change often; each entry links to where its steps came from. If someone is a danger to you, start with the first item in the safety plan.</p></section>`;
  }

  /* ---------- render ---------- */
  const VIEWS = { plan: () => window.UnlistPlan ? window.UnlistPlan.view() : vDashboard(), scan: () => window.UnlistScanUI ? window.UnlistScanUI.view() : vSweep(), dashboard: vDashboard, family: vFamily, sweep: vSweep, sources: vSources, blitz: vBlitz, tools: vTools, about: vAbout };
  function render(keepScroll) {
    const y = window.scrollY, main = document.getElementById('main');
    main.innerHTML = (memoryOnly ? '<p class="callout warnbox">This browser isn’t letting Unlist save. Your entries will be lost when you close the page – use Tools → backup.</p>' : '') + (VIEWS[ui.view] || vDashboard)();
    document.querySelectorAll('nav [data-v]').forEach(b => { const on = b.dataset.v === ui.view; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    { const t = TITLES[ui.view] || TITLES.dashboard, a = document.getElementById('pagetitle'), c = document.getElementById('crumb'); if (a) a.textContent = t[0]; if (c) c.textContent = t[1]; }
    applyTheme();
    if (keepScroll) window.scrollTo(0, y); else window.scrollTo(0, 0);
    if (ui.view === 'family' && ui.editing) updateVarPreview();
  }
  const TITLES = { dashboard: ['Dashboard', 'Where your family stands'], family: ['Family', 'The people Unlist looks for'], scan: ['Scan', 'Find and remove listings'], sweep: ['Sweep', 'Check sites by hand'], sources: ['All sources', 'Every site and its steps'], blitz: ['Email blitz', 'Deletion requests by email'], plan: ['Safety plan', 'Steps beyond opt-outs'], tools: ['Tools', 'Backup, erase and extras'], about: ['About', 'What Unlist does and does not do'] };
  function setTheme(t) { state.settings.theme = t; save(); applyTheme(); }
  function applyTheme() { const t = state.settings.theme, el = document.documentElement; if (t) el.dataset.theme = t; else delete el.dataset.theme; const b = document.getElementById('theme'); if (b) { const dark = (t || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark'; b.setAttribute('aria-pressed', String(dark)); b.querySelector('span').textContent = dark ? 'Light theme' : 'Dark theme'; } }
  function nav(v) { ui.view = v; ui.editing = null; try { history.replaceState(null, '', '#' + v); } catch (e) { location.hash = v; } render(); }
  function toast(msg) { const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 1800); }
  function copy(text) {
    const fallback = () => { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); toast('Copied'); } catch (e) { toast('Couldn’t copy – select and copy by hand'); } ta.remove(); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => toast('Copied'), fallback); else fallback();
  }
  function updateVarPreview() {
    const f = document.getElementById('pform'); if (!f) return;
    const p = { first: f.first.value, middle: f.middle.value, last: f.last.value, otherNames: f.other.value.split(',').map(x => x.trim()).filter(Boolean) };
    const vars = V.personNameVariants(p).slice(1);
    document.getElementById('varprev').innerHTML = vars.length ? 'Unlist will also look for: ' + vars.map(v => `<span class="var ${v.loose ? 'loose' : ''}">${h(v.full)}</span>`).join(' ') : '';
  }
  function importState(text) {
    try { const s = JSON.parse(text); if (!s || !Array.isArray(s.people)) throw 0; state = Object.assign({ v: 1, status: {}, settings: { recheckDays: 90 } }, s); save(); toast('Backup restored'); nav('dashboard'); }
    catch (e) { toast('That doesn’t look like an Unlist backup'); }
  }

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const d = el.dataset;
    switch (d.act) {
      case 'nav': nav(d.v); break;
      case 'dash-tile': state.settings.scanView = { tile: d.k, person: '', tier: '', mode: '', sort: 'risk', expanded: true }; save(); nav('scan'); break;
      case 'pick-person': ui.person = d.id; render(true); break;
      case 'pick-person-go': ui.person = d.id; nav('sources'); break;
      case 'edit-person': ui.back = d.focus ? ui.view : null; ui.view = 'family'; ui.editing = d.id; render();
        if (d.focus) { const fe = document.querySelector('form [name="' + (({ email: 'emails', firstName: 'first', lastName: 'last', fullName: 'last', age: 'birthYear' })[d.focus] || d.focus) + '"]'); if (fe) { fe.scrollIntoView({ block: 'center' }); fe.focus(); fe.classList.add('needed'); } }
        break;
      case 'cancel-edit': ui.editing = null; render(); break;
      case 'del-person':
        if (d.sure) { state.people = state.people.filter(p => p.id !== d.id); Object.keys(state.status).forEach(k => { if (k.startsWith(d.id + '|')) delete state.status[k]; }); save(); render(true); }
        else { el.dataset.sure = '1'; el.textContent = 'Click again to remove'; }
        break;
      case 'add-addr': document.getElementById('addrs').insertAdjacentHTML('beforeend', addrRow()); break;
      case 'status': delete openedMap()['m|' + d.pid + '|' + d.sid]; setSt(d.pid, d.sid, { s: getSt(d.pid, d.sid).s === d.s && d.s !== 'unchecked' && ui.view !== 'blitz' ? 'unchecked' : d.s }); render(true); break;
      case 'skip': ui.sweepSkip.add(key(d.pid, d.sid)); render(); break;
      case 'unskip': ui.sweepSkip.clear(); render(); break;
      case 'toggle': ui.open.has(d.k) ? ui.open.delete(d.k) : ui.open.add(d.k); render(true); break;
      case 'open-src': ui.person = d.pid; ui.filter = { cat: 'all', status: 'all', q: '' }; ui.open.add(key(d.pid, d.sid)); nav('sources'); { const n = document.getElementById('src-' + d.sid); if (n) n.scrollIntoView({ block: 'start' }); } break;
      case 'copy': copy(d.from ? document.getElementById(d.from).value : d.text); break;
      case 'export': {
        const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }), a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = 'unlist-backup.json'; document.body.appendChild(a); a.click(); a.remove(); toast('Backup file created'); break;
      }
      case 'copy-backup': copy(JSON.stringify(state)); break;
      case 'import-text': importState(document.getElementById('imp').value); break;
      case 'reset-src': try { localStorage.removeItem(SRC_KEY); } catch (e) {} DATA = augment(loadSources()); render(); break;
      case 'bl-sel-all': { const p = curPerson(); if (!p) break; ui.blSel.clear(); DATA.sources.filter(canDraft).forEach(s => { const i = handledInfo(p, s), st = getSt(p.id, s.id); if (ui.hideHandled && i.handled) return; if (!ui.blIncl && i.handled) return; if (st.s === 'requested' || st.s === 'removed') { if (!ui.blIncl) return; } if (openedMap()['m|' + p.id + '|' + s.id]) return; ui.blSel.add(p.id + '|' + s.id); }); render(true); break; }
      case 'bl-sel-none': ui.blSel.clear(); render(true); break;
      case 'bl-open': { const p = curPerson(); if (!p) break; openSeries(DATA.sources.filter(canDraft).filter(s => ui.blSel.has(p.id + '|' + s.id) && !(ui.hideHandled && handledInfo(p, s).handled)).map(s => ({ key: 'm|' + p.id + '|' + s.id, url: emailDraft(p, s).mailto }))); ui.blSel.clear(); break; }
      case 'bl-stop': if (ui.series) { ui.series.stop = true; if (!ui.series.running) { ui.series.finished = true; ui.series.paused = false; render(true); } } break;
      case 'bl-continue': if (ui.series && ui.series.paused) { ui.series.runStart = ui.series.i; stepSeries(); } break;
      case 'bl-mark-opened': markOpenedSent(); break;
      case 'erase-ask': ui.eraseAsk = true; render(true); { const n = document.getElementById('erase-ask'); if (n && n.scrollIntoView) n.scrollIntoView({ block: 'center' }); } break;
      case 'erase-cancel': ui.eraseAsk = false; render(true); break;
      case 'erase-go': eraseAll(); break;
      case 'family-scan': nav('scan'); if (EXT && window.UnlistScanUI) window.UnlistScanUI.onAction({ act: 'scan-start' }); break;
      case 'theme': setTheme((state.settings.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark' ? 'light' : 'dark'); break;
      default: if (window.UnlistPlan && window.UnlistPlan.onAction(d, el)) break; if (window.UnlistBlitzExt && window.UnlistBlitzExt.onAction(d, el)) break; if (window.UnlistScanUI) window.UnlistScanUI.onAction(d, el);
    }
  });
  document.addEventListener('change', e => {
    const el = e.target, d = el.dataset; if (!d.change) return;
    if (window.UnlistScanUI && window.UnlistScanUI.onChange(d, el)) return;
    if (window.UnlistBlitzExt && window.UnlistBlitzExt.onChange(d, el)) return;
    switch (d.change) {
      case 'variant': ui.variant[d.id] = +el.value; render(true); break;
      case 'addr': ui.addr[d.id] = +el.value; render(true); break;
      case 'url': setSt(d.pid, d.sid, { url: el.value.trim(), s: getSt(d.pid, d.sid).s === 'unchecked' && el.value.trim() ? 'found' : getSt(d.pid, d.sid).s }); render(true); break;
      case 'hide-handled': ui.hideHandled = el.checked; render(true); break;
      case 'bl-incl': { ui.blIncl = el.checked; const p = curPerson(); if (p) DATA.sources.filter(canDraft).forEach(s => { if (handledInfo(p, s).handled) { const k = p.id + '|' + s.id; if (ui.blIncl && !(ui.hideHandled)) ui.blSel.add(k); else ui.blSel.delete(k); } }); render(true); break; }
      case 'bl-sel': { const k = d.pid + '|' + d.sid; if (el.checked) ui.blSel.add(k); else ui.blSel.delete(k); render(true); break; }
      case 'eopt': ui.emailOpts[d.k] = el.checked; render(true); break;
      case 'fcat': if (ui.view === 'sweep') ui.sweepCat = el.value; else ui.filter.cat = el.value; render(true); break;
      case 'fstatus': ui.filter.status = el.value; render(true); break;
      case 'recheck': state.settings.recheckDays = +el.value; save(); break;
      case 'import': if (el.files[0]) el.files[0].text().then(importState); break;
      case 'import-src': if (el.files[0]) el.files[0].text().then(t => {
        try { const o = JSON.parse(t); if (!o || !Array.isArray(o.sources) || !o.sources.every(s => s.id && s.name && s.category)) throw 0; localStorage.setItem(SRC_KEY, JSON.stringify(o)); DATA = augment(loadSources()); toast('Site list updated'); render(); }
        catch (err) { toast('That file isn’t a valid sources.json'); } }); break;
    }
  });
  document.addEventListener('input', e => {
    const el = e.target;
    if (el.closest('#pform')) return updateVarPreview();
    if (el.dataset.input === 'q') {
      ui.filter.q = el.value; const pos = el.selectionStart; render(true);
      const n = document.querySelector('[data-input="q"]'); if (n) { n.focus(); n.setSelectionRange(pos, pos); }
    }
    if (el.dataset.input === 'match') {
      const out = document.getElementById('mtout'), txt = el.value.trim();
      if (!txt) { out.innerHTML = ''; return; }
      if (!state.people.length) { out.innerHTML = '<p class="hint">Add a family member first.</p>'; return; }
      out.innerHTML = state.people.map(p => { const r = V.matchText(p, txt); const cls = r.score >= 70 ? 'bad' : r.score >= 40 ? 'warn' : 'good';
        return `<div class="match"><span class="pill ${cls === 'bad' ? 'st-found' : cls === 'warn' ? 'st-req' : 'st-ok'}">${r.score >= 70 ? 'Very likely' : r.score >= 40 ? 'Possibly' : 'Unlikely'} ${h(shortName(p))} · ${r.score}%</span> <small>${r.reasons.map(h).join(' · ') || 'No name, phone or address in common'}</small></div>`; }).join('');
    }
  });
  document.addEventListener('submit', e => {
    if (e.target.id !== 'pform') return;
    e.preventDefault();
    const f = e.target, list = v => v.split(/[,;\n]/).map(x => x.trim()).filter(Boolean);
    const named = f.first.value.trim() && f.last.value.trim(), half = !!f.first.value.trim() !== !!f.last.value.trim();
    const hasPhone = list(f.phones.value).some(x => V.phoneDigits(x).length >= 7), hasAddr = Array.from(f.querySelectorAll('.addr')).some(r => r.querySelector('[name=street]').value.trim() && (r.querySelector('[name=city]').value.trim() || r.querySelector('[name=zip]').value.trim()));
    if (half || !(named || hasPhone || hasAddr)) { toast(half ? 'Give both a first and a last name, or leave both empty' : 'Add a name, a phone number, or a street address with city or zip'); return; }
    const p = { id: f.dataset.id || uid(), first: V.titleCase(f.first.value.trim()) === f.first.value.trim().toLowerCase() ? f.first.value.trim() : f.first.value.trim(), middle: f.middle.value.trim(), last: f.last.value.trim(), birthYear: +f.birthYear.value || null, birthMonth: +f.birthMonth.value || null, birthDay: (+f.birthDay.value >= 1 && +f.birthDay.value <= 31 ? +f.birthDay.value : null),
      otherNames: list(f.other.value), phones: list(f.phones.value), emails: list(f.emails.value),
      addresses: Array.from(f.querySelectorAll('.addr')).map(r => ({ street: r.querySelector('[name=street]').value.trim(), city: r.querySelector('[name=city]').value.trim(), state: r.querySelector('[name=state]').value.trim().toUpperCase(), zip: r.querySelector('[name=zip]').value.trim() })).filter(a => a.street || a.city || a.zip) };
    const i = state.people.findIndex(x => x.id === p.id);
    if (i >= 0) { // what was searched has changed: an old "not listed" no longer says anything about the new details, so the site goes back to "not scanned yet"
      const o = state.people[i], sig = q => JSON.stringify([q.first, q.last, q.middle, q.birthYear, q.otherNames, (q.addresses || []).map(a => [a.city, a.state]), q.phones]);
      if (sig(o) !== sig(p)) Object.keys(state.status).forEach(k => { if (!k.startsWith(p.id + '|')) return; const v = state.status[k]; if (['notfound', 'removed'].includes(v.s) || (v.scan && v.scan.state === 'ok' && !(v.listings || []).length)) { delete v.scan; delete v.index; if (['notfound', 'removed'].includes(v.s)) v.s = 'unchecked'; } });
      state.people[i] = p;
    } else state.people.push(p);
    ui.person = p.id; ui.editing = null; if (ui.back && VIEWS[ui.back]) { ui.view = ui.back; toast('Saved. Press the button again to continue.'); } ui.back = null; save(); render();
  });

  window.UnlistApp = { get state() { return state; }, data: () => DATA, tierOf, riskHtml, nav, ui, save, getSt, setSt, person, src: srcById, kindOf, h, ctxFor, fillUrl, render, needPerson: () => needPerson(), curPerson, fullName, hasName, label, short: shortName, openSeries, opener, opened: openedMap, toast, sources: () => DATA.sources, regDom };
  function start() {
    const ver = document.getElementById('ver'); if (ver) { let v = ''; try { v = chrome.runtime.getManifest().version; } catch (e) {} ver.textContent = v ? 'Version ' + v : 'Web version'; }
    const v = (location.hash || '').replace('#', '');
    if (VIEWS[v]) ui.view = v;
    render();
  }
  window.addEventListener('hashchange', () => { const v = location.hash.replace('#', ''); if (VIEWS[v] && v !== ui.view) { ui.view = v; ui.editing = null; render(); } });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
