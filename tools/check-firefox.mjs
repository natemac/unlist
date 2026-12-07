#!/usr/bin/env node
// Static audit of the Firefox bundle (there is no Firefox here to load it). Fails on deny-listed patterns.
// Usage: node tools/check-firefox.mjs [dist-dir]   (default dist)
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const dist = process.argv[2] || 'dist', dir = join(dist, 'extension-firefox'), bad = [];
if (!existsSync(dir)) { console.error('FAIL: ' + dir + ' does not exist'); process.exit(1); }
const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
if (m.manifest_version !== 3) bad.push('manifest_version is not 3');
if (!m.browser_specific_settings?.gecko?.id) bad.push('manifest has no gecko id');
if (!m.browser_specific_settings?.gecko?.strict_min_version) bad.push('manifest has no gecko strict_min_version');
if (!Array.isArray(m.background?.scripts) || !m.background.scripts.length) bad.push('manifest has no background.scripts');
if ('service_worker' in (m.background || {})) bad.push('background.service_worker present (Firefox rejects it alongside scripts)');
if ('minimum_chrome_version' in m) bad.push('minimum_chrome_version present');
for (const s of m.background?.scripts || []) if (!existsSync(join(dir, s))) bad.push('background script missing: ' + s);
const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile() && /\.(js|html)$/.test(e.name)).map(e => join(e.parentPath || e.path, e.name));
for (const f of files) {
  const src = readFileSync(f, 'utf8'), rel = f.slice(dir.length + 1);
  if (/chrome-extension:\/\//.test(src)) bad.push(rel + ': hard-coded chrome-extension:// URL');
  if (/getContexts/.test(src) && !/if \(chrome\.runtime\.getContexts\)/.test(src)) bad.push(rel + ': getContexts without a feature check');
  if (/\.test\(navigator\.userAgent|userAgent\.(includes|match|indexOf|search)|\bInstallTrigger\b/.test(src)) bad.push(rel + ': user-agent sniffing');
  if (/chrome\.(sidePanel|offscreen|tabCapture|debugger|identity\.getAuthToken|storage\.session)\b/.test(src)) bad.push(rel + ': Chrome-only API');
}
if (bad.length) { console.error('FAIL (Firefox audit):\n - ' + bad.join('\n - ')); process.exit(1); }
console.log(`OK: Firefox bundle audit passed (${files.length} files checked)`);
