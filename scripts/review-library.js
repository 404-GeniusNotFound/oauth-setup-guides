// Usage: npm run review:library [-- slug ...]
// Put the library through the same two checks as live guides. Prints problems; changes nothing.
import { library } from "../src/store.js";
import { claims } from "../src/schema.js";
import { readPage } from "../src/reader.js";
import { auditGuide } from "../src/pipeline.js";

const only = process.argv.slice(2);
const results = await Promise.allSettled(
  library().filter((g) => !only.length || only.includes(g.slug)).map(async (g) => {
    const urls = [...new Set(claims(g).filter((c) => c.evidence.status === "sourced").flatMap((c) => c.evidence.quotes.map((q) => q.url)))];
    const pages = await Promise.all(urls.map((u) => readPage(u)));
    const before = new Map(claims(g).map((c) => [c.id, c.evidence.note]));
    const audit = await auditGuide(g, pages);
    const partly = claims(g).filter((c) => c.evidence.status === "sourced" && c.evidence.note !== before.get(c.id));
    console.log(`${g.app}: ${audit.checked} checked, ${partly.length} partly backed, ${audit.downgraded.length} not backed`);
    for (const c of partly) console.log(`  partly  ${c.id}: ${c.evidence.note}`);
    for (const d of audit.downgraded) console.log(`  NOT     ${d}`);
  }),
);
for (const r of results) if (r.status === "rejected") console.error(`A guide was not reviewed: ${r.reason.message}`);
if (results.some((r) => r.status === "rejected")) process.exitCode = 1;
