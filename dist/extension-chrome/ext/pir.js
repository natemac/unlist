/* Unlist – in-page action runner. Injected into a broker tab by the extension; executes one recipe action at a time.
   Unlist's own implementation of a recipe format compatible with DuckDuckGo's open broker definitions. MIT.
   It never solves CAPTCHAs or bypasses bot checks: when a site asks for a human, it asks you. */
(function () {
  'use strict';
  if (window.__unlist) return;
  const Lib = window.UnlistPirLib;
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  /* ---------- selectors (CSS or XPath) ---------- */
  const isXpath = s => typeof s === 'string' && (s === '.' || s.startsWith('//') || s.startsWith('./') || s.startsWith('('));
  function q(root, sel) {
    try {
      if (isXpath(sel)) return document.evaluate(sel, root, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue || null;
      return root.querySelector ? root.querySelector(sel) : null;
    } catch (e) { return null; }
  }
  function qa(root, sel) {
    try {
      if (isXpath(sel)) {
        const r = document.evaluate(sel, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null), out = [];
        for (let i = 0; i < r.snapshotLength; i++) out.push(r.snapshotItem(i));
        return out;
      }
      return root.querySelectorAll ? Array.from(root.querySelectorAll(sel)) : [];
    } catch (e) { return []; }
  }
  function matches(el, sel) {
    try { return isXpath(sel) ? document.evaluate(sel, el, null, XPathResult.BOOLEAN_TYPE, null).booleanValue : el.matches(sel); } catch (e) { return false; }
  }
  const select = (root, sel, all) => !sel ? [] : all ? qa(root, sel) : [q(root, sel) || (matches(root, sel) ? root : null)].filter(Boolean);

  /* ---------- text shaping ---------- */
  const clean = arr => arr.flat(Infinity).map(x => typeof x === 'string' ? x.trim() : x).filter(x => x != null && x !== '');
  const toRegex = v => { const m = typeof v === 'string' && v.match(/^\/(.+)\/(i?)$/); return m ? new RegExp(m[1], m[2]) : v; };
  function splitOnce(value, matcher, keep) {
    if (matcher instanceof RegExp) { const m = value.match(matcher); if (!m) return undefined; return keep === 'after' ? value.slice(m.index + m[0].length) : value.slice(0, m.index); }
    return keep === 'after' ? value.split(matcher)[1] : value.split(matcher)[0];
  }
  const PREFIXES = ['Associated persons:', 'AKA:', 'Known as:', 'Also known as:', 'Has lived in:', 'Used to live:', 'Used to live in:', 'Lives in:', 'Related to:', 'No other aliases.', 'RESIDES IN'];
  function shape(value, spec) {
    if (spec.afterText) value = (splitOnce(value, toRegex(spec.afterText), 'after') || '').trim() || value;
    if (spec.beforeText) value = (splitOnce(value, toRegex(spec.beforeText), 'before') || '').trim() || value;
    value = value.replace(/\+\s*\d+.*$/, '').trim();
    for (const p of PREFIXES) if (value.toLowerCase().startsWith(p.toLowerCase())) value = value.slice(p.length).trim();
    for (const s of [' -', 'years old']) if (value.toLowerCase().endsWith(s)) value = value.slice(0, -s.length).trim();
    return value;
  }
  const readText = (el, spec) => spec.attribute && el.getAttribute ? el.getAttribute(spec.attribute) : (el.innerText != null ? el.innerText : el.textContent);
  const strings = (root, spec) => clean(select(root, spec.selector, spec.findElements).map(el => { const v = readText(el, spec); return v ? shape(v, spec) : v; }));
  const toList = (s, sep) => clean(String(s).split(toRegex(sep) || /[|\n•·]/));

  /* ---------- field extractors ---------- */
  function cityStates(list) {
    const out = [];
    for (let item of list) {
      item = item.replace(/,?\s*\d{5}(-\d{4})?/, '').replace(/,$/, '');
      const words = (item.includes(',') ? item.split(',') : item.split(' ')).map(w => w.trim()).filter(Boolean);
      if (words.length < 2) continue;
      const st = Lib.normalizeState(words.pop());
      if (!st) continue;
      out.push({ city: words.join(' '), state: st });
    }
    return out;
  }
  function fullAddress(str) {
    // "123 N Main St Apt 4, Austin, TX 78701"  ->  {street, city, state, zip}
    const m = str.replace(/\s+/g, ' ').match(/^(.*?),?\s*([A-Za-z .'-]+),\s*([A-Za-z]{2}|[A-Za-z ]{4,})\.?,?\s*(\d{5})?(?:-\d{4})?\s*$/);
    if (!m) { const cs = cityStates([str]); return cs[0] || null; }
    const st = Lib.normalizeState(m[3]);
    if (!st) return null;
    const a = { city: Lib.capWords(m[2].trim()), state: st };
    if (m[1].trim()) a.street = m[1].trim().replace(/,$/, '');
    if (m[4]) a.zip = m[4];
    return a;
  }
  function profileUrl(root, spec) {
    let raw = spec.source === 'pageUrl' ? location.href : clean(select(root, spec.selector, spec.findElements).map(el => {
      const v = spec.attribute && el.getAttribute ? el.getAttribute(spec.attribute) : (el.href || el.innerText || el.textContent);
      return v ? shape(String(v), spec) : v;
    }))[0];
    if (!raw) return null;
    let url = null; try { url = new URL(raw, location.href); } catch (e) {}
    const href = url ? url.href : raw;
    let identifier = href;
    if (url && spec.identifierType === 'param' && spec.identifier && url.searchParams.has(spec.identifier)) identifier = url.searchParams.get(spec.identifier) || href;
    return { profileUrl: href, identifier };
  }
  function createProfile(root, spec) {
    const p = { addresses: [], extras: {} };
    for (const [field, fs] of Object.entries(spec || {})) {
      if (!fs || typeof fs !== 'object' || field.startsWith('_')) continue;
      switch (field) {
        case 'name': { const [n] = strings(root, fs); p.name = n ? n.replace(/\n/g, ' ').trim() : null; break; }
        case 'age': { const [a] = strings(root, fs); p.age = a && (a.match(/\d+/) || [])[0] || null; if (a && /deceased/i.test(a)) p.deceased = true; break; } // "42 Years Old", "(Deceased at 69)" = age at death, or no age line at all
        case 'alternativeNamesList': p.alternativeNames = strings(root, fs).flatMap(v => toList(v, fs.separator)); break;
        case 'relativesList': p.relatives = strings(root, fs).flatMap(v => toList(v, fs.separator)).map(v => v.split(',')[0].trim()); break;
        case 'phone': case 'phoneList': p.phoneNumbers = strings(root, fs).flatMap(v => toList(v, fs.separator)).map(v => v.replace(/\D/g, '')).filter(Boolean); break;
        case 'addressCityState': case 'addressCityStateList':
          if (fs.city && fs.city.selector) {
            for (const row of select(root, fs.selector, fs.findElements)) {
              const city = (strings(row, fs.city)[0] || '').trim(), st = fs.state ? Lib.normalizeState(strings(row, fs.state)[0] || '') : null;
              if (city) p.addresses.push({ city, state: st });
            }
          } else p.addresses.push(...cityStates(strings(root, fs).flatMap(v => toList(v, fs.separator))));
          break;
        case 'addressFull': case 'addressFullList':
          p.addresses.push(...strings(root, fs).map(s => s.replace(/\n/g, ' ')).flatMap(v => toList(v, fs.separator)).map(fullAddress).filter(Boolean));
          break;
        case 'profileUrl': Object.assign(p, profileUrl(root, fs) || {}); break;
        default: { const [v] = strings(root, fs); if (v) p.extras[field] = v; }
      }
    }
    const seen = new Set();
    p.addresses = p.addresses.filter(a => { const k = (a.city + '|' + a.state + '|' + (a.street || '')).toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
    if (!Object.keys(p.extras).length) delete p.extras;
    return p;
  }
  function extractProfiles(action) {
    const roots = qa(document, action.selector);
    if (!roots.length) {
      if (action.noResultsSelector && q(document, action.noResultsSelector)) return { profiles: [], elements: [] };
      return { error: 'results not found on the page (' + action.selector + ')' };
    }
    return { profiles: roots.map(r => createProfile(r, action.profile)), elements: roots };
  }

  /* ---------- lightweight same-person test (used to pick "your" row on an opt-out page) ---------- */
  const letters = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');
  function rowScore(prof, target) {
    const tn = target.name || target.fullName || [target.firstName, target.lastName].filter(Boolean).join(' ');
    const a = letters(prof.name), parts = String(tn).split(/\s+/).map(letters).filter(Boolean);
    if (!a || !parts.length || !(a.includes(parts[0]) && a.includes(parts[parts.length - 1]))) return -1;
    let s = 1;
    if (prof.age && target.age) { if (Math.abs(parseInt(prof.age, 10) - parseInt(target.age, 10)) <= 1) s += 2; else return -1; }
    const ta = target.addresses || (target.city ? [{ city: target.city, state: target.state }] : []);
    s += (prof.addresses || []).filter(x => ta.some(y => letters(x.city) === letters(y.city))).length;
    if (target.profileUrl && prof.profileUrl === target.profileUrl) s += 5;
    return s;
  }

  /* ---------- actions ---------- */
  function expectAll(expectations) {
    return (expectations || []).map(e => {
      if (e.type === 'url') return location.href.includes(e.expect) ? { ok: true } : { ok: false, error: `page address does not contain “${e.expect}”` };
      if (e.parent) { const par = q(document, e.parent); if (!par) return { ok: false, error: 'missing ' + e.parent }; par.scrollIntoView(); }
      const el = q(document, e.selector);
      if (!el) return { ok: false, error: 'missing ' + e.selector };
      if (e.type === 'text') return (el.textContent || '').includes(e.expect) ? { ok: true } : { ok: false, error: `page does not say “${e.expect}”` };
      return { ok: true };
    });
  }
  function doExpect(action, asCondition) {
    const res = expectAll(action.expectations);
    const errors = res.filter((r, i) => !r.ok && !action.expectations[i].failSilently).map(r => r.error);
    if (errors.length) return { ok: false, error: errors.join('; ') };
    const all = res.every(r => r.ok);
    return { ok: true, next: all && action.actions && action.actions.length ? action.actions : [] , met: all };
  }
  /* ---------- what a control is, in plain words (for the step log, the "would send" panel and the test run) ---------- */
  const squash = t => String(t == null ? '' : t).replace(/\s+/g, ' ').trim();
  const labelOfEl = el => {
    let l = null; try { l = (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)) || el.closest('label'); } catch (e) {}
    return squash((l && l.textContent) || el.getAttribute('aria-label') || el.placeholder || (el.tagName === 'BUTTON' ? el.textContent : '') || el.value && el.type === 'submit' && el.value || el.title || '').slice(0, 60);
  };
  const descEl = el => {
    const t = (el.getAttribute('type') || '').toLowerCase(), l = labelOfEl(el);
    if (el.tagName === 'INPUT' && (t === 'checkbox' || t === 'radio')) return (t === 'checkbox' ? 'box' : 'option') + (l ? ' “' + l + '”' : '');
    return (el.tagName === 'A' ? 'link' : 'button') + (l ? ' “' + l + '”' : squash(el.textContent).slice(0, 40) ? ' “' + squash(el.textContent).slice(0, 40) + '”' : '');
  };
  /** What kind of control is this? 'submit' (sends its form), 'tick' (checkbox / option), 'button' (does something on the page), 'link' (leaves the page), 'other' (cannot tell). */
  function kindOfControl(el) {
    const t = (el.getAttribute('type') || '').toLowerCase();
    if (el.tagName === 'INPUT') return t === 'submit' || t === 'image' ? 'submit' : t === 'checkbox' || t === 'radio' ? 'tick' : t === 'button' || t === 'reset' ? 'button' : 'other';
    if (el.tagName === 'BUTTON') return el.form || el.closest('form') ? (t === 'button' || t === 'reset' ? 'button' : 'submit') : 'button';
    if (el.tagName === 'A') { const hr = el.getAttribute('href') || ''; return !hr || hr[0] === '#' || /^javascript:/i.test(hr) ? 'button' : 'link'; }
    return el.closest && el.closest('form') ? 'other' : 'button';
  }
  const pathOnly = u => { try { const x = new URL(u, location.href); return x.host + x.pathname; } catch (e) { return ''; } };
  /** One record on a results page, as Unlist knows the listing the person confirmed: the exact address / id first, then name + age + place. */
  function rowMatch(prof, tg) {
    const out = { exact: false, s: rowScore(prof, tg) };
    if (tg && (tg.profileUrl || tg.identifier)) out.exact = !!((tg.profileUrl && prof.profileUrl && prof.profileUrl === tg.profileUrl) || (tg.identifier && prof.identifier && prof.identifier === tg.identifier));
    return out;
  }
  /** Which elements will this click action press? Resolves the click without pressing anything. -> {ok, els, selected?, error?} */
  function resolveClick(action, userProfile, target) {
    let elements = action.elements; const data = Object.assign({}, userProfile || {}, target || {});
    if (action.choices && action.choices.length) {
      const cmp = { '=': (a, b) => a === b, '==': (a, b) => a === b, '===': (a, b) => a === b, '!=': (a, b) => a !== b, '!==': (a, b) => a !== b, '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b };
      const hit = action.choices.find(c => { const f = cmp[c.condition.operation]; return f && f(Lib.template(c.condition.left, action, userProfile || {}), Lib.template(c.condition.right, action, userProfile || {})); });
      if (hit) elements = hit.elements; else if (action.default === null) return { ok: true, els: [] }; else if (action.default) elements = action.default.elements; else return { ok: false, error: 'no click choice applied' };
    }
    if (!elements || !elements.length) return { ok: false, error: 'nothing to click' };
    const els = []; let selected = null;
    for (const e of elements) {
      let root = document;
      if (e.parent && e.parent.profileMatch) {
        const ex = extractProfiles(e.parent.profileMatch);
        if (ex.error) return { ok: false, error: ex.error };
        const ranked = ex.profiles.map((p, i) => Object.assign(rowMatch(p, data), { el: ex.elements[i], p })).filter(x => x.s >= 0).sort((a, b) => (b.exact - a.exact) || (b.s - a.s));
        if (!ranked.length) return { ok: false, error: 'could not find your record in the list on this page' };
        // The listing the person confirmed is picked by its own address / id. Without one, a record is taken only if it is clearly the best: never "the first result".
        if (!ranked[0].exact && ranked.length > 1 && ranked[1].s === ranked[0].s && !ranked[1].exact) return { ok: false, error: 'could not find your record in the list on this page (more than one record looks like yours)' };
        root = ranked[0].el; selected = { name: ranked[0].p.name || '', profileUrl: ranked[0].p.profileUrl || '', exact: ranked[0].exact, of: ex.profiles.length };
      } else if (e.parent) return { ok: false, error: 'unsupported click target' };
      let found = qa(root, e.selector);
      if (!found.length && action.textFallback) found = [...document.querySelectorAll('button, input[type=submit], input[type=button], a.btn, [role=button]')].filter(b => b.getBoundingClientRect().width > 1 && !b.closest('#unlist-bar-host') && squash(b.innerText || b.value || '').toLowerCase() === String(action.textFallback).toLowerCase()).slice(0, 1); // the button's markup changed: find it by its label
      if (!found.length) { if (e.failSilently) continue; const seenB = [...new Set([...document.querySelectorAll('button, input[type=submit], input[type=button], a.btn, [role=button]')].filter(b => b.getBoundingClientRect().width > 1 && !b.closest('#unlist-bar-host')).map(b => squash(b.innerText || b.value || '').slice(0, 24)).filter(Boolean))].slice(0, 6); return { ok: false, error: 'button not found (' + String(e.selector).slice(0, 60) + ')' + (seenB.length ? ' buttons on page: ' + seenB.join(' / ') : '') }; }
      if (!e.multiple && found.length > 1 && !e.parent) { // a hidden copy of the same button (a phone layout, a closed step) is not a second record
        const vis = found.filter(el => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden' && cs.display !== 'none'; });
        if (vis.length) found = vis;
      }
      if (action.pickFirst && found.length > 1) found = found.slice(0, 1); // overrides: identical page buttons, the first is the right one
      let list = e.multiple ? found : found.slice(0, 1);
      if (!e.multiple && found.length > 1 && !e.parent && target && (target.name || target.fullName)) {
        // several controls match and they sit in different records (rows of a list): press the one in the listing's own row, or stop - never "the first one"
        const rows = found.map(el => { let r = el; while (r.parentElement && found.filter(x => r.parentElement.contains(x)).length === 1 && r.parentElement !== document.body) r = r.parentElement; return r; });
        if (new Set(rows).size === found.length && rows.every(r => r !== document.body)) {
          const scored = found.map((el, i) => { const txt = squash(rows[i].innerText || ''); const L = letters(txt), tn = String(target.name || target.fullName).split(/\s+/).map(letters).filter(Boolean); const nameOk = tn.length && L.includes(tn[0]) && L.includes(tn[tn.length - 1]);
            const link = target.profileUrl && [...rows[i].querySelectorAll('a[href]')].some(x => x.href === target.profileUrl); return { el, s: link ? 9 : nameOk ? 1 + ((target.age && new RegExp('\\b' + (parseInt(target.age, 10)) + '\\b').test(txt)) ? 2 : 0) : -1, exact: !!link }; }).filter(x => x.s >= 0).sort((a, b) => b.s - a.s);
          // Buttons that sit in no record at all (no row names a person or an age, e.g. a "Next" in each step of a wizard) are plain page buttons: the first visible one is the page's own.
          const plain = !scored.length && rows.every(r => { const t = squash(r.innerText || ''); return t.length < 400 && !/\bage\b|\b\d{2}\s*(years|yrs)\b/i.test(t); }) && new Set(found.map(el => squash(el.innerText || el.value || ''))).size === 1;
          if (!plain && (!scored.length || (scored.length > 1 && scored[0].s === scored[1].s))) return { ok: false, error: 'could not find your record in the list on this page' };
          if (plain) list = [found[0]]; else {
          list = [scored[0].el]; selected = selected || { name: '', profileUrl: target.profileUrl || '', exact: scored[0].exact, of: found.length }; }
        }
      }
      for (const el of list) els.push({ el, disabled: !!el.disabled && !e.failSilently });
    }
    return { ok: true, els, selected };
  }
  let lastResolved = null;
  /** Look at the control a click step would press, without pressing it (used by the test run). */
  function clickInfo(action, userProfile, target) {
    const r = resolveClick(action, userProfile, target);
    if (!r.ok) return { ok: false, error: r.error };
    const el = r.els[0] && r.els[0].el; if (!el) return { ok: true, none: true };
    lastResolved = { el };
    const kind = kindOfControl(el), form = el.form || el.closest('form');
    return { ok: true, kind, desc: descEl(el), tag: el.tagName.toLowerCase(), inForm: !!form, action: form ? pathOnly(form.getAttribute('action') || location.href) : '', selected: r.selected || null, count: r.els.length, disabled: !!r.els[0].disabled };
  }
  function doClick(action, userProfile, target) {
    const r = resolveClick(action, userProfile, target);
    if (!r.ok) return { ok: false, error: r.error };
    const clicked = [];
    for (const x of r.els) {
      const el = x.el;
      if (x.disabled) return { ok: false, error: 'button is disabled (' + (action.elements && action.elements[0] && action.elements[0].selector) + ')' };
      el.scrollIntoView && el.scrollIntoView({ block: 'center' });
      const kind = kindOfControl(el), t = (el.getAttribute('type') || '').toLowerCase();
      if (typeof el.click === 'function') el.click();
      clicked.push({ desc: descEl(el), kind, tick: t === 'checkbox' || t === 'radio', checked: !!el.checked });
    }
    return { ok: true, clicked, selected: r.selected || null };
  }
  function setValue(el, val) {
    const proto = el.tagName === 'INPUT' ? HTMLInputElement : el.tagName === 'SELECT' ? HTMLSelectElement : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : null;
    if (!proto) return 'cannot fill a ' + el.tagName;
    const setter = Object.getOwnPropertyDescriptor(proto.prototype, 'value').set;
    const fire = names => names.forEach(n => el.dispatchEvent(new Event(n, { bubbles: true })));
    if (el.tagName === 'SELECT') {
      const want = String(val).toLowerCase(), opts = [...el.options];
      const opt = opts.find(o => o.value.toLowerCase() === want) || opts.find(o => o.text.trim().toLowerCase() === want) ||
        opts.find(o => Lib.normalizeState(o.value) && Lib.normalizeState(o.value) === Lib.normalizeState(val)) || opts.find(o => Lib.normalizeState(o.text) && Lib.normalizeState(o.text) === Lib.normalizeState(val));
      const num = /^\d{1,2}$/.test(String(val)) ? +val : 0, MON = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
      const opt2 = opt || (num ? opts.find(o => /^\d{1,2}$/.test(o.value.trim()) && +o.value === num) || opts.find(o => /^\d{1,2}$/.test(o.text.trim()) && +o.text === num) || (opts.length >= 12 && opts.length <= 13 && num <= 12 ? opts.find(o => o.text.trim().toLowerCase().slice(0, 3) === MON[num - 1].slice(0, 3)) : null) : null);
      if (!opt2) return 'no option “' + val + '” in the dropdown';
      setter.call(el, opt2.value); fire(['mousedown', 'mouseup', 'click', 'change']);
    } else {
      el.focus && el.focus(); fire(['keydown']); setter.call(el, val); fire(['input', 'keyup', 'change']);
    }
    el.blur && el.blur();
    return null;
  }
  const rnd = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
  // Some forms demand details the broker does not need to find you. For those the recipe asks for a throw-away value.
  const GENERATED = {
    '$generated_phone_number$': () => `${rnd(201, 989)}555${String(rnd(100, 199)).padStart(4, '0')}`,
    '$generated_zip_code$': () => String(rnd(10001, 99950)),
    '$generated_street_address$': () => `${rnd(100, 9999)} ${['Oak', 'Maple', 'Cedar', 'Pine', 'Elm', 'Lake', 'Hill', 'Park'][rnd(0, 7)]} ${['St', 'Ave', 'Dr', 'Ln', 'Rd'][rnd(0, 4)]}`
  };
  function doFill(action, data, userProfile) {
    const form = q(document, action.selector);
    if (!form) return { ok: false, error: 'form not found (' + action.selector + ')' };
    if (!data) return { ok: false, error: 'no details available to fill in' };
    form.scrollIntoView && form.scrollIntoView({ block: 'center' });
    const ua = (userProfile && userProfile.addresses) || [];
    const addr = (data.addresses || []).find(a => ua.some(u => letters(u.city) === letters(a.city))) || (data.addresses || [])[0] || null;
    const errors = [], filled = [];
    for (const e of action.elements || []) {
      const el = q(form, e.selector);
      if (!el) { errors.push('field not found (' + e.selector + ')'); continue; }
      let val, kind = 'profile';
      if (GENERATED[e.type]) { val = GENERATED[e.type](); kind = 'made-up'; }
      else if (e.type === 'cityState') { const c = data.city || (addr && addr.city), s = data.state || (addr && addr.state); val = c && s ? c + ', ' + s : null; }
      else if (e.type === 'fullState') { const s = data.state || (addr && addr.state); val = s && Lib.STATES[String(s).toUpperCase()]; }
      else if (e.type.startsWith('$')) { errors.push('this form needs “' + e.type + '”, which Unlist will not fake'); continue; }
      else val = data[e.type] != null && data[e.type] !== '' ? data[e.type] : (addr && (e.type === 'city' || e.type === 'state') ? addr[e.type] : (data.extras || {})[e.type]);
      if (e.type === 'profileUrl') kind = 'listing';
      if (e.type === 'verificationCode') kind = 'code';
      if (val == null || val === '') { if (e.type === 'middleName') continue; errors.push('no value for “' + e.type + '”'); continue; }
      const err = setValue(el, String(val)); if (err) errors.push(err);
      else filled.push({ type: e.type, name: el.name || el.id || '', label: labelOfEl(el) || (el.name || el.id || e.type), kind, value: String(val).slice(0, 200), tag: el.tagName.toLowerCase() });
    }
    return errors.length ? { ok: false, error: errors.join('; '), filled } : { ok: true, filled };
  }
  /** The form that holds the control Unlist would press: every field in it with what it holds now (a test run shows this; nothing is sent). Password fields are never read. */
  function formSnapshot(el) {
    const form = el && (el.form || el.closest('form')), scope = form || document, fields = [];
    for (const f of scope.querySelectorAll('input, select, textarea')) {
      const t = (f.getAttribute('type') || '').toLowerCase();
      if (['hidden', 'submit', 'button', 'image', 'reset', 'password', 'file'].includes(t)) continue;
      if (/g-recaptcha-response|h-captcha-response|cf-turnstile-response|cf_captcha_token/.test(f.name || '')) continue;
      const r = f.getBoundingClientRect(), cs = getComputedStyle(f); if ((r.width === 0 && r.height === 0 && t !== 'checkbox' && t !== 'radio') || cs.display === 'none' || cs.visibility === 'hidden') continue;
      const row = { tag: f.tagName.toLowerCase(), type: t || f.tagName.toLowerCase(), name: f.name || f.id || '', label: labelOfEl(f) || f.name || f.id || '' };
      if (t === 'checkbox' || t === 'radio') row.checked = !!f.checked; else if (f.tagName === 'SELECT') row.value = squash((f.selectedOptions[0] || {}).text || f.value).slice(0, 80); else row.value = String(f.value || '').slice(0, 160);
      fields.push(row); if (fields.length >= 40) break;
    }
    return { action: form ? pathOnly(form.getAttribute('action') || location.href) : '', method: form ? (form.method || 'get').toUpperCase() : '', fields };
  }
  /* ---------- the test run: mark the control Unlist would press, and make sure nothing is sent from this page ---------- */
  let dryGuard = false;
  function dryArm() {
    const el = lastResolved && lastResolved.el; if (!el) return { ok: false, error: 'no control to mark' };
    const form = el.form || el.closest('form');
    el.scrollIntoView && el.scrollIntoView({ block: 'center' });
    el.style.setProperty('outline', '4px solid #f59e0b', 'important'); el.style.setProperty('outline-offset', '3px', 'important');
    let lab = document.getElementById('unlist-would-press');
    if (!lab) { lab = document.createElement('div'); lab.id = 'unlist-would-press'; lab.setAttribute('data-unlist', 'dry-label'); document.body.appendChild(lab); }
    lab.textContent = 'Unlist would press this';
    const r = el.getBoundingClientRect(), top = r.top + (window.scrollY || 0), left = r.left + (window.scrollX || 0);
    lab.style.cssText = `position:absolute;z-index:2147483646;background:#f59e0b;color:#111;font:700 13px/1.2 system-ui,sans-serif;padding:3px 8px;border-radius:4px;pointer-events:none;white-space:nowrap;left:${Math.max(4, Math.round(left))}px;top:${Math.round(top + r.height + 12)}px;box-shadow:0 1px 4px rgba(0,0,0,.3)`;
    if (!dryGuard) {
      dryGuard = true;
      const stop = ev => { ev.preventDefault(); ev.stopImmediatePropagation(); };
      window.addEventListener('submit', stop, true);
      window.addEventListener('click', ev => { const t = ev.target && ev.target.closest ? ev.target.closest('button, input, a, [role=button]') : null; if (!t) return; if (t === el || el.contains(t) || (form && t.form === form && kindOfControl(t) === 'submit') || (form && form.contains(t) && kindOfControl(t) === 'submit')) stop(ev); }, true);
      window.addEventListener('keydown', ev => { if (ev.key === 'Enter' && form && form.contains(ev.target) && ev.target.tagName !== 'TEXTAREA' && ev.target.tagName !== 'BUTTON') stop(ev); }, true);
    }
    return Object.assign({ ok: true, control: descEl(el), kind: kindOfControl(el) }, formSnapshot(el));
  }

  /* ---------- page state: bot checks and CAPTCHAs (detected, never bypassed) ---------- */
  const TOKEN_SEL = 'textarea[name="g-recaptcha-response"], [name="h-captcha-response"], input[name="cf-turnstile-response"], input[name="cf_captcha_token"]';
  function captchaState() {
    const tokens = [...document.querySelectorAll(TOKEN_SEL)];
    const widget = document.querySelector('.g-recaptcha, #g-recaptcha, .h-captcha, .cf-turnstile, iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare.com"], #px-captcha');
    return { present: !!(tokens.length || widget), solved: tokens.some(t => (t.value || t.getAttribute('value') || '').length > 0) };
  }
  /** Is this site gone? -> null | {kind:'takeover'|'parked'|'shutdown'|'moved', detail}. accept = hosts this scan may legitimately end up on. Conservative: a false "gone" hides a real listing. */
  function defunctState(accept) {
    const P = { // extend here
      takeover: [/domain (name )?.{0,60}(is now|now) controlled by/i, /Atlas Data Privacy/i], takeoverNeedsTwo: [/Daniel.s Law/i, /docket|superior court|domain/i], takeoverHeading: /^\s*domain update\s*$/i, takeoverMax: 8000,
      parked: [/this domain (name )?is for sale/i, /buy this domain/i, /domain (name )?is parked/i, /domain (name )?has expired/i, /get this domain/i, /hugedomains/i, /bodis/i], parkedMax: 3000,
      parkedLinks: /(^|\.)(sedo|afternic|dan|hugedomains|bodis)\.com$|godaddy\.com$/i, parkedLinkMax: 800,
      shutdown: [/has shut down/i, /is no longer available/i, /we have ceased operations/i, /service has been discontinued/i, /no longer in operation/i,
        /permanently closed/i, /website (is|has been) closed/i, /no longer (active|operational|in service)/i, /has been discontinued/i, /(directory|service|site|search) has been retired/i], shutdownMax: 1500 };
    const text = ((document.body && document.body.innerText) || '').replace(/\s+/g, ' ').trim(), n = text.length, any = (list, t) => list.some(r => r.test(t));
    const head = ((document.querySelector('h1, h2') || {}).textContent || '') + '|' + (document.title || '');
    if (n < P.takeoverMax && (any(P.takeover, text) || P.takeoverNeedsTwo.every(r => r.test(text)) || head.split('|').some(x => P.takeoverHeading.test(x)))) return { kind: 'takeover', detail: 'court or domain-transfer notice' };
    if (n < P.parkedMax && any(P.parked, text) || n < P.parkedLinkMax && [...document.querySelectorAll('a[href]')].some(a => { try { return P.parkedLinks.test(new URL(a.href).hostname); } catch (e) { return false; } })) return { kind: 'parked', detail: 'parked or for sale' };
    if (n < P.shutdownMax && any(P.shutdown, text)) return { kind: 'shutdown', detail: 'site says it has shut down' };
    const reg = h => String(h || '').toLowerCase().replace(/^www\./, '').split(':')[0].split('.').slice(-2).join('.');
    const ok = (accept || []).map(reg).filter(Boolean);
    if (ok.length && !ok.includes(reg(location.hostname))) return { kind: 'moved', detail: location.hostname };
    return null;
  }
  /** Does the page ask for a payment card (to "show results")? Needs two different signals among visible fields and text. Never touches the fields. */
  function paywallState() {
    try {
      const vis = el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
      const sig = new Set();
      for (const el of document.querySelectorAll('input, textarea, select')) {
        if (el.type === 'hidden' || !vis(el)) continue;
        const lab = (el.labels && el.labels[0] && el.labels[0].textContent) || (el.id && (document.querySelector('label[for="' + el.id + '"]') || {}).textContent) || '';
        const s = [el.name, el.id, el.placeholder, el.getAttribute('autocomplete'), el.getAttribute('aria-label'), el.getAttribute('data-stripe'), lab].join(' ').toLowerCase();
        if (/card.?number|cc-?number|credit.?card|debit.?card|cardnumber/.test(s)) sig.add('number');
        if (/\bcvv\b|\bcvc\b|cc-?csc|security.?code|card.?code/.test(s)) sig.add('cvv');
        if (/cc-?exp|expir|\bmm\s*\/\s*yy/.test(s)) sig.add('expiry');
        if (/billing.?zip|billing.?postal|cc-?postal/.test(s)) sig.add('billingzip');
        if (/name.?on.?card|cc-?name/.test(s)) sig.add('cardname');
      }
      const text = ((document.body && document.body.innerText) || '').slice(0, 6000);
      if (/authorization hold|credit card|debit card/i.test(text) && document.querySelector('input:not([type=hidden])')) sig.add('text');
      if (document.querySelector('iframe[src*="js.stripe.com"], iframe[name^="__privateStripeFrame"], iframe[src*="braintree"], iframe[src*="checkout.paypal"]') && /card|payment/i.test(text)) sig.add('frame');
      return sig.size >= 2;
    } catch (e) { return false; }
  }
  /** A VISIBLE challenge: a captcha frame or widget of real size that is on screen, or challenge wording in the main content of a page with little else.
   *  Not a captcha script, an invisible reCAPTCHA badge, a hidden or zero-size frame, or an element whose class merely mentions captcha. */
  let wallWhy = '';
  function visibleWall() {
    wallWhy = '';
    try {
      const vh = innerHeight || 800, vw = innerWidth || 1200;
      const shown = el => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width >= 60 && r.height >= 40 && cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0.05 && r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw; };
      const shownTree = el => { for (let e = el; e && e !== document.documentElement; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.05) return false; } return shown(el); };
      for (const f of document.querySelectorAll('iframe')) {
        if (!/recaptcha|hcaptcha|turnstile|captcha|challenges\.cloudflare/i.test(f.getAttribute('src') || f.src || '')) continue;
        if (f.closest('.grecaptcha-badge')) continue;                       // the small invisible-reCAPTCHA badge
        if (shownTree(f)) { wallWhy = 'frame:' + ((f.getAttribute('src') || f.src || '').match(/recaptcha|hcaptcha|turnstile|challenges\.cloudflare|captcha/i) || ['captcha'])[0].toLowerCase(); return true; }
      }
      for (const w of document.querySelectorAll('.g-recaptcha, .h-captcha, .cf-turnstile, #px-captcha')) if (w.querySelector('iframe') && shownTree(w)) { wallWhy = 'widget:' + (w.id || w.className || 'captcha').toString().split(' ')[0]; return true; }
      const text = ((document.body && document.body.innerText) || '').replace(/\s+/g, ' ').trim();
      const m = text.length < 1500 && text.match(/verify (you are|you're) (a )?human|performing security verification|press (and|&) hold|are you a robot|unusual (traffic|activity)/i);
      if (m) wallWhy = 'text:' + m[0].toLowerCase();
      return !!m;
    } catch (e) { return false; }
  }
  /** Is this the site's own "page not found" page? (an address the site does not accept: never a "no results" answer) */
  function notFoundPage() {
    try {
      const title = document.title || '', h1 = ((document.querySelector('h1') || {}).textContent || '').replace(/\s+/g, ' ').trim();
      const text = ((document.body && document.body.innerText) || '').replace(/\s+/g, ' ').trim();
      if (/\b404\b|page not found|not found/i.test(title)) return true;
      if (/page not found|\b404\b|doesn.t exist|does not exist|\boops\b/i.test(h1)) return true;
      return text.length < 2500 && /(this )?page (doesn.t|does not) exist|page (can.?t|cannot) be found|looks like this page|\boops\b.{0,80}\bpage\b|\b404\b.{0,60}(not found|oops|exist)/i.test(text);
    } catch (e) { return false; }
  }
  /** Visible text for the layout-changed fallback and for the diagnostics. */
  /** A results list read as plain text (no selectors): cards end at spec.cardEnd ("Get Report"). Presses a plain "Continue"-type button on the way (spec.advance), never a CAPTCHA. */
  function textCards(spec) {
    const body = (document.body && document.body.innerText) || '', at = body.indexOf(spec.ready || '\u0000');
    if (at < 0 || !body.includes(spec.cardEnd)) {
      if (spec.none && new RegExp(spec.none, 'i').test(body)) return { ready: true, cards: [] };
      const want = (spec.advance || []).map(x => x.toLowerCase());
      const btn = want.length && new RegExp(spec.advanceWhen || '.', 'i').test(body) && [...document.querySelectorAll('button, a, input[type=submit], input[type=button], [role=button]')].find(b => b.getBoundingClientRect().width > 1 && !b.closest('#unlist-bar-host') && want.includes((b.innerText || b.value || '').replace(/\s+/g, ' ').trim().toLowerCase()));
      if (btn) { btn.click(); return { ready: false, advanced: true }; }
      return { ready: false };
    }
    const cards = [];
    for (const chunk of body.slice(at + spec.ready.length).split(spec.cardEnd)) {
      const lines = chunk.split('\n').map(l => l.trim()).filter(Boolean); if (!lines.length || !/Age:|Location/i.test(chunk)) continue;
      const c = { name: lines[0], age: '', addresses: [], relatives: [], alternativeNames: [] }; let sec = '';
      for (const l of lines.slice(1)) {
        let m;
        if ((m = /^aka:\s*(.+)/i.exec(l))) c.alternativeNames.push(...m[1].split(',').map(x => x.trim()).filter(Boolean));
        else if ((m = /^Age:\s*(\d{1,3})/i.exec(l))) c.age = m[1];
        else if (/^Location/i.test(l)) sec = 'loc'; else if (/Relatives/i.test(l)) sec = 'rel';
        else if (sec === 'loc' && (m = /^(.+?),\s*([A-Za-z]{2})$/.exec(l))) c.addresses.push({ city: m[1], state: m[2].toUpperCase() });
        else if (sec === 'rel' && l.length < 60) c.relatives.push(l);
      }
      cards.push(c);
    }
    return { ready: true, cards };
  }
  function visibleText(n) { return ((document.body && document.body.innerText) || '').replace(/\s+/g, ' ').trim().slice(0, n || 6000); }
  function hasSel(sel) { try { return !!q(document, sel); } catch (e) { return false; } }
  /** Is the page still working on something ("Searching for…", a progress bar)? */
  function loadingState() {
    const text = (document.body && document.body.innerText) || '';
    return text.length < 3000 && /searching|loading|please wait|scanning|gathering/i.test(text) || !!document.querySelector('progress, [role="progressbar"], .progress-bar, .progress');
  }
  function pageState(accept) {
    const title = document.title || '', body = (document.body && document.body.innerText || '').slice(0, 3000);
    const CH_T = /just a moment|attention required|access denied|pardon our interruption|are you (a )?human|verify you are human|security check/i, CH_S = '#challenge-form, #challenge-running, #cf-challenge-running, #px-captcha', CH_B = /verify(ing)? you are (a )?human|checking your browser|unusual traffic|press (and|&) hold/i;
    let why = ''; const tm = title.match(CH_T), sm = !tm && body.length < 1500 && document.querySelector(CH_S), bm = !tm && !sm && body.length < 1500 && body.match(CH_B);
    if (tm) why = 'title:' + tm[0].toLowerCase(); else if (sm) why = 'selector:' + (sm.id ? '#' + sm.id : sm.tagName.toLowerCase()); else if (bm) why = 'text:' + bm[0].toLowerCase();
    // Cloudflare's "Sorry, you have been blocked" page also has the title "Attention Required!". It is a block (nothing a person can pass), not a human check.
    const cfBlock = /attention required/i.test(title) && /sorry, you have been blocked|you are unable to access|has banned your ip|this website is using a security service to protect itself from online attacks/i.test((document.body && document.body.innerText || '').slice(0, 1500));
    if (cfBlock) why = 'blocked:cloudflare';
    const challenge = !cfBlock && !!(tm || sm || bm);
    const h1 = ((document.querySelector('h1') || {}).textContent || '').replace(/\s+/g, ' ').replace(/\d+/g, '#').trim().slice(0, 60);
    const diag = { titleLen: title.length, textLen: body.length >= 3000 ? ((document.body && document.body.innerText) || '').length : body.length, forms: document.forms.length, inputs: document.querySelectorAll('input, textarea, select').length,
      frame: /challenges\.cloudflare\.com/.test([...document.querySelectorAll('iframe')].map(f => f.src).join(' ')) ? 'cloudflare' : document.querySelector('iframe[src*="recaptcha"]') ? 'recaptcha' : document.querySelector('iframe[src*="hcaptcha"]') ? 'hcaptcha' : 'none', h1 };
    const plain = ((document.body && document.body.innerText) || '').replace(/\s+/g, ' ').trim();
    diag.body = plain.length < 80 ? plain : '';
    diag.snippet = plain.slice(0, 160); // the report scrubs names and places before it is shown
    const wall = visibleWall(); if (!why && wall) why = 'wall:' + wallWhy; if (why) diag.why = why;
    const gtxt = title.replace(/^Unlist:[^–]*–[^–]*–\s*/, '') + ' ' + h1 + ' ' + (plain.length < 1500 ? plain.slice(0, 400) : ''); // a gateway or timeout page: the site is down, not hiding anything
    const gateway = !challenge && (/origin (web )?server timed out|origin timed out|bad gateway|gateway time-?out|upstream (server )?(took too long|timed out|request timeout)|(^|\W)5(02|03|04)\W.{0,30}(bad gateway|service (temporarily )?unavailable|gateway time)|\b52[0-6]\b\W{1,3}(a timeout occurred|connection timed out|web server is|origin|ssl handshake|a timeout)|web server is (down|returning an unknown error)/i.test(gtxt));
    return { cfBlock, gateway, url: location.href, title, diag, paywall: paywallState(), tiny: plain.length < 80 && !document.forms.length, rate: /\/rate.?limit/i.test(location.pathname) || /rate.?limited|rate limit exceeded|too many requests|temporarily blocked/i.test(plain.slice(0, 4000)) || plain.length < 400 && /rate.?limit|slow down|try again later/i.test(plain), notFound: notFoundPage(), wall, loading: loadingState(), challenge, defunct: challenge ? null : defunctState(accept), captcha: captchaState(), blocked: cfBlock || /\b(403 forbidden|error 1020|you have been blocked|access denied)\b/i.test(title + ' ' + body.slice(0, 400)) };
  }

  /* ---------- search engine result pages (for sites Unlist cannot read directly) ---------- */
  // Selectors per engine. NOT verified against the live pages from the build environment – edit this table when an engine changes its markup.
  const SEARCH = {
    bing: { box: '#b_results', row: 'li.b_algo', link: 'h2 a', snippet: '.b_caption p, .b_lineclamp2, .b_lineclamp3, .b_lineclamp4, .b_algoSlug', noneSel: '.b_no', none: /no results found for|there are no results for/i },
    ddg: { box: '#links, .results, .serp__results', row: '.result', link: '.result__a', snippet: '.result__snippet', noneSel: '.no-results', none: /^\s*no results\.?\s*$/im }
  };
  /** Engines wrap result links: Bing as /ck/a?u=a1<base64url>, DuckDuckGo as /l/?uddg=<url>. */
  function unwrapLink(href) {
    try {
      const u = new URL(href, location.href);
      if (u.searchParams.get('uddg')) return u.searchParams.get('uddg');
      if (/(^|\.)bing\.com$/.test(u.hostname) && u.pathname === '/ck/a' && /^a1/.test(u.searchParams.get('u') || '')) return atob(u.searchParams.get('u').slice(2).replace(/-/g, '+').replace(/_/g, '/'));
      return u.href;
    } catch (e) { return null; }
  }
  const regDomain = h => String(h || '').toLowerCase().replace(/^www\./, '').split('.').slice(-2).join('.');
  /** What kind of page did the engine serve? -> {outcome:'results'|'zero-results-page'|'challenge'|'consent-page'|'unreadable', results:[{url,host,title,snippet}], diag}
   *  Keeps results on `domains` only. 'zero-results-page' needs an explicit marker; anything not recognised is 'unreadable', never "no results".
   *  diag holds counts only (no query text, no names). */
  function searchResults(engine, domains) {
    const cfg = SEARCH[engine]; if (!cfg) return { ok: false, outcome: 'unreadable', results: [], diag: {} };
    const body = (document.body && document.body.innerText) || '', url = location.href;
    const rows = [...document.querySelectorAll(cfg.row)].filter(r => r.querySelector(cfg.link)), want = new Set((domains || []).map(regDomain)), results = []; let off = 0, target = 0;
    for (const r of rows) {
      const a = r.querySelector(cfg.link), u = unwrapLink(a.getAttribute('href') || '');
      if (!u || !/^https?:/i.test(u)) continue;
      let host = ''; try { host = new URL(u).hostname; } catch (e) { continue; }
      if (!want.has(regDomain(host))) { off++; continue; }
      target++;
      const sn = r.querySelector(cfg.snippet);
      results.push({ url: u, host: regDomain(host), title: (a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 200), snippet: ((sn && sn.textContent) || '').replace(/\s+/g, ' ').trim().slice(0, 400) });
    }
    const main = document.querySelector(cfg.box), cnt = sel => main ? main.querySelectorAll(sel).length : 0;
    const noneMarker = !!(document.querySelector(cfg.noneSel) || cfg.none.test(body));
    const consent = engine === 'bing' ? /consent|cookiebanner|privacy\.microsoft/i.test(url) || !!document.querySelector('#bnp_container, #bnp_cookie_banner, form[action*="consent"]') || /before you continue|choose your privacy|accept all/i.test(body.slice(0, 1500)) && !rows.length
      : /consent/i.test(url) || !!document.querySelector('form[action*="consent"]');
    const anomaly = engine === 'ddg' ? /anomaly/i.test(url) || !!document.querySelector('.anomaly-modal, form[action*="anomaly"], #challenge-form') || /bots use duckduckgo too|select all squares|confirm this search was made by a human/i.test(body)
      : /captcha|verify you are human|unusual traffic/i.test(body.slice(0, 1500)) && !rows.length || !!document.querySelector('#b_captcha, iframe[src*="captcha"], iframe[src*="challenges.cloudflare.com"]');
    const known = ['#b_results', '.b_algo', '.results', '.result', '#links', '#links_wrapper'].filter(s => document.querySelector(s));
    const diag = { blocks: rows.length, target, off, text: body.length, containers: known.join(',') || 'none', li: cnt('li'), article: cnt('article'), h2: cnt('h2'), noneMarker, pageText: body.length <= 300 ? body.replace(/\s+/g, ' ').trim() : '' };
    let outcome = rows.length ? 'results' : anomaly ? 'challenge' : consent ? 'consent-page' : noneMarker && (!!main || !!document.querySelector(cfg.noneSel)) ? 'zero-results-page' : 'unreadable';
    return { ok: outcome === 'results' || outcome === 'zero-results-page', outcome, noResults: outcome === 'zero-results-page', results: results.slice(0, 30), offDomain: off, diag };
  }

  /* ---------- the Unlist bar: one shared bar per page. WAIT (calm), ACTION (needs you) and DONE (what happened, what to do) ---------- */
  const BAR_CSS = `.b{font:15px/1.45 system-ui,sans-serif;color:#fff;padding:8px 16px;display:flex;gap:10px 14px;align-items:center;flex-wrap:wrap;box-shadow:0 2px 12px rgba(0,0,0,.3);background:#0f5c57}
      .b.guide{background:#3b3a8c}.b.wait{background:#1d4f7a}.b.action{background:#9a3d00;box-shadow:0 2px 14px rgba(154,61,0,.6)}.b.done{background:#374151}.b.stop{background:#7f1d1d}
      b{font-weight:700} input{font:inherit;padding:6px 8px;border-radius:6px;border:0;min-width:240px;flex:1;color:#111}
      button{font:inherit;font-weight:600;font-size:14px;padding:4px 12px;border-radius:6px;border:0;background:#fff;color:#111;cursor:pointer} button.q{background:transparent;color:#fff;border:1px solid #fff8} button[aria-disabled=true]{opacity:.65;cursor:default}
      button:focus-visible,a:focus-visible{outline:3px solid #fde047;outline-offset:2px}
      ol{margin:4px 0 0 18px;padding:0} .col{flex:1 1 320px} .btns{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
      .ic{display:inline-flex;width:22px;height:22px;border-radius:50%;background:#fff;color:#111;align-items:center;justify-content:center;font:700 14px/1 system-ui;margin-right:8px;flex:none;vertical-align:middle}
      .wait .ic{background:none;border:3px solid #fff5;border-top-color:#fff;animation:sp 1s linear infinite} @keyframes sp{to{transform:rotate(360deg)}}
      .fb{flex-basis:100%;display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding-top:4px;border-top:1px solid #fff4} .fb small{flex-basis:100%;opacity:.85}
      .fb input{min-width:200px} .thanks{font-weight:600}`;
  const hostEl = () => {
    let h = document.getElementById('unlist-bar-host');
    if (!h) {
      h = document.createElement('div'); h.id = 'unlist-bar-host';
      h.style.cssText = 'all:initial;position:fixed;z-index:2147483647;left:0;right:0;top:0;';
      h.attachShadow({ mode: 'open' });
      document.documentElement.appendChild(h);
      ['pointerdown', 'keydown', 'wheel', 'scroll'].forEach(ev => addEventListener(ev, () => { h.__touch = Date.now(); }, { capture: true, passive: true }));
    }
    return h;
  };
  const pushDown = h => { try { document.documentElement.style.setProperty('margin-top', Math.ceil(h.getBoundingClientRect().height) + 'px', 'important'); } catch (e) {} };
  const clearBar = h => { if (h.__tm) clearInterval(h.__tm); h.shadowRoot.innerHTML = ''; h.__sig = ''; try { document.documentElement.style.removeProperty('margin-top'); } catch (e) {} };
  /** Custom bar content (a question, the guided steps): takes the bar over until it is released with banner(null). */
  function banner(html) {
    const h = hostEl();
    if (html == null) { h.__lock = false; if (h.__st) { drawBar(h, h.__st, true); return h.shadowRoot; } clearBar(h); return h.shadowRoot; }
    h.__lock = true; h.__sig = ''; if (h.__tm) clearInterval(h.__tm);
    h.shadowRoot.innerHTML = `<style>${BAR_CSS}</style><div class="b" role="status" aria-live="polite">${html}</div>`; pushDown(h);
    return h.shadowRoot;
  }
  const FB = {
    action: [['no-check', 'There is no check on this page']],
    nores: [['listing-here', 'My listing IS on this page']],
    found: [['not-me', 'This is not me']],
    rate: [['no-limit', 'The page is not rate-limiting']],
    paywall: [['no-pay', 'There is no payment wall here']],
    error: [['page-ok', 'The page looks fine to me']],
    wait: [['stuck', 'Nothing is happening']],
    guide: [['guide-wrong', 'This guidance does not fit this page']],
    dry: [['dry-field', 'A field is wrong or missing'], ['dry-record', 'It picked the wrong record'], ['dry-button', 'It would press the wrong button'], ['dry-page', 'The page looks different from what Unlist expected']],
    sent: [['sent-error', 'The site shows an error'], ['sent-nothing', 'The site did not say it was received'], ['sent-wrong', 'The wrong record or details were used']]
  };
  const kindGroup = st => st.kind === 'dry' ? 'dry' : st.kind === 'sent' ? 'sent' : st.mode === 'guide' ? 'guide' : st.mode === 'action' ? 'action' : st.mode === 'wait' ? 'wait' : (st.kind === 'nores' ? 'nores' : st.kind === 'found' ? 'found' : st.kind === 'rate' ? 'rate' : st.kind === 'paywall' ? 'paywall' : 'error');
  const send = m => { try { const r = chrome.runtime.sendMessage(m); if (r && r.catch) r.catch(() => {}); } catch (e) {} };
  /* Outcome choices for a page you work through by hand (the same list is in the app's rows). One tap each. */
  const OUTCOMES = [['site-removed', 'The site says it’s removed'], ['waiting-email', 'Waiting for a confirmation email'], ['not-listed', 'I’m not listed here'], ['not-me', 'This listing isn’t me', 'lid'],
    ['blocked', 'The site wants payment, an ID or an account', null, [['card', 'A payment card'], ['id', 'A photo ID'], ['account', 'Creating an account'], ['phone', 'A phone call']]],
    ['broken', 'The form didn’t work / the page is broken'], ['snooze', 'Remind me later', null, [['1', 'Tomorrow'], ['3', 'In 3 days'], ['7', 'In 1 week']]], ['skip', 'Skip this site']];
  /** What to do on THIS page: a page-specific hint from the data, else the current manual step, else a line by purpose. */
  function pickGuide(st) {
    let s = null; try { s = pageState(); } catch (e) {}
    const url = location.href, body = ((document.body && document.body.innerText) || '').slice(0, 4000);
    for (const g of st.guides || []) {
      if (!g.state && !g.url && !g.text && !g.noResults) continue;
      try {
        if (g.state && !(s && s[g.state])) continue;
        if (g.url && !new RegExp(g.url, 'i').test(url)) continue;
        if (g.text && !new RegExp(g.text, 'i').test(body)) continue;
        if (g.noResults && !noResultsPhrase()) continue;
      } catch (e) { continue; }
      if (g.choose) { // a page opened by hand: pick the option that actually removes a listing (a radio button only – nothing is sent)
        try { const r = chooseOption({ label: g.choose, failSilently: true }); if (r.ok && !r.skipped) return { text: g.sayChosen || g.say, warn: false }; } catch (e) {}
      }
      return { text: g.say, warn: !!g.warn };
    }
    const steps = st.steps || [];
    if (steps.length) { const i = Math.min(Math.max(st.step || 0, 0), steps.length - 1); return { text: `Step ${i + 1} of ${steps.length}: ${steps[i]}`, steps: true, i, n: steps.length }; }
    return { text: st.generic || 'Find your record and use the site’s removal form. Unlist cannot do this site automatically.' };
  }
  function drawBar(h, st, force) {
    const gd = st.mode === 'guide' ? pickGuide(st) : null;
    const mode = st.mode === 'guide' ? 'guide' : st.mode === 'action' ? 'action' : st.mode === 'wait' ? 'wait' : (st.kind === 'paywall' || st.kind === 'rate') ? 'stop' : 'done';
    const btns = st.buttons || [];
    const now = Date.now(), retryOk = !st.retryAt || st.retryAt <= now;
    const sig = JSON.stringify([mode, gd ? gd.text : st.text, st.kind, btns, !!h.__more, h.__sub, (st.also || []).length, st.pid, st.sid, st.lid, st.retryAt && !retryOk, !!h.__fbOpen, !!h.__fbDone]);
    if (!force && sig === h.__sig) return;
    h.__sig = sig; if (h.__tm) clearInterval(h.__tm);
    const icon = mode === 'guide' ? (gd && gd.warn ? '!' : 'i') : mode === 'wait' ? '' : mode === 'action' ? '!' : mode === 'stop' ? '×' : '✓';
    const first = mode === 'guide' ? `Unlist guide · ${st.site || ''}${st.label ? ' · ' + st.label : ''}${gd && gd.steps ? ' · step ' + (gd.i + 1) + ' of ' + gd.n : ''}:` : mode === 'wait' ? 'Unlist is working – nothing for you to do.' : mode === 'action' ? 'Unlist needs you:' : '';
    const body = esc(gd ? gd.text : st.text || '').replace('{s}', '<span class="s"></span>').replace('{n}', '<span class="n"></span>');
    const choices = (FB[kindGroup(st)] || []).concat([['else', 'The page shows something else']]);
    const retryLabel = retryOk ? 'Try again' : 'Try again after ' + new Date(st.retryAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    h.shadowRoot.innerHTML = `<style>${BAR_CSS}</style><div class="b ${mode}" role="status" aria-live="polite"><span class="col"><i class="ic" aria-hidden="true">${icon}</i><b>${esc(first)}</b> ${body}</span>
      <span class="btns">${btns.includes('looks') ? '<button type="button" data-a="verdict" data-v="ok">Looks right</button>' : ''}${btns.includes('looks') && st.pid ? `<button type="button" class="q" data-a="wrong" aria-expanded="${!!h.__fbOpen}">Something is wrong</button>` : ''}${btns.includes('stop') ? '<button type="button" class="q" data-a="stop" title="Skip this site only">Stop</button>' : ''}${btns.includes('skip') ? '<button type="button" data-a="stop" title="Skip this site only">Skip this site</button>' : ''}${btns.includes('nocheck') ? '<button type="button" data-a="nocheck">There is no check here</button>' : ''}${btns.includes('retry') ? `<button type="button" data-a="retry" ${retryOk ? '' : 'aria-disabled="true"'}>${esc(retryLabel)}</button>` : ''}${gd && gd.steps && gd.i > 0 ? '<button type="button" class="q" data-a="prev">Back</button>' : ''}${gd && gd.steps && gd.i < gd.n - 1 ? '<button type="button" data-a="next">Next step</button>' : ''}${btns.includes('done') ? '<button type="button" data-a="out" data-o="sent">I sent the removal request</button><button type="button" class="q" data-a="more" aria-expanded="' + !!h.__more + '">More</button>' : ''}${(st.also || []).map(x => `<button type="button" data-a="also" data-pid="${esc(x.pid)}">Same for ${esc(x.label)}?</button>`).join('')}${btns.includes('close') ? '<button type="button" data-a="close">Close tab</button>' : ''}${btns.includes('back') ? '<button type="button" data-a="back">Back to Unlist</button>' : ''}${st.pid && !btns.includes('looks') ? `<button type="button" class="q" data-a="wrong" aria-expanded="${!!h.__fbOpen}">Wrong?</button>` : ''}</span>
      ${btns.includes('done') && h.__more ? `<div class="fb" role="group" aria-label="What happened on this site?">${OUTCOMES.filter(o => !o[2] || st[o[2]]).map(o => o[3] && h.__sub === o[0] ? `<small>${esc(o[1])}:</small>` + o[3].map(s => `<button type="button" data-a="out" data-o="${o[0]}" data-s="${s[0]}">${esc(s[1])}</button>`).join('') : `<button type="button" data-a="${o[3] ? 'sub' : 'out'}" data-o="${o[0]}">${esc(o[1])}</button>`).join('')}</div>` : ''}
      ${h.__fbOpen && st.pid ? (h.__fbDone ? '<div class="fb"><span class="thanks">Thanks – saved on this computer only. You can see it, and undo it, in Unlist.</span></div>'
        : `<div class="fb" role="group" aria-label="What is wrong?"><input maxlength="200" placeholder="Optional note (no names or addresses)" aria-label="Optional note, no personal details"><small>Tap what fits. Nothing is sent anywhere; the report goes to the developer only if you send it.</small>${choices.map(c => `<button type="button" data-c="${c[0]}">${esc(c[1])}</button>`).join('')}</div>`) : ''}</div>`;
    const r = h.shadowRoot, row = { pid: st.pid, sid: st.sid, lid: st.lid };
    r.firstElementChild.nextElementSibling.addEventListener('click', ev => {
      const b = ev.target.closest('button'); if (!b) return;
      const a = b.dataset.a;
      if (a === 'stop') { h.__skip = true; send(Object.assign({ type: 'unlist-stop' }, row)); }
      else if (a === 'nocheck') { h.__nocheck = true; send(Object.assign({ type: 'unlist-nocheck' }, row)); }
      else if (a === 'close') send(Object.assign({ type: 'unlist-close' }, row));
      else if (a === 'verdict') { send(Object.assign({ type: 'unlist-verdict', v: b.dataset.v, kind: st.kind }, row)); h.__fbOpen = false; }
      else if (a === 'prev' || a === 'next') { const ns = Object.assign({}, st, { step: (st.step || 0) + (a === 'next' ? 1 : -1) }); h.__st = ns; send(Object.assign({ type: 'unlist-step', step: ns.step }, row)); drawBar(h, ns, true); }
      else if (a === 'more') { h.__more = !h.__more; h.__sub = null; drawBar(h, st, true); }
      else if (a === 'sub') { h.__sub = b.dataset.o; drawBar(h, st, true); }
      else if (a === 'out') { send(Object.assign({ type: 'unlist-outcome', choice: b.dataset.o, sub: b.dataset.s || '', lid: st.lid || '', snippet: (document.body ? document.body.innerText : '').replace(/\s+/g, ' ').trim().slice(0, 160), url: location.hostname + location.pathname }, row)); h.__more = false; h.__sub = null; }
      else if (a === 'also') send(Object.assign({ type: 'unlist-outcome', also: true, pid: b.dataset.pid, sid: st.sid, choice: st.lastChoice || 'sent', sub: st.lastSub || '' }));
      else if (a === 'back') send(Object.assign({ type: 'unlist-back' }, row));
      else if (a === 'retry') { if (b.getAttribute('aria-disabled') !== 'true') send(Object.assign({ type: 'unlist-retry' }, row)); }
      else if (a === 'wrong') { h.__fbOpen = !h.__fbOpen; h.__fbDone = false; drawBar(h, st, true); const i = h.shadowRoot.querySelector('.fb input'); if (i) i.focus(); }
      else if (b.dataset.c) {
        const i = r.querySelector('.fb input'), snip = (document.body ? document.body.innerText : '').replace(/\s+/g, ' ').trim().slice(0, 160);
        send(Object.assign({ type: 'unlist-feedback', state: st.kind || st.mode, choice: b.dataset.c, label: b.textContent, note: i ? i.value.slice(0, 200) : '', url: location.hostname + location.pathname, snippet: snip, site: st.site || '' }, row));
        if (b.dataset.c === 'no-check') h.__nocheck = true;
        h.__fbDone = true; drawBar(h, st, true);
      }
    });
    pushDown(h);
    const tick = () => { const s = r.querySelector('.s'), n = r.querySelector('.n'); if (s) s.textContent = Math.max(0, Math.round((Date.now() - (st.since || now)) / 1000)); if (n) n.textContent = Math.max(0, Math.round(((st.until || now) - Date.now()) / 1000)); };
    if (st.text && /\{[sn]\}/.test(st.text)) { tick(); h.__tm = setInterval(tick, 1000); }
    try { // tab title prefix, so the tab can be told apart in the tab strip
      if (!/^Unlist: /.test(document.title)) h.__t0 = document.title;
      document.title = (mode === 'guide' ? 'Unlist: guide – ' : mode === 'wait' ? 'Unlist: waiting – ' : mode === 'action' ? 'Unlist: needs you – ' : 'Unlist: done – ') + (st.site || '') + (h.__t0 ? ' – ' + h.__t0.slice(0, 40) : '');
    } catch (e) {}
  }
  /** Show (or update) the status bar. Idempotent, so it can be re-sent after every navigation without flicker. */
  function bar(st) {
    if (!st) return false;
    const h = hostEl();
    if (st.seq && h.__seq && st.seq < h.__seq) return true; // an older update arrived late
    if (st.seq) h.__seq = st.seq;
    if (!h.__st || h.__st.pid !== st.pid || h.__st.kind !== st.kind) h.__fbOpen = false;
    h.__st = st;
    if (h.__gt) { clearInterval(h.__gt); h.__gt = null; }
    if (st.mode === 'guide') h.__gt = setInterval(() => { if (h.__st && h.__st.mode === 'guide' && !h.__lock) drawBar(h, h.__st); }, 1500); // the page may change under the bar: say what to do on the new one
    if (h.__lock && st.mode !== 'action') return true; // a question to you is on screen
    drawBar(h, st);
    return true;
  }
  // a page that Unlist opens asks the background what is happening in this tab (the bar survives redirects and reloads)
  try { const r = chrome.runtime.sendMessage({ type: 'unlist-status-get' }); if (r && r.then) r.then(a => { const cur = document.getElementById('unlist-bar-host'); if (a && a.st && !(cur && cur.__st)) bar(a.st); }).catch(() => {}); } catch (e) {}
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  /** Ask the person something. Resolves {value} / {skipped:true}. */
  function ask(o) {
    return new Promise(resolve => {
      const r = banner(`<span class="col"><b>Unlist:</b> ${esc(o.text)}</span>${o.input ? `<input placeholder="${esc(o.input)}">` : ''}<button class="ok">${esc(o.ok || 'Continue')}</button>${o.skip ? `<button class="q">${esc(o.skip)}</button>` : ''}`);
      r.querySelector('.ok').onclick = () => { const i = r.querySelector('input'); banner(null); resolve({ value: i ? i.value.trim() : true }); };
      const s = r.querySelector('.q'); if (s) s.onclick = () => { banner(null); resolve({ skipped: true }); };
      if (o.until) { const t = setInterval(() => { if (q(document, o.until)) { clearInterval(t); banner(null); resolve({ value: true, auto: true }); } }, 500); }
    });
  }
  /** One look while Unlist waits for you: is the check solved, did the page turn into something readable, did you press a bar button? */
  function humanProbe(kind) {
    const h = hostEl(), st = pageState();
    const page = st.notFound ? 'notFound' : st.paywall ? 'paywall' : st.rate ? 'rate' : noResultsPhrase() ? 'noresults' : null;
    const out = { solved: kind === 'challenge' ? !st.challenge : !!st.captcha.solved, page, skip: !!h.__skip, nocheck: !!h.__nocheck, touch: h.__touch || 0 };
    h.__skip = false; h.__nocheck = false;
    return out;
  }

  /** Removal on a results page that shows a CAPTCHA next to each result. Unlist outlines the matched record, asks YOU to tick its box, and presses that
   *  row's button afterwards. It never clicks or solves the CAPTCHA. spec = {targets:[{id,name,age}], pid, sid, site, idleMs} */
  async function rowRemove(spec) {
    const h = hostEl(), L = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const BTN = /remove( my)?( info)?|opt.?out|delete/i, WID = 'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], .g-recaptcha, .h-captcha, .cf-turnstile, [data-fakecap], textarea[name="g-recaptcha-response"]';
    const vis = el => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const buttons = () => [...document.querySelectorAll('button, input[type=submit], input[type=button], a[role=button], a.btn')].filter(b => BTN.test((b.textContent || b.value || '').trim()) && vis(b));
    const rowOf = b => { for (let el = b.parentElement; el && el !== document.body; el = el.parentElement) { const n = buttons().filter(x => el.contains(x)).length; if (n > 1) return null; if (el.querySelector(WID)) return el; } return null; };
    const ageOf = txt => { const m = txt.match(/(\d+)\s*years old|deceased at (\d+)/i); return m ? parseInt(m[1] || m[2], 10) : null; };
    const solved = row => [...row.querySelectorAll('textarea[name="g-recaptcha-response"], input[name="h-captcha-response"], textarea[name="h-captcha-response"], input[name="cf-turnstile-response"]')].some(e => (e.value || '').length > 3) || !!row.querySelector('[role="checkbox"][aria-checked="true"], .recaptcha-checkbox-checked, input[type=checkbox][data-fakecap]:checked');
    const say = (text, buttons) => bar({ mode: 'action', kind: 'human', text, buttons: buttons || ['skip', 'back'], site: spec.site, pid: spec.pid, sid: spec.sid });
    const idle = spec.idleMs || 180000; let last = Date.now(); const done = [], skipped = [], confirmed = [];
    const touch = () => { last = Math.max(last, h.__touch || 0); return Date.now() - last > idle; };
    const rows = () => buttons().map(b => ({ b, row: rowOf(b) })).filter(x => x.row);
    for (const tg of spec.targets || []) {
      const cands = rows().filter(x => L(x.row.innerText).includes(L(tg.name)));
      cands.sort((a, b) => { const da = tg.age && ageOf(a.row.innerText) != null ? Math.abs(ageOf(a.row.innerText) - tg.age) : 99, db = tg.age && ageOf(b.row.innerText) != null ? Math.abs(ageOf(b.row.innerText) - tg.age) : 99; return da - db; });
      const hit = cands[0];
      if (spec.dry) { // a test run: mark the record and the button, press nothing (the CAPTCHA tick is for the real run)
        if (!hit) return { done: [], skipped: [], dry: true, notFound: true };
        lastResolved = { el: hit.b }; hit.row.scrollIntoView({ block: 'center' }); hit.row.style.outline = '4px solid #f59e0b'; hit.row.style.outlineOffset = '2px';
        const snap = dryArm(); return Object.assign({ done: [], skipped: [], dry: true, selected: { name: squash(hit.row.querySelector('.nm, h4, h3, b') ? hit.row.querySelector('.nm, h4, h3, b').textContent : '').slice(0, 80), of: cands.length } }, snap);
      }
      if (!hit) { // the record-to-widget mapping cannot be determined: you do it on the row, Unlist only watches for the confirmation
        say('find your record on this page, tick “I’m not a robot” next to it, then press “Remove My Info” on that row yourself. Unlist notices the confirmation and continues by itself.');
        const u0 = location.href;
        while (!h.__skip && !touch() && !/(has been|was) removed|removal (request )?(received|submitted|complete)|opt.?out (request )?(received|submitted)|request (received|submitted)|thank you/i.test(document.body.innerText || '') && location.href === u0) await sleep(700);
        if (h.__skip) { h.__skip = false; skipped.push(tg.id); continue; }
        if (touch()) { skipped.push(tg.id); continue; }
        done.push(tg.id); return { done, skipped, manual: true };
      }
      hit.row.scrollIntoView({ block: 'center' }); const prev = hit.row.style.outline; hit.row.style.outline = '4px solid #f59e0b'; hit.row.style.outlineOffset = '2px';
      say('tick “I’m not a robot” next to the outlined record – Unlist presses “Remove My Info” for you afterwards.');
      let ok = false;
      while (!h.__skip && !touch()) { if (solved(hit.row)) { ok = true; break; } await sleep(500); }
      hit.row.style.outline = prev;
      if (h.__skip) { h.__skip = false; skipped.push(tg.id); continue; }
      if (!ok) { skipped.push(tg.id); continue; }
      bar({ mode: 'wait', kind: 'wait', text: 'Pressing “Remove My Info” for the record you ticked…', buttons: [], site: spec.site, pid: spec.pid, sid: spec.sid });
      const btnEl = hit.b; btnEl.click(); done.push(tg.id);
      let seen = false; for (let k = 0; k < 8 && !seen; k++) { await sleep(500); seen = /removed|requested|submitted|received|done|success/i.test(btnEl.isConnected ? (btnEl.textContent || btnEl.value || '') : 'removed') || /(has been|was) removed|removal (request )?(received|submitted|complete)|opt.?out (request )?(received|submitted)|request (received|submitted)|success/i.test(document.body.innerText || ''); } // the site's own sign that it took the request
      if (seen) confirmed.push(tg.id);
    }
    return { done, skipped, confirmed };
  }

  /* ---------- generic helpers for sites without a recipe ---------- */
  function genericScan(needles, mode) {
    const norm = mode === 'digits' ? s => String(s || '').replace(/\D/g, '') : mode === 'alnum' ? s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '') : letters;
    const body = document.body ? document.body.innerText : '';
    const noResults = /no (results|records|matches|listings)( were)? found|(couldn.t|could not|didn.t|did not|unable to) find|0 (results|records|matches)|no people found/i.test(body.slice(0, 6000));
    const want = needles.map(norm).filter(Boolean), out = [], seen = new Set();
    for (const el of document.querySelectorAll('li, article, tr, .card, .result, [class*="result"], [class*="record"], [class*="person"], [class*="profile"]')) {
      const t = (el.innerText || '').trim();
      if (t.length < 15 || t.length > 900) continue;
      const tl = norm(t);
      if (!want.some(w => tl.includes(w))) continue;
      if ([...el.querySelectorAll('li, article, tr, .card')].some(c => { const ct = norm(c.innerText || ''); return ct.length > 15 && want.some(w => ct.includes(w)); })) continue; // prefer the innermost block
      const key = t.slice(0, 120); if (seen.has(key)) continue; seen.add(key);
      const a = el.matches('a[href]') ? el : el.querySelector('a[href]');
      out.push({ text: t.replace(/\s+/g, ' ').slice(0, 400), url: a ? a.href : location.href });
      if (out.length >= 25) break;
    }
    return { noResults, candidates: out, textLength: body.length };
  }
  const FIELD_HINTS = [
    ['email', /e-?mail/], ['firstName', /first.?name|fname|given/], ['lastName', /last.?name|lname|surname|family/], ['middleName', /middle/],
    ['fullName', /full.?name|your.?name|^name$|\bname\b/], ['phone', /phone|tel|mobile/], ['zip', /zip|postal/], ['city', /city|town/], ['state', /state|province|region/],
    ['street', /street|address.?(line)?.?1|^address$|\baddress\b/], ['profileUrl', /url|link|listing|profile|record/], ['birthMonth', /birth.?month|dob.?m|\bmonth\b/], ['birthDay', /birth.?day|dob.?d|\bday\b/], ['birthYear', /birth.?year|year.?of.?birth|dob.?y|\byear\b/], ['age', /\bage\b/]
  ];
  function autofill(values) {
    let n = 0;
    for (const el of document.querySelectorAll('input, select, textarea')) {
      if (['hidden', 'submit', 'button', 'checkbox', 'radio', 'file', 'password', 'search'].includes(el.type) || el.disabled || el.readOnly || !el.offsetParent || el.value) continue;
      const label = el.labels && el.labels[0] ? el.labels[0].innerText : '';
      const hay = [el.name, el.id, el.placeholder, el.getAttribute('aria-label'), el.autocomplete, label].join(' ').toLowerCase();
      const hit = el.type === 'email' ? 'email' : el.type === 'tel' ? 'phone' : el.type === 'url' ? 'profileUrl' : (FIELD_HINTS.find(([k, re]) => re.test(hay)) || [])[0];
      if (hit && values[hit] && !setValue(el, String(values[hit]))) n++;
    }
    return n;
  }
  /** Step-by-step helper panel for opt-outs Unlist has no recipe for. Resolves when the person says they are done. */
  function assist(o) {
    return new Promise(resolve => {
      const r = banner(`<span class="col"><b>Unlist – ${esc(o.title)}</b><ol>${(o.steps || []).map(s => `<li>${esc(s)}</li>`).join('')}</ol></span>
        <button class="fill">Fill in my details</button><button class="ok">I’ve submitted it</button><button class="q">Not now</button>`);
      r.querySelector('.fill').onclick = e => { const n = autofill(o.values || {}); e.target.textContent = n ? `Filled ${n} field${n > 1 ? 's' : ''}` : 'No matching fields here'; };
      r.querySelector('.ok').onclick = () => { banner(null); resolve({ done: true }); };
      r.querySelector('.q').onclick = () => { banner(null); resolve({ done: false }); };
    });
  }

  /** Wording that usually means "no results". Used only when the recipe's own selectors match nothing, and only ever as "unsure" – never as "clean". Edit here. */
  const NO_RESULTS = [[/no (results|records|matches|listings)( were)? found/i, 'no results found'], [/\b0 (results|records|matches)\b/i, '0 results'], [/we (could not|couldn.t|were unable to) find/i, 'could not find'],
    [/did not (match|return) any/i, 'did not match any'], [/no people found/i, 'no people found']];
  /** Explicit "we found nobody" wording: a page with little content that says it is a clean answer for this spelling. */
  const NO_RESULTS_STRONG = [/we could not find people named/i, /could not find people/i, /couldn.t find anyone/i, /could not find any\b/i, /no people found/i, /run a new search/i];
  const NO_RESULTS_404 = [/page not found|\b404\b/i, 'page not found']; // only for profile-style URLs
  function noResultsPhrase() {
    const text = ((document.body && document.body.innerText) || '').slice(0, 6000);
    if (text.length < 4000 && !/\bresults? for\b.*\b\d+ (people|results|records)\b/i.test(text) && NO_RESULTS_STRONG.some(re => re.test(text))) return 'no people found (explicit)';
    for (const [re, name] of NO_RESULTS) if (re.test(text)) return name;
    if (/\/(profile|person|people|record|p)\//i.test(location.pathname) && NO_RESULTS_404[0].test(text)) return NO_RESULTS_404[1];
    return null;
  }

  /* ---------- radio choices on opt-out pages ("What would you like to do?") ---------- */
  const radioText = r => { const l = (r.id && document.querySelector(`label[for="${CSS.escape(r.id)}"]`)) || r.closest('label') || r.parentElement; return String((l && l.textContent) || r.value || '').replace(/\s+/g, ' ').trim(); };
  const radioShown = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const findRadio = label => [...document.querySelectorAll('input[type=radio]')].find(r => new RegExp(label, 'i').test(radioText(r)) && (radioShown(r) || radioShown(r.closest('label')))); // a radio inside a hidden label is not an option the person could pick
  /** Select the radio whose text matches. Never touches a submit button. */
  function chooseOption(a) {
    const r = findRadio(a.label); if (!r && a.failSilently) return { ok: true, skipped: true }; if (!r) return { ok: false, error: `the option “${a.label}” is not on this page` };
    if (!r.checked) { const l = (r.id && document.querySelector(`label[for="${CSS.escape(r.id)}"]`)) || r.closest('label'); (l || r).click(); if (!r.checked) r.click(); }
    return r.checked ? { ok: true } : { ok: false, error: `the option “${a.label}” could not be selected` };
  }
  /** Is the option present, and is it the one that is selected? (used before anything is typed or submitted) */
  function optionCheck(label) { const r = findRadio(label); return { present: !!r, selected: !!(r && r.checked) }; }
  /** Labels and input names/types of the visible forms, never values: so the next report shows what the page really asks for. */
  function formDiag() {
    const out = [];
    for (const el of document.querySelectorAll('form input, form select, form textarea, form button, input[type=radio]')) {
      if (el.type === 'hidden') continue;
      const l = (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)) || el.closest('label');
      out.push([el.tagName.toLowerCase() + (el.type ? ':' + el.type : ''), el.name || el.id || '', String((l && l.textContent) || el.placeholder || (el.tagName === 'BUTTON' ? el.textContent : '') || '').replace(/\s+/g, ' ').trim().slice(0, 40)].join('|'));
      if (out.length >= 30) break;
    }
    return out;
  }

  /* ---------- entry point ---------- */
  async function run(action, data, opts) {
    opts = opts || {};
    let deadline = Date.now() + (opts.timeoutMs || 20000);
    const src = k => (data || {})[action.dataSource || k] || null;
    const once = () => {
      switch (action.actionType) {
        case 'expectation': return doExpect(action);
        case 'condition': return doExpect(action);
        case 'click': return doClick(action, src('userProfile'), (data || {}).target || null);
        case 'fillForm': return doFill(action, src('extractedProfile'), (data || {}).userProfile);
        case 'extract': { const r = extractProfiles(action); return r.error ? { ok: false, error: r.error } : { ok: true, profiles: r.profiles }; }
        case 'chooseOption': return chooseOption(action);
        case 'scroll': { const el = q(document, action.selector); if (el) el.scrollIntoView(); return { ok: true }; }
        case 'executeScript': {
          const fn = (window.__unlistScripts || {})[action.scriptId];
          if (!fn) return { ok: false, error: 'this step needs a script that is not part of this Unlist build' };
          try { fn(Object.assign({}, src('userProfile'), { listingUrl: (src('target') || {}).profileUrl || '' }), document); return { ok: true }; } catch (e) { return { ok: false, error: 'script failed: ' + e.message }; }
        }
        default: return { ok: false, error: 'unknown step “' + action.actionType + '”' };
      }
    };
    const retryable = action.actionType === 'extract' || ((action.actionType === 'expectation' || action.actionType === 'condition') && (action.expectations || []).some(e => e.type === 'element' || e.type === 'text'));
    const t0 = Date.now(); let res = once();
    // A conditional step ("if the page asks a question, click Yes") is checked once; on a page that is still "searching…" the question
    // arrives later, so keep looking while the page is busy (up to 90 s) and a short grace period when it is not.
    if ((action.actionType === 'expectation' || action.actionType === 'condition') && (action.actions || []).length && (action.expectations || []).length && action.expectations.every(e => e.failSilently) && res.ok && !res.met) {
      let quiet = 0;
      while (!res.met && Date.now() - t0 < 90000) { await sleep(500); res = once(); if (res.met || paywallState()) break; if (loadingState()) quiet = 0; else if ((quiet += 500) >= 2000) break; }
    }
    let strongAt = 0;
    while (!res.ok && retryable && Date.now() < deadline) {
      await sleep(500); res = once();
      if (!res.ok && paywallState()) break; // a payment prompt will not go away: stop waiting
      if (!res.ok && action.actionType === 'extract' && /^results not found/.test(res.error || '') && !loadingState() && noResultsPhrase() === 'no people found (explicit)') { if (!strongAt) strongAt = Date.now(); if (Date.now() - strongAt >= 1500) break; } else strongAt = 0; // the site plainly says "we found nobody", and has said so for a moment: no need to wait out the full timeout
      if (!res.ok && loadingState()) deadline = Math.min(t0 + 90000, Math.max(deadline, Date.now() + 20000)); // still "searching…": allow up to 90 s
    }
    if (!res.ok && action.actionType === 'extract' && /^results not found/.test(res.error || '')) {
      const st = pageState(), hint = st.challenge || st.defunct || st.blocked || st.notFound || st.rate || st.paywall ? null : noResultsPhrase(); // a site's own 404 or rate-limit page is never "no results"
      if (hint) return { ok: true, profiles: [], lowConfidence: hint !== 'no people found (explicit)', hint };
    }
    if (!res.ok) res.page = pageState();
    return res;
  }

  window.__unlist = { clickInfo: (a, d) => clickInfo(a, (d || {}).userProfile || null, (d || {}).target || null), dryArm, formSnapshot: () => formSnapshot(lastResolved && lastResolved.el), optionCheck, formDiag, rowRemove, humanProbe, run, pageState, loadingState, paywallState, visibleText, textCards, has: hasSel, defunctState, searchResults, captchaState, ask, assist, autofill, genericScan, bar, banner: t => { banner(t == null ? null : `<span class="col"><b>Unlist:</b> ${esc(t)}</span>`); return true; } };
})();
