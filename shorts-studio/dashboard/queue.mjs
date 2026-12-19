import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import { studio, data, root } from "./catalog.mjs";

export function worker(db, get) {
  const update = db.prepare(
    "UPDATE jobs SET status=?,progress=?,log=?,scene=? WHERE id=?",
  );
  let busy = false;
  async function next() {
    if (busy) return;
    const job = db
      .prepare("SELECT * FROM jobs WHERE status='Queued' ORDER BY id LIMIT 1")
      .get();
    if (!job) return;
    busy = true;
    let log = "",
      progress = 0,
      scene = "";
    const save = (status) => update.run(status, progress, log, scene, job.id);
    function run(cmd, args, scenes = []) {
      return new Promise((resolve, reject) => {
        const proc = spawn(cmd, args, {
          cwd: studio,
          env: { ...process.env, NO_COLOR: "1" },
          stdio: ["ignore", "pipe", "pipe"],
        });
        let last = 0;
        function append(chunk) {
          const text = chunk
            .toString()
            .replace(/\x1b\[[0-9;]*m/g, "")
            .replaceAll(root, "<project>");
          log = (log + text).slice(-14000);
          for (const m of text.matchAll(/Rendered\s+(\d+)\s*\/\s*(\d+)/gi)) {
            progress = Math.min(
              99,
              Math.floor((100 * Number(m[1])) / Number(m[2])),
            );
            const index = scenes.findLastIndex((s) => s.frame < Number(m[1]));
            if (index >= 0)
              scene =
                "Scene " +
                (index + 1) +
                " / " +
                scenes.length +
                " · " +
                scenes[index].name;
          }
          if (Date.now() - last > 300) {
            save("Running");
            last = Date.now();
          }
        }
        proc.stdout.on("data", append);
        proc.stderr.on("data", append);
        proc.on("error", reject);
        proc.on("close", (code) =>
          code === 0
            ? resolve()
            : reject(Error(cmd.split("/").pop() + " exited " + code)),
        );
      });
    }
    try {
      save("Running");
      const p = get(job.slug);
      if (!p.composition) throw Error("Composition no longer registered");
      const preview = job.mode === "Preview",
        emu = p.composition === "EmuShort";
      const file = data + "/" + job.id + ".mp4",
        raw = emu ? file + ".silent.mp4" : file;
      if (fs.existsSync(raw) || fs.existsSync(file))
        throw Error("Output already exists");
      await run(
        studio + "/node_modules/.bin/remotion",
        [
          "render",
          "src/index.ts",
          p.composition,
          raw,
          "--codec=h264",
          "--gl=angle",
          "--concurrency=2",
          ...(preview ? ["--frames=0-89", "--scale=0.5"] : ["--crf=18"]),
        ],
        p.scenes,
      );
      if (emu)
        await run("ffmpeg", [
          "-n",
          "-loglevel",
          "error",
          "-i",
          raw,
          "-i",
          root + "/stories/emu-war/audio/mix.wav",
          "-map",
          "0:v",
          "-map",
          "1:a",
          "-c:v",
          "copy",
          "-c:a",
          "aac",
          "-shortest",
          file,
        ]);
      const streams = execFileSync(
        "ffprobe",
        [
          "-v",
          "error",
          "-show_entries",
          "stream=codec_name",
          "-of",
          "csv=p=0",
          file,
        ],
        { encoding: "utf8" },
      );
      if (!streams.includes("h264")) throw Error("Output has no H.264 video");
      log += "\nVerified streams: " + streams.trim().replaceAll("\n", ", ");
      progress = 100;
      save("Complete");
    } catch (e) {
      log += "\n" + e.message.replaceAll(root, "<project>");
      save("Failed");
    } finally {
      busy = false;
      setImmediate(next);
    }
  }
  return next;
}
