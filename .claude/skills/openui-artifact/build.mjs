#!/usr/bin/env node
// Build one self-contained artifact page from an OpenUI Lang program.
// usage: node build.mjs <program.oui> <out.html> "<Title>" [tools.js]
import { readFileSync, writeFileSync } from "node:fs";

const [prog, out, title = "OpenUI", tools] = process.argv.slice(2);
if (!prog || !out) {
  console.error('usage: node build.mjs <program.oui> <out.html> "<Title>" [tools.js]');
  process.exit(1);
}

const here = (p) => new URL(p, import.meta.url);
const program = readFileSync(prog, "utf8");
if (!/^\s*root\s*=/m.test(program)) {
  console.error("program has no `root = Card(...)` statement");
  process.exit(1);
}
const toolsJs = tools ? readFileSync(tools, "utf8") : "";
if (/<\/script/i.test(toolsJs)) {
  console.error("tools.js must not contain </script>");
  process.exit(1);
}

const fill = {
  TITLE: title.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]),
  CSS: readFileSync(here("assets/openui-styles.css"), "utf8"),
  // JSON + escaped "<" keeps any "</script>" inside the program from closing the tag.
  PROGRAM: JSON.stringify(program).replace(/</g, "\\u003c"),
  TOOLS: toolsJs,
};

// Function replacer: no `$&`-style expansion, and inserted text is never rescanned.
const html = readFileSync(here("template.html"), "utf8").replace(/__(TITLE|CSS|PROGRAM|TOOLS)__/g, (_, k) => fill[k]);
writeFileSync(out, html);
console.log(`wrote ${out} (${(html.length / 1024).toFixed(0)} KB)`);
