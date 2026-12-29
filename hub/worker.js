// rr-hub: voicemail + lead form endpoint for every rank-and-rent site.
// Routes:
//   POST /voice?site=<domain>      Twilio voice webhook -> greeting + record voicemail
//   POST /voice-done               after the message -> thank the caller and hang up
//   POST /recording?site=<domain>&from=<caller>  Twilio recording callback -> store lead, email it with the audio attached (silent ones are stored but not emailed)
//   POST /twilio-key               the repo's Action hands over the Twilio key (see recordings.mjs)
//   POST /lead                     site quote form -> Turnstile check, store lead, email it (junk is stored but not emailed)
// Bindings: DB (D1 rr-leads), TURNSTILE_SECRET + TURNSTILE_SECRET_2 (secrets, one per Turnstile widget), HUB_KEY (secret, encrypts the Twilio key), optional MAILER (send_email) + LEAD_FROM/LEAD_TO vars.

import { junkReason } from './junk.mjs';
import { isSilentRecording, recordingMp3, recordingSid, saveTwilioKey } from './recordings.mjs';

const SITES = {
  'pensacolahurricaneshutters.com': { brand: 'Pensacola Hurricane Shutters', service: 'hurricane shutters' },
  'foundationrepairmobileal.com': { brand: 'Foundation Repair Mobile AL', service: 'foundation repair' },
  'wellpumprepairocalafl.com': { brand: 'Well Pump Repair Ocala', service: 'well pump repair' },
  'stormshelterstulsa.com': { brand: 'Storm Shelters Tulsa', service: 'storm shelters' },
  'crawlspaceencapsulationhuntsvilleal.com': { brand: 'Crawl Space Encapsulation Huntsville', service: 'crawl space encapsulation' },
  'moldremediationmobile.com': { brand: 'Mold Remediation Mobile', service: 'mold remediation' },
  'hurricaneshuttersmobileal.com': { brand: 'Hurricane Shutters Mobile', service: 'hurricane shutters' },
  'stormsheltersspringfieldmo.com': { brand: 'Storm Shelters Springfield', service: 'storm shelters' },
  'crawlspacerepairgreenvillesc.com': { brand: 'Crawl Space Encapsulation Greenville', service: 'crawl space encapsulation' },
  'septicpumpinglakelandflorida.com': { brand: 'Septic Pumping Lakeland', service: 'septic pumping' },
  'craneservicemidland.com': { brand: 'Crane Service Midland', service: 'crane service' },
  'mobilehomemoversgreenvillesc.com': { brand: 'Mobile Home Movers Greenville', service: 'mobile home movers' },
  'foundationrepairtulsaoklahoma.com': { brand: 'Foundation Repair Tulsa', service: 'foundation repair' },
  'crawlspacerepairchattanooga.com': { brand: 'Crawl Space Encapsulation Chattanooga', service: 'crawl space encapsulation' },
  'crawlspacerepairknoxville.com': { brand: 'Crawl Space Encapsulation Knoxville', service: 'crawl space encapsulation' },
  'foundationrepairhuntsvillealabama.com': { brand: 'Foundation Repair Huntsville', service: 'foundation repair' },
  'septicpumpinggreenvillesouthcarolina.com': { brand: 'Septic Pumping Greenville', service: 'septic pumping' },
  'sewerlinerepairknoxville.com': { brand: 'Sewer Line Repair Knoxville', service: 'sewer line repair' },
  'septicpumpingboiseid.com': { brand: 'Septic Pumping Boise', service: 'septic pumping' },
  'sewerlinerepairboise.com': { brand: 'Sewer Line Repair Boise', service: 'sewer line repair' },
};

const xml = (s) => new Response(s, { headers: { 'Content-Type': 'text/xml' } });
const esc = (s) => String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);

async function emailLead(env, subject, lines, mp3) {
  if (!env.MAILER || !env.LEAD_FROM || !env.LEAD_TO) return false;
  const { EmailMessage } = await import('cloudflare:email');
  const text = ['Content-Type: text/plain; charset=utf-8', '', lines.join('\r\n')];
  const edge = `edge-${crypto.randomUUID()}`;
  const content = !mp3 ? text : [
    `Content-Type: multipart/mixed; boundary="${edge}"`, '',
    `--${edge}`, ...text,
    `--${edge}`, 'Content-Type: audio/mpeg; name="voicemail.mp3"', 'Content-Disposition: attachment; filename="voicemail.mp3"', 'Content-Transfer-Encoding: base64', '',
    mp3.replace(/.{76}/g, '$&\r\n'),
    `--${edge}--`,
  ];
  const raw = [
    `From: Lead Hub <${env.LEAD_FROM}>`,
    `To: ${env.LEAD_TO}`,
    `Subject: ${subject.replace(/[\r\n]/g, ' ')}`,
    `Message-ID: <${crypto.randomUUID()}@${env.LEAD_FROM.split('@')[1]}>`,
    `Date: ${new Date().toUTCString()}`,
    'MIME-Version: 1.0',
    ...content,
  ].join('\r\n');
  await env.MAILER.send(new EmailMessage(env.LEAD_FROM, env.LEAD_TO, raw));
  return true;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const site = url.searchParams.get('site');

    if (url.pathname === '/voice' && request.method === 'POST') {
      // Twilio's recording callback doesn't say who called, so pass the caller along.
      const from = String((await request.formData().catch(() => null))?.get('From') || '');
      const cb = `${url.origin}/recording?site=${encodeURIComponent(site || '')}&from=${encodeURIComponent(from)}`;
      return xml(`<?xml version="1.0" encoding="UTF-8"?><Response>
<Say voice="Polly.Joanna">Thanks for calling. We can't answer right now. Please leave your name, number and what you need after the beep.</Say>
<Record action="${esc(`${url.origin}/voice-done`)}" maxLength="180" playBeep="true" trim="trim-silence" recordingStatusCallback="${esc(cb)}" recordingStatusCallbackMethod="POST"/>
<Say voice="Polly.Joanna">We didn't get a message. Please call back anytime. Goodbye.</Say>
</Response>`);
    }

    // Without this, Twilio would replay the greeting after a message ends.
    if (url.pathname === '/voice-done' && request.method === 'POST') {
      return xml('<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="Polly.Joanna">Thank you. We will call you back soon. Goodbye.</Say><Hangup/></Response>');
    }

    if (url.pathname === '/recording' && request.method === 'POST') {
      const f = await request.formData();
      const caller = url.searchParams.get('from') || f.get('From') || '';
      const rec = f.get('RecordingUrl') ? `${f.get('RecordingUrl')}.mp3` : '';
      const duration = Number(f.get('RecordingDuration') || 0);
      const sid = recordingSid(f.get('RecordingSid') || rec);
      // The same recording twice is a repeat or a resend: email it again, but don't count a second lead.
      const known = sid && await env.DB.prepare('SELECT id, caller FROM leads WHERE recording_url LIKE ?').bind(`%${sid}.mp3`).first();
      const r = known || await env.DB.prepare('INSERT INTO leads (kind, site, caller, recording_url, duration) VALUES (?,?,?,?,?) RETURNING id')
        .bind('voicemail', site, caller, rec, duration).first();
      // Answer Twilio now and fetch the audio after, so a slow download can't time out the callback.
      ctx.waitUntil((async () => {
        const mp3 = await recordingMp3(env, sid);
        if (mp3 && !known && await isSilentRecording(env, sid, duration).catch(() => false)) {
          await env.DB.prepare('UPDATE leads SET junk=1, junk_reason=? WHERE id=?').bind('silent voicemail', r.id).run();
          return; // stored and shown on the dashboard, not emailed
        }
        const sent = await emailLead(env, `Voicemail lead: ${site} (${duration}s)`, [
          `New voicemail on ${site}`, `Caller: ${caller || known?.caller || 'see call log'}`, `Length: ${duration} seconds`,
          mp3 ? 'The recording is attached to this email.' : `The recording could not be attached. Listen here (Twilio sign-in needed): ${rec}`,
        ], mp3).catch(() => false);
        if (sent) await env.DB.prepare('UPDATE leads SET emailed=1 WHERE id=?').bind(r.id).run();
      })());
      return new Response('ok');
    }

    if (url.pathname === '/twilio-key' && request.method === 'POST') return saveTwilioKey(request, env);

    if (url.pathname === '/lead' && request.method === 'POST') {
      const f = await request.formData();
      const s = f.get('site');
      if (!SITES[s]) return new Response('Unknown site', { status: 400 });
      const back = `https://${s}/thanks/`;
      if (f.get('website')) return Response.redirect(back, 303); // honeypot: bots fill hidden field
      const tok = f.get('cf-turnstile-response');
      // Turnstile allows 10 hostnames per widget, so sites are split across widgets; try each widget's secret.
      let v = { success: false };
      for (const secret of [env.TURNSTILE_SECRET, env.TURNSTILE_SECRET_2, env.TURNSTILE_SECRET_3].filter(Boolean)) {
        v = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
          method: 'POST',
          body: new URLSearchParams({ secret, response: tok || '', remoteip: request.headers.get('CF-Connecting-IP') || '' }),
        }).then((x) => x.json());
        if (v.success) break;
      }
      if (!v.success) return new Response('Please go back and complete the check before sending.', { status: 400 });
      const lead = ['name', 'phone', 'email', 'service', 'details'].map((k) => String(f.get(k) || '').slice(0, 2000));
      const reason = junkReason({ phone: lead[1], details: lead[4] });
      const r = await env.DB.prepare('INSERT INTO leads (kind, site, name, phone, email, service, details, junk, junk_reason) VALUES (?,?,?,?,?,?,?,?,?) RETURNING id')
        .bind('form', s, ...lead, reason ? 1 : 0, reason || null).first();
      if (reason) return Response.redirect(back, 303); // stored and shown on the dashboard, not emailed
      const sent = await emailLead(env, `Form lead: ${s} - ${lead[3]}`, [
        `New quote request on ${s}`, `Name: ${lead[0]}`, `Phone: ${lead[1]}`, `Email: ${lead[2]}`, `Service: ${lead[3]}`, '', lead[4],
      ]).catch(() => false);
      if (sent) await env.DB.prepare('UPDATE leads SET emailed=1 WHERE id=?').bind(r.id).run();
      return Response.redirect(back, 303);
    }

    return new Response('rr-hub', { status: 404 });
  },
};
