/* Unlist – decides whether a scraped broker listing is one of your family members. MIT.
   Deliberately looser on spelling than brokers' own matching (McAllister / Mc Allister / Mcallister, nicknames, maiden names)
   and stricter on evidence: a name alone is only a "possible" match until an age, city, street, phone or relative agrees. */
(function (root) {
  'use strict';
  const V = root.UnlistVariants || (typeof require !== 'undefined' ? require('./variants.js') : null);
  const norm = V.normName;
  const SUFFIX = /^(jr|sr|ii|iii|iv|md|phd|esq)$/;

  function nameScore(person, scrapedName) {
    const tokens = String(scrapedName || '').replace(/[.,]/g, ' ').split(/\s+/).filter(t => t && !SUFFIX.test(t.toLowerCase()));
    if (tokens.length < 2) return { s: 0 };
    let best = { s: 0 };
    const first = tokens[0];
    // the surname may be 1–3 trailing tokens ("Mc Allister", "De La Cruz"); a middle name/initial may sit between
    for (let k = 1; k <= Math.min(3, tokens.length - 1); k++) {
      const last = tokens.slice(tokens.length - k).join(' ');
      for (const v of V.personNameVariants(person)) {
        const vf = v.first.split(' ')[0];
        const ls = V.similarity(last, v.last);
        if (ls < 0.85) continue;
        const a = norm(first), b = norm(vf);
        let fs = a === b ? 1 : (a.length === 1 || b.length === 1) && a[0] === b[0] ? 0.8 : V.similarity(first, vf) >= 0.84 ? 0.85 : 0;
        if (!fs) continue;
        let s = 0.5 * ls + 0.5 * fs;
        if (v.loose) s *= 0.95;
        if (s > best.s) best = { s, variant: v.full, exact: ls === 1 && fs === 1 && !v.loose };
      }
    }
    return best;
  }
  const sameCity = (a, b) => a && b && norm(a.city) && norm(a.city) === norm(b.city) && (!a.state || !b.state || String(a.state).toUpperCase() === String(b.state).toUpperCase());

  /**
   * @param person  {first, middle, last, otherNames, birthYear, phones, addresses:[{street,city,state,zip}]}
   * @param family  all people entered (used to recognise relatives)
   * @param prof    {name, alternativeNames, age, addresses:[{city,state,street?}], phoneNumbers, relatives}
   * @returns {verdict:'match'|'possible'|'no', score:0..100, reasons:[...]}
   */
  function evaluate(person, family, prof) {
    const reasons = [], nameless = !(person.first && person.last); // no name: never reject on name; only a phone match is a 'match'
    let n = { s: 0 }, score = 0, strong = 0;
    if (!nameless) {
      n = nameScore(person, prof.name);
      for (const alt of prof.alternativeNames || []) { const a = nameScore(person, alt); if (a.s > n.s) n = a; }
      if (n.s < 0.8) return { verdict: 'no', score: 0, reasons };
      reasons.push(n.exact ? 'Same name' : `Name matches your spelling “${n.variant}”`);
      score = Math.round(n.s * 40);
    }

    const myAge = person.birthYear ? new Date().getFullYear() - Number(person.birthYear) : null;
    const theirAge = prof.age ? parseInt(prof.age, 10) : null;
    if (myAge && theirAge && prof.deceased) { // "Deceased at 69": the age at death, compared loosely with your age or birth year; a different number never rejects the row
      if (Math.abs(myAge - theirAge) <= 2) { score += 10; reasons.push(`Age at death ${theirAge} is close to yours`); }
      reasons.push('The site marks this record as deceased');
    } else if (myAge && theirAge) {
      const d = Math.abs(myAge - theirAge);
      if (d <= 1) { score += 20; strong++; reasons.push(`Age ${theirAge} matches`); }
      else if (d > 3) return { verdict: 'no', score: 0, reasons: [`Different age (${theirAge})`] };
    }
    if (prof.deceased && !theirAge) reasons.push('The site marks this record as deceased');
    const mine = person.addresses || [], theirs = prof.addresses || [];
    const cityHit = theirs.find(t => mine.some(m => sameCity(m, t)));
    if (cityHit) { score += 20; strong++; reasons.push(`Lived in ${cityHit.city}${cityHit.state ? ', ' + cityHit.state : ''}`); }
    else if (theirs.some(t => mine.some(m => m.state && t.state && m.state.toUpperCase() === String(t.state).toUpperCase()))) { score += 6; reasons.push('Same state'); }
    const streetHit = theirs.find(t => t.street && mine.some(m => m.street && V.normAddress(t.street).includes(V.normAddress(m.street).split(' ').slice(0, 3).join(' '))));
    if (streetHit) { score += 15; strong++; reasons.push('Street address matches'); }

    const myPhones = (person.phones || []).map(V.phoneDigits).filter(d => d.length === 10);
    const phoneHit = (prof.phoneNumbers || []).some(ph => myPhones.includes(V.phoneDigits(ph)));
    if (phoneHit) { score += 20; strong++; reasons.push('Phone number matches'); }

    const others = (family || []).filter(f => f.id !== person.id);
    const rel = (prof.relatives || []).find(r => others.some(f => nameScore(f, r).s >= 0.9));
    if (rel) { score += 20; strong++; reasons.push(`Lists your family member ${rel} as a relative`); }

    if (nameless) {
      if (!phoneHit && !streetHit && !cityHit) return { verdict: 'no', score: 0, reasons };
      return { verdict: phoneHit ? 'match' : 'possible', score: Math.min(100, score + (phoneHit ? 40 : 0)), reasons };
    }
    return { verdict: strong ? 'match' : 'possible', score: Math.min(100, score), reasons };
  }

  /* ---------- tidying a site's list of listings (pure functions, unit-tested in test/unit.mjs) ---------- */
  const ID_RANK = { identifier: 2, profileUrl: 1, 'name-age': 0 };
  const sig = l => [norm(l.name), l.age || '', (l.addresses || []).map(a => norm(a.city) + '|' + String(a.state || '').toUpperCase()).sort().join(';'), (l.addresses || []).map(a => norm(a.street || '')).filter(Boolean).sort().join(';')].join('#');
  /** One site often returns the same record for several name-spelling / city queries under different ids. Keep one (best id kind, then highest score) and count the rest. */
  function dedupeListings(list) {
    const groups = new Map(), out = [];
    for (const l of list) {
      if (l.generic) { out.push(l); continue; } // text hits carry no structure to compare
      const k = sig(l), g = groups.get(k);
      if (!g) { groups.set(k, l); out.push(l); l.dupes = l.dupes || 0; continue; }
      const better = (ID_RANK[l.idKind] || 0) > (ID_RANK[g.idKind] || 0) || ((ID_RANK[l.idKind] || 0) === (ID_RANK[g.idKind] || 0) && l.score > g.score);
      const keep = better ? l : g, drop = better ? g : l;
      keep.dupes = (g.dupes || 0) + (l === keep ? 0 : (l.dupes || 0)) + 1;
      ['confirmed', 'dismissed', 'requestedAt', 'awaitingEmail'].forEach(f => { if (drop[f] && !keep[f]) keep[f] = drop[f]; });
      if (better) { out[out.indexOf(g)] = l; groups.set(k, l); }
    }
    return out;
  }
  /** Evidence that points at one person: street, phone, relative, or city together with age. Age alone, state, city alone and name do not. */
  function isStrong(l) {
    const r = (l.reasons || []).join(' | '), city = /Lived in/.test(r), age = /(^| \| )Age /.test(r);
    return /Street|Phone|relative|zip/i.test(r) || (city && age);
  }
  /** A lone weak match stays a match only with a city, or with age + state and the exact name. */
  function strongEnough(l) {
    const r = (l.reasons || []).join(' | ');
    return /Lived in/.test(r) || (/(^| \| )Age /.test(r) && /Same state/.test(r) && /Same name/.test(r));
  }
  /** Per site, after de-duplication: weak 'match'es are not proof when others are better, or when several share the same weak evidence.
   *  (a) a strong match exists -> every weak match becomes 'possible'; (b) no strong match and 2+ weak -> all 'possible'; (c) a single weak match stays. */
  function demoteWeak(list) {
    const m = list.filter(l => l.verdict === 'match' && !l.confirmed && !l.generic), strong = m.filter(isStrong), weak = m.filter(l => !isStrong(l));
    if (weak.length && (strong.length || weak.length >= 2)) weak.forEach(l => { l.verdict = 'possible'; l.demoted = true; });
    else if (weak.length === 1 && !strongEnough(weak[0])) { weak[0].verdict = 'possible'; weak[0].demoted = true; }
    return list;
  }
  /** Keep at most `max` name-only possibles and remember how many more there were. */
  function capNameOnly(list, max) {
    const nameOnly = l => l.verdict === 'possible' && !l.confirmed && (l.reasons || []).every(r => /^(Name|Same name)/.test(r)), keep = [];
    let n = 0, last = null;
    for (const l of list) { if (nameOnly(l)) { if (n++ < max) { keep.push(l); last = l; } } else keep.push(l); }
    if (last && n > max) last.moreSame = n - max;
    return keep;
  }
  const api = { evaluate, nameScore, dedupeListings, demoteWeak, demoteCityOnly: demoteWeak, isStrong, capNameOnly };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.UnlistMatch = api;
})(typeof window !== 'undefined' ? window : globalThis);
