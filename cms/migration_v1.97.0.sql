-- ============================================================
-- MIGRATION v1.97.0 — ROUND 2 ASKS EACH RESERVE TO BE CONFIRMED;
-- HOLDING STATUS (URA RETURN, SECTION D PART 1)
--
-- Requested 23 Dec 2026 (pending-pack items 13 and 14):
--   "when a months target is not met and it's then it's second round,
--    the money in one's reserves should offer one a prompt to confirm
--    whether they still can make the reserve amount. They can also
--    adjust the amount up or down and then after they confirm that
--    amount they lock in is owed and also subject to fines if set. If a
--    member selects that they can no longer contribute the reserve
--    amount, it is dropped but a clear record of it is kept for
--    statistics evaluations."
-- Confirmed the same day:
--   * 7 days to answer; no answer = dropped (kept as "no answer").
--   * Changing up is allowed only up to what the month still needs.
--   * Round-2 fines: a setting on each goal, off by default; when on,
--     the same grace days and rates as round 1, counted from the
--     round-2 payment deadline.
--   * If the month is still short once everyone has answered, the
--     members who confirmed are asked once more, optionally, whether
--     they can add more.
--   * Pledges of past months are shown the new way (accepted /
--     reserved); an unpaid reserve from an old pledge stays owed. That
--     is a separate one-off script (convert_past_pledges_v1.97.0.js)
--     with a dry run; this file only adds the column it needs.
--   * Holding status: both companies hold no other company and are not
--     held by one ("Neither"), so nothing is entered now; the list of
--     related companies is the base for group accounting later.
--
-- Nothing in the books changes. Safe to run more than once.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. Round 2 — each reserve is asked, and answered
-- ------------------------------------------------------------
ALTER TABLE capital_call_fine_settings ADD COLUMN IF NOT EXISTS reserve_confirm_days INTEGER NOT NULL DEFAULT 7;
ALTER TABLE capital_call_fine_settings ADD COLUMN IF NOT EXISTS add_more_days INTEGER NOT NULL DEFAULT 3;
COMMENT ON COLUMN capital_call_fine_settings.reserve_confirm_days IS
    'v1.97.0 — days a member has to confirm, change or drop the reserve round 2 asks of them (no answer = dropped).';
COMMENT ON COLUMN capital_call_fine_settings.add_more_days IS
    'v1.97.0 — days to answer the one optional "can you add more?" question when a month is still short after everyone answered.';

ALTER TABLE capital_goals ADD COLUMN IF NOT EXISTS round2_fines_enabled BOOLEAN NOT NULL DEFAULT FALSE;
COMMENT ON COLUMN capital_goals.round2_fines_enabled IS
    'v1.97.0 — when TRUE, a confirmed round-2 amount paid after the round-2 deadline is fined with the round-1 grace days and rates. Off by default.';

ALTER TABLE capital_goal_monthly_calls ADD COLUMN IF NOT EXISTS round2_need_goal NUMERIC(20, 4);
ALTER TABLE capital_goal_monthly_calls ADD COLUMN IF NOT EXISTS round2_confirm_by DATE;
ALTER TABLE capital_goal_monthly_calls ADD COLUMN IF NOT EXISTS round2_add_more_sent_at TIMESTAMPTZ;
COMMENT ON COLUMN capital_goal_monthly_calls.round2_need_goal IS
    'v1.97.0 — what round 2 had to find (this month''s shortfall + any carried forward), in the goal''s currency, when round 2 opened.';
COMMENT ON COLUMN capital_goal_monthly_calls.round2_confirm_by IS
    'v1.97.0 — last day to answer the reserve question. NULL = a round 2 from before v1.97.0.';

ALTER TABLE capital_goal_pledges DROP CONSTRAINT IF EXISTS capital_goal_pledges_reserve_status_check;
ALTER TABLE capital_goal_pledges ADD CONSTRAINT capital_goal_pledges_reserve_status_check
    CHECK (reserve_status IS NULL OR reserve_status IN ('HELD', 'CALLED', 'RELEASED', 'DROPPED'));
COMMENT ON COLUMN capital_goal_pledges.reserve_status IS
    'v1.93.0 / v1.97.0 — HELD (waiting) / CALLED (confirmed in round 2, owed) / RELEASED (not needed) / DROPPED (the member could not give it, or did not answer).';

ALTER TABLE capital_goal_pledges ADD COLUMN IF NOT EXISTS reserve_in_pledge BOOLEAN NOT NULL DEFAULT FALSE;
COMMENT ON COLUMN capital_goal_pledges.reserve_in_pledge IS
    'v1.97.0 — a pledge of a month before v1.93.0, converted: the part above the equal share is shown as a reserve called, but stays inside this pledge (pledged_amount is still all that was owed, so nothing paid or owed changes).';

CREATE TABLE IF NOT EXISTS capital_goal_reserve_requests (
    id                SERIAL PRIMARY KEY,
    monthly_call_id   INTEGER       NOT NULL REFERENCES capital_goal_monthly_calls(id),
    user_id           INTEGER       NOT NULL REFERENCES users(id),
    kind              VARCHAR(10)   NOT NULL CHECK (kind IN ('RESERVE', 'ADD_MORE')),
    source_pledge_id  INTEGER       REFERENCES capital_goal_pledges(id),
    currency_id       INTEGER       NOT NULL REFERENCES currencies(id),
    reserved_amount   NUMERIC(20,4) NOT NULL DEFAULT 0,
    asked_amount      NUMERIC(20,4) NOT NULL DEFAULT 0,
    rate_to_goal      NUMERIC(24,10) NOT NULL DEFAULT 1,
    answer_by         DATE          NOT NULL,
    status            VARCHAR(12)   NOT NULL DEFAULT 'WAITING'
                      CHECK (status IN ('WAITING', 'CONFIRMED', 'CHANGED', 'DECLINED', 'NO_ANSWER', 'RELEASED')),
    confirmed_amount  NUMERIC(20,4),
    answered_at       TIMESTAMPTZ,
    note              TEXT,
    round2_pledge_id  INTEGER       REFERENCES capital_goal_pledges(id),
    created_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    CONSTRAINT capital_goal_reserve_requests_one UNIQUE (monthly_call_id, user_id, kind),
    CONSTRAINT capital_goal_reserve_requests_amounts CHECK (asked_amount >= 0 AND reserved_amount >= 0 AND (confirmed_amount IS NULL OR confirmed_amount >= 0))
);
CREATE INDEX IF NOT EXISTS idx_cg_reserve_requests_user ON capital_goal_reserve_requests (user_id, status);
CREATE INDEX IF NOT EXISTS idx_cg_reserve_requests_call ON capital_goal_reserve_requests (monthly_call_id);
COMMENT ON TABLE capital_goal_reserve_requests IS
    'v1.97.0 — every round-2 question and its answer, kept for good (statistics): RESERVE = "can you still give your reserve?" (asked_amount = its share of what is short); ADD_MORE = the one optional "can you add more?" when a month is still short. CONFIRMED / CHANGED lock the amount in as owed (round2_pledge_id); DECLINED / NO_ANSWER drop it; RELEASED = no longer needed.';

-- ------------------------------------------------------------
-- 2. Holding status — related companies (URA return, Sec D Part 1)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS company_relations (
    id             SERIAL PRIMARY KEY,
    relation       VARCHAR(20)   NOT NULL CHECK (relation IN ('HOLDING_COMPANY', 'SUBSIDIARY')),
    name           VARCHAR(200)  NOT NULL,
    tin            VARCHAR(20),
    country        VARCHAR(80)   NOT NULL DEFAULT 'Uganda',
    address        TEXT,
    percentage     NUMERIC(7,4)  NOT NULL CHECK (percentage > 0 AND percentage <= 100),
    from_date      DATE          NOT NULL,
    to_date        DATE,
    notes          TEXT,
    ended_reason   TEXT,
    created_by     INTEGER       REFERENCES users(id),
    created_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    updated_by     INTEGER       REFERENCES users(id),
    updated_at     TIMESTAMPTZ,
    CONSTRAINT company_relations_dates CHECK (to_date IS NULL OR to_date >= from_date)
);
COMMENT ON TABLE company_relations IS
    'v1.97.0 — companies this company holds shares in (SUBSIDIARY: percentage = what this company holds) or that hold this company (HOLDING_COMPANY: percentage = what they hold), with the dates. The holding status (Neither / Holding / Subsidiary / Both) is worked out from the rows in force on a date, never typed, so it cannot disagree with them. The base for group accounting later (pending-pack item 15).';

COMMIT;
