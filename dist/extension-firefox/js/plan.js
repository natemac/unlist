/* Unlist – family safety plan: the steps beyond broker opt-outs, in the order that protects a home address most.
   The content lives in data/plan.json so it can be updated without touching code. */
(function () {
  'use strict';
  const A = window.UnlistApp, h = A.h;
  const plan = () => A.data().plan || { groups: [], items: [] };
  const st = () => (A.state.plan = A.state.plan || {});
  const open = new Set();
  const year = new Date().getFullYear();
  const applies = i => {
    const people = A.state.people;
    if (i.only === 'CA') return people.some(p => (p.addresses || []).some(a => String(a.state || '').toUpperCase() === 'CA'));
    if (i.only === 'kids') return people.some(p => p.birthYear && year - p.birthYear < 18);
    return true;
  };
  const ONLY = { CA: 'California only', kids: 'Families with children' };
  function progress() {
    const items = plan().items.filter(i => st()[i.id] !== 'na' && (applies(i) || st()[i.id] === 'done'));
    return { done: items.filter(i => st()[i.id] === 'done').length, total: items.length, next: items.find(i => !st()[i.id] && i.group !== 'urgent') };
  }
  function itemHtml(i) {
    const v = st()[i.id], isOpen = open.has(i.id), fits = applies(i), person = A.state.people[0];
    const srcBtns = (i.sources || []).map(id => { const s = A.src(id); if (!s) return '';
      if (person) return `<button class="btn sm" data-act="open-src" data-pid="${(A.ui.person && A.person(A.ui.person) ? A.ui.person : person.id)}" data-sid="${s.id}">${h(s.name)} – steps</button>`;
      const u = s.optOutUrl || s.searchUrl; return u && !/\{\w+\}/.test(u) ? `<a class="btn sm" href="${h(u)}" target="_blank" rel="noopener noreferrer">${h(s.name)} ↗</a>` : ''; }).join('');
    const links = (i.links || []).map(l => `<a class="btn sm" href="${h(l.url)}" target="_blank" rel="noopener noreferrer">${h(l.label)} ↗</a>`).join('');
    const go = i.view ? `<button class="btn sm primary" data-act="plan-go" data-v="${h(i.view)}" data-cat="${h(i.viewCat || '')}">${h(i.viewLabel || 'Open')} →</button>` : '';
    return `<div class="src plan ${isOpen ? 'open' : ''} ${v ? 'planned' : ''}"><button class="srchead" data-act="plan-open" data-id="${h(i.id)}" aria-expanded="${isOpen}">
        <span class="check ${v === 'done' ? 'on' : ''}" aria-hidden="true">${v === 'done' ? '✓' : v === 'na' ? '–' : ''}</span>
        <span class="nm"><b>${h(i.title)}</b> <small>${h(i.time || '')}</small></span>
        ${i.only ? `<span class="tag ${fits ? 'tag-auto' : ''}">${h(ONLY[i.only] || i.only)}</span>` : ''}<span class="chev" aria-hidden="true">▾</span></button>
      ${isOpen ? `<div class="srcbody"><p>${h(i.why)}</p><ol class="steps">${i.steps.map(s => `<li>${h(s)}</li>`).join('')}</ol>
        <div class="row">${go}${srcBtns}${links}</div>
        <div class="row"><button class="btn sm good ${v === 'done' ? 'sel' : ''}" data-act="plan-set" data-id="${h(i.id)}" data-v="done">${v === 'done' ? '✓ Done' : 'Mark as done'}</button>
          <button class="btn sm ${v === 'na' ? 'sel' : ''}" data-act="plan-set" data-id="${h(i.id)}" data-v="na">Doesn’t apply to us</button></div></div>` : ''}</div>`;
  }
  function view() {
    const P = plan(), pr = progress();
    return `<h1>Safety plan <small>${pr.done} of ${pr.total} done</small></h1>
      <section class="card"><p class="lead">Removing listings is half the job. This is the full list, in the order that does most to keep a home address private. It is the same for every family member, so tick each step once for the household.</p>
        <div class="progress" aria-label="Progress"><div style="width:${pr.total ? 100 * pr.done / pr.total : 0}%"></div></div></section>
      ${P.groups.map(g => { const items = P.items.filter(i => i.group === g.id); return items.length ? `<h3 class="cathead">${h(g.title)} <small>${h(g.hint || '')}</small></h3><div class="card nopad">${items.map(itemHtml).join('')}</div>` : ''; }).join('')}
      <p class="hint">This list is general information, not legal advice. Programmes and eligibility differ by state. Plan dated ${h(P.version || '')}.</p>`;
  }
  /** Small card for the dashboard. */
  function cardHtml() {
    const pr = progress(); if (!pr.total) return '';
    return `<section class="card"><div class="row between"><h2>Family safety plan <span class="count">${pr.done}/${pr.total}</span></h2><button class="btn" data-act="nav" data-v="plan">Open the plan →</button></div>
      <p class="hint">${pr.next ? 'Next: ' + h(pr.next.title) + '.' : 'Every step is done. Scan again each quarter.'}</p></section>`;
  }
  function onAction(d) {
    switch (d.act) {
      case 'plan-open': open.has(d.id) ? open.delete(d.id) : open.add(d.id); A.render(true); return true;
      case 'plan-set': { const s = st(); if (s[d.id] === d.v) delete s[d.id]; else { s[d.id] = d.v; if (d.v === 'done') open.delete(d.id); } A.save(); A.render(true); return true; }
      case 'plan-go': if (d.cat) { A.ui.filter = { cat: d.cat, status: 'all', q: '' }; } A.nav(d.v); return true;
    }
    return false;
  }
  window.UnlistPlan = { view, cardHtml, onAction, progress };
})();
