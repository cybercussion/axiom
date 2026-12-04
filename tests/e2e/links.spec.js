/**
 * Which same-origin links the router takes, in a real browser. Links are placed inside a
 * shadow root: composedPath() made those interceptable (dec76fb), and with it every
 * same-origin path became the router's, routes or not. Relayed from a downstream app,
 * where download links rendered not-found for months.
 */
import { test, expect } from '@playwright/test';

const settled = async (page, tag) => {
  await page.evaluate(async () => { window.__axState ??= (await import('/src/core/state.js')).state; });
  await page.waitForFunction((t) => {
    const el = document.querySelector(`#app-container > ${t}`);
    return el?.shadowRoot?.childElementCount > 0 && window.__axState.get('transitioning') === false;
  }, tag);
};

/** On /dashboard, put a link (and an optional target) inside a shadow root and mark the document. */
const shadowLink = async (page, href, target) => {
  await page.goto('/dashboard');
  await settled(page, 'dashboard-ui');
  await page.evaluate(([h, t]) => {
    window.__sameDocument = true;
    const host = document.createElement('div');
    host.id = 'link-host';
    const root = host.attachShadow({ mode: 'open' });
    const a = Object.assign(document.createElement('a'), { id: 'probe', textContent: 'probe' });
    a.setAttribute('href', h);
    root.append(a);
    if (t) root.append(Object.assign(document.createElement('h2'), { id: t, textContent: 'target' }));
    document.body.append(host);
  }, [href, target]);
  return page.locator('#link-host').locator('#probe');
};
const sameDocument = (page) => page.evaluate(() => window.__sameDocument);

test('an absolute same-origin href to a route routes in-app', async ({ page, baseURL }) => {
  const link = await shadowLink(page, `${baseURL}/components`);
  await link.click();
  await expect(page.locator('#app-container > components-ui')).toBeAttached();
  expect(new URL(page.url()).pathname).toBe('/components');
  expect(await sameDocument(page)).toBe(true);
});

test('a same-origin file is left to the browser', async ({ page }) => {
  const link = await shadowLink(page, '/package.json');
  await link.click();
  await page.waitForURL('**/package.json');
  expect(await sameDocument(page), 'a full document load happened').toBeUndefined();
});

test('a hash-only href stays on the page it is on', async ({ page }) => {
  const link = await shadowLink(page, '#sec', 'sec');
  const entries = await page.evaluate(() => history.length);
  await link.click();
  await expect.poll(() => new URL(page.url()).hash).toBe('#sec');
  expect(new URL(page.url()).pathname).toBe('/dashboard');
  await expect(page.locator('#app-container > dashboard-ui')).toBeAttached();
  expect(await sameDocument(page)).toBe(true);
  expect(await page.evaluate(() => history.length)).toBe(entries);   // an anchor is not a page
});

test('navigate() to a file loads it instead of rendering not-found', async ({ page }) => {
  await page.goto('/dashboard');
  await settled(page, 'dashboard-ui');
  await page.evaluate(async () => {
    window.__sameDocument = true;
    const { router } = await import('/src/core/router.js');
    setTimeout(() => router.navigate('/package.json'));   // the load it starts ends this evaluate
  });
  await page.waitForURL('**/package.json');
  expect(await sameDocument(page), 'a full document load happened').toBeUndefined();
});
