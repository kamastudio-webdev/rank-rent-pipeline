// rr-hub: voicemail + lead form endpoint for every rank-and-rent site.
// Routes:
//   POST /voice?site=<domain>      Twilio voice webhook -> greeting + record voicemail
//   POST /recording?site=<domain>  Twilio recording callback -> store lead, email it
//   POST /lead                     site quote form -> Turnstile check, store lead, email it
// Bindings: DB (D1 rr-leads), TURNSTILE_SECRET (secret), optional MAILER (send_email) + LEAD_FROM/LEAD_TO vars.

const SITES = {
  'pensacolahurricaneshutters.com': { brand: 'Pensacola Hurricane Shutters', service: 'hurricane shutters' },
  'foundationrepairmobileal.com': { brand: 'Foundation Repair Mobile AL', service: 'foundation repair' },
  'wellpumprepairocalafl.com': { brand: 'Well Pump Repair Ocala', service: 'well pump repair' },
  'stormshelterstulsa.com': { brand: 'Storm Shelters Tulsa', service: 'storm shelters' },
};

const xml = (s) => new Response(s, { headers: { 'Content-Type': 'text/xml' } });
const esc = (s) => String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);

async function emailLead(env, subject, lines) {
  if (!env.MAILER || !env.LEAD_FROM || !env.LEAD_TO) return false;
  const { EmailMessage } = await import('cloudflare:email');
  const body = lines.join('\r\n');
  const raw = [
    `From: Lead Hub <${env.LEAD_FROM}>`,
    `To: ${env.LEAD_TO}`,
    `Subject: ${subject.replace(/[\r\n]/g, ' ')}`,
    `Message-ID: <${crypto.randomUUID()}@${env.LEAD_FROM.split('@')[1]}>`,
    `Date: ${new Date().toUTCString()}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    '',
    body,
  ].join('\r\n');
  await env.MAILER.send(new EmailMessage(env.LEAD_FROM, env.LEAD_TO, raw));
  return true;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const site = url.searchParams.get('site');

    if (url.pathname === '/voice' && request.method === 'POST') {
      const s = SITES[site];
      const brand = s ? s.brand : 'our office';
      const cb = `${url.origin}/recording?site=${encodeURIComponent(site || '')}`;
      return xml(`<?xml version="1.0" encoding="UTF-8"?><Response>
<Say voice="Polly.Joanna">Thanks for calling ${esc(brand)}. We're with other customers right now. Please leave your name, your number, and what you need help with after the tone, and we'll call you back.</Say>
<Record maxLength="180" playBeep="true" trim="trim-silence" recordingStatusCallback="${esc(cb)}" recordingStatusCallbackMethod="POST"/>
<Say voice="Polly.Joanna">We didn't get a message. Please call back anytime. Goodbye.</Say>
</Response>`);
    }

    if (url.pathname === '/recording' && request.method === 'POST') {
      const f = await request.formData();
      const caller = f.get('From') || f.get('Caller') || '';
      const rec = f.get('RecordingUrl') ? `${f.get('RecordingUrl')}.mp3` : '';
      const duration = Number(f.get('RecordingDuration') || 0);
      // Twilio's recording callback doesn't always include From; look it up from the call if missing.
      const r = await env.DB.prepare('INSERT INTO leads (kind, site, caller, recording_url, duration) VALUES (?,?,?,?,?) RETURNING id')
        .bind('voicemail', site, caller, rec, duration).first();
      const sent = await emailLead(env, `Voicemail lead: ${site} (${duration}s)`, [
        `New voicemail on ${site}`, `Caller: ${caller || 'see call log'}`, `Length: ${duration} seconds`, `Listen: ${rec}`,
      ]).catch(() => false);
      if (sent) await env.DB.prepare('UPDATE leads SET emailed=1 WHERE id=?').bind(r.id).run();
      return new Response('ok');
    }

    if (url.pathname === '/lead' && request.method === 'POST') {
      const f = await request.formData();
      const s = f.get('site');
      if (!SITES[s]) return new Response('Unknown site', { status: 400 });
      const back = `https://${s}/thanks/`;
      if (f.get('website')) return Response.redirect(back, 303); // honeypot: bots fill hidden field
      const tok = f.get('cf-turnstile-response');
      const v = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: tok || '', remoteip: request.headers.get('CF-Connecting-IP') || '' }),
      }).then((x) => x.json());
      if (!v.success) return new Response('Please go back and complete the check before sending.', { status: 400 });
      const lead = ['name', 'phone', 'email', 'service', 'details'].map((k) => String(f.get(k) || '').slice(0, 2000));
      const r = await env.DB.prepare('INSERT INTO leads (kind, site, name, phone, email, service, details) VALUES (?,?,?,?,?,?,?) RETURNING id')
        .bind('form', s, ...lead).first();
      const sent = await emailLead(env, `Form lead: ${s} - ${lead[3]}`, [
        `New quote request on ${s}`, `Name: ${lead[0]}`, `Phone: ${lead[1]}`, `Email: ${lead[2]}`, `Service: ${lead[3]}`, '', lead[4],
      ]).catch(() => false);
      if (sent) await env.DB.prepare('UPDATE leads SET emailed=1 WHERE id=?').bind(r.id).run();
      return Response.redirect(back, 303);
    }

    return new Response('rr-hub', { status: 404 });
  },
};
