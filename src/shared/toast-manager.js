import { BaseComponent } from './base-component.js';
import { state } from '@state';

/** The types toast.css styles (state.js `Notification`); anything else shows as info. */
const TYPES = new Set(['info', 'success', 'warning', 'error']);

class ToastManager extends BaseComponent {
  constructor() {
    super();
    this._activeToasts = new Map();
  }

  async setup() {
    const cssPath = new URL('./styles/toast.css', import.meta.url).href;
    await this.addExternalStyles(cssPath);

    this.subscribe('notifications', (list) => {
      this.render(list || []);
    });
  }

  connectedCallback() {
    super.connectedCallback();
  }

  createToastElement(note) {
    const el = document.createElement('div');
    // An allowlist, not the raw type: 'info exiting' would add the exit class and hide the toast.
    el.className = `toast ${TYPES.has(note.type) ? note.type : 'info'}`;
    el.dataset.id = note.id;
    // textContent, never markup. notify() is public API: a consumer passing an
    // API error message or anything URL-derived must get text on screen, not a
    // parsed and executed fragment. This was the one HTML sink every caller of
    // notify() shared.
    const message = document.createElement('span');
    message.className = 'message';
    message.textContent = String(note.message ?? '');

    const close = document.createElement('button');
    close.className = 'close-btn';
    close.setAttribute('aria-label', 'Close');
    close.textContent = '\u00d7';
    close.onclick = () => state.dismissToast(note.id);

    el.append(message, close);
    return el;
  }

  render(notifications) {
    // Fallback if called without args
    if (!notifications) notifications = state.get('notifications') || [];

    // Ensure container
    let container = this.shadowRoot.querySelector('.toast-container');
    if (!container) {
      container = document.createElement('div');
      container.className = 'toast-container';
      container.setAttribute('role', 'status');
      container.setAttribute('aria-live', 'polite');
      this.shadowRoot.appendChild(container);
    }

    // 1. Reconciliation: Remove Stale
    const newIds = new Set(notifications.map(n => n.id));

    for (const [id, el] of this._activeToasts.entries()) {
      if (!newIds.has(id)) {
        // Flag it in the Map immediately so 'render' stops caring about it
        this._activeToasts.delete(id);

        // Trigger the CSS-driven exit
        el.classList.add('exiting');

        // Pure DOM cleanup
        el.addEventListener('animationend', () => {
          el.remove();
        }, { once: true }); // Crucial: prevents listener stacking
      }
    }

    // 2. Reconciliation: Add New
    notifications.forEach(note => {
      if (!this._activeToasts.has(note.id)) {
        const el = this.createToastElement(note);
        this._activeToasts.set(note.id, el);
        container.appendChild(el);
      }
    });
  }
}

customElements.define('toast-manager', ToastManager);
