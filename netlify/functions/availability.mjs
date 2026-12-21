// Shared data for Three Clocks: availability calendar + game priority list.
// GET  /api/availability                                  -> everything
// POST /api/availability {clock, date, status}            -> saves one calendar day (newest edit wins)
// POST /api/availability {type: "games", clock, list}     -> saves the whole game list (newest edit wins)
// POST /api/availability {type: "vote", clock, id, vote}  -> 👍 "up" / 👎 "down" / null on one game
// Existing calendar marks are kept: the data lives in Netlify Blobs, not in the deployed files.
import { getStore } from "@netlify/blobs";

const CLOCKS = ["wheel", "old", "cat", "sos"];
// "off" = out of touch, "ok" = possible, "ok@18:30" = possible from 18:30 (on that person's clock)
const VALID = /^(off|ok(@([01]\d|2[0-3]):[0-5]\d)?)$/;
const KEY = "availability";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[a-z0-9]{1,24}$/i;
const KEEP_DAYS = 120;                   // marks older than this are forgotten
const MAX_GAMES = 200;                 // to-do list + 🏆 done together

const empty = () => ({ days: { wheel: {}, old: {}, cat: {}, sos: {} }, last: null, games: { list: [], last: null } });

function cleanGames(raw) {
  const out = { list: [], last: null }, seen = new Set();
  if (raw && Array.isArray(raw.list)) {
    for (const it of raw.list) {
      if (out.list.length >= MAX_GAMES) break;
      if (!it || typeof it.id !== "string" || !ID_RE.test(it.id) || seen.has(it.id) || typeof it.title !== "string") continue;
      const title = it.title.trim().slice(0, 60);
      if (!title) continue;
      const votes = {};
      if (it.votes && typeof it.votes === "object") for (const c of CLOCKS) if (it.votes[c] === "up" || it.votes[c] === "down") votes[c] = it.votes[c];
      seen.add(it.id);
      const item = { id: it.id, title, done: it.done === true, votes };
      if (item.done && Number.isFinite(it.doneAt)) item.doneAt = it.doneAt;          // 🏆 done together
      if (item.done && CLOCKS.includes(it.doneBy)) item.doneBy = it.doneBy;
      out.list.push(item);
    }
  }
  const l = raw && raw.last;
  if (l && CLOCKS.includes(l.clock) && Number.isFinite(l.at)) out.last = { clock: l.clock, at: l.at };
  return out;
}

function clean(raw) {
  const out = empty();
  if (raw && typeof raw === "object" && raw.days) {
    for (const c of CLOCKS) {
      for (const [d, s] of Object.entries(raw.days[c] || {})) {
        if (DATE_RE.test(d) && typeof s === "string" && VALID.test(s)) out.days[c][d] = s;
      }
    }
  }
  const l = raw && raw.last;
  if (l && CLOCKS.includes(l.clock) && DATE_RE.test(l.date) && (l.status === null || (typeof l.status === "string" && VALID.test(l.status))) && Number.isFinite(l.at)) {
    out.last = { clock: l.clock, date: l.date, status: l.status, at: l.at };
  }
  out.games = cleanGames(raw && raw.games);
  return out;
}

function prune(state) {
  const cutoff = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString().slice(0, 10);
  for (const c of CLOCKS) for (const d of Object.keys(state.days[c])) if (d < cutoff) delete state.days[c][d];
}

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export default async (req) => {
  const store = getStore({ name: "three-clocks", consistency: "strong" });
  const state = clean(await store.get(KEY, { type: "json" }));

  if (req.method === "GET") return json(state);
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let edit;
  try { edit = await req.json(); } catch { return json({ error: "Bad JSON" }, 400); }
  if (!edit || typeof edit !== "object") return json({ error: "Bad edit" }, 400);

  if (edit.type === "games") {
    if (!CLOCKS.includes(edit.clock) || !Array.isArray(edit.list)) return json({ error: "Bad games" }, 400);
    // order/titles/done come from the edit, votes always stay as stored (they change only via "vote")
    const oldVotes = new Map(state.games.list.map(g => [g.id, g.votes]));
    state.games = cleanGames({ list: edit.list });
    for (const g of state.games.list) g.votes = oldVotes.get(g.id) || {};
    state.games.last = { clock: edit.clock, at: Date.now() };
  } else if (edit.type === "vote") {
    const g = state.games.list.find(x => x.id === edit.id);
    if (!CLOCKS.includes(edit.clock) || !g || !(edit.vote === null || edit.vote === "up" || edit.vote === "down")) return json({ error: "Bad vote" }, 400);
    if (edit.vote) g.votes[edit.clock] = edit.vote; else delete g.votes[edit.clock];
  } else {
    const { clock, date } = edit;
    const status = edit.status ? edit.status : null;
    if (!CLOCKS.includes(clock) || !DATE_RE.test(date) || !(status === null || (typeof status === "string" && VALID.test(status)))) {
      return json({ error: "Bad edit" }, 400);
    }
    if (status) state.days[clock][date] = status; else delete state.days[clock][date];
    state.last = { clock, date, status, at: Date.now() };
  }

  prune(state);
  await store.setJSON(KEY, state);
  return json(state);
};

export const config = { path: "/api/availability" };
