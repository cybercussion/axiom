/**
 * Project Axiom: Focus Order
 * The choices focus-walker.js makes on a Tab press, without the DOM.
 */

/** One step from a position, before wrapping: -1 or `length` is past an end. */
const step = ({ at, onStop }, back) => (back ? at - 1 : at + (onStop ? 1 : 0));

/**
 * Index of the next tab stop, wrapping at both ends; -1 when there are no stops.
 * @param {number} length how many tab stops there are
 * @param {{at: number, onStop: boolean}} from `at` stops come before the position, and
 *   `onStop` says whether it is itself the stop at that index
 * @param {boolean} back Shift+Tab
 */
export function nextIndex(length, from, back) {
  if (!length) return -1;
  return (step(from, back) + length) % length;
}

/** Does that step go past an end? Same arguments as nextIndex. */
export function wraps(length, from, back) {
  const next = step(from, back);
  return next < 0 || next >= length;
}

/**
 * Which open modal owns Tab; -1 when none is open.
 * The one holding the active element, and the inner one when they are nested. Otherwise
 * the last in composed order: the DOM does not say which modal was opened last.
 * @param {boolean[]} holdsActive one per open modal, in composed order
 */
export function pickModal(holdsActive) {
  const i = holdsActive.lastIndexOf(true);
  return i === -1 ? holdsActive.length - 1 : i;
}
