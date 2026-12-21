// ============================================================
// LAWS ROUTES (v1.94.0)
// Prefix: /api/laws
//
// The Acts the system cites, in versions. Everyone signed in may read
// them (the citations appear on many pages); the Secretary, Assistant
// Secretary or Admin prepares a new version and a Director (not the
// preparer) approves it — checked in lawsController.js.
// The Auditor (external) has no access here.
// ============================================================

const router = require('express').Router();
const { authenticate, requireAssignedRole, requireConsent, blockAuditor } = require('../middleware/auth');
const c = require('../controllers/lawsController');

router.use(authenticate);
router.use(requireAssignedRole);
router.use(requireConsent);
router.use(blockAuditor);
router.use((req, res, next) => { if (!req.body) req.body = {}; next(); });
router.param('id', (req, res, next, id) => (/^\d+$/.test(id) ? next() : res.status(404).json({ success: false, message: 'Not found' })));

router.get('/', c.listLaws);
router.get('/current', c.currentLaws);
router.post('/versions', c.createVersion);
router.patch('/versions/:id', c.updateVersion);
router.post('/versions/:id/submit', c.submitVersion);
router.post('/versions/:id/withdraw', c.withdrawVersion);
router.post('/versions/:id/approve', c.approveVersion);
router.post('/versions/:id/reject', c.rejectVersion);
router.post('/provisions', c.addProvision);

module.exports = router;
