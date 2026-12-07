# Unlist

A free, open-source, do-it-yourself alternative to DeleteMe, Incogni and Aura. Unlist finds where your
family's names, phone numbers and addresses are published by people-search sites and data brokers, and
gets them taken down. It runs on your own computer. There is no server, no account and no tracking.

## Quick start (Chrome)

Takes about five minutes. Works in Chrome on Mac or Windows.

### 1. Download Unlist

Download the Unlist zip file and unzip it. You get a folder named **unlist**.

### 2. Open the Extensions page

In Chrome, type `chrome://extensions` in the address bar and press Enter.

![Open the Extensions page](docs/setup/1-extensions-page.jpg)

### 3. Turn on Developer mode

Switch on **Developer mode** (top right). Three new buttons appear.

![Turn on Developer mode](docs/setup/2-developer-mode.jpg)

### 4. Load Unlist

Click **Load unpacked**. Open the **unlist** folder, then **dist**, select **extension-chrome** and click **Select**.

![Load Unlist](docs/setup/3-choose-folder.jpg)

### 5. Open Unlist

Click the green Unlist icon in the Chrome toolbar. If you don't see it, click the puzzle-piece icon and choose Unlist.

![Open Unlist](docs/setup/4-open-unlist.jpg)

### 6. Add a person

Click **Add the first person**. Enter the name, birth year, email, and current and past addresses, then click **Save**.

![Add a person](docs/setup/5-add-person.jpg)

### 7. Start the scan

Click **Start scan**. Unlist opens a second window and searches for you. Leave that window alone until it finishes.

![Start the scan](docs/setup/6-start-scan.jpg)

### 8. Remove your listings

On the Scan page, press **Test first** on a listing to check the form, then **Remove**. Solve any puzzle the site shows, and click the link in any confirmation email.

### Updating

Replace the **unlist** folder with the new one, open `chrome://extensions` and click the reload arrow on the Unlist card. Your saved people and results stay.

### Good to know

- Everything you type stays in your browser. No account, no server.
- Unlist never pays for anything, never solves puzzles for you and never reads your email.
- A removal counts as done only when a later scan no longer finds the listing. Scan again after a few days.

---

# More detail

## What it does

- **Scans automatically.** The browser extension opens 54 people-search sites (plus any site in the list
  with a search link) in a second window, searches every spelling of each family member's name, and reads
  the results.
- **Fuzzy matching.** "McAllister" is also "Mc Allister", "Mcallister" and "MacAllister"; O'Brien / OBrien; Smith-Jones /
  Smith Jones; Nathan / Nate. A listing counts as a match only when something besides the name agrees:
  age, town, street, phone number or a relative who is in your family list.
- **Removes automatically.** For each listing you confirm, Unlist opens the site's opt-out form, fills it
  in and submits it. One request to a parent company (PeopleFinders, Spokeo, Whitepages…) also covers its
  sister sites.
- **Highest risk first.** Sites that show a home address or phone number to anyone for free are scanned,
  listed and removed first.
- **Proves it.** A listing is marked "removed" only when a later scan no longer finds it. Unlist reminds
  you to scan again after 3 days and after 2 weeks, then every few months.
- **One-click emails** for brokers that accept deletion requests by email, and **guided steps** for
  everything that cannot be automated: search engines and maps, social media, marketing brokers, credit
  freezes, public records.
- **Optional search-engine check.** Bing and DuckDuckGo refuse automated tabs, so this is not part of the scan. A button on the
  Scan screen opens a visible tab and searches `"Your Name" (site:a.com OR site:b.com …)` for up to 6 sites at a time (sites without
  a readable search page, or whose direct scan failed). You may have to pass the engine's check there. It stops at the first page it
  cannot read. A site counts as "nothing indexed" only when the engine served a recognisable results page or an explicit "no results"
  page, and a search result is evidence of a listing, not proof. For sites without a recipe, each site's page also has plain
  Bing / Google / DuckDuckGo links you open yourself.
- **Filter and sort the scan.** The summary tiles are buttons: click one to show only that status, click again to clear. Filter by
  person, risk tier, automatic or manual removal and site name, and sort by risk, site, person, status or last scan. The choices are kept
  (not in a private session). "Sites no longer operating" counts each site once, not once per person.
- **Payment walls.** Some sites show results only after asking for a payment card ("authorization hold"). Unlist recognises the
  card form, stops, never types into it and lists the site under "Asks for a payment card": do not pay, use the opt-out form or an
  email.
- **A private session.** One switch (Family or Tools) keeps everything in memory for the tab: nothing is saved, no
  reminders are set, and closing or refreshing the tab erases it. Backup export still works.
- **An optional extended email list** of about 1,000 more data brokers that publish no listings. Opt-in, in the Email
  blitz: BCC batches you send from your own mail app, containing only your name and email address. The addresses
  come from open community lists and are untested.
- **A family safety plan**: the 17 steps beyond opt-outs, in the order that does most to keep a home
  address private.
- **Sends "do not sell or share"** (Global Privacy Control) to every site you visit, if you switch it on.

## Install

### The extension (scans and removes automatically)

Chrome, Edge, Brave or any Chromium browser, on a computer:

1. Unzip the download.
2. Open `chrome://extensions` (in Edge: `edge://extensions`).
3. Switch on **Developer mode**.
4. Press **Load unpacked** and choose the `dist/extension-chrome` folder.
5. Click the Unlist icon in the toolbar.

To hand it to friends and family, send them the zip and these five steps. For a one-click install you can
publish `dist/extension-chrome` to the Chrome Web Store under your own developer account; nothing in the code
needs to change.

### Install in Firefox

Firefox 128 or newer. The Firefox build is made together with the Chrome one: `dist/extension-firefox/` and
`dist/unlist-firefox.zip` (the zip has `manifest.json` at its root).

1. Open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on…** and pick
   `dist/extension-firefox/manifest.json`. This lasts until Firefox restarts.
2. For a permanent install, sign `dist/unlist-firefox.zip` for free as an unlisted add-on at addons.mozilla.org
   (Developer Hub → Submit a New Add-on → "On your own"), then install the `.xpi` you get back.
3. Firefox does not grant site access at install. On the first scan, Unlist shows a card ("Firefox needs your permission
   to read the people-search sites"); click its button and allow.

The Firefox build has been checked statically (`tools/check-firefox.mjs`, run by the build) but has not been run in
Firefox by the author. Where Firefox cannot register the page-level Global Privacy Control flag, only the header is sent.

### Safari

Not built. It would need Apple's converter on a Mac with Xcode (`xcrun safari-web-extension-converter dist/extension-chrome`),
and an Apple Developer account to share the result.

### The single web page (guided mode only)

Open `dist/unlist.html` in any browser, phone included. A plain web page is not allowed to read other
websites, so this version cannot scan or submit forms. It gives the search links, steps, emails, score
and safety plan. You can host it anywhere (GitHub Pages, Netlify, a NAS) or email the file.

## What needs you

Unlist never solves a CAPTCHA, never bypasses a "checking you are human" page, and never reads your
mailbox. When a site asks for one of those, Unlist stops, shows a bar at the top of that site's page, and
continues once you have done it. That is deliberate:

- it keeps the request honest (the person the data is about is making it),
- it is why sites do not block Unlist the way they block removal robots running in data centres,
- it takes a few seconds per site.

Other limits:

- Search-engine results are evidence of a listing, not proof, and an empty result does not mean a site is clean: the site itself was not read.
- "Requested" is not "removed". Scan again to find out.
- When a site is redesigned, Unlist says "could not be read", never "clean". Update the recipes or do that
  site by hand.
- Sites without a recipe (BeenVerified, Intelius, TruthFinder and the other PeopleConnect brands,
  ThatsThem, Radaris…) are scanned by reading their search page where possible and removed with guided
  steps. PeopleConnect in particular rejects requests that do not come from the person.
- Listings come back when brokers buy new records. Property deeds, court files and voter rolls cannot be
  removed, only limited; the safety plan covers them.
- Firefox and phones are not supported by the extension.

### What changed in 0.4.19

- The one-person page reader works whatever the capitalisation and drops menu words in front of the name.

### What changed in 0.4.18

- PrivateReports and its six sister sites (PeopleSearcher, PublicSearcher, MugshotLook, SecretInfo, TruthRecord, WeInform) are listed under "Paid search sites": their search asks for a payment card, so Unlist does not search them; each has its own opt-out button.
- Kids Live Safe and its six sister sites are searched with their real name search (you pass the robot check, Unlist reads the results) instead of the opt-out page.

### What changed in 0.4.17

- A changed page layout that shows one person ("Name, age, City, ST") is read as a real listing and scored like any other, instead of "confirm by hand".
- Clustal now redirects to Nictusa and is grouped with it.

### What changed in 0.4.16

- Layout: the header bar lines up with the page at every window size; phone widths tidied.

### What changed in 0.4.15

- Five more sites from DuckDuckGo's definitions (commit 8b563da): MyLife, Nictusa, Public Information Services, Quick Public Records, and Glad I Know. Glad I Know is search-only; its removal is guided, because the imported removal steps prepare a CAPTCHA for automatic solving, which Unlist never does.
- The summary lists each company's mirror sites (same records under another address) under its group.

### What changed in 0.4.14

- PeopleFinders: the opt-out page has two identical "Next" buttons; Unlist presses the first.
- Whitepages: the state is picked from the page's own dropdown list when it is offered there.
- Paid search sites: "Opt out" also opens the form while removal test mode is on (Unlist never submits these forms).

### What changed in 0.4.13

- PeopleFinders: the first page of its opt-out changed; Unlist no longer stops there and finds the "Next" button by its label if needed.
- Family form: name on one row, birth month / day / year on the next.

### What changed in 0.4.10 – 0.4.12

- **Paid search sites – one opt-out each.** Fifteen look-alike sites (PrivateReports, SealedRecords, PeopleSearchUSA, CheckSecrets, PersonSearchers and others; operators named in their policies are Truth Now LLC and Private Records LLC) each have their own removal form at `/api/helper/optOutLight/search`, and a request applies to that one site only. Each site now gets its own row and its own "Opt out" button: Unlist opens that site's form with "Remove My Information" selected and fills it by label; you solve the puzzle, press Submit and click the emailed link. The eight sites that charge for a search are no longer searched. These forms have not been tested against the live sites.
- Optional birth month and day in Family, for forms that ask for a full date of birth.
- "Quick scan complete" card with "See results" and "Continue with deep scan" (the deep scan does not repeat searches already done).
- Summary groups listings by the company whose form removes them, with one button per company.
- Sister sites share one row in "Asks for a payment card" and "Same company and page".
- A pasted listing address is checked (right site, real page) before a removal starts.
- Fixes: edited details (email, address, birth year) are used at once; PeopleFinders "Next" button; Whitepages state and Listing URL; Spy Dialer street.
- The Chrome build folder is `dist/extension-chrome`.

### What changed in 0.4.9

Removal can now be tested safely. No removal has been sent to a real site by this project; test with the dry run first.

- **Test first – nothing is sent** (next to "Remove automatically"), and a Tools setting "Removal test mode (never press the final Send button)". A dry run opens the site, finds the listing, fills fields and ticks boxes, then stops before the final submit. The submit control is outlined with "Unlist would press this" and the page blocks submit events. A step Unlist cannot classify as "sends / does not send" after personal data was entered stops the run and says so.
- **What Unlist would send** panel per listing: every field (label, name, value), ticks, the chosen record, the confirmation address and the control. Values the recipe invents are flagged amber.
- **What happened**: a step log for every run (dry or real), included in the scan report under "Removal runs" (scrubbed, domains kept).
- Emailed link: after the form is sent the listing waits for the confirmation email; remaining steps run only when you paste the link.
- Child sites use the parent's own listing address; if none was found, Unlist says to remove it on the parent first.
- A real removal acts on the exact confirmed listing (its saved address and record), never "the first result".
- Success needs evidence (the recipe's expected text or address); otherwise "Sent, but the site did not show a confirmation – check the tab".
- "Remove all" stays off until one test or removal has been answered "Looks right"; the first real removal on each site asks once.
- Scan: Cloudflare "you have been blocked" pages are reported as a block; "Redirected to another website" and empty pages are retried once; every unsure row carries diagnostics.

### What changed in 0.4.6

- New look: a left icon bar, white cards, coloured tiles, half-ring gauges, and a light/dark switch (kept in your settings).
- Scan: one short intro, one row of tiles (Found, Possible, Clean, Needs you, Can't be checked, Not scanned yet; Removal requested and Removed appear when above zero), and after a scan a short story per person. "Show all sites" opens the full table.
- "Not scanned yet" rows no longer say "scanned and not found": every row's text now comes from the same rule as its section.
- A site that answers "Origin timed out" or a 502/503/504 is tried again later in the scan, and then reported as "The site is not responding right now – try again later".
- Private mode is gone. "Erase everything from this computer" (Family and Tools) removes all saved data after a confirmation.
- Reports for human, unsure and not-found rows carry a small scrubbed `diag` line (no names or places).

### What the bar says (0.4.5)

Every tab Unlist opens or drives shows the same bar at the top, in one of four moods: calm blue "Unlist is working – nothing for you to do",
amber "Unlist needs you: …" (only for a check you can actually see), grey "finished – you can close this tab", and indigo "guide" on a page
you opened yourself. Buttons: Stop / Skip this site, There is no check here, Close tab, Try again, Back to Unlist, Wrong? (one-tap feedback
stored on this computer only, scrubbed in the report). On a page you work through by hand, "I sent the removal request" plus a More menu
records what happened; it is your report, and Unlist shows "Removed" only after a scan no longer finds the listing.

- A page that says "not found" is never "no results": the next spelling is tried, and a surname with a space or hyphen is searched in its compact form first.
- An invisible reCAPTCHA badge or script is not a human check. A visible check is, unless the results are already readable (some sites put a box next to each result; it only gates removal, and Unlist never ticks it).
- `tuning.familyScan = "parent-only"` (data/sources.json): one representative per company family is read per person; sisters show "same company – checking it is enough".
- data/recipe-overrides.json holds Unlist's own additions on top of the imported recipes (pre-steps per family, page guidance for the bar), so a recipe re-import never loses them.

## How it works

```
index.html, css/, js/app.js     the app (dashboard, family, sweep, sources, email blitz, tools)
js/variants.js                  name / phone / address spellings and fuzzy text matching
js/match.js                     decides whether a listing is you (evidence, not just the name)
js/pirlib.js                    builds search URLs from a recipe
js/engine.js                    drives broker tabs: scan, human checks, opt-out, verification
js/scanui.js                    the Scan screen and listing cards
js/plan.js                      the safety plan screen
ext/pir.js                      runs inside a broker page: reads results, fills forms, shows the bar
ext/background.js               toolbar button and reminders
ext/gpc.js                      Global Privacy Control flag
data/sources.json               every site: links, steps, emails            (edit this)
data/priority.json              which sites matter most, and why            (edit this)
data/plan.json                  the safety plan                             (edit this)
data/recipes.json               automation recipes                          (generated by the importer)
data/brokers-extended.json      extended email list, optional               (generated by the importer)
tools/build.mjs                 validate everything, build dist/
tools/import-recipes.mjs        import recipes from DuckDuckGo's open definitions
tools/import-broker-emails.mjs  import the extended email list from open community lists
test/                           fake broker sites and an end-to-end test of the extension
docs/                           the research behind the choices
```

The extension asks for access only to the people-search sites it has instructions for (97 site patterns).
The optional Global Privacy Control switch asks for wider access because it has to add a header on every
site.

### Where the recipes come from

DuckDuckGo publishes, under Apache-2.0, the step-by-step definitions its own removal product uses for each
broker: which URL to search, which parts of the page hold a name, age and address, which form removes a
listing. They are the only openly licensed set that is maintained by a team and tested against the live
sites. Unlist imports those definitions **as data** (`data/recipes.json`, see `NOTICE`). The code that
runs them is Unlist's own, written for this project; no DuckDuckGo code is included.

The importer refuses any recipe whose page script touches the network, cookies or storage.

## Keeping it up to date

### The list of sites

Every site is one entry in [`data/sources.json`](data/sources.json):

```json
{
  "id": "examplesearch",
  "name": "Example Search",
  "domain": "examplesearch.com",
  "category": "people-search",
  "searchUrl": "https://www.examplesearch.com/name/{first}-{last}/{city}-{state}",
  "searchUrlPhone": "https://www.examplesearch.com/phone/{phone}",
  "searchUrlAddress": null,
  "optOutUrl": "https://www.examplesearch.com/opt-out",
  "method": "form",
  "privacyEmail": "privacy@examplesearch.com",
  "requires": ["email-confirm", "captcha"],
  "steps": ["Search for yourself…", "Open the opt-out page…"],
  "processingTime": "24–72 hours",
  "coveredBy": null,
  "relists": true,
  "notes": "Anything people should watch out for.",
  "sourceUrl": "https://where-you-verified-this.example",
  "confidence": "high"
}
```

- `category`: `search-engine`, `people-search`, `background-check`, `phone-lookup`, `address-lookup`,
  `universal`, `marketing-broker`, `social`, `public-record`.
- `searchUrl`, `searchUrlPhone` and `searchUrlAddress` (optional; reverse-address page, tokens `{street} {city} {state} {zip}`, only where the site documents such a URL) are the search pages; the last two are used for entries without a name.
- URL tokens: `{first} {last} {fullname} {street} {city} {state} {zip} {phone} {email}`. In the path they are
  lower-cased and hyphenated; after `?` they are URL-encoded. If a value is missing the link falls back to
  the site's home page.
- `coveredBy`: id of another entry whose opt-out also removes you here (e.g. TruthFinder → Intelius /
  PeopleConnect).
- `method: "email"` (or any marketing broker with a `privacyEmail`) is shown as a one-click email request.

`data/sources.json` may also hold a top-level `tuning` object: `familyDelay` (`[min, max]` milliseconds between requests to one site
family, or an object keyed by family name with a `default`; PropertyRecord and InfoTracer are set to 25-40 s) and `retryAfter`.

After editing, bump `version` at the top of the file and run:

```bash
node tools/build.mjs
```

This validates every data file and regenerates `dist/extension-chrome/` and `dist/unlist.html`. No dependencies.

People who already have a copy can update without reinstalling: **Tools → Update the list of sites → Load
sources.json**.

### The automation recipes

```bash
git clone --depth 1 https://github.com/duckduckgo/apple-browsers
node tools/import-recipes.mjs apple-browsers/SharedPackages/DataBrokerProtectionCore/Sources/DataBrokerProtectionCore/BundleResources/JSON
node tools/build.mjs
```

Then reload the extension on `chrome://extensions`. Do this every month or two, or when several sites
start reporting "could not be read". You can also write a recipe by hand for a site that has none; the
format is the same and `test/make-fixtures.mjs` has small examples.

### The extended email list

```bash
node tools/import-broker-emails.mjs path/to/broker_emails.json
node tools/build.mjs
```

Keeps only entries with a redistributable licence (MIT, CC0, Unlicense, Apache, CC-BY) and a privacy or generic
mailbox; drops personal, gov/edu and free-mail addresses and sites already in `data/sources.json`. The build
works without this file; the section then simply does not appear. Attribution is in `NOTICE`.

### Priorities and the safety plan

`data/priority.json` maps a site's domain to a tier (1 = shows a home address or phone number free) with
the reason. `data/plan.json` holds the safety plan. Both are plain text and are checked by the build.

## Tests

Unit tests (matching, name-less entries, de-duplication) need only Node:

```bash
node test/unit.mjs
```

The unit test also lists which of the real recipes can only run with you present (a CAPTCHA at the top of the search step, or an emailed code).

End-to-end:

```bash
S=$(mktemp -d)
node test/make-fixtures.mjs http://localhost:8377 $S
node tools/build.mjs --test --sources $S/sources.json --recipes $S/recipes.json --out $S/dist
node test/e2e.mjs $S/dist/extension-chrome
```

Needs Playwright with Chromium. The test loads the built extension, scans five fake broker sites (one
with a human check, one redesigned, one without a recipe), removes a listing through a form with a
CAPTCHA and an email confirmation, and re-scans to verify. It checks, among other things, that nothing
is submitted before the CAPTCHA is solved and that a blocked site is never reported as clean.

The recipes for real sites are not exercised by this test. They can only be checked from an ordinary
home browser, which is where the extension runs.

## Research

- `docs/research-open-source.md`: survey of 33 open-source removal tools and lists, and what was learned
  from them.
- `docs/research-priorities.md`: who feeds whom, broker families, what each site exposes, evidence on
  what works, the legal levers, and the safety action list.
- `docs/research-tiers.json`: the full tier table that `data/priority.json` is drawn from.

Much of this research rests on search summaries and public GitHub datasets, because most broker and
government sites could not be opened from the research environment. Each claim is marked with how it was
obtained.

## Disclaimer

Not legal advice. Opt-out procedures change frequently and some entries are marked low-confidence; each
links to its source. If someone is a danger to you, start with the first item in the safety plan, not
with this tool. MIT licensed, no warranty.

## License

Unlist is released under the [MIT License](LICENSE). It includes third-party data under other open licences
(Apache 2.0, MIT and others) – see [NOTICE](NOTICE) and [LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt).
