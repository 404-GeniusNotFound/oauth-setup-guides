import { z } from "zod";

// What the model may say about where a claim came from. "tested" is deliberately absent:
// only a recorded probe or a person's setup attempt can add it (see data/library).
const DraftEvidence = z.object({
  status: z.enum(["sourced", "uncertain"]),
  quotes: z
    .array(z.object({ url: z.string().describe("Page the quote is on"), quote: z.string().describe("Verbatim excerpt, 8 to 60 words") }))
    .describe("One per fact in the claim, usually 1 and at most 3. Empty if uncertain"),
  note: z.string().describe("If uncertain: what is unknown and how to find out. Else empty string"),
});

export const Evidence = DraftEvidence.extend({
  status: z.enum(["tested", "sourced", "uncertain"]),
});

export const GATES = {
  paid_plan: { label: "Paid plan needed", weight: 1 },
  domain_verification: { label: "Domain verification", weight: 0.5 },
  user_cap: { label: "User cap before review", weight: 0.5 },
  app_review: { label: "App review", weight: 1 },
  business_verification: { label: "Business verification", weight: 1 },
  security_assessment: { label: "Third-party security assessment", weight: 2 },
  partner_program: { label: "Partner or invite-only access", weight: 2 },
};

const guideShape = (Ev) =>
  z.object({
    app: z.string(),
    website: z.string(),
    auth: z.enum(["oauth2", "oauth2_and_keys", "keys_only", "unknown"]),
    authEvidence: Ev,
    verdict: z.string().describe("One or two sentences: can I ship this today, and what will hold me up?"),
    shortcut: z.object({
      available: z.enum(["yes", "no", "unknown"]),
      detail: z.string(),
      evidence: Ev,
    }).describe("Can the developer skip registering an app by using Composio's managed OAuth app? 'unknown' if its toolkit page could not be read"),
    time: z.object({
      handsOnMinutes: z.object({ min: z.number(), max: z.number() }),
      wait: z.string().describe("How long the provider's review takes before the general public can connect, e.g. '2 to 6 weeks'. Not the wait for a beta, test or sharing request"),
      waitEvidence: Ev,
    }),
    paths: z
      .array(z.object({ audience: z.string().describe("Plain words, e.g. 'You and your testers', 'A customer's workspace', 'The general public'"), needsApproval: z.enum(["no", "yes", "depends"]), detail: z.string(), evidence: Ev }))
      .describe("What each audience needs: only you/testers, a customer's workspace, the general public"),
    gates: z
      .array(z.object({ kind: z.enum(Object.keys(GATES)), detail: z.string(), evidence: Ev }))
      .describe("Hurdles before the general public can connect. Only ones that apply to a typical agent integration. partner_program means the provider picks who gets in; free enrollment that any business can complete is business_verification"),
    setup: z.object({
      consoleUrl: z.string().describe("Page where the OAuth app is created, usually behind a login. Never a documentation page. Empty if no page read links to it"),
      authorizeUrl: z.string(),
      tokenUrl: z.string(),
      scopes: z.string().describe("Starter scopes and which ones trigger review"),
      tokens: z.string().describe("Token lifetime and refresh behaviour"),
      endpointsEvidence: Ev,
      scopesEvidence: Ev,
      tokensEvidence: Ev,
    }),
    steps: z.array(
      z.object({
        title: z.string(),
        detail: z.string(),
        owner: z.enum(["agent", "together", "you"]).describe("agent = can finish it alone; together = agent prepares, a person approves or submits; you = needs a human identity, payment, legal acceptance or a secret"),
        evidence: Ev,
      }),
    ),
    nuances: z.array(z.object({ title: z.string(), detail: z.string(), evidence: Ev })).describe("Things that surprise developers or get apps rejected, and how to get unstuck"),
    openQuestions: z.array(z.string()).describe("What could not be established from the pages read"),
  });

export const DraftGuide = guideShape(DraftEvidence);
export const Guide = guideShape(Evidence).extend({
  slug: z.string(),
  origin: z.enum(["library", "live"]),
  checkedAt: z.string(),
  attempts: z.array(z.object({ what: z.string(), result: z.string(), date: z.string(), confirms: z.enum(["tokenUrl", "setup"]).optional() })).default([]),
  sources: z.array(z.object({ url: z.string(), title: z.string() })).default([]),
  audit: z.object({ checked: z.number(), downgraded: z.array(z.string()) }).default({ checked: 0, downgraded: [] }),
});

/** Every evidence object in a guide, with the claim it supports. */
export function claims(g) {
  const out = [
    ["auth", `How apps connect: ${{ oauth2: "OAuth 2.0", oauth2_and_keys: "OAuth 2.0, or an API key", keys_only: "API key only", unknown: "not established" }[g.auth]}`, g.authEvidence],
    ["shortcut", `Managed OAuth app available: ${g.shortcut.available}. ${g.shortcut.detail}`, g.shortcut.evidence],
    ["time.wait", `Wait for the review that lets the general public connect: ${g.time.wait}`, g.time.waitEvidence],
    ["setup.endpoints", `Authorize URL ${g.setup.authorizeUrl || "none"}; token URL ${g.setup.tokenUrl || "none"}`, g.setup.endpointsEvidence],
    ["setup.scopes", `Scopes: ${g.setup.scopes}`, g.setup.scopesEvidence],
    ["setup.tokens", `Tokens: ${g.setup.tokens}`, g.setup.tokensEvidence],
  ];
  g.paths.forEach((p, i) => out.push([`paths.${i}`, `${p.audience} (approval: ${p.needsApproval}): ${p.detail}`, p.evidence]));
  g.gates.forEach((p, i) => out.push([`gates.${i}`, `${GATES[p.kind].label}: ${p.detail}`, p.evidence]));
  g.steps.forEach((p, i) => out.push([`steps.${i}`, `${p.title}: ${p.detail}`, p.evidence]));
  g.nuances.forEach((p, i) => out.push([`nuances.${i}`, `${p.title}: ${p.detail}`, p.evidence]));
  return out.map(([id, text, evidence]) => ({ id, text, evidence }));
}

const LEVELS = ["", "Self-serve", "Mostly self-serve", "Some approval", "Heavy approval", "Gated"];

/** Difficulty is arithmetic over the gates, so the same facts always give the same score. */
export function difficulty(g) {
  if (g.auth === "unknown") return { score: null, label: "Not enough evidence to score", provisional: true, parts: [] };
  if (g.auth === "keys_only") return { score: null, label: "No OAuth app to create", provisional: g.authEvidence.status === "uncertain", parts: [] };
  const kinds = new Map();
  for (const x of g.gates) {
    const prev = kinds.get(x.kind);
    kinds.set(x.kind, (prev ?? true) && x.evidence.status === "uncertain");
  }
  const parts = [...kinds].map(([k, unsure]) => ({ label: GATES[k].label, weight: GATES[k].weight, unsure }));
  const score = Math.min(5, Math.round(1 + parts.reduce((s, p) => s + p.weight, 0)));
  return { score, label: LEVELS[score], provisional: parts.some((p) => p.unsure), parts };
}
