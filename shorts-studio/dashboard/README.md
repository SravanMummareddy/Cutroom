# Production dashboard

From the active repository root, run `node shorts-studio/dashboard/server.mjs` with Node 24, FFmpeg and FFprobe on PATH. Open http://127.0.0.1:4317. Use the numeric address because the server checks the Host header. A fresh checkout needs the root README setup, the local studio dependencies and a copy of the actual story media. Skip npm ci on a working installation. The studio lockfile currently provides esbuild through Remotion.

Use Ctrl+C in the foreground terminal to stop after jobs finish. The server can run independently of the browser or coding session. For a background launch on macOS or Linux, from the root run

```sh
mkdir -p shorts-studio/dashboard/.local
nohup node shorts-studio/dashboard/server.mjs >> shorts-studio/dashboard/.local/server.log 2>&1 </dev/null &
echo $!
```

Keep the PID to stop that instance with kill. Do not start a second server against the same data. PORT changes the port. CLIPS_DATA selects a separate absolute data directory. No service keys are required. Use only on a trusted local machine.

## Workflow

1. Browse imported productions or create a channel. Existing imports use the first channel (renamed Test Channel here). Reassign them in Production record.
2. Select New idea, enter a brief, then Create production in Idea bank. Use a unique lowercase slug starting with a letter. The record is stored in SQLite. No source files change.
3. Give Codex or Claude the slug and brief. Follow the project skill for a fresh story, checking for existing folders first. For an already prepared production like One Letter, open its details directly. Script, research, storyboard and handoff pages read local files. Record decisions on the script and each media version separately. Humans enforce the gates. Approval never publishes anything.
4. Use Watch or Listen to review saved media. To rebuild after source changes, go to Exports and confirm a 3-second test (frames 0–89, half size) or full video (native resolution). Both consume local resources. Three seconds describes the output length. All renders including retries require confirmation (confirmed=true on POST /api). The Exports tab shows frame progress, available scene names and recent log text. Failed jobs can be retried. Close the browser freely, keep the server running. A restart fails interrupted work and continues waiting jobs. Check for orphaned Remotion processes before retrying after a crash.
5. Open Watch or Listen, choose a version, play, pause and add a note. Select a note time to seek. Storyboard seeks and default playback prioritize the newest full dashboard export, then existing full films, ahead of test clips. Review decisions apply to the selected file. Request changes saves the accompanying text. Drafts last while this detail view stays open.

Back up the entire ignored dashboard/.local folder with the service stopped, plus stories/, finished/, studio source and public assets. The SQLite file holds ideas, channels, reviews and queue history. Numbered MP4s are never promoted to finished/ automatically. Do not move media casually because version keys use path, size and modification time. Refresh after a server restart to pick up changed scene modules. Restart to rebuild UI edits.

## Checks from shorts-studio

```sh
npm run typecheck
node_modules/.bin/tsc -p dashboard
node --test dashboard/check.test.mjs
```

The test server uses a temporary database and never renders. For an end-to-end check start the server with a fresh temporary CLIPS_DATA, create a channel and production, render a One Letter preview, close and reopen the page, watch the result, add feedback and verify its timestamp after reload. Inspect the numbered MP4 with ffprobe. Do not save test approvals in the live database.

## Planning, credits and audio

- Kanban is a separate workflow view. Change a stage by dragging or using its menu. Done is a scheduling decision and never approves a version. Unassigned stages follow available story files. For new idea conversions, the clock runs from production creation to Done, including breaks. Reopening resets the end time.
- Open Production record beside Handoff for elapsed time, manual work minutes and per-stage tool credits. Existing research-to-export spans depend on local timestamps and can be misleading after copies. Render timing starts when a queued job runs and includes setup, encoding and verification. Prior runtimes are unknown. Interrupted jobs without a reliable end time are excluded.
- Audio library plays studio effects and stems. [YouTube Studio](https://www.youtube.com/audiolibrary) hosts the official catalog. Download there and import the MP3 (up to 40 MB) with its exact license credit. Select a production and shortlist any tracks. Handoff and Production record show the same choices. Sound editing and attribution at publication remain human-reviewed steps.
- Tools & plans tracks technology, paid subscriptions, renewals and prices in USD. The initial categories come from project records. Enter actual prices yourself. Monthly equivalent excludes unknown fees and planned tools. No billing service is connected.

## Public branch

This branch contains the local dashboard source. Your private workspace, SQLite records, finished media and unpublished animation modules are not included. A clean checkout will only show the stories and compositions available on that machine. Use the existing setup in the project README to run locally.
