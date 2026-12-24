// Re-fetch every page the library cites and confirm each quote is still there.
import { library } from "../src/store.js";
import { claims } from "../src/schema.js";
import { readPage } from "../src/reader.js";
import { quoteOnPage } from "../src/verify.js";

const guides = library();
const cited = guides.flatMap((g) => claims(g).filter((c) => c.evidence.status === "sourced").flatMap((c) => c.evidence.quotes.map((q) => ({ ...q, where: `${g.slug} ${c.id}` }))));
const urls = [...new Set(cited.map((c) => c.url))];
const pages = new Map(await Promise.all(urls.map(async (u) => [u, await readPage(u).then((p) => p.text, () => null)])));
let bad = 0;
for (const c of cited) {
  const text = pages.get(c.url);
  if (text !== null && quoteOnPage(c.quote, text)) continue;
  bad++;
  console.log(`${c.where}: ${text === null ? "page unavailable" : "quote not found"}\n  ${c.url}\n  "${c.quote}"`);
}
console.log(`${cited.length - bad} of ${cited.length} quotes found on ${urls.length} live pages across ${guides.length} guides.`);
process.exitCode = bad ? 1 : 0;
