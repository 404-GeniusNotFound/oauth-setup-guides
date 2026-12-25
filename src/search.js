import { readPage } from "./reader.js";
import { slugify } from "./store.js";

// Finds a provider's documentation without a paid search API: the model names likely sites and pages,
// and this code opens them, along with the usual documentation addresses, and ranks the links it finds.

const WORTH = [
  [/oauth/i, 6],
  [/review|verif|approv|submi|publish|distribut/i, 4],
  [/scope|permission/i, 3],
  [/creat(e|ing)|regist(er|ration)/i, 3],
  [/\bagents?\b/i, 3], // pages for agent builders can set their own rules
  [/marketplace|directory|partner/i, 2],
  [/\bauth(?!or)/i, 2],
  [/develop|\bapi\b|\bapps?\b/i, 1],
];
const NOISE = /blog|changelog|customer-stor|careers|legal|privacy|terms|pricing|log-?in|sign-?up|\/news|press|template|case-stud|contact-sales|\/demo|llms-full/i;
const FILE = /\.(png|jpe?g|gif|webp|svg|ico|css|js|json|pdf|zip|xml|mp4)$/i;
const LOCALE = /\/(intl\/)?(?!en\b)[a-z]{2}(-[a-z]{2,4})?\//i; // translated copies
const DOCS = /^(docs?|developers?|api|dev|help|support)\.|\/(docs?|developers?|api|reference)(\/|$)/i;

const score = (u, title) => {
  const text = `${u.host}${u.pathname} ${title}`;
  const worth = WORTH.reduce((n, [re, w]) => n + (re.test(text) ? w : 0), 0);
  if (!worth) return 0;
  return worth + (DOCS.test(u.host + u.pathname) ? 4 : 0) - (NOISE.test(text) ? 6 : 0) - (LOCALE.test(u.pathname) ? 6 : 0);
};

// Many products of these two companies share one sign-in system, whose approval rules the product's own pages rarely link to.
const SHARED = {
  "microsoft.com": [
    ["https://learn.microsoft.com/en-us/entra/identity-platform/publisher-verification-overview", "Publisher verification: which apps users cannot approve themselves"],
    ["https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/configure-user-consent", "When a customer's admin must approve an app"],
    ["https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow", "Authorize and token URLs"],
    ["https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app", "Register an app"],
    ["https://learn.microsoft.com/en-us/entra/identity-platform/access-tokens", "Access token lifetime"],
    ["https://learn.microsoft.com/en-us/entra/identity-platform/refresh-tokens", "Refresh token lifetime"],
  ],
  "google.com": [
    ["https://support.google.com/cloud/answer/13463073", "OAuth app verification"],
    ["https://support.google.com/cloud/answer/15549945", "Audience: testing, published and internal apps"],
    ["https://developers.google.com/identity/protocols/oauth2", "OAuth 2.0 and token expiry"],
  ],
};

/** docs.example.co.uk -> example.co.uk */
export const site = (host) => host.split(".").slice(/\.(co|com|org|net|gov|ac)\.\w\w$/.test(host) ? -3 : -2).join(".");

const hostOf = (raw) => {
  const s = String(raw).trim();
  const url = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  const host = URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "") : "";
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(host) ? host : null;
};

/** Names Composio may use for the app: "zoom.us" -> zoom, "Google Drive" -> google_drive, googledrive. */
export function toolkitNames(input) {
  const host = /^\S+\.[a-z]{2,}(\/|$)/i.test(input.trim()) ? hostOf(input) : null;
  const name = slugify(host ? site(host).split(".")[0] : input).replace(/-/g, "_");
  return [...new Set([name, name.replaceAll("_", ""), name.replace(/^microsoft_/, "")])].filter(Boolean);
}

const entrances = (host) => {
  const s = site(host);
  return [`https://${host}/llms.txt`, `https://${host}/`, `https://${s}/developers`, `https://${s}/docs`, `https://${s}/developers/llms.txt`, `https://${s}/docs/llms.txt`, ...["docs", "developers", "developer", "api"].flatMap((d) => [`https://${d}.${s}/llms.txt`, `https://${d}.${s}/`])];
};

/** input: what the visitor typed. guess: {websites, pages} from the model. Returns [{url, title}], best first. */
export async function findDocs(input, guess, { read = readPage, signal } = {}) {
  const typed = /\.[a-z]{2,}/i.test(input) ? hostOf(input) : null;
  const hosts = [...new Set([typed, ...guess.websites.map(hostOf)].filter(Boolean))].slice(0, 3);
  const guessed = guess.pages.filter((p) => URL.canParse(p)).slice(0, 8);
  const sites = new Set([...hosts, ...guessed.map(hostOf).filter(Boolean)].map(site));

  const found = new Map(); // address -> {url, title, points}
  const add = (raw, title = "", bonus = 0) => {
    if (!URL.canParse(raw)) return;
    const u = new URL(raw);
    u.hash = "";
    if (!/^https?:$/.test(u.protocol) || !sites.has(site(u.hostname)) || FILE.test(u.pathname) || u.search.length > 60) return;
    const points = score(u, title) + bonus;
    const key = u.host.replace(/^www\./, "") + u.pathname.replace(/(\.md|\/)$/, ""); // a page and its Markdown copy count once
    const old = found.get(key);
    if (points > 0 && (!old || points > old.points || (points === old.points && u.href < old.url))) found.set(key, { url: u.href, title: title || old?.title || "", points });
  };
  const open = async (url, isGuess) => {
    const page = await read(url, AbortSignal.any([AbortSignal.timeout(12_000), ...(signal ? [signal] : [])]));
    if (isGuess) add(page.url, page.title, 3);
    for (const [, title, href] of page.text.matchAll(/\[([^\]\n]{2,120})\]\((https?:[^)\s]+)\)/g)) add(href, title);
    for (const href of page.links) add(href);
  };
  const best = () => [...found.values()].sort((a, b) => b.points - a.points || (a.url < b.url ? -1 : 1)); // ties by address, so the same pages always give the same list

  const first = [...new Set([...guessed, ...hosts.flatMap(entrances)])];
  await Promise.allSettled(first.map((u) => open(u, guessed.includes(u))));
  // One step further, because a documentation home page often links to the page that matters.
  await Promise.allSettled(best().filter((l) => !first.includes(l.url)).slice(0, 5).map((l) => open(l.url)));
  signal?.throwIfAborted();
  const shared = [...new Set(hosts.map(site))].flatMap((s) => SHARED[s] ?? []).map(([url, title]) => ({ url, title }));
  return [...shared, ...best().filter((l) => !shared.some((x) => x.url === l.url))].slice(0, 40).map(({ url, title }) => ({ url, title }));
}
