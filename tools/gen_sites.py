"""Generate sites/<slug>.json for a batch from niches.py + cities.py.

Usage: python3 tools/gen_sites.py tools/batch-16.json
The batch file lists {slug, niche, city, domain, phone?, theme, hero, second}.
Existing analyticsToken values are kept when a site file already exists.
"""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from niches import N
from cities import CITIES
from photos import P

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HUB = "https://rr-hub.matthewwoodring129.workers.dev/lead"
SITEKEY = "0x4AAAAAAG6zOtGSQYUSQJO2"


def fill(t, c):
    return t.format(city=c["city"], state=c["state"], county=c["county"], region=c["region"], stateName=c["stateName"])


def fmt_phone(p):
    if not p:
        return ""
    d = p[-10:]
    return f"({d[:3]}) {d[3:6]}-{d[6:]}"


def photo(key):
    pid, alt, name, user = P[key]
    return {"url": f"https://images.unsplash.com/{pid}", "alt": alt, "photographer": name,
            "photographerUrl": f"https://unsplash.com/@{user}"}


def build(b):
    n, c = N[b["niche"]], CITIES[b["city"]]
    f = lambda t: fill(t, c)
    brand = b.get("brand") or f'{n["niche"]} {c["city"]}'
    places = c["places"]
    out = {
        "slug": b["slug"], "domain": b["domain"], "brand": brand, "niche": n["niche"],
        "city": c["city"], "state": c["state"],
        "phone": b.get("phone", ""), "phoneDisplay": fmt_phone(b.get("phone")),
        "formEndpoint": HUB, "turnstileSiteKey": b.get("turnstileSiteKey", SITEKEY),
        "disclosure": f'We connect you with independent local {n["trade"]}.',
        "theme": b["theme"],
        "images": {"hero": photo(b["hero"]), "second": photo(b["second"])},
        "seo": {"homeTitle": f'{n["niche"]} in {c["city"]}, {c["state"]} | {n["titleTail"]}',
                "homeDescription": f(n["desc"])},
        "hero": {"headline": f(n["headline"]), "sub": f(n["sub"])},
        "intro": [f(p) for p in n["intro"]],
        "services": [{"slug": s, "name": nm, "summary": f(sm), "body": [f(x) for x in body]}
                     for s, nm, sm, body in n["services"]],
        "serviceArea": {"intro": [f'This site covers {c["city"]} and nearby communities across {c["region"]}. '
                                  f'Ask about your exact address when you call.'],
                        "places": places},
        "localNotes": [{"title": t, "body": bd} for t, bd in c["notes"]],
        "costGuide": {"intro": [f'Prices for {n["niche"].lower()} depend on the size of the job, access and what the {n["pro"]} finds on site.',
                                "These are typical U.S. price ranges to help you plan. Your contractor's written quote is the only number that counts."],
                      "rows": [{"item": i, "range": r} for i, r in n["cost"]],
                      "note": f'Ranges are general planning figures, not quotes. Local prices in {c["city"]} can be higher or lower.'},
        "faqs": [{"q": f(q), "a": f(a)} for q, a in n["faqs"]],
        "about": [f'{brand} is a small local referral service for {c["city"]}-area homeowners and businesses. '
                  f'We built this site to explain {n["niche"].lower()} options and costs in plain language and make it easy to reach a local {n["pro"]}.',
                  f"We are not a contractor and we don't do the work ourselves. When you call or send the form, we take down what you need and look for an independent {n['pro']} who serves your area. "
                  f"If there's a match, they give you the quote, do the work and stand behind it. We can't promise a match for every request, so for an emergency it's wise to call around as well."],
    }
    if b.get("analyticsToken"):
        out["analyticsToken"] = b["analyticsToken"]
    path = os.path.join(ROOT, "sites", f'{b["slug"]}.json')
    if os.path.exists(path):
        old = json.load(open(path))
        if old.get("analyticsToken"):
            out["analyticsToken"] = old["analyticsToken"]
    json.dump(out, open(path, "w"), indent=2)
    return path


if __name__ == "__main__":
    for b in json.load(open(sys.argv[1])):
        print(build(b))
