// Cloudflare Worker for the intraday backtest project.
// Routes: /api/universe?name=fno|nifty50|nifty100|nifty500   -> symbols and industries (NSE files)
//         /api/bars?symbols=A,B,C (max 15)                    -> ~55 days of 5-minute candles from Yahoo
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const CORS = { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" };
const csv = (t) => t.split(/\r?\n/).filter(Boolean).map((l) => l.split(",").map((x) => x.trim().replace(/^"|"$/g, "")));
const FILES = {
  nifty50: "ind_nifty50list.csv",
  nifty100: "ind_nifty100list.csv",
  nifty500: "ind_nifty500list.csv",
};

async function text(u) {
  const r = await fetch(u, { headers: { "User-Agent": UA, "Accept": "*/*" } });
  if (!r.ok) throw new Error("NSE file returned " + r.status + " for " + u.split("/").pop());
  return r.text();
}

function parseList(t) {
  const A = csv(t);
  if (!A.length) return { symbols: [], sec: {} };
  const hi = A[0].findIndex((x) => /industry/i.test(x)), hs = A[0].findIndex((x) => /^symbol/i.test(x));
  const symbols = [], sec = {};
  A.slice(1).forEach((r) => { if (r[hs]) { symbols.push(r[hs]); if (hi >= 0) sec[r[hs]] = r[hi]; } });
  return { symbols, sec };
}

async function universe(name) {
  const base = "https://nsearchives.nseindia.com/content/";
  const secs = {};
  for (const f of ["ind_nifty500list.csv", "ind_niftytotalmarket_list.csv"]) {
    try { Object.assign(secs, parseList(await text(base + "indices/" + f)).sec); } catch (e) {}
  }
  let symbols;
  if (name === "fno") {
    const B = csv(await text(base + "fo/fo_mktlots.csv"));
    const hs = B[0].findIndex((x) => /^symbol/i.test(x));
    symbols = B.slice(1).map((r) => r[hs]).filter((s) => s && !/NIFTY|SENSEX|BANKEX/i.test(s));
  } else if (FILES[name]) {
    symbols = parseList(await text(base + "indices/" + FILES[name])).symbols;
  } else throw new Error("Unknown universe " + name);
  const sec = {};
  symbols.forEach((s) => { if (secs[s]) sec[s] = secs[s]; });
  return { symbols, sec };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function bars(sym, info) {
  for (const host of ["query1", "query2"]) {
    for (let a = 0; a < 2; a++) {
      try {
        const r = await fetch("https://" + host + ".finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(sym) + ".NS?interval=5m&range=55d", { headers: { "User-Agent": UA, "Accept": "application/json" } });
        if (r.status === 429 || r.status >= 500) { info.e = sym + ": Yahoo " + r.status; await sleep(500 * (a + 1)); continue; }
        if (!r.ok) { info.e = sym + ": Yahoo " + r.status; break; }
        const c = ((await r.json()).chart || {}).result;
        if (!c || !c[0]) { info.e = sym + ": no data for this symbol"; return null; }
        const ts = c[0].timestamp || [], q = ((c[0].indicators || {}).quote || [{}])[0];
        const out = { t: [], o: [], h: [], l: [], c: [], v: [] };
        const rd = (x) => Math.round(x * 100) / 100;
        ts.forEach((t, i) => {
          if (q.close[i] == null || q.open[i] == null || q.high[i] == null || q.low[i] == null) return;
          out.t.push(t); out.o.push(rd(q.open[i])); out.h.push(rd(q.high[i])); out.l.push(rd(q.low[i])); out.c.push(rd(q.close[i])); out.v.push(q.volume[i] || 0);
        });
        if (!out.t.length) { info.e = sym + ": empty candle list"; return null; }
        return out;
      } catch (e) { info.e = sym + ": " + String(e.message || e); }
    }
  }
  return null;
}

async function serve(req, ctx, ttl, build) {
  const cache = caches.default, key = new Request(req.url);
  const hit = await cache.match(key);
  if (hit) return hit;
  try {
    const res = new Response(JSON.stringify(await build()), { headers: { ...CORS, "Cache-Control": "public, max-age=" + ttl } });
    ctx.waitUntil(cache.put(key, res.clone()));
    return res;
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e.message || e) }), { status: 502, headers: CORS });
  }
}

export default {
  async fetch(req, env, ctx) {
    if (req.method === "OPTIONS") return new Response(null, { headers: { ...CORS, "Access-Control-Allow-Methods": "GET" } });
    const url = new URL(req.url), p = url.pathname;
    if (p === "/api/universe") {
      const name = url.searchParams.get("name") || "fno";
      return serve(req, ctx, 21600, () => universe(name));
    }
    if (p === "/api/bars") {
      const syms = (url.searchParams.get("symbols") || "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 15);
      if (!syms.length) return new Response(JSON.stringify({ error: "symbols missing" }), { status: 400, headers: CORS });
      return serve(req, ctx, 3600, async () => {
        const data = {}, info = {};
        for (let i = 0; i < syms.length; i += 5) await Promise.all(syms.slice(i, i + 5).map(async (s) => { data[s] = await bars(s, info); }));
        if (!Object.values(data).some(Boolean)) throw new Error("Yahoo returned no data (" + (info.e || "blocked or unavailable") + ")");
        return { ts: new Date().toISOString(), data, note: info.e || "" };
      });
    }
    return new Response(JSON.stringify({ ok: true, use: ["/api/universe?name=fno", "/api/bars?symbols=INFY,TCS"] }), { headers: CORS });
  },
};
