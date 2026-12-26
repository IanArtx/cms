// ============================================================
// THE MANUAL WITH PICTURES (v1.100.0) — /api/visual-manual
// A PDF made from an invented company (no real data), one for the whole
// system. It is kept with the code in cms/assets/manual and only people
// signed in with a role can read it.
//   GET /        { version, made_on, pages, bytes } or null
//   GET /file    the PDF
// Replaced every five minor versions (v1.100, v1.105 …), or sooner when
// the layout changes.
// ============================================================
const router = require('express').Router();
const fs = require('fs');
const path = require('path');
const { authenticate, requireAssignedRole } = require('../middleware/auth');
const { asyncHandler, createError } = require('../utils/errors');
const { sendSuccess } = require('../utils/response');

const DIR = path.join(__dirname, '..', '..', 'assets', 'manual');
const about = () => { try { const x = JSON.parse(fs.readFileSync(path.join(DIR, 'manual.json'), 'utf8')); return { ...x, bytes: fs.statSync(path.join(DIR, 'visual-manual.pdf')).size }; } catch { return null; } };
router.use(authenticate, requireAssignedRole);
router.get('/', asyncHandler(async (req, res) => sendSuccess(res, about())));
router.get('/file', asyncHandler(async (req, res) => {
    const x = about();
    if (!x) throw createError.notFound('The manual with pictures is not here.');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="CMS_visual_manual_v${x.version}.pdf"`);
    fs.createReadStream(path.join(DIR, 'visual-manual.pdf')).pipe(res);
}));
module.exports = router;
