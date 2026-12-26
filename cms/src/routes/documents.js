// ============================================================
// DOCUMENTS ROUTES
// Prefix: /api/documents
// All routes require authentication.
//
// PERMISSION LEVELS:
//   - View documents: all authenticated members
//   - Upload documents: Secretary, Directors, Treasurer
//   - Generate documents: Secretary, Directors, Treasurer
//   - Approve documents: Directors, Treasurer
//   - Archive documents: Admin, Directors
//   - Manage templates: Admin only
// ============================================================

const router = require('express').Router();
const { body, param } = require('express-validator');
const { validateRequest, validators } = require('../middleware/validate');
const { authenticate, requireAssignedRole, requireConsent, blockAuditor, requirePermissions, requireRoles, requireAnyPermission } = require('../middleware/auth');
const { uploadSingle } = require('../middleware/upload');
const documentsController = require('../controllers/documentsController');
const documentLinksController = require('../controllers/documentLinksController'); // v1.78.0

// All routes require login
router.use(authenticate);
router.use(requireAssignedRole);
router.use(requireConsent);
// Documents are a mixed bag — some categories (Financial) are finance
// data, most (meeting minutes, correspondence, legal/compliance) are
// exactly what an Administrative Officer is hired to produce (Section
// 4.29). So only the Auditor is blocked from this whole file; the
// Administrative Officer's access to Financial-category documents
// specifically is filtered inside the controller instead (see
// isFinanceDocumentBlocked below), with staff_document_grants as the
// one explicit exception an Admin can carve out per document.
router.use(blockAuditor);
router.use((req, res, next) => require('../services/internalMeetingService').ready().then(() => next(), next)); // v1.101.0

// ============================================================
// TEMPLATE ROUTES
// ============================================================

// Get all templates — v1.69.1: DOCUMENT_VIEW or DOCUMENT_GENERATE (a
// role allowed to generate documents must be able to see the templates)
router.get('/templates',
    requireAnyPermission(['DOCUMENT_VIEW', 'DOCUMENT_GENERATE']),
    documentsController.getTemplates
);

// Create a template (Admin only)
router.post('/templates',
    requirePermissions(['SYSTEM_CONFIG']),
    [
        body('name')
            .trim().notEmpty().withMessage('Template name is required'),
        body('template_type')
            .isIn([
                'MEETING_MINUTES', 'MEETING_AGENDA', 'INVESTMENT_PROPOSAL',
                'FINANCIAL_REPORT_GENERAL', 'FINANCIAL_REPORT_INDIVIDUAL',
                'RECEIPT', 'RESOLUTION', 'CONTRACT', 'LOAN_AGREEMENT', 'GRANT_AGREEMENT', 'OTHER', 'BOND_CERTIFICATE', 'PROJECT_PROPOSAL', 'PROJECT_REPORT', // v1.85.0
                // v1.79.0 — statutory meeting documents
                'NOTICE_OF_MEETING', 'PROXY_FORM', 'ATTENDANCE_REGISTER', 'WRITTEN_RESOLUTION', 'CERTIFIED_RESOLUTION'
            ])
            .withMessage('Invalid template type'),
        body('template_body')
            .notEmpty().withMessage('Template body is required'),
        body('description')
            .optional().trim(),
    ],
    validateRequest,
    documentsController.createTemplate
);

// ============================================================
// GET ALL DOCUMENTS
// GET /api/documents?document_type=MEETING_MINUTES&status=FINAL
// ============================================================
router.get('/',
    requirePermissions(['DOCUMENT_VIEW']),
    documentsController.getAllDocuments
);

// ============================================================
// CATEGORY TILES (v1.81.0)
// GET /api/documents/category-summary — before /:id
// ============================================================
router.get('/category-summary',
    requirePermissions(['DOCUMENT_VIEW']),
    documentsController.getCategorySummary
);

// ============================================================
// UPLOAD A DOCUMENT
// POST /api/documents/upload
// ============================================================
router.post('/upload',
    requirePermissions(['DOCUMENT_UPLOAD']),
    ...uploadSingle('document', 'documents'),
    [
        body('category_id')
            .isInt({ min: 1 }).withMessage('A valid category is required'),
        body('title')
            .trim().notEmpty().withMessage('Document title is required'),
        body('document_type')
            .isIn([
                'MEETING_MINUTES', 'MEETING_AGENDA', 'INVESTMENT_PROPOSAL',
                'FINANCIAL_REPORT_GENERAL', 'FINANCIAL_REPORT_INDIVIDUAL',
                'RECEIPT', 'RESOLUTION', 'CONTRACT', 'LOAN_AGREEMENT', 'GRANT_AGREEMENT', 'OTHER', 'BOND_CERTIFICATE', 'PROJECT_PROPOSAL', 'PROJECT_REPORT', // v1.85.0
                // v1.79.0 — statutory meeting documents
                'NOTICE_OF_MEETING', 'PROXY_FORM', 'ATTENDANCE_REGISTER', 'WRITTEN_RESOLUTION', 'CERTIFIED_RESOLUTION'
            ])
            .withMessage('Invalid document type'),
        body('related_record_type').optional().trim(),
        // v1.81.0 — 0 / empty allowed: the Company Archive upload sent '0',
        // which this used to reject, so "Add to Archive" always failed.
        body('related_record_id').optional({ values: 'falsy' }).isInt({ min: 0 }),
        body('archive_type').optional({ values: 'falsy' }).isIn(['REGISTRATION', 'TAX_FILING', 'MOU', 'ACT', 'LICENSE', 'COMPLIANCE', 'LEGAL', 'OTHER']).withMessage('Invalid archive type'),
    ],
    validateRequest,
    documentsController.uploadDocument
);

// ============================================================
// GENERATE DOCUMENT FROM TEMPLATE
// POST /api/documents/generate
// ============================================================
router.post('/generate',
    requirePermissions(['DOCUMENT_GENERATE']),
    [
        body('template_id')
            .isInt({ min: 1 }).withMessage('A valid template is required'),
        body('category_id')
            .isInt({ min: 1 }).withMessage('A valid category is required'),
        body('title')
            .trim().notEmpty().withMessage('Document title is required'),
        body('document_type')
            .isIn([
                'MEETING_MINUTES', 'MEETING_AGENDA', 'INVESTMENT_PROPOSAL',
                'FINANCIAL_REPORT_GENERAL', 'FINANCIAL_REPORT_INDIVIDUAL',
                'RECEIPT', 'RESOLUTION', 'CONTRACT', 'LOAN_AGREEMENT', 'GRANT_AGREEMENT', 'OTHER', 'BOND_CERTIFICATE', 'PROJECT_PROPOSAL', 'PROJECT_REPORT', // v1.85.0
                // v1.79.0 — statutory meeting documents
                'NOTICE_OF_MEETING', 'PROXY_FORM', 'ATTENDANCE_REGISTER', 'WRITTEN_RESOLUTION', 'CERTIFIED_RESOLUTION'
            ])
            .withMessage('Invalid document type'),
        body('template_data')
            .optional().isObject(),
        body('related_record_type').optional().trim(),
        body('related_record_id').optional().isInt({ min: 1 }),
    ],
    validateRequest,
    documentsController.generateDocument
);

// ============================================================
// GET MY PENDING SIGNATURES (v1.44.0, Section 4.29)
// GET /api/documents/pending-signatures
// MUST be registered before GET /:id below — Express would otherwise
// match "pending-signatures" as the :id value (same hazard as
// /capital-goals/my-calls vs /:id, Section 33.7).
// ============================================================
router.get('/pending-signatures',
    documentsController.getMyPendingSignatures
);

// ============================================================
// GET MY DOCUMENTS (v1.65.0)
// GET /api/documents/mine
// Open to any authenticated member, no DOCUMENT_VIEW permission
// needed — it only ever returns documents the controller's own join
// proves belong to the caller (currently: their own Share Purchase
// Receipts). MUST be registered before GET /:id below, same reason as
// /pending-signatures above.
// ============================================================
router.get('/mine',
    documentsController.getMyDocuments
);

// ============================================================
// GET SHARE PURCHASE RECEIPTS — Treasury (v1.67.0)
// GET /api/documents/share-receipts?month=YYYY-MM&user_id=
// Every member's personal Share Purchase Receipts, for Treasury only
// (Treasurer / Assistant Treasurer / Admin) — deliberately NOT gated
// on DOCUMENT_VIEW, which Secretary/Directors also hold and which
// should not open other members' personal receipts. MUST be
// registered before GET /:id below.
// ============================================================
router.get('/share-receipts',
    requireRoles(['Treasurer', 'Assistant Treasurer', 'Admin']),
    documentsController.getShareReceipts
);

// ============================================================
// CONNECTED TRANSACTIONS (v1.78.0)
// GET    /api/documents/:id/transactions   (details need FINANCE_VIEW_ALL; others get the count)
// POST   /api/documents/:id/transactions   { transaction_ids[], confirm_additional? }
// DELETE /api/documents/:id/transactions/:transactionId
// ============================================================
// ============================================================
// DOCUMENTS NOT IN USE (v1.98.0) — who may do what is checked in the
// controller (the creator or the office marks; a Director agrees when the
// document was signed or approved)
// ============================================================
router.get('/unused', documentsController.listUnused);
router.post('/:id/unused', validators.idParam('id'), [
    body('kind').isIn(['MISTAKE', 'DUPLICATE', 'REPLACED']).withMessage('Choose mistake, duplicate or replaced'),
    body('reason').trim().isLength({ min: 5, max: 1000 }).withMessage('Give the reason (at least 5 characters)'),
    body('replaced_by').optional({ nullable: true, checkFalsy: true }).isInt({ min: 1 }).withMessage('Choose a document'),
], validateRequest, documentsController.markUnused);
router.post('/:id/unused/decide', validators.idParam('id'), [body('approve').isBoolean(), body('note').optional({ nullable: true }).isString().isLength({ max: 1000 })], validateRequest, documentsController.decideUnused);
router.post('/:id/unused/restore', validators.idParam('id'), [body('reason').trim().isLength({ min: 5, max: 1000 }).withMessage('Give the reason (at least 5 characters)')], validateRequest, documentsController.restoreUnused);

router.get('/:id/transactions',
    requirePermissions(['DOCUMENT_VIEW']),
    validators.idParam('id'),
    validateRequest,
    documentLinksController.getDocumentTransactions
);

router.post('/:id/transactions',
    requirePermissions(['DOCUMENT_VIEW', 'FINANCE_VIEW_ALL']),
    requireAnyPermission(['DOCUMENT_UPLOAD', 'FINANCE_TRANSACTION_CREATE']),
    validators.idParam('id'),
    [
        body('transaction_ids').isArray({ min: 1, max: 50 }).withMessage('Choose at least one transaction'),
        body('transaction_ids.*').isInt({ min: 1 }).withMessage('Invalid transaction'),
        body('confirm_additional').optional().isBoolean(),
        body('note').optional({ values: 'falsy' }).trim().isLength({ max: 500 }),
    ],
    validateRequest,
    documentLinksController.linkDocumentTransactions
);

router.delete('/:id/transactions/:transactionId',
    requirePermissions(['DOCUMENT_VIEW', 'FINANCE_VIEW_ALL']),
    requireAnyPermission(['DOCUMENT_UPLOAD', 'FINANCE_TRANSACTION_CREATE']),
    validators.idParam('id'),
    validators.idParam('transactionId'),
    validateRequest,
    documentLinksController.unlinkDocumentTransaction
);

// ============================================================
// GET SINGLE DOCUMENT
// GET /api/documents/:id
// ============================================================
router.get('/:id',
    requirePermissions(['DOCUMENT_VIEW']),
    validators.idParam('id'),
    validateRequest,
    documentsController.getDocumentById
);

// ============================================================
// DOWNLOAD / PREVIEW A DOCUMENT
// GET /api/documents/:id/download
// ============================================================
router.get('/:id/download',
    requirePermissions(['DOCUMENT_VIEW']),
    validators.idParam('id'),
    validateRequest,
    documentsController.downloadDocument
);

// ============================================================
// APPROVE DOCUMENT
// POST /api/documents/:id/approve
// ============================================================
router.post('/:id/approve',
    requirePermissions(['DOCUMENT_APPROVE']),
    validators.idParam('id'),
    validateRequest,
    documentsController.approveDocument
);

// ============================================================
// SIGN DOCUMENT (v1.23.0, Section 4.29)
// POST /api/documents/:id/sign
// v1.44.0 — no longer gated behind DOCUMENT_APPROVE. Being a
// currently-held required-signatory role for this document is what
// actually matters, and signSlot (signatureService.js) is what
// enforces that — the same pattern POST /certificates/rounds/:id/sign
// already used. Requiring DOCUMENT_APPROVE too meant a role added as
// a signatory in Settings -> Signatories couldn't sign unless an
// Admin separately remembered to also grant it that permission.
// ============================================================
router.post('/:id/sign',
    validators.idParam('id'),
    validateRequest,
    documentsController.signDocument
);

router.get('/:id/signatures',
    validators.idParam('id'),
    validateRequest,
    documentsController.getDocumentSignatures
);

// v1.24.0 — whichever company stamp(s) were baked onto this document
// once it became fully approved/signed (Section 4.30).
router.get('/:id/stamps',
    validators.idParam('id'),
    validateRequest,
    documentsController.getDocumentStamps
);

// ============================================================
// CREATE NEW VERSION
// POST /api/documents/:id/new-version
// ============================================================
router.post('/:id/new-version',
    requirePermissions(['DOCUMENT_UPLOAD']),
    ...uploadSingle('document', 'documents'),
    validators.idParam('id'),
    validateRequest,
    documentsController.createNewVersion
);

// ============================================================
// PUT ON / TAKE OFF A PROJECT OR INVESTMENT PAGE (v1.85.0)
// ============================================================
const pageRecordRules = [
    validators.idParam('id'),
    body('record_type').isIn(['projects', 'investments']).withMessage('Choose a project or an investment'),
    body('record_id').isInt({ min: 1 }).withMessage('Invalid record'),
];
router.post('/:id/attach', requirePermissions(['DOCUMENT_UPLOAD']), pageRecordRules, validateRequest, documentsController.attachDocument);
router.patch('/:id/record-section', requirePermissions(['DOCUMENT_UPLOAD']), validators.idParam('id'), validateRequest, documentsController.setRecordSection); // v1.88.0
router.post('/:id/detach', requirePermissions(['DOCUMENT_UPLOAD']), pageRecordRules, validateRequest, documentsController.detachDocument);

// ============================================================
// ARCHIVE DOCUMENT
// POST /api/documents/:id/archive
// ============================================================
router.post('/:id/archive',
    requirePermissions(['DOCUMENT_ARCHIVE']),
    validators.idParam('id'),
    validateRequest,
    documentsController.archiveDocument
);

// ============================================================
// TAKE OUT OF THE ARCHIVE (v1.81.0) — back among the regular documents
// POST /api/documents/:id/unarchive  { reason }
// ============================================================
router.post('/:id/unarchive',
    requirePermissions(['DOCUMENT_ARCHIVE']),
    validators.idParam('id'),
    body('reason').trim().isLength({ min: 3, max: 500 }).withMessage('Give a short reason (3–500 characters)'),
    validateRequest,
    documentsController.unarchiveDocument
);

// ============================================================
// DELETE (REMOVE FROM ARCHIVE) DOCUMENT (v1.46.0)
// DELETE /api/documents/:id
// Only ever succeeds on a document that's already ARCHIVED — see
// deleteDocument's own comment in documentsController.js.
// ============================================================
router.delete('/:id',
    requirePermissions(['DOCUMENT_DELETE']),
    validators.idParam('id'),
    validateRequest,
    documentsController.deleteDocument
);

module.exports = router;