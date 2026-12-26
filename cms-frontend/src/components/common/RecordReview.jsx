// ============================================================
// FINAL CHECK BEFORE ANYTHING IS RECORDED (v1.98.0)
//
// Requested 26 Dec 2026: "I would like that each recording in the system
// shows all field data entered for a final confirmation."
//
// Mounted once in AppLayout. When any form in the system is sent, this
// stops it, reads every field on it (utils/formReview.js) and shows them
// all. "Go back and change" returns to the form with nothing lost;
// "Confirm" sends it exactly as shown. The server is only reached after
// Confirm. New pages get this without doing anything.
//
// Left out: forms marked data-no-review (sign-in codes, comments, forms
// that already end in a preview of everything). Save buttons that are not
// inside a <form> carry data-review-submit; the fields are those in the
// nearest box around the button (or the one marked data-review-group).
// ============================================================

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircleIcon, PencilSquareIcon } from '@heroicons/react/24/outline';
import { readForm, titleOf } from '../../utils/formReview';

const MONEY = /amount|target|price|rate|total|principal|budget|fee|value/i;

const RecordReview = () => {
    const [review, setReview] = useState(null);
    const allowed = useRef(new WeakSet());
    const okRef = useRef(null);

    useEffect(() => {
        const show = (root, action, proceed) => {
            const rows = readForm(root);
            if (!rows.length) return false;
            setReview({ rows, title: titleOf(root), action: action || 'Confirm', proceed });
            return true;
        };
        const onSubmit = (e) => {
            const form = e.target;
            if (!(form instanceof HTMLFormElement) || form.closest('[data-no-review]') || form.getAttribute('role') === 'search') return;
            if (allowed.current.has(form)) { allowed.current.delete(form); return; }
            const button = e.submitter;
            const stop = show(form, button && button.textContent.trim(), () => {
                allowed.current.add(form);
                if (button && form.contains(button)) form.requestSubmit(button); else form.requestSubmit();
                allowed.current.delete(form); // also when the browser's own checks stopped it
            });
            if (stop) { e.preventDefault(); e.stopImmediatePropagation(); }
        };
        const onClick = (e) => {
            const button = e.target.closest && e.target.closest('[data-review-submit]');
            if (!button || button.disabled) return;
            if (allowed.current.has(button)) { allowed.current.delete(button); return; }
            // the nearest box around the button that holds the fields
            let root = button.closest('[data-review-group]') || button.parentElement;
            while (root && root !== document.body && !root.querySelector('input:not([type=hidden]), select, textarea')) root = root.parentElement;
            if (!root || root === document.body) return;
            const stop = show(root, button.textContent.trim(), () => { allowed.current.add(button); button.click(); allowed.current.delete(button); });
            if (stop) { e.preventDefault(); e.stopImmediatePropagation(); }
        };
        window.addEventListener('submit', onSubmit, true);
        window.addEventListener('click', onClick, true);
        return () => { window.removeEventListener('submit', onSubmit, true); window.removeEventListener('click', onClick, true); };
    }, []);

    const back = useCallback(() => setReview(null), []);
    useEffect(() => {
        if (!review) return undefined;
        okRef.current?.focus({ preventScroll: true });
        const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); back(); } };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [review, back]);

    if (!review) return null;
    const confirm = () => { const go = review.proceed; setReview(null); go(); };
    const empty = review.rows.filter((r) => !r.note && !r.value).length;

    return createPortal(
        <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="record-review-title" data-no-review>
            <div className="fixed inset-0 bg-black/50" onClick={back} />
            <div className="relative bg-white shadow-xl w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl flex flex-col max-h-[92vh]">
                <div className="px-5 pt-5 pb-3 border-b border-gray-100">
                    <p className="text-xs font-semibold text-primary-700">Check before saving</p>
                    <h2 id="record-review-title" className="text-lg font-bold text-gray-900">{review.title}</h2>
                    <p className="text-sm text-gray-500 mt-0.5">Nothing is saved yet. Is everything right?</p>
                </div>
                <dl className="px-5 py-2 overflow-y-auto divide-y divide-gray-100">
                    {review.rows.map((r, i) => (r.note ? (
                        <p key={i} className="py-2.5 text-sm text-primary-800 bg-primary-50 rounded-lg px-3 my-2">{r.value}</p>
                    ) : (
                        <div key={i} className={`py-2.5 ${r.long && r.value.length > 40 ? '' : 'flex justify-between gap-4'}`}>
                            <dt className="text-sm text-gray-500 min-w-0">{r.label}</dt>
                            <dd className={`text-sm break-words whitespace-pre-line min-w-0 ${r.long && r.value.length > 40 ? 'mt-1' : 'text-right max-w-[62%]'} ${
                                r.value ? `text-gray-900 ${MONEY.test(r.label) ? 'font-bold tabular-nums' : 'font-medium'}` : 'text-gray-400'}`}>
                                {r.value || 'left empty'}
                                {r.extra && <span className="block text-xs font-normal text-gray-500">{r.extra}</span>}
                            </dd>
                        </div>
                    )))}
                </dl>
                <div className="px-5 py-4 border-t border-gray-100" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
                    {empty > 0 && <p className="text-xs text-gray-500 mb-3">{empty === 1 ? '1 field was left empty.' : `${empty} fields were left empty.`}</p>}
                    <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                        <button type="button" onClick={back} className="btn-secondary flex items-center justify-center gap-2 min-h-[44px]">
                            <PencilSquareIcon className="h-4 w-4" /> Go back and change
                        </button>
                        <button type="button" ref={okRef} onClick={confirm} className="btn-primary flex items-center justify-center gap-2 min-h-[44px]">
                            <CheckCircleIcon className="h-4 w-4" /> Confirm: {review.action}
                        </button>
                    </div>
                </div>
            </div>
        </div>,
        document.body,
    );
};

export default RecordReview;
