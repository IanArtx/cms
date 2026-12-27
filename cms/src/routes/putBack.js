// ============================================================
// PUTTING A BACKUP BACK (v1.102.0) — /api/put-back
// Works only on a new, empty system, with the key PUT_BACK_KEY of that
// server (header X-Put-Back-Key). See services/backup/restoreService.js.
// ============================================================
const express = require('express');
const { asyncHandler } = require('../utils/errors');
const { sendSuccess } = require('../utils/response');
const s = require('../services/backup/restoreService');

const router = express.Router();
router.get('/status', asyncHandler(async (req, res) => sendSuccess(res, await s.status())));
router.use((req, res, next) => { try { s.checkKey(req.headers['x-put-back-key']); next(); } catch (e) { next(e); } });
router.get('/progress', asyncHandler(async (req, res) => sendSuccess(res, await s.progress())));
router.post('/file', express.raw({ type: 'application/octet-stream', limit: '12mb' }), asyncHandler(async (req, res) => sendSuccess(res, await s.takePart({ at: Number(req.query.at) || 0, size: Number(req.query.size) || 0, body: Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0) }))));
router.post('/', asyncHandler(async (req, res) => { await s.begin(req.body || {}); sendSuccess(res, null, 'The backup is being put back.'); }));
router.post('/admin-password', asyncHandler(async (req, res) => { await s.adminPassword(req.body || {}); sendSuccess(res, null, 'The password is set. You can sign in now.'); }));
router.post('/open', asyncHandler(async (req, res) => { const r = await s.openForAll(); sendSuccess(res, r, `${r.sent} of ${r.people} emails were sent.`); }));
module.exports = router;
