# rank-rent-pipeline

Automated deployment for rank-and-rent local lead gen sites.

- `sites/` one data file per site (niche, city, content, number)
- `content/` one Markdown file per site: cost guide, how-to guides, nearby towns, extra FAQs
- `site/` Astro template that builds any site from its data file
- `scripts/` API clients (Porkbun, Cloudflare, Netlify, Twilio, Google) and the job runner
- `jobs/` add a JSON job file and push; GitHub Actions runs it with the repo secrets
- `results/` the runner commits each job's result here

Spending jobs only run with `"approved": true` and a max spend, added after the owner says yes.

## Local content

Every site needs `content/<slug>.md` before it can deploy. Blocks start with a `#` line:

```
# cost
# guide: url-slug | Title | Meta description
# town: url-slug | Town name | Meta description
# faq
# service: service-slug
```

Inside a block use `## ` headings, `- ` lists, `[text](url)` links and `source: Name | https://...` lines. Copy an existing file for the exact shape.
Write about that town only: real permit offices, soils, housing, programs, with sources. Never claim the site is the contractor, and don't link the sites to each other.

`node scripts/check-sites.mjs [slug ...]` flags thin pages, text shared between sites, broken links and invalid structured data. `deploy-sites` runs the same checks and skips a site that fails.

Search engines: `deploy-sites` takes `"resubmitSitemaps": true` (Google) and `"indexNow": true` (Bing and others). `setup-bing` adds and verifies sites in Bing Webmaster Tools and needs the `BING_WEBMASTER_API_KEY` secret.

## Sites dashboard

- `.github/workflows/stats.yml` runs `scripts/collect-stats.mjs` every 6 hours and whenever a site file changes on main. It reads Search Console (clicks, impressions, top queries and positions, sitemap and home page index status) and Twilio call logs for every file in `sites/`, and sends the snapshot to the `rr-stats` Worker (`stats/worker.js`), which stores it in D1 (`rr-leads`, table `stats_snapshots`). The Action proves itself with a GitHub OIDC token, so there is no shared secret.
- The dashboard artifact reads that snapshot, live Cloudflare Web Analytics and form/voicemail leads through the Cloudflare connector, and keyword volumes through the Supermetrics Keyword Planner connector. New site files show up on their own after the next run.
- Optional per-site fields: `rent: {status: "rented", renter, monthlyUsd, since}` and `costs: {domainYearUsd}`. Rent can also be edited on the dashboard itself.

## Leads

- `hub/worker.js` is the `rr-hub` Worker: voicemail for every number and the quote form endpoint. It stores each lead in D1 (`rr-leads`, table `leads`) and emails it.
- `hub/junk.mjs` spots marketing pitches. Those are stored with `junk = 1` and a reason, not emailed, and listed on the dashboard under "Set aside as junk". Check changes with `node --test hub/junk.test.mjs`.
- The job action `test-voicemail` (`site`, `callFromSite`, `approved: true`) leaves a spoken test message on a site's number to prove the whole path works.
- Voicemail emails carry the recording as an MP3. The hub downloads it with the Twilio key, which the job action `connect-voicemail` hands over (`hubUrl`, optional `resendSite`). Run it again if the Twilio key changes.
- Voicemails of 10 seconds or less that are pure silence (robocallers) are stored with `junk = 1` and not emailed. Check with `node --test hub/recordings.test.mjs`.
