-- ============================================================
-- MIGRATION v1.91.0 — the URA return (DT-2002) line by line;
-- start-up costs at 25% a year; TIN reminders
--
-- Requested directly (7 Dec 2026):
--   "let us build one that follows the URA sheet exactly and produceable
--    in a way that it has already been like, the EXCEL and PDF way."
-- Confirmed (7 Dec 2026):
--   • follow the URA Excel return as downloaded (the "(2023)" sheets);
--   • the Treasurer(s) including assistants, the Admin and Directors may
--     confirm and change which line of the return each category goes to;
--   • start-up costs (spent before incorporation) at 25% a year, with a
--     note on the worksheet when applied;
--   • TINs come from each person's profile; the shareholding shows
--     registered and actual; a missing TIN is shown and the person is
--     reminded.
--
-- What this adds:
--   1. ura_line_mappings — which line of the return a category (or a
--      ledger account) is reported on, for income or for expenses, and
--      who set it. Categories without a saved line use a suggestion.
--   2. tax_years.startup_cost_spread — the costs before incorporation
--      are claimed as start-up costs, 25% a year over four years
--      (URA Schedule 2 Part 4), instead of all in the first year.
--   3. tin_reminders — when someone was reminded to add their TIN (at
--      most one reminder a week per person).
--
-- Nothing already recorded changes. Safe to run more than once.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. Lines of the return
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ura_line_mappings (
    id           SERIAL PRIMARY KEY,
    nature       VARCHAR(10)  NOT NULL CHECK (nature IN ('INCOME', 'EXPENSE')),
    category_id  INTEGER      REFERENCES categories(id) ON DELETE CASCADE,
    gl_code      VARCHAR(10),
    line_code    VARCHAR(20)  NOT NULL,      -- e.g. 'F.6p' (Section F, 6 p) Rent)
    other_head   VARCHAR(150),                -- the name printed on line 7) Other Expenses
    set_by       INTEGER      REFERENCES users(id),
    set_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT ura_line_mappings_one_source CHECK ((category_id IS NULL) <> (gl_code IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_ura_line_mappings_category ON ura_line_mappings (nature, category_id) WHERE category_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_ura_line_mappings_gl       ON ura_line_mappings (nature, gl_code)     WHERE gl_code IS NOT NULL;

COMMENT ON TABLE ura_line_mappings IS
    'v1.91.0 — the line of the URA income tax return (DT-2002) each category or ledger account is reported on. Set by the Treasurer, Assistant Treasurer, Admin or a Director; without a row the system suggests a line.';

-- ------------------------------------------------------------
-- 2. Start-up costs
-- ------------------------------------------------------------
ALTER TABLE tax_years ADD COLUMN IF NOT EXISTS startup_cost_spread BOOLEAN NOT NULL DEFAULT TRUE;
COMMENT ON COLUMN tax_years.startup_cost_spread IS
    'v1.91.0 — first year only: the expenses before incorporation are start-up costs, added back and claimed at 25% a year over four years (URA Schedule 2 Part 4).';

-- ------------------------------------------------------------
-- 3. TIN reminders
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tin_reminders (
    id           SERIAL PRIMARY KEY,
    user_id      INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tax_year_id  INTEGER      REFERENCES tax_years(id),
    reason       VARCHAR(40)  NOT NULL DEFAULT 'URA_RETURN',
    sent_by      INTEGER      REFERENCES users(id),
    sent_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tin_reminders_user ON tin_reminders (user_id, sent_at DESC);

COMMIT;
