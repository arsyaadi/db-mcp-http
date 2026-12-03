---
name: openui-artifact
description: "Build interactive Claude artifacts (published HTML pages) with OpenUI generative-UI components: dashboards, KPI views, filterable tables, charts, forms, calculators, tabs, comparisons, step guides. Use whenever creating or updating an Artifact that should be interactive or component-rich, or when the user mentions OpenUI / OpenUI Lang for an artifact. Write an OpenUI Lang program, build it into one self-contained HTML page with build.mjs, publish with the Artifact tool. No API key, no backend, no Gateway."
---

# OpenUI artifacts

You write an **OpenUI Lang** program (the same language OpenUI models stream). `build.mjs` wraps it in a page that loads the pinned OpenUI renderer (`@openuidev/browser-bundle@0.2.2` from jsDelivr, SRI-checked) with the OpenUI stylesheet inlined. Light/dark follows the viewer and the artifact host's theme toggle.

## Workflow

1. Follow the Artifact tool's own rules first (quickstart for a new artifact, `intent: "other"`; plain page, not a typed artifact, unless the user asked for that type).
2. Read [components.md](components.md) for exact signatures. Look at [examples/demo.oui](examples/demo.oui) for state, filters, tabs, forms and a local tool.
3. Write the program to `<name>.oui` in the scratchpad (or the project if the user wants it kept). Optional: `<name>.tools.js` for Query/Mutation logic.
4. Build:
   ```bash
   node ~/.claude/skills/openui-artifact/build.mjs <name>.oui <name>.html "<Title 2-4 words>" [<name>.tools.js]
   ```
   (`install-skills.sh` puts the skill there; from a clone without installing, use `.claude/skills/openui-artifact/build.mjs`.)
   The output `.html` must live in the working directory or scratchpad (Artifact publish rule).
5. Publish `<name>.html` with the Artifact tool (`icon` on first publish). To update: edit the `.oui`, rebuild to the same path, publish the same path again.
6. To check before publishing: serve the folder (`preview_start` with a `python3 -m http.server` launch config) and open it in the browser pane; render errors go to the console as `[openui]`. `file://` previews have no network, so the renderer won't load there.

## Writing the program

- `root = Card([...])` first; every other statement must be reachable from `root` or it does not render.
- Positional args only, never `name: value`. Lists need `[...]` even for one item. `null` skips an optional arg.
- Put data as literals at the end: `orders = [{customer: "Acme", amount: 1200}, ...]`. Pluck columns with `orders.amount`.
- Built-ins: `@Count @Sum @Avg @Min @Max @First @Last @Filter(list, field, op, value) @Sort(list, field, "desc"?) @Round @Abs @Floor @Ceil @Each(list, "item", template)`; ternary `cond ? a : b`; `+` joins strings.
- **Interactivity without a backend:**
  - State: `$region = "all"`, bind with a `$binding` prop (`Select(..., $region)`, `Input(..., $qty)`); anything reading `$region` re-renders.
  - Buttons: `@Set($var, value)`, `@Reset($a, $b)`, `@OpenUrl(url)`, several via `Action([...])`.
  - Computed logic the language can't express (math on inputs, sorting by derived values, random, dates): `total = Query("multiply", {a: $qty, b: $price}, {value: 0})` plus a tools file defining `window.OPENUI_TOOLS = { multiply: async ({a, b}) => ({ value: a * b }) }`. Query re-runs when a `$var` in its args changes; `Mutation` + `@Run(m)` for button-triggered work. Tools run in the viewer's browser only; no network secrets in them.
- **No assistant in an artifact:** give every `Button` an explicit action (a Button without one tries to message an assistant and does nothing). Don't use `FollowUpBlock`, `@ToAssistant`, or ListItem actions that send to the assistant.
- Inline blocks (`Text`, `BoldText`, `IconText`, `MetricIndicator*`) go only inside card items, never directly in `Card`.
- Images: only real URLs (or `https://picsum.photos/seed/<word>/800/500` placeholders).

## Live database data (charts past 200 rows)

The page can pull rows from a db-mcp extension (mcpb) itself, so a year of daily points never passes through the chat. Proven in Claude Desktop: a year of daily rows in 2 calls of under 200 rows each.

- Copy `dbQuery` / `errText` from [examples/live-db.tools.js](examples/live-db.tools.js) into `<name>.tools.js` and set `SERVER`: `host:` + the extension's `display_name` (`mcpb/manifest.json`) with every character outside `[A-Za-z0-9_-]` turned into `_` ("Database (Remote)" → `host:Database__Remote_`). Bind the result with `d = Query("dailyTotals", {year: $year, n: $n}, {ok: false, msg: "Loading…", labels: [], values: []})`.
- Load `artifact-capabilities` first, then publish with `capabilities: {mcp: {servers: [{server: SERVER, tools: ["query"]}]}}`.
- Each call returns at most 200 rows: aggregate in SQL first (one row per date, series as columns), then split the period (per half-year, per quarter). Table names, statuses and formulas come from the pack's `get_guide`.
- Works only for the artifact's owner, inside Claude Desktop with the extension on. Always render the error state (`msg`); never embed real rows in the page as sample data.
- OpenUI has no candle or heatmap: for those write a plain HTML page with the same `dbQuery`.

## Limits

- One root `Card`, vertical stack; no free-form grid/CSS layout. Need a bespoke visual design → write normal HTML instead of this skill.
- Bundle is ~900 KB gzipped from jsDelivr; page itself ~400 KB (inlined CSS).
- State resets on reload. For state that must persist or be shared, use the Artifact runtime capabilities (load `artifact-capabilities`) and call them from tools.js.
- Pinned to browser-bundle 0.2.2. To upgrade: pick a version ≥2 weeks old, update the URL + `integrity` in `template.html` (`openssl dgst -sha384 -binary openui-bundle.min.js | openssl base64 -A`), replace `assets/openui-styles.css` from the same version, regenerate components.md from `openuiChatLibrary.prompt()`.
