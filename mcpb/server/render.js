// Builds the self-contained OpenUI page for render_ui. Pure functions, kept apart from index.js (which starts transports on import) so they can be tested.
export const MAX_PROGRAM = 100 * 1024;
export const MAX_TITLE = 100;

// Returns an error message, or null when the input is fine.
export function validate({ title, program }) {
  if (typeof title !== 'string' || !title.trim()) return 'title must be a non-empty string.';
  if (title.length > MAX_TITLE) return `title is too long (max ${MAX_TITLE} characters).`;
  if (typeof program !== 'string') return 'program must be a string of OpenUI Lang.';
  if (program.length > MAX_PROGRAM) return `program is too long (max ${MAX_PROGRAM / 1024} KB). Aggregate the data first.`;
  if (!/^\s*root\s*=/m.test(program)) return 'program has no `root = Card(...)` statement. Call get_ui_guide for the format.';
  return null;
}

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function buildHtml({ title, program, bundleJs, css }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<style>${css.replace(/<\/style/gi, '<\\/style')}</style>
<style>
  /* OpenUI CSS defines light/dark tokens on :root (prefers-color-scheme + data-openui-theme). */
  :root { color-scheme: light dark; }
  :root[data-theme=light] { color-scheme: light; }
  :root[data-theme=dark] { color-scheme: dark; }
  body {
    margin: 0;
    background: var(--openui-background);
    color: var(--openui-text-neutral-primary, inherit);
    padding-block: 24px;
    padding-left: max(5vw, 16px, env(safe-area-inset-left, 0px));
    padding-right: max(5vw, 16px, env(safe-area-inset-right, 0px));
    overflow-x: clip;
  }
  #root { max-width: 1040px; margin: 0 auto; }
</style>
</head>
<body>
<div id="root"><p>Loading…</p></div>
<script>${bundleJs.replace(/<\/script/gi, '<\\/script')}</script>
<script>
{
  const PROGRAM = ${JSON.stringify(program).replace(/</g, '\\u003c')};
  const { React, createRoot, Renderer, openuiChatLibrary } = window.__OpenUI;

  // Follow an explicit data-theme on <html> if one is set; otherwise OpenUI follows prefers-color-scheme.
  const html = document.documentElement;
  const syncTheme = () => {
    const t = html.dataset.theme;
    if (t === "light" || t === "dark") html.dataset.openuiTheme = t;
    else delete html.dataset.openuiTheme;
  };
  new MutationObserver(syncTheme).observe(html, { attributes: true, attributeFilter: ["data-theme"] });
  syncTheme();

  const openUrl = (url) => {
    if (!/^https?:/i.test(url)) return; // no javascript: or data: links from a program
    const a = document.createElement("a");
    a.href = url; a.target = "_blank"; a.rel = "noopener";
    a.click();
  };

  createRoot(document.getElementById("root")).render(
    React.createElement(Renderer, {
      response: PROGRAM,
      library: openuiChatLibrary,
      toolProvider: null,
      publishObservability: false,
      onAction: (e) => { if (e.type === "open_url" && e.params && e.params.url) openUrl(e.params.url); },
      onError: (errs) => { if (errs.length) console.error("[openui]", errs); },
    }),
  );
}
</script>
</body>
</html>
`;
}
