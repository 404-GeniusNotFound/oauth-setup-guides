// Try every shipped guide's token URL once with a made-up client, and record what the provider answered.
import fs from "node:fs";
import path from "node:path";
import { probeToken } from "../src/probe.js";
import { CHECKED, LIBRARY } from "../src/store.js";

const files = [LIBRARY, CHECKED].flatMap((d) => fs.readdirSync(d).filter((f) => f.endsWith(".json")).map((f) => path.join(d, f)));
await Promise.all(files.map(async (file) => {
  const guide = JSON.parse(fs.readFileSync(file, "utf8"));
  const attempt = await probeToken(guide);
  console.log(`${guide.app}: ${attempt?.result ?? "nothing proved"}`);
  if (!attempt) return;
  guide.attempts = [...guide.attempts.filter((a) => a.what !== attempt.what), attempt];
  fs.writeFileSync(file, `${JSON.stringify(guide, null, 2)}\n`);
}));
