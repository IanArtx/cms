// ============================================================
// CONSENT TO ELECTRONIC SIGNATURES ROUTES (v1.95.0)
// Prefix: /api/esign-consent
// Everyone signed in with a role; who sees the register and changes
// the settings is checked in esignConsentController.js. Not the
// Auditor. (No requireConsent here: it is the Membership Agreement,
// which this page does not need.)
// ============================================================

const router = require('express').Router();
const { authenticate, requireAssignedRole, blockAuditor } = require('../middleware/auth');
const c = require('../controllers/esignConsentController');

router.use(authenticate);
router.use(requireAssignedRole);
router.use(blockAuditor);
router.use((req, res, next) => { if (!req.body) req.body = {}; next(); });
router.param('id', (req, res, next, id) => (/^\d+$/.test(id) ? next() : res.status(404).json({ success: false, message: 'Not found' })));

router.get('/me', c.getMine);
router.post('/me', c.giveMine);
router.post('/me/withdraw', c.withdrawMine);
router.get('/register', c.getRegister);
router.get('/users/:id/history', c.getUserHistory);
router.get('/forms/:id', c.getForm);
router.get('/settings', c.getSettings);
router.patch('/settings', c.updateSettings);
router.get('/settings/wordings', c.getWordings);
router.get('/settings/wordings/:id', c.getWording);

module.exports = router;
