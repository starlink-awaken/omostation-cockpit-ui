/** Local, isolated built UI smoke. No real backend or external networking. */
import assert from 'node:assert/strict';
import http from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const dist = path.resolve('dist');
const contentTypes = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain' };
const server = http.createServer((req, res) => {
  const name = decodeURIComponent(new URL(req.url, 'http://local.invalid').pathname);
  if (name.startsWith('/api/')) {
    res.writeHead(503, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'synthetic offline backend unavailable' }));
    return;
  }
  let candidate = path.resolve(dist, '.' + name);
  if (candidate !== dist && !candidate.startsWith(dist + path.sep)) {
    res.writeHead(400).end(); return;
  }
  try { if (!statSync(candidate).isFile()) candidate = path.join(dist, 'index.html'); }
  catch {
    if (name.startsWith('/assets/') || name.startsWith('/fonts/')) {
      res.writeHead(404).end(); return;
    }
    candidate = path.join(dist, 'index.html');
  }
  res.writeHead(200, { 'content-type': contentTypes[path.extname(candidate)] || 'application/octet-stream' });
  createReadStream(candidate).pipe(res);
});
await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
const results = [];
const external = [];
const faults = [];
try {
  browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium',
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu',
      '--disable-background-networking', '--disable-domain-reliability', '--no-first-run'],
  });
  for (const [route, width, height] of [
    ['/', 1440, 900], ['/l4-health', 1440, 900], ['/knowledge-action', 390, 844],
  ]) {
    const page = await browser.newPage();
    await page.setViewport({ width, height });
    await page.setRequestInterception(true);
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) request.continue();
      else { external.push({ route, url: request.url() }); request.abort(); }
    });
    page.on('pageerror', error => faults.push({ route, error: error.message }));
    page.on('response', response => {
      const url = new URL(response.url());
      if (url.origin === origin && !url.pathname.startsWith('/api/') && response.status() >= 400)
        faults.push({ route, missing: url.pathname, status: response.status() });
    });
    await page.goto(origin + route, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForFunction(() => (document.body.textContent || '').trim().length > 0,
      { timeout: 10000 });
    const font = await page.evaluate(async () => {
      const faces = await document.fonts.load('400 16px Inter');
      await document.fonts.ready;
      return { loaded: faces.some(face => face.family.replace(/["']/g, '') === 'Inter' && face.status === 'loaded'),
        htmlReady: document.body.textContent.trim().length > 0 };
    });
    assert(font.loaded && font.htmlReady, `Local Inter or UI render unavailable on ${route}`);
    results.push({ route, viewport: [width, height], fontLoaded: font.loaded, rendered: true });
    await page.close();
  }
  assert.deepEqual(external, [], 'Unexpected external request');
  assert.deepEqual(faults, [], 'Unexpected UI runtime or static asset failure');
  console.log(JSON.stringify({ status: 'PASS', results, externalRequests: 0, errors: 0,
    scope: 'local Chromium UI shell, static assets and font with synthetic unavailable backend; not live backend' }));
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
