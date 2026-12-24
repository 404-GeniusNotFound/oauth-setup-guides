import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Guide } from "./schema.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const LIBRARY = path.join(root, "data/library");
export const CHECKED = path.join(root, "data/checked"); // live guides that were compared with the docs afterwards; shipped with the app
const generated = () => path.resolve(process.env.DATA_DIR || path.join(root, "data/generated"));

export const slugify = (s) =>
  s
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[/?#].*$/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

const read = (dir, slug) => {
  try {
    return Guide.parse(JSON.parse(fs.readFileSync(path.join(dir, `${slug}.json`), "utf8")));
  } catch (e) {
    if (e.code !== "ENOENT") console.error(`Skipping guide ${slug}: ${e.message}`);
    return null;
  }
};
const listDir = (dir) => {
  try {
    return fs.readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => read(dir, f.slice(0, -5))).filter(Boolean);
  } catch {
    return [];
  }
};

export const get = (slug) => (/^[a-z0-9-]+$/.test(slug) ? (read(LIBRARY, slug) ?? read(CHECKED, slug) ?? read(generated(), slug)) : null);
export const library = () => listDir(LIBRARY);
export const checked = () => listDir(CHECKED);
export const recent = () => listDir(generated())
  .filter((g) => !fs.existsSync(path.join(CHECKED, `${g.slug}.json`)))
  .sort((a, b) => b.checkedAt.localeCompare(a.checkedAt)).slice(0, 12);

export function save(guide) {
  const dir = generated();
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${guide.slug}.json`);
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(guide, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}

/** Match a request against finished guides by slug, app name or website host. */
export function find(input) {
  const s = slugify(input);
  if (!s) return null;
  return get(s) ?? [...library(), ...checked(), ...recent()].find((g) => slugify(g.app) === s || slugify(g.website) === s) ?? null;
}
