/* Unlist – scan & removal orchestrator. Runs in the extension's own page and drives broker tabs in YOUR browser,
   from your own internet connection. No server. When a site wants a human (CAPTCHA, "verify you are human",
   emailed code or link) it pauses and asks you – it never tries to defeat those checks. MIT. */
(function () {
  'use strict';
  const available = typeof chrome !== 'undefined' && !!(chrome.runtime && chrome.runtime.id && chrome.scripting && chrome.tabs);
  const Lib = window.UnlistPirLib, V = window.UnlistVariants;
  const RECIPES = window.UNLIST_RECIPES || { brokers: [] };
  const OVR = RECIPES.overrides || { families: {}, guides: [] }; // Unlist's own additions on top of the imported recipes (data/recipe-overrides.json), so a re-import never loses them
  const byUrl = Object.fromEntries(RECIPES.brokers.map(b => [b.url, b]));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  for (const fam of Object.values(OVR.families || {})) if (fam.patch) for (const b of RECIPES.brokers) for (const st of b.steps) for (const a of st.actions) if (fam.patch[a.id]) Object.assign(a, fam.patch[a.id]); // per-step fixes (overrides: families[x].patch)
  // Companies whose sites each carry their own copy of the removal page (overrides: ownPage): a sister site is looked up and removed on its OWN domain,
  // with the parent's steps, instead of trusting that one request at the parent covers every site.
  const OPTOUT_URL = /opt-?out|privacy-requests|removeMyData|optOutLight|suppress/i;
  for (const b of RECIPES.brokers) {
    const fam = b.parent && (OVR.families || {})[b.parent], par = fam && fam.ownPage ? byUrl[b.parent] : null; if (!par) continue;
    const rehost = st => JSON.parse(JSON.stringify(st).split(par.url).join(b.url));
    const navOf = st => st && (st.actions.find(a => a.actionType === 'navigate') || {}).url || '';
    const ps = par.steps.find(x => x.stepType === 'scan'), po = par.steps.find(x => x.stepType === 'optOut'), os = b.steps.find(x => x.stepType === 'scan'), oo = b.steps.find(x => x.stepType === 'optOut');
    if (ps && OPTOUT_URL.test(navOf(ps)) && !(os && OPTOUT_URL.test(navOf(os)))) { b.steps = b.steps.filter(x => x !== os); b.steps.push(rehost(ps)); b.ownPageScan = true; }
    if (po && po.actions.length && !(oo && oo.actions.length)) { b.steps = b.steps.filter(x => x !== oo); b.steps.push(rehost(po)); b.ownPageOptOut = true; }
  }
  const FILES = ['js/pirlib.js', 'ext/recipe-scripts.js', 'ext/pir.js'];
  const bare = d => String(d || '').toLowerCase().replace(/^www\./, '');

  class Halt extends Error { constructor(kind, msg) { super(msg); this.kind = kind; } }
  /** A test run reached the step it must not perform. why: 'final' (the last submitting click), 'submit' (an earlier click that would send the data), 'unclear' (cannot tell), 'mail' (needs the emailed link). */
  class DryStop extends Error { constructor(why, msg) { super(msg || 'Test finished'); this.why = why; } }
  const BLOCKED = 'This site blocked the request – try later or open it by hand';

  const recipeFor = source => byUrl[bare(source.domain)] || null;
  const stepOf = (recipe, type) => recipe && recipe.steps.find(s => s.stepType === type);
  /** The recipe whose opt-out form actually removes this broker's listing (itself, or its parent company). */
  /** Sites that each carry their own free removal page (overrides: families[x].own): one request per site, on that site's own domain. Searching some of them costs money; opting out never does. */
  function ownOptOut(source) {
    const r = source && recipeFor(source), fam = r && (OVR.families || {})[r.parent || r.url], o = fam && fam.own; if (!o) return null;
    return { url: 'https://www.' + r.url + o.path, operator: (o.operators || {})[r.url] || '', paidSearch: (o.paidSearch || []).includes(r.url), steps: o.steps || [] };
  }
  function optOutRecipe(source) {
    if (ownOptOut(source)) return null;
    let r = recipeFor(source), hops = 0;
    while (r && hops++ < 3) {
      const st = stepOf(r, 'optOut');
      if (st && st.optOutType === 'formOptOut' && st.actions.length) return r;
      r = r.parent ? byUrl[r.parent] : null;
    }
    return null;
  }

  /* ---------- tabs ---------- */
  async function waitLoad(tabId, timeout) {
    const end = Date.now() + (timeout || 30000);
    while (Date.now() < end) {
      stopped(tabId);
      let t; try { t = await chrome.tabs.get(tabId); } catch (e) { throw new Halt('cancelled', 'The tab was closed'); }
      if (t.status === 'complete') { await sleep(250); return; }
      await sleep(250);
    }
  }
  const TAB_ACCEPT = new Map(); // tab -> hosts the current scan may legitimately be on
  const regOf = h => String(h || '').toLowerCase().replace(/^www\./, '').split('.').slice(-2).join('.');
  /** Why can't Unlist read this tab? Says where it ended up (hosts are not personal data). */
  async function unreadable(tabId) {
    let url = ''; try { const t = await chrome.tabs.get(tabId); url = t.url || t.pendingUrl || ''; } catch (e) {}
    let host = ''; try { host = new URL(url).hostname; } catch (e) {}
    const acc = TAB_ACCEPT.get(tabId) || [];
    if (host && acc.length && !acc.map(regOf).includes(regOf(host))) return `Redirects to ${host} – check by hand`;
    if (!host && acc.length) { // no address visible although the expected site is granted: the tab sits on a host Unlist has no access to
      let granted = false; try { granted = !!(await chrome.permissions.contains({ origins: [`*://${acc[0]}/*`] })); } catch (e) {}
      if (granted) return 'Redirected to another website – check by hand';
    }
    const ext = (url.replace(/[?#].*$/, '').match(/\.([a-z0-9]{1,5})$/i) || [])[1];
    return `Page type cannot be read (${host || 'address not visible'}${ext ? ', .' + ext + ' file' : ''}) – check by hand`;
  }
  /** The tab is gone (closed by you or the browser): "No tab with id: N" and its relatives all mean the same thing. */
  const isTabGone = m => /No tab with id|tab was closed|Tabs cannot be edited|No window with id|Cannot find tab|tab.*(removed|closed)|Invalid tab ID/i.test(String(m || ''));
  const goneTab = () => new Halt('cancelled', 'The tab was closed');
  /* ---------- the Unlist bar: what is happening in each tab, mirrored in the app when a page cannot show it ---------- */
  const STATUS = new Map(), STOP = new Set(), SL = [], BL = []; let SEQ = 0;
  const timeOf = ms => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const labelOf = p => (p && (p.first || p.label)) || 'this person';
  /** Show a status in the tab's bar. Fire and forget: a page that cannot run scripts (about:blank, error pages) simply does not show it. */
  async function setStatus(tabId, st, wait) {
    if (tabId == null) return;
    st = Object.assign({ since: Date.now(), seq: ++SEQ }, st); STATUS.set(tabId, st);
    SL.forEach(f => { try { f(tabId, st); } catch (e) {} });
    const go = async () => {
      try { chrome.runtime.sendMessage({ type: 'unlist-status', tabId, st }).catch(() => {}); } catch (e) {}
      try {
        const run = () => chrome.scripting.executeScript({ target: { tabId }, func: s => (window.__unlist && window.__unlist.bar) ? (window.__unlist.bar(s), true) : false, args: [st] });
        let [r] = await run();
        if (!r || !r.result) { await chrome.scripting.executeScript({ target: { tabId }, files: FILES }); await run(); }
      } catch (e) {}
    };
    if (wait) await go(); else go();
  }
  /** A status writer for one site on one tab. say(mode, text, extra) */
  const sayFor = (tabId, base) => (mode, text, extra) => setStatus(tabId, Object.assign({ mode, text, kind: mode === 'wait' ? 'wait' : mode === 'action' ? 'human' : undefined }, base, extra), extra && extra.wait);
  const stepText = (ctx, what, n, total, tick) => `${what} ${ctx.brokerName || 'the site'}${ctx.labelName ? ' for ' + ctx.labelName : ''} – step ${n} of ${total}${tick ? ', {s} s' : ''}. Please don't close this tab.`;
  const DOWN = 'The site is not responding right now – try again later';
  /** The end-of-site message: what happened, and what (if anything) you should do. */
  function endStatus(res, site, label, retryAfterMs) {
    const s = site || 'this site', f = label ? ' for ' + label : '';
    const b = ['close', 'back'];
    switch (res.state) {
      case 'ok': return (res.profiles || []).length ? { kind: 'found', text: `Read ${s}${f}: ${(res.profiles || []).length} possible listing(s). Nothing to do here – you can close this tab and decide in Unlist.${res.captchaForRemoval ? ' The “I’m not a robot” boxes only matter for removal – ignore them.' : ''}`, buttons: b }
        : res.lowConfidence ? { kind: 'unsure', text: `Looks like no results on ${s}${f}, but the page layout may have changed. Check by hand if you want to be sure. You can close this tab.`, buttons: b }
        : { kind: 'nores', text: `No listing found${f} on ${s}. Nothing to do – you can close this tab.`, buttons: b };
      case 'unsure': if (/never completed/.test(res.detail || '')) return { kind: 'timeout', text: `Unlist stopped waiting on this site – you can close this tab. The row says it waited for a check that never completed.`, buttons: ['close', 'retry', 'back'] };
        return { kind: 'unsure', text: `Unlist is not sure about ${s}${f}. Check by hand – see the row in Unlist. You can close this tab.`, buttons: b };
      case 'blocked': { const at = res.cooldownUntil || Date.now() + 3 * 3600e3; if (res.detail === BLOCKED) return { kind: 'rate', text: `${s} blocked the request. Nothing to do now – try again later or open it by hand. You can close this tab.`, buttons: ['close', 'retry', 'back'], retryAt: at }; if (res.detail === DOWN) return { kind: 'rate', text: `${s} is not responding right now. Nothing to do – Unlist will try again after ${timeOf(at)}. You can close this tab.`, buttons: ['close', 'retry', 'back'], retryAt: at }; return { kind: 'rate', text: `${s} says too many requests. Nothing to do now – Unlist will try again after ${timeOf(at)}. You can close this tab.`, buttons: ['close', 'retry', 'back'], retryAt: at }; }
      case 'paywall': return { kind: 'paywall', text: `This site asks for a payment card – do not pay. Unlist has stopped here. Use its opt-out form or an email instead.`, buttons: b };
      case 'gone': return { kind: 'gone', text: `${s} no longer operates. Nothing to do – you can close this tab.`, buttons: b };
      case 'human': return { kind: 'human-end', text: `${s} wants a human check. Use "Open and retry" for this site in Unlist when you are ready.`, buttons: ['close', 'retry', 'back'] };
      case 'error': return { kind: 'error', text: `Unlist could not read ${s}${f}. Check this one by hand with the manual steps in Unlist. You can close this tab.`, buttons: ['close', 'retry', 'back'] };
      case 'skipped': return /You (skipped|stopped)/.test(res.detail || '') ? { kind: 'done', text: 'You skipped this site – Unlist moved on. You can close this tab.', buttons: b } : null;
      case 'interactive': case 'covered': case 'cancelled': return null;
      default: return { kind: 'done', text: `Finished on this site – you can ignore this tab; Unlist will reuse or close it.`, buttons: b };
    }
  }
  try { if (available) chrome.runtime.onMessage.addListener((m, sender) => { if (!m || !m.type) return; if (m.type === 'unlist-stop' && sender && sender.tab) STOP.add(sender.tab.id); BL.forEach(f => { try { f(m, sender); } catch (e) {} }); }); } catch (e) {}
  const stopped = tabId => { if (STOP.has(tabId)) throw new Halt('skipped', 'You stopped this site'); };
  async function call(tabId, name, args, tries) {
    let last = null;
    for (let i = 0; i < (tries || 3); i++) {
      try {
        await waitLoad(tabId);
        await chrome.scripting.executeScript({ target: { tabId }, files: FILES });
        const [r] = await chrome.scripting.executeScript({ target: { tabId }, func: (n, a, s) => { if (s && window.__unlist.bar) window.__unlist.bar(s); return window.__unlist[n](...a); }, args: [name, args || [], name === 'bar' ? null : STATUS.get(tabId) || null] });
        if (r && r.result != null) return r.result;
      } catch (e) {
        if (e instanceof Halt) throw e;
        if (isTabGone(e.message)) throw goneTab();
        last = e;
        if (/Cannot access|permission|cannot be scripted/i.test(e.message)) throw new Halt('error', await unreadable(tabId));
      }
      await sleep(800); // the page probably navigated; try again on the new document
    }
    { const lc = new Halt('error', 'Lost contact with the page – try again'); lc.tech = last && last.message; throw lc; }
  }
  /** After a page load: stop with state 'gone' if the domain is dead, taken over, parked or moved. ctx = {tabId, accept, started} */
  const GONE = { takeover: 'Domain taken over – shows a court notice, no listings', parked: 'Domain is parked or for sale', shutdown: 'Site says it has shut down' };
  /** Can this host be reached from the extension page (which has host access, so a TypeError means DNS/connect failure)? -> 'up' | 'down' | 'offline' | 'unknown' */
  async function probe1(url) {
    try { await fetch(url, { method: 'HEAD', mode: 'no-cors', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(8000) }); return 'up'; }
    catch (e) { return e && e.name === 'TimeoutError' || e && e.name === 'AbortError' ? 'unknown' : 'down'; }
  }
  async function hostProbe(host) {
    if (!host) return 'unknown';
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline';
    let r = await probe1('https://' + host + '/'); if (r === 'down') { const h = await probe1('http://' + host + '/'); r = h; }
    if (r !== 'down') return r === 'up' ? 'up' : 'unknown';
    let ctl = 'https://www.bing.com/'; try { ctl = new URL((searchConf().bing || ENGINE_URLS.bing).replace('{q}', 'x')).origin + '/'; } catch (e) {} // a known-good, permitted host: if it fails too, we are offline
    return (await probe1(ctl)) === 'up' ? 'down' : 'offline';
  }
  async function checkGone(ctx) {
    let t; try { t = await chrome.tabs.get(ctx.tabId); } catch (e) { throw new Halt('cancelled', 'The tab was closed'); }
    // Signals that the browser is showing its own error page (Chrome: chrome-error:, Firefox: about:neterror / about:certerror, a blank tab, an error title,
    // or an injection refusal). They only make the page suspicious; whether the domain is really dead is decided by a network probe.
    let sus = /^(chrome-error:|about:neterror|about:certerror|about:blank)/i.test(t.url || '') || /problem loading page|server not found|unable to connect|can.t be reached|can.t reach this page|not found.*dns/i.test(t.title || '');
    if (!sus) try { await chrome.scripting.executeScript({ target: { tabId: ctx.tabId }, func: () => 1 }); } catch (e) { sus = true; } // the error page refuses scripts; the wording differs per browser, so any refusal is only a hint
    if (sus) {
      const probe = await hostProbe(hostOf(ctx.lastUrl || ctx.url || ''));
      if (probe === 'down') throw new Halt('gone', 'Domain does not load');
      if (probe === 'offline') throw new Halt('error', 'No internet connection – scan again when you are online');
      // reachable (or unknown): carry on; an unreadable page is reported by the step that needs it
      if (/^(chrome-error:|about:neterror|about:certerror)/i.test(t.url || '')) throw new Halt('error', 'The site did not respond');
    }
    let d = null; try { d = (await call(ctx.tabId, 'pageState', [ctx.accept || []], 1)).defunct; } catch (e) { if (e instanceof Halt && e.kind === 'cancelled') throw e; }
    // A redirect to another host may be a rebrand that still lists people, so it is reported as unreadable, never as gone.
    if (d && d.kind === 'moved') throw new Halt('error', 'Redirects to ' + d.detail + ' – check this one by hand');
    if (d) throw new Halt('gone', GONE[d.kind] || 'Site is no longer operating');
  }
  const hostOf = u => { try { return new URL(/^https?:/i.test(u) ? u : 'https://' + u).hostname; } catch (e) { return ''; } };
  const acceptFor = (recipe, source, extra) => {
    const out = [source && source.domain, extra];
    if (recipe) {
      out.push(recipe.url, recipe.parent, recipe.optOutUrl, ...(recipe.mirrorSites || []).map(m => m.url || m));
      for (const st of recipe.steps || []) for (const a of st.actions || []) if (a.actionType === 'navigate' && a.url) out.push(a.url);
    }
    return out.filter(Boolean).map(hostOf).filter(h => h && !/\$\{/.test(h));
  };
  async function focus(tabId) {
    try { const t = await chrome.tabs.update(tabId, { active: true }); await chrome.windows.update(t.windowId, { focused: true, drawAttention: true }); } catch (e) {}
  }

  /* ---------- human checks ---------- */
  async function passChallenge(ctx) {
    if (ctx.ignoreWall) return; // you said there is no check on this page
    let st = await call(ctx.tabId, 'pageState');
    if (st.paywall && ctx.mode === 'scan') throw new Halt('paywall', PAYWALL); // checked before any bot-wall logic; Unlist never types into such fields
    if (st.cfBlock && ctx.mode === 'scan') { const g = new Halt('blocked', BLOCKED); g.diag = st.diag; throw g; } // Cloudflare's "Sorry, you have been blocked": nothing a person can pass
    if (st.gateway && ctx.mode === 'scan') { const g = new Halt('blocked', DOWN); g.diag = st.diag; throw g; } // a gateway or timeout page: the site is down, so try it again later
    for (let i = 0; st.challenge && i < (ctx.challengeWait ? 2 : 12); i++) { await sleep(1000); st = await call(ctx.tabId, 'pageState'); } // many checks clear by themselves
    if (!st.challenge) return;
    if (!ctx.interactive) { const hh = new Halt('human', 'The site wants to check that you are human'); hh.diag = st.diag; throw hh; }
    ctx.log('Waiting for you to pass the site’s “are you human” check…'); ctx.waits = (ctx.waits || 0) + 1;
    await focus(ctx.tabId);
    if (ctx.say) ctx.say('action', 'this site is checking that you are human – complete the check shown below. Unlist continues by itself afterwards.', { kind: 'human', buttons: ASK });
    await humanWait(ctx, 'challenge', ctx.challengeWait);
    await waitLoad(ctx.tabId);
  }
  /** Waiting for you. Looks at the page every 2 s and leaves by itself when the page turns into results, "no results", a 404, a payment wall or a rate limit;
   *  "Skip this site" and "There is no check here" are always in the bar; with no interaction on the page for tuning.humanWait (3 min) it gives up on this site only. */
  const ASK = ['skip', 'nocheck', 'back'];
  async function humanWait(ctx, kind, idleMs) {
    const idle = idleMs || tuning().humanWait || 180000; let last = Date.now();
    for (;;) {
      stopped(ctx.tabId);
      if (ctx.cancelled && ctx.cancelled()) throw new Halt('cancelled', 'Stopped');
      let p; try { p = await call(ctx.tabId, 'humanProbe', [kind], 1); } catch (e) { if (e instanceof Halt && e.kind === 'error') { await sleep(1000); continue; } throw e; }
      if (p.skip) throw new Halt(ctx.mode === 'scan' ? 'skipped' : 'human', 'You skipped this site');
      if (p.nocheck) { ctx.ignoreWall = true; if (ctx.say) ctx.say('wait', 'Reading the page – nothing for you to do.', { buttons: ['stop'] }); return 'nocheck'; }
      if (p.solved || p.page) { if (ctx.say) ctx.say('wait', 'Reading the page – nothing for you to do.', { buttons: ['stop'] }); await waitLoad(ctx.tabId); return p.solved ? 'solved' : 'page'; }
      if (ctx.mode === 'scan' && ctx.extractAction) { // the results may already be on the page
        try { const pk = await call(ctx.tabId, 'run', [ctx.extractAction, ctx.data, { timeoutMs: 1500 }], 1); if (pk && pk.ok && ((pk.profiles || []).length || !pk.lowConfidence)) { ctx.ignoreWall = true; return 'page'; } } catch (e) { if (e instanceof Halt && e.kind !== 'error') throw e; }
      }
      last = Math.max(last, p.touch || 0);
      if (Date.now() - last > idle) { const h = new Halt(ctx.mode === 'scan' ? 'unsure' : 'human', ctx.mode === 'scan' ? 'Waited for a check that never completed – check this site by hand' : kind === 'challenge' ? 'The human check was not completed' : 'The CAPTCHA was not solved in time'); h.timedOut = true; try { h.diag = (await call(ctx.tabId, 'pageState', [], 1)).diag; } catch (x) {} throw h; }
      await sleep(2000);
    }
  }
  async function needCaptcha(ctx) {
    const st = await call(ctx.tabId, 'captchaState');
    if (st.solved) return;
    if (!ctx.interactive) throw new Halt('interactive', 'Needs a CAPTCHA to search'); // met part-way through a bulk run
    ctx.log('Waiting for you to solve the CAPTCHA…'); ctx.waits = (ctx.waits || 0) + 1;
    await focus(ctx.tabId);
    await humanWait(ctx, 'captcha', ctx.challengeWait);
  }

  /* ---------- the action loop ---------- */
  const PAYWALL = 'Asks for a payment card to show results – do not pay. Request removal by email or the opt-out form instead.';
  const samePage = (a, b) => { try { const x = new URL(a), y = new URL(b); return x.origin === y.origin && x.pathname.replace(/\/$/, '') === y.pathname.replace(/\/$/, ''); } catch (e) { return false; } };
  const BUSY = 'The site refused the request (busy or rate-limited) – try again later';
  /** After a failed step: does the page show a bot wall (captcha control, "are you a robot" text)? */
  const humanWall = (pg, ctx) => !(ctx && ctx.ignoreWall) && !!pg && !!(pg.challenge || pg.wall); // only a challenge you can SEE; a captcha script, a hidden token field or the reCAPTCHA badge is not one
  /** A near-empty page with no forms: the error body of a busy or rate-limiting server. */
  const tinyPage = pg => !!pg && !!(pg.tiny || pg.rate) && !(pg.captcha && pg.captcha.present);
  /** Plain words for the person; the raw reason (selectors, internal messages) is kept for the report and the row's "Technical details". */
  const TECHY = /results not found on the page|^missing |page does not say|page address does not contain|nothing to click|could not find your record|no click choice|unknown step|script failed|needs a script|cannot read|is not a function|undefined|selector|xpath/i;
  const plain = m => TECHY.test(String(m || '')) ? 'Unlist could not read this page – open it and check by hand' : m;
  /** The page offers a choice Unlist cannot make safely: stop before anything is typed or sent. */
  function optionHalt(ctx, label) {
    const lb = (label || (ctx.guard && ctx.guard.label) || 'Remove My Information');
    if (ctx.say) ctx.say('action', `choose “${lb}” (not “Your Privacy Choices”), fill in the form and submit – Unlist could not do this page by itself.`, { kind: 'human', buttons: ['back'] });
    const h = new Halt('error', 'Opt-out page changed – do this one by hand'); h.diag = ctx.formDiag; h.keepBar = true; return h; // the ACTION bar stays: it says what to choose by hand
  }
  /* ---------- the step log: what each step did, for the row ("What happened") and the report. Page = host + path only, never a query string. ---------- */
  const keyOf = a => (a && a.id) || JSON.stringify((a && a.elements) || a || '');
  const MAIL = ['emailConfirmation', 'getEmailData'];
  const SEARCHY = new Set(['firstName', 'lastName', 'fullName', 'middleName', 'city', 'state', 'fullState', 'cityState', 'age']); // what a search form takes; anything else typed or ticked is a request
  /** The click steps the run meets, in order, up to the first step that needs the person's mailbox. The last of them is the "final submit". */
  function clicksBeforeMail(actions) {
    const out = []; let stop = false;
    const walk = list => { for (const a of list || []) { if (stop) return; if (MAIL.includes(a.actionType)) { stop = true; return; } if (a.actionType === 'click') out.push(a); walk(a.actions); walk(a.next); } };
    walk(actions); return out;
  }
  const pagePath = u => { try { const x = new URL(u); return x.host + x.pathname; } catch (e) { return ''; } };
  function describeAction(a) {
    switch (a.actionType) {
      case 'navigate': { try { return 'open ' + String(a.url).replace(/^https?:\/\//, '').replace(/[?#].*$/, ''); } catch (e) { return 'open a page'; } }
      case 'fillForm': return 'fill in: ' + (a.elements || []).map(e => String(e.type).replace(/^\$generated_(\w+)\$$/, 'made-up $1')).join(', ');
      case 'click': return 'press ' + ((a.elements || [])[0] ? (a.elements[0].type || 'a control') : 'a control');
      case 'expectation': case 'condition': { const e = (a.expectations || [])[0] || {}; return 'check the page' + (e.type === 'text' ? ' says “' + String(e.expect || '').slice(0, 50) + '”' : e.type === 'url' ? ' address has “' + String(e.expect || '').slice(0, 40) + '”' : ''); }
      case 'solveCaptcha': return 'CAPTCHA' + (a.captchaType ? ' (' + a.captchaType + ')' : '') + ' – you solve it';
      case 'getCaptchaInfo': return 'look for a CAPTCHA';
      case 'generateEmail': return 'use your email address';
      case 'getEmailData': return 'emailed code – you type it';
      case 'emailConfirmation': return 'emailed confirmation link';
      case 'chooseOption': return 'choose “' + (a.label || '') + '”';
      case 'executeScript': return 'page helper';
      case 'extract': return 'read the results';
      default: return a.actionType;
    }
  }
  function beginStep(ctx, a) {
    if (!ctx.steps) return null;
    const r = { n: ctx.steps.length + 1, kind: a.actionType, target: describeAction(a), t0: Date.now(), w0: ctx.waits || 0 }; ctx.steps.push(r); return r;
  }
  async function endStep(ctx, r, how, err) {
    if (!r) return; r.ms = Date.now() - r.t0;
    if (how === 'done') { if (r.fail) { r.outcome = 'failed'; r.reason = r.fail; } else if (r.skip) { r.outcome = 'skipped'; r.reason = r.skip; } else r.outcome = (ctx.waits || 0) > r.w0 ? 'waited for you' : 'done'; }
    else if (how === 'stopped') { r.outcome = 'stopped'; r.reason = 'test: not pressed'; }
    else if (err && err.kind === 'awaiting-email') { r.outcome = 'waited for you'; r.reason = 'waiting for the link in the email'; }
    else { r.outcome = 'failed'; r.reason = String((err && (err.tech || err.message)) || 'failed').slice(0, 140); }
    try { const t = await chrome.tabs.get(ctx.tabId); r.page = pagePath(t.url); } catch (e) {}
    delete r.t0; delete r.w0; delete r.skip; delete r.fail;
  }
  /** Is this expectation something that confirms a request (text or address the site shows), not just "the page has loaded"? */
  const confirming = a => (a.expectations || []).some(e => e.type === 'text' && e.expect || e.type === 'url' && e.expect || e.type === 'element' && /contains\(|normalize-space|text\(\)|starts-with/.test(e.selector || '') && !/not\(/.test(e.selector || ''));
  /** Test run: look at the control about to be pressed and decide whether this is the step that must not happen. */
  async function dryCheck(ctx, a, rec) {
    let info; try { info = await call(ctx.tabId, 'clickInfo', [a, ctx.data], 1); } catch (e) { if (e instanceof Halt && e.kind === 'cancelled') throw e; info = null; }
    if (!info || !info.ok || info.none) return; // the normal path reports a control that is missing
    if (rec) rec.target = 'press ' + info.desc;
    let why = null;
    if (keyOf(a) === ctx.finalKey) why = 'final';
    else if (info.kind === 'submit' && ctx.sens) why = 'submit';
    else if ((info.kind === 'link' || info.kind === 'other') && ctx.sens) why = 'unclear';
    if (!why) return;
    ctx.plan.control = { desc: info.desc, action: info.action };
    let arm = null; try { arm = await call(ctx.tabId, 'dryArm', [], 1); } catch (e) { if (e instanceof Halt && e.kind === 'cancelled') throw e; }
    try { await chrome.scripting.executeScript({ target: { tabId: ctx.tabId }, world: 'MAIN', func: () => { const no = () => { throw new Error('Unlist test: nothing is sent'); }; try { HTMLFormElement.prototype.submit = no; HTMLFormElement.prototype.requestSubmit = no; } catch (e) {} try { navigator.sendBeacon = () => false; } catch (e) {} try { const f = window.fetch; window.fetch = function (u, o) { const m = String((o && o.method) || (u && u.method) || 'GET').toUpperCase(); return /^(GET|HEAD)$/.test(m) ? f.apply(this, arguments) : Promise.reject(new TypeError('Unlist test: nothing is sent')); }; const xs = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m) { if (!/^(GET|HEAD)$/i.test(m)) throw new Error('Unlist test: nothing is sent'); return xs.apply(this, arguments); }; } catch (e) {} } }); } catch (e) {} // belt and braces: scripted sends are refused too (Firefox may refuse this; the page-level guard above still applies)
    if (arm && arm.ok) { ctx.plan.control = { desc: arm.control, action: arm.action || info.action }; ctx.plan.form = { action: arm.action, method: arm.method, fields: arm.fields }; }
    ctx.formDiag = await call(ctx.tabId, 'formDiag', [], 1).catch(() => null);
    throw new DryStop(why, why === 'unclear' ? 'Unlist cannot tell whether this step sends your request' : 'Test finished');
  }
  async function runActions(ctx, actions) {
    for (const [ai, a] of actions.entries()) {
      if (ctx.cancelled && ctx.cancelled()) throw new Halt('cancelled', 'Stopped');
      stopped(ctx.tabId);
      const rec = beginStep(ctx, a);
      let sig;
      try { sig = await runOne(ctx, a, ai, actions, rec); }
      catch (e) { await endStep(ctx, rec, e instanceof DryStop ? 'stopped' : 'failed', e); throw e; }
      await endStep(ctx, rec, 'done');
      if (sig === 'stop') return 'stop';
    }
  }
  async function runOne(ctx, a, ai, actions, rec) {
      const sayStep = (what, tick) => { if (ctx.say) ctx.say('wait', (ctx.retrying ? 'Trying again: ' : '') + stepText(ctx, what, ai + 1, actions.length, tick), { buttons: ['stop'], phase: what === 'Loading' ? 'loading' : 'searching' }); };
      if (ctx.say) {
        if (a.actionType === 'navigate') sayStep('Loading', true);
        else if (a.actionType === 'extract' || a.actionType === 'expectation') sayStep('Reading results from', true);
        else if (a.actionType === 'fillForm' || a.actionType === 'click') sayStep(ctx.mode === 'optout' ? (ctx.dry ? 'Testing (nothing is sent) the opt-out form on' : 'Filling in the opt-out form on') : 'Searching', false);
      }
      switch (a.actionType) {
        case 'navigate': {
          const url = Lib.buildUrl(a, ctx.data[a.dataSource || 'userProfile'] || ctx.data.userProfile);
          ctx.log('Opening ' + new URL(url).hostname);
          ctx.lastUrl = url;
          ctx.started = Date.now(); TAB_ACCEPT.set(ctx.tabId, ctx.accept || []);
          STATS.loads++;
          try { await chrome.tabs.update(ctx.tabId, { url }); } catch (e) { throw isTabGone(e.message) ? goneTab() : e; }
          await sleep(400); await waitLoad(ctx.tabId);
          if (ctx.mode === 'scan') await checkGone(ctx);
          await passChallenge(ctx);
          break;
        }
        case 'generateEmail': ctx.data.fetchedEmail = { email: ctx.email }; break;
        case 'getCaptchaInfo': break;
        case 'solveCaptcha': {
          if (a.captchaType === 'image' || a.captchaType === 'basic-math') { // picture / sum CAPTCHAs have no token to watch for: the person types the answer into the page
            if (!ctx.interactive) throw new Halt('interactive', 'Needs a CAPTCHA to search');
            await focus(ctx.tabId); ctx.waits = (ctx.waits || 0) + 1;
            const nx = actions.slice(actions.indexOf(a) + 1).find(x => x.actionType === 'expectation' && x.expectations && x.expectations[0] && x.expectations[0].selector);
            const r = await call(ctx.tabId, 'ask', [{ text: a.captchaType === 'basic-math' ? 'Type the answer to the sum shown on the page into its box, then press Continue.' : 'Type the characters shown in the picture into the box on the page, then press Continue.', ok: 'Continue', skip: 'Cancel', until: nx ? nx.expectations[0].selector : null }]);
            if (r.skipped) throw new Halt('human', 'The CAPTCHA was not solved');
            if (r.auto) ctx.skipClick = true; // the person already pressed the site's own button
            break;
          }
          if (ctx.say) ctx.say('action', 'solve the CAPTCHA shown below. Unlist continues by itself afterwards.', { kind: 'human', buttons: ASK });
          await needCaptcha(ctx); if (ctx.say) sayStep('Searching'); break;
        }
        case 'getEmailData': {
          if (ctx.dry) throw new DryStop('mail', 'The next step needs the code the site emails');
          if (!ctx.interactive) throw new Halt('human', 'The site emails a verification code');
          await focus(ctx.tabId); ctx.waits = (ctx.waits || 0) + 1;
          if (ctx.say) ctx.say('action', `type the verification code that ${ctx.brokerName} emailed to you into the box below. Unlist continues by itself afterwards.`, { kind: 'human', buttons: ASK });
          const r = await call(ctx.tabId, 'ask', [{ text: `${ctx.brokerName} has emailed a verification code to ${ctx.email}. Type it here:`, input: 'Verification code', skip: 'Later' }]);
          if (r.skipped || !r.value) throw new Halt('awaiting-email', 'Waiting for the emailed verification code');
          ctx.data.emailData = Object.fromEntries((a.extract || ['verificationCode']).map(k => [k, r.value]));
          break;
        }
        case 'emailConfirmation': {
          // The site has been sent the request and emails a link. Unlist never reads mail: the run stops here, the row says "waiting for the confirmation email",
          // and the steps after the link run only when the person pastes the link (resumeAfterEmail). Nothing after this point is ever marked done unless it was done.
          if (ctx.dry) throw new DryStop('mail', 'The next step needs the link the site emails');
          ctx.submitted = true;
          throw new Halt('awaiting-email', 'Waiting for you to click the link in the email');
        }
        default: {
          if (a.actionType === 'fillForm' && (a.elements || []).some(e => e.type === 'email') && a.dataSource !== 'fetchedEmail')
            ctx.data.extractedProfile = Object.assign({}, ctx.data.extractedProfile, { email: ctx.email });
          if (ctx.mode === 'scan' && (a.actionType === 'fillForm' || a.actionType === 'click')) { ctx.formUsed = true; if (a.actionType === 'fillForm' && a.selector) ctx.formSel = a.selector; }
          if (a.actionType === 'click' && ctx.skipClick) { ctx.skipClick = false; if (rec) rec.skip = 'you already pressed the site’s own button'; return; }
          if (a.actionType === 'click' && ctx.mode === 'optout') await sleep(600);
          if (ctx.guard && (a.actionType === 'fillForm' || a.actionType === 'click')) { // never type into, or submit, the wrong form of a page that offers several choices
            const g = await call(ctx.tabId, 'optionCheck', [ctx.guard.label], 1);
            if (!g.present || !g.selected) { ctx.formDiag = await call(ctx.tabId, 'formDiag', [], 1).catch(() => null); throw optionHalt(ctx); }
            if (a.actionType === 'click') ctx.guard = null;
          }
          if (ctx.mode === 'optout' && a.actionType === 'click') {
            if (ctx.dry) await dryCheck(ctx, a, rec); // a test run stops BEFORE the step that would send the request (throws DryStop)
            else if (keyOf(a) === ctx.finalKey) ctx.formDiag = await call(ctx.tabId, 'formDiag', [], 1).catch(() => null); // labels, names and types of the form that is about to be sent (never values)
          }
          const exec = () => call(ctx.tabId, 'run', [a, ctx.data, { timeoutMs: ctx.timeoutMs }]);
          let r;
          try { r = await exec(); }
          catch (e) { if (ctx.afterConfirm) { ctx.unconfirmed = 'Unlist cannot read the page the link opened'; if (rec) rec.fail = ctx.unconfirmed; return 'stop'; } throw e; } // confirmation pages may be on a host Unlist cannot read
          // a recipe step that waits for "no Turnstile / captcha frame" fails on pages that only carry an invisible widget: with nothing visible, carry on
          if (!r.ok && ctx.mode === 'scan' && a.actionType === 'expectation' && /not\(/.test(JSON.stringify(a.expectations || [])) && /turnstile|captcha|challenge/i.test(JSON.stringify(a.expectations || [])) && r.page && !humanWall(r.page) && !r.page.paywall) r = { ok: true };
          if (!r.ok && a.actionType === 'expectation' && a.failSilently && r.page && !humanWall(r.page) && !r.page.paywall) r = { ok: true, skipped: true };
          if (!r.ok && r.page && r.page.paywall && ctx.mode === 'scan') { const pw = new Halt('paywall', PAYWALL); pw.diag = r.page.diag; throw pw; }
          if (!r.ok && r.page && r.page.challenge && !ctx.ignoreWall) { await passChallenge(ctx); r = await exec(); }
          else if (!r.ok && r.page && r.page.captcha.present && !r.page.captcha.solved && /captcha|turnstile/i.test(JSON.stringify(a))) { await needCaptcha(ctx); r = await exec(); }
          if (ctx.plan && a.actionType === 'fillForm' && r.filled) { r.filled.forEach(f => ctx.plan.fields.push(Object.assign({ step: rec ? rec.n : 0 }, f))); if (r.filled.some(f => !SEARCHY.has(f.type))) ctx.sens = true; }
          if (a.actionType === 'chooseOption') {
            if (r.ok && r.skipped) return;
            if (r.ok) { ctx.guard = { label: a.label }; await sleep(900); ctx.formDiag = await call(ctx.tabId, 'formDiag', [], 1).catch(() => null); if (ctx.plan) ctx.plan.chosen.push(a.label); return; }
            ctx.formDiag = await call(ctx.tabId, 'formDiag', [], 1).catch(() => null); throw optionHalt(ctx, a.label);
          }
          if (!r.ok) {
            // the final button was pressed and then a later step failed: the request IS sent. Say so and ask the person to look - never switch to guided mode (that could send it twice) and never call it a success
            if (ctx.mode === 'optout' && (ctx.finalPressed || ctx.afterConfirm)) { ctx.unconfirmed = plain(r.error) === r.error ? r.error : 'the page was not what Unlist expected'; if (rec) rec.fail = String(r.error).slice(0, 140); return 'stop'; }
            // a results page that shows a CAPTCHA next to each result: the CAPTCHA only gates the removal, and the results are readable – read them first
            if (ctx.mode === 'scan' && ctx.extractAction && a.actionType !== 'extract' && r.page && (r.page.wall || r.page.challenge || (r.page.captcha && r.page.captcha.present)) && !r.page.rate && !r.page.notFound && !r.page.paywall) {
              if (ctx.say) ctx.say('wait', 'Reading results – nothing for you to do. Ignore the “I’m not a robot” boxes: they only matter for removal.', { buttons: ['stop'] });
              let pk = null; try { pk = await call(ctx.tabId, 'run', [ctx.extractAction, ctx.data, { timeoutMs: 2500 }], 1); } catch (x) { if (x instanceof Halt) throw x; }
              if (pk && pk.ok && ((pk.profiles || []).length || !pk.lowConfidence)) { ctx.profiles.push(...(pk.profiles || [])); ctx.captchaForRemoval = true; if (pk.lowConfidence) ctx.lowHint = pk.hint; return 'stop'; }
            }
            const pg = r.page, tokenWait = !ctx.interactive && a.actionType === 'expectation' && /turnstile-response|captcha-response/i.test(JSON.stringify(a.expectations || [])) && pg && pg.captcha.present && !pg.captcha.solved;
            if (ctx.mode === 'scan' && pg && pg.defunct && pg.defunct.kind !== 'moved') { const gg = new Halt('gone', GONE[pg.defunct.kind] || 'Site is no longer operating'); throw gg; } // a shutdown notice that only shows after the first step
            if (ctx.mode === 'scan' && missingMsg(r.error)) throw new Halt('skipped', missingMsg(r.error));
            if (ctx.mode === 'scan' && pg && pg.notFound && !pg.rate) { const bu = new Halt('badurl', 'The site did not accept this name in its address – check by hand'); bu.diag = pg.diag; throw bu; } // the site\'s own "page not found": never "no results"
            if (ctx.mode === 'scan' && pg && pg.gateway) { const gw = new Halt('blocked', DOWN); gw.diag = pg.diag; gw.tech = r.error; throw gw; }
            const kind = pg && pg.blocked ? 'blocked' : tokenWait ? 'interactive' : pg && pg.rate ? 'blocked' : humanWall(pg, ctx) ? 'human' : tinyPage(pg) ? 'blocked' : 'error';
            let sameForm = false; if (kind === 'error' && ctx.mode === 'scan' && ctx.formUsed && ctx.formSel) { try { sameForm = !!(await call(ctx.tabId, 'has', [ctx.formSel], 1)); } catch (x) {} }
            const hh = new Halt(kind, tokenWait ? 'Needs a CAPTCHA to search' : kind === 'blocked' && pg && pg.cfBlock ? BLOCKED : kind === 'blocked' && (tinyPage(pg) || (pg && pg.rate)) ? BUSY : kind === 'human' ? 'The site wants to check that you are human' : kind === 'error' && ctx.mode === 'scan' && ctx.formUsed && (sameForm || samePage(pg && pg.url, ctx.lastUrl)) ? 'The search form did not submit – site may have changed' : plain(r.error));
            hh.tech = r.error;
            if (kind === 'error' && a.actionType === 'extract') hh.extractFail = true;
            hh.diag = r.page && r.page.diag; throw hh;
          }
          if (a.actionType === 'click') {
            const cl = r.clicked || [];
            if (rec) { if (cl.length) rec.target = 'press ' + cl.map(c => c.desc).join(', '); else rec.skip = 'not needed on this page'; }
            if (ctx.plan) { cl.filter(c => c.tick).forEach(c => ctx.plan.ticks.push({ step: rec ? rec.n : 0, label: c.desc, checked: c.checked })); if (r.selected) ctx.plan.selected = r.selected; }
            if (cl.some(c => c.tick)) ctx.sens = true;
            if (ctx.mode === 'optout' && cl.length && keyOf(a) === ctx.finalKey) ctx.finalPressed = true; // the last click that sends the form
          }
          if ((a.actionType === 'expectation' || a.actionType === 'condition') && (a.actions || []).length && r.met === false && rec) rec.skip = 'the page did not ask';
          if (ctx.mode === 'optout' && ctx.finalPressed && a.actionType === 'expectation' && confirming(a)) { const e = (a.expectations || []).find(x => x.type === 'text' || x.type === 'url') || (a.expectations || [])[0] || {}; ctx.evidence = { kind: e.type, expect: String(e.expect || '').slice(0, 80) }; }
          if (a.actionType === 'extract') { ctx.profiles.push(...r.profiles); if (r.lowConfidence) ctx.lowHint = r.hint; }
          if (a.actionType === 'extract' && ctx.mode === 'scan' && (r.profiles || []).length) { try { const pg2 = await call(ctx.tabId, 'pageState', [], 1); if (pg2 && pg2.wall) ctx.captchaForRemoval = true; } catch (x) { if (x instanceof Halt) throw x; } }
          if (r.next && r.next.length && await runActions(ctx, r.next) === 'stop') return 'stop';
          if (a.actionType === 'click') { await sleep(900); await waitLoad(ctx.tabId); }
        }
      }
  }

  /* ---------- queries ---------- */
  const ageOf = p => p.birthYear ? new Date().getFullYear() - Number(p.birthYear) : null;
  function queriesFor(person, deep, pathName) {
    const names = [], seen = new Set();
    for (const v of V.personNameVariants(person)) {
      if (v.loose || /\s/.test(v.first.trim())) continue; // skip "First M" forms; brokers index by first + last
      const k = (v.first + '|' + v.last).toLowerCase();
      if (!seen.has(k)) { seen.add(k); names.push(v); }
    }
    // A surname with a space, apostrophe, hyphen or dot ("Mc Allister", "O' Brien", "De La Cruz", "Smith-Jones"): sites build addresses from it, and many answer
    // "page not found" for the spaced form. The compact form is always tried, first when the name goes into the address path, and both fit in quick mode.
    if (names[0] && /[\s'’\-.]/.test(names[0].last.trim())) {
      const compact = names[0].last.replace(/[\s'’\-.]/g, ''), cv = Object.assign({}, names[0], { last: compact, full: (names[0].first + ' ' + compact).trim() });
      const rest = names.filter(n => (n.first + '|' + n.last).toLowerCase() !== (cv.first + '|' + cv.last).toLowerCase() && n !== names[0]);
      const spaced = Object.assign({}, names[0]); names.splice(0, names.length, cv, Object.assign(spaced, { twin: true }), ...rest); // the compact spelling goes first on every site; if it finds people, the spaced twin is not needed
    }
    if (!names.length) names.push({ first: '', last: '', full: '' }); // an entry without a name: phone/address only
    const places = [], ps = new Set();
    for (const a of person.addresses || []) {
      const k = (a.city + '|' + a.state).toLowerCase();
      if (a.city && a.state && !ps.has(k)) { ps.add(k); places.push({ city: a.city, state: a.state.toUpperCase() }); }
    }
    if (!places.length) places.push({ city: '', state: '' });
    const out = [];
    for (const n of names.slice(0, deep ? 4 : 2)) for (const pl of places.slice(0, deep ? 4 : 1))
      out.push({ twin: !!n.twin, firstName: n.first, lastName: n.last, middleName: person.middle || '', fullName: n.full, city: pl.city, state: pl.state, age: ageOf(person) || '', birthYear: person.birthYear || '',
        addresses: places.filter(x => x.city), email: (person.emails || [])[0] || '', phone: V.phoneDigits((person.phones || [])[0] || '') });
    return out;
  }
  const MSG_PLACE = 'Add a city and state for this person – this site searches by location', MSG_AGE = 'Add a birth year for this person – this site searches by age';
  /** Data the search step needs, from the URL template and from form fields filled with the person's details. */
  function missingFor(recipe, q) {
    const keys = new Set(); let walk;
    walk = list => { for (const a of list || []) {
      if (a.actionType === 'navigate') Lib.templateKeys(a.url).forEach(k => keys.add(k));
      if (a.actionType === 'fillForm' && (a.dataSource || 'userProfile') === 'userProfile') (a.elements || []).forEach(e => keys.add(e.type));
      walk(a.actions); walk(a.next);
    } };
    walk(stepOf(recipe, 'scan').actions);
    if ((keys.has('age') || keys.has('birthYear')) && !q.age) return MSG_AGE;
    if (['city', 'state', 'fullState', 'cityState'].some(k => keys.has(k)) && (!q.city || !q.state)) return MSG_PLACE;
    return null;
  }
  /** Does searching this site need the person's city and state? */
  const needsPlace = source => { const r = recipeFor(source); return r ? missingFor(r, { age: 1, city: '', state: '' }) === MSG_PLACE : /\{(city|state|zip)\}/.test(source.searchUrl || ''); };
  /** Friendly wording for a run-time "no value for X" halt. */
  function missingMsg(err) {
    const m = /^no value for “(\w+)”/.exec(err || ''); if (!m) return null;
    return /city|state|zip/i.test(m[1]) ? MSG_PLACE : /age|birth/i.test(m[1]) ? MSG_AGE : 'Add the missing detail for this person (' + m[1] + ') – this site needs it';
  }
  /** What a recipe's search step needs a person for. A recipe is interactive-only ONLY when its scan step has, at top level and not inside a
   *  conditional branch, a CAPTCHA action, or anywhere an emailed-code action. Everything else runs in the bulk scan; a run that then stops at a
   *  CAPTCHA / token expectation is recorded as 'interactive' at that point (see needCaptcha and the token check in runActions). */
  function scanNeeds(recipe) {
    const need = { captcha: false, email: false, emailField: false }, st = stepOf(recipe, 'scan'); let seenExtract = false;
    if (manualSearch(recipe)) return { captcha: true, email: false, emailField: false };
    const walk = (list, top) => { for (const a of list || []) {
      if (top && (a.actionType === 'solveCaptcha' || a.actionType === 'getCaptchaInfo') && !seenExtract) need.captcha = true; // a CAPTCHA after the extract only gates the removal: the results are already readable
      if (top && a.actionType === 'extract') seenExtract = true;
      if (['generateEmail', 'getEmailData', 'emailConfirmation'].includes(a.actionType)) need.email = true;
      if (a.actionType === 'fillForm' && (a.elements || []).some(e => e.type === 'email')) need.emailField = true;
      walk(a.actions, false); walk(a.next, false);
    } };
    walk(st && st.actions, true); return need;
  }
  const NEED_MSG = need => need.email ? 'Needs your email address and a code it emails you' : 'Needs a CAPTCHA to search';
  /** Does this recipe's search need the person's name (URL template or form field)? */
  function needsName(recipe) {
    let yes = false; const st = stepOf(recipe, 'scan');
    const walk = list => { for (const a of list || []) {
      if (a.actionType === 'navigate' && Lib.templateKeys(a.url).some(k => /^(firstName|lastName|fullName)$/.test(k))) yes = true;
      if (a.actionType === 'fillForm' && (a.elements || []).some(e => /^(firstName|lastName|fullName)$/.test(e.type))) yes = true;
      walk(a.actions); walk(a.next);
    } };
    walk(st && st.actions); return yes;
  }
  /** Does this recipe put the person's name into the address path (…/people/First-Last/…), where a spaced surname gives "page not found"? */
  function nameInPath(recipe) {
    const nav = stepOf(recipe, 'scan').actions.find(a => a.actionType === 'navigate'); if (!nav) return false;
    return Lib.templateKeys(nav.url.split('?')[0].replace(/^https?:\/\/[^/]+/, '')).some(k => /^(firstName|lastName|fullName)$/.test(k));
  }
  const STATS = { loads: 0 };
  /** Letters only, lowercase: for finding a name in page text whatever the spacing. */
  const lettersOf = s => V.normName ? V.normName(s) : String(s || '').toLowerCase().replace(/[^a-z]/g, '');
  /** The recipe's results selector failed, but is the person plainly on the page (a full name variant plus city or state)? -> a 'possible' listing, or null. */
  async function layoutFallback(person, tabId, e, ctx) {
    let text = ''; try { text = await call(tabId, 'visibleText', [8000]); } catch (x) { return null; }
    const low = lettersOf(text); if (!low) return null;
    const names = V.personNameVariants(person).filter(v => !v.loose && v.first && v.last).map(v => lettersOf(v.first + v.last));
    const nameHit = names.some(n => n && low.includes(n)); if (!nameHit) return null;
    const places = (person.addresses || []).filter(a => a.city || a.state), cityHit = places.some(a => a.city && low.includes(lettersOf(a.city))), stateHit = places.some(a => a.state && new RegExp('(,|\\s)\\s*' + a.state.trim() + '(\\b|\\d)', 'i').test(text.slice(0, 8000)));
    if (!cityHit && !stateHit) return null;
    const url = ctx.lastUrl || '';
    // A page about one person ("Name, 75 City, ST"): read it as a real listing so it is scored like any other.
    const one = []; for (const m of text.matchAll(/([A-Za-z][A-Za-z.'-]+(?: [A-Za-z][A-Za-z.'-]+){1,3}), (\d{2,3}) ([A-Za-z][A-Za-z.' -]{1,40}?), ([A-Z]{2})\b/g)) {
      const w = m[1].split(' '); if (!names.some(v => v && lettersOf(w.join('')).includes(v))) continue;
      while (w.length > 2 && names.some(v => v && lettersOf(w.slice(1).join('')).includes(v))) w.shift(); // drop words in front of the name ("Address Search Maya Rivera")
      m[1] = w.join(' '); one.push(m); if (one.length > 1) break;
    }
    if (one.length === 1 && url) return { state: 'ok', detail: 'Read from a changed page layout', urls: [url], diag: e.diag, layoutChanged: true,
      profiles: [{ name: one[0][1], age: one[0][2], addresses: [{ city: one[0][3].trim(), state: one[0][4] }], profileUrl: url, identifier: url, query: ctx.data.userProfile }] };
    const reasons = ['Name appears on the page', cityHit ? 'City appears on the page' : 'State appears on the page'];
    return { state: 'unsure', detail: 'The page layout changed, but it appears to show a listing for this name – confirm by hand', urls: [url], diag: e.diag,
      profiles: [{ generic: true, pageFallback: true, name: 'This site’s results page (layout changed)', profileUrl: url, identifier: url + '|page', textScore: 60, textReasons: reasons, idKind: 'page', query: ctx.data.userProfile, searchUrl: url }] };
  }
  /** Scan one broker for one person. -> {state:'ok'|'human'|'blocked'|'error'|'skipped'|'cancelled'|'gone', profiles, detail, urls} */
  /** Some sites have no public search: the only place to look yourself up is their removal / privacy-request page. */
  function lookupViaRemovalPage(source) { const r = recipeFor(source); if (r && manualSearch(r)) return false; const st = r && stepOf(r, 'scan'), nav = st && st.actions.find(a => a.actionType === 'navigate'); return !!(nav && OPTOUT_URL.test(nav.url || '')); }
  /** The scan steps; on a removal-page lookup the family's own pre-steps apply too (e.g. choose "Remove My Information"), without failing when the page does not ask. */
  function scanActions(recipe) {
    const actions = stepOf(recipe, 'scan').actions, fam = (OVR.families || {})[recipe.parent || recipe.url] || (OVR.families || {})[recipe.url], i = actions.findIndex(a => a.actionType === 'navigate');
    if (!fam || !(fam.preSteps || []).length || i < 0 || !OPTOUT_URL.test(actions[i].url || '')) return actions;
    return [...actions.slice(0, i + 1), ...fam.preSteps.map(a => Object.assign({}, a, { failSilently: true })), ...actions.slice(i + 1)];
  }
  async function scanRecipeInner(person, recipe, tabId, opts) {
    if (!V.hasName(person) && needsName(recipe)) return { state: 'skipped', detail: 'Needs a name to search', profiles: [] };
    let queries = queriesFor(person, opts.deep, nameInPath(recipe)); const profiles = [], seen = new Set(), urls = [], tried = new Set();
    const qKey = q => { const nav = stepOf(recipe, 'scan').actions.find(a => a.actionType === 'navigate'); return nav ? Lib.buildUrl(nav, q).toLowerCase() : JSON.stringify(q); };
    if (opts.extraOnly) { // continuing after a quick scan: the searches the quick scan made are not repeated
      queriesFor(person, false, nameInPath(recipe)).forEach(q => { try { tried.add(qKey(q)); } catch (e) {} });
      queries = queries.filter(q => { try { return !tried.has(qKey(q)); } catch (e) { return false; } });
      if (!queries.length) return { state: 'nothing-extra', profiles };
    }
    const miss = missingFor(recipe, queries[0]);
    if (miss) return { state: 'skipped', detail: miss, profiles };
    const need = scanNeeds(recipe);
    if (!opts.interactive && (need.captcha || need.email)) return { state: 'interactive', detail: NEED_MSG(need), profiles };
    if ((need.email || need.emailField) && !queries[0].email) return { state: 'skipped', detail: 'Add an email address for this person to search this site', profiles };
    let lastTech = null, okCount = 0, lastErr = null, lastDiag = null, low = false, badUrls = 0, capRem = false;
    for (const q of queries) {
      if (q.twin && profiles.length) continue; // the compact spelling already found people: its spaced twin adds nothing
      const key = qKey(q);
      if (tried.has(key)) continue; tried.add(key);
      const ctx = { tabId, mode: 'scan', interactive: !!opts.interactive, data: { userProfile: q }, profiles: [], email: q.email, brokerName: recipe.name, accept: acceptFor(recipe, opts.source), timeoutMs: opts.timeoutMs || tuning().timeoutMs || 15000, log: opts.log || (() => {}), cancelled: opts.cancelled, say: opts.say, labelName: opts.labelName, retrying: opts.retrying, ignoreWall: opts.ignoreWall, extractAction: stepOf(recipe, 'scan').actions.find(x => x.actionType === 'extract') };
      try {
        await runActions(ctx, scanActions(recipe));
        okCount++; urls.push(ctx.lastUrl); if (ctx.lowHint) low = true; if (ctx.captchaForRemoval) capRem = true;
        for (const p of ctx.profiles) { const id = p.identifier || p.profileUrl || JSON.stringify([p.name, p.age, p.addresses]); if (!seen.has(id)) { seen.add(id); profiles.push(Object.assign({ query: q, searchUrl: ctx.lastUrl }, p)); } }
      } catch (e) {
        if (!(e instanceof Halt)) e = isTabGone(e.message) ? goneTab() : new Halt('error', e.message);
        else if (e.kind === 'error' && isTabGone(e.message)) e = goneTab();
        if (e.kind === 'badurl') { badUrls++; lastErr = e.message; lastDiag = e.diag; continue; } // this spelling's address is not valid on the site: try the next one
        if (e.kind === 'error' && e.extractFail && V.hasName(person)) { // the results selector failed: does the page still plainly show this person?
          const fb = await layoutFallback(person, tabId, e, ctx); if (fb) return fb;
        }
        if (e.kind !== 'error') return { state: e.kind, detail: e.message, profiles, urls: [ctx.lastUrl], diag: e.diag };
        lastErr = e.message; lastDiag = e.diag; lastTech = e.tech;
        if (!okCount) break; // the page did not look as expected – more spellings will not help
      }
    }
    let finDiag = null; if (okCount && !profiles.length) { try { finDiag = (await call(tabId, 'pageState', [], 1)).diag; } catch (x) {} } // a clean result is only as good as the page it came from: keep its fingerprint for the report
    return okCount ? { state: 'ok', diag: finDiag || undefined, profiles, urls, captchaForRemoval: capRem || undefined, lowConfidence: low && !profiles.length, detail: low && !profiles.length ? 'Looks like “no results”, but the page layout has changed – confirm by hand' : undefined } : { state: 'error', detail: plain(lastErr) || 'Unlist could not read this site – check it by hand', tech: lastTech || (plain(lastErr) !== lastErr ? lastErr : undefined), profiles, diag: lastDiag };
  }
  /** Every result that is not a clean "found / not found" carries a small fingerprint of the page it came from (counts and a few words, no names): the report needs it. */
  async function ensureDiag(tabId, res) {
    if (!res || res.diag || !['ok', 'unsure', 'error', 'human', 'blocked'].includes(res.state)) return res;
    try { const st = await call(tabId, 'pageState', [], 1); res.diag = st && st.diag; if (res.diag && (res.profiles || []).length) res.diag = Object.assign({}, res.diag, { h1: '', body: '', snippet: '', people: res.profiles.length }); /* the page listed people: keep only counts, never page text */ if (res.diag && res.state === 'human' && !res.diag.why) res.diag.why = st.captcha && st.captcha.present ? 'captcha-widget' : 'unknown'; } catch (e) {}
    if (!res.diag) res.diag = { unavailable: 'the page could not be read again after the search' };
    return res;
  }
  /** Sites whose own name search sits behind a robot check (overrides: families[x].manual): the person runs the search, Unlist reads the results list. */
  function manualSearch(recipe) { const f = (OVR.families || {})[recipe.url] || (OVR.families || {})[recipe.parent]; const nav = ((stepOf(recipe, 'scan') || {}).actions || []).find(x => x.actionType === 'navigate'); return f && f.manual && nav && (!f.manual.only || String(nav.url).includes(f.manual.only)) ? Object.assign({ url: 'https://www.' + recipe.url + '/' }, f.manual) : null; }
  async function scanManual(person, recipe, tabId, opts, man) {
    if (!V.hasName(person)) return { state: 'skipped', detail: 'Needs a name to search', profiles: [] };
    if (!opts.interactive) return { state: 'interactive', detail: 'Needs a CAPTCHA to search', profiles: [] };
    const q = queriesFor(person, false, false)[0] || {}, full = [q.firstName, q.lastName].filter(Boolean).join(' ');
    const ctx = { tabId, interactive: true, accept: acceptFor(recipe, opts.source, man.url), started: Date.now(), url: man.url }; TAB_ACCEPT.set(tabId, ctx.accept);
    try {
      STATS.loads++; await chrome.tabs.update(tabId, { url: man.url }); await sleep(400); await waitLoad(tabId); await checkGone(ctx);
      opts.say('action', String(man.say || 'search for {name} here. Unlist reads the results.').replace('{name}', full), { kind: 'human', buttons: ['stop'] });
      for (const end = Date.now() + (man.waitMs || 360000); Date.now() < end; await sleep(1500)) {
        stopped(tabId);
        let r = null; try { r = await call(tabId, 'textCards', [man], 1); } catch (x) { continue; } // between pages
        if (!r || !r.ready) continue;
        const profiles = r.cards.map(c => Object.assign(c, { identifier: [c.name, c.age, (c.addresses[0] || {}).city || ''].join('|'), searchUrl: man.url, query: q }));
        return { state: 'ok', profiles, urls: [man.url] };
      }
      return { state: 'unsure', detail: 'Unlist stopped waiting for the results – scan this site again when you have a minute', profiles: [], urls: [man.url] };
    } catch (e) { if (e instanceof Halt) return { state: e.kind, detail: e.message, profiles: [], urls: [man.url], diag: e.diag }; return { state: 'error', detail: 'Unlist could not read this page – open it and check by hand', tech: String(e && e.message || e), profiles: [] }; }
  }
  async function scanRecipe(person, recipe, tabId, opts) {
    const label = labelOf(person), base = { site: recipe.name, label, pid: person.id, sid: opts.source && opts.source.id };
    STOP.delete(tabId);
    opts = Object.assign({}, opts, { say: sayFor(tabId, base), labelName: label });
    if (!manualSearch(recipe)) opts.say('wait', opts.source && lookupViaRemovalPage(opts.source) ? `${recipe.name} has no public search, so Unlist looks ${label} up on its removal page. This only searches – nothing is removed. Please don't close this tab.` : `${opts.retrying ? 'Trying again: ' : ''}Opening ${recipe.name} for ${label}. Please don't close this tab.`, { buttons: ['stop'], phase: 'loading' });
    const man = manualSearch(recipe), res = man ? await scanManual(person, recipe, tabId, opts, man) : await scanRecipeInner(person, recipe, tabId, opts); await ensureDiag(tabId, res);
    await endBar(tabId, base, res, STOP.delete(tabId));
    return res;
  }
  /** Show how a site ended, then (for a payment wall) blank the tab so a card form never stays open. */
  async function endBar(tabId, base, res, wasStopped) {
    const es = wasStopped ? { kind: 'done', text: 'You stopped this site – Unlist skipped it. You can close this tab.', buttons: ['close', 'back'] } : endStatus(res, base.site, base.label, tuning().retryAfter);
    if (es) await setStatus(tabId, Object.assign({ mode: 'done' }, base, es), res.state === 'paywall');
    if (res.state === 'paywall') { await sleep(1200); try { await chrome.tabs.update(tabId, { url: 'about:blank' }); } catch (x) {} } // never leave a card form sitting open in the scan window
  }
  async function scanGeneric(person, url, tabId, opts) {
    const label = labelOf(person), base = { site: (opts.source && opts.source.name) || hostOf(url), label, pid: person.id, sid: opts.source && opts.source.id };
    STOP.delete(tabId); setStatus(tabId, Object.assign({ mode: 'wait', kind: 'wait', buttons: ['stop'], phase: 'searching', text: `Searching ${base.site} for ${label} – step 1 of 2, {s} s. Please don't close this tab.` }, base));
    const res = await scanGenericInner(person, url, tabId, opts); await ensureDiag(tabId, res);
    await endBar(tabId, base, res, STOP.delete(tabId));
    return res;
  }
  /** Best-effort scan of a site Unlist has no recipe for: load its search URL and look for blocks of text that resemble the person. */
  async function scanGenericInner(person, url, tabId, opts) {
    const ctx = { tabId, interactive: !!opts.interactive, log: opts.log || (() => {}), accept: acceptFor(null, opts.source, url), started: Date.now(), url };
    TAB_ACCEPT.set(tabId, ctx.accept);
    try {
      STATS.loads++; await chrome.tabs.update(tabId, { url }); await sleep(400); await waitLoad(tabId);
      await checkGone(ctx);
      await passChallenge(ctx);
      await sleep(1200);
      const mode = opts.mode || 'name', alnum = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const needles = mode === 'phone' ? [V.phoneDigits((person.phones || [])[0] || '')] : mode === 'address' ? [...new Set(((person.addresses || []).filter(a => a.street).slice(0, 2)).flatMap(a => V.streetVariants(a.street)).map(alnum))] : [...new Set(V.personNameVariants(person).map(v => v.last))];
      const r = await call(tabId, 'genericScan', [needles, mode === 'phone' ? 'digits' : mode === 'address' ? 'alnum' : 'letters']);
      const st = await call(tabId, 'pageState');
      if (st.gateway) return { state: 'blocked', detail: DOWN, profiles: [], diag: st.diag };
      if (st.blocked) return { state: 'blocked', detail: st.cfBlock ? BLOCKED : 'The site refused the request', profiles: [], diag: st.diag };
      if (st.captcha.present && !r.candidates.length) return { state: 'human', detail: 'The site shows a CAPTCHA', profiles: [], diag: Object.assign({ why: 'captcha-widget' }, st.diag) };
      const profiles = [];
      for (const c of r.candidates) {
        const m = V.matchText(person, c.text);
        if (mode === 'phone' ? m.reasons.some(x => /^Phone/.test(x)) : mode === 'address' ? m.reasons.some(x => /^Street/.test(x)) : m.score >= 50) profiles.push({ generic: true, name: c.text.slice(0, 160), profileUrl: c.url, identifier: c.url + '|' + c.text.slice(0, 60), textScore: m.score, textReasons: m.reasons, searchUrl: url });
      }
      if (!profiles.length && !r.noResults && r.textLength < 200) return { state: 'error', detail: 'The page came back empty', profiles };
      return { state: 'ok', profiles, urls: [url], lowConfidence: !r.noResults && !profiles.length, diag: profiles.length ? undefined : st.diag };
    } catch (e) {
      const gone = !(e instanceof Halt) && isTabGone(e.message) || e instanceof Halt && e.kind === 'error' && isTabGone(e.message);
      return gone ? { state: 'cancelled', detail: 'The tab was closed', profiles: [] } : { state: e instanceof Halt ? e.kind : 'error', detail: e.message, profiles: [], diag: e && e.diag || undefined, tech: e && e.tech || undefined };
    }
  }

  /* ---------- search-engine index check: what a stranger finds by searching, for sites Unlist cannot read directly ---------- */
  const ENGINE_URLS = { bing: 'https://www.bing.com/search?q={q}', ddg: 'https://html.duckduckgo.com/html/?q={q}' }; // Never Google. Override via sources.json "searchEngines" (tests do).
  const searchConf = () => (window.UnlistApp && window.UnlistApp.data().searchEngines) || {};
  const newEngines = () => [{ id: 'bing', label: 'Bing', url: searchConf().bing || ENGINE_URLS.bing, fails: 0 }, { id: 'ddg', label: 'DuckDuckGo', url: searchConf().ddg || ENGINE_URLS.ddg, fails: 0 }];
  /** One query on one engine. Records a compact diagnostic (no query text, no names) in ctx.qlog; throws unless the page was positively recognised
   *  as a results page or an explicit zero-results page. */
  async function queryEngine(ctx, eng, q, domains) {
    const rec = o => { if (ctx.qlog) ctx.qlog.push(Object.assign({ engine: eng.label, domains: domains.length }, o)); };
    await chrome.tabs.update(ctx.tabId, { url: eng.url.replace('{q}', encodeURIComponent(q)) });
    await sleep(400); await waitLoad(ctx.tabId);
    if (ctx.interactive) await passChallenge(ctx); // interactive retry: wait for the person to pass the check
    const st = await call(ctx.tabId, 'pageState');
    if (st.challenge && !ctx.interactive) { rec({ outcome: 'challenge', text: st.diag.textLen, pageText: st.diag.snippet }); throw new Halt('human', 'The search engine wants to check that you are human'); } // bulk pass: do not wait, just stop asking
    if (st.blocked) { rec({ outcome: 'challenge', text: st.diag.textLen, pageText: st.diag.snippet }); throw new Halt('blocked', 'The search engine refused the request'); }
    await sleep(600);
    const r = await call(ctx.tabId, 'searchResults', [eng.id, domains]), d = r.diag || {};
    rec({ outcome: r.outcome, pageText: d.pageText, blocks: d.blocks, target: d.target, text: d.text, containers: d.containers, li: d.li, article: d.article, h2: d.h2, noneMarker: d.noneMarker });
    if (r.outcome === 'challenge') throw new Halt('human', 'The search engine wants to check that you are human');
    if (r.outcome === 'consent-page') throw new Halt('error', 'The search engine showed a consent page');
    if (!r.ok) throw new Halt('error', 'The search results page could not be read');
    return r;
  }
  /** Search terms for an entry without a name: the phone in two common forms, then street + city. */
  function nameless(person) {
    const out = [], ph = (person.phones || [])[0], a = (person.addresses || []).find(x => x.street);
    if (ph) { const v = V.phoneVariants(ph); if (v[0]) out.push(`"${v[0]}"`); if (v[1]) out.push(`"${v[1]}"`); }
    if (a) out.push(`"${V.streetVariants(a.street)[0]}"` + (a.city ? ` "${a.city}"` : ''));
    return out;
  }
  const siteDomains = source => { const recipe = recipeFor(source); return [bare(source.domain), ...(recipe && recipe.mirrorSites || []).map(m => bare(m.url || m))].filter(Boolean); };
  /** Group jobs (already ordered by tier) per person into batches of at most `size` sites. */
  function indexBatches(jobs, size) {
    const per = new Map(); for (const j of jobs) { const k = j.person.id; if (!per.has(k)) per.set(k, []); per.get(k).push(j); }
    const out = []; for (const list of per.values()) for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
    return out.sort((a, b) => jobs.indexOf(a[0]) - jobs.indexOf(b[0])); // keep the overall order (tier 1 first)
  }
  /** Query terms for a person: one name variant (deep: two), or the phone / street forms for an entry without a name. */
  const indexTerms = (person, deep) => V.hasName(person) ? [...new Set(queriesFor(person, deep).map(q => q.fullName))].slice(0, deep ? 2 : 1).map(n => `"${n}"`) : nameless(person);
  /** One person, one batch of up to 6 sites: `"First Last" (site:a.com OR site:b.com …)` per term. Hits are attributed to their site by domain.
   *  -> {state:'index-ok'|'index-unchecked'|'cancelled', results:[{url,host,title,snippet}], engine, detail} */
  async function indexBatch(batch, ctx, engines, pace, deep, cancelled) {
    const domains = [...new Set(batch.flatMap(j => siteDomains(j.source)))], terms = indexTerms(batch[0].person, deep);
    const results = []; let used = null, ok = 0;
    for (const term of terms) {
      if (cancelled()) return { state: 'cancelled', results };
      let got = null;
      for (const eng of engines.slice().sort((a, b) => (a.fails >= 2) - (b.fails >= 2))) {
        if (eng.fails >= 2 && engines.some(e => e !== eng && e.fails < 2)) continue; // an engine that keeps failing is skipped for the rest of the pass
        await pace();
        try { got = await queryEngine(ctx, eng, `${term} (${domains.map(d => 'site:' + d).join(' OR ')})`, domains); eng.fails = 0; used = eng; break; } // an honest zero-results page is not a failure
        catch (e) { if (e instanceof Halt && e.kind === 'cancelled') return { state: 'cancelled', results }; eng.fails++; }
      }
      if (!got) { if (!ok) return { state: 'index-unchecked', results, detail: 'A search engine showed a check or could not be read' }; continue; }
      ok++; for (const r of got.results) if (!results.some(x => x.url === r.url)) results.push(r);
    }
    if (!ok) return { state: 'index-unchecked', results, detail: 'Could not read the results page' };
    return { state: 'index-ok', results, engine: used ? used.label : '' };
  }
  const forJob = (res, job) => res.state !== 'index-ok' ? res : Object.assign({}, res, { results: res.results.filter(r => siteDomains(job.source).map(regOf).includes(regOf(r.host || hostOf(r.url)))) });
  /** Slow second pass: one tab, 4–8 s between queries, stops after 3 failed batches in a row (the rest are "not checked", never "clean").
   *  The handle's `log` holds one compact diagnostic per query. */
  async function indexScan(jobs, opts, onUpdate) {
    let cancelled = false, fails = 0, last = 0; const engines = newEngines(), conf = searchConf().delay || [4000, 8000], qlog = [];
    const pace = async () => { const wait = last + conf[0] + Math.random() * (conf[1] - conf[0]) - Date.now(); if (last && wait > 0) await sleep(wait); last = Date.now(); };
    const batches = indexBatches(jobs, tuning().indexBatch || 6);
    const run = (async () => {
      let tabId; try { tabId = await newScanTab(); } catch (e) { jobs.forEach(j => onUpdate(j, { state: 'index-unchecked', results: [], detail: 'Could not open the scan window' })); return; }
      const ctx = { tabId, interactive: false, log: () => {}, qlog };
      let stopped = false;
      for (const batch of batches) {
        if (cancelled) break;
        if (stopped) { batch.forEach(j => onUpdate(j, { state: 'index-unchecked', results: [], detail: 'Not checked – the search engines stopped answering' })); continue; }
        batch.forEach(j => onUpdate(j, { state: 'running' }));
        setStatus(tab.id, { mode: 'wait', kind: 'wait', site: 'search engines', text: `Asking search engines about ${batch.length} site(s) for ${[...new Set(batch.map(j => labelOf(j.person)))].join(', ')}… Please don't close this tab.` });
        let res; try { res = await indexBatch(batch, ctx, engines, pace, !!opts.deep, () => cancelled); } catch (e) { res = { state: 'index-unchecked', results: [], detail: e.message }; }
        if (res.state === 'cancelled') break;
        if (res.state === 'index-unchecked') { if (++fails >= 3) stopped = true; } else fails = 0;
        batch.forEach(j => onUpdate(j, forJob(res, j)));
      }
      try { await chrome.tabs.remove(tabId); } catch (e) {}
    })();
    return { done: run, cancel: () => { cancelled = true; }, log: qlog };
  }
  /** Retry one site in a visible tab so a search-engine check can be passed by hand. */
  async function indexInteractive(job, opts) {
    const tab = await chrome.tabs.create({ url: 'about:blank', active: true });
    const ctx = { tabId: tab.id, interactive: true, log: opts.log || (() => {}), challengeWait: tuning().challengeWait };
    let res; try { res = forJob(await indexBatch([job], ctx, newEngines(), async () => {}, !!opts.deep, () => false), job); } catch (e) { res = { state: 'index-unchecked', results: [], detail: e.message }; }
    if (res.state === 'index-ok') { try { await chrome.tabs.remove(tab.id); } catch (e) {} }
    return res;
  }
  /** The optional search-engine check: one VISIBLE tab, batches of up to 6 sites, you may pass a check there. Stops after the first page that cannot be read
   *  (so a blocked engine is not asked again and again). -> {done, cancel, log, stopped:{detail}|null} */
  async function indexInteractiveRun(jobs, opts, onUpdate) {
    let cancelled = false; const engines = newEngines(), conf = searchConf().delay || [4000, 8000], qlog = [], out = { stopped: null };
    let last = 0; const pace = async () => { const w = last + conf[0] + Math.random() * (conf[1] - conf[0]) - Date.now(); if (last && w > 0) await sleep(w); last = Date.now(); };
    const run = (async () => {
      let tab; try { tab = await chrome.tabs.create({ url: 'about:blank', active: true }); } catch (e) { out.stopped = { detail: 'Could not open a tab' }; return; }
      const ctx = { tabId: tab.id, interactive: true, log: opts.log || (() => {}), qlog, challengeWait: tuning().challengeWait };
      for (const batch of indexBatches(jobs, tuning().indexBatch || 6)) {
        if (cancelled) break;
        batch.forEach(j => onUpdate(j, { state: 'running' }));
        let res; try { res = await indexBatch(batch, ctx, engines, pace, !!opts.deep, () => cancelled); } catch (e) { res = { state: 'index-unchecked', results: [], detail: e.message }; }
        if (res.state === 'cancelled') break;
        batch.forEach(j => onUpdate(j, forJob(res, j)));
        if (res.state === 'index-unchecked') { out.stopped = { detail: 'The search engine showed a check or a page Unlist cannot read, so the rest was not asked. Search by hand with the links on each site.' }; break; }
      }
      if (out.stopped) await setStatus(tab.id, { mode: 'done', kind: 'error', site: 'search engines', text: 'Unlist stopped here: the search engine showed a check or a page it cannot read. You can close this tab.', buttons: ['close', 'back'] }, true);
      else await setStatus(tab.id, { mode: 'done', kind: 'done', site: 'search engines', text: 'Finished on this site – you can ignore this tab; Unlist will reuse or close it.', buttons: ['close', 'back'] }, true);
      await sleep(1500); try { await chrome.tabs.remove(tab.id); } catch (e) {}
    })();
    return Object.assign(out, { done: run, cancel: () => { cancelled = true; }, log: qlog });
  }

  /* ---------- scan many ---------- */
  let scanWindowId = null;
  let tabLock = Promise.resolve();
  function newScanTab() { const go = async () => { let last; for (let i = 0; i < 4; i++) { try { return await makeScanTab(); } catch (e) { last = e; scanWindowId = null; await sleep(700 * (i + 1)); } } throw last; }; const p = tabLock.then(go, go); tabLock = p.catch(() => {}); return p; } // workers ask at the same moment: one window, not three
  async function makeScanTab() {
    if (scanWindowId != null) { try { await chrome.windows.get(scanWindowId); } catch (e) { scanWindowId = null; } }
    if (scanWindowId == null) {
      let w; // Firefox throws on window options it does not know, so retry with the bare minimum
      try { w = await chrome.windows.create({ url: 'about:blank', focused: false, width: 1100, height: 820, type: 'normal' }); }
      catch (e) { w = await chrome.windows.create({ url: 'about:blank', width: 1100, height: 820 }); }
      scanWindowId = w.id; return w.tabs[0].id;
    }
    return (await chrome.tabs.create({ windowId: scanWindowId, url: 'about:blank', active: false })).id;
  }
  async function closeScanWindow() { if (scanWindowId != null) { try { await chrome.windows.remove(scanWindowId); } catch (e) {} scanWindowId = null; } }

  /** Sites that share a back end are throttled together: the recipe's parent, else the first navigate's host pattern when it is a
   *  non-www subdomain (dashboard.<site>/opt-out/records…), else the site itself. */
  function familyOf(job) {
    const r = recipeFor(job.source);
    if (!r) return 'site:' + bare(job.source && job.source.domain || job.source && job.source.id);
    if (r.parent) return 'fam:' + r.parent;
    const st = stepOf(r, 'scan'), nav = st && st.actions.find(a => a.actionType === 'navigate');
    try {
      const u = new URL(nav.url.replace(/\$\{[^}]+\}/g, 'x')), reg = u.hostname.split('.').slice(-2).join('.'), sub = u.hostname.slice(0, u.hostname.length - reg.length);
      if (sub && !/^www\.$/.test(sub)) return 'pat:' + sub + '*' + u.pathname;
    } catch (e) {}
    return 'fam:' + r.url;
  }
  const tuning = () => (window.UnlistApp && window.UnlistApp.data().tuning) || {};
  /** The name of a job's family without its prefix (what tuning.familyDelay is keyed by). */
  const famName = f => String(f).replace(/^(fam|pat|site):/, '');
  /** Spacing between requests to one family: tuning.familyDelay is [min,max] for everyone, or {"<family>": [min,max], "default": [min,max]}. */
  function gapFor(f) {
    const d = tuning().familyDelay; if (!d) return [6000, 12000];
    if (Array.isArray(d)) return d;
    return d[famName(f)] || d.default || [6000, 12000];
  }
  const RATE = 'Rate-limited – try this site again in a few hours';
  /**
   * jobs: [{person, source, genericUrl?}] ; onUpdate(job, result) is called with {state:'running'} then the final result.
   * Never two tabs of one family at once; spacing per family (default 6–12 s); consecutive jobs prefer different families.
   * A site that answered with a tiny error page is tried once more at the end, at least 3 minutes later; if it is still refusing, it gets a
   * cooldown (res.cooldownUntil) so an immediate re-scan leaves it alone. A scan tab that is closed is replaced, and the job is retried once at the end.
   */
  async function scanAll(jobs, opts, onUpdate) {
    let cancelled = false; const fam = new Map(), tn = tuning(), retryAfter = tn.retryAfter == null ? 180000 : tn.retryAfter;
    let lastFam = null; const retryList = [];
    const st = f => { if (!fam.has(f)) fam.set(f, { active: false, next: 0 }); return fam.get(f); };
    STATS.loads = 0;
    // Families that share one back end and one quota (tuning.familyScan: "parent-only"): one representative site per person; the sisters are "covered".
    const fsMode = tn.familyScan || {}, groups = new Map(), jobGroup = new Map(), main = [];
    for (const job of jobs) {
      const own = ownOptOut(job.source);
      if (own && own.paidSearch) { onUpdate(job, { state: 'paywall', detail: 'Searching this site costs money, so Unlist does not search it', profiles: [], notOpened: true }); continue; }
      const recipe = recipeFor(job.source), f = familyOf(job), nd = recipe && scanNeeds(recipe);
      if (recipe && fsMode[famName(f)] === 'parent-only' && !(nd.captcha || nd.email) && V.hasName(job.person)) {
        const k = job.person.id + '|' + f; if (!groups.has(k)) groups.set(k, { members: [], tried: [], derived: [] }); groups.get(k).members.push(job);
      } else main.push(job);
    }
    for (const g of groups.values()) {
      const i = g.members.findIndex(j => !recipeFor(j.source).parent), head = g.members.splice(i < 0 ? 0 : i, 1)[0];
      g.head = head; g.rest = g.members; jobGroup.set(head, g); main.push(head);
    }
    /** After a representative has been read: cover its sisters, try the next sister once, or pass its failure on without visiting them. */
    function groupStep(job, res, onJob, retrying, requeue) {
      const g = jobGroup.get(job); if (!g) return;
      const hd = g.head.source.name, send = (j, r) => { g.derived.push(j); onJob(j, retrying ? Object.assign({ retry: true }, r) : r); };
      if (retrying) { if (res.state === 'ok' || res.state === 'unsure') g.derived.forEach(j => onJob(j, { retry: true, state: 'covered', detail: `Same company as ${hd} – checking it is enough`, profiles: [], covers: g.head.source.id })); return; }
      g.tried.push(res);
      if (res.state === 'ok' || (res.state === 'unsure' && (res.profiles || []).length)) { g.rest.splice(0).forEach(j => send(j, { state: 'covered', detail: `Same company as ${hd} – checking it is enough`, profiles: [], covers: g.head.source.id })); return; }
      if (res.state === 'skipped') { g.rest.splice(0).forEach(j => send(j, { state: 'skipped', detail: res.detail, profiles: [] })); return; }
      if (g.tried.length < 2 && g.rest.length) { const nx = g.rest.shift(); jobGroup.set(nx, g); requeue(nx); return; } // the representative was blocked: the next sister is tried once
      const a = g.tried[0].state, b = (g.tried[1] || g.tried[0]).state, last = g.tried[g.tried.length - 1];
      g.rest.splice(0).forEach(j => send(j, a === 'paywall' && b === 'paywall' ? { state: 'paywall', detail: `Same company as ${hd}, which asks for a payment card`, profiles: [] }
        : a === 'blocked' && b === 'blocked' ? { state: 'blocked', detail: `Same company as ${hd}, which refused the request – ${RATE.toLowerCase()}`, cooldownUntil: last.cooldownUntil || Date.now() + 3 * 3600e3, profiles: [] }
        : { state: 'skipped', detail: `Not checked – same company as ${hd}, which could not be read (${last.detail || last.state})`, profiles: [] }));
    }
    const alive = async id => { try { await chrome.tabs.get(id); return true; } catch (e) { return false; } };
    async function phase(list, retrying) {
      const queue = list.map(j => ({ job: j, f: familyOf(j) }));
      const pick = () => {
        const now = Date.now(), ok = queue.filter(q => !st(q.f).active && st(q.f).next <= now);
        return ok.find(q => q.f !== lastFam) || ok[0] || null;
      };
      const worker = async () => {
        let waitKey = 0, tabId = null; try { tabId = await newScanTab(); } catch (e) {}
        while (queue.length && !cancelled) {
          const q = pick();
          if (!q) { // every ready site is being read: say how long this tab waits before the next one (spacing protects you from rate limits)
            if (tabId != null && queue.length) { const nx = Math.min(...queue.map(x => st(x.f).next || 0)); if (nx > Date.now() + 1500 && nx !== waitKey) { waitKey = nx; setStatus(tabId, { mode: 'wait', kind: 'wait', phase: 'waiting', until: nx, text: 'Waiting {n} s before the next site – a short pause between sites keeps Unlist from being rate-limited. Please don’t close this tab.' }); } }
            await sleep(300); continue;
          }
          queue.splice(queue.indexOf(q), 1);
          const f = st(q.f), job = q.job; f.active = true; lastFam = q.f;
          if (!retrying) onUpdate(job, { state: 'running' });
          let res, closed = false;
          try {
            if (tabId == null || !await alive(tabId)) tabId = await newScanTab(); // every job starts on a live tab
            const recipe = recipeFor(job.source);
            res = recipe ? await scanRecipe(job.person, recipe, tabId, { source: job.source, deep: opts.deep, extraOnly: opts.extraOnly, cancelled: () => cancelled, retrying })
              : job.skipName ? { state: 'skipped', detail: 'Needs a name to search', profiles: [] } : await scanGeneric(job.person, job.genericUrl, tabId, { source: job.source, mode: job.mode });
          } catch (e) { res = isTabGone(e.message) ? { state: 'cancelled', detail: 'The tab was closed', profiles: [] } : { state: e.kind || 'error', detail: e.message, profiles: [] }; }
          if (res.state === 'cancelled' && !cancelled) { // closed by you or the browser: the queue goes on with a fresh tab
            closed = true; tabId = null; try { tabId = await newScanTab(); } catch (e) {}
            res = { state: 'error', detail: retrying ? 'The scan tab was closed – press Open and retry' : 'The scan tab was closed – will try once more at the end', profiles: [] };
          }
          f.active = false; const g = gapFor(q.f); f.next = Date.now() + g[0] + Math.random() * (g[1] - g[0]);
          const busy = res.state === 'blocked' && (res.detail === BUSY || res.detail === DOWN);
          const again = res.state === 'error' && /Redirected to another website|Redirects to .{1,60} by hand|came back empty/i.test(res.detail || ''); // worked before, or is a one-off: ask once more later, report only if it happens again
          if (res.state === 'blocked' && res.detail === BLOCKED && !res.cooldownUntil) res.cooldownUntil = Date.now() + 3 * 3600e3;
          if (!retrying && closed) retryList.push({ job, at: Date.now(), now: true });
          else if (!retrying && (busy || again)) retryList.push({ job, at: Date.now() });
          else if (retrying && busy) { if (res.detail !== DOWN) res.detail = RATE; res.cooldownUntil = Date.now() + 3 * 3600e3; }
          onUpdate(job, retrying ? Object.assign({ retry: true }, res) : res);
          if (!closed) groupStep(job, res, onUpdate, retrying, nx => queue.push({ job: nx, f: familyOf(nx) }));
          await sleep(600 + Math.random() * 900); // be polite: no hammering
        }
        if (tabId != null) try { await chrome.tabs.remove(tabId); } catch (e) {}
      };
      await Promise.all(Array.from({ length: Math.min(opts.concurrency || 3, list.length) }, worker));
    }
    const run = (async () => {
      await phase(main, false);
      // the end-of-scan retry always runs: closed-tab rows first, rate-limited ones once their wait is over
      for (let round = 0; round < 1 && retryList.length && !cancelled; round++) {
        const busy = retryList.filter(r => !r.now), wait = busy.length ? Math.min(...busy.map(r => r.at)) + retryAfter - Date.now() : 0;
        if (wait > 0) await sleepUnless(wait, () => cancelled);
        if (!cancelled) await phase(retryList.map(r => r.job), true);
      }
    })().then(closeScanWindow);
    return { done: run, cancel: () => { cancelled = true; }, stats: () => ({ loads: STATS.loads }) };
  }
  async function sleepUnless(ms, stop) { for (let t = 0; t < ms && !stop(); t += 500) await sleep(Math.min(500, ms - t)); }
  /** Re-scan a single site in a visible tab so you can pass its human check. */
  async function scanInteractive(job, opts) {
    const tab = opts.tabId != null ? { id: opts.tabId } : await chrome.tabs.create({ url: 'about:blank', active: true });
    const recipe = recipeFor(job.source);
    let res;
    try {
      res = recipe ? await scanRecipe(job.person, recipe, tab.id, { source: job.source, deep: opts.deep, interactive: true, timeoutMs: 25000, log: opts.log, ignoreWall: opts.ignoreWall })
        : job.skipName ? { state: 'skipped', detail: 'Needs a name to search', profiles: [] } : await scanGeneric(job.person, job.genericUrl, tab.id, { source: job.source, interactive: true, log: opts.log, mode: job.mode });
    } catch (e) { res = { state: e.kind || 'error', detail: e.message, profiles: [] }; }
    if (res.state === 'ok' && !opts.keep) setTimeout(() => chrome.tabs.remove(tab.id).catch(() => {}), tuning().tabLinger == null ? 6000 : tuning().tabLinger); // long enough to read the bar that says how it ended
    return res;
  }

  /* ---------- removal ---------- */
  /** The family's own pre-steps (e.g. choose "Remove My Information" before the form), inserted after the first navigation. */
  function withPreSteps(recipe, actions) {
    const ov = (OVR.families || {})[recipe.url] || (recipe.ownPageOptOut ? (OVR.families || {})[recipe.parent] : null); if (!ov) return actions;
    if ((ov.preSteps || []).length) { const i = actions.findIndex(a => a.actionType === 'navigate'); if (i >= 0) actions = [...actions.slice(0, i + 1), ...ov.preSteps, ...actions.slice(i + 1)]; }
    if (ov.after && (ov.after.steps || []).length) { const j = actions.findIndex(a => a.scriptId === ov.after.scriptId); if (j >= 0) actions = [...actions.slice(0, j + 1), ...ov.after.steps, ...actions.slice(j + 1)]; }
    return actions;
  }
  /** Does this recipe's opt-out form take the address of a listing (so it must be a listing on THAT site, not on a sister site)? */
  function usesListingUrl(recipe) {
    let yes = false; const walk = l => { for (const a of l || []) { if (a.actionType === 'fillForm' && (a.elements || []).some(e => e.type === 'profileUrl')) yes = true; walk(a.actions); walk(a.next); } };
    walk(stepOf(recipe, 'optOut') ? stepOf(recipe, 'optOut').actions : []); return yes;
  }
  /** A sister site is removed through its parent's form. When that form asks for a listing address, it must be the parent's own listing, never the sister's. */
  const needsParentListing = source => { const r = optOutRecipe(source); return !!r && r !== recipeFor(source) && usesListingUrl(r); };
  const afterMail = actions => { const i = actions.findIndex(a => a.actionType === 'emailConfirmation'); return i < 0 ? null : actions.slice(i + 1); };
  /** What the run needs, from the person, the listing and the recipe. opts.parentListing = the listing on the parent site whose address the parent's form takes. */
  function prepare(person, source, listing, opts) {
    opts = opts || {}; const recipe = optOutRecipe(source); if (!recipe) return null;
    const lst = opts.parentListing || listing;
    const cur = queriesFor(person, false)[0] || {}; // the listing remembers the search that found it, but contact details always come from the person as saved now
    const oq = (lst && lst.query) || (listing && listing.query) || {}, q = Object.assign({}, cur); // only the spelling and place that found the listing come from the old search; everything else is the person as saved now
    for (const k of ['firstName', 'lastName', 'middleName', 'fullName', 'city', 'state']) if (oq[k]) q[k] = oq[k];
    if (!q.fullName) q.fullName = [q.firstName, q.lastName].filter(Boolean).join(' ');
    const ex = Object.assign({}, lst && lst.extracted || {});
    ex.fullName = ex.fullName || ex.name || q.fullName; ex.name = ex.name || q.fullName;
    if (!ex.addresses || !ex.addresses.length) ex.addresses = q.addresses;
    if (!ex.age && q.age) ex.age = String(q.age);
    if (lst && lst.url && !ex.profileUrl) ex.profileUrl = lst.url;
    if (!ex.street) { // a form that asks for the street of the record: the listing's own, else the person's saved street in a city the listing shows
      const own = (ex.addresses || []).find(a => a && a.street), cities = new Set((ex.addresses || []).map(a => String(a && a.city || '').toLowerCase()).filter(Boolean));
      const mine = (person.addresses || []).filter(a => a.street), pa = own || mine.find(a => cities.has(String(a.city || '').toLowerCase())) || (cities.size ? null : mine[0]);
      if (pa) { ex.street = pa.street; if (!ex.zip && pa.zip) ex.zip = pa.zip; if (!ex.city && pa.city) ex.city = pa.city; if (!ex.state && pa.state) ex.state = pa.state; }
    }
    const tg = lst ? { name: lst.name || ex.name, age: lst.age || ex.age || '', addresses: lst.addresses || ex.addresses || [], profileUrl: lst.url || ex.profileUrl || '', identifier: lst.id } : null; // the exact listing the person confirmed: rows are matched by this, never "the first result"
    return { recipe, q, ex, tg, lst, actions: withPreSteps(recipe, stepOf(recipe, 'optOut').actions), email: q.email };
  }
  function newRunCtx(P, source, person, tabId, o) {
    const label = labelOf(person), base = { site: P.recipe.name, label, pid: person.id, sid: source.id, lid: o.listing && o.listing.id };
    const ctx = { tabId, mode: 'optout', interactive: true, dry: !!o.dry, data: { userProfile: P.q, extractedProfile: P.ex, target: P.tg }, profiles: [], email: P.email, brokerName: P.recipe.name, labelName: label, say: sayFor(tabId, base), timeoutMs: 30000, log: o.log || (() => {}),
      accept: acceptFor(P.recipe, source), steps: [], waits: 0, sens: false, plan: { fields: [], ticks: [], chosen: [], selected: null, control: null, form: null, email: P.email, listingUrl: P.lst && P.lst.url || '', listingName: P.lst && P.lst.name || '' } };
    const fc = clicksBeforeMail(o.actions || P.actions).pop(); ctx.finalKey = fc ? keyOf(fc) : null;
    TAB_ACCEPT.set(tabId, ctx.accept);
    return { ctx, base };
  }
  const verified = () => { try { return !!(window.UnlistApp && window.UnlistApp.state.settings.removalVerified); } catch (e) { return false; } };
  const SENT_UNSURE = 'Sent, but the site did not show a confirmation – check the tab';
  /** Close the run: the record every run keeps (steps, fields, whether the final submit was pressed), and the end bar in the tab. */
  async function finishRun(ctx, base, recipe, t0, kind, res) {
    res.via = recipe.url; res.steps = ctx.steps; res.plan = ctx.plan; res.formDiag = res.formDiag || ctx.formDiag || undefined; res.finalPressed = !!ctx.finalPressed; res.dry = !!ctx.dry; res.ms = Date.now() - t0;
    return res;
  }
  /** A form that takes the address of a listing must get a real one: a full web address of the listing page on that company's own site, not a results page. '' when fine. */
  function listingUrlProblem(P) {
    if (!P || !usesListingUrl(P.recipe)) return '';
    const u = P.ex && P.ex.profileUrl, nm = P.recipe.name; if (!u) return `No listing address was saved for ${nm} – scan it again`;
    let url; try { url = new URL(u); } catch (e) { return `The saved listing address for ${nm} is not a full web address – scan it again`; }
    if (!/^https?:$/.test(url.protocol)) return `The saved listing address for ${nm} is not a web address – scan it again`;
    const dom = String(P.recipe.url || '').replace(/^www\./, '').toLowerCase(), host = url.hostname.toLowerCase();
    if (dom && host !== dom && !host.endsWith('.' + dom) && !/^(localhost|127\.0\.0\.1)$/.test(host)) return `${nm}’s form only accepts a listing on ${dom}, and the saved address is on ${host.replace(/^www\./, '')}`;
    const l = P.lst || {}; if (l.generic || l.idKind === 'page' || (l.searchUrl && l.searchUrl === u)) return `Only ${nm}’s results page was saved, not the listing itself – open the listing and scan again`;
    return '';
  }
  /** Does the listing address still open? Only a plain "not found" counts as broken: a site that refuses a background request says nothing about the link. */
  async function urlWorks(u) { try { const r = await fetch(u, { method: 'GET', credentials: 'omit', redirect: 'follow', cache: 'no-store' }); return !(r.status === 404 || r.status === 410); } catch (e) { return true; } }
  /** Submit the opt-out for one listing (or, with opts.dry, do everything except the final submit). -> {state:'requested'|'confirmed'|'awaiting-email'|'dry'|'needs-parent'|'human'|'error'|'cancelled', detail, via, steps, plan, ...} */
  async function optOut(person, source, listing, log, opts) {
    opts = opts || {};
    const P = prepare(person, source, listing, opts), recipe = P && P.recipe;
    if (!P) return { state: 'error', detail: 'No automatic recipe for this site' };
    if (needsParentListing(source) && !opts.parentListing) return { state: 'needs-parent', detail: 'This site is removed through ' + recipe.name + ', which needs its own listing address' };
    if (!P.email) return { state: 'error', detail: 'Add an email address for this person – the site sends its confirmation there' };
    { const up = listingUrlProblem(P); if (up) return { state: 'error', detail: up };
      if (usesListingUrl(recipe) && !(await urlWorks(P.ex.profileUrl))) return { state: 'error', detail: `The listing address for ${recipe.name} no longer opens (the site says “not found”). The listing may be gone – scan this site again` }; }
    const tab = await chrome.tabs.create({ url: 'about:blank', active: true }), t0 = Date.now();
    const { ctx, base } = newRunCtx(P, source, person, tab.id, { listing, dry: opts.dry, log });
    const dry = !!opts.dry, nm = recipe.name, keep = () => dry || !verified();
    ctx.say('wait', `${dry ? 'Testing' : 'Opening'} the opt-out form of ${nm} for ${base.label}${dry ? ' – nothing will be sent' : ''}… Please don't close this tab.`, { buttons: ['stop'] });
    const end = (kind, text, buttons, extra) => setStatus(tab.id, Object.assign({ mode: 'done', kind, text, buttons }, base, extra || {}), true);
    const closeSoon = ms => { if (!keep()) setTimeout(() => chrome.tabs.remove(tab.id).catch(() => {}), ms); };
    try {
      await runActions(ctx, P.actions);
      if (dry) throw new DryStop('none', 'Test finished');
      const sent = !ctx.unconfirmed && ctx.evidence;
      if (!sent) { await end('sent', SENT_UNSURE + (ctx.unconfirmed ? ' (' + ctx.unconfirmed + ')' : '') + '.', ['looks', 'wrong', 'close', 'back']); return finishRun(ctx, base, recipe, t0, 'real', { state: 'requested', unconfirmed: true, detail: SENT_UNSURE + (ctx.unconfirmed ? ' – ' + ctx.unconfirmed : '') }); }
      await end('sent', `Sent – ${nm} showed its confirmation. Check that the page looks right.`, verified() ? ['close', 'back'] : ['looks', 'wrong', 'close', 'back']); closeSoon(2500);
      return finishRun(ctx, base, recipe, t0, 'real', { state: ctx.afterConfirm ? 'confirmed' : 'requested', evidence: ctx.evidence });
    } catch (e) {
      if (e instanceof DryStop) {
        const text = e.why === 'unclear' ? `Test stopped – nothing was sent. The next step (${(ctx.plan.control && ctx.plan.control.desc) || 'a control'}) might send your request and Unlist cannot tell, so it did not press it. Check the page.`
          : e.why === 'mail' ? 'Test finished – nothing was sent. The next step needs the email the site sends, which a test cannot do. Check that the form is filled in correctly.'
          : e.why === 'none' ? 'Test finished – nothing was sent. This recipe has no button to press. Check the page.'
          : 'Test finished – nothing was sent. Check that the form is filled in correctly.';
        await end('dry', text, ['looks', 'wrong', 'close']);
        return finishRun(ctx, base, recipe, t0, 'dry', { state: 'dry', why: e.why, detail: text });
      }
      const kind = e instanceof Halt ? e.kind : 'error';
      if (kind === 'awaiting-email' && ctx.submitted) {
        const more = afterMail(P.actions) || [], hasMore = more.some(a => a.actionType !== 'expectation');
        await end('done', `Request sent. ${nm} is emailing a confirmation link to ${ctx.email}. Open that email and click the link – Unlist never reads your mail. Then come back to Unlist.`, ['close', 'back']);
        return finishRun(ctx, base, recipe, t0, 'real', { state: 'awaiting-email', detail: e.message, more: hasMore, evidence: ctx.evidence || undefined });
      }
      if (ctx.mode === 'optout' && !dry && ctx.finalPressed && kind !== 'cancelled' && kind !== 'skipped') { // the final button was pressed before this went wrong: the request is sent, unconfirmed
        await end('sent', SENT_UNSURE + '.', ['looks', 'wrong', 'close', 'back']);
        return finishRun(ctx, base, recipe, t0, 'real', { state: 'requested', unconfirmed: true, detail: SENT_UNSURE + ' – ' + (e.message || 'the tab was closed') });
      }
      if (!(e && e.keepBar)) await end('error', dry ? `Test stopped – nothing was sent. ${e.message}. Check the page in this tab.` : `Unlist could not finish the removal on ${nm}: ${e.message}. Follow the manual steps in the Unlist tab.`, dry ? ['wrong', 'close', 'back'] : ['back']);
      return finishRun(ctx, base, recipe, t0, dry ? 'dry' : 'real', { state: kind === 'awaiting-email' ? 'human' : kind, detail: e.message, tabId: tab.id, diag: ctx.formDiag || (e && e.diag) || undefined });
    }
  }
  /** After the person pastes the link from the confirmation email: open it in a tab and run the steps that come after it. Unlist never reads the mailbox. */
  async function resumeAfterEmail(person, source, listing, link, log, opts) {
    opts = opts || {}; const P = prepare(person, source, listing, opts), recipe = P && P.recipe;
    if (!P) return { state: 'error', detail: 'No automatic recipe for this site' };
    link = String(link || '').trim();
    if (!(/^https:\/\//i.test(link) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(link))) return { state: 'error', detail: 'That does not look like a web link – it should start with https://' };
    const post = afterMail(P.actions); if (!post) return { state: 'error', detail: 'This site has no email step to finish' };
    const tab = await chrome.tabs.create({ url: 'about:blank', active: true }), t0 = Date.now();
    const { ctx, base } = newRunCtx(P, source, person, tab.id, { listing, log, actions: post });
    ctx.afterConfirm = true; ctx.finalPressed = !post.some(a => a.actionType === 'click'); // with nothing left to press, the page the link opens is the confirmation
    const nm = recipe.name, end = (kind, text, buttons) => setStatus(tab.id, Object.assign({ mode: 'done', kind, text, buttons }, base), true);
    ctx.say('wait', `Opening the link from the email for ${nm} and finishing the remaining steps… Please don't close this tab.`, { buttons: ['stop'] });
    try {
      const rec = beginStep(ctx, { actionType: 'navigate', url: link });
      try { await chrome.tabs.update(tab.id, { url: link }); } catch (e) { throw isTabGone(e.message) ? goneTab() : e; }
      await sleep(400); await waitLoad(tab.id);
      let host = ''; try { host = hostOf((await chrome.tabs.get(tab.id)).url || ''); } catch (e) {}
      await endStep(ctx, rec, 'done');
      if (host && !ctx.accept.map(regOf).includes(regOf(host))) {
        await end('error', `That link opened a page that is not on ${nm}. Unlist did not continue. Check the tab.`, ['close', 'back']);
        return finishRun(ctx, base, recipe, t0, 'real', { state: 'error', detail: `That link opened a page that is not on ${nm} – Unlist did not continue` });
      }
      await runActions(ctx, post);
      if (!ctx.unconfirmed && ctx.evidence) { await end('sent', `Done – ${nm} showed its confirmation. Check that the page looks right.`, verified() ? ['close', 'back'] : ['looks', 'wrong', 'close', 'back']); if (verified()) setTimeout(() => chrome.tabs.remove(tab.id).catch(() => {}), 2500); return finishRun(ctx, base, recipe, t0, 'real', { state: 'confirmed', evidence: ctx.evidence }); }
      await end('sent', SENT_UNSURE + '.', ['looks', 'wrong', 'close', 'back']);
      return finishRun(ctx, base, recipe, t0, 'real', { state: 'requested', unconfirmed: true, detail: SENT_UNSURE + (ctx.unconfirmed ? ' – ' + ctx.unconfirmed : '') });
    } catch (e) {
      const kind = e instanceof Halt ? e.kind : 'error';
      if (kind === 'cancelled') return finishRun(ctx, base, recipe, t0, 'real', { state: 'cancelled', detail: e.message });
      await end('error', `Unlist could not finish the remaining steps on ${nm}: ${e.message}. The request itself was already sent. Check this tab.`, ['close', 'back']);
      return finishRun(ctx, base, recipe, t0, 'real', { state: kind === 'awaiting-email' ? 'human' : kind, detail: e.message, tabId: tab.id });
    }
  }
  const HUMAN = { firstName: 'First name', lastName: 'Last name', fullName: 'Full name', middleName: 'Middle name', email: 'Email address', profileUrl: 'Address of the listing', city: 'City', state: 'State', fullState: 'State', cityState: 'City and state', zip: 'ZIP code', street: 'Street address', phone: 'Phone number', age: 'Age', birthYear: 'Birth year', verificationCode: 'Code from the email',
    '$generated_street_address$': 'Street address', '$generated_phone_number$': 'Phone number', '$generated_zip_code$': 'ZIP code' };
  const NEED = { email: 'an email address', birthYear: 'a birth year', age: 'a birth year', city: 'a city', state: 'a state', fullState: 'a state', cityState: 'a city and a state', firstName: 'a first name', lastName: 'a last name', profileUrl: 'the address of the listing on the site', street: 'a street address', phone: 'a phone number', zip: 'a ZIP code' };
  /** What a removal would send, worked out from the recipe, the person and the listing without opening anything: the fields (with where each value comes from), the email address, and what is missing. */
  function planFor(person, source, listing, opts) {
    opts = opts || {}; const P = prepare(person, source, listing, opts); if (!P) return null;
    const recipe = P.recipe, q = P.q, ex = P.ex, fields = [], blockers = [], seen = new Set(); let later = false, mail = false;
    const val = (e, a) => {
      const t = e.type, src = (a.dataSource || 'extractedProfile') === 'userProfile' ? q : ex;
      if (/^\$generated_/.test(t)) return { v: 'a random value made up by the recipe', kind: 'made-up' };
      if (t === 'verificationCode') return { v: 'the code the site emails you', kind: 'code' };
      if (t === 'email') return { v: q.email, kind: 'profile' };
      if (t === 'cityState') { const c = src.city || ((src.addresses || [])[0] || {}).city, st = src.state || ((src.addresses || [])[0] || {}).state; return { v: c && st ? c + ', ' + st : '', kind: 'profile' }; }
      if (t === 'fullState') { const st = src.state || ((src.addresses || [])[0] || {}).state; return { v: st && Lib.STATES[String(st).toUpperCase()] || '', kind: 'profile' }; }
      let v = src[t]; if (v == null || v === '') { const ad = (src.addresses || [])[0] || {}; v = t === 'city' || t === 'state' ? ad[t] : (src.extras || {})[t]; }
      return { v: v == null ? '' : String(v), kind: t === 'profileUrl' ? 'listing' : 'profile' };
    };
    const walk = list => { for (const a of list || []) {
      if (MAIL.includes(a.actionType)) { mail = true; if (a.actionType === 'emailConfirmation') later = true; }
      if (a.actionType === 'fillForm') for (const e of a.elements || []) {
        const r = val(e, a), k = e.type + '|' + later; if (seen.has(k)) continue; seen.add(k);
        fields.push({ type: e.type, label: HUMAN[e.type] || e.type, value: r.v, kind: r.kind, later });
        if (!r.v && r.kind !== 'made-up' && r.kind !== 'code' && e.type !== 'middleName' && NEED[e.type]) blockers.push({ key: e.type, text: 'Add ' + NEED[e.type] + ' for ' + labelOf(person) });
      }
      walk(a.actions); walk(a.next);
    } };
    walk(P.actions);
    const up = listingUrlProblem(P); if (up && !blockers.some(b => b.key === 'profileUrl')) blockers.push({ key: 'profileUrl', text: up });
    if (!P.email && !blockers.some(b => b.key === 'email')) blockers.push({ key: 'email', text: 'Add an email address for ' + labelOf(person) + ' – the site sends its confirmation there' });
    return { site: source.name, form: recipe.name, via: recipe === recipeFor(source) ? '' : recipe.name, email: P.email, listingUrl: P.lst && P.lst.url || '', listingName: P.lst && P.lst.name || '', fields, blockers, mail, more: !!(afterMail(P.actions) || []).some(a => a.actionType !== 'expectation'), madeUp: fields.filter(f => f.kind === 'made-up').map(f => f.label) };
  }
  /** Removals one at a time, with the same spacing between sites of one company as the scan. */
  const REMOVE_NEXT = new Map();
  async function paceRemoval(source, stop) { const f = familyOf({ source }), t = REMOVE_NEXT.get(f) || 0; if (t > Date.now()) await sleepUnless(t - Date.now(), stop || (() => false)); }
  function paceDone(source) { const f = familyOf({ source }), g = gapFor(f); REMOVE_NEXT.set(f, Date.now() + g[0] + Math.random() * (g[1] - g[0])); }
  /** Removal on a results page with a CAPTCHA next to each result: you tick the box on the outlined record, Unlist presses that row's button. opts.dry = outline the record and the button, press nothing. */
  async function removeRows(person, source, listings, log, opts) {
    opts = opts || {}; const dry = !!opts.dry;
    const url = listings.map(l => l.searchUrl || l.url).find(Boolean); if (!url) return { state: 'error', detail: 'No results page address was saved – scan this site again' };
    const base = { site: source.name, label: labelOf(person), pid: person.id, sid: source.id, lid: opts.listing && opts.listing.id };
    const tab = await chrome.tabs.create({ url: 'about:blank', active: true }), t0 = Date.now(), steps = [];
    const stepRec = (kind, target, outcome, reason) => steps.push({ n: steps.length + 1, kind, target, outcome, reason, ms: Date.now() - t0 });
    const record = r => Object.assign({ via: source.domain, steps, finalPressed: false, dry, ms: Date.now() - t0, plan: { fields: [], ticks: [], chosen: [], selected: null, control: null, form: null, listingUrl: url } }, r);
    try {
      TAB_ACCEPT.set(tab.id, acceptFor(recipeFor(source), source));
      setStatus(tab.id, Object.assign({ mode: 'wait', kind: 'wait', buttons: ['stop'], text: `${dry ? 'Testing (nothing is sent) – opening' : 'Opening'} ${source.name} to remove ${base.label}… Please don't close this tab.` }, base));
      STATS.loads++; await chrome.tabs.update(tab.id, { url }); await sleep(400); await waitLoad(tab.id);
      let pg = ''; try { pg = pagePath((await chrome.tabs.get(tab.id)).url); } catch (e) {}
      steps.push({ n: 1, kind: 'navigate', target: 'open the saved results page', outcome: 'done', page: pg, ms: Date.now() - t0 });
      if (!dry) (log || (() => {}))('Tick “I’m not a robot” next to the outlined record – Unlist presses the remove button for you.');
      await focus(tab.id);
      const targets = listings.map(l => ({ id: l.id, name: l.name, age: parseInt(l.age, 10) || null }));
      const r = await call(tab.id, 'rowRemove', [Object.assign({ targets, idleMs: tuning().humanWait || 180000, dry }, base)], 1);
      if (dry) {
        const text = r.notFound ? 'Test stopped – nothing was sent. Unlist could not find the record on this page. Check the page.' : 'Test finished – nothing was sent. Check that the outlined record is yours. The “I’m not a robot” box is for the real run.';
        stepRec('click', r.notFound ? 'find the record' : 'outline the record and the button', r.notFound ? 'failed' : 'stopped', r.notFound ? 'record not found' : 'test: not pressed');
        await setStatus(tab.id, Object.assign({ mode: 'done', kind: 'dry', text, buttons: ['looks', 'wrong', 'close'] }, base), true);
        const rec = record({ state: 'dry', why: r.notFound ? 'none' : 'final', detail: text }); rec.plan.control = r.control ? { desc: r.control, action: r.action } : null; rec.plan.form = r.fields ? { action: r.action, method: r.method, fields: r.fields } : null; rec.plan.selected = r.selected || null; if (r.notFound) rec.state = 'error'; return rec;
      }
      if (r.done.length) {
        const sure = !!r.manual || (r.confirmed || []).length === r.done.length;
        stepRec('click', 'press “Remove My Info” on the record you ticked', sure ? 'done' : 'done', sure ? undefined : 'the site did not say it took the request');
        await setStatus(tab.id, Object.assign({ mode: 'done', kind: 'sent', text: sure ? `Sent – the site showed that the removal was requested for ${r.done.length} record(s). Check that the page looks right.` : SENT_UNSURE + '.', buttons: verified() && sure ? ['close', 'back'] : ['looks', 'wrong', 'close', 'back'] }, base), true);
        if (verified() && sure) setTimeout(() => chrome.tabs.remove(tab.id).catch(() => {}), 2500);
        return record({ state: 'requested', unconfirmed: !sure || undefined, detail: sure ? '' : SENT_UNSURE, evidence: sure ? { kind: 'page', expect: 'the site showed the removal' } : undefined, doneIds: r.done, manual: !!r.manual, finalPressed: true });
      }
      stepRec('click', 'wait for the CAPTCHA tick', 'failed', 'the CAPTCHA box was not ticked');
      await setStatus(tab.id, Object.assign({ mode: 'done', kind: 'done', text: 'Unlist stopped waiting on this site – you can close this tab.', buttons: ['close', 'back'] }, base), true);
      return record({ state: 'cancelled', detail: 'The CAPTCHA box was not ticked' });
    } catch (e) { return record({ state: e.kind === 'cancelled' ? 'cancelled' : 'error', detail: e.message }); }
  }
  /** The one door for every outside site Unlist opens for you (Sweep, manual steps, opt-out links, search links, plan links). It records what the tab is
   *  for, so the Unlist bar can say what to do on that page and keep saying it across redirects. Without host access the page opens anyway and
   *  the guidance is returned for the Unlist tab to show next to the row. */
  const GUIDE_TABS = new Map(); // tabs opened for guidance: their status is re-sent now and then so the background worker never loses it
  try { if (available) { chrome.tabs.onRemoved.addListener(id => { GUIDE_TABS.delete(id); STATUS.delete(id); }); setInterval(() => GUIDE_TABS.forEach((st, id) => { const cur = STATUS.get(id) || st; try { chrome.runtime.sendMessage({ type: 'unlist-status', tabId: id, st: cur }).catch(() => {}); } catch (e) {} }), 20000); } } catch (e) {}
  async function openSite(o) {
    const host = hostOf(o.url), source = o.source || null, person = o.person || null;
    let granted = false;
    try { granted = await chrome.permissions.contains({ origins: [`*://${host}/*`] }); if (!granted && source) granted = await chrome.permissions.request({ origins: [`*://${host}/*`] }); } catch (e) {}
    const purpose = o.purpose || 'info', label = labelOf(person);
    const generic = purpose === 'optout' || purpose === 'manual' ? 'Find your record and use the site’s removal form. Unlist cannot do this site automatically.' : purpose === 'search' ? 'Search for your name here and look for your own listing. Unlist is not reading this page.' : 'Unlist opened this page for you; follow the steps in the Unlist tab.';
    const tab = await chrome.tabs.create({ url: o.url, active: true });
    const steps = source && (purpose === 'optout' || purpose === 'manual') ? (source.steps || []).slice(0, 12) : [];
    if (!granted) return { tabId: tab.id, noBar: true, note: `${source ? source.name : host}: ${steps.length ? 'Step 1 of ' + steps.length + ': ' + steps[0] : generic}` };
    const st = { mode: 'guide', kind: 'guide', site: source ? source.name : host, label: person ? label : '', pid: person && person.id, sid: source && source.id, persist: true, purpose,
      domains: [host, ...(source ? acceptFor(recipeFor(source), source) : [])], steps, step: 0, guides: OVR.guides || [], generic, buttons: ['back', 'close', ...(source && purpose === 'optout' ? ['done'] : [])] };
    GUIDE_TABS.set(tab.id, st); await setStatus(tab.id, st);
    return { tabId: tab.id };
  }
  /** Guided mode for sites with no recipe: open the opt-out page with a helper bar that fills in your details. */
  async function assist(source, values, existingTabId) {
    let tabId = existingTabId;
    try {
      if (tabId == null) tabId = (await openSite({ url: source.optOutUrl, source, purpose: 'optout' })).tabId; else await focus(tabId);
      setStatus(tabId, { mode: 'wait', kind: 'wait', site: source.name, text: `Opened by Unlist to remove you from ${source.name} – follow the manual steps in the Unlist tab.` });
      const r = await call(tabId, 'assist', [{ title: 'remove yourself from ' + source.name, steps: source.steps || [], values }], 8);
      return { state: r.done ? 'requested' : 'cancelled' };
    } catch (e) { return { state: e.kind === 'cancelled' ? 'cancelled' : 'error', detail: e.message }; }
  }

  /* ---------- Global Privacy Control: a legally recognised "do not sell or share my data" signal sent to every site ---------- */
  /* Host access: Chrome grants the site list at install; Firefox (MV3) leaves it for the user to grant. */
  const manifestHosts = () => { try { return (chrome.runtime.getManifest().host_permissions || []).filter(h => h !== '<all_urls>'); } catch (e) { return []; } };
  async function hostAccess() {
    const origins = manifestHosts(); if (!origins.length) return true;
    try { return !!(await chrome.permissions.contains({ origins })); } catch (e) { return true; }
  }
  function requestHostAccess() { // call straight from a click handler: Firefox needs the user gesture
    try { return Promise.resolve(chrome.permissions.request({ origins: manifestHosts() })).catch(() => false); } catch (e) { return Promise.resolve(false); }
  }
  let gpcJsOk = true; // false where the browser cannot register a MAIN-world script (the header rule still works)
  const GPC_RULE = 9001;
  async function gpcEnabled() { try { return (await chrome.declarativeNetRequest.getDynamicRules()).some(r => r.id === GPC_RULE); } catch (e) { return false; } }
  async function setGpc(on) {
    if (on) {
      if (!await chrome.permissions.request({ origins: ['<all_urls>'] })) return false;
      await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [GPC_RULE], addRules: [{ id: GPC_RULE, priority: 1,
        action: { type: 'modifyHeaders', requestHeaders: [{ header: 'Sec-GPC', operation: 'set', value: '1' }] },
        condition: { urlFilter: '*', resourceTypes: ['main_frame', 'sub_frame', 'xmlhttprequest', 'script', 'image', 'stylesheet', 'font', 'media', 'ping', 'other'] } }] });
      try { await chrome.scripting.registerContentScripts([{ id: 'unlist-gpc', js: ['ext/gpc.js'], matches: ['<all_urls>'], runAt: 'document_start', world: 'MAIN', allFrames: true }]); gpcJsOk = true; } catch (e) { gpcJsOk = false; }
      return true;
    }
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [GPC_RULE] });
    try { await chrome.scripting.unregisterContentScripts({ ids: ['unlist-gpc'] }); } catch (e) {}
    return false;
  }
  async function clearReminders() { try { for (const n of ['unlist-rescan', 'unlist-verify-3', 'unlist-verify-14']) await chrome.alarms.clear(n); } catch (e) {} }
  async function setReminder(days) {
    await chrome.alarms.clear('unlist-rescan');
    if (days) await chrome.alarms.create('unlist-rescan', { delayInMinutes: days * 1440, periodInMinutes: days * 1440 });
  }
  /** One-off nudges to prove a removal worked: 3 days and 2 weeks after the latest request. */
  async function setVerifyReminders() {
    try { await chrome.alarms.create('unlist-verify-3', { delayInMinutes: 3 * 1440 }); await chrome.alarms.create('unlist-verify-14', { delayInMinutes: 14 * 1440 }); } catch (e) {}
  }
  /** A one-off reminder for a site you marked by hand ("remind me later", "waiting for the email"). */
  async function remind(name, days) { try { await chrome.alarms.create(name, { delayInMinutes: Math.max(1, Math.round(days * 1440)) }); } catch (e) {} }
  const getReminder = async () => { try { const a = await chrome.alarms.get('unlist-rescan'); return a ? Math.round(a.periodInMinutes / 1440) : 0; } catch (e) { return 0; } };

  /** How many searches a deep scan would add on this site beyond the quick scan (other spellings, past cities). */
  function extraSearches(person, source) {
    const recipe = recipeFor(source); if (!recipe || !V.hasName(person)) return 0;
    try { const nav = stepOf(recipe, 'scan').actions.find(a => a.actionType === 'navigate'), k = q => nav ? Lib.buildUrl(nav, q).toLowerCase() : JSON.stringify(q);
      const quick = new Set(queriesFor(person, false, nameInPath(recipe)).map(k)); return new Set(queriesFor(person, true, nameInPath(recipe)).map(k).filter(x => !quick.has(x))).size; } catch (e) { return 0; }
  }
  window.UnlistEngine = { ownOptOut, extraSearches, lookupViaRemovalPage, available, onStatus: f => SL.push(f), onBarMessage: f => BL.push(f), statusOf: id => STATUS.get(id) || null, setStatus, recipes: RECIPES, scanNeeds, needsPlace, stats: () => ({ loads: STATS.loads }), missingFor, missingMsg, indexBatches, indexTerms, familyOf, recipeFor, optOutRecipe, needsParentListing, usesListingUrl, planFor, resumeAfterEmail, paceRemoval, paceDone, BLOCKED, queriesFor, scanAll, scanInteractive, indexScan, indexInteractive, indexInteractiveRun, clearReminders, openSite, optOut, removeRows, assist, gpcEnabled, setGpc, hostAccess, requestHostAccess, gpcJsOk: () => gpcJsOk, setReminder, getReminder, setVerifyReminders, remind };
})();
