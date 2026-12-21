# rank-rent-pipeline

Automated deployment for rank-and-rent local lead gen sites.

- `sites/` one data file per site (niche, city, content, number)
- `site/` Astro template that builds any site from its data file
- `scripts/` API clients (Porkbun, Cloudflare, Netlify, Twilio, Google) and the job runner
- `jobs/` add a JSON job file and push; GitHub Actions runs it with the repo secrets
- `results/` the runner commits each job's result here

Spending jobs only run with `"approved": true` and a max spend, added after the owner says yes.

## Sites dashboard

- `.github/workflows/stats.yml` runs `scripts/collect-stats.mjs` every 6 hours and whenever a site file changes on main. It reads Search Console (clicks, impressions, top queries and positions, sitemap and home page index status) and Twilio call logs for every file in `sites/`, and sends the snapshot to the `rr-stats` Worker (`stats/worker.js`), which stores it in D1 (`rr-leads`, table `stats_snapshots`). The Action proves itself with a GitHub OIDC token, so there is no shared secret.
- The dashboard artifact reads that snapshot, live Cloudflare Web Analytics and form/voicemail leads through the Cloudflare connector, and keyword volumes through the Supermetrics Keyword Planner connector. New site files show up on their own after the next run.
- Optional per-site fields: `rent: {status: "rented", renter, monthlyUsd, since}` and `costs: {domainYearUsd}`. Rent can also be edited on the dashboard itself.
