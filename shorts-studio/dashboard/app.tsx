import {
  Board,
  RecordPanel,
  AudioPanel,
  Selections,
  Tools,
  duration,
  type Workspace,
  type Work,
} from "./panels";
import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";

type Channel = { id: number; name: string };
type Idea = { id: number; title: string; channel: number; brief: string };
type Media = {
  mode?: string;
  key: string;
  label: string;
  audio: boolean;
  bytes: number;
};
export type Production = {
  work: Work;
  title: string;
  slug: string;
  channel: number;
  brief: string;
  idea: number;
  script: string;
  scriptKey: string;
  research: string;
  notes: string;
  storyboard: string;
  timingMismatch: boolean;
  composition: string;
  scenes: { frame: number; name: string }[];
  lines: { at: number; text: string; who: string }[];
  media: Media[];
};
type Job = {
  started?: number;
  finished?: number;
  id: number;
  slug: string;
  mode: string;
  status: string;
  progress: number;
  log: string;
  scene: string;
  created: string;
};
export type State = Workspace & {
  channels: Channel[];
  ideas: Idea[];
  productions: Production[];
  jobs: Job[];
  reviews: {
    id: number;
    version: string;
    decision: string;
    seconds: number;
    note: string;
    created: string;
  }[];
};
export type Send = (body: object | null, done?: () => void) => Promise<void>;

const paths = {
  Kanban: "M3 4h18v16H3zM9 4v16M15 4v16",
  Audio:
    "M9 17V5l12-2v12M9 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0M21 15a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  Tools: "M3 5h18v14H3zM3 10h18M7 15h3",
  Productions: "M3 4h18v16H3z M3 9h18M8 4l3 5m4-5 3 5M10 12v5l5-2.5z",
  Channels: "M3 4h7v7H3z M14 4h7v7h-7z M3 15h7v6H3z M14 15h7v6h-7z",
  "Idea bank": "M9 18c0-4-4-4-4-9a7 7 0 1 1 14 0c0 5-4 5-4 9zM10 21h4",
  "Render queue": "M3 7l9-5 9 5-9 5zM3 12l9 5 9-5M3 17l9 5 9-5",
  plus: "M5 12h14M12 5v14",
  back: "M20 12H4m7-7-7 7 7 7",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0zM15 15l6 6",
  play: "M7 4v16l13-8z",
  close: "M6 6l12 12M18 6 6 18",
  audio: "M3 9v6m4-9v12M12 2v20m5-16v12m4-9v6",
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  list: "M3 5h2m4 0h12M3 12h2m4 0h12M3 19h2m4 0h12",
  monitor: "M2 4h20v13H2zM12 17v4m-4 0h8",
  file: "M5 2h9l5 5v15H5zM14 2v6h5M9 12h6m-6 4h6",
};
function Icon({ name }: { name: string }) {
  return (
    <svg
      aria-hidden
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill={name === "play" ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name as keyof typeof paths]} />
    </svg>
  );
}
const active = (j: Job) => ["Queued", "Running"].includes(j.status);
const time = (s: number) =>
  Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
const decision = (s: State, key: string) =>
  s.reviews.find((r) => r.version === key && r.decision !== "Note")?.decision;
const status = (s: State, p: Production) =>
  s.jobs.find((j) => j.slug === p.slug && active(j))?.status ||
  (p.media.length
    ? p.media[0].audio
      ? "Voice review"
      : p.media[0].mode === "Preview"
        ? "Test review"
        : decision(s, p.media[0].key) || "In review"
    : p.script
      ? "Scripting"
      : "Planning");
function Badge({ value }: { value: string }) {
  return (
    <span className="badge" data-status={value}>
      {value}
    </span>
  );
}
function Options({ s }: { s: State }) {
  return (
    <>
      {s.channels.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </>
  );
}
function inline(text: string) {
  return text
    .replaceAll("**", "")
    .split(/(\[[^\]]+\]\(https?:\/\/[^)]+\)|https?:\/\/[^\s)\]]+)/g)
    .map((part, i) => {
      if (!(i % 2)) return part;
      const m = part.match(/^\[(.+)\]\((.+)\)$/);
      const href = m?.[2] || part.replace(/[.,;]+$/, "");
      try {
        const host = new URL(href).hostname.replace(/^www\./, "");
        return (
          <a key={i} href={href} title={href} target="_blank" rel="noreferrer">
            {m?.[1] || host} ↗
          </a>
        );
      } catch {
        return part;
      }
    });
}
function Markdown({ value }: { value: string }) {
  if (!value) return <p>This document hasn’t been prepared yet.</p>;
  const lines = value.split("\n"),
    out: React.ReactNode[] = [];
  const cells = (line: string) =>
    line
      .trim()
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((x) => x.trim());
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith("|") && /^\|[ :|-]+$/.test(lines[i + 1] || "")) {
      const heads = cells(line),
        rows: string[][] = [];
      i++;
      while (lines[i + 1]?.startsWith("|")) rows.push(cells(lines[++i]));
      out.push(
        <div className="tableScroll" key={i} tabIndex={0}>
          <table>
            <thead>
              <tr>
                {heads.map((h, j) => (
                  <th scope="col" key={j}>
                    {inline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, n) => (
                <tr key={n}>
                  {row.map((v, j) => (
                    <td key={j}>{inline(v)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
    } else if (line.startsWith("#"))
      out.push(<h3 key={i}>{inline(line.replace(/^#+\s*/, ""))}</h3>);
    else out.push(<div key={i}>{line ? inline(line) : <br />}</div>);
  }
  return <div className="doc">{out}</div>;
}

function mediaName(m: Media) {
  if (m.mode === "Preview") return "3-second test · " + m.label;
  if (m.mode === "Full") return "Full video · " + m.label;
  if (m.audio) return "Rough narration · " + m.label;
  return (m.label.startsWith("short_") ? "Short" : "Video") + " · " + m.label;
}

function RenderButton({
  p,
  s,
  send,
  mode,
  retry = false,
}: {
  p: Production;
  s: State;
  send: Send;
  mode: string;
  retry?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);
  const busy = s.jobs.some((j) => j.slug === p.slug && active(j));
  const short = mode === "Preview",
    label = short ? "3-second test" : "full video";
  const previous = p.media.find((m) =>
    short
      ? m.mode === "Preview"
      : !m.audio && m.mode !== "Preview" && !m.label.startsWith("short_"),
  );
  return (
    <>
      <button
        disabled={busy || pending || !p.composition}
        onClick={() => dialog.current?.showModal()}
      >
        {retry
          ? "Retry " + label
          : short
            ? "Create 3-second test"
            : "Create full video"}
        …
      </button>
      <dialog ref={dialog} aria-label={"Confirm " + label}>
        <h2>Render a new {label}?</h2>
        <strong>{p.title}</strong>
        <p>
          {short
            ? "Creates an MP4 of the first 3 seconds at half resolution. The job itself can take much longer than 3 seconds."
            : "Rebuilds the entire film from the current animation and soundtrack at native resolution. This can take a long time and use substantial disk space."}
        </p>
        {previous && (
          <p className="warning">
            Already available — {mediaName(previous)}. Cancel and use Watch to
            play saved files.
          </p>
        )}
        <p>
          This uses your computer’s processor, memory and disk. Closing the
          browser won’t stop it. Existing files are preserved. Nothing is
          published.
        </p>
        <div className="row spread">
          <button autoFocus onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button
            disabled={pending || busy}
            className="primary"
            onClick={async () => {
              if (pending || busy) return;
              setPending(true);
              dialog.current?.close();
              await send({
                action: "render",
                slug: p.slug,
                mode,
                confirmed: true,
              });
              setPending(false);
            }}
          >
            Start {short ? "test" : "full"} render
          </button>
        </div>
      </dialog>
    </>
  );
}
function Jobs({
  jobs,
  s,
  send,
  open,
}: {
  jobs: Job[];
  s: State;
  send: Send;
  open?: (slug: string) => void;
}) {
  return (
    <>
      {!jobs.length && (
        <p>
          No render jobs yet. To create a new video file, open Exports in a
          production with animation ready.
        </p>
      )}
      {jobs.map((j) => (
        <section className="box" key={j.id}>
          <div className="row">
            {open && (
              <button onClick={() => open(j.slug)}>
                {s.productions.find((p) => p.slug === j.slug)?.title}
              </button>
            )}
            <strong>
              {j.mode} #{j.id}
            </strong>
            <Badge value={j.status} />
            <small>
              {j.created} UTC{" "}
              {j.started && (j.finished || j.status === "Running")
                ? " · " +
                  duration(
                    (j.finished || Math.floor(Date.now() / 1000)) - j.started,
                  ) +
                  " render"
                : ""}
            </small>
            {j.status === "Failed" && (
              <RenderButton
                p={s.productions.find((p) => p.slug === j.slug)!}
                {...{ s, send }}
                mode={j.mode}
                retry
              />
            )}
          </div>
          <p>
            {j.progress}% of frames · {j.scene || j.status}
          </p>
          <progress value={j.progress} max={100} />
          <details open={j.status === "Failed"}>
            <summary>Execution log</summary>
            <pre>{j.log || "Waiting for renderer"}</pre>
          </details>
        </section>
      ))}
    </>
  );
}
function Detail({ s, p, send }: { s: State; p: Production; send: Send }) {
  const [tab, setTab] = useState(p.media.length ? "Preview" : "Research"),
    [version, setVersion] = useState(p.media[0]?.key || ""),
    [drafts, setDrafts] = useState<
      Record<string, { text: string; seconds: number }>
    >({}),
    [at, setAt] = useState(0);
  const player = useRef<HTMLMediaElement | null>(null);
  const jobs = s.jobs.filter((j) => j.slug === p.slug),
    running = jobs.find(active);
  const media = p.media.find((m) => m.key === version) || p.media[0],
    script = tab === "Script",
    key = script ? p.scriptKey : media?.key;
  const note = drafts[key]?.text || "";
  const stamp = note ? drafts[key].seconds : at;
  const setNote = (text: string) =>
    setDrafts((old) => ({ ...old, [key]: { text, seconds: stamp } }));
  const watch = media?.audio ? "Listen" : "Watch";
  const scope = script
    ? "script"
    : media?.audio
      ? "narration"
      : media?.mode === "Preview"
        ? "test clip"
        : "video";
  const primary = p.media.find(
    (m) => !m.audio && m.mode !== "Preview" && !m.label.startsWith("short_"),
  );

  const reviews = s.reviews.filter((r) => r.version === key);
  const review = (choice: string) => {
    if (
      choice === "Approved" &&
      !confirm(
        "Approve this " +
          scope +
          " for " +
          p.title +
          "?\n" +
          (script ? "Current script" : mediaName(media)) +
          "\nOnly this version will be marked approved. Nothing will be published.",
      )
    )
      return;
    send(
      {
        action: "review",
        slug: p.slug,
        version: key,
        seconds: script ? 0 : stamp,
        note,
        decision: choice,
      },
      () => {
        setNote("");
      },
    );
  };
  function seek(sec: number) {
    setTab("Preview");
    setAt(sec);
    if (player.current) player.current.currentTime = sec;
  }
  const props = {
    controls: true,
    src: "/media/" + media?.key,
    ref: (el: HTMLMediaElement | null) => {
      player.current = el;
    },
    onTimeUpdate: (e: React.SyntheticEvent<HTMLMediaElement>) =>
      setAt(e.currentTarget.currentTime),
    onLoadedMetadata: (e: React.SyntheticEvent<HTMLMediaElement>) => {
      if (at < e.currentTarget.duration) e.currentTarget.currentTime = at;
    },
  };
  return (
    <>
      <div className="row spread">
        <h1>{p.title}</h1>
        <span className="channel">
          {s.channels.find((c) => c.id === p.channel)?.name} · {p.work.stage}
        </span>
      </div>
      {!p.composition && !p.media.length && (
        <p>
          Watch and export controls will appear when media and animation are
          ready.
        </p>
      )}
      {p.timingMismatch && (
        <p className="warning" role="status">
          The recorded narration may belong to an older script. Compare it with
          the Script tab before approval.
        </p>
      )}
      {p.brief && (
        <p>
          <strong>Brief</strong> · {p.brief}
        </p>
      )}
      {running && (
        <button onClick={() => setTab("Exports")}>
          {running.status} · {running.progress}% {running.scene}
        </button>
      )}
      <div className="tabs detailTabs">
        {[
          "Preview",
          "Research",
          "Script",
          "Storyboard",
          "Exports",
          "Handoff",
          "Production record",
        ]
          .filter((t) =>
            t === "Preview"
              ? p.media.length > 0
              : t === "Exports"
                ? !!p.composition || jobs.length > 0
                : t === "Storyboard"
                  ? !!(p.storyboard || p.scenes.length || p.lines.length)
                  : true,
          )
          .map((t) => (
            <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
              {t === "Preview" ? watch : t}
            </button>
          ))}
      </div>
      {tab === "Exports" && (
        <>
          <section className="box">
            <h3>Create a new video file</h3>
            {p.composition ? (
              <>
                <p>
                  Use this after changing the animation or soundtrack. The test
                  builds just the opening at half resolution. The full render
                  rebuilds the entire video. Both use your computer and require
                  confirmation.
                </p>
                {p.media.length > 0 && (
                  <p>
                    To play or download an existing file, go to{" "}
                    <button onClick={() => setTab("Preview")}>{watch}</button>.
                  </p>
                )}
                <div className="row">
                  <RenderButton {...{ p, s, send }} mode="Preview" />
                  <RenderButton {...{ p, s, send }} mode="Full" />
                </div>
              </>
            ) : (
              <p>
                Animation setup is still needed before you can create a video.
              </p>
            )}
          </section>
          <h3>Render history</h3>
          <Jobs {...{ jobs, s, send }} />
        </>
      )}
      {tab === "Production record" && <RecordPanel {...{ s, p, send }} />}
      {tab === "Handoff" && (
        <>
          <p>
            Research, writing, voice direction, artwork and composition
            registration are interactive. Review the script and rough voice
            track before animation. Renders and stream checks run locally.
          </p>
          <p>
            Story folder · stories/{p.slug}{" "}
            {p.composition && " · Remotion / " + p.composition}
          </p>
          <Selections {...{ p, s, send }} />
          {p.notes && <Markdown value={p.notes} />}
        </>
      )}
      {tab === "Research" &&
        (p.research ? (
          <Markdown value={p.research} />
        ) : (
          <section className="box">
            <h3>Research hasn’t started yet</h3>
            <p>
              Creating a production saves the idea and brief. It doesn’t start
              research or generate a video.
            </p>
            <p>
              Ask Codex or Claude Code to research “{p.title}” and save the
              claims and sources in <code>stories/{p.slug}/FACTS.md</code>.
              They’ll appear here for review.
            </p>
          </section>
        ))}
      {tab === "Storyboard" && (
        <>
          {p.scenes.length > 0 && (
            <>
              <h3>Composition scenes</h3>
              <p>
                Times refer to the full composition. Select a scene to seek in
                the primary export.
              </p>
              <div className="scenes">
                {p.scenes.map(({ name, frame }, i) => (
                  <button
                    key={i}
                    disabled={!primary}
                    onClick={() => {
                      setVersion(primary!.key);
                      seek(frame / 30);
                    }}
                  >
                    {time(frame / 30)} · {name}
                  </button>
                ))}
              </div>
            </>
          )}
          {p.storyboard && <Markdown value={p.storyboard} />}
          {p.lines.length > 0 && (
            <>
              <h3>Timed narration</h3>
              {p.lines.map((l, i) => (
                <p key={i}>
                  <strong>
                    {time(l.at)} {l.who}
                  </strong>{" "}
                  · {l.text}
                </p>
              ))}
            </>
          )}
          {!p.lines.length && !p.scenes.length && !p.storyboard && (
            <Markdown value="" />
          )}
        </>
      )}
      {(tab === "Preview" || script) && (
        <div className="review">
          <div>
            {script ? (
              p.script ? (
                <Markdown value={p.script} />
              ) : (
                <p>
                  No script yet. After checking the research, ask Codex or
                  Claude Code to draft the script for review.
                </p>
              )
            ) : media ? (
              <>
                <div className="fileChoice">
                  <label>
                    Saved file
                    <select
                      aria-label="Media version"
                      value={media.key}
                      onChange={(e) => {
                        setAt(0);
                        setVersion(e.target.value);
                      }}
                    >
                      {p.media.map((m) => (
                        <option key={m.key} value={m.key}>
                          {mediaName(m)} · {(m.bytes / 1e6).toFixed(1)} MB
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <small className="playhint">
                  Playing or downloading this file won’t start a render.
                </small>
                {media.audio ? (
                  <audio key={media.key} {...props} />
                ) : (
                  <video
                    key={media.key}
                    {...props}
                    poster={"/poster/" + media.key}
                  />
                )}
                <a
                  download={
                    media.label + (media.label.includes("#") ? ".mp4" : "")
                  }
                  href={"/media/" + media.key}
                >
                  Download selected version
                </a>
              </>
            ) : (
              <p>
                No export yet.{" "}
                {p.composition
                  ? "Open Exports to create a video file."
                  : "Review the research and script while the animation is being prepared."}
              </p>
            )}
          </div>
          {key && (
            <section className="box">
              <div className="row spread">
                <h3>
                  {script
                    ? "Script"
                    : media.audio
                      ? "Narration"
                      : media.mode === "Preview"
                        ? "Test clip"
                        : "Video"}{" "}
                  review
                </h3>
                <Badge value={decision(s, key) || "In review"} />
              </div>
              <small>
                {script ? "Feedback applies to this script." : mediaName(media)}
              </small>
              <textarea
                aria-label="Feedback"
                maxLength={4000}
                placeholder={
                  script
                    ? "What should change?"
                    : "What do you notice at " + time(at) + "?"
                }
                value={note}
                onFocus={() => player.current?.pause()}
                onChange={(e) => setNote(e.target.value)}
              />
              <div className="row">
                <button
                  className="primary"
                  disabled={!note.trim()}
                  onClick={() => review("Note")}
                >
                  Add note {!script && "at " + time(stamp)}
                </button>
                <button
                  disabled={!note.trim()}
                  onClick={() => review("Changes requested")}
                >
                  Request changes
                </button>
              </div>
              <small>
                Type feedback above to send a note or request changes.
              </small>
              <div className="approve">
                <button
                  disabled={decision(s, key) === "Approved"}
                  onClick={() => review("Approved")}
                >
                  Approve {scope}
                </button>
                <small>
                  Applies only to this version. Nothing is published.
                </small>
              </div>
              {reviews.map((r) => (
                <div className="comment" key={r.id}>
                  {!script && (
                    <button onClick={() => seek(r.seconds)}>
                      {time(r.seconds)}
                    </button>
                  )}{" "}
                  {r.decision !== "Note" && <strong>{r.decision} </strong>}
                  {r.note}
                  <small>{r.created} UTC</small>
                </div>
              ))}
            </section>
          )}
        </div>
      )}
    </>
  );
}
function Cover({ m }: { m?: Media }) {
  const [length, setLength] = useState(0);
  return (
    <div className={"cover " + (m?.audio ? "sound" : "")}>
      {m ? <img alt="" src={"/poster/" + m.key} /> : <Icon name="file" />}
      {m && (
        <>
          <audio
            preload="metadata"
            src={"/media/" + m.key}
            onLoadedMetadata={(e) => setLength(e.currentTarget.duration)}
          />
          <span>
            {m.audio ? "Rough audio" : <Icon name="play" />}{" "}
            {length ? time(length) : ""}
          </span>
        </>
      )}
    </div>
  );
}
function App() {
  const [s, set] = useState<State>(),
    [error, fail] = useState(""),
    [route, go] = useState(location.hash.slice(1)),
    [query, search] = useState(""),
    [channel, filter] = useState(0),
    [list, toggle] = useState(false),
    [stage, select] = useState("All");
  const [origin, back] = useState("Productions");
  const [modal, show] = useState(""),
    [id, choose] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const seq = useRef(0);
  const isRendering = s?.jobs.some(active);
  useEffect(() => {
    const timer = setInterval(
      () => {
        if (!document.hidden) send(null);
      },
      isRendering ? 2000 : 15000,
    );
    return () => clearInterval(timer);
  }, [isRendering]);
  const send: Send = async (body, done) => {
    try {
      const n = ++seq.current;
      const r = await fetch(
        "/api",
        body
          ? {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            }
          : {},
      );
      if (!r.ok) throw Error(await r.text());
      const value = await r.json();
      if (n === seq.current) {
        set(value);
      }
      if (body) fail("");
      done?.();
    } catch (e) {
      fail(String(e));
    }
  };
  useEffect(() => {
    const load = (event?: HashChangeEvent) => {
      if (event) {
        const from = decodeURIComponent(new URL(event.oldURL).hash.slice(1));
        back(
          ["Kanban", "Render queue", "Audio"].includes(from)
            ? from
            : "Productions",
        );
      }
      go(decodeURIComponent(location.hash.slice(1)));
      window.scrollTo(0, 0);
    };
    load();
    window.addEventListener("hashchange", load);
    send(null);
    const refresh = () => {
      if (!document.hidden) send(null);
    };
    document.addEventListener("visibilitychange", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("hashchange", load);
    };
  }, []);
  useEffect(() => {
    if (modal) dialog.current?.showModal();
  }, [modal]);
  if (!s) return <p>{error || "Opening studio…"}</p>;
  const names = [
    "Productions",
    "Kanban",
    "Idea bank",
    "Channels",
    "Render queue",
    "Audio",
    "Tools",
  ];
  const p = s.productions.find((p) => p.slug === route),
    page = route.startsWith("Audio/")
      ? "Audio"
      : names.includes(route)
        ? route
        : names[0];
  const nav = (v: string) => {
    location.hash = v;
  };
  const ideas = s.ideas.filter(
      (i) => !s.productions.some((p) => p.idea === i.id),
    ),
    idea = ideas.find((i) => i.id === id);
  const name = (id: number) => s.channels.find((c) => c.id === id)?.name;
  const launch = (m: string, i = 0) => {
    fail("");
    choose(i);
    show(m);
  };
  const save = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(e.currentTarget));
    send(
      {
        ...b,
        id,
        channel: Number(b.channel || 1),
        action:
          modal === "New idea"
            ? "idea"
            : idea && modal === "Create production"
              ? "produce"
              : "channel",
      },
      () => {
        show("");
        if (modal === "Create production") nav(String(b.slug));
        if (modal === "New idea") nav("Idea bank");
      },
    );
  };
  const base = s.productions
    .filter(
      (p) =>
        (!channel || p.channel === channel) &&
        p.title.toLowerCase().includes(query.toLowerCase()),
    )
    .sort((a, b) => Number(!!a.media[0]?.audio) - Number(!!b.media[0]?.audio));
  const match = (p: Production, t: string) =>
    t === "All" ||
    (t === "Approved"
      ? status(s, p) === "Approved"
      : t === "In review"
        ? status(s, p).includes("review")
        : !["Approved", "In review", "Voice review"].includes(status(s, p)));
  const visible = base.filter((p) => match(p, stage));
  const alert = error && (
    <button className="error" onClick={() => fail("")}>
      {error} ×
    </button>
  );
  return (
    <>
      <aside>
        <div className="brand">
          <i />
          Clips
        </div>
        <small>WORKSPACE</small>
        <nav>
          {names.map((n) => (
            <button
              key={n}
              title={
                n === "Tools"
                  ? "Tools & subscriptions"
                  : n === "Audio"
                    ? "Audio library"
                    : n
              }
              aria-label={
                n === "Audio"
                  ? "Audio library"
                  : n === "Tools"
                    ? "Tools & plans"
                    : n
              }
              aria-pressed={page === n}
              onClick={() => nav(n)}
            >
              <Icon name={n} />
              <span>
                {n === "Tools"
                  ? "Tools & plans"
                  : n === "Audio"
                    ? "Audio library"
                    : n}
              </span>
              {n === "Render queue" && s.jobs.some(active) && (
                <b>{s.jobs.filter(active).length}</b>
              )}
            </button>
          ))}
        </nav>
        <div className="foot">
          <Icon name="monitor" /> Local studio
        </div>
      </aside>
      <main>
        <header>
          Workspace <span>/</span> <strong>{page}</strong>
          {p && (
            <>
              <span>/</span>
              {p.title}
            </>
          )}
        </header>
        <article>
          {!modal && alert}
          {p ? (
            <>
              <button className="back" onClick={() => nav(origin)}>
                <Icon name="back" />
                {origin === "Productions"
                  ? "All productions"
                  : "Back to " + origin}
              </button>
              <Detail key={p.slug} {...{ p, s, send }} />
            </>
          ) : (
            <>
              <div className="row spread">
                <h1>
                  {page === "Tools"
                    ? "Tools & subscriptions"
                    : page === "Audio"
                      ? "Audio library"
                      : page}
                </h1>
                {!["Render queue", "Audio", "Tools"].includes(page) && (
                  <button
                    className="primary"
                    onClick={() =>
                      launch(page === "Channels" ? "New channel" : "New idea")
                    }
                  >
                    <Icon name="plus" />
                    {page === "Channels" ? "New channel" : "New idea"}
                  </button>
                )}
              </div>
              {page === "Tools" && <Tools {...{ s, send }} />}
              {page === "Audio" && (
                <AudioPanel
                  key={route}
                  {...{ s, send }}
                  initial={route.split("/")[1]}
                />
              )}
              {(page === "Productions" || page === "Kanban") && (
                <>
                  {page === "Productions" && (
                    <div className="tabs">
                      {["All", "In progress", "In review", "Approved"].map(
                        (t) => (
                          <button
                            key={t}
                            aria-pressed={stage === t}
                            onClick={() => select(t)}
                          >
                            {t} <b>{base.filter((p) => match(p, t)).length}</b>
                          </button>
                        ),
                      )}
                    </div>
                  )}
                  <div className="row tools">
                    <label className="search">
                      <Icon name="search" />
                      <input
                        type="search"
                        aria-label="Search productions"
                        placeholder="Search productions…"
                        value={query}
                        onChange={(e) => search(e.target.value)}
                      />
                    </label>
                    <select
                      aria-label="Filter channel"
                      value={channel}
                      onChange={(e) => filter(+e.target.value)}
                    >
                      <option value="0">All channels</option>
                      <Options s={s} />
                    </select>
                    {page === "Productions" && (
                      <div className="switch">
                        {["grid", "list"].map((v, i) => (
                          <button
                            key={v}
                            aria-label={v + " view"}
                            aria-pressed={list === !!i}
                            onClick={() => toggle(!!i)}
                          >
                            <Icon name={v} />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  {page === "Kanban" ? (
                    <Board items={base} {...{ s, send }} />
                  ) : (
                    <>
                      <div className={list ? "list" : "cards"}>
                        {visible.map((p) => (
                          <button
                            className="card"
                            key={p.slug}
                            onClick={() => nav(p.slug)}
                          >
                            <Cover key={p.media[0]?.key} m={p.media[0]} />
                            <div className="info">
                              <strong>{p.title}</strong>
                              <small>
                                {name(p.channel)} · {p.media.length}{" "}
                                {p.media.length === 1 ? "file" : "files"}
                              </small>
                            </div>
                            <Badge value={status(s, p)} />
                          </button>
                        ))}
                      </div>
                      {!visible.length && (
                        <p>
                          {channel && !query && stage === "All"
                            ? "No productions in " +
                              name(channel) +
                              " yet. Add an idea, then create a production from the Idea bank."
                            : "No matching productions."}{" "}
                          <button
                            onClick={() => {
                              filter(0);
                              search("");
                              select("All");
                            }}
                          >
                            Show all productions
                          </button>
                        </p>
                      )}
                    </>
                  )}
                </>
              )}
              {page === "Idea bank" && (
                <>
                  <p>Develop a pitch, then turn it into a production.</p>
                  {!ideas.length && (
                    <p>No open ideas. Add a new idea to get started.</p>
                  )}
                  {ideas.map((i) => (
                    <section className="box row spread" key={i.id}>
                      <div>
                        <small>{name(i.channel)}</small>
                        <h3>{i.title}</h3>
                        {i.brief}
                      </div>
                      <button onClick={() => launch("Create production", i.id)}>
                        Create production
                      </button>
                    </section>
                  ))}
                </>
              )}
              {page === "Channels" &&
                s.channels.map((c) => (
                  <section key={c.id} className="row spread box">
                    <div>
                      <h3>{c.name}</h3>
                      <small>
                        {s.productions.filter((p) => p.channel === c.id).length}{" "}
                        productions ·{" "}
                        {ideas.filter((i) => i.channel === c.id).length} open
                        ideas
                      </small>
                    </div>
                    <div className="row">
                      <button onClick={() => launch("Rename channel", c.id)}>
                        Rename
                      </button>
                      <button
                        onClick={() => {
                          search("");
                          select("All");
                          filter(c.id);
                          nav("Productions");
                        }}
                      >
                        Browse
                      </button>
                    </div>
                  </section>
                ))}
              {page === "Render queue" && (
                <Jobs jobs={s.jobs} s={s} send={send} open={nav} />
              )}
            </>
          )}
        </article>
      </main>
      {modal && (
        <dialog ref={dialog} onCancel={() => show("")}>
          <form onSubmit={save}>
            <div className="row spread">
              <h2>{modal}</h2>
              <button type="button" aria-label="Close" onClick={() => show("")}>
                <Icon name="close" />
              </button>
            </div>
            {alert}
            {modal === "New idea" ? (
              <>
                <label>
                  Title
                  <input name="title" required maxLength={140} />
                </label>
                <label>
                  Channel
                  <select name="channel" defaultValue={channel || 1}>
                    <Options s={s} />
                  </select>
                </label>
                <label>
                  Brief
                  <textarea name="brief" maxLength={4000} />
                </label>
              </>
            ) : modal === "Create production" ? (
              <>
                <h3>{idea?.title}</h3>
                <label>
                  Story folder name · lowercase with hyphens
                  <input
                    name="slug"
                    required
                    maxLength={70}
                    defaultValue={idea?.title
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, "-")
                      .replace(/^-|-$/g, "")
                      .replace(/^(?=\d)/, "story-")
                      .slice(0, 70)
                      .replace(/-$/, "")}
                  />
                </label>
                <p>
                  Creates a planning record only. No video is generated and no
                  files are changed.
                </p>
              </>
            ) : (
              <label>
                Channel name
                <input
                  required
                  name="name"
                  maxLength={60}
                  defaultValue={name(id)}
                />
              </label>
            )}
            <button className="primary">
              {modal === "New idea"
                ? "Save idea"
                : modal === "Create production"
                  ? modal
                  : "Save channel"}
            </button>
          </form>
        </dialog>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
