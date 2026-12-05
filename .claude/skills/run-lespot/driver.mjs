#!/usr/bin/env node
/* global process, Buffer, console */
// LeSpot browser driver (agent tooling, not product code).
// Drives a running LeSpot server (npm run dev / npm start) with Playwright.
//
//   node .claude/skills/run-lespot/driver.mjs [options] <step> [<step> ...]
//
// Options
//   --url=http://127.0.0.1:3000   app origin (default; env LESPOT_URL also works)
//   --mobile                      iPhone 13 viewport (default: 1280x800 desktop)
//   --geo=35.1700,136.9086        grant geolocation at this lat,lon (default: denied)
//   --real-tiles                  do NOT stub OpenFreeMap (only if the network allows it)
//   --out=/tmp/lespot-shots       screenshot directory
//
// Steps (run in order)
//   shot=<name>            full-viewport screenshot -> <out>/<name>.png
//   click=<name>           click the first visible button/link whose accessible name contains <name>
//   fill=<label>=<value>   fill the input/combobox with that label
//   select=<label>=<value> selectOption on a <select> with that label
//   key=<Key>              keyboard press (Escape, Tab, Enter ...)
//   wait=<ms>              sleep
//   text=<substring>       assert visible text exists (exit 1 if not)
//   buttons                print visible button names (discover what to click)
//   eval=<js>              evaluate JS in the page and print the JSON result
//
// Presets (shorthand for step lists)
//   home   -> wait=2500 shot=home buttons
//   detail -> open the spot list, pick the first spot, screenshot list + detail
import { chromium, devices } from '@playwright/test';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const opts = {
  url: process.env.LESPOT_URL ?? 'http://127.0.0.1:3000',
  mobile: false,
  geo: null,
  realTiles: false,
  out: '/tmp/lespot-shots',
};
const steps = [];
const PRESETS = {
  home: ['wait=2500', 'shot=home', 'buttons'],
  detail: [
    'wait=2500',
    'click=スポット一覧を開く',
    'wait=800',
    'shot=list',
    'eval=document.querySelector("article h3, article h2")?.textContent',
    'clickFirstArticle',
    'wait=800',
    'shot=detail',
  ],
};
for (const arg of process.argv.slice(2)) {
  if (arg === '--mobile') opts.mobile = true;
  else if (arg === '--real-tiles') opts.realTiles = true;
  else if (arg.startsWith('--url=')) opts.url = arg.slice(6);
  else if (arg.startsWith('--out=')) opts.out = arg.slice(6);
  else if (arg.startsWith('--geo=')) {
    const [latitude, longitude] = arg.slice(6).split(',').map(Number);
    opts.geo = { latitude, longitude };
  } else if (PRESETS[arg]) steps.push(...PRESETS[arg]);
  else steps.push(arg);
}
if (!steps.length) steps.push(...PRESETS.home);
mkdirSync(opts.out, { recursive: true });

// The @playwright/test pinned in package.json may not match the browser build
// on this machine. Prefer the container's preinstalled Chromium when present.
const exe = process.env.LESPOT_CHROMIUM ?? '/opt/pw-browsers/chromium';
const browser = await chromium.launch(
  existsSync(exe) ? { executablePath: exe } : {},
);
const context = await browser.newContext({
  ...(opts.mobile
    ? devices['iPhone 13']
    : { viewport: { width: 1280, height: 800 } }),
  locale: 'ja-JP',
  ...(opts.geo ? { geolocation: opts.geo, permissions: ['geolocation'] } : {}),
});

// OpenFreeMap is unreachable from sandboxed containers (proxy 403). Without a
// style, MapLibre never fires "load", the app shows 「地図を読み込めません」 and
// markers sit at wrong positions. Serve a blank style + transparent tiles so the
// real map code runs (markers, zoom, pan) on a plain background.
if (!opts.realTiles) {
  const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );
  await context.route('https://tiles.openfreemap.org/**', (route) => {
    const u = route.request().url();
    if (u.includes('/styles/'))
      return route.fulfill({
        json: {
          version: 8,
          // googleLikeMapStyle() appends rock/wetland layers that need this source.
          sources: {
            openmaptiles: {
              type: 'vector',
              tiles: ['https://tiles.openfreemap.org/stub/{z}/{x}/{y}.pbf'],
              maxzoom: 14,
            },
          },
          layers: [
            {
              id: 'background',
              type: 'background',
              paint: { 'background-color': '#eef1ec' },
            },
          ],
        },
      });
    if (u.endsWith('.png'))
      return route.fulfill({ body: PNG, contentType: 'image/png' });
    return route.fulfill({ status: 204, body: '' });
  });
}

const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => {
  if (!/WebSocket/.test(e.message)) errors.push(`pageerror: ${e.message}`);
});
page.on('console', (m) => {
  if (m.type() !== 'error') return;
  const t = m.text();
  // Dev server disables HMR websockets (server.ts: hmr:false, ws:false).
  if (/WebSocket|Vite server|\[vite\]/.test(t)) return;
  errors.push(`console: ${t.slice(0, 200)}`);
});

const resp = await page.goto(opts.url, { waitUntil: 'domcontentloaded' });
console.log(`open ${opts.url} -> ${resp?.status()}`);

const visibleByName = (name) =>
  page
    .getByRole('button', { name })
    .or(page.getByRole('link', { name }))
    .filter({ visible: true })
    .first();

let failed = false;
for (const step of steps) {
  const i = step.indexOf('=');
  const cmd = i < 0 ? step : step.slice(0, i);
  const arg = i < 0 ? '' : step.slice(i + 1);
  try {
    if (cmd === 'shot') {
      const file = join(opts.out, `${arg || 'shot'}.png`);
      await page.screenshot({ path: file });
      console.log(`shot ${file}`);
    } else if (cmd === 'click') {
      await visibleByName(arg).click({ timeout: 5000 });
      console.log(`click ${arg}`);
    } else if (cmd === 'clickFirstArticle') {
      await page
        .locator('article')
        .filter({ visible: true })
        .first()
        .locator('button')
        .first()
        .click({ timeout: 5000 });
      console.log('click first spot in list');
    } else if (cmd === 'fill' || cmd === 'select') {
      const j = arg.indexOf('=');
      const label = arg.slice(0, j);
      const value = arg.slice(j + 1);
      const el = page.getByLabel(label).filter({ visible: true }).first();
      if (cmd === 'fill') await el.fill(value, { timeout: 5000 });
      else await el.selectOption(value, { timeout: 5000 });
      console.log(`${cmd} ${label} = ${value}`);
    } else if (cmd === 'key') {
      await page.keyboard.press(arg);
      console.log(`key ${arg}`);
    } else if (cmd === 'wait') {
      await page.waitForTimeout(Number(arg) || 500);
    } else if (cmd === 'text') {
      await page
        .getByText(arg)
        .filter({ visible: true })
        .first()
        .waitFor({ timeout: 5000 });
      console.log(`text ok: ${arg}`);
    } else if (cmd === 'buttons') {
      const names = await page
        .locator('button, a')
        .filter({ visible: true })
        .evaluateAll((els) =>
          els.map((e) =>
            (e.getAttribute('aria-label') || e.textContent || '')
              .trim()
              .replace(/\s+/g, ' ')
              .slice(0, 40),
          ),
        );
      console.log(`buttons (${names.length}): ${names.join(' | ')}`);
    } else if (cmd === 'eval') {
      const r = await page.evaluate(arg);
      console.log(`eval -> ${JSON.stringify(r)}`);
    } else {
      throw new Error(`unknown step "${step}"`);
    }
  } catch (e) {
    failed = true;
    console.log(`FAIL ${step}: ${e.message.split('\n')[0]}`);
    await page.screenshot({ path: join(opts.out, 'failure.png') });
    console.log(`shot ${join(opts.out, 'failure.png')}`);
    break;
  }
}
if (errors.length) console.log(`page errors:\n  ${errors.join('\n  ')}`);
await browser.close();
process.exit(failed ? 1 : 0);
