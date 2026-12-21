# rank-rent-pipeline

Automated deployment for rank-and-rent local lead gen sites.

- `sites/` one data file per site (niche, city, content, number)
- `site/` Astro template that builds any site from its data file
- `scripts/` API clients (Porkbun, Cloudflare, Netlify, Twilio, Google) and the job runner
- `jobs/` add a JSON job file and push; GitHub Actions runs it with the repo secrets
- `results/` the runner commits each job's result here

Spending jobs only run with `"approved": true` and a max spend, added after the owner says yes.
