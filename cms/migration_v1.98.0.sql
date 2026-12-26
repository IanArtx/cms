-- ============================================================
-- MIGRATION v1.98.0 — CORRECTIONS: CAPITAL GOALS ARE APPROVED AND CAN BE
-- CORRECTED; SIDE FUND CREDIT FOLLOWS REVERSALS; LEDGERS FOR THE SIDE
-- FUND AND SAVINGS; DOCUMENTS NOT IN USE
--
-- Requested 26 Dec 2026:
--   "making a primary goal and then realise that it was entered
--    incorrectly and cancel it blocks any entry of a new primary goal …
--    making editing much more in depth of the entry data but with
--    approval requirements including an approval before a goal is
--    adopted. A bad entry can be classified as such and fixed or
--    cancelled. Cancelling a goal which hadn't started collecting
--    contributions disconnects it totally but that record is kept. On
--    the other hand a goal that had collected contributions keeps all
--    data and records but shouldn't affect new goal entries."
--   "there should be a way of marking those documents and keeping them
--    seperate from the used documents"
-- Confirmed the same day:
--   * One Director approves a new goal, a change to it, or its
--     cancellation — never the person who entered it.
--   * Once a goal has collected money, an approved edit changes only the
--     open and future months; closed months and past payments keep their
--     figures.
--   * A document is marked by its creator or the office (Secretary,
--     Assistant Secretary, Admin); a signed or approved one also needs a
--     Director.
--
-- Nothing in the books changes. Safe to run more than once.
-- The members' side fund months and credit are put right by a separate
-- script with a dry run: repair_side_fund_credit_v1.98.0.js.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. Capital goals — proposed, approved, corrected, cancelled
-- ------------------------------------------------------------
ALTER TABLE capital_goals DROP CONSTRAINT IF EXISTS capital_goals_status_check;
ALTER TABLE capital_goals ADD CONSTRAINT capital_goals_status_check
    CHECK (status IN ('PROPOSED', 'ACTIVE', 'COMPLETED', 'CANCELLED', 'REJECTED'));
COMMENT ON COLUMN capital_goals.status IS
    'PROPOSED (v1.98.0: waiting for a Director, no months and no pledges yet) / ACTIVE (adopted) / COMPLETED / CANCELLED / REJECTED (a Director said no; can be corrected and proposed again).';

ALTER TABLE capital_goals ADD COLUMN IF NOT EXISTS adopted_by INTEGER REFERENCES users(id);
ALTER TABLE capital_goals ADD COLUMN IF NOT EXISTS adopted_at TIMESTAMPTZ;
ALTER TABLE capital_goals ADD COLUMN IF NOT EXISTS cancelled_by INTEGER REFERENCES users(id);
ALTER TABLE capital_goals ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE capital_goals ADD COLUMN IF NOT EXISTS cancel_reason TEXT;
ALTER TABLE capital_goals ADD COLUMN IF NOT EXISTS entered_by_mistake BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE capital_goals ADD COLUMN IF NOT EXISTS cancelled_with_money BOOLEAN;
COMMENT ON COLUMN capital_goals.entered_by_mistake IS
    'v1.98.0 — the goal was a wrong entry (kept as a record, never counted).';
COMMENT ON COLUMN capital_goals.cancelled_with_money IS
    'v1.98.0 — TRUE when the goal had collected money before it was cancelled: its contributions, pledges and months are all kept with it. FALSE: nothing had been collected, so it was disconnected. NULL: cancelled before v1.98.0 or not cancelled.';

-- One primary goal per year counts only goals that are really used.
DROP INDEX IF EXISTS one_primary_capital_goal_per_year;
CREATE UNIQUE INDEX one_primary_capital_goal_per_year
    ON capital_goals (fiscal_year)
    WHERE goal_type = 'PRIMARY' AND status NOT IN ('CANCELLED', 'REJECTED');

CREATE TABLE IF NOT EXISTS capital_goal_changes (
    id               SERIAL PRIMARY KEY,
    capital_goal_id  INTEGER      NOT NULL REFERENCES capital_goals(id),
    kind             VARCHAR(10)  NOT NULL CHECK (kind IN ('ADOPT', 'EDIT', 'CANCEL')),
    payload          JSONB        NOT NULL DEFAULT '{}'::jsonb,
    before_values    JSONB,
    effect           JSONB,
    reason           TEXT,
    status           VARCHAR(10)  NOT NULL DEFAULT 'PENDING'
                     CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN')),
    requested_by     INTEGER      NOT NULL REFERENCES users(id),
    requested_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    decided_by       INTEGER      REFERENCES users(id),
    decided_at       TIMESTAMPTZ,
    decision_note    TEXT
);
CREATE INDEX IF NOT EXISTS idx_capital_goal_changes_goal ON capital_goal_changes (capital_goal_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_capital_goal_changes_one_pending
    ON capital_goal_changes (capital_goal_id) WHERE status = 'PENDING';
COMMENT ON TABLE capital_goal_changes IS
    'v1.98.0 — every proposal, edit and cancellation of a capital goal, with what was asked (payload), the values before, what it does (effect), who asked, and the Director who approved or refused it. Kept for good.';

-- Goals cancelled before this update: their open months stop, so the
-- nightly run no longer opens a second round for them. Pledges, payments
-- and contributions are not touched.
UPDATE capital_goal_monthly_calls mc
SET    status = 'CLOSED'
FROM   capital_goals g
WHERE  g.id = mc.capital_goal_id AND g.status = 'CANCELLED' AND mc.status <> 'CLOSED';

-- ------------------------------------------------------------
-- 2. Documents not in use
-- ------------------------------------------------------------
ALTER TABLE documents ADD COLUMN IF NOT EXISTS unused_kind         VARCHAR(12);
ALTER TABLE documents ADD COLUMN IF NOT EXISTS unused_status       VARCHAR(10);
ALTER TABLE documents ADD COLUMN IF NOT EXISTS unused_from_status  VARCHAR(30);
ALTER TABLE documents ADD COLUMN IF NOT EXISTS unused_reason       TEXT;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS unused_replaced_by  INTEGER REFERENCES documents(id);
ALTER TABLE documents ADD COLUMN IF NOT EXISTS unused_by           INTEGER REFERENCES users(id);
ALTER TABLE documents ADD COLUMN IF NOT EXISTS unused_at           TIMESTAMPTZ;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS unused_decided_by   INTEGER REFERENCES users(id);
ALTER TABLE documents ADD COLUMN IF NOT EXISTS unused_decided_at   TIMESTAMPTZ;
ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_unused_check;
ALTER TABLE documents ADD CONSTRAINT documents_unused_check CHECK (
    (unused_status IS NULL AND unused_kind IS NULL)
    OR (unused_status IN ('PENDING', 'CONFIRMED') AND unused_kind IN ('MISTAKE', 'DUPLICATE', 'REPLACED') AND unused_reason IS NOT NULL));
CREATE INDEX IF NOT EXISTS idx_documents_unused ON documents (unused_status) WHERE unused_status IS NOT NULL;
COMMENT ON COLUMN documents.unused_status IS
    'v1.98.0 — NULL: a normal document. PENDING: asked to be marked as not in use, waiting for a Director (signed or approved documents). CONFIRMED: not in use — kept in its own section, stamped, never offered for signing.';

COMMIT;
