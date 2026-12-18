// Checks Cognito owner sign-in end to end in headless Chrome: managed login -> PKCE code exchange -> trips list via Bearer token.
// Usage: E2E_USER=... E2E_PASS=... pnpm tsx login-check.ts   (use a throwaway pool user, never a real owner's password)
import puppeteer from 'puppeteer-core';
const WEB = 'https://main.d3i8tl85zcx8l5.amplifyapp.com';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const p = await b.newPage();
await p.goto(WEB + '/owner', { waitUntil: 'networkidle2' });
await Promise.all([p.waitForNavigation({ waitUntil: 'networkidle2' }), p.click('.gate button[type=button]')]);
console.log('at', new URL(p.url()).host);
await p.type('input[name=username]:not([type=hidden])', process.env.E2E_USER!, { delay: 5 }).catch(async () => p.type('#signInFormUsername', process.env.E2E_USER!));
await p.evaluate(u => { document.querySelectorAll<HTMLInputElement>('input[name=username]').forEach(i => { i.value = u; }); }, process.env.E2E_USER!);
await p.evaluate(pw => { document.querySelectorAll<HTMLInputElement>('input[name=password]').forEach(i => { i.value = pw; }); }, process.env.E2E_PASS!);
await Promise.all([p.waitForNavigation({ waitUntil: 'networkidle2' }), p.evaluate(() => {
  const f = [...document.querySelectorAll('form')].find(f => f.offsetParent !== null && f.querySelector('input[name=password]')); (f as HTMLFormElement).submit(); })]);
await p.waitForFunction(() => document.querySelectorAll('select[aria-label=Trip] option').length > 1 || document.querySelector('.err'), { timeout: 20000 });
console.log('error shown:', await p.$eval('.err', e => e.textContent).catch(() => 'none'));
const n = await p.$$eval('select[aria-label=Trip] option', o => o.length - 1);
console.log('signed in at', p.url(), 'trips listed:', n, 'token:', await p.evaluate(() => !!sessionStorage.getItem('kohra.idToken')));
await b.close();
