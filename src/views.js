import { difficulty, GATES } from "./schema.js";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const href = (u) => (/^https?:\/\//i.test(u) ? esc(u) : null);
const link = (u, text = u) => (href(u) ? `<a href="${href(u)}" rel="noopener nofollow">${esc(text)}</a>` : esc(text));
const host = (u) => {
  try {
    return new URL(u).host;
  } catch {
    return u;
  }
};

const MARK = `<svg viewBox="0 0 20 20" aria-hidden="true" fill="currentColor"><path d="M0 0h8v4H4v12h4v4H0zM12 0h8v20h-8v-4h4V4h-4zM8 8h4v4H8z"/></svg>`;
const BARS = `<canvas class="bars" aria-hidden="true"></canvas>`;

const page = (title, description, body, script = "") => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(description)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<link rel="stylesheet" href="/style.css"></head><body>
<a class="announce" href="/#ask"><i>NEW</i><b>Live guides</b><span>· Name any app and watch an agent research it.</span><u>TRY IT →</u></a>
<header class="top"><div><a class="brand" href="/">${MARK}OAuth setup guides</a>
<nav aria-label="Main"><a href="/#library">Library</a><a href="/#fit">Where it fits</a><a href="/#how">How to read</a></nav><a class="btn" href="/#ask">Get a guide</a></div></header>
<main>${body}</main>
<footer><div class="foot"><div><a class="brand" href="/">${MARK}OAuth setup guides</a><p>Guides quote the provider's documentation where they can. Policies change, so check the date and the linked source before you commit to a launch.</p></div>
<div><span class="eyebrow">Guides</span><ul><li><a href="/#library">Library</a></li><li><a href="/#ask">Generate one</a></li></ul></div>
<div><span class="eyebrow">Learn</span><ul><li><a href="/#fit">Where it fits</a></li><li><a href="/#how">How to read</a></li></ul></div></div><div class="dots" aria-hidden="true"></div></footer>
<script src="/site.js" type="module"></script>${script ? `<script src="/${script}" type="module"></script>` : ""}</body></html>`;

const form = (enabled, value = "") => `<form id="ask" class="ask">
<label for="input">App name or website</label>
<div class="row"><input id="input" name="input" required minlength="2" maxlength="120" placeholder="App name or website, like linear.app" value="${esc(value)}" autocomplete="off"><button>Get the guide</button></div>
<p id="formmsg" class="msg" role="status">${enabled ? "An agent reads the provider's docs while you watch. It can take a few minutes." : "Live generation is off on this server because it has no API key. The library below still works."}</p>
</form>`;

const level5 = (score) => `<span class="level5" aria-hidden="true">${[1, 2, 3, 4, 5].map((n) => `<i${n <= (score ?? 0) ? ' class="on"' : ""}></i>`).join("")}</span>`;
const section = (title, body, cls = "") => `<section class="frame split ${cls}"><h2>${title}</h2><div>${body}</div></section>`;

const mins = ({ min, max }) => (max >= 120 ? `${+(min / 60).toFixed(1)} to ${+(max / 60).toFixed(1)} hours` : min === max ? `${max} minutes` : `${min} to ${max} minutes`);

const meter = (d) => {
  if (!d.score) return `<p class="score none">${esc(d.label)}</p>`;
  return `<p class="score"><strong>${d.score}</strong><span>of 5</span></p>${level5(d.score)}<p class="level">${esc(d.label)}${d.provisional ? " (provisional)" : ""}</p>`;
};

const card = (g) => {
  const d = difficulty(g);
  return `<li><a class="card" href="/g/${g.slug}"><span class="who"><span class="mono" aria-hidden="true">${esc([...g.app][0] ?? "")}</span><span><b>${esc(g.app)}</b><small>${esc(d.label)}${d.score ? `, ${d.score} of 5` : ""}</small></span></span>${level5(d.score)}
<span class="times"><span><i>Your time</i><em>${mins(g.time.handsOnMinutes)}</em></span><span><i>Approval wait</i><em>${esc(g.time.wait)}</em></span></span><span class="open">Open guide</span></a></li>`;
};

export const home = (library, checked, recent, enabled) => {
  const rank = (g) => difficulty(g).score ?? 0;
  return page(
    "OAuth setup guides",
    "Find out how long a provider's OAuth app takes to set up and get approved before you build on it.",
    `<section class="hero home" data-hero>${BARS}<h1>Will this OAuth app take an hour or <span class="hl">a month?</span></h1>
<p>Before your users can connect an app to your agent, you may need to register with that app's provider and pass its review. See what that involves, how long it takes, and which parts an agent can do for you.</p>${form(enabled)}</section>
<section class="frame center" id="library"><h2>Start from <span class="hl">the library</span></h2><p>Researched guides, ordered from the easiest approval to the hardest.</p><ul class="cards">${library.sort((a, b) => rank(a) - rank(b)).map(card).join("")}</ul>
${checked.length ? `<p class="eyebrow">Generated live, then compared with the docs</p><ul class="cards">${checked.sort((a, b) => rank(a) - rank(b)).map(card).join("")}</ul>` : ""}
${recent.length ? `<p class="eyebrow">Recently generated</p><ul class="cards">${recent.map(card).join("")}</ul>` : ""}</section>
<div class="dark" id="fit"><section class="frame center fit"><h2>Where the OAuth app <span class="hl">fits</span></h2><p>Three layers sit between your agent and a user's account. Provider review happens at the first one.</p><ol><li><span class="eyebrow">1 · Provider</span><b>Provider OAuth app</b><p>You register it once with GitHub, Google or whoever. It holds the client ID, the secret and the approval.</p></li><li><span class="eyebrow">2 · You</span><b>Your integration</b><p>Your agent, or a Composio auth config, uses that client ID and secret to ask for access.</p></li><li><span class="eyebrow">3 · Users</span><b>User connections</b><p>Each user approves once and gets their own tokens. Provider review decides which users can do that.</p></li></ol></section></div>
<section class="frame split how" id="how"><h2>How to read <span class="hl">a guide</span></h2><dl>
<div><dt><span class="tag tested">Tested</span></dt><dd>We tried it against the provider and recorded the response.</dd></div>
<div><dt><span class="tag sourced">Sourced</span></dt><dd>Backed by a quote that code found on the linked page.</dd></div>
<div><dt><span class="tag uncertain">Uncertain</span></dt><dd>We could not back it up. The guide says how to find out.</dd></div>
<div><dt class="eyebrow">Difficulty</dt><dd>Added up from the hurdles between you and the general public: each one, such as app review or a security assessment, has a fixed weight. It is not a score the model picks.</dd></div></dl></section>
<section class="frame center cta"><h2>Know the wait <span class="hl">before you build</span></h2><p>Name an app and get its approval path, steps and setup details.</p><a class="btn" href="#ask">Get a guide →</a></section>`,
    "ask.js",
  );
};

const evidence = (e) => `<details class="ev"><summary><span class="tag ${e.status}">${e.status[0].toUpperCase() + e.status.slice(1)}</span></summary><div>
${e.quotes.map((q) => `${q.quote ? `<blockquote>${esc(q.quote)}</blockquote>` : ""}<p>${link(q.url, host(q.url))}</p>`).join("")}${e.note ? `<p>${esc(e.note)}</p>` : ""}${!e.quotes.length && !e.note ? "<p>No further detail recorded.</p>" : ""}</div></details>`;

const OWNER = { agent: "Agent can do it", together: "Agent prepares, you approve", you: "You do this" };

/** A message for the provider when the docs leave something open. */
export const supportMessage = (g) => `Hello,

We are building an app that connects to ${g.app} accounts with OAuth. We could not find the answers to these in your documentation:

${g.openQuestions.map((q, i) => `${i + 1}. ${q}`).join("\n")}

Could you answer these, or point us to the right page?

Thank you`;

/** The guide as Markdown, for a coding agent or a ticket. Says who does each step and how far to trust each claim. */
export const markdown = (g) => {
  const d = difficulty(g);
  const s = g.setup;
  const src = (e) => `[${e.status}${e.quotes[0] ? `: ${e.quotes[0].url}` : ""}]`;
  const tried = g.attempts.map((a) => `- ${a.date}: ${a.what}. ${a.result}`);
  const part = (title, lines) => (lines.length ? `## ${title}\n\n${lines.join("\n")}\n` : "");
  return [
    `# ${g.app}: OAuth setup\n\n${g.verdict}\n`,
    `- Difficulty: ${d.score ? `${d.score} of 5, ` : ""}${d.label}\n- Hands-on time: ${mins(g.time.handsOnMinutes)} (estimate)\n- Approval wait for the general public: ${g.time.wait}\n- Checked: ${g.checkedAt}\n`,
    "For the agent: do the steps marked AGENT. Prepare the ones marked TOGETHER, then stop for approval. Leave the ones marked PERSON to a person, and never ask for a secret in chat. Confirm anything marked uncertain before relying on it.\n",
    part("Can you skip this?", [`${g.shortcut.detail} ${src(g.shortcut.evidence)}`]),
    part("Approval", g.paths.map((p) => `- ${p.audience}: ${p.detail} ${src(p.evidence)}`)),
    part("Hurdles before the general public", g.gates.map((x) => `- ${GATES[x.kind].label}: ${x.detail} ${src(x.evidence)}`)),
    part("Steps", g.steps.map((x, i) => `${i + 1}. [ ] ${{ agent: "AGENT", together: "TOGETHER", you: "PERSON" }[x.owner]}: ${x.title}. ${x.detail} ${src(x.evidence)}`)),
    part("Setup details", [["Console", s.consoleUrl], ["Authorize URL", s.authorizeUrl], ["Token URL", s.tokenUrl && `${s.tokenUrl} ${src(s.endpointsEvidence)}`], ["Scopes", s.scopes && `${s.scopes} ${src(s.scopesEvidence)}`], ["Tokens", s.tokens && `${s.tokens} ${src(s.tokensEvidence)}`]].filter(([, v]) => v).map(([k, v]) => `- ${k}: ${v}`)),
    part("What catches people out", g.nuances.map((x) => `- ${x.title}: ${x.detail} ${src(x.evidence)}`)),
    part("Still unknown", g.openQuestions.map((q) => `- ${q}`)),
    part("Tried against the provider", tried),
  ].filter(Boolean).join("\n");
};

export const guide = (g) => {
  const d = difficulty(g);
  const count = (o) => g.steps.filter((s) => s.owner === o).length;
  const s = g.setup;
  const tried = g.attempts.find((a) => a.confirms === "tokenUrl");
  const fields = [
    ["Developer console", s.consoleUrl && link(s.consoleUrl)],
    ["Authorize URL", s.authorizeUrl && `<code>${esc(s.authorizeUrl)}</code>`],
    ["Token URL", s.tokenUrl && `<code>${esc(s.tokenUrl)}</code>${evidence(s.endpointsEvidence)}${tried ? evidence({ status: "tested", quotes: [], note: `${tried.what}: ${tried.result}` }) : ""}`],
    ["Scopes", s.scopes && esc(s.scopes) + evidence(s.scopesEvidence)],
    ["Tokens", s.tokens && esc(s.tokens) + evidence(s.tokensEvidence)],
  ].filter(([, v]) => v);
  return page(
    `${g.app} OAuth setup guide`,
    g.verdict,
    `<article><section class="hero verdict" data-hero>${BARS}<p class="eyebrow">OAuth setup guide</p><h1>${esc(g.app)}</h1><p class="lead">${esc(g.verdict)}</p>
<div class="facts"><div><h2>Difficulty</h2>${meter(d)}</div>
<div><h2>Your time</h2><p class="big">${mins(g.time.handsOnMinutes)}</p><p class="level">Our estimate</p></div>
<div><h2>Approval wait</h2><p class="big">${esc(g.time.wait)}</p><p class="level">For the general public</p>${evidence(g.time.waitEvidence)}</div></div>
${d.parts.length ? `<p class="sum">Difficulty: 1 to start${d.parts.map((p) => `, +${p.weight} ${esc(p.label.toLowerCase())}${p.unsure ? " (uncertain)" : ""}`).join("")}${d.score === 5 ? ". Capped at 5" : ""}.</p>` : ""}
<div class="actions"><button id="copylink" type="button">Copy link</button><button type="button" data-copy="/g/${g.slug}.md">Copy for your agent</button><span>Checked ${esc(g.checkedAt)}. ${g.origin === "library" ? "From the library." : "Generated live."}</span></div></section>
${section("Can you <span class=\"hl\">skip this?</span>", `<p><strong>${{ yes: "Yes, to start.", no: "No.", unknown: "Not established." }[g.shortcut.available]}</strong> ${esc(g.shortcut.detail)}</p>${evidence(g.shortcut.evidence)}`)}
${section("Do you need <span class=\"hl\">approval?</span>", `<p>It depends on who will connect.</p><ul class="paths">${g.paths.map((p) => `<li class="${p.needsApproval === "no" && p.evidence.status === "uncertain" ? "depends" : p.needsApproval}"><h3>${esc(p.audience)}</h3><p class="ans">${p.needsApproval === "no" && p.evidence.status === "uncertain" ? "None found, not confirmed" : { no: "No approval", yes: "Approval needed", depends: "It depends" }[p.needsApproval]}</p><p>${esc(p.detail)}</p>${evidence(p.evidence)}</li>`).join("")}</ul>`)}
${g.gates.length ? section("Hurdles before the <span class=\"hl\">general public</span>", `<ul class="rows">${g.gates.map((x) => `<li><div><h3>${esc(GATES[x.kind].label)}</h3><p>${esc(x.detail)}</p></div>${evidence(x.evidence)}</li>`).join("")}</ul>`) : ""}
${section("Steps", `<p>An agent can finish ${count("agent")} of ${g.steps.length} alone and prepare ${count("together")} more. You have to do ${count("you")}.</p>
<ol class="steps">${g.steps.map((x, i) => `<li><input type="checkbox" id="s${i}" data-step="${i}" aria-label="Done: ${esc(x.title)}"><div><h3><label for="s${i}">${esc(x.title)}</label></h3><p>${esc(x.detail)}</p><p class="owner ${x.owner}">${OWNER[x.owner]}</p>${evidence(x.evidence)}</div></li>`).join("")}</ol>`)}
${section("Setup <span class=\"hl\">details</span>", `<p>Authentication: ${{ oauth2: "OAuth 2.0", oauth2_and_keys: "OAuth 2.0, or an API key", keys_only: "API key only", unknown: "Not established" }[g.auth]}</p>${evidence(g.authEvidence)}
${fields.length ? `<dl class="fields">${fields.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>` : ""}`)}
${g.nuances.length ? section("What catches <span class=\"hl\">people out</span>", `<ul class="rows">${g.nuances.map((x) => `<li><div><h3>${esc(x.title)}</h3><p>${esc(x.detail)}</p></div>${evidence(x.evidence)}</li>`).join("")}</ul>`) : ""}
${g.openQuestions.length ? section("Still <span class=\"hl\">unknown</span>", `<ul class="plain">${g.openQuestions.map((q) => `<li>${esc(q)}</li>`).join("")}</ul><p>Stuck on one of these? Ask ${esc(g.app)}'s developer support. This message is ready to send.</p><pre id="ask-support">${esc(supportMessage(g))}</pre><div class="actions light"><button type="button" data-copy-from="ask-support">Copy message</button></div>`) : ""}
${section("How this was <span class=\"hl\">checked</span>", `
${g.attempts.length ? `<ul class="rows">${g.attempts.map((a) => `<li><div><h3>${esc(a.what)}</h3><p>${esc(a.result)}</p></div><time>${esc(a.date)}</time></li>`).join("")}</ul><p>${g.attempts.some((a) => a.confirms === "setup") ? `An OAuth app was registered with ${esc(g.app)} and used to connect one account, its owner's.` : `No OAuth app was registered with ${esc(g.app)}.`}</p>` : "<p>No setup attempt has been made for this app. Everything here comes from reading the provider's pages.</p>"}
<p>${g.audit.checked} quoted claims were checked against the pages they cite. ${g.audit.downgraded.length ? `${g.audit.downgraded.length} failed and are now marked uncertain.` : "All of them held."}</p>
<ul class="plain">${g.sources.map((x) => `<li>${link(x.url, x.title)}</li>`).join("")}</ul><p><a href="/g/${g.slug}.md">Guide as Markdown</a> · <a href="/g/${g.slug}.json">Guide as JSON</a></p>`)}</article>`,
    "guide.js",
  );
};

export const run = (id, input) =>
  page(`Researching ${input}`, `Live research for ${input}`, `<section class="hero run" data-hero data-job="${esc(id)}">${BARS}<h1>Researching <span class="hl">${esc(input)}</span></h1><p id="clock" class="level">Started just now</p><div class="term"><p aria-hidden="true"><i></i><i></i><i></i><span>~/research</span></p><ol id="log" aria-live="polite"></ol></div><div id="failed" hidden><p id="why"></p><p><a href="/">Try another app</a></p></div></section>`, "run.js");

export const missing = (slug, enabled) =>
  page("Guide not found", "This guide is not here.", `<section class="hero lost" data-hero>${BARS}<h1>This guide is <span class="hl">not here</span></h1><p>${slug ? "It may have been generated on an earlier version of this server. You can generate it again." : "Check the address, or ask for an app below."}</p>${form(enabled, slug.replace(/-(com|app|io|dev|ai|co|so|org|net)$/, ".$1"))}</section>`, "ask.js");
