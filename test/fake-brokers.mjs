// A pretend set of people-search sites for testing the extension end to end. No real site is contacted.
import http from 'node:http';
export function startFakeBrokers(port = 8377) {
  const state = { removed: new Set(), submissions: [], gpc: [], fake6Live: false };
  const page = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;
  const card = (id, name, age, places, rel, site) => `<div class="record"><h4 class="nm">${name}</h4><span class="age">Age ${age}</span><ul class="places">${places.map(p => `<li>${p}</li>`).join('')}</ul><p class="rel">Related to: ${rel}</p><a class="view" href="/${site}/p/${id}">View</a></div>`;
  const results = (site, first, last) => {
    const cards = [];
    if (/^nat/i.test(first) && /mc-?allister/i.test(last)) {
      if (!state.removed.has(site + ':101')) cards.push(card(101, 'Nathan J Mc Allister', 44, ['Austin, TX', 'Dallas, TX'], 'Sarah Kowalski • Tom Mc Allister', site));
      cards.push(card(102, 'Nathan McAllister', 71, ['Boise, ID'], 'Ann McAllister', site));
      cards.push(card(103, 'Nora McGrath', 44, ['Austin, TX'], '', site));
    }
    if (/^sarah/i.test(first) && !state.removed.has(site + ':201')) cards.push(card(201, 'Sarah K McAllister', 41, ['Austin, TX'], 'Nathan McAllister', site));
    // results are drawn by script a moment after load, like real sites
    return `<div id="list"></div><script>setTimeout(function(){document.getElementById('list').innerHTML=${JSON.stringify(cards.length ? '<h2 class="hdr">Results</h2>' + cards.join('') : '<div id="notfound">No records found</div>')}},600)</script>`;
  };
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://localhost'), parts = u.pathname.split('/').filter(Boolean), [site, kind] = parts;
    const send = (html, code = 200) => { res.writeHead(code, { 'content-type': 'text/html; charset=utf-8' }); res.end(html); };
    if (u.pathname === '/_state') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ removals: state.removals || [], hits: state.hits || [], submissions: state.submissions, removed: [...state.removed], gpc: state.gpc, queries: state.queries || [] })); }
    if (u.pathname === '/_gpc') { state.gpc.push(req.headers['sec-gpc'] || null); return send(page('gpc', `<p id="hdr">${req.headers['sec-gpc'] || 'none'}</p><p id="js"></p><script>document.getElementById('js').textContent=String(navigator.globalPrivacyControl)</script>`)); }
    if (u.pathname === '/bing/search' || u.pathname === '/ddg/html') { // pretend search engines (result pages shaped like Bing's and DuckDuckGo's HTML)
      const eng = site, q = u.searchParams.get('q') || '', term = (q.match(/^"([^"]+)"/) || [])[1] || '', doms = [...q.matchAll(/site:(\S+?)[\s)]|site:(\S+?)$/g)].map(x => x[1] || x[2]), items = [];
      (state.queries = state.queries || []).push({ eng, doms });
      const nate = /^nat/i.test(term), phoneQ = /\d{3}\D*\d{3}\D*\d{4}/.test(term);
      if (doms.some(d => d === 'fake12.test' || d === 'fake15.test') || (doms.includes('fake11.test') && eng === 'bing')) // a check on every search
        return send(page('Just a moment...', '<form id="challenge-form"><p>Verify you are human</p></form>'));
      if (doms.includes('fake13.test')) return send(page('Before you continue', '<div id="bnp_container"><p>Before you continue to Bing</p><button>Accept all</button></div>')); // a consent page
      if (doms.includes('fake14.test')) return send(page('Search', '<div class="container"><p>Something went wrong. Try again.</p></div>')); // not a results page and not a zero-results page
      for (const dom of doms) {
        if (nate && (dom === 'fake9.test' || dom === 'fake11.test')) items.push({ url: `http://${dom}/p/1`, title: 'Nathan J Mc Allister, Austin TX – Age 44 | Profile', snippet: 'Nathan J Mc Allister, age 44, lives in Austin, TX. Related to Sarah Kowalski.' }, { url: 'http://offsite.test/x', title: 'Nathan McAllister Austin', snippet: 'not on the right site' });
        if (phoneQ && dom === 'fake9.test') items.push({ url: 'http://fake9.test/phone/1', title: 'Who called? (555) 123-4567', snippet: 'Reported 12 times' });
        if (nate && dom === 'fake10.test') items.push({ url: 'http://offsite.test/y', title: 'Nathan J Mc Allister, Austin TX', snippet: 'age 44' }, { url: 'http://fake10.test.evil.test/z', title: 'Nathan J Mc Allister, Austin TX', snippet: 'look-alike domain' });
      }
      return send(page('results', eng === 'bing'
        ? `<ol id="b_results">${items.map(i => `<li class="b_algo"><h2><a href="${i.url}">${i.title}</a></h2><div class="b_caption"><p>${i.snippet}</p></div></li>`).join('')}${items.length ? '' : '<li class="b_no">There are no results for this search</li>'}</ol>`
        : `<div id="links">${items.map(i => `<div class="result"><a class="result__a" href="//duckduckgo.com/l/?uddg=${encodeURIComponent(i.url)}&rut=x">${i.title}</a><a class="result__snippet">${i.snippet}</a></div>`).join('')}${items.length ? '' : '<div class="no-results">No results.</div>'}</div>`));
    }
    if (u.pathname === '/_fake6') { state.fake6Live = u.searchParams.get('live') === '1'; return send(page('ok', 'ok')); }
    if (site === 'fake6' && !state.fake6Live) // a PeekYou-style court notice on every path
      return send(page('Domain Update', `<h1>Domain Update</h1><p>The domain name fake6.test is now controlled by Atlas Data Privacy Corporation (“Atlas”) pursuant to an order of the Superior Court of New Jersey under Daniel's Law, Docket No. MID-L-000000-24.</p>`));
    if (site === 'fake7') return send(page('fake7.test', '<p>This domain is for sale. Buy this domain today.</p>'));
    if (kind === 'phone') // reverse phone lookup pages: fake22 lists the number, fake23 does not
      return send(page('Phone lookup', site === 'fake22' ? '<ul><li class="entry">Caller (555) 123-4567 – reported 42 times by users in Austin TX</li></ul>' : '<p>No results found for this number.</p>'));
    if (kind === 'gate') // a search form behind a picture CAPTCHA (the answer is "abcd")
      return send(page('Search', `<form id="gform" onsubmit="return false"><input id="fn" name="fn"><input id="ln" name="ln"><div id="cap"><svg width="90" height="30"><text x="5" y="22">abcd</text></svg><input id="capin"><button id="capbtn" type="button" onclick="if(document.getElementById('capin').value==='abcd')location='/${site}/search/'+encodeURIComponent(document.getElementById('fn').value.toLowerCase())+'_'+encodeURIComponent(document.getElementById('ln').value.toLowerCase())+'/TX/austin'">Search</button></div></form>`));
    if (site === 'fake61' && kind === 'step2') { (state.hits = state.hits || []).push({ site, t: Date.now(), kind }); return send(page('Results', '<div class="container"><p>Reading the records…</p></div><script>setTimeout(function(){document.querySelector(".container").innerHTML=' + JSON.stringify(card(101, 'Nathan J Mc Allister', 44, ['Austin, TX'], 'Sarah Kowalski', site)) + '},2500)</script>')); }
    if (site === 'fake59' && kind === 'removed') { (state.removals = state.removals || []).push({ site, id: u.searchParams.get('id') }); return send(page('ok', 'ok')); }
    if ((site === 'fake62' || site === 'fake63') && kind === 'optout') { const rm = site === 'fake62'; return send(page('Privacy Requests', '<h1>Privacy Requests</h1><p>What would you like to do?</p><label><input type="radio" name="act" id="r1" value="privacy" checked onchange="sw()"> Your Privacy Choices</label> <label' + (rm ? '' : ' hidden') + '><input type="radio" name="act" id="r2" value="remove" onchange="sw()"> Remove My Information</label><form id="pf1" action="/' + site + '/done" method="get"><input name="email"><input name="phone"><button id="pf1btn">Submit</button></form>' + (rm ? '<form id="pageForm" style="display:none" action="/' + site + '/done" method="get" onsubmit="this.chosen.value=document.querySelector(\'input[name=act]:checked\').value"><input type="hidden" name="chosen"><input name="fname"><input name="lname"><button type="submit" id="pageFormSubmitBtn">Submit</button></form>' : '') + '<script>function sw(){var r=document.getElementById("r2").checked;document.getElementById("pf1").style.display=r?"none":"";var f=document.getElementById("pageForm");if(f)f.style.display=r?"":"none"}</script>')); }
    if ((site === 'fake62' || site === 'fake63') && kind === 'done') { state.submissions.push(Object.assign({ site }, Object.fromEntries(u.searchParams))); return send(page('Sent', '<div id="notices">Your removal request has been received.</div>')); }
    if (site === 'fake64' && kind === 'optout') return send(page('Opt out', '<h1>Opt out here</h1><p>Loading…</p><script>setTimeout(function(){location.replace("/fake64/second")},1500)</script>'));
    if (site === 'fake64' && kind === 'second') return send(page('Second page', '<h1>Second page</h1><p>Find your record on this page.</p>'));
    // ---- 0.4.9: removal test sites (fake67-fake72) and the scan fixes (fake73-fake77)
    if (site === 'fake73' && kind === 'search') { (state.hits = state.hits || []).push({ site, t: Date.now() }); res.writeHead(403, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page('Attention Required! | Cloudflare', '<h1>Sorry, you have been blocked</h1><p>You are unable to access fake73.test</p><p>Why have I been blocked? This website is using a security service to protect itself from online attacks.</p><p>Cloudflare Ray ID: 7a1b2c3d</p>')); }
    if (site === 'fake74' && kind === 'search') { const n = (state.n74 = (state.n74 || 0) + 1); (state.hits = state.hits || []).push({ site, t: Date.now(), n }); if (n === 1) { res.writeHead(302, { location: 'http://127.0.0.1:8377/fake74/elsewhere' }); return res.end(); } const [first, last] = decodeURIComponent(parts[2] || '').split('_'); return send(page('Results', results(site, first, last))); }
    if (site === 'fake74' && kind === 'elsewhere') return send(page('Somewhere else', '<p>You have reached another website.</p>'));
    if (site === 'fake75' && kind === 'search') { const n = (state.n75 = (state.n75 || 0) + 1); (state.hits = state.hits || []).push({ site, t: Date.now(), n }); return send(n === 1 ? '<!doctype html><html><head><title>fake75</title></head><body></body></html>' : page('Results', '<div id="notfound">No records found</div>')); }
    if (site === 'fake77' && kind === 'search') return send(page('Just a moment...', '<form id="challenge-form"><p>Verify you are human</p></form>'));
    if (['fake67', 'fake70', 'fake68', 'fake69', 'fake71'].includes(site) && ['optout', 'step1', 'step2', 'suppress', 'find', 'form', 'send', 'sent'].includes(kind)) {
      const q = Object.fromEntries(u.searchParams), rec = o => { (state.submissions = state.submissions || []).push(Object.assign({ site }, o)); };
      if (site === 'fake67') {
        if (kind === 'optout') return send(page('Opt Out', '<h1>Opt Out</h1><form id="f1" action="/fake67/step1" method="get"><label>First name <input name="fn" placeholder="First Name"></label><label>Last name <input name="ln" placeholder="Last Name"></label><label>Email <input name="em" type="email" placeholder="Email"></label><label><input type="checkbox" id="terms" name="terms" value="yes"> I agree to the terms</label><button type="submit" id="go1" class="btn btn-primary">Send</button></form>'));
        if (kind === 'step1') { rec(Object.assign({ step: 1 }, q)); return send(page('Email Sent', '<h1>Email Sent</h1><p>Check your inbox for a message from Fake67.</p>')); }
        if (kind === 'suppress') return send(page('Record Suppression', '<h1>Record Suppression Form</h1><form id="f2" action="/fake67/step2" method="get"><label>Birth year <input name="yr"></label><label>Street Address <input name="street" placeholder="Street Address"></label><label>City <input name="city" placeholder="City"></label><label>State <select name="st"><option value="">State</option><option value="TX">Texas</option><option value="ID">Idaho</option></select></label><label><input type="checkbox" id="rec" name="rec" value="yes"> Remove this record</label><button type="submit" id="go2">Submit</button></form>'));
        if (kind === 'step2') { rec(Object.assign({ step: 2 }, q)); return send(page('Done', '<h1>Opt-Out Request Confirmation</h1><p>Thank you.</p>')); }
      }
      if (site === 'fake70') {
        if (kind === 'optout') return send(page('Opt Out', '<h1>Find your record</h1><form id="sf" action="/fake70/find" method="get"><input name="fn" id="sfn"><input name="ln" id="sln"><input name="city" id="sc"><select name="st" id="ss"><option value="">State</option><option value="TX">Texas</option></select><button type="submit" id="sgo">Search</button></form>'));
        const cand = (id, nm, age) => `<li class="cand" data-id="${id}"><span class="cn">${nm}</span> <span class="ca">Age ${age}</span> <span class="cp">Austin, TX</span> <a class="pv" href="/fake70/p/${id}">profile</a> <button type="button" class="me" onclick="location='/fake70/form?id=${id}'">This is me</button></li>`;
        if (kind === 'find') return send(page('Matches', '<h2>Possible matches</h2><ul>' + cand(104, 'Nathan Mc Allister', 44) + cand(101, 'Nathan J Mc Allister', 44) + '</ul>')); // the wrong person comes first
        if (kind === 'form') return send(page('Remove', `<h1>Remove this record</h1><form id="rf" action="/fake70/send" method="get"><input type="hidden" name="id" value="${q.id}"><label>Full name <input name="nm" id="nm"></label><label>Email <input name="em" id="em" type="email"></label><label>Street address <input name="street" id="st"></label><label>ZIP <input name="zip" id="zp"></label><label>Phone <input name="phone" id="ph"></label><label>Reason <select name="why" id="why"><option value="">Choose</option><option value="privacy">Privacy</option></select></label><label><input type="checkbox" name="agree" id="agree" value="yes"> I confirm this is me</label><button type="submit" id="rsend">Remove my record</button></form>`));
        if (kind === 'send') { (state.removals = state.removals || []).push({ site, id: q.id }); rec(q); return send(page('Done', '<h1>Request received</h1><p>We will remove it.</p>')); }
      }
      if (['fake68', 'fake69', 'fake71'].includes(site)) {
        if (kind === 'optout') return send(page('Opt Out', '<h1>Opt Out</h1><form class="optform" action="/' + site + '/sent" method="get"><input name="fullname" id="user_name" placeholder="Full name"><input name="email" type="email" id="user_email"><input name="url" id="url" placeholder="Listing URL"><button class="send" type="submit">Send</button></form>'));
        if (kind === 'sent') { (state.removals = state.removals || []).push({ site, id: q.url }); rec(q); return send(page('Sent', site === 'fake71' ? '<div id="notices">Your removal request has been received.</div>' : '<div id="notices">Thanks, we will look at it.</div>')); }
      }
    }
    if (kind === 'ratelimited') { (state.hits = state.hits || []).push({ site, t: Date.now(), kind }); return send(page('Rate limited', '<div class="container"><h1>Slow down</h1><p>This IP address has been temporarily rate-limited. Please go back and try again after some time.</p><p>' + 'Meanwhile, read about our service and the many people who use it every day. '.repeat(20) + '</p><div id="survey">Take our survey</div></div>')); }
    if (kind === 'search' && /^fake(26|27|28|29|3\d|4[0-9]|5[0-9]|6[0-6])$/.test(site)) { // 0.4.3 behaviours
      (state.hits = state.hits || []).push({ site, t: Date.now() });
      const [first] = decodeURIComponent(parts[2] || '').split('_'), nat = /^nat/i.test(first), nathan = card(101, 'Nathan J Mc Allister', 44, ['Austin, TX'], 'Sarah Kowalski', site);
      if (site === 'fake27') return send(page('Results', '<div id="bot-check"><p>Please verify</p><div class="g-recaptcha"></div></div>' + results(site, first, '')));
      if (site === 'fake28') return send(page('Searching', `<div class="container"><h1>Searching for ${first}</h1><div class="progress"></div></div><script>setTimeout(function(){document.querySelector('.container').innerHTML=${JSON.stringify(nat ? nathan : '<div id="notfound">No records found</div>')}},14000)</script>`));
      if (site === 'fake29') return send(page('Searching', `<div class="container"><p>Searching…</p></div><script>setTimeout(function(){var c=document.querySelector('.container');c.innerHTML='<div data-key="q1">Is this your city?</div><button class="btn-primary" id="yes">Yes</button>';document.getElementById('yes').onclick=function(){c.innerHTML=${JSON.stringify(nat ? nathan : '<div id="notfound">No records found</div>')}}},3000)</script>`));
      if (site === 'fake65' || (site === 'fake66' && /^nat/i.test(first) && (state.gw66 = (state.gw66 || 0) + 1) === 1)) { res.writeHead(524, { 'content-type': 'text/html' }); return res.end(page('fake65.test | 524: A timeout occurred', '<h1>Origin timed out</h1><p>The origin web server timed out responding to this request.</p>')); }
      if (site === 'fake30') { state.busy30 = (state.busy30 || 0) + 1; if (state.busy30 === 1) { res.writeHead(503, { 'content-type': 'text/plain' }); return res.end('Service Unavailable'); } }
      if (site === 'fake37' || site === 'fake38') { await new Promise(r => setTimeout(r, 3000)); return send(page('Results', results(site, first, decodeURIComponent(parts[2] || '').split('_')[1] || ''))); } // slow: a tab is open on it while the test closes tabs
      const lastRaw = decodeURIComponent(parts[2] || '').split('_')[1] || '';
      if (site === 'fake41' || site === 'fake42') { if (site === 'fake42' || /\s/.test(lastRaw)) { res.writeHead(404, { 'content-type': 'text/html' }); return res.end(page('Page Not Found - Fake', '<h1>Hmm, this page doesn&rsquo;t exist.</h1><p>Let&rsquo;s get you back on track.</p>')); } return send(page('Results', results(site, first, lastRaw))); }
      const badge = '<div class="grecaptcha-badge" style="width:256px;height:60px;position:fixed;bottom:14px;right:-186px;visibility:hidden"><iframe src="/' + site + '/recaptcha/anchor" style="width:256px;height:60px"></iframe></div><textarea name="g-recaptcha-response" style="display:none"></textarea><input type="hidden" name="cf-turnstile-response" value="">';
      if (site === 'fake57' || site === 'fake58') {
        if (site === 'fake58' && !/human58=1/.test(req.headers.cookie || '')) return send(page('Just a moment...', `<form id="challenge-form"><p>Verify you are human</p><button type="button" id="iamhuman" onclick="document.cookie='human58=1;path=/';location.reload()">I am human</button></form>`));
        return send(page('Results', /\s/.test(lastRaw) ? '<div class="container">' + nathan + '</div>' : '<div class="container"><h2>No results found for ' + first + ' ' + lastRaw + ' in Austin, IL.</h2></div>'));
      }
      if (site === 'fake59') { const row = (id, nm, age, city, rel) => '<li data-id="' + id + '" class="rowx">' + card(id, nm, age, [city], rel, site) + '<div class="g-recaptcha" style="width:304px;height:78px"><iframe title="reCAPTCHA" src="/fake59/recaptcha/anchor" style="width:304px;height:78px;border:1px solid #999"></iframe></div><textarea name="g-recaptcha-response" style="display:none"></textarea><label><input type="checkbox" class="tick" data-fakecap="1" onchange="this.closest(\'li\').querySelector(\'textarea\').value=this.checked?\'tok999\':\'\'"> I am not a robot</label> <button type="button" class="rm" onclick="var t=this.closest(\'li\').querySelector(\'textarea\').value;if(!t){this.textContent=\'Captcha missing\';return}fetch(\'/fake59/removed?id=' + id + '\');this.textContent=\'Removed\'">Remove My Info</button></li>';
        return send(page('Records', '<h1>Search Results</h1><ul>' + (nat ? row(101, 'Nathan J Mc Allister', 44, 'Austin, TX', 'Sarah Kowalski') + row(102, 'Nathan McAllister', 71, 'Boise, ID', 'Ann McAllister') : '<li id="x">No people found</li>') + '</ul>')); }
      if (site === 'fake60') return send(page('Just a moment...', '<form id="challenge-form"><p>Verify you are human</p></form>'));
      if (site === 'fake61') return send(page('Loading', '<div class="container"><p>Please wait while we look this up.</p></div><script>setTimeout(function(){location.replace("/fake61/step2/' + encodeURIComponent(first) + '")},1800)</script>'));
      if (site === 'fake43') return send(page('People search', '<div class="container"><p>We could not find people named ' + first + ' Mc Allister in Austin, TX. Please use the search box above to run a new search. <a href="/">Back to the main page</a></p></div>' + badge));
      if (site === 'fake44') return send(page('People search', '<div class="container">' + nathan + '</div>' + badge));
      if (site === 'fake45') { if (parts[1] === 'search') { res.writeHead(302, { location: '/fake45/ratelimited' }); return res.end(); } }
      if (site === 'fake46') return send(page('People', '<div class="container"><h1>' + first + ' McAllister, 5</h1><p>' + first + ' McAllister, 44 Austin, TX Want to know more? Gain access to available contact information</p></div>'));
      if (site === 'fake48') return send(page('Start a Free Search', '<div class="container"><form id="f" onsubmit="return false"><input id="fn"><input id="ln"><button type="button" id="go" onclick="history.pushState(null,\'\',\'/fake48/other\')">Search</button></form><p>' + 'Find anyone, anywhere. '.repeat(8) + '</p></div>'));
      if (['fake49', 'fake50', 'fake51', 'fake52'].includes(site)) { if (site === 'fake49' || site === 'fake50' || site === 'fake51' || site === 'fake52') return send(page('Results', results(site, first, lastRaw))); }
      if (['fake35', 'fake53', 'fake54', 'fake55', 'fake56', 'fake36'].includes(site)) { if (site === 'fake36') return send(page('Results', results(site, first, decodeURIComponent(parts[2] || '').split('_')[1] || '')));
        return send(page('Searching', `<div class="container"><h1>Searching for ${first}</h1></div><script>setTimeout(function(){document.body.insertAdjacentHTML('beforeend','<div id="pay"><h3>Verify with a card</h3><p>A $0.30 authorization hold will be placed on your card.</p><label>Email<input name="email"></label><label>Full Name on Card<input name="holder" autocomplete="cc-name"></label><label>Credit Card Number<input name="cardnumber" autocomplete="cc-number" placeholder="Credit Card Number"></label><label>Expiration<input name="exp" placeholder="MM/YY" autocomplete="cc-exp"></label><label>CVV<input name="cvv"></label><label>Billing Zip<input name="billingzip"></label></div>')},1500)</script>`)); }
      if (site === 'fake39') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('Too many requests!!'); }
      if (site === 'fake40') return send(page('Start a Free Search Here', '<div class="container"><h1>Start a Free Search Here</h1><form id="f" onsubmit="return false"><input id="fn" name="fn"><input id="ln" name="ln"><button type="button" id="go">Search</button></form><p>Find people, phone numbers and addresses across public records. ' + 'More text. '.repeat(10) + '</p></div>'));
      if (site === 'fake31') { res.writeHead(503, { 'content-type': 'text/plain' }); return res.end('Service Unavailable'); }
      if (site === 'fake34') return send(page('Closed', '<h1>This Website Has Permanently Closed</h1><p>Thank you for your support over the years.</p>'));
      return send(page('Results', results(site, first, decodeURIComponent(parts[2] || '').split('_')[1] || '')));
    }
    if (kind === 'search') {
      const [first, last] = decodeURIComponent(parts[2] || '').split('_');
      if (site === 'fake3' && !/human=1/.test(req.headers.cookie || ''))  // bot wall until a person clicks
        return send(page('Just a moment...', `<form id="challenge-form"><p>Verify you are human</p><button type="button" id="iamhuman" onclick="document.cookie='human=1;path=/';location.reload()">I am human</button></form>`));
      if (site === 'fake18') return send(page('Results', /^nat/i.test(first) ? `<div class="record"><h4 class="nm">Nathan J McAllister</h4><ul class="places"><li>Austin, TX</li></ul><a class="view" href="/fake18/p/1">View</a></div><div class="record"><h4 class="nm">Nathan McAllister</h4><ul class="places"><li>Austin, TX</li><li>Dallas, TX</li></ul><a class="view" href="/fake18/p/2">View</a></div>` : '<div id="notfound">No records found</div>'));
      if (site === 'fake19') return send(page('Results', /^nat/i.test(first) ? `<div class="record"><h4 class="nm">Nathan J Mc Allister</h4><span class="age">Age 44</span><ul class="places"><li>Austin, TX</li></ul><p class="rel">Related to: Sarah Kowalski</p><a class="view" href="/fake19/p/${encodeURIComponent(first + '-' + last)}">View</a></div>` : '<div id="notfound">No records found</div>'));
      if (site === 'fake20') return send(page('Results', '<main><h2>Search</h2><p>Sorry – no results found for that search. Please try again with a different spelling or fewer words, or browse the site by category instead of searching for a particular name.</p></main>'));
      if (site === 'fake5') return send(page('Redesigned', '<main><p>We have a brand new look!</p><p>' + 'lorem ipsum '.repeat(40) + '</p></main>'));
      if (site === 'fake4') return send(page('Lookup', /^nat/i.test(first) ? `<ul><li class="person"><a href="/fake4/p/9">Nate Mc Allister, 12 N Oak St, Austin TX 78701 – (555) 123-4567</a></li><li class="person"><a href="/fake4/p/10">Nancy Allister, Tulsa OK</a></li></ul>` : '<p>No results found</p>'));
      return send(page('Results', results(site, first, last)));
    }
    if (kind === 'optout') return send(page('Opt out', `<h1>Opt Out</h1><form class="optform" action="/${site}/sent" method="get">
      <input name="fullname" id="user_name" placeholder="Full name"><input name="email" type="email" id="user_email"><input name="url" id="url" placeholder="Listing URL">
      <div class="g-recaptcha"><textarea name="g-recaptcha-response" style="display:none"></textarea><button type="button" id="notrobot" onclick="this.previousElementSibling.value='tok123';this.textContent='✓'">I'm not a robot</button></div>
      <button class="send" type="submit">Send</button></form>`));
    if (kind === 'sent') {
      const sub = Object.fromEntries(u.searchParams); state.submissions.push(Object.assign({ site }, sub));
      if (!sub['g-recaptcha-response']) return send(page('Error', '<p>Captcha missing</p>'));
      return send(page('Sent', `<div id="notices">Your removal request has been received. Please check your inbox for a confirmation email.</div>`));
    }
    if (kind === 'confirm') { const id = u.searchParams.get('id'); ['fake1', 'fake2'].forEach(s => state.removed.add(s + ':' + id)); return send(page('Confirmed', '<div id="notices">Your request has been confirmed.</div>')); }
    if (kind === 'p') return send(page('Profile', '<h1>Profile ' + parts[2] + '</h1>'));
    send(page('Not found', 'nope'), 404);
  });
  return new Promise(r => server.listen(port, '127.0.0.1', () => r({ server, state, base: `http://localhost:${port}` })));
}
