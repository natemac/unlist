/* Unlist – shared helpers for broker "recipes" (URL templating, US states). Runs in the app page and inside broker pages.
   The recipe format is compatible with DuckDuckGo's open-source broker definitions (Apache-2.0); this implementation is Unlist's own. MIT. */
(function (root) {
  'use strict';
  const STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };
  const NAME_TO_ABBR = Object.fromEntries(Object.entries(STATES).map(([a, n]) => [n.toLowerCase(), a]));
  function normalizeState(token) {
    const t = String(token || '').trim().replace(/\.$/, '');
    if (!t) return null;
    if (STATES[t.toUpperCase()]) return t.toUpperCase();
    return NAME_TO_ABBR[t.toLowerCase()] || null;
  }
  const capWords = s => String(s).split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

  const BASE = { firstName: capWords, lastName: capWords, city: capWords, state: v => v.toLowerCase(), age: v => String(v) };
  const OPT = {
    hyphenated: v => v.split(' ').join('-'),
    capitalize: capWords,
    downcase: v => v.toLowerCase(),
    upcase: v => v.toUpperCase(),
    snakecase: v => v.split(' ').join('_'),
    stateFull: v => STATES[String(v).toUpperCase()] || v,
    defaultIfEmpty: (v, arg) => v || arg || '',
    replaceWhitespace: (v, arg) => v.split(' ').join(arg == null ? ' ' : arg),
    ageRange: (v, arg, action) => {
      const n = Number(v);
      const hit = (action.ageRange || []).find(r => { const [lo, hi] = r.split('-'); return n >= Number(lo) && n <= Number(hi); });
      return hit || v;
    }
  };
  /** Replace ${key|transform|transform:arg} using data. */
  function template(input, action, data) {
    return String(input).replace(/\$%7B(.+?)%7D|\$\{(.+?)\}/g, (_, enc, plain) => {
      const [key, ...transforms] = (enc || plain).split(/\||%7C/);
      let out = String((data && data[key]) || '');
      if (BASE[key]) out = BASE[key](out);
      for (const t of transforms) { const [name, arg] = t.split(':'); if (OPT[name]) out = OPT[name](out, arg, action || {}); }
      return out;
    });
  }
  /** Which data keys does a templated string need? */
  function templateKeys(input) {
    const keys = [];
    String(input).replace(/\$%7B(.+?)%7D|\$\{(.+?)\}/g, (_, enc, plain) => { const parts = (enc || plain).split(/\||%7C/); if (!parts.some(p => p.startsWith('defaultIfEmpty'))) keys.push(parts[0]); return ''; });
    return keys;
  }
  function buildUrl(action, data) {
    const url = new URL(action.url);
    const params = [...url.searchParams].map(([k, v]) => [k, template(v, action, data)]);
    url.search = new URLSearchParams(params).toString();
    url.pathname = url.pathname.split('/').filter(Boolean).map(seg => template(seg, action, data)).join('/');
    return url.toString();
  }
  const api = { STATES, normalizeState, capWords, template, templateKeys, buildUrl };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.UnlistPirLib = api;
})(typeof window !== 'undefined' ? window : globalThis);
