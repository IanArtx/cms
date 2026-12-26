// ============================================================
// CONSENT TO ELECTRONIC SIGNATURES (v1.95.0)
// Prefix: /api/esign-consent
//
//   GET   /me                    my status, the form as I would sign it now, my earlier consents
//   POST  /me                    sign the form (body { confirm: true })
//   POST  /me/withdraw           withdraw it (body { reason })
//   GET   /register              everyone and where they stand (Admin, Secretary, Asst. Secretary, Directors)
//   GET   /users/:id/history     one person's consents (themselves, or the same viewers)
//   GET   /forms/:id             a filed form, to view or download (its owner, or the viewers)
//   GET   /settings              period and wording (the viewers)
//   GET   /settings/wordings     every wording kept, newest first (the viewers)
//   GET   /settings/wordings/:id one version's text
//   PATCH /settings              change them (Admin, Secretary, Asst. Secretary; body { period_months?, wording?, renew_now?, reason })
// ============================================================

const { asyncHandler, createError } = require('../utils/errors');
const { sendSuccess, sendCreated } = require('../utils/response');
const svc = require('../services/esignConsentService');

const hasRole = (user, roles) => (user.roles || []).some(r => roles.includes(r));
const requireViewer = (user) => {
    if (!hasRole(user, svc.VIEWER_ROLES)) throw createError.forbidden('Only the Admin, the Secretary, the Assistant Secretary and the Directors see everyone\'s consents.');
};
const assertReady = async () => {
    if (!(await svc.ready())) throw createError.conflict('The consent to electronic signatures needs the v1.95.0 database update.');
};

const getMine = asyncHandler(async (req, res) => {
    await assertReady();
    const { query } = require('../config/database');
    const me = (await query('SELECT signature_path FROM users WHERE id = $1', [req.user.id])).rows[0] || {};
    const [status, form, history, settings] = await Promise.all([
        svc.statusOf({ query: require('../config/database').query }, req.user.id),
        svc.preview(req.user),
        svc.history(req.user.id),
        svc.getSettings(),
    ]);
    sendSuccess(res, {
        state: status.state,
        valid_until: status.valid_until || null,
        days_left: status.days_left ?? null,
        ended_early: !!status.ended_early,
        current: status.consent ? {
            id: status.consent.id, status: status.consent.status, signed_at: status.consent.signed_at,
            valid_from: status.consent.valid_from, valid_until: status.consent.valid_until,
            withdrawn_at: status.consent.withdrawn_at, withdrawal_reason: status.consent.withdrawal_reason,
            document_reference: status.consent.document_reference,
        } : null,
        form,
        history,
        has_signature: !!me.signature_path,
        signature_path: me.signature_path || null,
        period_months: settings.period_months,
        can_view_register: hasRole(req.user, svc.VIEWER_ROLES),
    });
});

const giveMine = asyncHandler(async (req, res) => {
    await assertReady();
    const out = await svc.giveConsent({ user: req.user, confirm: req.body.confirm, ip: req.ip, userAgent: req.headers['user-agent'] || null });
    sendCreated(res, out, `Thank you — your consent is recorded until ${out.valid_until} (form ${out.reference}). You can sign now.`);
});

const withdrawMine = asyncHandler(async (req, res) => {
    await assertReady();
    await svc.withdraw({ user: req.user, reason: req.body.reason, ip: req.ip });
    sendSuccess(res, null, 'Withdrawn. You will be asked for a new consent the next time you sign.');
});

const getRegister = asyncHandler(async (req, res) => {
    await assertReady();
    requireViewer(req.user);
    const rows = await svc.register();
    const count = (s) => rows.filter(r => r.state === s).length;
    sendSuccess(res, {
        rows,
        totals: { valid: count('VALID'), expiring: count('EXPIRING'), expired: count('EXPIRED'), withdrawn: count('WITHDRAWN'), none: count('NONE'), all: rows.length },
    });
});

const getUserHistory = asyncHandler(async (req, res) => {
    await assertReady();
    const id = Number(req.params.id) || 0;
    if (id !== req.user.id) requireViewer(req.user);
    sendSuccess(res, await svc.history(id));
});

const getForm = asyncHandler(async (req, res) => {
    await assertReady();
    sendSuccess(res, await svc.formData(req.params.id, req.user));
});

const getSettings = asyncHandler(async (req, res) => {
    await assertReady();
    if (!hasRole(req.user, [...svc.VIEWER_ROLES, ...svc.SETTINGS_ROLES])) requireViewer(req.user);
    const s = await svc.getSettings();
    sendSuccess(res, { ...s, can_edit: hasRole(req.user, svc.SETTINGS_ROLES) });
});

const updateSettings = asyncHandler(async (req, res) => {
    await assertReady();
    const out = await svc.updateSettings({
        user: req.user, periodMonths: req.body.period_months, wording: req.body.wording,
        renewNow: req.body.renew_now === true || req.body.renew_now === 'true', reason: req.body.reason, ip: req.ip,
    });
    sendSuccess(res, out, out.ended ? `Saved — ${out.ended} consent(s) ended; everyone is asked again when they next sign.` : 'Saved');
});

// Every wording kept, and one version's text (the viewers)
const getWordings = asyncHandler(async (req, res) => {
    await assertReady();
    requireViewer(req.user);
    sendSuccess(res, await svc.wordings());
});
const getWording = asyncHandler(async (req, res) => {
    await assertReady();
    requireViewer(req.user);
    sendSuccess(res, await svc.wordings(req.params.id));
});

module.exports = { getWordings, getWording, getMine, giveMine, withdrawMine, getRegister, getUserHistory, getForm, getSettings, updateSettings };
