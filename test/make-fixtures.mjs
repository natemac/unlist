// Writes test recipes/sources that point at the fake brokers.
import { writeFileSync } from 'node:fs';
const B = process.argv[2] || 'http://localhost:8377', dir = process.argv[3];
const scan = site => ({ stepType: 'scan', scanType: 'templatedUrl', actions: [
  { actionType: 'navigate', id: 'n', url: `${B}/${site}/search/\${firstName|downcase}_\${lastName|downcase|hyphenated}/\${state|upcase}/\${city|hyphenated}?age=\${age}` },
  { actionType: 'extract', id: 'e', selector: '.record', noResultsSelector: '#notfound', profile: {
    name: { selector: '.nm' }, age: { selector: '.age', afterText: 'Age' }, addressCityStateList: { selector: '.places li', findElements: true },
    relativesList: { selector: '.rel', separator: '•' }, profileUrl: { selector: '.view' } } }] });
const gated = site => ({ stepType: 'scan', scanType: 'templatedUrl', actions: [
  { actionType: 'navigate', id: 'n', url: `${B}/${site}/gate` }, { actionType: 'expectation', id: 'x', expectations: [{ type: 'element', selector: '#gform' }] },
  { actionType: 'fillForm', id: 'f', selector: '#gform', dataSource: 'userProfile', elements: [{ type: 'firstName', selector: '#fn' }, { type: 'lastName', selector: '#ln' }] },
  { actionType: 'getCaptchaInfo', id: 'g', captchaType: 'image', selector: '#cap svg' }, { actionType: 'solveCaptcha', id: 's', captchaType: 'image', selector: '#capin' },
  { actionType: 'click', id: 'c', elements: [{ type: 'button', selector: '#capbtn' }] },
  { actionType: 'extract', id: 'e', selector: '.record', noResultsSelector: '#notfound', profile: { name: { selector: '.nm' }, age: { selector: '.age', afterText: 'Age' }, addressCityStateList: { selector: '.places li', findElements: true }, relativesList: { selector: '.rel', separator: '•' }, profileUrl: { selector: '.view' } } }] });
const condScan = site => ({ stepType: 'scan', scanType: 'templatedUrl', actions: [
  scan(site).actions[0], { actionType: 'condition', id: 'c1', expectations: [{ type: 'element', selector: '#bot-check', failSilently: true }], actions: [
    { actionType: 'getCaptchaInfo', id: 'c2', selector: '.g-recaptcha' }, { actionType: 'solveCaptcha', id: 'c3', selector: '.g-recaptcha' }, { actionType: 'click', id: 'c4', elements: [{ type: 'button', selector: '.btn-success' }] }] },
  scan(site).actions[1]] });
const searching = site => ({ stepType: 'scan', scanType: 'templatedUrl', actions: [
  scan(site).actions[0], { actionType: 'expectation', id: 's1', expectations: [{ type: 'element', selector: '.container' }] },
  { actionType: 'expectation', id: 's2', expectations: [{ type: 'element', selector: "//div[@data-key='q1']", failSilently: true }], actions: [{ actionType: 'click', id: 's3', elements: [{ type: 'button', selector: "button[class~='btn-primary']" }] }] },
  { actionType: 'expectation', id: 's4', expectations: [{ type: 'element', selector: '.container' }] }, scan(site).actions[1]] });
const formScan = site => ({ stepType: 'scan', scanType: 'templatedUrl', actions: [
  scan(site).actions[0], { actionType: 'expectation', id: 'f1', expectations: [{ type: 'element', selector: '#f' }] },
  { actionType: 'fillForm', id: 'f2', selector: '#f', dataSource: 'userProfile', elements: [{ type: 'firstName', selector: '#fn' }, { type: 'lastName', selector: '#ln' }] },
  { actionType: 'click', id: 'f3', elements: [{ type: 'button', selector: '#go' }] }, scan(site).actions[1]] });
const paySearch = site => ({ stepType: 'scan', scanType: 'templatedUrl', actions: [
  scan(site).actions[0], { actionType: 'expectation', id: 'p1', expectations: [{ type: 'element', selector: '.container' }] }, scan(site).actions[1]] });
const rawScan = site => { const s = scan(site); s.actions[0] = Object.assign({}, s.actions[0], { url: `${B}/${site}/search/\${firstName}_\${lastName}` }); return s; };
const negScan = site => ({ stepType: 'scan', scanType: 'templatedUrl', actions: [scan(site).actions[0], { actionType: 'expectation', id: 'ng', expectations: [{ type: 'element', selector: "//body[not(.//input[@name='cf-turnstile-response'])]" }] }, scan(site).actions[1]] });
const optOut = site => ({ stepType: 'optOut', optOutType: 'formOptOut', actions: [
  { actionType: 'navigate', id: 'o1', url: `${B}/${site}/optout` },
  { actionType: 'expectation', id: 'o2', expectations: [{ type: 'element', selector: "//h1[contains(text(), 'Opt Out')]" }] },
  { actionType: 'fillForm', id: 'o3', selector: '.optform', elements: [{ type: 'fullName', selector: '#user_name' }, { type: 'email', selector: '#user_email' }, { type: 'profileUrl', selector: '#url' }] },
  { actionType: 'getCaptchaInfo', id: 'o4', selector: '.g-recaptcha' }, { actionType: 'solveCaptcha', id: 'o5', selector: '.g-recaptcha' },
  { actionType: 'click', id: 'o6', elements: [{ type: 'button', selector: '.send' }] },
  { actionType: 'expectation', id: 'o7', expectations: [{ type: 'text', selector: '#notices', expect: 'Your removal request has been received' }] },
  { actionType: 'emailConfirmation', id: 'o8', pollingTime: 30 },
  { actionType: 'expectation', id: 'o9', expectations: [{ type: 'text', selector: '#notices', expect: 'has been confirmed' }] }] });
const radioOpt = site => ({ stepType: 'optOut', optOutType: 'formOptOut', actions: [
  { actionType: 'navigate', id: 'r1', url: `${B}/${site}/optout` },
  { actionType: 'expectation', id: 'r2', expectations: [{ type: 'element', selector: '#pageForm' }] },
  { actionType: 'fillForm', id: 'r3', selector: '#pageForm', dataSource: 'userProfile', elements: [{ type: 'firstName', selector: "input[name='fname']" }, { type: 'lastName', selector: "input[name='lname']" }] },
  { actionType: 'click', id: 'r4', elements: [{ type: 'button', selector: '#pageFormSubmitBtn' }] },
  { actionType: 'expectation', id: 'r5', expectations: [{ type: 'text', selector: '#notices', expect: 'Your removal request has been received' }] }] });

// ---- 0.4.9 removal-test recipes
const simpleOpt = (site, expectText) => ({ stepType: 'optOut', optOutType: 'formOptOut', actions: [
  { actionType: 'navigate', id: site + 'a', url: `${B}/${site}/optout` },
  { actionType: 'fillForm', id: site + 'b', selector: '.optform', elements: [{ type: 'fullName', selector: '#user_name' }, { type: 'email', selector: '#user_email' }, { type: 'profileUrl', selector: '#url' }] },
  { actionType: 'click', id: site + 'c', elements: [{ type: 'button', selector: '.send' }] },
  ...(expectText ? [{ actionType: 'expectation', id: site + 'd', expectations: [{ type: 'text', selector: '#notices', expect: expectText }] }] : [])] });
const mailOpt = site => ({ stepType: 'optOut', optOutType: 'formOptOut', actions: [
  { actionType: 'navigate', id: 'm1', url: `${B}/${site}/optout` },
  { actionType: 'fillForm', id: 'm2', selector: '#f1', dataSource: 'userProfile', elements: [{ type: 'firstName', selector: "input[name='fn']" }, { type: 'lastName', selector: "input[name='ln']" }, { type: 'email', selector: "input[name='em']" }] },
  { actionType: 'click', id: 'm3', elements: [{ type: 'button', selector: '#terms' }] },
  { actionType: 'click', id: 'm4', elements: [{ type: 'button', selector: '#go1' }] },
  { actionType: 'expectation', id: 'm5', expectations: [{ type: 'text', selector: 'h1', expect: 'Email Sent' }] },
  { actionType: 'emailConfirmation', id: 'm6', pollingTime: 30 },
  { actionType: 'fillForm', id: 'm7', selector: '#f2', dataSource: 'userProfile', elements: [{ type: 'birthYear', selector: "input[name='yr']" }, { type: '$generated_street_address$', selector: "input[name='street']" }, { type: 'city', selector: "input[name='city']" }, { type: 'state', selector: "select[name='st']" }] },
  { actionType: 'click', id: 'm8', elements: [{ type: 'button', selector: '#rec' }] },
  { actionType: 'click', id: 'm9', elements: [{ type: 'button', selector: '#go2' }] },
  { actionType: 'expectation', id: 'm10', expectations: [{ type: 'text', selector: 'h1', expect: 'Opt-Out Request Confirmation' }] }] });
const pickOpt = site => ({ stepType: 'optOut', optOutType: 'formOptOut', actions: [
  { actionType: 'navigate', id: 'p1', url: `${B}/${site}/optout` },
  { actionType: 'fillForm', id: 'p2', selector: '#sf', dataSource: 'userProfile', elements: [{ type: 'firstName', selector: '#sfn' }, { type: 'lastName', selector: '#sln' }, { type: 'city', selector: '#sc' }, { type: 'state', selector: '#ss' }] },
  { actionType: 'click', id: 'p3', elements: [{ type: 'button', selector: '#sgo' }] },
  { actionType: 'expectation', id: 'p4', expectations: [{ type: 'element', selector: '.cand' }] },
  { actionType: 'click', id: 'p5', elements: [{ type: 'button', selector: '.me', parent: { profileMatch: { selector: '.cand', profile: { name: { selector: '.cn' }, age: { selector: '.ca', afterText: 'Age' }, addressCityStateList: { selector: '.cp', findElements: true }, profileUrl: { selector: '.pv' } } } } }] },
  { actionType: 'fillForm', id: 'p6', selector: '#rf', dataSource: 'userProfile', elements: [{ type: 'fullName', selector: '#nm' }, { type: 'email', selector: '#em' }, { type: '$generated_street_address$', selector: '#st' }, { type: '$generated_zip_code$', selector: '#zp' }, { type: '$generated_phone_number$', selector: '#ph' }] },
  { actionType: 'click', id: 'p7', elements: [{ type: 'button', selector: '#agree' }] },
  { actionType: 'click', id: 'p8', elements: [{ type: 'button', selector: '#rsend' }] },
  { actionType: 'expectation', id: 'p9', expectations: [{ type: 'text', selector: 'h1', expect: 'Request received' }] }] });
const child = { stepType: 'optOut', optOutType: 'parentSiteOptOut', actions: [] };
const brokers = [
  { name: 'FakeOne', url: 'fake1.test', parent: null, optOutUrl: `${B}/fake1/optout`, mirrorSites: [], steps: [scan('fake1'), optOut('fake1')] },
  { name: 'FakeTwo', url: 'fake2.test', parent: 'fake1.test', optOutUrl: `${B}/fake1/optout`, mirrorSites: [], steps: [scan('fake2'), child] },
  { name: 'FakeThree (bot wall)', url: 'fake3.test', parent: null, optOutUrl: `${B}/fake3/optout`, mirrorSites: [], steps: [scan('fake3'), child] },
  { name: 'FakeSix (taken over)', url: 'fake6.test', parent: null, optOutUrl: `${B}/fake6/optout`, mirrorSites: [], steps: [scan('fake6'), child] },
  { name: 'FakeSixteen (picture CAPTCHA)', url: 'fake16.test', parent: null, optOutUrl: `${B}/fake16/optout`, mirrorSites: [], steps: [gated('fake16'), child] },
  { name: 'FakeSeventeen (same company)', url: 'fake17.test', parent: 'fake16.test', optOutUrl: `${B}/fake16/optout`, mirrorSites: [], steps: [gated('fake17'), child] },
  { name: 'FakeEighteen (same-city strangers)', url: 'fake18.test', parent: null, optOutUrl: `${B}/fake18/optout`, mirrorSites: [], steps: [scan('fake18'), child] },
  { name: 'FakeNineteen (duplicates)', url: 'fake19.test', parent: null, optOutUrl: `${B}/fake19/optout`, mirrorSites: [], steps: [scan('fake19'), child] },
  { name: 'FakeTwenty (new no-results wording)', url: 'fake20.test', parent: null, optOutUrl: `${B}/fake20/optout`, mirrorSites: [], steps: [scan('fake20'), child] },
  { name: 'FakeTwentySix (CAPTCHA only if shown, not shown)', url: 'fake26.test', parent: null, optOutUrl: `${B}/fake26/optout`, mirrorSites: [], steps: [condScan('fake26'), child] },
  { name: 'FakeTwentySeven (CAPTCHA shown part-way)', url: 'fake27.test', parent: null, optOutUrl: `${B}/fake27/optout`, mirrorSites: [], steps: [condScan('fake27'), child] },
  { name: 'FakeTwentyEight (slow searching page)', url: 'fake28.test', parent: null, optOutUrl: `${B}/fake28/optout`, mirrorSites: [], steps: [searching('fake28'), child] },
  { name: 'FakeTwentyNine (question to click)', url: 'fake29.test', parent: null, optOutUrl: `${B}/fake29/optout`, mirrorSites: [], steps: [searching('fake29'), child] },
  { name: 'FakeThirty (busy once)', url: 'fake30.test', parent: null, optOutUrl: `${B}/fake30/optout`, mirrorSites: [], steps: [scan('fake30'), child] },
  { name: 'FakeThirtyOne (always busy)', url: 'fake31.test', parent: null, optOutUrl: `${B}/fake31/optout`, mirrorSites: [], steps: [scan('fake31'), child] },
  { name: 'FakeThirtyTwo (sister of 30)', url: 'fake32.test', parent: 'fake30.test', optOutUrl: `${B}/fake30/optout`, mirrorSites: [], steps: [scan('fake32'), child] },
  { name: 'FakeThirtyThree (sister of 30)', url: 'fake33.test', parent: 'fake30.test', optOutUrl: `${B}/fake30/optout`, mirrorSites: [], steps: [scan('fake33'), child] },
  { name: 'FakeThirtyFour (permanently closed)', url: 'fake34.test', parent: null, optOutUrl: `${B}/fake34/optout`, mirrorSites: [], steps: [scan('fake34'), child] },
  { name: 'FakeThirtyFive (payment wall)', url: 'fake35.test', parent: null, optOutUrl: `${B}/fake35/optout`, mirrorSites: [], steps: [paySearch('fake35'), child] },
  { name: 'FakeThirtySix (sister of 35, no wall)', url: 'fake36.test', parent: 'fake35.test', optOutUrl: `${B}/fake35/optout`, mirrorSites: [], steps: [scan('fake36'), child] },
  { name: 'FakeThirtySeven (slow)', url: 'fake37.test', parent: null, optOutUrl: `${B}/fake37/optout`, mirrorSites: [], steps: [scan('fake37'), child] },
  { name: 'FakeThirtyEight (slow)', url: 'fake38.test', parent: null, optOutUrl: `${B}/fake38/optout`, mirrorSites: [], steps: [scan('fake38'), child] },
  { name: 'FakeThirtyNine (rate limited)', url: 'fake39.test', parent: null, optOutUrl: `${B}/fake39/optout`, mirrorSites: [], steps: [scan('fake39'), child] },
  { name: 'FakeForty (form does not submit)', url: 'fake40.test', parent: null, optOutUrl: `${B}/fake40/optout`, mirrorSites: [], steps: [formScan('fake40'), child] },
  { name: 'FakeFortyOne (404 on a spaced name)', url: 'fake41.test', parent: null, optOutUrl: `${B}/fake41/optout`, mirrorSites: [], steps: [rawScan('fake41'), child] },
  { name: 'FakeFortyTwo (always 404)', url: 'fake42.test', parent: null, optOutUrl: `${B}/fake42/optout`, mirrorSites: [], steps: [rawScan('fake42'), child] },
  { name: 'FakeFortyThree (no results, invisible reCAPTCHA)', url: 'fake43.test', parent: null, optOutUrl: `${B}/fake43/optout`, mirrorSites: [], steps: [negScan('fake43'), child] },
  { name: 'FakeFortyFour (results, invisible reCAPTCHA)', url: 'fake44.test', parent: null, optOutUrl: `${B}/fake44/optout`, mirrorSites: [], steps: [negScan('fake44'), child] },
  { name: 'FakeFortyFive (long rate-limit page)', url: 'fake45.test', parent: null, optOutUrl: `${B}/fake45/optout`, mirrorSites: [], steps: [scan('fake45'), child] },
  { name: 'FakeFortySix (layout changed, person on page)', url: 'fake46.test', parent: null, optOutUrl: `${B}/fake46/optout`, mirrorSites: [], steps: [scan('fake46'), child] },
  { name: 'FakeFortyEight (form does not submit, URL changes)', url: 'fake48.test', parent: null, optOutUrl: `${B}/fake48/optout`, mirrorSites: [], steps: [formScan('fake48'), child] },
  { name: 'FakeFortyNine (family head)', url: 'fake49.test', parent: null, optOutUrl: `${B}/fake49/optout`, mirrorSites: [], steps: [scan('fake49'), child] },
  { name: 'Fake50 (sister of 49)', url: 'fake50.test', parent: 'fake49.test', optOutUrl: `${B}/fake49/optout`, mirrorSites: [], steps: [scan('fake50'), child] },
  { name: 'Fake51 (sister of 49)', url: 'fake51.test', parent: 'fake49.test', optOutUrl: `${B}/fake49/optout`, mirrorSites: [], steps: [scan('fake51'), child] },
  { name: 'Fake52 (sister of 49)', url: 'fake52.test', parent: 'fake49.test', optOutUrl: `${B}/fake49/optout`, mirrorSites: [], steps: [scan('fake52'), child] },
  { name: 'FakeFiftyThree (paywall family head)', url: 'fake53.test', parent: null, optOutUrl: `${B}/fake53/optout`, mirrorSites: [], steps: [paySearch('fake53'), child] },
  { name: 'Fake54 (paywall sister)', url: 'fake54.test', parent: 'fake53.test', optOutUrl: `${B}/fake53/optout`, mirrorSites: [], steps: [paySearch('fake54'), child] },
  { name: 'Fake55 (paywall sister)', url: 'fake55.test', parent: 'fake53.test', optOutUrl: `${B}/fake53/optout`, mirrorSites: [], steps: [paySearch('fake55'), child] },
  { name: 'Fake56 (paywall sister)', url: 'fake56.test', parent: 'fake53.test', optOutUrl: `${B}/fake53/optout`, mirrorSites: [], steps: [paySearch('fake56'), child] },
  { name: 'FakeFiftySeven (compact spelling: no results, spaced: results)', url: 'fake57.test', parent: null, optOutUrl: `${B}/fake57/optout`, mirrorSites: [], steps: [rawScan('fake57'), child] },
  { name: 'FakeFiftyEight (check first, then 57)', url: 'fake58.test', parent: null, optOutUrl: `${B}/fake58/optout`, mirrorSites: [], steps: [rawScan('fake58'), child] },
  { name: 'FakeFiftyNine (CAPTCHA next to every result)', url: 'fake59.test', parent: null, optOutUrl: `${B}/fake59/optout`, mirrorSites: [], steps: [scan('fake59'), child] },
  { name: 'FakeSixty (a check that never ends)', url: 'fake60.test', parent: null, optOutUrl: `${B}/fake60/optout`, mirrorSites: [], steps: [scan('fake60'), child] },
  { name: 'FakeSixtyOne (redirect, slow results)', url: 'fake61.test', parent: null, optOutUrl: `${B}/fake61/optout`, mirrorSites: [], steps: [scan('fake61'), child] },
  { name: 'FakeSixtyTwo (Privacy Requests page)', url: 'fake62.test', parent: null, optOutUrl: `${B}/fake62/optout`, mirrorSites: [], steps: [scan('fake62'), radioOpt('fake62')] },
  { name: 'FakeSixtyThree (no removal option)', url: 'fake63.test', parent: null, optOutUrl: `${B}/fake63/optout`, mirrorSites: [], steps: [scan('fake63'), radioOpt('fake63')] },
  { name: 'FakeSixtyFive (site down)', url: 'fake65.test', parent: null, optOutUrl: `${B}/fake65/optout`, mirrorSites: [], steps: [scan('fake65'), child] },
  { name: 'FakeSixtySix (down once)', url: 'fake66.test', parent: null, optOutUrl: `${B}/fake66/optout`, mirrorSites: [], steps: [scan('fake66'), child] },
  { name: 'FakeSixtySeven (email link, then a second form)', url: 'fake67.test', parent: null, optOutUrl: `${B}/fake67/optout`, mirrorSites: [], steps: [scan('fake67'), mailOpt('fake67')] },
  { name: 'FakeSixtyEight (no confirmation shown)', url: 'fake68.test', parent: null, optOutUrl: `${B}/fake68/optout`, mirrorSites: [], steps: [scan('fake68'), simpleOpt('fake68', 'Your removal request has been received')] },
  { name: 'FakeSixtyNine (recipe has no expectation)', url: 'fake69.test', parent: null, optOutUrl: `${B}/fake69/optout`, mirrorSites: [], steps: [scan('fake69'), simpleOpt('fake69', '')] },
  { name: 'FakeSeventy (two lookalikes, made-up values)', url: 'fake70.test', parent: null, optOutUrl: `${B}/fake70/optout`, mirrorSites: [], steps: [scan('fake70'), pickOpt('fake70')] },
  { name: 'FakeSeventyOne (parent that takes the listing address)', url: 'fake71.test', parent: null, optOutUrl: `${B}/fake71/optout`, mirrorSites: [], steps: [scan('fake71'), simpleOpt('fake71', 'Your removal request has been received')] },
  { name: 'FakeSeventyTwo (child of 71)', url: 'fake72.test', parent: 'fake71.test', optOutUrl: `${B}/fake71/optout`, mirrorSites: [], steps: [scan('fake72'), child] },
  { name: 'FakeSeventyThree (Cloudflare block)', url: 'fake73.test', parent: null, optOutUrl: `${B}/fake73/optout`, mirrorSites: [], steps: [scan('fake73'), child] },
  { name: 'FakeSeventyFour (redirects away once)', url: 'fake74.test', parent: null, optOutUrl: `${B}/fake74/optout`, mirrorSites: [], steps: [scan('fake74'), child] },
  { name: 'FakeSeventyFive (empty page once)', url: 'fake75.test', parent: null, optOutUrl: `${B}/fake75/optout`, mirrorSites: [], steps: [scan('fake75'), child] },
  { name: 'FakeFive (redesigned)', url: 'fake5.test', parent: null, optOutUrl: `${B}/fake5/optout`, mirrorSites: [], steps: [scan('fake5'), child] }
];
writeFileSync(dir + '/recipes.json', JSON.stringify({ source: { project: 'test fixtures', repo: B, commit: 'test', license: 'MIT' }, scripts: {}, brokers, overrides: { families: { 'fake62.test': { preSteps: [{ actionType: 'chooseOption', id: 'c1', label: 'Remove My Information' }] }, 'fake63.test': { preSteps: [{ actionType: 'chooseOption', id: 'c2', label: 'Remove My Information' }] } }, guides: [{ id: 'g64', url: 'fake64/never', say: 'unused' }] } }));
writeFileSync(dir + '/brokers.json', JSON.stringify({ version: 'test', about: 'fixture', source: { name: 'fixture', license: 'MIT', url: B, imported: '2026-01-01' }, brokers: [
  { name: 'Alpha Data', domain: 'alpha-bx.test', email: 'privacy@alpha-bx.test', source: 'fixture' }, { name: 'Beta Data', domain: 'beta-bx.test', email: 'dpo@beta-bx.test', source: 'fixture' }, { name: 'Gamma Data', domain: 'gamma-bx.test', email: 'optout@gamma-bx.test', source: 'fixture' }] }));
const idxSrc = (n, tier) => ({ id: 'fake' + n, name: 'Fake' + n + ' (search-engine only)', domain: `fake${n}.test`, category: 'people-search', tier, optOutUrl: `${B}/fake${n}/optout`, method: 'form', steps: ['Find your record'], relists: true });
writeFileSync(dir + '/sources.json', JSON.stringify({ version: 'test', searchEngines: { bing: `${B}/bing/search?q={q}`, ddg: `${B}/ddg/html?q={q}`, delay: [150, 300] }, tuning: { familyDelay: [150, 300], retryAfter: 1500, indexBatch: 1, timeoutMs: 6000, challengeWait: 1500, humanWait: 12000, tabLinger: 15000, familyScan: { 'fake49.test': 'parent-only', 'fake53.test': 'parent-only' } }, sources: [
  { id: 'r-fake1-test', name: 'FakeOne', domain: 'fake1.test', category: 'people-search', privacyEmail: 'privacy@fake1.test', method: 'email', optOutUrl: `${B}/fake1/optout`, steps: ['Find your record'], relists: true },
  { id: 'mk1', name: 'MarketOne', domain: 'mk1.test', category: 'marketing-broker', privacyEmail: 'privacy@mk1.test', method: 'email', optOutUrl: 'https://mk1.test/optout', steps: ['Email them'] },
  { id: 'mk2', name: 'MarketTwo', domain: 'mk2.test', category: 'marketing-broker', privacyEmail: 'privacy@mk2.test', method: 'email', optOutUrl: 'https://mk2.test/optout', steps: ['Email them'] },
  { id: 'fake22', name: 'Fake22 (phone lookup)', domain: 'fake22.test', category: 'phone-lookup', searchUrlPhone: `${B}/fake22/phone/{phone}`, optOutUrl: `${B}/fake22/optout`, method: 'form', steps: ['Find the number'], relists: true },
  { id: 'fake23', name: 'Fake23 (phone lookup, number absent)', domain: 'fake23.test', category: 'phone-lookup', searchUrlPhone: `${B}/fake23/phone/{phone}`, optOutUrl: `${B}/fake23/optout`, method: 'form', steps: ['Find the number'], relists: true },
  idxSrc(9, 1), idxSrc(10, 1), idxSrc(11, 1), idxSrc(12, 3), idxSrc(13, 3), idxSrc(14, 3), idxSrc(15, 3),
  { id: 'fake77', name: 'FakeSeventySeven (human check, generic scan)', domain: 'fake77.test', category: 'people-search', searchUrl: `${B}/fake77/search/{first}_{last}`, optOutUrl: `${B}/fake77/optout`, method: 'form', steps: ['Find your record'], relists: true },
  { id: 'fake64', name: 'FakeSixtyFour (manual steps)', domain: 'fake64.test', category: 'people-search', optOutUrl: `${B}/fake64/optout`, method: 'form', steps: ['Find your record on the page', 'Press the remove button', 'Wait for the confirmation'] },
  { id: 'fake4', name: 'FakeFour (no recipe)', domain: 'fake4.test', category: 'people-search', searchUrl: `${B}/fake4/search/{first}_{last}`, optOutUrl: `${B}/fake4/optout`, method: 'form', steps: ['Find your record', 'Submit the form'], relists: true },
  { id: 'fake7', name: 'FakeSeven (parked)', domain: 'fake7.test', category: 'people-search', searchUrl: `${B}/fake7/search/{first}_{last}`, optOutUrl: `${B}/fake7/optout`, method: 'form', steps: ['Find your record'], relists: true },
  { id: 'fake8', name: 'FakeEight (dead domain)', domain: 'fake8.test', category: 'people-search', searchUrl: 'http://127.0.0.1:9/fake8/search/{first}_{last}', optOutUrl: `${B}/fake8/optout`, method: 'form', steps: ['Find your record'], relists: true },
  { id: 'gpc-thing', name: 'Some setting', domain: 'example.org', category: 'universal', optOutUrl: 'https://example.org/', method: 'account-setting', steps: ['Do it'] }
] }));
