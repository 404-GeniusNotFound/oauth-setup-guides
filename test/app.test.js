import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ApiError } from "@google/genai";
import { probeToken, readAnswer } from "../src/probe.js";
import { generate, APPROVAL_PAGE } from "../src/pipeline.js";
import { assertAllowed, isPublic, markdownCopy, postForm, readPage } from "../src/reader.js";
import { createApp } from "../src/server.js";
import { difficulty, claims, DraftGuide } from "../src/schema.js";
import { quoteOnPage, verifyQuotes, checkApproval, checkOptionalReview, optionalReviewQuote, checkConsole, checkNotes, checkStrength, completeEndpoints, termsOnPage, statesLifetime, statesAuthorizeUrl, statesReviewTime, closestText, sectionOf, wordsElsewhere } from "../src/verify.js";
import { library, slugify, find } from "../src/store.js";
import { findDocs, site, toolkitNames } from "../src/search.js";
import { replay } from "../scripts/replay.js";
import * as views from "../src/views.js";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "guides-"));

const PAGE = { url: "https://docs.acme.test/oauth", text: "Create an app in the console. Every public app must pass **App Review** before launch. Tokens last one hour." };
const src = (quote, url = PAGE.url) => ({ status: "sourced", quotes: [{ url, quote }], note: "" });
const unsure = { status: "uncertain", quotes: [], note: "Ask support." };
const draft = () => ({
  app: "Acme", website: "https://acme.test", auth: "oauth2", authEvidence: src("Create an app in the console."), verdict: "Needs review.",
  shortcut: { available: "unknown", detail: "Not listed.", evidence: unsure },
  time: { handsOnMinutes: { min: 10, max: 20 }, wait: "Unknown", waitEvidence: src("Review takes exactly three business days") },
  paths: [{ audience: "Public", needsApproval: "yes", detail: "Review first.", evidence: src("must pass App Review before launch") }],
  gates: [{ kind: "app_review", detail: "Review.", evidence: src("Every public app must pass App Review") }],
  setup: { consoleUrl: "javascript:alert(1)", authorizeUrl: "", tokenUrl: "", scopes: "read", tokens: "1 hour", endpointsEvidence: unsure, scopesEvidence: src("Scopes are listed on some other page", "https://never-read.test/"), tokensEvidence: src("Tokens last one hour.") },
  steps: [{ title: "Create <script>x</script>", detail: "Go.", owner: "you", evidence: unsure }], nuances: [], openQuestions: [],
});

/** Stands in for the Gemini SDK: replays scripted responses and records the requests. */
function fakes(responses) {
  const calls = [];
  const client = { models: { generateContent: async (p) => {
    calls.push(JSON.parse(JSON.stringify(p)));
    const r = responses.shift();
    if (r instanceof Error) throw r;
    return r;
  } } };
  const read = async (url) => {
    if (url !== PAGE.url) throw new Error("The site answered 404");
    return { ...PAGE, title: "OAuth", links: [] };
  };
  return { calls, client, read };
}
const reply = (parts, finishReason = "STOP") => ({ candidates: [{ finishReason, content: { role: "model", parts } }] });
const json = (o) => reply([{ text: JSON.stringify(o) }]);
const reads = (...urls) => reply(urls.map((url, i) => ({ functionCall: { id: `c${i}`, name: "read_page", args: { url } }, thoughtSignature: "sig" })));

test("pipeline: reads pages, repairs bad JSON, downgrades bad quotes, then applies the reviewer", async () => {
  const ids = claims(draft()).filter((c) => c.evidence.status === "sourced").map((c) => c.id);
  const f = fakes([
    json({ websites: ["docs.acme.test"], pages: [PAGE.url] }),
    reads(PAGE.url, "https://docs.acme.test/missing"),
    reply([{ text: "done" }]),
    reply([{ text: "nothing is missing" }]),
    json({ app: "Acme" }),
    json(draft()),
    json({ verdicts: ids.filter((i) => i !== "gates.0").map((id) => ({ id, verdict: id === "paths.0" ? "no" : id === "setup.tokens" ? "mostly" : "yes", reason: "Too broad." })) }),
    json({ verdict: "Short verdict." }),
  ]);
  const seen = [];
  const g = await generate("acme.test", (_, m) => seen.push(m), f);
  assert.equal(f.calls.length, 8);
  assert.match(f.calls[3].contents.at(-1).parts[0].text, /Before you finish/, "asked once to look for gaps");
  assert.ok(!JSON.stringify(f.calls).includes("googleSearch"), "no paid search");
  assert.ok(f.calls[1].contents[0].parts[0].text.includes(PAGE.url), "links found by code reach the model");
  assert.deepEqual(f.calls.map((c) => c.config.thinkingConfig?.thinkingLevel), ["LOW", "HIGH", "HIGH", "HIGH", "MEDIUM", "MEDIUM", "HIGH", "LOW"], "research and review ask for full thinking");
  assert.equal(g.verdict, "Short verdict.");
  assert.equal(g.time.wait, "Not confirmed");
  assert.doesNotMatch(f.calls[7].contents[0].parts[0].text, /Wait for the review/, "failed claims stay out of the headline");
  assert.equal(f.calls[2].contents.at(-2).parts[0].thoughtSignature, "sig", "history is sent back unchanged");
  assert.match(f.calls[2].contents.at(-1).parts[1].functionResponse.response.error, /404/);
  assert.match(f.calls[5].contents.at(-1).parts[0].text, /not valid/);
  assert.ok(seen.includes(`Reading ${PAGE.url}`));
  assert.equal(g.time.waitEvidence.status, "uncertain", "invented quote");
  assert.equal(g.setup.scopesEvidence.status, "uncertain", "page never read");
  assert.equal(g.paths[0].evidence.status, "uncertain", "reviewer said no");
  assert.equal(g.gates[0].evidence.status, "uncertain", "reviewer skipped it");
  assert.equal(g.setup.tokensEvidence.status, "sourced");
  assert.match(g.setup.tokensEvidence.note, /Not stated by the source/);
  assert.match(f.calls[6].contents[0].parts[0].text, /"passage":"create an app/);
  assert.ok(g.openQuestions.some((q) => /How long does Acme/.test(q)));
  assert.equal(g.audit.downgraded.length, 5);
  assert.equal(g.setup.consoleUrl, "", "a link that was on no page is removed");
  assert.equal(g.slug, "acme-test");
  assert.equal(difficulty(g).provisional, true);
});

test("pipeline: fails clearly without pages, on an early stop, and on quota", async () => {
  await assert.rejects(generate("zzz", undefined, fakes([json({ websites: [], pages: [] }), reply([{ text: "none" }])])), /No readable developer documentation/);
  await assert.rejects(generate("zzz", undefined, fakes([reply([], "SAFETY")])), /stopped early/);
  await assert.rejects(generate("zzz", undefined, fakes([new ApiError({ message: "x", status: 429 })])), /quota/);
});

test("docs search: ranks the provider's own pages, survives dead links, skips other sites", async () => {
  const web = {
    "https://acme.test/llms.txt": { text: "[Pricing](https://acme.test/pricing) [OAuth apps](https://acme.test/docs/oauth.md) [Agents](https://acme.test/docs/agents)", links: ["https://acme.test/docs/oauth", "https://other.test/docs/oauth", "https://acme.test/docs/oauth.png"] },
    "https://acme.test/docs/oauth.md": { text: "", links: ["https://acme.test/docs/app-review"] },
  };
  const read = async (url) => {
    if (!web[url]) throw new Error("The site answered 404");
    return { url, title: "", ...web[url] };
  };
  const urls = (await findDocs("acme.test", { websites: ["not a host"], pages: ["https://acme.test/made-up"] }, { read })).map((l) => l.url);
  assert.deepEqual(urls, ["https://acme.test/docs/oauth.md", "https://acme.test/docs/app-review", "https://acme.test/docs/agents"]);
  assert.deepEqual(await findDocs("Unknown app", { websites: [], pages: [] }, { read }), []);
  assert.equal(site("docs.example.co.uk"), "example.co.uk");
  for (const [typed, names] of [["zoom.us", ["zoom"]], ["https://www.calendly.com/x", ["calendly"]], ["Google Drive", ["google_drive", "googledrive"]], ["monday.com", ["monday"]], ["Microsoft Outlook", ["microsoft_outlook", "microsoftoutlook", "outlook"]]]) assert.deepEqual(toolkitNames(typed), names, typed);
});

test("replay: finishes without a model and labels the guide", async () => {
  const seen = [];
  const g = await replay("anything", (_, m) => seen.push(m), 0);
  assert.match(seen[0], /Gemini is not used/);
  assert.match(g.app, /saved test run/);
  assert.ok(views.guide(g).includes("saved test run"));
});

test("pipeline: waits and retries when the AI service is busy, but not on a daily limit", async () => {
  const busy = () => new ApiError({ message: "high demand", status: 503 });
  const none = () => [json({ websites: [], pages: [] }), reply([{ text: "none" }])];
  const seen = [];
  const f = { ...fakes([busy(), busy(), ...none()]), waits: [1, 1, 1] };
  await assert.rejects(generate("zzz", (_, m) => seen.push(m), f), /No readable developer documentation/);
  assert.equal(f.calls.length, 4, "two failures, then the run carries on");
  assert.match(seen[1], /busy/);
  const down = { ...fakes([busy(), busy(), busy(), busy()]), waits: [1, 1, 1] };
  await assert.rejects(generate("zzz", undefined, down), /AI service is busy/);
  assert.equal(down.calls.length, 4, "one try and three retries");
  const minute = { ...fakes([new ApiError({ message: '{"retryDelay": "0.01s"}', status: 429 }), ...none()]), waits: [1] };
  await assert.rejects(generate("zzz", undefined, minute), /No readable/);
  const daily = { ...fakes([new ApiError({ message: '{"quotaId":"RequestsPerDay","retryDelay":"1s"}', status: 429 })]), waits: [1] };
  await assert.rejects(generate("zzz", undefined, daily), /quota/);
  assert.equal(daily.calls.length, 1);
});

test("backup key: used only when the first key runs out or stays busy", async () => {
  const none = () => [json({ websites: [], pages: [] }), reply([{ text: "none" }])];
  const run = async (first, second) => {
    const [a, b] = [fakes(first), fakes(second)];
    await assert.rejects(generate("zzz", undefined, { ...a, client: [a.client, b.client], waits: [1] }), /No readable|quota/);
    return [a.calls.length, b.calls.length];
  };
  const daily = () => new ApiError({ message: "RequestsPerDay", status: 429 });
  const busy = () => new ApiError({ message: "high demand", status: 503 });
  assert.deepEqual(await run(none(), []), [2, 0], "not touched while the first key works");
  assert.deepEqual(await run([daily()], none()), [1, 2], "takes over for the rest of the run");
  assert.deepEqual(await run([busy(), busy()], none()), [2, 2], "after the retries");
  assert.deepEqual(await run([daily()], [daily()]), [1, 1], "stops when both have run out");
});

test("names far from the quote are found by code, and token lifetime is recognised", () => {
  const text = "| `events:read` | x | `events:write` | returns expires_in";
  assert.deepEqual(termsOnPage("Scopes: events:read, events:delete, vents:read. Uses expires_in", text), ["events:read", "expires_in"]);
  const page = (t) => [{ text: t }];
  for (const t of ["We respond to nearly all production requests within a few business days.", "App review can take up to 6 weeks."]) assert.ok(statesReviewTime(page(t)), t);
  for (const t of ["You have two weeks to apply for approval.", "Your app will be reviewed. Tokens last 90 days."]) assert.ok(!statesReviewTime(page(t)), t);
  for (const t of ["https://login.microsoftonline.com/{tenant}/oauth2/v2.0/authorize?", "Go to https://accounts.google.com/o/oauth2/v2/auth", "`https://acme.test/oauth/authorize`"]) assert.ok(statesAuthorizeUrl(page(t)), t);
  for (const t of ["https://acme.test/docs/authentication", "authorize the app"]) assert.ok(!statesAuthorizeUrl(page(t)), t);
  for (const t of ["Access Tokens expire after 2 hours.", 'access token "expires_in": 7200', "The access token is valid for 60 days"]) assert.ok(statesLifetime(page(t)), t);
  for (const t of ["Access tokens expire. See the reference.", "The access_token and expires_in fields", "A scheduling link is valid for 90 days. Access tokens can be revoked.", "Refresh tokens expire after 24 hours.", "accessToken: Date.now() + access_token.expires_in * 1000"]) assert.ok(!statesLifetime(page(t)), t);
});

test("quotes on the wrong page or slightly reworded are repaired with the page's own words, invented ones are not", () => {
  const table = { url: "https://docs.acme.test/create", text: "| Sandbox | `https` URIs, and `http` URIs on `localhost`. Example: `http://localhost:1/cb` |\n| Production | `https` URIs only |\nSend users to https://acme.test/oauth/authorize?client_id=X and then POST to https://acme.test/oauth/token." };
  const d = draft();
  d.setup.tokensEvidence = src("Tokens last one hour.", "https://docs.acme.test/wrong");
  d.gates[0].evidence = src("Sandbox allows https URIs, and http URIs on localhost. Production allows https URIs only.", table.url);
  Object.assign(d.setup, { authorizeUrl: "https://acme.test/oauth/authorize", tokenUrl: "https://acme.test/oauth/token", endpointsEvidence: src("made up words about the endpoint", table.url) });
  const audit = verifyQuotes(d, [PAGE, table]);
  assert.equal(d.setup.tokensEvidence.quotes[0].url, PAGE.url);
  assert.match(d.gates[0].evidence.quotes[0].quote, /^Sandbox https URIs.*Production https URIs only$/);
  assert.equal(d.setup.endpointsEvidence.status, "sourced");
  assert.equal(d.setup.endpointsEvidence.quotes.length, 2);
  assert.equal(audit.repairedQuotes.length, 2);
  const marked = { url: "https://docs.acme.test/token", text: '## Step 3\n\n<mark style="color:green;">`POST`</mark> `https://acme.test/oauth/access_token`\n\nExchange the code.' };
  Object.assign(d.setup, { authorizeUrl: "", tokenUrl: "https://acme.test/oauth/access_token", endpointsEvidence: src("made up words about the endpoint", marked.url) });
  verifyQuotes(d, [PAGE, marked]);
  assert.match(d.setup.endpointsEvidence.quotes[0].quote, /POST https:\/\/acme.test\/oauth\/access_token$/, "found inside HTML and code marks, underscore kept");
  d.setup.authorizeUrl = "https://acme.test/oauth/authorize";
  d.auth = "oauth2";
  d.authEvidence = src("Auth: OAUTH2", table.url);
  d.paths[0].evidence = src("Tokens last one hour. This sentence is on no page at all.");
  verifyQuotes(d, [PAGE, table]);
  assert.match(d.authEvidence.quotes[0].quote, /authorize/, "the authorize URL shows that it is OAuth");
  assert.deepEqual(d.paths[0].evidence.quotes.map((q) => q.quote), ["Tokens last one hour."]);
  d.gates[0].evidence = src("Create an app in the console... Tokens last one hour... words that were invented here");
  verifyQuotes(d, [PAGE, table]);
  assert.deepEqual(d.gates[0].evidence.quotes.map((q) => q.quote), ["Create an app in the console", "Tokens last one hour"], "joined passages are split and invented parts dropped");
  assert.equal(d.time.waitEvidence.status, "uncertain", "an invented quote still fails");
  assert.equal(closestText("Every partner app has to finish a paid security audit first", PAGE.text), null);
  d.setup.endpointsEvidence = src("and then POST to https://acme.test/oauth/token", table.url);
  verifyQuotes(d, [PAGE, table]);
  assert.match(d.setup.endpointsEvidence.quotes[1].quote, /authorize/, "the missing URL gets its own quote");
  d.setup.tokenUrl = "https://acme.test/oauth/tok";
  d.setup.endpointsEvidence = src("made up words about the endpoint", table.url);
  verifyQuotes(d, [PAGE, table]);
  assert.equal(d.setup.endpointsEvidence.status, "uncertain", "part of a URL is not the URL");
});

test("the reviewer sees which section a quote is from, and list items further down the page", () => {
  const page = { title: "Sharing beta apps", text: "# Sharing beta apps\n\nBeta apps are for testing.\n\n## Request to share\n\nWe respond in no longer than 3-4 business days.\n\n## Functionality\n\nThe app must work.\n\n## Compliance\n\nWe read your documents." };
  assert.equal(sectionOf("respond in no longer than 3-4 business days", page), "Sharing beta apps > Request to share");
  assert.equal(sectionOf("Beta apps are for testing.", page), "Sharing beta apps");
  assert.deepEqual(wordsElsewhere("Functionality, compliance and penetration checks apply", ["beta apps are for testing"], page.text), ["functionality", "compliance"]);
  assert.deepEqual(wordsElsewhere("Lasts 90 days, not 80 days", ["tokens"], "Refresh tokens expire after 90 days."), ["90 days"]);
});

test("pipeline: opens the create-app page itself when the model skips it", async () => {
  const f = fakes([json({ websites: [], pages: [] }), reads(PAGE.url), reply([{ text: "done" }]), reply([], "SAFETY")]);
  const asked = [];
  const read = async (url) => {
    asked.push(url);
    if (url === PAGE.url) return { ...PAGE, title: "OAuth", links: ["https://docs.acme.test/other/create", "https://docs.acme.test/create-app/"] };
    if (url === "https://docs.acme.test/create-app/") return { url, title: "Create", text: "Open the console and select New.", links: [] };
    throw new Error("The site answered 404");
  };
  await assert.rejects(generate("acme.test", undefined, { ...f, read }), /stopped early/);
  assert.ok(asked.includes("https://docs.acme.test/create-app/") && !asked.includes("https://docs.acme.test/other/create"));
  assert.match(f.calls[3].contents.at(-1).parts[0].text, /select New/);
});

test("an invented waiting time is dropped from a note, a real one stays", () => {
  const d = draft();
  d.time.waitEvidence = { status: "uncertain", quotes: [], note: "No review is described. It typically takes a few business days." };
  d.paths[0].evidence = { ...unsure, note: "Beta sharing takes 3-4 business days." };
  checkNotes(d, [{ ...PAGE, text: "We respond in 3-4 business days." }], { downgraded: [] });
  assert.equal(d.time.waitEvidence.note, "No review is described.");
  assert.equal(d.paths[0].evidence.note, "Beta sharing takes 3-4 business days.");
});

test("half an endpoint address is completed from a page, or left out", () => {
  const d = draft();
  Object.assign(d.setup, { authorizeUrl: "/oauth2/authorize", tokenUrl: "/oauth2/token" });
  completeEndpoints(d, [{ ...PAGE, text: "curl https://api.acme.test/oauth2/token/revoke then https://api.acme.test/oauth2/token \\" }]);
  assert.equal(d.setup.tokenUrl, "https://api.acme.test/oauth2/token");
  assert.equal(d.setup.authorizeUrl, "");
  assert.match(d.openQuestions[0], /authorize URL/);
});

test("approval pages are recognised, form submissions are not", () => {
  for (const u of ["/docs/distribute/app-review-process.md", "/docs/distribute/app-submission/submit-apps-review.md", "/en-us/entra/identity-platform/publisher-verification-overview", "/docs/app-review", "/platform/app-verification/"]) assert.ok(APPROVAL_PAGE.test(u), u);
  for (const u of ["/api-docs/calendly-api/routing-forms/list-routing-form-submissions.md", "/docs/webhooks/verify-signatures", "/docs/reviews/list", "/docs/pull-requests"]) assert.ok(!APPROVAL_PAGE.test(u), u);
});

test("pipeline: still opens the token page after the model has used its page limit", async () => {
  const many = Array.from({ length: 8 }, (_, i) => `https://docs.acme.test/p${i}`);
  const f = fakes([json({ websites: [], pages: [] }), reads(...many), reply([{ text: "done" }]), reply([], "SAFETY")]);
  const asked = [];
  const read = async (url) => {
    asked.push(url);
    if (url.includes("composio")) throw new Error("404");
    return { url, title: "Page", text: url.includes("refresh-token") ? "Access tokens expire after 2 hours." : "Nothing about time.", links: ["https://docs.acme.test/oauth/refresh-token"] };
  };
  await assert.rejects(generate("acme.test", undefined, { ...f, read }), /stopped early/);
  assert.ok(asked.includes("https://docs.acme.test/oauth/refresh-token"));
  assert.match(f.calls[3].contents.at(-1).parts[0].text, /expire after 2 hours/);
});

test("a block is not softened into a warning", () => {
  const d = draft();
  d.paths[0] = { ...d.paths[0], detail: "Users see an unverified warning.", evidence: src("users can't consent to apps that aren't verified") };
  d.gates[0] = { ...d.gates[0], detail: "Users see a warning.", evidence: src("users see a warning and cannot hide it") };
  checkStrength(d, { downgraded: [] });
  assert.equal(d.paths[0].detail, "Users can't consent to apps that aren't verified");
  assert.equal(d.gates[0].detail, "Users see a warning.");
});

test("docs search: adds the shared sign-in rules for Microsoft and Google products", async () => {
  const read = async () => {
    throw new Error("The site answered 404");
  };
  const urls = (await findDocs("Outlook", { websites: ["https://microsoft.com"], pages: [] }, { read })).map((l) => l.url);
  assert.match(urls[0], /publisher-verification/);
  assert.deepEqual(await findDocs("acme.test", { websites: ["notmicrosoft.com"], pages: [] }, { read }), []);
});

test("silence is not proof of no approval, and the console link is not a docs page", () => {
  const audit = { downgraded: [] };
  const no = (audience, quote) => ({ audience, needsApproval: "no", detail: "x", evidence: src(quote) });
  const g = { ...draft(), paths: [no("The general public", "select Production when your app is ready"), no("You and your testers", "select Sandbox for development and testing"), no("The general public", "Apps do not need a review before launch")] };
  checkApproval(g, audit);
  assert.deepEqual(g.paths.map((p) => p.evidence.status), ["uncertain", "sourced", "sourced"]);
  const h = { ...draft(), paths: [{ audience: "The general public", needsApproval: "yes", detail: "No formal review step is documented.", evidence: unsure }, { audience: "The general public", needsApproval: "yes", detail: "Review may apply.", evidence: unsure }] };
  checkApproval(h, { downgraded: [] });
  assert.deepEqual(h.paths.map((p) => p.needsApproval), ["no", "yes"]);
  const pages = [{ ...PAGE, links: ["https://acme.test/app/developer?utm=1", "https://docs.acme.test/"] }];
  const after = (consoleUrl) => {
    const d = draft();
    d.setup.consoleUrl = consoleUrl;
    checkConsole(d, pages, { downgraded: [] });
    return d.setup.consoleUrl;
  };
  assert.equal(after("https://acme.test/app/developer"), "https://acme.test/app/developer");
  for (const bad of ["https://docs.acme.test/", PAGE.url, "https://acme.test/invented", "not a link"]) assert.equal(after(bad), "", bad);
});

test("page reader refuses private and unusual addresses", () => {
  for (const u of ["http://127.0.0.1/", "http://localhost/", "http://[::1]/", "http://0x7f.1/", "https://a.com:8080/", "file:///etc/passwd", "https://u:p@a.com/"]) assert.throws(() => assertAllowed(u), undefined, u);
  assert.ok(assertAllowed("https://docs.github.com/en"));
  for (const ip of ["10.1.2.3", "169.254.169.254", "192.168.0.1", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1", "64:ff9b::a00:1", "2002:a00:1::"]) assert.equal(isPublic(ip), false, ip);
  for (const ip of ["140.82.112.3", "2606:50c0:8000::153"]) assert.equal(isPublic(ip), true, ip);
});

test("the model cannot claim something was tested", () => {
  const d = draft();
  d.authEvidence.status = "tested";
  assert.equal(DraftGuide.safeParse(d).success, false);
});

test("quote check: tolerant of formatting, strict about words", () => {
  assert.ok(quoteOnPage("every public app must pass App Review", PAGE.text));
  assert.ok(!quoteOnPage("every public app may pass App Review", PAGE.text));
  assert.ok(quoteOnPage("Restricted: these need a review", "**Restricted** : these need\n  a [review](https://x.test)"));
  assert.ok(!quoteOnPage("app", PAGE.text), "too short to prove anything");
  const d = draft();
  d.gates[0].evidence.quotes.push({ url: PAGE.url, quote: "words that are not there" });
  assert.equal(verifyQuotes(d, [PAGE]).downgraded.length, 2);
  assert.equal(d.gates[0].evidence.quotes.length, 1, "bad quote dropped, good one kept");
  assert.equal(verifyQuotes(draft(), [{ ...PAGE, url: "https://docs.acme.test/new", asked: PAGE.url }]).downgraded.length, 2, "redirected pages count as read");
});

test("difficulty is arithmetic over gates", () => {
  const g = (kinds, extra = {}) => ({ auth: "oauth2", authEvidence: unsure, gates: kinds.map((kind) => ({ kind, evidence: src("x") })), ...extra });
  assert.equal(difficulty(g([])).score, 1);
  assert.equal(difficulty(g(["app_review", "app_review"])).score, 2, "duplicates count once");
  assert.equal(difficulty(g(["app_review", "security_assessment", "business_verification", "partner_program"])).score, 5);
  assert.equal(difficulty(g([], { auth: "keys_only" })).score, null);
  assert.equal(difficulty(g([], { auth: "unknown" })).score, null);
});

test("library: valid, varied, renders, no model-graded 'tested' without an attempt", () => {
  const all = library();
  assert.equal(all.length, 6);
  assert.deepEqual(Object.fromEntries(all.map((g) => [g.slug, difficulty(g).score])), { discord: 2, github: 1, gmail: 5, linkedin: 4, notion: 1, plausible: null });
  for (const g of all) {
    assert.ok(views.guide(g).includes("</html>"));
    if (claims(g).some((c) => c.evidence.status === "tested")) assert.ok(g.attempts.length);
  }
});

test("slugs and lookup", () => {
  assert.equal(slugify("https://www.linear.app/docs?x=1"), "linear-app");
  assert.equal(find("GitHub").slug, "github");
  assert.equal(find("https://www.notion.com/x").slug, "notion");
  assert.equal(find("nope"), null);
});

const listen = (app) => new Promise((r) => app.listen(0, () => r(`http://localhost:${app.address().port}`)));
const post = (u, input) => fetch(`${u}/api/generate`, { method: "POST", body: JSON.stringify({ input }) });

test("server: live flow, escaping, replay, cache, limits", async (t) => {
  let runs = 0;
  const app = createApp({
    perHour: 2,
    generate: async (input, on) => {
      runs++;
      on("search", "Searching");
      await new Promise((r) => setTimeout(r, 30));
      if (input === "bad") throw new Error("secret internals");
      return { ...draft(), slug: slugify(input), origin: "live", checkedAt: "2026-12-23", attempts: [], sources: [], audit: { checked: 1, downgraded: [] } };
    },
  });
  const u = await listen(app);
  t.after(() => app.close());

  const { job } = await (await post(u, "acme.test")).json();
  assert.equal((await (await post(u, "acme.test")).json()).job, job, "same app joins the running job");
  const events = await (await fetch(`${u}/api/jobs/${job}/events`)).text();
  assert.match(events, /Searching/);
  assert.match(events, /"slug":"acme-test"/);
  const html = await (await fetch(`${u}/g/acme-test`)).text();
  assert.ok(!html.includes("<script>x"), "model text is escaped");
  assert.ok(!html.includes('href="javascript'), "only http links");
  assert.equal((await (await post(u, "acme.test")).json()).slug, "acme-test", "cached");
  assert.equal(runs, 1);

  const bad = await (await post(u, "bad")).json();
  const failed = await (await fetch(`${u}/api/jobs/${bad.job}/events`)).text();
  assert.match(failed, /Something went wrong/);
  assert.ok(!failed.includes("secret internals"));
  assert.equal((await post(u, "third")).status, 429);
  assert.equal((await post(u, "  ")).status, 400);
  assert.equal((await fetch(`${u}/g/..%2f..%2fpackage`)).status, 404);
  assert.equal((await fetch(`${u}/g/not-here`)).status, 404);
});

test("server without a key: library works, generation says why", async (t) => {
  const app = createApp({ enabled: () => false });
  const u = await listen(app);
  t.after(() => app.close());
  assert.equal((await fetch(u)).status, 200);
  assert.equal((await post(u, "acme2.test")).status, 503);
  assert.equal((await (await post(u, "github")).json()).slug, "github");
});

test("probe: an OAuth error proves the token URL, anything else proves nothing", async () => {
  assert.equal(readAnswer(401, '{"error":"invalid_client"}').said, "invalid_client");
  assert.ok(readAnswer(400, '{"error":"invalid_request","error_description":"Missing required parameter: code_verifier."}').pkce);
  assert.ok(readAnswer(400, '{"client_id":["not snowflake"]}'));
  assert.doesNotMatch(readAnswer(400, '{"error":"invalid_grant","error_description":"Malformed. Trace ID: abc"}').said, /Trace/);
  assert.equal(readAnswer(200, '{"result":false,"errorMessage":"client_id or client_secret is invalid"}').said, "client_id or client_secret is invalid");
  for (const [s, b] of [[200, '{"errorMessage":"Oops"}'], [404, '{"error":"Not Found"}'], [200, '{"error":"invalid_client"}'], [401, "<html>invalid_client</html>"], [500, '{"error":"invalid_client"}'], [400, "null"]]) assert.equal(readAnswer(s, b), null, b);

  const g = (tokenUrl, evidence = src("x")) => ({ setup: { tokenUrl, endpointsEvidence: evidence } });
  const asked = [];
  const send = async (url) => (asked.push(url), { status: 401, body: '{"error":"invalid_client"}' });
  assert.equal((await probeToken(g("https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token"), { send })).confirms, "tokenUrl");
  assert.deepEqual(asked, ["https://login.microsoftonline.com/common/oauth2/v2.0/token"]);
  assert.equal(await probeToken(g("https://{shop}.acme.test/token"), { send }), null);
  assert.equal(await probeToken(g("https://acme.test/token", unsure), { send }), null, "an unsourced address is not contacted");
  assert.equal(await probeToken(g("https://acme.test/token"), { send: async () => { throw new Error("down"); } }), null);
  assert.equal(asked.length, 1);
  await assert.rejects(postForm("http://127.0.0.1/token", {}), /not allowed/);
});

test("guide as Markdown says who does each step and what is uncertain", () => {
  const md = views.markdown({ ...find("gmail") });
  assert.match(md, /PERSON:/);
  assert.match(md, /\[sourced: https:/);
  assert.match(md, /never ask for a secret/);
});

test("a known review is not also listed as unknown, and a docs page is not the console", () => {
  const g = { ...draft(), paths: [{ audience: "You and your testers", needsApproval: "no", detail: "Ten accounts.", evidence: src("You can install it in ten accounts") }, { audience: "The general public", needsApproval: "yes", detail: "Reviewed.", evidence: src("Listings are manually reviewed") }] };
  checkApproval(g, { downgraded: [] });
  assert.equal(g.paths[0].evidence.status, "uncertain");
  assert.deepEqual(g.openQuestions, []);
  const url = "https://developers.acme.test/docs/apps/create-an-app";
  g.setup.consoleUrl = url;
  checkConsole(g, [{ ...PAGE, links: [url] }], { downgraded: [] });
  assert.equal(g.setup.consoleUrl, "");
});

test("a page built in the browser is read from its Markdown copy", async () => {
  assert.equal(markdownCopy("https://acme.test/docs/oauth/?a=1#x"), "https://acme.test/docs/oauth.md?a=1");
  assert.equal(markdownCopy("https://acme.test/"), null);
  assert.equal(markdownCopy("https://acme.test/docs/oauth.md"), null);
  const empty = Object.assign(new Error("No readable text"), { emptyPage: true });
  const asked = [];
  const site = (has) => async (u) => {
    asked.push(u);
    if (u.endsWith(".md") && has) return { url: u, text: "OAuth" };
    throw u.endsWith(".md") ? new Error("The site answered 404") : empty;
  };
  assert.equal((await readPage("https://acme.test/docs/oauth", undefined, site(true))).url, "https://acme.test/docs/oauth.md");
  await assert.rejects(readPage("https://acme.test/docs/oauth", undefined, site(false)), /No readable text/);
  assert.equal(asked.length, 4);
  await assert.rejects(readPage("https://acme.test/x", undefined, async () => { throw new Error("The site answered 403"); }), /403/);
});

test("an optional listing is not a hurdle, a required review still is", () => {
  const make = () => ({ ...draft(), time: { handsOnMinutes: { min: 1, max: 2 }, wait: "10 business days", waitEvidence: src("We respond within 10 business days") }, paths: [{ audience: "The general public", needsApproval: "yes", detail: "Certification takes 10 days.", evidence: unsure }], gates: [{ kind: "app_review", detail: "Certification for the directory.", evidence: unsure }] });
  const optional = [{ url: "https://acme.test/list", text: "Get seen. Submitting your app for certification is optional and gives it more visibility." }];
  const g = make();
  checkOptionalReview(g, optional, { downgraded: [] });
  assert.deepEqual([g.gates.length, g.paths[0].needsApproval, g.paths[0].evidence.status], [0, "no", "sourced"]);
  assert.match(g.time.wait, /None required.*10 business days/);
  assert.ok(quoteOnPage(g.paths[0].evidence.quotes[0].quote, optional[0].text));

  const required = make();
  checkOptionalReview(required, [{ url: "https://acme.test/list", text: "Certification is required to connect other users. The state parameter is optional." }], { downgraded: [] });
  assert.equal(required.gates.length, 1);
  const both = make();
  both.gates.push({ kind: "app_review", detail: "Restricted scopes are reviewed.", evidence: unsure });
  checkOptionalReview(both, optional, { downgraded: [] });
  assert.equal(both.gates.length, 2);
  assert.equal(optionalReviewQuote([{ url: "https://acme.test", text: "App review is not required for private apps. Certification is optional until you reach 50 users." }]), null);
  assert.equal(optionalReviewQuote([{ url: "https://acme.test", text: "Certification is not required to share the integration with users." }]).url, "https://acme.test");
});
