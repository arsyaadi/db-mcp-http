// Live database rows for an artifact page: the page calls the local db-mcp extension itself,
// so rows go DB -> browser and never through the model's context.
// SERVER = "host:" + the extension's display_name (mcpb/manifest.json) with every char outside [A-Za-z0-9_-] turned into "_".
// Publish with capabilities: {mcp: {servers: [{server: SERVER, tools: ["query"]}]}}
const SERVER = "host:Database__Remote_";

// One read query -> {columns, rows}. Max 200 rows per call: split long periods into several calls.
// Throws the platform's McpError ({code, message}); show code-specific copy, see errText below.
async function dbQuery(sql, refresh) {
  const mcp = window.claude && window.claude.use ? await window.claude.use("mcp").catch(() => null) : null;
  if (!mcp) throw { code: "no_mcp", message: "Open this page in Claude Desktop with the database extension on." };
  const r = await mcp.callTool(SERVER, "query", { sql }, { cache: { staleTime: 300000, gcTime: 300000, refresh: !!refresh } });
  if (r.payload && Array.isArray(r.payload.rows)) return r.payload;
  // The result text is JSON, a blank line, then the pack's reminder (and a truncation line past 200 rows).
  const text = typeof r.payload === "string" ? r.payload : ((r.content || []).find((c) => c.type === "text") || {}).text || "";
  return JSON.parse(text.split("\n\n")[0]); // BIGINT/DECIMAL/dates arrive as strings: Number() them
}

const errText = (e) => ({
  no_mcp: "Live data works only in Claude Desktop with the database extension on.",
  server_not_connected: "The database extension is not connected. Turn it on in Claude Desktop, then reload.",
  not_in_manifest: "This page is not allowed to use the database yet (artifact Permissions menu).",
  cancelled: "Access was declined in Claude Desktop.",
}[e && e.code] || "Could not load data: " + String((e && e.message) || "").slice(0, 200)) + " (" + ((e && e.code) || "error") + ")";

// Example: daily totals for a year, two half-year calls (each under 200 rows). Table/column names are placeholders.
window.OPENUI_TOOLS = {
  dailyTotals: async ({ year, n }) => {
    const y = Number(year);
    const halves = [[`${y}-01-01`, `${y}-07-01`], [`${y}-07-01`, `${y + 1}-01-01`]];
    try {
      const rows = [];
      for (const [a, b] of halves) {
        const res = await dbQuery("SELECT DATE(created_at) AS day, SUM(amount) AS total FROM orders" +
          ` WHERE created_at >= '${a}' AND created_at < '${b}' GROUP BY DATE(created_at) ORDER BY day`, n > 0);
        rows.push(...res.rows);
      }
      return { ok: true, msg: rows.length + " days loaded live from the database", labels: rows.map((r) => r[0]), values: rows.map((r) => Number(r[1])) };
    } catch (e) {
      return { ok: false, msg: errText(e), labels: [], values: [] };
    }
  },
};
