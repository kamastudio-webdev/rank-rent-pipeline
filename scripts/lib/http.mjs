// Small fetch wrapper: JSON in/out, clear errors, never logs secrets.
export async function req(url, { method = 'GET', headers = {}, body, form, raw } = {}) {
  const opts = { method, headers: { ...headers } };
  if (form) {
    opts.body = new URLSearchParams(form);
    opts.headers['Content-Type'] = 'application/x-www-form-urlencoded';
  } else if (raw !== undefined) {
    opts.body = raw;
  } else if (body !== undefined) {
    opts.body = JSON.stringify(body);
    opts.headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, opts);
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const err = new Error(`${method} ${new URL(url).host}${new URL(url).pathname} -> HTTP ${res.status}: ${typeof data === 'string' ? data.slice(0, 300) : JSON.stringify(data).slice(0, 300)}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export function need(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing secret ${name}`);
  return v;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
