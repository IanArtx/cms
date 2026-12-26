// ============================================================
// MEETINGS ROUTES (v1.79.0)
// Prefix: /api/meetings
//
// Statutory meetings (AGM / EGM / Board), the register of
// attendees, resolutions (ordinary, special, board, written) and the
// governance settings. Who may do what is checked in
// meetingsController.js / governanceService.js:
//   • run meetings (create, notice, attendance, votes, minutes):
//     MEETING_MANAGE, or the Admin / Director / Secretary /
//     Assistant Secretary roles
//   • see general meetings: MEETING_VIEW or Shareholder, plus anyone
//     on the meeting's register
//   • see board meetings: directors, plus anyone on the register
//   • confirm attendance / sign a written resolution: only the
//     person themselves
// The Auditor (external) has no access here.
// ============================================================

const router = require('express').Router();
const { authenticate, requireAssignedRole, requireConsent, blockAuditor } = require('../middleware/auth');
const c = require('../controllers/meetingsController');
const own = require('../controllers/internalMeetingsController'); // v1.101.0 — the company's own meetings
const { uploadSingle } = require('../middleware/upload');

router.use(authenticate);
router.use(requireAssignedRole);
router.use(requireConsent);
router.use(blockAuditor);
// Bodyless POSTs (open, close, withdraw…) arrive without req.body.
router.use((req, res, next) => { if (!req.body) req.body = {}; next(); });
// v1.81.0 — a meeting id / resolution id is always a number. Anything else
// (e.g. an old notification pointing at "/meetings/resolutions") is "not
// found" instead of being answered by another route's data.
const { createError } = require('../utils/errors');
router.param('id', (req, res, next, id) => (/^\d+$/.test(String(id)) ? next() : next(createError.notFound('Meeting not found'))));
for (const k of ['tid', 'aid', 'pid', 'docId']) router.param(k, (req, res, next, id) => (/^\d+$/.test(String(id)) ? next() : next(createError.notFound('Not found')))); // v1.101.0
router.param('rid', (req, res, next, id) => (/^\d+$/.test(String(id)) ? next() : next(createError.notFound('Resolution not found'))));

// ---- fixed paths first (before /:id) ----
router.get('/settings', c.getGovernanceSettings);
router.patch('/settings', c.updateGovernanceSettings);
router.get('/my-actions', c.myActions);
router.get('/document-categories', c.documentCategories);
router.post('/documents', c.saveStatutoryDocument);
router.post('/documents/:docId/reissue', (req, res, next) => { req.params.id = req.params.docId; next(); }, c.reissueUnderCurrentLaw); // v1.94.0

// v1.101.0 — the company's own types of meeting, regular meetings, action
// points, and agendas / minutes made before meetings had documents
router.get('/types', own.listTypes);
router.post('/types', own.createType);
router.patch('/types/:tid', own.updateType);
router.post('/preview', own.preview);
router.post('/plan', own.plan);
router.get('/actions', own.listActions);
router.patch('/actions/:aid', own.setAction);
router.get('/earlier-documents', own.earlierDocuments);
router.post('/earlier-documents/:docId', own.decideEarlier);

router.get('/resolutions', c.listResolutions);
router.post('/resolutions/written', c.createWrittenResolution);
router.get('/resolutions/:rid', c.getResolution);
router.patch('/resolutions/:rid', c.updateResolution);
router.post('/resolutions/:rid/vote', c.recordVote);
router.post('/resolutions/:rid/withdraw', c.withdrawResolution);
router.post('/resolutions/:rid/filed', c.markFiled);
router.post('/resolutions/:rid/sign', c.signWrittenResolution);

// ---- meetings ----
router.get('/', c.listMeetings);
router.post('/', c.createMeeting);
router.get('/:id', c.getMeeting);
router.patch('/:id', c.updateMeeting);
router.post('/:id/register/refresh', c.refreshRegister);
router.post('/:id/attendees', c.addAttendee);
router.patch('/:id/attendees/:aid', c.markAttendance);
router.delete('/:id/attendees/:aid', c.removeAttendee);
router.post('/:id/notice', c.issueNotice);
router.patch('/:id/notice-date', c.changeNoticeDate); // v1.87.0 — correct the notice date
router.put('/:id/signatories', c.setSignatories); // v1.88.0 — who signs this meeting's documents
// v1.87.0 — proxy forms filled in the system
router.get('/:id/proxy', c.getProxyForm);
router.post('/:id/proxy', c.lodgeProxy);
router.post('/:id/proxy/withdraw', c.withdrawProxy);
router.post('/:id/open', c.openMeeting);
router.post('/:id/confirm', c.confirmAttendance);
router.put('/:id/minutes', c.saveMinutes);
router.post('/:id/close', c.closeMeeting);
router.post('/:id/cancel', c.cancelMeeting);
router.post('/:id/resolutions', c.createMeetingResolution);
// v1.101.0
router.post('/:id/move', own.move);
router.post('/:id/cancel-planned', own.cancel);
router.post('/:id/invite', own.inviteNow);
router.post('/:id/answer', own.answer);
router.post('/:id/people', own.addPerson);
router.delete('/:id/people/:pid', own.removePerson);
router.put('/:id/record', own.saveRecord);
router.post('/:id/take-back', own.takeBack);
router.get('/:id/paper/:kind', own.paper);
router.post('/:id/papers', ...uploadSingle('document', 'documents'), own.addPaper);
router.delete('/:id/papers/:docId', own.removePaper);
router.get('/:id/documents/:docId', own.openDocument);

module.exports = router;
