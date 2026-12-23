// Spots marketing pitches sent through the quote forms, so they can be set aside instead of emailed.
// Junk needs at least one thing only a marketer writes (STRONG) plus a second, different sign.
// One sign alone is never enough: a customer may mention Google, paste a link or mistype a phone number.
// Junk is still stored (leads.junk = 1 with the reason), so nothing is lost if this gets one wrong.

const STRONG = {
  'search engine pitch': /\bseo\b|search engine optimi[sz]ation|(answer|generative) engine optimi[sz]ation|\bback ?links?\b|guest post/i,
  'lists AI chatbots': (t) => count(t, ['chatgpt', 'gemini', 'claude', 'perplexity', 'copilot']) >= 2,
  'lists website builders': (t) => count(t, ['squarespace', 'shopify', 'wix', 'wordpress', 'godaddy', 'webflow', 'joomla']) >= 2,
  'sells web services': /\b(web ?site|web) (re)?(design|development) (services?|company|agency|team|packages?)\b|digital marketing (services?|agency|company)|social media (marketing|management) (services?|agency|company)/i,
};

const WEAK = {
  'criticises the website': /your (web ?)?site[^.!?]{0,80}\b(not|isn't|doesn't|never) (be )?(show|rank|appear|visible)|potential in your (web ?site|business)|(errors|issues|problems)[^.!?]{0,60}\b(your|the) (web ?)?site|ran a check/i,
  'offers rankings': /\b(we|i) (can |will |could )?(help|rank|get|boost|improve|increase|grow)\b[^.!?]{0,60}\b(business(es)?|web ?sites?|rank(ings?)?|google|traffic)\b/i,
  'asks for our contact details': /(provide|send|share|reply with|give)( me| us)?( with)? your ([a-z]+,? ){0,3}(name|phone|number|contact|email)/i,
  'contains a link': /https?:\/\/|\bwww\./i,
};

function count(text, words) {
  return words.filter((w) => new RegExp(`\\b${w}\\b`, 'i').test(text)).length;
}

// US numbers: area code and exchange both start 2-9. Numbers like 1201201200 can't be real.
export function impossiblePhone(phone) {
  const d = String(phone || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return d.length !== 10 || !/^[2-9]\d\d[2-9]/.test(d);
}

// Returns '' for a normal lead, or a short reason when the message is junk.
export function junkReason({ phone, details }) {
  const text = String(details || '');
  const hits = (rules) => Object.entries(rules).filter(([, r]) => (typeof r === 'function' ? r(text) : r.test(text))).map(([name]) => name);
  const strong = hits(STRONG);
  if (!strong.length) return '';
  const all = [...strong, ...hits(WEAK), ...(impossiblePhone(phone) ? ['impossible phone number'] : [])];
  return all.length >= 2 ? all.join(', ') : '';
}
