// ============================================================
// BUDGET ROUTES (v1.99.0) — /api/budget
// Everyone with a role reads it. The Treasurer prepares, one Director
// (never the person who prepared it) approves. See budgetService.js.
// ============================================================
const router = require('express').Router();
const { body, param } = require('express-validator');
const { authenticate, requireAssignedRole, requireConsent, requireRoles, blockFinanceRestricted } = require('../middleware/auth');
const { validateRequest, validators } = require('../middleware/validate');
const { asyncHandler } = require('../utils/errors');
const { sendSuccess } = require('../utils/response');
const s = require('../services/budgetService');

router.use(authenticate, requireAssignedRole, requireConsent, blockFinanceRestricted);
const prepares = requireRoles(['Treasurer']);
const id = [validators.idParam('id'), validateRequest];

router.get('/', asyncHandler(async (req, res) => {
    const d = await s.getBudget(/^\d{4}$/.test(req.query.year || '') ? Number(req.query.year) : null);
    const roles = req.user.roles || [];
    const prepare = roles.includes('Treasurer');
    // a draft is for the people who make and decide it
    if (d.open && !prepare && !(roles.includes('Director') && d.open.status === 'WAITING')) d.open = { version_no: d.open.version_no, status: d.open.status };
    sendSuccess(res, { ...d, can_prepare: prepare, can_decide: roles.includes('Director') && d.open?.status === 'WAITING' && d.open.prepared_by !== req.user.id });
}));
router.get('/waiting', requireRoles(['Director']), asyncHandler(async (req, res) => sendSuccess(res, (await s.waiting()).filter((v) => v.prepared_by !== req.user.id))));
router.get('/help', prepares, asyncHandler(async (req, res) => sendSuccess(res, await s.formHelp())));
router.put('/:year', prepares, param('year').isInt({ min: 2000, max: 2100 }), body('lines').isArray({ min: 1, max: 200 }).withMessage('Add at least one line.'), body('reason').optional({ nullable: true }).isString().isLength({ max: 1000 }), validateRequest,
    asyncHandler(async (req, res) => sendSuccess(res, await s.saveDraft(Number(req.params.year), req.body, req.user), 'Draft saved.')));
router.post('/versions/:id/submit', prepares, id, asyncHandler(async (req, res) => { await s.submit(Number(req.params.id), req.user); sendSuccess(res, null, 'Sent. One Director approves it.'); }));
router.post('/versions/:id/withdraw', prepares, id, asyncHandler(async (req, res) => { await s.withdraw(Number(req.params.id), req.user); sendSuccess(res, null, 'Taken back. You can change it now.'); }));
router.post('/versions/:id/decide', requireRoles(['Director']), id, body('approve').isBoolean(), body('note').optional({ nullable: true }).isString().isLength({ max: 1000 }), validateRequest, asyncHandler(async (req, res) => {
    const approve = req.body.approve === true || req.body.approve === 'true';
    await s.decide(Number(req.params.id), { approve, note: req.body.note }, req.user);
    sendSuccess(res, null, approve ? 'Approved. This budget is now in force.' : 'Sent back to the Treasurer.');
}));
module.exports = router;
