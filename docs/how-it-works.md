# how it works, and why

my learning notes. what problems this server hit, how each one got fixed, and where the code is. setup, deploy and connect steps are in the [README](../README.md).

## 1. big picture

```
User ── Claude Desktop ── mcpb extension (laptop) ── HTTP base_url/mcp ── Go server ── MySQL
              │                                         (Bearer token)        │
              └─ artifact page (optional)                                    └─ guide pack (get_guide)
```

| part | job | code |
|---|---|---|
| Claude (the model) | gets the question, writes the SQL, explains the result | – |
| mcpb extension | stdio ↔ HTTP bridge on the user's laptop, also saves the Excel files to Downloads | [mcpb/server/index.js](../mcpb/server/index.js) |
| Go server | checks the token, keeps it read-only, runs the query, formats the result | [server/main.go](../server/main.go), [server/guard.go](../server/guard.go), [server/export.go](../server/export.go) |
| guide pack | all the business knowledge: statuses, formulas, how to answer | [guide.example/](../guide.example/) (template) |
| MySQL | the real data, and its user can only `SELECT` | `.env` on the server |

one thing explains almost every decision below:

> the model's context window is expensive and limited. whatever a tool returns goes into Claude's working memory as tokens. more raw data = more cost, slower, and the model starts losing the instructions that matter. so the DB does the counting, the model just reads a small result.

## 2. problem: a query can return a huge result → 200-row cap

if `SELECT * FROM orders` came back whole, hundreds of thousands of rows would flood the context. so there are 2 caps ([main.go:25](../server/main.go:25)):

| constant | value | what it does |
|---|---|---|
| `maxRows` | 200 | rows returned to Claude. enough for a table or an analysis, still small in context |
| `countRows` | 1000 | set in the DB as `sql_select_limit = 1001`. a query without `LIMIT` stops at 1001 rows, so the DB never pulls a whole big table, but the count stays exact up to 1000 |

that gives 2 different notes at the end of the output ([main.go:311](../server/main.go:311)):

- 201–1000 rows: "Truncated: N rows, showing 200". the total is exact.
- more than 1000: "Result is INCOMPLETE". the real total is unknown, so the model gets told to aggregate or use `COUNT(*)`.

both notes end with `fullList` ([main.go:37](../server/main.go:37)). before, the note only said "use LIMIT/aggregation", so the model always gave a recap even when the user wanted every row (commit `8213d24`). now it tells the model to use export if it has it, or explain in plain words why the list isn't complete.

2 smaller things, for tokens and accuracy:

- compact format `{"columns":[...],"rows":[[...]]}`. column names written once, not on every row.
- BIGINT/DECIMAL/dates go out as strings ([main.go:286](../server/main.go:286)), so big numbers never get rounded through a float.

so the cap isn't a bug. analysis questions get answered with aggregation (`GROUP BY`, `SUM`, `COUNT`) in the DB.

## 3. problem: the user needs ALL the rows → Excel export

some requests really need raw rows, like "give me every open order as Excel". 200 rows isn't enough, and 20,000 rows in the context is impossible. nah that's what `export` is for ([export.go:21](../server/export.go:21)), and its data never goes into the context:

1. Claude calls `export(sql)`. same guard, read-only transaction and redaction as `query`, but capped at 50,000 rows (`exportRows`).
2. the server builds the .xlsx in memory and returns a summary (row count, columns, 5 sample rows) plus the file as a blob.
3. the mcpb extension ([index.js](../mcpb/server/index.js)) saves the blob to `~/Downloads`, drops the blob, and only passes the summary + file path to Claude.

why it's like this:

- why xlsx, not CSV ? Excel in decimal-comma locales (Indonesian, a lot of European ones) reads CSV with `;` and a decimal comma, so `1500000.00` gets misread. xlsx stores numbers no matter the locale.
- why only for the extension ? `export` only gets registered when the request has `X-Mcp-Export: file` ([main.go:504](../server/main.go:504)), and only the bridge sends that header. other clients (claude.ai, Claude Code) don't have a bridge to drop the blob, so the whole file would end up in their context.
- why `maxCells` (2 million cells) ? the file is built in the server's memory. a really wide export (lots of columns × lots of rows) could eat the server's RAM, so `fetch` stops with "result too large" past that ([main.go:34](../server/main.go:34)).
- why does the tool description push "every row, readable headers" ? it used to say "same rules as query", and the guide said "always LIMIT or aggregate", so the model kept capping or summarizing exports (commit `5d584c3`). now it's explicit: no LIMIT, no aggregation, column aliases in business words.

## 4. problem: a chart needs more than 200 points → the artifact queries by itself

a daily chart for a year needs ~365 rows. a normal `query` cuts it at 200, and pulling it in chunks through the chat still floods the context. do it in this order:

1. aggregate first. one row per date, series (region, product line) as columns. long period ? use weekly or monthly. most charts are done here.
2. still over 200 points ? an artifact page that queries by itself. the model only writes the page and the SQL, rows go DB → browser and never pass through the chat.

the flow (more detail in the README, "Live charts from an artifact"):

```
Artifact page
  └─ claude.use("mcp").callTool("host:Database__Remote_", "query", {sql})
       └─ Claude Desktop: checks consent, finds the local server "Database (Remote)"
            └─ mcpb extension (stdio) → HTTP base_url/mcp + Bearer token
                 └─ Go server → MySQL (direct, or through SSH when SSH_HOST is set)
       ◄─ JSON {columns, rows} + blank line + reminder
  └─ take the text up to the first blank line → JSON.parse → draw the chart
```

why the details are like this:

- `host:Database__Remote_` is the extension's `display_name` ("Database (Remote)") with every char outside `[A-Za-z0-9_-]` turned into `_`. rename the extension = the pages and the pack's "Charts" rule all have to follow.
- the 200-row cap still applies. the page splits the period (e.g. Jan–Jun and Jul–Dec). that's cheap, the loop runs in the browser, not in the model's tokens.
- why parse up to the blank line ? `query` adds the truncation note and the reminder after the JSON. change the output shape in `format()` and existing pages break.
- platform limits: only works in Claude Desktop with the extension on, and only for the artifact's owner. a shared link just shows an error for everyone else. data isn't pushed, it's fetched when the page opens or reloads (5-minute cache).
- reference code: the README ("Live charts from an artifact") has the snippet that calls `query` from the page and parses it.

## 5. problem: staff want nicer UI than chat text → render_ui in the bridge

a summary in chat is walls of text. a proper page (KPI cards, a chart, a table) reads way better. but an artifact can't carry OpenUI's 387 KB of CSS, and the server shouldn't know about UI at all. so the bridge does it, same trick as `export`:

1. Claude calls `get_ui_guide` once (the component guide, `mcpb/server/openui-guide.md`), queries and aggregates, then calls `render_ui(title, program)` with a small OpenUI Lang program. numbers go in as literals.
2. the bridge ([index.js](../mcpb/server/index.js)) answers both tools itself, they never reach the server. it appends their definitions to the `tools/list` reply.
3. [render.js](../mcpb/server/render.js) wraps the program with the vendored OpenUI renderer + CSS into one standalone html file. it's saved to `~/Downloads/<MCP_NAME>-<timestamp>.html`, opened in the default browser, and Claude only gets the path.

why it's like this:

- why no server change ? the data was already queried through `query`, with all its guards. the page can't query anything, it only shows what Claude put in.
- why vendor the bundle at pack time ? `npm run vendor` fetches `@openuidev/browser-bundle@0.2.2` (3 MB) into `mcpb/vendor/`, git-ignored. no CDN at view time, the file works offline.
- why no model-written JS ? the program is data (OpenUI Lang), rendered by the fixed renderer. `render.js` escapes `</script` and `</style` so nothing can break out of the page.
- limits: a file in the browser, not a chat artifact, and only through the extension. whatever Claude puts in the page is saved in the file, so aggregate and skip personal data.

## 6. layered safety: why the guard isn't the only lock

non-technical users ask, a model writes the SQL. so assume weird SQL will show up at some point. the layers:

| layer | what | if this layer fails |
|---|---|---|
| 1. token | `Authorization: Bearer`, compared in constant time ([main.go:522](../server/main.go:522)) | anyone who knows the URL can query |
| 2. `checkReadOnly` | only `SELECT/SHOW/DESCRIBE/EXPLAIN`, refuses secret columns and tables ([guard.go:58](../server/guard.go:58)) | layers 3 and 4 still hold |
| 3. `START TRANSACTION READ ONLY` … `ROLLBACK` | every query runs read-only and always gets rolled back ([main.go:222](../server/main.go:222)) | layer 4 still holds |
| 4. `SELECT`-only DB user | privileges in MySQL itself | this one is the real guarantee |
| + `redact` / `secretTables` | password/token columns and bcrypt hashes get masked, `BLOCKED_TABLES` get refused ([guard.go:17](../server/guard.go:17)) | credentials could leak into an answer |

a regex guard can miss some SQL trick nobody thought of yet. that's why the real guarantee is in the DB (`SELECT`-only user + read-only transaction), not in the regex.

## 7. operational problems

- one DB connection per query, no pool ([main.go:222](../server/main.go:222)). pooled connections die silently when the SSH tunnel reconnects, then the next query fails. traffic is low, so one connection per query is cheap. pool it if the server ever gets busy (there's a `ponytail:` comment for it).
- 35-second timeout in Go, not just `max_execution_time`. MariaDB ignores `max_execution_time`, so Go cuts it off. the timeout covers the MySQL handshake too.
- SSH is optional. `SSH_HOST` empty = the server connects to `DB_HOST:DB_PORT` directly ([main.go:438](../server/main.go:438)). set it and the server opens one shared tunnel, sends a keepalive every 30 seconds, and reconnects by itself.
- no SSH = the only gate is the token + the network. keep `base_url` reachable only from the internal network or VPN, or put it behind HTTPS. it's one static token for everyone, per-user access needs OAuth and that's not built yet.

## 8. guide pack: how the model learns the business

- why the guide comes through `get_guide`, not the server instructions ? clients cut the server instructions (Claude Code at 4096 chars), and a cut guide *looks* complete. so `instructions.md` has one job: make the model call `get_guide` first.
- why `reminder.md` gets added to every result ? in a long chat the early instructions fade, and the model starts showing column names or status codes. a short reminder on every result keeps the rules in play. it costs tokens on every call though, so keep it short.
- why the pack is embedded in the binary (commit `7cb296d`) ? deploys used to need the binary + a guide folder, and if the folder was missing the server wouldn't start. now the binary and `.env` are enough. `GUIDE_DIR` is still there for hotfixes without a rebuild.
- why the rules are in English but business terms stay in the user's language ? the model follows English rules the most consistently. business terms have to be used exactly the way users say them.

## 9. summary: problem → solution

| problem | solution | where |
|---|---|---|
| query results flood the context | `maxRows` 200 + `sql_select_limit` 1001 | [main.go:25](../server/main.go:25) |
| users don't know why a list is cut | truncation note + `fullList` | [main.go:37](../server/main.go:37) |
| users need every row | `export` → xlsx in Downloads, blob dropped by the bridge | [export.go:21](../server/export.go:21), [index.js](../mcpb/server/index.js) |
| CSV breaks in decimal-comma Excel | xlsx | [export.go:108](../server/export.go:108) |
| the export file would land in other clients' context | tool only offered with the `X-Mcp-Export` header | [main.go:504](../server/main.go:504) |
| wide export eats server RAM | `maxCells` 2M per fetch | [main.go:34](../server/main.go:34) |
| a chart needs more than 200 points | aggregate, still over ? the artifact queries by itself via `host:` | README, guide §1 |
| staff want a nicer page than chat text | `render_ui` in the bridge builds an OpenUI html page and opens it | [index.js](../mcpb/server/index.js), [render.js](../mcpb/server/render.js) |
| dangerous SQL from the model | 4 layers, the real guarantee is the `SELECT`-only DB user | [guard.go](../server/guard.go), [main.go:222](../server/main.go:222) |
| connections die after a tunnel reconnect | one connection per query | [main.go:222](../server/main.go:222) |
| MariaDB ignores the timeout | 35-second context timeout in Go | [main.go:222](../server/main.go:222) |
| instructions get cut or fade | `get_guide` + `reminder.md` | [guide.example/](../guide.example/) |

## 10. still open

- OAuth. right now it's one static token for everyone. OAuth is also what claude.ai (web) needs to connect as a connector.
- the artifact path from a regular Claude Desktop chat isn't proven yet, only from Claude Code so far. if it doesn't work there, narrow the "Charts" rule in the guide.
- host servers in artifacts are owner-only (platform rule), so a shared live dashboard isn't possible this way yet.
