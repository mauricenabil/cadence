// Small DOM helpers. Text is always inserted as text nodes, never as HTML.
import { ICONS } from './icon-data.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

export function h(tag, props = {}, ...children) {
  const isSvg = tag.startsWith('svg:');
  const el = isSvg ? document.createElementNS(SVG_NS, tag.slice(4)) : document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.setAttribute('class', value);
    else if (key === 'style') for (const [prop, v] of Object.entries(value)) el.style.setProperty(prop, v);
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key.startsWith('on')) el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (!isSvg && key in el && typeof value !== 'string') el[key] = value;
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

export function icon(name, size = 18) {
  return h(
    'svg:svg',
    {
      viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor',
      'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'icon',
    },
    ICONS[name].map(([tag, attrs]) => h(`svg:${tag}`, attrs)),
  );
}

export function button(label, onClick, { kind = 'ghost', iconName, key, disabled, title } = {}) {
  return h(
    'button',
    { type: 'button', class: `btn btn-${kind}`, onClick, disabled, title, dataset: key ? { key } : undefined },
    iconName ? icon(iconName, 16) : null,
    label,
  );
}

export function iconButton(iconName, label, onClick, { key, disabled, pressed, className = '' } = {}) {
  return h(
    'button',
    {
      type: 'button', class: `icon-btn ${className}`, 'aria-label': label, title: label, onClick, disabled,
      'aria-pressed': pressed === undefined ? undefined : String(pressed), dataset: key ? { key } : undefined,
    },
    icon(iconName, 16),
  );
}

export function toast(message, { actionLabel, onAction, duration = 4000 } = {}) {
  const region = document.getElementById('toasts');
  const node = h('div', { class: 'toast' }, h('span', {}, message));
  if (actionLabel) {
    node.append(
      button(actionLabel, async () => {
        node.remove();
        await onAction();
      }, { kind: 'link' }),
    );
    duration = Math.max(duration, 10000);
  }
  region.append(node);
  setTimeout(() => node.remove(), duration);
}

/**
 * Modal dialog. `build(close)` returns the content; the promise resolves with the value
 * passed to close(), or null when dismissed with Escape.
 */
export function openDialog(title, build) {
  return new Promise((resolve) => {
    let result = null;
    const dialog = h('dialog', { class: 'dialog', 'aria-label': title });
    const close = (value = null) => {
      result = value;
      dialog.close();
    };
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(result);
    });
    dialog.append(h('h2', {}, title), h('div', { class: 'dialog-body' }, build(close)));
    document.body.append(dialog);
    dialog.showModal();
  });
}

export const dialogActions = (...buttons) => h('div', { class: 'dialog-actions' }, buttons);

export function confirmDialog({ title, message, confirmLabel, danger = false }) {
  return openDialog(title, (close) => [
    h('p', {}, message),
    dialogActions(
      button('Cancel', () => close(false)),
      button(confirmLabel, () => close(true), { kind: danger ? 'danger' : 'primary' }),
    ),
  ]);
}

export function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = h('a', { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
