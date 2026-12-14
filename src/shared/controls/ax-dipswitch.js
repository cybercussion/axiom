/**
 * <ax-dipswitch> — hardware-style bank of labeled toggles.
 * switches="DEBUG,TRACE,MOCK" on="DEBUG"  →  vertical rockers, mono labels.
 */
import { BaseComponent } from '@shared/base-component.js';
import './ax-toggle.js';

const CSS = `
  :host { display: inline-flex; }
  .bank {
    display: inline-flex; gap: var(--space-2xs);
    padding: var(--space-xs) var(--space-s);
    background: var(--input-bg); border: 1px solid var(--input-border);
    border-radius: 8px;
  }
  .dip {
    display: flex; flex-direction: column; align-items: center;
    gap: var(--space-2xs); min-width: 44px;
  }
  .dip ax-toggle { rotate: -90deg; margin: 6px 0; }
  .dip .dip-label {
    font-family: var(--font-mono); font-size: var(--text-xs);
    letter-spacing: 0.08em; text-transform: uppercase;
    color: var(--color-muted); user-select: none;
  }
  /* ===== surface="neu" — rocker bank: caps TILT on a pivot instead of sliding ===== */
  :host([surface="neu"]) .bank {
    background: var(--neu-surface-deep); border: none;
    box-shadow: var(--neu-well); border-radius: 12px;
    padding: var(--space-s) var(--space-m);
  }
  /* Rockers do not slide — drop the -90° slide rotation, tilt instead. */
  :host([surface="neu"]) .dip ax-toggle { rotate: none; margin: 0; }
  /* The slide-switch variant sizes its key 72px wide — rockers are compact;
     override the part so the bank doesn't balloon. */
  :host([surface="neu"]) .dip ax-toggle::part(button) {
    min-width: 44px; min-height: 48px; perspective: 70px;
  }
  :host([surface="neu"]) .dip ax-toggle::part(track) {
    width: 26px; height: 40px; border-radius: 6px;
    background: var(--neu-face);
    box-shadow: var(--neu-raised-sm),
      inset 0 -10px 8px -8px var(--neu-dark),
      inset 0 10px 8px -8px var(--neu-light);
    transform: rotateX(-14deg);
    transition: transform var(--duration-base) var(--ease-spring),
      box-shadow var(--duration-fast) var(--ease-out-soft);
  }
  :host([surface="neu"]) .dip ax-toggle[checked]::part(track) {
    transform: rotateX(14deg);
    box-shadow: var(--neu-raised-sm),
      inset 0 10px 8px -8px var(--neu-dark),
      inset 0 -10px 8px -8px var(--neu-light);
  }
  /* Thumb becomes the ON indicator dot at the cap's top edge.
     !important is required here: ::part() rules cannot out-specify the toggle's
     internal :active state rules across the shadow boundary, and the LED dot
     must stay inert (no slide travel, no press flash) in the rocker context. */
  :host([surface="neu"]) .dip ax-toggle::part(thumb) {
    width: 6px; height: 6px; left: calc(50% - 3px); top: 8px;
    background: var(--color-muted); transform: none !important; box-shadow: none !important; opacity: 0.4;
    transition: background var(--duration-fast) var(--ease-out-soft),
      opacity var(--duration-fast) var(--ease-out-soft),
      box-shadow var(--duration-fast) var(--ease-out-soft);
  }
  :host([surface="neu"]) .dip ax-toggle[checked]::part(thumb) {
    transform: none !important;
    background: var(--accent-glow); opacity: 1;
    box-shadow: 0 0 6px var(--accent-glow) !important;
  }
`;

export class AxDipswitch extends BaseComponent {
  static formAssociated = true;

  constructor() {
    super();
    this._internals = this.attachInternals();
    this.addStyles(CSS);
    this.shadowRoot.addEventListener('change', e => {
      const toggle = e.target.closest?.('ax-toggle') || e.target;
      if (toggle.tagName !== 'AX-TOGGLE') return;
      e.stopPropagation();
      this._internals.setFormValue(JSON.stringify(this.value));
      this.dispatchEvent(new CustomEvent('change', {
        bubbles: true, composed: true,
        detail: { label: toggle.dataset.label, checked: toggle.checked, value: this.value }
      }));
    });
  }

  get value() {
    const map = {};
    this.shadowRoot.querySelectorAll('ax-toggle').forEach(t => {
      map[t.dataset.label] = t.checked;
    });
    return map;
  }

  // Programmatic set — intentionally silent (no change event), matching native input semantics.
  setAll(map, { stagger = 40 } = {}) {
    let i = 0;
    this.shadowRoot.querySelectorAll('ax-toggle').forEach(t => {
      const target = Boolean(map[t.dataset.label]);
      if (t.checked !== target) setTimeout(() => { t.checked = target; }, i++ * stagger);
    });
    setTimeout(() => this._internals.setFormValue(JSON.stringify(this.value)), i * stagger + 1);
  }

  /** The `on` attribute is the default; edits live on the toggles, never on it. */
  formResetCallback() {
    const on = new Set((this.getAttribute('on') || '').split(',').map(s => s.trim()));
    this.shadowRoot.querySelectorAll('ax-toggle').forEach(t => { t.checked = on.has(t.dataset.label); });
    this._internals.setFormValue(JSON.stringify(this.value));
  }

  render() {
    const labels = (this.getAttribute('switches') || '').split(',').map(s => s.trim()).filter(Boolean);
    const on = new Set((this.getAttribute('on') || '').split(',').map(s => s.trim()));
    this.shadowRoot.innerHTML = `
      <div class="bank" part="bank" role="group" aria-label="${this._esc(this.getAttribute('label') || 'DIP switches')}">
        ${labels.map(l => `
          <div class="dip">
            <ax-toggle data-label="${this._esc(l)}" label="${this._esc(l)}" ${on.has(l) ? 'checked' : ''}${this.getAttribute('surface') === 'neu' ? ' surface="neu"' : ''}></ax-toggle>
            <span class="dip-label">${this._esc(l)}</span>
          </div>`).join('')}
      </div>`;
    this._internals.setFormValue(JSON.stringify(this.value));
  }
}

customElements.define('ax-dipswitch', AxDipswitch);
