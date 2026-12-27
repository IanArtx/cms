// ============================================================
// STATISTICS ROUTES (v1.99.0) — /api/statistics
//   ?range=month | fy | all   ?year=2027 (financial year ending then)
// Everyone with a role: company figures and one's own. Member by member
// and the officers' flags: Directors, Treasury, Secretary, Admin. The
// Auditor and the Administrative Officer have no access.
// ============================================================
const router = require('express').Router();
const { body, param } = require('express-validator');
const { authenticate, requireAssignedRole, requireConsent, blockFinanceRestricted, requireRoles } = require('../middleware/auth');
const { validateRequest, validators } = require('../middleware/validate');
const { asyncHandler, createError } = require('../utils/errors');
const { sendSuccess } = require('../utils/response');
const s = require('../services/statisticsService');
const f = require('../services/statisticsFlagsService');
const pages = require('../services/statisticsPagesService');
const law = require('../services/legalDeadlinesService');
const use = require('../services/usageService');
const health = require('../services/systemHealthService');
const { explain } = require('../services/statisticsExplain');

router.use(authenticate, requireAssignedRole, requireConsent, blockFinanceRestricted);
router.use(asyncHandler(async (req, res, next) => { if (!(await s.ready())) throw createError.badRequest('Run the database updater (v1.99.0) first.'); next(); }));
const range = (req) => s.readRange({ range: req.query.range, year: /^\d{4}$/.test(req.query.year || '') ? req.query.year : null });
const id = [validators.idParam('id'), validateRequest];

router.get('/years', asyncHandler(async (req, res) => sendSuccess(res, await s.years())));
router.get('/main', asyncHandler(async (req, res) => {
    const checks = await f.lastChecks();
    sendSuccess(res, { ...(await s.main(await range(req))), flags: await f.counts(req.user), checks: { ok: checks.ok, total: checks.total, ran_at: checks.ran_at }, officer: s.isOfficer(req.user) });
}));
router.get('/members', asyncHandler(async (req, res) => {
    const R = await range(req);
    const { members, ...d } = await s.pledging(R); // names only for officers
    sendSuccess(res, { range: R, ...d, officer: s.isOfficer(req.user) });
}));
router.get('/member-by-member', requireRoles(s.OFFICERS), asyncHandler(async (req, res) => { const R = await range(req); sendSuccess(res, { range: R, ...(await s.pledging(R)) }); }));
router.get('/mine', asyncHandler(async (req, res) => sendSuccess(res, await s.mine(await range(req), req.user.id))));
router.get('/goals', asyncHandler(async (req, res) => sendSuccess(res, await s.goalsPage(/^\d+$/.test(req.query.id || '') ? Number(req.query.id) : null))));
// v1.100.0 — the other pages
router.get('/money', asyncHandler(async (req, res) => sendSuccess(res, await pages.moneyPage(await range(req)))));
router.get('/investments', asyncHandler(async (req, res) => sendSuccess(res, await pages.investmentsPage(await range(req)))));
router.get('/office', requireRoles(s.OFFICERS), asyncHandler(async (req, res) => sendSuccess(res, await pages.officePage(await range(req)))));
router.get('/use', requireRoles(s.OFFICERS), asyncHandler(async (req, res) => sendSuccess(res, await use.page())));
router.get('/health', requireRoles(s.OFFICERS), asyncHandler(async (req, res) => sendSuccess(res, await health.page(req.user, await f.lastChecks()))));
router.post('/health/backups', requireRoles(['Admin']), body('kind').isIn(['SEEN', 'RESTORED']), body('happened_on').isISO8601().withMessage('Enter the day.'), body('note').isString().isLength({ max: 500 }), validateRequest, asyncHandler(async (req, res) => { await health.noteBackup(req.body, req.user); sendSuccess(res, null, 'Noted.'); }));
router.get('/deadlines', asyncHandler(async (req, res) => sendSuccess(res, await law.page(await range(req), req.user))));
router.post('/deadlines', asyncHandler(async (req, res) => { await law.add(req.body, req.user); sendSuccess(res, null, 'Deadline added.'); }));
router.put('/deadlines/:id', id, asyncHandler(async (req, res) => { await law.change(Number(req.params.id), req.body, req.user); sendSuccess(res, null, 'Deadline changed.'); }));
router.post('/deadlines/:id/done', id, body('done_on').isISO8601().withMessage('Enter the day it was done.'), body('done_reference').optional({ nullable: true }).isString().isLength({ max: 120 }), validateRequest, asyncHandler(async (req, res) => { const next = await law.done(Number(req.params.id), req.body, req.user); sendSuccess(res, { next }, next ? 'Marked as done. The next one is on the list.' : 'Marked as done.'); }));
router.post('/deadlines/:id/remove', id, body('reason').isString().isLength({ max: 500 }), validateRequest, asyncHandler(async (req, res) => { await law.remove(Number(req.params.id), req.body.reason, req.user); sendSuccess(res, null, 'Taken off the list.'); }));
router.get('/figure/:key', param('key').isString().isLength({ max: 40 }), validateRequest, asyncHandler(async (req, res) => sendSuccess(res, await explain(req.params.key, await range(req), req.user))));
// v1.102.1 — where a difference comes from
router.get('/checks/:key/cause', requireRoles(['Admin', 'Director', 'Treasurer', 'Assistant Treasurer']), param('key').matches(/^[A-Z_]{3,40}$/), validateRequest, asyncHandler(async (req, res) => sendSuccess(res, await require('../services/checkCauseService').cause(req.params.key))));
router.get('/flags', asyncHandler(async (req, res) => sendSuccess(res, await f.list(req.user))));
router.post('/flags/:id/check', id, body('note').isString().isLength({ max: 1000 }), validateRequest, asyncHandler(async (req, res) => { await f.check(Number(req.params.id), req.body.note, req.user); sendSuccess(res, null, 'Marked as checked.'); }));
router.post('/flags/:id/confirm', id, body('reason').isString().isLength({ max: 1000 }), validateRequest, asyncHandler(async (req, res) => { await f.confirmHolding(Number(req.params.id), req.body.reason, req.user); sendSuccess(res, null, 'Confirmed. It is now information only.'); }));
router.patch('/rules/:key', requireRoles(['Admin', 'Treasurer']), body('reason').isString().isLength({ max: 1000 }), validateRequest, asyncHandler(async (req, res) => { await f.changeRule(req.params.key, req.body, req.user); sendSuccess(res, null, 'Limit changed.'); }));
router.post('/comparisons', requireRoles(['Admin', 'Treasurer']), body('annual_pct').isFloat({ gt: -100, lt: 1000 }).withMessage('Enter the yearly percentage.'), body('tax_pct').optional({ nullable: true }).isFloat({ min: 0, max: 99 }), body('as_at').isISO8601().withMessage('Enter the date.'), body('source').isString().isLength({ max: 300 }), validateRequest,
    asyncHandler(async (req, res) => { await f.setComparison(req.body, req.user); sendSuccess(res, null, 'Saved.'); }));
router.post('/run', requireRoles(['Admin', 'Director', 'Treasurer', 'Assistant Treasurer']), asyncHandler(async (req, res) => { const r = await f.run(); sendSuccess(res, r, `Checked now: ${r.checks - r.wrong} of ${r.checks} figures agree.`); }));
module.exports = router;
