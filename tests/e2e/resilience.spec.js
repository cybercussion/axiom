/**
 * Things that go wrong around the runtime: storage the browser refuses, a module that
 * does not arrive, a page left before it finished setting up, a deploy under an open tab.
 * Each was reproduced in a browser before it was fixed (external review, 2026-12).
 */
import { test, expect } from '@playwright/test';

const settled = async (page, tag) => {
  await page.evaluate(async () => { window.__axState ??= (await import('/src/core/state.js')).state; });
  await page.waitForFunction((t) => {
    const el = document.querySelector(`#app-container > ${t}`);
    return el?.shadowRoot?.childElementCount > 0 && window.__axState.get('transitioning') === false;
  }, tag);
};
const navigate = (page, path) => page.evaluate(async (p) => {
  const { router } = await import('/src/core/router.js');
  router.navigate(p);
}, path);
const open = async (page, path, tag) => { await page.goto(path); await settled(page, tag); };

/** From here on, count data-theme writes to elements that have left the page. */
const themeWritesToDetached = (page) => page.evaluate(() => {
  const hits = {};
  const set = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    if (name === 'data-theme' && !this.isConnected) hits[this.localName] = (hits[this.localName] ?? 0) + 1;
    return set.call(this, name, value);
  };
  const { __axState: state } = window;
  state.set('theme', state.get('theme') === 'dark' ? 'light' : 'dark');
  Element.prototype.setAttribute = set;
  return hits;
});

test('blocked web storage does not turn a valid route into the 404', async ({ page }) => {
  // What Firefox does with cookies blocked: reading the property itself throws.
  await page.addInitScript(() => {
    for (const name of ['sessionStorage', 'localStorage']) {
      Object.defineProperty(window, name, { get() { throw new DOMException('blocked', 'SecurityError'); } });
    }
  });
  await page.goto('/counter');
  await expect(page.locator('#app-container > counter-ui .count-display')).toBeAttached();
  expect(new URL(page.url()).pathname).toBe('/counter');
  await navigate(page, '/dashboard');
  await settled(page, 'dashboard-ui');
});

test('full session storage does not stop navigation', async ({ page }) => {
  await open(page, '/', 'home-ui');
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
  });
  await navigate(page, '/dashboard');
  await settled(page, 'dashboard-ui');
});

test("a page whose own import fails shows its fallback and the navigation commits", async ({ page }) => {
  await page.route('**/counter-api.js*', (r) => r.abort());
  await open(page, '/', 'home-ui');
  await navigate(page, '/counter');
  await settled(page, 'counter-ui');
  await expect(page.locator('counter-ui .axiom-component-error')).toHaveAttribute('role', 'alert');
});

test('the counter still counts, and shows the shared count when you come back', async ({ page }) => {
  await page.addInitScript(() => { Math.random = () => 0; }); // the mock API fails 1 in 10
  await open(page, '/counter', 'counter-ui');
  const shown = page.locator('counter-ui .count-display');
  await expect(shown).toHaveText('0');
  await page.locator('counter-ui #inc').click();
  await expect(shown).toHaveText('1');
  await navigate(page, '/dashboard');
  await settled(page, 'dashboard-ui');
  await navigate(page, '/counter');
  await settled(page, 'counter-ui');
  await expect(shown).toHaveText('1');
});

test('pages that have left the document stop following the theme', async ({ page }) => {
  await open(page, '/', 'home-ui');
  for (let i = 0; i < 3; i++) {
    await navigate(page, '/counter');
    await settled(page, 'counter-ui');
    await navigate(page, '/');
    await settled(page, 'home-ui');
  }
  expect(await themeWritesToDetached(page)).toEqual({});
});

test('a nav that was switched away stops following the theme', async ({ page }) => {
  await open(page, '/', 'home-ui');
  for (const style of ['sidebar', 'dock', 'sidebar', 'dock']) {
    await page.evaluate((s) => window.__axState.set('navStyle', s), style);
    await page.waitForFunction((s) => document.querySelector('nav-orchestrator').shadowRoot.querySelector(`nav-${s}`)?.shadowRoot.childElementCount > 0, style);
  }
  expect(await themeWritesToDetached(page)).toEqual({});
});

test('a nav removed while its stylesheet loads never subscribes', async ({ page }) => {
  await open(page, '/', 'home-ui');
  expect(await page.evaluate(async () => {
    await import('/src/features/navigation/nav-sidebar.js');
    const nav = document.createElement('nav-sidebar');
    document.body.append(nav);
    nav.remove();
    await new Promise((r) => setTimeout(r, 400));
    return nav.shadowRoot.childElementCount;
  })).toBe(0);
  expect(await themeWritesToDetached(page)).toEqual({});
});

test('a component moved while it sets up is not reported rendered until its new setup draws', async ({ page }) => {
  // Regression (found by a downstream project, 2026-12-15): the first, stale lifecycle resolved `rendered`
  // from its `finally`, so the router committed a page that had not drawn yet.
  await open(page, '/', 'home-ui');
  expect(await page.evaluate(async () => {
    const { BaseComponent } = await import('/src/shared/base-component.js');
    const gates = [];
    customElements.define('moved-while-setting-up', class extends BaseComponent {
      setup() { return new Promise((r) => gates.push(r)); }
      render() { this.shadowRoot.textContent = 'drawn'; }
    });
    const tick = () => new Promise((r) => setTimeout(r, 50));
    const el = document.createElement('moved-while-setting-up');
    let resolved = false;
    el.rendered.then(() => { resolved = true; });
    document.body.append(el);
    await tick();
    el.remove();
    document.body.append(el);
    await tick();
    gates[0]();                       // the stale lifecycle finishes setting up
    await tick();
    const early = resolved;
    gates[1]();                       // the live one finishes and draws
    await el.rendered;
    const drawn = el.shadowRoot.textContent;
    el.remove();
    return { gates: gates.length, early, drawn };
  })).toEqual({ gates: 2, early: false, drawn: 'drawn' });
});

test('signing in after leaving /login early does not pull you off your page', async ({ page }) => {
  let release;
  const held = new Promise((r) => { release = r; });
  let asked;
  const requested = new Promise((r) => { asked = r; });
  await page.route('**/login.css*', async (r) => { asked(); await held; await r.continue(); });
  await open(page, '/', 'home-ui');
  await navigate(page, '/login');
  await requested;
  await navigate(page, '/dashboard');
  await settled(page, 'dashboard-ui');
  const loaded = page.waitForResponse('**/login.css*');
  release();
  await loaded;
  await page.waitForTimeout(200);
  await page.evaluate(() => window.__axState.set('user', { name: 'x' }));
  await page.waitForTimeout(300);
  expect(new URL(page.url()).pathname).toBe('/dashboard');
});

// A deploy under an open tab, as the tab sees it: the shell is the old build, the first
// request for a lazy route returns the new one, which imports ITS state module.
const nextBuild = async (route) => {
  const res = await route.fetch();
  await route.fulfill({ response: res, body: (await res.text()).replace("'@state'", "'/src/core/state.js?v=next'") });
};

test('a page from a newer build is loaded whole, never beside a second store', async ({ page }) => {
  await open(page, '/', 'home-ui');
  await page.evaluate(() => { window.__oldDocument = true; });
  // One-shot by hand, not `{ times: 1 }`: an expiring route turns interception off as its
  // handler returns, which is the moment counter.js asks for state.js?v=next. ~1 in 10
  // runs under load, that request was paused and never released (Playwright 1.63, Chromium).
  let served = 0;
  await page.route('**/features/counter/counter.js*', (route) => (served++ ? route.continue() : nextBuild(route)));
  await navigate(page, '/counter');
  await page.waitForFunction(() => !window.__oldDocument);
  await settled(page, 'counter-ui');
  expect(new URL(page.url()).pathname).toBe('/counter');
});

test('a mismatch a reload does not cure is reloaded once, then shown', async ({ page }) => {
  await open(page, '/', 'home-ui');
  let documents = 0;
  page.on('request', (r) => { if (r.isNavigationRequest()) documents++; });
  await page.route('**/features/counter/counter.js*', nextBuild);
  await navigate(page, '/counter');
  await expect(page.locator('#app-container > counter-ui .count-display')).toHaveText('0');
  await page.waitForTimeout(800);
  expect(documents).toBe(1);
  // Nor later: a project whose copies never match must not reload on every visit.
  await page.evaluate(() => { const real = Date.now; Date.now = () => real() + 3_600_000; });
  await navigate(page, '/dashboard');
  await expect(page.locator('#app-container > dashboard-ui')).toBeAttached();
  await navigate(page, '/counter');
  await expect(page.locator('#app-container > counter-ui .count-display')).toHaveText('0');
  await page.waitForTimeout(500);
  expect(documents).toBe(1);
});

test('a form reset restores every control to what the page declared', async ({ page }) => {
  await open(page, '/components', 'components-ui');
  const result = await page.evaluate(async () => {
    await Promise.all(['checkbox', 'toggle', 'stepper', 'slider', 'knob', 'dipswitch'].map((n) => import(`/src/shared/controls/ax-${n}.js`)));
    const form = document.createElement('form');
    form.innerHTML = `
      <ax-checkbox name="check"></ax-checkbox><ax-checkbox name="checkOn" checked></ax-checkbox>
      <ax-toggle name="toggle"></ax-toggle><ax-toggle name="toggleOn" checked></ax-toggle>
      <ax-stepper name="step" value="20"></ax-stepper><ax-stepper name="stepBare" min="5"></ax-stepper>
      <ax-slider name="slide" value="20"></ax-slider><ax-knob name="knob" value="20"></ax-knob>
      <ax-dipswitch name="dip" switches="a,b" on="b"></ax-dipswitch>`;
    document.body.append(form);
    await Promise.all([...form.children].map((c) => c.rendered));
    const data = () => Object.fromEntries(new FormData(form));
    const initial = data();
    for (const c of form.children) {
      if (c.localName === 'ax-dipswitch') c.shadowRoot.querySelectorAll('ax-toggle').forEach((t) => t.shadowRoot.querySelector('button').click());
      else if ('checked' in c) c.checked = !c.checked;
      else c.value = 33;
    }
    const edited = data();
    form.reset();
    return { initial, edited, reset: data(), shown: form.querySelector('ax-slider').shadowRoot.querySelector('input').value };
  });
  expect(result.initial).toEqual({ checkOn: 'on', toggleOn: 'on', step: '20', stepBare: '5', slide: '20', knob: '20', dip: '{"a":false,"b":true}' });
  expect(result.edited).toEqual({ check: 'on', toggle: 'on', step: '33', stepBare: '33', slide: '33', knob: '33', dip: '{"a":true,"b":false}' });
  expect(result.reset).toEqual(result.initial);
  expect(result.shown).toBe('20');
});

test.describe('with reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test('nothing on the showcase loops', async ({ page }) => {
    await open(page, '/components', 'components-ui');
    const looping = await page.evaluate(async () => {
      await Promise.all(['progress', 'skeleton', 'led', 'gauge'].map((n) => import(`/src/shared/controls/ax-${n}.js`)));
      document.body.insertAdjacentHTML('beforeend', '<ax-progress indeterminate></ax-progress><ax-skeleton></ax-skeleton><ax-led pulse status="active"></ax-led>');
      await new Promise((r) => setTimeout(r, 300));
      const names = [];
      const visit = (root) => root.querySelectorAll('*').forEach((el) => {
        for (const a of el.getAnimations()) if (a.effect.getTiming().iterations === Infinity) names.push(`${el.localName}: ${a.animationName}`);
        for (const pseudo of ['::before', '::after']) {
          const s = getComputedStyle(el, pseudo);
          if (s.content !== 'none' && s.animationName !== 'none' && s.animationIterationCount === 'infinite') names.push(`${el.localName}${pseudo}: ${s.animationName}`);
        }
        if (el.shadowRoot) visit(el.shadowRoot);
      });
      visit(document);
      return [...new Set(names)];
    });
    expect(looping).toEqual([]);
  });
});
