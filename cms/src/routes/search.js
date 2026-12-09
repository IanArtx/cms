// ============================================================
// SEARCH ROUTES
// Prefix: /api/search
// ============================================================

const router = require('express').Router();
const { query } = require('express-validator');
const { validateRequest } = require('../middleware/validate');
const { authenticate, requireAssignedRole, requireConsent, blockFinanceRestricted } = require('../middleware/auth');
const searchController = require('../controllers/searchController');

router.use(authenticate);
router.use(requireAssignedRole);
router.use(requireConsent);
router.use(blockFinanceRestricted);

// ============================================================
// GLOBAL SEARCH
// GET /api/search?q=...
// ============================================================
router.get('/',
    [ query('q').isString().isLength({ min: 2 }).withMessage('Search term must be at least 2 characters') ],
    validateRequest,
    searchController.globalSearch
);

// ============================================================
// RESOLVE A CODE FROM A PRINTED DOCUMENT (v1.92.0)
// GET /api/search/resolve?code=<reference code or Document ID>
// ============================================================
router.get('/resolve',
    [ query('code').isString().isLength({ min: 4, max: 100 }).withMessage('Give a reference code or Document ID') ],
    validateRequest,
    searchController.resolveCode
);

module.exports = router;
