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
