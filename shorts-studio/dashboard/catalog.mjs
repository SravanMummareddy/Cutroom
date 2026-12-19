import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { buildSync } from "esbuild";
import { createHash } from "node:crypto";

export const studio = path.dirname(import.meta.dirname);
export const root = path.dirname(studio);
export const data = path.resolve(
  process.env.CLIPS_DATA || path.join(import.meta.dirname, ".local"),
);
fs.mkdirSync(data, { recursive: true });
export const digest = (s) =>
  createHash("sha256").update(s).digest("hex").slice(0, 24);
const read = (file) =>
  fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
const list = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);
export const title = (s) =>
  s.replaceAll("-", " ").replace(/\b\w/g, (c) => c.toUpperCase());
export function importStories(db) {
  for (const slug of list(root + "/stories")) {
    if (
      !/^[a-z][a-z0-9-]*$/.test(slug) ||
      !list(root + "/stories/" + slug).some((n) => /^SCRIPT.*\.md$/.test(n))
    )
      continue;
    db.prepare(
      "INSERT OR IGNORE INTO productions(slug,title,channel) VALUES(?,?,1)",
    ).run(slug, title(slug));
  }
}

let boards = {};
const sceneSources = [
  ["one-letter/Film", "scenes", "OneLetter"],
  ["gimli5/Gimli5", "SCENES", "Gimli5"],
].filter(([file]) => fs.existsSync(studio + "/src/videos/" + file + ".tsx"));
if (sceneSources.length) try {
  const out = data + "/boards.cjs";
  buildSync({
    stdin: {
      contents: sceneSources.map(([file, symbol, id]) =>
        `export {${symbol} as ${id}} from "./src/videos/${file}"`
      ).join(";"),
      resolveDir: studio,
    },
    bundle: true,
    platform: "node",
    outfile: out,
    keepNames: true,
  });
  for (const [key, rows] of Object.entries(
    createRequire(import.meta.url)(out),
  )) {
    boards[key] = rows.map(([frame, component], i) => ({
      frame,
      name: component.name || "Scene " + (i + 1),
    }));
  }
} catch (e) {
  console.warn("Scene imports unavailable", e.message);
}

export function catalog(p, jobs) {
  const slug = p.slug,
    dir = root + "/stories/" + slug + "/",
    finished = root + "/finished/";
  const id =
    {
      "one-letter": "OneLetter",
      "gimli-glider": "Gimli5",
      "emu-war": "EmuShort",
    }[slug] || title(slug).replaceAll(" ", "");
  const composition =
    fs.existsSync(dir) &&
    read(studio + "/src/Root.tsx").includes('id="' + id + '"')
      ? id
      : null;
  const script = read(dir + "SCRIPT_5MIN.md") || read(dir + "SCRIPT.md");
  const research =
    read(dir + "FACTS.md") ||
    script.match(/## Facts[\s\S]*?(?=## Script)/)?.[0] ||
    "";
  const story = read(
    studio +
      "/src/videos/" +
      (id === "Gimli5" ? "gimli5" : slug) +
      "/story.json",
  );
  const scenes = boards[id] || [];
  let lines = [];
  try {
    lines = JSON.parse(story).lines.map(({ id, at, text, who }) => ({
      id,
      at,
      text,
      who,
    }));
  } catch {
    /* Drafts may have no timed narration yet. */
  }
  // Some storyboards identify each narrated passage in a Markdown table.
  const passages = [...script.matchAll(/^\|\s*([a-z]+[0-9]+)\s*\|/gm)].map(
    (m) => m[1],
  );
  const timingMismatch = Boolean(
    passages.length &&
    lines.length &&
    passages.join() !== lines.map((line) => line.id).join(),
  );
  const storyboard =
    read(dir + "STORYBOARD.md") ||
    script.split("## Shot ideas")[1] ||
    (script.includes("On screen") ? script : "");
  const media = [];
  function add(file, label, mode = null) {
    if (!fs.existsSync(file)) return;
    const s = fs.statSync(file);
    if (!s.isFile()) return;
    media.push({
      file,
      label,
      mode,
      key: digest(file + ":" + s.size + ":" + s.mtimeMs),
      audio: file.endsWith(".mp3"),
      bytes: s.size,
    });
  }
  for (const job of jobs)
    if (job.slug === slug && job.status === "Complete")
      add(data + "/" + job.id + ".mp4", job.mode + " #" + job.id, job.mode);
  if (slug === "emu-war")
    add(finished + "emu_war_final.mp4", "emu_war_final.mp4");
  for (const name of list(finished + slug)
    .sort((a, b) => Number(a.endsWith(".mp3")) - Number(b.endsWith(".mp3")))
    .filter((n) => n.endsWith(".mp4") || n === "rough-voices.mp3"))
    add(finished + slug + "/" + name, name);
  // A short test must never take the place of a watchable full export.
  const rank = (m) =>
    m.mode === "Full" ? 0 : m.mode === "Preview" ? 2 : m.audio ? 3 : 1;
  media.sort((a, b) => rank(a) - rank(b));
  return {
    ...p,
    composition,
    research,
    script,
    scenes,
    storyboard,
    timingMismatch,
    lines,
    media,
    notes: read(dir + "PROGRESS.md"),
    scriptKey: script ? digest(slug + script) : null,
  };
}
