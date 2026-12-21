// Three Clocks – custom daily cards (facts + horoscopes) uploaded via the hidden admin panel.
//   GET  /api/cards                                   -> uploaded entries (everyone needs them)
//   POST /api/cards {password, entries:[...]}         -> replaces ALL uploaded entries
//   POST /api/cards {password, action: "clear"}       -> removes all uploaded entries (built-in ones show again)
// The password is NOT in any file: set it in Cloudflare as a secret named ADMIN_PASSWORD.

const CLOCKS = ["wheel", "old", "cat", "sos"];
const TYPES = ["fact", "horo"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const KEY = "cards";
const MAX_ENTRIES = 3000;
const MAX_TEXT = 600;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

function sameText(a, b) {                       // compares without leaking where the difference is
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export async function onRequest({ request, env }) {
  const kv = env.CLOCKS_KV;
  if (!kv) return json({ error: "Storage not connected: add a KV binding named CLOCKS_KV" }, 500);

  if (request.method === "GET") {
    const stored = await kv.get(KEY, "json");
    return json(stored || { entries: {}, count: 0, updated: null });
  }
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const pw = env.ADMIN_PASSWORD;
  if (!pw) return json({ error: "Uploads are switched off. Set a secret named ADMIN_PASSWORD in Cloudflare first." }, 403);

  let body;
  try { body = await request.json(); } catch { return json({ error: "Bad request" }, 400); }
  if (!body || typeof body.password !== "string" || !sameText(body.password, pw)) {
    await new Promise(r => setTimeout(r, 1500));   // slows down guessing
    return json({ error: "Wrong password" }, 401);
  }

  if (body.action === "clear") {
    const out = { entries: {}, count: 0, updated: Date.now() };
    await kv.put(KEY, JSON.stringify(out));
    return json(out);
  }

  if (!Array.isArray(body.entries)) return json({ error: "No entries" }, 400);
  const entries = {}, problems = [];
  body.entries.slice(0, MAX_ENTRIES).forEach((e, i) => {
    const ok = e && DATE_RE.test(e.date) && CLOCKS.includes(e.person) && TYPES.includes(e.type) &&
      typeof e.text === "string" && e.text.trim();
    if (!ok) { if (problems.length < 10) problems.push(i + 2); return; }   // +2 = CSV line number (header is line 1)
    entries[`${e.date}|${e.person}|${e.type}`] = e.text.trim().slice(0, MAX_TEXT);
  });
  const out = { entries, count: Object.keys(entries).length, updated: Date.now() };
  await kv.put(KEY, JSON.stringify(out));
  return json({ ...out, skippedLines: problems });
}
