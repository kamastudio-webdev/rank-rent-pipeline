import { req, need } from './http.mjs';

const sid = () => need('TWILIO_ACCOUNT_SID');
const BASE = () => `https://api.twilio.com/2010-04-01/Accounts/${sid()}`;
const auth = () => ({
  Authorization: 'Basic ' + Buffer.from(`${need('TWILIO_API_KEY_SID')}:${need('TWILIO_API_KEY_SECRET')}`).toString('base64'),
});

export const account = () => req(`${BASE()}.json`, { headers: auth() });
export const balance = () => req(`${BASE()}/Balance.json`, { headers: auth() });

// Search local numbers (voice capable) in an area code, optionally near a city.
export async function search(areaCode, { inRegion, inLocality, limit = 5 } = {}) {
  const q = new URLSearchParams({ AreaCode: String(areaCode), VoiceEnabled: 'true', PageSize: String(limit) });
  if (inRegion) q.set('InRegion', inRegion);
  if (inLocality) q.set('InLocality', inLocality);
  const r = await req(`${BASE()}/AvailablePhoneNumbers/US/Local.json?${q}`, { headers: auth() });
  return (r.available_phone_numbers || []).map((n) => ({ number: n.phone_number, locality: n.locality, region: n.region }));
}

export async function listOwned() {
  const r = await req(`${BASE()}/IncomingPhoneNumbers.json?PageSize=1000`, { headers: auth() });
  return r.incoming_phone_numbers || [];
}

// Buy a number and point its voice webhook at the voicemail hub.
export const buy = (phoneNumber, { friendlyName, voiceUrl }) =>
  req(`${BASE()}/IncomingPhoneNumbers.json`, {
    method: 'POST',
    headers: auth(),
    form: { PhoneNumber: phoneNumber, FriendlyName: friendlyName, VoiceUrl: voiceUrl, VoiceMethod: 'POST' },
  });

export const setVoiceUrl = (numberSid, voiceUrl) =>
  req(`${BASE()}/IncomingPhoneNumbers/${numberSid}.json`, { method: 'POST', headers: auth(), form: { VoiceUrl: voiceUrl, VoiceMethod: 'POST' } });
