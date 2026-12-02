# xdev-draw

**English** · [Tiếng Việt](README.vi.md)

A system-design diagram editor: a hand-built SVG canvas, AI drawing through the Claude Code CLI or the Codex CLI
(using the subscription you are already signed in to, no API key), and 4K / 8K PNG and SVG export.

Try it at **https://draw.xdev.asia** (drawing only), or install it on your machine for the AI.

## Run

```
npm install
npm run dev        # web: http://127.0.0.1:5317, local server: 127.0.0.1:4317
```

Production build: `npm run build`, then `npm start` and open http://127.0.0.1:4317.

The AI needs `claude` and/or `codex` on your PATH, signed in. Without them you can still draw by hand and export.

## Public web version: https://draw.xdev.asia

Hosted on GitHub Pages and rebuilt on every push to `main` by [.github/workflows/pages.yml](.github/workflows/pages.yml)
(script: [scripts/build-pages.mjs](scripts/build-pages.mjs)).

- The editor runs entirely in the browser: drawing, the node and icon library, Run flow with the browser's voices,
  opening `.xdraw.json` / `.drawio`, PNG / SVG export.
- The AI, the drawing folder and the Piper voices are hidden (build flag `VITE_XDRAW_STATIC=1`, see [src/env.ts](src/env.ts)).
  The AI runs through the CLIs signed in on each user's own machine, so the public page has none; its AI tab explains
  how to install the app instead.
- The site serves the installers, which download the local app from the site itself (`download/xdev-draw-local.tar.gz`):
  `irm https://draw.xdev.asia/install.ps1 | iex` (Windows) or `curl -fsSL https://draw.xdev.asia/install.sh | bash`.
- Domain: DNS record `CNAME draw → xdev-asia.github.io`; the custom domain is set under the repository's Settings → Pages.
- Local trial build: `SITE_URL=https://draw.xdev.asia npm run build:pages`, output in `dist/`.

## How it works

- The AI does not draw pixels or place coordinates. It returns JSON describing content and structure
  (nodes, groups, connections, emphasis). The app measures the text, lays it out with ELK and renders SVG.
  The contract lives in `server/prompt.ts`.
- The local server (`server/`) listens on 127.0.0.1 only and runs the CLIs in an empty temporary folder with their tools
  turned off. Only pages served by that server (and the Vite dev server on port 5317) may call the API; pages on other
  localhost ports are refused.
- The CLIs run locked down ([server/ai.ts](server/ai.ts)):
  - Claude: `--tools ""`, `--strict-mcp-config`, `--disable-slash-commands`, `disableAllHooks`.
  - Codex: `shell_tool`, `unified_exec`, `view_image`, hooks, plugins, apps, browser, computer use and web search are
    disabled, as is every MCP server declared in `~/.codex/config.toml` (MCP servers run outside the sandbox and can read
    and write anything).
  - The server asks `codex features list` so it only disables flags that this Codex version has.
  - As a result, users of the hub cannot get Codex to read files on the agent machine.
- Everything loaded from outside (`.xdraw.json` files, the clipboard, localStorage, templates) goes through
  [src/clean.ts](src/clean.ts):
  - AI-drawn icons are reduced to plain shapes;
  - images are accepted only as `data:image/…`;
  - unknown fields are dropped.

  Built pages also carry a Content-Security-Policy that blocks foreign scripts.
- Exported images are re-rendered from vectors at the target size, with IBM Plex (Vietnamese included) embedded.

## Claude, Codex and Mix

- **Claude / Codex**: one model draws.
- **Mix**: one model drafts; the other gets a render of the draft plus its JSON, lists what is wrong and returns a fixed
  version. Click the roles line to swap who drafts and who reviews. Each step is one undo step.
- **AI review**: runs only the review step on the diagram on the canvas (hand-drawn ones too). The request may stay empty.

Accounts, models and effort levels are read from the CLIs on the machine (`GET /api/providers`):

- Claude: `claude auth status` for the account and plan, `settings.json` in `CLAUDE_CONFIG_DIR` (or `~/.claude`) for the
  default model. The Claude CLI has no command that lists models, so the app offers the aliases `opus`, `sonnet`, `haiku`.
- Codex: `codex login status`; `config.toml` for the default model and effort; `models_cache.json` for the models Codex
  has fetched for this account. The folder is `CODEX_HOME` or `~/.codex`.

Leave it on "CLI · …" and the app passes no model, so the CLI uses exactly your own configuration.

## Self-hosting a shared hub

A team can share one server: in hub mode (`XDRAW_MODE=hub`) it serves the UI and hands AI work to an **agent**. The
agent runs on a machine signed in to `claude` / `codex` and dials out to the hub over a WebSocket (that machine opens
no port). The hub has no sign-in, so keep it on a private network.

```
docker build -t xdev-draw .
docker run -d -p 8080:8080 -e XDRAW_AGENT_TOKEN=<at least 24 random characters> -v xdraw-tts:/tts xdev-draw
```

- Run one instance only: the agent keeps one WebSocket to one server.
- Put it behind your TLS proxy; the installers it serves (`/install.ps1`, `/install.sh`) download from its own address.
- Keep the token out of the repository (an env var or a secret); the agent reads the same token.

On the agent machine:

```
npm run agent      # reads XDRAW_HUB and XDRAW_AGENT_TOKEN from .env.agent
```

To start the agent at Windows sign-in, hidden, restarting it if it crashes:

```
npm run agent:autostart          # adds "xdev-draw agent.vbs" to the Startup folder and starts it now
npm run agent:autostart:remove   # removes it and stops the agent
```

- The agent runs `node server/agent.ts` (Node 22.18+) through `scripts/agent-loop.ps1`.
- Log: `%LOCALAPPDATA%\xdev-draw-agent\agent.log`; past 5 MB it is renamed to `agent.log.old` and a new one starts.
- The loop stops when the agent exits on purpose: code 0 means another machine took its place, code 2 means `.env.agent`
  is missing.

- When the agent is down (laptop asleep, network gone) the page says "The AI machine is offline"; drawing and export
  still work.
- One agent at a time. When a new one connects, the old one is dropped and stops.
- Everyone using the hub runs the AI on the agent machine's CLI accounts (check that your plans allow this). The hub
  never shows that account's email.
- Skills come from the hub (`skills/` in the image), not from the agent machine.
- `.env.agent` (and any deployment settings) stay out of git; if the token leaks, generate a new one (32 random bytes)
  and give it to both the hub and the agent.

## Skills

Each skill is a folder in `skills/` holding a `SKILL.md`. Its text is added to the system prompt when the skill is turned
on in the AI panel. Edits apply from the next drawing, no restart needed.

The skills that ship cover the diagrams a solution architect draws most:

| Skill | Draws |
|---|---|
| C4 context | your system in the middle, its users and the systems around it |
| System architecture | containers: clients, entry point, services, data, external systems |
| Deployment & infrastructure | regions, VPCs, subnets, clusters, managed services, network paths |
| Data flow | sources through ingestion and processing to storage and consumers |
| Interaction flow | one scenario as numbered steps (C4 dynamic); "Make a flow from numbered labels" turns it into a Run flow |
| Event-driven | producers, topics, consumers, dead-letter queues, outbox, sagas, ordering |
| Integration landscape | every system as one box and how each pair integrates (API, events, files, ETL) |
| Network & security zones | internet, DMZ, app, data and management zones; firewalls, CIDRs, open ports |
| HA & disaster recovery | sites side by side, standby capacity, replication and lag, failover, RTO/RPO |
| Migration & transition | one transition state: legacy and target, the traffic split, data sync, rollback |
| Threat model | a DFD with dashed trust boundaries and the top STRIDE threats as notes |
| Human touch, Review-ready, Clean layout | how to draw: no generated look, what reviewers ask, an order the layout reads well |

When flows are suggested by the AI, the diagram skills that are on tell it what kind of walkthrough fits.

```
---
title: Name shown in the app
description: One-line description
kind: diagram        # diagram = a kind of diagram, craft = how to draw
default: false       # true = on by default
---
Instructions for the model (short rules, preferably in English).
```

The visual style (colours, strokes) lives in `src/themes.ts`; node shapes in `src/render/SceneView.tsx`.

## Figma-style editor

- Toolbar under the canvas: Move (V), Hand (H), Frame (F), Rectangle (R), Ellipse (O), Line (L), Arrow (Shift+L),
  Text (T), Note (N). Drag to draw at a size, click for the default size, Shift keeps proportions. A frame drawn around
  components takes them in. Double-click empty space to write text.
- Line / Arrow: an end dropped on a component attaches to it; dropped on empty space it stays free. Select a line and
  drag the dot at an end to reconnect it.
- Smart guides while dragging (hold Ctrl to place freely). Align and distribute in the Design tab when several items
  are selected, or with Alt+A/D/W/S/H/V.
- Ctrl+C / X / V / D, Ctrl+G and Ctrl+Shift+G, Ctrl+] / Ctrl+[ (with Shift: to front / to back), Ctrl+Shift+L to lock,
  Ctrl+Shift+H to hide. Right-click opens the menu.
- Adding nodes with a right-click: on empty space choose "Add node…" (the node goes exactly where you clicked, into the
  group if you clicked inside one); on a node choose "Add connected node…" (the new node goes after it in the page's
  reading direction, already joined by an arrow, and further ones fan out instead of stacking). Tab on a selected node
  opens the same panel straight away. Type to search, Enter adds the first match, arrow keys move between tiles; once
  added, the node's name is open for typing. Recently used presets come first.
- Left column: Layers (pages, layer tree, hide / lock, rename) and Assets. The Design tab has X/Y/W/H, font size, text
  alignment and opacity.
- Several pages per document; Save writes the whole document to one `.xdraw.json` file.
- Vietnamese and English UI, chosen in the top bar. Server messages follow the UI language.

## Drag, drop and import

- Drop onto the canvas (or use Open): `.xdraw.json` and `.drawio` become new pages, images become image nodes, PDFs go
  to the AI panel. Ctrl+V pastes a screenshot or text.
- AI panel, "Review an existing diagram": drop images or PDFs of a diagram drawn elsewhere. The AI lists the design
  problems and redraws it as an editable diagram on a new page.

## Reading a diagram: numbered steps, key, subtitle

What reference architectures (AWS, Azure, Google) and C4 diagrams do so a picture reads on its own, in exports too:
- **Numbered steps:** # next to a flow (Design tab with nothing selected) puts a numbered circle on each of its
  connections and lists the steps under the diagram ("3 Kong → Checkout API · validates the token"). # on the
  "Automatic" flow saves it first. Edge labels that start with their number ("1 · POST /orders", "2, 4 · reserve,
  commit", "3a · …") become a flow with **Make a flow from numbered labels**.
- **Key:** "Show a key of the notation in use" lists only what the page uses: direct and asynchronous arrows, external
  systems, dashed boundaries, focus, risk, context, notes.
- **Subtitle:** the kind of diagram and its scope under the title ("Container view · Checkout"). The AI fills it in.
- **Trust boundaries:** the AI can draw a group dashed, for a trust boundary or a planned part; the threat-model skill
  does.
- **Not by colour alone:** a risk has a heavier border and a "!" marker; Paper's warning colour is a crimson that stays
  apart from the orange accent for red-green colour blindness, and group borders reach 3:1 contrast in every theme.
  Outermost groups get a faint wash so the regions of a page read at a glance.

## Run flow

The **Run flow** button (key P) in the toolbar: a dot travels along the arrows, one step at a time. Steps already passed
are lit, the rest are dimmed, with a caption "A → B · label · note". Enter plays / pauses, ← → step, Esc closes, speed
0.5–2×. With nothing chosen, the "Automatic" flow starts at the clients and follows the arrows. The Design tab (with
nothing selected) has a Flows section: "Suggest flows with AI" names flows and writes a note per step, or Shift-click
connections in order and "Save … as a flow". Flows are saved in the file.

**Guided camera** (the focus button in the player, on by default and remembered): the flow plays like a product tour.
It opens on the whole diagram, then flies into each step so both ends and the arrow fill the space between the player
bar and the subtitles, zooming out on the way when the next step is far (van Wijk & Nuij smooth zoom). The dot, the
line and the timer wait until the camera has landed. After the last step it zooms back out to the whole diagram, and
closing the player returns to the view you had. A wheel or a pan during a move hands the view back to you; with
reduced motion set in the system, the camera jumps instead of flying.

**Present** (the button next to Run flow, Shift+P, or the expand button in the player): the flow becomes a full-screen
talk.
- The editor steps aside: panels, toolbar and grid are hidden, the page goes full screen, and the canvas only pans.
- A title card shows the diagram's name and the number of steps, while the diagram builds in: nodes rise in from
  left to right, then the arrows draw themselves.
- Each step gets a spotlight: the two ends and the arrow at full strength, the step before half, the rest faint. A
  glowing comet runs along the arrow and the target node pulses when it arrives. The camera is always guided.
- A progress bar at the top shows one segment per step. The controls stay out of the way and appear only when the
  mouse moves.
- After the last step comes an end card with Replay and Exit. Esc (or leaving full screen) ends the presentation and
  brings back the editor and the view you had.
- Colours follow the diagram's theme. **Midnight** (dark navy with a soft neon glow on cards and arrows) is made for
  projectors and dark rooms.

The same build-in plays when the AI finishes a drawing, so a new diagram appears instead of popping in.

Subtitles and narration:
- **CC** shows each step's narration as a subtitle under the canvas. The speaker button reads it aloud; with the voice
  on, the next step waits for the current line to finish.
- "Suggest flows with AI" writes a line for each step; the pencil next to a flow opens the per-step narration for
  editing. Steps without a line use a generated sentence ("Kong sends to Checkout API: …").

**Language and voice** (the player's second row when the speaker is on):
- **Narration language**:
  - "As each line is written": detects Vietnamese, English, Chinese, Japanese, Korean, Russian… from the script.
  - Or pick one language. Generated sentences exist in Vietnamese and English. When the narration is in another
    language, **"AI: translate the narration into …"** appears: the AI translates the whole flow, the translation is
    saved in the file (`steps[].says.<code>`) and the original is kept. Editing a step's line drops its translations.
- **Voices**, of two kinds:
  - [Piper](https://github.com/rhasspy/piper) voices (neural, MIT, offline), spoken by the xdev-draw server itself:
    - 63 voices in 36 languages, Vietnamese included (`vi_VN-vais1000-medium`). Catalogue: `server/tts-voices.json`.
    - Choosing a voice downloads it (~63 MB, once, md5-checked). The engine (~25 MB) downloads on first use,
      SHA-256-checked.
    - Stored in `%LOCALAPPDATA%\xdev-draw\tts` or `~/.cache/xdev-draw/tts` (change with `XDRAW_TTS_DIR`).
    - Available on Windows and Linux; macOS uses its system voices, which are good already.
  - The system's / browser's voices. Edge has HoaiMy and NamMinh, macOS has Linh.
- With no voice chosen, the app picks, in this order:
  1. a "natural" system voice;
  2. a Piper voice already downloaded;
  3. any system voice;
  4. the language's default Piper voice, downloaded now (the first time narration in Vietnamese plays on a machine
     without a Vietnamese voice).
- On a hub:
  - The agent machine speaks for the hub (about 0.5 s per line on a laptop). On a server CPU without AVX2, Piper takes
    several times longer than the line itself.
  - With the agent offline the hub speaks with the Vietnamese and English voices built into the image: you still hear
    it, but each line may take a few seconds.
  - Other languages download to the hub when someone picks them (at most 12 voices, into `XDRAW_TTS_DIR`), and to the
    agent machine on first use.
- The next line is prepared while the current one is read.

## Import from draw.io

Open (top bar) › "Import from draw.io", or drop a file onto the canvas: `.drawio`, `.dio`, `.xml` (compressed or not),
`.drawio.png` and `.drawio.svg` (exports that embed the diagram). Each draw.io page becomes a new page. Copy shapes in
draw.io (Ctrl+C) and press Ctrl+V on the canvas to insert them into the open page. AWS, Azure, GCP and Kubernetes icons
are recognised by name (Lambda, S3, DynamoDB, SQS, CloudFront, ALB, EKS, Cosmos DB, Pub/Sub…) and become the matching
node kind and icon; AWS / VPC / swimlane groups become groups; embedded images are kept. Other shapes map to the
nearest shape (rectangle, circle, cylinder, hexagon, document), keeping fill colour, dashed strokes and edge labels.

## Terminal

While the AI runs, the AI panel shows a live terminal: the CLI command, the model, the reasoning, the answer as it is
written, then the time taken and the token counts. The server answers `/api/generate` as NDJSON (`log` events, then
`result`); a hub relays the agent's log over the WebSocket. Every run in the history can reopen its terminal.

## Install the app on your machine

The screen button in the top bar opens the instructions. The public site (and any hub) serves the installers and the
app bundle (`/install.ps1`, `/install.sh`, `/download/xdev-draw-local.tar.gz`):

- Windows (PowerShell): `irm https://draw.xdev.asia/install.ps1 | iex`. Installs into `%LOCALAPPDATA%\xdev-draw`,
  starts at sign-in (Startup folder), adds a Desktop shortcut. Uninstall: `$env:XDRAW_UNINSTALL=1; irm …/install.ps1 | iex`.
- macOS / Linux: `curl -fsSL https://draw.xdev.asia/install.sh | bash`. Uses launchd (macOS) or `systemd --user`
  (Linux). Uninstall: `… | bash -s -- --uninstall`.

Needs Node.js 22.18 or newer. The app runs at http://127.0.0.1:4318 (change with `XDRAW_PORT`) and uses the Claude /
Codex CLIs signed in on that machine.

**Versions and updates.** Every build carries a version: `package.json`'s version plus a build number, the commit count
of the branch (the same on GitHub Actions, in the hub's image and on a laptop; the dev server shows "dev"), with the
commit and the build date. The build writes them to `version.json` next to the app, and the screen button in the top
bar shows them.

The installed app updates itself ([server/update.ts](server/update.ts)):
- The installer records where it came from in `install.json`. The app checks that site's `version.json` at start
  (after 20 s) and every 6 hours.
- When a newer build is out, it runs that site's installer again in update mode: no browser, the download checked
  against the sha256 in `version.json` (a mismatch changes nothing), the app restarted. On Windows this goes through
  `wscript`, as the Startup launcher does; under systemd through `systemd-run`, so stopping the service does not stop
  the update. Its output is in `update.log` next to the app.
- **Automatic** (the default): updates when no AI run is going, then the page says "Updated to …" with a reload
  button. Off (Version and updates → "Update automatically"): the page says a new version is out, with **Update now**
  and a dot on the screen button.
- Settings live in `settings.json` next to the app folder, so they survive updates. Running the install command again
  also updates the app; copies installed before updates existed need that once.

## Drawing folder

The **Files** tab in the left column (only when the app runs on your machine or in VS Code): open a code repository or
a documentation folder.
- **Choosing where a diagram goes** (the app on your machine): the first Ctrl+S of a diagram that has no file yet, Save
  as… (Ctrl+Shift+S) and New diagram… (the Save menu in the top bar, or + in the Files tab) open the save dialog:
  - browse to any folder on the machine (type a path, use the drawing folder, home or a drive, or go up and down),
    make a new folder there, and name the file (`.xdraw.json` is added; click an existing diagram to reuse its name);
  - the full target path is shown before you save;
  - a folder outside the drawing folder becomes the drawing folder (the server only ever writes inside it), and the
    dialog says so first;
  - after that, Ctrl+S saves straight into that file; "Download the file instead" is still there.
- A `.drawio` opened from the folder is saved as an `.xdraw.json` next to it. Export › "Into the drawing folder" writes
  SVG / PNG next to the diagram file, ready to embed in Markdown.
- It never overwrites another file by surprise:
  - Saving over an existing diagram asks first; No leaves the file alone.
  - For a diagram that is not that file yet (a draw.io copy, a new one), the dialog offers a free name
    (`name-2.xdraw.json`) when the name is taken.
  - New diagram with a name that exists reports an error and writes nothing.
  - Saves are queued one after another. A save that finishes after another file was opened leaves the new file alone.
- In VS Code the workspace is fixed: the dialog stays inside it.
- The AI panel has **"Read the code and documents in …"**:
  - Claude runs with `Read`, `Grep`, `Glob`, loads only the user's settings, and runs no hooks.
  - Codex keeps only its shell, in the `read-only` sandbox; MCP servers, plugins and hooks are off.
  - The terminal lists every file the AI reads. It takes 1 to 4 minutes.
- The server writes only `.xdraw.json`, `.svg` and `.png` into the folder. It refuses to read or write outside it,
  including through symlinks / junctions or file names with `:` (NTFS streams).
- Every call carries the folder the window has open. If another window switched folders, the server answers 409
  instead of writing in the wrong place.
- A hub and the public site have no drawing folder.

## Account and cloud sync

Sign in with **xDev ID** (the button at the end of the top bar) to keep diagrams in the cloud and open them on another
computer. It works on the public site and in the installed app; not yet in VS Code or on a hub.
- **Who can sign in:** accounts given access to xdev draw at id.xdev.asia (an administrator grants it under Apps).
  Every 14 days xDev ID confirms the access again: one sign-in, a few seconds while your xDev ID session is alive.
  Until then, changes wait on the computer.
- **Saving:** on the site, Ctrl+S puts the open diagram in the cloud under its title; in the app, the Save menu has
  "Save this diagram to the cloud". A cloud diagram then saves itself a moment after each change. The chip next to the
  title shows Saved / Saving… / Waiting to sync / Offline.
- **Never overwritten:** every save names the revision it started from. If the diagram was saved on another computer
  in between, your copy is kept as a new diagram ("name (edited 14:33 2/12)") and a notice says so.
- **Offline:** changes stay in the browser and go up when the network is back.
- **Files tab › Cloud:** the account's diagrams (open, new, rename, delete) and the space used (500 diagrams, 10 MB
  each, 200 MB in all).
- **Library:** the templates in "Mine" follow the account too.
- **Installed app:** "Sign in" opens the site in the browser, which first asks "Link the app on this computer". The site
  then hands the app a one-time code on the app's own address (`http://127.0.0.1:<port>`, with PKCE). The app keeps its
  token in `%LOCALAPPDATA%\xdev-draw\cloud.json` (`~/.config/xdev-draw/cloud.json`), readable only by you; the
  editor's pages never see it. Signing out ends the token on the cloud too.

**How it runs** (`cloud/`): a Cloudflare Worker on `draw.xdev.asia/api/*`, in front of the static site, with D1
(accounts, sessions, the diagrams). Diagram bodies go to R2 when a `BLOBS` bucket is bound, otherwise into D1 in parts
under its 2 MB row limit. Sign-in is OpenID Connect with xDev ID: authorization
code with PKCE, as a confidential client whose secret is a Wrangler secret. Sessions are `HttpOnly`, `SameSite=Lax`
cookies, and writes made with a cookie must come from the site itself.

To run your own:
1. At id.xdev.asia › Apps, create a client with the redirect URI `https://<your host>/api/auth/callback`, and grant
   access to the people who should use it.
2. Create the storage and the secret:
   ```sh
   cd cloud && npm ci
   npx wrangler d1 create xdev-draw          # put its database_id in wrangler.jsonc
   npx wrangler r2 bucket create xdev-draw-docs   # optional; then uncomment r2_buckets in wrangler.jsonc
   npm run migrate
   npx wrangler secret put OIDC_CLIENT_SECRET
   ```
3. Set `OIDC_CLIENT_ID` in `wrangler.jsonc` (and `SITE_ORIGIN` and the route for another host), then `npm run deploy`.

- Until the client is set, the Worker answers `cloud: false` and the editor shows no sign-in.
- `ALLOW_EMAILS` lets the listed emails in without a grant: the owner's way in while setting up.
- An installed app talks to `XDRAW_CLOUD` (default `https://draw.xdev.asia`).

## VS Code

Install **xDev Draw** (`xdev-asia.xdev-draw`) from the VS Code Marketplace or Open VSX, or build it yourself:
`npm run build:vscode` makes `vscode/xdev-draw.vsix`; install it with `code --install-extension vscode/xdev-draw.vsix`.

Releases come from [.github/workflows/vscode.yml](.github/workflows/vscode.yml), set up like the xDev AI extension:
every push and pull request builds the VSIX (an artifact of the run); a tag `vX.Y.Z` equal to the version in
`vscode/package.json` also publishes it to the VS Code Marketplace (Trusted Publishing, no token), to Open VSX
(`OVSX_PAT` secret, or Trusted Publishing without it) and to a GitHub Release whose notes come from that version's
section of `vscode/CHANGELOG.md`. To release: bump the version, add its changelog section, commit, then
`git tag vX.Y.Z && git push origin vX.Y.Z`.
Opening `*.xdraw.json` shows the editor (saving into the file); open `.drawio` with "Open With… › xDev Draw". Commands:
"xDev Draw: New diagram", "xDev Draw: Draw the architecture of this workspace with AI". The extension runs the server
with VS Code's own Node (`ELECTRON_RUN_AS_NODE`); the drawing folder is the workspace and the AI uses the CLIs signed in
on the machine.

The editor sits in a frame nested inside the webview, and VS Code only takes keys from the webview itself. So shortcuts
the editor does not use (Ctrl+Shift+P, F1, Ctrl+P, Ctrl+W, Ctrl+Tab, Ctrl+B, Ctrl+J, Ctrl+`, Ctrl+Shift+E/F/X, Ctrl+, …)
are passed up to the extension, which runs the matching VS Code command ([src/embed.ts](src/embed.ts), the `KEYS` table in
`vscode/extension.js`). Keys you rebound yourself in VS Code are not followed.

## Icon set

`src/xicons.ts` holds 159 icons drawn by Codex in the xdev-ui style (24 grid, 1.75 stroke): node kinds, clients,
network, cloud and infrastructure (region, VPC, subnet, cluster, replica, shard, registry…), compute, data, messaging,
security, observability, development (repo, build, test, deploy…), devices (laptop, POS, ATM, camera, sensor…), AI and
business. To draw more or redraw some: add descriptions to `scripts/gen-icons.mjs` and run
`node scripts/gen-icons.mjs name,other-name` (`XICONS_OUT` changes where drafts go, `scripts/icons-raw/` by default),
review the drafts, copy them into `src/xicons.ts`, and update the `ICONS` list in `server/prompt.ts` so the AI can use
them. In the app, the icon picker's "Codex draws an icon" draws a one-off icon for a node.

## Node library and styling

- The left column is the library: about 160 presets in groups (clients, network, cloud and infrastructure, compute,
  data, messaging, security, observability, development, devices, AI, business, shapes). Type to search (accents
  optional; product names such as kafka, postgres or redis work too), click to add in the middle of the view, or drag
  to the right spot (dropped inside a group, the node joins it). Presets live in `src/library.ts`.
- Design tab, Style: shape (rounded, square, pill, cylinder, hexagon, document, circle), colour (8 colours blended to
  the theme, or any hex), solid or dashed border, an icon searched across all ~1,500 Lucide icons, no icon, or an
  uploaded logo (scaled to 128 px and stored in the diagram). "Icon colour" colours the icon on its own (the same 8
  colours or any hex); left on default, the icon follows the node's colour. With several nodes selected, a change
  applies to all of them.
- Groups can show an icon too: the Region, VPC and Subnet presets (Cloud & infrastructure) show theirs beside the group
  name, as in cloud diagrams. Pick an icon for any group in the Design tab.
- "Save as template" puts the selected node under My templates in the library (stored in the browser).
- "Kind" decides what a node means and is what the AI reads; style is only how it is drawn. When the AI edits a
  diagram, the nodes it keeps keep the style you gave them.

## Shortcuts

Space + drag: pan · Ctrl + wheel: zoom · Shift+1: zoom to fit · double-click or Enter: rename ·
Tab: add a connected node · Ctrl+S: save · Ctrl+Shift+S: save as · Ctrl+Z / Ctrl+Shift+Z · Ctrl+D: duplicate · Delete: delete ·
arrow keys: nudge 1 px (Shift: 10 px) · P: Run flow · Shift+P: present.

## License

[Apache License 2.0](LICENSE).
