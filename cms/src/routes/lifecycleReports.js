// ============================================================
// LIFECYCLE DOCUMENTATION ROUTES (v1.98.2) — /api/lifecycle-reports
//   GET  /:kind/:id              what is filed, and whether figures changed since the final one
//   GET  /:kind/:id/current      the documentation as it stands now
//   GET  /:kind/:id/filed/:rid   a filed one, exactly as it was
//   POST /:kind/:id              keep a copy / file a new final one { note }
// kind: project | capital-goal | investment | mmf
// Whoever may open the record may read its documentation; whoever manages
// the record may file one. Any Director may read a filed final one, because a
// Director signs it (v1.98.3), also without access to the record itself.
// ============================================================
const express = require('express');
const { param, body } = require('express-validator');
const { authenticate, requireAssignedRole, requireConsent, blockFinanceRestricted } = require('../middleware/auth');
const { validateRequest, validators } = require('../middleware/validate');
const { asyncHandler, createError } = require('../utils/errors');
const { sendSuccess, sendCreated } = require('../utils/response');
const service = require('../services/lifecycleReportService');

const router = express.Router();
router.use(authenticate, requireAssignedRole, requireConsent, blockFinanceRestricted);

const kindOf = (req) => String(req.params.kind).toUpperCase().replace(/-/g, '_');
const allow = (what) => (req, res, next) => {
    const k = service.KINDS[kindOf(req)];
    if (!k) return next(createError.notFound('Unknown kind of record'));
    if (!(req.user.permissions || []).includes(k[what])) return next(createError.forbidden('You do not have access to this record.'));
    return next();
};
const ids = [param('kind').isString(), validators.idParam('id'), validateRequest];

router.get('/:kind/:id', ids, allow('view'), asyncHandler(async (req, res) => {
    const kind = kindOf(req);
    const filed = await service.list(kind, req.params.id);
    const final = filed.find((f) => f.stage === 'FINAL' && !f.superseded_at) || null;
    let changed = false;
    if (final) changed = (await service.build(kind, req.params.id, req.user)).fingerprint !== final.fingerprint;
    sendSuccess(res, {
        ready: await service.ready(), filed: filed.map(({ fingerprint, ...f }) => f), changed_since_final: changed,
        can_sign: (req.user.roles || []).includes('Director'), // v1.98.3
        can_file: (req.user.permissions || []).includes(service.KINDS[kind].manage),
    });
}));
router.get('/:kind/:id/current', ids, allow('view'), asyncHandler(async (req, res) => {
    const { people, fingerprint, ...d } = await service.build(kindOf(req), req.params.id, req.user);
    sendSuccess(res, d);
}));
router.get('/:kind/:id/filed/:rid', ids, validators.idParam('rid'), validateRequest, asyncHandler(async (req, res) => {
    const k = service.KINDS[kindOf(req)];
    if (!k) throw createError.notFound('Unknown kind of record');
    const viewer = (req.user.permissions || []).includes(k.view);
    if (!viewer && !(req.user.roles || []).includes('Director')) throw createError.forbidden('You do not have access to this record.');
    const filed = await service.getFiled(kindOf(req), req.params.id, req.params.rid);
    if (!viewer && filed.stage !== 'FINAL') throw createError.forbidden('You do not have access to this record.');
    sendSuccess(res, filed);
}));
router.post('/:kind/:id', ids, body('note').optional({ nullable: true }).isString().isLength({ max: 500 }), validateRequest, allow('manage'), asyncHandler(async (req, res) => {
    const out = await service.fileCopy(kindOf(req), req.params.id, { note: req.body.note, user: req.user });
    sendCreated(res, out, out.stage === 'FINAL' ? `New final documentation filed (${out.reference_code}). It waits for a Director's signature.` : `Copy filed in Documents (${out.reference_code}).`);
}));

module.exports = router;
