/**
 * Keyboard focus in a real browser: focus-walker.js owns Tab app-wide (Safari does not
 * walk nested shadow roots), and axiom-modal owns its own close. Ported from a downstream
 * app's fixes (focus-walker + focus-order, modal close guard), 2026-12.
 */
import { test, expect } from '@playwright/test';

const settled = async (page, tag) => {
  await page.evaluate(async () => { window.__axState ??= (await import('/src/core/state.js')).state; });
  await page.waitForFunction((t) => {
    const el = document.querySelector(`#app-container > ${t}`);
    return el?.shadowRoot?.childElementCount > 0 && window.__axState.get('transitioning') === false;
  }, tag);
};

/** id of the deepest focused element, through shadow roots. */
const focusedId = (page) => page.evaluate(() => {
  let a = document.activeElement;
  while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
  return a?.id || a?.localName || null;
});

/** Is the deepest focused element inside #id, across shadow and slot boundaries? */
const focusInside = (page, id) => page.evaluate((hostId) => {
  let a = document.activeElement;
  while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
  for (let n = a; n; n = n.assignedSlot ?? n.parentNode ?? n.host) if (n.id === hostId) return true;
  return false;
}, id);

const home = async (page) => {
  await page.goto('/');
  await settled(page, 'home-ui');
};

const openModal = async (page) => {
  await page.evaluate(async () => {
    await import('/src/shared/modal.js');
    const m = document.createElement('axiom-modal');
    m.id = 'pm';
    m.innerHTML = '<p>Delete it?</p><button slot="actions" id="cancel">Cancel</button><button slot="actions" id="del">Delete</button>';
    document.body.append(m);
    window.__deletes = 0;
    m.querySelector('#del').addEventListener('click', () => window.__deletes++);
  });
  // The dialog exists once the component has rendered; open() before that is a no-op.
  await page.waitForFunction(() => document.getElementById('pm')?.shadowRoot?.querySelector('dialog'));
  await page.evaluate(() => document.getElementById('pm').open());
  await expect(page.locator('#pm')).toHaveAttribute('open', '');
};

test('Tab stays inside an open modal and reaches its actions', async ({ page }) => {
  await home(page);
  await openModal(page);
  const seen = new Set();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    expect(await focusInside(page, 'pm')).toBe(true);
    seen.add(await focusedId(page));
  }
  expect(seen).toContain('cancel');
  expect(seen).toContain('del');
});

test('Escape then Enter during the close fade does not confirm the action', async ({ page }) => {
  await home(page);
  await openModal(page);
  await page.locator('#del').focus();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  await expect(page.locator('#pm')).not.toHaveAttribute('open');
  expect(await page.evaluate(() => window.__deletes)).toBe(0);
});

test('Tab from a heading focused by code goes to the next stop after it', async ({ page }) => {
  await home(page);
  await page.evaluate(() => {
    const d = document.createElement('div');
    d.innerHTML = '<button id="b1">1</button><h2 id="h" tabindex="-1">Heading</h2><button id="b2">2</button><button id="b3">3</button>';
    document.body.append(d);
    document.getElementById('h').focus();
  });
  await page.keyboard.press('Tab');
  expect(await focusedId(page)).toBe('b2');
  await page.keyboard.press('Shift+Tab');
  expect(await focusedId(page)).toBe('b1');   // the heading is not a stop
});

test('a modal title is text, never markup', async ({ page }) => {
  await home(page);
  const h2 = await page.evaluate(async () => {
    await import('/src/shared/modal.js');
    const m = document.createElement('axiom-modal');
    m.setAttribute('title', '<img src=x id=injected>');
    document.body.append(m);
    await new Promise((r) => requestAnimationFrame(r));
    const el = m.shadowRoot.querySelector('h2');
    return { text: el.textContent, injected: !!m.shadowRoot.getElementById('injected') };
  });
  expect(h2).toEqual({ text: '<img src=x id=injected>', injected: false });
});

// ---------------------------------------------------------------------------
// Frames (WCAG 2.1.1). The walker steps Tab itself, so an element its list does
// not name is unreachable by keyboard. A frame is one stop; the next Tab is the
// frame's own document, and Tab from its last control comes back to the page.
// The control in the frame is a text field: inside a frame the walker is not
// running, and WebKit's own Tab skips buttons (Safari's default). So is the
// stop after it: leaving the frame is the frame document's Tab, not ours.
// ---------------------------------------------------------------------------
const framePage = async (page) => {
  await home(page);
  await page.evaluate(() => {
    const d = document.createElement('div');
    d.innerHTML = '<input id="b1" aria-label="before">'
      + '<iframe id="blank" title="empty" width="200" height="40"></iframe>'
      + '<iframe id="fr" title="embedded" width="200" height="60" srcdoc="<input id=in aria-label=in>"></iframe>'
      + '<input id="b2" aria-label="after">';
    document.body.append(d);
  });
  await page.waitForFunction(() => document.getElementById('fr').contentDocument?.getElementById('in'));
  await page.locator('#b1').focus();
};
const inFrame = (page) => page.evaluate(() => document.getElementById('fr').contentDocument.activeElement?.id || null);

test('Tab reaches a frame, goes into it, and comes back out; an empty frame is no stop', async ({ page }) => {
  await framePage(page);
  await page.keyboard.press('Tab');
  expect(await focusedId(page)).toBe('fr');
  const ring = await page.evaluate(() => getComputedStyle(document.getElementById('fr')).outlineStyle);
  expect(ring, 'the focused frame shows where focus is').not.toBe('none');
  await page.keyboard.press('Tab');
  expect(await inFrame(page)).toBe('in');
  await page.keyboard.press('Tab');
  expect(await focusedId(page)).toBe('b2');
  expect(await page.locator('#fr').getAttribute('data-ax-focus'), 'the ring goes with focus').toBeNull();
});

test('Shift+Tab goes back through a frame to the stop before it: no trap', async ({ page }) => {
  await framePage(page);
  await page.locator('#b2').focus();
  const path = [];
  for (let i = 0; i < 4 && path.at(-1) !== 'b1'; i++) {
    await page.keyboard.press('Shift+Tab');
    const id = await focusedId(page);
    path.push(id === 'fr' ? `fr:${await inFrame(page) ?? 'body'}` : id);
  }
  expect(path.at(-1), `Shift+Tab path: ${path.join(' > ')}`).toBe('b1');
  expect(path.some((p) => p.startsWith('fr')), 'the frame is on the way back').toBe(true);
  await expect.poll(() => page.locator('#fr').getAttribute('data-ax-focus'), 'the ring goes with focus').toBeNull();
});

test('a frame inside a component shadow root gets the ring too', async ({ page }) => {
  await home(page);
  await page.evaluate(async () => {
    const { BaseComponent } = await import('/src/shared/base-component.js');
    customElements.define('frame-probe', class extends BaseComponent {
      render() {
        this.shadowRoot.innerHTML = '<input id="c1" aria-label="before"><iframe id="cf" title="embedded" srcdoc="<input id=in aria-label=in>"></iframe>';
      }
    });
    document.body.append(document.createElement('frame-probe'));
  });
  await page.waitForFunction(() => document.querySelector('frame-probe')?.shadowRoot?.getElementById('cf')?.contentDocument?.getElementById('in'));
  await page.locator('frame-probe #c1').focus();
  await page.keyboard.press('Tab');
  expect(await focusedId(page)).toBe('cf');
  const ring = await page.evaluate(() => getComputedStyle(document.querySelector('frame-probe').shadowRoot.getElementById('cf')).outlineStyle);
  expect(ring).not.toBe('none');
  // Out again by the frame's own keys, both ways: the ring must not stay behind.
  await page.keyboard.press('Tab');     // into the frame's field
  await page.keyboard.press('Shift+Tab');   // the frame's own Shift+Tab takes focus back out
  const marked = () => page.evaluate(() => document.querySelector('frame-probe').shadowRoot.getElementById('cf').hasAttribute('data-ax-focus'));
  await expect.poll(async () => `${await focusedId(page)} marked:${await marked()}`).toBe('c1 marked:false');
});

// ---------------------------------------------------------------------------
// Gaps named in the downstream review of this port.
// ---------------------------------------------------------------------------
test('Tab skips the content of a closed <details> instead of sticking before it', async ({ page }) => {
  await home(page);
  await page.evaluate(() => {
    const d = document.createElement('div');
    d.innerHTML = '<button id="d1">1</button><details><summary id="sm">More</summary><button id="hid">hidden</button></details><button id="d2">2</button>';
    document.body.append(d);
    document.getElementById('d1').focus();
  });
  await page.keyboard.press('Tab');
  expect(await focusedId(page)).toBe('sm');
  await page.keyboard.press('Tab');
  expect(await focusedId(page)).toBe('d2');
});

test('Enter in a form during the close fade does not submit it (implicit submission, no click)', async ({ page }) => {
  await home(page);
  await page.evaluate(async () => {
    await import('/src/shared/modal.js');
    const m = document.createElement('axiom-modal');
    m.id = 'fm';
    m.innerHTML = '<form id="f"><input id="t" aria-label="name"></form>';
    document.body.append(m);
    window.__submits = 0;
    // Counts a submit the guard let through; preventDefault keeps the page for the assertion.
    m.querySelector('#f').addEventListener('submit', (e) => { e.preventDefault(); window.__submits++; });
  });
  await page.waitForFunction(() => document.getElementById('fm')?.shadowRoot?.querySelector('dialog'));
  await page.evaluate(() => document.getElementById('fm').open());
  await expect(page.locator('#fm')).toHaveAttribute('open', '');
  await page.locator('#t').focus();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  await expect(page.locator('#fm')).not.toHaveAttribute('open');
  expect(await page.evaluate(() => window.__submits)).toBe(0);
});

test('after a click into a frame, Tab from the page resumes after the frame', async ({ page, browserName }) => {
  // The setup needs focus moved from the frame back to the page's body by script, and WebKit
  // keeps it on the frame whatever the page calls (blur(), body.focus()).
  test.skip(browserName === 'webkit', 'WebKit will not let script return focus from a frame to the body');
  // Measured: Firefox fires no window blur and no focusin on the page when a click focuses a
  // frame, so the page cannot know. Known gap, not a pass.
  test.fixme(browserName === 'firefox', 'Firefox gives the page no event when a click focuses a frame');
  await framePage(page);
  await page.frameLocator('#fr').locator('#in').click();
  expect(await focusedId(page)).toBe('fr');
  await page.evaluate(() => document.activeElement.blur());   // focus falls back to the page
  await page.keyboard.press('Tab');
  expect(await focusedId(page)).toBe('b2');
});

test('on a phone the modal stacks its actions in Tab order, leaves the body alone, and gives the close a 44px target', async ({ page }) => {
  // Regression (found by a downstream project, 2026-12-28): the footer used column-reverse, so the
  // visual order ran opposite to Tab order (WCAG 2.4.3); `::slotted(*)` also stretched body content.
  await page.setViewportSize({ width: 400, height: 800 });
  await home(page);
  await page.evaluate(async () => {
    await import('/src/shared/modal.js');
    const m = document.createElement('axiom-modal');
    m.id = 'pm';
    m.innerHTML = '<button id="inbody">In body</button><button slot="actions" id="cancel">Cancel</button><button slot="actions" id="del">Delete</button>';
    document.body.append(m);
  });
  await page.waitForFunction(() => document.getElementById('pm')?.shadowRoot?.querySelector('dialog'));
  await page.evaluate(() => document.getElementById('pm').open());
  await expect(page.locator('#pm')).toHaveAttribute('open', '');
  const box = async (sel) => page.locator(sel).boundingBox();
  const cancel = await box('#cancel'), del = await box('#del'), inbody = await box('#inbody');
  expect(cancel.y).toBeLessThan(del.y); // first in Tab order is first on screen
  expect(inbody.width).toBeLessThan(cancel.width); // body content keeps its own width
  // Layout size, not the box on screen: the dialog is still scaling in from its open transition.
  const close = await page.locator('#pm').evaluate((m) => {
    const b = m.shadowRoot.querySelector('.close-btn');
    return { width: b.offsetWidth, height: b.offsetHeight };
  });
  expect(close.width).toBeGreaterThanOrEqual(44);
  expect(close.height).toBeGreaterThanOrEqual(44);
});
