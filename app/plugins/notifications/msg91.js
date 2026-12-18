/**
 * MSG91 SMS (India, DLT) — Flow API v5.
 *   POST https://control.msg91.com/api/v5/flow/   header: authkey
 *   { template_id, short_url: "0", recipients: [{ mobiles: "919876543210", var1: "…", var2: "…" }] }
 * The template (and its DLT template id / sender id) is created in the MSG91 panel; here we send its id and variables.
 */
export const MSG91_URL = 'https://control.msg91.com/api/v5/flow/';

/** "+91 98765 43210" → "919876543210" (country code added when missing). Returns null when not a mobile number. */
export function toMsisdn(phone, country = '91') {
  let d = String(phone || '').replace(/[^\d+]/g, '');
  if (!d) return null;
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = country + d.slice(1);
  else if (d.length === 10) d = country + d;
  if (!/^\d{11,15}$/.test(d)) return null;
  if (d.startsWith('91') && !/^91[6-9]\d{9}$/.test(d)) return null; // Indian mobiles: 10 digits starting 6–9
  return d;
}

/**
 * Send one SMS. Returns { ok, id?, error?, status }. Never throws for provider errors.
 * fetchImpl is injectable for tests.
 */
export async function sendFlow({ authKey, templateId, mobile, vars = {}, senderId = null, timeoutMs = 10_000, fetchImpl = globalThis.fetch }) {
  if (!authKey) return { ok: false, error: 'MSG91 auth key is not set.' };
  if (!templateId) return { ok: false, error: 'The SMS template has no MSG91 template ID.' };
  const body = { template_id: templateId, short_url: '0', recipients: [{ mobiles: mobile, ...vars }] };
  if (senderId) body.sender = senderId;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(MSG91_URL, { method: 'POST', headers: { authkey: authKey, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
    let json = null;
    try { json = await res.json(); } catch { json = null; }
    if (res.ok && json?.type === 'success') return { ok: true, id: String(json.message || json.request_id || ''), status: res.status };
    return { ok: false, status: res.status, error: String(json?.message || `MSG91 answered ${res.status}`).slice(0, 300) };
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? 'MSG91 did not answer in time.' : `Could not reach MSG91: ${err.message}` };
  } finally { clearTimeout(timer); }
}

export default { sendFlow, toMsisdn, MSG91_URL }; 
