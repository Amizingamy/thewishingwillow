// Wishing Tree: the wish wall and the counters. Everything else is plain files.
const TABLES = [
  "CREATE TABLE IF NOT EXISTS wishes (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, theme INTEGER NOT NULL, name TEXT, dev TEXT NOT NULL, day TEXT NOT NULL, hidden INTEGER DEFAULT 0)",
  "CREATE TABLE IF NOT EXISTS marks (kind TEXT NOT NULL, dev TEXT NOT NULL, ref INTEGER NOT NULL DEFAULT 0, day TEXT NOT NULL, PRIMARY KEY (kind, dev, ref))",
  "CREATE TABLE IF NOT EXISTS totals (kind TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0)",
  "CREATE INDEX IF NOT EXISTS bydev ON wishes (dev)",
  "CREATE INDEX IF NOT EXISTS byreport ON marks (ref) WHERE kind = 'report'",
  "CREATE INDEX IF NOT EXISTS byvisible ON wishes (hidden, id)",
];
let ready = false;
const json = (o, status = 200, cache = "no-store") =>
  new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": cache } });
const plain = (t) => t.toLowerCase().replace(/[@4]/g, "a").replace(/3/g, "e").replace(/[1!|]/g, "i").replace(/0/g, "o").replace(/[$5]/g, "s").replace(/(.)\1{2,}/g, "$1");
const RUDE = /\b(fuck\w*|shit\w*|bitch\w*|cunt\w*|dick|cock|pussy|porn\w*|sex|sexy|nude\w*|rape\w*|whore\w*|slut\w*|nigg\w*|fag\w*|retard\w*|chutiya\w*|madarchod\w*|bhenchod\w*|behenchod\w*|gandu\w*|randi|thevdiya\w*|otha|punda\w*|sunni|kill (him|her|them|you|all)|bomb\w*|terroris\w*|nazi\w*)\b/i;
const HEAVY = /\b(kill myself|end my life|end it all|suicid\w*|want to die|wanna die|not wake up|hurt myself|harm myself|self.?harm|disappear forever)\b/i;
const today = () => new Date().toISOString().slice(0, 10);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (!env.DB) return json({ error: "no-database" }, 503);
    try {
      if (!ready) { await env.DB.batch(TABLES.map((t) => env.DB.prepare(t))); ready = true; }
      return await route(url.pathname.slice(5), request, url, env);
    } catch (e) {
      return json({ error: "busy" }, 500);
    }
  },
};

async function mark(db, kind, dev, ref = 0) {
  const r = await db.prepare("INSERT OR IGNORE INTO marks (kind, dev, ref, day) VALUES (?, ?, ?, ?)").bind(kind, dev, ref, today()).run();
  const fresh = r.meta.changes > 0;
  if (fresh && (kind === "grown" || kind === "loved"))
    await db.prepare("INSERT INTO totals (kind, n) VALUES (?, 1) ON CONFLICT (kind) DO UPDATE SET n = n + 1").bind(kind).run();
  return fresh;
}
async function totals(db) {
  const { results } = await db.prepare("SELECT kind, n FROM totals").all();
  const o = { grown: 0, loved: 0, posted: 0 };
  results.forEach((r) => (o[r.kind] = r.n));
  return o;
}

async function route(path, request, url, env) {
  const db = env.DB, get = request.method === "GET";
  if (get && path === "stats") return json(await totals(db), 200, "public, max-age=20");
  if (get && path === "wall") {
    const before = Number(url.searchParams.get("before")) || 1e15, theme = url.searchParams.get("theme");
    const q = theme !== null && theme !== ""
      ? db.prepare("SELECT id, text, theme, name FROM wishes WHERE hidden = 0 AND id < ? AND theme = ? ORDER BY id DESC LIMIT 36").bind(before, Number(theme))
      : db.prepare("SELECT id, text, theme, name FROM wishes WHERE hidden = 0 AND id < ? ORDER BY id DESC LIMIT 36").bind(before);
    return json({ wishes: (await q.all()).results }, 200, "public, max-age=10");
  }
  // For you only: add ADMIN_KEY in the Cloudflare settings first
  const admin = env.ADMIN_KEY && url.searchParams.get("key") === env.ADMIN_KEY;
  if (get && path === "admin") {
    if (!admin) return json({ error: "no" }, 403);
    const hide = Number(url.searchParams.get("hide")), show = Number(url.searchParams.get("show"));
    if (hide) await db.prepare("UPDATE wishes SET hidden = 1 WHERE id = ?").bind(hide).run();
    if (show) await db.prepare("UPDATE wishes SET hidden = 0 WHERE id = ?").bind(show).run();
    const { results } = await db.prepare("SELECT id, day, theme, text, name, hidden FROM wishes ORDER BY id DESC LIMIT 5000").all();
    const cell = (v) => { v = String(v ?? ""); if (/^[=+\-@\t]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
    const t = await totals(db);
    const csv = [`"trees grown",${t.grown},"loved it",${t.loved},"wishes posted",${t.posted}`, "id,day,theme,wish,name,hidden", ...results.map((r) => [r.id, r.day, r.theme, cell(r.text), cell(r.name), r.hidden].join(","))].join("\r\n");
    return new Response("\ufeff" + csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=wishes.csv", "cache-control": "no-store" } });
  }
  if (request.method !== "POST") return json({ error: "not-found" }, 404);
  const from = request.headers.get("origin");
  if (from && new URL(from).host !== url.host) return json({ error: "no" }, 403);
  const raw = await request.text();
  if (raw.length > 1500) return json({ error: "too-long" }, 413);
  let b; try { b = JSON.parse(raw); } catch { return json({ error: "bad" }, 400); }
  const dev = String(b.dev || "");
  if (!/^[a-z0-9]{16,40}$/.test(dev)) return json({ error: "bad" }, 400);

  if (path === "grown" || path === "loved") { const fresh = await mark(db, path, dev); return json({ fresh, ...(await totals(db)) }); }
  if (path === "report") {
    const id = Number(b.id); if (!id) return json({ error: "bad" }, 400);
    if (await mark(db, "report", dev, id)) {
      const { n } = await db.prepare("SELECT COUNT(*) AS n FROM marks WHERE kind = 'report' AND ref = ?").bind(id).first();
      if (n >= 3) await db.prepare("UPDATE wishes SET hidden = 1 WHERE id = ?").bind(id).run();
    }
    return json({ ok: true });
  }
  if (path === "unpost") { await db.prepare("DELETE FROM wishes WHERE id = ? AND dev = ?").bind(Number(b.id) || 0, dev).run(); return json({ ok: true }); }
  if (path === "wish") {
    const text = String(b.text || "").replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e<>]/g, " ").replace(/\s+/g, " ").trim();
    const name = String(b.name || "").replace(/[^\p{L}\p{N}._@ -]/gu, "").trim().slice(0, 30) || null;
    const theme = Math.floor(Number(b.theme));
    if (text.length < 3 || text.length > 90 || !(theme >= 0 && theme <= 11)) return json({ error: "length" }, 400);
    if (HEAVY.test(text)) return json({ error: "care" }, 422);
    if (RUDE.test(text) || RUDE.test(plain(text)) || (name && RUDE.test(plain(name)))) return json({ error: "words" }, 422);
    if (/https?:|www\.|\.(com|in|net|org|io|me)\b|(\d[\s-]?){7,}|\S+@\S+\.\S+/i.test(text)) return json({ error: "links" }, 422);
    const mine = await db.prepare("SELECT COUNT(*) AS n FROM wishes WHERE dev = ?").bind(dev).first();
    if (mine.n >= 3) return json({ error: "enough" }, 429);
    const ip = request.headers.get("cf-connecting-ip") || "local";
    const h = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(today() + ip + url.host)))].slice(0, 12).map((x) => x.toString(16).padStart(2, "0")).join("");
    const used = await db.prepare("SELECT COUNT(*) AS n FROM marks WHERE kind = 'post' AND dev = ? AND day = ?").bind(h, today()).first();
    if (used.n >= 100) return json({ error: "enough" }, 429);
    const r = await db.prepare("INSERT INTO wishes (text, theme, name, dev, day) VALUES (?, ?, ?, ?, ?)").bind(text, theme, name, dev, today()).run();
    const id = r.meta.last_row_id;
    await mark(db, "post", h, id);
    await db.prepare("INSERT INTO totals (kind, n) VALUES ('posted', 1) ON CONFLICT (kind) DO UPDATE SET n = n + 1").run();
    return json({ id, text, theme, name });
  }
  return json({ error: "not-found" }, 404);
}
