import { claims } from "./schema.js";

const TAGS = /<\/?(?:mark|strong|b|em|i|code|span|p|div|br|sup|sub|a|img)(?:\s[^>]*)?\/?>/gi; // some Markdown pages mix in HTML

const norm = (s) =>
  s
    .replace(TAGS, "")
    .normalize("NFKC")
    .replace(/^\s*(?:\d+\.|[-*+])\s+/gm, "") // list markers
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1") // markdown links -> their text
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[*_`\\]/g, "") // emphasis and code marks sit against punctuation, so drop them
    .replace(/[#>|]/g, " ")
    .replace(/[‐-―]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/ - /g, " ") // list markers copied onto one line
    .replace(/ (?=[:;,.!?])/g, "")
    .trim()
    .toLowerCase();

export const sameUrl = (a, b) => {
  const n = (u) => {
    try {
      const x = new URL(u);
      return x.host.replace(/^www\./, "") + x.pathname.replace(/\/$/, "") + x.search;
    } catch {
      return null;
    }
  };
  return n(a) !== null && n(a) === n(b);
};

export function quoteOnPage(quote, text) {
  const q = norm(quote);
  const specific = q.split(" ").length >= 4 || q.length >= 30; // a full endpoint URL is specific enough
  return specific && norm(text).includes(q);
}

/** The passage around a quote, so a reviewer can judge it in context. */
export function passage(quote, text, around = 500) {
  const t = norm(text);
  const i = t.indexOf(norm(quote));
  return i < 0 ? "" : t.slice(Math.max(0, i - around), i + norm(quote).length + around);
}

/** Names such as scopes and fields in a claim that code finds on a page, however far they are from the quote. */
export function termsOnPage(claim, text) {
  const terms = new Set(claim.match(/[a-z][\w-]*(?:[:._/][\w-]+)+|[a-z]+_[a-z_]+/gi) ?? []);
  return [...terms].filter((t) => new RegExp(`(?<![\\w:./-])${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w:/-])`, "i").test(text.replace(/\\_/g, "_")));
}

const plain = (w) => norm(w).replace(/[^\p{L}\p{N}:/_.-]/gu, "").replace(/[.:]+$/, "");
const readable = (s) => s.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(TAGS, "").replace(/[*`]/g, "").replace(/[|#]/g, " ").replace(/\s+/g, " ").trim();

/** The page's own words where they nearly match a quote the model reworded, or null. */
export function closestText(quote, text) {
  const want = quote.split(/\s+/).map(plain).filter(Boolean);
  if (want.length < 8) return null;
  const words = readable(text).split(" ");
  const have = words.map(plain);
  const need = new Set(want);
  const size = Math.ceil(want.length * 1.3);
  let best = { share: 0 };
  for (let i = 0; i < have.length; i++) {
    if (have[i] !== want[0]) continue;
    const slice = new Set(have.slice(i, i + size));
    const share = [...need].filter((w) => slice.has(w)).length / need.size;
    if (share > best.share) best = { share, i };
  }
  if (best.share < 0.85) return null;
  let end = Math.min(best.i + size, words.length);
  // Keep the shortest stretch that still holds every matching word.
  const matched = (to) => new Set(have.slice(best.i, to).filter((w) => need.has(w))).size;
  const all = matched(end);
  while (end > best.i && matched(end - 1) === all) end--;
  return words.slice(best.i, end).join(" ");
}

/** Point a quote at the page it is really on, or replace a reworded one with the page's text. Null if neither works. */
function repair(q, pages) {
  const elsewhere = pages.find((p) => quoteOnPage(q.quote, p.text));
  if (elsewhere) return { url: elsewhere.url, quote: q.quote };
  const cited = pageFor(pages, q.url);
  const quote = cited && closestText(q.quote, cited.text);
  return quote && quoteOnPage(quote, cited.text) ? { url: cited.url, quote } : null;
}

/** Adds a quote, taken by code from a page that prints it, for each endpoint URL the kept quotes do not show. */
function endpointQuotes(setup, kept, pages) {
  const missing = [setup.authorizeUrl, setup.tokenUrl].filter((url) => url && !kept.some((q) => q.quote.includes(url)));
  const found = missing.flatMap((url) => {
    for (const p of pages) {
      const words = readable(p.text).split(" ");
      const i = words.findIndex((w) => w.includes(url) && !/[\w/-]/.test(w[w.indexOf(url) + url.length] ?? ""));
      const quote = i < 0 ? "" : words.slice(Math.max(0, i - 4), i + 1).join(" ");
      if (quote && quoteOnPage(quote, p.text)) return [{ url: p.url, quote }];
    }
    return [];
  });
  return kept.length || found.length === missing.length ? [...kept, ...found] : [];
}

const LIFETIME = /expires?_in["'`:=\s]{1,6}\d+|(?:expire|valid|last|lifetime)[^.\n]{0,60}\b(?:\d+|one|two|four|eight|an?)\s*(?:second|minute|hour|day|week)|\b\d+[ -](?:second|minute|hour|day)s?\b[^.\n]{0,40}(?:expir|lifetime)/i;
/** Whether a page read prints an address like https://acme.com/oauth/authorize. */
export const statesAuthorizeUrl = (pages) => pages.some((p) => /https?:\/\/[^\s"'`<>]*(?:authorize|oauth2?\/(?:v\d[\d.]*\/)?auth)\b/i.test(p.text));

/** Whether a page read gives an access token lifetime. The time and the token must share a sentence, because pages also date links and trials. */
export const statesLifetime = (pages) =>
  pages.some((p) =>
    p.text.split(/(?<=[.!?])\s|\n/).some((s) => /expires?_in["'`:=\s]{1,6}\d+/i.test(s) || (LIFETIME.test(s) && /token/i.test(s) && (!/refresh/i.test(s) || /access/i.test(s)))),
  );

/** "Page title > nearest heading above the quote", because a rule often applies only to what its section is about. */
export function sectionOf(quote, page) {
  const t = norm(page.text);
  const at = t.indexOf(norm(quote));
  let last = "";
  let from = 0;
  for (const [, heading] of page.text.matchAll(/^#{1,4}\s+(.+)$/gm)) {
    const i = t.indexOf(norm(heading), from);
    if (i < 0) continue;
    if (i > at) break;
    last = heading.trim();
    from = i;
  }
  return [page.title, last !== page.title && last].filter(Boolean).join(" > ");
}

/** Longer words and amounts ("90 days") of a claim that its passages do not show but the cited page does, such as items of a list further down. */
export function wordsElsewhere(claim, shown, text) {
  const page = norm(text);
  const seen = shown.join(" ");
  const words = new Set(norm(claim).match(/\d+ \p{L}{3,}|\p{L}{6,}/gu) ?? []);
  return [...words].filter((w) => !seen.includes(w) && page.includes(w));
}

function downgrade(claim, reason) {
  claim.evidence.status = "uncertain";
  claim.evidence.note = [reason, claim.evidence.note].filter(Boolean).join(" ");
}

const has = (page, url) => sameUrl(page.url, url) || (page.asked && sameUrl(page.asked, url)); // links often redirect
export const pageFor = (pages, url) => pages.find((p) => has(p, url));

/**
 * Drop every quote that is not really on a page fetched in this run. A "sourced" claim with
 * none left becomes uncertain; if some are left, the reviewer decides whether they are enough.
 * pages: [{url, asked?, title, text}]. Mutates the guide; returns the audit.
 */
export function verifyQuotes(guide, pages) {
  const list = claims(guide).filter((c) => c.evidence.status === "sourced");
  const downgraded = [];
  const rejectedQuotes = [];
  const repairedQuotes = [];
  for (const c of list) {
    let why = "No quote was given.";
    c.evidence.quotes = c.evidence.quotes.flatMap((q) => {
      const page = pageFor(pages, q.url);
      if (page && quoteOnPage(q.quote, page.text)) return [q];
      const parts = q.quote.split(/\s*(?:\.{3}|…)\s*/).filter(Boolean); // two passages joined with dots
      const real = parts.length > 1 && page ? parts.filter((part) => quoteOnPage(part, page.text)) : [];
      if (real.length) return real.map((quote) => ({ url: page.url, quote }));
      const fixed = repair(q, pages);
      const sentences = fixed || !page ? [] : q.quote.split(/(?<=[.!?])\s+/).filter((s) => quoteOnPage(s, page.text));
      if (sentences.length) return sentences.slice(0, 3).map((quote) => ({ url: page.url, quote })); // the reviewer decides if what is left is enough
      if (fixed) {
        repairedQuotes.push(`${c.id}: ${q.url} "${q.quote}" -> ${fixed.url} "${fixed.quote}"`);
        return [fixed];
      }
      why = page ? "The quoted text was not found on the cited page." : "The cited page was not read in this run.";
      rejectedQuotes.push(`${c.id}: ${why} ${q.url} "${q.quote}"`);
      return [];
    });
    if (c.id === "setup.endpoints") c.evidence.quotes = endpointQuotes(guide.setup, c.evidence.quotes, pages);
    // A page that prints the authorize URL shows that the app uses OAuth.
    if (c.id === "auth" && !c.evidence.quotes.length && guide.auth === "oauth2" && guide.setup.authorizeUrl) c.evidence.quotes = endpointQuotes({ authorizeUrl: guide.setup.authorizeUrl }, [], pages);
    if (!c.evidence.quotes.length) {
      downgrade(c, why);
      downgraded.push(`${c.id}: ${why}`);
    }
  }
  return { checked: list.length, downgraded, rejectedQuotes, repairedQuotes };
}

const SAYS_APPROVAL = /approv|review|verif|permission|certif|unlisted|without (?:any |being )?(?:submi|publish|list)|(?:optional|not required|no need|don't need|do not need)/i;
const FOR_TESTING = /test|sandbox|develop/i;

/**
 * Silence is not proof: "no approval" stays sourced only if a quote speaks about approval.
 * For the developer's own testing, a quote about a test or development mode is enough.
 */
// "Not required for private apps" says nothing about the public.
const ONLY_SOME = /private|internal|test|development|sandbox|custom|unlisted|personal|own (?:use|account)|single|fewer|less than|up to|until|unless|under \d/i;
const LISTING = /certif|listing|directory|marketplace|app store/i;
/** The provider's own sentence saying that its app review, certification or listing is optional. */
export function optionalReviewQuote(pages) {
  for (const p of pages) {
    for (const s of p.text.split(/(?<=[.!?])\s+|\n+/)) {
      if (s.length > 25 && s.length < 400 && !ONLY_SOME.test(s) && /(?:certif\w*|listing|publishing|app review|submitting your (?:app|integration))\b[^.]{0,80}\b(?:is|are)(?:n['’]t| not| only)?\s+(?:optional|required to|mandatory)/i.test(s) && (/optional/i.test(s) || /(?:n['’]t| not) (?:required|mandatory)/i.test(s))) return { url: p.url, quote: s.trim() };
    }
  }
  return null;
}

/** An optional listing or certification does not stand between an app and the public, whatever the model made of it. */
export function checkOptionalReview(guide, pages, audit) {
  const open = guide.paths.find((p) => /public|anyone|everyone/i.test(p.audience));
  const gates = guide.gates.filter((x) => x.kind === "app_review" && LISTING.test(x.detail));
  if (!open || (!gates.length && !(open.needsApproval !== "no" && LISTING.test(open.detail)))) return;
  if (guide.gates.some((x) => x.kind === "app_review" && !gates.includes(x))) return; // another review does apply
  const quote = optionalReviewQuote(pages);
  if (!quote) return;
  guide.gates = guide.gates.filter((x) => !gates.includes(x));
  open.needsApproval = "no";
  open.detail = "The provider says its certification or listing is optional, so it is not needed to connect users.";
  open.evidence = { status: "sourced", quotes: [quote], note: "" };
  const { time } = guide;
  time.wait = time.waitEvidence.status === "sourced" ? `None required. Optional listing: ${time.wait}` : "None required. Listing is optional";
  time.waitEvidence = { status: "sourced", quotes: [quote, ...time.waitEvidence.quotes], note: "" };
  audit.downgraded.push("gates: The provider calls its review optional, so it is not counted as a hurdle.");
}

export function checkApproval(guide, audit) {
  for (const p of guide.paths) {
    // "Approval needed" beside "no approval step was found": the explanation is the honest half.
    const foundNone = /\bno\b[^.]{0,40}\b(review|approval|verification)\b[^.]*(found|documented|mentioned|described)/i;
    if (p.needsApproval !== "no" && p.evidence.status === "uncertain" && !p.evidence.quotes.length && foundNone.test(`${p.detail} ${p.evidence.note}`)) p.needsApproval = "no";
  }
  guide.paths.forEach((p, i) => {
    if (p.needsApproval !== "no" || p.evidence.status !== "sourced") return;
    const own = /test|\byou\b/i.test(p.audience);
    if (p.evidence.quotes.some((q) => SAYS_APPROVAL.test(q.quote) || (own && FOR_TESTING.test(q.quote)))) return;
    const why = "No approval step was found, but no quote says that none is needed.";
    downgrade(p, why);
    audit.downgraded.push(`paths.${i}: ${why}`);
  });
  const unproven = guide.paths.some((p) => p.needsApproval === "no" && p.evidence.status === "uncertain");
  const answered = guide.gates.some((x) => x.kind === "app_review") || guide.paths.some((p) => p.needsApproval === "yes" && p.evidence.status === "sourced");
  if (unproven && !answered && !guide.openQuestions.some((q) => /approv|review|verif/i.test(q))) guide.openQuestions.push(`Does ${guide.app} review or approve apps before other people can connect? The pages read do not say, so ask its developer support.`);
}

/** Docs often print only "/oauth2/token". Complete it from an address on a page that was read, or leave it out. */
export function completeEndpoints(guide, pages) {
  for (const field of ["authorizeUrl", "tokenUrl"]) {
    const path = guide.setup[field].trim();
    if (!path || /^https?:\/\//i.test(path)) continue;
    const tail = path.replace(/^\/*/, "/").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const full = new RegExp(`https://[a-z0-9.-]+${tail}(?![\\w/-])`, "i");
    guide.setup[field] = pages.map((p) => p.text.match(full)?.[0]).find(Boolean) ?? "";
    if (!guide.setup[field]) guide.openQuestions.push(`What is the full ${field === "tokenUrl" ? "token" : "authorize"} URL? The pages read show only "${path}".`);
  }
}

const BLOCKED = /\b(?:can['’]?t|cannot|can not|not allowed|not permitted|are blocked|is blocked|unable to)\b/i;

/** Where the source says people are blocked and the claim only speaks of a warning, show the source's sentence instead. */
export function checkStrength(guide, audit) {
  for (const [name, list] of Object.entries({ paths: guide.paths, gates: guide.gates, nuances: guide.nuances })) {
    list.forEach((item, i) => {
      if (item.evidence.status !== "sourced" || !/warn/i.test(item.detail) || BLOCKED.test(item.detail)) return;
      const strong = item.evidence.quotes.find((q) => BLOCKED.test(q.quote) && !/warn/i.test(q.quote));
      if (!strong) return;
      (audit.reworded ??= []).push(`${name}.${i}: ${item.detail}`);
      item.detail = strong.quote[0].toUpperCase() + strong.quote.slice(1);
    });
  }
}

const DURATION = /\b(?:\d+|an?|one|two|three|four|five|six|a few|several|a couple of)(?:\s*(?:-|–|to)\s*\d+)?[\s-]+(?:business |working )?(?:day|week|month)s?\b/gi;

/** Whether a page says in one sentence how long a review or request takes. */
export const statesReviewTime = (pages) =>
  pages.some((p) => p.text.split(/(?<=[.!?])\s|\n/).some((s) => /review|approv|verif|submission|production request/i.test(s) && /respond|take|within|typical|usual|up to|longer/i.test(s) && (s.match(DURATION) ?? []).length > 0));

/** A note says what is unknown, so a waiting time in it that no page states was made up: drop that sentence. */
export function checkNotes(guide, pages, audit) {
  const texts = pages.map((p) => norm(p.text));
  const invented = (s) => (s.match(DURATION) ?? []).some((d) => !texts.some((t) => t.includes(norm(d))));
  for (const c of claims(guide)) {
    const kept = c.evidence.note.split(/(?<=[.!?])\s+/).filter((s) => !invented(s)).join(" ");
    if (kept === c.evidence.note) continue;
    audit.downgraded.push(`${c.id}: A note gave a time that is on no page read.`);
    c.evidence.note = kept || "No page read gives a time.";
  }
}

/** The console link must appear on a page that was read, and must not be the documentation itself. */
export function checkConsole(guide, pages, audit) {
  const url = guide.setup.consoleUrl;
  if (!url) return;
  const docsHome = URL.canParse(url) && new URL(url).pathname === "/" && pages.some((p) => new URL(p.url).host === new URL(url).host);
  const docs = URL.canParse(url) && (/^docs\./.test(new URL(url).host) || /^\/docs\//.test(new URL(url).pathname));
  const seen = pages.some((p) => p.text.includes(url) || (p.links ?? []).some((l) => sameUrl(l.replace(/[?#].*$/, ""), url.replace(/[?#].*$/, ""))));
  if (seen && !docsHome && !docs && !pageFor(pages, url)) return;
  guide.setup.consoleUrl = "";
  guide.openQuestions.push("What is the direct link to the page where the OAuth app is created?");
  audit.downgraded.push(`setup.consoleUrl: ${docsHome || docs || pageFor(pages, url) ? "This is a documentation page." : "This link was not on any page read."} ${url}`);
}

/**
 * Apply the critic's verdicts: [{id, verdict: "yes"|"mostly"|"no", reason}].
 * "mostly" stays sourced and shows what the source leaves out. A claim it skipped is not supported.
 */
export function applyCritic(guide, verdicts, audit) {
  const byId = new Map(verdicts.map((v) => [v.id, v]));
  for (const c of claims(guide)) {
    if (c.evidence.status !== "sourced") continue;
    const v = byId.get(c.id);
    if (v?.verdict === "yes") continue;
    if (v?.verdict === "mostly") {
      c.evidence.note = `Not stated by the source: ${v.reason}`;
      continue;
    }
    const why = `Reviewer pass: ${v?.reason || "no verdict returned."}`;
    downgrade(c, why);
    audit.downgraded.push(`${c.id}: ${why}`);
  }
  return audit;
}
