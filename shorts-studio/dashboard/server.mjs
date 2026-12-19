import { workspace } from "./workspace.mjs";
import http from "node:http";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { buildSync } from "esbuild";
import { execFile } from "node:child_process";
import { catalog, importStories, studio, data } from "./catalog.mjs";
import { worker } from "./queue.mjs";

const port = Number(process.env.PORT || 4317),
  host = "127.0.0.1:" + port;
const db = new DatabaseSync(data + "/studio.sqlite");
db.exec(`PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS channels(id INTEGER PRIMARY KEY,name TEXT UNIQUE COLLATE NOCASE);
INSERT OR IGNORE INTO channels VALUES(1,'Studio');
CREATE TABLE IF NOT EXISTS ideas(id INTEGER PRIMARY KEY,title TEXT,brief TEXT,channel INTEGER REFERENCES channels);
CREATE TABLE IF NOT EXISTS productions(slug TEXT PRIMARY KEY,title TEXT,channel INTEGER REFERENCES channels,idea INTEGER UNIQUE REFERENCES ideas);
CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY AUTOINCREMENT,slug TEXT REFERENCES productions,mode TEXT,status TEXT DEFAULT 'Queued',progress INTEGER DEFAULT 0,log TEXT DEFAULT '',scene TEXT DEFAULT '',created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS reviews(id INTEGER PRIMARY KEY,slug TEXT REFERENCES productions,version TEXT,decision TEXT,note TEXT,seconds REAL,created TEXT DEFAULT CURRENT_TIMESTAMP);`);
const all = (sql, ...args) => db.prepare(sql).all(...args);
const run = (sql, ...args) => db.prepare(sql).run(...args);
const ws = workspace(db, clean);
const jobs = () =>
  all(
    "SELECT jobs.*,r.started,r.finished FROM jobs LEFT JOIN runtimes r USING(id) ORDER BY jobs.id DESC",
  );
const get = (slug) => {
  const p = db
    .prepare(
      "SELECT p.*,i.brief FROM productions p LEFT JOIN ideas i ON p.idea=i.id WHERE slug=?",
    )
    .get(slug);
  if (!p) throw Error("Unknown production");
  return catalog(p, jobs());
};
const next = worker(db, get);
const assets = new Map();
function state() {
  importStories(db);
  const history = jobs();
  assets.clear();
  const productions = all(
    "SELECT p.*,i.brief FROM productions p LEFT JOIN ideas i ON p.idea=i.id ORDER BY p.rowid DESC",
  ).map((row) => {
    const p = catalog(row, history);
    p.work = ws.enrich(p);
    p.media = p.media.map(({ file, ...m }) => {
      assets.set(m.key, file);
      return m;
    });
    return p;
  });
  return {
    ...ws.state(assets),
    productions,
    channels: all("SELECT * FROM channels"),
    ideas: all("SELECT * FROM ideas ORDER BY id DESC"),
    jobs: history,
    reviews: all("SELECT * FROM reviews ORDER BY id DESC"),
  };
}
function clean(s, max = 140) {
  if (typeof s !== "string" || !s.trim() || s.trim().length > max)
    throw Error("Enter between 1 and " + max + " characters");
  return s.trim();
}
function action(b) {
  if (ws.action(b)) return;
  if (
    ["move", "idea"].includes(b.action) &&
    (!Number.isSafeInteger(b.channel) ||
      !all("SELECT id FROM channels WHERE id=?", b.channel).length)
  )
    throw Error("Select an existing channel");
  switch (b.action) {
    case "channel": {
      const name = clean(b.name, 60);
      if (b.id) run("UPDATE channels SET name=? WHERE id=?", name, b.id);
      else run("INSERT INTO channels(name) VALUES(?)", name);
      return;
    }
    case "idea":
      run(
        "INSERT INTO ideas(title,brief,channel) VALUES(?,?,?)",
        clean(b.title),
        b.brief?.trim() ? clean(b.brief, 4000) : "",
        b.channel,
      );
      return;
    case "produce": {
      const idea = db.prepare("SELECT * FROM ideas WHERE id=?").get(b.id);
      if (!idea) throw Error("Unknown idea");
      const slug = clean(b.slug, 70);
      if (
        !/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(slug) ||
        fs.existsSync(studio + "/../stories/" + slug) ||
        fs.existsSync(studio + "/src/videos/" + slug)
      )
        throw Error(
          "Use a new lowercase story name with letters, numbers and hyphens",
        );
      run(
        "INSERT INTO productions VALUES(?,?,?,?)",
        slug,
        idea.title,
        idea.channel,
        idea.id,
      );
      return;
    }
  }
  const p = get(b.slug);
  if (b.action === "move") {
    run("UPDATE productions SET channel=? WHERE slug=?", b.channel, b.slug);
    return;
  }
  if (b.action === "render") {
    if (b.confirmed !== true)
      throw Error("Open Exports and confirm before rendering.");
    if (!p.composition || !["Preview", "Full"].includes(b.mode))
      throw Error("Select a registered composition and render mode");
    if (
      all(
        "SELECT id FROM jobs WHERE slug=? AND status IN ('Queued','Running')",
        b.slug,
      ).length
    )
      throw Error("Already queued");
    run("INSERT INTO jobs(slug,mode) VALUES(?,?)", p.slug, b.mode);
    setImmediate(next);
    return;
  }
  if (b.action === "review") {
    if (
      !b.version ||
      !(p.scriptKey === b.version || p.media.some((m) => m.key === b.version))
    )
      throw Error("Version changed. Refresh before reviewing.");
    if (
      !["Approved", "Changes requested", "Note"].includes(b.decision) ||
      !Number.isFinite(b.seconds) ||
      b.seconds < 0
    )
      throw Error("Invalid review");
    run(
      "INSERT INTO reviews(slug,version,decision,note,seconds) VALUES(?,?,?,?,?)",
      b.slug,
      b.version,
      b.decision,
      b.decision !== "Approved" || b.note?.trim() ? clean(b.note, 4000) : "",
      b.seconds,
    );
    return;
  }
  throw Error("Unknown operation");
}
const bundle = buildSync({
  entryPoints: [import.meta.dirname + "/app.tsx"],
  jsx: "automatic",
  bundle: true,
  write: false,
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
}).outputFiles[0].contents;
function media(req, res, key, poster) {
  const file = assets.get(key);
  if (!file) return res.writeHead(404).end();
  if (poster) {
    const jpg = data + "/" + key + ".jpg";
    const send = () =>
      res
        .writeHead(200, {
          "Content-Type": "image/jpeg",
          "Cache-Control": "private,max-age=86400",
        })
        .end(fs.readFileSync(jpg));
    if (fs.existsSync(jpg)) return send();
    return execFile(
      "ffmpeg",
      [
        "-v",
        "error",
        ...(file.endsWith(".mp3") ? [] : ["-ss", "1"]),
        "-i",
        file,
        "-frames:v",
        "1",
        ...(file.endsWith(".mp3")
          ? [
              "-filter_complex",
              "aformat=channel_layouts=mono,showwavespic=s=640x360:colors=0x9ccaff,format=rgb24",
            ]
          : ["-vf", "scale=640:-2"]),
        "-f",
        "image2pipe",
        "-vcodec",
        "mjpeg",
        "-",
      ],
      { encoding: "buffer" },
      (e, buf) => {
        if (e || !buf.length) return res.writeHead(404).end();
        try {
          fs.writeFileSync(jpg, buf);
          send();
        } catch {
          res.writeHead(500).end();
        }
      },
    );
  }
  const size = fs.statSync(file).size,
    range = req.headers.range;
  const m = range?.match(/^bytes=(\d*)-(\d*)$/);
  const start =
    m && !m[1] ? Math.max(0, size - Number(m[2])) : Number(m?.[1] || 0);
  const end = m?.[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1;
  if (range && (!m || start > end))
    return res.writeHead(416, { "Content-Range": "bytes */" + size }).end();
  res.writeHead(range ? 206 : 200, {
    "Accept-Ranges": "bytes",
    "Content-Length": end - start + 1,
    "Content-Type": file.endsWith(".mp3")
      ? "audio/mpeg"
      : file.endsWith(".wav")
        ? "audio/wav"
        : "video/mp4",
    ...(range ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
  });
  const stream = fs.createReadStream(file, { start, end });
  res.on("close", () => stream.destroy());
  stream.on("error", () => res.destroy()).pipe(res);
}
http
  .createServer(async (req, res) => {
    try {
      if (
        req.headers.host !== host ||
        (req.headers.origin && req.headers.origin !== "http://" + host)
      )
        return res.writeHead(403).end();
      res.setHeader("X-Frame-Options", "DENY");
      res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
      const url = req.url;
      if (
        req.method === "POST" &&
        url === "/import" &&
        req.headers["content-type"] === "audio/mpeg"
      ) {
        await ws.upload(req);
        return res.writeHead(201).end();
      } else if (
        req.method === "POST" &&
        url === "/api" &&
        req.headers["content-type"] === "application/json"
      ) {
        let body = "";
        req.setEncoding("utf8");
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 24000) throw Error("Request too large");
        }
        action(JSON.parse(body));
      } else if (!["GET", "HEAD"].includes(req.method))
        return res.writeHead(405).end();
      if (url === "/api")
        return res
          .writeHead(200, {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
          })
          .end(JSON.stringify(state()));
      const match = url.match(/^\/(media|poster)\/([a-f0-9]{24})$/);
      if (match) return media(req, res, match[2], match[1] === "poster");
      if (url === "/app.js")
        return res
          .writeHead(200, { "Content-Type": "text/javascript" })
          .end(bundle);
      if (url === "/" || url === "/style.css")
        return res
          .writeHead(200, {
            "Content-Type":
              url === "/" ? "text/html; charset=utf-8" : "text/css",
          })
          .end(
            fs.readFileSync(
              import.meta.dirname + (url === "/" ? "/index.html" : url),
            ),
          );
      res.writeHead(404).end();
    } catch (e) {
      res
        .writeHead(400)
        .end(
          e.code
            ? "Could not save. Check for duplicate names or missing records."
            : e.message,
        );
    }
  })
  .listen(port, "127.0.0.1", () => {
    db.exec(
      "UPDATE jobs SET status='Failed',log=log||char(10)||'Server interrupted. Retry as a new job.' WHERE status='Running'",
    );
    state();
    next();
    console.log("http://" + host);
  });
