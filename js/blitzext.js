/* Unlist – optional "extended" tier of the Email blitz: data brokers that publish no listings, reached by BCC batches. MIT.
   The list (data/brokers-extended.json) comes from open community lists and is untested. Messages carry ONLY a name and an email address. */
(function () {
  'use strict';
  const A = window.UnlistApp, h = A.h;
  const S = { open: false, ack: false, sel: new Set() };
  const MAX_URL = 1900, MAX_BATCH = 25;
  /** Companies the main list or the recipes already cover (same registrable domain, parent or mirror) are not offered again here. */
  let known = null;
  const knownDomains = () => known || (known = (() => {
    const set = new Set(), add = d => { if (d) set.add(A.regDom(String(d).replace(/^https?:\/\//, '').replace(/\/.*$/, ''))); };
    A.sources().forEach(s => add(s.domain));
    ((window.UNLIST_RECIPES && window.UNLIST_RECIPES.brokers) || []).forEach(b => { add(b.url); add(b.parent); add(b.optOutUrl); (b.mirrorSites || []).forEach(m => add(m.url || m)); });
    return set;
  })());
  let cache = null;
  const list = () => cache || (cache = ((window.UNLIST_BROKERS_EXT && window.UNLIST_BROKERS_EXT.brokers) || []).filter(b => !knownDomains().has(A.regDom(b[1]))));
  const version = () => (window.UNLIST_BROKERS_EXT && window.UNLIST_BROKERS_EXT.version) || '0';
  const done = () => (A.state.blitzExt = A.state.blitzExt || {});
  const dkey = (p, i) => p.id + ':' + i + ':' + version();

  /** Generic request. Deliberately uses only the full name and one email address – never street, phone or birth year. */
  function message(p) {
    const name = A.fullName(p), email = (p.emails || [])[0] || '';
    const subject = `Data deletion and opt-out request – ${name}`;
    const body = ['To the Privacy Team,', '',
      'I am exercising my right to delete and to opt out of the sale or sharing of my personal information under the California Consumer Privacy Act as amended by the CPRA, comparable U.S. state privacy laws and, where it applies, the GDPR.', '',
      'Please:', '1. Delete all personal information you hold about me, and tell any service providers or third parties you shared it with to do the same.',
      '2. Stop selling or sharing my personal information.', '3. Confirm by reply when this is done (or tell me if you hold nothing about me).', '',
      'To find my records I am giving only my name and email address:', 'Name: ' + name, 'Email: ' + email, '',
      'Please do not use the details in this email for anything other than handling this request.', '', 'Thank you,', name].join('\n');
    return { subject, body, email };
  }
  const mailto = (m, addrs) => `mailto:${encodeURIComponent(m.email).replace(/%40/g, '@')}?bcc=${encodeURIComponent(addrs.join(','))}&subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.body)}`;
  /** Fixed-size batches of at most 25, shrunk until even the longest addresses keep the link under ~1,900 characters. */
  function batches(m) {
    const all = list().map(b => b[2]), longest = all.slice().sort((a, b) => b.length - a.length);
    let n = MAX_BATCH;
    while (n > 1 && mailto(m, longest.slice(0, n)).length > MAX_URL) n--;
    const out = []; for (let i = 0; i < all.length; i += n) out.push(all.slice(i, i + n));
    return out;
  }
  function html() {
    const total = list().length; if (!total) return '';
    const head = `<button class="btn" data-act="bx-toggle" aria-expanded="${S.open}">${S.open ? '▾' : '▸'} Extended list – ${total} more data brokers (optional)</button>`;
    if (!S.open) return `<section class="card">${head}</section>`;
    const p = A.curPerson();
    let o = `<section class="card">${head}
      <p>These companies do not publish listings, so Unlist cannot check whether they hold anything about you. The addresses come from an open community list. They are untested and many will bounce or never be read.</p>
      <p><b>Think before you send.</b> Emailing a broker that has never heard of you gives it your name and email address. These requests therefore contain <b>only your name and email address</b> – never a street address, phone number or birth year – and each one is a short, generic deletion and opt-out request.</p>
      <label class="inline"><input type="checkbox" data-change="bx-ack" ${S.ack ? 'checked' : ''}> I understand</label>`;
    if (S.ack) {
      if (!p) o += A.needPerson();
      else if (!A.hasName(p)) o += `<p class="callout warnbox">${h(A.label(p))} has no name, so there is nothing to put in these requests. Add the name shown on a listing (Family tab) to use this list.</p>`;
      else if (!(p.emails || []).length) o += `<p class="callout warnbox">Add an email address for ${h(A.short(p))} (Family tab). The request is sent from, and answered at, that address.</p>`;
      else {
        const m = message(p), bs = batches(m), nDone = bs.filter((b, i) => done()[dkey(p, i)]).length, sk = i => 'x|' + dkey(p, i), nSel = bs.filter((b, i) => S.sel.has(dkey(p, i))).length;
        o += `<p class="hint"><b>${nDone} of ${bs.length} batches done</b> for ${h(A.short(p))}. Each opens one email to yourself with up to ${bs[0].length} brokers in BCC. Send a few batches a day; mail providers limit bulk sending (Gmail: about 500 recipients a day). If your mail app ignores the BCC field, use “Copy addresses” and “Copy message” instead.</p>
          <div class="row"><button class="btn sm" data-act="bx-sel-all">Select all</button><button class="btn sm" data-act="bx-sel-none">Select none</button><span class="hint">${nSel} selected</span>
            <button class="btn primary" data-act="bx-open-sel" ${nSel ? '' : 'disabled'}>Open ${nSel} selected in email app</button></div>
          <div class="card nopad">${bs.map((b, i) => `<div class="blitz ${done()[dkey(p, i)] ? 'sent' : ''}"><input type="checkbox" data-change="bx-sel" data-i="${i}" ${S.sel.has(dkey(p, i)) ? 'checked' : ''} aria-label="Select batch ${i + 1}"> <span class="nm"><b>Batch ${i + 1} of ${bs.length}</b> – ${b.length} brokers${A.opened()[sk(i)] && !done()[dkey(p, i)] ? ' <span class="pill st-req">opened – press send in your mail app</span>' : ''}</span>
            <a class="btn sm primary" data-bx-open="${i}" href="${h(mailto(m, b))}">Open email</a><button class="btn sm" data-act="copy" data-text="${h(b.join(', '))}">Copy addresses</button><button class="btn sm" data-act="copy" data-text="${h(m.body)}">Copy message</button>
            <label class="inline"><input type="checkbox" data-change="bx-done" data-pid="${p.id}" data-i="${i}" ${done()[dkey(p, i)] ? 'checked' : ''}> done</label></div>`).join('')}</div>`;
      }
    }
    return o + '</section>';
  }
  function onAction(d) {
    if (d.act === 'bx-toggle') { S.open = !S.open; A.render(true); return true; }
    const p = A.curPerson();
    if (d.act === 'bx-sel-all' && p) { S.sel.clear(); batches(message(p)).forEach((b, i) => { if (!done()[dkey(p, i)] && !A.opened()['x|' + dkey(p, i)]) S.sel.add(dkey(p, i)); }); A.render(true); return true; }
    if (d.act === 'bx-sel-none') { S.sel.clear(); A.render(true); return true; }
    if (d.act === 'bx-open-sel' && p) { const m = message(p), items = batches(m).map((b, i) => ({ key: 'x|' + dkey(p, i), url: mailto(m, b), sel: S.sel.has(dkey(p, i)) })).filter(x => x.sel); S.sel.clear(); A.openSeries(items); return true; }
    return false;
  }
  function onChange(d, el) {
    if (d.change === 'bx-ack') { S.ack = el.checked; A.render(true); return true; }
    if (d.change === 'bx-sel') { const k = dkey(A.curPerson(), +d.i); if (el.checked) S.sel.add(k); else S.sel.delete(k); A.render(true); return true; }
    if (d.change === 'bx-done') { const p = A.person(d.pid), k = dkey(p, d.i); if (el.checked) done()[k] = Date.now(); else delete done()[k]; delete A.opened()['x|' + k]; A.save(); A.render(true); return true; }
    return false;
  }
  window.UnlistBlitzExt = { html, onAction, onChange, message, batches };
})();
