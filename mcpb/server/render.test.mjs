import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHtml, validate } from './render.js';

const ok = { title: 'Orders', program: 'root = Card([CardHeader("Hi")])' };

test('validate accepts a good input', () => assert.equal(validate(ok), null));
test('validate rejects missing root', () => assert.match(validate({ ...ok, program: 'x = 1' }), /root/));
test('validate rejects a too-long program', () =>
  assert.match(validate({ ...ok, program: 'root = Card([])\n' + 'x'.repeat(100 * 1024) }), /too long/));
test('validate rejects empty and too-long titles', () => {
  assert.match(validate({ ...ok, title: '  ' }), /title/);
  assert.match(validate({ ...ok, title: 'a'.repeat(101) }), /title/);
});

const build = (o) => buildHtml({ ...ok, bundleJs: 'window.__OpenUI={};', css: 'body{}', ...o });

test('buildHtml is a full document and escapes the title', () => {
  const html = build({ title: '<b>"A" & B</b>' });
  assert.ok(html.startsWith('<!doctype html>'));
  assert.ok(html.includes('<title>&lt;b&gt;&quot;A&quot; &amp; B&lt;/b&gt;</title>'));
});

test('buildHtml cannot be broken out of by program, bundle or css text', () => {
  const html = build({
    program: 'root = Card([TextContent("</script><script>alert(1)</script>")])',
    bundleJs: 'var s="</SCRIPT>";',
    css: '/* </style><b>x</b> */',
  });
  assert.equal((html.match(/<script>/g) ?? []).length, 2);
  assert.equal((html.match(/<\/script>/g) ?? []).length, 2);
  assert.equal((html.match(/<\/style>/g) ?? []).length, 2);
  assert.ok(!html.includes('alert(1)</script>'));
});

test('buildHtml page script parses', () => {
  const scripts = [...build({}).matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  for (const s of scripts) assert.doesNotThrow(() => new Function(s));
});
