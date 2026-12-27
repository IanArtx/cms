// ============================================================
// SIDE FUND AND SAVINGS LEDGERS (v1.98.0) — see services/memberLedgerService.js
//   GET /api/side-fund/ledger/me               my own
//   GET /api/side-fund/ledger                  the whole fund (officers)
//   GET /api/side-fund/ledger/members/:userId  one member (officers)
//   GET /api/savings/ledger/me | /ledger | /ledger/members/:userId
// Optional ?from=YYYY-MM-DD&to=YYYY-MM-DD. Officers = Treasurer,
// Assistant Treasurer, Director, Admin (decided 26 Dec 2026).
// ============================================================

const { asyncHandler } = require('../utils/errors');
const { sendSuccess } = require('../utils/response');
const ledger = require('../services/memberLedgerService');
const trace = require('../services/savingsTraceService');

const LEDGER_ROLES = ['Treasurer', 'Assistant Treasurer', 'Director', 'Admin'];

module.exports = {
    LEDGER_ROLES,
    sideFundMine: asyncHandler(async (req, res) => sendSuccess(res, await ledger.sideFundMember(req.user.id, ledger.checkPeriod(req.query)))),
    sideFundOne: asyncHandler(async (req, res) => sendSuccess(res, await ledger.sideFundMember(parseInt(req.params.userId, 10), ledger.checkPeriod(req.query)))),
    sideFundAll: asyncHandler(async (req, res) => sendSuccess(res, await ledger.sideFundAll(ledger.checkPeriod(req.query)))),
    savingsMine: asyncHandler(async (req, res) => sendSuccess(res, await ledger.savingsLedger(req.user.id, ledger.checkPeriod(req.query)))),
    savingsOne: asyncHandler(async (req, res) => sendSuccess(res, await ledger.savingsLedger(parseInt(req.params.userId, 10), ledger.checkPeriod(req.query)))),
    // v1.102.1
    savingsTie: asyncHandler(async (req, res) => { const name = await trace.tie(parseInt(req.params.id, 10), parseInt(req.body.user_id, 10), req.user); sendSuccess(res, null, `Put under ${name}. No balance was changed.`); }),
    savingsSettle: asyncHandler(async (req, res) => { await trace.settleReversed(parseInt(req.params.id, 10), req.user); sendSuccess(res, null, 'Taken off the member\'s balance.'); }),
    savingsAll: asyncHandler(async (req, res) => sendSuccess(res, await ledger.savingsLedger(null, ledger.checkPeriod(req.query)))),
};
