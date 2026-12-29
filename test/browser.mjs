import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

/** Opens the built game in the installed Chrome with the real GPU and collects every console problem. */
export async function open({ w = 1600, h = 900, query = '', ...ctx } = {}) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=user-gesture-required'] });
  const page = await (await browser.newContext({ viewport: { width: w, height: h }, ...ctx })).newPage(), errors = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); }); page.on('pageerror', e => errors.push('pageerror: ' + e.stack));
  page.on('request', r => { if (/^https?:/.test(r.url())) errors.push('network: ' + r.url()); });
  await page.goto(pathToFileURL(resolve('torchlight-depths.html')).href + query);
  return { browser, page, errors, state: () => page.evaluate(() => window.__game?.state()), act: (n, a) => page.evaluate(([n, a]) => window.__game.act(n, a), [n, a]) };
}
