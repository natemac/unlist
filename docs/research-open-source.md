# Open-source landscape: data-broker / people-search removal tools

Survey date: 2026-12-05. Every repo below was shallow-cloned and read (README, data files, key source). "Last commit" is the HEAD date of the default branch at clone time. DuckDuckGo PIR is excluded as requested.

## 1. Summary tables

### 1a. Tools that automate or assist opt-outs

| Project | License | Last commit | Approach | Brokers (in repo) | CAPTCHA / bot wall | Email confirmation | Removal verification |
|---|---|---|---|---|---|---|---|
| [stephenlthorn/auto-identity-remove](https://github.com/stephenlthorn/auto-identity-remove) | MIT | 2026-11-30 | Node CLI + Playwright. 48 hand-written definitions in `brokers.js` (30 direct-form, 5 search-form, 4 email, 9 manual) plus a heuristic "generic runner" over ~490 URLs | 48 explicit + ~490 generic | Paid CapSolver API (reCAPTCHA v2/v3, hCaptcha, Turnstile, AWS WAF); detect-only for DataDome, Arkose, PerimeterX, Akamai; otherwise waits up to 3 min for the user in a visible window. Init-script stealth, non-headless UA | Parses `.eml` files, matches sender to broker, checks DKIM/SPF result, opens the link in a host-guarded page; otherwise lists "awaiting email confirm" | `aidr verify` re-runs the broker search; counts a removal only if a listing was seen before and is gone; email/manual brokers are "unverifiable" |
| [drumandbytes/delistd](https://github.com/drumandbytes/delistd) (formerly Eraser; `drumandbytes/eraser` is the same repo) | MIT | 2026-12-04 | Go binary with local web UI. Sends GDPR/CCPA emails from the user's own SMTP account, reads replies over IMAP, classifies them, re-sends every 25 days. Optional chromedp form filler | 1,218 (1,002 with email, 858 with opt-out URL; 897 US / 208 EU / 113 global) | Detects CAPTCHA type only; tells the user to solve it in the open Chrome window | `delistd confirm` clicks links from broker mail | None on the broker site; relies on reply classification (`success`, `no_data_held`, `rejected`, `form_required`, `bounced`) |
| [n0doubt/eraser](https://github.com/n0doubt/eraser) | README says MIT, no LICENSE file | 2026-01-19 | Snapshot of the original Eraser that Delistd forked | 764 | as above (older) | as above | as above |
| [danieljustus/symaira-eraseme](https://github.com/danieljustus/symaira-eraseme) (PyPI `openeraseme`, deprecated name) | Apache-2.0 | 2026-12-04 | Rust CLI + SwiftUI macOS app + MCP server. Email requests, deadlines, reminders, DPA complaints; web forms are previews and manual tasks | 1,279 registry YAMLs (712 email-first, 567 web-form-first) | Schema has a `solve_captcha` step (CapSolver), but 5 files carry a `NEEDS_RESEARCH` placeholder site key; browser execution is not built in | Inbox triage | Keyword-based reply triage per broker |
| [Blake104/OptOut](https://github.com/Blake104/OptOut) (PyPI `optout`) | AGPL-3.0-only (pyproject; no LICENSE file) | 2026-05-12 | Python CLI + Playwright, YAML step recipes, headed real Chrome with a persistent profile | 5 (BeenVerified, MyLife, Radaris, Spokeo, Whitepages) | No solver and no stealth by design: `prompt_user` step; the persistent profile keeps the clearance cookie | `email_verify` step pauses for the user | `optout monitor` re-scans and re-queues re-listings |
| [muzamil-dev/leave-me-on-a-deserted-island](https://github.com/muzamil-dev/leave-me-on-a-deserted-island) ("Scrubbed") | README badge says MIT, no LICENSE file | 2026-06-03 | Docker: Express API + React dashboard + Playwright runner under xvfb; YAML recipes (`search_steps`, `find_indicator`, `steps`, `success_indicator`) | 12 | playwright-extra stealth; paid 2captcha or CapSolver | `imapflow` listener auto-clicks links | Cron re-run of the scout phase (`recheck_days`) |
| [Enthropic-Data-LLC/data-removal](https://github.com/Enthropic-Data-LLC/data-removal) | MIT | 2026-05-29 | Python CLI + Playwright, one module per broker, confidence scoring of matches | 10 | `playwright-stealth`; visible-browser fallback, 300 s manual CAPTCHA timeout. README lists Cloudflare/reCAPTCHA on at least 7 of 10 | Manual | Monitoring re-scan |
| [kevinl95/Privotron](https://github.com/kevinl95/Privotron) | MIT | 2025-09-03 | Python + Playwright (always headed), YAML recipes | 3 (+1 example) | None; `prompt_user_to_select_record` pauses for the human | None | None |
| [moderatedan/databrokeroptout](https://github.com/moderatedan/databrokeroptout) | MIT | 2026-07-21 | Zero-dependency Python/tkinter checklist: copies an "info pack" to the clipboard, opens the opt-out page, drafts `mailto:` requests, schedules re-checks | 40 (`brokers.json`) | Human does every form. README: "does *not* headlessly auto-submit forms… 'fully automatic' tools silently fail" | Human marks status | Human, prompted by `recheck_days` (30 to 120) |
| [AnalogJ/justvanish](https://github.com/AnalogJ/justvanish) | MIT | 2023-02-25 | Go CLI meant to email CCPA/GDPR templates. **Sending is hard-coded off**; SMTP keys are ignored | 650 org YAMLs from CA registry, Vermont registry and Privacy Rights Clearinghouse exports dated 2022-06-28 | n/a | n/a | n/a |
| [visible-cx/databroker_remover](https://github.com/visible-cx/databroker_remover) | MIT | 2025-12-09 | Hosted Next.js app: verifies the user's email, then sends templated emails through the operator's AWS SES, CC'ing the user; one run per 45 days | "60+" names; **addresses are not in the repo** (env var `VITE_COMPANIES`) | n/a | n/a | None |
| [opt-out-eu/opt-out](https://github.com/opt-out-eu/opt-out) (YourDigitalRights.org) | GPL-3.0 | 2026-08-14 | Next.js site drafting GDPR/CCPA erasure and access emails, 26 languages, reminder/escalation templates. Company list comes from a keyed API | not in repo | n/a | n/a | Follow-up emails |
| [onerep-privacy/yourcontrol](https://github.com/onerep-privacy/yourcontrol) | MIT | 2025-01-24 | **MV3 Chrome extension**, permissions `activeTab` + `sidePanel` only. Side panel shows a markdown guide beside the broker page. No content script, no form filling | 33 non-public brokers | n/a | n/a | None |
| [thumpersecure/opt-out-manual-2026](https://github.com/thumpersecure/opt-out-manual-2026) | Unlicense | 2026-11-22 | Offline PWA checklist; progress in localStorage; pre-filled removal emails; CI validator for `data.js` | 425 (28 detailed, 144 people-search, 253 brokers) | n/a | n/a | Human re-check |
| [yaelwrites/Big-Ass-Data-Broker-Opt-Out-List](https://github.com/yaelwrites/Big-Ass-Data-Broker-Opt-Out-List) | **CC BY-NC-SA 4.0** | 2026-10-31 | Hand-maintained markdown guide with priority tiers and flags for ID, phone call, payment | 52 headings, 44 people-search | Notes them per site | Notes per site | Advises repeat checks |

### 1b. Datasets

| Dataset | License | Date | Contents | Usable in a free tool? |
|---|---|---|---|---|
| Delistd `data/brokers.yaml` | MIT | 2026-12-04 | 1,218 brokers: `email`, `website`, `opt_out_url`, `region`, `category`, optional `countries`, `parent`, `verification`, dated notes recording bounces | **Yes; best-maintained email list found** |
| symaira-eraseme `registry/brokers/**` | Apache-2.0 | 2026-12-04 | 1,279 YAMLs with jurisdictions, laws, method, reply keywords | Yes, with care. For domains also in my file, 517 of 579 email endpoints match and 62 differ. Web-form selectors look unverified |
| thumpersecure `docs/data.js` | Unlicense | 2026-11-22 | 425 sites with opt-out URL, method, notes; 53 carry an email | Yes |
| datenanfragen/data `companies/*.json` | CC0-1.0 | 2026-11-29 | 3,089 EU-scope companies (2,978 with email), `webform`, `needs-id-document`, `quality`; GDPR templates; supervisory authorities | Yes. Only 68 `addresses`, 30 `credit agency`, 350 `ads`; mostly Germany |
| JustVanish `data/sources/*.csv` | MIT repo; CA/VT rows are public records; the PRC CSV has no stated upstream licence | 2022-06-28 (VT rows are a 2021 export) | CA Attorney General registry (484 rows), Vermont registry (278 rows, mis-named "virginia"), PRC list (231 rows) | CA/VT yes, but stale; many emails are named employees |
| [the-markup/investigation-data-broker-lobbying](https://github.com/the-markup/investigation-data-broker-lobbying) | none stated | 2021-07-16 | Older copies of the CA and VT registries | Public-record content only |
| The Markup opt-out URL list (copy in auto-identity-remove `data/markup-brokers.csv`) | not stated there | Jan 2023 | 494 opt-out page URLs, no emails | Inspiration; that repo calls it "increasingly stale" |
| [optery/optery-data-brokers-directory](https://github.com/optery/optery-data-brokers-directory) | **CC BY-NC-SA 4.0** | 2026-04-21 | 956 brokers: 807 emails, 509 opt-out URLs, 118 guides; 386 people-search, 285 marketing, 127 B2B | Only non-commercial + attribution + share-alike. Not merged into my file |
| [dmarti/smmd](https://github.com/dmarti/smmd) | CC BY 4.0 | 2026-06-27 | Meta-directory of surveillance-marketing companies | Cross-check only, no contacts |
| [caprivacy/caprivacy](https://github.com/caprivacy/caprivacy) | MIT | 2022-09-19 | 229 consumer companies' CCPA links (not brokers) | Marginal |
| [glamrock/data-brokers](https://github.com/glamrock/data-brokers) | CC0 | 2019-03-13 | Old markdown list | No (stale) |
| [troy/simpleoptout](https://github.com/troy/simpleoptout) | none stated | 2026-01-25 | Deep links to opt out of data sharing by 100+ consumer companies | Inspiration |
| [jdm-contrib/jdm](https://github.com/jdm-contrib/jdm) | MIT | 2026-12-05 | Account-deletion links, not brokers | Out of scope |
| California registry (CalPrivacy) | public record | live | `https://cppa.ca.gov/data_broker_registry/registry.csv` is what auto-identity-remove fetches (`lib/feeds.js`). **Blocked from this sandbox; no GitHub mirror of the 2025/2026 file found** | Yes, fetch at build time |
| Vermont / Texas / Oregon registries | public record | live | auto-identity-remove notes Vermont no longer offers a file export and Texas and Oregon have none. No GitHub mirror found | Manual scrape only |

### 1c. Global Privacy Control reference code

| Project | License | Last commit | How it sends the signal |
|---|---|---|---|
| [privacy-tech-lab/gpc-optmeowt](https://github.com/privacy-tech-lab/gpc-optmeowt) | MIT | 2026-12-02 | MV3. Static `declarativeNetRequest` rule `modifyHeaders` sets `Sec-GPC: 1` on all resource types (`src/rules/universal_gpc_rules.json`); a second ruleset removes it for excluded domains. DOM: service worker registers a `document_start` content script that injects a web-accessible script doing `Object.defineProperties(Navigator.prototype, {globalPrivacyControl: {get: () => true, configurable: true, enumerable: true}})` |
| [optery/optery-gpc-chrome-extension](https://github.com/optery/optery-gpc-chrome-extension) | MIT | 2026-09-10 | MV3. DNR rules in `public/rules.json` (shipped disabled, toggled at runtime); `injectScript.js` defines `navigator.globalPrivacyControl` |
| [duckduckgo/duckduckgo-privacy-extension](https://github.com/duckduckgo/duckduckgo-privacy-extension) | Apache-2.0 | 2026-12-04 | `packages/ddg2dnr/lib/gpc.js` generates the DNR rule; `shared/js/background/GPC.js` is the header helper |
| [globalprivacycontrol/gpc-spec](https://github.com/globalprivacycontrol/gpc-spec) | W3C Software and Document License | 2026-09-24 | The spec |

GPC is one DNR rule plus one page-world property. It is a do-not-sell signal to sites the user visits; it does not delete an existing listing.

### 1d. Closed-source services (search snippets; not verified unless a repo is cited)

- **Optery**: searches for listings, then "opt-out automation enhanced by Limited Power of Attorney and Authorized Agent Requests". Its directory repo tiers brokers Core 366, Extended 176, Ultimate 96, "Custom Removals" 318 (verified in the repo).
- **EasyOptOuts**: fully automated; searches first and submits only where a listing is found; does not claim full coverage.
- **Permission Slip (Consumer Reports)**: authorized-agent model. The open standard behind it is the [Data Rights Protocol](https://github.com/datarightsprotocol/data-rights-protocol) (Apache-2.0, v1.0, last commit 2025-08-08). It needs a registered agent and participating businesses, so a serverless DIY tool cannot use it.
- **Kanary**: pricing only; nothing found on mechanics.
- **Privacy Bee extension**: account companion / tracker blocking, not an opt-out filler.
- **Redact**: says most steps run on the device, but email requests go through Redact and Mailgun.
- **Infobreaker** ([tacitalabs/infobreaker](https://github.com/tacitalabs/infobreaker)): repo holds only checksums; source not published. Forum snippet: 26 brokers scanned, 3 fully automated, 37 assisted.
- **Drop Your Phone** (Chrome Web Store): claims to open, fill and submit 107 brokers' forms. No source found.
- **Mozilla Monitor** ([mozilla/blurts-server](https://github.com/mozilla/blurts-server), MPL-2.0): current `main` has only residual OneRep references; nothing reusable.

## 2. Notes that matter for the design

### Failure modes, from the repos' own records

- **Blocking.** auto-identity-remove's weekly check (2026-11-30, from a GitHub Actions data-centre IP): 12 ok, 13 drifted, 18 blocked, 1 error of 44. Blocked: Spokeo, WhitePages, TruePeopleSearch, BeenVerified, Intelius, PeopleFinders, MyLife, Nuwber, FamilyTreeNow, ThatsThem, TruthFinder, InstantCheckmate and others.
- **Drift.** Its tracker has 10 open auto-filed "Broker drift" issues (Acxiom, CheckPeople, DataAxle, Epsilon, InfoTracer, LexisNexis, Oracle Data Cloud, PeopleSmart, PrivateRecords, SocialCatfish). The README says none of the 48 is currently marked verified and "a selector that no longer matches fails quietly".
- **False success.** In issue #8 the maintainer confirmed the generic runner treated "form filled but no submit control found" as success and started a 90-day cooldown, and that multi-person configs "submitted the wrong person's PII". The generic runner also once submitted a marketing sign-up form as an opt-out (Andrews Wharton).
- **Brokers moving.** Its `STATUS.md` (not re-verified here) records Radaris and PeekYou domains transferred by court order, ClustrMaps and PublicDataUSA unreachable, NationalPublicData defunct, ZoomInfo behind "Press & Hold" plus email verification, Acxiom and LexisNexis needing multi-step identity verification.
- **Email bounces.** Delistd issue #340: one user's Gmail run got 16 bounces or rejections (4 mailbox-not-found, 5 access denied, 2 sender-policy, 2 mail loops, 2 mailbox full, 1 downstream reject). Other issues report stale addresses and Outlook/Hotmail setup trouble. Its YAML notes record that Whitepages, TruePeopleSearch and USPhonebook have no working email. It caps sending at 450 per rolling 24 h (Gmail allows about 500).
- **Confirmation email never arrives.** BADBOOL open issue #129: "BeenVerified Email Never Comes".
- **Human steps that cannot be scripted** (OptOut's table): Whitepages phone call and code; BeenVerified Turnstile; Spokeo and MyLife reCAPTCHA; Spokeo and Radaris emailed link.

### Design ideas worth copying

- OptOut's `DESIGN.md` rejects stealth plugins for legal posture and maintenance: a real Chrome profile with real cookies is "just a returning user".
- React-controlled inputs ignore `element.value = …`; use the native `HTMLInputElement.prototype.value` setter and dispatch `input` and `change`. Solve the CAPTCHA before filling, because reCAPTCHA init cleared Spokeo's fields (OptOut).
- Delistd's `docs/broker-replies.md` is a working taxonomy of broker email replies and what to do with each.
- Recipe formats converge: search (URL template + result selector or listing-URL regex) → steps (navigate, fill, select, click, wait_for, prompt_user, email_verify) → success indicator → recheck days. Richest metadata: OptOut's YAML (`requires_listing_url`, `requires_phone_verification`, `requires_id_upload`) and auto-identity-remove's `listingPattern`, `expectedSender`, `usOnly`.
- California DROP (per auto-identity-remove's README): open to consumers since 2026-01-01, brokers obliged to process since 2026-08-01, identity-verified, so not automatable.

### Licences

- Reusable: Delistd, auto-identity-remove, JustVanish, Privotron, data-removal, YourControl, OptMeowt, Optery GPC extension (MIT); symaira-eraseme, DDG extension (Apache-2.0); thumpersecure (Unlicense); datenanfragen (CC0).
- Restricted: BADBOOL and Optery directory (CC BY-NC-SA 4.0); YourDigitalRights (GPL-3.0); OptOut (AGPL-3.0). Scrubbed, n0doubt/eraser and OptOut ship no LICENSE file.

## 3. `broker_emails.json`

| Source (priority order) | Licence | Dataset date | Entries it owns |
|---|---|---|---|
| Delistd `data/brokers.yaml` | MIT | 2026-12-04 | 975 |
| thumpersecure `docs/data.js` | Unlicense | 2026-11-22 | 41 |
| CA Attorney General registry, via JustVanish | public record / MIT repo | 2022-06-28 | 206 |
| Vermont registry, via JustVanish (from The Markup) | public record / MIT repo | 2021 export | 51 |
| datenanfragen (addresses, credit agency, ads, collection agency) | CC0-1.0 | 2026-11-29 | 322 |

Fields: `name, domain, email, optOutUrl, source, license, registry, category`, plus `sourceDate`, `emailType`, and where present `alsoIn`, `otherEmails`, `region`, `countries`, `parent`, `registryStatus`.

- Every email is copied from a dataset; none was tested for delivery.
- `emailType` (`role` 1,315 / `unclassified` 280) is my heuristic, not dataset content.
- `registry` is exact for rows in the CA or VT exports; for Delistd-only rows it is inferred from note text and is incomplete (CA, VT and OR tags only; no TX).
- Dedup key is the hostname minus `www.`; 12 organisations still appear under two hostnames (e.g. `lexisnexis.com` and `risk.lexisnexis.com`). One entry has `domain: null` (Gmail-only contact).
- Left out: Optery, BADBOOL, the PRC rows, symaira-eraseme (cross-check only), and 216 Delistd brokers that have no email.

## 4. Ranked: what works for a free, serverless, runs-on-the-user's-computer tool

1. **Run inside the user's real browser profile, with the user present.** No surveyed open-source tool does this, and it removes the main cause of blocking (data-centre IP, headless fingerprint) without stealth code.
2. **Scan before submitting; submit only where a listing is found.** Avoids handing data to brokers that have none and gives a baseline for verification.
3. **Declarative per-broker recipes with a search step and listing-URL pattern**, shipped as updatable data, with flags for listing URL, email link, phone call, ID upload.
4. **Human-in-the-loop for CAPTCHAs, listing choice and phone/ID steps.** Fill everything, bring the tab forward, wait for the widget's token, continue.
5. **Verify by re-searching; count a removal only when a listing was seen before and is gone.** Re-check every 30 to 120 days.
6. **Email from the user's own mailbox for brokers with no usable form.** In an extension that means `mailto:` or provider compose URLs in small batches. It is the only method that reaches marketing and B2B brokers.
7. **Selector health check before typing, and honest status labels.** Refuse to submit into a form that does not match; say "submitted", not "removed".
8. **Guide-beside-the-page fallback** (YourControl's side panel; 33 MIT guides) for brokers that cannot be scripted.
9. **Send Californians to DROP first**, record the date, skip registered brokers.
10. **GPC header + DOM property** as a cheap extra.

## 5. What does not work (or does not fit)

1. **Headless or data-centre automation of people-search sites.** Blocked by Cloudflare, DataDome, PerimeterX; stealth is an arms race and adds legal ambiguity.
2. **Paid CAPTCHA-solving APIs.** Not free, send page context to a third party, and cannot do DataDome, Arkose, PerimeterX, Akamai or "Press & Hold".
3. **Generic "find any form and submit" heuristics.** They fail silently and have submitted the wrong form.
4. **Hand-mapped selectors with no health check.** 13 of 44 drifted within one project's life.
5. **Reporting "submitted" as success.** Confirmation and identity steps leave requests half done.
6. **Unattended inbox automation in an extension.** Needs a mailbox password and a local process; auto-clicking mail links is a phishing risk unless sender and link host are checked.
7. **Bulk email from an operator's server** (visible-cx's SES model). Needs a backend and makes the operator an agent. Bulk sending from the user's own account hits provider limits and bounces.
8. **Authorized-agent channels** (Data Rights Protocol, Optery's LPOA). They need a legal entity.
9. **Stale registries used as-is.** The 2021 to 2023 exports contain dead domains and departed employees' addresses.
10. **Automating identity-gated flows**: California DROP, LexisNexis' mailed PDF, Acxiom identity verification, Whitepages' phone call, Truecaller's SMS.
