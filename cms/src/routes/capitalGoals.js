// ============================================================
// CAPITAL GOALS ROUTES
// Prefix: /api/capital-goals
// All routes require authentication.
//
// PERMISSION LEVELS:
//   - View goals + progress: CAPITAL_GOAL_VIEW
//   - Create/edit/cancel/complete: CAPITAL_GOAL_MANAGE
// ============================================================

const router = require('express').Router();
const { body } = require('express-validator');
const { validateRequest, validators, notFutureDate } = require('../middleware/validate');
const { authenticate, requireAssignedRole, requireConsent, blockFinanceRestricted, requirePermissions } = require('../middleware/auth');
const capitalGoalsController = require('../controllers/capitalGoalsController');
const capitalGoalCallsController = require('../controllers/capitalGoalCallsController');
const insightsController = require('../controllers/capitalGoalInsightsController'); // v1.78.0
const adjustmentsController = require('../controllers/capitalGoalAdjustmentsController'); // v1.90.0

router.use(authenticate);
router.use(requireAssignedRole);
router.use(requireConsent);
router.use(blockFinanceRestricted);

// ============================================================
// GET ALL CAPITAL GOALS
// GET /api/capital-goals?status=ACTIVE
// ============================================================
router.get('/',
    requirePermissions(['CAPITAL_GOAL_VIEW']),
    capitalGoalsController.getAllGoals
);

// ============================================================
// CREATE CAPITAL GOAL
// POST /api/capital-goals
// ============================================================
router.post('/',
    requirePermissions(['CAPITAL_GOAL_MANAGE']),
    [
        body('title')
            .trim().notEmpty().withMessage('A title is required'),
        body('description')
            .optional().trim(),
        body('target_amount')
            .isFloat({ min: 0.01 }).withMessage('Target amount must be greater than zero'),
        body('currency_id')
            .isInt({ min: 1 }).withMessage('A valid currency is required'),
        body('start_date')
            .isISO8601().withMessage('A valid start date is required'),
        body('end_date')
            .isISO8601().withMessage('A valid end date is required')
            .custom((value, { req }) => {
                if (new Date(value) < new Date(req.body.start_date)) {
                    throw new Error('End date cannot be before start date');
                }
                return true;
            }),
        // v1.43.0 — every new goal is call-based: exactly one PRIMARY
        // goal per fiscal year, any number of SECONDARY goals.
        body('goal_type')
            .isIn(['PRIMARY', 'SECONDARY']).withMessage('goal_type must be PRIMARY or SECONDARY'),
        body('fiscal_year')
            .isInt({ min: 2000, max: 2200 }).withMessage('A valid fiscal year is required'),
        body('call_deadline_day')
            .isInt({ min: 1, max: 28 }).withMessage('call_deadline_day must be between 1 and 28'),
        // v1.51.0 — optional effective date of adoption; the controller
        // itself validates it's the 1st of a month and falls within
        // [start_date, end_date] (a clearer, feature-specific message
        // than a raw isISO8601 failure would give).
        body('fines_enabled').optional().isBoolean().withMessage('Late fines must be on or off'), // v1.98.1
        body('effective_from').optional({ nullable: true }).isISO8601().withMessage('effective_from must be a valid date'),
        // v1.78.0 — optional: tie a SECONDARY goal to an investment (existing or a new proposal)
        body('investment_id').optional({ nullable: true }).isInt({ min: 1 }).withMessage('Invalid investment'),
        body('new_investment').optional({ nullable: true }).isObject(),
        body('new_investment.planned_budget').optional().isFloat({ min: 0.01 }).withMessage('Planned budget must be greater than zero'),
        body('new_investment.funding_account_id').optional().isInt({ min: 1 }).withMessage('Choose the operational account'),
    ],
    validateRequest,
    capitalGoalsController.createGoal
);

// ============================================================
// LATE FINES: rates, days and the company switch (see /fine-settings below)
// PATCH /api/capital-goals/fine-settings
// ============================================================
router.patch('/fine-settings',
    requirePermissions(['CAPITAL_GOAL_MANAGE']),
    [
        body('grace_days').optional().isInt({ min: 0 }).withMessage('grace_days must be a non-negative whole number'),
        body('fine_percentage_within_grace').optional().isFloat({ min: 0, max: 100 }).withMessage('fine_percentage_within_grace must be between 0 and 100'),
        body('fine_percentage_after_grace').optional().isFloat({ min: 0, max: 100 }).withMessage('fine_percentage_after_grace must be between 0 and 100'),
        body('iteration2_window_days').optional().isInt({ min: 1 }).withMessage('iteration2_window_days must be at least 1'),
        body('reserve_confirm_days').optional().isInt({ min: 1, max: 60 }).withMessage('reserve_confirm_days must be 1 to 60'),
        body('add_more_days').optional().isInt({ min: 1, max: 60 }).withMessage('add_more_days must be 1 to 60'),
        body('fines_enabled').optional().isBoolean().withMessage('Late fines must be on or off'), // v1.98.1
        body('reason').optional({ nullable: true }).isString().isLength({ max: 1000 }),
    ],
    validateRequest,
    capitalGoalsController.updateFineSettings
);

// ============================================================
// EDIT CAPITAL GOAL
// PATCH /api/capital-goals/:id
// ============================================================
router.patch('/:id',
    requirePermissions(['CAPITAL_GOAL_MANAGE']),
    validators.idParam('id'),
    [
        body('title').optional().trim().notEmpty(),
        body('description').optional().trim(),
        body('target_amount').optional().isFloat({ min: 0.01 }).withMessage('Target amount must be greater than zero'),
        body('currency_id').optional().isInt({ min: 1 }),
        body('start_date').optional().isISO8601(),
        body('end_date').optional().isISO8601(),
        // v1.98.0 — every field of the goal can be corrected; a Director approves
        body('goal_type').optional().isIn(['PRIMARY', 'SECONDARY']).withMessage('Choose primary or secondary'),
        body('fiscal_year').optional().isInt({ min: 2000, max: 2200 }).withMessage('A valid year is required'),
        body('call_deadline_day').optional().isInt({ min: 1, max: 28 }).withMessage('The pledge day must be between 1 and 28'),
        body('effective_from').optional({ nullable: true, checkFalsy: true }).isISO8601().withMessage('"Adopted from" must be a valid date'),
        body('fines_enabled').optional().isBoolean().withMessage('Late fines must be on or off'), // v1.98.1
        body('reason').optional({ nullable: true }).isString().isLength({ max: 1000 }),
    ],
    validateRequest,
    capitalGoalsController.updateGoal
);

// ============================================================
// CANCEL CAPITAL GOAL
// POST /api/capital-goals/:id/cancel
// ============================================================
router.post('/:id/cancel',
    requirePermissions(['CAPITAL_GOAL_MANAGE']),
    validators.idParam('id'),
    [ body('reason').trim().isLength({ min: 5, max: 1000 }).withMessage('Give the reason (at least 5 characters)'), body('mistake').optional().isBoolean() ],
    validateRequest,
    capitalGoalsController.cancelGoal
);

// ============================================================
// PROPOSALS, CHANGES AND CANCELLATIONS (v1.98.0) — one Director decides,
// never the person who asked (checked in the controller)
// ============================================================
const noteRule = [body('note').optional({ nullable: true }).isString().isLength({ max: 1000 })];
router.get('/changes', requirePermissions(['CAPITAL_GOAL_VIEW']), capitalGoalsController.listChanges);
router.post('/changes/:id/approve', requirePermissions(['CAPITAL_GOAL_VIEW']), validators.idParam('id'), noteRule, validateRequest, capitalGoalsController.approveChange);
router.post('/changes/:id/reject', requirePermissions(['CAPITAL_GOAL_VIEW']), validators.idParam('id'), noteRule, validateRequest, capitalGoalsController.rejectChange);
router.post('/changes/:id/withdraw', requirePermissions(['CAPITAL_GOAL_VIEW']), validators.idParam('id'), validateRequest, capitalGoalsController.withdrawChange);
router.get('/:id/changes', requirePermissions(['CAPITAL_GOAL_VIEW']), validators.idParam('id'), validateRequest, capitalGoalsController.listChanges);
router.post('/:id/preview-change', requirePermissions(['CAPITAL_GOAL_MANAGE']), validators.idParam('id'), validateRequest, capitalGoalsController.previewChange);

// ============================================================
// MARK CAPITAL GOAL AS COMPLETED
// POST /api/capital-goals/:id/complete
// ============================================================
router.post('/:id/complete',
    requirePermissions(['CAPITAL_GOAL_MANAGE']),
    validators.idParam('id'),
    validateRequest,
    capitalGoalsController.completeGoal
);

// ============================================================
// ACTIVATE CALL SCHEDULE (v1.48.0) — turn a legacy goal (goal_type
// NULL) into a call-based one, or regenerate a call-based goal's
// missing schedule; see the controller's own header comment. Only
// goal_type/fiscal_year/call_deadline_day are optional at the
// validator level — the controller itself enforces they're required
// when the target goal is still legacy.
// ============================================================
router.post('/:id/activate-call-schedule',
    requirePermissions(['CAPITAL_GOAL_MANAGE']),
    validators.idParam('id'),
    [
        body('goal_type').optional().isIn(['PRIMARY', 'SECONDARY']).withMessage('goal_type must be PRIMARY or SECONDARY'),
        body('fiscal_year').optional().isInt({ min: 2000, max: 2200 }).withMessage('A valid fiscal year is required'),
        body('call_deadline_day').optional().isInt({ min: 1, max: 28 }).withMessage('call_deadline_day must be between 1 and 28'),
        body('effective_from').optional({ nullable: true }).isISO8601().withMessage('effective_from must be a valid date'),
    ],
    validateRequest,
    capitalGoalsController.activateCallSchedule
);

// ============================================================
// CAPITAL GOAL CALLS (v1.43.0) — pledges against a specific monthly
// call. Reuses CAPITAL_GOAL_VIEW/MANAGE — no new permission codes.
//
// NOTE: /my-calls MUST be registered before the generic GET /:id
// below — Express matches routes in registration order, and /:id
// would otherwise swallow a request for "/my-calls" by treating
// "my-calls" as the :id value. Same reasoning applies to
// /fine-settings below.
// ============================================================

// My own pledges + which open calls I can still pledge into.
// GET /api/capital-goals/my-calls
// ============================================================
// OVERVIEW (v1.78.0) — every active goal, its open month, my pledge
// there, what I owe, approvals waiting. One call for the dashboards
// and the Capital goals hub. Any member (like /my-calls).
// ============================================================
router.get('/overview', insightsController.overview);

// v1.78.0 — one month, member by member (names + amounts: every member, as confirmed)
router.get('/monthly-calls/:id/members',
    requirePermissions(['CAPITAL_GOAL_VIEW']),
    validators.idParam('id'),
    validateRequest,
    insightsController.callMembers
);

router.get('/my-calls',
    capitalGoalCallsController.getMyPledges
);

// ============================================================
// CAPITAL CALL FINE SETTINGS (v1.48.0) — company-wide, admin-
// configurable late-payment fine rate/grace period, replacing what
// used to be hardcoded constants. GET is open to any Shareholder
// (CAPITAL_GOAL_VIEW) — transparency about what a late payment costs;
// PATCH is CAPITAL_GOAL_MANAGE only.
// ============================================================
router.get('/fine-settings',
    requirePermissions(['CAPITAL_GOAL_VIEW']),
    capitalGoalsController.getFineSettingsHandler
);

// PATCH /fine-settings is registered above PATCH /:id (v1.98.1): below it,
// "fine-settings" was read as a goal's id and saving always failed.

// ============================================================
// CAPITAL GOAL TRACKING TOGGLE (v1.51.0) — company-wide on/off
// switch for the whole feature. GET open to any Shareholder
// (CAPITAL_GOAL_VIEW), PATCH is CAPITAL_GOAL_MANAGE only. Must be
// registered before the generic GET /:id below, same reasoning as
// /my-calls and /fine-settings above.
// ============================================================
router.get('/settings/tracking',
    requirePermissions(['CAPITAL_GOAL_VIEW']),
    capitalGoalsController.getCapitalGoalTrackingSettingsHandler
);

router.patch('/settings/tracking',
    requirePermissions(['CAPITAL_GOAL_MANAGE']),
    [ body('tracking_enabled').isBoolean().withMessage('tracking_enabled must be true or false') ],
    validateRequest,
    capitalGoalsController.updateCapitalGoalTrackingSettings
);

// ============================================================
// PENDING PLEDGES — company-wide review queue (v1.56.1)
// GET /api/capital-goals/pending-pledges
// Feeds the General Dashboard's Pending Approvals section. Must stay
// declared before GET /:id below, for the same reason /fine-settings
// and /settings/tracking above do — otherwise Express would treat
// "pending-pledges" as an :id value.
// ============================================================
router.get('/pending-pledges',
    requirePermissions(['CAPITAL_GOAL_MANAGE']),
    capitalGoalCallsController.getPendingPledges
);

// ============================================================
// v1.90.0 — CONTRIBUTIONS OF A GOAL, AND PLEDGE PARDONS
// (before /:id so "contributions" is never read as an :id value)
// ============================================================
// Approved contributions that belong to no goal.
router.get('/contributions/unassigned',
    requirePermissions(['CAPITAL_GOAL_MANAGE']),
    adjustmentsController.listUnassigned
);
// Set (or clear, with a reason) the goal a contribution belongs to —
// Treasurer / Assistant Treasurer (checked in the controller).
router.put('/contributions/:id/goal',
    requirePermissions(['CAPITAL_GOAL_MANAGE']),
    validators.idParam('id'),
    validateRequest,
    adjustmentsController.setContributionGoal
);
// A goal's own contributions.
router.get('/:id/contributions',
    requirePermissions(['CAPITAL_GOAL_VIEW']),
    validators.idParam('id'),
    validateRequest,
    adjustmentsController.listGoalContributions
);
// ============================================================
// v1.93.0 — "I have paid", confirming it, earlier money → pledges
// ============================================================
const pledgeFlow = require('../controllers/pledgeFlowController');
router.post('/pledges/:id/claims',
    validators.idParam('id'),
    body('amount').isFloat({ gt: 0 }).withMessage('Give the amount you paid'),
    body('paid_date').isISO8601().withMessage('Give the date you paid'),
    body('method').isIn(pledgeFlow.METHODS).withMessage('Choose how you paid'),
    body('payment_reference').optional({ nullable: true }).isString().isLength({ max: 120 }),
    body('note').optional({ nullable: true }).isString().isLength({ max: 1000 }),
    validateRequest,
    pledgeFlow.submitClaim
);
router.post('/payment-claims/:id/withdraw', validators.idParam('id'), validateRequest, pledgeFlow.withdrawClaim);
router.get('/payment-claims', requirePermissions(['CAPITAL_GOAL_MANAGE']), pledgeFlow.listClaims);
router.post('/payment-claims/:id/confirm',
    requirePermissions(['CAPITAL_GOAL_MANAGE']),
    validators.idParam('id'),
    body('account_id').isInt({ min: 1 }).withMessage('Choose the account the money came into'),
    body('amount').optional({ nullable: true }).isFloat({ gt: 0 }),
    body('paid_date').optional({ nullable: true }).isISO8601(),
    validateRequest,
    pledgeFlow.confirmClaim
);
router.post('/payment-claims/:id/decline',
    requirePermissions(['CAPITAL_GOAL_MANAGE']),
    validators.idParam('id'),
    body('reason').trim().isLength({ min: 5 }).withMessage('Say why (at least 5 characters)'),
    validateRequest,
    pledgeFlow.declineClaim
);
router.get('/members/:userId/open-pledges',
    requirePermissions(['CAPITAL_GOAL_MANAGE']), validators.idParam('userId'), validateRequest, pledgeFlow.memberOpenPledges);
router.get('/contributions/:id/allocation',
    requirePermissions(['CAPITAL_GOAL_MANAGE']), validators.idParam('id'), validateRequest, pledgeFlow.allocationOptions);
router.post('/contributions/:id/allocate',
    requirePermissions(['CAPITAL_GOAL_MANAGE']),
    validators.idParam('id'),
    body('items').isArray({ min: 1 }).withMessage('Choose at least one month and an amount'),
    body('items.*.monthly_call_id').isInt({ min: 1 }),
    body('items.*.amount').isFloat({ gt: 0 }),
    body('reason').trim().isLength({ min: 5 }).withMessage('Give the reason (at least 5 characters)'),
    validateRequest,
    pledgeFlow.allocate
);

// Pardon what is unpaid on a pledge — Treasurer or a Director (checked
// in the controller), with a reason; waive_penalties waives its fines.
router.post('/pledges/:id/pardon',
    validators.idParam('id'),
    body('reason').trim().isLength({ min: 5 }).withMessage('Give the reason for the pardon (at least 5 characters)'),
    body('waive_penalties').optional().isBoolean().withMessage('waive_penalties must be true or false'),
    validateRequest,
    adjustmentsController.pardonPledge
);

// v1.97.0 — round 2: the reserve questions and their answers
router.get('/reserve-requests/me', pledgeFlow.myReserveRequests);
router.get('/reserve-requests/:id', requirePermissions(['CAPITAL_GOAL_VIEW']), validators.idParam('id'), validateRequest, pledgeFlow.reserveRequest);
router.post('/reserve-requests/:id/answer',
    validators.idParam('id'),
    body('answer').isIn(['confirm', 'change', 'decline', 'CONFIRM', 'CHANGE', 'DECLINE']).withMessage('Answer with confirm, change or decline'),
    body('amount').optional({ nullable: true }).isFloat({ gt: 0 }).withMessage('The amount must be above 0'),
    body('note').optional({ nullable: true }).isString().isLength({ max: 500 }),
    validateRequest,
    pledgeFlow.answerReserve
);
router.get('/monthly-calls/:id/reserve-requests',
    requirePermissions(['CAPITAL_GOAL_VIEW']), validators.idParam('id'), validateRequest, pledgeFlow.callReserveRequests);
router.put('/:id/round2-fines',
    requirePermissions(['CAPITAL_GOAL_MANAGE']),
    validators.idParam('id'),
    body('enabled').isBoolean().withMessage('enabled must be true or false'),
    body('reason').trim().isLength({ min: 3 }).withMessage('Give a reason'),
    validateRequest,
    pledgeFlow.setRound2Fines
);

// ============================================================
// GET SINGLE CAPITAL GOAL WITH FULL PROGRESS BREAKDOWN
// GET /api/capital-goals/:id
// ============================================================
router.get('/:id',
    requirePermissions(['CAPITAL_GOAL_VIEW']),
    validators.idParam('id'),
    validateRequest,
    capitalGoalsController.getGoalById
);

// Submit a pledge into a specific monthly call — any Shareholder.
// POST /api/capital-goals/monthly-calls/:monthlyCallId/pledges
router.post('/monthly-calls/:monthlyCallId/pledges',
    validators.idParam('monthlyCallId'),
    [
        body('iteration').optional().isInt({ min: 1, max: 2 }).withMessage('iteration must be 1 or 2'),
        body('currency_id').isInt({ min: 1 }).withMessage('A valid currency is required'),
        body('pledged_amount').isFloat({ min: 0 }).withMessage('Pledged amount cannot be negative'),
    ],
    validateRequest,
    capitalGoalCallsController.submitPledge
);

// One monthly call's own period/target/deadlines/status, plus its
// parent goal's title/currency — open to every authenticated member
// (same permission as viewing the goal itself), since the anonymous
// status grid below is also open to everyone.
// GET /api/capital-goals/monthly-calls/:id
router.get('/monthly-calls/:id',
    requirePermissions(['CAPITAL_GOAL_VIEW']),
    validators.idParam('id'),
    validateRequest,
    capitalGoalCallsController.getMonthlyCallById
);

// All pledges for one monthly call — Treasurer's approval queue.
// GET /api/capital-goals/monthly-calls/:id/pledges
router.get('/monthly-calls/:id/pledges',
    requirePermissions(['CAPITAL_GOAL_MANAGE']),
    validators.idParam('id'),
    validateRequest,
    capitalGoalCallsController.getPledgesForMonthlyCall
);

// Anonymous, color-code-only status of one monthly call — open to
// every authenticated member, no names or amounts.
// GET /api/capital-goals/monthly-calls/:id/status
router.get('/monthly-calls/:id/status',
    validators.idParam('id'),
    validateRequest,
    capitalGoalCallsController.getMonthlyCallStatus
);

// Edit my own pledge — only while nothing's been settled against it.
// PATCH /api/capital-goals/pledges/:id
router.patch('/pledges/:id',
    validators.idParam('id'),
    [
        body('pledged_amount').optional().isFloat({ min: 0 }).withMessage('Pledged amount cannot be negative'),
        body('currency_id').optional().isInt({ min: 1 }),
    ],
    validateRequest,
    capitalGoalCallsController.editPledge
);

// Reject a pledge — Treasurer, only while nothing's settled.
// POST /api/capital-goals/pledges/:id/reject
router.post('/pledges/:id/reject',
    requirePermissions(['CAPITAL_GOAL_MANAGE']),
    validators.idParam('id'),
    [ body('review_notes').optional().trim() ],
    validateRequest,
    capitalGoalCallsController.rejectPledge
);

// Approve (= settle) a pledge payment — Treasurer. The account's
// currency must match the pledge's own currency (enforced in the
// service, not just here).
// POST /api/capital-goals/pledges/:id/approve
router.post('/pledges/:id/approve',
    requirePermissions(['CAPITAL_GOAL_MANAGE']),
    validators.idParam('id'),
    [
        body('amount').isFloat({ min: 0.01 }).withMessage('Amount must be greater than zero'),
        body('account_id').isInt({ min: 1 }).withMessage('A receiving account is required'),
        body('paid_date').optional().isISO8601().withMessage('Invalid date').custom(notFutureDate),
        body('notes').optional().trim(),
    ],
    validateRequest,
    capitalGoalCallsController.approvePledgePayment
);

// Every monthly call under a goal (targets, deadlines, status, settled).
// GET /api/capital-goals/:id/monthly-calls
router.get('/:id/monthly-calls',
    requirePermissions(['CAPITAL_GOAL_VIEW']),
    validators.idParam('id'),
    validateRequest,
    capitalGoalCallsController.listMonthlyCallsForGoal
);

// Personal contribution stats + public top-contributor callout for a
// specific goal (normally the current year's primary goal).
// GET /api/capital-goals/:id/stats
router.get('/:id/stats',
    requirePermissions(['CAPITAL_GOAL_VIEW']),
    validators.idParam('id'),
    validateRequest,
    capitalGoalCallsController.getGoalContributionStats
);

// ============================================================
// v1.78.0 — statistics, pledgers by name, activity, goal money flow,
// and tying a secondary goal to an investment.
// ============================================================
router.get('/:id/insights', requirePermissions(['CAPITAL_GOAL_VIEW']), validators.idParam('id'), validateRequest, insightsController.goalInsights);
router.get('/:id/pledgers', requirePermissions(['CAPITAL_GOAL_VIEW']), validators.idParam('id'), validateRequest, insightsController.pledgers);
router.get('/:id/activity', requirePermissions(['CAPITAL_GOAL_VIEW']), validators.idParam('id'), validateRequest, insightsController.activity);
router.get('/:id/funds', requirePermissions(['CAPITAL_GOAL_VIEW']), validators.idParam('id'), validateRequest, insightsController.goalFunds);
router.put('/:id/investment',
    requirePermissions(['CAPITAL_GOAL_MANAGE']),
    validators.idParam('id'),
    [
        body('investment_id').optional({ nullable: true }).isInt({ min: 1 }).withMessage('Invalid investment'),
        body('new_investment').optional({ nullable: true }).isObject(),
        body('new_investment.name').optional().trim().notEmpty().withMessage('Give the proposed investment a name'),
        body('new_investment.planned_budget').optional().isFloat({ min: 0.01 }).withMessage('Planned budget must be greater than zero'),
        body('new_investment.funding_account_id').optional().isInt({ min: 1 }).withMessage('Choose the operational account'),
    ],
    validateRequest,
    insightsController.setInvestment
);

module.exports = router;
