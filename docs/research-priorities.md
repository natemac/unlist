# Data-broker removal: what to prioritize and why

Research date: 2026-12-05. Scope: US families, physical-safety goal.

**How to read this.** Most websites could not be fetched from the research sandbox, so claims rest on search-result summaries plus four GitHub-hosted datasets that were read in full. Three markers are used:

- **[repo]** read directly from a GitHub file (strongest evidence here).
- **[search]** taken from search-result summaries of the cited page; the page itself was not opened.
- **[unverified]** from background knowledge or a single weak source; check before relying on it.

GitHub datasets read in full:

- DuckDuckGo Personal Information Removal broker definitions (97 real brokers plus 2 test fixtures, repo commit dated 2026-12-05): https://github.com/duckduckgo/apple-browsers/tree/main/SharedPackages/DataBrokerProtectionCore/Sources/DataBrokerProtectionCore/BundleResources/JSON
- Big Ass Data Broker Opt-Out List (BADBOOL), updated 2026-10-31: https://github.com/yaelwrites/Big-Ass-Data-Broker-Opt-Out-List
- Privacy Guides removal page and EasyOptOuts test: https://github.com/privacyguides/privacyguides.org/blob/main/docs/data-broker-removals.md and https://github.com/privacyguides/privacyguides.org/blob/main/blog/posts/easyoptouts-review.md
- Optery data broker directory (956 brokers): https://github.com/optery/optery-data-brokers-directory

---

## 1. Data supply chain

### Who feeds whom

| Layer | Examples | What they hold | Evidence |
|---|---|---|---|
| Government records | County recorder/assessor, courts, voter files, DMV, professional licences, business filings | Owner name + street address, case records, party/DOB, vehicle and licence data | FTC: people-search sites compile "federal, state, and local government public records", buy from other brokers, and scrape public social profiles [search] https://www.consumer.ftc.gov/articles/what-know-about-people-search-sites-sell-your-information |
| Credit header | Equifax, Experian, TransUnion (and Innovis) | Name, aliases, DOB, SSN, current and past addresses, phones from credit applications | FTC describes credit header as a non-public source; 404 Media and KrebsOnSecurity documented resale through USinfoSearch and TLO-type accounts [search] https://404media.co/the-secret-weapon-hackers-can-use-to-dox-nearly-anyone-in-america-for-15-tlo-usinfosearch-transunion , https://krebsonsecurity.com/tag/martin-data-llc/ |
| Investigative wholesalers | LexisNexis Risk (Accurint), TransUnion TLOxp, Thomson Reuters CLEAR, Tracers, USinfoSearch | Merged header + public records, sold to investigators, collections, law enforcement, and resellers | TLOxp gives licensed investigators access to credit-header PII [search] https://en.wikipedia.org/wiki/TransUnion ; CLEAR settlement and policy [search] https://legal.thomsonreuters.com/en/legal-notices/privacy-records |
| Marketing wholesalers | Acxiom, Epsilon, Data Axle, Experian Marketing | Household, demographic, purchase and "new mover" lists | Privacy Rights Clearinghouse lists warranty cards, surveys, subscriptions, retailers as sources [search] https://privacyrights.org/resources/tutorial-data-brokers-and-people-search-sites |
| Property wholesalers | Cotality (CoreLogic) and peers | Deeds, mortgages, assessor rolls | CoreLogic opt-out limited to residents of privacy-law states [search] https://joindeleteme.com/blog/how-to-remove-yourself-from-corelogic/ |
| Postal | USPS NCOALink licensees | About 160 million permanent change-of-address records | USPS licenses NCOALink to companies, many of them data brokers; a mailer must already hold the name and old address [search] https://postalpro.usps.com/mailing-and-shipping-services/NCOALink , https://iapp.org/news/a/the-usps-is-selling-data-to-brokers |
| DMV | State motor vehicle agencies | Licence and registration data | DMVs took in at least $282M in 2024 from personal-information sales, including to data brokers, under DPPA exceptions [search] https://www.azfamily.com/2025/10/27/states-collect-millions-by-selling-drivers-data-private-investigators-data-brokers/ |
| Voter files | State election offices | Name, address, often DOB and party | 21 states and DC have open availability of voter files (July 2026) [search] https://news.ballotpedia.org/2026/07/24/twenty-one-states-and-d-c-have-open-availability-of-voter-files/ |
| Utilities / telecom | NCTUE (run by Equifax) | New-connection requests and payment history | [search] https://consumerfinance.gov/consumer-tools/credit-reports-and-scores/consumer-reporting-companies/companies-list/national-consumer-telecom-utilities-exchange |
| Retail people-search | Spokeo, Whitepages, BeenVerified, PeopleConnect, PeopleFinders cluster, Radaris | The public-facing profile | Sections 2 and 3 |

Not established: no source found documents a specific contract chain from a named bureau to a named consumer people-search site. Brokers "are not transparent about where their data comes from" (Privacy Rights Clearinghouse, same link). The claim that people-search sites consume NCOA data directly is plausible but [unverified]. An older report that NCTUE stopped supplying new-utility data for resale in 2021 could not be corroborated [unverified].

### Which source-level opt-outs stop downstream re-listing

| Action at source | Effect downstream | Evidence |
|---|---|---|
| Parent opt-out inside one people-search family | **Works.** Clears sibling sites within days. | DuckDuckGo gives 59 of its 97 broker definitions a parent site, 40 of them still active [repo]; DuckDuckGo help says a FastPeopleSearch removal also removes PeopleFinders and SmartBackgroundChecks [search] https://duckduckgo.com/duckduckgo-help-pages/fastpeoplesearch-removal ; Privacy Guides: "wait a week or two for the requests to propagate" [repo] |
| California DROP request | **Works for registered brokers, upstream ones included**, but public-record data is exempt. | Section 5 |
| LexisNexis public-records suppression | **Partial.** Needs proof of eligibility; "will not force other people search sites to take down your profile"; resellers that use LexisNexis may see less. | [search] https://blog.incogni.com/lexisnexis-opt-out-guide/ , https://www.offlist.me/blog/opt-out-lexisnexis (vendor guides). EasyOptOuts reports IDTrue and BackgroundAlert as covered by the LexisNexis opt-out [repo] |
| Thomson Reuters CLEAR | **Partial, narrow.** Suppression only for judges, officials, law enforcement, or people who can show harm; others get a state-law "Do Not Sell" link. The 2025 settlement required relaying verified deletions to its licensors. | [search] https://legal.thomsonreuters.com/en/legal-notices/privacy-records , https://classaction.org/news/thomson-reuters-settles-clear-privacy-lawsuit-for-27.5-million |
| Acxiom / Epsilon / Data Axle opt-out | **Does not** affect people-search listings; reduces marketing lists. | Acxiom form, about two weeks [search] https://www.mcafee.com/blogs/tips-tricks/how-to-remove-personal-information-from-data-broker-sites/ |
| Credit freeze, OptOutPrescreen | **Does not** stop header or address data flowing; blocks new-credit fraud only. | LexisNexis freeze page: covers release of its own consumer reports [search] https://consumer.risk.lexisnexis.com/freeze ; header point is [unverified] |
| Temporary instead of permanent USPS change of address | **Likely helps.** NCOALink is built from permanent filings; USPS privacy handbook lists only the "new permanent address" as disclosable to mailers. | [search] https://about.usps.com/handbooks/as353/as353apdx_041.htm (older appendix; confirm current rule) |
| Address Confidentiality Program, confidential voter status, record redaction | **Works at the origin** for new records; does not purge copies brokers already hold. | Section 5 |

Design consequence: the only reliable "upstream" lever for most families is keeping the next address out of public records. For existing listings, the leverage is family parents, not wholesalers.

---

## 2. Broker families and best entry point

Sources: DuckDuckGo broker files [repo] unless noted. "Children" are sites DuckDuckGo removes by opting out at the parent.

| Family | Best single entry point | What it covers | Caveats |
|---|---|---|---|
| **PeopleConnect** | https://suppression.peopleconnect.us/login (email login + verification code) | Intelius, TruthFinder, Instant Checkmate, US Search; BADBOOL also lists Addresses.com, AnyWho, Classmates, DateCheck, InstantPeopleFinder, iSearch, LookUpAnyone, PeopleFinder, PeopleLookup, Phonesbook, PublicRecords, Spock, ZabaSearch as Intelius-owned [repo] | Suppression Center text names only four brands; ZabaSearch coverage disputed [search] https://www.recordinglaw.com/us-laws/data-privacy-laws/data-broker-opt-out/peopleconnect-network-opt-out/ . Classmates needs account cancellation. Rejects DeleteMe agent requests [search] https://help.joindeleteme.com/hc/en-us/articles/15943393220755 . EasyOptOuts cannot automate it [repo] |
| **BeenVerified / Lifetime Value Co.** | https://www.beenverified.com/app/optout/search (plus address-search opt-out) | PeopleLooker, PeopleSmart, NeighborWho, Ownerly, NumberGuru, Bumper, FreePhoneTracer | One opt-out per email address; email confirmation [repo BADBOOL]. One guide says PeopleLooker has its own form and both sit behind a Cloudflare bot check [search] https://www.recordinglaw.com/us-laws/data-privacy-laws/data-broker-opt-out/beenverified-opt-out/ . DuckDuckGo dropped BeenVerified, PeopleLooker and NeighborWho on 2026-07-24 [repo] |
| **PeopleFinders cluster** | https://www.peoplefinders.com/opt-out (email confirmation) | TruePeopleSearch, FastPeopleSearch, SearchPeopleFree, SmartBackgroundChecks, CyberBackgroundChecks, AdvancedBackgroundChecks, PeopleSearchNow, USA-People-Search, USPhoneBook, FastBackgroundCheck, USATrace; mirrors PrivateEye, PublicRecordsNow, FindMugshots | Common ownership is **not** confirmed: registrant names differ (Free Data Services LLC, Mississippi Tornado Alley LLC) and one profile says to opt out separately [search] https://redact.dev/data-brokers/fastpeoplesearch-com . Treat as "parent first, re-scan, then child form". PrivateEye, Veromi, PublicRecordsNow are Confi-Chek brands per an older Air Force guide [search] https://www.157arw.ang.af.mil/Portals/51/documents/AFD-150407-035.pdf |
| **Whitepages** | Phone-verified form https://www.whitepages.com/suppression_requests or ticket form https://whitepagesprivacy.zendesk.com/hc/en-us/requests/new?ticket_form_id=360002296993 | Whitepages, 411.com, PeopleSearch.com | Premium listing may persist [repo BADBOOL]; ticket route is manual, about three days [repo] |
| **Spokeo** | https://www.spokeo.com/optout (profile URL + captcha + email link) | Spokeo, FreePeopleDirectory, AnyWho (per DuckDuckGo), mirror domains such as CallerSmart | One request per listing. Removed data reportedly still visible to paid accounts [repo BADBOOL]. Optery still routes AnyWho to Intelius [repo]: conflict |
| **Radaris** | https://radaris.com/control-privacy (when live) | Each domain separately | A New Jersey court entered default judgment (about 2026-08-26/27) and ordered radaris.com plus 13 other domains transferred to Atlas Data Privacy after an unpaid $7.5M Daniel's Law judgment; names found: radaris.com, rehold.com, trustoria.com, veripages.com, difive.com, centeda.com, scienteco.com, eprofit.com (list incomplete). Krebs reports at least 25 other network domains were unaffected. Radaris is seeking to vacate. One vendor blog estimates radaris.com returned to its operators about 2026-11-25 while rehold and trustoria still showed the notice. [search] https://krebsonsecurity.com/2026/09/data-broker-radaris-loses-domains-in-privacy-fight/ , https://meprism.com/blog/radaris-back-online . **Live status must be checked.** Veripages is still an active entry in DuckDuckGo's list [repo], which conflicts with it being transferred |
| **PrivateReports network** | https://www.privatereports.com/api/helper/optOutLight/search | BackgroundCheckers.net, CheckSecrets, InmatesSearcher, MugshotLook, PeopleSearch123, PeopleSearcher, PeopleSearchUSA.org, PersonSearchers, PrivateRecords.net, PublicSearcher, SealedRecords.net, SecretInfo.org, TruthRecord.org, WeInform.org | Captcha on search and opt-out; email confirmation |
| **PropertyRecord network** | https://dashboard.propertyrecord.com/opt-out | CourtRec, PropertyRec, PropertyRecs, PublicRecords.info, PublicRecords.us, VehicleHistory.us | Captcha |
| **KidsLiveSafe / SpyFly** | https://www.kidslivesafe.com/help-center/privacy-requests | SpyFly, PublicDataCheck, PublicRecordReports, SearchPublicRecords, VehicleRelatedRecords | Children also keep their own forms |
| **PeopleWhiz mirrors** | https://www.peoplewhiz.com/remove-my-info | A dozen look-alike domains (peoplewiz, peoplewhizr, peopleswizard, etc.) | DuckDuckGo retired all of them between 2025-11 and 2026-11 [repo]; reason not stated |
| **InfoPay** | https://infotracer.com/optout/ or privacy@infopay.com | InfoTracer, StateRecords.org and its state subdomains, about 50 state "arrests.org" sites; RecordsFinder and SearchQuarry use the same URL pattern (inferred) | 13 domains on InfoPay's California filing [search] https://redact.dev/data-brokers/thepublicindex-org ; Optery maps 53 sites to the InfoTracer opt-out [repo] |
| **Neighbor.report network** | https://neighbor.report/remove | ClustrMaps, OfficialUSA | ClustrMaps reported offline by 2026-09 [search] https://redact.dev/data-brokers/clustrmaps-com ; DuckDuckGo retired all three 2026-06-17 [repo] |
| **Repurposed-domain mirrors** | Per site (URL + email link) | Clustal.org, MenStoppingViolence.org, UNPAN.org, EveryJoe | Owner unknown; a different email is needed for each listing [repo BADBOOL] |
| **Tracers** | none found | — | No opt-out evidence found [unverified] |

Gone or changed in 2026: Nuwber removed from BADBOOL 2026-10-31 as defunct [repo]; MyLife dropped by DuckDuckGo 2026-07-24 [repo].

---

## 3. What is exposed, and where it is free

Typical fields by category (FTC and Privacy Guides descriptions; DuckDuckGo scan fields):

| Category | Fields |
|---|---|
| Free people-search | Name, age, aliases, current and past addresses, phones, emails, relatives and associates |
| Paywalled background check | Free teaser (name, age, city, relatives); paid report adds full addresses, phones, emails, property, court and criminal records |
| Reverse phone | Name and location from a phone number |
| Property / address lookup | Owner name at a street address, sale history, neighbours |
| Voter-file sites | Name, address, party, age |
| Face search | Web pages containing a matching face |

**What an anonymous visitor sees on the results page** (fields DuckDuckGo's scanner extracts with no login) [repo]:

- Full street address: FastPeopleSearch, SearchPeopleFree, CyberBackgroundChecks, National Public Data, Clustal, ClustrMaps / Neighbor.report / OfficialUSA, SpyDialer, GladIKnow, UnitedStatesPhoneBook, AmericaPhonebook, FloridaParcels.
- Phone numbers: SearchPeopleFree, Clustal, ClustrMaps network, the two phone-book sites.
- Email: Clustal.
- City/state history, age and relatives only: Spokeo, Whitepages, 411, PeopleFinders, TruePeopleSearch (results page), USPhoneBook, Radaris-pattern sites, PrivateReports and PropertyRecord networks.
- Name, age, city only: BeenVerified, PeopleLooker, NeighborWho, InfoTracer.

TruePeopleSearch and ThatsThem are widely described as showing full address and phone on their free detail pages; that is beyond what the DuckDuckGo file records [unverified].

**What ranks in Google for "First Last" + city** (Privacy Guides test, two homeowners who had never opted out) [repo]:

- Person A: 411.com, thatsthem.com, blockshopper.com, fastpeoplesearch.com, usphonebook.com, spokeo.com, truepeoplesearch.com, information.com, peoplesearch.com, radaris.com, peoplefinders.com.
- Person B: whitepages.com, truepeoplesearch.com, usphonebook.com, fastpeoplesearch.com, spokeo.com, radaris.com, information.com, thatsthem.com, idcrawl.com, peekyou.com.
- Both subjects were also found on all 15 "high-priority" brokers checked.
- After three months of EasyOptOuts, 90% and 80% of those Google results were gone; the leftovers were BlockShopper, IDCrawl, PeekYou.

Sample size is two, so this is indicative only. No traffic ranking (Similarweb or similar) could be retrieved.

NNEDV Safety Net recommends prioritising by what a search engine actually returns for the person [search] https://www.techsafety.org/s/NNEDV_Data-Brokers_2022.pdf . That is the basis for tier 1 in docs/research-tiers.json: free street-level exposure, observed Google presence, or family parent.

---

## 4. Effectiveness evidence

**Consumer Reports, "Data Defense" (Aug 2024)** [search] https://innovation.consumerreports.org/Data-Defense_-Evaluating-People-Search-Site-Removal-Services-.pdf , https://therecord.media/data-removal-services-mostly-worthless-study

- 32 volunteers; 7 services (Confidently, DeleteMe, EasyOptOuts, IDX, Kanary, Optery, ReputationDefender); 13 people-search sites; checks at one week, one month, four months.
- 332 profiles found for the 28 people assigned to services; 117 (35%) removed within four months.
- Manual opt-outs: 70% gone within one week. Services: 0% to 58.7% in the first week.
- Best: EasyOptOuts and Optery (65% and 68% at four months). Mid: DeleteMe, IDX, Kanary. Worst: Confidently, ReputationDefender.
- Hardest sites: CheckPeople, PublicDataUSA, Intelius.
- Some removal services advertise on or partner with people-search sites.
- Authors say results are not statistically significant.
- Optery disputes the design (no middle names, no power of attorney) [search] https://www.optery.com/optery-statement-on-consumer-reports-people-search-removal-study/ .
- Not corroborated here: the exact per-service table, and the list of 13 sites. One article cites 4–6% for the worst services without a clear source.

**Later studies**

| Study | Finding | Link |
|---|---|---|
| He et al., PoPETs 2025 (71 participants, 4 services; 10 services and 2,024 brokers surveyed) | Services removed on average 48.2% of identified records; only 41.1% of records the services flagged were really the participant; broker coverage overlap between services is low (Jaccard 0.21) | [search] https://petsymposium.org/popets/2025/popets-2025-0125.pdf |
| Privacy Guides EasyOptOuts test, Feb 2025 (n=2) | 15 high-priority brokers: 33% / 46% still listed at 1 week, 20% / 33% at 1 month, 13% / 23% at 3 months; Intelius and PeekYou never removed | [repo] |
| UC Irvine access-request study, 2025 | Over 40% of California-registered brokers did not respond | [search] https://arxiv.org/abs/2506.21914v2 |
| "Let My Data Go", arXiv July 2026 | Opt-out and deletion requests to all California-registered brokers with synthetic identities: most appear compliant, a significant fraction not; some demand intrusive ID | [search] https://arxiv.org/abs/2607.04552 (percentages not retrieved) |
| The Markup / CalMatters, Aug 2025 and May 2026 | 35 of 499 registered brokers hid opt-out pages from search engines; 8 still did in May 2026 | [search] https://themarkup.org/privacy/2025/08/12/we-caught-companies-making-it-harder-to-delete-your-data |
| EPIC "Good Luck Opting Out", May 2026 (38 companies, 15 brokers) | About half need multiple separate forms (TransUnion, Epsilon, Whitepages, National Public Data); Spokeo, Whitepages, National Public Data offer no opt-out of sale | [search] https://epic.org/wp-content/uploads/2026/05/Good-Luck-Opting-Out-Manipulative-Design-Patterns-in-Opt-Out-Processes.pdf |
| mePrism vendor report, 2026 | Claims over 99% removal at 90 days; CPA firm recalculated vendor figures only | [search] https://meprism.com/blog/aicpa-at-c-215-practitioner-report (vendor claim) |

**Relisting.** No independent study measuring relisting rates was found. What exists is guidance:

- NNEDV: data may re-appear "because of new data coming in"; recheck every 3–6 months [search].
- Privacy Guides: recheck every 3, 6 or 12 months by risk [repo].
- EasyOptOuts re-runs every 4 months [repo].
- DuckDuckGo confirms removal 72 hours after opt-out (168 hours for Whitepages) and re-scans every 120 hours [repo].
- A "30–120 day relisting cycle" figure circulates in vendor posts with no data [unverified].

**Why removals fail**

- Multiple records per person: each listing needs its own request (Spokeo, Clustal, VoterRecords, PeopleByName) [repo BADBOOL].
- Name variants and past addresses not submitted: Optery says omitting middle names impaired results [search]; Privacy Guides withheld relatives' names [repo].
- Broker re-ingests new records: BADBOOL, "information is pulled from other sources and you'll need to opt out multiple times" [repo].
- Suppression is display-only: Spokeo data still visible to paid accounts; Whitepages Premium persists [repo BADBOOL].
- Service coverage gaps: PeopleConnect unsupported by EasyOptOuts and DeleteMe [repo, search].
- Sponsored links: a site that removed you still links to your TruthFinder profile [repo Privacy Guides].
- Misidentification: 59% of records flagged by services belonged to someone else (PoPETs) [search].
- Public-record exemption in state laws (section 5).

---

## 5. Legal levers (late 2026)

### California Delete Act / DROP

- Consumer portal live since January 2026: https://consumer.drop.privacy.ca.gov . Free. California residents only; identity is verified as a resident. A parent may file for a child or a relative for an elderly person; other agents must be authorised under the regulations. [search] https://privacy.ca.gov/drop/how-drop-works
- From 2026-08-01 every registered broker must pull the list at least every 45 days, delete matching records, and report one of four statuses within 45 days: deleted, opted out of sale, exempt, not found. Status can take up to 90 days to show. [search] https://privacy.ca.gov/drop-for-data-brokers/process-drop-requests/
- Penalty: $200 per request per day; no cure period. [search] https://btlaw.com/en/insights/alerts/2026/californias-drop-enforcement-phase-is-live
- Scale: 500–600+ registered brokers; over 300,000 sign-ups by June 2026; the regulator says the average user saw about 200 brokers comply in the first 90 days. [search] https://privacy.ca.gov/2026/06/privacy-momentum-builds-300000-californians-sign-up-for-drop-as-registered-data-brokers-hit-a-record-high/ , https://www.mlex.com/mlex/articles/2546517
- **Limit that matters for safety:** public-records information is exempt, so brokers need not delete it. [search] https://privacy.ca.gov/drop/about-drop-and-the-delete-act/ . Manual people-search opt-outs are still needed in California.
- Enforcement so far is mostly for failing to register (reported 2026 fines range from about $36,000 to about $116,000; one figure is disputed between sources); no deletion-failure fine found. [search] https://privacy.ca.gov/2026/08/calprivacy-brings-first-action-against-a-data-broker-under-both-the-ccpa-and-delete-act/
- Audits every three years from 2028 [search, secondary source only].
- Whether a "not found" status carries a continuing duty not to sell later-acquired data was not confirmed.

### Other states with broker-specific laws

- Registries: Vermont (2018), California, Texas, Oregon. [search] https://www.lexisnexis.com/community/insights/legal/capitol-journal/b/state-net/posts/states-move-beyond-data-broker-registration
- Connecticut (enacted 2026-05-27): registry from 2026-10-01 plus a universal deletion mechanism; sources conflict on whether the deletion duty starts in 2026 or 2028.
- Vermont (2026-06-16): expanded broker law effective 2027-01-01; sources conflict on whether a deletion platform was mandated, studied, or dropped.
- New Jersey enacted a data broker law 2026-06-30. New York and Rhode Island bills pending.
- All [search] https://www.legal500.com/intelligence/united-states/privacy/just-dropped-a-data-broker-law-update , https://news.bloomberglaw.com/us-law-week/more-states-aim-to-rein-in-track-broker-sales-of-personal-data

### Comprehensive state privacy laws

In force (19, or 20 counting Florida's narrower law): CA, VA, CO, CT, UT, FL, OR, TX, MT, DE, IA, NE, NH, NJ, TN, MN, MD, IN, KY, RI. Indiana, Kentucky and Rhode Island started 2026-01-01. Enacted in 2026 but not yet in force: Oklahoma and Louisiana (2027-01-01), Alabama (2027-05-01), Vermont (2028-01-01). [search] https://www.multistate.us/insider/2026/10/28/twenty-four-states-now-have-comprehensive-consumer-privacy-laws , https://iapp.org/news/a/new-year-new-rules-us-state-privacy-requirements-coming-online-as-2026-begins . The full state list and the three columns below combine those trackers with background knowledge; check against the IAPP tracker before shipping state-specific logic.

| | Deletion right | Authorised agent | Global Privacy Control must be honoured |
|---|---|---|---|
| CA | Yes | Yes, for all rights including deletion | Yes |
| CO, CT, DE, MT, NE, NH, NJ, OR, TX | Yes | Opt-out requests only (Oregon and Texas confirmed: deletion via agent is optional for the business) | Yes |
| MD, MN | Yes | Opt-out only [unverified beyond Maryland statute text] | Yes |
| VA, UT, IA, TN, IN, KY, RI, FL | Yes (UT and IA limited to data the consumer provided [unverified]) | Not recognised | Not required |

Sources: twelve states require GPC [search] https://www.didomi.io/blog/global-privacy-control-gpc-2026 ; agents [search] https://iapp.org/news/a/some-authorized-agent-providers-are-selling-privacy-snake-oil-and-why-it-needs-to-stop , https://www.optery.com/privacy-laws-texas-oregon-authorized-agent-provisions .

Three limits for a people-search tool:

1. **Publicly available information is exempt** in most of these laws, which is the bulk of people-search content. [search] https://www.lawfaremedia.org/article/people-search-data-brokers-stalking-and-publicly-available-information-carve-outs . Connecticut reportedly grants deletion for public-source data compiled into an online profile, and Vermont's 2028 law narrows the exemption [search] https://www.manatt.com/insights/newsletters/client-alert/recent-state-privacy-laws-moving-beyond-traditional-privacy-frameworks-already-face-constitutional-challenge .
2. GPC stops sale/sharing by sites the browser visits. It does nothing to a broker the user never visits.
3. Only California obliges businesses to act on an agent's deletion request.

### Protected-person laws

- **New Jersey Daniel's Law**: judges, prosecutors, law enforcement and household members; removal within 10 business days; $1,000 per violation; private right of action, assignable (Atlas Data Privacy has about 19,000 assignors). NJ Supreme Court held on 2026-08-12 that no mental state is required. The Third Circuit First Amendment ruling was still pending in late August 2026; **no later decision was found**. [search] https://newjerseymonitor.com/2026/08/12/nj-supreme-court-daniels-law-ruling/ , https://www.clarkhill.com/news-events/news/nj-supreme-court-daniels-law-atlas-data-privacy-decision/ . LexisNexis runs a dedicated NJ covered-person opt-out: https://consumerdisclosure.lexisnexis.com/newjersey
- **Federal** Daniel Anderl Judicial Security and Privacy Act: bars brokers from knowingly selling federal judges' and family members' data; no private suit; a Sept 2026 report (funded by a plaintiff-side company) found addresses still online. [search] https://www.floridabar.org/the-florida-bar-news/study-finds-judges-home-addresses-remain-online-despite-federal-privacy-law/
- **Other states** with removal or record-shielding rights for officials (scope varies; mostly public-record redaction rather than broker takedown): Illinois, Georgia, Oregon (SB 224), Louisiana, North Dakota, New Mexico, Maryland, Texas, Florida, Arizona, Utah. West Virginia's version was held facially unconstitutional (2025). [search] https://www.ncsl.org/resources/details/balancing-act-privacy-vs-transparency-in-public-records , https://www.troutman.com/insights/west-virginias-daniels-law-held-facially-unconstitutional/ . Tracker: https://www.citizen.org/article/tracker-state-legislation-to-protect-public-officials/ . Per-state status in 2026 not individually verified.
- **County redaction**: Florida, Texas, Utah, Arizona offer written redaction requests to the recorder or assessor for eligible people. [search] https://mcassessor.maricopa.gov/page/home/redactions , https://alta.org/advocacy/redaction-and-record-shielding.cfm

### Address Confidentiality Programs

- Most states run one, usually through the Secretary of State or Attorney General. Sources differ on which lack one: Alabama, North Dakota, South Carolina, South Dakota, Wyoming per one survey; another list adds Alaska.
- Eligibility: domestic violence everywhere; stalking and sexual assault in many; some add reproductive-health workers.
- Benefit: a substitute address that state and local agencies must accept (licence, voter registration, schools), with mail forwarding.
- [search] https://bwjp.org/wp-content/uploads/2024/05/NCPOFFC-State-Address-Confidentality-Statutes.pdf , https://www.sos.wa.gov/sites/default/files/2024-05/Address%20Confidentiality%20Programs%20by%20State.pdf , https://www.nass.org/sites/default/files/2025-12/Voting%20and%20State%20Address%20Confidentiality%20Programs%20January%202026%20Update.pdf

### FCRA rights (consumer reporting agencies only)

- Free file disclosure every 12 months from each agency, including specialty ones (LexisNexis, NCTUE, Innovis, ChexSystems). CFPB list: https://www.consumerfinance.gov/consumer-tools/credit-reports-and-scores/consumer-reporting-companies/companies-list/
- Free security freeze at Equifax, Experian, TransUnion; also Innovis, ChexSystems, NCTUE, and LexisNexis/SageStream (https://consumer.risk.lexisnexis.com/freeze). Child and incapacitated-adult freezes need proof of authority [repo BADBOOL].
- Most people-search sites disclaim FCRA status, so these rights do not reach them. [search] https://privacyrights.org/resources/tutorial-data-brokers-and-people-search-sites

### Federal developments

- **CFPB data broker rule**: proposed December 2024 (would have treated brokers and credit-header sales as FCRA-covered); withdrawn effective 2025-05-15. No restart found. [search] https://www.govinfo.gov/content/pkg/FR-2025-05-15/html/2025-08644.htm
- **PADFA**: FTC sent warning letters to 13 brokers on 2026-02-09; no enforcement case found. Concerns foreign-adversary transfers, not consumer removal. [search] https://ftc.gov/news-events/news/press-releases/2026/02/ftc-reminds-data-brokers-their-obligations-comply-padfaa
- **DOJ bulk sensitive data rule** (28 CFR 202): fully effective since 2025-10-06. Same scope limit. [search] https://www.whitecase.com/sites/default/files/2026-08/rln-anderson.pdf
- **Congress**: no federal data broker or deletion law enacted in 2026 was found; a Senate JEC minority report (2026-02-27) documented opt-out obstacles. [search] https://www.jec.senate.gov/public/_cache/files/7f821956-d826-4241-8196-be987cc1f06c/2026-02-27-jec-data-brokers-report-final.pdf
- **FCC SIM-swap / port-out rules**: carriers must authenticate and notify on SIM changes and port-outs; one alert gives a 2026-12-17 compliance date. [search] https://www.federalregister.gov/documents/2023/12/08/2023-26338/protecting-consumers-from-sim-swap-and-port-out-fraud

---

## 6. Anti-automation and agent refusal

Per-broker friction (DuckDuckGo action lists [repo]; BADBOOL [repo]):

| Barrier | Where |
|---|---|
| Captcha on opt-out | Spokeo, BeenVerified, MyLife, PropertyRecord, PrivateReports, GladIKnow, Neighbor.report, Centeda; TruePeopleSearch ("several captchas"), FastPeopleSearch, Veripages, Unmask |
| Captcha on search itself | PrivateReports family (MugshotLook, PeopleSearcher, PublicSearcher, SecretInfo, TruthRecord, WeInform) |
| Cloudflare bot check | BeenVerified and PeopleLooker self-service tools [search, one guide]. No source confirmed Turnstile specifically on other sites |
| Email confirmation link | Spokeo, BeenVerified, PeopleFinders, Radaris-pattern sites, Veripages, Nuwber, Clustal, National Public Data, KidsLiveSafe family, SpyDialer, SearchQuarry, Social Catfish, UNPAN, Unmask |
| One request per email address | BeenVerified; Clustal (per listing) |
| Phone call with code | Whitepages / 411 standard form; MyLife in practice |
| Account or login | PeopleConnect Suppression Center (email + code); Ancestry and FamilySearch (free account); Archives (free trial); Whitepages Premium |
| ID or face upload | PimEyes, FaceCheck.ID; MyLife pushes a driver's licence; Claritas wants ID or utility bill (opt-out manual [repo] https://github.com/thumpersecure/opt-out-manual-2026) |
| Payment | Searchbug needs a card to search |
| Extra personal data demanded | CheckPeople (DOB + legal name), SpyFly (age, address) |
| Opt-out page hidden from search engines | 35 registered brokers in 2025, 8 in 2026 |

Agent / third-party refusal:

- PeopleConnect does not honour DeleteMe's requests even with signed authorisation [search]. This is the one named, sourced refusal.
- Optery says some brokers refuse agents outright, blacklist its email domains or spam-folder its requests; its "dishonorable" list names Radaris, PeekYou, BlockShopper, IDCrawl, Social Catfish, Meltwater, SignalHire [search] https://help.optery.com/en/article/the-dishonorable-data-broker-list-13ykn8r/ (vendor's account; which behaviour applies to which broker was not retrievable).
- Outside California no law compels a broker to accept an agent's deletion request (section 5).
- BADBOOL: "some data brokers do not allow third parties to remove listings" [repo].

Signal from DuckDuckGo's own list: 41 of 97 broker definitions carry a removal date, including BeenVerified, PeopleLooker, NeighborWho and MyLife (2026-07-24) [repo]. The files do not say why; site shutdowns and automation blocks are both plausible.

---

## 7. Physical-safety action list, in priority order

Time figures are estimates for one adult unless stated; they are not from a source.

| # | Action | Time | Why it ranks here |
|---|---|---|---|
| 1 | **If there is a known threat: contact an advocate and check Address Confidentiality Program eligibility first.** | 1–2 h to apply | Only tool that changes the address in government records; should precede any address-bearing filing |
| 2 | **Baseline search** for each family member: `"First Last" City ST`, phone number, street address in Google and Bing; save the first two pages. | 20 min each | NNEDV: prioritise what a searcher actually finds |
| 3 | **Google "Results about you"** (goo.gle/resultsaboutyou): add up to 3 addresses, phones, emails per adult; turn on alerts; request removal of hits. Since Feb 2026 it also monitors ID numbers. Delists from Google only. | 10 min + 5 min per alert | Fastest cut in discoverability; free monitoring. [search] https://blog.google/products-and-platforms/products/search/results-about-you-government-id-numbers/ ; Bing form in BADBOOL |
| 4 | **Tier-1 opt-outs, family parents first**: PeopleFinders, Spokeo, Whitepages, BeenVerified, PeopleConnect, ThatsThem, CheckPeople, Radaris (if live), Clustal-type mirrors, FamilyTreeNow. Use an alias email. Submit every name variant and every listing. | 2–3 h | Manual removal was 70% effective in a week; these parents cover roughly 40 sibling sites |
| 5 | **California residents: file DROP.** | 15 min | One request to 500+ registered brokers including wholesalers; does not replace step 4 |
| 6 | **Verify and sweep children** 3 days and 2 weeks later; opt out directly wherever a child site still lists you (TruePeopleSearch, FastPeopleSearch, USPhoneBook, SearchPeopleFree first). | 30–60 min | Parent propagation is not guaranteed |
| 7 | **Home imagery**: claim the home on Zillow, Redfin and Realtor.com and hide listing photos; ask the listing agent to pull MLS photos; request Google Street View blur (permanent); email Apple (MapsImageCollection@apple.com) for Look Around. | 30–45 min | Photos reveal layout, entrances, cars. [search] https://support.google.com/maps/answer/15439776 , https://support.redfin.com/hc/en-us/articles/360013247432-Removing-Photos-on-a-Sold-Home . Bing Streetside may have been retired |
| 8 | **Voter record**: apply for confidential-voter status where available (ACP participants, protective-order holders, some at-risk groups); opt out of VoterRecords.com. | 20–40 min | Voter files are openly available in 21 states + DC. [search] https://www.eac.gov/sites/default/files/2024-03/Voter_Roll_Privacy.pdf |
| 9 | **Lock social media for the whole household**: private accounts, hide friend lists, remove home/school/workplace, disable location tags, prune old posts showing the house or car; cover teens' accounts. | 1 h per person | People-search sites scrape public profiles (FTC); relatives' accounts leak location |
| 10 | **Phone numbers**: turn on the carrier's SIM/port-out lock and account PIN; use a secondary/VoIP number for sign-ups, deliveries, school forms; opt out of reverse-phone sites (USPhoneBook, SpyDialer, NumberGuru, phone-book sites). | 30–45 min | A phone number is a lookup key to name and address |
| 11 | **Children: FERPA directory-information opt-out** in writing to each school every year; also decline yearbook/roster/PTA directory listings. | 15 min per child | Directory information commonly includes address, phone, DOB and can be released without consent unless opted out. [search] https://studentprivacy.ed.gov/resources/model-notice-directory-information |
| 12 | **Mail**: get a PO box or private mailbox and use it for every new account, registration and delivery profile; when moving, avoid a permanent USPS change of address (use temporary forwarding and update senders directly). | 1 h + fee | Cuts the feed of new address records |
| 13 | **Property and other public records**: request recorder/assessor redaction if eligible; replace the home address on business filings, professional licences, NPI record, domain registrations; for the next purchase, consider titling in a trust or LLC (attorney needed; past deeds stay public). | 1–3 h; legal cost for trust | Deeds and filings are the hardest source to undo. NPI tip from BADBOOL [repo]; trust/LLC limits [search, vendor sources] https://www.kiplinger.com/personal-finance/asset-protection-how-to-legally-protect-whats-yours |
| 14 | **Credit freezes for every family member, children included**: Equifax, Experian, TransUnion, Innovis, ChexSystems, NCTUE, LexisNexis/SageStream; add OptOutPrescreen. | 45–60 min per adult; longer by mail for children | Limits identity-theft fallout from broker and breach exposure; not an address-privacy measure. Links in BADBOOL [repo] |
| 15 | **Breach exposure**: check each email at Have I Been Pwned; change reused passwords; enable app-based two-factor; move sensitive accounts to an email address not shown on people-search sites. | 30–60 min | Breached email/phone pairs feed the same lookups |
| 16 | **Wholesalers**: request the free LexisNexis file disclosure; file suppression if eligible (threat of harm, protected occupation, identity theft); Acxiom opt-out; Thomson Reuters request. | 30–45 min | Limited downstream effect, so below the retail sites |
| 17 | **Tier 2 and 3 sweep**: remaining sites in the tiers file, only where a search finds you. A $20/year automated service is a reasonable substitute for this tail, with PeopleConnect done by hand. | 2–4 h, or 15 min + fee | Diminishing returns; Privacy Guides test shows the tail automates well |
| 18 | **Specialised rights**: New Jersey covered persons (Daniel's Law notices), federal judges, state official-protection statutes, county redaction programmes. | 30 min + follow-up | Strongest remedies, narrow eligibility |
| 19 | **Recheck quarterly** and after any move, new utility, new voter registration, home purchase or marriage/name change: repeat steps 2, 3 and 6. | 30–60 min per quarter | Listings return when new records arrive |
| 20 | **Face search**: check and opt out of PimEyes and FaceCheck.ID only if photo-based identification is part of the threat (requires uploading a face and redacted ID). | 20 min | Trade-off: must hand over biometric data |

---

## Open items the tool should not hard-code

- Third Circuit ruling on Daniel's Law (pending as of late Aug 2026; nothing later found).
- Whether radaris.com is serving profiles again, and the full list of 14 transferred domains.
- Whether TruePeopleSearch and FastPeopleSearch are owned by PeopleFinders or only share a suppression feed.
- AnyWho: Spokeo opt-out (DuckDuckGo) or Intelius (Optery).
- Exact Consumer Reports per-service percentages and site list.
- Connecticut and Vermont deletion-mechanism dates.
- Per-state authorised-agent and GPC columns for Maryland, Minnesota and the 2026 enactments.
- Hosts that would settle most of these if allowed in the session's network settings: innovation.consumerreports.org, krebsonsecurity.com, privacy.ca.gov, arxiv.org, petsymposium.org, epic.org, iapp.org.
