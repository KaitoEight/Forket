import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Xuất icon / splash / favicon từ brand.mjs bằng Chrome headless:
//   node scripts/brand/render.mjs "<đường dẫn chrome>" assets/images [tên1.png,tên2.png]
const here = path.dirname(fileURLToPath(import.meta.url));
const [, , chrome, outDir, only] = process.argv;
const { assets } = await import(pathToFileURL(path.join(here, 'brand.mjs')).href);
const port = 9300 + Math.floor(Math.random() * 600);
const p = spawn(chrome, ['--headless=new', `--user-data-dir=${path.join(os.tmpdir(), 'forket-brand-chrome')}`, `--remote-debugging-port=${port}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let t = [];
for (let i = 0; i < 40; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (t.some((x) => x.type === 'page')) break; } catch {} await sleep(400); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = {};
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend[d.id]) { pend[d.id](d.result); delete pend[d.id]; } };
const call = (method, params = {}) => new Promise((r) => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
await call('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
for (const [name, a] of Object.entries(assets)) {
  if (only && !only.split(',').includes(name)) continue;
  await call('Emulation.setDeviceMetricsOverride', { width: a.size, height: a.size, deviceScaleFactor: 1, mobile: false });
  const html = `<!doctype html><html><head><style>html,body{margin:0;background:transparent}svg{display:block}</style></head><body>${a.svg}</body></html>`;
  const f = path.join(os.tmpdir(), 'forket-brand.html'); fs.writeFileSync(f, html);
  await call('Page.navigate', { url: pathToFileURL(f).href }); await sleep(500);
  const s = await call('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: a.size, height: a.size, scale: 1 } });
  fs.writeFileSync(`${outDir}/${name}`, Buffer.from(s.data, 'base64')); console.log('wrote', name);
}
ws.close(); p.kill();
