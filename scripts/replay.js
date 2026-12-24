// Usage: npm run replay. Runs the website with a saved run in place of the agent, so testing costs nothing.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { createApp } from "../src/server.js";

const saved = JSON.parse(fs.readFileSync(new URL("../test/fixtures/linear-run.json", import.meta.url), "utf8"));

/** Has the same shape as generate() in src/pipeline.js. Whatever was typed, the result is the saved Linear guide. */
export async function replay(input, onProgress = () => {}, pause = 700) {
  onProgress("search", "TEST MODE: replaying a saved Linear run. Gemini is not used.");
  for (const e of saved.events) {
    await sleep(pause);
    onProgress(e.stage, e.message);
  }
  return { ...structuredClone(saved.guide), app: "Linear (saved test run)", slug: "saved-test-run" };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "replay-")); // keeps test guides out of data/generated
  const port = Number(process.env.PORT || 3001);
  createApp({ generate: replay, perHour: Infinity, perDay: Infinity }).listen(port, () => console.log(`Test mode, no Gemini: http://localhost:${port}`));
}
