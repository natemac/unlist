#!/usr/bin/env node
// Turns a list of data-broker contact emails (built from open community lists) into data/brokers-extended.json.
// Usage: node tools/import-broker-emails.mjs <input.json>
// Keeps only entries whose recorded licence allows redistribution, with a generic/privacy mailbox on a non-personal domain.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const input = process.argv[2];
if (!input) { console.error('Usage: node tools/import-broker-emails.mjs <input.json>'); process.exit(1); }
const list = JSON.parse(readFileSync(input, 'utf8'));
if (!Array.isArray(list)) { console.error('Input must be a JSON array'); process.exit(1); }

const OK_LICENSE = /^(MIT|Apache|CC0|CC-BY|Unlicense|public domain)\b/i; // "public record … via MIT-licensed repo" is deliberately NOT accepted: the registry export's own terms are unclear
const FREEMAIL = /(^|\.)(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|aol|proton|protonmail|pm)\.(com|me)$/i;
const OFFICIAL = /\.(gov|edu|mil)(\.[a-z]{2})?$|(^|\.)(gov|edu|gob|ac)\.[a-z]{2}$/i;
const MAILBOX = /priv|dpo|data|protect|gdpr|ccpa|dsar|rgpd|lopd|datenschutz|dati|donn|optout|opt-out|opt_out|unsub|remove|delet|legal|complian|rights|consumer|support|info|contact|help|care|service|hello|office|mail|admin|secur|abuse|request|compliance|trust|ethic|enquir|inquir/i;
const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
const bare = d => String(d || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');

const known = new Set();
for (const s of JSON.parse(readFileSync(join(root, 'data/sources.json'), 'utf8')).sources) known.add(bare(s.domain));
try { for (const b of JSON.parse(readFileSync(join(root, 'data/recipes.json'), 'utf8')).brokers) known.add(bare(b.url)); } catch (e) {}

const drop = {}, why = (k) => { drop[k] = (drop[k] || 0) + 1; }, licences = {}, brokers = [], doms = new Set(), mails = new Set();
for (const e of list) {
  licences[e.license] = (licences[e.license] || 0) + 1;
  const domain = bare(e.domain), email = String(e.email || '').trim().toLowerCase(), [local, mdom] = email.split('@');
  if (!OK_LICENSE.test(String(e.license || ''))) { why('licence not clearly redistributable'); continue; }
  if (!domain || !EMAIL.test(email)) { why('missing domain or invalid email'); continue; }
  if (FREEMAIL.test(mdom) || FREEMAIL.test(domain)) { why('free-mail address'); continue; }
  if (OFFICIAL.test(domain) || OFFICIAL.test(mdom)) { why('gov/edu domain'); continue; }
  if (!MAILBOX.test(local)) { why('not a privacy or generic mailbox (possibly personal)'); continue; }
  // Unlist is written for US families: skip companies that only operate under another country's domain.
  const cc = d => { const t = d.split('.').pop(); return t.length === 2 && !['us', 'io', 'co', 'ai', 'tv', 'me', 'ly', 'fm'].includes(t); };
  if (cc(domain) || cc(mdom) || /datenschutz/.test(local)) { why('non-US company'); continue; }
  if (known.has(domain)) { why('already in the main site list'); continue; }
  if (doms.has(domain) || mails.has(email)) { why('duplicate domain or email'); continue; }
  doms.add(domain); mails.add(email);
  brokers.push({ name: String(e.name || domain).trim().slice(0, 80), domain, email, source: String(e.source || '').split(' ')[0].slice(0, 60) });
}
brokers.sort((a, b) => a.name.localeCompare(b.name, 'en') || a.domain.localeCompare(b.domain));
const imported = new Date().toISOString().slice(0, 10);
const out = { version: imported, about: 'Contact addresses of data brokers that do not publish listings. From open community lists; untested, many will bounce. Used only for the optional "extended" email tier, which sends name and email address only.',
  source: { name: 'delistd (MIT), Datenanfragen.de (CC0-1.0), opt-out-manual-2026 (Unlicense), as compiled by Unlist', license: 'MIT, CC0-1.0, Unlicense (see NOTICE)', url: 'https://github.com/drumandbytes/delistd', imported }, brokers };
writeFileSync(join(root, 'data/brokers-extended.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`Read ${list.length}; kept ${brokers.length}; dropped ${list.length - brokers.length}`);
console.log('Licences in input:', licences); console.log('Dropped by reason:', drop);
