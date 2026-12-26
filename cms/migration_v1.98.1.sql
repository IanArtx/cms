-- ============================================================
-- MIGRATION v1.98.1 — LATE FINES ON CAPITAL GOALS CAN BE SWITCHED OFF
--
-- Requested 26 Dec 2026: "I would also like that fines can be
-- deactivated for capital goals entirely or even for each goal made".
--
--   * Company switch (Settings > Capital Goals): off = no late fine on
--     any capital goal, whatever each goal says.
--   * Switch on each goal: chosen when it is proposed; changed later
--     like any other change to a goal (one Director approves).
--   * Round-2 fines (v1.97.0) stay a setting of their own and count only
--     while the goal's late fines are on.
--
-- Both start ON, so nothing changes until someone switches them off. A
-- switch applies to payments recorded from then on. Fines already given
-- stay (they can be pardoned), a late payment is still marked as late,
-- and nothing is fined afterwards when fines are switched on again.
-- Nothing in the books changes. Safe to run more than once.
-- ============================================================

BEGIN;

ALTER TABLE capital_call_fine_settings ADD COLUMN IF NOT EXISTS fines_enabled BOOLEAN NOT NULL DEFAULT TRUE;
COMMENT ON COLUMN capital_call_fine_settings.fines_enabled IS
    'v1.98.1 — FALSE: no late fine on any capital goal, whatever each goal says.';

ALTER TABLE capital_goals ADD COLUMN IF NOT EXISTS fines_enabled BOOLEAN NOT NULL DEFAULT TRUE;
COMMENT ON COLUMN capital_goals.fines_enabled IS
    'v1.98.1 — FALSE: no late fine on this goal, in round 1 or round 2. Payments after the deadline are still marked late.';

COMMIT;
