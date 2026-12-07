/* Unlist – fuzzy name / phone / address matching. No dependencies. MIT. */
(function (root) {
  'use strict';

  const NICK_GROUPS = [
    'william bill billy will willy liam', 'robert rob bob bobby robbie', 'richard rich rick dick ricky',
    'james jim jimmy jamie', 'john jack johnny jon', 'jonathan jon jonny', 'michael mike mikey mick',
    'joseph joe joey', 'thomas tom tommy', 'charles charlie chuck chas', 'christopher chris kit',
    'daniel dan danny', 'matthew matt', 'anthony tony', 'donald don donnie', 'steven stephen steve',
    'andrew andy drew', 'kenneth ken kenny', 'joshua josh', 'edward ed eddie ted ned', 'ronald ron ronnie',
    'timothy tim timmy', 'jeffrey jeff geoffrey geoff', 'gregory greg', 'nicholas nick nicky',
    'benjamin ben benny', 'samuel sam sammy', 'patrick pat paddy', 'alexander alex xander',
    'nathan nate nathaniel nat', 'zachary zach zack', 'lawrence larry laurence', 'raymond ray',
    'gerald gerry jerry', 'douglas doug', 'peter pete', 'henry hank harry', 'walter walt wally',
    'frederick fred freddie', 'theodore ted teddy theo', 'philip phillip phil', 'vincent vince vinny',
    'elizabeth liz beth betty eliza lizzie betsy libby', 'margaret maggie meg peggy marge margie',
    'katherine catherine kathryn kate katie kathy cathy kat kay', 'jennifer jen jenny',
    'patricia pat patty trish tricia', 'barbara barb barbie', 'susan sue susie suzanne', 'jessica jess jessie',
    'rebecca becky becca', 'deborah debra deb debbie', 'stephanie steph',
    'christine christina chris chrissy tina kristin', 'kimberly kim', 'cynthia cindy', 'victoria vicky tori',
    'samantha sam sammy', 'alexandra alex lexi sandra', 'abigail abby gail', 'jacqueline jackie', 'pamela pam',
    'dorothy dot dottie', 'judith judy', 'theresa teresa terry tess', 'virginia ginny', 'amanda mandy',
    'melissa mel missy', 'michelle shelly', 'nicole nikki', 'allison alison ally', 'madeline maddie',
    'caroline carolyn carol carrie', 'megan meg', 'emily em emmy', 'francis frances frank fran frankie',
    'joan joanne jo', 'ann anne anna annie', 'mary marie maria', 'sara sarah', 'eric erik', 'brian bryan'
  ].map(g => g.split(' '));

  const STREET_ABBR = {
    street: 'st', avenue: 'ave', boulevard: 'blvd', drive: 'dr', road: 'rd', lane: 'ln', court: 'ct',
    circle: 'cir', place: 'pl', terrace: 'ter', parkway: 'pkwy', highway: 'hwy', trail: 'trl', way: 'way',
    north: 'n', south: 's', east: 'e', west: 'w', northeast: 'ne', northwest: 'nw', southeast: 'se',
    southwest: 'sw', apartment: 'apt', suite: 'ste', unit: 'unit', building: 'bldg', floor: 'fl'
  };
  const STREET_FULL = Object.fromEntries(Object.entries(STREET_ABBR).map(([k, v]) => [v, k]));

  const strip = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
  const cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  const titleCase = s => s.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
  const uniq = arr => { const seen = new Set(); return arr.filter(x => { const k = x.toLowerCase(); if (!x || seen.has(k)) return false; seen.add(k); return true; }); };

  /** Letters only, lowercase, no accents: "Mc Allister", "McAllister", "MCALLISTER" all -> "mcallister" */
  function normName(s) { return strip(s).toLowerCase().replace(/[^a-z]/g, ''); }

  /** Variants of a last name. Returns {strong:[], loose:[]} – loose = different spelling brokers often confuse. */
  function lastNameVariants(last) {
    const base = (last || '').trim().replace(/\s+/g, ' ');
    if (!base) return { strong: [], loose: [] };
    const strong = [base], loose = [];
    const plain = strip(base).replace(/[’`]/g, "'");
    strong.push(plain);

    // Prefix surnames: McAllister / Mc Allister / Mcallister, O'Brien / OBrien / O Brien, DeLuca / De Luca, St. John / Saint John
    let m;
    if ((m = plain.match(/^(Mc)\s*([A-Za-z].{2,})$/i)) || (m = plain.match(/^(Mac)(?:\s+|(?=[A-Z]))(.{3,})$/))) {
      const pre = cap(m[1].toLowerCase()), rest = m[2];
      strong.push(pre + cap(rest), pre + ' ' + cap(rest), pre + rest.toLowerCase());
      const alt = pre === 'Mc' ? 'Mac' : 'Mc';
      loose.push(alt + cap(rest), alt + rest.toLowerCase());
    } else if ((m = plain.match(/^O['\s]?([A-Z].+|(?<=['\s]).+)$/))) {
      const rest = cap(m[1]);
      strong.push("O'" + rest, 'O' + rest, 'O ' + rest, 'O' + rest.toLowerCase());
    } else if ((m = plain.match(/^(St\.?|Saint)\s*([A-Z].+)$/i))) {
      strong.push('St. ' + m[2], 'St ' + m[2], 'Saint ' + m[2], 'St' + m[2]);
    } else if ((m = plain.match(/^(De La|De Los|Van Der|Van De|Von Der|Del|Della|De|Di|Da|Du|La|Le|Van|Von|Fitz|Al|El)(?:[\s-]+|(?=[A-Z]))(.{2,})$/))) {
      const pre = m[1], rest = cap(m[2]);
      strong.push(pre + ' ' + rest, pre.replace(/\s/g, '') + rest, cap((pre.replace(/\s/g, '') + rest).toLowerCase()));
    }

    // Hyphenated / double surnames: Smith-Jones -> Smith Jones, SmithJones, Smith, Jones
    if (/[-]/.test(plain)) {
      const parts = plain.split('-').map(x => x.trim()).filter(Boolean);
      strong.push(parts.join(' '), parts.join(''));
      parts.forEach(p => loose.push(p));
      if (parts.length === 2) loose.push(parts[1] + '-' + parts[0]);
    } else if (strong.length <= 2 && /\s/.test(plain)) {
      const parts = plain.split(' ');
      strong.push(parts.join('-'), parts.join(''));
      parts.forEach(p => { if (p.length > 2) loose.push(p); });
    }
    if (/'/.test(plain)) strong.push(plain.replace(/'/g, ''), plain.replace(/'/g, ' '));

    const s = uniq(strong);
    return { strong: s, loose: uniq(loose).filter(x => !s.some(y => y.toLowerCase() === x.toLowerCase())) };
  }

  function firstNameVariants(first) {
    const base = (first || '').trim();
    if (!base) return { strong: [], loose: [] };
    const key = strip(base).toLowerCase();
    const strong = [base, strip(base)], loose = [];
    NICK_GROUPS.forEach(g => { if (g.includes(key)) g.forEach(n => { if (n !== key) loose.push(cap(n)); }); });
    if (/[-\s]/.test(base)) { strong.push(base.replace(/[-\s]+/g, ''), base.replace(/[-\s]+/g, ' ')); loose.push(base.split(/[-\s]+/)[0]); }
    return { strong: uniq(strong), loose: uniq(loose) };
  }

  /** All name combinations for a person: [{first,last,full,loose}] – strongest first. */
  function personNameVariants(p) {
    if (!(p.first && p.last)) return []; // an entry without a name is searched by phone or address
    const out = [], seen = new Set();
    const add = (first, last, loose) => {
      first = (first || '').trim(); last = (last || '').trim();
      if (!first && !last) return;
      const k = (first + '|' + last).toLowerCase();
      if (seen.has(k)) return; seen.add(k);
      out.push({ first, last, full: (first + ' ' + last).trim(), loose: !!loose });
    };
    const pairs = [[p.first, p.last]];
    (p.otherNames || []).forEach(n => {
      const t = n.trim().split(/\s+/);
      if (t.length === 1) pairs.push([p.first, t[0]]);        // just a former last name
      else pairs.push([t[0], t.slice(1).join(' ')]);
    });
    pairs.forEach(([f, l]) => {
      const fv = firstNameVariants(f), lv = lastNameVariants(l);
      fv.strong.forEach(a => lv.strong.forEach(b => add(a, b, false)));
    });
    if (p.middle) {
      const mi = p.middle.trim();
      add(p.first + ' ' + mi.charAt(0).toUpperCase(), p.last, false);
      if (mi.length > 1) { add(p.first + ' ' + mi, p.last, false); add(mi, p.last, true); }
    }
    pairs.forEach(([f, l]) => {
      const fv = firstNameVariants(f), lv = lastNameVariants(l);
      fv.strong.slice(0, 1).forEach(a => lv.loose.forEach(b => add(a, b, true)));
      fv.loose.forEach(a => lv.strong.slice(0, 1).forEach(b => add(a, b, true)));
    });
    return out;
  }

  function phoneDigits(s) { let d = (s || '').replace(/\D/g, ''); if (d.length === 11 && d[0] === '1') d = d.slice(1); return d; }
  function phoneVariants(s) {
    const d = phoneDigits(s);
    if (d.length !== 10) return d ? [s.trim()] : [];
    const a = d.slice(0, 3), b = d.slice(3, 6), c = d.slice(6);
    return [`(${a}) ${b}-${c}`, `${a}-${b}-${c}`, `${a}.${b}.${c}`, d, `+1${d}`, `1-${a}-${b}-${c}`];
  }

  function normAddress(s) {
    return strip(s || '').toLowerCase().replace(/[.,#]/g, ' ').split(/\s+/).filter(Boolean)
      .map(w => STREET_ABBR[w] || w).join(' ');
  }
  function streetVariants(street) {
    const base = (street || '').trim().replace(/\s+/g, ' ');
    if (!base) return [];
    const words = base.replace(/[.,]/g, '').split(' ');
    const abbr = words.map(w => STREET_ABBR[w.toLowerCase()] ? cap(STREET_ABBR[w.toLowerCase()]) : w).join(' ');
    const full = words.map(w => STREET_FULL[w.toLowerCase()] && w.length <= 4 && !/^\d/.test(w) ? cap(STREET_FULL[w.toLowerCase()]) : w).join(' ');
    return uniq([base, abbr, full, abbr.replace(/\b(Apt|Unit|Ste)\s+/i, '#')]);
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length; if (!b.length) return a.length;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++)
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  }
  /** 0..1 similarity between two names, ignoring case, spacing, punctuation and accents. */
  function similarity(a, b) {
    const x = normName(a), y = normName(b);
    if (!x || !y) return 0;
    if (x === y) return 1;
    return 1 - levenshtein(x, y) / Math.max(x.length, y.length);
  }

  /**
   * Does a pasted snippet (a broker listing, a search result…) look like this person?
   * Returns {score 0..100, reasons:[]}
   */
  function matchText(p, text) {
    const reasons = []; let score = 0;
    const raw = text || '', lettersOnly = normName(raw);
    const tokens = strip(raw).toLowerCase().split(/[^a-z']+/).filter(Boolean);
    let best = { s: 0, v: null };
    personNameVariants(p).forEach(v => {
      const n = normName(v.full);
      let s = 0;
      if (n && lettersOnly.includes(n)) s = 1;
      else {
        const fn = normName(v.first), ln = normName(v.last);
        const win = (target) => { // best fuzzy score of target against 1–3 token windows
          let b = 0;
          for (let i = 0; i < tokens.length; i++) for (let w = 1; w <= 3 && i + w <= tokens.length; w++)
            b = Math.max(b, similarity(tokens.slice(i, i + w).join(''), target));
          return b;
        };
        const ls = ln ? win(ln) : 0, fs = fn ? win(fn) : 0;
        s = ln && fn ? (ls >= 0.8 ? 0.55 * ls + 0.45 * fs : 0.4 * ls) : Math.max(ls, fs) * 0.6;
      }
      if (v.loose) s *= 0.92;
      if (s > best.s) best = { s, v };
    });
    if (best.s >= 0.6) { score += Math.round(best.s * 60); reasons.push(`Name ${best.s >= 0.99 ? 'matches' : 'is close to'} “${best.v.full}” (${Math.round(best.s * 100)}%)`); }
    const digits = raw.replace(/\D/g, '');
    (p.phones || []).forEach(ph => { const d = phoneDigits(ph); if (d.length === 10 && digits.includes(d)) { score += 30; reasons.push('Phone number matches ' + phoneVariants(ph)[0]); } });
    const na = normAddress(raw);
    (p.addresses || []).forEach(ad => {
      const st = normAddress(ad.street);
      if (st && na.includes(st)) { score += 30; reasons.push('Street address matches ' + ad.street); }
      else if (ad.city && na.includes(normAddress(ad.city))) { score += 8; reasons.push('City matches ' + ad.city); }
      if (ad.zip && digits.includes(ad.zip.slice(0, 5))) { score += 6; reasons.push('ZIP matches ' + ad.zip); }
    });
    (p.emails || []).forEach(e => { if (e && raw.toLowerCase().includes(e.toLowerCase())) { score += 30; reasons.push('Email matches ' + e); } });
    return { score: Math.min(100, score), reasons };
  }

  const api = { hasName: p => !!(p.first && p.last), normName, lastNameVariants, firstNameVariants, personNameVariants, phoneDigits, phoneVariants, streetVariants, normAddress, similarity, matchText, titleCase };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.UnlistVariants = api;
})(typeof window !== 'undefined' ? window : globalThis);
