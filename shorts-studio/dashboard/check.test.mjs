import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("isolated local production lifecycle", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "clips-check-"));
  const port = String(30000 + (process.pid % 20000)),
    url = "http://127.0.0.1:" + port;
  let child;
  async function start() {
    child = spawn(process.execPath, ["server.mjs"], {
      cwd: import.meta.dirname,
      env: { ...process.env, CLIPS_DATA: dir, PORT: port },
      stdio: ["ignore", "pipe", "inherit"],
    });
    await Promise.race([
      once(child.stdout, "data"),
      once(child, "exit").then(() => {
        throw Error("Server exited before listening");
      }),
    ]);
  }
  async function stop() {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await once(child, "exit");
    }
  }
  t.after(stop);
  await start();
  const post = async (body, status = 200) => {
    const r = await fetch(url + "/api", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    assert.equal(r.status, status);
    if (r.ok) return r.json();
  };
  await t.test("channel, pitch and production", async () => {
    await post({ action: "channel", name: "Tests" });
    await post({ action: "channel", name: "tests" }, 400);
    await post({ action: "idea", title: "Local check", channel: 2 });
    await post({ action: "produce", id: 1, slug: "../bad" }, 400);
    const state = await post({
      action: "produce",
      id: 1,
      slug: "dashboard-check",
    });
    assert.equal(state.productions[0].channel, 2);
    await post(
      { action: "render", slug: "dashboard-check", mode: "Preview" },
      400,
    );
    await post(
      {
        action: "review",
        slug: "dashboard-check",
        version: "old",
        seconds: 0,
        decision: "Approved",
      },
      400,
    );
  });
  const state = await (await fetch(url + "/api")).json();
  await t.test("Kanban stages, clock and work record", async () => {
    const slug = "dashboard-check";
    const stage = (value) => ({ action: "stage", slug, stage: value });
    await post(stage("Published"), 400);
    const done = await post(stage("Done"));
    const w = done.productions[0].work;
    assert.ok(w.started && w.finished >= w.started);
    assert.equal(done.reviews.length, 0);
    const open = await post(stage("Review"));
    assert.equal(open.productions[0].work.finished, null);
    const record = {
      action: "record",
      slug,
      minutes: 63,
      credits: { Research: "Reviewer" },
    };
    await post({ ...record, minutes: -1 }, 400);
    const updated = await post(record);
    assert.equal(updated.productions[0].work.stage, "Review");
    assert.equal(updated.productions[0].work.credits.Research, "Reviewer");
  });
  await t.test("tools preserve unknown costs and validate prices", async () => {
    const tool = {
      action: "tool",
      kind: "Subscription",
      name: "Test subscription",
      role: "Timekeeping",
      price: null,
      cycle: "Annual",
    };
    const unknown = (await post(tool)).tools.at(-1);
    assert.equal(unknown.price, null);
    await post({ ...tool, id: unknown.id, price: -10 }, 400);
    assert.equal(
      (await post({ ...tool, id: unknown.id, price: 60 })).tools.at(-1).price,
      60,
    );
  });
  await t.test(
    "import a generated MP3, reject duplicates, shortlist and stream",
    async () => {
      const { execFileSync } = await import("node:child_process");
      const buffer = execFileSync("ffmpeg", [
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=400:duration=0.3",
        "-f",
        "mp3",
        "pipe:1",
      ]);
      const upload = (body) =>
        fetch(url + "/import", {
          method: "POST",
          headers: {
            "content-type": "audio/mpeg",
            "x-track": encodeURIComponent(
              JSON.stringify({
                source: "Local",
                name: "Tone",
                kind: "Effect",
                credit: "Test tone",
              }),
            ),
          },
          body,
        });
      assert.equal((await upload("bad data")).status, 400);
      assert.equal((await upload(buffer)).status, 201);
      assert.equal((await upload(buffer)).status, 400);
      const track = (await (await fetch(url + "/api")).json()).tracks[0];
      assert.equal(track.credit, "Test tone");
      const b = {
        action: "selectTrack",
        slug: "dashboard-check",
        key: track.key,
        selected: true,
      };
      assert.equal((await post(b)).selections.length, 1);
      assert.equal((await post(b)).selections.length, 1);
      assert.equal(
        (await post({ ...b, selected: false })).selections.length,
        0,
      );
      assert.deepEqual(
        Buffer.from(
          await (await fetch(url + "/media/" + track.key)).arrayBuffer(),
        ),
        buffer,
      );
    },
  );
  const p = state.productions.find((p) => p.slug === "emu-war");
  await t.test(
    "unconfirmed exports are rejected without adding jobs",
    async () => {
      for (const mode of ["Preview", "Full"]) {
        const r = await fetch(url + "/api", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "render",
            slug: "dashboard-check",
            mode,
          }),
        });
        assert.equal(r.status, 400);
        assert.match(await r.text(), /confirm before rendering/);
      }
      assert.equal((await (await fetch(url + "/api")).json()).jobs.length, 0);
    },
  );
  await t.test("change requests retain the comment and timestamp", async () => {
    const request = {
      action: "review",
      slug: p.slug,
      version: p.scriptKey,
      decision: "Changes requested",
      seconds: 0,
    };
    await post({ ...request, note: "  " }, 400);
    const result = await post({ ...request, note: "Check the source." });
    assert.equal(result.reviews[0].note, "Check the source.");
    assert.equal(result.reviews[0].decision, "Changes requested");
  });
  await t.test("version approval and browser byte ranges", async (ctx) => {
    assert(p.scriptKey);
    await post({
      action: "review",
      slug: p.slug,
      version: p.scriptKey,
      decision: "Approved",
      seconds: 0,
    });
    if (!p.media.length) return ctx.skip("No local Emu export");
    const path = url + "/media/" + p.media[0].key;
    const r = await fetch(path, { headers: { Range: "bytes=0-31" } });
    assert.equal(r.status, 206);
    assert.equal((await r.arrayBuffer()).byteLength, 32);
    assert.equal(
      (await fetch(path, { headers: { Range: "bytes=500-1" } })).status,
      416,
    );
    assert.equal(
      (
        await fetch(url + "/api", {
          headers: { Origin: "https://invalid.example" },
        })
      ).status,
      403,
    );
  });
  await stop();
  const db = new DatabaseSync(dir + "/studio.sqlite");
  db.exec(
    "INSERT INTO jobs(slug,mode,status) VALUES('dashboard-check','Preview','Running'),('dashboard-check','Preview','Queued')",
  );
  db.close();
  await start();
  await t.test(
    "restart preserves reviews and reports interrupted and unregistered jobs",
    async () => {
      const state = await (await fetch(url + "/api")).json();
      assert.equal(state.productions[0].work.minutes, 63);
      assert.equal(state.tools.at(-1).price, 60);
      assert.equal(state.tracks[0].name, "Tone");
      assert.ok(
        state.jobs[0].started &&
          state.jobs[0].finished >= state.jobs[0].started,
      );
      assert.equal(state.reviews[0].decision, "Approved");
      assert.equal(state.productions[0].slug, "dashboard-check");
      assert.deepEqual(
        state.jobs.map((j) => j.status),
        ["Failed", "Failed"],
      );
      assert.match(state.jobs[1].log, /interrupted/);
      assert.match(state.jobs[0].log, /no longer registered/);
    },
  );
});
