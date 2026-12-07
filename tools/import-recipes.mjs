#!/usr/bin/env node
// Imports broker "recipes" (how to search a site and how to submit its opt-out) from DuckDuckGo's open-source
// Personal Information Removal definitions (Apache-2.0) into data/recipes.json.
//
//   git clone --depth 1 --filter=blob:none --sparse https://github.com/duckduckgo/apple-browsers.git
//   cd apple-browsers && git sparse-checkout set SharedPackages/DataBrokerProtectionCore/Sources/DataBrokerProtectionCore/BundleResources/JSON
//   node tools/import-recipes.mjs <that JSON folder> <commit id>
//
// Only data is imported. Unlist runs it with its own engine (ext/pir.js). Small page scripts found in recipes are
// stored as text, screened here, and compiled into the extension at build time (never fetched or eval'd at run time).
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [dir, commit = 'unknown'] = process.argv.slice(2);
if (!dir) { console.error('usage: node tools/import-recipes.mjs <JSON folder> [commit]'); process.exit(1); }
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FORBIDDEN = /\b(fetch|XMLHttpRequest|WebSocket|sendBeacon|eval|Function|import|cookie|localStorage|sessionStorage|indexedDB|chrome|browser|postMessage|window\.open|location\s*=|location\.(href|assign|replace))\b/;

const scripts = {}, brokers = [], skipped = [];
let n = 0;
const strip = (actions, broker) => (actions || []).map(a => {
  const { _comment, ...rest } = a;
  if (rest.actionType === 'executeScript') {
    if (FORBIDDEN.test(rest.script)) throw new Error(`${broker}: script uses a forbidden API`);
    const id = 's' + (++n); scripts[id] = rest.script; delete rest.script; rest.scriptId = id;
  }
  if (rest.actions) rest.actions = strip(rest.actions, broker);
  return rest;
});
for (const f of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
  const b = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  if (b.removedAt || /fake/.test(b.url)) { skipped.push(b.url); continue; }
  try {
    brokers.push({
      name: b.name, url: b.url, version: b.version, parent: b.parent || null, optOutUrl: b.optOutUrl || null,
      mirrorSites: (b.mirrorSites || []).filter(m => !m.removedAt).map(m => ({ name: m.name, url: m.url })),
      steps: b.steps.map(s => ({ stepType: s.stepType, optOutType: s.optOutType, actions: strip(s.actions, b.url) })),
      confirmOptOutScanHours: b.schedulingConfig && b.schedulingConfig.confirmOptOutScan
    });
  } catch (e) { console.warn('skipped', e.message); skipped.push(b.url); }
}
const out = {
  source: { project: 'DuckDuckGo Personal Information Removal broker definitions', repo: 'https://github.com/duckduckgo/apple-browsers', commit, license: 'Apache-2.0', imported: new Date().toISOString().slice(0, 10) },
  scripts, brokers
};
writeFileSync(join(root, 'data/recipes.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`imported ${brokers.length} brokers, ${Object.keys(scripts).length} page scripts; skipped ${skipped.length} retired/test entries`);
