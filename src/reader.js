import dns from "node:dns";
import net from "node:net";
import { Agent, EnvHttpProxyAgent, fetch } from "undici";

// The model chooses which URLs we fetch, so private and local addresses must be unreachable.
const blocked = new net.BlockList();
for (const [a, n] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]]) blocked.addSubnet(a, n, "ipv4");

/** IPv6 is allowed only in the global unicast range, minus ranges that can embed an IPv4 address. */
export const isPublic = (ip) => {
  if (net.isIPv4(ip)) return !blocked.check(ip, "ipv4");
  return /^[23]/.test(ip) && !/^(2002|2001:0{0,4}:)/i.test(ip);
};

const safeLookup = (host, opts, cb) =>
  dns.lookup(host, { ...opts, all: true }, (err, list) => {
    if (err) return cb(err);
    if (!list.every((a) => isPublic(a.address))) return cb(new Error("Address not allowed"));
    opts.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
  });

// Behind an outbound proxy the proxy resolves names, so it decides what is reachable.
const dispatcher = process.env.NODE_USE_ENV_PROXY === "1" ? new EnvHttpProxyAgent() : new Agent({ connect: { lookup: safeLookup } });

export function assertAllowed(raw) {
  const u = new URL(raw);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!/^https?:$/.test(u.protocol) || u.port || u.username || net.isIP(host) || !host.includes(".")) throw new Error("Address not allowed");
  return u;
}

const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", mdash: "—", ndash: "–", hellip: "…" };
const char = (n) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "");
const decode = (s) => s.replace(/&#x([\da-f]+);/gi, (_, h) => char(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => char(+d)).replace(/&(\w+);/g, (m, n) => entities[n] ?? m);
const isHtml = (s) => /^\s*(<!--[\s\S]*?-->\s*)*<(!doctype|html)/i.test(s);

export const toText = (s) =>
  isHtml(s)
    ? decode(
        s
          .replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, " ")
          .replace(/<\/?(p|li|h\d|div|td|th|tr|br|ul|ol|table|dd|dt)\b[^>]*>/gi, "\n")
          .replace(/<[^>]+>/g, ""),
      ).replace(/[ \t]*\n\s*/g, "\n")
    : s;

const linksOf = (s, base) => {
  const found = isHtml(s) ? [...s.matchAll(/<a\b[^>]*?href=["']([^"'#]+)/gi)].map((m) => decode(m[1])) : [...s.matchAll(/\]\(([^)\s#]+)/g)].map((m) => m[1]);
  const urls = found.flatMap((h) => (URL.canParse(h, base) ? [new URL(h, base)] : [])).filter((u) => /^https?:$/.test(u.protocol));
  return [...new Set(urls.map(String))].filter((u) => /auth|scope|review|verif|publish|app|develop|token|access|partner|permission|agent|integrat|market|director|submi|distribut|install/i.test(u)).slice(0, 60);
};

const MAX_BYTES = 3_000_000;

/** Where a docs site may keep a plain copy of a page that is built in the browser. */
export const markdownCopy = (raw) => {
  const u = new URL(raw);
  if (u.pathname === "/" || /\.\w{2,5}$/.test(u.pathname)) return null;
  u.pathname = `${u.pathname.replace(/\/$/, "")}.md`;
  u.hash = "";
  return String(u);
};

/** Fetch a public page. Returns {url, title, text, links}; throws a short reason when it cannot. */
export async function readPage(raw, signal, fetchPage = readOnce) {
  try {
    return await fetchPage(raw, signal);
  } catch (e) {
    const copy = e.emptyPage && markdownCopy(raw);
    if (!copy) throw e;
    return fetchPage(copy, signal).then((p) => ({ ...p, asked: raw }), () => { throw e; });
  }
}

async function readOnce(raw, signal) {
  let url = assertAllowed(raw);
  const limit = AbortSignal.any([AbortSignal.timeout(20_000), ...(signal ? [signal] : [])]);
  for (let hop = 0; hop < 6; hop++) {
    const r = await fetch(url, { dispatcher, redirect: "manual", signal: limit, headers: { "accept-language": "en", accept: "text/html,text/markdown,text/plain;q=0.9", "user-agent": "oauth-setup-guides" } });
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) {
      await r.body?.cancel();
      url = assertAllowed(new URL(r.headers.get("location"), url));
      continue;
    }
    const type = r.headers.get("content-type") ?? "";
    if (!r.ok || !/text\/|xhtml/.test(type)) {
      await r.body?.cancel();
      throw new Error(r.ok ? "Not a text page" : `The site answered ${r.status}`);
    }
    const chunks = [];
    let size = 0;
    for await (const c of r.body) {
      chunks.push(c);
      if ((size += c.length) > MAX_BYTES) throw new Error("Page too large");
    }
    const body = Buffer.concat(chunks).toString("utf8");
    const text = toText(body).trim();
    if (text.length < 300) throw Object.assign(new Error("No readable text; the page is probably built in the browser"), { emptyPage: true });
    const title = decode(body.match(/<title[^>]*>([^<]*)/i)?.[1] ?? body.match(/^(?:title:|#)\s*(.+)$/m)?.[1] ?? "").replace(/^#+\s*/, "").trim();
    return { url: String(url), asked: raw, title: title || String(url), text, links: linksOf(body, url) };
  }
  throw new Error("Too many redirects");
}

/** POST a form to a public address, under the same address rules. Returns {status, body}. */
export async function postForm(raw, form, signal) {
  let url = assertAllowed(raw);
  const limit = AbortSignal.any([AbortSignal.timeout(10_000), ...(signal ? [signal] : [])]);
  for (let hop = 0; hop < 3; hop++) {
    const r = await fetch(url, { dispatcher, method: "POST", redirect: "manual", signal: limit, headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded", "user-agent": "oauth-setup-guides" }, body: new URLSearchParams(form).toString() });
    if ((r.status === 307 || r.status === 308) && r.headers.get("location")) {
      await r.body?.cancel();
      url = assertAllowed(new URL(r.headers.get("location"), url));
      continue;
    }
    const chunks = [];
    let size = 0;
    for await (const c of r.body ?? []) {
      chunks.push(c);
      if ((size += c.length) > 100_000) throw new Error("Answer too large");
    }
    return { status: r.status, body: Buffer.concat(chunks).toString("utf8") };
  }
  throw new Error("Too many redirects");
}
