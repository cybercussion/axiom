/**
 * Project Axiom: Focus Walker
 *
 * Manages sequential Tab navigation across Shadow DOM boundaries.
 * Safari doesn't natively handle Tab order through nested shadow roots,
 * so this module walks the full composed tree and steps programmatically.
 *
 * Usage: import '@core/focus-walker.js' — self-installs on load.
 */
import { nextIndex, pickModal, wraps } from './focus-order.js';

const TABBABLE = [
  'a[href]:not([tabindex="-1"])',
  'button:not([disabled]):not([tabindex="-1"])',
  'input:not([disabled]):not([type="hidden"]):not([tabindex="-1"])',
  'select:not([disabled]):not([tabindex="-1"])',
  'textarea:not([disabled]):not([tabindex="-1"])',
  '[tabindex]:not([tabindex="-1"])',
  'details > summary:first-of-type',
  // A frame is one stop; its own document takes the next Tab. Only a frame with content:
  // an about:blank frame would be an empty stop.
  'iframe[srcdoc]:not([tabindex="-1"])',
  'iframe[src]:not([src=""]):not([src="about:blank"]):not([tabindex="-1"])'
].join(', ');

function isTabbable(el) {
  if (!(el instanceof HTMLElement)) return false;
  if (!el.matches(TABBABLE)) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  // Content of a closed <details> can't take focus: focus() would silently fail and
  // trap Tab on the element before it. Computed display/size below don't catch this.
  if (el.checkVisibility && !el.checkVisibility()) return false;
  const s = getComputedStyle(el);
  if (s.display === 'none' || s.visibility === 'hidden') return false;
  // Skip zero-size elements (off-screen honeypots, collapsed containers)
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

/** Child elements in the composed tree: a slot's assigned content, a host's shadow tree. */
function composedChildren(node) {
  if (node instanceof HTMLSlotElement) return node.assignedElements({ flatten: true });
  return (node.shadowRoot ?? node).children;
}

/** Is `el` in the composed subtree of `root` (or `root` itself)? contains() stops at shadow roots and slots. */
function holds(root, el) {
  for (; el; el = el.assignedSlot ?? el.parentNode ?? el.host) if (el === root) return true;
  return false;
}

/** The subtree Tab stays in: an open modal dialog, else the page. */
function getScope(active) {
  const modals = [];
  (function find(node) {
    if (node instanceof HTMLDialogElement && node.open && node.matches(':modal')) modals.push(node);
    for (const child of composedChildren(node)) find(child);
  })(document.body);
  return modals[pickModal(modals.map((m) => holds(m, active)))] ?? document.body;
}

/**
 * Depth-first walk of the composed tree in scope. `order` is the tab order; `from` is where
 * `active` sits in it, tab stop or not (see nextIndex), or null if the walk did not meet it.
 */
function walkScope(active) {
  const scope = getScope(active);
  const order = [];
  let from = null;

  (function walk(node) {
    // Walking down from the scope covers inert on any ancestor, across hosts and slots.
    // A modal dialog escapes the inertness of its own ancestors, so starting there is right.
    if (node.hasAttribute('inert')) return;
    const at = order.length;
    if (isTabbable(node)) order.push(node);
    if (node === active) from = { at, onStop: order.length > at };
    for (const child of composedChildren(node)) walk(child);
  })(scope);

  return { scope, order, from };
}

function getTabOrder() {
  return walkScope(getDeepActiveElement()).order;
}

function getDeepActiveElement() {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) {
    active = active.shadowRoot.activeElement;
  }
  return active;
}

/**
 * Did target.focus() land? `:focus` also covers a delegatesFocus host (focus lands inside it)
 * and Safari naming another element as active; a host that held focus before has not moved it.
 */
function hasFocus(target, before) {
  return getDeepActiveElement() === target || (target.matches(':focus') && !holds(target, before));
}

/** Track last focused element so we can recover if activeElement chain breaks */
let _lastFocused = null;

/**
 * walkScope, with `from` at our last-known focused element when `active` does not say where the
 * reader is. `order` holds only what is in scope, so that is never one outside an open modal.
 */
function locate(active) {
  const { scope, order, from } = walkScope(active);
  // Nothing focused (body); or an element around our last one, not a stop itself: a click on
  // plain text focuses the nearest host or dialog, and Safari + delegatesFocus names the host
  // in place of the control inside it.
  const lost = !from || active === document.body || (!from.onStop && holds(active, _lastFocused));
  const last = lost ? order.indexOf(_lastFocused) : -1;
  if (last !== -1) return { scope, order, from: { at: last, onStop: true } };
  return { scope, order, from: active === document.body ? null : from };
}

/**
 * A frame cannot draw a ring around itself, and once focus is in its document the engines
 * disagree on :focus and :focus-within for the <iframe>. Mark it while focus is in it. Not on
 * the frame's blur: Firefox does not fire it when focus comes back to the page. Only a Tab the
 * walker lands marks it, never a click or script focus: the same rule as :focus-visible.
 */
let _markedFrame = null;
function markFrame(frame) {
  _markedFrame?.removeAttribute('data-ax-focus');
  _markedFrame = frame;
  frame.setAttribute('data-ax-focus', '');
}
function unmarkFrame() {
  if (!_markedFrame || getDeepActiveElement() === _markedFrame) return;
  _markedFrame.removeAttribute('data-ax-focus');
  _markedFrame = null;
}

function onTab(e) {
  if (e.key !== 'Tab' || e.defaultPrevented) return;

  const active = getDeepActiveElement();
  let { scope, order, from } = locate(active);
  // Still unknown: come in at the edge the key comes from. That step never wraps, so a frame the
  // browser just entered (Safari leaves its body active) is walked, not left again at once.
  from ??= { at: e.shiftKey ? order.length : 0, onStop: false };
  const start = from;
  let walkedAgain = false;

  // An element can refuse focus (a button in a disabled fieldset): go on to the next, once
  // round at most. If none takes it, the key is left to the browser.
  for (let tries = order.length; tries > 0; tries--) {
    // In a frame (an LMS page) the browser must be able to take Tab out at both ends. The next
    // way in starts fresh, at either end.
    if (scope === document.body && window.self !== window.top && wraps(order.length, from, e.shiftKey)) {
      _lastFocused = null;
      return;
    }

    const target = order[nextIndex(order.length, from, e.shiftKey)];
    target.focus();
    from = { at: order.indexOf(target), onStop: true };

    // A blur handler re-rendered the target away: walk again from where the key was pressed,
    // or from the same count of stops if that went too. Once, or a handler could hold us here.
    if (!target.isConnected && !walkedAgain) {
      walkedAgain = true;
      ({ scope, order, from } = locate(active));
      if (!from || !active?.isConnected) from = start;
      tries = order.length + 1;
    }

    // A focus handler may have sent focus on to another stop: that is done too.
    const now = getDeepActiveElement();
    const landed = hasFocus(target, active) ? target : now !== active && order.includes(now) ? now : null;
    if (landed) {
      e.preventDefault();
      _lastFocused = landed;
      if (landed instanceof HTMLIFrameElement) markFrame(landed);
      return;
    }
  }
}

// Self-install
document.addEventListener('keydown', onTab, true);
/**
 * A frame that took focus without the walker (a click, the frame focusing itself) becomes the
 * last stop, so a Tab after focus falls back to the page resumes after it instead of at a stale
 * stop. Chromium and WebKit report that only as a window blur; Firefox tells the page nothing.
 */
function noteFrame() {
  const active = getDeepActiveElement();
  if (active instanceof HTMLIFrameElement) _lastFocused = active;
  unmarkFrame();
}
document.addEventListener('focusin', unmarkFrame, true);
// Focus leaving a frame by the frame's own keys for a control in a shadow root fires no focusin
// here (Chromium, WebKit): only a window focus, and activeElement names the frame until the
// next task.
window.addEventListener('focus', () => setTimeout(unmarkFrame, 0));
window.addEventListener('blur', noteFrame);

export { getTabOrder, getDeepActiveElement };
