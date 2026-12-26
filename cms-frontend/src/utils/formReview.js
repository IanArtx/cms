// ============================================================
// READING A FORM FOR THE FINAL CHECK (v1.98.0)
//
// Turns whatever is on a form into rows of { label, value } exactly as
// the person sees them: names instead of numbers behind a list, dates
// written out, files by name. Used by components/common/RecordReview.jsx
// for every form in the system, so no page has to list its own fields.
//
// A page can help with:
//   data-no-review          on a form (or a part of it) — leave it out
//   data-review-label="…"   on a field — the name to show
//   data-review-note        on any element — its text is shown as a line
//                           (e.g. an amount the page works out)
// ============================================================

import { formatDate } from './helpers';

const clean = (t) => String(t || '').replace(/\s+/g, ' ').trim();
const tidyLabel = (t) => clean(t).replace(/\s*\*\s*$/, '').replace(/\s*[:：]\s*$/, '').replace(/\s*\*\s*/g, ' ').trim();
const visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);

// The text of an element without the text of the fields inside it.
const ownText = (el) => {
    const copy = el.cloneNode(true);
    copy.querySelectorAll('input, select, textarea, button, option, svg, [data-no-review]').forEach((x) => x.remove());
    // a name with an explanation under it: only the name (first line)
    copy.querySelectorAll('p, div, br, small, li, [class*="text-xs"], [class*="block"], [class*="text-gray-4"], [class*="font-normal"]').forEach((x) => { x.before('\n'); x.after('\n'); });
    return copy.textContent.split('\n').map(clean).find((t) => t && t !== '*') || '';
};

const FIELD = 'input, select, textarea';

const labelOf = (el, root) => {
    const given = el.closest('[data-review-label]');
    if (given) return given.getAttribute('data-review-label');
    // a table: "row — column"
    const cell = el.closest('td');
    if (cell) {
        const row = cell.closest('tr');
        const head = cell.closest('table')?.querySelectorAll('thead th')[cell.cellIndex];
        const first = Array.from(row.cells).map(ownText).find((t) => t.length > 1);
        const parts = [first, head && clean(head.textContent)].filter(Boolean);
        if (parts.length) return parts.join(' — ');
    }
    if (el.labels && el.labels.length) {
        const t = tidyLabel(ownText(el.labels[0]));
        if (t) return t;
    }
    if (el.getAttribute('aria-label')) return tidyLabel(el.getAttribute('aria-label'));
    // the label written above the field
    let node = el;
    for (let i = 0; i < 4 && node && node !== root; i++) {
        let prev = node.previousElementSibling;
        while (prev) {
            if ((prev.matches('label, .label, legend') || prev.querySelector('label, .label')) && !prev.querySelector(FIELD)) {
                const t = tidyLabel(ownText(prev.matches('label, .label, legend') ? prev : prev.querySelector('label, .label')));
                if (t) return t;
            }
            prev = prev.previousElementSibling;
        }
        node = node.parentElement;
    }
    // a row such as "Mary Example  [ 500 ]": the words beside the field
    node = el.parentElement;
    for (let i = 0; i < 3 && node && node !== root; i++) {
        if (node.querySelectorAll('input:not([type=checkbox]):not([type=radio]), select, textarea').length === 1) {
            const t = tidyLabel(ownText(node));
            if (t && t.length <= 80) return t;
        }
        node = node.parentElement;
    }
    return tidyLabel(el.placeholder || el.name || '') || 'Field';
};

const numberText = (raw) => {
    const [whole, dec] = String(raw).split('.');
    if (!/^-?\d+$/.test(whole) || (dec !== undefined && !/^\d+$/.test(dec))) return String(raw);
    const d = dec === undefined ? undefined : dec.replace(/^(\d{2}\d*?)0+$/, '$1'); // 10.0000 → 10.00
    return Number(whole).toLocaleString('en-US') + (d !== undefined ? `.${d}` : '');
};
// ANNUALLY → Annually, PART_PAID → Part paid (short codes such as EUR stay)
const readable = (t) => (/^[A-Z]+(_[A-Z]+)*$/.test(t) && t.length > 4 ? t.charAt(0) + t.slice(1).toLowerCase().replace(/_/g, ' ') : t);

const valueOf = (el) => {
    const type = (el.type || '').toLowerCase();
    if (el.tagName === 'SELECT') {
        // "Select…" is empty; "Primary account (default)" is a real choice
        const picked = Array.from(el.selectedOptions || []).filter((o) => o.value !== '' || !/^\W*$|^\W*(select|choose|pick|please|none\b)|(\.\.\.|…)\s*$/i.test(o.textContent.trim()));
        return picked.map((o) => readable(clean(o.textContent))).join(', ');
    }
    if (type === 'password') return el.value ? '•'.repeat(8) : '';
    if (type === 'file') return Array.from(el.files || []).map((f) => `${f.name} (${f.size > 1048576 ? `${(f.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(f.size / 1024))} KB`})`).join(', ');
    if (type === 'date' && el.value) return formatDate(el.value);
    if (type === 'month' && el.value) return new Date(`${el.value}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    if (type === 'datetime-local' && el.value) return `${formatDate(el.value.slice(0, 10))}, ${el.value.slice(11, 16)}`;
    if (type === 'number' && el.value) return /\b(year|day)\b/i.test(labelOf(el, null)) ? el.value : numberText(el.value);
    return el.tagName === 'TEXTAREA' ? String(el.value || '').trim() : clean(el.value);
};

// The heading over a set of boxes to tick or choices.
const groupLabelOf = (el, root) => {
    let node = el.closest('label') || el;
    for (let i = 0; i < 6 && node && node !== root; i++) {
        let prev = node.previousElementSibling;
        while (prev) {
            if (prev.matches('label, .label, legend, p.font-medium, h3, h4') && !prev.querySelector(FIELD)) {
                const t = tidyLabel(ownText(prev));
                if (t) return t;
            }
            prev = prev.previousElementSibling;
        }
        node = node.parentElement;
    }
    return '';
};

export const readForm = (root) => {
    const rows = [];
    const ticks = new Map(); // heading → { on: [], off: n }
    const seenRadio = new Set();
    const nodes = root.querySelectorAll(`${FIELD}, [role=switch], [role=radio], button[aria-pressed], button[class*="w-11"][class*="rounded-full"], [data-review-note]`);
    nodes.forEach((el) => {
        if (el.closest('[data-no-review]') || !visible(el)) return;
        if (el.hasAttribute('data-review-note')) { rows.push({ note: true, value: clean(el.textContent) }); return; }
        const type = (el.type || '').toLowerCase();
        if (el.tagName === 'BUTTON') {
            const isSwitch = el.getAttribute('role') === 'switch' || /w-11/.test(el.className);
            if (isSwitch) {
                const on = el.hasAttribute('aria-checked') ? el.getAttribute('aria-checked') === 'true' : /bg-(primary|green|blue|emerald)-/.test(el.className);
                rows.push({ label: tidyLabel(el.getAttribute('aria-label') || ownText(el.parentElement)) || 'Setting', value: on ? 'Yes' : 'No' });
                return;
            }
            const chosen = el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-checked') === 'true';
            if (chosen) rows.push({ label: groupLabelOf(el, root) || 'Chosen', value: clean(el.textContent) });
            return;
        }
        if (['hidden', 'submit', 'button', 'reset', 'search', 'image'].includes(type)) return;
        if (type === 'radio') {
            const key = el.name || groupLabelOf(el, root);
            if (seenRadio.has(key)) return;
            const all = Array.from(root.querySelectorAll('input[type=radio]')).filter((r) => (r.name || groupLabelOf(r, root)) === key);
            const on = all.find((r) => r.checked);
            seenRadio.add(key);
            rows.push({ label: groupLabelOf(all[0], root) || 'Chosen', value: on ? labelOf(on, root) : '' });
            return;
        }
        if (type === 'checkbox') {
            const heading = groupLabelOf(el, root);
            const key = heading || `one-${labelOf(el, root)}`;
            if (!ticks.has(key)) { const row = { label: heading, boxes: [] }; ticks.set(key, row); rows.push(row); }
            ticks.get(key).boxes.push({ name: labelOf(el, root), on: el.checked });
            return;
        }
        if (type === 'range') { rows.push({ label: labelOf(el, root), value: el.value }); return; }
        rows.push({ label: labelOf(el, root), value: valueOf(el), long: el.tagName === 'TEXTAREA' });
    });
    return rows.flatMap((r) => {
        if (!r.boxes) return [r];
        if (r.boxes.length === 1) return [{ label: r.boxes[0].name, value: r.boxes[0].on ? 'Yes' : 'No' }];
        if (r.boxes.length === 2 && !r.label) return r.boxes.map((b) => ({ label: b.name, value: b.on ? 'Yes' : 'No' }));
        const on = r.boxes.filter((b) => b.on).map((b) => b.name);
        return [{ label: r.label || 'Ticked', value: on.length ? on.join(', ') : '', extra: `${on.length} of ${r.boxes.length} ticked` }];
    }).filter((r) => r.note ? r.value : true);
};

// "New Capital Goal" + "Create Goal"
export const titleOf = (root) => {
    let node = root;
    for (let i = 0; i < 6 && node; i++) {
        const h = Array.from(node.querySelectorAll('h1, h2, h3, .section-title')).find((x) => visible(x) && !(i === 0 && x.closest('fieldset')));
        if (h) return clean(h.textContent);
        node = node.parentElement;
    }
    return clean(document.querySelector('main h1, h1')?.textContent) || 'This entry';
};
