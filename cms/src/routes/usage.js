// SYSTEM USE (v1.100.0) — POST /api/usage: { part } or { task, step, seconds }
// Sent at most once a month per part and browser. Answers nothing.
const router = require('express').Router();
const { body } = require('express-validator');
const { authenticate, requireAssignedRole } = require('../middleware/auth');
const { validateRequest } = require('../middleware/validate');
const { asyncHandler } = require('../utils/errors');
const u = require('../services/usageService');

router.post('/', authenticate, requireAssignedRole, body('part').optional().isIn(Object.keys(u.PARTS)), body('task').optional().isIn(Object.keys(u.TASKS)), body('step').optional().isIn(['start', 'finish']), body('seconds').optional().isInt({ min: 0, max: 86400 }), validateRequest,
    asyncHandler(async (req, res) => {
        if (!(req.user.roles || []).includes('Auditor')) {
            if (req.body.part) await u.seen(req.user.id, req.body.part);
            if (req.body.task) await u.task(req.body.task, req.body.step || 'start', req.body.seconds);
        }
        res.status(204).end();
    }));
module.exports = router;
