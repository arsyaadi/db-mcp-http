// Thin stdio <-> Streamable HTTP bridge: Claude Desktop talks stdio, the real server (tools, DB, instructions) is remote.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { existsSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

const token = process.env.MCP_TOKEN ?? '';
// Forgiving for hand-typed values: "host:3333" -> "http://host:3333/mcp".
let url = (process.env.MCP_URL ?? '').trim();
if (url && !/^https?:\/\//i.test(url)) url = `http://${url}`;
let parsed = null;
try {
  parsed = new URL(url);
  if (parsed.pathname === '/') parsed.pathname = '/mcp';
} catch {
  console.error(`Invalid Server URL: "${process.env.MCP_URL}"`);
}

const local = new StdioServerTransport();
const remote = parsed && new StreamableHTTPClientTransport(parsed, {
  requestInit: { headers: { Authorization: `Bearer ${token}`, 'X-Mcp-Export': 'file' } },
});

// Answer a failed request with a readable error instead of leaving Claude waiting.
const reply = (msg, text) =>
  msg.id !== undefined && local.send({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: text } });

// export results carry the .xlsx as a base64 blob: save it to Downloads and give Claude only the text, never the data.
const exportIds = new Set();
const stamp = () => {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};
// Create a new file in dir, never overwriting: retries with a counter suffix on EEXIST.
async function openUnique(dir, base) {
  for (let n = 1; ; n++) {
    const full = path.join(dir, `${base}-${stamp()}${n > 1 ? `-${n}` : ''}.xlsx`);
    try {
      return { fh: await open(full, 'wx'), full };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
}
async function saveExport(result) {
  const text = result.content.filter((c) => c.type === 'text');
  const file = result.content.find((c) => c.type === 'resource' && c.resource?.blob);
  if (!file) return result;
  try {
    const home = homedir();
    const dir = existsSync(path.join(home, 'Downloads')) ? path.join(home, 'Downloads') : home;
    const base = path.basename(file.resource.uri ?? '', '.xlsx') || 'export';
    const { fh, full } = await openUnique(dir, base);
    try {
      await fh.writeFile(Buffer.from(file.resource.blob, 'base64'));
    } finally {
      await fh.close();
    }
    return { ...result, content: [...text, { type: 'text', text: `Saved to: ${full}` }] };
  } catch (e) {
    return { isError: true, content: [{ type: 'text', text: `Could not save the Excel file: ${e.message}` }] };
  }
}

local.onmessage = (msg) => {
  if (msg.method === 'tools/call' && msg.params?.name === 'export' && msg.id !== undefined) exportIds.add(msg.id);
  return !remote
    ? reply(msg, `Server URL "${process.env.MCP_URL}" is invalid. Use the full address, e.g. http://127.0.0.1:3333/mcp`)
    : remote.send(msg).catch((e) => {
        exportIds.delete(msg.id);
        reply(msg, e.code === 401 ? 'DB server rejected the token. Check the token in the extension settings.' : `Cannot reach DB server at ${parsed.href}: ${e.message}`);
      });
};
local.onclose = () => (remote ? remote.close() : Promise.resolve()).finally(() => process.exit(0));

if (remote) {
  remote.onmessage = async (msg) => {
    if (msg.id !== undefined && exportIds.delete(msg.id) && msg.result && !msg.result.isError && Array.isArray(msg.result.content)) {
      msg = { ...msg, result: await saveExport(msg.result) };
    }
    local.send(msg);
  };
  remote.onerror = (e) => console.error('remote:', e.message);
  await remote.start();
}
await local.start();
