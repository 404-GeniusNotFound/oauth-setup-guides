// Usage: npm run generate -- "linear.app"
import { generate } from "../src/pipeline.js";
import { save } from "../src/store.js";

try {
  process.loadEnvFile();
} catch {}
const input = process.argv.slice(2).join(" ");
if (!input) throw new Error('Usage: npm run generate -- "app name or website"');
const g = await generate(input, (_, m) => console.error("·", m));
save(g);
console.log(JSON.stringify(g, null, 2));
