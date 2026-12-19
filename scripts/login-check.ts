// Checks Cognito owner sign-in end to end in headless Chrome: managed login (v2) -> PKCE code exchange -> dashboard via Bearer token.
// Usage: E2E_USER=... E2E_PASS=... pnpm tsx login-check.ts   (use a throwaway pool user, never a real owner's password)
import puppeteer from 'puppeteer-core';
const WEB = 'https://main.d3i8tl85zcx8l5.amplifyapp.com';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await p.goto(WEB + '/owner', { waitUntil: 'networkidle2' });
const [signIn] = await p.$$('xpath/.//button[normalize-space()="Sign in"]');
await Promise.all([p.waitForNavigation({ waitUntil: 'networkidle2' }), signIn.click()]);
console.log('at', new URL(p.url()).host + new URL(p.url()).pathname);
await p.type('input[name=username]', process.env.E2E_USER!);
// Managed login may ask for the email first and the password on a second step.
if (!(await p.$('input[name=password]'))) await Promise.all([p.waitForSelector('input[name=password]'), p.click('button[type=submit]')]);
await p.type('input[name=password]', process.env.E2E_PASS!);
await Promise.all([p.waitForNavigation({ waitUntil: 'networkidle2', timeout: 30000 }).catch(() => {}), p.click('button[type=submit]')]);
await p.waitForFunction(() => document.body.innerText.includes('Sign out') || document.querySelector('.err'), { timeout: 20000 });
console.log('error shown:', await p.$eval('.err', e => e.textContent).catch(() => 'none'));
console.log('signed in at', p.url(), 'token:', await p.evaluate(() => !!sessionStorage.getItem('kohra.idToken')));
await b.close();
