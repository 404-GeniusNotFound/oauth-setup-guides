// Generate one guide while saving every model reply and page to disk, so a rerun after a failure or a code change
// pays only for requests that changed. Usage: npm run dev-run -- "linear.app"
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { generate, newClients } from "../src/pipeline.js";
import { readPage } from "../src/reader.js";
import { save, slugify } from "../src/store.js";

try {
  process.loadEnvFile();
} catch {}
const input = process.argv[2];
if (!input) throw new Error('Usage: npm run dev-run -- "app or website"');
const dir = path.join("data/dev-cache", slugify(input));
fs.mkdirSync(dir, { recursive: true });
const count = { paidOrFreeCalls: 0, reusedCalls: 0 };

const cached = async (kind, key, make) => {
  const file = path.join(dir, `${kind}-${crypto.createHash("sha256").update(key).digest("hex").slice(0, 20)}.json`);
  if (fs.existsSync(file)) return { hit: true, value: JSON.parse(fs.readFileSync(file, "utf8")) };
  const value = await make();
  fs.writeFileSync(file, JSON.stringify(value));
  return { hit: false, value };
};

const client = newClients().map((c) => ({
  models: {
    generateContent: async (p) => {
      const { abortSignal, ...config } = p.config;
      const { hit, value } = await cached("model", JSON.stringify([p.model, p.contents, config]), async () => {
        const { candidates, usageMetadata, promptFeedback } = await c.models.generateContent(p);
        return { candidates, usageMetadata, promptFeedback };
      });
      count[hit ? "reusedCalls" : "paidOrFreeCalls"]++;
      return hit ? { ...value, usageMetadata: {} } : value; // a reused reply costs nothing
    },
  },
}));

const read = async (url, signal) => {
  const { value } = await cached("page", url, () => readPage(url, signal).catch((e) => {
    if (signal?.aborted) throw e;
    return { failed: e.message };
  }));
  if (value.failed) throw new Error(value.failed);
  return value;
};

try {
  const g = await generate(input, (_, m) => console.error("·", m), { client, read });
  save(g);
  console.error(`Saved ${g.slug}`);
} finally {
  console.error(JSON.stringify(count));
}
