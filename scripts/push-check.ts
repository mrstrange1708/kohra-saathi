// Live check: owner dashboard -> "Alert me on this device" -> subscription stored on the trip. Usage: pnpm tsx push-check.ts <tripId>
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
const WEB = 'https://main.d3i8tl85zcx8l5.amplifyapp.com', tripId = process.argv[2];
const key = readFileSync(new URL('../.local/owner-key', import.meta.url), 'utf8').trim();
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
await b.defaultBrowserContext().overridePermissions(WEB, ['notifications']);
const p = await b.newPage();
p.on('console', m => m.type() !== 'log' && console.log('page', m.type(), m.text().slice(0, 300)));
await p.goto(WEB + '/', { waitUntil: 'networkidle2' });
await p.evaluate((k, t) => { localStorage.setItem('kohra.ownerKey', k); localStorage.setItem('kohra.trip', t); }, key, tripId);
await p.goto(WEB + '/owner', { waitUntil: 'networkidle2' });
await p.waitForFunction(() => [...document.querySelectorAll('button')].some(x => x.textContent === 'Alert me on this device'), { timeout: 20000 });
await p.evaluate(() => [...document.querySelectorAll('button')].find(x => x.textContent === 'Alert me on this device')!.click());
const ok = await p.waitForFunction(() => document.body.innerText.includes('will reach this device'), { timeout: 30000 }).then(() => true).catch(() => false);
console.log('subscribed in page:', ok);
await b.close();
