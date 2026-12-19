import fs from "node:fs";
import { execFile } from "node:child_process";
import { data, root, digest, title } from "./catalog.mjs";

const presets = [
  ["ChatGPT / Codex", "Engineering & editorial", "Subscription"],
  ["Claude Code", "Story production & code", "Subscription"],
  ["ElevenLabs", "Narration", "Planned"],
  ["GitHub", "Version control", "Unconfirmed"],
  ["Notion", "Planning", "Unconfirmed"],
  ["YouTube Audio Library", "Music & effects", "Library"],
  ["Remotion", "Composition & rendering", "Installed"],
  ["React / TypeScript", "Dashboard & animation", "Installed"],
  ["Three.js", "3D animation", "Installed"],
  ["Node.js / SQLite", "Server & job storage", "Installed"],
  ["Python / NumPy / SciPy", "Audio synthesis & mixing", "Installed"],
  ["FFmpeg / FFprobe", "Encoding & inspection", "Installed"],
  ["Qwen3-TTS / MLX", "Local character voices", "Installed"],
  ["Edge TTS", "Narration", "Installed"],
  ["faster-whisper", "Transcription & alignment", "Installed"],
  ["Pillow", "Contact sheets", "Installed"],
];
const credits = {
  "one-letter": {
    Narration: "British Quick and cast · script.py / library/voices",
    "Music & effects": "Python · sound.py / paper_sounds",
    "Art & images": "Paper cutouts · art.tsx",
    Thumbnail: "Remotion · Thumb.tsx",
    Animation: "React / Remotion · Film.tsx",
  },
  "gimli-glider": {
    Narration: "Qwen3-TTS / MLX · record5.py",
    "Music & effects": "Python · sound5.py",
    "Art & images": "Paper cutouts & credited photos · Gimli5.tsx",
    Thumbnail: "Remotion · Thumbs.tsx",
    Animation: "React / Remotion · Gimli5.tsx",
  },
  "emu-war": {
    "Music & effects": "Python / NumPy · emu_sound.py",
    Animation: "Three.js / Remotion · Emu.tsx",
    Encoding: "FFmpeg · README workflow",
  },
};
const stages = ["Planning", "Script", "Audio", "Animation", "Review", "Done"];
const fields = [
  "Research",
  "Script",
  "Narration",
  "Music & effects",
  "Art & images",
  "Animation",
  "Thumbnail",
  "Encoding",
  "Quality checks",
  "Other",
];
const types = [
  "Subscription",
  "Planned",
  "Installed",
  "Library",
  "Unconfirmed",
  "Inactive",
];

export function workspace(db, clean) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS workflow(slug TEXT PRIMARY KEY REFERENCES productions,stage TEXT,started INTEGER,finished INTEGER,minutes INTEGER,credits TEXT);
 CREATE TRIGGER IF NOT EXISTS plan AFTER INSERT ON productions WHEN NEW.idea IS NOT NULL BEGIN
 INSERT INTO workflow(slug,started) VALUES(NEW.slug,unixepoch()); END;
 CREATE TABLE IF NOT EXISTS runtimes(id INTEGER PRIMARY KEY REFERENCES jobs,started INTEGER,finished INTEGER);
 CREATE TRIGGER IF NOT EXISTS begin_job AFTER UPDATE OF status ON jobs WHEN NEW.status='Running' AND OLD.status='Queued' BEGIN
 INSERT INTO runtimes(id,started) VALUES(NEW.id,unixepoch()); END;
 CREATE TRIGGER IF NOT EXISTS end_job AFTER UPDATE OF status ON jobs WHEN NEW.status IN ('Complete','Failed') AND OLD.status='Running' AND instr(NEW.log,'Server interrupted')=0 BEGIN
 UPDATE runtimes SET finished=unixepoch() WHERE id=NEW.id; END;
 CREATE TABLE IF NOT EXISTS tools(id INTEGER PRIMARY KEY,name TEXT UNIQUE COLLATE NOCASE,role TEXT,kind TEXT,price REAL,cycle TEXT DEFAULT 'Monthly',renewal TEXT DEFAULT '');
 CREATE TABLE IF NOT EXISTS audio(key TEXT PRIMARY KEY,name TEXT,kind TEXT,source TEXT,credit TEXT);
 CREATE TABLE IF NOT EXISTS selections(slug TEXT REFERENCES productions,key TEXT,PRIMARY KEY(slug,key));
 `);
  const all = (sql, ...a) => db.prepare(sql).all(...a);
  const run = (sql, ...a) => db.prepare(sql).run(...a);
  if (!all("SELECT 1 FROM tools LIMIT 1").length)
    for (const row of presets)
      run("INSERT INTO tools(name,role,kind) VALUES(?,?,?)", ...row);
  const sounds = root + "/finished/sound-samples";
  const builtins = [];
  function local(file, name, kind) {
    if (fs.existsSync(file))
      builtins.push({
        key: digest(file),
        name,
        kind,
        source: "Studio",
        credit: "",
        file,
      });
  }
  if (fs.existsSync(sounds))
    for (const f of fs.readdirSync(sounds).filter((f) => f.endsWith(".mp3")))
      local(sounds + "/" + f, title(f.slice(0, -4)), "Effect");
  local(
    root + "/stories/emu-war/audio/stem_music.wav",
    "Emu War · score",
    "Music",
  );
  local(
    root + "/stories/emu-war/audio/stem_sfx.wav",
    "Emu War · effects",
    "Effect",
  );
  const path = (key) => data + "/track-" + key + ".mp3";
  function tracks() {
    return [
      ...all("SELECT * FROM audio ORDER BY rowid DESC").map((t) => ({
        ...t,
        file: path(t.key),
      })),
      ...builtins,
    ];
  }
  function state(assets) {
    return {
      stages,
      fields,
      types,
      tools: all("SELECT * FROM tools ORDER BY id"),
      selections: all("SELECT * FROM selections"),
      tracks: tracks().map(({ file, ...t }) => {
        assets.set(t.key, file);
        return t;
      }),
    };
  }
  function enrich(p) {
    const w = all("SELECT * FROM workflow WHERE slug=?", p.slug)[0] || {};
    const stage =
      w.stage ||
      (p.media.length
        ? p.media[0].audio
          ? "Audio"
          : "Review"
        : p.composition
          ? "Animation"
          : p.script
            ? "Script"
            : "Planning");
    const first = root + "/stories/" + p.slug + "/FACTS.md";
    const exportFile = p.media.find((m) => m.label.endsWith(".mp4"))?.file;
    const start = fs.existsSync(first) ? fs.statSync(first).birthtimeMs : 0;
    const end = exportFile ? fs.statSync(exportFile).mtimeMs : 0;
    const span =
      start > 0 && end > start ? Math.round((end - start) / 1000) : null;
    const values = JSON.parse(w.credits || "null") || credits[p.slug] || {};
    return { ...w, stage, span, credits: values };
  }
  function moneyOrMinutes(v, max) {
    if (v === null) return null;
    if (!Number.isFinite(v) || v < 0 || v > max)
      throw Error("Enter a valid positive amount");
    return v;
  }
  function action(b) {
    if (b.action === "tool") {
      if (
        !types.includes(b.kind) ||
        !["Monthly", "Annual"].includes(b.cycle) ||
        (b.renewal && !/^\d{4}-\d\d-\d\d$/.test(b.renewal))
      )
        throw Error("Check the plan details");
      const values = [
        clean(b.name, 80),
        clean(b.role, 160),
        b.kind,
        moneyOrMinutes(b.price, 1e7),
        b.cycle,
        b.renewal || "",
      ];
      if (b.id)
        run(
          "UPDATE tools SET name=?,role=?,kind=?,price=?,cycle=?,renewal=? WHERE id=?",
          ...values,
          b.id,
        );
      else
        run(
          "INSERT INTO tools(name,role,kind,price,cycle,renewal) VALUES(?,?,?,?,?,?)",
          ...values,
        );
      return true;
    }
    if (!["stage", "selectTrack", "record"].includes(b.action)) return false;
    if (!all("SELECT 1 FROM productions WHERE slug=?", b.slug).length)
      throw Error("Unknown production");
    if (b.action === "selectTrack") {
      if (!tracks().some((t) => t.key === b.key)) throw Error("Unknown track");
      run(
        b.selected
          ? "INSERT OR IGNORE INTO selections VALUES(?,?)"
          : "DELETE FROM selections WHERE slug=? AND key=?",
        b.slug,
        b.key,
      );
    } else if (b.action === "stage") {
      if (!stages.includes(b.stage)) throw Error("Unknown stage");
      run(
        `INSERT INTO workflow(slug,stage,finished) VALUES(?,?,CASE WHEN ?='Done' THEN unixepoch() END)
 ON CONFLICT(slug) DO UPDATE SET stage=excluded.stage,finished=CASE WHEN excluded.stage='Done' THEN coalesce(workflow.finished,excluded.finished) END`,
        b.slug,
        b.stage,
        b.stage,
      );
    } else {
      const values = Object.fromEntries(
        fields.map((k) => [
          k,
          b.credits[k]?.trim() ? clean(b.credits[k], 300) : "",
        ]),
      );
      const minutes = moneyOrMinutes(b.minutes, 10000000);
      if (minutes != null && !Number.isInteger(minutes))
        throw Error("Use whole minutes");
      run(
        `INSERT INTO workflow(slug,minutes,credits) VALUES(?,?,?) ON CONFLICT(slug) DO UPDATE SET minutes=excluded.minutes,credits=excluded.credits`,
        b.slug,
        minutes,
        JSON.stringify(values),
      );
    }
    return true;
  }
  async function upload(req) {
    const meta = JSON.parse(decodeURIComponent(req.headers["x-track"] || "{}"));
    const name = clean(meta.name, 120),
      credit = meta.credit?.trim() ? clean(meta.credit, 1800) : "";
    if (
      !["Music", "Effect"].includes(meta.kind) ||
      !["YouTube Audio Library", "Local"].includes(meta.source)
    )
      throw Error("Choose a track type and source");
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > 40 * 1024 * 1024) throw Error("Maximum file size is 40 MB");
      chunks.push(c);
    }
    const bytes = Buffer.concat(chunks);
    await new Promise((resolve, reject) => {
      const child = execFile(
        "ffprobe",
        [
          "-v",
          "error",
          "-protocol_whitelist",
          "pipe",
          "-f",
          "mp3",
          "-i",
          "pipe:0",
          "-select_streams",
          "a:0",
          "-show_entries",
          "stream=codec_name",
          "-of",
          "csv=p=0",
        ],
        { timeout: 15000 },
        (err, out) =>
          !err && out.trim() === "mp3"
            ? resolve()
            : reject(Error("Choose a valid MP3 file")),
      );
      child.stdin.on("error", () => {});
      child.stdin.end(bytes);
    });
    const key = digest(bytes);
    if (all("SELECT 1 FROM audio WHERE key=?", key).length)
      throw Error("This recording is already in the library");
    fs.writeFileSync(path(key), bytes, { flag: "wx" });
    run(
      "INSERT INTO audio VALUES(?,?,?,?,?)",
      key,
      name,
      meta.kind,
      meta.source,
      credit,
    );
  }
  return { state, enrich, action, upload };
}
