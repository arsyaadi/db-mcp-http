# db-mcp-http

Read-only MySQL MCP server over Streamable HTTP, for non-technical users who ask questions about their data in plain language. The server holds no business knowledge: everything domain-specific (flows, status meanings, formulas, answer style) comes from a **guide pack**, a folder of Markdown files read at startup. Same binary, different `.env` + guide pack = a different database/business.

The DB is reached directly, or through a built-in SSH tunnel when `SSH_HOST` is set (key from `SSH_KEY_PATH`). Auth is a static bearer token for now.

Tools (all read-only): `get_guide` (the guide pack), `list_tables`, `describe_table`, `query` (SELECT/SHOW/DESCRIBE/EXPLAIN only, max 200 rows, 30 s timeout, run in a read-only transaction). Credential columns (passwords, PINs, tokens, API keys...) and `BLOCKED_TABLES` are refused in queries and masked in results. Plus `export`, offered only to the Claude Desktop extension (the bridge sends `X-Mcp-Export: file`): the same guarded query, max 50,000 rows, saved as .xlsx in the user's Downloads folder; Claude sees only a summary, not the rows.

## How it works

`query` is for analysis: the DB does the counting and Claude reads a small result. `export` is for raw rows the users want in Excel: they go straight to a file and never enter Claude's context.

```mermaid
sequenceDiagram
    actor U as User
    participant C as Claude Desktop
    participant B as mcpb bridge (user laptop)
    participant S as MCP server
    participant D as MySQL

    U->>C: question
    C->>B: get_guide
    B->>S: POST /mcp with Bearer token and X-Mcp-Export header
    S-->>C: guide pack (statuses, formulas, playbook)

    Note over C,D: query (analysis, the result enters Claude's context)
    C->>B: query(sql)
    B->>S: forward
    S->>S: checkReadOnly
    S->>D: READ ONLY transaction, sql_select_limit 1001, 35 s timeout
    D-->>S: rows
    S-->>C: JSON with the first 200 rows, truncation note, reminder
    C-->>U: conclusion, key numbers, insight

    Note over C,D: export (raw rows, never enter Claude's context)
    C->>B: export(sql)
    B->>S: forward
    S->>S: checkReadOnly
    S->>D: READ ONLY transaction, sql_select_limit 50001, 35 s timeout
    D-->>S: rows
    S->>S: redact, build .xlsx (max 50,000 rows)
    S-->>B: summary and .xlsx blob
    B->>B: save to Downloads as MCP_NAME-timestamp.xlsx
    B-->>C: summary and file path only (blob dropped)
    C-->>U: the file is in Downloads
```

claude.ai and Claude Code connect to the server directly, without the bridge and its header, so they get only the `query` path.

Why it is built this way (200-row cap, Excel export, live charts, visual summaries, safety layers), problem by problem: [docs/how-it-works.md](docs/how-it-works.md).

## Requirements

- Go ≥ 1.25 to build (the server it runs on needs only the binary and `.env` when the pack is built in, or the binary plus a pack folder with `GUIDE_DIR`)
- A MySQL user (ideally `SELECT` only)

## Setup

```bash
cp .env.example .env
openssl rand -hex 32        # paste as MCP_TOKEN in .env
```

Then give it a guide pack (your own domain knowledge, started from `guide.example/`), one of two ways:

- Built in: copy the pack's served files (`instructions.md`, `reminder.md`, `[0-9]*.md`) into `server/guide/` and build.
- On disk: keep the pack as a folder and set `GUIDE_DIR` in `.env`.

Fill `.env`:

| Variable | Required | Meaning |
|---|---|---|
| `HOST`, `PORT` | no | Listen address, default `127.0.0.1:3333`. Use `0.0.0.0` to accept other machines. |
| `MCP_TOKEN` | yes | Shared secret (≥ 16 chars). Clients send `Authorization: Bearer <MCP_TOKEN>`. |
| `SSH_HOST` | no | SSH server that can reach MySQL. Empty = connect to `DB_HOST` directly. |
| `SSH_PORT`, `SSH_USER` | user if `SSH_HOST` set (port default 22) | SSH login. |
| `SSH_KEY_PATH`, `SSH_PASSPHRASE` | key if `SSH_HOST` set, passphrase if set | Private key path (may start with `~/`). |
| `DB_HOST`, `DB_PORT` | no | MySQL as seen from the SSH server (or this machine without SSH), default `127.0.0.1:3306`. |
| `DB_ENV` | yes | `dev` or `production`. Told to Claude at the top of the server instructions and of `get_guide`, so the guide never hardcodes it. |
| `DB_NAME`, `DB_USER`, `DB_PASSWORD` | user + password yes | Database login. |
| `MCP_NAME` | no | Server name shown to clients, default `db-mcp`. |
| `GUIDE_DIR` | no | Empty = the pack built into the binary from `server/guide/`. Set = read that folder at startup instead (relative to the working directory). |
| `BLOCKED_TABLES` | yes (may be empty) | Comma-separated app tables whose rows are secrets. MySQL system schemas are always blocked. |

`.env` is read from the working directory; variables already set in the environment win. The server refuses to start if a required value is missing and prints which one.

## Guide pack

All domain knowledge lives in the guide pack, built into the binary from `server/guide/` or read from the `GUIDE_DIR` folder at startup:

- `instructions.md`: MCP server instructions. Keep under 4096 chars (clients truncate) and tell the model to call `get_guide` first.
- `reminder.md`: appended to every query result (instructions fade in long chats).
- `NN-*.md`: sections returned by `get_guide`, joined in filename order (a new section = a new numbered file).

`guide.example/` is a template with the generic answer/query rules filled in and the domain sections left as placeholders. To fill one from an app's source code, see [Build a guide pack from source code](#build-a-guide-pack-from-source-code). `server/guide/` (the build slot) is git-ignored except its README: keep each real pack in its own private repo and never commit it here.

Never write which environment the DB is in: it comes from `DB_ENV`. Write environment-specific rules as conditions ("if the database environment is dev: ...").

Update: a built-in pack needs a rebuild and redeploy; a `GUIDE_DIR` pack needs only an edit and a restart, no rebuild (handy for hotfixes). A deployment that relied on the old default `guide` folder without setting `GUIDE_DIR` must now set `GUIDE_DIR=guide`.

## Build a guide pack from source code

The `guide-builder` Claude Code skill (`.claude/skills/guide-builder/`) drafts a pack from the app's source repos and the live database. Every fact it writes cites a `file:line` or a query result; what it cannot prove becomes an open question for you instead of a guess.

**Before you run it**

1. **Install the skill** user-level, so it works from any folder. From a clone:

   ```bash
   ./install-skills.sh
   ```

   Without one:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/arsyaadi/db-mcp-http/main/install-skills.sh | sh
   ```

   Re-run either to update.

2. **Connect this server for that database first.** The skill reads the schema, indexes and status values through `list_tables`, `describe_table` and `query`; without them it stops, because status codes cannot be verified from code alone. See [Connect](#connect), and check:
   - It shows as connected in the session where you run the skill (`/mcp`). `claude mcp add` defaults to the folder you ran it in: add it with `--scope user`, or from the folder you start `claude` in.
   - Only one db-mcp server per database is connected, or tell the skill which one to use.
   - Production if you can. `DB_ENV` is right: dev data is weak evidence (test rows, values that exist only in dev code).

3. **Fill `sources.md`: the source of truth for which code is production.** One row per repo, in `<pack>/sources.md` (the template has the columns and an example). The skill proposes the rows it is missing and waits for your answer, but it only knows git, not your deploy:
   - **Production** is the branch actually deployed, as named on `origin`. Often not `main`/`master`: ask whoever deploys. A wrong branch makes every fact in the pack wrong.
   - **Dev** is the branch with unreleased features (used for "dev only" marks). Leave it empty if there is none, or if it is older than production.
   - **Role**: `app` (statuses, flows), `reports` (official formulas, the ones users compare against), `other` (UI labels and names).
   - **Path** is relative to the pack folder, not to where you run `claude`.
   - **Last read** stays empty for a repo the pack has not read yet; the skill fills it with the SHA it read. Set it by hand only to adopt a hand-written pack: the last production commit on or before the day it was checked, so the next run diffs from there instead of rewriting everything.

4. **Repos are cloned locally with a working `origin`.** The skill runs `git fetch origin` and reads `origin/<production>` from a temporary worktree, so the production branch must be pushed and fetchable; your local branch and uncommitted changes are ignored. A production branch with no commit in ~90 days makes it stop and ask.

5. **Open everything in one session**: `--add-dir` the pack folder and every repo in `sources.md` (below), so it does not stop for permissions mid-run.

6. **Bring the team knowledge** code cannot give: notes, chat exports, past decisions, known data quirks, how the team reads its own reports. Without it, the team knowledge and playbook sections stay placeholders.

7. **Budget for it.** A first build on a large codebase runs up to ~8 subagents in parallel plus checkers on the session's model: long and token-heavy. Updates read only what changed since `Last read`.

**First build**

```bash
cp -r guide.example /path/to/my-pack   # or ~/.claude/skills/guide-builder/template
```

```bash
claude --add-dir /path/to/my-pack --add-dir /path/to/app-api --add-dir /path/to/app-reports
```

Then in Claude Code:

```text
/guide-builder pack: /path/to/my-pack, sources: /path/to/app-api, /path/to/app-reports
```

`sources:` is only for repos not yet in `<pack>/sources.md` (an empty template, or a repo you are adding). If you filled the rows yourself, `/guide-builder pack: /path/to/my-pack` is enough: the skill reads the repos from `sources.md`.

1. **Branches.** For each repo the skill proposes the production and dev branch (from `origin/HEAD` and recent commits) and waits for you to confirm. Your answer is saved in `<pack>/sources.md`; later runs use it without asking. It reads code from a temporary worktree of `origin/<production>`, so your checkout and uncommitted work are untouched.
2. **Drafting.** It surveys the database, splits the tables into business domains and reads each domain's code in parallel subagents. On a large codebase this is the long, token-heavy part.
3. **Review.** It writes the sections plus `<pack>/review.md`:
   - **Open questions**: answer them in chat, or edit the section file and delete the question.
   - **Weak facts**: check them with the app or a teammate.
   - **Formula checks**: fill in the "App report" column from the app's report screen; a mismatch means the formula is wrong.
   - **Evidence**: where each fact came from, for spot checks.
4. **Team knowledge and playbook** cannot come from code: write those sections yourself, or give the skill your notes.
5. Deploy: copy the served files into `server/guide/`, rebuild and redeploy; or point `GUIDE_DIR` at the pack folder and restart the service.

**Things to watch**

- **Do not let it guess.** A status meaning, formula or branch you are not sure of stays an open question until someone who knows answers it. One wrong status name spreads into every answer.
- **Formula checks are the real test.** Compute the 2–3 most-used metrics for one month and compare with the app's report screen before anyone uses the pack.
- **`review.md` is overwritten every run.** Answer its questions (or copy them out) before the next run.
- **No secrets or personal data in the pack.** The skill greps for them; check again before committing. Keep the pack in its own private repo, never in this one.
- **No environment in the text.** `DB_ENV` adds it at startup; rules that differ per environment are written as conditions.
- **`instructions.md` under 4096 chars.** Clients cut it there, and the cut text looks complete.
- **Copy only served files** (`instructions.md`, `reminder.md`, `[0-9]*.md`) into `server/guide/`; `sources.md` and `review.md` stay with the pack.
- **Interrupted run?** It may leave temporary worktrees behind: `git -C <repo> worktree list`, then `git worktree remove <path>`.
- **Keep it current.** Re-run update after each production release, or audit when you are unsure what moved.

**Updates**

Run `/guide-builder` again with the same pack. With `Last read` set in `sources.md`, it diffs `origin/<production>` since that commit and rewrites only the affected sections; text you wrote by hand stays as is. Features on the dev branch but not yet in production are marked "dev only", and the mark is removed once they ship.

**Audit**

To check whether an existing pack (hand-written, or built before the code moved on) still matches production, ask for an audit:

```text
/guide-builder audit, pack: /path/to/my-pack
```

It splits every section into atomic claims, groups them by business domain and checks each domain in a parallel subagent against `origin/<production>` and the database: `Valid`, `Outdated` (with the current truth and its evidence), `Conflict` (two sections disagree), `Unverified`, or `Missing` (in production or the database but not in the pack). Independent checker subagents then re-open the evidence of every non-`Valid` row and a sample of the `Valid` ones. Results go to the audit table in `<pack>/review.md`; the section files and `sources.md` are not touched. Then run an update, which fixes the `Outdated`, `Conflict` and `Missing` rows; hand-written text changes only after you confirm.

`sources.md` and `review.md` live in the pack folder but are never served to clients.

## Run

```bash
go build -o db-mcp ./server && ./db-mcp   # -> db-mcp MCP listening on http://127.0.0.1:3333/mcp
```

With SSH, the tunnel opens on the first query and reconnects by itself if it drops.

## Deploy

One process per database: same binary, its own folder with `.env` (+ a pack folder if you use `GUIDE_DIR`), its own port and systemd unit.

Build for the server on your machine with the pack in `server/guide/`, copy the binary, put `.env` (and the SSH key, if used) next to it. With `GUIDE_DIR` instead, copy the pack folder too (`scp -r db-mcp <pack> ...`) and set `GUIDE_DIR` to it:

```bash
GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -o db-mcp ./server
scp db-mcp <server>:/opt/<name>-db-mcp/
```

Keep it running with systemd (`/etc/systemd/system/<name>-db-mcp.service`, then `sudo systemctl enable --now <name>-db-mcp`):

```ini
[Service]
WorkingDirectory=/opt/<name>-db-mcp
ExecStart=/opt/<name>-db-mcp/db-mcp
Restart=always
User=<user>

[Install]
WantedBy=multi-user.target
```

Check it answers (expects a JSON list of 4 tools):

```bash
curl -s http://127.0.0.1:3333/mcp \
  -H "Authorization: Bearer $MCP_TOKEN" \
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

Adding `-H "X-Mcp-Export: file"` lists 5 tools (`export` included).

Only `POST /mcp` is served; wrong token → 401, other paths → 404.

## Connect

**Claude Code**

```bash
claude mcp add --transport http db-mcp http://127.0.0.1:3333/mcp --header "Authorization: Bearer <MCP_TOKEN>"
```

Or inspect with `npx @modelcontextprotocol/inspector` (transport: Streamable HTTP, add the same header).

**Claude Desktop extension (`mcpb/`)**

Thin stdio→HTTP bridge so users install a `.mcpb` and only fill **Server URL** + **Access Token**. Tools and instructions all come from the server. The bridge runs on the user's laptop, so the URL only has to be reachable from there (office network/VPN is fine).

Per deployment, edit `display_name`, `description` and the tool descriptions in `mcpb/manifest.json` (what users see in Claude Desktop, in their language), then:

```bash
cd mcpb && npm install && npm run pack   # -> mcpb/db-remote.mcpb (not committed)
```

Share the `.mcpb` file; users double-click it in Claude Desktop and enter the URL (e.g. `http://<server>:3333/mcp`) and token.

### Export to Excel

The Desktop extension also offers `export`: the server runs the query with the same guard, read-only transaction and redaction as `query`, builds an .xlsx, and the bridge saves it to `~/Downloads/<MCP_NAME>-<timestamp>.xlsx`. Claude only gets the row count, the columns and 5 sample rows, so thousands of rows never enter its context.

- Why xlsx, not CSV: Excel in decimal-comma locales (e.g. Indonesian) reads CSV with `;` and a decimal comma, so `1500000.00` mis-parses. xlsx stores numbers locale-free.
- Limits: 50,000 rows, 35 s timeout, dates are text cells, cells are cut at 32,767 characters (Excel's limit). Numbers with more than 15 digits stay text so IDs are not mangled.
- Privacy: credential columns are masked, but other personal data (ID numbers, phone, address) lands in the file if the query selects it.
- Users must reinstall the new `.mcpb` (0.2.0) to get it. Other clients (claude.ai, Claude Code) never see the tool.

### Visual summaries (render_ui)

When users ask for a summary, report or dashboard they want to look at, Claude can show a proper page (KPI cards, charts, a table) instead of chat text. The Desktop extension adds two tools of its own, `get_ui_guide` and `render_ui`; the server never sees them. Flow: Claude calls `get_ui_guide` once, queries and aggregates the data, then calls `render_ui(title, program)` with a small OpenUI Lang program holding the numbers as literals. The bridge wraps it with the vendored OpenUI renderer and styles into one self-contained HTML file, saves it to `~/Downloads/<MCP_NAME>-<timestamp>.html`, opens it in the default browser and gives Claude only the path.

- The renderer is fetched at pack time (`npm run vendor`, `@openuidev/browser-bundle@0.2.2`, MIT) into the git-ignored `mcpb/vendor/`; `npm run pack` runs it first.
- Limits: a file in the browser, not a chat artifact; the page cannot query data, it shows what Claude already queried, so ask for aggregated numbers (program max 100 KB). No JavaScript from the model is accepted.
- Privacy: whatever Claude puts in the page is saved in the file. Avoid personal data (ID numbers, phone, address) in a summary unless needed.
- Users must reinstall the new `.mcpb` (0.3.0) to get them. Only the Desktop extension has these tools; other clients (claude.ai, Claude Code) never see them.

### Live charts from an artifact

A chart that needs more than 200 rows (daily totals for a year, ~365 rows) does not fit one `query`, and pulling it through the chat would flood Claude's context. Instead Claude publishes an artifact page whose own script calls `query` through the Desktop extension: rows go DB → browser, the model only writes the page and the SQL. No server change: it is the same `query` tool, with the same guard, read-only transaction, redaction and 200-row cap.

```mermaid
sequenceDiagram
    actor U as Owner
    participant P as Artifact page (browser)
    participant C as Claude Desktop
    participant B as mcpb bridge (owner's laptop)
    participant S as MCP server
    participant D as MySQL

    U->>P: open page / click reload
    P->>C: claude.use("mcp").callTool("host:Database__Remote_", "query", {sql})
    C->>C: consent on first call, cache (page sets 5 min)
    C->>B: query(sql)
    B->>S: POST /mcp with Bearer token
    S->>D: READ ONLY transaction, max 200 rows
    D-->>S: rows
    S-->>P: JSON + truncation note + reminder (back through B and C)
    P->>P: parse JSON up to the first blank line, draw chart
    Note over P,D: repeat per period (e.g. Jan–Jun, Jul–Dec) to stay under 200 rows
```

How a page is built:

- Declared at publish: `capabilities: {mcp: {servers: [{server: "host:<name>", tools: ["query"]}]}}`. `<name>` is `mcpb/manifest.json` `display_name` with every character outside `[A-Za-z0-9_-]` turned into `_` ("Database (Remote)" → `host:Database__Remote_`). A pack with a renamed extension writes its own name into its guide.
- The SQL aggregates first (one row per date, series as columns), then the page splits the period so each call stays under 200 rows.
- The `query` text is JSON `{columns, rows}`, a blank line, then the pack's reminder (and a truncation line past 200 rows). Pages parse up to the first blank line; DECIMAL/BIGINT come as strings. Changing `format` in `server/main.go` breaks these pages.
- Calling `query` from the page and parsing it (error codes below are what `callTool` throws):

  ```js
  const mcp = await window.claude.use("mcp");   // null/throws outside Claude Desktop
  const r = await mcp.callTool("host:Database__Remote_", "query", { sql },
    { cache: { staleTime: 300000, gcTime: 300000, refresh: false } });
  const text = typeof r.payload === "string" ? r.payload
    : ((r.content || []).find((c) => c.type === "text") || {}).text || "";
  const { columns, rows } = JSON.parse(text.split("\n\n")[0]); // DECIMAL/BIGINT arrive as strings
  // catch (e): e.code is "server_not_connected" | "not_in_manifest" | "cancelled" | "tool_error"
  ```

  The model gets the same pattern from the `guide.example` §1 "Charts" rule.

Limits:

- Works only in Claude Desktop with the extension on, and only for the artifact's owner (platform rule for local servers). A shared link shows the error state; each person builds their own page.
- Not push: data refreshes on open, period switch or reload. Auto-refresh via `watchTool` `refetchInterval` is possible (≥30 s), but every refresh runs real queries on the database: keep it ≥5 min on production.
- The page source holds the SQL (table names, logic), not data. Keep artifacts private; never embed real rows as sample data.
- Error codes the page shows: `server_not_connected` (extension off / not in Desktop), `not_in_manifest` (access not allowed for this page), `cancelled` (confirm declined), `tool_error` (DB refused the query, e.g. timeout).

## Before putting it online

- claude.ai / Claude Desktop custom connectors call the server from Anthropic's cloud and only support OAuth (no custom headers), so the bearer token is local/Claude Code only. Add OAuth before exposing it.
- Serve it behind HTTPS.
- Use a MySQL user with `SELECT` only; grant masked views for PII columns.

## Dev

```bash
go test ./...               # SQL guard, formatting, export/xlsx, .env, guide loading and HTTP auth tests (loads ../guide.example)
```
