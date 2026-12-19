import React, { useState } from "react";
import type { State, Production, Send } from "./app";
type Tool = {
  id: number;
  name: string;
  kind: string;
  role: string;
  price: number | null;
  cycle: string;
  renewal: string;
};
type Track = {
  key: string;
  name: string;
  kind: string;
  source: string;
  credit: string;
};
export type Workspace = {
  stages: string[];
  fields: string[];
  types: string[];
  tools: Tool[];
  tracks: Track[];
  selections: { key: string; slug: string }[];
};
export type Work = {
  started?: number;
  finished?: number;
  stage: string;
  minutes?: number;
  span?: number;
  credits: Record<string, string>;
};
type Props = { s: State; send: Send };
const now = () => Math.floor(Date.now() / 1000);
export function duration(sec: number) {
  const m = Math.floor(sec / 60);
  return m >= 60
    ? Math.floor(m / 60) + "h " + (m % 60) + "m"
    : m + "m " + (sec % 60) + "s";
}
function timing(w: Work) {
  if (w.minutes != null) return duration(w.minutes * 60) + " work";
  if (w.started)
    return duration((w.finished || now()) - w.started) + " elapsed";
  return w.span ? "File span ≈ " + duration(w.span) : "";
}
function Stage({ s, p, send }: Props & { p: Production }) {
  return (
    <select
      aria-label={"Stage for " + p.title}
      value={p.work.stage}
      onChange={(e) =>
        send({ action: "stage", slug: p.slug, stage: e.target.value })
      }
    >
      {s.stages.map((x) => (
        <option key={x}>{x}</option>
      ))}
    </select>
  );
}
export function Board({ s, send, items }: { items: Production[] } & Props) {
  const [over, hover] = useState("");
  return (
    <>
      <p>
        Drag a card or use its stage menu. Moving to Done closes the production
        clock. Done does not approve or publish a video.
      </p>
      {!items.length && <p>No productions match the current filters.</p>}
      <div className="kanban">
        {s.stages.map((stage, i) => {
          const group = items.filter((p) => p.work.stage === stage);
          return (
            <section
              className={
                (over === stage ? "lane over" : "lane") +
                (group.length ? "" : " empty")
              }
              key={stage}
              onDragOver={(e) => {
                e.preventDefault();
                hover(stage);
              }}
              onDragLeave={() => hover("")}
              onDrop={(e) => {
                e.preventDefault();
                hover("");
                const slug = e.dataTransfer.getData("text/plain");
                if (items.some((p) => p.slug === slug))
                  send({ action: "stage", slug, stage });
              }}
            >
              <div className="row">
                <i
                  style={{
                    background: [
                      "#939aa6",
                      "#8882c7",
                      "#ca8629",
                      "#5185c7",
                      "#e57852",
                      "#348467",
                    ][i],
                  }}
                />
                <strong>{stage}</strong>
                <b>{group.length}</b>
              </div>
              {group.map((p) => (
                <div
                  className="ticket"
                  key={p.slug}
                  draggable
                  onDragStart={(e) =>
                    e.dataTransfer.setData("text/plain", p.slug)
                  }
                  onDragEnd={() => hover("")}
                >
                  <a href={"#" + p.slug}>
                    {p.media[0] && (
                      <img
                        draggable={false}
                        alt=""
                        src={"/poster/" + p.media[0].key}
                      />
                    )}
                    {p.title}
                  </a>
                  <small>
                    {s.channels.find((c) => c.id === p.channel)?.name}
                  </small>
                  <small>{timing(p.work)}</small>
                  {p.timingMismatch && (
                    <small className="warning">Check narration</small>
                  )}
                  <Stage {...{ s, p, send }} />
                </div>
              ))}
              {!group.length && <div className="drop">No productions</div>}
            </section>
          );
        })}
      </div>
    </>
  );
}
export function RecordPanel({ s, p, send }: Props & { p: Production }) {
  const [saved, set] = useState(false);
  const w = p.work,
    jobs = s.jobs.filter((j) => j.slug === p.slug && j.finished && j.started);
  return (
    <>
      <div className="row spread">
        <h3>Production time</h3>
        <div className="row">
          <label>
            Channel{" "}
            <select
              aria-label="Production channel"
              value={p.channel}
              onChange={(e) =>
                send({
                  action: "move",
                  slug: p.slug,
                  channel: Number(e.target.value),
                })
              }
            >
              {s.channels.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Stage <Stage {...{ s, p, send }} />
          </label>
        </div>
      </div>
      <div className="metrics">
        <div>
          <small>
            {w.started
              ? w.finished
                ? "Created to Done"
                : "Elapsed since creation"
              : "Estimated file span"}
          </small>
          <strong>
            {w.started
              ? duration((w.finished || now()) - w.started)
              : w.span
                ? duration(w.span)
                : "Unknown"}
          </strong>
        </div>
        <div>
          <small>Hands-on work</small>
          <strong>
            {w.minutes != null ? duration(w.minutes * 60) : "Unlogged"}
          </strong>
        </div>
        <div>
          <small>Timed render jobs · {jobs.length}</small>
          <strong>
            {jobs.length
              ? duration(
                  jobs.reduce((sum, j) => sum + j.finished! - j.started!, 0),
                )
              : "Unrecorded"}
          </strong>
        </div>
      </div>
      <p>
        {w.started
          ? "Elapsed time includes breaks. The render total includes timed previews and retries."
          : "Imported story. File span uses FACTS.md creation and the primary MP4 modification time. Copies, edits and breaks can change this estimate."}
      </p>
      <form
        className="box"
        onChange={() => set(false)}
        onSubmit={(e) => {
          e.preventDefault();
          const v = new FormData(e.currentTarget);
          send(
            {
              action: "record",
              slug: p.slug,
              minutes:
                v.get("minutes") === "" ? null : Number(v.get("minutes")),
              credits: Object.fromEntries(s.fields.map((f) => [f, v.get(f)])),
            },
            () => set(true),
          );
        }}
      >
        <div className="row spread">
          <h3>How it was made</h3>
          <a href="#Tools">Tools & subscriptions</a>
        </div>
        <p>
          Project files provide the starting credits. Add the people, models or
          tools you used. Leave uncertain entries blank.
        </p>
        <datalist id="toolNames">
          {s.tools.map((t) => (
            <option key={t.id} value={t.name} />
          ))}
        </datalist>
        <div className="pair">
          {s.fields.map((f) => (
            <label key={f}>
              {f}
              <input
                name={f}
                list="toolNames"
                maxLength={300}
                defaultValue={w.credits[f]}
                placeholder="Unrecorded"
              />
            </label>
          ))}
        </div>
        <label>
          Total hands-on minutes
          <input
            name="minutes"
            type="number"
            min="0"
            defaultValue={w.minutes ?? ""}
            placeholder="Include research, writing and review"
          />
        </label>
        <button className="primary">
          {saved ? "Saved" : "Save production record"}
        </button>
      </form>
      <Selections {...{ s, p, send }} />
    </>
  );
}
export function Selections({ p, s, send }: Props & { p: Production }) {
  const selected = s.tracks.filter((t) =>
    s.selections.some((sel) => sel.slug === p.slug && sel.key === t.key),
  );
  return (
    <section className="box">
      <div className="row spread">
        <h3>Audio shortlist · {selected.length}</h3>
        <a href={"#Audio/" + p.slug}>Choose audio</a>
      </div>
      <p>
        Selections are for the sound editor. Rendering uses the existing mix.
      </p>
      {selected.map((t) => (
        <div className="track" key={t.key}>
          <div>
            <strong>{t.name}</strong>
            <small>
              {t.source} · {t.kind}
            </small>
            <small>{t.credit}</small>
          </div>
          <audio controls preload="none" src={"/media/" + t.key} />
          <button
            onClick={() =>
              send({
                action: "selectTrack",
                key: t.key,
                slug: p.slug,
                selected: false,
              })
            }
          >
            Remove
          </button>
        </div>
      ))}
    </section>
  );
}
export function AudioPanel({ s, send, initial }: Props & { initial: string }) {
  const [slug, choose] = useState(initial || s.productions[0]?.slug || ""),
    [q, search] = useState(""),
    [kind, filter] = useState("All"),
    [message, report] = useState(""),
    [busy, setBusy] = useState(false);
  const selected = s.selections
    .filter((a) => a.slug === slug)
    .map((a) => a.key);
  const tracks = s.tracks.filter(
    (t) =>
      (kind === "All" ||
        t.kind === kind ||
        kind === t.source ||
        (kind === "Selected" && selected.includes(t.key))) &&
      [t.name, t.source, t.credit]
        .join(" ")
        .toLowerCase()
        .includes(q.toLowerCase()),
  );
  async function upload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      { file, ...meta } = Object.fromEntries(new FormData(form));
    setBusy(true);
    report("");
    try {
      const r = await fetch("/import", {
        method: "POST",
        headers: {
          "Content-Type": "audio/mpeg",
          "X-Track": encodeURIComponent(JSON.stringify(meta)),
        },
        body: file,
      });
      if (!r.ok) throw Error(await r.text());
      await send(null);
      form.reset();
      filter("All");
      search("");
      report("Imported " + meta.name);
    } catch (err) {
      report(String(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="row spread">
        <p>Audition tracks and save a shortlist for the sound mix.</p>
        <a
          href="https://www.youtube.com/audiolibrary"
          target="_blank"
          rel="noreferrer"
        >
          Open YouTube Audio Library ↗
        </a>
      </div>
      <details className="box">
        <summary>Import a track · MP3</summary>
        <p>
          Download from YouTube Studio or use a local MP3 you have rights to.
          Copy any required credit from the track’s license.
        </p>
        <form onSubmit={upload}>
          <div className="pair">
            <label>
              Recording
              <input
                type="file"
                accept=".mp3,audio/mpeg"
                name="file"
                required
              />
            </label>
            <label>
              Title and artist
              <input required name="name" maxLength={120} />
            </label>
            <label>
              Source
              <select name="source">
                <option>YouTube Audio Library</option>
                <option>Local</option>
              </select>
            </label>
            <label>
              Type
              <select name="kind">
                <option>Music</option>
                <option>Effect</option>
              </select>
            </label>
          </div>
          <label>
            Attribution and license
            <textarea
              name="credit"
              maxLength={1200}
              placeholder="Paste the exact credit or record that attribution is not required."
            />
          </label>
          <button className="primary" disabled={busy}>
            {busy ? "Checking recording…" : "Import MP3"}
          </button>
          <p role="status">{message}</p>
        </form>
      </details>
      <div className="row">
        <input
          type="search"
          placeholder="Search audio…"
          aria-label="Search audio"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        <select
          value={kind}
          aria-label="Audio filter"
          onChange={(e) => filter(e.target.value)}
        >
          {["All", "Music", "Effect", "YouTube Audio Library", "Selected"].map(
            (v) => (
              <option key={v}>{v}</option>
            ),
          )}
        </select>
        <select
          aria-label="Choose production"
          value={slug}
          onChange={(e) => choose(e.target.value)}
        >
          {s.productions.map((p) => (
            <option key={p.slug} value={p.slug}>
              {p.title}
            </option>
          ))}
        </select>
        {slug && (
          <a href={"#" + slug}>{selected.length} selected · Open production</a>
        )}
      </div>
      <p>
        {tracks.length} tracks · Shortlisting keeps finished audio unchanged.
      </p>
      {tracks.map((t) => (
        <div key={t.key} className="track">
          <div>
            <strong>{t.name}</strong>
            <small>
              {t.source} · {t.kind}
            </small>
            {t.credit && <small>{t.credit}</small>}
          </div>
          <audio
            controls
            preload="none"
            aria-label={t.name}
            src={"/media/" + t.key}
            onPlay={(e) =>
              document.querySelectorAll("audio").forEach((a) => {
                if (a !== e.target) a.pause();
              })
            }
          />
          <button
            disabled={!slug}
            aria-label={"Select " + t.name}
            aria-pressed={selected.includes(t.key)}
            onClick={() =>
              send({
                action: "selectTrack",
                key: t.key,
                slug,
                selected: !selected.includes(t.key),
              })
            }
          >
            {selected.includes(t.key) ? "✓ Selected" : "+ Select"}
          </button>
        </div>
      ))}
      {!tracks.length && (
        <p>
          No matching audio. Import a downloaded track or change the filter.
        </p>
      )}
    </>
  );
}
const usd = (value: number) =>
  value.toLocaleString("en-US", { style: "currency", currency: "USD" });
export function Tools({ s, send }: Props) {
  const [edit, select] = useState<Tool | null>(null),
    [q, search] = useState(""),
    [kind, filter] = useState("");
  const paid = s.tools.filter((t) => t.kind === "Subscription"),
    known = paid.filter((t) => t.price != null);
  const total = known.reduce(
    (n, t) => n + t.price! / (t.cycle === "Annual" ? 12 : 1),
    0,
  );
  const rows = s.tools.filter(
    (t) =>
      (!kind || kind === t.kind) &&
      (t.name + " " + t.role).toLowerCase().includes(q.toLowerCase()),
  );
  return (
    <>
      <div className="row spread">
        <p>
          Subscriptions and technology · Based on project records. Billing
          details are entered manually.
        </p>
        <button
          className="primary"
          onClick={() =>
            select({
              id: 0,
              name: "",
              role: "",
              kind: "Subscription",
              price: null,
              cycle: "Monthly",
              renewal: "",
            })
          }
        >
          + Add tool
        </button>
      </div>
      <div className="metrics">
        <div>
          <small>Recorded monthly cost</small>
          <strong>{known.length ? usd(total) : "No prices yet"}</strong>
        </div>
        <div>
          <small>Subscriptions</small>
          <strong>{paid.length}</strong>
        </div>
        <div>
          <small>Missing prices</small>
          <strong>{paid.length - known.length}</strong>
        </div>
      </div>
      {edit && (
        <form
          className="box"
          key={edit.id}
          onSubmit={(e) => {
            e.preventDefault();
            const b = Object.fromEntries(new FormData(e.currentTarget));
            send(
              {
                ...b,
                id: edit.id,
                price: b.price === "" ? null : Number(b.price),
                action: "tool",
              },
              () => select(null),
            );
          }}
        >
          <h3>{edit.id ? "Edit tool" : "Add tool"}</h3>
          <div className="pair">
            <label>
              Tool name
              <input required name="name" defaultValue={edit.name} />
            </label>
            <label>
              Used for
              <input required name="role" defaultValue={edit.role} />
            </label>
            <label>
              Category
              <select name="kind" defaultValue={edit.kind}>
                {s.types.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              Price in USD
              <input
                type="number"
                name="price"
                min="0"
                step="0.01"
                defaultValue={edit.price ?? ""}
              />
            </label>
            <label>
              Cycle
              <select name="cycle" defaultValue={edit.cycle}>
                <option>Monthly</option>
                <option>Annual</option>
              </select>
            </label>
            <label>
              Next renewal
              <input type="date" name="renewal" defaultValue={edit.renewal} />
            </label>
          </div>
          <div className="row">
            <button className="primary">Save tool</button>
            <button type="button" onClick={() => select(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      <div className="row">
        <input
          type="search"
          aria-label="Search tools"
          placeholder="Search tools…"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label="Tool category"
          value={kind}
          onChange={(e) => filter(e.target.value)}
        >
          <option value="">All categories</option>
          {s.types.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </div>
      <p>
        Monthly total includes priced subscriptions only. Annual fees are
        divided by 12.
      </p>
      {rows.map((t) => (
        <div className="toolrow" key={t.id}>
          <div>
            <strong>{t.name}</strong>
            <small>{t.role}</small>
          </div>
          <span>{t.kind}</span>
          <div>
            {t.price == null
              ? "—"
              : usd(t.price) + " / " + t.cycle.toLowerCase()}
            <small>{t.renewal && "Renews " + t.renewal}</small>
          </div>
          <button
            aria-label={"Edit " + t.name}
            onClick={() => {
              select(t);
              window.scrollTo(0, 0);
            }}
          >
            Edit
          </button>
        </div>
      ))}
      {!rows.length && <p>No matching tools.</p>}
    </>
  );
}
