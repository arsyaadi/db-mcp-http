// Thin stdio <-> Streamable HTTP bridge: Claude Desktop talks stdio, the real server (tools, DB, instructions) is remote.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { existsSync } from 'node:fs';
import { open, readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildHtml, validate } from './render.js';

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
async function openUnique(dir, base, ext) {
  for (let n = 1; ; n++) {
    const full = path.join(dir, `${base}-${stamp()}${n > 1 ? `-${n}` : ''}${ext}`);
    try {
      return { fh: await open(full, 'wx'), full };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
}
const downloadsDir = () => {
  const home = homedir();
  return existsSync(path.join(home, 'Downloads')) ? path.join(home, 'Downloads') : home;
};
async function saveExport(result) {
  const text = result.content.filter((c) => c.type === 'text');
  const file = result.content.find((c) => c.type === 'resource' && c.resource?.blob);
  if (!file) return result;
  try {
    const dir = downloadsDir();
    const base = path.basename(file.resource.uri ?? '', '.xlsx') || 'export';
    const { fh, full } = await openUnique(dir, base, '.xlsx');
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

// render_ui / get_ui_guide live in the bridge only: the server never sees them. The bridge wraps an OpenUI Lang program
// in a page with the vendored OpenUI renderer (npm run vendor), saves it to Downloads and opens it in the browser.
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const localTools = [
  {
    name: 'get_ui_guide',
    description: 'Component guide for render_ui (OpenUI Lang syntax and components). Call it once, before your first render_ui.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'render_ui',
    description: 'Show the user a visual summary page (KPI cards, charts, tables) for a summary, report or dashboard they want to look at. '
      + 'Call get_ui_guide once before the first render_ui. Pass an OpenUI Lang program with the already aggregated numbers as literals; '
      + 'the page cannot query data. The user sees a file opened in their browser, not a chat artifact. Do not put personal data in it unless asked.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short page title, max 100 characters.' },
        program: { type: 'string', description: 'OpenUI Lang program starting with `root = Card([...])`, max 100 KB.' },
      },
      required: ['title', 'program'],
    },
  },
];
const fail = (text) => ({ isError: true, content: [{ type: 'text', text }] });
// Lazy: only a render_ui call reads the 3 MB bundle.
async function renderUi({ title = 'Summary', program } = {}) {
  const err = validate({ title, program });
  if (err) return fail(err);
  let bundleJs, css;
  try {
    [bundleJs, css] = await Promise.all([
      readFile(here('../vendor/openui/dist/openui-bundle.min.js'), 'utf8'),
      readFile(here('../vendor/openui/dist/openui-styles.css'), 'utf8'),
    ]);
  } catch {
    return fail('The OpenUI renderer is missing from this build. Run `npm run vendor` in mcpb/ and pack the extension again.');
  }
  try {
    const base = serverName.replace(/[^\w-]/g, '_') || 'ui';
    const { fh, full } = await openUnique(downloadsDir(), base, '.html');
    try {
      await fh.writeFile(buildHtml({ title, program, bundleJs, css }));
    } finally {
      await fh.close();
    }
    // Best effort: the page is saved either way, so a missing opener is not an error.
    const [cmd, args] = process.platform === 'darwin' ? ['open', [full]]
      : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', full]] : ['xdg-open', [full]];
    try {
      const p = spawn(cmd, args, { detached: true, stdio: 'ignore' });
      p.on('error', () => {});
      p.unref();
    } catch {}
    return { content: [{ type: 'text', text: `Saved to: ${full}\nThe page was opened in the browser. Ask the user to check it and tell you what to change.` }] };
  } catch (e) {
    return fail(`Could not save the page: ${e.message}`);
  }
}
async function callLocal(msg) {
  const { name, arguments: args } = msg.params;
  const result = name === 'get_ui_guide'
    ? await readFile(here('openui-guide.md'), 'utf8').then((text) => ({ content: [{ type: 'text', text }] }), (e) => fail(`Could not read the guide: ${e.message}`))
    : await renderUi(args);
  local.send({ jsonrpc: '2.0', id: msg.id, result });
}

const listIds = new Set();
let serverName = ''; // from the server's initialize reply, names the saved pages like export names its files

local.onmessage = (msg) => {
  if (msg.method === 'tools/call' && localTools.some((t) => t.name === msg.params?.name) && msg.id !== undefined) return void callLocal(msg);
  if (msg.method === 'tools/list' && msg.id !== undefined) listIds.add(msg.id);
  if (msg.method === 'tools/call' && msg.params?.name === 'export' && msg.id !== undefined) exportIds.add(msg.id);
  return !remote
    ? reply(msg, `Server URL "${process.env.MCP_URL}" is invalid. Use the full address, e.g. http://127.0.0.1:3333/mcp`)
    : remote.send(msg).catch((e) => {
        exportIds.delete(msg.id);
        listIds.delete(msg.id);
        reply(msg, e.code === 401 ? 'DB server rejected the token. Check the token in the extension settings.' : `Cannot reach DB server at ${parsed.href}: ${e.message}`);
      });
};
local.onclose = () => (remote ? remote.close() : Promise.resolve()).finally(() => process.exit(0));

if (remote) {
  remote.onmessage = async (msg) => {
    serverName ||= msg.result?.serverInfo?.name ?? '';
    if (msg.id !== undefined && listIds.delete(msg.id) && Array.isArray(msg.result?.tools)) {
      msg = { ...msg, result: { ...msg.result, tools: [...msg.result.tools, ...localTools] } };
    }
    if (msg.id !== undefined && exportIds.delete(msg.id) && msg.result && !msg.result.isError && Array.isArray(msg.result.content)) {
      msg = { ...msg, result: await saveExport(msg.result) };
    }
    local.send(msg);
  };
  remote.onerror = (e) => console.error('remote:', e.message);
  await remote.start();
}
await local.start();
