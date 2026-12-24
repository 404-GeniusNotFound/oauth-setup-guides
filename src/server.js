import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import * as store from "./store.js";
import * as views from "./views.js";
import { generate as realGenerate, GuideError } from "./pipeline.js";

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public");
const TYPES = { ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml" };

export function createApp({ generate = realGenerate, perHour = 5, perDay = 5, trustProxy = false, enabled = () => true } = {}) {
  const jobs = new Map(); // id -> {input, events, listeners, done}
  const hits = new Map(); // ip -> timestamps in the last hour
  let day = [];

  const limited = (ip) => {
    const now = Date.now();
    day = day.filter((t) => now - t < 86_400_000);
    for (const [k, v] of hits) {
      const kept = v.filter((t) => now - t < 3_600_000);
      kept.length ? hits.set(k, kept) : hits.delete(k);
    }
    const mine = hits.get(ip) ?? [];
    if (mine.length >= perHour) return `You have used your ${perHour} live guides for this hour. The library is still open.`;
    if (day.length >= perDay) return "Today's limit for live guides is used up. The library is still open.";
    hits.set(ip, [...mine, now]);
    day.push(now);
    return null;
  };

  const emit = (job, ev) => {
    job.events.push(ev);
    for (const l of job.listeners) l(ev);
  };

  const start = (input) => {
    const id = crypto.randomUUID();
    const job = { input, events: [], listeners: new Set(), done: false };
    jobs.set(id, job);
    generate(input, (stage, message) => emit(job, { type: "progress", stage, message }))
      .then((g) => {
        store.save(g);
        job.done = true;
        emit(job, { type: "done", slug: g.slug });
      })
      .catch((e) => {
        console.error(`Generation failed for ${JSON.stringify(input)}:`, e);
        job.done = true;
        const timedOut = e.name === "TimeoutError" || /abort/i.test(`${e.name} ${e.message}`);
        const known = e instanceof GuideError;
        emit(job, { type: "failed", message: timedOut ? "This took too long and was stopped. Try again, or use the app's website address." : known ? e.message : "Something went wrong while researching this app. Please try again." });
      })
      .finally(() => setTimeout(() => jobs.delete(id), 30 * 60_000).unref());
    return id;
  };

  const html = (res, status, body) => {
    res.writeHead(status, {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": "default-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
    });
    res.end(body);
  };
  const json = (res, status, body) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const readBody = async (req) => {
    let s = "";
    for await (const c of req) {
      s += c;
      if (s.length > 2000) throw Object.assign(new Error("Too long"), { status: 413 });
    }
    return s;
  };

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://x");
      const p = url.pathname;

      if (req.method === "POST" && p === "/api/generate") {
        let input;
        try {
          input = JSON.parse(await readBody(req)).input;
        } catch (e) {
          return json(res, e.status ?? 400, { error: "Send an app name or website." });
        }
        input = typeof input === "string" ? input.replace(/\s+/g, " ").trim() : "";
        if (input.length < 2 || input.length > 120 || !store.slugify(input)) return json(res, 400, { error: "Enter an app name or website." });
        const existing = store.find(input);
        if (existing) return json(res, 200, { slug: existing.slug });
        for (const [id, j] of jobs) if (!j.done && store.slugify(j.input) === store.slugify(input)) return json(res, 202, { job: id });
        if (!enabled()) return json(res, 503, { error: "Live generation is off because this server has no API key. The library still works." });
        const fwd = trustProxy ? req.headers["x-forwarded-for"]?.split(",").at(-1).trim() : null;
        const refusal = limited(fwd || req.socket.remoteAddress);
        if (refusal) return json(res, 429, { error: refusal });
        return json(res, 202, { job: start(input) });
      }

      if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error: "Method not allowed" });

      const ev = p.match(/^\/api\/jobs\/([\w-]+)\/events$/);
      if (ev) {
        const job = jobs.get(ev[1]);
        if (!job) return json(res, 404, { error: "Unknown job" });
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", "x-accel-buffering": "no" });
        const send = (e) => {
          res.write(`data: ${JSON.stringify(e)}\n\n`);
          if (e.type !== "progress") res.end();
        };
        const beat = setInterval(() => res.write(": keep-alive\n\n"), 15_000);
        res.on("close", () => {
          clearInterval(beat);
          job.listeners.delete(send);
        });
        const past = [...job.events];
        if (!job.done) job.listeners.add(send);
        past.forEach(send);
        return;
      }

      if (p === "/") return html(res, 200, views.home(store.library(), store.checked(), store.recent(), enabled()));
      if (p === "/healthz") return json(res, 200, { ok: true });

      const run = p.match(/^\/run\/([\w-]+)$/);
      if (run) {
        const job = jobs.get(run[1]);
        return job ? html(res, 200, views.run(run[1], job.input)) : html(res, 404, views.missing("", enabled()));
      }
      const guide = p.match(/^\/g\/([a-z0-9-]+)(\.json|\.md)?$/);
      if (guide) {
        const g = store.get(guide[1]);
        if (!g) return html(res, 404, views.missing(guide[1], enabled()));
        if (guide[2] === ".md") {
          res.writeHead(200, { "content-type": "text/markdown; charset=utf-8", "x-content-type-options": "nosniff" });
          return res.end(views.markdown(g));
        }
        return guide[2] ? json(res, 200, g) : html(res, 200, views.guide(g));
      }
      const file = p.match(/^\/([\w-]+\.(?:css|js|svg))$/);
      if (file && fs.existsSync(path.join(PUBLIC, file[1]))) {
        res.writeHead(200, { "content-type": TYPES[path.extname(file[1])], "cache-control": "max-age=300" });
        return fs.createReadStream(path.join(PUBLIC, file[1])).pipe(res);
      }
      html(res, 404, views.missing("", enabled()));
    } catch (e) {
      console.error(e);
      if (!res.headersSent) json(res, 500, { error: "Server error" });
      else res.end();
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.loadEnvFile();
  } catch {}
  const port = Number(process.env.PORT || 3000);
  createApp({
    perHour: Number(process.env.RATE_PER_HOUR || 5),
    perDay: Number(process.env.RATE_PER_DAY || 5),
    trustProxy: process.env.TRUST_PROXY === "1",
    enabled: () => Boolean(process.env.GEMINI_API_KEY),
  }).listen(port, () => console.log(`http://localhost:${port}`));
}
