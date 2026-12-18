-- ============================================================
-- MIGRATION v1.93.0 — pledges accepted up to the equal share (the rest
-- reserved for round 2), "I have paid" by the member, a contribution
-- that pays a chosen pledge, fines pardoned on their own, and earlier
-- money allocated to pledges
--
-- Requested directly (18 Dec 2026):
--   "when people bid in the first round the treasurer accepts their
--    pledge and then they have to pay as per the preset rules. If they
--    pledge a higher amount the equal amount is accepted first and the
--    balance is reserved for the second round. When one's pledge is
--    accepted then the rules apply as set but when rejected the pledge
--    is dropped. The pledge can be, automatically by the system,
--    accepted until the equal share of the total pledge amount that
--    month or period and shows the reserved balance if accepted.
--    The treasurer the records the accepted pledges as paid when paid.
--    … when doing a contributions entry, the treasurer can pick one's
--    pledge … on the pledger's side, they can already confirm that they
--    paid a pledge and the treasurer confirms …
--    fines can be pardoned in general but that record kept and even on
--    pledges when one pays late.
--    … allocate previously contributed monies that appear outside a
--    pledge as one's pledges".
-- Confirmed the same day: the system accepts at once (the Treasurer can
-- still reject); round 2 calls the reserves in proportion to each one's
-- reserve; no fines on allocated earlier money; any fine can be pardoned
-- by a Treasurer, Assistant Treasurer, Admin or Director (never their
-- own).
--
-- WHAT THE COLUMNS MEAN FROM NOW ON (capital_goal_pledges)
--   offered_amount   what the member pledged (offered)
--   pledged_amount   what was ACCEPTED — what the member owes on this
--                    pledge (unchanged meaning everywhere it is used:
--                    "still owed" = pledged_amount − amount_settled)
--   reserved_amount  the part of a round-1 offer above the equal share,
--                    held for round 2
--   reserve_status   HELD (waiting for round 2) / CALLED (round 2 asked
--                    for some or all of it) / RELEASED (not needed)
--   reserve_called_amount  how much of the reserve round 2 asked for
--   source_pledge_id a round-2 pledge made from a member's reserve
--   allocated_from_earlier  a pledge made by the Treasurer to hold money
--                    contributed earlier without a pledge
--
-- Existing pledges: only months still in round 1 are converted (the
-- open pledge is accepted up to the equal share, never below what was
-- already paid; the rest is reserved). Months already past round 1 keep
-- their figures as recorded — nothing that was owed or paid there
-- changes. Safe to run more than once.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. Accepted / reserved
-- ------------------------------------------------------------
ALTER TABLE capital_goal_pledges ADD COLUMN IF NOT EXISTS offered_amount NUMERIC(20, 4);
ALTER TABLE capital_goal_pledges ADD COLUMN IF NOT EXISTS reserved_amount NUMERIC(20, 4) NOT NULL DEFAULT 0;
ALTER TABLE capital_goal_pledges ADD COLUMN IF NOT EXISTS reserve_status VARCHAR(12);
ALTER TABLE capital_goal_pledges ADD COLUMN IF NOT EXISTS reserve_called_amount NUMERIC(20, 4) NOT NULL DEFAULT 0;
ALTER TABLE capital_goal_pledges ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ;
ALTER TABLE capital_goal_pledges ADD COLUMN IF NOT EXISTS accepted_by INTEGER REFERENCES users(id);
ALTER TABLE capital_goal_pledges ADD COLUMN IF NOT EXISTS source_pledge_id INTEGER REFERENCES capital_goal_pledges(id);
ALTER TABLE capital_goal_pledges ADD COLUMN IF NOT EXISTS allocated_from_earlier BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE capital_goal_pledges DROP CONSTRAINT IF EXISTS capital_goal_pledges_reserve_status_check;
ALTER TABLE capital_goal_pledges ADD CONSTRAINT capital_goal_pledges_reserve_status_check
    CHECK (reserve_status IS NULL OR reserve_status IN ('HELD', 'CALLED', 'RELEASED'));
ALTER TABLE capital_goal_pledges DROP CONSTRAINT IF EXISTS capital_goal_pledges_reserve_check;
ALTER TABLE capital_goal_pledges ADD CONSTRAINT capital_goal_pledges_reserve_check
    CHECK (reserved_amount >= 0 AND reserve_called_amount >= 0 AND reserve_called_amount <= reserved_amount + 0.0001);
COMMENT ON COLUMN capital_goal_pledges.offered_amount IS
    'v1.93.0 — what the member pledged. pledged_amount is what was accepted (owed); the rest of a round-1 offer is reserved_amount.';
COMMENT ON COLUMN capital_goal_pledges.pledged_amount IS
    'What was accepted on this pledge — what the member owes (still owed = pledged_amount − amount_settled). Since v1.93.0 a round-1 pledge is accepted up to the equal share.';
COMMENT ON COLUMN capital_goal_pledges.reserved_amount IS
    'v1.93.0 — the part of a round-1 offer above the equal share, held for round 2 (reserve_status HELD → CALLED or RELEASED).';
COMMENT ON COLUMN capital_goal_pledges.accepted_by IS
    'v1.93.0 — who accepted the pledge; NULL with accepted_at set = accepted by the system.';
COMMENT ON COLUMN capital_goal_pledges.source_pledge_id IS
    'v1.93.0 — a round-2 pledge made from this round-1 pledge''s reserve.';

ALTER TABLE capital_goal_monthly_calls ADD COLUMN IF NOT EXISTS round2_from_reserves BOOLEAN NOT NULL DEFAULT FALSE;
COMMENT ON COLUMN capital_goal_monthly_calls.round2_from_reserves IS
    'v1.93.0 — round 2 of this month was made from the members'' reserves (no new pledges in round 2).';

-- Existing pledges: what was pledged is what was offered.
-- Months still in round 1: the open pledge is accepted up to the equal
-- share (never below what is already paid); the rest is reserved.
WITH conv AS (
    SELECT p.id,
           p.pledged_amount AS offered,
           CASE WHEN mc.status = 'ITERATION_1' AND p.iteration = 1
                     AND p.status IN ('PENDING', 'PARTIAL')
                     AND COALESCE(p.is_system_generated, FALSE) = FALSE
                THEN GREATEST(LEAST(p.pledged_amount, p.baseline_amount_snapshot), p.amount_settled)
                ELSE p.pledged_amount END AS accepted
    FROM   capital_goal_pledges p
    JOIN   capital_goal_monthly_calls mc ON mc.id = p.monthly_call_id
    WHERE  p.offered_amount IS NULL
)
UPDATE capital_goal_pledges p
SET    offered_amount  = c.offered,
       pledged_amount  = c.accepted,
       reserved_amount = c.offered - c.accepted,
       reserve_status  = CASE WHEN c.offered - c.accepted > 0.0001 THEN 'HELD' ELSE NULL END,
       status          = CASE WHEN p.status IN ('PENDING', 'PARTIAL') AND p.amount_settled > 0
                                   AND p.amount_settled >= c.accepted - 0.0001
                              THEN 'FULFILLED' ELSE p.status END,
       accepted_at     = CASE WHEN p.status <> 'REJECTED' THEN COALESCE(p.submitted_at, NOW()) ELSE NULL END
FROM   conv c
WHERE  c.id = p.id;

-- ------------------------------------------------------------
-- 2. "I have paid" — the member says a payment was made; the Treasurer
--    confirms it (records the payment) or declines it
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS capital_goal_payment_claims (
    id                SERIAL PRIMARY KEY,
    pledge_id         INTEGER       NOT NULL REFERENCES capital_goal_pledges(id),
    user_id           INTEGER       NOT NULL REFERENCES users(id),
    amount            NUMERIC(20,4) NOT NULL CHECK (amount > 0),
    paid_date         DATE          NOT NULL,
    method            VARCHAR(30)   NOT NULL,
    payment_reference VARCHAR(120),
    note              TEXT,
    status            VARCHAR(12)   NOT NULL DEFAULT 'WAITING'
                      CHECK (status IN ('WAITING', 'CONFIRMED', 'DECLINED', 'WITHDRAWN')),
    decided_by        INTEGER REFERENCES users(id),
    decided_at        TIMESTAMPTZ,
    decline_reason    TEXT,
    payment_id        INTEGER REFERENCES capital_goal_pledge_payments(id),
    created_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_payment_claims_pledge ON capital_goal_payment_claims (pledge_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_claims_one_waiting
    ON capital_goal_payment_claims (pledge_id) WHERE status = 'WAITING';
COMMENT ON TABLE capital_goal_payment_claims IS
    'v1.93.0 — "I have paid": a member says a pledge payment was made; the Treasurer confirms it (the payment is then recorded as usual) or declines it with a reason.';

-- ------------------------------------------------------------
-- 3. Earlier money allocated to a pledge — the payment row points to the
--    contribution that was already recorded; nothing new in the books
-- ------------------------------------------------------------
ALTER TABLE capital_goal_pledge_payments ADD COLUMN IF NOT EXISTS is_allocation BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE capital_goal_pledge_payments ADD COLUMN IF NOT EXISTS allocation_reason TEXT;
COMMENT ON COLUMN capital_goal_pledge_payments.is_allocation IS
    'v1.93.0 — money contributed earlier without a pledge, allocated to this pledge by the Treasurer. No new transaction; no late fine.';

-- ------------------------------------------------------------
-- 4. Fines pardoned on their own (status WAIVED, waived_by / waived_at /
--    waive_reason — the columns exist since v1.90.0). Nothing to add
--    but a note.
-- ------------------------------------------------------------
-- The roles that may pardon a fine must be able to see the fines: the
-- Treasurer, Assistant Treasurer and Admin already can; a Director gets
-- "View every member's fines" (FINE_VIEW — viewing only).
INSERT INTO role_permissions (role_id, permission_id, granted_by)
SELECT r.id, p.id, g.uid
FROM   roles r
JOIN   permissions p ON p.code = 'FINE_VIEW'
CROSS JOIN (SELECT MIN(id) AS uid FROM users) g
WHERE  r.name IN ('Director', 'Treasurer', 'Assistant Treasurer', 'Admin')
AND    g.uid IS NOT NULL
ON CONFLICT (role_id, permission_id) DO NOTHING;

COMMENT ON COLUMN fines.waive_reason IS
    'Why the fine was pardoned (status WAIVED) — with a pledge (v1.90.0) or on its own (v1.93.0, by a Treasurer, Assistant Treasurer, Admin or Director, never their own).';

COMMIT;
