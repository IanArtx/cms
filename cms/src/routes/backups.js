// ============================================================
// BACKUP ROUTES (v1.102.0) — /api/backups
// Admin and Directors only. The Admin sets up and makes backups; a
// Director approves where they go; the keepers open the password list.
//   GET  /connected/:kind        the provider sends the browser back here
//   GET  /  /waiting  /:id  /places/:id
//   POST /  /:id/again           make one now / send one again
//   GET  /:id/file               download from a place
//   PUT  /settings
//   POST /password  /password/prove  /sheet ; PUT, DELETE /keepers
//   POST /places/:kind/connect  /places/ask  /places/:id/decide  /places/:id/remove
// ============================================================
const router = require('express').Router();
const { body, param } = require('express-validator');
const { Readable } = require('stream');
const { authenticate, requireAssignedRole, requireConsent, requireRoles } = require('../middleware/auth');
const { validateRequest, validators } = require('../middleware/validate');
const { asyncHandler } = require('../utils/errors');
const { sendSuccess } = require('../utils/response');
const s = require('../services/backup/backupService');

router.get('/connected/:kind', async (req, res) => {
    const base = String(process.env.FRONTEND_URL || '').replace(/\/$/, '');
    try { await s.finishConnect(req.params.kind, req.query); res.redirect(`${base}/backups/connect/${encodeURIComponent(req.params.kind)}?connected=1`); } catch (e) {
        if (!e.isOperational && e.constructor.name !== 'PlaceError') require('../config/logger').error('Backup place', { error: e.message, stack: e.stack });
        const words = e.isOperational || e.constructor.name === 'PlaceError' ? e.message : 'The connection did not work. Please try again.';
        res.redirect(`${base}/backups/connect/${encodeURIComponent(req.params.kind)}?problem=${encodeURIComponent(words.slice(0, 300))}`);
    }
});

router.use(authenticate, requireAssignedRole, requireConsent);
router.get('/waiting', asyncHandler(async (req, res) => sendSuccess(res, await s.waiting(req.user)))); // [] for everyone else
router.use(requireRoles(['Admin', 'Director']));
const id = [validators.idParam('id'), validateRequest];
const text = (f, max = 500) => body(f).optional({ nullable: true }).isString().isLength({ max });

router.get('/', asyncHandler(async (req, res) => sendSuccess(res, await s.view(req.user))));
router.post('/', text('why', 300), body('places').optional().isArray(), validateRequest, asyncHandler(async (req, res) => { const b = await s.start({ user: req.user, why: req.body.why, places: req.body.places }); sendSuccess(res, b, `Backup ${b.no} is being made.`); }));
router.put('/settings', asyncHandler(async (req, res) => { await s.saveSettings(req.body, req.user); sendSuccess(res, null, 'Saved.'); }));
router.post('/password', body('password').isString(), text('where_kept', 200), validateRequest, asyncHandler(async (req, res) => { const no = await s.setPassword(req.body, req.user); sendSuccess(res, { no }, `Password number ${no} is set. New backups are locked with it.`); }));
router.post('/password/prove', body('password').isString(), validateRequest, asyncHandler(async (req, res) => { await s.prove(req.body, req.user); sendSuccess(res, null, 'Right. You know the backup password.'); }));
router.put('/keepers', body('user_id').isInt(), text('where_kept', 200), validateRequest, asyncHandler(async (req, res) => { await s.setKeeper(req.body, req.user); sendSuccess(res, null, 'Saved.'); }));
router.delete('/keepers/:id', id, asyncHandler(async (req, res) => sendSuccess(res, null, await s.dropKeeper(Number(req.params.id), req.user))));
router.post('/sheet', body('password').isString(), body('id').optional({ nullable: true }).isInt(), validateRequest, asyncHandler(async (req, res) => {
    const f = await s.openSheet(req.body.id ? Number(req.body.id) : null, req.body.password, req.user);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.setHeader('Cache-Control', 'no-store'); res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`); res.send(f.file);
}));
router.post('/places/ask', body('kind').isString(), text('folder', 120), text('addresses', 600), validateRequest, asyncHandler(async (req, res) => sendSuccess(res, null, await s.askForPlace(req.body, req.user))));
router.post('/places/:kind/connect', param('kind').isAlpha(), validateRequest, asyncHandler(async (req, res) => sendSuccess(res, await s.startConnect(req.params.kind, req.user))));
router.get('/places/:id', id, asyncHandler(async (req, res) => sendSuccess(res, await s.oneplace(Number(req.params.id)))));
router.post('/places/:id/decide', id, body('approve').isBoolean(), text('reason'), validateRequest, asyncHandler(async (req, res) => { const yes = req.body.approve === true; await s.decidePlace(Number(req.params.id), { approve: yes, reason: req.body.reason }, req.user); sendSuccess(res, null, yes ? 'Approved. The next backup goes there too.' : 'Declined.'); }));
router.post('/places/:id/remove', id, text('reason'), validateRequest, asyncHandler(async (req, res) => { await s.removePlace(Number(req.params.id), req.body, req.user); sendSuccess(res, null, 'Taken off. The copies already there stay.'); }));
router.get('/:id', id, asyncHandler(async (req, res) => sendSuccess(res, await s.one(Number(req.params.id)))));
router.post('/:id/again', id, asyncHandler(async (req, res) => { await s.sendAgain(Number(req.params.id), req.user); sendSuccess(res, null, 'It is being sent again.'); }));
router.get('/:id/file', id, asyncHandler(async (req, res) => {
    const f = await s.download(Number(req.params.id), req.user);
    res.setHeader('Content-Type', 'application/zip'); res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`); if (f.bytes) res.setHeader('Content-Length', String(f.bytes));
    Readable.fromWeb(f.body).on('error', () => res.destroy()).pipe(res);
}));
module.exports = router;
