#!/usr/bin/env node
// Validates data/sources.json and data/recipes.json, then builds:
//   dist/extension-chrome/   the browser extension (scans and removes automatically)
//   dist/extension-firefox/ and dist/unlist-firefox.zip   the same extension with a Firefox manifest
//   dist/unlist.html  one self-contained web page (guided/manual mode only)
// Data files: data/sources.json (the sites), data/priority.json (which matter most), data/plan.json (safety plan), data/recipes.json (automation).
// Usage: node tools/build.mjs            (no dependencies)
//        node tools/build.mjs --brokers <file>   (use another extended-email list; optional)
//        node tools/build.mjs --test --sources <file> --recipes <file> --out <dir>   (used by the automated tests)
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { deflateSync, deflateRawSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = n => { const i = process.argv.indexOf('--' + n); return i < 0 ? null : process.argv[i + 1]; };
const TEST = process.argv.includes('--test');
const read = f => readFileSync(join(root, f), 'utf8');
const data = JSON.parse(arg('sources') ? readFileSync(arg('sources'), 'utf8') : read('data/sources.json'));
const recipes = JSON.parse(arg('recipes') ? readFileSync(arg('recipes'), 'utf8') : read('data/recipes.json'));
const out = arg('out') || join(root, 'dist');
// Optional: the extended email tier. The build works without it.
let ext6 = null; { const f = arg('brokers') || join(root, 'data/brokers-extended.json'); try { ext6 = JSON.parse(readFileSync(f, 'utf8')); } catch (e) { if (arg('brokers')) { console.error('Cannot read --brokers file: ' + e.message); process.exit(1); } } }
// Shipped with the list of sites so that one file update refreshes all three.
if (!data.priority) data.priority = JSON.parse(read('data/priority.json'));
if (!data.plan) data.plan = JSON.parse(read('data/plan.json'));
if (TEST) for (const i of data.plan.items) i.sources = (i.sources || []).filter(id => data.sources.some(s => s.id === id)); // test fixtures have their own short site list

/* ---------- validate ---------- */
const CATS = ['search-engine', 'people-search', 'background-check', 'phone-lookup', 'address-lookup', 'universal', 'marketing-broker', 'social', 'public-record'];
const errors = [], ids = new Set();
const okUrl = u => /^https:\/\//.test(u) || (TEST && /^http:\/\/(localhost|127\.0\.0\.1)/.test(u));
if (!data.version) errors.push('sources.json: missing top-level "version" (the date you edited the list)');
for (const s of data.sources) {
  const where = `[${s.id || s.name || '?'}]`;
  if (!s.id || !/^[a-z0-9-]+$/.test(s.id)) errors.push(`${where} id must be lowercase letters, digits, hyphens`);
  if (ids.has(s.id)) errors.push(`${where} duplicate id`);
  ids.add(s.id);
  if (!s.name) errors.push(`${where} missing name`);
  if (!CATS.includes(s.category)) errors.push(`${where} category must be one of: ${CATS.join(', ')}`);
  if (!Array.isArray(s.steps) || !s.steps.length) errors.push(`${where} needs at least one step`);
  for (const k of ['searchUrl', 'searchUrlPhone', 'searchUrlAddress', 'optOutUrl', 'sourceUrl']) if (s[k] && !okUrl(s[k])) errors.push(`${where} ${k} must start with https://`);
  if (s.privacyEmail && !/^[^@\s]+@[^@\s]+\.[a-z]+$/i.test(s.privacyEmail)) errors.push(`${where} privacyEmail is not an email address`);
}
for (const s of data.sources) if (s.coveredBy && !ids.has(s.coveredBy)) errors.push(`[${s.id}] coveredBy "${s.coveredBy}" is not a known id`);
for (const [dom, v] of Object.entries(data.priority.sites || {})) if (![1, 2, 3].includes(v.tier)) errors.push(`priority.json: ${dom} tier must be 1, 2 or 3`);
const groups = new Set((data.plan.groups || []).map(g => g.id));
for (const i of data.plan.items || []) {
  if (!i.id || !i.title || !i.why || !Array.isArray(i.steps)) errors.push(`plan.json: item ${i.id || '?'} needs id, title, why and steps`);
  if (!groups.has(i.group)) errors.push(`plan.json: item ${i.id} has unknown group "${i.group}"`);
  for (const sid of i.sources || []) if (!ids.has(sid)) errors.push(`plan.json: item ${i.id} points at unknown source "${sid}"`);
  for (const l of i.links || []) if (!okUrl(l.url)) errors.push(`plan.json: item ${i.id} link must be https`);
}
const KNOWN = ['navigate', 'extract', 'click', 'fillForm', 'expectation', 'condition', 'executeScript', 'scroll', 'getCaptchaInfo', 'solveCaptcha', 'generateEmail', 'getEmailData', 'emailConfirmation'];
const walk = (acts, f) => (acts || []).forEach(a => { f(a); walk(a.actions, f); });
for (const b of recipes.brokers) {
  if (!b.url || !b.name) errors.push('recipes.json: a broker is missing name/url');
  if (!b.steps.some(s => s.stepType === 'scan')) errors.push(`recipe ${b.url}: no scan step`);
  for (const st of b.steps) walk(st.actions, a => {
    if (!KNOWN.includes(a.actionType)) errors.push(`recipe ${b.url}: unknown action "${a.actionType}"`);
    if (a.actionType === 'navigate' && !okUrl(a.url)) errors.push(`recipe ${b.url}: navigate url must be https`);
    if (a.actionType === 'executeScript' && !(recipes.scripts || {})[a.scriptId] && !/^u-/.test(a.scriptId)) errors.push(`recipe ${b.url}: missing script ${a.scriptId}`);
  });
}
if (ext6) {
  const doms = new Set(), mails = new Set(), re = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[A-Za-z]{2,}$/;
  if (!ext6.version || !Array.isArray(ext6.brokers)) errors.push('brokers-extended.json: needs "version" and a "brokers" list');
  for (const b of ext6.brokers || []) {
    if (!b.name || !b.domain || !re.test(b.email || '')) errors.push(`brokers-extended.json: bad entry ${JSON.stringify(b).slice(0, 80)}`);
    else if (doms.has(b.domain) || mails.has(b.email)) errors.push(`brokers-extended.json: duplicate ${b.domain} / ${b.email}`);
    doms.add(b.domain); mails.add(b.email);
  }
}
if (errors.length) { console.error('Problems found:\n - ' + errors.join('\n - ')); process.exit(1); }

/* ---------- generated files ---------- */
const banner = '/* Generated by tools/build.mjs – do not edit. */\n';
const sourcesJs = banner + `window.UNLIST_DATA = ${JSON.stringify(data)};\n`;
let overrides = recipes.overrides || { families: {}, guides: [] }; // fixtures carry their own
if (!recipes.overrides) { try { overrides = JSON.parse(read('data/recipe-overrides.json')); } catch (e) { errors.push('data/recipe-overrides.json: ' + e.message); } }
for (const [fam, o] of Object.entries(overrides.families || {})) if (!recipes.brokers.some(b => b.url === fam)) errors.push(`recipe-overrides.json: family ${fam} is not a recipe`);
const recipesJs = banner + `/* Broker recipes: ${recipes.source ? recipes.source.project + ', ' + recipes.source.license + ', ' + recipes.source.repo + ' @ ' + recipes.source.commit : 'local'} */\n` +
  `window.UNLIST_RECIPES = ${JSON.stringify({ source: recipes.source, brokers: recipes.brokers, overrides })};\n`;
const brokersJs = ext6 ? banner + `/* Extended broker emails: ${ext6.source ? ext6.source.license : ''} – see NOTICE */\nwindow.UNLIST_BROKERS_EXT = ${JSON.stringify({ version: ext6.version, brokers: ext6.brokers.map(b => [b.name, b.domain, b.email]) })};\n` : null;
// Page scripts that some recipes need are compiled in here as ordinary packaged code (nothing is eval'd at run time).
const scriptsJs = banner + '/* Small page helpers taken from the imported broker recipes (Apache-2.0, see NOTICE). */\nwindow.__unlistScripts = {\n' +
  Object.entries(Object.assign({}, recipes.scripts || {}, overrides.scripts || {})).map(([id, code]) => `  ${JSON.stringify(id)}: function (userProfile, root) {\n${code}\n  }`).join(',\n') + '\n};\n';
if (!arg('out')) { writeFileSync(join(root, 'data/sources.js'), sourcesJs); writeFileSync(join(root, 'data/recipes.js'), recipesJs); writeFileSync(join(root, 'ext/recipe-scripts.js'), scriptsJs); if (brokersJs) writeFileSync(join(root, 'data/brokers-extended.js'), brokersJs); }

/* ---------- single-file web build (manual mode) ---------- */
const safe = js => js.replace(/<\/script/gi, '<\\/script');
const inline = f => () => `<script>${safe(read(f))}</script>`;
const html = read('index.html')
  .replace('<link rel="stylesheet" href="css/style.css">', () => `<style>\n${read('css/style.css')}</style>`)
  .replace('<script src="data/sources.js"></script>', () => `<script>${safe(sourcesJs)}</script>`)
  .replace('<script src="data/recipes.js"></script>\n', '')
  .replace('<script src="data/brokers-extended.js"></script>\n', () => brokersJs ? `<script>${safe(brokersJs)}</script>\n` : '')
  .replace(/<script src="(js\/[a-z]+\.js)"><\/script>/g, (m, f) => inline(f)());
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'unlist.html'), html);

/* ---------- extension ---------- */
const ext = join(out, 'extension-chrome');
rmSync(ext, { recursive: true, force: true });
mkdirSync(join(ext, 'data'), { recursive: true }); mkdirSync(join(ext, 'ext'), { recursive: true });
writeFileSync(join(ext, 'index.html'), brokersJs ? read('index.html') : read('index.html').replace('<script src="data/brokers-extended.js"></script>\n', ''));
cpSync(join(root, 'css'), join(ext, 'css'), { recursive: true });
cpSync(join(root, 'js'), join(ext, 'js'), { recursive: true });
writeFileSync(join(ext, 'data/sources.js'), sourcesJs);
writeFileSync(join(ext, 'data/recipes.js'), recipesJs);
if (brokersJs) writeFileSync(join(ext, 'data/brokers-extended.js'), brokersJs);
for (const f of ['pir.js', 'background.js', 'gpc.js']) writeFileSync(join(ext, 'ext', f), read('ext/' + f));
writeFileSync(join(ext, 'ext/recipe-scripts.js'), scriptsJs);
for (const f of ['LICENSE', 'NOTICE']) writeFileSync(join(ext, f), read(f));

// The extension may only touch the broker sites it has instructions for.
const hosts = new Set();
const site = u => { try { const h = new URL(u.replace(/\{\w+\}/g, 'x').replace(/\$\{[^}]+\}/g, 'x')).hostname.split('.'); return h.slice(-2).join('.'); } catch (e) { return null; } };
for (const b of recipes.brokers) { hosts.add(b.url.split('.').slice(-2).join('.')); for (const st of b.steps) walk(st.actions, a => { if (a.url) hosts.add(site(a.url)); }); if (b.optOutUrl) hosts.add(site(b.optOutUrl)); }
const LISTING = ['people-search', 'background-check', 'phone-lookup', 'address-lookup'];
for (const s of data.sources) if (LISTING.includes(s.category)) for (const k of ['searchUrl', 'optOutUrl']) if (s[k]) hosts.add(site(s[k]));
hosts.add('bing.com'); hosts.add('duckduckgo.com'); // the search-engine index check (never Google)
hosts.delete(null); hosts.delete('google.com');
const manifest = JSON.parse(read('ext/manifest.json'));
manifest.host_permissions = [...hosts].sort().map(h => `*://*.${h}/*`);
if (TEST) manifest.host_permissions.push('http://localhost/*', 'http://127.0.0.1/*', '<all_urls>'); // tests cannot answer a permission prompt
writeFileSync(join(ext, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

// Icon: teal rounded square with a white "remove" bar, drawn here so the project has no binary source files.
function png(size) {
  const px = Buffer.alloc(size * (size * 4 + 1)), r = size * 0.22;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = y * (size * 4 + 1) + 1 + x * 4;
    const dx = Math.max(r - x - 0.5, x + 0.5 - (size - r), 0), dy = Math.max(r - y - 0.5, y + 0.5 - (size - r), 0);
    const inside = dx * dx + dy * dy <= r * r;
    const bar = Math.abs(y + 0.5 - size / 2) < size * 0.075 && x > size * 0.24 && x < size * 0.76;
    const c = bar ? [255, 255, 255] : [15, 92, 87];
    px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = inside ? 255 : 0;
  }
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = b => { let c = 0xffffffff; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(px)), chunk('IEND', Buffer.alloc(0))]);
}
writeFileSync(join(ext, 'ext/icon48.png'), png(48)); writeFileSync(join(ext, 'ext/icon128.png'), png(128));

/* ---------- Firefox: same files, different manifest, plus a zip with manifest.json at its root ---------- */
const ffDir = join(out, 'extension-firefox');
rmSync(ffDir, { recursive: true, force: true });
cpSync(ext, ffDir, { recursive: true });
const ff = JSON.parse(JSON.stringify(manifest));
delete ff.minimum_chrome_version;
ff.background = { scripts: ['ext/background.js'] };
ff.browser_specific_settings = { gecko: { id: 'unlist@unlist.local', strict_min_version: '128.0' } };
writeFileSync(join(ffDir, 'manifest.json'), JSON.stringify(ff, null, 2) + '\n');
function zipDir(dir) { // minimal zip writer (deflate), no dependencies
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc32 = b => { let c = 0xffffffff; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath || e.path, e.name).slice(dir.length + 1).split('\\').join('/')).sort();
  const parts = [], central = []; let off = 0;
  for (const name of files) {
    const data = readFileSync(join(dir, name)), comp = deflateRawSync(data, { level: 9 }), nm = Buffer.from(name), crc = crc32(data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8); lh.writeUInt16LE(0, 10); lh.writeUInt16LE(0x21, 12);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nm.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10); ch.writeUInt16LE(0x21, 14);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
    parts.push(lh, nm, comp); central.push(ch, nm); off += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}
writeFileSync(join(out, 'unlist-firefox.zip'), zipDir(ffDir));
try { execFileSync(process.execPath, [join(root, 'tools/check-firefox.mjs'), out], { stdio: 'pipe' }); } catch (e) { console.error(String(e.stderr || e.message)); process.exit(1); } // fails the build on a deny-listed API

const auto = recipes.brokers.filter(b => b.steps.some(s => s.stepType === 'scan')).length;
console.log(`OK: ${data.sources.length} sources (list ${data.version}), ${recipes.brokers.length} automation recipes (${auto} scannable), ${manifest.host_permissions.length} site permissions\n -> ${join(out, 'unlist.html')} (${Math.round(html.length / 1024)} KB)\n -> ${ext}/`);
