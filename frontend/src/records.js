import { icon } from './ui.js';

// Only glyph names and tone names are supplied by the view. Values are escaped here.
export function records(esc) {
  const badge = (text, tone = 'neutral') => `<span class="state state-${tone}">${esc(text)}</span>`;
  const chips = (values) =>
    `<span class="chip-set">${values.map((value) => `<span>${esc(value)}</span>`).join('')}</span>`;
  const facts = (rows) =>
    `<dl class="record-facts">${rows.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value ?? '—')}</dd></div>`).join('')}</dl>`;
  const metrics = (items, layout = '') =>
    `<dl class="metrics ${layout}">${items.map(([title, value, glyph, tone = 'blue']) => `<div class="metric metric-${tone}"><dt>${icon(glyph)}${esc(title)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`;
  const person = (name, caption) =>
    `<span class="person"><span class="initials" aria-hidden="true">${esc(
      String(name ?? '')
        .trim()
        .split(/\s+/)
        .slice(-2)
        .map((w) => w.charAt(0))
        .join('')
        .toUpperCase(),
    )}</span><span><strong>${esc(name)}</strong><small>${esc(caption)}</small></span></span>`;
  const progress = (value, max, label) =>
    `<div class="fraction"><span>${esc(value)} / ${esc(max)}</span>${Number(max) > 0 ? `<progress aria-label="${esc(label)}" value="${esc(value)}" max="${esc(max)}"></progress>` : ''}</div>`;
  return { badge, chips, facts, metrics, person, progress };
}

export const shortDate = (value, withTime = true) =>
  value
    ? new Date(value).toLocaleString('vi-VN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
      })
    : '—';
